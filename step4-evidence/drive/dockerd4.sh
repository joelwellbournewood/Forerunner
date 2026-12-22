#!/bin/bash
# Step 4 private Docker daemon (R0-07, L-06): a new, empty data root under /tmp/frbench/step4/docker,
# its own exec root and socket (/tmp/frbench/step4/docker/docker.sock, for R3a's DOCKER_HOST), and
# the default socket /var/run/docker.sock (L-06's --host), which is how the app reaches Docker: the
# app gets no DOCKER_HOST (not on the allowlist; frenv_guard refuses it). frp is in group docker.
# Proxy variables are passed so pulls from ghcr.io go through the agent proxy; SSL_CERT_FILE is the
# proxy CA bundle (/etc/ssl/frp-proxy-bundle.crt, the system roots plus the proxy CA).
# Usage: dockerd4.sh start | stop | status. Stops only the dockerd this script started (by pid,
# checked against its command line). Never pkill/killall.
set -u
D=/tmp/frbench/step4/docker
L=/tmp/frbench/step4/logs
PIDS=$L/dockerd4.pids
SOCK=$D/docker.sock
ts() { date -u +%FT%TZ; }
mkdir -p "$L"
lastpid() { [ -f "$PIDS" ] && awk '$1=="dockerd"{v=$2} END{print v}' "$PIDS"; }
ours() { # pid is a live dockerd with our data root
  local p=$1
  [ -n "$p" ] && [ -r /proc/$p/cmdline ] && tr '\0' ' ' < /proc/$p/cmdline | grep -q -- "--data-root $D/data"
}
case "${1:-}" in
start)
  p=$(lastpid)
  if ours "$p"; then echo "$(ts) REFUSED: our dockerd $p is already running"; exit 2; fi
  if ps -eo args | grep -v grep | grep -q '^dockerd\|/dockerd '; then echo "$(ts) REFUSED: another dockerd runs (not ours): stop nothing, ask"; ps -eo pid,args | grep -v grep | grep dockerd; exit 2; fi
  first=no
  if [ ! -d "$D/data" ]; then first=yes; mkdir -p "$D/data" "$D/exec"; fi
  echo "$(ts) data root $D/data: new=$first entries=$(ls -A "$D/data" | wc -l)"
  LOG=$L/dockerd-$(date -u +%Y%m%dT%H%M%SZ).log
  setsid nohup env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin HOME=/root \
    HTTPS_PROXY="${HTTPS_PROXY:-}" https_proxy="${https_proxy:-}" NO_PROXY="${NO_PROXY:-}" no_proxy="${no_proxy:-}" \
    SSL_CERT_FILE=/etc/ssl/frp-proxy-bundle.crt \
    dockerd --data-root "$D/data" --exec-root "$D/exec" --pidfile "$D/dockerd.pid" \
      -H "unix://$SOCK" -H unix:///var/run/docker.sock --group docker \
    > "$LOG" 2>&1 < /dev/null &
  p=$!
  echo "dockerd $p start $(ts) log $LOG" >> "$PIDS"
  echo "$(ts) started dockerd $p, log $LOG"
  for i in $(seq 1 60); do
    if docker -H "unix://$SOCK" info --format '{{.ServerVersion}}' >/dev/null 2>&1; then
      echo "$(ts) dockerd answers on $SOCK after ${i} s: server $(docker -H unix://$SOCK info --format '{{.ServerVersion}} {{.Driver}} {{.DockerRootDir}}')"
      echo "$(ts) default socket: $(docker -H unix:///var/run/docker.sock info --format '{{.DockerRootDir}}' 2>&1)"
      ls -la "$SOCK" /var/run/docker.sock
      exit 0
    fi
    if ! kill -0 "$p" 2>/dev/null; then echo "$(ts) dockerd $p exited; log tail:"; tail -20 "$LOG"; exit 1; fi
    sleep 1
  done
  echo "$(ts) dockerd $p did not answer in 60 s; log tail:"; tail -20 "$LOG"; exit 1
  ;;
stop)
  p=$(lastpid)
  if ! ours "$p"; then echo "$(ts) nothing to stop: last recorded pid '${p}' is not our running dockerd"; exit 0; fi
  echo "$(ts) stopping our dockerd $p (SIGTERM)"
  kill -TERM "$p"
  for i in $(seq 1 40); do
    if ! kill -0 "$p" 2>/dev/null; then echo "$(ts) dockerd $p gone after ${i} s"; echo "dockerd-stopped $p $(ts)" >> "$PIDS"; ls -la "$SOCK" /var/run/docker.sock 2>&1; exit 0; fi
    sleep 1
  done
  echo "$(ts) dockerd $p still running after 40 s: not killed harder; ask"; exit 1
  ;;
status)
  p=$(lastpid)
  if ours "$p"; then echo "$(ts) our dockerd $p runs; sockets $SOCK and /var/run/docker.sock"; else echo "$(ts) our dockerd is not running (last pid '${p}')"; fi
  ;;
*) echo "usage: dockerd4.sh start|stop|status" >&2; exit 2;;
esac
