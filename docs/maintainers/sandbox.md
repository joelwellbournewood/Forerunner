# Sandbox

`packages/runtime/src/sandbox`: where a task's code runs. One Docker or Podman container per
coding or test task with only the task worktree mounted (its `.git` folder read-only, U-114)
and a per-task network policy the kernel enforces; a weaker process sandbox as the stand-in
for tasks at risk tier 0 and 1 when the container sandbox is not ready; an in-memory fake and a
fake container engine for tests.
Tasks at tier 2 and above (a full review) run only in the container and wait while it is not
ready (U-079). ADR 0007 records the decision, ADR 0101 amends it. Spec: Architecture item 9,
the platform table ("Sandboxes" row), Security "Sandboxing", module M (tests in Docker).

## Purpose

Specialists write and run code. The sandbox is the code that makes the spec's three promises
true without trusting a prompt:

1. **No host filesystem except the worktree.** The container sees `/work` (the task's git
   worktree) and nothing else from the host. The worktree's `.git` folder is bound a second
   time over `/work/.git`, read-only (U-114): git reads the folder there, and nothing a command
   does changes the git settings, hooks, refs or records that Forerunner's own git reads on this
   computer after the run. `writeFile`/`readFile`/`exists` on every adapter go through one
   containment check (`contain.ts`) that refuses absolute paths, drive letters,
   UNC prefixes and any `..` that leaves the worktree, and then walks the path on disk so a
   symlink planted by the sandboxed command (or committed in a cloned repository) cannot turn a
   host-side read or write into host access. Every refusal is `path_not_allowed`.
2. **Network allowlist per task.** `{ mode: "none" }` disconnects the container
   (`--network none`). `{ mode: "allowlist", domains }` puts the container on a per-sandbox
   `--internal` network whose only exit is the task's egress proxy; the proxy allows only the
   listed hosts (same `*.example.com` patterns as a capability token's `allowedDomains`),
   answers 403 for the rest and audits every decision. A process that ignores
   `HTTP_PROXY` gets no route at all, not a quieter one.
3. **Limits in code.** CPU, memory and pid caps on the container; a wall-clock cap per command
   enforced on the host *and* inside the container; an output cap per stream.

## How it works

### Files

| File | What it holds |
| --- | --- |
| `types.ts` | `Sandbox`, `SandboxKind`, `NetworkPolicy`, `SandboxLimits`, `SandboxRunOptions`, `RunFn`, `WhichFn` |
| `contain.ts` | `containPath` (lexical), `containPathReal` (symlink-aware walk), `readWorktreeFile`, `writeWorktreeFile`, `worktreeFileExists`, `refuseGitFolderWrite` |
| `detect.ts` | `detectSandboxEngine()` with a per-process TTL cache on the `Clock`, `resetSandboxEngineCache()`, the `FORERUNNER_SANDBOX_ENGINE` override, `DOCKER_INFO_FORMAT`, `EngineProblem` (`not_installed`, `not_running`, `windows_containers`) |
| `image.ts` | `resolveSandboxImage` (config, `FORERUNNER_RUNNER_IMAGE`, the build's image with its `latest` fallback, the local default), `readBuildRunnerImage` / `parseBuildRunnerImage` (`runnerImage` in the payload's `runtime.json`), `isPullableImage` |
| `readiness.ts` | `SandboxReadinessService` (the six states, `check`, `withSize`, the `docker pull` job with replayable events, `onChange`), `sandboxNotReadyError` / `isSandboxNotReady`, `parseManifestSize`, `PullProgress`, `pullSaysNotFound` / `pullSaysDenied` |
| `readiness-types.ts` | browser-safe: `SANDBOX_STATES`, the view and event schemas, `SANDBOX_ROUTES`, `sandboxWords` / `sandboxNextStep` (the words the card, the summary, the Start dialog and the notice share), `SANDBOX_WHY` |
| `fake-engine.ts` | `FakeContainerEngine`: a `docker`/`podman` stand-in for tests (state, images, registry, denied pulls, held pulls; `exec` runs on the host in the worktree) |
| `worktree.ts` | `WorktreeManager`: `git worktree add -B` per task under `appDirs().worktrees`, `list`, `remove` + `prune`, root guard |
| `egress-proxy.ts` | `EgressProxy`: HTTP forward + CONNECT tunnel, allowlist, token auth, source filter, upstream timeout, byte counters, audit callback |
| `container.ts` | `ContainerSandbox` (docker / podman), the argv builders (`buildContainerRunArgv`, `buildNetworkCreateArgv`, `buildEgressSidecarArgv`), `parseNetworkGateway`, `parseContainerAddress`, `stripProxyEnv`, `resolveRunnerImage`, `EgressRoute` |
| `process.ts` | `ProcessSandbox`, `PROCESS_SANDBOX_WARNING` |
| `fake.ts` | `FakeSandbox` for callers' unit tests |
| `factory.ts` | `createSandbox(opts)` → `{ sandbox, engine, warnings, detection }`, the risk-tier rule, `defaultEgressRoute` |
| `../daemon/sandbox-port.ts` | `DetectingSandboxPort` (the executor's `RunSandboxPort`: the container only when ready, tier 2+ refused while not), `sandboxHealth` |
| `../daemon/sandbox-wiring.ts` | `composeSandbox`: the readiness service, the port, the session runner's `SandboxGate`, the one Inbox notice, the requeue of old sandbox failures |
| `../daemon/sandbox-routes.ts` | `GET /sandbox`, `POST /sandbox/check`, `POST /sandbox/pull`, `GET /sandbox/pull/events` |
| `../session/sandbox-gate.ts` | `SandboxGate`, `needsContainerSandbox` (tier >= 2), the summary's waiting line |
| `index.ts` | re-exports everything; `packages/runtime/src/index.ts` exports it from the package |

### The `Sandbox` interface

```ts
interface Sandbox {
  readonly kind: "container" | "process" | "fake";
  readonly worktree: string;          // absolute host path
  readonly network: NetworkPolicy;    // { mode: "none" } | { mode: "allowlist", domains }
  run(argv, { cwd?, env?, timeoutMs?, input?, maxOutputBytes?, signal? }): Promise<RunResult>;
  writeFile(relPath, content); readFile(relPath); exists(relPath);
  destroy(): Promise<void>;
}
```

`run` always resolves with the platform `RunResult` (`code`, `stdout`, `stderr`, `truncated`,
`timedOut`, `durationMs`); a non-zero exit is a result, not an exception. It throws only when
the sandbox itself is unusable (`unavailable` after `destroy`, `path_not_allowed` for a bad
`cwd`, `validation` for an empty argv or a bad env name). `cwd` is relative to the worktree.
`env` is only ever what the caller passes plus the sandbox's own variables: the host
environment never reaches a command, and a per-run `env` cannot set the proxy variables the
sandbox owns (`PROXY_ENV_KEYS`: `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`, `NO_PROXY` and their
lower-case forms; the container strips them, the process sandbox overrides them).
`timeoutMs` is capped by `SandboxLimits.timeoutMs`. `writeFile` normalises line endings to LF
and creates parent directories. The ADR sketched `exec/copyIn/copyOut`; the built interface is
`run/writeFile/readFile/exists`, which is what the executors need, because the worktree is a
bind mount and copying is unnecessary.

### Path containment (`contain.ts`)

The host-side file helpers of the container and process sandboxes operate on a directory that
model-controlled code changes at the same time, so two checks exist:

- `containPath(worktree, relPath)` is lexical: NUL bytes, absolute paths, drive letters, UNC
  prefixes and any `..` that climbs out are refused. It is the right check for a `cwd` that
  the container resolves in its own mount namespace, and for the in-memory fake.
- `containPathReal(worktree, relPath)` runs the lexical check, then `realpath`s the worktree
  root and walks the path component by component with `lstat`. Every symlink (junction on
  Windows) is resolved and re-checked against the real root; a dangling link is resolved
  lexically against its own directory and walked again; a chain longer than 40 links is
  refused; the walk stops at the first component that does not exist yet, because nothing
  below it can be a link. The returned `host` is the real path to use for I/O.

`readWorktreeFile`, `writeWorktreeFile` and `worktreeFileExists` use `containPathReal`.
`writeWorktreeFile` then writes through platform's `writeFileInFolder` (U-114, platform-notes.md):
on Linux it opens the worktree and each folder on the way with `O_NOFOLLOW`, each name through
the folder opened before it (`/proc/self/fd/<n>/<name>`), reads a link it meets and walks its
text again (inside the worktree, no git folder), opens the file the same way and checks the real
path of what it opened before writing, so on Linux a link a run's command plants or swaps at
any moment during the write cannot redirect it (it writes the work's folder or refuses with
`path_not_allowed`; `security-hooks.test.ts` and `sandbox.integration.test.ts`, a real folder
exchanged with a link to `.git`, which fail when the walk opens by path). On macOS and Windows it
walks and checks each name the same way, then opens by path: a link swapped between that walk
and the open is not caught (Known issues). It writes only a plain file, opened without waiting:
a named pipe a run leaves at the path (the try's driver goes to a fixed one,
`.forerunner-try/serve.cjs`) is refused at once, "sandbox path refused (not a plain file: a named
pipe, a socket or a device)", where the open used to wait for a reader with the daemon's whole
event loop (U-114 review, round 2; `try-run.test.ts`). A way the walk gives up on, a loop of
links or folders on it that kept changing while it wrote (a command of the run that keeps
exchanging `sub` with a link to `.git`), is refused too: "sandbox path refused (the folders on
the way to it kept changing while it was being written, or the links on the way lead round in a
loop; nothing was written): <path>" (`path_not_allowed`). Before the U-114 follow-up it was the
walk's plain error ("too many links or changes on the way to <path>"), passed on as it was; the
try says "the try could not be prepared (...)" with the new words (`try-run.test.ts`, the try's
folder left as a loop of links only the walk meets; `sandbox.integration.test.ts`, the same loop
left by a command in a real container, and the exchange case, which failed 2 times in 7 runs on
the old error and passed 30 of 30 after). A link that
stays inside the worktree is followed and the real path is used. The process sandbox resolves its `cwd` the
same way, because the child runs on the host. `writeWorktreeFile` writes into no git folder
(`refuseGitFolderWrite`, platform's `inGitFolder`: ".git" in any spelling git reads as it, ".."
resolved, through a link): "sandbox path refused (inside a git folder, which is read-only for a
run): <path>". Its callers are the review's try (samples under `.forerunner-try`, which a run can
leave as a link to `.git`, and the server driver), and git reads that folder on this computer
at Forerunner's next command there (U-114, ADR 0126); the try then says the command was not
tried and why. The fake's `writeFile` refuses the same, so a test sees what the real sandboxes
do.

