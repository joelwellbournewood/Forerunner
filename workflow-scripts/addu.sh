#!/bin/sh
set -e
subj=$(git log -1 --format=%s)
case "$subj" in *U-113*) exit 0;; esac
{ printf '%s (U-113)\n' "$subj"; git log -1 --format=%b; } > "$TMPF"
git commit --amend -S -q --no-verify -F "$TMPF"
