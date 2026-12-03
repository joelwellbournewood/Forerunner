#!/bin/bash
# Run one vitest case N times, each in its own process; optional CPU pin.
# Usage: f3-repeat.sh <out-dir> <times> <pin: none|0> <name pattern>
out="$1"
times="$2"
pin="$3"
pattern="$4"
mkdir -p "$out"
cd /home/user/Forerunner/.claude/worktrees/wf_7e3ad0f5-7b9-1/apps/ui || exit 2
pass=0
fail=0
for i in $(seq 1 "$times"); do
  if [ "$pin" = "none" ]; then
    npx vitest run --config vitest.config.ts test/project-overview.test.tsx -t "$pattern" > "$out/run-$i.log" 2>&1
  else
    taskset -c "$pin" npx vitest run --config vitest.config.ts test/project-overview.test.tsx -t "$pattern" > "$out/run-$i.log" 2>&1
  fi
  code=$?
  line=$(grep -E "Tests +[0-9]" "$out/run-$i.log" | tail -1)
  echo "run $i exit=$code $line"
  if [ "$code" = "0" ]; then pass=$((pass + 1)); else fail=$((fail + 1)); fi
done
echo "pass=$pass fail=$fail"
