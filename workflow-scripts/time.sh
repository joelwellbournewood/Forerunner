#!/bin/bash
S=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
for wt in statuswrite-rv-pre statuswrite-rv-old statuswrite-rv; do
  for slow in "" 0.12; do
    cd /tmp/frbench/$wt
    out=$(PATH=$S/gitwrap:$PATH GITSLOW=$slow npx vitest run --project unit --reporter=verbose packages/runtime/test/loop-docs.test.ts -t "amendment 2|C-57, w8-status-write" 2>&1)
    echo "$wt slow=${slow:-0}:"; echo "$out" | grep -E "^ +(✓|×)" | sed -E 's/(w8-status-write \(amendment 2\)|C-57, w8-status-write).*[^0-9]([0-9]+ms)$/\1 \2/' | grep -oE "(amendment 2\)|C-57, w8-status-write\)?) [0-9]+ms"
  done
done
