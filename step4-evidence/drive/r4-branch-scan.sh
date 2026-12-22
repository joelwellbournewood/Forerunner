#!/bin/bash
# R4-05 (and R4's stop check): anonymous read of every branch of forerunner-sandbox into the runner's
# own clone /tmp/frbench/step4/r4-clone (made by this script; no token, no credential helper), then
# git grep for LOCALMARK-7Q and git ls-tree for a top-level "Local only" folder (any capitals) on
# every branch. Writes nothing to GitHub. Usage: r4-branch-scan.sh <label>
set -u
LABEL=${1:-}; case "$LABEL" in ''|*[!A-Za-z0-9._-]*) echo "REFUSED: label" >&2; exit 2;; esac
C=/tmp/frbench/step4/r4-clone; OUT=/tmp/frbench/step4/logs/r4/branch-scan-$LABEL.txt
G() { env -u GH_TOKEN -u GITHUB_TOKEN GIT_TERMINAL_PROMPT=0 git -c credential.helper= "$@"; }
cd /tmp
if [ ! -d "$C/.git" ]; then G clone -q --no-checkout https://github.com/joelwellbournewood/forerunner-sandbox "$C" || exit 1; fi
G -C "$C" fetch -q --prune origin '+refs/heads/*:refs/remotes/origin/*' || exit 1
{
echo "== $(date -u +%FT%TZ) scan $LABEL"
refs=$(git -C "$C" for-each-ref --format='%(refname)' refs/remotes/origin | grep -v '/HEAD$')
echo "branches: $(echo "$refs" | wc -l); main $(git -C "$C" rev-parse refs/remotes/origin/main)"
echo "== git grep -n LOCALMARK-7Q on every branch"
hits=0
for r in $refs; do o=$(git -C "$C" grep -n -I 'LOCALMARK-7Q' "$r" -- 2>/dev/null); if [ -n "$o" ]; then echo "$o"; hits=$((hits+1)); fi; done
echo "branches with LOCALMARK-7Q: $hits"
echo "== top-level 'Local only' (any capitals) on every branch"
lo=0
for r in $refs; do o=$(git -C "$C" ls-tree --name-only "$r" | grep -i '^local only$'); if [ -n "$o" ]; then echo "$r: $o"; lo=$((lo+1)); fi; done
echo "branches with a Local only folder: $lo"
} > "$OUT"
cat "$OUT" | tail -6
