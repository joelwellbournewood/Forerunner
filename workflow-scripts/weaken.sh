#!/usr/bin/env bash
# Reviewer helper (never committed): weaken one guard, run the tests that should catch it, restore.
# Usage: weaken.sh <id> <file> <perl-substitution> <root|ui> <test files...>
set -u
WT=/home/user/Forerunner/.claude/worktrees/wf_5a3689dc-f77-3
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
id=$1; file=$2; expr=$3; runner=$4; shift 4
mkdir -p "$SP/weaken"
orig="$SP/weaken/$id.orig"
cp "$WT/$file" "$orig"
perl -0pi -e "$expr" "$WT/$file"
if cmp -s "$WT/$file" "$orig"; then
  echo "[$id] NO CHANGE: the substitution did not apply"
  exit 2
fi
diff -u "$orig" "$WT/$file" > "$SP/weaken/$id.diff"
log="$SP/weaken/$id.log"
if [ "$runner" = ui ]; then
  (cd "$WT/apps/ui" && flock /tmp/frbench/heavy.lock pnpm vitest run --config vitest.config.ts "$@") > "$log" 2>&1
else
  (cd "$WT" && flock /tmp/frbench/heavy.lock pnpm vitest run --project unit "$@") > "$log" 2>&1
fi
rc=$?
cp "$orig" "$WT/$file"
if cmp -s "$WT/$file" "$orig"; then restored=restored; else restored=NOT-RESTORED; fi
fails=$(grep -E "Tests +[0-9]+" "$log" | tail -1)
failed_names=$(grep -E "^ +(FAIL|×)" "$log" | head -8 | tr '\n' ' ')
echo "[$id] rc=$rc $restored | $fails | $failed_names"
