#!/bin/bash
SHA=2d9dab5f03b82d67ad2643c932031415f45755f6
for n in $(seq 1 120); do
  out=$(gh api "repos/joelwellbournewood/Forerunner/commits/$SHA/check-runs?per_page=100" --jq '.check_runs|[length, (map(select(.status!="completed"))|length), (map(select(.conclusion=="failure" or .conclusion=="cancelled" or .conclusion=="timed_out"))|map(.name)|join(";"))]|@tsv' 2>/dev/null)
  total=$(echo "$out"|cut -f1); open=$(echo "$out"|cut -f2); fails=$(echo "$out"|cut -f3)
  echo "$(date -u +%H:%M:%S) total=$total open=$open fails=$fails"
  if [ -n "$fails" ]; then echo "FAILED: $fails"; exit 1; fi
  if [ "$total" = "16" ] && [ "$open" = "0" ]; then echo "ALL DONE"; gh api "repos/joelwellbournewood/Forerunner/commits/$SHA/check-runs?per_page=100" --jq '.check_runs[]|"\(.name)\t\(.conclusion)"'; exit 0; fi
  sleep 60
done
echo TIMEOUT
