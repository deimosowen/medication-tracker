#!/bin/sh
set -eu
umask 077
# Both keys live in Docker volumes. Only the migration task can mount both.
create_key() {
  path="$1"
  if [ ! -s "$path" ]; then
    if [ -f "$PGDATA/PG_VERSION" ]; then
      echo 'Missing a database credential for an existing installation.' >&2
      exit 1
    fi
    od -An -N32 -tx1 /dev/urandom | tr -d ' \n' > "$path.new"
    [ "$(wc -c < "$path.new")" -eq 64 ]
    mv "$path.new" "$path"
  fi
}
create_key /run/db-admin/key
create_key /run/db-access/key
create_key /run/db-access/auth
chown postgres:"$APP_GID" /run/db-admin/key
chmod 0440 /run/db-admin/key
chown "$APP_UID:$APP_GID" /run/db-access/key /run/db-access/auth
chmod 0400 /run/db-access/key /run/db-access/auth
exec /usr/local/bin/docker-entrypoint.sh "$@"
