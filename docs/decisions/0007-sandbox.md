# 0007 — Sandboxes: Docker or Podman through one adapter, process sandbox as the stand-in

Date: 2026-10-20
Status: accepted; amended 2026-10-31 by ADR 0101 (U-079); amended 2026-12-14 (U-108, the mounted folder's `.git`)

> **Amendment (ADR 0101).** Tasks at risk tier 2 and above no longer use the process stand-in:
> the project setting `allowProcessSandbox` is gone, and while the container sandbox is not
> ready (no Docker, Docker not running, Docker Desktop on Windows containers, or the runner
> image not on the computer) they wait instead of failing. A container is used only when the
> sandbox is ready; Docker on Windows containers never counts. The image is the one the
> desktop build names (`ghcr.io/<owner>/forerunner-runner:<version>`, else `:latest`), pulled
> by the app with progress; `forerunner-runner:local` stays the source checkout's default.
> The built interface is `run/writeFile/readFile/exists`, and the allowlist reaches the egress
> proxy by the network gateway or a relay sidecar (`docs/maintainers/sandbox.md`).

## Context

Spec: code runs in Docker with only the task's worktree mounted and a network allowlist;
Windows uses Docker Desktop on WSL2 or Podman, Linux Docker or Podman rootless. The build
container has a Docker daemon only when started by hand; CI runners on Windows have no Linux
container engine for `docker run` of our image; developers may have Podman.

## Decision

`packages/runtime/src/sandbox/` defines `Sandbox { run(argv, opts), writeFile, readFile, exists, destroy }`
(as built; the first draft named `exec`, `copyIn` and `copyOut`, which collapsed into `run` and the two file calls)
with three adapters chosen by `detectSandboxEngine()`:

1. `ContainerSandbox`: `docker` or `podman` CLI (argv arrays, no shell). Image is the runner
   image from `services/cloud-runner/Dockerfile`. Mounts only the worktree, `--network none`
   by default, or a per-task allowlist enforced by the kernel: the task container joins a
   per-sandbox `--internal` network whose only way out is an egress proxy sidecar
   (`forerunner-egress`) that allows the token's `allowedDomains` and nothing else. CPU and memory limits
   from the task.
2. `ProcessSandbox`: a child process with a scrubbed environment, `cwd` pinned to the worktree,
   path checks by the enforcement hooks, no secrets in env, wall-clock and output caps. Used
   when no container engine is reachable. It is weaker and says so: the session log records
   `sandbox: process (no container engine)`, and tasks at risk tier 2+ refuse to run code in it
   unless the project setting `allowProcessSandbox` is on.
3. `FakeSandbox`: in-memory, for unit tests.

Integration tests run the container adapter when an engine is reachable and skip visibly
otherwise; CI on Linux runs it with the Docker service.

## Consequences

- The same image serves the cloud runner and the sandbox, as the spec asks.
- Windows CI exercises the process sandbox and the adapter selection logic; container
  behaviour is covered on Linux CI.

## Alternatives considered

- gVisor or Firecracker: stronger isolation, not available on Windows developer machines.
- WSL2-only on Windows: covered by Docker Desktop, no separate code path.

## Amendment 2026-12-14 (U-108): the mounted folder's `.git` and Forerunner's own git

"Mounts only the worktree" stands, and the worktree is a clone with its `.git` inside, so a
run's command writes the folder's git config and hooks with a local command that no network
rule sees, in the container as in the stand-in. Forerunner's own git then works in that folder
on this computer: it commits, rebases and pushes the run's work with the person's token, and
the review reads its diff. The review of W8j-skchk-pushtoken found two ways that let a run reach
main through Forerunner's push: a `remote.origin.push` refspec mapped the pull request step's
first, unforced push of a new task (`git push -u origin <branch>`) to main, and a `pre-push`
hook planted in `.git/hooks` ran here during that push with the token's header in its
environment (it could push main itself).

1. **`GitOps.push` names its destination** (`refs/heads/<branch>:refs/heads/<branch>`), so no
   refspec in the folder's config sends a branch anywhere else, and with `defaultBranch`
   declared a push to it is refused forced or not ("pushing main needs a human"). Only a first
   commit to an empty repository and a new repository push their default branch, and they
   declare none.
2. **Forerunner's git runs no hook and no file-system monitor**: every `GitOps` command carries
   `-c core.hooksPath=<the running program's own file>` (a file has nothing under it, and
   nothing is made on disk) and `-c core.fsmonitor=false`. This also leaves out a hook in the
   person's own git config for Forerunner's commands.

Known limit, not changed here: the rest of the folder's git config still applies when
Forerunner's git, the review's diff and the folder watch read the folder on this computer: a
filter or diff driver the run names runs here (a `filter.<x>.clean` on `git add`, a
`diff.<x>.textconv` on the review's `git diff`), and a proxy or TLS setting applies to
Forerunner's push with the token. Closing it means keeping a run's git data out of the mount,
as a helper's copy is (ADR 0125); it needs its own entry.

Tests: `packages/runtime/test/security-push-to-main.test.ts` ("U-108: what a coder's run writes
into its folder's git never steers Forerunner's own push to main": the whole task through the
daemon's executor, the coder's run plants the refspec and the hook, the pull request step
pushes the task's branch only, main stays and the hook never runs) and
`packages/capabilities/test/git.test.ts` (hooks, a monitor and the refspec on a real clone; an
unforced push of the default branch refused). Each failed before the change, and each guard's
removal fails one of them.

Alternatives considered for this amendment:

- **Hooks in an empty folder made for them** (as a helper's copy does inside its own git data).
  Rejected for `GitOps`: it has no folder of its own; one made in the temporary folder is left
  there after a crash, and a fixed name there could be made first by another account. The
  program's own file needs neither.
- **Keep the run's `.git` out of the mount now.** Right, but it changes how every run, rebase,
  review and resume finds its git data; too large for this round.
