#!/bin/sh
# dev only: run devrun.sh, then show the failing line of fix25.py with the comments above it
D=$(dirname "$0"); S=$D/../..
out=$(sh $D/devrun.sh 2>&1)
echo "$out" | tail -4
ln=$(echo "$out" | grep -o 'fix25.py", line [0-9]*' | tail -1 | grep -o '[0-9]*$')
[ -n "$ln" ] && awk -v L="$ln" 'NR>=L-12 && NR<=L+2 {print NR": "$0}' $S/check25/fix25.py | grep -n '' | tail -15 | cut -c1-220
