#!/bin/bash
# The fake daemon's stream-count case (W8i-rv8-connectedpill), N separate runs, each under the
# heavy lock with the 36-character TMPDIR.
# usage: sbx-vitest-loop.sh <label> <N>
label=$1
N=$2
S=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
W=$S/wt-sbx
L=$S/sbx-evidence/flake/$label
mkdir -p "$L"
: > "$L/summary.txt"
echo "head $(git -C "$W" rev-parse HEAD) started $(date -u +%FT%TZ) N=$N" >> "$L/summary.txt"
git -C "$W" status --short >> "$L/summary.txt"
for i in $(seq 1 "$N"); do
  flock /tmp/frbench/heavy.lock env -u FORERUNNER_ANTHROPIC_API_KEY -u FORERUNNER_TEST_GITHUB_TOKEN -u GH_TOKEN -u GITHUB_TOKEN -u ANTHROPIC_BASE_URL TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp bash -c '
    i=$1; L=$2; W=$3
    { git -C "$W" rev-parse HEAD; pnpm -C "$W/apps/ui" exec vitest run --config vitest.config.ts test/fake-daemon-streams.test.ts --reporter=default; } > "$L/run-$i.log" 2>&1
    rc=$?
    echo "run $i exit=$rc $(grep -E "^\s+Tests " "$L/run-$i.log" | tr -s " ")" >> "$L/summary.txt"
  ' _ "$i" "$L" "$W"
done
echo "done $(date -u +%FT%TZ)" >> "$L/summary.txt"
