#!/bin/bash
S=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
for wt in statuswrite-rv-pre statuswrite-rv-old statuswrite-rv; do
  for slow in "" 0.12; do
    log=$S/git-$wt-${slow:-0}.log; rm -f $log
    cd /tmp/frbench/$wt
    out=$(PATH=$S/gitwrap:$PATH GITCOUNT_LOG=$log GITSLOW=$slow npx vitest run --project unit packages/runtime/test/loop-docs.test.ts -t "amendment 2" 2>&1)
    res=$(echo "$out" | grep -E "Tests +[0-9]" | tr -s ' ')
    dur=$(echo "$out" | grep -E "✓|×" | grep -o "[0-9]\+ms" | tail -1)
    echo "$wt slow=${slow:-0}: git=$(wc -l < $log) $res casetime=$dur"
  done
done
