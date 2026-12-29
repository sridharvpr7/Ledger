# Expensa-Test Telegram deployment runbook

**Scope:** Expensa-Test only (`regakrllhpzmoqcpkild`). Production is read-only and must not be targeted.

## Current verified state

- Expensa-Test currently has only `delete-account` v5 deployed, with `verify_jwt=true`.
- Repository contains `telegram-link`, `telegram-disconnect`, and `telegram-webhook`; none is currently deployed to Test.
- Test logs previously recorded HTTP 404 for `/functions/v1/telegram-link`, consistent with the missing deployment.
- Repository `supabase/config.toml` currently declares Production project ID `mjtibponumrybuddbtph`. **Never run a deploy without an explicit Test project reference.** Do not run `supabase link`, `supabase db push`, or a deployment command that relies on the config's default project.
- This runbook is preparation only. No secrets were read, created, or changed, and no function was deployed.

## Function security model

| Function | Gateway JWT | Function-level checks |
|---|---|---|
| `telegram-link` | Must remain enabled (default `true`) | Calls Supabase `auth.getUser(jwt)`; scopes operations to authenticated user |
| `telegram-disconnect` | Must remain enabled (default `true`) | Calls Supabase `auth.getUser(jwt)`; scopes cleanup to authenticated user |
| `telegram-webhook` | Must be disabled (`false`) | Requires POST and validates Telegram's `x-telegram-bot-api-secret-token` header against `TELEGRAM_WEBHOOK_SECRET` before processing |

The webhook helper fails closed when `TELEGRAM_WEBHOOK_SECRET` is missing. It also requires `TELEGRAM_BOT_TOKEN`. The link function needs the bot token and optionally reads `TELEGRAM_BOT_USERNAME`. The shared helper uses platform-provided `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`; never put these values in client code or this document.

## Secret readiness gate

Before deployment, an authorized project administrator must verify in the **Expensa-Test** Supabase Dashboard → Edge Functions → Secrets that:

- `TELEGRAM_BOT_TOKEN` exists and belongs to the intended Test bot.
- `TELEGRAM_WEBHOOK_SECRET` exists, is a strong Telegram-compatible secret token, and is the exact value configured in the bot webhook registration.
- `TELEGRAM_BOT_USERNAME` is set if the UI should generate a clickable bot deep link (optional).
- Platform-managed `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are available to the functions.

Do not paste or send secret values in chat, issue comments, PRs, logs, screenshots, or Git. Do not infer that a secret exists from a function source file. The connected Supabase tools do not provide a safe secret-presence check, so deployment must remain blocked until the administrator verifies names/presence in the Test Dashboard.

## Controlled deployment sequence

After the secret readiness gate is confirmed, deploy each function with an explicit Test target:

```powershell
supabase functions deploy telegram-link --project-ref regakrllhpzmoqcpkild
supabase functions deploy telegram-disconnect --project-ref regakrllhpzmoqcpkild
supabase functions deploy telegram-webhook --project-ref regakrllhpzmoqcpkild --no-verify-jwt
```

Keep the JWT verification defaults for the two user-facing functions. The webhook is the only function using `--no-verify-jwt`, because it performs its own Telegram secret-header authentication. Never use `--no-verify-jwt` for link or disconnect.

Register the webhook URL for the Test project:
`https://regakrllhpzmoqcpkild.supabase.co/functions/v1/telegram-webhook`.
Use Telegram Bot API `setWebhook` with the Test webhook secret supplied securely from the administrator's secret manager. Never include the actual secret in command history, chat, or this repository. Confirm the configured webhook URL and that Telegram reports no pending configuration error without printing the secret.

## Post-deployment verification

1. Confirm Test function inventory lists all three functions and expected JWT settings.
2. From a controlled disposable/secondary Test account, create a link token; verify it is single-use and expires as designed.
3. Link only the intended Test Telegram identity; confirm the connection belongs to the same Test account.
4. Verify `/help`, `/balance`, and `/recent` return only the linked Test user's data.
5. Verify a webhook POST with a missing/incorrect secret receives HTTP 403 and causes no database mutation.
6. Verify a valid Telegram webhook command is acknowledged and replayed `update_id` is not processed twice.
7. Verify disconnect removes only that Test user's Telegram connection and pending link/action records.
8. Inspect logs for errors and ensure no bot token, webhook secret, access token, or private receipt data is logged.
9. Re-run Test security/health advisors and record the outcome. Confirm Production function inventory and data are unchanged.

Do not use a primary/personal account for destructive tests. Do not test financial writes unless the test account and rollback plan are explicitly controlled. Do not claim Telegram E2E complete until all steps pass.

## Current decision

**BLOCKED — awaiting secure confirmation that the required Telegram secrets are present in Expensa-Test.** No partial deployment is recommended. Production must remain untouched.
