#!/bin/bash
# Step 4 R0-04: runs the rehearsal drivers r-01 .. r-16 in order with no manual help, on the
# throwaway profile /home/frp/fr-4-rehearsal (stand-in model, frenv-fr-4-rehearsal.sh guard), and
# writes one line per step to logs/rehearsal-<time>.log: exit code (0 passed, 5 not reachable on
# the stand-in, else failed) and seconds. Usage: run-rehearsal.sh <run label>
# The profile must not exist yet (r-01 starts the app on a fresh profile); the last step quits the
# app from the tray and stops the Xvfb/tray that start4.sh started for it.
set -u
RUN=${1:-}
case "$RUN" in ''|*[!A-Za-z0-9._-]*) echo "REFUSED: run label must be letters, digits, . _ -" >&2; exit 2;; esac
PROF=/home/frp/fr-4-rehearsal
[ -e "$PROF" ] && { echo "REFUSED: $PROF exists; the walk starts on a fresh profile" >&2; exit 2; }
D=/tmp/frbench/step4/drive; L=/tmp/frbench/step4/logs
OUT=$L/rehearsal-$(date -u +%Y%m%dT%H%M%SZ).log
cd $D
echo "$(date -u +%FT%TZ) rehearsal run $RUN on $PROF" | tee -a $OUT
for f in r-01-start r-02-setup r-03-done r-04-cap r-05-sandbox r-06-project r-07-plan r-08-approve r-09-budgets r-10-session r-11-stop r-12-skills r-13-costs r-14-merge r-15-cancel r-16-quit; do
  t0=$(date +%s.%N)
  if [ $f = r-16-quit ]; then x=1; else x=0; fi
  S4_PROFILE=$PROF S4_RUN=$RUN R16_STOP_X=$x timeout 600 node $f.cjs > $L/rehearsal-$RUN-$f.out 2>&1
  rc=$?
  dt=$(printf '%.1f' "$(echo "$(date +%s.%N) - $t0" | bc)")
  case $rc in 0) v=PASSED;; 5) v="NOT REACHABLE ON THE STAND-IN";; *) v="FAILED (exit $rc)";; esac
  last=$(grep -E "^STEP $f" $L/rehearsal-$RUN-$f.out | tail -1 | cut -c1-400)
  echo "$(date -u +%FT%TZ) | $f | $v | ${dt} s | $last" | tee -a $OUT
done
echo "$(date -u +%FT%TZ) done; per-step output in $L/rehearsal-$RUN-*.out" | tee -a $OUT
