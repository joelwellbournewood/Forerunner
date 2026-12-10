#!/usr/bin/env bash
# Back up the session's plan files to origin claude/nifty-knuth-f9udt0-backup/plan-files.
# frbench/ <- /tmp/frbench (no logs, screenshots, bench folders, workflow-scripts copy)
# workflow-scripts/ <- .claude/worktrees/_wf-scripts/*.js + scratchpad *.cjs/*.html/*.sh
# Signed commit on top of the remote branch; never force-pushes.
set -euo pipefail
MSG="${1:-plan-file backup}"
REPO=/home/user/Forerunner
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
REF=refs/heads/claude/nifty-knuth-f9udt0-backup/plan-files
cd "$REPO"
for i in 1 2 3 4; do
  git fetch -q origin "+$REF:refs/remotes/origin/backup/plan-files" && break || sleep $((i*2))
done
PARENT=$(git rev-parse refs/remotes/origin/backup/plan-files)
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/frbench" "$STAGE/workflow-scripts"
( cd /tmp/frbench && find . \( -type d \( -name node_modules -o -path './pm5-new' -o -path './pm5-old' -o -path './wt-*' -o -path './merge-sk-oldcode' -o -path './stepP/docker' -o -path './stepP/profile' -o -path './stepP/dl' -o -path './stepP/ui-dist' -o -path './stepP/logs' -o -path './real-project' -o -path './slowdocker' \) -prune \) -o -type f \
    ! -path './workflow-scripts/*' ! -name '*.log' ! -name '*.out' ! -name '*.png' ! -name '*.jpg' \
    ! -path '*/screenshots/*' ! -path './bench/*' ! -path './bench-*/*' ! -path '*/node_modules/*' ! -name 'heavy.lock' ! -name 'bench.json' ! -name 'githost.json' ! -name 'results.sarif' \
    ! -path './*/home/*' ! -path './*/browser-profile/*' ! -name 'vault*.key' ! -name 'vault*.json' ! -name '.vault*' \
    -size -20M -print0 | xargs -0 -r cp -p --parents -t "$STAGE/frbench" )
# Leave out git worktrees and any other checkout (a directory holding .git): git would store them as empty commit links.
find "$STAGE/frbench" -name .git -prune -printf '%h\0' | xargs -0 -r rm -rf
cp -p /tmp/frbench/workflow-scripts/* "$STAGE/workflow-scripts/" 2>/dev/null || true
cp -p "$REPO"/.claude/worktrees/_wf-scripts/*.js "$STAGE/workflow-scripts/" 2>/dev/null || true
cp -p "$SP"/*.cjs "$SP"/*.html "$SP"/*.sh "$STAGE/workflow-scripts/" 2>/dev/null || true
# Secret guard (the repository is public): refuse to back up if any real secret's value is in what would be committed.
# Values are read from the environment and passed to grep through a pattern file, never printed or put on a command line.
PATS=$(mktemp); trap 'rm -rf "$STAGE" "$PATS"' EXIT
for V in "${FORERUNNER_ANTHROPIC_API_KEY:-}" "${FORERUNNER_TEST_GITHUB_TOKEN:-}" "${ANTHROPIC_API_KEY:-}"; do
  [ "${#V}" -ge 16 ] && printf '%s\n' "$V" >> "$PATS"
done
if [ -s "$PATS" ] && grep -rlF -f "$PATS" "$STAGE" > /dev/null 2>&1; then
  echo "backup: refused: a secret value is in the staged files (names: $(grep -rlF -f "$PATS" "$STAGE" | sed "s#^$STAGE/##" | head -5 | tr '\n' ' '))" >&2; exit 1
fi
if find "$STAGE" -name 'vault*.key' | grep -q .; then echo "backup: refused: a vault key file is staged" >&2; exit 1; fi
export GIT_INDEX_FILE=$(mktemp)
rm -f "$GIT_INDEX_FILE"
git read-tree "$PARENT"
# Drop commit links (mode 160000) earlier backups stored for checkouts; they hold no files.
git ls-files -s -- frbench | awk -F'\t' '{split($1,a," "); if (a[1]=="160000") print $2}' | git update-index --force-remove --stdin
# Drop command output files (*.out): earlier backups stored some that hold local bench daemon tokens (gitleaks, 8 Dec).
git ls-files -- frbench | grep -E '\.out$' | git update-index --force-remove --stdin || true

git --work-tree="$STAGE" add -f --ignore-removal frbench
git --work-tree="$STAGE" add -f --ignore-removal workflow-scripts
TREE=$(git write-tree)
rm -f "$GIT_INDEX_FILE"; unset GIT_INDEX_FILE
if [ "$TREE" = "$(git rev-parse "$PARENT^{tree}")" ]; then echo "backup: no change ($PARENT)"; exit 0; fi
BODY=$(printf '%s\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>\nClaude-Session: https://claude.ai/code/session_01RnhAjh3NRzs8pWu1az7fYz\n' "$MSG")
C=$(GIT_AUTHOR_NAME=Claude GIT_AUTHOR_EMAIL=noreply@anthropic.com GIT_COMMITTER_NAME=Claude GIT_COMMITTER_EMAIL=noreply@anthropic.com \
    git commit-tree -S "$TREE" -p "$PARENT" -m "$BODY")
git cat-file -p "$C" | grep -q "BEGIN SSH SIGNATURE" || { echo "backup: commit not signed" >&2; exit 1; }
for i in 1 2 3 4; do
  git push -q origin "$C:$REF" && { echo "backup: pushed $C"; exit 0; } || sleep $((2**i))
done
echo "backup: push failed" >&2; exit 1
