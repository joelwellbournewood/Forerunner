#!/bin/bash
# Gaps pass (21 Dec), R0-04 method 4(b): put gen-site's or hooks-site's files (seed/<name>/) into
# an app-made project's own folder on fr-4-rehearsal2, the way a person would with Files -> Open
# folder: copied as frp into <profile>/data/projects/<id>/workspace, never over an existing file.
# Forerunner commits whatever is in that folder as the task's baseline before each run
# (packages/capabilities/src/githost/pr-executor.ts:3950-3990, snapshotSubject :943-945).
#   g-03-seed.sh seed <project-id> <gen-site|hooks-site>     copy the files, list the folder
#   g-03-seed.sh verify <project-id> <gen-site|hooks-site>   read the folder's git (as frp, read-only):
#       log, the baseline commits, and each seed file's bytes in the first "Workspace before" commit
set -u
MODE=${1:-}; ID=${2:-}; NAME=${3:-}
PROF=/home/frp/fr-4-rehearsal2
SEED=/tmp/frbench/step4/seed
case "$ID" in ''|*[!A-Za-z0-9_-]*) echo "REFUSED: bad project id" >&2; exit 2;; esac
case "$NAME" in gen-site|hooks-site) ;; *) echo "REFUSED: seed must be gen-site or hooks-site" >&2; exit 2;; esac
WS=$PROF/data/projects/$ID/workspace
case "$(readlink -f "$PROF/data/projects/$ID" 2>/dev/null)" in "$PROF/data/projects/$ID") ;; *) echo "REFUSED: $PROF/data/projects/$ID missing or a link" >&2; exit 2;; esac
G() { runuser -u frp -- env -i PATH=/usr/bin:/bin HOME=/home/frp GIT_CONFIG_NOSYSTEM=1 git -C "$WS" "$@"; }
cd /tmp
case "$MODE" in
  seed)
    [ -L "$WS" ] && { echo "REFUSED: $WS is a link" >&2; exit 2; }
    runuser -u frp -- env -i PATH=/usr/bin:/bin mkdir -p "$WS"
    for f in $(cd $SEED/$NAME && find . -type f | sed 's|^\./||' | sort); do
      [ -e "$WS/$f" ] && { echo "REFUSED: $WS/$f exists; not overwriting" >&2; exit 2; }
    done
    # cp as frp from a world-readable copy (seed files are 644 under /tmp/frbench/step4/seed)
    runuser -u frp -- env -i PATH=/usr/bin:/bin cp -r --no-clobber "$SEED/$NAME/." "$WS/"
    echo "seeded $NAME into $WS at $(date -u +%FT%TZ):"
    (cd "$WS" && find . -path ./.git -prune -o -type f -print | sort | xargs -r sha256sum)
    ls -la "$WS"
    ;;
  verify)
    echo "== git log ($WS)"; G log --all --format='%h %ci %s' 2>&1 | head -30
    # Each "Workspace before" commit, oldest first: the first one that holds every seed file with
    # the seed's bytes is the run that took the person's files in as its baseline.
    found=""
    for BASE in $(G log --all --reverse --format='%H' --grep='^Workspace before ' 2>/dev/null); do
      echo "== baseline $(G log -1 --format='%h %ci %s' "$BASE")"
      G show --stat --format='' "$BASE" 2>&1 | tail -12
      bad=0
      while read -r sum f; do
        case "$f" in $NAME/*) rel=${f#$NAME/};; *) continue;; esac
        got=$(G show "$BASE:$rel" 2>/dev/null | sha256sum | cut -d' ' -f1)
        if [ "$got" = "$sum" ]; then echo "   same  $rel"; else echo "   not in this commit or different: $rel"; bad=1; fi
      done < $SEED/SHA256SUMS.txt
      [ $bad = 0 ] && { found=$BASE; break; }
    done
    [ -n "$found" ] && echo "== RESULT: every $NAME seed file is in baseline $(G log -1 --format='%h "%s"' "$found") byte for byte" || echo "== RESULT: no baseline holds every $NAME seed file"
    bad=$([ -n "$found" ] && echo 0 || echo 1)
    echo "== working folder now"; G status --short 2>&1 | head -20
    exit $bad
    ;;
  *) echo "usage: g-03-seed.sh seed|verify <project-id> <gen-site|hooks-site>" >&2; exit 2;;
esac
