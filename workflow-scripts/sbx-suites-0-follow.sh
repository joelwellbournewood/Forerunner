#!/bin/bash
# Follow-ups after the suites: each failing file alone at the head and at 91871cf8, the
# integration suite again with per-file output (evidence of which container files ran), and the
# three check steps the && chain did not reach. Each under the heavy lock, 36-character TMPDIR.
S=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
L=$S/sbx-suites-0
H=$S/wt-sbx
B=$S/wt-sb0
F=/tmp/frbench/sbx-dk-v0
run() {
  local name=$1 tree=$2
  shift 2
  echo "$name queued $(date -u +%T)" >> "$L/progress.txt"
  flock /tmp/frbench/heavy.lock env -u FORERUNNER_ANTHROPIC_API_KEY -u FORERUNNER_TEST_GITHUB_TOKEN -u GH_TOKEN -u GITHUB_TOKEN -u ANTHROPIC_BASE_URL TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp bash -c '
    name=$1; L=$2; tree=$3; shift 3
    echo "$name locked $(date -u +%T) TMPDIR=$TMPDIR" >> "$L/progress.txt"
    s=$(date +%s.%N)
    { git -C "$tree" rev-parse HEAD; "$@"; } > "$L/$name.log" 2>&1
    rc=$?
    e=$(date +%s.%N)
    t=$(echo "$e - $s" | bc)
    echo "$name exit=$rc wall=${t}s" >> "$L/followups.txt"
    echo "$name done exit=$rc $(date -u +%T)" >> "$L/progress.txt"
  ' _ "$name" "$L" "$tree" "$@"
}
: > "$L/followups.txt"
for t in head:$H base:$B; do
  tag=${t%%:*}; tree=${t#*:}
  run "alone-$tag-budget-pause" "$tree" pnpm -C "$tree" exec vitest run --project unit packages/runtime/test/budget-pause.test.ts --reporter=default
  run "alone-$tag-ui-real-daemon-budgets" "$tree" pnpm -C "$tree/apps/ui" exec vitest run --config vitest.config.ts --reporter=default test/real-daemon-budgets.test.ts
  run "alone-$tag-ui-real-daemon-helpers" "$tree" pnpm -C "$tree/apps/ui" exec vitest run --config vitest.config.ts --reporter=default test/real-daemon-helpers.test.ts
  run "alone-$tag-ui-two-installs-feed-tail" "$tree" pnpm -C "$tree/apps/ui" exec vitest run --config vitest.config.ts --reporter=default test/two-installs-feed-tail.test.ts
done
run "4b-integration-perfile" "$H" env DOCKER_HOST="unix://$F/docker.sock" FORERUNNER_HELPER_CONTAINER_REQUIRED=1 pnpm -C "$H" test:integration --reporter=default --reporter=json --outputFile.json="$L/4b-integration.json"
run "1b-docs-check" "$H" pnpm -C "$H" docs:check
run "1c-docs-links" "$H" pnpm -C "$H" docs:links
run "1d-secrets-scan" "$H" pnpm -C "$H" secrets:scan
echo "follow-ups done $(date -u +%T)" >> "$L/progress.txt"
