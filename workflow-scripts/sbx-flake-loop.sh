#!/bin/bash
# The connection pill flake (W8i-rv8-connectedpill): the spec that runs before it in the full
# suite (chat.spec.ts:58), then connection.spec.ts, one worker, N separate runs. Each run takes
# the heavy lock on its own, with the 36-character TMPDIR. A failing run's test-results folder
# (its trace) is kept beside its log.
# usage: sbx-flake-loop.sh <label> <N>   (SPECS=... overrides the spec list)
label=$1
N=$2
S=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
W=$S/wt-sbx
PW=$S/pw-browsers
L=$S/sbx-evidence/flake/$label
SPECS=${SPECS:-e2e/chat.spec.ts:58 e2e/connection.spec.ts}
mkdir -p "$L"
: > "$L/summary.txt"
echo "head $(git -C "$W" rev-parse HEAD) started $(date -u +%FT%TZ) N=$N specs: $SPECS" >> "$L/summary.txt"
git -C "$W" status --short >> "$L/summary.txt"
for i in $(seq 1 "$N"); do
  flock /tmp/frbench/heavy.lock env -u FORERUNNER_ANTHROPIC_API_KEY -u FORERUNNER_TEST_GITHUB_TOKEN -u GH_TOKEN -u GITHUB_TOKEN -u ANTHROPIC_BASE_URL TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp PLAYWRIGHT_BROWSERS_PATH="$PW" bash -c '
    i=$1; L=$2; W=$3; SPECS=$4
    s=$(date +%s.%N)
    { git -C "$W" rev-parse HEAD; pnpm -C "$W/apps/ui" exec playwright test $SPECS --workers=1 --reporter=list; } > "$L/run-$i.log" 2>&1
    rc=$?
    e=$(date +%s.%N)
    counts=$(grep -E "^\s+[0-9]+ (passed|failed|skipped|flaky)" "$L/run-$i.log" | tr -s " " | tr "\n" ";")
    echo "run $i exit=$rc wall=$(echo "$e - $s" | bc)s $counts" >> "$L/summary.txt"
    if [ $rc -ne 0 ]; then cp -r "$W/apps/ui/test-results" "$L/run-$i-test-results"; fi
  ' _ "$i" "$L" "$W" "$SPECS"
done
echo "done $(date -u +%FT%TZ)" >> "$L/summary.txt"
grep -c "exit=0" "$L/summary.txt" | sed "s/^/passed runs: /" >> "$L/summary.txt"
grep -c "exit=[1-9]" "$L/summary.txt" | sed "s/^/failed runs: /" >> "$L/summary.txt"
