#!/bin/bash
# R1 part B spend watcher (read-only): fr-4 cost_ledger total every 15 s; when it passes
# base + limit (limit = 1.5 x the item's estimate), writes logs/r1/watch-stop.flag and a log line,
# then exits. Also exits after max_min minutes. Usage: r1-watch.sh <base_usd> <limit_usd> <label> <max_min>
set -u
BASE=$1; LIMIT=$2; LABEL=$3; MAXMIN=$4
LOG=/tmp/frbench/step4/logs/r1/watch-$LABEL.log
FLAG=/tmp/frbench/step4/logs/r1/watch-stop.flag
DB=/home/frp/fr-4/data/state.sqlite
cd /tmp
end=$(( $(date +%s) + MAXMIN*60 ))
echo "$(date -u +%FT%TZ) armed: base USD $BASE, limit USD $LIMIT (1.5 x estimate), label $LABEL, for $MAXMIN min; pid $$" >> "$LOG"
while [ "$(date +%s)" -lt "$end" ]; do
  u=$(runuser -u frp -- env -i PATH=/usr/bin:/bin python3 -I -c "import sqlite3,sys; c=sqlite3.connect('file:$DB?mode=ro',uri=True); print(c.execute('select coalesce(sum(usd_micro),0) from cost_ledger').fetchone()[0]/1e6)" 2>/dev/null)
  if [ -n "$u" ] && python3 -I -c "import sys; sys.exit(0 if float('$u')-float('$BASE') > float('$LIMIT') else 1)"; then
    echo "$(date -u +%FT%TZ) TRIGGERED: fr-4 total USD $u, spend since arm $(python3 -I -c "print(round(float('$u')-float('$BASE'),6))") > limit $LIMIT ($LABEL)" | tee -a "$LOG" > "$FLAG"
    exit 3
  fi
  sleep 15
done
echo "$(date -u +%FT%TZ) expired after $MAXMIN min, last total USD ${u:-?}" >> "$LOG"
exit 0
