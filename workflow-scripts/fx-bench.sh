#!/bin/bash
# fixup-w8h-github-work-rest bench: start | stop | restart | walk <part>
WT=/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-3
NAME="fixup-w8h-github-work-rest"
cd "$WT" || exit 9
case "$1" in
  start)
    FORERUNNER_BENCH_CRITIC_DELAY_MS=6000 node scripts/bench/start.mjs --name "$NAME" \
      --daemon-port 49560 --ui-port 3160 --fresh --provider bench --githost 49562 \
      --users ada,bob --org team \
      --env "FORERUNNER_BENCH_CRITIC_DELAY_MS=6000" \
      --env "FORERUNNER_BENCH_CRITIC_REJECT=faq" ;;
  stop)
    node scripts/bench/stop.mjs --name "$NAME" --clean ;;
  restart)
    node scripts/bench/restart-daemon.mjs --name "$NAME" ;;
  clean-steps)
    rm -rf "/tmp/frbench/$NAME/steps" ;;
  rmdir)
    rm -rf "/tmp/frbench/$NAME" ;;
  shot)
    echo "/tmp/frbench/$NAME/steps" ; ls "/tmp/frbench/$NAME/steps" ;;
  walk)
    node /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/fx-walk.cjs "$2" ;;
esac
echo "exit $?"
