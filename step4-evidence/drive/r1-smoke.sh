#!/bin/bash
# R1 part A: smoke check of build_v2 (b243bf44) on fr-4, the way R0-02 did for 037648c9:
# start4.sh fr-4; daemon.json has url, token (presence only) and pid; /health answers 200;
# environment names of the app and daemon (names only, never values; leak count of secret names);
# real-window screenshot (app window + tray icon); quit4.sh (tray -> Quit Forerunner); start again;
# /health again; screenshot. Leaves the second start running (the setup needs it).
set -u
D=/tmp/frbench/step4/drive; L=/tmp/frbench/step4/logs/r1; S=/tmp/frbench/step4/real-shots/r1
mkdir -p $L $S
OUT=$L/smoke-$(date -u +%Y%m%dT%H%M%SZ).log
exec > >(tee -a "$OUT") 2>&1
ts() { date -u +%FT%T.%3NZ; }
PROF=/home/frp/fr-4
export DISPLAY=:99
check_up() { # $1 = label
  local dj=$PROF/runtime/daemon.json
  echo "$(ts) [$1] uptime: $(uptime)"
  python3 -I - "$dj" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
print(f"daemon.json: url {d.get('url')} token_present {bool(d.get('token'))} pid {d.get('pid')} version {d.get('version')} startedAt {d.get('startedAt')}")
PY
  local url; url=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))["url"])' "$dj")
  local h; h=$(curl -s --noproxy '*' -m 5 -w ' http=%{http_code} t=%{time_total}s' "$url/health")
  echo "$(ts) [$1] GET /health: $(echo "$h" | python3 -I -c 'import sys,json; t=sys.stdin.read(); b,_,tail=t.rpartition("}"); d=json.loads(b+"}"); print({k:d.get(k) for k in ("ok","version","platform","vaultBackend","activeSessions","killActive")}, "sandbox", {k:d.get("sandbox",{}).get(k) for k in ("kind","available","engine")}, tail)')"
  local dpid apid
  dpid=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1])).get("pid") or "")' "$dj")
  apid=$(awk '$1=="app"{v=$2} END{print v}' /tmp/frbench/step4/logs/start4-fr-4.pids)
  for p in "app:$apid" "daemon:$dpid"; do
    n=${p%%:*}; pid=${p#*:}
    if [ -r /proc/$pid/environ ]; then
      names=$(tr '\0' '\n' < /proc/$pid/environ | cut -d= -f1 | sort | tr '\n' ' ')
      leak=$(tr '\0' '\n' < /proc/$pid/environ | cut -d= -f1 | grep -cE 'ANTHROPIC|FORERUNNER_TEST|GH_TOKEN|GITHUB_TOKEN|CLAUDE_CODE_OAUTH|_KEY$|TOKEN')
      home=$(tr '\0' '\n' < /proc/$pid/environ | grep '^FORERUNNER_HOME=' | cut -d= -f2-)
      echo "$(ts) [$1] $n pid $pid FORERUNNER_HOME=$home env names: $names"
      echo "$(ts) [$1] $n pid $pid leak count (secret-looking names): $leak"
    else echo "$(ts) [$1] $n pid $pid: environ not readable"; fi
  done
  echo "$(ts) [$1] windows on :99:"; for w in $(xdotool search --onlyvisible --name . 2>/dev/null); do echo "   $w '$(xdotool getwindowname $w 2>/dev/null)' $(xdotool getwindowgeometry $w 2>/dev/null | tr '\n' ' ')"; done
  sleep 2
  import -window root $S/smoke-$1.png && echo "$(ts) [$1] real-window screenshot $S/smoke-$1.png"
}
echo "$(ts) R1 smoke of build_v2 on fr-4 starts; fr-4 ledger before: $(bash $D/r1-ledger.sh show | head -1)"
bash $D/start4.sh fr-4 || { echo "$(ts) FIRST START FAILED"; exit 1; }
cp /tmp/frbench/step4/logs/start4-fr-4.pids $L/smoke-start1.pids
sleep 8
check_up start1
echo "$(ts) quit through the tray"
bash $D/quit4.sh fr-4; q=$?
echo "$(ts) quit4.sh exit $q"
left=$(pgrep -u frp -f 'forerunner-desktop|/Forerunner/runtime/' | tr '\n' ' ')
echo "$(ts) Forerunner processes as frp after quit: '${left}'"
[ -z "$left" ] || { echo "$(ts) NOT CLEAN"; exit 3; }
bash $D/start4.sh fr-4 || { echo "$(ts) SECOND START FAILED"; exit 1; }
cp /tmp/frbench/step4/logs/start4-fr-4.pids $L/smoke-start2.pids
sleep 8
check_up start2
echo "$(ts) fr-4 ledger after: $(bash $D/r1-ledger.sh show | head -1)"
grep -h "Forerunner desktop shell" $PROF/logs/desktop-shell.log | tail -2
echo "$(ts) smoke done (second start left running)"
