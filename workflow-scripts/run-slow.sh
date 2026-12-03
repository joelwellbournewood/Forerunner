#!/bin/sh
# Runs one vitest filter with each git process made slower ($3 seconds; a Windows runner's cost).
cd /home/user/Forerunner/.claude/worktrees/wf_79365c51-005-18 || exit 1
D=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/slowgit
printf '#!/bin/sh\nsleep %s\nexec /usr/bin/git "$@"\n' "${3:-0.15}" > "$D/git"
chmod +x "$D/git"
PATH=$D:$PATH
export PATH
timeout 1200 npx vitest run --project unit --reporter=verbose "$1" -t "$2" 2>&1 | grep -E "✓|×|Tests |Error|timed out" | head -40
