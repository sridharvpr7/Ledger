"""Run financial migration tests in a newly initialized local PostgreSQL cluster.

Usage: python scripts/verify_financial_postgres.py PATH_TO_POSTGRES_BIN
No existing database connection settings are read.
"""
import concurrent.futures
import ctypes
import ctypes.util
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
BIN = Path(sys.argv[1]).resolve()
DLLS = os.add_dll_directory(str(BIN)) if os.name == "nt" else None
libpq_path = BIN / "libpq.dll" if os.name == "nt" else ctypes.util.find_library("pq")
if not libpq_path:
    raise RuntimeError("libpq was not found; install PostgreSQL client libraries")
lib = ctypes.CDLL(str(libpq_path))
for name, args, result in [
    ("PQconnectdb", [ctypes.c_char_p], ctypes.c_void_p),
    ("PQstatus", [ctypes.c_void_p], ctypes.c_int),
    ("PQerrorMessage", [ctypes.c_void_p], ctypes.c_char_p),
    ("PQexec", [ctypes.c_void_p, ctypes.c_char_p], ctypes.c_void_p),
    ("PQresultStatus", [ctypes.c_void_p], ctypes.c_int),
    ("PQresultErrorMessage", [ctypes.c_void_p], ctypes.c_char_p),
    ("PQntuples", [ctypes.c_void_p], ctypes.c_int),
    ("PQnfields", [ctypes.c_void_p], ctypes.c_int),
    ("PQgetvalue", [ctypes.c_void_p, ctypes.c_int, ctypes.c_int], ctypes.c_char_p),
    ("PQclear", [ctypes.c_void_p], None),
    ("PQfinish", [ctypes.c_void_p], None),
]:
    fn = getattr(lib, name)
    fn.argtypes, fn.restype = args, result

def query(sql):
    conn = lib.PQconnectdb(CONN.encode())
    if lib.PQstatus(conn) != 0:
        error = lib.PQerrorMessage(conn).decode()
        lib.PQfinish(conn)
        raise RuntimeError(error)
    try:
        result = lib.PQexec(conn, sql.encode())
        if not result:
            raise RuntimeError(lib.PQerrorMessage(conn).decode())
        try:
            if lib.PQresultStatus(result) not in (1, 2):
                raise RuntimeError(lib.PQresultErrorMessage(result).decode())
            return [[lib.PQgetvalue(result, i, j).decode()
                     for j in range(lib.PQnfields(result))]
                    for i in range(lib.PQntuples(result))]
        finally:
            lib.PQclear(result)
    finally:
        lib.PQfinish(conn)

