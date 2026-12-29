# Expensa-Test database backup and isolated restore runbook

**Target:** Expensa-Test only — project ref `regakrllhpzmoqcpkild`.  
**Production:** read-only; do not use its database URL, project ref, or credentials in this procedure.  
**Status:** Procedure prepared; no dump or restore has been run.

## Why this is required

The Supabase organization is on the Free plan. Supabase's current backup guidance recommends regular CLI exports for Free projects. The CLI dump excludes Supabase-managed schemas (including `auth` and `storage`) and extension schemas; the default dump is schema-only and does not include data or custom roles. Storage object bytes are not included in database backups. A successful dump is not a restore test.

Official references:
- [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups)
- [Supabase CLI `db dump`](https://supabase.com/docs/reference/cli/supabase-config)
- [Backup and Restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)

## Preconditions

1. Work from a trusted Windows machine with current Supabase CLI and Docker Desktop installed.
2. Check the CLI version and discover exact local syntax first:
   ```powershell
   supabase --version
   supabase db dump --help
   supabase db restore --help
   ```
   If `db restore` is not available, stop and follow the current Supabase restore documentation; do not improvise a restore command.
3. Obtain the **Expensa-Test** database connection string from its Supabase Dashboard → Connect. Prefer direct connection if IPv6 is available; otherwise use the Session pooler connection string. Never paste the connection string or password into ChatGPT, GitHub, tickets, screenshots, or logs.
4. Confirm the target by inspecting the connection host/user locally. For a direct host, it should identify `regakrllhpzmoqcpkild`; for a pooler, confirm the database username embeds the same project ref. Do not proceed if the identity is ambiguous.
5. Prepare an encrypted, access-restricted backup location outside the Git repository and a separate disposable restore target. Never restore into Production or over the source Test project.

## Create protected backup files (PowerShell)

The following pattern reads the connection string as a secure prompt, avoids putting its literal value in shell history, and keeps outputs outside the repository. Review the current CLI help before using the documented `--remote` flag.

```powershell
$ErrorActionPreference = 'Stop'
$secureUrl = Read-Host 'Paste the Expensa-Test database connection string (input is hidden)' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureUrl)
try {
  $env:SUPABASE_DB_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  $secureUrl.Dispose()
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupDir = Join-Path $env:USERPROFILE "ExpensaBackups\Test-$stamp"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null

# Confirm the target identity locally before any dump.
# Do not print the full URL; inspect only host and username/ref.
$uri = [Uri]$env:SUPABASE_DB_URL
if ($uri.Host -eq 'db.regakrllhpzmoqcpkild.supabase.co') {
  'Target host matches Expensa-Test.'
} elseif ($uri.UserInfo -match 'postgres\.regakrllhpzmoqcpkild') {
  'Target pooler username matches Expensa-Test.'
} else {
  throw 'Connection target is not positively identified as Expensa-Test. Stop.'
}

supabase db dump --remote="$env:SUPABASE_DB_URL" --role-only --file (Join-Path $backupDir 'roles.sql')
if ($LASTEXITCODE -ne 0) { throw 'Role dump failed.' }

supabase db dump --remote="$env:SUPABASE_DB_URL" --file (Join-Path $backupDir 'schema.sql')
if ($LASTEXITCODE -ne 0) { throw 'Schema dump failed.' }

supabase db dump --remote="$env:SUPABASE_DB_URL" --data-only --use-copy --file (Join-Path $backupDir 'data.sql')
if ($LASTEXITCODE -ne 0) { throw 'Data dump failed.' }

Get-FileHash (Join-Path $backupDir 'roles.sql'), (Join-Path $backupDir 'schema.sql'), (Join-Path $backupDir 'data.sql') -Algorithm SHA256 |
  Format-Table Path, Hash -AutoSize

# Clear the environment variable promptly; never echo it.
Remove-Item Env:SUPABASE_DB_URL
$uri = $null
```

If your CLI version rejects a flag or prints a `Target:` line that does not match Expensa-Test, stop. Do not retry against a guessed target. Keep the three SQL files encrypted at rest and upload/store them only in a private backup location with restricted access. Never commit them to Git.

## Separate Storage backup

Supabase database dumps exclude the managed `storage` schema and do not contain uploaded object bytes. Therefore:

1. Export a read-only inventory of the private `expensa-media` bucket: object path, size, content type, created/updated timestamps, and owner metadata where available. Protect this inventory as sensitive data.
2. Download each object through the authenticated Supabase Storage API/CLI using an authorized Test administrator. Preserve exact object paths and verify SHA-256 hashes.
3. Store object bytes and inventory encrypted alongside the database backup, but outside Git.
4. Do not delete or alter source objects as part of backup verification.
5. Record the bucket's private setting, 5 MiB limit, JPEG/JPG/PNG/WebP allowlist, and owner-folder policies separately; these settings/policies are not a substitute for the object bytes.

## Isolated restore drill

1. Provision/use a separate disposable Supabase project or local Supabase stack. It must not be Production and must not be the source Test project.
2. Review the target project identity and plan tier/cost before provisioning. Do not create a paid project without explicit cost approval.
3. Follow the current official restore guide and CLI help for the installed version. Restore roles, schema, and data in the supported order; review default privileges before restore because the target's default grants can be broader than the source dump.
4. Recreate required Supabase-managed configuration separately: Auth providers/settings (without copying production secrets), Storage bucket configuration and policies, Edge Functions, secrets, webhooks, and scheduled jobs. Do not copy live tokens or production credentials into the disposable target.
5. Restore Storage objects separately through Storage API, preserving paths; verify object count and SHA-256 hashes.
6. Compare source vs restored schema objects, migration history, key table row counts, constraints, indexes, RLS policies, function definitions/privileges, and representative data invariants. Validate login only with disposable identities created in the restore target.
7. Run the app's unit/build suite and controlled authenticated read/write/negative-path tests against the isolated target only.
8. Record timings, warnings, missing managed configuration, data-count differences, and exact CLI versions. Keep the backup until an independent reviewer signs off.

## Acceptance criteria

- [ ] Three database dumps (roles, schema, data) created successfully from confirmed Expensa-Test target.
- [ ] SHA-256 hashes recorded; encrypted off-site copy confirmed.
- [ ] Storage object inventory and object bytes separately exported and hash-verified.
- [ ] Restore completed into a separate isolated target, never Production/source Test.
- [ ] Schema, data counts, constraints, RLS, function grants and Storage lifecycle checks reconciled.
- [ ] Restore limitations and recovery time documented and independently reviewed.

**Current result: BLOCKED / NOT VERIFIED.** This runbook does not constitute a backup. Until the dumps and isolated restore are actually performed and verified, backup/restore remains a Phase 1 release blocker.
