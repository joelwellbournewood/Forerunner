#!/usr/bin/env bash
# Usage: run-suite.sh <repo-copy-dir> <log-file>
# Runs node --test from the repo copy, records the summary and the files the run changed
# (compared with the pristine repo).
set -u
dir="$1"; log="$2"
pristine=/tmp/frbench/stepP/judge/repo
{
  echo "### run in $dir at $(date -u +%FT%TZ)"
  echo "### before run: diff -r against pristine"
  diff -rq "$pristine" "$dir"
  cd "$dir" || exit 2
  /opt/node22/bin/node --test 2>&1
  echo "### exit code: $?"
  echo "### after run: diff -r against pristine"
  diff -rq "$pristine" "$dir"
} > "$log" 2>&1
grep -E '^# (tests|pass|fail|suites|cancelled|skipped)|^### exit code' "$log" | tr '\n' ' '
echo
grep -E '^not ok|^    not ok|^  not ok' "$log" | head -40
