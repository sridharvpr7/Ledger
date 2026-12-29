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

## Critical CLI target safety finding

The tracked repository `supabase/config.toml` currently declares:

```toml
project_id = "mjtibponumrybuddbtph"
```

That ID is Expensa Production, not Expensa-Test (`regakrllhpzmoqcpkild`). Therefore, a bare Supabase CLI command that relies on this linked project configuration could target Production.

**Safety action:** Do not run bare `supabase db push`, `supabase migration up`, or `supabase functions deploy` from this checkout. Any future approved Test operation must explicitly target `regakrllhpzmoqcpkild` and verify the target immediately beforehand. Production remains read-only. The config file was not changed in this audit because it may be intentionally used for a deployment workflow and changing it without reviewing all deployment automation could create a different failure.

## Required follow-up

1. Trace the source caller of `/functions/v1/telegram-link`; verify whether it is stale or whether a function needs to be implemented/deployed to Test.
2. Run account deletion E2E only with a newly authorized disposable Test identity, verifying database cascade and Storage cleanup, then confirming the deleted user cannot authenticate.
3. Exercise `delete-account` partial-failure and retry behavior in Test without touching primary accounts.
4. Add an explicit Test project-ref guard to local operational scripts/CI before any database or Edge Function deployment.
5. Verify `amfi-nav-sync` and `telegram-webhook` deployment state and expected auth mode against the app's actual invocation paths.

**Result:** deployment-target safety risk documented; authenticated account-deletion and Telegram function E2E remain open. No Production changes were made.
