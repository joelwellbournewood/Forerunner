# 0126 — A run never writes its folder's git; Forerunner's own git there stays inert

Date: 2026-12-15
Status: accepted

Deciders: the session lead (the sandbox round of 2026-12-15, U-114). Notes ADR 0007 and its
amendment of 2026-12-14 (U-108: Forerunner's own git in the mounted folder), ADR 0113 (Local
only) and ADR 0125 (a helper's copy holds no git data).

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

No command is needed for the first route: before this ADR the built-in `write_file` and Claude
Code's `Write`, `Edit` and `NotebookEdit` wrote `.git/config` like any other file of the
folder, and the review's try wrote its sample input through a link a run left at
`.forerunner-try`. A repository the run makes inside the folder (`git init sub`, its own
`.git/config`) is read by Forerunner's git too, once the folder tracks it: `git status`,
`git diff HEAD` and `git add` run `git status` inside it, and so its filter.

## Decision

1. **A run's writes never land in a git folder** (`inGitFolder`, `packages/platform/src/tree-paths.ts`).
   A path is in a git folder when a name on the way is git's own folder as git reads names on
   every computer: ".git" in any capitals, followed by any dots and spaces, or Windows' short
   name "git~1" (`isGitFolderName`; git refuses all of them in `git add` on Linux and macOS
   too, `core.protectNTFS`), and with Windows' rules any short name "git~N"; as written with ".."
   resolved, and once the links on the way are followed, a dangling one by its text. One check,
   asked by every host-side writer a run steers:
   - the hooks (`beforeToolCall`), for every tool that is not a read: `write_file` on the loop
     driver; Claude Code's `Write`, `Edit`, `MultiEdit` and `NotebookEdit`; an extension's tool
     with a path field;
   - `write_file` itself, as its second check;
   - the sandbox's own writer (`writeWorktreeFile`: the review's try samples and server
     driver), and the fake sandbox's `writeFile` the same.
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
     it holds a repository; read from the index and the names, never by looking in;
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
     `status` or `diff` in the watch.

   What becomes of the repository: it stays in the folder as the run left it, with its files and
   its commits, and none of it is in Forerunner's commit or the pull request: no gitlink for one
   the branch does not track, and none of its files. That is right for the work's pull request:
   a gitlink points to a commit only this computer has (the run's repository has no remote anyone
   else can read), so a pull request that carried one points at nothing for the reviewer, and
   the files inside are another repository's, which git keeps out of the outer commit too. A
   gitlink the branch already has (the project's own submodule, or one the run committed or
   staged itself) keeps the pointer it has; Forerunner's commit does not move it.

## Consequences

- A prompt-injected model can no longer plant a filter, a hook or a marker with a file tool.
  A command the run runs (`run_command`, Claude Code's `Bash` with host commands) is not a file
  tool: in the container the sandbox's own mount decides, and in the process stand-in (tier 0
  and 1 without a container engine) and with `FORERUNNER_SDK_HOST_COMMANDS=1` a command still
  writes `.git` (`docs/status/BLOCKERS.md`).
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
- A project's own submodule: Forerunner's commit no longer records a new pointer when the run
  checks out another commit in it (`git add -A` did); the run's own `git add` of it still does.
- `status()` lists untracked files one by one, so its output can be long; it reads up to 512 MB,
  as `nestedRepositories` does.

## Alternatives considered

- **Keep the run's git data out of the folder, as a helper's copy is (ADR 0125).** Every
  `GitOps` call and each `existsSync(".git")` in the pull request step would need to name an
  outside git folder, the conflict card that tells the person to commit in the folder would
  change, and Git LFS's filters need a new answer. Not now.
- **A lexical check only (`.git` as a path segment).** A link a run leaves at `.forerunner-try`
  or anywhere else in the folder (`up -> .git`) went around it; the check follows links.
- **`diff.ignoreSubmodules=dirty` for the review's diff**, which keeps a gitlink in it: a
  `diff.submodule=diff` in the folder's config then ran the nested repository's textconv at the
  review (`folder-git-fsmonitor.test.ts`, red with `dirty`).
- **Put the nested repository's files in the outer commit.** git refuses a path inside a
  gitlink, and it would carry another repository's files, its secrets too, into the pull
  request without the run asking.
- **Refuse the Windows forms (".git.", "git~1") on Windows only.** On Linux they are other
  names, but `git add -A` refuses them ("invalid path") and fails the whole commit of the run's
  work, so they are refused everywhere.
