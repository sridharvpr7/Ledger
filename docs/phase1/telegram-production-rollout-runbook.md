# Production Telegram receipt rollout runbook

Status: **prepared only — no Production deployment or database write performed**.

This runbook coordinates the atomic receipt-confirmation fix and the Telegram RPC security hardening. It is deliberately gated on a verified isolated Production restore and complete recovery coverage.

## Change set and verified state

| Change | Purpose | Current evidence |
|---|---|---|
| PR #44 — `fix(db): restore atomic Telegram receipt confirmation compatibility` | Restore the 10-argument atomic receipt RPC and retain a safe 9-argument compatibility wrapper | CI passed; applied and functionally tested on Expensa-Test |
| PR #45 — `fix(db): normalize Telegram RPC role checks and search paths` | Replace deprecated Telegram RPC role checks and pin search paths | CI passed; applied/no-op verified on Expensa-Test |
| PR #46 — `fix(telegram): restrict budget alert fan-out to service role` | Bring deployed budget-alert service-role gate into source control | CI passed (run #281); no Production redeploy |

PRs #44, #45, and #46 have now been merged into `main` as source-control changes. This does not authorize or perform any Production database migration, Edge Function deployment, scheduler change, or secret change.

## Production facts confirmed by deployed-source inspection

- Production `telegram-webhook` v9 calls the legacy **9-argument** `confirm_telegram_receipt` overload. It cannot pass explicit overdraft consent.
- Production `telegram-receipt-confirm` v3 performs direct transaction and wallet writes; it does not use the atomic RPC.
- Current repository `telegram-webhook` calls the 10-argument RPC and sets `p_allow_negative` only for the explicit `rcpt_overdraft` callback.
- Current `telegram-receipt-confirm` authenticates the user with `supabase.auth.getUser(jwt)`, rejects Telegram-source receipts, scopes the pending receipt to the authenticated user, and calls the same atomic RPC.
- The Web receipt UI has a negative-balance confirmation modal. Only its explicit confirm callback retries with `allowNegative: true`; ordinary confirmation omits the flag.
- The 9-argument wrapper always delegates with `p_allow_negative=false`, so old webhook deployments cannot silently approve an overdraft.

## Mandatory pre-deployment gates

Do not proceed until every item is evidenced:

1. A full Production database archive has been restored successfully into a **separate isolated disposable project**. Never restore over Expensa-Test or Production.
2. Recovery coverage is documented for managed Auth data, Storage object bytes, bucket/policy metadata, Edge Function source/configuration, secrets, webhooks, and external schedules. The existing 2026-12-29 custom-format dump passed archive read/decompression validation, but is not yet a verified restore or complete managed-service backup.
3. Production schema compatibility has been checked against the exact PR #44 and #45 migrations on the isolated restore.
4. The external caller/scheduler for `telegram-budget-alerts` has been identified and its service-role invocation path confirmed. Do not change scheduler configuration or secrets as part of this rollout.
5. A fresh pre-deployment snapshot and rollback owner/steps are recorded.
6. Source integration for PRs #44, #45, and #46 is complete. Production rollout remains separately gated by the verified restore and explicit release approval.

## Intended rollout order — only after gates clear

1. Apply the PR #44 database migration set, preserving the safe legacy 9-argument wrapper. Validate both overloads, pinned search paths, and service-role-only EXECUTE.
2. Apply PR #45 Telegram RPC security migration. Verify all targeted overloads have `search_path = pg_catalog, public`, no deprecated `auth.role()`, no anon/authenticated EXECUTE, and service_role EXECUTE.
3. Deploy current `telegram-receipt-confirm` together with its repository shared dependencies.
4. Deploy current `telegram-webhook` together with its repository shared dependencies.
5. Keep deployed gateway JWT settings and existing secrets unchanged unless a separately reviewed change requires otherwise. The webhook uses its Telegram secret-token validation; the receipt-confirm endpoint validates the user's bearer token.
6. Run the E2E matrix below with disposable Test identities first, then a tightly controlled Production smoke test only after the recovery gate and explicit release authorization.

## E2E acceptance matrix

| Scenario | Expected result |
|---|---|
| Web receipt, sufficient balance | Exactly one transaction; wallet debited once; pending receipt becomes confirmed |
| Web receipt, insufficient non-credit-card balance, user cancels | No transaction or wallet mutation |
| Web receipt, insufficient balance, user explicitly confirms | Exactly one transaction; wallet may become negative |
| Credit-card wallet receipt | No ordinary negative-balance confirmation prompt |
| Telegram receipt, sufficient balance | Atomic confirmation; exactly one transaction |
| Telegram receipt, insufficient balance | First confirm is rejected; bot offers explicit overdraft confirmation |
| Telegram overdraft cancel | No transaction or wallet mutation |
| Telegram overdraft confirm | Atomic confirmation with `p_allow_negative=true`; exactly one transaction |
| Retry after successful confirmation | Returns already-confirmed result and same transaction ID; no duplicate debit |
| Wrong user / wrong Telegram identity / wrong source | Rejected without mutation |
| Expired or cancelled receipt | Rejected without mutation |
| Invalid amount/date/category/wallet | Rejected without mutation |

Capture request/response evidence, transaction count, wallet before/after values, pending-receipt status, and function logs. Never use real customer receipts for test fixtures.

## Rollback and incident handling

- Do not roll back to Production `telegram-receipt-confirm` v3: its direct-write implementation is the known unsafe legacy behavior.
- If the new webhook must be rolled back, the 9-argument compatibility wrapper is designed to keep the old webhook from approving overdrafts. Confirm the wrapper remains present before any function rollback.
- Do not remove the 10-argument RPC or its wrapper while either deployed function may call it.
- Stop rollout on any duplicate transaction, double wallet debit, ownership mismatch, or unexpected RPC/grant state. Preserve logs and snapshots; do not attempt ad-hoc data repair.
- Any Production database rollback requires the separately verified restore path and an explicit incident plan.

## Current decision

**HOLD — source PRs are merged, but no Production writes, Edge Function deploys, or scheduler changes are authorized.** The existing archive is readable but has not passed isolated restore, and managed Auth/Storage recovery is incomplete. Continue safe Test validation and recovery preparation while this gate remains closed.