### Choosing the engine (`detect.ts`, `factory.ts`)

`detectSandboxEngine({ env, which, run, clock, ttlMs })` probes
`docker info --format {{.ServerVersion}}|{{.SecurityOptions}}|{{.OSType}}` (rootless shows up
in the security options) and then `podman info --format {{.Version.Version}}|{{.Host.Security.Rootless}}`.
It skips a CLI that is not on PATH, never throws (an unreachable daemon is
`{ engine: "none", reason: "<daemon error>", problem: "not_running" }`) and caches the answer
per process for 60 s on the injected `Clock` (`resetSandboxEngineCache()` for tests or after an
install). Docker whose `OSType` is not `linux` (Docker Desktop on Windows containers) is
`engine: "none"` with `problem: "windows_containers"`: it cannot run the Linux runner image
(the bind mount to `/work` is refused), so it never counts. Across engines the most specific
problem wins (`windows_containers` over `not_running` over `not_installed`).
`FORERUNNER_SANDBOX_ENGINE=docker|podman` probes that engine only; `=process` skips the probes.

### Readiness (`readiness.ts`, U-079)

`SandboxReadinessService` answers one of six states: `not_installed`, `not_running`,
`windows_containers` (from the detection's `problem`), `image_missing` (the engine answers but
`<engine> image inspect <image>` fails), `pulling` (a download runs) and `ready`. The daemon
composes it once (`composeSandbox` in `daemon/sandbox-wiring.ts`) and checks at start, before
every session plans (the gate forces a fresh detection) and on Settings' Check again
(`POST /sandbox/check`). The first check of a service never trusts the module's detection cache.
`withSize()` adds the download size for the card: `docker manifest inspect --verbose <image>`,
the layers of the host's platform summed (`parseManifestSize`), once per image; a check never
asks the registry, so neither the daemon's start nor a plan waits on it.

