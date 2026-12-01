#!/usr/bin/env bash
# Every 5 minutes: copy the running sub-run's local fix/<key> and fixup-<key> branches to
# origin claude/nifty-knuth-f9udt0-backup/<prefix>-fix-<key> / -fixup-<key> (fast-forward only, never force),
# and copy the workflow journal to /tmp/frbench/journals/ so a wiped machine can resume.
# Usage: push-branches-loop.sh <prefix e.g. w8g> <runId e.g. wf_a3771eea-0b7>
PREFIX="$1"; RUN="$2"
REPO=/home/user/Forerunner
WF=/root/.claude/projects/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/subagents/workflows/$RUN
LOG=/tmp/frbench/push-branches-$PREFIX.log
mkdir -p /tmp/frbench/journals
declare -A LAST
while true; do
  for b in $(git -C "$REPO" for-each-ref --format='%(refname:short)' 'refs/heads/fix/*' 'refs/heads/fixup-*'); do
    sha=$(git -C "$REPO" rev-parse "$b")
    [ "${LAST[$b]:-}" = "$sha" ] && continue
    name="$PREFIX-${b//\//-}"
    if git -C "$REPO" push -q origin "$sha:refs/heads/claude/nifty-knuth-f9udt0-backup/$name" 2>>"$LOG"; then
      LAST[$b]=$sha; echo "$(date -u +%H:%M) pushed $b $sha -> $name" >>"$LOG"
    else
      echo "$(date -u +%H:%M) push refused for $b $sha (non-fast-forward or network); left as is" >>"$LOG"
    fi
  done
  [ -f "$WF/journal.jsonl" ] && cp -p "$WF/journal.jsonl" "/tmp/frbench/journals/$RUN.journal.jsonl"
  sleep 300
done
