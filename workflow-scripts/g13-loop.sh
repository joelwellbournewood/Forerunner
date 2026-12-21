#!/bin/bash
# Runs one g-13 kind at a time, adding 12 ready tasks through the New task dialog before each.
set -u
cd /tmp/frbench/step4/drive
export S4_PROFILE=/home/frp/fr-4-rehearsal2 S4_RUN=gaps S4_PROJECT_ID=01a29836-5657-767f-be17-5779da77d316
from=$1; shift
for kind in "$@"; do
  G12_COUNT=12 G12_FROM=$from timeout 400 node g-12-new-tasks.cjs > ../logs/gaps-g-12-new-tasks-$from.out 2>&1
  echo "g-12 from $from rc=$?"
  from=$((from+12))
  G13_KINDS=$kind timeout 600 node g-13-stops.cjs > ../logs/gaps-g-13-stops-$kind.out 2>&1
  echo "g-13 $kind rc=$?"
done