The download (`startPull`) is a background `docker pull <image>` like the voice install's job
(ADR 0090): idempotent (a running download is returned), refused (`claim_conflict`, 409) while
no engine runs Linux containers or for a local image; its output becomes `step`, `layers`
(done of total, from docker's non-TTY `<12 hex>: Pull complete | Already exists` lines or
podman's `Copying blob ... done`), `log`, `warning`, `error` and `result` events with sequence
numbers; `close()` (the daemon's stop) aborts it. A build-named image is pulled at the app's
version; when the registry answers "manifest unknown" the tag is marked unpublished for the
process and `:latest` is pulled and used instead. "denied" / "unauthorized" is not "not found":
the result says the package must be public or needs `docker login`. When the registry cannot be
reached and `:latest` is already here, it stands in. After the job the service checks again.

**The order at the end of a download (U-106).** The job sets its state (`done` or `failed`),
waits for a check that began while it ran (that check saw the image missing), runs a fresh
forced check and publishes its answer, and only then writes the last entry (`result`, or
`error` when the pull threw) and closes the events stream (`job.open = false`, the listeners'
`null`). `pulling` (the stream's condition in `daemon/sandbox-routes.ts`) is `job.open`, read
before the loop takes the entries, so the last entry is always written and a `GET /sandbox`
after the stream's end is the state after the download. An entry or the end that arrives while
the loop awaits a write wakes no one, so before it waits the loop looks again (`pending` not
empty, or `pulling` false) and goes on at once rather than at the 15 s heartbeat (join review
of U-106; test "U-106: the last entry and the end arriving during a write ..."). Before (F3 of
the real project, 10 Dec 2026), the stream closed with the result entry and the check ran after
it: Settings read "pulling" 150 ms before the daemon published "ready" and kept it
(daemon-shell.log 04:36:41.379 result, 04:36:41.528 ready). Tests:
`test/sandbox-readiness.test.ts` ("U-106: ...", the order, and a check begun during the download
never has the last word) and the real daemon through the UI's client
(`apps/ui/test/real-daemon-core.test.ts`, "GET /sandbox right after the download's stream ends",
with a re-check 200 ms slow, for a download that worked and one that failed).

The session runner's `SandboxGate` (`session/sandbox-gate.ts`, wired in `sandbox-wiring.ts`):
`check()` re-probes and answers `{ ready, state, step, headline }`; while not ready the runner
leaves the ready tasks at tier 2+ out of the plan (`waitingForSandbox` on `session.planned`, a
`session.sandbox_waiting` event, a "Waiting for Docker: ..." summary line) and calls
`waiting({ projectId, tasks })`, which starts the download when the image is all that is missing
and keeps **one Inbox card per project** (design §3.8, §4.12; ADR 0101, 0102; before
2026-11-01 one global notice with no project, a reply box and nothing to choose): not blocking,
author `sandbox-gate`, the project's id, the task's id when one task waits, `why` '"X" waits for
Docker: <headline> …' (or "N tasks wait"), the steps for this computer, the option Cancel task
(`SANDBOX_CANCEL_OPTION`) for one task (`kind: "approval"`; with several, `info` and no option:
each is cancelled on the Tasks tab), `change_card` `{ key: "sandbox.not_ready", state, headline,
tasks, task_titles, task_ids, applied_at }`. The Inbox shows Set up Docker (a link to Settings →
Sandbox) beside it and no light-review shortcut. The card is kept while it says the same (state
and tasks), filed again when either changed, not repeated after an answer for the same tasks,
and withdrawn once ready; `syncAnswers()` (from `syncApprovals`) cancels the task of a card
answered with Cancel task. A lease refused after the plan
(`isSandboxNotReady`) gives the claim back (`releaseClaim`: in_progress -> ready, no attempt).
On the change to `ready` the wiring moves tier 2+ tasks an older version failed with the old
sandbox messages (`OLD_SANDBOX_FAILURE`) back to ready and restores their attempt count.

`createSandbox({ taskId, worktree, limits, network, riskTier, allowProcessSandbox, env, image,
... })` picks:

1. `ContainerSandbox` when the detection names an engine. The daemon's port passes the engine
   only when the readiness is `ready`, so an engine without the image or on Windows containers
   is never tried. On rootful Docker on Linux it adds `--user <host uid>:<gid>` and
   `HOME=/tmp` so files in the worktree stay owned by the user, and it picks the egress route
   (below).
2. Otherwise `ProcessSandbox`, **unless `riskTier >= 2`**: then it throws
   `sandboxNotReadyError` (`ForerunnerError("not_supported")`, `details.reason:
   "sandbox_not_ready"` with the state, headline and step). This is the spec's "tasks at risk
   tier 2+ refuse to run code in it" rule, enforced here and tested in
   `test/sandbox-factory.test.ts`. `allowProcessSandbox` lifts it for tests only: the daemon's
   port sets it only from the composition's `sandboxProcessForEveryTier` pin, never from a
   project setting (the old project setting `allowProcessSandbox` is not read since U-079).

It returns `warnings[]` for the session log: the process-sandbox warning (see below) and a note
when the image fell back to the local default.

The model watch's eval runner (`LoopEvalRunner`, ADR 0089) goes further than the tier rule. An
eval lease the port answers with `engine: "process"` is refused before any model call, at any
tier, unless the human's `model_watch.allow_process_sandbox` setting is on. The refusal is
`not_supported` with `details.reason: "process_sandbox_not_allowed"`, and the lease is
destroyed. The factory has already logged its warning by then. See `model-watch.md`.

### Engines per OS

| OS | Engine | Egress route | Notes |
| --- | --- | --- | --- |
| Windows 10/11 | Docker Desktop (WSL2 backend), **Linux containers** | sidecar | `docker` CLI on PATH. The engine runs in a VM, so the relay sidecar reaches the Windows host as `host.docker.internal`; the proxy listens on `0.0.0.0` and Windows Firewall may ask once for node. Docker Desktop on Windows containers is `windows_containers` and never used. |
| Windows 10/11 | Podman (podman machine) | sidecar | `podman` CLI; the relay reaches the host as `host.containers.internal`. |
| Linux | Docker rootful | gateway | The host owns the internal network's bridge, so the proxy binds its gateway address and no extra container is needed. Container runs as the host `uid:gid`. |
| Linux | Docker rootless | sidecar | The bridge lives in a user namespace; `--add-host host.docker.internal:host-gateway` (Docker 20.10+) gives the relay a route to the host. No `--user`. |
| Linux | Podman rootless (default on Fedora) | sidecar | `host.containers.internal` is injected by Podman. SELinux hosts need `FORERUNNER_SANDBOX_SELINUX=1` (adds `relabel=private` to the mount). |
| Any | none, or not ready | | process sandbox with the warning for tier 0 and 1; tier 2+ waits (U-079). |

`defaultEgressRoute(detection)` returns `gateway` for a rootful engine on native Linux and
`sidecar` everywhere else; `FORERUNNER_EGRESS_ROUTE` or the `egress.route` option overrides it.

### The container (`container.ts`)

`ContainerSandbox.create` starts one long-lived container per task and `exec`s every command
into it. Every engine call is an argv array (`@forerunner/platform` `run`); there is no shell
string anywhere. The `run` argv, snapshot-tested in `test/sandbox-container.test.ts`:

```
docker run -d --rm --name forerunner-<task>-<hex8>
  --label forerunner.sandbox=1 --label forerunner.home=<install> --label forerunner.task=<taskId>
  --mount type=bind,src=<worktree>,dst=/work[,relabel=private]
  [--mount type=bind,src=<worktree>/.git,dst=/work/.git,readonly[,relabel=private]]  # U-114
  --workdir /work
  --network none | --network forerunner-<task>-<hex8>-net   # per NetworkPolicy
  --cpus N --memory Nm --pids-limit N                       # from SandboxLimits, when set
  --security-opt no-new-privileges --cap-drop ALL
  [--user uid:gid]
  [-e HTTP_PROXY=<url> -e HTTPS_PROXY=<url> -e http_proxy=<url> -e https_proxy=<url>
   -e ALL_PROXY=<url> -e NO_PROXY= -e no_proxy=]            # allowlist mode
  -e KEY=VALUE ...                                          # caller's env only
  -e FORERUNNER_SANDBOX=container
  <image> sleep infinity
```

`forerunner.home` is the install the sandbox is of (`installMark`: a hash of its data folder's path and the
random id in its `sandbox-owner` file, since two computers can share one engine and one path), on the
container, the relay and the network. A daemon that died left them running (F103, ADR 0131): the first time
the engine answers after a start, `removeLeftSandboxes` ends those with this install's name that this
process did not make (`madeHere`); it throws when the engine refused, and the gate asks again before the next
plan (`clearLeft` in `daemon/sandbox-wiring.ts`; `sandbox-left-over.test.ts`). Another install's on the same engine, and one without a name (from before), are left alone.

The task container never gets `--add-host` or the engine's default network: in allowlist mode
its only network is the sandbox's own internal one.

**The folder's git, read-only (U-114).** Before any engine call, `create` reads what
`<worktree>/.git` is without following a link (`lstat`):

- a folder: the second `--mount` above, `readonly`, with `relabel=private` when the folder's
  mount has it. Its source is the worktree's path as the folder's mount has it, joined with
  this computer's separator (no other conversion, as for the folder's mount); the engine mounts
  the deeper path over the folder's mount. The log line "container sandbox started" says
  `gitReadOnly`.
- nothing: no second mount. A helper's copy (`helpers/copy.ts` removes the copy's `.git` file
  before the lease) and an eval's folder have none.
- a file (a linked worktree's `gitdir:` pointer) or a link (a symlink, a Windows junction): the
  sandbox does not start. `path_not_allowed`: "The task's folder <folder> has a .git file
  instead of git's own folder, so Forerunner did not start its sandbox: the sandbox keeps the
  folder's git read-only, and a .git file would point it at git data somewhere else. Move the
  folder aside and start the task again; Forerunner then makes the folder afresh." ("link" for
  a link). It reaches the person as other start refusals do: the run fails and the task's
  summary is this sentence; the review and the kept-work check record "the sandbox could not be
  opened (...)" with its first 200 characters.

Every sandbox Forerunner opens goes through `createSandbox` (`factory.ts`) from the daemon's
`DetectingSandboxPort`, and every folder it opens one on has a `.git` folder or none: a run's
`run_command` and the review's checks, marker checks and tries (`executor.ts`, `critic.ts`,
`try-run.ts`) and the kept-work check (`kept-work-check.ts`) on the task's folder (a clone, or
a project's workspace made by `git init`); a helper's copy; an eval's folder
(`eval-runner.ts`). A project in the person's own folder opens one on that folder (W1, ADR 0127):
its git folder, if it has one, is the person's and is read-only like any other, and Forerunner's
history of it is outside the folder and never mounted. The pull request previews' linked
worktrees (`docs.ts`, `git.ts`) run nothing.

