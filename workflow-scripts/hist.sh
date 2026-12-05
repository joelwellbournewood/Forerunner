#!/bin/bash
# For each run since 2026-11-01, every Windows job's attempt: the case's result and time.
cd /home/user/Forerunner
out=/tmp/frbench/sg-hist/results.tsv
: > $out
one() {
  wf=$1; run=$2; sha=$3; created=$4
  gh api "repos/{owner}/{repo}/actions/runs/$run/jobs?per_page=100&filter=all" --jq '.jobs[] | select(.name|test("windows")) | select(.name|test("check|UI unit|tauri build")) | [.id, .name, .run_attempt, .conclusion] | @tsv' 2>/dev/null | while IFS=$'\t' read jid jname att concl; do
    res=$(gh api "repos/{owner}/{repo}/actions/jobs/$jid/logs" 2>/dev/null | sed 's/\x1b\[[0-9;]*m//g' | grep -E "[✓×] stop on a session nothing runs|timed out waiting for the agent to be free" | sed -E 's/^\S+ +//' | sed -E 's/stop on a session nothing runs.*\(design §4.10\)/CASE/' | head -3 | tr '\n' '|')
    printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n" "$wf" "$run" "$sha" "$created" "$jname" "$att" "$concl" "$res" >> $out
  done
}
export -f one
export out
{ awk -F'\t' '$6>="2026-11-01" {print "ci\t"$1"\t"$3"\t"$6}' /tmp/frbench/sg-ci-runs.tsv; awk -F'\t' '$6>="2026-11-01" {print "desktop\t"$1"\t"$3"\t"$6}' /tmp/frbench/sg-desktop-runs.tsv; } | xargs -P 4 -L 1 bash -c 'one "$0" "$1" "$2" "$3"'
echo done
