#!/bin/bash
# Step 4 (R0-03), modelled on quit-tray-smoke.sh: quits the app of ONE throwaway profile the way a
# person does: right click on the tray icon (tray.rs:88: the menu opens on right click only), then
# the menu's last row "Quit Forerunner". Screenshots of the menu and of what follows go to
# /tmp/frbench/step4/real-shots/<profile>/. Then waits (by state) until the app, its runuser and the
# profile's daemon have gone, and lists any frp process left. Usage: quit4.sh <profile> [--stop-x]
#   --stop-x  afterwards also stop Xvfb and stalonetray, only when start4.sh started them (by pid).
# Never kills the app: if it does not go within 60 s it says so and exits 3.
set -u
D=/tmp/frbench/step4/drive; L=/tmp/frbench/step4/logs
ts() { date -u +%H:%M:%S.%3N; }
P=${1:-}; STOPX=${2:-}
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
PIDS=$L/start4-$P.pids
[ -f "$PIDS" ] || { echo "REFUSED: $PIDS not found (start the app with start4.sh first)" >&2; exit 2; }
S=/tmp/frbench/step4/real-shots/$P; mkdir -p $S
LOG=$L/quit4-$P-$(date -u +%H%M%S).log
exec > >(tee -a "$LOG") 2>&1
export DISPLAY=:99
get() { awk -v k="$1" '$1==k{v=$2} END{print v}' "$PIDS"; }
RU=$(get app-runuser); APID=$(get app); DPID=$(get daemon)
# The running app must be this profile's (read only the FORERUNNER_HOME entry of its environment).
if [ -n "$APID" ] && [ "$APID" != "?" ] && [ -r /proc/$APID/environ ]; then
  h=$(tr '\0' '\n' < /proc/$APID/environ | grep '^FORERUNNER_HOME=' | cut -d= -f2-)
  [ "$h" = "$PROF" ] || { echo "$(ts) REFUSED: app pid $APID runs with FORERUNNER_HOME=$h, not $PROF"; exit 2; }
fi
# The daemon pid as daemon.json names it now (only "pid" is read; never the token).
[ -f "$PROF/runtime/daemon.json" ] && DPID=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1])).get("pid") or "")' "$PROF/runtime/daemon.json")
echo "$(ts) quitting $P: app $APID, runuser $RU, daemon ${DPID:-none}"
stamp=$(date -u +%H%M%S)
# Tray icon: the 24x24 forerunner-desktop window, else the fixed spot step P used.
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
    # The menu, not a main window (a main window is far wider than a tray menu).
    [ -n "$gw" ] && [ "$gw" -lt 800 ] && { m=$w; mg="$g"; }
  done
  [ -n "$m" ] && break; sleep 0.1
done
sleep 0.4   # let the menu paint before the screenshot
import -window root $S/quit-$stamp-a-menu.png
[ -n "$m" ] || { echo "$(ts) no tray menu window appeared after the right click (screenshot $S/quit-$stamp-a-menu.png)"; exit 1; }
echo "$(ts) menu window $m $mg"
read X Y <<<"$(echo "$mg" | sed -E 's/.*Position: ([0-9]+),([0-9]+).*/\1 \2/')"
read W H <<<"$(echo "$mg" | sed -E 's/.*Geometry: ([0-9]+)x([0-9]+).*/\1 \2/')"
cx=$((X+80)); cy=$((Y+H-16)); echo "$(ts) clicking the last row (Quit Forerunner) at $cx,$cy"
xdotool mousemove $cx $cy click 1
t0=$(date +%s.%N)
sleep 0.8
import -window root $S/quit-$stamp-b-after-click.png; echo "$(ts) screenshot $S/quit-$stamp-b-after-click.png"
alive() { for p in "$@"; do [ -n "$p" ] && [ "$p" != "?" ] && kill -0 "$p" 2>/dev/null && return 0; done; return 1; }
gone=""
for i in $(seq 1 120); do alive "$APID" "$RU" "$DPID" || { gone=1; break; }; sleep 0.5; done
dt=$(echo "$(date +%s.%N) - $t0" | bc)
if [ -n "$gone" ]; then echo "$(ts) app, runuser and daemon gone ${dt} s after the click"
else echo "$(ts) STILL RUNNING ${dt} s after the click:"; ps -o pid,ppid,etime,args -p "$APID,$RU,${DPID:-1}" 2>/dev/null; fi
[ -f "$PROF/runtime/daemon.json" ] && echo "$(ts) note: $PROF/runtime/daemon.json still exists" || echo "$(ts) daemon.json removed"
if [ "$STOPX" = "--stop-x" ]; then
  for k in tray xvfb; do
    p=$(get $k); r=$(get $k-runuser)
    [ -n "$p" ] || { echo "$(ts) $k was not started by start4.sh: left running"; continue; }
    for q in $p $r; do kill -0 $q 2>/dev/null && kill -TERM $q && echo "$(ts) stopped $k pid $q"; done
  done
  sleep 1
fi
echo "$(ts) frp processes left:"; ps -u frp -o pid,ppid,etime,args | sed 1d | cut -c1-160 || true
[ -n "$gone" ] || exit 3