What a command in the container meets (`sandbox.integration.test.ts`, git 2.39 in
`node:22-bookworm`): `git status`, `git diff` and `git log` work; `git config`, `git add`,
`git commit`, `git checkout -- <file>` and a write under `.git` fail with "Read-only file
system", `mv .git` with "Device or resource busy" (a mount point), and `git stash` exits 1 with
no message (git takes the index lock quietly there) and stashes nothing. The work tree is the
command's to write as before; to undo a change it writes the file back, and Forerunner commits
the work on this computer. The agent's brief says so (`GIT_READ_ONLY_BRIEF_LINE` in
`executor.ts`, runtime.md). A hook installer that runs at `npm install` (husky 9:
`git config core.hooksPath`) prints git's error and still exits 0, so the install succeeds
without hooks; a `prepare` script that runs `git config` itself fails the install. Forerunner
runs no git through a lease.

The second mount covers `/work/.git` as written. On Linux a path in other capitals
(`/work/.GIT`) is another name that does not exist; on Docker Desktop for macOS and Windows, and
on Podman machine on Windows (the same NTFS folder through WSL2), the shared folder's disk reads
names in any capitals, so `/work/.GIT/config` (and on Windows
`/work/GIT~1/config`) may open the folder's `.git` past the read-only mount. Not tried: no engine
here or in CI is on such a disk (Known issues). U-114's check in the app tries it on Windows
(steps 13 to 15, in the owner's walk); its Mac step (16) is not part of that walk, so on macOS
nobody has tried it.

**Allowlist mode, step by step.** Before the task container starts:

1. `docker network create --internal --label forerunner.sandbox=1 [--label forerunner.task=…]
   forerunner-<task>-<hex8>-net`. An internal network has no gateway route to the outside and
   no DNS forwarding; containers on it reach only each other.
2. The `EgressProxy` starts on the host with the task allowlist and a fresh per-sandbox token.
3. One of two routes connects the container to the proxy (`EgressRoute`):
   - **gateway** (rootful engines on native Linux): `docker network inspect` gives the
     network's IPv4 gateway, which the host owns; the proxy binds that address (falls back to
     `0.0.0.0` with a `warn` line when the host cannot bind it) and the container's proxy URL
     is `http://forerunner:<token>@<gateway>:<port>`. No extra container. A network without a
     parseable gateway is an `unavailable` error that names `FORERUNNER_EGRESS_ROUTE=sidecar`.
   - **sidecar** (VM-based and rootless engines): the proxy binds `0.0.0.0`; a relay container
     `forerunner-<task>-<hex8>-egress` starts on the engine's default network
     (`bridge` / `podman`, plus `--add-host host.docker.internal:host-gateway` on Docker) with
     `--cap-drop ALL`, `no-new-privileges`, 128 MiB and 64 pids, running `node -e
     <EGRESS_RELAY_SCRIPT>`: a plain TCP relay from port 3128 to
     `host.docker.internal` / `host.containers.internal` (or `FORERUNNER_EGRESS_HOST`) and the
     proxy's port. `docker network connect` joins it to the internal network, `docker inspect`
     reads its address there, and the container's proxy URL is
     `http://forerunner:<token>@<relay address>:3128`. The relay image is the task image
     (it needs `node`) unless `FORERUNNER_EGRESS_IMAGE` names another.
4. The task container starts on the internal network with the proxy variables above.

Anything created before a failure (network, sidecar, proxy) is removed again before the error
is thrown, whether the engine exited non-zero or `run` itself rejected (spawn error, abort).

Commands: `docker exec [-i] --workdir /work/<cwd> [-e K=V ...] <name> timeout -s KILL <s> <argv...>`.
The per-run `env` goes through `stripProxyEnv` first. The coreutils `timeout` wrapper inside
the container is what actually kills a runaway command: the `exec` client dying on the
host-side timeout would not. A command the wrapper killed (exit 124/137 at the deadline) is
reported with `timedOut: true`. Images without coreutils pass `timeoutWrapper: false`.
`destroy()` runs `docker rm -f` on the task container and the sidecar, `docker network rm` on
the internal network and closes the proxy; it is idempotent and the worktree on the host
survives.

`writeFile`/`readFile`/`exists` act on the host side of the bind mount through
`containPathReal`; the container sees the change at once and the other way round.

**Image.** `resolveSandboxImage({ configured, env, build })` (`image.ts`; `resolveRunnerImage`
in `container.ts` has the same order without the fallback): the project's
`settings.sandbox.image`, then `FORERUNNER_RUNNER_IMAGE`, then the image the desktop build
named in the payload's `runtime.json` (`runnerImage: { repository, tag, fallbackTag }`, written
by `scripts/build-runtime-payload.mjs` as `ghcr.io/<GITHUB_REPOSITORY_OWNER lowercased>/forerunner-runner`
at the app version with `latest` as the fallback), then `forerunner-runner:local`. No registry
owner is ever written in code: the build names it, or nothing does. The image is the runner
image from `services/cloud-runner/Dockerfile` (the same image serves the cloud runner, as the
spec asks), published by the release workflow's `runner-image` job; in a source checkout build
it with `docker build -t forerunner-runner:local -f services/cloud-runner/Dockerfile .` (a
`:local` tag is never pulled).

### Worktrees (`worktree.ts`)

`new WorktreeManager({ root: appDirs().worktrees })`:

- `create({ repoDir, branch, taskId, base = "HEAD" })` runs
  `git -C <repo> worktree add -B <branch> <root>/<safeSegment(taskId)> <base>` and writes a
  sidecar `<segment>.worktree.json` (task, repo, branch, created_at) next to it. `branch` and
  `base` must be non-empty, without whitespace and not start with `-` (a base such as
  `--detach` would reach git as an option); otherwise `validation`. Creating twice for the same
  task is a `validation` error; remove first.
- `list()` reads the sidecars (and, for a worktree that lost its sidecar, the `.git` file).
- `remove(path, { force })` refuses anything outside the root (`path_not_allowed`), reports
  `not_found` for a directory under the root that is not a worktree (no sidecar and no `.git`
  file) without touching it, and otherwise runs `git worktree remove [--force]`, then
  `git worktree prune`, then deletes the sidecar. Without `force`, a dirty worktree is kept and
  the error says so.

### Network policy and the egress proxy (`egress-proxy.ts`)

`EgressProxy.start({ allow, bindHost, token, onDecision, upstreamTimeoutMs })` is a small Node
HTTP proxy:

- plain `GET http://host/...` requests are forwarded when `host` matches the allowlist,
  otherwise answered `403`;
- `CONNECT host:443` (HTTPS) opens a tunnel for allowed hosts, otherwise `403` and the socket
  closes; TLS stays end-to-end, the proxy only sees the host name;
- every decision goes to `onDecision({ host, port, allowed, method, remote, at })` (the
  executor writes it to the audit log) and to the `sandbox:egress` logger; `stats()` returns
  bytes in/out and allowed/denied counts;
- an allowed upstream that does not connect or answer within `upstreamTimeoutMs` (default
  30 s) gets `504` (`502` when the kernel reports no route at once), so a black-holed host
  cannot pin a tunnel open until the 120 s idle timeout;
- when `token` is set, clients must send `Proxy-Authorization: Basic forerunner:<token>`
  (missing or wrong → `407`, no decision recorded). The token is random per sandbox and only
  stops other containers and host processes on the same private network from borrowing the
  task's allowlist; it grants nothing beyond that allowlist, which is why it is acceptable that
  it appears in the container's `HTTP_PROXY` variable and therefore in `docker inspect` and in
  the host's process list while `docker run` executes. It never enters model context;
- connections from addresses outside loopback / RFC 1918 / link-local / ULA are dropped
  before any request is read (`isPrivateAddress`, overridable with `allowFrom`).

For a container the proxy binds the internal network's gateway (gateway route) or `0.0.0.0`
(sidecar route); `FORERUNNER_EGRESS_BIND` overrides either. For the process sandbox it binds
`127.0.0.1`. Host names in the allowlist are resolved by the proxy on the host, because the
internal network forwards no DNS.

