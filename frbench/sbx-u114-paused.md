# U-114 sandbox fix: state when paused at 96% (15 Dec)

## journal line 21

{
 "verdict": "must-fix",
 "must_fix": [
  "1. No test pins the part of the race fix that makes Linux closed while macOS and Windows stay open. The docs (ADR 0126 item 1, security.md, platform-notes.md, sandbox.md, BLOCKERS U-114 row) say that on Linux `writeFileInFolder` holds each folder open through /proc/self/fd, so 'a link swapped at any moment' cannot send the write into .git, and that by-path opening on macOS and Windows can still be beaten. The tests they cite cannot tell the two apart: every swap they run is link to link (`sub` switching between a link to `real` and a link to `.git`). The walk reads that link's text itself and opens `real/config` by path, so the by-path walk wins too.\n- Mutation: in packages/platform/src/tree-paths.ts, `canAnchor()` forced to false (`procFd = false`), i.e. the macOS/Windows walk on Linux. Both security-hooks.test.ts cases in 'U-114: a link swapped on the way while a file tool writes ...' passed 3 of 3 (rev114b/mut-unanchored-1..3.log). The real-container case in sandbox.integration.test.ts, 'while a command in the container keeps swapping a link to .git ...', also passed on docker (rev114b/int-mut-unanchored.log).\n- Probe: an atomic swap of a real folder with a link to .git (renameat2 RENAME_EXCHANGE). The by-path walk (`anchored: false`, the seam the fixup added and no test uses) let .git/config be overwritten with the filter within 1 to 4 writes, 3 of 3 runs (rev114b/probe-bypath-1..3.json). The anchored walk held 3 runs of 3000 writes (about 1300 written, about 1650 refused, .git unchanged; rev114b/probe-anchored-1..3.json). So the code is right on Linux, but nothing fails if anchoring is lost.\n- Fix: add a case where a real folder is swapped with a link to .git (renameat2 exchange, or `mv -T` of a folder and a link in turn). It must fail with `anchored: false` and pass anchored, in security-hooks.test.ts and in the container case. Cite that case in the docs.",
  "2. Some docs still claim file-tool closure, which the fixup's own What stays open contradicts. Previous must-fix 2 asked to stop claiming closure; these sentences were left:\n- docs/maintainers/security.md line 39: 'Since U-114 (ADR 0126) no file tool of a run writes the folder's `.git` ... so only a command can still write there, and not in the container'. The next sentence of the same row says Claude Code's Write/Edit/MultiEdit/NotebookEdit can still be sent into .git by a swapped link on every computer, and Forerunner's writers can on macOS and Windows. With Docker on Linux, a subscription run's command in the container plus Claude Code's Write writes the host's .git/config. So 'and not in the container' is false.\n- docs/decisions/0007-sandbox.md lines 244-245: '(a run's file tools never write a git folder; ...)', with no qualifier.\n- docs/status/BLOCKERS.md line 42, row title: 'A run's command writes its folder's git, where no file tool may'. The row's own items (9) and (10) say a file tool may.\n- docs/decisions/0126-a-runs-git-folder-is-read-only.md line 44, item 1 heading: 'A run's writes never land in a git folder'. Its body qualifies it.\n- Fix: reword these to match What stays open (refused by path everywhere, and also race-proof only for Forerunner's own writers on Linux)."
 ],
 "nits": [
  "The sandbox's writer can now freeze the whole daemon on a FIFO. writeWorktreeFile used to open with async fs/promises `open`; it now writes through the synchronous `writeFileInFolder` (openSync with O_WRONLY), which blocks the daemon's event loop on a FIFO. A run can `mkfifo .forerunner-try/serve.cjs`, the try's fixed driver path, and the review's server try then stops the daemon. Probe rev114b/probe/fifo.mts: at HEAD no timer fired in 8 s; at 984fc809 the event loop stayed free (10 ticks in 1 s). write_file already blocked this way through writeFileSync, so a run could freeze the daemon before too. Fix: open with O_NONBLOCK and fstat for a regular file, then refuse anything else (a FIFO with no reader gives ENXIO).",
  "An absolute link to the folder itself is refused as outside. In writeFileInFolder, `[rootReal, rootAbs].find((r) => strictlyInside(r, target))` excludes the root, so `here -> /abs/root` then `write_file here/b.txt` reads 'path outside the worktree', which is untrue; `dot -> .` works (probe rev114b/probe/rootlink.mts). Before, write_file wrote through it. Rare in a real checkout.",
  "HFS+ ignorable code points are not treated as `.git`. isGitFolderName returns false for '.g\u200cit', '\ufeff.git' and '.GIT\u200d'. git's is_hfs_dotgit reads these as .git (CVE-2014-9390), and HFS+ opens them as .git. The UPDATE-LOG U-114 table row says the file tools never write a .git folder 'in any capitals or spelling git reads as it'. Low exposure, since APFS is the default.",
  "Podman machine on Windows is left out of the gap notes. sandbox.md's Engines per OS table lists it as supported, and it shares the same NTFS folder through WSL2. ADR 0126 What stays open, BLOCKERS U-114 items (7) and (8), CHANGELOG and steps 9-15 name only Docker Desktop for the argv-only Windows mount and for the case-insensitive `.GIT`/`GIT~1` gap.",
  "Wrong test name cited. BLOCKERS row 42 and ADR 0126 item 1 cite `sandbox.integration.test.ts`, 'a link swapped on the way'; that file's case is named 'while a command in the container keeps swapping a link to .git, ...'.",
  "The helper-budget test is pinned inside a narrow window. real-daemon-helpers sits at 304_000, inside a refusal window measured at roughly 0.3033-0.3045, so the next one-line prompt change will move it again. The comment says 'about USD 0.3031 to USD 0.3046', while the fixup report says 0.3033 to 0.3045.",
  "Carried over: the SDK PreToolUse refusal's step line names no path, and there is no large-tree test for `status() -z -uall`."
 ],
 "evidence": "Reviewed /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/wt-sbx at 6932c200 against base 91871cf8 and the previous head 984fc809. I changed no file there: `git status --short` is empty and HEAD is unchanged. All work was done in the temp worktree rev114b-wt, now removed with `git worktree remove --force` plus prune. Logs and probes are in /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/rev114b/. Every run was under flock /tmp/frbench/heavy.lock with TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp.\n\n(a) HEAD fast-forwards from the base: 13 linear commits, no merges. I read every changed line in the 4 fixup commits: tree-paths.ts writeFileInFolder and isGitFolderName, tools.ts, contain.ts, git.ts addAll/nestedByKind, the tests and the docs.\n\n(b) Red first:\n- Item 1: only the stream regex reverted. 6 failed for the right reason: `.git::$INDEX_ALLOCATION` read false, and the hooks, write_file and writeWorktreeFile did not refuse (red1.log).\n- Item 2: tools.ts and contain.ts reverted to 984fc809. Both swap tests failed with .git/config holding the filter (red2.log).\n- Item 3: git.ts reverted. Both submodule tests failed: the pointer stayed at v1 and the removal was dropped (red3.log).\n- Gap: with the walk forced to by-path on Linux, the swap tests and the container case still pass (must-fix 1). My exchange probe beats the by-path walk 3 of 3 and does not beat the anchored walk.\n\nGreen at HEAD:\n- 9 unit files (tree-paths, security-hooks, git, sandbox-contain, sandbox-fake, try-run, security-sdk, pr-executor, folder-git-fsmonitor): 211 passed, 1 skipped (head-unit.log).\n- budget-pause, executor-brief, hooks: 109 passed. The 3 re-pinned UI files: 136 passed.\n- Real docker: I started my own dockerd at /tmp/frbench/sbx-dk-r2, because the one I had found was taken down by its owner mid-review. Images came from mirror.gcr.io. Run with FORERUNNER_HELPER_CONTAINER_REQUIRED=1: sandbox.integration 7 of 7 RAN, including the swap and husky cases; sandbox-git-run's container case and SDK case RAN; the 1 skip is the required-engine guard (int-head-v.log). I stopped that dockerd by its pid (30296), confirmed no process was left, and removed its folder.\n\n(c) Regressions:\n- Callers checked: write_file's root comes from allowedPaths, which are the worktree and the helpers folder.\n- Errors of the enter step: open with O_DIRECTORY|O_NOFOLLOW on a link gives ENOTDIR, which is retried.\n- addAll: update-index on a gitlink reads only the submodule's HEAD.\n- Windows rules are covered by the tree-paths tests.\n- Found: the FIFO event-loop block and the false refusal through an absolute link to the root (both nits).\n\n(d) Docs: ADR 0126, the ADR 0007 amendment, sandbox.md, security.md, runtime.md, capabilities.md, platform-notes.md, BLOCKERS, U-114 (steps 1-15) and CHANGELOG now scope the closure to Linux and name the macOS/Windows race, Claude Code's tools and the case-insensitive gap. The remaining false sentences are must-fix 2. docs:check ok (50 files), docs:links ok (219 files), typecheck ok.\n\n(e) No versioned prompt changed in the fixup.\n\n(f) All 13 commits:\n- each has exactly one BEGIN SSH SIGNATURE;\n- each message, with trailing blank lines stripped, ends with exactly the Co-Authored-By and Claude-Session lines;\n- `git interpret-trailers --parse` finds only those two;\n- no model identifier appears elsewhere in the diff or the messages.\n\n(g) `pnpm -C wt-sbx lint`: 'Checked 2269 files in 5s. No fixes applied.', exit 0, 0 warnings (lint.log)."
}

