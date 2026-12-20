# 0007 — Sandboxes: Docker or Podman through one adapter, process sandbox as the stand-in

Date: 2026-10-20
Status: accepted; amended 2026-10-31 by ADR 0101 (U-079); amended 2026-12-14 (U-108, the mounted folder's `.git`); amended 2026-12-15 by ADR 0126 (U-114, the folder's `.git` read-only in the container)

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
   nothing is made on disk) and `-c core.fsmonitor=false`. This leaves out every hook on
   Forerunner's commits and pushes, not only one a run planted: the repository's own commit
   hooks (husky, lint-staged, a `pre-commit` hook), one in the person's own git config, and
   Git LFS's hooks. The review's diff (`GitDiffPort`) and the folder watch run their git with
   `core.fsmonitor=false` as well (round 2; before, a monitor command the run named ran at the
   review's `git diff`).
3. **Forerunner uploads a task's Git LFS files itself** (round 2, after the recheck of 6f76f881:
   with hooks off, git-lfs's `pre-push` hook no longer uploaded them, GitHub took a push whose
   pointers named files it did not have, and merging it put those pointers on main).
   `GitOps.push` lists the LFS pointers the branch's new commits carry, copies each file's
   content out of the folder's LFS storage (a regular file only, size and sha256 checked against
   the pointer) into a repository of its own in the temporary folder, and runs `git lfs push
   --object-id` there, with the push URL as the remote and, for an http(s) push URL, the LFS
   address pinned to the push URL's, and the token's header on one key at that address only
   (`lfsTokenEnv`; git-lfs picks one of an address's two spellings at random and reads an empty
   value as no header, so the layout git gets sent no token on about one upload in three).
   Git-lfs there reads none of the folder's config files, its `.lfsconfig` or its hooks, so no
   LFS setting a run writes there chooses where the token goes or runs a command. The person's own
   `http.<url>.extraheader` at or below the repository's Git LFS address (`<repo>/info/lfs`) can
   still reach git-lfs on the upload, beside or instead of the token, and the upload can then fail
   (open in `docs/status/BLOCKERS.md`, "A header in the person's own git config"). That clean
   repository, with the push URL check of item 4, is the guard: the `-c lfs.url` and
   `-c lfs.pushurl` pins only repeat the address git-lfs derives from the push URL in a
   repository with no other LFS setting, and removing them fails no test. When the
   commits hold pointers it cannot upload (git-lfs not installed, a file's content not on this
   computer or not matching its pointer, the branch's `.lfsconfig` naming another LFS server,
   the upload failing), nothing is pushed and the task says why and what to do (`lfsPushWords`
   in `push-words.ts`). Without a Git LFS filter in the person's git config (git-lfs not
   installed, or `git lfs install` never run), Forerunner's `git add` stores a file whole, so
   the commits hold no pointer and the file is pushed as an ordinary file, as before.
4. **No setting from the folder but the push URL reaches git-lfs, and never one with a control
   character; no command a remote of the folder's names, and no alternate refs command, gets
   the token** (round 3, 2026-12-15, the review of 19344537; round 4, the recheck of 4bdda6f3;
   round 5, the reviews of 62024041).
   The push URL is the one setting the upload takes from the folder (`remote.<name>.url`), and
   git-lfs reads its settings from `git config -l` one line at a time: a push URL with line
   breaks became more settings there, and a transfer agent the run named ran with the token's
   header in its environment. `GitOps.push` refuses a push URL holding any control character
   before anything is uploaded or pushed, in its own words: every push URL git would push to,
   on every push, with or without the token or Git LFS files (round 4; round 3 read only the
   first, and only for a push with the token or LFS files), and the removal of a cancelled
   task's branch refuses the same. And
   commands the folder's config names ran during Forerunner's push and fetch, which carry the
   token in git's environment (there before U-108): a promisor remote's upload-pack on the
   push's lazy fetch (or its ssh command, an ext:: command the folder allows, a git:// remote's
   `core.gitProxy`, a remote helper `remote.<name>.vcs` names by a path in the folder), and
   `core.alternateRefsCommand` on a fetch. A fetch or push that carries the token now runs with
   `GIT_ALLOW_PROTOCOL=http:https`, which overrides every `protocol.*.allow` the folder sets,
   and `core.alternateRefsCommand` empty. Setting `protocol.<name>.allow` to never for file, ssh
   and ext only, tried first, left git:// and remote helpers open. A command carries the token,
   and so this rule, only when the URL git really uses is http(s) under the token's origin:
   fetch and push read it with `git remote get-url` (`--push`) in the folder, which applies
   `insteadOf` and every include there. Over ssh, a local path or another host they carry
   neither the token nor the rule, and the person's own sign-in does the work, as before U-108.
   A clone carries the token's header by the URL `git ls-remote --get-url` gives (round 4),
   asked in an empty folder of Forerunner's own that `GIT_DIR` names, so no repository's config
   takes part and the person's global and system `insteadOf` apply, and it carries no
   http(s)-only rule at all (round 5): it makes a new repository and reads no folder's config,
   so the rule's reason does not reach it. Round 3 chose the clone's token by the URL it was
   given and gave every clone the rule, so a person whose own git sends GitHub's https
   addresses to ssh (`url."git@github.com:".insteadOf "https://github.com/"`) got "transport
   'ssh' not allowed" on every clone with the token: a task's, the intake's, the data import's,
   the docs loop's and a skill source's. Round 4 still gave the clone the rule, and an
   `insteadOf` in a file the person's global config includes only for some repositories
   (`includeIf "hasconfig:remote.*.url:..."`, `includeIf "gitdir:..."`) applies only once git
   has made the new repository, after `ls-remote` read the https URL, so those clones still
   failed. In that case the header for the https URL stays in git's environment, where the
   commands it runs from the person's own config (their ssh command) see it; git sends it over
   no other transport and to no other address, as before U-108.

