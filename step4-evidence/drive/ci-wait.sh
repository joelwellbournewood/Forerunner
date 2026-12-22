#!/bin/bash
# Wait for every check run on a commit to finish; print a summary. Usage: ci-wait.sh <sha>
sha=$1
for n in $(seq 1 24); do
  sleep 300
  out=$(gh api "repos/joelwellbournewood/Forerunner/commits/$sha/check-runs?per_page=100" --jq '.check_runs[] | [.name,.status,(.conclusion//"-")] | @tsv' 2>&1) || { echo "api error: $out" | head -2; continue; }
  total=$(printf '%s\n' "$out" | grep -c .); pending=$(printf '%s\n' "$out" | awk -F'\t' '$2!="completed"' | grep -c .)
  echo "$(date -u +%H:%M) total=$total pending=$pending"
  if [ "$total" -gt "${MIN_CHECKS:-10}" ] && [ "$pending" -eq 0 ]; then printf '%s\n' "$out" | sort; exit 0; fi
done
echo "gave up after 2 h"; printf '%s\n' "$out" | sort
