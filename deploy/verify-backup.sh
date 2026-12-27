#!/bin/sh
# Pipe into a PostgreSQL container during a quiet maintenance window.
# Copy the resulting archive to protected storage before replacing the container.
set -eu
umask 077
export PGHOST=/var/run/postgresql PGUSER=postgres
PGPASSWORD="$(cat /run/db-admin/key)"
export PGPASSWORD
archive=/tmp/journal-verified.dump
test ! -e "$archive" || { echo 'Copy the previous verified archive out of the container first.' >&2; exit 1; }
scratch="$(mktemp -d /tmp/journal-check.XXXXXXXX)"
db="journal_restore_$(tr -d '-' < /proc/sys/kernel/random/uuid)"
created=0
cleanup() {
  if [ "$created" -eq 1 ]; then dropdb "$db"; fi
  rm -f "$scratch"/before "$scratch"/rows "$scratch"/after "$scratch"/journal.dump
  rmdir "$scratch"
}
trap cleanup EXIT
# Compare every table including versions, account metadata and existing snapshots.
fingerprints() {
  tables="$(psql -X -qAt -v ON_ERROR_STOP=1 -d "$1" -c "SELECT tablename FROM pg_tables WHERE schemaname='journal' ORDER BY tablename")"
  test -n "$tables"
  for table in $tables; do
    case "$table" in *[!a-z_]*|'') exit 1 ;; esac
    printf '%s\n' "$table"
    psql -X -qAt -v ON_ERROR_STOP=1 -d "$1" -c "COPY (SELECT row_to_json(t)::text COLLATE \"C\" AS payload FROM journal.$table t ORDER BY 1) TO STDOUT" > "$scratch/rows"
    sha256sum < "$scratch/rows"
    rm -f "$scratch/rows"
  done
}
fingerprints journal > "$scratch/before"
pg_dump -Fc -d journal -f "$scratch/journal.dump"
createdb -T template0 "$db"
created=1
pg_restore --exit-on-error --single-transaction --dbname="$db" "$scratch/journal.dump"
fingerprints "$db" > "$scratch/after"
cmp -s "$scratch/before" "$scratch/after" || { echo 'Contents differ or journal changed during backup.' >&2; exit 1; }
mv "$scratch/journal.dump" "$archive"
chmod 600 "$archive"
echo 'Verified restored copy of all journal tables.'
exit 0
