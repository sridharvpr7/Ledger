-- EXPENSA Migration 0011: AI-Created Category Metadata, Verified Duplicate Cleanup & Concurrency-Safe Creation
-- Additive, atomic migration. Does NOT modify migrations 0007-0010.

-- 1. Track whether a category was created by AI receipt detection (must precede cleanup).
alter table public.categories
  add column if not exists is_ai_created boolean not null default false;

-- 2. Atomically verify and clean up the 16 duplicate seeded category groups before creating the unique index.
do $$
declare
  v_retained_count integer;
  v_user_count integer;
  v_owner_user_id uuid;
  v_redundant_count integer;
  v_deleted_count integer;
begin
  create temporary table _retained_expected (
    retained_id uuid primary key,
    expected_name text not null,
    expected_type text not null
  ) on commit drop;

  insert into _retained_expected (retained_id, expected_name, expected_type) values
    ('e0c40caf-bde0-4ac5-93c5-1fd6193bb7ac', 'Bills', 'expense'),
    ('12df993d-2f55-49a2-9856-870d07847e7a', 'Clothing', 'expense'),
    ('31f2c44a-5d43-4446-9fb6-934404a21095', 'Education', 'expense'),
    ('1a9730dd-6032-4487-ae5c-4d6197d3d7b0', 'Entertainment', 'expense'),
    ('5435f04a-d277-4275-8021-8f7cc4763676', 'Fitness', 'expense'),
    ('5d0fd65a-17e9-434a-8185-03624d15571c', 'Food & Dining', 'expense'),
    ('03826fd0-3987-4865-8c96-dbb574697055', 'Furniture', 'expense'),
    ('fcbfca1b-0650-4cac-9c59-6720710138bb', 'Gifts', 'expense'),
    ('d7366782-14cd-4068-aa3b-04a18ca45186', 'Health', 'expense'),
    ('141be299-9e7d-483f-879e-de3b5a7be4ca', 'Shopping', 'expense'),
    ('6eb513e9-2b5b-4e7c-833a-892e8a4ea2bb', 'Transport', 'expense'),
    ('200bc969-b8a7-49ff-94b4-f98477e89b63', 'Travel', 'expense'),
    ('ab468092-e0f7-445c-b214-c4a253737335', 'Dividends', 'income'),
    ('a5fa4941-1df3-4171-861f-7c60d29adfd9', 'Freelance', 'income'),
    ('45510652-8b1d-4618-8e57-a9fe46eff923', 'Refunds', 'income'),
    ('52e7941e-5d0b-42e7-bf95-4cdf163ed1dd', 'Salary', 'income');

  select count(*), count(distinct c.user_id)
    into v_retained_count, v_user_count
    from public.categories c
    join _retained_expected e on e.retained_id = c.id;

  -- On fresh/non-seeded databases without any of these 16 retained IDs, skip the 16-row cleanup safely.
  if v_retained_count > 0 then
    if v_retained_count <> 16 then
      raise exception 'Expected all 16 retained category IDs to exist, found %', v_retained_count;
    end if;

    if v_user_count <> 1 then
      raise exception 'Expected all 16 retained category IDs to belong to one user, found % users', v_user_count;
    end if;

    select distinct c.user_id
      into v_owner_user_id
      from public.categories c
      join _retained_expected e on e.retained_id = c.id;

    -- Verify every retained category matches its expected name and type.
    if exists (
      select 1
        from public.categories c
        join _retained_expected e on e.retained_id = c.id
       where c.user_id <> v_owner_user_id
          or c.type <> e.expected_type
          or lower(regexp_replace(trim(c.name), '\s+', ' ', 'g')) <> lower(e.expected_name)
    ) then
      raise exception 'Retained category verification failed (user, name, or type mismatch)';
    end if;

    -- Explicit duplicate-ID-to-retained-ID mapping for the 16 duplicate groups of v_owner_user_id.
    create temporary table _cat_dedupe_map (
      redundant_id uuid primary key,
      retained_id uuid not null unique,
      user_id uuid not null,
      expected_name text not null,
      expected_type text not null
    ) on commit drop;

    insert into _cat_dedupe_map (redundant_id, retained_id, user_id, expected_name, expected_type)
    select
      dup.id,
      e.retained_id,
      v_owner_user_id,
      e.expected_name,
      e.expected_type
    from _retained_expected e
    join public.categories dup
      on dup.user_id = v_owner_user_id
     and dup.type = e.expected_type
     and lower(regexp_replace(trim(dup.name), '\s+', ' ', 'g')) = lower(e.expected_name)
     and dup.id <> e.retained_id;

    get diagnostics v_redundant_count = row_count;

    if v_redundant_count > 0 then
      if v_redundant_count <> 16
         or (select count(distinct retained_id) from _cat_dedupe_map) <> 16 then
        raise exception 'Expected exactly 1 redundant ID per 16 retained categories, found %', v_redundant_count;
      end if;

      -- Verify every mapped redundant record matches the expected user, category name, and type.
      if exists (
        select 1
          from _cat_dedupe_map m
          join public.categories dup on dup.id = m.redundant_id
         where dup.user_id <> m.user_id
            or dup.type <> m.expected_type
            or lower(regexp_replace(trim(dup.name), '\s+', ' ', 'g')) <> lower(m.expected_name)
      ) then
        raise exception 'Redundant category verification failed (user, name, or type mismatch)';
      end if;

      -- Preserve AI-created metadata if either duplicate had is_ai_created = true.
      update public.categories ret
         set is_ai_created = (ret.is_ai_created or dup.is_ai_created),
             updated_at = now()
        from _cat_dedupe_map m
        join public.categories dup on dup.id = m.redundant_id
       where ret.id = m.retained_id
         and dup.is_ai_created
         and not ret.is_ai_created;

      -- Reassign foreign-key references in all four tables without altering amounts, descriptions, or dates.
      update public.transactions t
         set category_id = m.retained_id
        from _cat_dedupe_map m
       where t.category_id = m.redundant_id
         and t.user_id = m.user_id;

      if exists (
        select 1
          from public.budgets b_dup
          join _cat_dedupe_map m
            on b_dup.category_id = m.redundant_id
           and b_dup.user_id = m.user_id
          join public.budgets b_ret
            on b_ret.category_id = m.retained_id
           and b_ret.user_id = m.user_id
           and b_ret.month_key = b_dup.month_key
      ) then
        raise exception 'Budget conflict detected while reassigning duplicate categories';
      end if;

      update public.budgets b
         set category_id = m.retained_id
        from _cat_dedupe_map m
       where b.category_id = m.redundant_id
         and b.user_id = m.user_id;

      update public.bills bl
         set category_id = m.retained_id
        from _cat_dedupe_map m
       where bl.category_id = m.redundant_id
         and bl.user_id = m.user_id;

      update public.subscriptions s
         set category_id = m.retained_id
        from _cat_dedupe_map m
       where s.category_id = m.redundant_id
         and s.user_id = m.user_id;

      -- Delete only the 16 explicitly mapped redundant category IDs.
      delete from public.categories c
       using _cat_dedupe_map m
       where c.id = m.redundant_id
         and c.user_id = m.user_id
         and c.type = m.expected_type
         and lower(regexp_replace(trim(c.name), '\s+', ' ', 'g')) = lower(m.expected_name);

      get diagnostics v_deleted_count = row_count;
      if v_deleted_count <> 16 then
        raise exception 'Expected to delete 16 redundant categories, deleted %', v_deleted_count;
      end if;
    end if;
  end if;

  -- Abort if any unexpected duplicate categories remain anywhere before creating the unique index.
  if exists (
    select 1
      from public.categories
     group by user_id, type, lower(regexp_replace(trim(name), '\s+', ' ', 'g'))
    having count(*) > 1
  ) then
    raise exception 'Unexpected duplicate categories remain; aborting unique index creation';
  end if;
