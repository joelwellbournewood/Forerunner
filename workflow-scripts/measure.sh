#!/bin/bash
# usage: measure.sh <commit> <tag>
set -e
S=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
W=/tmp/frbench/stopghost-rv
cd $W
git checkout -q -- apps/ui/test/real-daemon.test.ts
git checkout -q --detach "$1"
F=apps/ui/test/real-daemon.test.ts
L=$(grep -n 'expect(after?.status).toBe("ready");' $F | head -1 | cut -d: -f1)
M=$(grep -n 'it("start check: what runs and what follows' $F | cut -d: -f1)
LOG=$S/gitcalls-$2.log
rm -f $LOG
# end marker first (later line), then start marker
sed -i "${M}a\\    writeFileSync(\"$LOG\", \`\${Date.now()/1000} MARK-END runs \${(await client.runs(projectId)).length} sessions \${(await client.sessions({ projectId })).length}\\\\n\`, { flag: \"a\" });" $F
sed -i "${L}a\\    writeFileSync(\"$LOG\", \`\${Date.now()/1000} MARK-START runs \${(await client.runs(projectId)).length}\\\\n\`, { flag: \"a\" });" $F
sed -n "$((L)),$((L+2))p;$((M+1)),$((M+2))p" $F
cd apps/ui
env FORCE_COLOR=0 GITLOG_FILE=$LOG PATH=$S/countgit:$PATH pnpm vitest run --config vitest.config.ts test/real-daemon.test.ts -t '^the UI client against the real daemon [^:]' --reporter=verbose > $S/run-$2.txt 2>&1 || true
cd $W
git checkout -q -- $F
grep "stop on a session nothing\|Tests " $S/run-$2.txt | cut -c1-200
awk '/MARK-START/{s=1} s&&!/MARK/{n++} /MARK-END/{print "git calls between markers:", n; s=0}' $LOG
grep MARK $LOG
echo "total git calls: $(grep -vc MARK $LOG)"
