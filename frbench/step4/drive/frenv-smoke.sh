# Step 4 smoke: the step P allowlist (never secrets), with the throwaway profile /home/frp/fr-4smoke.
# Source, then: runuser -u frp -- env -i $FRENV <cmd>
FRENV="PATH=/usr/local/bin:/usr/bin:/bin HOME=/home/frp USER=frp LOGNAME=frp LANG=C.UTF-8 DISPLAY=:99 XDG_RUNTIME_DIR=/run/user/30033 HTTPS_PROXY=$HTTPS_PROXY https_proxy=$https_proxy NO_PROXY=$NO_PROXY no_proxy=$no_proxy GIT_SSL_CAINFO=/etc/ssl/frp-proxy-bundle.crt SSL_CERT_FILE=/etc/ssl/frp-proxy-bundle.crt NODE_EXTRA_CA_CERTS=/etc/ssl/frp-proxy-bundle.crt FORERUNNER_HOME=/home/frp/fr-4smoke"
# Guard: refuse to go on unless the profile is exactly the throwaway one.
frenv_guard() {
  case " $FRENV " in
    *" FORERUNNER_HOME=/home/frp/fr-4smoke "*) ;;
    *) echo "REFUSED: FRENV does not set FORERUNNER_HOME=/home/frp/fr-4smoke" >&2; return 1;;
  esac
  case "$FRENV" in
    *fr-p*|*FORERUNNER_TEST*|*ANTHROPIC*|*GH_TOKEN*|*GITHUB_TOKEN*) echo "REFUSED: FRENV names a forbidden value" >&2; return 1;;
  esac
  [ "$(printf '%s\n' $FRENV | grep -c '^FORERUNNER_HOME=')" = 1 ] || { echo "REFUSED: FORERUNNER_HOME not set exactly once" >&2; return 1; }
}
