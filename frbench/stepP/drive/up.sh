#!/bin/bash
# Serves the UI built from the installed commit and starts one long-lived headless Chromium with CDP on 127.0.0.1:9333.
L=/tmp/frbench/stepP/logs; mkdir -p $L
cd /home/user/Forerunner/apps/ui
if ! (exec 3<>/dev/tcp/127.0.0.1/2870) 2>/dev/null; then
  setsid nohup /opt/node22/bin/node node_modules/vite/bin/vite.js preview --outDir /tmp/frbench/stepP/ui-dist --port 2870 --strictPort --host 127.0.0.1 > $L/vite.log 2>&1 &
fi
if ! (exec 3<>/dev/tcp/127.0.0.1/9333) 2>/dev/null; then
  setsid nohup /opt/pw-browsers/chromium --headless=new --no-sandbox --remote-debugging-port=9333 --remote-debugging-address=127.0.0.1 --user-data-dir=/tmp/frbench/stepP/profile --window-size=1440,900 about:blank > $L/chromium.log 2>&1 &
fi
for i in $(seq 1 30); do (exec 3<>/dev/tcp/127.0.0.1/2870) 2>/dev/null && (exec 3<>/dev/tcp/127.0.0.1/9333) 2>/dev/null && { echo up; exit 0; }; sleep 1; done; echo not-up; exit 1
