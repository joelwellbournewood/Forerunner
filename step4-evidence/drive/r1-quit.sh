#!/bin/bash
# R1 part D (line 23): quit fr-4 from the tray as a person does (right click on the tray icon, the
# menu's last row "Quit Forerunner"), modelled on quit4.sh, plus: a real-window screenshot every
# 0.5 s from the click until the app has gone (the push-finishing window, if any), the shell log's
# "Quit waits" lines, and 'ps' by name 15 s after the processes have gone. Never kills anything.
# Usage: r1-quit.sh <label>
set -u
D=/tmp/frbench/step4/drive; L=/tmp/frbench/step4/logs
ts() { date -u +%H:%M:%S.%3N; }
LABEL=${1:-quit}
case "$LABEL" in *[!A-Za-z0-9._-]*|'') echo "REFUSED: bad label" >&2; exit 2;; esac
. $D/frenv-fr-4.sh
frenv_guard || exit 2
PROF=/home/frp/fr-4
PIDS=$L/start4-fr-4.pids
[ -f "$PIDS" ] || { echo "REFUSED: $PIDS not found" >&2; exit 2; }
S=/tmp/frbench/step4/real-shots/r1; mkdir -p $S
LOG=$L/r1/$LABEL-$(date -u +%H%M%S).log
exec > >(tee -a "$LOG") 2>&1
export DISPLAY=:99
get() { awk -v k="$1" '$1==k{v=$2} END{print v}' "$PIDS"; }
RU=$(get app-runuser); APID=$(get app); DPID=$(get daemon)
if [ -n "$APID" ] && [ -r /proc/$APID/environ ]; then
  h=$(tr '\0' '\n' < /proc/$APID/environ | grep '^FORERUNNER_HOME=' | cut -d= -f2-)
  [ "$h" = "$PROF" ] || { echo "$(ts) REFUSED: app pid $APID runs with FORERUNNER_HOME=$h"; exit 2; }
fi
[ -f "$PROF/runtime/daemon.json" ] && DPID=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1])).get("pid") or "")' "$PROF/runtime/daemon.json")
SHELLLOG=$PROF/logs/desktop-shell.log
n0=$(wc -l < $SHELLLOG 2>/dev/null || echo 0)
echo "$(ts) quitting fr-4: app $APID, runuser $RU, daemon ${DPID:-none}; desktop-shell.log at line $n0"
tx=1212; ty=12
for w in $(xdotool search --onlyvisible --name forerunner-desktop 2>/dev/null); do
  g=$(xdotool getwindowgeometry $w | tr '\n' ' ')
  case "$g" in *"Geometry: 24x24"*) read tx ty <<<"$(echo "$g" | sed -E 's/.*Position: ([0-9]+),([0-9]+).*/\1 \2/')"; tx=$((tx+12)); ty=$((ty+12));; esac
done
echo "$(ts) right click on the tray icon at $tx,$ty"
xdotool mousemove $tx $ty click 3
m=""
for i in $(seq 1 30); do
  for w in $(xdotool search --onlyvisible --name forerunner-desktop 2>/dev/null); do
    g=$(xdotool getwindowgeometry $w | tr '\n' ' ')
    case "$g" in *"Geometry: 24x24"*|*"Geometry: 10x10"*) continue;; esac
    gw=$(echo "$g" | sed -nE 's/.*Geometry: ([0-9]+)x[0-9]+.*/\1/p')
    [ -n "$gw" ] && [ "$gw" -lt 800 ] && { m=$w; mg="$g"; }
  done
  [ -n "$m" ] && break; sleep 0.1
