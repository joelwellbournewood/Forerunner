#!/bin/bash
# usage: sw-run.sh <worktree> <label> <n> <sleep or empty> <pattern>
WT=$1; LABEL=$2; N=$3; SLEEP=$4; PAT=${5:-amendment 2}
OUT=/tmp/frbench/sw-measure; mkdir -p $OUT
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
cd $WT
for i in $(seq 1 $N); do
  LOG=$OUT/$LABEL-$i.gitlog; rm -f $LOG
  s=$(date +%s%3N)
  SW_GITLOG=$LOG SW_GITSLEEP=$SLEEP PATH=$SP/sw-git:$PATH npx vitest run --project unit packages/runtime/test/loop-docs.test.ts -t "$PAT" --reporter=verbose > $OUT/$LABEL-$i.out 2>&1
  rc=$?
  e=$(date +%s%3N)
  t=$(sed 's/\x1b\[[0-9;]*m//g' $OUT/$LABEL-$i.out | grep -E "^\s+(✓|×).*[0-9]+ms$" | grep -o "[0-9]*ms$" | tr '\n' ' ')
  echo "$LABEL run $i rc=$rc case=[$t] wall=$((e-s))ms git=$(wc -l < $LOG 2>/dev/null)"
done
