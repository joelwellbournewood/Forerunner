#!/usr/bin/env bash
# R3b-07 route 3, the plan's literal Linux route: `pnpm fr jobs calibrate --force --json` from the
# repository (/home/user/Forerunner, read-only to frp; its packages/ and evals/registry are the
# installed 1.0.4 runtime's byte for byte, plus the @forerunner/evals package the install lacks)
# with the installed app's data folder (FORERUNNER_HOME=/home/frp/fr-4), as frp, under
# flock /tmp/frbench/heavy.lock. Environment: the fr-4 daemon's own (copied from
# /proc/<pid>/environ, never printed) less TSX_TSCONFIG_PATH, with PATH set to find pnpm.
# Every 15 s: the spend watcher's stop flag and the prompt_version of any critic run written since
# the start; either stops the job (its process group, which this script started) before the next
# paid step. Output: logs/r3b/r3b07-repo.{out,err,rc,poll}.
# Usage: r3b-07-repo.sh <daemon pid>
set -u
DPID="$1"
LOG=/tmp/frbench/step4/logs/r3b
FLAG=$LOG/watch-stop.flag
WANT='critic@1.8.0+7626471c'
test "$(tr '\0' '\n' < /proc/$DPID/environ | grep -c '^FORERUNNER_HOME=/home/frp/fr-4$')" = 1 || { echo "daemon $DPID is not fr-4's"; exit 2; }
if tr '\0' '\n' < /proc/$DPID/environ | grep -qE '^(FORERUNNER_ANTHROPIC_API_KEY|ANTHROPIC_API_KEY|GH_TOKEN|GITHUB_TOKEN|ANTHROPIC_BASE_URL)='; then echo "daemon env has a key name; refusing"; exit 2; fi
ENVV=()
while IFS= read -r -d '' kv; do
  case "$kv" in TSX_TSCONFIG_PATH=*|PATH=*) ;; *) ENVV+=("$kv");; esac
done < /proc/$DPID/environ
ENVV+=("PATH=/opt/node22/bin:/usr/local/bin:/usr/bin:/bin")
START=$(date -u +%Y-%m-%dT%H:%M:%S)
echo "$START" > $LOG/r3b07-repo.start
rm -f $LOG/r3b07-repo.rc
setsid flock /tmp/frbench/heavy.lock runuser -u frp -- env -i "${ENVV[@]}" bash -c 'cd /home/user/Forerunner && exec pnpm fr jobs calibrate --force --json' > $LOG/r3b07-repo.out 2> $LOG/r3b07-repo.err &
JPID=$!
echo "$(date -u +%FT%TZ) job pid $JPID (process group leader), started $START" | tee -a $LOG/r3b07-repo.poll /tmp/frbench/step4/logs/r3b-pids.txt
while kill -0 $JPID 2>/dev/null; do
  sleep 15
  if [ -f "$FLAG" ] && [ "$FLAG" -nt $LOG/r3b07-repo.start ]; then
    echo "$(date -u +%FT%TZ) STOP: watcher flag: $(cat $FLAG)" | tee -a $LOG/r3b07-repo.poll
    kill -TERM -- -$JPID 2>/dev/null; sleep 5; kill -KILL -- -$JPID 2>/dev/null
    break
  fi
  V=$(cd /tmp && runuser -u frp -- env -i PATH=/usr/bin:/bin python3 -I -c "
import sqlite3
c=sqlite3.connect('file:/home/frp/fr-4/data/state.sqlite?mode=ro',uri=True)
rows=c.execute(\"select prompt_version, count(*) from run where specialist like '%critic%' and created_at >= ? group by prompt_version\", ('$START',)).fetchall()
u=c.execute('select coalesce(sum(usd_micro),0)/1e6, count(*) from cost_ledger').fetchone()
print(repr(rows), u[0], u[1])" 2>&1)
  echo "$(date -u +%FT%TZ) critic runs since start (version, n) / ledger usd rows: $V" >> $LOG/r3b07-repo.poll
  if echo "$V" | grep -q "critic@" && echo "$V" | grep -oE "'critic@[^']+'" | grep -vq "'$WANT'"; then
    echo "$(date -u +%FT%TZ) STOP: a critic run with another prompt version: $V" | tee -a $LOG/r3b07-repo.poll
    kill -TERM -- -$JPID 2>/dev/null; sleep 5; kill -KILL -- -$JPID 2>/dev/null
    break
  fi
done
wait $JPID; RC=$?
echo $RC > $LOG/r3b07-repo.rc
date -u +%FT%TZ > $LOG/r3b07-repo.end
echo "$(date -u +%FT%TZ) job ended rc $RC" | tee -a $LOG/r3b07-repo.poll
