#!/bin/bash
S=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
cd /home/user/Forerunner/.claude/worktrees/wf_c2771931-899-1/apps/ui
export TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp
T="lists release-notes under the project before any session|first read fails with nothing kept|meets GitHub's rate limit|outlasts the list's wait and then fails|lists Bad_Name and nodesc|after a restart with the git host down|the line says every agent but not"
run() { f=$1; name=$2; pat=$3; shift 3; if [ -n "$pat" ]; then env "$@" timeout 2400 pnpm exec vitest run --config vitest.config.ts $f -t "$pat" > $S/rep-$name.out 2>&1; else env "$@" timeout 2400 pnpm exec vitest run --config vitest.config.ts $f > $S/rep-$name.out 2>&1; fi; echo "$name rc=$? $(grep -E 'Tests ' $S/rep-$name.out) $(grep -E 'AssertionError' $S/rep-$name.out | head -2)" >> $S/rep-ui.summary; }
: > $S/rep-ui.summary
for i in 2 3 4 5; do run test/real-daemon-skills.test.ts rds-shim-$i "$T" SLOWGIT_S=0 SLOWGIT_MATCH=.git SLOWGIT_FETCH_S=3.5 PATH=$S/slowgit3:$PATH; done
for i in 1 2 3 4 5; do run test/real-daemon-skills.test.ts rds-plain-$i "" X=1; done
for i in 1 2 3 4 5; do run test/two-installs.test.ts two-shim-$i "a skill on team/shared's default branch" SLOWGIT_S=0 SLOWGIT_MATCH=.git SLOWGIT_FETCH_S=3.5 PATH=$S/slowgit3:$PATH; done
for i in 1 2 3 4 5; do run test/two-installs.test.ts two-plain-$i "a skill on team/shared's default branch" X=1; done
echo DONE >> $S/rep-ui.summary
