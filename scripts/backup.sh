#!/usr/bin/env bash
# Backs up the ERP database to a compressed, timestamped file and prunes old backups.
#
#   BACKUP_DATABASE_URL=postgres://seds_owner:...@host:5432/seds  BACKUP_DIR=/backups  BACKUP_RETENTION_DAYS=30  scripts/backup.sh
#
# Uses the schema owner (or any role that can read every table). The dump is a
# pg_dump custom-format archive: restore it with scripts/restore.sh.
# PG_BIN (optional) picks the client binaries; they must match the server's major version.
set -euo pipefail
: "${BACKUP_DATABASE_URL:?set BACKUP_DATABASE_URL}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION="${BACKUP_RETENTION_DAYS:-30}"
mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$BACKUP_DIR/seds-$stamp.dump"
tmp="$file.partial"
"${PG_BIN:+$PG_BIN/}pg_dump" --format=custom --compress=6 --dbname="$BACKUP_DATABASE_URL" --file="$tmp"
# Check the archive is readable before keeping it.
"${PG_BIN:+$PG_BIN/}pg_restore" --list "$tmp" > /dev/null
mv "$tmp" "$file"
find "$BACKUP_DIR" -name 'seds-*.dump' -type f -mtime +"$RETENTION" -delete
echo "$file"
