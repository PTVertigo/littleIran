# Database backup and restore (REQ-4.5.4)

The production database is an Azure Database for PostgreSQL flexible server (PostgreSQL 16).

## Automated backups

Azure backs up the server automatically every day and encrypts the backups at rest. Each backup is kept for 7 days.

Checked in the Azure portal (server > Backup and restore) on 2026-12-03: 7 automated backups, one per day from 2026-11-27 to 2026-12-03, completed between about 20:41 and 20:45 UTC.

## Restoring an Azure backup

A restore creates a new server and leaves the original untouched.

1. In the Azure portal, open the server, then **Backup and restore**.
2. Choose **Fast restore** next to a backup, or **Restore** for a point in time.
3. Give the new server a different name and create it.
4. Under the new server's **Networking** page, allow your IP address.
5. Run the count query below against the new server and compare it with the original.
6. To recover from a real loss, set the web service's `DATABASE_URL` to the new server. After a test, delete the new server so it stops costing money.

## Manual backup and restore into a local database

Run from `server/` with the local database running (`docker compose up -d`). `<host>` and `<user>` are the production server's; the password is asked for and never typed into a command.

```bash
docker compose exec db pg_dump "host=<host> user=<user> dbname=littleiran sslmode=require" -Fc -f /tmp/littleiran.dump
docker compose exec db createdb -U littleiran littleiran_restore_test
docker compose exec db pg_restore -U littleiran -d littleiran_restore_test --no-owner --no-privileges /tmp/littleiran.dump
```

Count query, to run on both the original and the restored database:

```sql
SELECT (SELECT count(*) FROM users) AS users,
       (SELECT count(*) FROM businesses) AS businesses,
       (SELECT count(*) FROM events) AS events,
       (SELECT count(*) FROM forum_posts) AS posts,
       (SELECT max(name) FROM schema_migrations) AS latest_migration;
```

```bash
docker compose exec db psql -U littleiran -d littleiran_restore_test -c "<count query>"
```

The dump holds real account data. Remove it and the test database afterwards:

```bash
docker compose exec db dropdb -U littleiran littleiran_restore_test
docker compose exec db rm /tmp/littleiran.dump
```

## Test record

| Date | Test | Result |
|---|---|---|
| 2026-12-03 | Azure fast restore of the latest automated backup into a new server | Not completed: Azure refused to create the server (`RegionalAllocationFailed`, no capacity for the compute size in the region) |
| 2026-12-03 | Manual `pg_dump` of production, restored into a local PostgreSQL 16 database | Passed: no restore errors, and the counts matched production (below). Dump and test database removed afterwards |

| Database | users | businesses | events | posts | latest migration |
|---|---|---|---|---|---|
| Production | 2 | 16 | 15 | 24 | `005_forum_comments_flags.sql` |
| Restored copy | 2 | 16 | 15 | 24 | `005_forum_comments_flags.sql` |

The manual test shows that the production data can be backed up and restored. It does not exercise Azure's automated backups, so the Azure restore is still to be repeated when the region has capacity.

Backups should be restore-tested monthly, and before any risky database change.
