# 0126 — A run's git folder is read-only in its sandbox and to its file tools; Forerunner's own git there stays inert

Date: 2026-12-15
Status: accepted

Deciders: the session lead (the sandbox round of 2026-12-15, U-114). Amends ADR 0007 (its
amendment of 2026-12-14, U-108, left open what a run writes into the mounted folder's git
config; ADR 0007's amendment of 2026-12-15 points here). Notes ADR 0113 (Local only) and ADR
0125 (a helper's copy holds no git data).

## Context

A task's folder is a clone with its `.git` inside, and the run works in it. Forerunner's own
git then works in the same folder on this computer, outside every sandbox: it commits the run's
work right after the run (`commitAll` in the pull request step), the review reads its diff, the
folder watch lists it, and the pull request step rebases and pushes it. Git reads the folder's
`.git` at each of those commands, so what a run writes there runs or writes as the person:

- a `filter.<x>.clean`, a `diff.<x>.textconv` or a `core.fsmonitor` in `.git/config` runs a
  command at Forerunner's next `git add`, `git diff` or `git status`;
- a hook in `.git/hooks` (U-108 turned hooks off for Forerunner's git, not for every reader);
- the Local only marker (`.git/forerunner-local-only.json`) names the folder Forerunner copies
  the run's Local only files back into, at the run's end and at every start;
- a `.git` file (`gitdir: <path>`) or a link at `.git` or `.git/info` sends Forerunner's
  exclude lines to another folder.

A run writes them two ways. Its commands run in its container (ADR 0007), which mounted the
whole folder at `/work`, its `.git` writable, so `git config filter.x.clean "..."`, an append to
`.git/config`, a hook or a rewritten note there were written on this computer's disk: ADR 0007's
amendment of 2026-12-14 (U-108) named this as its known limit. And its file tools write the
folder on this computer, with no command at all: before this ADR the built-in `write_file` and
Claude Code's `Write`, `Edit` and `NotebookEdit` wrote `.git/config` like any other file of the
folder, and the review's try wrote its sample input through a link a run left at
`.forerunner-try`. A repository the run makes inside the folder (`git init sub`, its own
`.git/config`) is read by Forerunner's git too, once the folder tracks it: `git status`,
`git diff HEAD` and `git add` run `git status` inside it, and so its filter.

## Decision

Four parts. Item 4 is the guard wherever a run has a container (Docker or Podman); items 1 to 3
hold on every tier and driver, and are what is left where a run has none (each with the limits
What stays open names).

1. **A run's file tools are refused a path in a git folder** (`inGitFolder`, `packages/platform/src/tree-paths.ts`),
   by path everywhere; against a link swapped while they write, only Forerunner's own two
   writers on Linux hold (below, and What stays open).
   A path is in a git folder when a name on the way is git's own folder as git reads names on
   every computer: ".git" in any capitals, followed by any dots and spaces, or Windows' short
   name "git~1", either one also followed by an NTFS stream name after a colon
   (`.git::$INDEX_ALLOCATION`, `.git:$I30:$INDEX_ALLOCATION`, which NTFS opens as the folder
   itself) (`isGitFolderName`; git refuses all of them in `git add` on Linux and macOS too,
   `core.protectNTFS`), each also with the code points an HFS+ disk ignores in a name left out
   first (`.g\u200cit`, `\ufeff.git`: git's `is_hfs_dotgit`, which macOS's git refuses; since
   the fixup's round 2), and with Windows' rules any short name "git~N"; as written with ".."
   resolved, and once the links on the way are followed, a dangling one by its text. One check,
   asked by every host-side writer a run steers:
   - the hooks (`beforeToolCall`), for every tool that is not a read: `write_file` on the loop
     driver; Claude Code's `Write`, `Edit`, `MultiEdit` and `NotebookEdit`; an extension's tool
     with a path field;
   - `write_file` itself, as its second check;
   - the sandbox's own writer (`writeWorktreeFile`: the review's try samples and server
     driver), and the fake sandbox's `writeFile` the same.

   A check by path holds only until the write: a run's command keeps running in its container
   between tool calls, and one that swaps a link on the way (`sub`, to `real` and to `.git` in
   turn) sent `write_file sub/config` into `.git/config` (3 of 3 in the review's probe; red at
   984fc809: `security-hooks.test.ts`, "a link swapped on the way while a file tool writes", and
   `sandbox.integration.test.ts`, "while a command in the container keeps swapping a link to
   .git"). So `write_file` and the sandbox's writer write through `writeFileInFolder`
   (`tree-paths.ts`): on Linux it opens the folder and each folder on the way without following a
   link (`O_NOFOLLOW`, each name opened through the folder before it, `/proc/self/fd`), reads a
   link it meets and walks its text again (refusing one that leaves the folder or names a git
   folder), opens the file itself the same way, and before writing reads the real path of the
   file it opened and checks it again, so on Linux a link swapped at any moment gets these two
   writers the work's folder or a refusal, never `.git`. A swap of one link for another does not
   tell that apart from a walk by path (the walk reads each link itself either way); a real
   folder exchanged with a link to `.git` in one step (`renameat2` with `RENAME_EXCHANGE`) does:
   it sends a walk by path into `.git/config` within a few writes, and the cases
   `security-hooks.test.ts`, "a real folder exchanged with a link to .git while a file tool
   writes", and `sandbox.integration.test.ts`, "while a command in the container keeps
   exchanging a real folder with a link to .git", fail when the walk opens by path (`anchored`
   false; red in the fixup's round 2) and pass with Linux's walk. On macOS and Windows it walks
   and checks each name the same way but opens by path, so a link swapped between that walk and
   the open is not caught there; nor are Claude Code's own Write, Edit, MultiEdit and
   NotebookEdit on any computer, which write by path after the hooks allowed the path (What
   stays open). The two writers write only a plain file, opened without waiting: a named pipe a
   run leaves at the path (`mkfifo .forerunner-try/serve.cjs`, the try's fixed driver path) is
   refused at once, where the open used to wait for a reader with the daemon's whole event loop
   (`try-run.test.ts` and `security-hooks.test.ts`, "named pipe").
   The model is told plainly and can go on: "A git folder (.git) is read-only for a run:
   nothing was written to `.git/config`. Write the work's own files instead; git status, git
   diff and git log still read it." (`gitFolderRefusal`). The person's line in the session log
   and the drawer says "was not allowed to write .git/config (git's own files are read-only for
   a task)", and the handover report "Writing .git/config was not allowed: git's own files are
   read-only for a task." (`isGitFolderRefusal`); before, both said "outside the project's
   folder", which is untrue for a path inside it. Reading the git folder stays
   allowed, and so do names that only start with `.git` (`.gitignore`, `.github/`). The refusal
   is `path_not_allowed`, an audit row like every other.
2. **Forerunner's own git in the folder never looks into a repository inside it.** A run can
   make one (`git init sub`) whose own `.git/config` names a filter, a textconv or a monitor;
   `sub/.git` is a git folder, so item 1 refuses the file tools there, but a command writes it.
   While the folder does not track it, git lists it as "sub/" and walks into it nowhere; once the
   folder tracks it as a gitlink (the run's own `git add sub`, or Forerunner's `git add -A`,
   which recorded it), `git status`, `git diff HEAD` and `git add` ran `git status` inside it on
   this computer, and so its filter (red at 91871cf8: three runs of the filter in two commits of
   the run's work, one at the review's diff). Now:
   - every `GitOps` command runs with `-c diff.ignoreSubmodules=all`, next to
     `core.fsmonitor=false`, so `status` and `diff` do not look into one;
   - `git add` does not read that setting, so `commitAll`, `stageAll` and `commitAllExcept` add
     with each repository inside the folder left out (`addAll`:
     `git add -A -- . ':(exclude,literal)<path>'`). The paths come from `nestedRepositories`: the
     index's gitlinks, and each untracked folder `git ls-files --others` lists as "path/" because
     it holds a repository; read from the index and the names, never by looking in. A gitlink
     the index already tracks and whose folder still has a `.git` then gets the pointer the run
     left (`git update-index -- <path>`, which reads that repository's HEAD and nothing in its
     work tree, so no filter or monitor there runs); one the run removed is not left out and
     `git add -A` records its removal;
   - `commitAll` commits when the index differs from HEAD
     (`git diff --cached --quiet --ignore-submodules=dirty`, which compares with HEAD and reads no
     work tree): a folder whose only change is inside such a repository has nothing to commit,
     and a gitlink the run staged itself is committed, as before;
   - `status()` lists each untracked file (`-uall`) and leaves such a repository out;
   - the review's diff (`GitDiffPort`) runs with the same setting. `all`, not `dirty`: with
     `dirty`, a `diff.submodule=diff` in the folder's config made the review's diff of the
     branch's commits show the repository's own diff, through its textconv;
   - the folder watch's `ls-files` and `check-ignore` carry it too. Neither looked into such a
     repository before (its test was green at 91871cf8); the setting is there for a later
     `status` or `diff` in the watch;
   - every `GitOps` command also runs with `-c fetch.recurseSubmodules=false` (round 3, the
     review of 2c39d9ea): `diff.ignoreSubmodules` does not reach a fetch, and
     `git fetch --prune origin` (at the start of a run in a folder Forerunner made before, and
     before the push) went on into the project's own submodule when the work tree's
     `.gitmodules`, which the run writes, said `fetchRecurseSubmodules = true`. In that
     submodule's folder the run can make a repository of its own (`/work/vendor/.git` is in the
     work tree, not under the read-only bind), and git ran the ssh command its config named, on
     this computer, wherever no token's `GIT_ALLOW_PROTOCOL` kept git off ssh: a repository with
     no token for its server, or a token for another server (`pr-executor.test.ts`, "the
     project's submodule folder a repository of its own": the ssh command ran twice at
     2c39d9ea). With a token for the repository's server, git still fetched into it over
     http(s), from this computer to an address the run chose, a path of its own in the request
     (a probe on git 2.43; none with the setting). Forerunner never checks out a submodule, so a
     fetch has nothing to bring into one.

   What becomes of the repository: it stays in the folder as the run left it, with its files and
   its commits, and none of it is in Forerunner's commit or the pull request: no gitlink for one
   the branch does not track, and none of its files. That is right for the work's pull request:
   a gitlink points to a commit only this computer has (the run's repository has no remote anyone
   else can read), so a pull request that carried one points at nothing for the reviewer, and
   the files inside are another repository's, which git keeps out of the outer commit too. A
   gitlink the branch already tracks (the project's own submodule, or one the run committed or
   staged itself) is committed as the run left it, as `git add -A` did before: the commit its
   HEAD names when the run checked out or made another one there, its removal when the run
   removed it (red at 984fc809: the pointer stayed at the old commit and the removal was
   dropped; `git.test.ts`, "the project's own submodule").
3. **What Forerunner keeps in the folder's `.git` steers no write outside the folder.** A command
   in the process stand-in, or Claude Code's Bash with host commands on, writes the folder's
   `.git` itself (item 1 refuses the file tools such a path, by path; in a container item 4
   makes it read-only), and a note written before this change is still there, so Forerunner treats its
   own files there as the run's words, not its own:
   - the Local only note (`.git/forerunner-local-only.json`) names the folder the run's Local
     only files go back into. `copyLocalOnlyBack` now takes the project's own Local only folder,
     as Forerunner finds it at that moment (`localOnlyFor`), and copies back only when the
     note's folder is that one. Another folder, a path to it through a link, or a project with no
     Local only folder now: nothing is written anywhere, the task folder's copy and the note are
     removed, and the task's result says "Local only was not copied back after this run:
     Forerunner's note in the task's git folder names another folder than this project's Local
     only, so nothing was written outside the task's folder and the run's changes to Local only
     files were not kept." (where the "kept beside" sentence of U-113 goes). At the start
     (`recoverLocalOnly`, which before did not know the project) the expected folder is the one
     of the task whose folder it is, looked up in the store; a refused copy there is removed with a
     log line;
   - the note is read only through a `.git` that is a folder of its own (`lstat`), and written
     through a new temporary file (a name a run left beside it is removed first), so a link at
     `.git` or at `forerunner-local-only.json.tmp` gets nothing written where it points;
   - the exclude lines (`excludeNeverPushed`, `excludeCommandCaches`) go only into a `.git` that
     is a folder of its own, and never through a link at `.git/info` or `.git/info/exclude`
     (`path_not_allowed`: "The .git in <folder> is not a folder of its own (a link, or a file
     naming another git folder); Forerunner writes nothing through it.");
   - the pull request step refuses a task folder or a workspace whose `.git` is a link or a
     `gitdir:` file before its first git command there (`refuseForeignGit`), and so does the
     session's commit in a project's folder at the session's end (its status file is still
     written), so git does not follow it either. The skills copy alone still follows a `.git` file (a person's own linked
     worktree keeps its exclude line where git reads it); a task folder is checked before its run.
4. **In its container, the run's git folder is read-only.** `ContainerSandbox.create` reads what
   the folder's `.git` is without following a link (`lstat`, `taskGitFolder` in
   `sandbox/container.ts`) and binds a folder a second time over `/work/.git`, `readonly`
   (`relabel=private` when the folder's mount has it), right after the folder's own mount. A
   folder with no `.git` (a helper's copy, an eval's folder) gets no second mount. A `.git` file
   or a link (a symlink, a Windows junction) does not start the sandbox: binding it would mount
   git data from somewhere else, so the run fails with `path_not_allowed` and words that say to
   move the folder aside and start the task again. Git reads the folder there (`git status`,
   `git diff` and `git log` work), and every write to it fails: `git config`, `git add`,
   `git commit`, `git checkout -- <file>` and any write under `.git` with "Read-only file
   system", `mv .git` and `rm -rf .git` too (a mount point), and `git stash` exits 1 with nothing
   stashed. The agent's brief says so before it tries (`GIT_READ_ONLY_BRIEF_LINE`: "Use git only
   to read: git add, commit, stash, checkout and config are not yours to run, and in
   Forerunner's container they fail ... To undo a change, write the file back."), and Forerunner
   commits the run's work on this computer as before. With Docker or Podman on Linux, then, no
   command of a run's writes a setting, hook, ref or note that Forerunner's own git reads after
   it, which closes there the known limit of ADR 0007's amendment of 2026-12-14 (a filter or diff
   driver, a monitor, a promisor remote, `core.alternateRefsCommand`, a proxy or TLS setting, a
   `pushurl` on another server) for what the run's commands write. A file tool's write that such
   a command redirects with a swapped link is item 1's: on a subscription Claude Code's own
   Write still lands there (What stays open). The second mount covers the path `/work/.git`
   only: where the folder's disk reads names in any capitals (Docker Desktop on macOS and
   Windows, Podman machine on Windows), `/work/.GIT/config`, and on Windows
   `/work/GIT~1/config`, may reach the same folder past it;
   that is not tried yet (What stays open). At 91871cf8 a run through the composed daemon in a real container planted
   five commands that ran on this computer at Forerunner's commit and the review's diff, and got
   the person's Local only files written into another folder of theirs; at the combined head none
   ran and nothing was written (`packages/runtime/test/sandbox-git-run.integration.test.ts`).

