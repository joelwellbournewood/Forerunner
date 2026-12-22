#!/usr/bin/env bash
# fresh-chat-r5b.sh <label> <lines.json> <ledger item> <note> <projectId> <golden total usd>
# An R5b fresh chat: the stopped home is replaced by the R5b golden copy (Site and Notes made,
# every real row in it booked before it was saved), the bench starts with the GitHub stand-in,
# the lines are typed, the logs archived and the spend booked.
set -u
label=$1; lines=$2; item=$3; note=$4; P=$5; gusd=$6
S=/tmp/frbench/step4/scripts; L=/tmp/frbench/step4/logs/r5b
H=/tmp/frbench/step4/bench/r5/home; G=/tmp/frbench/step4/bench/golden-r5b-home
cd $S
./bench-r5.sh stop >/dev/null || { echo "stop failed"; exit 1; }
[ -d "$G" ] || { echo "no r5b golden"; exit 1; }
rm -rf "$H" && cp -a "$G" "$H" || { echo "restore failed"; exit 1; }
python3 -I r5-ledger.py set-booked-current "$gusd" >/dev/null || { echo "booked not set"; exit 1; }
# The stand-in writes a new githost.json (a new token) at each start; an old one left from the
# last start is read at once by the bench start, and fr setup then refuses that old token.
rm -f /tmp/frbench/step4/bench/r5/githost.json
timeout 300 ./bench-r5.sh start --githost | tail -1
[ "${PIPESTATUS[0]}" = 0 ] || { echo "start failed; nothing typed, nothing booked"; exit 1; }
{ date -u +%FT%TZ; uptime; } >> $L/uptime.txt
FRBENCH_ROOT=/tmp/frbench/step4/bench timeout 900 node r5-chat.cjs r5 $P $lines $L/$label.json --shotdir /tmp/frbench/step4/shots/r5b/$label > $L/$label.out 2>&1
echo "chat rc=$?"
# 'open it' moves the page to the other project's chat, so the answer is read from the chat it was typed in.
if [ -n "${R5_READCHAT:-}" ]; then
  FRBENCH_ROOT=/tmp/frbench/step4/bench timeout 120 node r5-readchat.cjs r5 "$R5_READCHAT" $L/$label-chat.json /tmp/frbench/step4/shots/r5b/$label/chat-after.png > /dev/null 2>&1
  python3 -I -c "import json; print(json.dumps(json.load(open('$L/$label-chat.json'))['turns']))"
fi
FRBENCH_ROOT=/tmp/frbench/step4/bench node r5-projects.cjs r5 > $L/$label-projects.json 2>&1; cat $L/$label-projects.json
./bench-r5.sh archive $label r5b
python3 -I r5-ledger.py append R5b $item "$note" | cut -f1-7
