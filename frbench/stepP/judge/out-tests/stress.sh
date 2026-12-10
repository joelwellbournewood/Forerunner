#!/usr/bin/env bash
# Usage: stress.sh <repo-copy-dir> <n> <log-prefix>
# Runs node --test n times; prints one summary line per run; keeps full output of failing runs.
set -u
dir="$1"; n="$2"; prefix="$3"
fails=0
for i in $(seq 1 "$n"); do
  out=$(cd "$dir" && /opt/node22/bin/node --test 2>&1); code=$?
  s=$(printf '%s\n' "$out" | grep -E '^# (tests|pass|fail) ' | tr '\n' ' ')
  echo "run $i exit=$code $s"
  if [ $code -ne 0 ]; then
    fails=$((fails+1))
    printf '%s\n' "$out" > "${prefix}-fail-run$i.log"
  fi
done
echo "TOTAL runs=$n failing_runs=$fails"
