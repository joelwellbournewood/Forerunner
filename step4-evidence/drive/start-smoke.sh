#!/bin/bash
# Starts Xvfb :99 and stalonetray (only if not already running) and the installed app as frp on
# fr-4smoke with the allowlisted environment. Writes the pids it started to $S/pids.txt.
. /tmp/frbench/step4/drive/frenv-smoke.sh
frenv_guard || exit 2
L=/tmp/frbench/step4/logs; S=/tmp/frbench/step4/smoke; mkdir -p $L $S; chmod 777 $L
cd /tmp
: > $S/pids.txt
if ! pgrep -x Xvfb >/dev/null; then
  setsid nohup runuser -u frp -- env -i $FRENV Xvfb :99 -screen 0 1440x900x24 -nolisten tcp > $L/xvfb.log 2>&1 &
  echo "xvfb-runuser $!" >> $S/pids.txt; sleep 2
  echo "xvfb $(pgrep -u frp -x Xvfb)" >> $S/pids.txt
else echo "xvfb-preexisting $(pgrep -x Xvfb)" >> $S/pids.txt; fi
if ! pgrep -x stalonetray >/dev/null; then
  setsid nohup runuser -u frp -- env -i $FRENV stalonetray --geometry 4x1+1200+0 --icon-size 24 > $L/tray.log 2>&1 &
  echo "tray-runuser $!" >> $S/pids.txt; sleep 1
  echo "tray $(pgrep -u frp -x stalonetray)" >> $S/pids.txt
else echo "tray-preexisting $(pgrep -x stalonetray)" >> $S/pids.txt; fi
APPLOG=$L/app-$(date -u +%H%M%S).log
echo "app-start $(date -u +%H:%M:%S.%3N) log=$APPLOG" >> $S/pids.txt
setsid nohup runuser -u frp -- env -i $FRENV dbus-run-session -- /usr/bin/forerunner-desktop > $APPLOG 2>&1 &
echo "app-runuser $!" >> $S/pids.txt
cat $S/pids.txt
