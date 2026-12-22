#!/usr/bin/env bash
# R3b-07 route 2: the installed build's own CLI, `jobs calibrate --force --json`, as frp, with the
# fr-4 daemon's own environment (copied from /proc/<daemon>/environ by a script that never prints
# it; the daemon's environment is the app's guarded allowlist and holds no key). Output and exit
# code go to logs/r3b/r3b07-cli.{out,err,rc}. The caller arms the spend watcher and runs the
# ledger precheck first.
# Usage: r3b-07-cli.sh <daemon pid>
set -u
DPID="$1"
LOG=/tmp/frbench/step4/logs/r3b
test "$(tr '\0' '\n' < /proc/$DPID/environ | grep -c '^FORERUNNER_HOME=/home/frp/fr-4$')" = 1 || { echo "daemon $DPID is not fr-4's"; exit 2; }
if tr '\0' '\n' < /proc/$DPID/environ | grep -qE '^(FORERUNNER_ANTHROPIC_API_KEY|ANTHROPIC_API_KEY|GH_TOKEN|GITHUB_TOKEN|ANTHROPIC_BASE_URL)='; then echo "daemon env has a key name; refusing"; exit 2; fi
RT=/usr/lib/Forerunner/runtime
date -u +%FT%TZ > $LOG/r3b07-cli.start
# env -0 style: read the daemon's NUL-separated environment into an array, never echoed.
mapfile -d '' ENVV < /proc/$DPID/environ
cd /home/frp
timeout 1800 runuser -u frp -- env -i "${ENVV[@]}" $RT/node/node \
  --require $RT/node_modules/tsx/dist/preflight.cjs \
  --import file://$RT/node_modules/tsx/dist/loader.mjs \
  $RT/packages/runtime/src/cli/main.ts jobs calibrate --force --json \
  > $LOG/r3b07-cli.out 2> $LOG/r3b07-cli.err
echo $? > $LOG/r3b07-cli.rc
date -u +%FT%TZ > $LOG/r3b07-cli.end
echo "rc $(cat $LOG/r3b07-cli.rc) from $(cat $LOG/r3b07-cli.start) to $(cat $LOG/r3b07-cli.end)"
