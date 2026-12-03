#!/usr/bin/env bash
# Review walk B orchestration: page open, daemon stopped, Close pressed, daemon restarted.
S=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
W=/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-19
rm -f "$S"/walk-b.json.ready "$S"/walk-b.json.stopped "$S"/walk-b.json.pressed "$S"/walk-b.json.back
(cd "$S" && timeout 400 node walk-b.cjs refused-live > "$S/walk-b-live.log" 2>&1) &
WALK=$!
for i in $(seq 1 60); do [ -f "$S/walk-b.json.ready" ] && break; sleep 1; done
echo "page open: $(ls "$S/walk-b.json.ready" 2>/dev/null)"
(cd "$W" && node "$S/stop-daemon.mjs")
touch "$S/walk-b.json.stopped"
for i in $(seq 1 60); do [ -f "$S/walk-b.json.pressed" ] && break; sleep 1; done
echo "pressed"
(cd "$W" && timeout 120 node scripts/bench/restart-daemon.mjs --name review-w8i-redo-tests --env FORERUNNER_GITHOST_POLL_MS=5000 | tail -1)
touch "$S/walk-b.json.back"
wait $WALK
cat "$S/walk-b-live.log"
