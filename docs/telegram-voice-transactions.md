# Telegram Voice-to-Transaction Assistant

## Architecture

The existing `telegram-webhook` remains the only bot webhook. It authenticates Telegram requests with `TELEGRAM_WEBHOOK_SECRET`, resolves the Telegram sender through the existing `telegram_connections` link, and uses the existing service-role Supabase client only inside the Edge Function.

Voice/audio messages are downloaded through Telegram's Bot API, bounded to 8 MB, and transcribed/extracted server-side using the same Gemini endpoint and existing `AI_PROVIDER_API_KEY` configuration used by receipt extraction. Supported language instructions include Tamil, English, Tanglish and mixed Tamil-English. The original transcription is stored on the pending draft. Voice drafts now expose a direct existing-category picker, and confirmation is blocked until a category owned by the linked user with the matching income/expense type is selected.

Drafts are stored separately in `telegram_pending_voice_transactions`; they are not financial transactions and do not contribute to balances or reports. The table has RLS enabled and no direct anon/authenticated table privileges. Telegram callback handlers scope reads and updates to both the linked Expensa user and Telegram user. The SECURITY DEFINER confirmation RPC is executable only by `service_role`, locks the draft and wallet, validates ownership and financial fields, inserts the transaction and updates the wallet atomically.

## Existing server secrets

No new secret is introduced. The existing Edge Function secret `AI_PROVIDER_API_KEY` is used for Gemini speech transcription and extraction. Keep it server-side; do not add a `VITE_` variable. Existing `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` remain unchanged.

## Test-first deployment checklist

1. Apply the six voice migrations to Expensa-Test in timestamp order:
   - `20270101045732_telegram_voice_transaction_drafts.sql`
   - `20270101045839_fix_voice_confirmation_expiry.sql`
   - `20270101050223_voice_overdraft_explicit_confirmation.sql`\n   - `20270101050454_telegram_voice_rate_limit.sql`
   - `20270101051624_index_telegram_pending_voice_transaction_fk.sql`
   - `20270101052528_voice_confirmation_null_type_guard.sql`
2. Confirm the table has RLS enabled, no anon/authenticated access, and service-role access only.
3. Confirm `claim_telegram_voice_request(uuid, bigint, bigint)` is SECURITY DEFINER, service-role-only, and serializes a maximum of five voice requests per Telegram account per minute. Confirm `confirm_telegram_voice_transaction(uuid, uuid, bigint)` is SECURITY DEFINER, checks the service-role JWT, and has EXECUTE revoked from PUBLIC/anon/authenticated.
4. Deploy the updated `telegram-webhook` to Expensa-Test only, preserving `verify_jwt = false` only where the existing Telegram webhook gateway requires it and retaining the Telegram webhook secret check in the handler.
5. Verify the existing `AI_PROVIDER_API_KEY` secret exists in Expensa-Test without displaying or copying its value.
6. Test Tamil, English, Tanglish, mixed speech, audio download errors, missing details, wallet selection, category edits, date/amount/type edits, cancel, expiry, duplicate callback, concurrent confirmation, overdraft approval and cross-user callbacks.
7. Run the full receipt and Telegram regression suite. Verify a pending draft does not change wallet balances or transaction totals; a confirmed draft creates exactly one transaction and adjusts its wallet exactly once.
8. Do not deploy to Production until all automated and authenticated end-to-end tests pass and a reviewed release decision is made.

## Receipt and category behaviour

Telegram receipt photos continue through the existing OCR/extraction pipeline. OCR first matches the linked user's existing expense categories. If no category matches and the receipt has a positive amount plus merchant or item evidence, Gemini may propose one specific new category. The server validates the proposed name and calls the service-role-only `create_ai_category_safe` RPC, which scopes creation to the linked user, serializes concurrent requests with an advisory lock, and relies on a normalized unique index to prevent duplicates. Generic names and weak/incomplete receipt evidence are rejected. If creation fails, the receipt remains reviewable and the user can select an existing category manually. The preview labels newly created categories as AI Created, and saving still requires the user's explicit Confirm action. Category IDs are checked against the linked user and expense type before saving.

## Current implementation limits

The current branch is still a draft. Atomic database confirmation, explicit overdraft approval, null transaction-type rejection, atomic per-Telegram-user rate limiting (5 voice requests/minute), preview/edit/cancel/confirm callbacks, paginated multi-wallet selection, and `/cancel` support for pending voice drafts have been implemented. The updated webhook was deployed to Expensa-Test for initial validation and subsequently deployed to Expensa Production as version 14 after explicit user approval. Production financial records were not modified during rollout. Latest Web CI and Android debug APK CI passed before the existing-category/receipt category changes; CI for the latest category-selection commits must be rechecked. Full voice-specific concurrency/replay tests, authenticated Telegram end-to-end validation, and real Tamil/English/Tanglish recordings are not yet accepted. The existing main Telegram bot is used; no separate Test bot is required. No Production migration or Edge Function deployment is authorized by this document.
