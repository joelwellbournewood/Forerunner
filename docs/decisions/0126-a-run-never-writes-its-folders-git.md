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
`.forerunner-try`. A nested repository the run makes (`git init sub`, its own `.git/config`) is
read by the outer git too: `git status` and `git diff` recurse into it and run its filter.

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

## Alternatives considered

- **Keep the run's git data out of the folder, as a helper's copy is (ADR 0125).** Every
  `GitOps` call and each `existsSync(".git")` in the pull request step would need to name an
  outside git folder, the conflict card that tells the person to commit in the folder would
  change, and Git LFS's filters need a new answer. Not now.
- **A lexical check only (`.git` as a path segment).** A link a run leaves at `.forerunner-try`
  or anywhere else in the folder (`up -> .git`) went around it; the check follows links.
- **Refuse the Windows forms (".git.", "git~1") on Windows only.** On Linux they are other
  names, but `git add -A` refuses them ("invalid path") and fails the whole commit of the run's
  work, so they are refused everywhere.
