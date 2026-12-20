#!/bin/bash
# Green evidence for the connection pill flake fix (W8i-rv8-connectedpill), one step after
# another, each under the heavy lock with the 36-character TMPDIR. Wall times inside the lock.
S=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
W=$S/wt-sbx
PW=$S/pw-browsers
L=$S/sbx-evidence/flake/green
mkdir -p "$L"
: > "$L/summary.txt"
sha=$(git -C "$W" rev-parse --short HEAD)
echo "head $(git -C "$W" rev-parse HEAD) started $(date -u +%FT%TZ)" >> "$L/summary.txt"
git -C "$W" status --short >> "$L/summary.txt"
"$S/sbx-vitest-loop.sh" "vitest-fix-$sha" 10
echo "vitest loop: $(grep -c "exit=0" "$S/sbx-evidence/flake/vitest-fix-$sha/summary.txt") of 10 passed" >> "$L/summary.txt"
"$S/sbx-flake-loop.sh" "fix-$sha" 30
echo "ordered loop: $(grep "passed runs" "$S/sbx-evidence/flake/fix-$sha/summary.txt"), $(grep "failed runs" "$S/sbx-evidence/flake/fix-$sha/summary.txt")" >> "$L/summary.txt"
SPECS="e2e/changes.spec.ts e2e/chat.spec.ts e2e/connection.spec.ts" "$S/sbx-flake-loop.sh" "prefix-fix-$sha" 20
echo "prefix loop: $(grep "passed runs" "$S/sbx-evidence/flake/prefix-fix-$sha/summary.txt"), $(grep "failed runs" "$S/sbx-evidence/flake/prefix-fix-$sha/summary.txt")" >> "$L/summary.txt"
step() {
  local name=$1
  shift
  flock /tmp/frbench/heavy.lock env -u FORERUNNER_ANTHROPIC_API_KEY -u FORERUNNER_TEST_GITHUB_TOKEN -u GH_TOKEN -u GITHUB_TOKEN -u ANTHROPIC_BASE_URL TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp PLAYWRIGHT_BROWSERS_PATH="$PW" bash -c '
    name=$1; L=$2; W=$3; shift 3
    s=$(date +%s.%N)
    { git -C "$W" rev-parse HEAD; "$@"; } > "$L/$name.log" 2>&1
    rc=$?
    e=$(date +%s.%N)
    echo "$name exit=$rc wall=$(echo "$e - $s" | bc)s" >> "$L/summary.txt"
    if [ $rc -ne 0 ] && [ -d "$W/apps/ui/test-results" ]; then cp -r "$W/apps/ui/test-results" "$L/$name-test-results"; fi
    exit $rc
  ' _ "$name" "$L" "$W" "$@"
}
for n in 1 2 3; do
  if ! step "playwright-$n" pnpm -C "$W/apps/ui" test:ui --reporter=list; then
    echo "playwright-$n failed: stopped (no re-run)" >> "$L/summary.txt"
    break
  fi
done
step ui-vitest pnpm -C "$W/apps/ui" exec vitest run --config vitest.config.ts --reporter=default
step lint pnpm -C "$W" lint
step typecheck pnpm -C "$W" typecheck
step docs-check pnpm -C "$W" docs:check
step docs-links pnpm -C "$W" docs:links
echo "all done $(date -u +%FT%TZ)" >> "$L/summary.txt"
