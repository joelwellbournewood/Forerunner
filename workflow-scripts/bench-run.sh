#!/bin/bash
set -u
cd /tmp/frbench/skdocs-wt
echo "== start $(date -u +%H:%M:%S)"
node scripts/bench/start.mjs --name skdocs --daemon-port 49618 --ui-port 3218 --fresh --provider bench --githost 49619 2>&1 | grep -v -i -E "token|key" 
echo "start exit ${PIPESTATUS[0]}"
echo "== journey $(date -u +%H:%M:%S)"
node scripts/bench/journeys/skills.cjs skdocs skdocs
echo "journey exit $?"
echo "== done $(date -u +%H:%M:%S)"