## Consequences

- A prompt-injected model can no longer plant a filter, a hook or a marker with a file tool, nor,
  in its container on Linux, with a command. Two ways stay open for a file tool, both needing a
  command that swaps a link while the tool writes: Forerunner's writers on macOS and Windows,
  and Claude Code's own file tools on a subscription (What stays open). A command the run runs outside a container is not a file
  tool: in the process stand-in (tier 0 and 1 while the container sandbox is not ready) and with
  `FORERUNNER_SDK_HOST_COMMANDS=1` a command still writes `.git` (What stays open, below).
- In the container a run cannot commit, stash or check out a file; its brief says so, and
  Forerunner commits its work. A hook installer that runs at `npm install` (husky 9) prints git's
  "could not lock config file .git/config: Read-only file system" and exits 0, so the install
  succeeds without hooks; a `prepare` script that runs `git config` itself fails the install, in
  the container only.
- A `.git/config` a run wrote before this change is still read; deleting old task folders
  clears it.
- `.gitattributes` and `.lfsconfig` are files of the work tree, which the run may write: they
  can name a filter driver the person's own git config defines (`lfs`) or an LFS server, but no
  command of the run's choosing.
- `treePathUnder` now refuses ".git.", ".git " and "git~1" with Linux's rules too; git refuses
  them there already, so no checkout holds one.