Known limit, not changed here: the rest of the folder's git config still applies when
Forerunner's git, the review's diff and the folder watch read the folder on this computer: a
command the run names runs here (for example a `filter.<x>.clean` on `git add`, a
`diff.<x>.textconv` on the review's `git diff`, a promisor remote's upload-pack or
`core.alternateRefsCommand` on a git command that does not carry the token, such as the LFS
check's `rev-list` in a folder made into a partial clone), and a proxy or TLS setting applies to
Forerunner's push with the token, in the container too. A push URL the run sets on another host
(`remote.origin.pushurl`, no control character in it) is where Forerunner's push, on this
computer with its network, sends the task's branch and the history it carries (and its Git LFS
files, when that address is the first push URL), without the token: a private repository can
leave through it even when the run's sandbox had no network. In the process stand-in a command
that turns git's proxy off pushes main with the person's own git sign-in (`sandbox.md`). Closing it
means keeping a run's git data out of the mount, as a helper's copy is (ADR 0125); both are open
in `docs/status/BLOCKERS.md` ("A run writes its folder's git config, ...").

> For a run's commands in the container this limit is closed by the amendment of 2026-12-15
> (U-114, below): the folder's `.git` is mounted read-only there (tried on Linux; on Docker
> Desktop for macOS and Windows, and Podman machine on Windows, a path to it in other capitals is
> not tried yet). A file tool's write that a link a run's command swaps at that moment sends into
> `.git` can still write that config there: `write_file` and the sandbox's writer on macOS and
> Windows, and on a subscription Claude Code's own Write, Edit, MultiEdit and NotebookEdit on
> every computer (ADR 0126, What stays open).

