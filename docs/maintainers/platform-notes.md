# Platform notes

Windows 10/11 and Linux (Ubuntu 22.04+, Fedora) are first class. macOS is best effort. Android
10+ is a client only. This file lists where the two desktop platforms differ and how
`@forerunner/platform` hides it.

## Purpose

`packages/platform` is the only package allowed to know about OS differences. Everything else
imports from it: `paths` (join, toPosix, appDirs, safeSegment), `shell` (run, killTree, which),
`clock` (SystemClock, SimulatedClock), `os` (currentPlatform, osFacts), `log` (Logger with
redaction), `ids`, `errors`.

## How it works

**Errors (`src/errors.ts`).** Every package throws `ForerunnerError` with a stable `code`
from the `ErrorCode` union, so the UI, logs and tests match on the code, never the message;
a new code is added to the union here. Recent ones: `provider_usage_limit` (ADR 0100), a
credential whose plan or account limit is reached (another credential may serve; distinct from
the short-lived `provider_rate_limit`); `identity_ambiguous` (ADR 0082), an
install on a state store holding several humans that names none of them;
`MEMORY_SCOPE_VIOLATION` (ADR 0083, spelled as ADR 0002 names it), a private-memory row about
to enter a shared store; and `secret_reserved` (ADR 0065, amended 2026-10-25), a reserved secret
name (`forerunner.*`, the install wrapping key) in a grant, a run token or a `secret:` reference,
which the daemon and the state service answer with 403.