done
sleep 0.3
import -window root $S/$LABEL-a-menu.png
[ -n "$m" ] || { echo "$(ts) no tray menu window appeared (screenshot $S/$LABEL-a-menu.png)"; exit 1; }
echo "$(ts) menu window $m $mg"
read X Y <<<"$(echo "$mg" | sed -E 's/.*Position: ([0-9]+),([0-9]+).*/\1 \2/')"
read W H <<<"$(echo "$mg" | sed -E 's/.*Geometry: ([0-9]+)x([0-9]+).*/\1 \2/')"
cx=$((X+80)); cy=$((Y+H-16)); echo "$(ts) clicking the last row (Quit Forerunner) at $cx,$cy"
xdotool mousemove $cx $cy click 1
CLICK=$(date -u +%FT%T.%3NZ); t0=$(date +%s.%N)
echo "$(ts) QUIT CLICKED at $CLICK"
# The shell asks first while a session runs ("Quit Forerunner": [Quit and stop] [Cancel]); a person
# who chose Quit presses "Quit and stop" (attempt 1 at 03:27Z did not, and nothing quit).
cw=""
for i in $(seq 1 50); do cw=$(xdotool search --onlyvisible --name "^Quit Forerunner$" 2>/dev/null | head -1); [ -n "$cw" ] && break; sleep 0.1; done
if [ -n "$cw" ]; then
  cg=$(xdotool getwindowgeometry $cw | tr '\n' ' ')
  read QX QY <<<"$(echo "$cg" | sed -E 's/.*Position: ([0-9]+),([0-9]+).*/\1 \2/')"
  read QW QH <<<"$(echo "$cg" | sed -E 's/.*Geometry: ([0-9]+)x([0-9]+).*/\1 \2/')"
  sleep 0.4; import -window root $S/$LABEL-a2-confirm.png
  echo "$(ts) confirm window $cw $cg: pressing 'Quit and stop' at $((QX+QW/4)),$((QY+QH-18))"
  xdotool mousemove $((QX+QW/4)) $((QY+QH-18)) click 1
  CLICK2=$(date -u +%FT%T.%3NZ); echo "$(ts) QUIT AND STOP CLICKED at $CLICK2"
else echo "$(ts) no confirm window within 5 s"; fi
alive() { for p in "$@"; do [ -n "$p" ] && kill -0 "$p" 2>/dev/null && return 0; done; return 1; }
gone=""; k=0
for i in $(seq 1 240); do
  if [ $((i % 1)) = 0 ] && [ $k -lt 40 ]; then k=$((k+1)); import -window root $S/$LABEL-b-$(printf %02d $k).png 2>/dev/null; fi
  # any window of the app other than the tray icon, with its title
  if [ $k -le 40 ]; then for w in $(xdotool search --onlyvisible --name . 2>/dev/null); do nm=$(xdotool getwindowname $w 2>/dev/null); g=$(xdotool getwindowgeometry $w 2>/dev/null | tr '\n' ' ' | sed -E 's/.*Position: ([0-9,]+).*Geometry: ([0-9x]+).*/\1 \2/'); echo "$(ts) window $w '$nm' $g"; done | sort -u | head -8; fi
  alive "$APID" "$RU" "$DPID" || { gone=1; break; }; sleep 0.5
done
dt=$(echo "$(date +%s.%N) - $t0" | bc)
if [ -n "$gone" ]; then echo "$(ts) app, runuser and daemon gone ${dt} s after the click"
else echo "$(ts) STILL RUNNING ${dt} s after the click:"; ps -o pid,ppid,etime,args -p "$APID,$RU,${DPID:-1}" 2>/dev/null; fi
[ -f "$PROF/runtime/daemon.json" ] && echo "$(ts) note: daemon.json still exists" || echo "$(ts) daemon.json removed"
echo "$(ts) desktop-shell.log lines after the click:"; tail -n +$((n0+1)) $SHELLLOG 2>/dev/null | cut -c1-300
sleep 15
echo "$(ts) 15 s later, ps by name (forerunner / Forerunner runtime / tsx daemon):"
ps -eo pid,user,etime,comm,args | grep -iE "forerunner|/Forerunner/runtime|cli/main.ts" | grep -v grep | cut -c1-200 || true
echo "$(ts) frp processes left:"; ps -u frp -o pid,ppid,etime,args | sed 1d | cut -c1-160 || true
[ -n "$gone" ] || exit 3
