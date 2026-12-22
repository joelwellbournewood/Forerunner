#!/bin/bash
# R2: this session's own gh REST reads (GET only) on forerunner-sandbox; no test token is used by the
# runner (hard rule 3). Each request is logged in logs/r2/gh-requests.log.
# Usage: r2-gh.sh <label> <path under repos/joelwellbournewood/forerunner-sandbox, e.g. branches?per_page=100>
# Writes api/r2/gh-<label>.json.
set -u
LABEL=${1:-}; SUB=${2:-}
case "$LABEL" in ''|*[!A-Za-z0-9._-]*) echo "REFUSED: label" >&2; exit 2;; esac
case "$SUB" in *..*|/*|*' '*) echo "REFUSED: path" >&2; exit 2;; esac
R=repos/joelwellbournewood/forerunner-sandbox${SUB:+/$SUB}
OUT=/tmp/frbench/step4/api/r2/gh-$LABEL.json
echo "$(date -u +%FT%TZ) GET $R" >> /tmp/frbench/step4/logs/r2/gh-requests.log
gh api -X GET "$R" --paginate > "$OUT" 2> /tmp/frbench/step4/logs/r2/gh-last-err.txt
rc=$?
[ $rc -eq 0 ] || { echo "gh exit $rc: $(head -c 300 /tmp/frbench/step4/logs/r2/gh-last-err.txt)"; exit $rc; }
echo "$OUT"
