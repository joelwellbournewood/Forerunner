#!/bin/bash
SP=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
cd /tmp/frbench/sgfu-wt || exit 9
git fetch origin claude/nifty-knuth-f9udt0 2>&1 | tail -1
O=$(git rev-parse FETCH_HEAD); echo "origin=$O"
if ! git merge-base --is-ancestor $O HEAD; then
  git merge-tree --write-tree --merge-base=$(git merge-base $O HEAD) $O HEAD >/dev/null 2>&1 || { echo "REBASE NOT CLEAN"; exit 5; }
  git rebase -S $O 2>&1 | tail -1 || exit 6
  git log --format='%h %s' -3
  flock /tmp/frbench/heavy.lock pnpm check > $SP/sgfu-check3.log 2>&1; ec=$?; echo "check exit=$ec"
  grep -E "Test Files|Tests |docs-check: ok|link-check|secret-scan" $SP/sgfu-check3.log
  [ $ec -eq 0 ] || exit 7
  cd apps/ui
  PAT="Redo while the task.s work is being taken out is refused in words|after three samples of a kind at half the guess|with the only key refused and two ready tasks"
  flock /tmp/frbench/heavy.lock npx vitest run --config vitest.config.ts test/real-daemon.test.ts -t "$PAT" --reporter=verbose > $SP/pf-rebased2.log 2>&1; ec=$?; echo "case exit=$ec"
  grep -hE '(Redo while|after three samples|with the only key).*[0-9]+ms' $SP/pf-rebased2.log | grep -oE '(Redo while|after three samples|with the only key)|[0-9]+ms$' | paste - -
  grep -h "Tests " $SP/pf-rebased2.log
  [ $ec -eq 0 ] || exit 8
  cd /tmp/frbench/sgfu-wt
  git fetch origin claude/nifty-knuth-f9udt0 2>&1 | tail -1
  [ "$(git rev-parse FETCH_HEAD)" = "$O" ] || { echo "ORIGIN MOVED AGAIN"; exit 3; }
fi
git merge-base --is-ancestor $(git rev-parse FETCH_HEAD) HEAD || { echo "not ff"; exit 4; }
for d in 0 2 4 8 16; do
  [ $d -gt 0 ] && sleep $d
  out=$(git push origin HEAD:claude/nifty-knuth-f9udt0 2>&1); ec=$?
  echo "$out" | tail -3; echo "push exit=$ec"
  [ $ec -eq 0 ] && break
  echo "$out" | grep -qiE "could not resolve|connection|timed out|unable to access|RPC failed|early EOF|network" || break
done
echo "head=$(git rev-parse HEAD)"
