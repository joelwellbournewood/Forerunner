#!/bin/bash
# The live harness's dry tests with every live credential removed from the environment.
unset FORERUNNER_ANTHROPIC_API_KEY ANTHROPIC_API_KEY FORERUNNER_ANTHROPIC_KEY
for v in $(env | grep -o '^FORERUNNER_TEST_GIT[A-Z_]*'); do unset "$v"; done
cd /home/user/Forerunner/.claude/worktrees/wf_a3771eea-0b7-12 || exit 1
FORCE_COLOR=0 flock /tmp/frbench/heavy.lock pnpm --filter @forerunner/live test
