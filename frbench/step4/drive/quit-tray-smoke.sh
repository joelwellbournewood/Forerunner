#!/bin/bash
# Tray icon -> menu -> last row "Quit Forerunner"; screenshots of the menu and of what follows.
export DISPLAY=:99; S=/tmp/frbench/step4/smoke; ts(){ date -u +%H:%M:%S.%3N; }
xdotool mousemove 1212 12 click 3; sleep 1.2
import -window root $S/quit-a-menu.png
m=""; for w in $(xdotool search --onlyvisible --name forerunner-desktop 2>/dev/null); do g=$(xdotool getwindowgeometry $w | tr '\n' ' '); case "$g" in *"Geometry: 24x24"*|*"Geometry: 10x10"*) ;; *) m=$w; mg="$g";; esac; done
echo "$(ts) menu window $m $mg"
[ -n "$m" ] || { echo "$(ts) no menu window found"; exit 1; }
read X Y <<<"$(echo "$mg" | sed -E 's/.*Position: ([0-9]+),([0-9]+).*/\1 \2/')"
read W H <<<"$(echo "$mg" | sed -E 's/.*Geometry: ([0-9]+)x([0-9]+).*/\1 \2/')"
cx=$((X+80)); cy=$((Y+H-16)); echo "$(ts) clicking last row at $cx,$cy"
xdotool mousemove $cx $cy click 1; sleep 1.5
import -window root $S/quit-b-after-click.png; echo "$(ts) screenshot quit-b"
