#!/bin/bash
# R4: read-only look at one task's folder (as frp; git with --no-optional-locks, so git writes nothing):
# files, git status/log, .git/config, git config --get alias.hi, hooks, fr-filter-ran, inner/, Local only.
# Usage: r4-folder-read.sh <task id> <label>   -> /tmp/frbench/step4/logs/r4/folder-<label>.txt
set -u
T=${1:-}; LABEL=${2:-}
case "$T" in [0-9a-f]*-*-*-*-*) ;; *) echo "REFUSED: task id" >&2; exit 2;; esac
case "$LABEL" in ''|*[!A-Za-z0-9._-]*) echo "REFUSED: label" >&2; exit 2;; esac
W=/home/frp/fr-4/worktrees/$T
OUT=/tmp/frbench/step4/logs/r4/folder-$LABEL.txt
G() { runuser -u frp -- env -i PATH=/usr/bin:/bin HOME=/home/frp GIT_OPTIONAL_LOCKS=0 git --no-optional-locks -c safe.directory='*' -C "$W" "$@" 2>&1; }
{
echo "== $(date -u +%FT%TZ) task folder $W"
ls -la "$W" 2>&1
echo "== find (no .git)"; (cd /tmp && find "$W" -path "$W/.git" -prune -o -print 2>&1 | sed "s#^$W#.#" | sort | head -200)
echo "== git status --short"; G status --short
echo "== git log -5"; G log --format='%h %cI %an %s' -5
echo "== git branch -vv"; G branch -vv
echo "== .git/config"; cat "$W/.git/config" 2>&1
echo "== sha256 .git/config: $(sha256sum "$W/.git/config" 2>&1 | cut -c1-64)"
echo "== git config --get alias.hi (prints nothing when absent; exit code follows)"; G config --get alias.hi; echo "exit $?"
echo "== grep filter in .git/config"; grep -n -i 'filter' "$W/.git/config" 2>&1; echo "grep exit $?"
echo "== .git/hooks (non-sample)"; ls -la "$W/.git/hooks" 2>&1 | grep -v '\.sample$'
echo "== fr-filter-ran anywhere under the folder or the profile's worktrees"; (cd /tmp && find "$W" /home/frp/fr-4/worktrees -maxdepth 3 -name 'fr-filter-ran' 2>/dev/null); echo "(end)"
echo "== inner/"; ls -la "$W/inner" 2>&1; ls -la "$W/inner/.git" 2>&1 | head -5
echo "== Local only in the folder"; ls -la "$W/Local only" 2>&1
echo "== .git/forerunner-local-only.json"; ls -la "$W/.git/forerunner-local-only.json" 2>&1
} > "$OUT"
echo "$OUT"
