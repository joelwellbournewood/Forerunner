#!/bin/bash
# Step 4: install the new app build (critic 1.8.0, commit b243bf44, Desktop app run 50940698256)
# on this Linux container, check its identity and record it in ids.json under build_v2.
# Refuses when the app is running, when the run is not green on the commit, or when a digest differs.
set -euo pipefail
RUN=50940698256
COMMIT=b243bf449a9fcedbfa80ae2da87383098f7d292f
S4=/tmp/frbench/step4
D=$S4/dl/$RUN/desktop-ubuntu-22.04
L=$S4/logs
R=joelwellbournewood/Forerunner
mkdir -p "$D" "$L"
log() { echo "$(date -u +%FT%TZ) $*" | tee -a "$L/install-v2.log"; }

gh api "repos/$R/actions/runs/$RUN" > "$L/run-$RUN.json"
python3 -I - "$L/run-$RUN.json" "$COMMIT" <<'EOF'
import json,sys
r=json.load(open(sys.argv[1]))
assert r['head_sha']==sys.argv[2], ('head_sha', r['head_sha'])
assert r['status']=='completed' and r['conclusion']=='success', (r['status'], r['conclusion'])
print('run ok', r['id'], r['name'], r['head_sha'][:8], r['conclusion'], r['updated_at'])
EOF
gh api "repos/$R/actions/runs/$RUN/artifacts" > "$L/run-$RUN-artifacts.json"
read -r AID DIGEST SIZE < <(python3 -I - "$L/run-$RUN-artifacts.json" <<'EOF'
import json,sys
a=[x for x in json.load(open(sys.argv[1]))['artifacts'] if x['name']=='desktop-ubuntu-22.04' and not x['expired']]
assert len(a)==1, [x['name'] for x in json.load(open(sys.argv[1]))['artifacts']]
print(a[0]['id'], a[0]['digest'].split(':',1)[1], a[0]['size_in_bytes'])
EOF
)
log "artifact desktop-ubuntu-22.04 id=$AID size=$SIZE digest=sha256:$DIGEST"
[ "$(df --output=avail -B1 / | tail -1)" -gt $((8*1024*1024*1024 + 2*SIZE)) ] || { log "REFUSED: not enough disk above the 8 GB line"; exit 3; }
Z=$D/desktop-ubuntu-22.04.zip
gh api "repos/$R/actions/artifacts/$AID/zip" > "$Z"
ZS=$(sha256sum "$Z" | cut -d' ' -f1)
[ "$ZS" = "$DIGEST" ] || { log "REFUSED: zip sha256 $ZS differs from digest $DIGEST"; exit 4; }
log "zip sha256 equals the digest"
unzip -l "$Z" | tee -a "$L/install-v2.log"
rm -rf "$D/deb"; unzip -q -o "$Z" 'deb/*' -d "$D"
DEB=$(ls "$D"/deb/*.deb); DS=$(sha256sum "$DEB" | cut -d' ' -f1)
log "deb $DEB sha256 $DS"
if pgrep -u frp -f forerunner-desktop >/dev/null || pgrep -u frp -f 'Forerunner/' >/dev/null; then
  log "REFUSED: the app is running as frp (quit it with quit4.sh first)"; pgrep -a -u frp | tee -a "$L/install-v2.log"; exit 5
fi
START=$(date -u +%FT%TZ)
{ echo "\$ apt-get install -y --reinstall $DEB"; flock /tmp/frbench/heavy.lock apt-get install -y --reinstall "$DEB" 2>&1; echo "exit=$?"; } >> "$L/install-v2.log"
END=$(date -u +%FT%TZ)
dpkg -s forerunner | grep -E '^(Status|Version):' | tee -a "$L/install-v2.log"
VERIFY=$(dpkg --verify forerunner 2>&1 || true)
TMPX=$(mktemp -d); dpkg-deb -e "$DEB" "$TMPX"; if cmp -s "$TMPX/md5sums" /var/lib/dpkg/info/forerunner.md5sums; then MD5EQ=true; else MD5EQ=false; fi; rm -rf "$TMPX"
# the critic prompt in the installed app is 1.8.0 with the restored sentence
CRIT=/usr/lib/Forerunner/runtime/evals/registry/critic/critic.md
WANT=$(git -C /home/user/Forerunner show "$COMMIT:evals/registry/critic/critic.md" | sha256sum | cut -d' ' -f1)
HAVE=$(sha256sum "$CRIT" | cut -d' ' -f1)
CVER="$(grep -m1 -E '^version:' "$CRIT") sha256=$HAVE equals_commit=$([ "$HAVE" = "$WANT" ] && echo true || echo false)"
log "installed critic prompt $CRIT: $CVER"
[ "$HAVE" = "$WANT" ] || { log "FAIL: the installed critic prompt is not the one at $COMMIT"; }
rm -f "$Z"; log "deleted the zip after the digest check (disk); the deb is kept"
python3 -I - "$S4/ids.json" "$RUN" "$COMMIT" "$AID" "$DIGEST" "$SIZE" "$DEB" "$DS" "$START" "$END" "$MD5EQ" "${VERIFY:-}" "${CRIT:-}" "$CVER" "$L/run-$RUN-artifacts.json" <<'EOF'
import json,sys
(p,run,commit,aid,digest,size,deb,ds,start,end,md5eq,verify,crit,cver,arts)=sys.argv[1:16]
d=json.load(open(p))
a=json.load(open(arts))['artifacts']
d['build_v2']={'commit':commit,'desktop_run':int(run),'why':'critic 1.8.0 (U-117); app code differs from 037648c9 only in evals/registry/critic/critic.md and packages/critic/src/calibration.ts',
 'artifacts':[{'name':x['name'],'id':x['id'],'size_in_bytes':x['size_in_bytes'],'digest':x['digest']} for x in a],
 'linux':{'artifact_id':int(aid),'zip_sha256_equals_digest':True,'zip_deleted_after_check':True,'deb':deb,'deb_sha256':ds,
  'install':{'command':'apt-get install -y --reinstall '+deb,'start_utc':start,'end_utc':end,'log':'/tmp/frbench/step4/logs/install-v2.log'},
  'deb_md5sums_equal_installed_md5sums':md5eq=='true','dpkg_verify_output':verify,'dpkg_verify_clean':verify.strip()=='',
  'critic_prompt_files':crit.split(),'critic_prompt_version_line':cver},
 'ui':{'dist':'/tmp/frbench/step4/ui-dist','built_at':'037648c9','note':'apps/ui source is unchanged between 037648c9 and b243bf44 (only two apps/ui test files changed), so the driver UI is the UI of this build'},
 'windows':'route A on the owner PC downloads desktop-windows-latest of this run'}
json.dump(d,open(p,'w'),indent=1)
print('ids.json build_v2 written')
EOF
log "done"