Tests: `packages/runtime/test/security-push-to-main.test.ts` ("U-108: what a coder's run writes
into its folder's git never steers Forerunner's own push to main": the whole task through the
daemon's executor, the coder's run plants the refspec and the hook, the pull request step pushes
the task's branch only, main stays and the hook never runs) and
`packages/capabilities/test/git.test.ts` (hooks, a monitor and the refspec on a real clone; an
unforced push of the default branch refused). Each failed before the change, and each guard's
removal fails one of them. Round 2: `packages/capabilities/test/pr-executor.test.ts` ("U-108
round 2: a task that changes files kept in Git LFS": the pull request step against a repository
that keeps `*.bin` in LFS, a local bare one where git-lfs's standalone file transfer stands in
for GitHub's LFS server; without git-lfs, no push, the task's words, and an `alias.lfs` the run
wrote never runs), `packages/capabilities/test/git-lfs-push.integration.test.ts` (a stand-in
GitHub over HTTP with an LFS batch API and a separate storage server; twelve hostile settings in
the folder's config, each showing no folder command runs and the token reaches only the push
URL's host; with git-lfs run in the folder 8 of the 12 fail), `git.test.ts` (content missing,
not matching, behind a link; `.lfsconfig` elsewhere; the token on one key at the LFS address)
and `packages/runtime/test/folder-git-fsmonitor.test.ts` (the review's diff and the folder
watch). Round 3: `git-lfs-push.integration.test.ts` (a push URL with line breaks, set directly
or made by `url.<x>.pushInsteadOf`: nothing reaches a server and nothing runs),
`pr-executor.test.ts` (the run plants it during the pull request step: no command runs, no
push, the task's words), `git.test.ts` (other control characters) and
`packages/capabilities/test/git-auth.integration.test.ts` (over HTTP with the token, a planted
promisor remote over a local path, ssh, ext::, git:// with `core.gitProxy` and a remote helper
named by a path, and `core.alternateRefsCommand`: none runs; without `GIT_ALLOW_PROTOCOL` the
five promisor cases fail, without the empty `core.alternateRefsCommand` the last). Each failed
at 19344537; `git.test.ts` pins both settings on every platform. Round 4:
`git-auth.integration.test.ts` (the person's own `insteadOf` sends the token's URL to ssh, a
stand-in ssh command: the clone with the token clones over it, nothing reaches the token's
server and the ssh command sees no token; and a repository at Forerunner's working folder whose
config sends that URL elsewhere does not change where the token goes), `git.test.ts` (the same
with a local path for the other transport, on every platform; every push URL checked on every
push, with no token and no LFS file, and on a branch's removal). The first two failed at
4bdda6f3 with "transport ... not allowed"; the push URL case failed with git's own error, a
single bad push URL with nothing pushed and a second one after git had pushed to the good first
URL; the working-folder case fails when the URL is read at the process's working folder.
Round 5: `git-auth.integration.test.ts` (the ssh `insteadOf` in a file an
`includeIf "hasconfig:remote.*.url:..."` or `includeIf "gitdir:..."` pulls in: the clone with the
token goes over the stand-in ssh, its later fetch too, nothing reaches the token's server; and a
repository around the temporary folder whose config sends the URL elsewhere does not change
where the token goes), `git.test.ts` (the same two includes with a local path, on every
platform; a fetch or push with the token gets the rule and a clone gets none; a push URL that a
`pushInsteadOf` base makes with a tab inside or a carriage return at its end is refused; a
clone with the token still works when the temporary folder cannot be written). The include
cases failed at 62024041 with "transport 'ssh' not allowed" ("'file'" for the local path), the
carriage return with git's own error, the temporary folder with Node's "ENOENT ... mkdtemp".
The temporary-folder repository case fails only without both `GIT_DIR` and
`GIT_CEILING_DIRECTORIES` (each alone keeps that repository out), and the tab case when the
check of `remote get-url --push --all`'s lines is removed.

Alternatives considered for this amendment:

- **Hooks in an empty folder made for them** (as a helper's copy does inside its own git data).
  Rejected for `GitOps`: it has no folder of its own; one made in the temporary folder is left
  there after a crash, and a fixed name there could be made first by another account. The
  program's own file needs neither.
- **Keep the run's `.git` out of the mount now.** Right, but it changes how every run, rebase,
  review and resume finds its git data; too large for this round.
- **Read the clone's URL in the new repository itself** (round 5: `git init` at the destination,
  set `remote.origin.url`, ask `git remote get-url origin` so `includeIf` applies, remove it), or
  clone once more without the token when git refuses the transport. Rejected: both keep a rule
  on a command that reads no folder's config, the first must undo a folder it made (and the
  parents `git init` makes), and the second runs a clone that fails first.

## Amendment 2026-12-15 (U-114, ADR 0126): the task folder's `.git` is read-only in the container

The known limit of the amendment above came from "mounts only the worktree": the worktree's
`.git` was mounted with it, writable, so a run's command wrote the folder's git config, hooks and
Forerunner's Local only note there. Since U-114 the container binds the folder's `.git` a second
time over `/work/.git`, read-only, and does not start on a folder whose `.git` is a file or a link
(ADR 0126 item 4; `docs/maintainers/sandbox.md`, "The folder's git, read-only"). With Docker or
Podman on Linux a run's command therefore writes none of the settings that limit lists (a filter
or diff driver, a monitor, a promisor remote, `core.alternateRefsCommand`, a proxy or TLS setting,
a `pushurl` on another server), nor a hook, a ref or the Local only note: the limit is closed
there for the run's commands (a file tool's write a command redirects with a swapped link is ADR
0126 item 1's, and Claude Code's own Write on a subscription still lands there). The second mount
covers `/work/.git` as written; on Docker Desktop for macOS and Windows, and Podman machine on
Windows, whose shared folders read names in any capitals, `/work/.GIT/config` may reach the same
folder, which is not tried yet (ADR 0126, What stays open).
"Mounts only the worktree" now reads "mounts only the worktree, its `.git` read-only".

Items 1 to 4 of the amendment above stay as they are. They still guard where a run can write the
folder's git: the process stand-in (tier 0 and 1 while the container sandbox is not ready, whose
proxy-off push stays open too), Claude Code's Bash with host commands on, and a `.git/config` a run
wrote before U-114. ADR 0126 items 1 to 3 add the host-side guards for those (a run's file tools
are refused a path in a git folder, by path everywhere, and against a link a command swaps while
they write only Forerunner's own two writers on Linux, not on macOS and Windows and not Claude
Code's own file tools; Forerunner's git never looks into a repository the run made; what
Forerunner keeps in `.git` steers no write outside the folder); `docs/status/BLOCKERS.md` keeps the
rest open.

Of the alternatives above, "Keep the run's `.git` out of the mount now" was weighed again in ADR
0126 and not taken: the read-only bind gives the container the same guard with no change to how
Forerunner's git, the review and Git LFS find the folder's git data, and moving the data out would
not close the process stand-in either.

Tests: `packages/runtime/test/sandbox-container.test.ts` ("U-114": the second mount's argv on
docker and podman, in the host's own path form, none without a `.git`, a `.git` file or link
refused before any engine call), `packages/runtime/test/sandbox.integration.test.ts` ("U-114: the
task folder's git is read-only in the container", on a real engine), and
`packages/runtime/test/sandbox-git-run.integration.test.ts` (a task through the composed daemon in a
real container, red at 91871cf8).
