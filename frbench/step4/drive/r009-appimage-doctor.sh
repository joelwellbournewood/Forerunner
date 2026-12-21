#!/bin/bash
# R0-09 part 1: `fr doctor` from the extracted AppImage's bundled CLI (no `fr` command is shipped;
# run the way the shell runs it, as for R0-01), as frp on fr-4-appimage with the stand-in model.
# Writes only under /tmp/frbench/step4/logs.
. /tmp/frbench/step4/drive/frenv-fr-4-appimage.sh
frenv_guard || exit 2
X=$(cat /tmp/frbench/step4/logs/r009-appimage-dir.txt)
case "$X" in /tmp/frbench/step4/appimage-x/x-[0-9]*) ;; *) echo "REFUSED: odd extraction dir $X" >&2; exit 2;; esac
R=$X/squashfs-root/usr/lib/Forerunner/runtime
[ -f "$R/packages/runtime/src/cli/main.ts" ] || { echo "no bundled CLI under $R"; exit 3; }
L=/tmp/frbench/step4/logs; cd /tmp
ts(){ date -u +%FT%T.%3NZ; }
echo "$(ts) fr on PATH for frp: $(runuser -u frp -- env -i $FRENV sh -c 'command -v fr || echo none')"
echo "$(ts) files in the AppImage's usr/bin: $(ls $X/squashfs-root/usr/bin | tr '\n' ' ')"
echo "$(ts) ledger before: $(bash /tmp/frbench/step4/drive/ledger4.sh fr-4-appimage 0)"
s=$(date +%s.%N)
runuser -u frp -- env -i $FRENV TSX_TSCONFIG_PATH=$R/tsconfig.json sh -c "cd $R && exec $R/node/node $R/node_modules/tsx/dist/cli.mjs $R/packages/runtime/src/cli/main.ts doctor" > $L/r009-appimage-fr-doctor.txt 2> $L/r009-appimage-fr-doctor-stderr.log
echo "$(ts) fr doctor exit=$? wall=$(echo "$(date +%s.%N) - $s" | bc) s"
echo "$(ts) ledger after: $(bash /tmp/frbench/step4/drive/ledger4.sh fr-4-appimage 0)"
