#!/usr/bin/env bash
# Restores a backup made by scripts/backup.sh into a NEW database, then checks the ledger balances.
#
#   RESTORE_ADMIN_URL=postgres://postgres:...@host:5432/postgres  scripts/restore.sh backups/seds-20261214T020000Z.dump seds_restored
#
# The roles (seds_owner, seds_app, seds_platform) must already exist on the
# target server (pnpm db:bootstrap creates them). Restore into a new database,
# verify it, then point DATABASE_URL* at it; never restore over the live one.
# PG_BIN (optional) picks the client binaries; they must match the server's major version.
set -euo pipefail
: "${RESTORE_ADMIN_URL:?set RESTORE_ADMIN_URL}"
file="${1:?backup file}"
db="${2:?target database name}"
[[ "$db" =~ ^[a-z_][a-z0-9_]*$ ]] || { echo "invalid database name" >&2; exit 2; }
"${PG_BIN:+$PG_BIN/}psql" "$RESTORE_ADMIN_URL" -v ON_ERROR_STOP=1 -qc "CREATE DATABASE $db OWNER seds_owner"
# Same server and credentials, other database (the admin URL must end in /<database>).
target="${RESTORE_ADMIN_URL%/*}/$db"
"${PG_BIN:+$PG_BIN/}pg_restore" --exit-on-error --dbname="$target" "$file"
# Every journal entry must still balance.
"${PG_BIN:+$PG_BIN/}psql" "$target" -v ON_ERROR_STOP=1 -qAt -c "select 'unbalanced entries: ' || count(*) from (select entry_id from journal_line group by entry_id having sum(debit) <> sum(credit)) x"
