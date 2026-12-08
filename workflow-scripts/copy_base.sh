#!/bin/bash
# Copy the new tests and cases of HL-15/HL-21 into the base copy.
set -e
W=/home/user/Forerunner/.claude/worktrees/wf_e0037385-0a0-1
B=/tmp/frbench/helpers-visible/base
for f in evals/test/checks.test.ts evals/test/eval-sets.test.ts evals/test/runner.test.ts \
  packages/runtime/test/eval-runner-guards.test.ts packages/runtime/test/calibration-job.test.ts \
  packages/runtime/test/helpers-eval-driver.test.ts packages/runtime/test/helpers-run.test.ts \
  scripts/helpers-eval.test.ts; do
  mkdir -p "$B/$(dirname $f)"
  cp "$W/$f" "$B/$f"
done
cp "$W"/evals/registry/evals/coder/0[23]*-helper-*.json "$B/evals/registry/evals/coder/"
cp "$W"/evals/registry/evals/researcher/0[23]*-helper-*.json "$B/evals/registry/evals/researcher/"
echo copied
