#!/bin/bash
WT=/tmp/frbench/check2-helpers-visible
L=/tmp/frbench/check2hv-logs
export DOCKER_HOST=unix:///tmp/frbench/check2hv-docker/docker/docker.sock
cd $WT
echo "start check $(date -u +%T)" > $L/suites-progress.txt
( time flock /tmp/frbench/heavy.lock pnpm check ) > $L/suite-check.log 2>&1; echo "check exit $? $(date -u +%T)" >> $L/suites-progress.txt
free -g | head -2 >> $L/suites-progress.txt
( time flock /tmp/frbench/heavy.lock pnpm test:e2e ) > $L/suite-e2e.log 2>&1; echo "e2e exit $? $(date -u +%T)" >> $L/suites-progress.txt
( time flock /tmp/frbench/heavy.lock pnpm test:injection ) > $L/suite-injection.log 2>&1; echo "injection exit $? $(date -u +%T)" >> $L/suites-progress.txt
( cd apps/ui && time flock /tmp/frbench/heavy.lock npx vitest run --config vitest.config.ts ) > $L/suite-ui.log 2>&1; echo "ui exit $? $(date -u +%T)" >> $L/suites-progress.txt
cp /tmp/frbench/pw-local.config.template.ts $WT/apps/ui/playwright.local.config.ts
( cd apps/ui && time flock /tmp/frbench/heavy.lock npx playwright test --config playwright.local.config.ts ) > $L/suite-pw.log 2>&1; echo "pw exit $? $(date -u +%T)" >> $L/suites-progress.txt
rm -f $WT/apps/ui/playwright.local.config.ts; rm -rf $WT/apps/ui/test-results $WT/apps/ui/playwright-report
echo "done $(date -u +%T)" >> $L/suites-progress.txt
