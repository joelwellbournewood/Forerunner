#!/bin/bash
# Step 4 (R0-03): shows the guards refusing, with no app, daemon or CLI started. Each case prints
# its exit code and the refusal line (names only; FRENV's values are never printed).
# Output also goes to /tmp/frbench/step4/logs/guards4-<UTC time>.log.
D=/tmp/frbench/step4/drive; L=/tmp/frbench/step4/logs
LOG=$L/guards4-$(date -u +%Y%m%dT%H%M%SZ).log
exec > >(tee -a "$LOG") 2>&1
cd $D
echo "== guards check $(date -u +%FT%TZ)"
case_() { local name=$1; shift; local out rc; out=$("$@" 2>&1); rc=$?; printf '%-62s exit %s  %s\n' "$name" "$rc" "$(echo "$out" | grep -m1 -E 'REFUSED|PASS' || echo "$out" | head -1)"; }
echo "-- start4.sh / quit4.sh / ledger4.sh with a bad profile (nothing is started)"
case_ "start4.sh fr-p"                          ./start4.sh fr-p
case_ "start4.sh /home/frp/fr-p"                ./start4.sh /home/frp/fr-p
# fr-4 is an allowed profile since the R0 paid set-up (21 Dec): starting it here would start the
# paid app, so it is no longer a refusal case; guards4-fr4-check.sh covers the fr-4 guard.
case_ "start4.sh fr-4b (paid-run profile)"      ./start4.sh fr-4b
case_ "start4.sh fr-4-rehearsal/../fr-p"        ./start4.sh fr-4-rehearsal/../fr-p
case_ "start4.sh (no profile)"                  ./start4.sh
case_ "start4.sh fr-4-rehearsal /bin/bash"      ./start4.sh fr-4-rehearsal /bin/bash
case_ "quit4.sh fr-p"                           ./quit4.sh fr-p
case_ "ledger4.sh fr-p"                         ./ledger4.sh fr-p
echo "-- frenv guards with a changed FRENV (dummy values, never real ones)"
g() { # g <frenv file> <label> <bash snippet that changes FRENV>
  case_ "$2" bash -c ". $D/$1; $3; frenv_guard && echo PASS"
}
g frenv-fr-4-rehearsal.sh "rehearsal + ANTHROPIC_API_KEY=dummy"            'FRENV="$FRENV ANTHROPIC_API_KEY=dummy"'
g frenv-fr-4-rehearsal.sh "rehearsal + GH_TOKEN=dummy"                     'FRENV="$FRENV GH_TOKEN=dummy"'
g frenv-fr-4-rehearsal.sh "rehearsal + GITHUB_TOKEN=dummy"                 'FRENV="$FRENV GITHUB_TOKEN=dummy"'
g frenv-fr-4-rehearsal.sh "rehearsal + FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN=dummy" 'FRENV="$FRENV FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN=dummy"'
g frenv-fr-4-rehearsal.sh "rehearsal with FORERUNNER_HOME=/home/frp/fr-p"  'FRENV="${FRENV/FORERUNNER_HOME=\/home\/frp\/fr-4-rehearsal/FORERUNNER_HOME=/home/frp/fr-p}"'
g frenv-fr-4-rehearsal.sh "rehearsal + second FORERUNNER_HOME=/home/frp/fr-4" 'FRENV="$FRENV FORERUNNER_HOME=/home/frp/fr-4"'
g frenv-fr-4-rehearsal.sh "rehearsal + FOO=bar (not on the allowlist)"     'FRENV="$FRENV FOO=bar"'
g frenv-fr-4-rehearsal.sh "rehearsal without the provider line"            'FRENV="${FRENV/ FORERUNNER_DAEMON_PROVIDER=fake/}"'
g frenv-fr-4-rehearsal.sh "rehearsal with provider bench-live"             'FRENV="${FRENV/PROVIDER=fake/PROVIDER=bench-live}"'
g frenv-fr-4-nokey.sh     "nokey + FORERUNNER_DAEMON_PROVIDER=fake"        'FRENV="$FRENV FORERUNNER_DAEMON_PROVIDER=fake"'
g frenv-fr-4-vault.sh     "vault with FORERUNNER_VAULT_BACKEND=keyring"    'FRENV="${FRENV/BACKEND=file/BACKEND=keyring}"'
g frenv-fr-4-appimage.sh  "appimage + ANTHROPIC_AUTH_TOKEN=dummy"          'FRENV="$FRENV ANTHROPIC_AUTH_TOKEN=dummy"'
echo "-- the unchanged frenv files pass"
for f in frenv-fr-4-rehearsal.sh frenv-fr-4-nokey.sh frenv-fr-4-appimage.sh frenv-fr-4-vault.sh frenv-smoke.sh; do g $f "$f as written" ':'; done
echo "-- lib4.cjs refuses a bad S4_PROFILE / S4_RUN before reading anything"
n() { case_ "$1" env -u S4_PROFILE -u S4_RUN "${@:2}" /opt/node22/bin/node -e 'require("/tmp/frbench/step4/drive/lib4.cjs"); console.log("PASS loaded")'; }
n "S4_PROFILE=/home/frp/fr-p"                    S4_PROFILE=/home/frp/fr-p
n "S4_PROFILE=/home/frp/fr-4 (paid-run profile, allowed since the R0 paid set-up)" S4_PROFILE=/home/frp/fr-4 S4_RUN=guards-check
n "S4_PROFILE=/home/frp/fr-4-rehearsal/../fr-p"  S4_PROFILE=/home/frp/fr-4-rehearsal/../fr-p
n "S4_PROFILE=/home/frp/fr-4-rehearsal/"         S4_PROFILE=/home/frp/fr-4-rehearsal/
n "S4_PROFILE unset"
n "S4_RUN=../x"                                  S4_PROFILE=/home/frp/fr-4smoke S4_RUN=../x
n "S4_PROFILE=/home/frp/fr-4smoke (allowed)"     S4_PROFILE=/home/frp/fr-4smoke S4_RUN=R0-03-proof
echo "== log $LOG"
