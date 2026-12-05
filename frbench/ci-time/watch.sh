#!/usr/bin/env bash
# Print the jobs of a CI run with their state and minutes; exit 0 when the run has completed.
# Usage: watch.sh <run id>
run="$1"
gh api "repos/joelwellbournewood/Forerunner/actions/runs/$run/jobs?per_page=100" --jq '.jobs[] | "\(.name)\t\(.status)\t\(.conclusion // "-")\t\(if .started_at then ((((.completed_at // (now|todate)) | fromdateiso8601) - (.started_at|fromdateiso8601))/6|floor)/10 else 0 end)min"'
st=$(gh api "repos/joelwellbournewood/Forerunner/actions/runs/$run" --jq '.status + " " + (.conclusion // "-")')
echo "run $run: $st ($(date -u +%H:%M:%S))"
case "$st" in completed*) exit 0 ;; *) exit 1 ;; esac
