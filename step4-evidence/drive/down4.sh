#!/bin/bash
# Step 4 (R0-03): stops exactly the pids up4.sh wrote to /tmp/frbench/step4/logs/up4.pids (vite
# preview and the headless Chromium), each only when its command line is still the one up4.sh
# started (a reused pid is left alone). SIGTERM first, SIGKILL for that pid after 10 s.
set -u
L=/tmp/frbench/step4/logs; PIDS=$L/up4.pids
ts() { date -u +%H:%M:%S.%3N; }
[ -s $PIDS ] || { echo "nothing to stop: $PIDS is empty or missing"; exit 0; }
while read -r name pid; do
  [ -n "$pid" ] || continue
  if ! kill -0 "$pid" 2>/dev/null; then echo "$(ts) $name $pid already gone"; continue; fi
  cmd=$(tr '\0' ' ' < /proc/$pid/cmdline)
  case "$name:$cmd" in
    vite:*vite.js\ preview*--port\ 2870*) ;;
    chromium:*/opt/pw-browsers/chromium*--remote-debugging-port=9333*|chromium:*chrome*--remote-debugging-port=9333*) ;;
    *) echo "$(ts) $name $pid now runs something else ($cmd): left alone"; continue;;
  esac
  kill -TERM "$pid" && echo "$(ts) SIGTERM $name $pid"
  for i in $(seq 1 40); do kill -0 "$pid" 2>/dev/null || break; sleep 0.25; done
  if kill -0 "$pid" 2>/dev/null; then kill -KILL "$pid" && echo "$(ts) SIGKILL $name $pid (did not stop in 10 s)"; else echo "$(ts) $name $pid stopped"; fi
done < $PIDS
# Chromium's helper processes end with their browser; wait for them and for the ports.
for i in $(seq 1 40); do
  left=$(pgrep -f -- '--user-data-dir=/tmp/frbench/step4/profile' | tr '\n' ' ')
  [ -z "$left" ] && ! (exec 3<>/dev/tcp/127.0.0.1/2870) 2>/dev/null && ! (exec 3<>/dev/tcp/127.0.0.1/9333) 2>/dev/null && break
  sleep 0.25
done
[ -z "${left:-}" ] && echo "$(ts) no Chromium helper of /tmp/frbench/step4/profile left" || echo "$(ts) Chromium helpers still running: $left"
for p in 2870 9333; do (exec 3<>/dev/tcp/127.0.0.1/$p) 2>/dev/null && echo "$(ts) port $p STILL OPEN" || echo "$(ts) port $p closed"; done
mv $PIDS $PIDS.done
