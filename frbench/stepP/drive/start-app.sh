#!/bin/bash
# Starts Xvfb, the tray and the installed app as frp with an allowlisted environment (no secrets).
. /tmp/frbench/stepP/drive/frenv.sh
L=/tmp/frbench/stepP/logs; mkdir -p $L; chmod 777 $L
cd /tmp
if ! pgrep -u frp -x Xvfb >/dev/null; then
  setsid nohup runuser -u frp -- env -i $FRENV Xvfb :99 -screen 0 1440x900x24 -nolisten tcp > $L/xvfb.log 2>&1 &
  sleep 2
fi
if ! pgrep -u frp -x stalonetray >/dev/null; then
  setsid nohup runuser -u frp -- env -i $FRENV stalonetray --geometry 4x1+1200+0 --icon-size 24 > $L/tray.log 2>&1 &
  sleep 1
fi
setsid nohup runuser -u frp -- env -i $FRENV dbus-run-session -- /usr/bin/forerunner-desktop > $L/app-$(date -u +%H%M%S).log 2>&1 &
