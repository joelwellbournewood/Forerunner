#!/bin/bash
# R1 part A: identity check of the installed build against ids.json build_v2, before the first paid step.
set -u
L=/tmp/frbench/step4/logs/r1; mkdir -p $L
OUT=$L/identity-$(date -u +%Y%m%dT%H%M%SZ).txt
exec > >(tee "$OUT") 2>&1
echo "utc $(date -u +%FT%TZ)"
python3 -I - <<'PY'
import json
d=json.load(open('/tmp/frbench/step4/ids.json'))['build_v2']
print('build_v2 commit', d['commit'], 'run', d['desktop_run'], 'deb_sha256', d['linux']['deb_sha256'])
open('/tmp/frbench/step4/logs/r1/.want-deb','w').write(d['linux']['deb']+' '+d['linux']['deb_sha256']+'\n')
PY
read DEB WANT < $L/.want-deb; rm -f $L/.want-deb
dpkg -s forerunner | grep -E '^(Package|Status|Version|Installed-Size):'
HAVE=$(sha256sum "$DEB" | cut -d' ' -f1); echo "deb $DEB sha256 $HAVE equals_build_v2=$([ "$HAVE" = "$WANT" ] && echo true || echo false)"
T=$(mktemp -d); dpkg-deb -e "$DEB" "$T"; cmp -s "$T/md5sums" /var/lib/dpkg/info/forerunner.md5sums && echo "deb md5sums equal installed md5sums: true" || echo "deb md5sums equal installed md5sums: FALSE"; rm -rf "$T"
V=$(dpkg --verify forerunner 2>&1); echo "dpkg --verify output: '${V}' (empty = every installed file matches its md5sum)"
C=/usr/lib/Forerunner/runtime/evals/registry/critic/critic.md
echo "critic.md $(grep -m1 -E '^version:' $C) sha256 $(sha256sum $C | cut -d' ' -f1)"
for f in /usr/bin/forerunner-desktop /usr/lib/Forerunner/runtime/packages/critic/src/calibration.ts; do [ -f $f ] && echo "sha256 $(sha256sum $f)"; done
grep -c . /var/lib/dpkg/info/forerunner.md5sums | sed 's/^/files in md5sums: /'
ls -l --time-style=+%FT%T /usr/bin/forerunner-desktop