## journal line 23

Fixup round 2 is done on fix/sandbox-git-ro in /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/wt-sbx. Both must-fix items and seven nits are fixed in three signed commits. Every container case ran on the private dockerd; none was skipped. Nothing was pushed.

HEAD: 2c39d9ea0c9ffcbcbc045c555b347be39df5fe27

git log --oneline 6932c200..HEAD
2c39d9ea docs: a file tool's refusal of .git is by path, and only Forerunner's two writers on Linux hold against a link swapped while they write (U-114)
443383e6 platform, runtime: a file tool's write refuses a named pipe at once, follows a link to its own folder, and reads .git through HFS+'s ignored code points (U-114)
26e45bc6 test: a real folder exchanged with a link to .git never lets a file tool's write into .git on Linux; a walk by path does (U-114)

Each commit has an SSH signature block (commit -S) and ends with exactly the two required trailer lines. I could not verify the signatures here because this container has no ssh-keygen.

Evidence logs are in /tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/sbx-evidence/fix2/.

MUST-FIX 1: a real folder exchanged with a link to .git
- New cases. `sub` is a real folder and `other` is a link to .git. The two are swapped in one step (renameat2 with RENAME_EXCHANGE, through python3) while each writer is asked 400 times for sub/config.
  - packages/runtime/test/security-hooks.test.ts, describe "U-114: a real folder exchanged with a link to .git while a file tool writes" (Linux only), 3 cases:
    - writeFileInFolder with `anchored: false` (the walk by path that macOS and Windows use) writes .git/config.
    - write_file writes the real folder or refuses, never .git.
    - writeWorktreeFile (the sandbox's writer) does the same.
  - packages/runtime/test/sandbox.integration.test.ts: "while a command in the container keeps exchanging a real folder with a link to .git, write_file and the sandbox's writer never write .git; a walk by path does". The exchange runs from a command left running in the container, and the same case also shows the `anchored: false` walk landing in .git.
- Red: with the anchored walk switched off in tree-paths.ts (patch in mutation-unanchored.diff; original file kept as tree-paths.before-mutation.ts):
  - item1-unit-red-mutation-1.log, -2.log and -3.log all exit 1. In each, both writer cases fail with the filter in .git/config.
  - item1-int-red-mutation.log: the container case fails the same way on Docker 29.9.3 (it ran).
- Green:
  - item1-unit-green-1.log, -2.log and -3.log: 5 of 5 each.
  - item1-int-green.log: the container case passes and ran.
  - Commit 26e45bc6 on its own is also green: c1-unit.log (37 passed, 1 skipped), c1-int.log (8 of 8 on docker), c1-biome.log and c1-tsc.log are clean.
- The docs cite these cases: security.md, the BLOCKERS row, ADR 0126 item 1, sandbox.md, platform-notes.md and the U-114 Tests list.

MUST-FIX 2: the docs no longer claim file tools can never write .git
The new wording matches What stays open:
- security.md line 39: the refusal is a check by path. Against a swapped link only write_file and the sandbox's writer hold, and only on Linux; the exchange cases are cited. Claude Code's Write, Edit, MultiEdit and NotebookEdit, and macOS/Windows, still land in .git, including with Docker on Linux.
- ADR 0007: the "never write a git folder" sentence now says "are refused a path in a git folder, by path everywhere, and against a link a command swaps while they write only Forerunner's own two writers on Linux, not on macOS and Windows and not Claude Code's own file tools". The closure claim is qualified to the run's commands.
- BLOCKERS row 42 has the new title "A run's command, or a file tool's write a command redirects, writes its folder's git (U-114, opened 2026-12-15)".
- ADR 0126 item 1 heading is now "A run's file tools are refused a path in a git folder ..., by path everywhere; against a link swapped while they write, only Forerunner's own two writers on Linux hold". The body of item 1, item 3 and item 4 were adjusted to match.

NITS FIXED
1. Named pipe (FIFO) freezing the daemon. The last open now uses O_NONBLOCK, so with no reader it fails with ENXIO, and an fstat check refuses anything that is not a plain file as refuse("special").
   - write_file now says "<path> is not a plain file (a named pipe, a socket or a device), so nothing was written to it."
   - The sandbox's writer says "not a plain file: a named pipe, a socket or a device".
   - The try's driver is "not tried", and the review says why.
   - Red in nits-red.log: write_file blocked 3038 ms and then failed with EINVAL from ftruncate; the try-run case blocked 3045 ms.
   - Green: each is refused in under 2 s (security-hooks pipe case, and the new try-run.test.ts describe "a named pipe the run left at the try's driver path never stops the daemon (U-114)").
2. An absolute link to the folder itself is no longer refused as outside. Red: "path outside the worktree: here/through-here.txt". Green: both writers write through it, and here/.git/config is still refused.
3. HFS+ ignored code points. isGitFolderName removes U+200C–U+200F, U+202A–U+202E, U+206A–U+206F and U+FEFF before matching, as git's is_hfs_dotgit does. U+200B stays a name of its own.
   - Red: the tree-paths true-list, the hooks INTO_GIT case, write_file's own check, and the sandbox writer's .git case.
   - Green: tree-paths.test.ts, plus the INTO_GIT and gitState hfs entries in security-hooks.
4. Podman machine on Windows is now named next to Docker Desktop wherever `/work/.GIT` is not tried yet: ADR 0126, ADR 0007, sandbox.md, BLOCKERS, U-114 (open list and check steps 12 and 13) and CHANGELOG.
5. The wrong test name is corrected. BLOCKERS and ADR 0126 now cite security-hooks "a link swapped on the way" and "a real folder exchanged with a link to .git", and sandbox.integration "while a command in the container keeps swapping a link to .git" and "keeps exchanging a real folder with a link to .git".
6. The exchange cases need python3 on the Linux unit job; platform-notes.md now says so.
7. The maintainer docs touched for the changed modules are platform-notes.md, runtime.md, sandbox.md and security.md. UPDATE-LOG U-114 and CHANGELOG were updated too.
- Red for nits 1–3: nits-red.log (8 failed at 6932c200 with the new tests). Green: nits-green.log (59 passed, 1 skipped).

FINAL CHECKS
These ran under the lock with TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp, on the final tree (identical to HEAD):
- final-unit.log: tree-paths.test.ts, security-hooks.test.ts and try-run.test.ts all passed, 59 passed and 1 skipped. The skip is the existing Windows-only case at security-hooks.test.ts:180.
- final-int.log: sandbox.integration.test.ts with DOCKER_HOST set to the private dockerd. The engine detected docker 29.9.3; 8 of 8 passed and none was skipped, so every container case RAN, including the swap and exchange cases.
- lint.log and lint-head.log: exit 0, "Checked 2269 files ... No fixes applied.", with no "Found N warning" line, so 0 warnings. Two Biome format and import-order errors in the new test code came up first and were fixed with biome --write.
- typecheck.log: exit 0.
- docs-check.log and docs-check-head.log: ok (50 files) against origin/claude/nifty-knuth-f9udt0.
- docs-links.log and docs-links-head.log: ok (219 files).

The private dockerd (pid 6205 from F/docker.pid) was stopped by that pid; its log ends "Daemon shutdown complete". No mounts were left, and /tmp/frbench/sbx-dk-f2 is removed.

NITS LEFT FOR THE HAND-OVER LIST
- Submodule or nested repository left out of the pull request, and the hidden gitlink bump: already named open. It needs its own design for what the pull request should carry.
- The by-path walk on macOS and Windows, and Claude Code's own Write after the hooks: named open (BLOCKERS, ADR 0126 What stays open). Those systems have no /proc/self/fd to anchor the walk on, and the SDK's write is Claude Code's own code, which Forerunner cannot reach. The exchange case now proves the gap.
- The step line for an SDK tool_denied event names no path (carried): it needs its own change to how that line is built and a test at the session log. It is outside the write path this round changed.
- No large-tree test for status() -z -uall against the 512 MB limit (carried): the overflow path needs over 512 MB of status output, which is impractical in a unit run.
- Docker Desktop (and Podman machine) on Windows/macOS reading `.GIT` in any capitals: this cannot be tried on Linux. It stays named open with the owner's check-in-the-app walk.
- The helper-budget comment in apps/ui/test/real-daemon-helpers.test.ts (budget 304_000; the comment says USD 0.3031–0.3046, the earlier fixup report said 0.3033–0.3045). The pinned budget lies inside both windows, so the test is right either way; only the comment's edges differ. Settling the true edges needs a re-measured sweep through the real daemon (UI suite), and the file is outside U-114.

Changed files (all in the worktree):
- Code: packages/platform/src/tree-paths.ts, packages/runtime/src/daemon/tools.ts, packages/runtime/src/sandbox/contain.ts.
- Tests: packages/platform/test/tree-paths.test.ts, packages/runtime/test/security-hooks.test.ts, packages/runtime/test/sandbox.integration.test.ts, packages/runtime/test/try-run.test.ts.
- Docs: docs/maintainers/{security,sandbox,platform-notes,runtime}.md, docs/decisions/0126-a-runs-git-folder-is-read-only.md, docs/decisions/0007-sandbox.md, docs/status/BLOCKERS.md, docs/status/UPDATE-LOG.md, CHANGELOG.md.
