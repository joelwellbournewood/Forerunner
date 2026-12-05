#!/bin/bash
# Wait for the host count to finish, then failing-first (fix stashed) and the fixed run.
OUT=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/tasks/bjwh983w2.output
until grep -q "== statuswrite-wt" "$OUT" 2>/dev/null; do sleep 5; done
sleep 3
cd /tmp/frbench/statuswrite-wt || exit 1
git stash push -q -m sw-fix -- packages/runtime/src || exit 1
git diff --stat packages/runtime/src
echo "=== BEFORE FIX (src at 84855a06)"
flock /tmp/frbench/heavy.lock npx vitest run --project unit packages/runtime/test/skills-read-once.test.ts 2>&1 | sed 's/\x1b\[[0-9;]*m//g' > /tmp/frbench/sw-measure/ff-before.log
git stash pop -q || { echo STASH POP FAILED; exit 1; }
git diff --stat packages/runtime/src
grep -E "Tests |✓|×|FAIL|AssertionError|Expected|Received|expected" /tmp/frbench/sw-measure/ff-before.log | head -40
echo "=== AFTER FIX"
flock /tmp/frbench/heavy.lock npx vitest run --project unit packages/runtime/test/skills-read-once.test.ts 2>&1 | sed 's/\x1b\[[0-9;]*m//g' > /tmp/frbench/sw-measure/ff-after.log
grep -E "Tests |✓|×|FAIL|AssertionError|Expected|Received|expected" /tmp/frbench/sw-measure/ff-after.log | head -40
