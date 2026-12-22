#!/bin/bash
# Step 4 readiness gap (5): fr doctor's REAL exit status on fr-4smoke. The first pass logged it as
# echo "$(ts) ... exit=$?", where the $(ts) substitution resets $? first, so it always printed 0
# (drive/r001-selftest-doctor.sh:20,22; drive/r009-appimage-doctor.sh:18). Here the status is taken
# with rc=$? on its own line right after the command. Same command as r001-selftest-doctor.sh (the
# bundled CLI the way install.rs from_bundled runs it), as frp, env -i through the guarded
# frenv-4smoke-fake.sh (stand-in model, no key). Afterwards the vault files the doctor creates
# (config/vault.json + vault.key, made only when they were not there before) are removed, as the
# first pass did; names, sizes and times only, no content read. Writes only under
# /tmp/frbench/step4/logs.
set -u
. /tmp/frbench/step4/drive/frenv-4smoke-fake.sh
frenv_guard || exit 2
L=/tmp/frbench/step4/logs; R=/usr/lib/Forerunner/runtime; P=/home/frp/fr-4smoke; cd /tmp
stamp=$(date -u +%Y%m%dT%H%M%SZ)
OUT=$L/r005-doctor-exit-$stamp.log
ts(){ date -u +%FT%T.%3NZ; }
pre_vault=0; pre_key=0
[ -e $P/config/vault.json ] && pre_vault=1
[ -e $P/config/vault.key ] && pre_key=1
{
echo "$(ts) fr doctor exit-status rerun on $P (bundled CLI: $R/node/node $R/node_modules/tsx/dist/cli.mjs $R/packages/runtime/src/cli/main.ts doctor; cwd $R; TSX_TSCONFIG_PATH=$R/tsconfig.json)"
echo "$(ts) before: config/vault.json present=$pre_vault config/vault.key present=$pre_key"
ls -la --time-style=full-iso $P/config | sed 's/^/  /'
echo "$(ts) frp processes before: $(pgrep -u frp | wc -l)"
} >> $OUT
s=$(date +%s.%N)
runuser -u frp -- env -i $FRENV TSX_TSCONFIG_PATH=$R/tsconfig.json sh -c "cd $R && exec $R/node/node $R/node_modules/tsx/dist/cli.mjs $R/packages/runtime/src/cli/main.ts doctor" > $L/r005-fr-doctor-$stamp.txt 2> $L/r005-fr-doctor-stderr-$stamp.log
rc=$?
e=$(date +%s.%N)
echo "$(ts) fr doctor rc=$rc wall=$(echo "$e - $s" | bc) s (stdout $L/r005-fr-doctor-$stamp.txt)" >> $OUT
runuser -u frp -- env -i $FRENV TSX_TSCONFIG_PATH=$R/tsconfig.json sh -c "cd $R && exec $R/node/node $R/node_modules/tsx/dist/cli.mjs $R/packages/runtime/src/cli/main.ts doctor --json" > $L/r005-fr-doctor-$stamp.json 2>> $L/r005-fr-doctor-stderr-$stamp.log
rcj=$?
echo "$(ts) fr doctor --json rc=$rcj (stdout $L/r005-fr-doctor-$stamp.json)" >> $OUT
# Control: the shell's own $? rule, shown on this machine (why the first pass printed 0).
false; echo "$(ts) control: 'false; echo \"\$(ts) exit=\$?\"' prints exit=$?  <- the old form; see next line" >> $OUT
false
rcc=$?
echo "$(ts) control: 'false' then rc=\$? on its own line gives rc=$rcc" >> $OUT
{
echo "$(ts) frp processes after: $(pgrep -u frp | wc -l)"
echo "$(ts) after the doctor runs:"
ls -la --time-style=full-iso $P/config | sed 's/^/  /'
} >> $OUT
removed=""
if [ $pre_vault = 0 ] && [ -f $P/config/vault.json ]; then rm -f $P/config/vault.json && removed="$removed vault.json"; fi
if [ $pre_key = 0 ] && [ -f $P/config/vault.key ]; then rm -f $P/config/vault.key && removed="$removed vault.key"; fi
{
echo "$(ts) removed (made by these doctor runs):${removed:- nothing}"
ls -la --time-style=full-iso $P/config | sed 's/^/  /'
echo "$(ts) doctor stdout:"; sed 's/^/  | /' $L/r005-fr-doctor-$stamp.txt
} >> $OUT
cat $OUT
