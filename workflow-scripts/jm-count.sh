#!/bin/bash
# usage: jm-count.sh <rev or WORK> files...
rev=$1; shift
for f in "$@"; do
  if [ "$rev" = WORK ]; then c=$(cat "$f"); else c=$(git show "$rev:$f"); fi
  d=$(printf '%s\n' "$c" | grep -cE '^describe(\.[a-zA-Z]+)?\(')
  t=$(printf '%s\n' "$c" | grep -cE '^\s*(it|test)(\.(skipIf\([^)]*\)|runIf\([^)]*\)|each\([^)]*\)|skip|only|concurrent|sequential))*\(')
  echo "$f describes=$d cases=$t"
done
