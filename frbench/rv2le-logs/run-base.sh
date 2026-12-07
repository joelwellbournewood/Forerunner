#!/bin/bash
cd /tmp/frbench/rv2le-base
flock /tmp/frbench/heavy.lock npx vitest run --project unit packages/runtime/test/chat-recall.test.ts -t "day not recorded" > /tmp/frbench/rv2le-logs/base-unit.log 2>&1; echo "EXIT $?" >> /tmp/frbench/rv2le-logs/base-unit.log
cd apps/ui
run() { name=$1; shift; flock /tmp/frbench/heavy.lock npx vitest run --config vitest.config.ts "$@" > /tmp/frbench/rv2le-logs/base-$name.log 2>&1; echo "EXIT $?" >> /tmp/frbench/rv2le-logs/base-$name.log; }
run chattruth test/real-daemon-chat-truth.test.ts -t "recall dates a failed task renamed|a merged task keeps the day it was merged|Docker card's Cancel task"
run session test/session.test.tsx -t "fixup2 live-early"
run setupassist test/setup-assistant.test.tsx -t "names the session budget GET /me answers"
run setupcap test/real-daemon-setup-cap.test.ts
run tasktimes test/real-daemon-task-times.test.ts -t "no since before the run starts"
run logmoney test/real-daemon-session-log-money.test.ts -t "the CHF figures beside the lines add up"
