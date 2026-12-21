# Step 4 (R0-04 gaps pass), made from frenv-fr-4-rehearsal.sh (profile name only changed): the step P allowlist (never secrets) with the
# throwaway profile /home/frp/fr-4-rehearsal2. Stand-in model only (FORERUNNER_DAEMON_PROVIDER=fake).
# Source, call frenv_guard, then: runuser -u frp -- env -i $FRENV <cmd>
FRENV="PATH=/usr/local/bin:/usr/bin:/bin HOME=/home/frp USER=frp LOGNAME=frp LANG=C.UTF-8 DISPLAY=:99 XDG_RUNTIME_DIR=/run/user/30033 HTTPS_PROXY=$HTTPS_PROXY https_proxy=$https_proxy NO_PROXY=$NO_PROXY no_proxy=$no_proxy GIT_SSL_CAINFO=/etc/ssl/frp-proxy-bundle.crt SSL_CERT_FILE=/etc/ssl/frp-proxy-bundle.crt NODE_EXTRA_CA_CERTS=/etc/ssl/frp-proxy-bundle.crt FORERUNNER_HOME=/home/frp/fr-4-rehearsal2 FORERUNNER_DAEMON_PROVIDER=fake"
# Guard: refuse to go on unless the profile is exactly /home/frp/fr-4-rehearsal2 and nothing forbidden is named.
frenv_guard() {
  local - w n
  set -f
  case " $FRENV " in
    *" FORERUNNER_HOME=/home/frp/fr-4-rehearsal2 "*) ;;
    *) echo "REFUSED: FRENV does not set FORERUNNER_HOME=/home/frp/fr-4-rehearsal2" >&2; return 1;;
  esac
  case "$FRENV" in
    *fr-p*|*FORERUNNER_TEST*|*ANTHROPIC*|*GH_TOKEN*|*GITHUB_TOKEN*) echo "REFUSED: FRENV names a forbidden value (fr-p, FORERUNNER_TEST, ANTHROPIC, GH_TOKEN or GITHUB_TOKEN)" >&2; return 1;;
  esac
  [ "$(printf '%s\n' $FRENV | grep -c '^FORERUNNER_HOME=')" = 1 ] || { echo "REFUSED: FORERUNNER_HOME not set exactly once" >&2; return 1; }
  for w in $FRENV; do
    n=${w%%=*}
    [ "$n" != "$w" ] || { echo "REFUSED: FRENV has a word that is not NAME=value" >&2; return 1; }
    case " PATH HOME USER LOGNAME LANG DISPLAY XDG_RUNTIME_DIR HTTPS_PROXY https_proxy NO_PROXY no_proxy GIT_SSL_CAINFO SSL_CERT_FILE NODE_EXTRA_CA_CERTS FORERUNNER_HOME FORERUNNER_DAEMON_PROVIDER " in *" $n "*) ;; *) echo "REFUSED: FRENV names $n, which is not on the allowlist of fr-4-rehearsal2" >&2; return 1;; esac
  done
  [ "$(printf '%s\n' $FRENV | cut -d= -f1 | sort | uniq -d | wc -l)" = 0 ] || { echo "REFUSED: FRENV names a variable twice" >&2; return 1; }
  case " $FRENV " in *" FORERUNNER_DAEMON_PROVIDER=fake "*) ;; *) echo "REFUSED: this profile runs only on the stand-in model (FORERUNNER_DAEMON_PROVIDER=fake)" >&2; return 1;; esac
}
