#!/bin/bash
# usage: pf-rep.sh <label> [slow]
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
cd /tmp/frbench/sgfu-wt/apps/ui
P="$PATH"
if [ "$2" = "slow" ]; then P="$SP/sg-slowgit:$PATH"; fi
PAT="Redo while the task.s work is being taken out is refused in words|after three samples of a kind at half the guess|with the only key refused and two ready tasks"
for i in $(seq 1 10); do
  PATH="$P" npx vitest run --config vitest.config.ts test/real-daemon.test.ts -t "$PAT" --reporter=verbose > $SP/pf-$1-$i.log 2>&1
  ec=$?
  t=$(grep -h ' [✓×] test/real-daemon' $SP/pf-$1-$i.log | sed -E 's/.*(Redo while|after three samples|with the only key).* ([0-9]+)ms.*/\1=\2/' | tr '\n' ' ')
  echo "$1 run $i exit=$ec $t $(grep -h 'Tests ' $SP/pf-$1-$i.log)"
done
