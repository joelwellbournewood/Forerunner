#!/usr/bin/env bash
# R5a/R5b bench helper (step 4). Never prints a key or token.
#   bench-r5.sh start [--fresh] [--githost]   start the bench r5 (bench-live, real key mapped here only)
#   bench-r5.sh stop                          stop the bench r5 (its own recorded pids only)
#   bench-r5.sh golden-save                   copy the stopped, seeded home to the golden copy
#   bench-r5.sh golden-restore                replace the stopped home with the golden copy (a fresh chat)
#   bench-r5.sh status                        pids and /health
set -u
WT=/tmp/frbench/audit-fix
export FRBENCH_ROOT=/tmp/frbench/step4/bench
NAME=r5
DPORT=49470
UPORT=2880
GPORT=49472
DIR=$FRBENCH_ROOT/$NAME
HOME_DIR=$DIR/home
GOLDEN=$FRBENCH_ROOT/golden-home
LOGD=/tmp/frbench/step4/logs/r5a
PIDS=/tmp/frbench/step4/logs/r5-pids.txt
ts() { date -u +%FT%TZ; }
redact() { sed -E 's/("token"[[:space:]]*:[[:space:]]*")[^"]+/\1[REDACTED]/g'; }

cmd=${1:-}
shift || true
case "$cmd" in
  start)
    fresh=""; gh=""; log="$LOGD"
    for a in "$@"; do
      case "$a" in
        --fresh) fresh="--fresh" ;;
        --githost) gh="--githost $GPORT"; log=/tmp/frbench/step4/logs/r5b ;;
      esac
    done
    out="$log/bench-start-$(date -u +%Y%m%dT%H%M%SZ).log"
    echo "$(ts) start $fresh $gh" >> "$PIDS"
    cd "$WT" || exit 1
    # The key is mapped on this command only; the environment's own tokens are taken away.
    ANTHROPIC_API_KEY="$FORERUNNER_ANTHROPIC_API_KEY" env \
      -u FORERUNNER_ANTHROPIC_API_KEY -u ANTHROPIC_BASE_URL -u GH_TOKEN -u GITHUB_TOKEN \
      -u FORERUNNER_TEST_GITHUB_TOKEN -u FORERUNNER_TEST_GITHUB_TOKEN_B -u FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN \
      node scripts/bench/start.mjs --name $NAME --daemon-port $DPORT --ui-port $UPORT \
      --provider bench-live --home "$HOME_DIR" --env FORERUNNER_SANDBOX_ENGINE=process $fresh $gh 2>&1 | redact > "$out"
    rc=${PIPESTATUS[0]}
    tail -n 2 "$out"
    if [ "$rc" = 0 ] && [ -f "$DIR/bench.json" ]; then
      python3 -I -c "import json,sys; b=json.load(open('$DIR/bench.json')); print('pids', json.dumps(b.get('pids')), 'daemonNodePid', b.get('daemonNodePid'))" | tee -a "$PIDS"
    fi
    echo "start rc=$rc log=$out"
    [ "$rc" = 0 ] || echo "$(ts) start failed rc=$rc (bench.json pids not current)" >> "$PIDS"
    exit "$rc"
    ;;
  stop)
    cd "$WT" || exit 1
    echo "$(ts) stop" >> "$PIDS"
    node scripts/bench/stop.mjs --name $NAME 2>&1 | redact | tail -n 5
    ;;
  golden-save)
    rm -rf "$GOLDEN" && cp -a "$HOME_DIR" "$GOLDEN" && echo "golden saved $(du -sh "$GOLDEN" | cut -f1)"
    ;;
  golden-restore)
    [ -d "$GOLDEN" ] || { echo "no golden"; exit 1; }
    rm -rf "$HOME_DIR" && cp -a "$GOLDEN" "$HOME_DIR" && echo "home restored from golden"
    ;;
  status)
    python3 -I - "$DIR/bench.json" <<'EOF'
import json, os, sys, urllib.request
b = json.load(open(sys.argv[1]))
for k, p in (b.get("pids") or {}).items():
    print(k, p, "alive" if os.path.exists(f"/proc/{p}") else "gone")
try:
    op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with op.open(b["daemonUrl"] + "/health", timeout=3) as r:
        print("health", r.status)
except Exception as e:
    print("health error", e)
EOF
    ;;
  archive)
    label=${1:?label}; part=${2:-r5a}
    d=/tmp/frbench/step4/logs/$part
    [ -f "$HOME_DIR/bench/model-calls.jsonl" ] && cp "$HOME_DIR/bench/model-calls.jsonl" "$d/$label-model-calls.jsonl"
    cd "$WT" && node scripts/bench/calls.mjs --name $NAME --json > "$d/$label-calls.json" 2>&1
    cp "$DIR/daemon.log" "$d/$label-daemon.log"
    python3 -I -c "import json; c=json.load(open('$d/$label-calls.json')); print('archived', '$label', 'calls', c.get('calls'), 'usd', c.get('usd'))"
    ;;
  *) echo "usage: start [--fresh] [--githost] | stop | golden-save | golden-restore | status"; exit 2 ;;
esac