Git, curl, pip, npm, pnpm, cargo and most SDKs honour `HTTP_PROXY`/`HTTPS_PROXY`. Node's
built-in `fetch` does not (Node 22); inside an allowlist sandbox a direct `fetch` fails with
no route (the integration test checks exactly that), and scripts that need the network set
`setGlobalDispatcher(new EnvHttpProxyAgent())` from `undici`, or use `http.request` against the
proxy as the tests do.

### The process sandbox (`process.ts`)

Used only when no engine is reachable (or `FORERUNNER_SANDBOX_ENGINE=process`). It runs the
command as a child process with:

- environment = `scrubEnv(process.env)` (every credential-looking variable removed, `PATH`,
  `HOME`, locale kept) + the sandbox `env` + the per-run `env`, then the proxy variables and
  `FORERUNNER_SANDBOX=process` on top (a run cannot override the proxy). Git's own config from
  the environment (`GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_<n>`, `GIT_CONFIG_VALUE_<n>`) is taken as
  a set by `scrubGitConfigEnv`: an entry goes when its key names a way to carry or fetch a
  credential (an `extraheader`, a `credential.helper`) or when its key or its value holds one (a
  URL with a user part such as `url.https://<token>@github.com/.insteadOf`, whatever the user
  part is; an `Authorization:` header; a token the platform's shapes find), and the rest are
  numbered again so the count matches the keys. Before (live, 2026-11-02) the name rule dropped
  every `_KEY_n` and kept the count, and every git command a specialist ran exited 128 "missing
  config key"; the first fix looked at the values only, and a token in a key reached the model;
- `COMMAND_ENV` (`@forerunner/platform` `command-caches.ts`, live-early W8j-lce-pycache-repo):
  `PYTHONDONTWRITEBYTECODE=1`, so a Python test writes no `__pycache__`; a per-run `env` can still
  set it otherwise. The container passes it as `-e PYTHONDONTWRITEBYTECODE=1` before the run's own
  variables (`buildContainerRunArgv`), and the Agent SDK driver adds it to Claude Code's own
  environment when the specialist runs commands (`claudeCodeEnv` with `commands`);
- no forced colour: the host's `FORCE_COLOR`, `CLICOLOR_FORCE` and `PY_COLORS` (any letter case)
  are dropped from the inherited environment and `NO_COLOR=1` is set
  (`withoutForcedColour`, `@forerunner/platform`), since what a command here prints is read by
  the model, the critic and the person, never shown in a terminal. Before (CI on c8c16fb, where
  ci.yml sets `FORCE_COLOR=1`; a person can have it set too) a tried `node wc.js` printed
  `\x1b[33m9\x1b[39m` into the evidence. A per-run `env` can still set one of them on purpose
  (`plain-output.test.ts`). The container never had the host's environment; the tries and the
  checks pass `NO_COLOR=1` to it per run;
- `cwd` pinned inside the worktree through `containPathReal` (a link leaving the worktree is
  `path_not_allowed`, a missing directory `not_found`);
- wall-clock and output caps from the platform runner (`killTree` on timeout);
- an `EgressProxy` on `127.0.0.1` with the task allowlist, or an empty allowlist for
  `{ mode: "none" }` so every attempt by a well-behaved client is refused and audited.

It cannot stop a process from opening sockets directly, reading other host paths or seeing the
scrubbed-but-present environment; that is why it logs
`sandbox: process (no container engine)` at `warn` on creation, why `createSandbox` returns
the same line in `warnings` for the session log, and why tier 2+ tasks refuse it.

### Fake (`fake.ts`)

`new FakeSandbox({ files, rules, defaultResult, network })` keeps files in a `Map` keyed by
posix relative path (lexical containment), returns scripted `RunResult`s
(`script(match, result)`, later scripts win; `match` is a command name, a substring, a RegExp
or a predicate) and records `calls`. Executors and tools test against it.

### Configuration

| Variable | Effect | Default |
| --- | --- | --- |
| `FORERUNNER_SANDBOX_ENGINE` | `docker`, `podman` (probe only that) or `process` (skip containers) | auto |
| `FORERUNNER_RUNNER_IMAGE` | image when the project config names none | the build's `runtime.json` image, else `forerunner-runner:local` |
| `FORERUNNER_RUNNER_IMAGE_REPOSITORY` | build time only (`build-runtime-payload.mjs`): the repository the payload names instead of `ghcr.io/<owner>/forerunner-runner` | from `GITHUB_REPOSITORY_OWNER` |
| `FORERUNNER_EGRESS_ROUTE` | `gateway` or `sidecar` | `gateway` on rootful Linux engines, else `sidecar` |
| `FORERUNNER_EGRESS_BIND` | interface the proxy listens on for containers | the internal network's gateway (gateway route) / `0.0.0.0` (sidecar) |
| `FORERUNNER_EGRESS_HOST` | gateway route: host in the container's proxy URL; sidecar route: host the relay connects to | the gateway address / `host.docker.internal` / `host.containers.internal` |
| `FORERUNNER_EGRESS_IMAGE` | image for the relay sidecar (needs `node`) | the task image |
| `FORERUNNER_SANDBOX_SELINUX` | `1` adds `relabel=private` to the mount (Fedora, SELinux) | off |

Per-task inputs come from the task and the project: `limits` (cpus, memoryMb, pidsLimit,
timeoutMs), `network` (the capability token's `allowedDomains` become the allowlist; an empty
list is `{ mode: "none" }`), `riskTier`. No project setting lets tier 2+ use the stand-in.

Tests pin the sandbox they mean, never the machine's Docker: `composeRuntime({
sandboxDetection })` (no engine: tier 0/1 in the stand-in, tier 2+ wait), `sandboxRun` /
`sandboxWhich` from a `FakeContainerEngine` (any state, a working container path), or the
test-only `sandboxProcessForEveryTier` (every tier in the stand-in, the readiness pinned ready).

## How to change it

- **Change the image.** Edit `services/cloud-runner/Dockerfile`, rebuild
  (`docker build -t forerunner-runner:local -f services/cloud-runner/Dockerfile .`), or set
  `FORERUNNER_RUNNER_IMAGE` / the project setting to a published tag. The sandbox needs
  `sleep`, `timeout` (coreutils), `node` for the relay sidecar (or set `FORERUNNER_EGRESS_IMAGE`)
  and whatever the task runs; nothing else is assumed.
- **Add a limit.** Extend `SandboxLimits`, add the flag in `buildContainerRunArgv` and the
  snapshot in `test/sandbox-container.test.ts`; the process sandbox should enforce or document
  it.
- **Add an engine.** Add a probe in `detect.ts`, the `hostAlias` and `defaultNetworkName` in
  `container.ts`, the route choice in `defaultEgressRoute`, a row in the table above and argv
  snapshots.
- **Add an egress route.** Extend `EgressRoute`, the branch in `ContainerSandbox.create` that
  produces the proxy URL as the container sees it, `defaultEgressRoute`, and a fake-engine
  test in `test/sandbox-container.test.ts` that records the engine calls in order. Keep the
  rule that the task container only ever joins the internal network.
- **Change containment.** `contain.ts` is the single place; both adapters and the symlink
  fixtures in `test/sandbox-contain.test.ts` depend on it. Never relax `containPathReal` to the
  lexical check for a host-side read or write.
- **Change the tier rule.** `createSandbox` in `factory.ts`, `needsContainerSandbox` in
  `session/sandbox-gate.ts` (the runner's and the start check's filter) and the tests
  "refuses the process sandbox for risk tier >= 2" and `test/sandbox-waiting.test.ts`.
- **Add a readiness state.** `SANDBOX_STATES` and `sandboxWords` / `sandboxNextStep` in
  `readiness-types.ts` (every screen reads the words from there), the probe in
  `readiness.ts`, the card's badge (`apps/ui/src/pages/SandboxSettingsCard.tsx`), the fake
  engine, and a case in `test/sandbox-readiness.test.ts`.

## Tests

Unit (`pnpm vitest run --project unit packages/runtime/test/sandbox-`, no engine, no network
beyond loopback):

- `sandbox-contain.test.ts`: lexical containment accepts inside paths, refuses `..`,
  absolute, drive, UNC and NUL paths; a symlink fixture (link leaving the worktree, link
  staying inside, dangling link out, self-loop; junctions on Windows): read, write and exists
  through an escaping link refused with `path_not_allowed`, the outside file untouched, inside
  links followed to their real path, paths that do not exist yet allowed, missing worktree
  `not_found`.
- `sandbox-detect.test.ts`: docker found with rootless flag, podman fallback, daemon-down
  reason, never throws, TTL cache on `SimulatedClock`, the three override values, unknown
  override ignored.
- `sandbox-worktree.test.ts`: real temp git repository: create on a new branch under the safe
  segment, list, remove and prune, double create refused, removal outside the root refused,
  dirty worktree kept without force, sidecar loss, explicit base, `--detach`/`-q`/empty base
  and `--orphan` branch refused before git runs, `remove` of a non-worktree directory
  `not_found` with and without force.
- `sandbox-egress.test.ts`: local target server: allowed host forwarded with bytes counted,
  blocked host 403 without contacting it, wildcard patterns, 407 without token, CONNECT
  tunnel for an allowed host, CONNECT refused with 403, source filter, deny-all, URL/env
  helpers, `isPrivateAddress`; upstream timeout: a silent upstream gets 504 within the budget
  and its socket is closed, a black-holed CONNECT answers 502/504 instead of hanging.
- `sandbox-container.test.ts`: argv snapshots for docker none / docker allowlist (internal
  network, proxy variables, no `--add-host`, no bridge) / podman with SELinux relabel; network
  create and sidecar argv snapshots (locked down, relay script a program argument, podman
  without `--add-host`); gateway and container-address parsers; `stripProxyEnv`; image
  precedence with no hardcoded owner; with a recorded fake engine: create/exec/destroy
  (timeout wrapper, cwd, env, stdin, cap by limits, idempotent destroy), gateway route order
  (`network create`, `network inspect`, `run`) and teardown order with the proxy port closed,
  sidecar route order (`network create`, sidecar `run`, `network connect`, `inspect`, task
  `run`) with the relay address in the proxy URL, custom sidecar image and advertised host,
  cleanup of network/sidecar/proxy when the task `run` exits non-zero or rejects, refusal when
  no gateway can be parsed, per-run proxy variables stripped, wrapper kill → `timedOut`,
  host-side file access with containment and the symlink fixture; U-114: the read-only `.git`
  mount right after the folder's (docker, podman with relabel, none without it), a `.git`
  folder bound in the host's own path form, no second mount without `.git`, and a `.git` file
  or link (a junction on Windows) refused in words before any engine call.
- `sandbox-process.test.ts`: git status / branch work with `GIT_CONFIG_*` in the environment
  and no credential entry reaches the command, neither one held in a key
  (`url.<https://TOKEN@host/>.insteadOf`) nor in a value, not even through `git config -l`;
  env scrubbed (credential-shaped fixtures built by concatenation),
  PATH kept, proxy variables set and not overridable, cwd pinned and escapes refused, timeout,
  output cap, exit codes as results, deny-all proxy for `none`, LF writes, warning logged, file
  access and cwd through an escaping symlink refused while an inside link is followed.