- A file the run writes inside a repository of its own making is not in the pull request, and
  nothing tells the person or the review so: the review's diff shows no gitlink either (the cost
  of `all`). Open in `docs/status/BLOCKERS.md` (U-114 row).
- A project's own submodule: Forerunner's commit records the pointer the run left there, read
  from the submodule's HEAD alone (`git update-index`), so files the run changed there without
  a commit of their own are not seen, as with `git add -A` before; that pointer can name a
  commit only this computer has.
- `status()` lists untracked files one by one, so its output can be long; it reads up to 512 MB,
  as `nestedRepositories` does.
- A run's changes to Local only files are lost when the note was refused: the copy is removed,
  not kept for the person to look at. Keeping it would leave a folder no later step reads; the
  task's result says what happened. At the start the refusal is in the log only (no task result
  is being written then). At the start a copy whose task is no longer in the store (the person
  deleted the task) has no project to check it against, so it is refused the same way: a
  deleted task's Local only changes that a crash left in its folder are lost, where before they
  were copied back.
- A task folder whose `.git` a run's command replaced with a link or a `gitdir:` file cannot be
  worked in again: its next run fails with `path_not_allowed` and the sentence above. Removing
  the task's folder under Forerunner's data folder clears it: the next run clones it again.
- The note's check is by path, as `localOnlyFor` returns it: if the person moves the project's
  copy between a run's start and its end (or a restart), the run's Local only changes are not
  copied back.

