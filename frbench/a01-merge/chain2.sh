#!/usr/bin/env bash
until grep -q '^done ' /tmp/frbench/a01-merge/summary.txt; do sleep 10; done
cp /tmp/frbench/a01-merge/summary.txt /tmp/frbench/a01-merge/summary-round1.txt
mkdir -p /tmp/frbench/a01-merge/round1-logs && cp /tmp/frbench/a01-merge/*.log /tmp/frbench/a01-merge/round1-logs/ 2>/dev/null
echo "round 2 on $(git -C /home/user/Forerunner rev-parse --short HEAD) $(date -u +%T)" > /tmp/frbench/a01-merge/round2-start.txt
bash /tmp/frbench/a01-merge/suites.sh
