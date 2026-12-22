#!/usr/bin/env bash
# R2-06 Variant B on fr-4b (route (i)): Start the long guide task with the 'Session budget (CHF)'
# field emptied, start the monitor and a spend watcher, wait for the task's first ledger row, then
# lower the monthly cap to this month's spend + CHF 0.02 (rounded up to the centime) through
# Settings (r2-setting.cjs). Everything is logged to logs/r2/partB.log.
set -u
D=/tmp/frbench/step4/drive; L=/tmp/frbench/step4/logs
export S4_PROFILE=/home/frp/fr-4b S4_RUN=r2
cd "$D"
TASK=01a29d51-eda7-7761-a21a-dcd598a1a633
B0=$(bash r2-ledger.sh fr-4b show | head -1 | sed -nE 's/.*cost_ledger USD ([0-9.]+) CHF ([0-9.]+) rows ([0-9]+).*/\1 \2 \3/p')
read U0 C0 N0 <<<"$B0"
echo "$(date -u +%FT%T.%3NZ) R2-06 start: fr-4b ledger USD $U0 CHF $C0 rows $N0" | tee -a $L/r2/partB.log
START_EST=0.3 START_EMPTY=1 timeout 200 /opt/node22/bin/node r2-start.cjs r206-s1 r206 2>&1 | grep -E "PRECHECK|START DIALOG after|Start enabled|NOTICE|POST /sessions|SESSION id|FAILED" | cut -c1-1500 | tee -a $L/r2/partB.log
SID=$(python3 -c "import json;print(json.load(open('/tmp/frbench/step4/state/r2.json'))['sessions']['r206']['id'])")
setsid nohup /opt/node22/bin/node r2-mon.cjs r206-s1 "$SID" "$TASK" 30 > $L/r2/mon-r206-s1.stdout 2>&1 &
echo "mon-r206-s1 $!" >> $L/r2-pids.txt
setsid nohup bash r2-watch.sh fr-4b "$U0" 0.45 r206 40 > /dev/null 2>&1 &
echo "watch-r206 $! (fr-4b base $U0, limit 0.45)" >> $L/r2-pids.txt
# Wait (at most 180 s) for the task's first ledger row.
for i in $(seq 1 90); do
  N=$(bash r2-ledger.sh fr-4b show | head -1 | sed -nE 's/.*rows ([0-9]+).*/\1/p')
  [ "$N" -gt "$N0" ] && break
  sleep 2
done
S=$(bash r2-ledger.sh fr-4b show | head -1 | sed -nE 's/.*cost_ledger USD ([0-9.]+) CHF ([0-9.]+) rows ([0-9]+).*/\2 \3/p')
read C1 N1 <<<"$S"
CAP=$(python3 -c "import math,sys; c=float(sys.argv[1]); print(f'{math.ceil(round((c+0.02)*100,6))/100:.2f}')" "$C1")
echo "$(date -u +%FT%T.%3NZ) R2-06: first ledger row(s) seen: rows $N0 -> $N1, month spend CHF $C1; lowering the cap to spend + 0.02 = CHF $CAP" | tee -a $L/r2/partB.log
timeout 200 /opt/node22/bin/node r2-setting.cjs r206-cap-lower human.monthly_cap - set "$CAP" 2>&1 | grep -E "ROW|READ-BACK|needs-device|AFTER|APPLIED|FAILED" | cut -c1-800 | tee -a $L/r2/partB.log
python3 -c "import json; d=json.load(open('/tmp/frbench/step4/api/r2/r206-cap-lower-setting.json')); print('R2-06 cap lowering times', {k:v for k,v in d.items() if 'utc' in k})" | tee -a $L/r2/partB.log
