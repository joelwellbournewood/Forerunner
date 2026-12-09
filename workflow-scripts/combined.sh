#!/usr/bin/env bash
# Reviewer experiment (never committed): the guards no targeted test caught, weakened all at once;
# the whole root unit suite and the whole UI suite run against them; every file restored.
set -u
WT=/home/user/Forerunner/.claude/worktrees/wf_5a3689dc-f77-3
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
BK=$SP/combined-backup
rm -rf "$BK"; mkdir -p "$BK"
LIST=$SP/combined.list
# Each line: <file>\t<perl expression>
ok=1
while IFS=$'\t' read -r file expr; do
  [ -z "$file" ] && continue
  key=$(echo "$file" | tr '/' '_')
  [ -f "$BK/$key" ] || cp "$WT/$file" "$BK/$key"
  before=$(md5sum "$WT/$file" | cut -d' ' -f1)
  perl -0pi -e "$expr" "$WT/$file"
  after=$(md5sum "$WT/$file" | cut -d' ' -f1)
  if [ "$before" = "$after" ]; then echo "NOT APPLIED: $file :: $expr"; ok=0; fi
done < "$LIST"
restore() {
  for b in "$BK"/*; do
    f=$(basename "$b" | tr '_' '/')
    # file names hold no underscore except in the backup key; map back by search
    :
  done
}
if [ $ok = 1 ]; then
  echo "applied all"
  (cd "$WT" && flock /tmp/frbench/heavy.lock pnpm vitest run --project unit) > "$SP/combined-root.log" 2>&1
  echo "root rc=$?"
  (cd "$WT/apps/ui" && flock /tmp/frbench/heavy.lock pnpm vitest run --config vitest.config.ts) > "$SP/combined-ui.log" 2>&1
  echo "ui rc=$?"
fi
while IFS=$'\t' read -r file expr; do
  [ -z "$file" ] && continue
  key=$(echo "$file" | tr '/' '_')
  cp "$BK/$key" "$WT/$file"
done < "$LIST"
echo "restored"
grep -E "Test Files|Tests " "$SP/combined-root.log" "$SP/combined-ui.log" 2>/dev/null
grep -hE "^ +(FAIL|×)" "$SP/combined-root.log" "$SP/combined-ui.log" 2>/dev/null | sort -u | head -80
echo COMBINED-DONE
