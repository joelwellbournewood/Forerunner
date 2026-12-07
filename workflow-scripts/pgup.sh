#!/bin/bash
# Start a throwaway PostgreSQL 16 cluster for the state integration tests (port 55415).
set -e
D=/tmp/frbench/pg15
mkdir -p "$D"
chown postgres:postgres "$D"
if [ ! -f "$D/data/PG_VERSION" ]; then
  su postgres -s /bin/bash -c "/usr/lib/postgresql/16/bin/initdb -D $D/data -U fr --auth=trust >/dev/null"
fi
su postgres -s /bin/bash -c "/usr/lib/postgresql/16/bin/pg_ctl -D $D/data -o '-p 55415 -k $D -c listen_addresses=127.0.0.1' -l $D/log start"
sleep 2
su postgres -s /bin/bash -c "/usr/lib/postgresql/16/bin/createdb -h 127.0.0.1 -p 55415 -U fr frtest" || true
echo up
