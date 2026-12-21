#!/bin/sh
# dev only: build and run; on a failure show the failing line, its context and the nearest section note
D=$(dirname "$0"); S=$D/../..
sh $D/devrun.sh > $D/run.log 2>&1
grep '^DEV' $D/run.log | cut -c1-3000
tail -4 $D/run.log | cut -c1-600
LN=$(grep -o 'fix27.py", line [0-9]*' $D/run.log | tail -1 | grep -o '[0-9]*$')
if [ -n "$LN" ]; then
  awk -v n=$LN 'NR<=n && (/^# check [0-9]+/ || /^# [A-Z][0-9]+[ :(\/]/ || /^# ----/) {l=NR": "$0} END{print "SECTION " l}' $S/check27/fix27.py | cut -c1-200
  sed -n "$((LN-2)),$((LN+4))p" $S/check27/fix27.py | cut -c1-260
fi
