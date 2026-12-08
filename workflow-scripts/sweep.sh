#!/bin/bash
# usage: sweep.sh BUNDLE pattern [pattern...]  (fixed-string), prints gaps (files not in BUNDLE)
B=baf7376939779c1e2177f532dfc860b6435aedc1; R=/home/user/Forerunner
BUN=$1; shift
for pat in "$@"; do
  n=$(git -C $R grep -l -I -F -e "$pat" $B -- . ':!docs/status' ':!CHANGELOG.md' | wc -l)
  echo "=== [$pat] files=$n"
  git -C $R grep -l -I -F -e "$pat" $B -- . ':!docs/status' ':!CHANGELOG.md' | sed "s/^$B://" | BUN=$BUN python3 -c "
import sys,os
sys.path.insert(0,'.')
from place import where
bun=os.environ['BUN']
for l in sys.stdin:
    f=l.strip()
    w=where(f)
    if any(x.startswith(bun+':') for x in w): continue
    print('   ',f,'->',' '.join(w) if w else 'UNPLACED')
"
done
