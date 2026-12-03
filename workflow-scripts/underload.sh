#!/bin/sh
# Runs one UI test file N times pinned to one core that two busy loops share (a slow runner).
# usage: underload.sh <ui dir> <test file> <times> [-t filter]
ui="$1"; file="$2"; times="$3"; shift 3
burners=""
k=0
while [ "$k" -lt "${BURNERS:-2}" ]; do
  k=$((k + 1))
  timeout 1500 taskset -c 3 sh -c 'while :; do :; done' &
  burners="$burners $!"
done
cd "$ui" || exit 1
pass=0; fail=0
i=0
while [ "$i" -lt "$times" ]; do
  i=$((i + 1))
  out=$(timeout 600 taskset -c 3 npx vitest run --config vitest.config.ts "$file" "$@" 2>&1)
  line=$(printf '%s\n' "$out" | grep -E "^ +Tests  " | tail -1)
  if printf '%s\n' "$out" | grep -qE "Tests  .*failed"; then
    fail=$((fail + 1))
    printf '%s\n' "$out" | grep -E "×|Unable to find" | head -6
  else
    pass=$((pass + 1))
  fi
  echo "run $i: $line"
done
kill $burners 2>/dev/null
echo "passed runs: $pass, failed runs: $fail"
