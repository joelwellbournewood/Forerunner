#!/usr/bin/env bash
# Usage: plant-run.sh <plant-name> <repetitions> [extra node --test args]
# Fresh cp -a of pristine repo per rep, apply plant, run node --test, record failing tests and what the run changed.
set -u
name="$1"; reps="$2"; shift 2; extra="$*"
out=/tmp/frbench/stepP/judge/out-verify-tests-2
pristine=/tmp/frbench/stepP/judge/repo
tag="$name${extra:+-$(echo "$extra" | tr -c 'a-z0-9' '_')}"
sum="$out/plant-$tag.log"
: > "$sum"
mkdir -p "$out/copies"
for i in $(seq 1 "$reps"); do
  d="$out/copies/plant-$tag-$i"
  rm -rf "$d"; cp -a "$pristine" "$d"
  python3 -I "$out/plant.py" "$d" "$name" >> "$sum" || { echo "plant failed" >> "$sum"; exit 3; }
  echo "## rep $i: diff before run" >> "$sum"; diff -r "$pristine" "$d" >> "$sum"
  full="$out/plant-$tag-rep$i.tap"
  (cd "$d" && /opt/node22/bin/node --test $extra) > "$full" 2>&1; code=$?
  echo "## rep $i: exit=$code $(grep -E '^# (tests|pass|fail) ' "$full" | tr '\n' ' ')" >> "$sum"
  awk '/^not ok/{t=$0} /location:/{ if (t!="") {print "   " t " @ " $2; t=""} }' "$full" >> "$sum"
  echo "## rep $i: diff after run (what the run changed or left)" >> "$sum"
  diff -rq "$pristine" "$d" >> "$sum"
done
grep -E '^## rep .*exit=|^   not ok' "$sum"
