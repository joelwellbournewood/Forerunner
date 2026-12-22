#!/bin/bash
# Step 4 R0 paid set-up (21 Dec): shows the guards still refusing fr-p and forbidden names now that
# fr-4 (the paid-run profile, real provider) is allowed. Starts nothing: no start4.sh call with an
# allowed profile, no app, daemon or CLI. Each case prints its exit code and the refusal line
# (names only; FRENV's values are never printed). Output also goes to
# /tmp/frbench/step4/logs/guards4-fr4-<UTC time>.log.
D=/tmp/frbench/step4/drive; L=/tmp/frbench/step4/logs
LOG=$L/guards4-fr4-$(date -u +%Y%m%dT%H%M%SZ).log
exec > >(tee -a "$LOG") 2>&1
cd $D
echo "== fr-4 guards check $(date -u +%FT%TZ)"
case_() { local name=$1; shift; local out rc; out=$("$@" 2>&1); rc=$?; printf '%-66s exit %s  %s\n' "$name" "$rc" "$(echo "$out" | grep -m1 -E 'REFUSED|PASS' || echo "$out" | head -1)"; }
echo "-- start4.sh / quit4.sh / ledger4.sh / ledger4-paid.sh refuse fr-p and look-alikes (nothing is started)"
case_ "start4.sh fr-p"                              ./start4.sh fr-p
case_ "start4.sh /home/frp/fr-p"                    ./start4.sh /home/frp/fr-p
case_ "start4.sh fr-4/../fr-p"                      ./start4.sh fr-4/../fr-p
case_ "start4.sh fr-4/"                             ./start4.sh fr-4/
case_ "start4.sh fr-4b"                             ./start4.sh fr-4b
case_ "start4.sh fr-4 /bin/bash (app path)"         ./start4.sh fr-4 /bin/bash
case_ "quit4.sh fr-p"                               ./quit4.sh fr-p
case_ "ledger4.sh fr-p"                             ./ledger4.sh fr-p
case_ "ledger4-paid.sh fr-p show"                   ./ledger4-paid.sh fr-p show
case_ "ledger4-paid.sh fr-4-rehearsal show"         ./ledger4-paid.sh fr-4-rehearsal show
echo "-- frenv-fr-4.sh guard with a changed FRENV (dummy values, never real ones)"
g() { case_ "$1" bash -c ". $D/frenv-fr-4.sh; $2; frenv_guard && echo PASS"; }
g "fr-4 + ANTHROPIC_API_KEY=dummy"                    'FRENV="$FRENV ANTHROPIC_API_KEY=dummy"'
g "fr-4 + ANTHROPIC_BASE_URL=dummy"                   'FRENV="$FRENV ANTHROPIC_BASE_URL=dummy"'
g "fr-4 + FORERUNNER_ANTHROPIC_API_KEY=dummy"         'FRENV="$FRENV FORERUNNER_ANTHROPIC_API_KEY=dummy"'
g "fr-4 + GH_TOKEN=dummy"                             'FRENV="$FRENV GH_TOKEN=dummy"'
g "fr-4 + GITHUB_TOKEN=dummy"                         'FRENV="$FRENV GITHUB_TOKEN=dummy"'
g "fr-4 + FORERUNNER_TEST_GITHUB_TOKEN=dummy"         'FRENV="$FRENV FORERUNNER_TEST_GITHUB_TOKEN=dummy"'
g "fr-4 + FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN=dummy"   'FRENV="$FRENV FORERUNNER_TEST_CLAUDE_OAUTH_TOKEN=dummy"'
g "fr-4 with FORERUNNER_HOME=/home/frp/fr-p"          'FRENV="${FRENV/FORERUNNER_HOME=\/home\/frp\/fr-4/FORERUNNER_HOME=/home/frp/fr-p}"'
g "fr-4 + second FORERUNNER_HOME=/home/frp/fr-p"      'FRENV="$FRENV FORERUNNER_HOME=/home/frp/fr-p"'
g "fr-4 + FORERUNNER_DAEMON_PROVIDER=fake"            'FRENV="$FRENV FORERUNNER_DAEMON_PROVIDER=fake"'
g "fr-4 + DOCKER_HOST=dummy (not on the allowlist)"   'FRENV="$FRENV DOCKER_HOST=unix:///tmp/x.sock"'
g "fr-4 + FOO=bar (not on the allowlist)"             'FRENV="$FRENV FOO=bar"'
g "frenv-fr-4.sh as written"                          ':'
echo "-- lib4.cjs: fr-p and look-alikes refused, fr-4 loads (loading reads nothing from the profile)"
n() { case_ "$1" env -u S4_PROFILE -u S4_RUN "${@:2}" /opt/node22/bin/node -e 'require("/tmp/frbench/step4/drive/lib4.cjs"); console.log("PASS loaded")'; }
n "S4_PROFILE=/home/frp/fr-p"                       S4_PROFILE=/home/frp/fr-p
n "S4_PROFILE=/home/frp/fr-4/../fr-p"               S4_PROFILE=/home/frp/fr-4/../fr-p
n "S4_PROFILE=/home/frp/fr-4/"                      S4_PROFILE=/home/frp/fr-4/
n "S4_PROFILE=/home/frp/fr-4b"                      S4_PROFILE=/home/frp/fr-4b
n "S4_PROFILE=/home/frp/fr-4 (allowed)"             S4_PROFILE=/home/frp/fr-4 S4_RUN=guards-check
echo "== log $LOG"