## Alternatives considered

How to keep a run's commands from writing the git data Forerunner's own git reads after them;
three ways were weighed:

- **A read-only bind of `.git` over the folder's mount (chosen, item 4).** One more `--mount` on
  the container Forerunner already starts. Git there keeps its read commands, the folder stays a
  repository the person can open, and nothing in `GitOps`, the pull request step, the review or
  Git LFS changes. It costs the run's own git writes and project scripts that write git config,
  which the brief names, and it holds only where there is a container.
- **Move the git data out of the folder, as ADR 0125 does for a helper's copy.** A helper's copy
  is a plain-file copy whose git data lives outside it, read by Forerunner's own patch step. For a
  task folder, every `GitOps` call and each `existsSync(".git")` in the pull request step would
  name an outside git folder (`--git-dir` and `--work-tree`, or a `gitdir:` file, which item 3
  now refuses as a run's); the conflict card that tells the person to commit in the folder would
  change; Git LFS's filters would need a new answer; and the run would lose `git status` and
  `git diff` in its folder unless that outside folder were mounted too, read-only, which is the
  bind again. It would not close the process stand-in either, whose commands run as the person
  and reach an outside folder as easily. Too large for this round, and no safer in the container.
- **Host-side refusals only (items 1 to 3 without item 4).** They close the file tools on every
  tier, but a command is not a file tool: the hooks do not read a command's words, and refusing a
  command by its text (`git config`, `> .git/config`, `sh -c ...`) is no guard. Without the bind,
  the run-level case's planted commands in its container still ran on this computer.

Other choices made here:

- **Keep the Local only note outside the folder** (beside Forerunner's own task records). The
  check against the project's folder closes the same route with no new place to clean up; the
  note's other fields (the files' hashes at the copy in) still come from the folder's `.git`,
  and a run that rewrites them only changes which of its own files are copied back or kept
  beside, inside the project's own Local only folder.
- **Read a task folder's git folder from Forerunner's own record, not its `.git`**, so a
  `gitdir:` file need not be refused: task folders are Forerunner's own clones and never linked
  worktrees, so a `.git` that is not a folder can only be a run's, and refusing it is simpler.

- **A lexical check only (`.git` as a path segment).** A link a run leaves at `.forerunner-try`
  or anywhere else in the folder (`up -> .git`) went around it; the check follows links.
- **`diff.ignoreSubmodules=dirty` for the review's diff**, which keeps a gitlink in it: a
  `diff.submodule=diff` in the folder's config then ran the nested repository's textconv at the
  review (`folder-git-fsmonitor.test.ts`, red with `dirty`).
- **Put the nested repository's files in the outer commit.** git refuses a path inside a
  gitlink, and it would carry another repository's files, its secrets too, into the pull
  request without the run asking.
- **Write `write_file`'s file from inside the container** (with the folder's `.git` read-only
  there), not on this computer: it holds only where there is a container, and the process
  stand-in and a run without one would still need the walk; the walk holds on Linux for every
  tier.
