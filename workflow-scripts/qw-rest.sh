#!/bin/bash
# w8j-quit-wait: the UI suite and the desktop shell's cargo checks, one heavy command at a time.
S=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad
W=/home/user/Forerunner/.claude/worktrees/wf_203c4758-f16-3
cd "$W/apps/ui" || exit 1
flock /tmp/frbench/heavy.lock pnpm vitest run --config vitest.config.ts > "$S/qw-ui.log" 2>&1
echo "exit=$?" >> "$S/qw-ui.log"
cd "$W/apps/desktop/src-tauri" || exit 1
export CARGO_TARGET_DIR=/tmp/frbench/cargo-target
{
  flock /tmp/frbench/heavy.lock cargo fmt --check; echo "fmt-exit=$?"
  flock /tmp/frbench/heavy.lock cargo clippy --all-targets -- -D warnings; echo "clippy-exit=$?"
  flock /tmp/frbench/heavy.lock cargo test; echo "test-exit=$?"
} > "$S/qw-cargo.log" 2>&1
echo "exit=done" >> "$S/qw-cargo.log"