**Network errors (`src/net-errors.ts`, U-053).** `describeNetworkError(e, secrets)` turns a
request that got no answer into words a person can act on. Node's fetch throws `TypeError("fetch
failed")` and keeps what happened in `cause`; the helper walks the cause chain, names the kind
(DNS `ENOTFOUND`/`EAI_*`, refused, timed out, offline, a certificate a proxy or antivirus put in
front, a proxy's refusal, a cut connection) and keeps the code and the innermost message,
`redact()`ed and with each of `secrets` cut out. An error about a header value (a credential with
a line break, which fetch quotes in full) is described without the value. Used by the setup
validators, the Messages adapter's connection errors and `GitHubHost`.

| Concern | Windows | Linux | Where |
| --- | --- | --- | --- |
| App directories | `%APPDATA%\forerunner\config`, `%LOCALAPPDATA%\forerunner\{data,cache,logs}` | XDG: `~/.config/forerunner`, `~/.local/share/forerunner`, `~/.cache/forerunner`, `~/.local/state/forerunner/logs` | `paths.appDirs` (override: `FORERUNNER_HOME`) |
| Path separators | `\` | `/` | `paths.join`, `toPosix`, `fromPosix`; CI greps for hand-built paths |
| Line endings | normalised to LF on write | LF | `paths.normalizeNewlines`, `.gitattributes` |
| Spawning | `.cmd`/`.bat` files and the bare shim names (npm, pnpm, npx, yarn, tsx, corepack, found as cmd finds them: the working folder, then `PATH` with `PATHEXT`; an `.exe` found first runs directly) go through `cmd.exe /d /s /c "<script> <args>"`, passed verbatim: the script's path escaped with `^`, each argument quoted with the C runtime's rules and its cmd metacharacters escaped with `^` twice (cmd's parse, then the batch file's own parse of `%*`), so `&`, `\|`, `%VAR%` and quotes arrive unchanged (U-068); an argument with a line break is refused | direct exec | `shell.spawnProcess`, `cmdArgv`, `escapeCmdArgument`, `resolveWindowsCommand` |
| Killing a tree | `taskkill /T /F` | `kill -9 -pgid`, fallback to pid | `shell.killTree` |
| A killed command's return | `run()` resolves at the child's `exit` once it killed it (time limit or abort), with the stdio streams destroyed, instead of waiting for `close`, which a grandchild holding the inherited pipes (git's remote helper) would keep open; a command that ends by itself still resolves at `close` with all its output | same | `shell.run` |
| Finding binaries | `where` | `command -v` | `shell.which` |
| A lock held for a process's lifetime | `<dir>\<name>` opened with an exclusive share mode (libuv `UV_FS_O_EXLOCK`, `0x10000000`): any other open is `EBUSY` | a listening Unix socket in the abstract namespace named after the lock file's real path and a random key in `<name>.key` (0600) (`EADDRINUSE` on a second bind); the file only records the holder's pid | `lock.acquireExclusiveLock` (U-065); macOS: an exclusive-create pid file, stale when its pid is gone |
| Keychain | Credential Manager | libsecret (GNOME Keyring, KWallet) | `vault` (see security.md) |
| Display server | win32 | wayland or x11 from env | `os.osFacts` (desktop control limits on Wayland) |
| Shell for user scripts | PowerShell | sh | `scripts/*.ps1` and `*.sh` pairs |

### Logging (`src/log.ts`)

`Logger` redacts before any sink sees a record (spec S.4 "logs are scanned and redacted").
`redact(text)` masks known credential shapes (Anthropic, GitHub, GitLab, Slack and AWS keys,
PEM private keys, `Bearer` tokens, `password=` / `token:` style assignments, long base64 next
to a secret-like word) and the password of a connection string (`scheme://user:password@host`
keeps scheme, user and host; the user may be empty, as in `redis://:password@host` or
`amqp://:password@host`). `redactDeep(data)` applies it to every string at any depth and
replaces the value under a secret-named key whatever its shape: `isSecretKeyName` matches
`secret`, `token`, `password`, `passwd`, `passphrase`, `credential(s)`, `api_key`,
`authorization`, `cookie`, any `*_key` / `*-key` / bare `key` in any case (`private_key`,
`PRIVATE_KEY`, `Private_Key`, `SIGNING_KEY`, the env-style names of a dumped `process.env`),
and the camel-case `*Key` / `*KEY` after a lower-case letter or digit (`vaultKey`,
`signingKEY`), and an all-capitals `*KEY` with no separator (`PRIVATEKEY`, `DEPLOYKEY`,
`SSH_HOSTKEY`), except a public key (`public_key`, `PublicKey`, `PUBLICKEY`), which is an
identifier; a word that merely ends in "key" (`monkey`) is not a credential, which is why the
camel-case form needs that case switch before the suffix. Nothing tells an all-capitals name
from a plain word in capitals, so that rule fails closed: only a short list of plain words
(`MONKEY`, `TURKEY`, `HOCKEY`, `DONKEY`, `JOCKEY`, `WHISKEY`, `HOTKEY`, `LACKEY`) stays and any
other capitals word ending in KEY is masked (review of 2026-10-23; it was left unmasked
before). The rules are pinned by
`test/security-log-critic.test.ts` (verified 2026-10-23: `PRIVATE_KEY`, `Private_Key`,
`signingKEY`, `PRIVATEKEY`, `DEPLOYKEY`, `redis://:password@host/0` and `amqp://:pw@h` are
masked; `public_key`, `PUBLICKEY`, `monkey` and `MONKEY` stay). There is no depth at which data passes in clear: a cycle is cut with
`[Circular]` and a subtree deeper than 64 levels becomes `[TRUNCATED]`. Sinks are isolated:
one that throws never stops the others or the caller. `pnpm secrets:scan` checks the
repository and the logs afterwards.

### Locks (`src/lock.ts`)

`acquireExclusiveLock(dir, name)` gives one process a lock for as long as it runs; the
operating system releases it when the process ends, a crash or a kill included, so no recorded
pid has to be trusted and nothing is left behind (the daemon's one-per-data-folder lock, U-065).
A held lock is `ForerunnerError("unavailable")` with `details.reason` `"locked"` and the
lock file's path; `release()` is idempotent. The Linux socket is unreferenced (it never keeps
the process alive) and not inherited by children (Node opens sockets close-on-exec), so a tool
a daemon started cannot keep its lock after the daemon is gone; on Windows the handle is not
inherited either (libuv opens files non-inheritable). Linux names the socket by the real path
of the folder, so two spellings of one folder share a lock, and by a random key kept in
`<name>.key` (mode 0600, created once and exclusively, `lockKey`): an abstract socket has no
permissions, so a name another local user could work out from the path alone could be taken
by them first and keep this user's daemon from starting. A damaged key file is replaced. The
socket is per network namespace, which only matters inside containers.

### Plain output (`src/plain-output.ts`)

Command output that a person or a model reads (a review's evidence, "See what was checked", a
finding, the critic's diff) is plain text. `withoutForcedColour(env)` is the environment for
such a command: the variables that make a program colour into a pipe removed in any letter case
(`COLOUR_FORCING_ENV`: `FORCE_COLOR`, which Node, chalk, npm, pytest and rich read, the last two
for any value, so `FORCE_COLOR=0` is not enough; `CLICOLOR_FORCE`; `PY_COLORS`), a person's own
`NO_COLOR` replaced, and `NO_COLOR=1` set; the input is never changed. `stripAnsi(text)` removes
terminal escape sequences a program prints anyway (CSI and its 8-bit form, OSC titles and
links, DCS/PM/APC strings, two-character escapes) and keeps everything else, line breaks and
tabs included. Users: the process sandbox's base environment, the project's checks and the
critic's evidence (sandbox.md, runtime.md, critic.md). Before (CI on c8c16fb, where ci.yml sets
`FORCE_COLOR=1`; some people set it too) a tried `console.log(9)` reached the evidence as
`\x1b[33m9\x1b[39m`. Git's own colour is a git setting, not an environment one: the critic's
diff and a set-aside patch ask for `--no-color` (capabilities.md).

### A command's caches (`src/command-caches.ts`, live-early W8j-lce-pycache-repo)

The files a test, a type check or the OS leaves in a folder are never part of a task's work.
`COMMAND_CACHE_PATTERNS` (`__pycache__/`, `*.py[cod]`, `.pytest_cache/`, `.mypy_cache/`,
`.ruff_cache/`, `.DS_Store`, `Thumbs.db`) are the lines `excludeCommandCaches` writes into a
clone's `.git/info/exclude` (capabilities.md); `COMMAND_ENV` (`PYTHONDONTWRITEBYTECODE=1`) is
added to every command's environment (the process sandbox, the container's `-e`, Claude Code's
own commands; sandbox.md); `isCommandCache(path)` and `commandCachesIn(paths)` name such a file
for the critic's finding (critic.md) and for the project file list a review reads (runtime.md).
A folder named `__pycache__` alone is not a cache file; `src/pycache_tools.py` is not one.
Installs (`node_modules/`, `.venv/`) are left out on purpose: some repositories track them, and
the folder projects' `WORKSPACE_GITIGNORE` already keeps them out where the app made the git.
Before (the real-model check on 7fd4024d) a Python task's pull request carried `tests/__pycache__/*.pyc` and
`.pytest_cache/`. Tests: `packages/runtime/test/command-caches.test.ts`,
`packages/critic/test/command-caches.test.ts`, and the real daemon's
`apps/ui/test/real-daemon-command-leftovers.test.ts` (the bench knob `FORERUNNER_BENCH_CACHES`
makes the stand-in coder's matching task leave both caches beside its work; testing.md).

### The history of a person's own folder (`src/folder-history.ts`, U-118, ADR 0127)

A project can work in a folder of the person's; its history is then a git folder in Forerunner's
own data. `keepHistoryOutside(folder, gitDir)` names it, in memory, at every start; every place that
runs git in a project's folder asks `gitEnvOf(folder)` for the environment (`GIT_DIR`,
`GIT_WORK_TREE`; empty for a folder with its own `.git`), and `gitFolderOf` / `hasGitFolder` instead
of looking for `.git`. `run()` reads a command's output with a `StringDecoder`, so a letter of two
bytes cut between two chunks is that letter (a diff with "März" was garbled now and then).

### Names Windows cannot hold (`src/windows-names.ts`, U-110 W8j-wf-wincopy)

One set of rules for the names Windows cannot hold as files, used by the skills reader (SK-14,
moved here from `runtime/src/skills/skill.ts`, which re-exports `windowsCannotName` and keeps its
path-length default) and by the git copies. `windowsCannotName(segment)`: a character Windows
refuses (`< > : " | ? * \` or a control character), a device name with or without an extension
(`CON`, `PRN`, `AUX`, `NUL`, `COM0-9`, `LPT0-9`), or a name ending in a dot or a space.
`windowsUnsafePaths(paths, { maxChars })` adds a path that differs from an earlier one only in
capitals (the first in order is kept) and, when given, a path longer than `maxChars`.
`pathsThisComputerCannotHold(paths, platform?)`: those paths on Windows, none elsewhere, and
never a path with a `.` or `..` name: git refuses that in any checkout on every computer, so its
own refusal ("invalid path '../escape.txt'") is the one a copy ends with everywhere (CI on
4775831f: `..` ends in a dot, so an import of a tree holding `../escape.txt` read "Windows cannot
hold ../escape.txt", a `validation`, on Windows only, where every other computer ends with git's
`provider_error`). `windowsCannotName` and `windowsUnsafePaths` still flag such a path: the
skills writers join a tree's path onto a folder and rely on it (runtime.md, SK-14).
`useNameRulesOf(platform | null)` makes it apply another platform's rules (a test walks Windows'
refusal on Linux; null for this computer's again). `cannotHoldSentence(paths, repo?)` is the
refusal the person reads ('Windows cannot hold CON.txt, a:b.txt, readme.md and 1 more from
alice/site, so this computer makes no copy of it: rename them in the repository, then try again.'
then `WINDOWS_REFUSES_SENTENCE`), naming at most three files. A refusal carries `details.reason`
`CANNOT_HOLD_REASON` and `details.paths`; `cannotHoldOf(e)` reads the names back (capabilities.md,
runtime.md). Tests: `packages/capabilities/test/windows-names-copy.test.ts` (on every platform,
and Git for Windows' own refusal on the Windows shards; "the names check leaves what git refuses
on every computer to git" for `.` and `..`), `packages/runtime/test/data-import-github.test.ts`
("a hostile repository cannot write outside its checkout": the import of a tree holding `..` and
`.git` ends with `provider_error` under Windows' rules too) and
`packages/runtime/test/skills-sources.test.ts` (the skills reader's names).

### Tree paths (`src/tree-paths.ts`, review of c0f4b8ab)

Where a path from a repository's tree may be written on this computer. A tree is data from
whoever can push to the repository, or from any server that serves it: its names can be "..",
".", ".git", hold a backslash or a ":" (GitHub refuses ".." and ".git" on a push but takes a
backslash), and its links can point anywhere. Git checks each name before it writes a file and
never writes beyond a link it checked out; Forerunner's own writes into a copy of a repository
check the same here, right before the file system is touched. `treePathUnder(dir, treePath,
rules?)` is where a tree path lands under `dir`, or null when it would land anywhere else: a "",
"." or ".." name, git's own folder (`isGitFolderName`, below), and with Windows' rules a name
`windowsCannotName` flags (a backslash is a folder break there, ":" a drive or a stream, a
trailing dot or space is dropped) or any short name `git~N`; the joined path must also be
`strictlyInside(dir, abs, rules)` once resolved (not `dir` itself, not above it, not on another
drive, capitals folded on Windows). It does not fold the code points HFS+ ignores in a name:
".g\u200cit" (a zero-width non-joiner inside) passes both rule sets, though HFS+ reads it as
".git". Git's `core.protectHFS` (on by default on macOS) refuses such names at checkout and APFS
does not ignore them, so no copy holds one today; a writer that takes names from elsewhere does
not rely on this check alone for them. `rules` is node's own `path` by default; a test passes
`path.win32` or `path.posix`, so Windows' rules are walked on Linux. Off Windows a backslash and
a ":" are plain characters, as git there keeps them (`ab:c.txt` is written as before).
`linkOnTheWay(dir, abs)` names the first name from `dir` down to `abs` a write cannot go
through, or null: a link (a Windows junction is one to `lstat`), `abs` included, and above `abs`
a name that is not a folder (Git for Windows checks a link out as a file without the right to
make links); names not there yet end the walk (what makes them makes real folders), and an `abs`
not strictly inside `dir` is refused as ".". `writableTreePath(dir, treePath)` is both.
`notWrittenSentence(paths)` is the markdown sentence for what a writer left out ("Not written:
`notes/x.md`. Forerunner writes no file outside the repository's folder, into its .git folder,
through a link, or where the repository has a file in place of a folder."; the last reason is
`linkOnTheWay`'s file above the path, such as a tree's file `docs` where a doc goes into `docs/`,
named since the review of 8d3b8014), at most five names, each a code span so a name carries no link. Used by capabilities' Local only walk (`keepLocalOnlyFromCheckout`,
`dropKeptSame`) and by the writers in memory and runtime that join a tree's path or a fixed name
onto a copy (memory.md, runtime.md), and `linkOnTheWay` by the writers into a project's folder,
where a run in the sandbox can leave a link (the status, the decision record and the folder's
`.gitignore`; U-113). Tests: `test/tree-paths.test.ts` (Windows' and Linux's
rules on every computer; real links off Windows).

A run's write into a git folder (U-114, ADR 0126). `isGitFolderName(name)` is git's own folder
as git reads a name on every computer: ".git" in any capitals followed by any dots and spaces,
or Windows' short name "git~1" likewise, either one also followed by a colon and anything after
it (an NTFS stream name: `.git::$INDEX_ALLOCATION` and `.git:$I30:$INDEX_ALLOCATION` open the
folder itself on NTFS, git's `is_ntfs_dotgit`, CVE-2019-1352), each read with the code points an
HFS+ disk ignores in a name left out first (U+200C to U+200F, U+202A to U+202E, U+206A to U+206F,
U+FEFF: `.g\u200cit` opens `.git` there; git's `is_hfs_dotgit`, CVE-2014-9390, which git refuses on
macOS; since the U-114 fixup's round 2). Git refuses the NTFS spellings on Linux
and macOS too
(`core.protectNTFS` is on everywhere: `git add -A` stops with "invalid path" on `.git./config`),
so `treePathUnder` refuses all of these with Linux's rules as well since U-114; "git~2" stays an
ordinary name off Windows. `inGitFolder(root, abs, rules?)` is true when a write to `abs` lands
in a git folder under `root`: such a name between them as written (".." resolved; with Windows'
rules also any "git~N", and "\" a folder break), or, on this computer only (`rules` is `path`),
once every link on the way is followed, a dangling one by its text as a write would make its
target (`whereAWriteLands`, physical ".."; a chain of more than 40 links counts as in). It is
the one check each host-side writer a run steers asks: the hooks for every tool that is not a
read, `write_file`'s own check and the sandbox's `writeWorktreeFile` (runtime.md, sandbox.md).
`gitFolderRefusal(p)` is what the run is told: "A git folder (.git) is read-only for a run:
nothing was written to `.git/config`. Write the work's own files instead; git status, git diff
and git log still read it." Its words come before the path, so an audit reason cut to 200
characters still carries them; `isGitFolderRefusal(reason)` reads them (with or without the
"path_not_allowed: " code) for the person's line (runtime.md). Reading a git folder is the
caller's to allow (the hooks do). Tests: `test/tree-paths.test.ts`, "a run's write into a git
folder (U-114)".

`writeFileInFolder(root, abs, data, { mode?, refuse? })` writes `data` to `abs` under `root`
so that a link swapped while it writes cannot send it elsewhere (U-114 fixup: a run's command
that kept swapping `sub` between `real` and `.git` sent `write_file sub/config`, checked by
path a moment before, into `.git/config`). It walks from `root` one name at a time: on Linux it
holds each folder open (`O_RDONLY|O_DIRECTORY|O_NOFOLLOW`) and reaches the next name through it
(`/proc/self/fd/<n>/<name>`, as `openat` would), so no name is looked up through a link; a link
it meets is read and its text walked instead (relative to the folder it is in, or from `root`
when absolute and naming the root itself or a place in it), a folder that is missing is made,
".." goes back one folder and never above `root` (a ".." at `root` is followed only when the
names after it come straight back in by `root`'s own real place, as a link `../<folder>/sub` in
it does: those names are read by their text alone, nothing outside is opened, and the walk goes on
from `root`; before round 3 of the U-114 review such a link was refused as "not inside the
folder"; tests: `tree-paths.test.ts`, "a relative link that climbs out of the folder and back in
by its own name", and `security-hooks.test.ts`, the same for `write_file` and the sandbox's
writer), and a git folder name (`gitFolderName` with
this computer's rules) or a path out of `root` is refused through `refuse("git" | "outside",
rel)` (a caller's error, else a plain `Error` with `gitFolderRefusal`'s words). The file itself is
opened with `O_NOFOLLOW`, `O_NONBLOCK` and no `O_TRUNC`; anything but a plain file is refused
through `refuse("special", rel)` before a byte is written (a named pipe nothing reads gives
`ENXIO` at the open, one something reads or a device fails `fstat`'s `isFile`: before, the open
waited for a reader and stopped the daemon's event loop with it). Its real path (`readlink` of its
`/proc/self/fd` entry) is checked once more (strictly inside the real root, no git folder name),
and only then is it cut to zero and written. A name that changes kind under it (a folder becomes a link: `ENOTDIR`, `ENOENT` or
`ELOOP`) is read again, at most 40 links plus one more per folder it made; then the walk gives
up through `refuse("loop", rel)`, with nothing opened for writing (a folder it made on the way
stays), as it does for a loop of links. Its own error has `pathLoopRefusal(p)`'s words, what
`write_file` tells the run: "Forerunner did not write `sub/config`: the folders on the way to it
kept changing while it was being written, or the links on the way lead round in a loop. Stop any
command that keeps changing them, or write the file by a path without links, then try again."
Before the U-114 follow-up it threw a plain `Error` (code `ELOOP`, "too many links or changes on
the way to <path>"), which `write_file` and the sandbox's writer passed on as it was: the
container's exchange case (a command that keeps exchanging `sub` with a link to `.git`) failed
2 times in 7 runs on it. `FolderWriteRefusal` is `"git" | "outside" | "special" | "loop"`; both
callers map each reason to their words in a `Record` over it, so a new reason does not compile
until each says it. A file where a folder goes (`ENOTDIR`, "<name> is not a folder, on the way
to <path>") still throws the file system's error, and so does, on the walk by path of macOS and
Windows only, the kernel's own `ELOOP` when a folder the walk already read is swapped for a loop
of links before the next name is looked up through it (no folder is held open there; not
tested, it needs that swap at that moment). Tests: `tree-paths.test.ts`, "a loop of links
only the walk meets" (`l1` is `missing/../m/../back`: `inGitFolder` stops at `missing`, not
there yet, and reads the rest by its text, so the check lets `l1/x` go; the walk makes
`missing`, follows `m` into `sub/deep`, and `sub/back` leads to `l1` again), on both walks.
Where `/proc/self/fd` is missing (macOS,
Windows) it walks and checks the same names by path and opens the file by path, with `O_TRUNC`:
a link swapped between that walk and the open is not caught there (sandbox.md, Known issues).
Used by `write_file` (runtime.md) and the sandbox's `writeWorktreeFile` (sandbox.md). The option
`anchored: false` takes the walk of macOS and Windows on Linux too (tests only). Tests:
runtime's `security-hooks.test.ts`, "a link swapped on the way while a file tool writes" and "a
real folder exchanged with a link to .git while a file tool writes" (Linux), and
`sandbox.integration.test.ts`, the same with the swapping command in a real container. A swap of
one link for another does not tell the two walks apart (each reads the link itself); the
exchange of a real folder with a link to `.git` in one step (`renameat2` with `RENAME_EXCHANGE`,
python3's `ctypes`; the Linux unit job needs `python3`) does: a walk by path is sent into
`.git/config` within a few writes (in `security-hooks.test.ts` the exchange describe's first
case, "the exchange beats a walk by path", shows it; in `sandbox.integration.test.ts` the last
step of the exchange case does), and the anchored walk never
is, so those cases fail when `canAnchor` is lost (red in the fixup's round 2 with it forced to
false). Named pipes: `security-hooks.test.ts` and `try-run.test.ts`, "named pipe".

### Errors (`src/errors.ts`)

`ForerunnerError` carries a stable `code` from the `ErrorCode` union, `details` and `retryable`;
`isForerunnerError(e, code?)` matches on it. Codes are lower-case snake names except
`MEMORY_SCOPE_VIOLATION`, spelled as ADR 0002 names it: a private-memory row headed for a shared
store, thrown by `packages/state`'s `LessonRepo` on the Postgres dialect and by the memory
package's by-scope store (ADR 0083).

`issues_disabled` (w8-issue-host, wave 8, 2026-11-24): a repository with issues turned off. The
GitHub adapter throws it for GitHub's 410 "Issues are disabled for this repo" (a 410 for a
deleted issue stays `not_found`), the in-memory host and the stand-in GitHub the same; read the
reason with `issueRefusalOf` (capabilities.md, "w8-issue-host").

## How to change it

Add the OS-specific branch inside `packages/platform`, export a neutral function, and add a test
that exercises both branches by passing `platform`/`env` explicitly (see `test/paths.test.ts`).

## Tests

`packages/platform/test/*.test.ts` run on both CI runners. `shell-cmd.test.ts` (U-068) pins
the cmd escaping as pure units (`a&b`, `%PATH%`, `x"y`, trailing backslashes, the script's
path, the line break refused, which commands go through cmd) and on Windows sends `a&b`,
`a|b`, `%PATH%`, `x"y`, `x"&calc` and more through a real `.cmd` in a folder named `R&D x`
that hands `%*` to node, as npm's shims do: every argument comes back unchanged. `lock.test.ts` takes a lock twice
in one process (refused until released), per folder and name, and across processes: a child
holds it, this process is refused, the child is killed, and the lock is free again. Path tests pass `platform` explicitly
so Windows behaviour is checked on Linux too and the other way round. `shell.test.ts` runs
node through `run()`: argv passed verbatim, the exit code, the output cap, the wall-clock limit,
and the limit holding while a grandchild that inherited the pipes lives on (`run()` returns at
the killed child's exit, not at the grandchild's). `log.test.ts` covers the
known shapes and the key-name rule; `security-log.test.ts` is the security review's set: a token
in the message, nested data, an array and an error string, a connection string's password,
other credential-like key names, a token nested deeper than eight levels, a throwing sink.
`security-log-critic.test.ts` holds the security critic's follow-ups on that fix: the password
of a connection string with an empty user (`redis://:password@host/0`, `amqp://:pw@h`),
upper-case `*_KEY` names, the key-name rule in every case (`PRIVATE_KEY`, `Private_Key`,
`signingKey`, `signingKEY`) with the public-key exception and the plain words (`monkey`,
`MONKEY`) that stay. `plain-output.test.ts` strips each kind of escape sequence, leaves plain
text as it was, drops each colour-forcing variable in any case, and runs Node with
`FORCE_COLOR=1` (coloured `9`) and through `withoutForcedColour` (plain `9`).
`clock.test.ts` covers `SimulatedClock`: timers in order, timers scheduled by
timers, never backwards, and `nextTimerIn()` (how far away the next timer is, null when none;
tests that drive a composed runtime step the clock to the next timer and no further, and yield
real time while nothing is pending, so real IO is never overtaken by simulated time).

## Known issues

- `isSecretKeyName` masks an all-capitals key name with no separator (`PRIVATEKEY`,
  `SIGNINGKEY`) by failing closed, so a plain capitals word ending in KEY that is not on the
  `PLAIN_CAPS_KEY_WORD` list (`MONKEY`, `TURKEY`, `HOTKEY`, ...) has its value masked in logs
  too. That costs a log value, never a credential; add the word to the list when it matters.
- `shell.killTree` on Linux only kills the process group when the child was started detached;
  otherwise it falls back to the direct pid. The runtime starts sandboxes detached. A
  grandchild of a command `run()` killed at its limit (git's `git-remote-https`, say) may
  therefore outlive the command; the runner no longer waits for it, and the output such a
  grandchild writes after the kill is dropped.
- Wayland: desktop control is limited to what the xdg-desktop-portal allows.

## identity_foreign (w8-own-devices, 2026-11-30)

`ErrorCode` gains `identity_foreign`: an install pointed at a store that holds another person's
Forerunner data (ADR 0123). Its message is the one sentence the app shows.

## skill_not_allowed (skills-run, 2026-12-05)

`ErrorCode` gains `skill_not_allowed` ([ADR 0124](../decisions/0124-agents-use-skills.md)):
`use_skill` named a skill outside the run token's `allowedSkills` ("deploy-prod is not one of this
run's skills") or one the person switched off while the run went on ("release-notes was switched
off while this task ran"). The hooks write it as a refusal with an audit row, like
`tool_not_allowed`; the injection suite's `skill-005` case asserts the code and the message.


## Helper error codes (helpers-core, 2026-12-07, [ADR 0125](../decisions/0125-specialists-helpers.md))

`ErrorCode` gains `helper_not_allowed` (a helper's call to a tool outside its closed list,
refused by the hooks whatever its token holds), `helper_cannot_ask` (a helper's call that would
need the person's approval: refused, never filed), `helper_busy` (`ask_helper` while the run's
helper still runs), `helper_limit` (past four helpers a run), `helpers_off` (switched off or not
offered) and `helper_no_room` (no room in the run's, the task's or the session's money for one
call). `ask_helper`'s refusals are its tool result's text (`<code>: <sentence>`); none of them is
a GitHub 403 or `provider_rate_limit`.

**Version of a test build.** The app, its package files and the screens say the whole version (`1.1.0-beta.1`); the MSI
carries the numbers only (`1.1.0`, `bundle.windows.wix.version`), so Windows lists every beta of 1.1.0 as 1.1.0. Settings
tells which one is installed.
