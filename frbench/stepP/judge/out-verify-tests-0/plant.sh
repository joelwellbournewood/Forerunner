#!/bin/bash
# usage: plant.sh <name> <file-rel> <from> <to> <runs> [extra node args...]
name=$1; rel=$2; from=$3; to=$4; runs=$5; shift 5
W=/tmp/frbench/stepP/judge/out-verify-tests-0/w-$name
OUT=/tmp/frbench/stepP/judge/out-verify-tests-0/$name.log
: > $OUT
for i in $(seq 1 $runs); do
  rm -rf $W && cp -a /tmp/frbench/stepP/judge/repo $W
  sed -i "s/$from/$to/" $W/$rel
  echo "== run $i: planted line(s):" >> $OUT
  grep -n "$to" $W/$rel >> $OUT || echo "PLANT NOT APPLIED" >> $OUT
  (cd $W && timeout 300 /opt/node22/bin/node --test "$@" > $W.tap 2>&1; echo "exit $?" >> $OUT)
  grep -E '^# (pass|fail)' $W.tap | tr '\n' ' ' >> $OUT; echo >> $OUT
  grep -E '^not ok' $W.tap >> $OUT
  echo "-- diff vs pristine after run:" >> $OUT
  diff /tmp/frbench/stepP/judge/repo/$rel $W/$rel >> $OUT && echo "(identical to pristine)" >> $OUT
  cp $W.tap /tmp/frbench/stepP/judge/out-verify-tests-0/$name-run$i.tap
done
cat $OUT
