#!/bin/bash
cd /tmp/frbench/statuswrite-wt || exit 1
T=packages/runtime/test/skills-read-once.test.ts
run() { flock /tmp/frbench/heavy.lock npx vitest run --project unit $T 2>&1 | sed 's/\x1b\[[0-9;]*m//g' > "$1"; }
git stash push -q -m sw-fix -- packages/runtime/src || exit 1
echo "=== BEFORE FIX (src at $(git rev-parse --short HEAD), diff in src: $(git diff --stat packages/runtime/src | wc -l) lines)"
run /tmp/frbench/sw-measure/ff2-before.log
git stash pop -q || { echo STASH POP FAILED; exit 1; }
grep -E "Tests |✓|×|AssertionError|❯ .*skills-read-once.test.ts:[0-9]+" /tmp/frbench/sw-measure/ff2-before.log | head
echo "=== AFTER FIX (diff in src: $(git diff --stat packages/runtime/src | tail -1))"
run /tmp/frbench/sw-measure/ff2-after.log
grep -E "Tests |✓|×|AssertionError|❯ .*skills-read-once.test.ts:[0-9]+" /tmp/frbench/sw-measure/ff2-after.log | head
echo DONE