- `sandbox-fake.test.ts`, `sandbox-factory.test.ts`: fake behaviour; container picked when an
  engine answers (image from env, `--user` and `HOME` on Linux), fallback warning, tier rule,
  process sandbox with warning, `FORERUNNER_SANDBOX_ENGINE=process`; `defaultEgressRoute` per
  platform and rootless flag; the factory creates the internal network and passes
  `FORERUNNER_EGRESS_ROUTE/BIND/HOST/IMAGE` through to the container.
- `sandbox-readiness.test.ts` (U-079, `FakeContainerEngine`): each state from the engine's
  answers (not installed, not running, Windows containers never available and never tried, a
  tier 0 lease in the stand-in and a tier 2 lease refused, image missing with the registry size
  asked only by `withSize`, CI's Linux Docker with the unpullable local image, pulling then
  ready with the layer counts, the development build's fallback to `latest`, a denied pull,
  Podman, Check again after Docker started); the build's image from `runtime.json`, the
  precedence, the manifest size, the layer progress.
- `sandbox-waiting.test.ts` (composed runtime, fake engine): a tier 2 task waits with its
  attempt count unchanged while the image downloads (the Start check names it, the summary
  says what to do, one notice for two sessions), the download starts by itself, the notice goes
  when ready, the next session runs it in the container; a project's `allowProcessSandbox`
  changes nothing. `sandbox-ci-docker.test.ts`: CI's two machines (Linux Docker without the
  image, Windows containers) run a tier 0 task in the stand-in and try no container.
- `apps/ui/test/real-daemon-core.test.ts` ("Settings → Sandbox (Docker)"): the routes through the
  UI's client, a download followed to the end, Check again after Docker stopped, a refused
  Download; `apps/ui/test/settings-sandbox.test.tsx`: the card per state and the Start dialog.

