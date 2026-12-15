#!/bin/sh
set -e
git log -1 --format=%B > "$TMPF.raw"
second=$(sed -n 2p "$TMPF.raw")
[ -z "$second" ] && exit 0
{ sed -n 1p "$TMPF.raw"; echo; sed -n '2,$p' "$TMPF.raw"; } > "$TMPF"
git commit --amend -S -q --no-verify --cleanup=strip -F "$TMPF"
