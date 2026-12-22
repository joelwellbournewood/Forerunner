#!/usr/bin/env bash
# R5b-06 bench: the credentials journey needs the Messages API stand-in (--provider bench-api
# --api-key refused|limited), so it gets a bench of its own; no real key and no token reach it.
#   bench-r5cred.sh start refused|limited [--env K=V]   |   stop
set -u
WT=/tmp/frbench/audit-fix
export FRBENCH_ROOT=/tmp/frbench/step4/bench
NAME=r5cred; DPORT=49474; UPORT=2882
DIR=$FRBENCH_ROOT/$NAME; HOME_DIR=$DIR/home
L=/tmp/frbench/step4/logs/r5b; PIDS=/tmp/frbench/step4/logs/r5-pids.txt
ts() { date -u +%FT%TZ; }
redact() { sed -E 's/("token"[[:space:]]*:[[:space:]]*")[^"]+/\1[REDACTED]/g'; }
case "${1:-}" in
  start)
    kind=$2; shift 2
    out="$L/r5cred-start-$(date -u +%Y%m%dT%H%M%SZ).log"
    echo "$(ts) r5cred start $kind $*" >> "$PIDS"
    cd "$WT" || exit 1
    env -u ANTHROPIC_API_KEY -u FORERUNNER_ANTHROPIC_API_KEY -u ANTHROPIC_BASE_URL -u GH_TOKEN -u GITHUB_TOKEN \
      -u FORERUNNER_TEST_GITHUB_TOKEN -u FORERUNNER_TEST_GITHUB_TOKEN_B -u FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN \
      node scripts/bench/start.mjs --name $NAME --daemon-port $DPORT --ui-port $UPORT \
      --provider bench-api --api-key "$kind" --home "$HOME_DIR" --fresh \
      --env FORERUNNER_SANDBOX_ENGINE=process "$@" 2>&1 | redact > "$out"
    rc=${PIPESTATUS[0]}
    tail -n 2 "$out"
    if [ "$rc" = 0 ] && [ -f "$DIR/bench.json" ]; then
      python3 -I -c "import json; b=json.load(open('$DIR/bench.json')); print('r5cred pids', json.dumps(b.get('pids')), 'daemonNodePid', b.get('daemonNodePid'))" | tee -a "$PIDS"
    else echo "$(ts) r5cred start failed rc=$rc" >> "$PIDS"; fi
    echo "start rc=$rc log=$out"; exit "$rc" ;;
  stop)
    cd "$WT" || exit 1
    echo "$(ts) r5cred stop" >> "$PIDS"
    node scripts/bench/stop.mjs --name $NAME 2>&1 | redact | tail -n 5 ;;
  *) echo "usage: start refused|limited [--env K=V] | stop"; exit 2 ;;
esac
