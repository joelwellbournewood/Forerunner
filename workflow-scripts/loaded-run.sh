#!/bin/bash
# Run one vitest command pinned to CPU 0 with three busy loops on the same CPU (a loaded runner).
# Usage: loaded-run.sh <log> <vitest args...>
log="$1"
shift
pids=()
for k in 1 2 3; do
  taskset -c 0 sh -c 'while :; do :; done' &
  pids+=($!)
done
taskset -c 0 npx vitest run --config vitest.config.ts "$@" > "$log" 2>&1
code=$?
kill "${pids[@]}"
echo "vitest-exit=$code"