end $$;

-- 3. Enforce uniqueness with consistent whitespace + case normalization across user_id and type.
create unique index if not exists idx_categories_user_type_norm_name
  on public.categories (user_id, type, lower(regexp_replace(trim(name), '\s+', ' ', 'g')));

-- 4. Concurrency-safe AI category creation RPC (service_role only).
create or replace function public.create_ai_category_safe(
  p_user_id uuid,
  p_name text,
  p_type text default 'expense',
  p_icon text default 'sparkles',
  p_color text default '#A791FF'
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_clean_name text;
  v_norm_name text;
  v_existing public.categories%rowtype;
  v_created public.categories%rowtype;
  v_next_sort integer;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Unauthorized';
  end if;

  if p_user_id is null then
    raise exception 'User ID is required';
  end if;

  if p_type is null or p_type not in ('expense', 'income') then
    raise exception 'Invalid category type';
  end if;

  v_clean_name := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_norm_name := lower(v_clean_name);

  if char_length(v_clean_name) < 2 or char_length(v_clean_name) > 40 then
    raise exception 'Invalid category name length';
  end if;

  -- Transaction-scoped advisory lock prevents concurrent duplicate category creation for the same user+type+name.
  perform pg_advisory_xact_lock(
    hashtext(p_user_id::text || ':' || p_type || ':' || v_norm_name)
  );

  select *
    into v_existing
    from public.categories
   where user_id = p_user_id
     and type = p_type
     and lower(regexp_replace(trim(name), '\s+', ' ', 'g')) = v_norm_name
   order by sort_order, created_at, id
   limit 1;

  if found then
    return jsonb_build_object(
      'created', false,
      'id', v_existing.id,
      'name', v_existing.name,
      'is_ai_created', coalesce(v_existing.is_ai_created, false)
    );
  end if;

  select coalesce(max(sort_order), 0) + 1
    into v_next_sort
    from public.categories
   where user_id = p_user_id
     and type = p_type;

  insert into public.categories (
    user_id,
    name,
    type,
    icon,
    color,
    sort_order,
    is_ai_created
  )
  values (
    p_user_id,
    v_clean_name,
    p_type,
    coalesce(nullif(trim(p_icon), ''), 'sparkles'),
    coalesce(nullif(trim(p_color), ''), '#A791FF'),
    v_next_sort,
    true
  )
  returning * into v_created;

  return jsonb_build_object(
    'created', true,
    'id', v_created.id,
    'name', v_created.name,
    'is_ai_created', true
  );
end;
$$;

revoke all on function public.create_ai_category_safe(uuid, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.create_ai_category_safe(uuid, text, text, text, text)
  to service_role;
