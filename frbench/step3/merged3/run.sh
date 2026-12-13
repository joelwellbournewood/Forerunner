#!/bin/bash
cd /home/user/Forerunner
L=/tmp/frbench/step3/merged3
echo "start $(date -u +%H:%M:%S)" > $L/progress.txt
flock /tmp/frbench/heavy.lock pnpm check > $L/check.txt 2>&1; echo "check exit $? $(date -u +%H:%M:%S)" >> $L/progress.txt
(cd apps/ui && flock /tmp/frbench/heavy.lock pnpm exec vitest run --config vitest.config.ts) > $L/ui.txt 2>&1; echo "ui exit $? $(date -u +%H:%M:%S)" >> $L/progress.txt
flock /tmp/frbench/heavy.lock pnpm test:integration > $L/integration.txt 2>&1; echo "integration exit $? $(date -u +%H:%M:%S)" >> $L/progress.txt
flock /tmp/frbench/heavy.lock pnpm test:e2e > $L/e2e.txt 2>&1; echo "e2e exit $? $(date -u +%H:%M:%S)" >> $L/progress.txt
mkdir -p /tmp/frbench/step3/long-temp-folder-like-windows-appdata-local-temp
TMPDIR=/tmp/frbench/step3/long-temp-folder-like-windows-appdata-local-temp flock /tmp/frbench/heavy.lock pnpm exec vitest run packages/runtime/test/continue-carries.test.ts packages/runtime/test/where-last-run-stopped.test.ts packages/runtime/test/research-web.test.ts packages/runtime/test/budget-pause.test.ts packages/capabilities/test/web-fetch.test.ts > $L/longtmp.txt 2>&1; echo "longtmp exit $? $(date -u +%H:%M:%S)" >> $L/progress.txt
echo done >> $L/progress.txt
