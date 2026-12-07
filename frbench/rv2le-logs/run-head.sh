#!/bin/bash
cd /tmp/frbench/rv2le-head
flock /tmp/frbench/heavy.lock npx vitest run --project unit packages/runtime/test/chat-recall.test.ts packages/state/test/merge-merged-at.test.ts packages/runtime/test/chat-facts.test.ts > /tmp/frbench/rv2le-logs/head-unit.log 2>&1; echo "EXIT $?" >> /tmp/frbench/rv2le-logs/head-unit.log
cd apps/ui
flock /tmp/frbench/heavy.lock npx vitest run --config vitest.config.ts test/real-daemon-chat-truth.test.ts test/session.test.tsx test/session-log-figures.test.ts test/real-daemon-session-log-money.test.ts test/setup-assistant.test.tsx test/real-daemon-setup-cap.test.ts test/real-daemon-task-times.test.ts > /tmp/frbench/rv2le-logs/head-ui.log 2>&1; echo "EXIT $?" >> /tmp/frbench/rv2le-logs/head-ui.log
