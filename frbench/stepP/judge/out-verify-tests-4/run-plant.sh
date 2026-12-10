#!/usr/bin/env bash
set -u
name="$1"; out=/tmp/frbench/stepP/judge/out-verify-tests-4
d=$out/copies/$name; rm -rf "$d"; cp -a /tmp/frbench/stepP/judge/repo "$d"
python3 -I $out/plant.py "$d" "$name" || exit 3
diff -r /tmp/frbench/stepP/judge/repo "$d" > $out/plant-$name.diff
(cd "$d" && /opt/node22/bin/node --test) > $out/plant-$name.tap 2>&1; code=$?
echo "$name exit=$code $(grep -E '^# (tests|pass|fail) ' $out/plant-$name.tap | tr '\n' ' ')"
grep '^not ok' $out/plant-$name.tap
