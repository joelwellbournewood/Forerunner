#!/bin/bash
# Vite audit fix + Windows GIT~1 test fix (2026-12-20): every suite on the head of wt-vite, one after another, each
# under the heavy lock with the 36-character TMPDIR. Wall time is taken inside the lock (lock
# waits are in progress.txt). Each log's first line is the worktree's HEAD.
L=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/final-suites
W=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/wt-vite
PW=/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/pw-browsers
F=/tmp/frbench/vite-dk
mkdir -p "$L"
: > "$L/summary.txt"
: > "$L/progress.txt"
# Private dockerd for the container cases, images pulled as CI's step does (mirror.gcr.io + tag).
mkdir -p "$F"
( nohup dockerd --data-root "$F/data" --exec-root "$F/exec" --pidfile "$F/docker.pid" -H "unix://$F/docker.sock" --bridge=none > "$F/dockerd.log" 2>&1 & )
export DOCKER_HOST="unix://$F/docker.sock"
for i in $(seq 1 60); do docker info >/dev/null 2>&1 && break; sleep 1; done
docker info --format 'engine {{.ServerVersion}}' >> "$L/summary.txt" 2>&1
for image in buildpack-deps:bookworm-scm node:22-bookworm-slim node:22-bookworm; do
  pulled=no
  for i in 1 2 3; do
    if docker pull -q "mirror.gcr.io/library/$image" >/dev/null 2>&1 && docker tag "mirror.gcr.io/library/$image" "$image"; then pulled=yes; break; fi
    if docker pull -q "$image" >/dev/null 2>&1; then pulled=yes; break; fi
    sleep 20
  done
  echo "image $image pulled=$pulled" >> "$L/summary.txt"
done
unset DOCKER_HOST
echo "head $(git -C "$W" rev-parse HEAD) branch $(git -C "$W" branch --show-current) started $(date -u +%FT%TZ)" >> "$L/summary.txt"
run() {
  local name=$1
  shift
  echo "$name queued $(date -u +%T)" >> "$L/progress.txt"
  flock /tmp/frbench/heavy.lock env -u FORERUNNER_ANTHROPIC_API_KEY -u FORERUNNER_TEST_GITHUB_TOKEN -u GH_TOKEN -u GITHUB_TOKEN -u ANTHROPIC_BASE_URL TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp bash -c '
    name=$1; L=$2; W=$3; shift 3
    echo "$name locked $(date -u +%T) TMPDIR=$TMPDIR" >> "$L/progress.txt"
    s=$(date +%s.%N)
    { git -C "$W" rev-parse HEAD; "$@"; } > "$L/$name.log" 2>&1
    rc=$?
    e=$(date +%s.%N)
    t=$(echo "$e - $s" | bc)
    echo "$name exit=$rc wall=${t}s" >> "$L/summary.txt"
    echo "$name done exit=$rc $(date -u +%T)" >> "$L/progress.txt"
  ' _ "$name" "$L" "$W" "$@"
}
run 1-check pnpm -C "$W" check
run 2-ui-vitest pnpm -C "$W/apps/ui" exec vitest run --config vitest.config.ts --reporter=default
run 3-ui-playwright env PLAYWRIGHT_BROWSERS_PATH="$PW" pnpm -C "$W/apps/ui" test:ui --trace off
run 4-integration env DOCKER_HOST="unix://$F/docker.sock" FORERUNNER_HELPER_CONTAINER_REQUIRED=1 pnpm -C "$W" test:integration --reporter=default --reporter=json --outputFile.json="$L/4-integration.json"
run 5-e2e pnpm -C "$W" test:e2e --reporter=default
run 6-injection pnpm -C "$W" test:injection
if [ -f "$F/docker.pid" ]; then kill "$(cat "$F/docker.pid")"; for i in $(seq 1 30); do [ -f "$F/docker.pid" ] || break; sleep 1; done; fi
echo "dockerd stopped $(date -u +%T)" >> "$L/summary.txt"
echo "all done $(date -u +%FT%TZ)" >> "$L/summary.txt"
echo "all done $(date -u +%T)" >> "$L/progress.txt"
