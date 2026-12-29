# Expensa Phase 1 — Test Edge Function and Deployment Target Audit

Assessment date: 2026-12-29
Scope: Expensa-Test project metadata, deployed Edge Function inventory, aggregate Edge Function request logs (last 24 hours), and tracked Supabase CLI configuration.
Safety: Read-only inspection. No function was deployed, no Auth account was changed, and no Production database operation was performed.

## Expensa-Test deployment inventory

- Test project `regakrllhpzmoqcpkild` reports `ACTIVE_HEALTHY`.
- The Supabase management API currently lists one deployed Edge Function:
  - `delete-account`, status ACTIVE, version 5, `verify_jwt=true`.
- Its deployed source was inspected. It requires POST, relies on gateway JWT verification, verifies the bearer token's issuer/role/subject, re-fetches the user through the Admin API, removes objects under that user's folder in the private `expensa-media` bucket, and only then deletes the Auth user.
- The implementation uses the service-role key only server-side. It does not accept a target user ID from the request body; the subject is derived from the verified caller token.
- Static source inspection is not a substitute for end-to-end account-deletion/cascade testing. The ordering also means a later Auth deletion failure can occur after that user's media has already been removed; retry and partial-failure recovery need explicit E2E coverage.

## Aggregate runtime observations

Supabase Edge Function logs were queried for the last 24 hours and grouped by route/status without retrieving user identifiers or request bodies:

| Route | HTTP status | Requests | Interpretation |
|---|---:|---:|---|
| `/functions/v1/delete-account` | 200 | 2 | Successful HTTP responses were recorded; this alone does not prove all related data and Storage cleanup was verified. |
| `/functions/v1/delete-account` | 401 | 5 | Unauthorized requests were rejected. |
| `/functions/v1/telegram-link` | 404 | 2 | The route was not found during the log window. |

The current deployed-function inventory does not list `telegram-link`. The tracked `supabase/config.toml` names `amfi-nav-sync` and `telegram-webhook`, but this is not evidence that either is currently deployed in Expensa-Test. The 404 route should be traced to its caller before deciding whether a function is missing or the route is obsolete.

## CLI target reconciliation and repository hygiene correction

The tracked `supabase/config.toml` contains `project_id = "mjtibponumrybuddbtph"`, which resembles the Production ref. However, current Supabase CLI documentation distinguishes the committed `config.toml` (local stack configuration) from the machine-local `.temp/` link state used to identify the linked remote project. The tracked `supabase/.temp/project-ref` and `linked-project.json` at audit time explicitly identified `regakrllhpzmoqcpkild` / `Expensa-Test`. Therefore, the earlier conclusion that the config line alone proved a bare CLI command would target Production was too strong and is corrected here.

The real repository hygiene issue was that Supabase CLI machine-local state was tracked in Git, contrary to current Supabase local-development guidance. The following safe repository-only cleanup was completed:
- Added `supabase/.temp/` and `supabase/.branches/` to `.gitignore`.
- Removed all nine tracked files under `supabase/.temp/` from GitHub. No remote Supabase project, schema, data, secrets, or local user's files were changed by these GitHub content commits.
- A fresh checkout is now intentionally unlinked; remote operations must explicitly link/target the intended project. Do not run any remote migration/deploy command until the target is confirmed. For Test, explicitly use project ref `regakrllhpzmoqcpkild`; Production remains read-only.

## Telegram function deployment gap

The frontend source `src/store/LedgerContext.tsx` invokes both `telegram-link` (create link token and test message) and `telegram-disconnect`. Their source files exist in the repository, but the live Expensa-Test Edge Function inventory currently lists only `delete-account` v5. The two logged `telegram-link` HTTP 404 responses are therefore consistent with a missing Test deployment, not an obsolete caller. The repository also contains `telegram-webhook` and other Telegram functions, but their presence in Git is not evidence they are deployed.

Deployment was not attempted because the connected Supabase tools do not expose a safe way to verify the required Telegram secret configuration, and the webhook requires a configured `TELEGRAM_WEBHOOK_SECRET` and `TELEGRAM_BOT_TOKEN`. Deploying only part of this flow would leave linking nonfunctional. No bot tokens or secret values were read or exposed.

## Required follow-up

1. Configure and deploy the complete Telegram function set to Test after confirming required secrets through a secure dashboard workflow; then test linking, webhook commands, disconnect, and bot delivery end-to-end.
2. Run account deletion E2E only with a newly authorized disposable Test identity, verifying database cascade and Storage cleanup, then confirming the deleted user cannot authenticate.
3. Exercise `delete-account` partial-failure and retry behavior in Test without touching primary accounts.
4. Add an explicit Test project-ref guard to local operational scripts/CI before any database or Edge Function deployment.
5. Verify `amfi-nav-sync` and `telegram-webhook` deployment state and expected auth mode against the app's actual invocation paths.

**Result:** tracked CLI state was removed from Git; CLI target assumptions were corrected; Telegram function deployment gap is confirmed. Authenticated account-deletion and Telegram E2E remain open. No Supabase project was changed.
