#!/bin/bash
# Stop and delete the throwaway PostgreSQL cluster.
D=/tmp/frbench/pg15
su postgres -s /bin/bash -c "/usr/lib/postgresql/16/bin/pg_ctl -D $D/data stop -m fast" || true
rm -rf "$D"
echo down
