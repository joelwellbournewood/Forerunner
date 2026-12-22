#!/usr/bin/env bash
# One R3a harness run (step 4). Never prints or writes a key value: the key is mapped from
# FORERUNNER_ANTHROPIC_API_KEY to FORERUNNER_ANTHROPIC_KEY inside the child shell (no argv holds it).
# usage: r3a-run.sh <label> <estimate_usd> <watch_limit_usd> <run_cap_usd> <budget_usd> <report_dir> <first|later> <extra vitest args...>
# Extra environment for the child (names only) comes from R3A_EXTRA_ENV, e.g. "DOCKER_HOST=unix:///x FORERUNNER_RUNNER_IMAGE=img".
set -uo pipefail
LABEL="$1"; EST="$2"; LIMIT="$3"; CAP="$4"; BUDGET="$5"; RDIR="$6"; WHEN="$7"; shift 7
D=/tmp/frbench/step4/logs/r3a
T=$(date -u +%Y%m%dT%H%M%SZ)
LOG="$D/$LABEL-$T.log"
PIDS=/tmp/frbench/step4/logs/r3a-pids.txt
{
  echo "$(date -u +%FT%TZ) r3a-run $LABEL estimate=$EST watch_limit=$LIMIT run_cap=$CAP budget=$BUDGET report_dir=$RDIR when=$WHEN args=$*"
  HEAD=$(git -C /home/user/Forerunner rev-parse HEAD)
  ST=$(git -C /home/user/Forerunner status --porcelain)
  echo "head=$HEAD"
  echo "status_porcelain=[$ST]"
  if [ "$HEAD" != 300fd2d738ecd90852e6c7b413dcc7d74857f0c9 ]; then echo "START CHECK FAILED: head"; exit 2; fi
  if [ "$WHEN" = first ]; then
    [ -z "$ST" ] || { echo "START CHECK FAILED: status not empty"; exit 2; }
  else
    [ -z "$ST" ] || [ "$ST" = " M tests/live/spend.json" ] || { echo "START CHECK FAILED: status"; exit 2; }
  fi
  python3 -I /tmp/frbench/step4/drive/ledger-spend.py precheck "$EST" 12.69 || { echo "PRECHECK REFUSED"; exit 3; }
  AV=$(df -BG --output=avail / | tail -1 | tr -dc 0-9)
  echo "disk_free_gb=$AV"; [ "$AV" -ge 8 ] || { echo "DISK BELOW 8 GB"; exit 4; }
  echo "ls -d /home/frp/.claude*: $(ls -d /home/frp/.claude* 2>&1)"
  for v in FORERUNNER_ANTHROPIC_API_KEY ANTHROPIC_BASE_URL; do if test -n "${!v:-}"; then echo "$v set in parent"; else echo "$v unset in parent"; fi; done
} >> "$LOG" 2>&1 || { cat "$LOG"; exit 1; }
RUNID=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)
echo "run_id=$RUNID" >> "$LOG"
export R3A_RUNID="$RUNID" R3A_CAP="$CAP" R3A_BUDGET="$BUDGET" R3A_RDIR="$RDIR" R3A_ARGS="$*" R3A_EXTRA_ENV="${R3A_EXTRA_ENV:-}"
setsid nohup bash -c '
  cd /home/user/Forerunner || exit 9
  unset ANTHROPIC_BASE_URL GH_TOKEN GITHUB_TOKEN FORERUNNER_TEST_GITHUB_TOKEN ANTHROPIC_API_KEY
  export FORERUNNER_ANTHROPIC_API=https://api.anthropic.com FORERUNNER_LIVE=1
  export FORERUNNER_LIVE_RUN_CAP_USD="$R3A_CAP" FORERUNNER_LIVE_BUDGET_USD="$R3A_BUDGET"
  export FORERUNNER_LIVE_REPORT_DIR="$R3A_RDIR" FORERUNNER_LIVE_RUN="$R3A_RUNID"
  for kv in $R3A_EXTRA_ENV; do export "$kv"; done
  export FORERUNNER_ANTHROPIC_KEY="$FORERUNNER_ANTHROPIC_API_KEY"
  unset FORERUNNER_ANTHROPIC_API_KEY
  echo "$(date -u +%FT%TZ) child start (key mapped: $(test -n "$FORERUNNER_ANTHROPIC_KEY" && echo yes || echo no); ANTHROPIC_BASE_URL $(test -n "${ANTHROPIC_BASE_URL:-}" && echo set || echo unset))"
  flock /tmp/frbench/heavy.lock pnpm --filter @forerunner/live exec vitest run --config vitest.config.ts $R3A_ARGS
  rc=$?
  echo "$(date -u +%FT%TZ) child exit $rc"
' >> "$LOG" 2>&1 < /dev/null &
PGID=$!
echo "$(date -u +%FT%TZ) $LABEL harness pgid=$PGID run_id=$RUNID log=$LOG" >> "$PIDS"
setsid nohup python3 -I /tmp/frbench/step4/drive/r3a-watch.py "$RUNID" "$LIMIT" "$PGID" "$D/$LABEL-$T.watch.log" > /dev/null 2>&1 < /dev/null &
WPID=$!
echo "$(date -u +%FT%TZ) $LABEL watcher pid=$WPID" >> "$PIDS"
echo "LOG=$LOG PGID=$PGID WATCHER=$WPID RUNID=$RUNID"
