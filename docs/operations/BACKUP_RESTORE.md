# Backup, restore and disaster recovery (RTO/RPO)

- Date: 2026-12-22
- Scope: PostgreSQL data, the single source of truth for ResolveIQ state. Uploaded
  attachments live on disk/S3 and need their own copy in the same backup job.

## Measured on this host (2026-12-22)

| Step | Command | Measured |
|---|---|---|
| Backup | `node scripts/backup-db.mjs <dir>` (custom-format `pg_dump`) | **1 s**, 804,931 bytes |
| Restore + row-count verify | `node scripts/restore-verify.mjs` (restores into `resolveiq_restore*`, compares key tables, drops it) | **7.4 s**, all tables identical |
| Source database size | `pg_database_size` | 17 MB |

These are real measurements against the development dataset, not a capacity claim: the dump
was ~0.8 MB of data for a 17 MB database. Restore time grows with data volume and disk speed,
so re-run the drill against a production-sized copy before quoting an RTO to stakeholders.

## Targets

- **RPO (recovery point objective):** with the documented daily dump, **≤ 24 h** of lost writes.
  With WAL archiving / continuous archiving enabled, minutes. The platform currently ships
  logical dumps (`pg_dump -Fc`), not PITR.
- **RTO (recovery time objective):** measured restore+verify is ~7 s for this dataset; the
  documented operational target is **≤ 30 min** including provisioning a clean database,
  restoring the dump, re-pointing the API and validating health (`/health` shows
  `database:up`).

## Procedure

1. Take or locate the latest dump: `node scripts/backup-db.mjs` (never commit dumps; the
   `backups` directory is gitignored).
2. Restore into a clean database: `pg_restore -d <db> <file>`.
3. Verify: `node scripts/restore-verify.mjs` (refuses to touch a non-scratch database).
4. Re-point the API `DATABASE_URL` at the restored database and check `/api/v1/health`.
5. Run `prisma migrate deploy` only if the dump predates the current schema.

## Retention and automation

- The backup CLI supports local pruning: set `BACKUP_KEEP=<n>` on `node scripts/backup-db.mjs`
  to keep only the newest `n` files produced by the tool in the output directory (unrelated
  files are never touched). The pure selection logic is unit-tested in
  `scripts/lib/backup.test.mjs`.
- Keep at least daily dumps for 30 days plus one monthly copy, off-host (use `BACKUP_KEEP=30`
  for a daily directory plus a monthly copy to object storage, or a bucket lifecycle policy).
  The retention service (`apps/api/src/common/retention.service.ts`) prunes application rows,
  not backup files, so off-host rotation remains a deployment responsibility.
- Automated verification:
  - the CI `build` job runs `node scripts/restore-verify.mjs` against a seeded PostgreSQL service
    on every push/PR, so a broken backup/restore path fails the build;
  - `.github/workflows/backup-verify.yml` runs the same restore drill plus a three-dump
    retention-rotation smoke nightly (02:00 UTC) and on demand.
- A backup is not considered good until a restore of it has passed. Both CI jobs use scratch
  databases only; staging/production drills still need to be executed on the real host.
