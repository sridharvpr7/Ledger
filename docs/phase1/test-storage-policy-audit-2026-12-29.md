# Expensa-Test Storage and privilege audit (read-only)

Assessment date: 2026-12-29
Project: Expensa-Test (`regakrllhpzmoqcpkild`)
Scope: SQL catalog inspection only. No Storage object, policy, grant, or database row was modified.

## Bucket configuration

- Bucket: `expensa-media`
- Visibility: private
- Maximum object size: 5 MiB
- Allowed MIME types: JPEG, JPG, PNG, WebP

## Storage object inventory

- Object count: 1
- Null owner count: 0
- Owner-folder mismatch count: 0

This inventory does not establish that the one object belongs to an active account or that live API access works. Earlier audit evidence identified it as an orphan candidate whose owner UUID is absent from current Test Auth users. It was not deleted.

## Storage RLS policies

Four policies exist on `storage.objects`, all scoped to bucket `expensa-media` and the first folder segment matching `auth.uid()`:

| Operation | Role | Ownership predicate |
|---|---|---|
| SELECT | authenticated | first folder = auth.uid() |
| INSERT | authenticated | first folder = auth.uid() |
| UPDATE | authenticated | first folder = auth.uid() |
| DELETE | authenticated | first folder = auth.uid() |

No anon policy was found for this bucket. The catalog policy definitions are structurally aligned with the intended user-folder isolation model.

## Database table grants

- `telegram_processed_updates`: catalog grants show service_role only; anon and authenticated grants absent.
- Financial tables `transactions`, `wallets`, `bills`, `loans`, `goal_transactions`, and `loan_transactions`: authenticated CRUD grants exist and service_role has administrative grants. RLS remains the row-level ownership boundary.
- Storage system catalog grants include platform-wide roles; those grants do not override object RLS policies.

## What this does and does not prove

This is a static policy/grant inventory. It does **not** replace authenticated Storage API tests. Still required:

1. Sign in as two separate active Test users.
2. Upload one harmless test image into each user's own folder using the app/API.
3. Verify each owner can read, update, and delete their own test object.
4. Verify the other user cannot read, update, or delete it, including attempts using the known object path.
5. Confirm signed URL expiry and cleanup behavior.
6. Remove only the newly created disposable test objects after explicit test scope and identity are confirmed.

No object was created, read by URL, or deleted in this audit.

**Storage E2E status: BLOCKED / NOT VERIFIED.**
