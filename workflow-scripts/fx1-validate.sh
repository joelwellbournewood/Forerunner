#!/usr/bin/env bash
# Runs the rest of part (b)'s full validation, one heavy command at a time under the lock.
W=/home/user/Forerunner/.claude/worktrees/wf_5a3689dc-f77-4
L=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/fxv
mkdir -p "$L"
run() {
  local name="$1"; shift
  local dir="$1"; shift
  ( cd "$dir" && "$@" ) > "$L/$name.log" 2>&1
  echo "$name exit $?" >> "$L/summary.txt"
}
: > "$L/summary.txt"
run integration "$W" flock /tmp/frbench/heavy.lock pnpm test:integration
run e2e "$W" flock /tmp/frbench/heavy.lock pnpm test:e2e
run injection "$W" flock /tmp/frbench/heavy.lock pnpm test:injection
run live "$W" flock /tmp/frbench/heavy.lock pnpm --filter @forerunner/live test
run ui "$W/apps/ui" flock /tmp/frbench/heavy.lock pnpm vitest run --config vitest.config.ts
run approvals "$W/apps/approvals-web" flock /tmp/frbench/heavy.lock pnpm test
cp /tmp/frbench/pw-local.config.template.ts "$W/apps/ui/playwright.local.config.ts"
run playwright "$W/apps/ui" flock /tmp/frbench/heavy.lock npx playwright test --config playwright.local.config.ts
run unit-color "$W" env FORCE_COLOR=1 flock /tmp/frbench/heavy.lock pnpm test:unit
run ui-color "$W/apps/ui" env FORCE_COLOR=1 flock /tmp/frbench/heavy.lock pnpm vitest run --config vitest.config.ts
echo done >> "$L/summary.txt"
