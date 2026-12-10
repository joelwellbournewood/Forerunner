#!/bin/bash
SHA=$1; OUT=/tmp/frbench/step3/ci/watch-$SHA.txt; prev=""; stable=0
while true; do
  j=$(gh api "repos/joelwellbournewood/Forerunner/commits/$SHA/check-runs?per_page=100" 2>/dev/null) || { sleep 60; continue; }
  total=$(jq '.check_runs|length' <<<"$j"); pending=$(jq '[.check_runs[]|select(.status!="completed")]|length' <<<"$j")
  cur=$(jq -r '.check_runs[]|"\(.name): \(.status)/\(.conclusion)"' <<<"$j" | sort)
  echo "$(date -u +%T) total=$total pending=$pending" >> $OUT
  if [ "$total" -ge 10 ] && [ "$pending" = 0 ]; then
    if [ "$cur" = "$prev" ]; then stable=$((stable+1)); else stable=0; fi
    if [ $stable -ge 2 ]; then echo "$cur" >> $OUT; echo "$cur"; break; fi
  fi
  prev=$cur; sleep 60
done