def run(name, *args):
    exe = BIN / (name + (".exe" if os.name == "nt" else ""))
    with tempfile.TemporaryFile() as output:
        result = subprocess.run([str(exe), *map(str, args)], stdout=output, stderr=subprocess.STDOUT,
                                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        if result.returncode:
            output.seek(0)
            raise RuntimeError(f"{name} failed: {output.read().decode(errors='replace')}")

def check(value, label):
    if not value:
        raise AssertionError(label)
    print("PASS", label, flush=True)

USER = "10000000-0000-0000-0000-000000000001"
A = "20000000-0000-0000-0000-000000000001"
B = "20000000-0000-0000-0000-000000000002"
BILL = "30000000-0000-0000-0000-000000000001"
LOAN = "40000000-0000-0000-0000-000000000001"

def tx(n, amount=10, kind="expense", destination=None):
    return dict(id=f"50000000-0000-0000-0000-{n:012d}", user_id=USER,
                type=kind, amount=amount, description="Test", wallet_id=A,
                to_wallet_id=destination, category_id=None,
                occurred_at="2026-01-01T00:00:00Z", is_recurring=False)

def literal(row):
    return "'" + json.dumps(row).replace("'", "''") + "'::jsonb"

def apply(row, delete=False, expected=None):
    return "select public.apply_ledger_transaction(" + literal(row) + "," + str(delete).lower() + "," + (literal(expected) if expected else "null") + ");"

def balance(wallet):
    return float(query(f"select balance from wallets where id='{wallet}'")[0][0])

FIXTURE = """
create table wallets(id uuid primary key, user_id uuid not null, balance numeric(14,2) not null,
 name text default '', type text default 'cash', currency text default 'INR',
 color text default '', icon text default '', sort_order integer default 0);
create table notifications(id uuid primary key default gen_random_uuid(), user_id uuid not null,
 title text not null, body text not null, kind text not null, action_route text);
create table transactions(
 id uuid primary key, user_id uuid not null, type text not null check(type in ('income','expense','transfer')),
 amount numeric(14,2) not null check(amount > 0), description text not null,
 category_id uuid, wallet_id uuid not null references wallets(id), to_wallet_id uuid references wallets(id),
 occurred_at timestamptz not null, memo text, is_recurring boolean not null default false,
 recurring_interval text, receipt_url text, is_reversed boolean not null default false
);
create table bills(id uuid primary key, user_id uuid not null, name text not null,
 amount numeric(14,2) not null, due_date date not null, status text not null,
 reminder_days_before integer not null, category_id uuid, wallet_id uuid, paid_at timestamptz);
create table loans(id uuid primary key, user_id uuid not null, name text not null,
 counterparty text not null, direction text not null, total_amount numeric(14,2) not null,
 remaining_amount numeric(14,2) not null, due_date date, wallet_id uuid);
create table loan_transactions(
 id uuid primary key, user_id uuid not null, loan_id uuid not null, wallet_id uuid,
 tx_type text not null, amount numeric(14,2) not null, principal_amount numeric(14,2) not null,
 interest_amount numeric(14,2) not null, remaining_balance numeric(14,2) not null,
 description text, occurred_at timestamptz not null
);
create table goals(id uuid primary key, user_id uuid not null, name text not null,
 icon text not null, color text not null, target_amount numeric(14,2) not null,
 current_amount numeric(14,2) not null, target_date date, description text, image_url text);
alter table goals enable row level security;
create policy "Users manage own goals" on goals for all
 using (auth.uid()=user_id) with check (auth.uid()=user_id);
grant select on public.goals to authenticated;
create table goal_transactions(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 goal_id uuid not null references goals(id) on delete cascade,
 wallet_id uuid references wallets(id) on delete set null,
 type text not null default 'contribution' check(type in ('contribution','adjustment')),
 amount numeric(14,2) not null check(amount > 0),
 note text, previous_balance numeric(14,2) not null default 0,
 new_balance numeric(14,2) not null default 0,
 occurred_at timestamptz not null default now(), created_at timestamptz not null default now()
);
create table user_mutual_fund_transactions(
 id uuid primary key, user_id uuid not null, scheme_code text not null, scheme_name text not null,
 tx_kind text not null check(tx_kind in ('purchase','sip','additional_purchase','redemption')),
 units numeric(16,4) not null check(units > 0), nav numeric(14,4) not null check(nav >= 0),
 fees numeric(14,2) not null default 0 check(fees <> 'NaN'::numeric),
 total_amount numeric(14,2) not null check(total_amount <> 'NaN'::numeric), tx_date date not null
);
create table user_stock_transactions(
 id uuid primary key, user_id uuid not null, symbol text not null, company_name text not null,
 exchange text not null check(exchange in ('NSE','BSE')),
 tx_kind text not null check(tx_kind in ('buy','sell')),
 quantity numeric(16,4) not null check(quantity > 0), price numeric(14,2) not null check(price >= 0),
 fees numeric(14,2) not null default 0 check(fees <> 'NaN'::numeric),
 total_amount numeric(14,2) not null check(total_amount <> 'NaN'::numeric), tx_date date not null
);
alter table goal_transactions enable row level security;
create policy "Users manage own goal_transactions" on goal_transactions for all
 using (auth.uid()=user_id) with check (auth.uid()=user_id);
"""

def tests():
    query("create role anon; create role authenticated; create role service_role;")
    query("""
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable
        as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
      create function auth.jwt() returns jsonb language sql stable
        as 'select coalesce(nullif(current_setting(''request.jwt.claims'', true), ''''), ''{}'')::jsonb';
      create function auth.role() returns text language sql stable
        as 'select nullif(current_setting(''request.jwt.claim.role'', true), '''')';
    """)
    query(FIXTURE)
    # Model the six- and seven-argument overloads introduced by the full
    # master-upgrade migration, which this focused fixture intentionally omits.
    query("""
      create function public.apply_goal_contribution(uuid,uuid,uuid,uuid,numeric,boolean)
      returns void language plpgsql as $stub$ begin return; end; $stub$;
      create function public.apply_goal_contribution(uuid,uuid,uuid,uuid,numeric,boolean,text)
      returns void language plpgsql as $stub$ begin return; end; $stub$;
    """)
    query(f"insert into auth.users(id) values ('{USER}')")
    query(f"insert into wallets values ('{A}','{USER}',100),('{B}','{USER}',20)")
    query(f"insert into bills values ('{BILL}','{USER}','Bill',8,'2026-01-01','upcoming',1,null,'{A}',null)")
    query(f"insert into loans values ('{LOAN}','{USER}','Loan','Person','owed_by_me',50,50,null,'{A}')")
    for migration in ("20261228083416_atomic_ledger_transactions.sql",
                      "20261228083440_atomic_financial_payments.sql",
                      "20261228083455_financial_record_edits.sql",
                      "20261228083500_atomic_goal_contributions.sql",
                      "20261228083519_money_saving_challenges.sql",
                      "20261228083744_delete_saving_challenge.sql",
                      "20261228083840_secure_challenge_deletion.sql",
                      "20261228154628_phase1_financial_payment_write_authorization.sql",
                      "20261228154703_phase1_lock_bill_payment_state_transitions.sql",
                      "20261228183143_phase1_validate_loan_repayment_remaining_balance.sql",
                      "20261229055754_enable_rls_private_authorization_tables.sql",
                      "20261230175847_phase1_harden_legacy_goal_contribution_overload.sql",
                      "20261230175934_phase1_fix_goal_contribution_rpc_overload_resolution.sql",
                      "20261231051457_phase1_protect_goal_contribution_history.sql",
                      "20261231051836_phase1_protect_goal_balances_and_delete_history.sql",
                      "20261231052511_phase1_authorize_saving_challenge_transaction_links.sql",
                      "20261231052629_phase1_guard_challenge_transaction_id_reuse.sql",
                      "20261231074057_phase1_guard_investment_transaction_amounts.sql"):
        query((ROOT / "supabase/migrations" / migration).read_text(encoding="utf-8-sig"))
        print("APPLIED", migration, flush=True)
    query("""
      DO $amount_checks$
      BEGIN
        BEGIN
          INSERT INTO user_mutual_fund_transactions
            VALUES ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
                    'TEST', 'Probe', 'purchase', 1, 1, -0.01, 1, '2026-12-31');
          RAISE EXCEPTION 'negative mutual-fund fees unexpectedly accepted';
        EXCEPTION WHEN check_violation THEN NULL; END;
        BEGIN
          INSERT INTO user_mutual_fund_transactions
            VALUES ('60000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
                    'TEST', 'Probe', 'purchase', 1, 1, 0, -0.01, '2026-12-31');
          RAISE EXCEPTION 'negative mutual-fund total unexpectedly accepted';
        EXCEPTION WHEN check_violation THEN NULL; END;
        BEGIN
          INSERT INTO user_stock_transactions
            VALUES ('60000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
                    'TEST', 'Probe', 'NSE', 'buy', 1, 1, -0.01, 1, '2026-12-31');
          RAISE EXCEPTION 'negative stock fees unexpectedly accepted';
        EXCEPTION WHEN check_violation THEN NULL; END;
        BEGIN
          INSERT INTO user_stock_transactions
            VALUES ('60000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001',
                    'TEST', 'Probe', 'NSE', 'buy', 1, 1, 0, -0.01, '2026-12-31');
          RAISE EXCEPTION 'negative stock total unexpectedly accepted';
        EXCEPTION WHEN check_violation THEN NULL; END;
      END;
      $amount_checks$;
      INSERT INTO user_mutual_fund_transactions
        VALUES ('60000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001',
                'TEST', 'Probe', 'purchase', 1, 0, 0, 0, '2026-12-31');
      INSERT INTO user_stock_transactions
        VALUES ('60000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001',
                'TEST', 'Probe', 'NSE', 'buy', 1, 0, 0, 0, '2026-12-31');
    """)
    check(query("select count(*) from user_mutual_fund_transactions")[0][0] == "1"
          and query("select count(*) from user_stock_transactions")[0][0] == "1",
          "negative investment fees/totals rejected; zero-value records accepted")
    first, second = tx(1), tx(2)
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        list(pool.map(query, [apply(first), apply(second)]))
    check(balance(A) == 80, "concurrent wallet writes retain both changes")
    query(apply(first))
    check(balance(A) == 80, "retry after commit is a balance no-op")
    transfer = tx(3, 5, "transfer", B)
    query(apply(transfer))
    check((balance(A), balance(B)) == (75, 25), "transfer updates both wallets")
    invalid = tx(4, 7, "transfer", B)
    invalid["description"] = None
    try:
        query(apply(invalid))
        raise AssertionError("invalid transfer unexpectedly succeeded")
    except RuntimeError:
        pass
    check((balance(A), balance(B)) == (75, 25), "failed transfer rolls back both wallets")
    edited = dict(first, amount=12)
    query(apply(edited, expected=first))
    check(balance(A) == 73, "edit applies only the difference")
    for statement in (apply(dict(first, amount=13), expected=first), apply(first, True, first)):
        try:
            query(statement)
            raise AssertionError("stale change unexpectedly succeeded")
        except RuntimeError:
            pass
    check(balance(A) == 73, "stale edits and deletes are rejected")
    query(apply(edited, True, edited))
    query(apply(edited, True, edited))
    check(balance(A) == 85, "delete and delete retry restore balance once")
    bill_tx, loan_tx = tx(5, 8), tx(6, 10)
    loan_history = dict(id=loan_tx["id"], user_id=USER, loan_id=LOAN, amount=10,
                        tx_type="repayment", principal_amount=10, interest_amount=0,
                        remaining_balance=40, wallet_id=A, description="Test repayment",
                        occurred_at=loan_tx["occurred_at"])
    for kind, record, payment, history in (("bill", BILL, bill_tx, None),
                                           ("loan", LOAN, loan_tx, loan_history)):
        statement = (f"select set_config('request.jwt.claim.sub','{USER}',false); "
                     f"select apply_financial_payment('{kind}','{record}',{literal(payment)},"
                     f"{literal(history) if history is not None else 'null'});")
        query(statement)
        query(statement)
    check(balance(A) == 67, "bill and loan retries debit once")
    check(query(f"select status from bills where id='{BILL}'")[0][0] == "paid", "bill marked paid")
    check(float(query(f"select remaining_amount from loans where id='{LOAN}'")[0][0]) == 40, "loan remaining updated once")
    old_loan = json.loads(query(f"select to_jsonb(l) from loans l where id='{LOAN}'")[0][0])
    new_loan = dict(old_loan, total_amount=60, remaining_amount=50)
    edit = f"select set_config('request.jwt.claim.sub','{USER}',false); select edit_financial_record('loan',{literal(new_loan)},{literal(old_loan)});"
    query(edit)
    query(edit)
    check(float(query(f"select remaining_amount from loans where id='{LOAN}'")[0][0]) == 50,
          "loan edit preserves repaid principal and retry is a no-op")
    try:
        query(f"select set_config('request.jwt.claim.sub','{USER}',false); select delete_financial_record('loan',{literal(new_loan)});")
        raise AssertionError("paid loan deletion unexpectedly succeeded")
    except RuntimeError:
        pass
    check(True, "loan with repayments cannot be deleted")
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        list(pool.map(query, [apply(tx(7, 3, "transfer", B)), apply(tx(8, 2, "transfer", B))]))
    check((balance(A), balance(B)) == (62, 30), "concurrent transfers retain both effects")
    opposite = dict(tx(9, 2, "transfer", A), wallet_id=B)
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        list(pool.map(query, [apply(tx(10, 1, "transfer", B)), apply(opposite)]))
    check((balance(A), balance(B)) == (63, 29), "opposing transfers complete with consistent wallet locking")
    goal = "60000000-0000-0000-0000-000000000001"
    op = "70000000-0000-0000-0000-000000000001"
    query(f"insert into goals(id,user_id,name,icon,color,target_amount,current_amount) values ('{goal}','{USER}','Goal','target','green',100,0)")
    contribution = f"select set_config('request.jwt.claim.sub','{USER}',false); select apply_goal_contribution('{op}','{USER}','{goal}','{A}',5);"
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        list(pool.map(query, [contribution, contribution]))
    check(balance(A) == 58, "concurrent contribution retries debit once")
    check(float(query(f"select current_amount from goals where id='{goal}'")[0][0]) == 5,
          "goal contribution is applied once")
    check(query(f"select count(*) from goal_transactions where id='{op}' and user_id='{USER}' and goal_id='{goal}' and previous_balance=0 and new_balance=5")[0][0] == "1",
          "goal contribution writes exactly one matching history row")
    acl = query("""select has_table_privilege('authenticated','public.goal_transactions','SELECT'),
      has_table_privilege('authenticated','public.goal_transactions','INSERT'),
      has_table_privilege('authenticated','public.goal_transactions','UPDATE'),
      has_table_privilege('authenticated','public.goal_transactions','DELETE'),
      (select prosecdef from pg_proc where oid='public.apply_goal_contribution(uuid,uuid,uuid,uuid,numeric,boolean,text)'::regprocedure)""")[0]
    check(acl == ["t", "f", "f", "f", "t"],
          "goal history is read-only to authenticated users and written only through SECURITY DEFINER RPC")
    goal_acl = query("""select
      has_column_privilege('authenticated','public.goals','current_amount','UPDATE'),
      has_column_privilege('authenticated','public.goals','name','UPDATE'),
      has_table_privilege('authenticated','public.goals','DELETE'),
      (select prosecdef from pg_proc where oid='public.apply_saving_challenge(uuid,jsonb)'::regprocedure),
      (select prosecdef from pg_proc where oid='public.delete_empty_goal(uuid,uuid)'::regprocedure)""")[0]
    check(goal_acl == ["f", "t", "f", "t", "t"],
          "goal balance/delete writes are restricted while safe goal edits remain available")
    query(f"""
      SET ROLE authenticated;
      SELECT set_config('request.jwt.claim.sub','{USER}',false);
      DO $goal_history_guard$
      BEGIN
        BEGIN
          INSERT INTO public.goal_transactions(id,user_id,goal_id,amount)
          VALUES ('70000000-0000-0000-0000-000000000099','{USER}','{goal}',1);
          RAISE EXCEPTION 'direct INSERT unexpectedly succeeded';
        EXCEPTION WHEN insufficient_privilege THEN NULL;
        END;
        BEGIN
          UPDATE public.goal_transactions SET amount=99 WHERE id='{op}';
          RAISE EXCEPTION 'direct UPDATE unexpectedly succeeded';
        EXCEPTION WHEN insufficient_privilege THEN NULL;
        END;
        BEGIN
          DELETE FROM public.goal_transactions WHERE id='{op}';
          RAISE EXCEPTION 'direct DELETE unexpectedly succeeded';
        EXCEPTION WHEN insufficient_privilege THEN NULL;
        END;
        BEGIN
          UPDATE public.goals SET current_amount=99 WHERE id='{goal}';
          RAISE EXCEPTION 'direct goal balance UPDATE unexpectedly succeeded';
        EXCEPTION WHEN insufficient_privilege THEN NULL;
        END;
        BEGIN
          DELETE FROM public.goals WHERE id='{goal}';
          RAISE EXCEPTION 'direct goal DELETE unexpectedly succeeded';
        EXCEPTION WHEN insufficient_privilege THEN NULL;
        END;
      END;
      $goal_history_guard$;
      RESET ROLE;
    """)
    check(query(f"select count(*) from goal_transactions where id='{op}'")[0][0] == "1",
          "authenticated direct INSERT, UPDATE and DELETE are rejected")
    query(f"SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','{USER}',false); UPDATE public.goals SET name='Renamed goal' WHERE id='{goal}'; RESET ROLE;")
    check(query(f"select name from goals where id='{goal}'")[0][0] == "Renamed goal",
          "safe goal metadata edits remain available")
    query(f"insert into goals(id,user_id,name,icon,color,target_amount,current_amount) values ('60000000-0000-0000-0000-000000000002','{USER}','Goal 2','target','green',100,0),('60000000-0000-0000-0000-000000000003','{USER}','Goal 3','target','green',100,0)")
    six_id = "70000000-0000-0000-0000-000000000002"
    seven_id = "70000000-0000-0000-0000-000000000003"
    query(f"select set_config('request.jwt.claim.sub','{USER}',false); select apply_goal_contribution('{six_id}','{USER}','60000000-0000-0000-0000-000000000002','{A}',2,false);")
    query(f"select set_config('request.jwt.claim.sub','{USER}',false); select apply_goal_contribution('{seven_id}','{USER}','60000000-0000-0000-0000-000000000003','{A}',3,false,'note');")
    check(query(f"select count(*) from goal_transactions where id in ('{six_id}','{seven_id}')")[0][0] == "2",
          "legacy six-argument and current seven-argument goal RPCs both persist history")
    check(query(f"select note from goal_transactions where id='{seven_id}'")[0][0] == "note",
          "seven-argument goal RPC persists the contribution note")
    try:
        query(f"select set_config('request.jwt.claim.sub','{USER}',false); select apply_goal_contribution('{op}','{USER}','60000000-0000-0000-0000-000000000002','{A}',5,false);")
        raise AssertionError("cross-goal contribution ID reuse unexpectedly succeeded")
    except RuntimeError:
        pass
    check(float(query(f"select current_amount from goals where id='60000000-0000-0000-0000-000000000002'")[0][0]) == 2,
          "reused contribution IDs cannot mutate another goal")
    empty_goal = "60000000-0000-0000-0000-000000000004"
    query(f"insert into goals(id,user_id,name,icon,color,target_amount,current_amount) values ('{empty_goal}','{USER}','Empty goal','target','green',100,0)")
    query(f"select set_config('request.jwt.claim.sub','{USER}',false); select delete_empty_goal('{empty_goal}','{USER}');")
    check(query(f"select count(*) from goals where id='{empty_goal}'")[0][0] == "0",
          "owner-checked delete RPC removes an empty goal")
    query(f"update goals set current_amount=0 where id='{goal}'")
    try:
        query(f"select set_config('request.jwt.claim.sub','{USER}',false); select delete_empty_goal('{goal}','{USER}');")
        raise AssertionError("goal with contribution history unexpectedly deleted")
    except RuntimeError as exc:
        if "Goal contribution history cannot be deleted" not in str(exc):
            raise
    check(query(f"select count(*) from goal_transactions where id='{op}'")[0][0] == "1",
          "goal deletion preserves existing contribution history")
    challenge_tests()

def challenge_tests():
    cid = "80000000-0000-0000-0000-000000000001"
    wallet = "80000000-0000-0000-0000-000000000002"
    box = "80000000-0000-0000-0000-000000000003"
    op = "80000000-0000-0000-0000-000000000004"
    reverse = "80000000-0000-0000-0000-000000000005"
    def action(payload):
        return f"select set_config('request.jwt.claim.sub','{USER}',false); select apply_saving_challenge('{USER}',{literal(payload)});"
    c = dict(id=cid, walletId=wallet, name="Challenge", currency="INR", targetCents=1000,
             startDate="2026-01-01", description="", status="active",
             boxes=[dict(id=box, cents=1000)], contributions=[], milestones=[], version=1)
    query(action(dict(kind="create", challenge=c)))
    query(action(dict(kind="create", challenge=c)))
    collision_op = "80000000-0000-0000-0000-000000000099"
    collision = dict(id=collision_op, user_id=USER, type="transfer", amount=10,
                     wallet_id=A, to_wallet_id=wallet, occurred_at="2026-01-02T00:00:00Z",
                     description="Challenge: Challenge")
    query(f"select set_config('request.jwt.claim.sub','{USER}',false); " + apply(collision))
    try:
        query(action(dict(kind="save", id=cid, boxId=box, walletId=A, cents=1000,
                          operationId=collision_op, at="2026-01-02T00:00:00Z")))
        raise AssertionError("challenge reused an unrelated transaction ID")
    except RuntimeError as exc:
        if "Transaction ID already belongs to another financial record" not in str(exc):
            raise
    check(query(f"select financial_record_id is null and financial_record_kind is null from transactions where id='{collision_op}'")[0][0] == "t",
          "challenge cannot claim an existing unrelated transaction")
    query(f"select set_config('request.jwt.claim.sub','{USER}',false); " + apply(collision, True, collision))
    save = dict(kind="save", id=cid, boxId=box, walletId=A, cents=1000, operationId=op, at="2026-01-02T00:00:00Z")
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        list(pool.map(query, [action(save), action(save)]))
    check((balance(A), balance(wallet)) == (43, 10), "challenge concurrent retry transfers once")
    check(query("select count(*) from expensa_private.financial_payment_authorizations where record_kind='challenge'")[0][0] == "0",
          "challenge transaction-link authorization is consumed after the guarded update")
    check(query(f"select challenge_data->>'status' from goals where id='{cid}'")[0][0] == "completed",
          "challenge completion persisted")
    check(query(f"select count(*) from notifications where action_route='saving-challenges'")[0][0] == "5",
          "contribution and milestones notified once")
    undo = dict(kind="undo", id=cid, contributionId=op, operationId=reverse, at="2026-01-03T00:00:00Z")
    query(action(undo))
    query(action(undo))
    check((balance(A), balance(wallet)) == (53, 0), "challenge reversal and retry restore balances once")
    edit = dict(kind="edit", id=cid, version=3, name="Edited", targetCents=1200, startDate="2026-01-01",
                description="", boxes=[dict(id=box, cents=1200)])
    query(action(edit))
    check(query(f"select target_amount from goals where id='{cid}'")[0][0] == "12.00", "challenge edit persists")
    save.update(operationId="80000000-0000-0000-0000-000000000006")
    save.update(cents=1200)
    query(action(save))
    check((balance(A), balance(wallet)) == (41, 12), "edited pending box transfers updated amount")
    save.update(operationId="80000000-0000-0000-0000-000000000007")
    try:
        query(action(save))
        raise AssertionError("duplicate box unexpectedly saved")
    except RuntimeError:
        pass
    check((balance(A), balance(wallet)) == (41, 12), "duplicate box cannot debit again")
    check(query(f"select challenge_data ? 'completedAt' from goals where id='{cid}'")[0][0] == "t",
          "completion date persists")
    query(action(dict(kind="undo", id=cid, contributionId="80000000-0000-0000-0000-000000000006",
                      operationId="80000000-0000-0000-0000-000000000008", at=save["at"])))
    stale = dict(save, operationId="80000000-0000-0000-0000-000000000009", cents=999)
    try:
        query(action(stale))
        raise AssertionError("stale amount unexpectedly transferred")
    except RuntimeError:
        pass
    check((balance(A), balance(wallet)) == (53, 0), "stale confirmation leaves balances unchanged")
    query(f"update wallets set balance=5 where id='{B}'")
    insufficient = dict(save, walletId=B, operationId="80000000-0000-0000-0000-000000000010")
    result = json.loads(query(action(insufficient))[0][0])
    query(action(insufficient))
    check("Insufficient" in result.get("error", "") and (balance(B), balance(wallet)) == (5, 0),
          "insufficient balance leaves wallets unchanged")
    check(query("select count(*) from notifications where title='Insufficient wallet balance'")[0][0] == "1",
          "insufficient balance retry deduplicates notification")
    query(action(dict(save, operationId="80000000-0000-0000-0000-000000000011")))
    check((balance(A), balance(wallet)) == (41, 12), "funded challenge prepared for deletion")
    unrelated = tx(20, 1, "transfer", wallet)
    query(apply(unrelated))
    try:
        query(f"select delete_saving_challenge('{cid}','{USER}');")
        raise AssertionError("unrelated wallet transaction unexpectedly deleted")
    except RuntimeError:
        pass
    check((balance(A), balance(wallet)) == (40, 13), "unrelated transaction blocks deletion without balance changes")
    query(apply(unrelated, True, unrelated))
    query(f"select set_config('request.jwt.claim.sub','{USER}',false); select delete_saving_challenge('{cid}','{USER}');")
    query(f"select set_config('request.jwt.claim.sub','{USER}',false); select delete_saving_challenge('{cid}','{USER}');")
    check(balance(A) == 53, "deletion restores source balance once")
    check(query(f"select count(*) from wallets where id='{wallet}'")[0][0] == "0" and
          query(f"select count(*) from goals where id='{cid}'")[0][0] == "0" and
          query(f"select count(*) from transactions where financial_record_id='{cid}'")[0][0] == "0",
          "challenge, wallet and linked transactions deleted")

if __name__ == "__main__":
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    CONN = f"host=127.0.0.1 port={port} dbname=postgres user=expensa_test connect_timeout=5"
    with tempfile.TemporaryDirectory(prefix="expensa-pg-") as tmp:
        data = Path(tmp) / "data"
        run("initdb", "-D", data, "-U", "expensa_test", "--no-locale", "-E", "UTF8")
        server_log = Path(tmp) / "postgres.log"
        try:
            run("pg_ctl", "-D", data, "-l", server_log,
                "-o", f"-p {port} -h 127.0.0.1 -k {tmp}", "-w", "start")
        except RuntimeError as exc:
            details = server_log.read_text(encoding="utf-8", errors="replace") if server_log.exists() else "(server log not created)"
            raise RuntimeError(f"{exc}\\nPostgreSQL server log:\\n{details}") from exc
        try:
            print(query("select version()")[0][0], flush=True)
            tests()
        finally:
            run("pg_ctl", "-D", data, "-m", "fast", "-w", "stop")