- **Refuse the Windows forms (".git.", "git~1") on Windows only.** On Linux they are other
  names, but `git add -A` refuses them ("invalid path") and fails the whole commit of the run's
  work, so they are refused everywhere.

## What stays open

In `docs/status/BLOCKERS.md` (the U-108 row and the U-114 row):

- **The process stand-in.** Tier 0 and 1 tasks run their commands on this computer, in the
  folder and as the person, while the container sandbox is not ready: a command writes `.git`
  (and any other file the person can), and Forerunner's git then reads it. Tier 2 and above
  never use it. Its proxy-off push (U-108) is open with it.
- **Claude Code's Bash with host commands** (`sdk.hostCommands`,
  `FORERUNNER_SDK_HOST_COMMANDS=1`): it runs on this computer in the task's folder, the same.
- **A `.git/config`, a hook or a note a run wrote before this change** stays, and Forerunner's
  git reads it; removing the task's folder clears it.
- **`.gitattributes` and `.lfsconfig`** are the work tree's, the run's to write: they can name a
  filter driver the person's own git config defines (`lfs`) or an LFS server, but no command of
  the run's choosing; Forerunner pushes nothing while the branch's `.lfsconfig` names another
  LFS server (U-108).
- **A repository a run made in its folder:** its files are not in the pull request, and nothing
  tells the person or the review so. The person's own git in the task's folder (their
  `git status`, `git fetch` or `git pull`) carries none of Forerunner's settings, so it still
  looks into such a repository, or fetches into the project's submodule, and runs what that
  repository's config names.
