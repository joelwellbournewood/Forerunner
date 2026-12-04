#!/bin/bash
# start-bench.sh <checkout> <log>: the area's bench (fix-w8j-carried-rest) from that checkout.
set -u
cd "$1" || exit 2
timeout 300 node scripts/bench/start.mjs --name fix-w8j-carried-rest --daemon-port 49623 \
  --ui-port 3223 --provider bench --githost 49633 --fresh > "$2" 2>&1
echo "exit=$?"
tail -15 "$2"
