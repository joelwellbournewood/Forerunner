#!/bin/bash
# usage: runcase.sh <label> <project> <file> [-t pattern]
label=$1; shift; proj=$1; shift; file=$1; shift
cd /tmp/frbench/check2-helpers-core
export DOCKER_HOST=unix:///tmp/frbench/check2-hc-dk/docker/docker.sock
log=/tmp/frbench/check2-w-$label.log
flock /tmp/frbench/heavy.lock npx vitest run --project $proj $file "$@" > $log 2>&1
echo "exit $?"
grep -E "^ *(✓|×|↓)|Test Files|Tests  " $log | cut -c1-260 | tail -25
grep -nE "AssertionError|Error:|expected|Expected|Received|❯ .*test.ts:[0-9]+" $log | head -30 | cut -c1-300
