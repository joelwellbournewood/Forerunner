#!/bin/bash
# gu.sh BUNDLE pattern-args... : only show UNPL / OTHER
B=$1; shift
N=${N:-2} ./g.py "$B" "$@" | awk '/^(OK |UNPL|OTHER)/{show=($1!="OK")} /^files /{print; next} show{print}'
