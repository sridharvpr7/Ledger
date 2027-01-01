# Expensa-Test Supabase advisor snapshot — 2027-01-01

Project: `regakrllhpzmoqcpkild`. Read-only advisor calls; no database changes.

## Security advisor

- INFO: five RLS-enabled tables have no policies: two in `expensa_private` (`challenge_deletion_authorizations`, `financial_payment_authorizations`) and three service-managed public tables (`telegram_pending_voice_transactions`, `telegram_processed_updates`, `telegram_voice_rate_limits`). The three public tables were independently confirmed to have no anon/authenticated table privileges. Review/retain as service-only rather than adding client policies.
- WARN: seven public SECURITY DEFINER RPCs are executable by authenticated users: `apply_financial_payment`, `apply_goal_contribution` (legacy overload), `apply_loan_adjustment`, `apply_saving_challenge`, `delete_empty_goal`, `delete_saving_challenge`, and `edit_financial_record`. These may be intentionally authenticated RPCs, but each function's owner checks, argument validation, pinned search_path, and exact grants must be reviewed. Do not blanket-revoke; that could break supported app workflows. Catalog check found all 27 public SECURITY DEFINER functions had pinned search_path.
- WARN: Supabase Auth leaked-password protection is disabled. Enable through the Test Auth security settings, then validate password rejection with a disposable account.
- No policy expressions using deprecated `auth.role()` were found.

## Performance advisor

- 23 indexes were reported unused at this observation time. This is not proof they are redundant: this is a new/low-volume Test environment and workload statistics may not represent production. Do not drop indexes solely from this advisory; compare query plans and real workload before any removal.

## Current Test / Production catalog counts

Read-only aggregate queries on both projects returned:

| Catalog item | Expensa-Test | Production |
|---|---:|---:|
| Public tables | 35 | 35 |
| Public columns | 383 | 383 |
| Public foreign keys | 51 | 51 |
| Public policies | 36 | 36 |
| Public indexes | 108 | 126 |

Equal counts do not prove definition parity. Production has 18 more public indexes; compare exact definitions and validity before declaring schema parity. Migration histories also remain distinct (80 Test records; 72 Production records) and must not be replayed across environments.

## Release disposition

Phase 1 remains PARTIAL until the seven authenticated SECURITY DEFINER RPCs are reviewed against the intended app call paths, leaked-password protection is enabled/tested, default ACL hardening is resolved or formally accepted, migration source/history drift is reconciled, and verified DB + Storage backup/restore is completed.
