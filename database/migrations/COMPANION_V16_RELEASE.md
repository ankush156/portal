# Companion v16 integration and release runbook

## Scope

The original Portal React application and FastAPI service are the implementation, not an iframe or standalone HTML demo. The migration reuses the existing user, hierarchy, question, mock, test, and attempt tables. It adds seven Companion tables and extends the five existing Companion tables; IDs, prior attempt rows and question IDs are preserved.

The branch contains native React components for plan cards and pinning; the date-browsable Today's Plan with nested blocks; individual and global calendars; the shared block and mock editor; private activity progress; Mock Start/Resume, server-scored submissions, immutable papers and reattempts; and the analytics view. The existing compiled React bundle is built from those sources.

**Bulk/Paste JSON:** the supplied standard JSON object or array (four explicit a–d options, source, hierarchy and text explanation) is validated on save. Existing question IDs are reused when the canonical stem and options/key match; conflicting existing records are never overwritten. Only server-validated question IDs are stored in the scheduled batch, not raw answer JSON. No sample or generated content is imported.

## Local verification

- `python -m compileall database routes schemas`
- `cd frontend-react && npm ci && npm run build`
- The four `scripts/test_companion_v16_*.py` database suites require an empty, disposable database named `companion_test*` via `COMPANION_TEST_DSN`. Never run them against production or a populated staging database. The additive migration, identity/archive/version, progress, recurring series, backlog, and scheduled mock paths were also exercised against isolated PostgreSQL-compatible PGlite with the existing database schema.
- `COMPANION_REACT_BUILD=frontend-react/dist COMPANION_CHROMIUM=/path/to/chromium python scripts/test_companion_v16_react.py` runs a Chromium integration smoke test with a fully synthetic API fixture. This verifies React interactions without contacting the live database or services.

## Staging gate (required before production)

1. Confirm the repository branch and commit intended for staging, and use a separate Supabase/PostgreSQL staging project and a separate Portal/Render staging service. Do not point this branch at the live service by accident.
2. Set `PORTAL_STAGING_PROJECT_REF` to the staging reference, `APPLY_COMPANION_MIGRATION=1`, the matching `DATABASE_URL` (session pooler), `SUPABASE_URL` and public `SUPABASE_ANON_KEY`. The guarded startup refuses mismatched/production connection strings before initialization and applies the additive migration after the baseline. Never include secrets in Git.
3. Take a backup of the existing deployed schema/data before migration. Compare actual staging schema against the checked-in baseline and identify any newer migrations already present. The SQL is additive; review the actual migration plan, constraints, available storage, and RLS/service role behavior.
3. Apply `001_companion_v16.sql` to staging in the migration transaction. Confirm the seven tables, indexes, foreign keys and existing row counts; repeat safely to check migration idempotency if staging is disposable. Confirm existing question/test/attempt APIs remain functional. Verify permissions with separate owner/editor/viewer accounts, including raw Supabase client access denial. Do not use live users' credentials or private answer data as test fixtures.
4. Deploy the integration branch and execute the end-to-end tests against the **actual** staging FastAPI/Supabase service: create draft with zero questions; save/reorder/stale edit; shared permission and member isolation; recurrence and rescheduling; collapsible UI; mock unlock at parent start, resume and expiration, custom marks, immutable question/option snapshots, idempotent submission, reattempt; analysis, date navigation, and refresh/route restoration. Include normal Portal tests/PYQ regression.
5. Review the results with the owner, including any differences from the approved demo. Only after staging is verified and the intermediate review accepted, apply the migration to the production database before releasing the matching React/FastAPI branch.
6. Verify production health, ordinary Portal routes and Companion with a permitted test account. Existing live data must be preserved. If deploy fails, revert the application to its last known-good commit while retaining the additive migration and its new history; never drop new tables or lose recorded mock attempts as part of a rollback.

No production schema, service, or main-branch changes have been performed by this integration branch.