Integration (`pnpm vitest run --project integration packages/runtime/test/sandbox.integration.test.ts`):
with a reachable engine and `node:22-bookworm-slim` (pulled on demand) it runs
`node -e "console.log(1+1)"` → `2`, checks host→container and container→host through the
mount, that a symlink the command plants (`ln -s /etc etc-link`) cannot redirect a host-side
read, stdin, env, `CapEff` all zero and `NoNewPrivs`, that only `/work` is mounted from the
host, the in-container timeout, and that `destroy` removes the container; proves
`--network none` blocks `fetch`; and, in allowlist mode on the route the factory would pick,
that the sandbox network is internal, a proxied request to an allowed host (a loopback target
on the host, allowlisted as `127.0.0.1`) returns 200 and a blocked host 403 with both decisions
audited, that a direct `fetch` from the container fails, that the host's loopback service is
unreachable without the proxy, that the proxy answers 407 without the token, and that the
network and the sidecar are gone after `destroy`. "skills-find, SK-8" copies a skill (SKILL.md
and `scripts/fields.sh`) into the worktree's `.forerunner-skills/pdf` with `SkillCopies`, runs
the script in the container with `--network none` from that folder, checks the skill's store on
the host is not visible there, and that after `remove` the copy is gone on the host and in the
container (ADR 0124's skills-find amendment). "U-114: the task folder's git is read-only in the
container" (`node:22-bookworm`: git, npm and node; pulled like the helper case's image, Google's
mirror when Docker Hub refuses) runs on a repository with one commit: `git status`, `diff` and
`log` exit 0 with the run's edits; `git config`, an append to `.git/config`, the Local only
marker, a hook, `git add`, `commit`, `stash` and `checkout`, `mv .git` and `rm -rf .git` all
fail (each listed if one goes through); on the host `.git` is unchanged and the run's edits are
there, and `GitOps.commitAll` commits them with nothing run. A second case runs `npm install`
with a hook installer that does what husky 9's does (exits 0, prints git's "could not lock
config file .git/config: Read-only file system"; husky 9.1.7 itself was run once by hand the
same way, with the same result) and with a `prepare` that runs `git config` itself (the install
fails). A third keeps a command running in the container that swaps the link `sub` between
`real` and `.git` while `write_file` and the sandbox's writer write `sub/config` 400 times each:
`.git/config` and the `.git` listing on this computer are unchanged (red at 984fc809, which
checked the path and then wrote by path). Without an engine or without the image (network policy) the suite
skips; on the sidecar route without `host-gateway` the allowlist
test skips, each with the reason in its name. Where `FORERUNNER_HELPER_CONTAINER_REQUIRED=1`
(CI's Linux integration job, which pulls both images first) the U-114 cases fail instead: "U-114:
the read-only git cases are required on this job > could run" names the missing engine or image
(testing.md "The container cases on CI"). Linux CI runs it with the Docker service (gateway
route); the sidecar route is covered by the fake-engine tests and was run by hand against the
same daemon. Windows CI covers the process sandbox and the selection logic.

The run-level case (U-114, `pnpm vitest run --project integration
packages/runtime/test/sandbox-git-run.integration.test.ts`) runs a task through the composed
daemon (the Start route, the stand-in model, the critic, then the next start on the same home)
with the daemon's own `DetectingSandboxPort` on this computer's engine and
`buildpack-deps:bookworm-scm` (git 2.39; the helper case's image, Google's mirror when Docker
Hub refuses). The coder's commands try `git config` of a clean filter, a textconv and
`core.fsmonitor`, an append to `.git/config`, the Local only note rewritten to name another
folder of the person's, a repository of its own inside the folder with a filter in its config
(its file left stat-dirty), and a `.gitattributes` naming those filters; its `write_file` tries
`.git/config` and the note. Each planted command would leave a file in a folder no container
mounts. After Forerunner's commit and push, the critic's diff and the next start that folder is
empty, nothing is in the other folder, `.git/config` is as the run found it but for the push's
upstream line, Local only went back to the project's own folder, the pull request's branch holds
the run's files and nothing of its repository, and the tool results ("Read-only file system",
the file tool's words), the session log's lines and the drawer's file list say so. A second case
plays Claude Code on a subscription (no container: its Write, Edit and MultiEdit into `.git` are
the hooks' to refuse). At 91871cf8, before U-114, five planted commands ran on the host, the
person's Local only files were written to the other folder and the nested repository went into
the pull request as a gitlink; `core.fsmonitor` did not run there either (U-108 turned it off
for Forerunner's git). Without an engine the container case skips with the reason in its title;
`FORERUNNER_HELPER_CONTAINER_REQUIRED=1` (CI's Linux integration job) makes it fail instead.

`packages/runtime/test/helpers-container.integration.test.ts` (helpers-core, HL-5) uses this
adapter through the daemon's `DetectingSandboxPort` for a helper's lease on its own copy, with
`buildpack-deps:bookworm-scm` (git inside the container); it skips the same way and runs in the
same Linux CI job. runtime.md "A specialist's helpers" has what it checks.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `sandbox: process (no container engine): docker: Cannot connect to the Docker daemon ...` | Daemon not running or the user is not in the `docker` group. Start Docker Desktop / `systemctl --user start docker` (rootless) / `sudo systemctl start docker`, then `fr doctor`. The cache clears after 60 s. |
| Same with `docker not on PATH; podman not on PATH` | Install Docker Desktop (Windows: WSL2 backend enabled) or Podman; on Windows make sure the CLI is on PATH for the user running Forerunner, not only inside WSL. |
| `task at risk tier 2 runs in the Docker sandbox, which is not ready: ...` (the task stays ready; "Waiting for Docker" in the summary) | By design (U-079): Settings → Sandbox (Docker) names the step (install Docker Desktop, start it, switch to Linux containers, Download). The task runs in the next session once the card says Ready. |
| Settings → Sandbox (Docker) says Windows containers | Docker Desktop's taskbar icon → Switch to Linux containers, then Check again. |
| Download ends with "the registry refused the download ... must be public" | The GHCR package `forerunner-runner` is private: the owner makes it public (`release.md`), or the person runs `docker login ghcr.io` with a token that reads packages. |
| Download ends with "the registry has no ...:latest" | No release has published the runner image yet (the `runner-image` job of `release.yml`), or the build named another owner. Set `FORERUNNER_RUNNER_IMAGE` to a published image meanwhile. |
| `cannot determine the gateway address of network ...; set FORERUNNER_EGRESS_ROUTE=sidecar` | The engine reported no IPv4 gateway for the internal network (IPv6-only or custom IPAM). Use the sidecar route. |
| `warn` line `egress proxy cannot bind the network gateway; listening on the fallback` | The host does not own the bridge (engine in a VM, rootless, or a remote daemon over a socket): the gateway route was chosen but cannot work reliably. Set `FORERUNNER_EGRESS_ROUTE=sidecar`. |
| Sidecar route: `unable to derive the IP value for host-gateway` | Docker older than 20.10 or no bridge with an address (seen in CI sandboxes). `--network none` tasks still work; the integration allowlist test skips this case. |
| Sidecar exits at once / `node: not found` | The task image has no `node`; set `FORERUNNER_EGRESS_IMAGE` to any image that has it (for example `node:22-bookworm-slim`). |
| Windows: allowlist tasks fail with connection refused or time out | Docker Desktop resolves `host.docker.internal` to the Windows host; the proxy must be allowed through Windows Firewall for node, or set `FORERUNNER_EGRESS_HOST` to the WSL vEthernet address. For Podman the default is `host.containers.internal`. |
| An allowlisted host answers `502`/`504` through the proxy | The decision was "allowed" (and audited); the host's resolver could not resolve the name, or the upstream did not connect or answer within 30 s. Fix DNS or the target; it is not an allowlist problem. |
| `sandbox path refused (symlink x leaves the worktree)` | A link inside the worktree points outside it. By design: the task works on files inside the worktree only; copy what it needs into the repository. |
| Rootless Podman: `permission denied` on files in the worktree or `relabel` errors | SELinux: set `FORERUNNER_SANDBOX_SELINUX=1`. User mapping is automatic in rootless mode; do not pass `--user`. The sidecar route is chosen automatically. |
| Files in the worktree owned by root after a task (rootful Docker) | The factory passes `--user uid:gid` on Linux; if you created the sandbox directly, pass `user`. |
| `Unable to find image 'forerunner-runner:local'` | Before U-079 a task failed with it; now the card says the image is not here. In a source checkout build it (see "Change the image") or set `FORERUNNER_RUNNER_IMAGE`. The warning `sandbox: image not configured` in the session log points here. |
| `timeout: not found` on every command | The image has no coreutils; pass `timeoutWrapper: false` (the host-side cap still applies but cannot kill the in-container process). |
| `worktree already exists, remove it first` | A previous session crashed. `WorktreeManager.list()` shows it; `remove(path, { force: true })` after saving anything needed. |
| A run's command says `Read-only file system` (or `git stash` exits 1 without a word) for `git add`, `commit`, `stash`, `checkout` or `config`, or for a write under `.git` | By design (U-114): the folder's `.git` is read-only in the container. A run edits the work tree only; Forerunner commits the work. A project's install script that runs `git config` itself (some hook installers) fails the same way: husky 9 prints the error and the install still succeeds. |
| `The task's folder ... has a .git file (or link) instead of git's own folder, so Forerunner did not start its sandbox` | The folder's `.git` is not a folder (a linked worktree's `gitdir:` file, a symlink, a junction), which no Forerunner flow makes. Move the folder aside and start the task again; Forerunner makes it afresh. |
| `not a worktree (no sidecar and no .git file)` | `remove()` only removes what `create()` made. Delete a stray directory under the worktree root by hand. |
| Containers or networks named `forerunner-*` left behind | A crash before `destroy`. `docker ps -a --filter label=forerunner.sandbox=1` and `docker network ls --filter label=forerunner.sandbox=1` list them; `rm -f` / `network rm` them. |

## Known issues

- Node 22's global `fetch` ignores proxy variables, so node scripts inside an allowlist
  sandbox get no network at all unless they use an explicit `EnvHttpProxyAgent` or talk to
  the proxy directly. That is the intended failure mode, but tasks that script `fetch` need to
  know it.
- The internal network forwards no DNS; names are resolved by the proxy on the host, so the
  host's resolver decides what an allowlisted name means.
- On the gateway route, when the host cannot bind the gateway address the proxy falls back to
  `0.0.0.0` and only warns; whether the container can then reach it depends on the engine's
  routing. Prefer the sidecar route on such hosts.
- On macOS and Windows `writeFileInFolder` (the sandbox's writer, `write_file`) checks each name
  on the way and then opens by path: a link a run's command creates or swaps between that walk
  and the open is not caught, so the write can land where the link points, `.git` included. On
  Linux the walk opens each folder without following a link and checks the opened file, so it
  cannot (U-114). Claude Code's own Write, Edit, MultiEdit and NotebookEdit (a subscription
  run) write by path on this computer after the hooks allowed the path, so the same swap reaches
  them on every computer; Forerunner does not do that write.
- The sidecar route runs `node` from the task image; an image without it needs
  `FORERUNNER_EGRESS_IMAGE`. The relay is a plain TCP forwarder; the proxy (with the token and
  the source filter) is still the only place that decides.
- The process sandbox is a stand-in: no filesystem isolation, no socket filtering, no cgroup
  limits (cpus/memoryMb/pidsLimit are ignored and documented as container-only).
- In the process stand-in the egress rule holds for a well-behaved client only: the proxy is
  set through the environment and `HOME` is kept, so a command that turns git's proxy off
  (`git -c remote.origin.proxy= push origin HEAD:main`, tried for U-108) reached the git host
  and pushed main with the person's own git sign-in (their credential helper). A plain
  `git push` is refused ("forerunner egress: host not allowed") and audited
  (`security-push-to-main.test.ts`). The container is the guard against a command that sets
  out to get around the proxy; tier 2 and above never use the stand-in.
- In the container a task folder's `.git` is read-only since U-114 (above): a run's command can no
  longer write the folder's git config, hooks, refs or Local only marker there, as tried on Linux;
  on Docker Desktop for macOS and Windows, and Podman machine on Windows, a path in other capitals
  (`/work/.GIT/config`, on Windows
  `/work/GIT~1/config`) is not tried and may reach the folder's `.git` past the mount (above).
  What stays open:
  the process stand-in (tier 0 and 1 when Docker is not ready) runs commands on this computer in
  the folder itself, its `.git` writable, and so does a run on a subscription (the SDK driver)
  while `sdk.hostCommands` is on (`cc:Bash` on this computer); a `.git/config` a run wrote before
  the upgrade stays as it is, and Forerunner's git reads it; `.gitattributes` and `.lfsconfig` are
  work-tree files, the run's to write, and Forerunner's git on this computer reads them. Where a
  run can still write the folder's git config and hooks with a local command no network rule sees,
  Forerunner's own git then works in that folder on this computer (the commit, rebase and push of
  the run's work with the token, the review's diff, the folder watch). Since U-108 `GitOps` names
  its push's destination, refuses a push to the declared default branch, runs no hook and no
  `core.fsmonitor` (`capabilities.md`, `GitOps`), and uploads a task's Git LFS files itself from a
  repository of its own, where git-lfs reads none of the folder's config files, so no LFS setting
  in the folder chooses where the token goes or runs a command
  (`git-lfs-push.integration.test.ts`); the push URL is the one setting it takes from the folder,
  and a push whose remote has any push URL with a control character is refused, on every push
  (round 3: a line break in it made the upload run a transfer agent the run named, with the token;
  round 4: every push URL, not the first only). A fetch or push that carries the token talks to
  remotes over http(s) only (`GIT_ALLOW_PROTOCOL`) and runs no `core.alternateRefsCommand` (round
  3, `git-auth.integration.test.ts`); it carries the token only when the URL git really uses,
  after the person's own `insteadOf`, is http(s) on the token's server (round 4). A clone reads no
  folder's config and carries no such rule (round 5: with it, a clone the person's own `includeIf`
  file sent to ssh was refused). The review's diff (`GitDiffPort`) and the folder watch run their
  git with `core.fsmonitor=false` too (`folder-git-fsmonitor.test.ts`). Since U-114 all of
  Forerunner's git in the folder also runs with `diff.ignoreSubmodules=all`, `GitOps` adds with
  every repository inside the folder left out and fetches with `fetch.recurseSubmodules=false`
  (round 3: the fetch went on into the project's submodule when the work tree's `.gitmodules`
  asked), so a repository a run made there (`git init sub`, a filter or an ssh command in its own
  config) is never looked into here; its files stay in the folder and out of the
  pull request (ADR 0126 item 2). A rewritten Local only note in the folder's `.git` no longer
  chooses where the run's Local only files are copied back, and a `.git` the run replaced with a
  link or a `gitdir:` file is refused before Forerunner's next git command there (ADR 0126 item
  3). Before, a
  `remote.origin.push` refspec sent the pull request step's push to main, a planted `pre-push`
  hook ran here with the token's header in its environment (`security-push-to-main.test.ts`), a
  command a promisor remote names (upload-pack, ssh, `core.gitProxy`, a remote helper) and an
  alternate refs command ran during Forerunner's push and fetch with it too, and a
  `core.fsmonitor` command ran at the review's `git diff`. The rest of that config still applies
  here: a command the run names runs on this computer (for example, tried for U-108: a
  `filter.<x>.clean` on `git add`, a `diff.<x>.textconv` on the review's `git diff --no-ext-diff`,
  a promisor remote's upload-pack on a `rev-list` of a folder made into a partial clone,
  `core.alternateRefsCommand` on a fetch without the token), a proxy or TLS setting applies to
  Forerunner's push with the token, and a `pushurl` on another server receives the task's branch
  and its history from Forerunner's push, and its Git LFS files when it is the first push URL,
  without the token. In the container U-114 closes it with the read-only `.git`; for the stand-in
  and the cases above it is open in `docs/status/BLOCKERS.md` ("A run writes its folder's git
  config, ..."), with the stand-in's proxy bullet above.
- `killTree` on Linux falls back to the direct pid for non-detached children (see
  platform-notes); the container path kills through `docker rm -f` and the in-container
  `timeout`, so this only concerns the process sandbox.
- Podman on Windows is covered by the same argv path but has not been run in CI (no Windows
  CI engine); the selection logic and argv snapshots are.
- ADR 0007 is amended by ADR 0101 (U-079), which also notes the built interface
  (`run/writeFile/readFile/exists`) and the two egress routes.
- The download's progress counts layers, not bytes: docker prints no byte counts without a
  TTY. The card shows "n of m parts" and the size the registry listed.
- A restart forgets that the registry has no image for this version: the first download after
  it asks for the version tag again (one manifest lookup) before `latest`.
- Only a real Windows PC with Docker Desktop proves the switch to Linux containers, the WSL 2
  download and the bind mount of a Windows path; CI runs the states and the waiting with the
  stand-in engine.

## Requirements covered

- S.7 (Sandboxing: Docker with only the worktree mounted and a network allowlist): container
  adapter with the worktree as the only mount and symlink-aware host-side file helpers,
  `--network none`, allowlist enforced by the internal network with the egress proxy as the
  only exit and an audit of every decision; `packages/runtime/test/sandbox-contain.test.ts`,
  `sandbox-container.test.ts`, `sandbox-egress.test.ts`, `sandbox-factory.test.ts`,
  `sandbox.integration.test.ts`.
- Architecture item 9 and the platform table "Sandboxes" row (Docker Desktop on WSL2 or Podman
  on Windows; Docker or Podman rootless on Linux): `detect.ts`, `factory.ts`, the per-OS table.
- M.2, "tests in Docker" clause: `Sandbox.run` is what the PR task executor uses to run a
  project's tests in the runner image; the rest of M.2 (PR flow, critic tier, approval) lives
  in capabilities and critic.
- ADR 0007 consequences: the process sandbox warning in the session log and the tier 2+ rule
  (`sandbox-process.test.ts`, `sandbox-factory.test.ts`).
- U-079 / ADR 0101: readiness states, waiting instead of failing, the build-named image and its
  download (`sandbox-readiness.test.ts`, `sandbox-waiting.test.ts`, `sandbox-ci-docker.test.ts`,
  `apps/ui/test/settings-sandbox.test.tsx`, `apps/ui/test/real-daemon-core.test.ts`).
