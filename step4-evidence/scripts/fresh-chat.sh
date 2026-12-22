#!/usr/bin/env bash
# fresh-chat.sh <label> <lines.json> <ledger item> <note> [projectId] [part]
# A fresh chat: the stopped home is replaced by the golden (seeded) copy, the bench starts, the
# lines are typed, the logs archived and the spend booked. Everything earlier must be booked first.
set -u
label=$1; lines=$2; item=$3; note=$4; P=${5:-01a2261a-7d80-7337-9498-f8fd43b4036f}; part=${6:-r5a}
S=/tmp/frbench/step4/scripts; L=/tmp/frbench/step4/logs/$part
cd $S
./bench-r5.sh stop >/dev/null && ./bench-r5.sh golden-restore >/dev/null && python3 -I r5-ledger.py reset-booked >/dev/null || { echo "restore failed"; exit 1; }
timeout 300 ./bench-r5.sh start | tail -1
{ date -u +%FT%TZ; uptime; } >> $L/uptime.txt
FRBENCH_ROOT=/tmp/frbench/step4/bench timeout 900 node r5-chat.cjs r5 $P $lines $L/$label.json --shotdir /tmp/frbench/step4/shots/$part/$label > $L/$label.out 2>&1
echo "chat rc=$?"
./bench-r5.sh archive $label $part
run=R5${part:2:1}; python3 -I r5-ledger.py append $run $item "$note" | cut -f1-7
