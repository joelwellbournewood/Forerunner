#!/bin/bash
# Step 4 (R0-03), modelled on start-smoke.sh: starts Xvfb :99 and stalonetray (only when they are
# not running) and the app as frp on ONE throwaway profile, through that profile's frenv file and
# guard, then waits (by state, not a fixed sleep) until the profile's daemon answers /health.
# Usage: start4.sh <profile> [app]
#   <profile>  fr-4-rehearsal | fr-4-nokey | fr-4-appimage | fr-4-vault | fr-4smoke
#   [app]      /usr/bin/forerunner-desktop (default), or an executable file under /tmp/frbench/step4/
#              (the AppImage for fr-4-appimage)
# Writes what it started to /tmp/frbench/step4/logs/start4-<profile>.pids ("name pid" lines; quit4.sh
# reads it). Never reads or prints the daemon token: only "pid" is taken from daemon.json.
set -u
D=/tmp/frbench/step4/drive; L=/tmp/frbench/step4/logs
ts() { date -u +%H:%M:%S.%3N; }
P=${1:-}
case "$P" in
  fr-4-rehearsal|fr-4-rehearsal2|fr-4-nokey|fr-4-appimage|fr-4-vault) F=$D/frenv-$P.sh;;
  fr-4) F=$D/frenv-fr-4.sh;;   # R0 paid set-up: the paid-run profile, real provider (frenv-fr-4.sh guard)
  fr-4b) F=$D/frenv-fr-4b.sh;;  # R2 (22 Dec): the fresh route (i) profile for R2-05 and R2-06
  fr-4smoke) F=$D/frenv-smoke.sh;;
  *) echo "REFUSED: unknown profile '$P' (allowed: fr-4 fr-4b fr-4-rehearsal fr-4-rehearsal2 fr-4-nokey fr-4-appimage fr-4-vault fr-4smoke)" >&2; exit 2;;
esac
. "$F"
frenv_guard || exit 2
PROF=/home/frp/$P
APP=${2:-/usr/bin/forerunner-desktop}
case "$APP" in
  /usr/bin/forerunner-desktop) ;;
  *..*) echo "REFUSED: app path may not contain '..'" >&2; exit 2;;
  /tmp/frbench/step4/*) [ -f "$APP" ] && [ -x "$APP" ] || { echo "REFUSED: $APP is not an executable file" >&2; exit 2; };;
  *) echo "REFUSED: app must be /usr/bin/forerunner-desktop or an executable under /tmp/frbench/step4/" >&2; exit 2;;
esac
# One app at a time: the tray position and quit4.sh assume one icon, and a left-over daemon of
# another profile would be easy to drive by mistake.
busy=$(pgrep -u frp -f 'forerunner-desktop|\.AppImage|/Forerunner/runtime/' | tr '\n' ' ')
[ -z "$busy" ] || { echo "REFUSED: Forerunner processes already run as frp (pids $busy); quit them first" >&2; exit 3; }
mkdir -p $L; chmod 777 $L
PIDS=$L/start4-$P.pids
cd /tmp
: > $PIDS
echo "profile $PROF" >> $PIDS
if ! pgrep -x Xvfb >/dev/null; then
  setsid nohup runuser -u frp -- env -i $FRENV Xvfb :99 -screen 0 1440x900x24 -nolisten tcp > $L/xvfb.log 2>&1 &
  echo "xvfb-runuser $!" >> $PIDS
  for i in $(seq 1 50); do [ -e /tmp/.X11-unix/X99 ] && break; sleep 0.1; done
  echo "xvfb $(pgrep -u frp -x Xvfb)" >> $PIDS
else echo "xvfb-preexisting $(pgrep -x Xvfb)" >> $PIDS; fi
if ! pgrep -x stalonetray >/dev/null; then
  setsid nohup runuser -u frp -- env -i $FRENV stalonetray --geometry 4x1+1200+0 --icon-size 24 > $L/tray.log 2>&1 &
  echo "tray-runuser $!" >> $PIDS
  for i in $(seq 1 50); do pgrep -u frp -x stalonetray >/dev/null && break; sleep 0.1; done
  echo "tray $(pgrep -u frp -x stalonetray)" >> $PIDS
else echo "tray-preexisting $(pgrep -x stalonetray)" >> $PIDS; fi
T0=$(date +%s)
APPLOG=$L/app-$P-$(date -u +%H%M%S).log
echo "app-start $(ts) log=$APPLOG bin=$APP" >> $PIDS
setsid nohup runuser -u frp -- env -i $FRENV dbus-run-session -- "$APP" > $APPLOG 2>&1 &
APP_RU=$!
echo "app-runuser $APP_RU" >> $PIDS
# Wait for a daemon.json written after this start whose url answers /health (at most 180 s).
DJ=$PROF/runtime/daemon.json
ok=""
for i in $(seq 1 360); do
  if [ -f "$DJ" ] && [ "$(stat -c %Y "$DJ")" -ge "$T0" ]; then
    url=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["url"])' "$DJ" 2>/dev/null)
    case "$url" in http://127.0.0.1:*) curl -s --noproxy '*' -m 2 -o /dev/null -w '%{http_code}' "$url/health" 2>/dev/null | grep -q 200 && { ok=$url; break; };; esac
  fi
  sleep 0.5
done
if [ -n "$ok" ]; then
  dpid=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1])).get("pid") or "")' "$DJ")
  echo "daemon $dpid" >> $PIDS
  echo "health-ok $(ts) after $(( $(date +%s) - T0 )) s at $ok" >> $PIDS
else
  echo "health-missing $(ts): no fresh daemon.json answering /health within 180 s (see $APPLOG)" >> $PIDS
fi
apid=$(pgrep -u frp -f "^$APP\$" | head -1)
# An extracted AppImage's AppRun (a linuxdeploy script) execs AppRun.wrapped, whose process names
# itself forerunner-desktop: take dbus-run-session's forerunner-desktop child (R0-09 part 1).
if [ -z "$apid" ]; then
  drs=$(pgrep -u frp -P "$APP_RU" -f "^dbus-run-session " | head -1)
  [ -n "$drs" ] && apid=$(pgrep -u frp -P "$drs" -f "^forerunner-desktop\$" | head -1)
fi
echo "app ${apid:-?}" >> $PIDS
cat $PIDS
[ -n "$ok" ]
