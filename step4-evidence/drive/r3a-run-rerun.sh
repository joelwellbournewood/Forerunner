#!/usr/bin/env bash
# One R3a re-run harness command (step 4, critic 1.8.0). Never prints or writes a key value: the key is
# mapped from FORERUNNER_ANTHROPIC_API_KEY to FORERUNNER_ANTHROPIC_KEY inside the child shell (no argv
# holds it); the child runs under env -u ANTHROPIC_BASE_URL with the API host pinned.
# usage: r3a-run-rerun.sh <label> <could_usd> <watch_limit_usd> <run_cap_usd> <budget_usd> <report_dir> <vitest args...>
#   could_usd: the most the command may spend (its harness run cap), checked against USD 73 and R3a's 12.69.
# Extra environment for the child (names=values without secrets) comes from R3A_EXTRA_ENV.
set -uo pipefail
LABEL="$1"; COULD="$2"; LIMIT="$3"; CAP="$4"; BUDGET="$5"; RDIR="$6"; shift 6
D=/tmp/frbench/step4/logs/r3a
T=$(date -u +%Y%m%dT%H%M%SZ)
LOG="$D/$LABEL-$T.log"
PIDS=/tmp/frbench/step4/logs/r3a-pids.txt
EXPECT_HEAD=b243bf449a9fcedbfa80ae2da87383098f7d292f
{
  echo "$(date -u +%FT%TZ) r3a-run-rerun $LABEL could=$COULD watch_limit=$LIMIT run_cap=$CAP budget=$BUDGET report_dir=$RDIR args=$* extra_env=[${R3A_EXTRA_ENV:-}]"
  HEAD=$(git -C /home/user/Forerunner rev-parse HEAD)
  ST=$(git -C /home/user/Forerunner status --porcelain)
  echo "head=$HEAD"
  echo "status_porcelain=[$ST]"
  if [ "$HEAD" != "$EXPECT_HEAD" ]; then echo "START CHECK FAILED: head"; exit 2; fi
  [ "$ST" = " M tests/live/spend.json" ] || { echo "START CHECK FAILED: status"; exit 2; }
  python3 -I /tmp/frbench/step4/drive/ledger-spend-rerun.py precheck "$COULD" || { echo "PRECHECK REFUSED"; exit 3; }
  AV=$(df -BG --output=avail / | tail -1 | tr -dc 0-9)
  echo "disk_free_gb=$AV"; [ "$AV" -ge 8 ] || { echo "DISK BELOW 8 GB"; exit 4; }
  echo "frp_md5=$(ls -laR /home/frp/fr-p | grep -v " \.\.$" | md5sum)"
  echo "ls -d /home/frp/.claude*: $(ls -d /home/frp/.claude* 2>&1)"
  for v in FORERUNNER_ANTHROPIC_API_KEY ANTHROPIC_BASE_URL; do if test -n "${!v:-}"; then echo "$v set in parent"; else echo "$v unset in parent"; fi; done
} >> "$LOG" 2>&1 || { cat "$LOG"; exit 1; }
RUNID=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)
echo "run_id=$RUNID" >> "$LOG"
export R3A_RUNID="$RUNID" R3A_CAP="$CAP" R3A_BUDGET="$BUDGET" R3A_RDIR="$RDIR" R3A_ARGS="$*" R3A_EXTRA_ENV="${R3A_EXTRA_ENV:-}"
setsid nohup bash -c '
  cd /home/user/Forerunner || exit 9
  unset GH_TOKEN GITHUB_TOKEN FORERUNNER_TEST_GITHUB_TOKEN FORERUNNER_TEST_GITHUB_TOKEN_B FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN ANTHROPIC_API_KEY FORERUNNER_SUBSCRIPTION_TOKEN
  export FORERUNNER_ANTHROPIC_API=https://api.anthropic.com FORERUNNER_LIVE=1
  export FORERUNNER_LIVE_RUN_CAP_USD="$R3A_CAP" FORERUNNER_LIVE_BUDGET_USD="$R3A_BUDGET"
  export FORERUNNER_LIVE_REPORT_DIR="$R3A_RDIR" FORERUNNER_LIVE_RUN="$R3A_RUNID"
  for kv in $R3A_EXTRA_ENV; do export "$kv"; done
  export FORERUNNER_ANTHROPIC_KEY="$FORERUNNER_ANTHROPIC_API_KEY"
  unset FORERUNNER_ANTHROPIC_API_KEY
  echo "$(date -u +%FT%TZ) child start (key mapped: $(test -n "$FORERUNNER_ANTHROPIC_KEY" && echo yes || echo no))"
  echo "$(date -u +%FT%TZ) uptime before: $(uptime)"
  env -u ANTHROPIC_BASE_URL flock -s /tmp/frbench/heavy.lock bash -c "echo \"\$(date -u +%FT%TZ) heavy.lock (shared) held; ANTHROPIC_BASE_URL \$(test -n \"\${ANTHROPIC_BASE_URL:-}\" && echo set || echo unset); uptime at start: \$(uptime)\"; pnpm --filter @forerunner/live exec vitest run --config vitest.config.ts $R3A_ARGS; rc=\$?; echo \"\$(date -u +%FT%TZ) uptime at end (lock held): \$(uptime)\"; exit \$rc"
  rc=$?
  echo "$(date -u +%FT%TZ) uptime after: $(uptime)"
  echo "$(date -u +%FT%TZ) child exit $rc"
' >> "$LOG" 2>&1 < /dev/null &
PGID=$!
echo "$(date -u +%FT%TZ) $LABEL harness pgid=$PGID run_id=$RUNID log=$LOG" >> "$PIDS"
setsid nohup python3 -I /tmp/frbench/step4/drive/r3a-watch-rerun.py "$RUNID" "$LIMIT" "$PGID" "$D/$LABEL-$T.watch.log" > /dev/null 2>&1 < /dev/null &
WPID=$!
echo "$(date -u +%FT%TZ) $LABEL watcher pid=$WPID" >> "$PIDS"
echo "LOG=$LOG PGID=$PGID WATCHER=$WPID RUNID=$RUNID"
