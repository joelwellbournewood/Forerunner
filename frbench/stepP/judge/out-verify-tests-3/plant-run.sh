#!/usr/bin/env bash
set -u
name="$1"; reps="$2"
out=/tmp/frbench/stepP/judge/out-verify-tests-3
pristine=/tmp/frbench/stepP/judge/repo
for i in $(seq 1 "$reps"); do
  d=$out/copies/work-$name-$i
  rm -rf "$d"; cp -a "$pristine" "$d"
  python3 -I "$out/plant.py" "$d" "$name" || exit 3
  echo "## $name rep $i diff:"; diff -r "$pristine" "$d"
  (cd "$d" && /opt/node22/bin/node --test) > "$out/plant-$name-rep$i.tap" 2>&1; code=$?
  echo "## $name rep $i: exit=$code $(grep -E '^# (tests|pass|fail) ' "$out/plant-$name-rep$i.tap" | tr '\n' ' ')"
  grep -E '^not ok' "$out/plant-$name-rep$i.tap"
done
