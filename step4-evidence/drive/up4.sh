#!/bin/bash
# Step 4 (R0-03), modelled on step P's up.sh: serves the UI built at 037648c9 from
# /tmp/frbench/step4/ui-dist with vite preview on 127.0.0.1:2870 (--strictPort) and starts one
# long-lived headless Chromium with CDP on 127.0.0.1:9333 (profile /tmp/frbench/step4/profile).
# Writes the pids it starts to /tmp/frbench/step4/logs/up4.pids; down4.sh stops exactly those.
# Refuses when a port is already taken by something it did not start. Runs as root (no daemon,
# no profile, no key): the page gets the daemon address and token only from lib4.cjs.
set -u
W=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/wt-s4-join
UI=$W/apps/ui; DIST=/tmp/frbench/step4/ui-dist
L=/tmp/frbench/step4/logs; PIDS=$L/up4.pids
NODE=/opt/node22/bin/node; CHROME=/opt/pw-browsers/chromium
ts() { date -u +%H:%M:%S.%3N; }
open_port() { (exec 3<>/dev/tcp/127.0.0.1/$1) 2>/dev/null; }
mkdir -p $L
[ -f $DIST/index.html ] || { echo "REFUSED: $DIST/index.html missing (build the UI first)" >&2; exit 2; }
if [ -s $PIDS ]; then
  live=""; while read -r name pid; do kill -0 "$pid" 2>/dev/null && live="$live $name:$pid"; done < $PIDS
  [ -z "$live" ] || { echo "already up:$live (run down4.sh first to restart)"; exit 0; }
fi
for p in 2870 9333; do open_port $p && { echo "REFUSED: port $p is taken by a process up4.sh did not start" >&2; exit 2; }; done
: > $PIDS
cd $UI
setsid nohup $NODE node_modules/vite/bin/vite.js preview --outDir $DIST --port 2870 --strictPort --host 127.0.0.1 > $L/vite4.log 2>&1 &
echo "vite $!" >> $PIDS
setsid nohup $CHROME --headless=new --no-sandbox --remote-debugging-port=9333 --remote-debugging-address=127.0.0.1 --user-data-dir=/tmp/frbench/step4/profile --window-size=1440,900 about:blank > $L/chromium4.log 2>&1 &
echo "chromium $!" >> $PIDS
for i in $(seq 1 60); do
  if open_port 2870 && curl -s --noproxy '*' -m 2 http://127.0.0.1:9333/json/version >/dev/null; then
    echo "$(ts) up: vite preview on 127.0.0.1:2870, Chromium CDP on 127.0.0.1:9333"
    curl -s --noproxy '*' -m 2 -o /dev/null -w "$(ts) GET / -> %{http_code}\n" http://127.0.0.1:2870/
    curl -s --noproxy '*' -m 2 http://127.0.0.1:9333/json/version | python3 -I -c 'import json,sys; d=json.load(sys.stdin); print("   browser", d.get("Browser"))'
    echo "   listeners:"; ss -ltnp 2>/dev/null | grep -E ':(2870|9333) ' | sed 's/^/   /'
    cat $PIDS; exit 0
  fi
  sleep 0.5
done
echo "$(ts) not-up after 30 s (logs $L/vite4.log, $L/chromium4.log)"; cat $PIDS; exit 1