- **A refused Local only note** loses the run's changes to Local only files; at the start the
  refusal is a log line only, and a deleted task's copy is refused too.
- **A person's own linked worktree:** the skills copy still follows its `.git` file, by design.
- **Docker Desktop or Podman machine on Windows:** the second mount of a Windows path is
  checked by its argv only (Podman machine shares the same NTFS folder through WSL2); CI has no
  Windows engine, so the owner's walk of U-114 proves it.
- **Docker Desktop on macOS and Windows, and Podman machine on Windows, other capitals:** the
  read-only mount is over
  `/work/.git`; where the shared folder's disk reads names in any capitals, a command may write
  `/work/.GIT/config` (and on Windows `/work/GIT~1/config`) past it. No engine here or in CI is
  on such a disk; U-114's check in the app tries it on Windows (steps 13 to 15, in the owner's
  walk). On macOS nobody has tried it: the owner walks Linux and Windows only, and the check's
  Mac step (16) says it is not walked.
- **A link swapped while a file is written, on macOS and Windows:** `writeFileInFolder` opens
  by path there after its walk (no `/proc/self/fd`), so a run's command that swaps a link on the
  way at that moment can still send `write_file` or the sandbox's writer into `.git`.
- **Claude Code's own file tools (a subscription run):** `Write`, `Edit`, `MultiEdit` and
  `NotebookEdit` write on this computer after the hooks allowed the path; Claude Code opens it
  by path, so the same swapped link sends that write into `.git` on every computer. Forerunner
  checks the path before the call and cannot reach the write itself.
