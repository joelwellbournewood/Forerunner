#!/bin/bash
L=/tmp/frbench/fix-w8h-github-words/logs/suites-summary.log
seen=0
while true; do
  n=$(wc -l < "$L" 2>/dev/null || echo 0)
  if [ "$n" -gt "$seen" ]; then
    tail -n +$((seen+1)) "$L"
    seen=$n
  fi
  grep -q '^done' "$L" && exit 0
  sleep 5
done
