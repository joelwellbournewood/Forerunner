#!/bin/bash
# R2 spend watcher (read-only), copied from r1-watch.sh with the profile as first argument: the
# profile's cost_ledger total every 10 s; when it passes base + limit (limit = 1.5 x the item's own
# estimate, never a cap), writes logs/r2/watch-stop.flag and a log line, then exits 3. Also exits
# after max_min minutes. Usage: r2-watch.sh <fr-4|fr-4b> <base_usd> <limit_usd> <label> <max_min>
set -u
P=$1; BASE=$2; LIMIT=$3; LABEL=$4; MAXMIN=$5
case "$P" in fr-4|fr-4b) ;; *) echo "REFUSED: profile must be fr-4 or fr-4b" >&2; exit 2;; esac
LOG=/tmp/frbench/step4/logs/r2/watch-$LABEL.log
FLAG=/tmp/frbench/step4/logs/r2/watch-stop.flag
DB=/home/frp/$P/data/state.sqlite
cd /tmp
end=$(( $(date +%s) + MAXMIN*60 ))
echo "$(date -u +%FT%TZ) armed: $P base USD $BASE, limit USD $LIMIT (1.5 x estimate), label $LABEL, for $MAXMIN min; pid $$" >> "$LOG"
while [ "$(date +%s)" -lt "$end" ]; do
  u=$(runuser -u frp -- env -i PATH=/usr/bin:/bin python3 -I -c "import sqlite3,sys; c=sqlite3.connect('file:$DB?mode=ro',uri=True); print(c.execute('select coalesce(sum(usd_micro),0) from cost_ledger').fetchone()[0]/1e6)" 2>/dev/null)
  if [ -n "$u" ] && python3 -I -c "import sys; sys.exit(0 if float('$u')-float('$BASE') > float('$LIMIT') else 1)"; then
    echo "$(date -u +%FT%TZ) TRIGGERED: $P total USD $u, spend since arm $(python3 -I -c "print(round(float('$u')-float('$BASE'),6))") > limit $LIMIT ($LABEL)" | tee -a "$LOG" > "$FLAG"
    exit 3
  fi
  sleep 10
done
echo "$(date -u +%FT%TZ) expired after $MAXMIN min, last total USD ${u:-?}" >> "$LOG"
exit 0
