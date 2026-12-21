#!/bin/bash
# R0-01 (free): the installed app's self-test and `fr doctor` (the bundled CLI, run the way the shell
# runs it, install.rs from_bundled) as frp on fr-4smoke with the stand-in model, plus the ledger
# before and after. Writes only under /tmp/frbench/step4/logs.
. /tmp/frbench/step4/drive/frenv-4smoke-fake.sh
frenv_guard || exit 2
L=/tmp/frbench/step4/logs; R=/usr/lib/Forerunner/runtime; cd /tmp
ts(){ date -u +%FT%T.%3NZ; }
echo "$(ts) ledger before: $(runuser -u frp -- python3 -I /tmp/frbench/step4/drive/ledger-4smoke.py)"
echo "$(ts) frp processes before: $(pgrep -u frp | wc -l)"
echo "$(ts) self-test start"
s=$(date +%s.%N)
runuser -u frp -- env -i $FRENV /usr/bin/forerunner-desktop --self-test --report $L/r0-01-self-test.json > $L/r0-01-self-test-stdout.log 2> $L/r0-01-self-test-stderr.log
rc=$?; e=$(date +%s.%N)
echo "$(ts) self-test end exit=$rc wall=$(echo "$e - $s" | bc) s"
echo "$(ts) frp processes after self-test: $(pgrep -u frp | wc -l)"
echo "$(ts) fr doctor (bundled CLI: $R/node/node $R/node_modules/tsx/dist/cli.mjs $R/packages/runtime/src/cli/main.ts doctor; cwd $R; TSX_TSCONFIG_PATH=$R/tsconfig.json)"
echo "$(ts) fr on PATH for frp: $(runuser -u frp -- env -i $FRENV sh -c 'command -v fr || echo none')"
runuser -u frp -- env -i $FRENV TSX_TSCONFIG_PATH=$R/tsconfig.json sh -c "cd $R && exec $R/node/node $R/node_modules/tsx/dist/cli.mjs $R/packages/runtime/src/cli/main.ts doctor" > $L/r0-01-fr-doctor.txt 2> $L/r0-01-fr-doctor-stderr.log
echo "$(ts) fr doctor exit=$?"
runuser -u frp -- env -i $FRENV TSX_TSCONFIG_PATH=$R/tsconfig.json sh -c "cd $R && exec $R/node/node $R/node_modules/tsx/dist/cli.mjs $R/packages/runtime/src/cli/main.ts doctor --json" > $L/r0-01-fr-doctor.json 2>> $L/r0-01-fr-doctor-stderr.log
echo "$(ts) fr doctor --json exit=$?"
echo "$(ts) frp processes after doctor: $(pgrep -u frp | wc -l)"
echo "$(ts) ledger after: $(runuser -u frp -- python3 -I /tmp/frbench/step4/drive/ledger-4smoke.py)"
