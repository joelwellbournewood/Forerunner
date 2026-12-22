#!/bin/bash
# Runs the installed app's own self-test (forerunner-desktop --self-test --report) as frp on fr-4smoke.
. /tmp/frbench/step4/drive/frenv-smoke.sh
frenv_guard || exit 2
O=/tmp/frbench/step4/smoke/frp-out; L=/tmp/frbench/step4/logs
mkdir -p $O $L; chown frp:frp $O
cd /tmp
echo "start $(date -u +%H:%M:%S.%3N)"
s=$(date +%s.%N)
runuser -u frp -- env -i $FRENV /usr/bin/forerunner-desktop --self-test --report $O/selftest.json > $L/selftest-stdout.log 2> $L/selftest-stderr.log
rc=$?
e=$(date +%s.%N)
echo "end $(date -u +%H:%M:%S.%3N) exit=$rc wall=$(echo "$e - $s" | bc) s"
cp $O/selftest.json /tmp/frbench/step4/smoke/selftest.json 2>/dev/null && echo "report copied"
exit $rc
