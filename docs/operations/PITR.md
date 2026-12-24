# ResolveIQ Point-in-Time Recovery (PITR) Procedure

Required for multi-instance production deployments where `max_connections=100` could be exceeded by default pools at 3+ instances. PITR allows recovery to a specific point in time using WAL archiving.

## Prerequisites

- PostgreSQL 16 running
- `archive_mode=on` in `postgresql.conf`
- `archive_command` configured to copy WAL segments to S3 or a shared directory
- `wal_level=replica` (default in PG 16)
- Base backup taken with `pg_basebackup`

## 1. Configure WAL Archiving

Add to `postgresql.conf` on the primary:

```ini
wal_level = replica
archive_mode = on
archive_command = 'aws s3 cp %p s3://resolveiq-wal-archive/%f --region us-east-1'
# or for local shared storage:
# archive_command = 'cp %p /mnt/wal_archive/%f'
archive_timeout = 600
```

Restart PostgreSQL after changes.

## 2. Take a Base Backup

```bash
pg_basebackup -D /var/lib/postgresql/backup_base -Fp -Xs -P -R \
  -h localhost -U resolveiq -d resolveiq_staging
```

The `-R` flag writes `postgresql.auto.conf` with recovery settings (primary_conninfo, restore_command).

## 3. Configure Restore Command

Edit `postgresql.auto.conf` in the backup directory:

```ini
primary_conninfo = 'host=localhost port=5432 user=resolveiq password=...'
restore_command = 'aws s3 cp s3://resolveiq-wal-archive/%f %p --region us-east-1'
# or for local shared storage:
# restore_command = 'cp /mnt/wal_archive/%f %p'
recovery_target_time = '2026-12-24 15:30:00+00'  # point in time to recover to
recovery_target_action = 'promote'
```

## 4. Perform PITR

```bash
# 1. Stop the primary (if failing over)
systemctl stop postgresql

# 2. Copy base backup to the data directory
cp -r /var/lib/postgresql/backup_base/* /var/lib/postgresql/data/

# 3. Create recovery signal file
touch /var/lib/postgresql/data/recovery.signal

# 4. Start PostgreSQL
systemctl start postgresql

# 5. Monitor recovery
tail -f /var/log/postgresql/postgresql-16-main.log
# Look for: "database system is ready to accept read only connections"
# Then: "recovery stopping before ... recovery target reached"
# Then: "database system is ready to accept connections"
```

## 5. Verify Recovery

```bash
# Check that data exists up to the recovery target
psql -h localhost -U resolveiq -d resolveiq_staging -c "
  SELECT count(*) FROM \"Incident\";
  SELECT max(createdAt) FROM \"Incident\";
"

# Verify no data after the recovery point
psql -h localhost -U resolveiq -d resolveiq_staging -c "
  SELECT count(*) FROM \"Incident\" WHERE createdAt > '2026-12-24 15:30:00+00';
"
# Expected: 0 rows
```

## 6. Known Limitations

- PITR needs WAL archiving configured BEFORE the failure (not retroactive)
- Recovery target time precision depends on `archive_timeout` (default 600s in this procedure)
- Requires sufficient disk space for base backup + WAL archive
- Not tested on staging (needs managed PostgreSQL with WAL access)

## Alternative: pg_dump + pg_restore

For simpler backup/restore without PITR:

```bash
# Backup
pg_dump -h localhost -U resolveiq -Fc -f backup.dump resolveiq_staging

# Restore into scratch database
createdb -h localhost -U resolveiq resolveiq_scratch
pg_restore -h localhost -U resolveiq -d resolveiq_scratch backup.dump

# Verify
node scripts/restore-verify.mjs --env-file .env.staging
```