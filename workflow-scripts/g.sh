#!/bin/bash
# usage: g.sh -E|-F pattern path...   prints file:line:text at base
B=baf7376939779c1e2177f532dfc860b6435aedc1; R=/home/user/Forerunner
mode=$1; pat=$2; shift 2
git -C $R grep -n -I $mode -e "$pat" $B -- "$@" | sed "s#^$B:##"
