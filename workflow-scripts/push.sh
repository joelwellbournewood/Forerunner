#!/bin/bash
set -u
unset FORERUNNER_ANTHROPIC_API_KEY FORERUNNER_TEST_GITHUB_TOKEN GH_TOKEN GITHUB_TOKEN
cd /tmp/frbench/c1fx-wt
BASE=581c5f7a2801ffe96b63f607bcb84ec8600bcc00
git fetch -q origin claude/nifty-knuth-f9udt0 || { echo "FETCH-FAILED"; exit 2; }
NOW=$(git rev-parse FETCH_HEAD)
echo "origin=$NOW"
echo "u100-count=$(git show FETCH_HEAD:docs/status/UPDATE-LOG.md | grep -c '^### U-100')"
if [ "$NOW" != "$BASE" ]; then
  echo "ORIGIN-MOVED"; git log --oneline $BASE..$NOW
  exit 3
fi
git merge-base --is-ancestor FETCH_HEAD HEAD || { echo "NOT-FF"; exit 4; }
for d in 0 2 4 8 16; do
  [ $d -gt 0 ] && sleep $d
  out=$(git push origin HEAD:claude/nifty-knuth-f9udt0 2>&1); rc=$?
  echo "$out" | tail -3
  [ $rc -eq 0 ] && { echo "PUSHED"; exit 0; }
  echo "$out" | grep -qiE "could not resolve|connection|timed out|network|unable to access|RPC failed|reset" || { echo "PUSH-REFUSED"; exit 5; }
done
echo "PUSH-FAILED-NETWORK"; exit 6
