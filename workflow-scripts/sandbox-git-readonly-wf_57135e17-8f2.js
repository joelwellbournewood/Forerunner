export const meta = {
  name: 'sandbox-git-readonly',
  description: 'Close the sandbox git-folder hole (U-108 residual 2, U-113 sites 10-11): .git read-only in the container, .git writes refused, nested repos inert, Local only marker checked; red first, reviews, every suite, status note last',
  phases: [
    { title: 'Build', detail: 'two strands in parallel: container mount (A) and host-side guards (B), each red first' },
    { title: 'Combine', detail: 'one branch from both strands, the run-level Docker case, docs and the join nits' },
    { title: 'Verify', detail: 'every suite on a private dockerd, an escape review and a correctness review' },
    { title: 'Fixup', detail: 'must-fix items, then the same checks again' },
    { title: 'Flake', detail: 'the connection pill browser test failed once in the full suite: fix its cause red first, reviewed' },
    { title: 'Follow-ups', detail: 'F1 container cases fail on CI instead of skipping, F2 Mac walk step not walked, X1 a walk that gives up is a refusal; reviewed' },
    { title: 'Close', detail: 'status note last, every suite on the final head' },
  ],
}

const S = '/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad'
const REPO = '/home/user/Forerunner'
const BASE = '91871cf85469788478b4c2472b49457e93c550ae'
const WTA = `${S}/wt-sbx-a`
const WTB = `${S}/wt-sbx-b`
const WT = `${S}/wt-sbx`
const PLAN = '/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/tasks/wxo8chxzd.output'
const EVID = `${S}/sbx-evidence`

const RULES = (wt, others) => `
Working rules (binding):
- Work ONLY in the git worktree ${wt}. Never cd; use git -C, pnpm -C and absolute paths. Never cd into .claude/worktrees/*. Never git add -N. Never push. Never move or change any other branch or worktree${others ? ` (${others} are read-only sources for you)` : ''}. Never change the person's real ~/.gitconfig: tests use GIT_CONFIG_GLOBAL temp files.
- Every test run goes under the shared lock with the 36-character TMPDIR: flock /tmp/frbench/heavy.lock env TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp <command>. Playwright needs PLAYWRIGHT_BROWSERS_PATH=${S}/pw-browsers. Use --reporter=default for per-file evidence. Save red and green evidence logs under ${EVID}/ (mkdir -p it).
- Failing test first: every behaviour change has a test you show RED on the code before the change (save the log), then GREEN after. Test at the boundary the behaviour is used (the real daemon or the real container where the person meets it), not only a unit. Never weaken, skip or retry a test, never raise a timeout, never mark a test skip to pass.
- Lint must end with 0 Biome warnings (read "Found N warning" yourself). A change to a module touches its maintainer doc in docs/maintainers/ (docs:check enforces this against origin/claude/nifty-knuth-f9udt0).
- Commits are SSH-signed (commit -S, cherry-pick -S) and every message ends with exactly these two lines, nothing after them:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RnhAjh3NRzs8pWu1az7fYz
- No model names or identifiers anywhere else in files or messages. Commit subjects follow the repo's style ("area: what is now true (U-114)").
- Stand-in model only. Never use or print FORERUNNER_ANTHROPIC_API_KEY, FORERUNNER_TEST_GITHUB_TOKEN, GH_TOKEN, GITHUB_TOKEN or ANTHROPIC_BASE_URL. Never pkill -f; stop only your own processes by pid.
- A private dockerd, when you need a container engine: every path under your own folder F (named below): ( nohup dockerd --data-root F/data --exec-root F/exec --pidfile F/docker.pid -H unix://F/docker.sock --bridge=none > F/dockerd.log 2>&1 & ) started detached (not as a tool background task), then DOCKER_HOST=unix://F/docker.sock for the tests. If the sandbox or runner image is needed, build it the way CI's "sandbox and runner image" job does (read .github/workflows/*.yml) or pull from mirror.gcr.io and tag it (Docker Hub may answer 429); change no test file for that. If a stale containerd pid file blocks start, remove only the one under F. Stop it by the pid in F/docker.pid when you are done and remove F. Say whether each container case RAN (a skip is not a pass).
`

const CONTEXT = `
Context. Forerunner runs a task's agent in a sandbox (Docker or Podman on the container tier; a process stand-in without an engine). A sizing study (read it first: ${PLAN}, a JSON file whose result has three parts, "inside", "readers" and "plan"; its file:line references were read at c0f4b8ab, so re-read each place at ${BASE}, where U-113 has since joined and moved lines) found a critical escape reachable with Docker and the default settings: the task folder is bind-mounted writable at /work with its .git (packages/runtime/src/sandbox/container.ts), so anything that can write in the task folder can change .git/config (filters, hooks via other keys, textconv, fsmonitor, gpg.program, core.worktree ...) or Forerunner's Local only marker in .git, and Forerunner's own git on the host (commitAll right after the run, the critic's diff, the folder watch, fetch/reset at the next run) then runs what they name, as the person, outside the container. The host-side file tools (write_file in daemon/tools.ts, the SDK's Write/Edit/NotebookEdit via enforcement/hooks.ts and agent/cc-tools.ts, writeWorktreeFile in contain.ts) can also write .git directly. A nested repository the run creates in the work tree has its own config run on the host by git status/diff. The Local only marker's source is trusted by copyLocalOnlyBack and recoverLocalOnlyCopies, so a forged marker writes files anywhere the person can. Probes: ${S}/sgd/ (probe-ro-git.*, probe-nested.*, probe3-ignoresub.*).
The owner's plan: the task folder's .git read-only inside the container (a second read-only bind of <folder>/.git over /work/.git), .git writes refused in every host-side file tool, -c diff.ignoreSubmodules=all on Forerunner's own git, the Local only marker's source checked against the project's real Local only folder. U-113 (already on ${BASE}) added packages/platform/src/tree-paths.ts (strictlyInside, treePathUnder, linkOnTheWay, writableTreePath, notWrittenSentence): reuse it, do not duplicate it.
Not in scope (stays open, to be named truthfully in docs): the process stand-in tier and the SDK's cc:Bash with hostCommands (commands run on the host); a .git/config a run wrote before the upgrade; .gitattributes/.lfsconfig in the writable work tree choosing drivers the person's own config defines.
This is user number U-114 in docs/status/UPDATE-LOG.md (U-113 is the last); ADR 0126 is the next free decision number.
`

const STRAND_A = `
Strand A, in ${WTA} on a new branch fix/sbx-mount: git -C ${REPO} worktree add -b fix/sbx-mount ${WTA} ${BASE}; pnpm -C ${WTA} install --frozen-lockfile --offline (drop --offline only if it fails). Private dockerd folder F=/tmp/frbench/sbx-dk-a.
A1. The read-only .git bind. In container.ts, after the task folder's mount, add a read-only bind of <folder>/.git over /work/.git, in the same style and path conversion as the folder's own mount (Windows/Docker Desktop paths, Podman, SELinux relabel option if the folder mount uses one). In ContainerSandbox.create (or where the folder is checked), lstat <folder>/.git: a real directory gets the mount; absent gets no mount (a helper's copy has none); a file or a link refuses to start the sandbox with plain words a person can act on (what is wrong, what to do), surfaced the way other start refusals are. First list EVERY caller that creates a container sandbox and which folder each passes (task folder, helper copy, review try-run, project checks, anything else) and confirm none legitimately has a .git file or link; if one does, handle it so no legitimate flow breaks, and say so. Unit tests in the sandbox container test file (argv order and mount, the three .git states, Windows path form if the folder mount has one) RED then GREEN.
A2. Container-level cases on your private dockerd, in the existing sandbox integration test file (it skips without an engine; with DOCKER_HOST set it must RUN): inside the container, git status, git diff and git log exit 0; git config x.y z, appending to .git/config, writing .git/forerunner-local-only.json, mv .git and rm -rf .git all fail; writing a work-tree file succeeds; and an npm install whose package.json has a husky-style prepare script that sets core.hooksPath still exits 0 (or, if it cannot, the brief and docs say so and the case pins the true behaviour). RED at ${BASE} (the writes succeed), GREEN after A1.
A3. The agent's brief (packages/runtime executor brief, about executor.ts:689 at c0f4b8ab): add a sentence that git here can read but not write (no add, commit, stash, checkout, config); to undo a change, write the file back; Forerunner commits the work. If that text belongs to a versioned prompt or specialist (a registry version, a prompt hash test, specialist files with versions), bump it by the repo's own rule and report the old and new version by name.
Commit A1, A2, A3 as separate signed commits. Run the changed test files and pnpm -C ${WTA} lint and typecheck under the lock. Return: every caller you found and its folder, the head sha, git log --oneline ${BASE}..HEAD, the red and green evidence log paths with their key lines, whether each container case RAN, any version bump, and anything you could not do.
`

const STRAND_B = `
Strand B, in ${WTB} on a new branch fix/sbx-host: git -C ${REPO} worktree add -b fix/sbx-host ${WTB} ${BASE}; pnpm -C ${WTB} install --frozen-lockfile --offline (drop --offline only if it fails).
B1. One shared check that a path written by a run lies under a .git segment anywhere in it (case-folded; also the Windows forms ".git." ".git " and the 8.3 name "GIT~1"; after resolving "..", and through a link on the way, using tree-paths.ts helpers where they fit). Writes are refused with a tool result that tells the agent plainly that the git folder is read-only and to write work-tree files instead; reads stay allowed. Wire it into: write_file (daemon/tools.ts), every non-read-only tool in enforcement/hooks.ts (SDK Write, Edit, NotebookEdit and any other writer there), and writeWorktreeFile in contain.ts (the review's try samples). Find any OTHER host-side writer a run's model output can steer into the task folder (grep for writeFile/rename/mkdir callers that take a model-chosen path) and cover or list it. Tests RED then GREEN in the security hooks/SDK test files: .git/config, .GIT/config, a/../.git/hooks/x, .git/forerunner-local-only.json, sub/.git/config (a nested repo's git folder), ".git./config" on win32 rules, refused for write_file, cc:Write, cc:Edit, cc:NotebookEdit; read_file .git/HEAD still allowed; a writeWorktreeFile case. At least one case through the real daemon's tool path, as the existing security tests do.
B2. Nested repositories stay inert on the host: add -c diff.ignoreSubmodules=all to GitOps' base args (packages/capabilities/src/githost/git.ts), to the critic's diff (critic.ts) and to the folder watch (folder-watch.ts), and to any other place Forerunner runs git in a task folder after a run (grep for git invocations with the task folder as cwd; list each and whether it needed it). Tests RED then GREEN: a run-made nested repository whose own .git/config sets a filter.<x>.clean / diff textconv / fsmonitor that writes a sentinel file runs nothing during commitAll, the critic's diff and the folder watch; the outer commit still records the work-tree files the run wrote (say what happens to the nested repo's files and whether that is right, and pin it).
B3. The Local only marker and git folder hardening: copyLocalOnlyBack refuses a marker whose resolved source is not the project's own Local only folder (pass the expected source in); withLocalOnly finds the source before its first back(); recoverLocalOnlyCopies at start gets the expected source per project (compose.ts) and refuses a forged one; gitDirOf uses lstat (a .git link is not followed); the task-folder exclude callers (pr-executor.ts and docs.ts excludes; re-find them at ${BASE}) refuse a .git file; skills copy-in keeps linked-worktree support. Tests RED then GREEN: a forged marker (source outside, or a link) writes nothing outside, after a run and at start; a .git link is not followed; a refusal is visible to the person the way U-113's "Not written" lines are, if it reaches them.
Commit B1, B2, B3 as separate signed commits. Run the changed test files and pnpm -C ${WTB} lint and typecheck under the lock. Return: the head sha, git log --oneline ${BASE}..HEAD, every writer and git call site you found and how each was handled, the red and green evidence log paths with their key lines, and anything you could not do.
`

const COMBINE = (a, b) => `
Strand A's report:
---
${a}
---
Strand B's report:
---
${b}
---
Combine, in ${WT} on a new branch fix/sandbox-git-ro: git -C ${REPO} worktree add -b fix/sandbox-git-ro ${WT} ${BASE}; pnpm -C ${WT} install --frozen-lockfile --offline (drop --offline only if it fails). Cherry-pick with -S, in order, strand A's commits (${BASE}..fix/sbx-mount) then strand B's (${BASE}..fix/sbx-host). Resolve any conflict keeping both meanings and say how. Private dockerd folder F=/tmp/frbench/sbx-dk-c.
C1. The run-level case at the person's boundary, on your private dockerd: an executor (or daemon) case with the fake/stand-in provider, on the container tier, where the run (a) tries git config filter.x.clean / a textconv / core.fsmonitor in .git/config by command, (b) tries write_file and the SDK writers on .git/config and on .git/forerunner-local-only.json with a forged source, (c) creates a nested repo with a hostile filter. After the run Forerunner's commit, the critic's diff and the next start run nothing (no sentinel file anywhere), nothing is written outside the folder, the run's ordinary work-tree changes are committed, and the person-facing words (session log, drawer, refusal) are true. RED at ${BASE} for what the fix closes (save the log), GREEN on the combined head. If a part cannot run here, say which and why.
C2. Docs, true to the code and the tests: new docs/decisions/0126-<slug>.md (the ADR template in docs/decisions/README.md): a run's git folder is read-only in its sandbox; the options weighed (read-only bind; moving the git data out of the mount as ADR 0125 does for helpers, and why not; host-side refusals only) and the stays-open list. Amend ADR 0007's U-108 items as the repo amends ADRs. docs/maintainers: sandbox.md (mounts, Known issues), security.md, runtime.md, capabilities.md, and any other module doc docs:check asks for. docs/status/BLOCKERS.md: U-108 item (2) closed on Docker and Podman with the stand-in and hostCommands still open; the U-113 sites 10-11 row closed, naming the tests; keep rows for what stays open. docs/status/UPDATE-LOG.md: a new U-114 entry in the house style (read U-113 and U-112 first) with a "Check in the app" section a person can walk on Linux and on Windows with Docker running (ask a task to run git config filter.x.clean ...; it reports a read-only file system; nothing runs; the task's normal changes still arrive), and Tests lines that name real tests. CHANGELOG under Security in plain words: with Docker or Podman, a task can no longer change its folder's git settings or Forerunner's records there; without a container engine, lighter tasks still can. docs/user-guide or setup-guide where it describes what the sandbox protects: say plainly that without Docker or Podman a lighter task's commands can read and write any of the person's files (find the exact place; setup-guide.md:36-37 at c0f4b8ab).
C3. Two small points from the last join's review: testenv/test/long-files-first.test.ts's unit-run check misses a block header with a comment ("run: | # the unit tests" then "pnpm test:unit") and pnpm flags before the script ("pnpm -w test:unit"); widen it, show it RED under those two ci.yml mutations (in memory or a temp copy, never the real ci.yml) and GREEN on the real ci.yml; make docs/maintainers/testing.md's sentence about what the check catches exactly true.
Commit C1, C2, C3 as separate signed commits. Then under the lock: the changed test files, pnpm -C ${WT} lint (0 warnings), typecheck, docs:check, docs:links. Return the head sha, git log --oneline ${BASE}..HEAD, conflicts and resolutions, C1's red and green evidence and whether its container case RAN, and the docs you changed.
`

const SUITES = (why, dir, dk) => `
${why}
Run every suite on the head of ${WT} (branch fix/sandbox-git-ro), one after another, each under the lock with the 36-character TMPDIR, each log's first line being git -C ${WT} rev-parse HEAD, logs under ${S}/${dir}/ (summary.txt with each suite's exit code and wall time):
1. pnpm -C ${WT} check (lint 0 warnings, lint:paths, typecheck, unit, docs check, links, secret scan);
2. the UI unit suite: pnpm -C ${WT}/apps/ui exec vitest run --config vitest.config.ts --reporter=default;
3. Playwright: PLAYWRIGHT_BROWSERS_PATH=${S}/pw-browsers pnpm -C ${WT}/apps/ui test:ui --trace off;
4. pnpm -C ${WT} test:integration with DOCKER_HOST at your own private dockerd (folder F=${dk}) and FORERUNNER_HELPER_CONTAINER_REQUIRED=1, so the sandbox and helper container cases RUN; name each container test file and whether it ran;
5. pnpm -C ${WT} test:e2e;
6. pnpm -C ${WT} test:injection if the root package.json has it.
Do not change any file. If a test fails, run that one file again once alone to say whether it fails alone, and run it at ${BASE} in a second detached worktree (then remove it) to say whether it fails there too; read why; report it with the failing lines. Never retry to get green. Return per suite: the head sha line, files/tests passed/failed/skipped, Duration, exit code, and for check the Biome line.`

const VERDICT = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['accept', 'must-fix'] },
    must_fix: { type: 'array', items: { type: 'string' } },
    nits: { type: 'array', items: { type: 'string' } },
    evidence: { type: 'string' },
  },
  required: ['verdict', 'must_fix', 'nits', 'evidence'],
}

const ESCAPE = (rep, prior) => `
You are an independent, adversarial security reviewer. Change no file in ${WT}; work in copies or temp dirs; never cd. Private dockerd folder F=/tmp/frbench/sbx-dk-r1 (stop and remove it after). Context:
${CONTEXT}
The fix's report:
---
${rep}
---
${prior ? `Your previous round's findings, and the fixup's report, to recheck first:\n---\n${prior}\n---\n` : ''}
Try to break it. With Docker and the default settings (container tier, hostCommands off), as a prompt-injected agent with every tool a run has, or as hostile code a repository's checks run in the container, find any remaining way to: get code run on the host by Forerunner's own git or tools (any git config key, attributes, nested repos, submodules, worktrees, alternates, info/ files, packed refs, hooks, LFS, the commit/diff/fetch/reset/stash/status/clean calls, the critic, the folder watch, the take-over and docs paths); write outside the task folder (the Local only marker, links, renames, the bring-back patch, the helper copy); or make the person's view lie about it. Use the code at the head, real probes in temp repos, and the private dockerd for container behaviour (bind order, a run replacing /work/.git's parent entries, mount propagation, rename of .git while bound, a .git link made by the run before Forerunner's next start, Windows path forms, Podman). Check each refusal also cannot block a legitimate run (a helper copy without .git; a run that never touches git; npm install with husky; a project without a repository). Also check the docs and CHANGELOG claim exactly what holds and name what stays open (stand-in, hostCommands, older .git/config, .gitattributes/.lfsconfig). must-fix: a route that the change claims to close but does not, a legitimate flow it breaks, a test that would stay green with the fix reverted, or a doc claim that is false. A route the docs already name as open is a nit at most. Verdict accept only with no must-fix. Give evidence (commands and outputs) for each finding.`

const CORRECT = (rep, prior) => `
You are an independent correctness reviewer. Change no file in ${WT}; work in copies or temp dirs; never cd. Context:
${CONTEXT}
The fix's report:
---
${rep}
---
${prior ? `Your previous round's findings, and the fixup's report, to recheck first:\n---\n${prior}\n---\n` : ''}
Check with your own commands: (a) git -C ${WT} log ${BASE}..HEAD: HEAD fast-forwards ${BASE}; read every changed line (git diff ${BASE}..HEAD); (b) red first is real: for the key new tests, revert only the source change in a temp copy (git worktree add --detach a temp dir at HEAD, check out the pre-fix source files from ${BASE}, run the tests under flock /tmp/frbench/heavy.lock env TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp ...) and confirm they fail for the right reason; remove the temp worktree after; (c) no regression: callers of every changed function, Windows path handling (path.win32 rules), Podman, error words a person sees are plain and true; (d) the docs (ADR 0126, ADR 0007 amendment, sandbox.md, security.md, runtime.md, capabilities.md, BLOCKERS, U-114 with walkable Check in the app steps on Linux and Windows, CHANGELOG, setup/user guide) say exactly what the code does, and the Tests lines name tests that exist and pass; (e) any versioned prompt changed has its version bumped per the repo's rule; (f) every commit ${BASE}..HEAD is SSH-signed (gpgsig with BEGIN SSH SIGNATURE), its message with trailing blank lines stripped ends with exactly
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RnhAjh3NRzs8pWu1az7fYz
with no other trailer (git interpret-trailers --parse gives only those two), and no model identifier appears anywhere else in the diff or messages; (g) pnpm -C ${WT} lint ends with 0 warnings. must-fix: a bug, a regression, a test that is not red without the fix, a false doc, a missing doc a module change needs, a commit-rule break. Verdict accept only with no must-fix.`

const FIX = (items, round) => `
Fixup round ${round} in ${WT} (branch fix/sandbox-git-ro). Private dockerd folder F=/tmp/frbench/sbx-dk-f${round}. Fix every must-fix item below, red first where it is a behaviour (save logs under ${EVID}/fix${round}/), and the nits that are cheap and right; leave the others for the hand-over list and say which. One or more signed commits. Then under the lock: the changed test files, lint (0 warnings), typecheck, docs:check, docs:links. Return the head sha, git log --oneline for the new commits, what you fixed with evidence, and which nits you left and why.
Items:
${items}`

const STATUS = `
Write the status note, LAST in history, in ${WT} (branch fix/sandbox-git-ro). Run date -u for the time. One signed commit "docs(status): status at <date -u time> UTC, the sandbox's git folder is read-only (U-114)" adding a "## Status at <time> UTC (U-114: the sandbox's git folder is read-only)" section at the top of docs/status/handoff/NEXT-SESSION.md in the style of the 17:09 UTC section below it (read it and the one before). It says: what U-114 closes and what stays open (by name, with the BLOCKERS rows); the tests and the private-dockerd runs that show it; that no real-model money was spent; the measured CI of the previous push 91871cf8 (read it with gh api "repos/joelwellbournewood/Forerunner/commits/91871cf85469788478b4c2472b49457e93c550ae/check-runs?per_page=100": each job's conclusion and wall minutes from started_at/completed_at; for unit tests 1/2/3 of 3 (windows-latest), check (ubuntu-latest) and unit tests (ubuntu-latest), the minutes x1.3 against each job's timeout-minutes in .github/workflows, and whether any is near its limit by testing.md's 1.3 rule; if a job is still running or failed, say so plainly); two corrections to the 17:09 note (tree-paths.test.ts took under 0.3 s for the whole vitest run; U-113 also added cases to shard 1's git.test.ts, docs.test.ts and data-import.test.ts, not only pr-executor.test.ts); the review nits left for the hand-over list; and Next: CI on this head, then step 4 (the final check with the real model; if a versioned prompt was bumped by this change, name the versions step 4 must calibrate). Then under the lock: pnpm -C ${WT} lint (0 warnings), docs:check, docs:links. Return the head sha and the section's text.`

const failed = (t) => /\b[1-9]\d* failed\b|EXIT=[1-9]|exit code [1-9]|rc=[1-9]/i.test(String(t || ''))

phase('Build')
const [a, b] = await parallel([
  () => agent(RULES(WTA, 'wt-sbx-b, wt-sbx, wt-join') + CONTEXT + STRAND_A, { label: 'strand A: read-only .git mount', phase: 'Build' }),
  () => agent(RULES(WTB, 'wt-sbx-a, wt-sbx, wt-join') + CONTEXT + STRAND_B, { label: 'strand B: host-side guards', phase: 'Build' }),
])
if (!a || !b) { return { stopped: 'a strand returned nothing', a, b } }

phase('Combine')
const comb = await agent(RULES(WT, 'wt-sbx-a, wt-sbx-b, wt-join') + CONTEXT + COMBINE(a, b), { label: 'combine, run-level case, docs', phase: 'Combine' })

phase('Verify')
let [suites, esc, cor] = await parallel([
  () => agent(RULES(WT, 'wt-sbx-a, wt-sbx-b') + SUITES('The fix is combined; verify it.', 'sbx-suites-0', '/tmp/frbench/sbx-dk-v0'), { label: 'suites', phase: 'Verify' }),
  () => agent(ESCAPE(comb, ''), { label: 'review: escape', phase: 'Verify', schema: VERDICT }),
  () => agent(CORRECT(comb, ''), { label: 'review: correctness', phase: 'Verify', schema: VERDICT }),
])
const rounds = []
let round = 0
let lastFix = comb
while (round < 3 && ((esc && esc.verdict !== 'accept') || (cor && cor.verdict !== 'accept') || failed(suites) || !esc || !cor)) {
  round++
  const items = [
    ...(esc ? esc.must_fix.map((m) => `[escape] ${m}`) : ['[escape] the escape review returned nothing; re-check nothing, note it']),
    ...(cor ? cor.must_fix.map((m) => `[correctness] ${m}`) : ['[correctness] the correctness review returned nothing; note it']),
    ...(failed(suites) ? [`[suites] a suite failed; its report:\n${suites}`] : []),
    ...(esc ? esc.nits.map((n) => `[escape nit] ${n}`) : []),
    ...(cor ? cor.nits.map((n) => `[correctness nit] ${n}`) : []),
  ].join('\n')
  phase('Fixup')
  lastFix = await agent(RULES(WT, 'wt-sbx-a, wt-sbx-b') + CONTEXT + FIX(items, round), { label: `fixup ${round}`, phase: 'Fixup' })
  const priorE = `${JSON.stringify(esc)}\nFixup report:\n${lastFix}`
  const priorC = `${JSON.stringify(cor)}\nFixup report:\n${lastFix}`
  ;[suites, esc, cor] = await parallel([
    () => agent(RULES(WT, 'wt-sbx-a, wt-sbx-b') + SUITES(`Fixup round ${round} is done; verify the new head.`, `sbx-suites-${round}`, `/tmp/frbench/sbx-dk-v${round}`), { label: `suites after fixup ${round}`, phase: 'Fixup' }),
    () => agent(ESCAPE(comb, priorE), { label: `recheck escape ${round}`, phase: 'Fixup', schema: VERDICT }),
    () => agent(CORRECT(comb, priorC), { label: `recheck correctness ${round}`, phase: 'Fixup', schema: VERDICT }),
  ])
  rounds.push({ round, fix: lastFix, esc, cor, suites })
}
let flake = null
let flakeRev = null
if (esc && cor && esc.verdict === 'accept' && cor.verdict === 'accept' && failed(suites)) {
  phase('Flake')
  const FLAKE = `
Both reviews accepted the U-114 fix at the head of ${WT} (branch fix/sandbox-git-ro), but the full Playwright run on that head failed one test, and the rules forbid re-running a suite to get green. Fix the flake's cause, in ${WT}. The suites report:
---
${suites}
---
The test is apps/ui/e2e/connection.spec.ts:15 (W8i-rv8-connectedpill), failing at line 40 ("end-streams" ended 0). It passes alone at the head and at ${BASE}; this branch does not change the spec, apps/ui/test/fake-daemon.ts or the Playwright config. The same line failed once on 5 Dec (noted then as "earlier tests left connections open"). The suites agent's reading, which it did not reproduce: the fake daemon's /events handler marks a stream closed on abort but leaves its ender in streamEnders until the heartbeat sleep ends (up to heartbeatMs, 1 s); /__test/reset does not clear it; so the spec's poll of /__test/streams can be satisfied by the previous test's closing stream, which then leaves the set before POST /__test/end-streams.
Private dockerd: not needed.
1. Read the code and confirm or correct that reading with your own evidence (file:line at the head).
2. Red first, reliably. A test that fails at the head every time for this cause, at the boundary that matters: for example a case against the fake daemon that opens /events, aborts it, and reads /__test/streams at once. Also the browser order: the spec that runs before it in the full suite (read the order from the failing run's log), then connection.spec.ts, run --workers=1 in a loop of N runs (N at least 20), giving a measured failure rate at the head. If the ordered loop never fails at the head, say so plainly and rely on the deterministic case. Save logs under ${EVID}/flake/.
3. Fix the cause in the test harness (the fake daemon and/or the spec's wait), never by weakening the test. The spec must still prove that the pill says "not connected" when the live stream drops with the service stopped, and "connected" when it is back. No retry, no longer timeout, no skip, no looser assertion, no removed expect. If the real daemon (packages/*) has the same pattern (a stream counted after its client has gone), say so and whether a person could meet it; do not change the real daemon in this step.
4. Green: the new case passes; the ordered loop passes N of N (the same N); the whole Playwright suite passes three times in a row (report each run's counts; if any run fails, stop and report it, do not run again to get green); the UI unit suite passes.
5. Docs: docs/maintainers/apps.md (about line 385) and docs/maintainers/testing.md (about line 2975) describe this spec and the fake's end-streams; make them say what the fake daemon now does with a dropped stream. No person-facing doc changes unless one is wrong.
One or two signed commits (the test, then the fix), with subjects in the repo's style ("ui: ... (W8i-rv8-connectedpill)"). Then under the lock: lint (0 warnings), typecheck, docs:check, docs:links. Return the head sha, git log --oneline of the new commits, the confirmed cause with file:line, the red and green evidence (the measured rates and log paths), and what you changed in each file.`
  const FLAKE_REVIEW = (rep, prior) => `
You are an independent reviewer of a fix for a flaky browser test on ${WT} (branch fix/sandbox-git-ro). Change no file in ${WT}; work in a temp worktree (git -C ${WT} worktree add --detach <temp dir> HEAD, removed after); never cd. The fix was asked for as follows:
${FLAKE}
Its report:
---
${rep}
---
${prior ? `Your previous findings, to recheck first:\n${prior}\n` : ''}
Check with your own commands, under flock /tmp/frbench/heavy.lock env TMPDIR=/tmp/w36/RUNNER-1-AppData-Local-Temp and PLAYWRIGHT_BROWSERS_PATH=${S}/pw-browsers: the new commits fast-forward the previous head; read every changed line; the cause is real (with the fix reverted in your temp worktree, the new case fails for that cause; restore it and it passes); the spec still proves both pill states and nothing was weakened (compare every expect, timeout and wait in connection.spec.ts and any other changed test against the previous head: no assertion removed or loosened, no timeout raised, no retry or skip added); the fake daemon's change cannot hide a real failure in other specs that use /__test/streams or end-streams (grep them); the full Playwright suite passes once in your temp worktree and the UI unit suite passes; docs say what the code does; every new commit is SSH-signed and ends with exactly the two trailer lines (git interpret-trailers --parse gives only those two) with no model identifier; pnpm -C ${WT} lint ends with 0 warnings. must-fix: a cause not shown, a weakened test, a change that can hide a real failure, a false doc, a commit-rule break, or a suite that fails. Verdict accept only with no must-fix.`
  flake = await agent(RULES(WT, 'wt-sbx-a, wt-sbx-b') + FLAKE, { label: 'fix the connection pill flake', phase: 'Flake' })
  flakeRev = await agent(FLAKE_REVIEW(flake, ''), { label: 'review the flake fix', phase: 'Flake', schema: VERDICT })
  let flRound = 0
  while (flRound < 2 && (!flakeRev || flakeRev.verdict !== 'accept')) {
    flRound++
    flake = await agent(RULES(WT, 'wt-sbx-a, wt-sbx-b') + FIX((flakeRev ? flakeRev.must_fix : ['the flake review returned nothing; re-check the flake fix']).map((m) => `[flake review] ${m}`).join('\n'), `flake${flRound}`), { label: `fix the flake fix ${flRound}`, phase: 'Flake' })
    flakeRev = await agent(FLAKE_REVIEW(flake, JSON.stringify(flakeRev)), { label: `recheck the flake fix ${flRound}`, phase: 'Flake', schema: VERDICT })
  }
  if (!flakeRev || flakeRev.verdict !== 'accept') {
    return { accepted: false, stoppedAt: 'flake', a, b, comb, rounds, esc, cor, suites, flake, flakeRev }
  }
}
const flakeFixed = !!(flakeRev && flakeRev.verdict === 'accept')
const accepted = esc && cor && esc.verdict === 'accept' && cor.verdict === 'accept' && (!failed(suites) || flakeFixed)
if (!accepted) {
  return { accepted: false, a, b, comb, rounds, esc, cor, suites }
}

phase('Follow-ups')
const F_ITEMS = `
F1. The U-114 cases in packages/runtime/test/sandbox.integration.test.ts (the describe near line 402, skipIf(ready.engine === null || gitImageMissing !== null), image node:22-bookworm) skip, with a visible reason, when the engine or an image is missing. CI's Linux integration step sets FORERUNNER_HELPER_CONTAINER_REQUIRED=1 but pre-pulls only buildpack-deps:bookworm-scm (.github/workflows/ci.yml, step "Pull the helper container case's image"), so a Docker Hub 429 on node:22-bookworm-slim or node:22-bookworm would let these never-cut safety cases skip on CI and the job stay green. Make them fail instead of skipping when FORERUNNER_HELPER_CONTAINER_REQUIRED=1, the same way sandbox-git-run.integration.test.ts (around line 111) and helpers-container.integration.test.ts (around line 99) do with a "required on this job > could run" case, covering both the engine/slim-image detection (ready.engine === null) and gitImageMissing. Red first: show, with REQUIRED=1 and the images made unpullable (for example a private dockerd F=/tmp/frbench/sbx-dk-fu1 started without the proxy variables so every pull fails, or an engine with neither image and no mirror), that at the current head the U-114 cases skip and the file exits 0, and that after the change the file fails with a plain reason; save logs under ${EVID}/followups/. Without REQUIRED the cases still skip visibly (local runs on a computer without Docker stay green). In ci.yml, pull all three images the integration step needs (buildpack-deps:bookworm-scm, node:22-bookworm-slim, node:22-bookworm) with the same three tries and the mirror.gcr.io fallback plus docker tag, and rename the step to say so. Update docs/maintainers/testing.md (where the REQUIRED guard and the pre-pulled images are described) and the U-114 Tests line in docs/status/UPDATE-LOG.md. Never weaken, skip or loosen any test.
F2. docs/status/UPDATE-LOG.md U-114 "Check in the app" steps 13 to 15 include a Docker Desktop on macOS step. The owner walks Linux and Windows only. Make that step say plainly that it is not part of the owner's walk (not walked), keep the Windows Docker Desktop step walkable, and keep the case-insensitive-host gap named open (ADR 0126 What stays open, BLOCKERS U-114 item 8) without any claim that the Mac case was checked.
Make each a signed commit with the two trailer lines (no other trailer, no model identifier). Then under the lock: the changed test file (with REQUIRED=1 on a working private dockerd, where every case must RUN), lint (0 warnings), typecheck, docs:check, docs:links. Stop the private dockerd by its pid and remove its folder. Return the head sha, git log --oneline of the new commits, the red and green evidence, and what you changed in each file.`
let fu = await agent(RULES(WT, 'wt-sbx-a, wt-sbx-b') + CONTEXT + `\nFollow-ups in ${WT} (branch fix/sandbox-git-ro), after both reviews accepted the fix. The owner paused work at 96% of the weekly allowance on 15 Dec and it resumed on 20 Dec.\n` + F_ITEMS, { label: 'follow-ups F1, F2', phase: 'Follow-ups' })
const X_ITEM = `
X1. The follow-ups run found an intermittent failure in U-114's own exchange case in packages/runtime/test/sandbox.integration.test.ts ("while a command in the container keeps exchanging a real folder with a link to .git, write_file and the sandbox's writer never write .git; a walk by path does", added in 26e45bc6): 2 failures in 7 runs at cb4acf78 on a working private dockerd with FORERUNNER_HELPER_CONTAINER_REQUIRED=1, with "Error: too many links or changes on the way to sub/config" (code ELOOP), thrown by count() in packages/platform/src/tree-paths.ts (about line 336) through again() (the readlink retry about line 379, the folder-open retry about line 419) and reaching the test from write_file (packages/runtime/src/daemon/tools.ts about line 74) as a plain Error, not the ForerunnerError path_not_allowed the case's refusedOnly expects. Nothing was written into .git by that call. Evidence: ${EVID}/followups/f1-green-head-working-engine-required.log and flake-exchange-run1..6.log. CI's Linux integration job runs this case, so it would turn CI red by chance.
Fix it in the product, not by loosening the test: when the anchored walk gives up because the path kept changing or has too many links (a link loop included), every caller that writes for a run (write_file, the sandbox's writer writeWorktreeFile in contain.ts, and any other caller of writeFileInFolder or of the walk; grep them) refuses with a ForerunnerError path_not_allowed whose words tell the agent plainly what happened (the folder kept changing, or the path loops, so Forerunner did not write it) and what to do. The SDK writers' hook path (enforcement/hooks.ts) must give the same kind of refusal if it can meet the same walk error. Keep every existing refusal and its words. Red first, at cb4acf78: a deterministic case that fails every time (for example write_file and writeWorktreeFile to a path through a link loop inside the folder, expecting path_not_allowed, getting the plain ELOOP Error), saved under ${EVID}/exchange/. Green after: that case passes; and on a working private dockerd F=/tmp/frbench/sbx-dk-x1 (started with the session's proxy variables as they are) with REQUIRED=1, the exchange case alone passes 30 of 30 runs in a loop (a measured rate, not a retry; report every run), then the whole sandbox.integration.test.ts file passes once. Never weaken, skip or loosen any test; the exchange case's refusedOnly stays as strict as it is. Docs: docs/maintainers/platform.md or wherever tree-paths' refusals are described (docs:check names it), docs/maintainers/security.md if it lists the refusals, and the U-114 Tests line in docs/status/UPDATE-LOG.md for the new case. One or two signed commits (the test, then the fix) with the two trailer lines. Then under the lock: the changed test files, lint (0 warnings), typecheck, docs:check, docs:links. Stop the private dockerd by its pid and remove its folder. Return the head sha, git log --oneline of the new commits, every caller you found and how each now refuses, the red and green evidence with the 30-run counts, and what you changed in each file.`
const fx = await agent(RULES(WT, 'wt-sbx-a, wt-sbx-b') + CONTEXT + `\nOne more follow-up in ${WT} (branch fix/sandbox-git-ro), after F1 and F2 (report below).\nF1/F2 report:\n---\n${fu}\n---\n` + X_ITEM, { label: 'X1: a walk that gives up is a refusal', phase: 'Follow-ups' })
const FU_REVIEW = (rep, prior) => `
You are an independent reviewer of small follow-up commits (F1, F2, X1) on ${WT} (branch fix/sandbox-git-ro). Change no file in ${WT}; work in temp copies; never cd. The follow-ups asked for:
${F_ITEMS}
${X_ITEM}
Their report:
---
${rep}
---
${prior ? `Your previous findings, to recheck first:\n${prior}\n` : ''}
Check with your own commands: the new commits fast-forward the previous head; read every changed line; the REQUIRED guard really fails when an image cannot be pulled (reproduce it yourself, e.g. a private dockerd at /tmp/frbench/sbx-dk-fr started without the proxy variables, stopped by its pid and removed after) and the cases still skip visibly without REQUIRED; the ci.yml step pulls all three images with the mirror fallback and would fail the job if it cannot; for X1, the new case is red with the fix reverted in your temp copy and green with it, every writer that can meet the walk's give-up refuses with path_not_allowed in plain words, and on your private dockerd (/tmp/frbench/sbx-dk-fr, started with the session's proxy variables, stopped by its pid and removed after) with REQUIRED=1 the exchange case passes 20 of 20 runs in a loop (a measured rate; any failure is must-fix); no test was weakened, skipped or loosened; the docs say exactly what the code does; the Mac step says it is not walked; every new commit is SSH-signed and ends with exactly the two trailer lines (git interpret-trailers --parse gives only those two) with no model identifier; pnpm -C ${WT} lint ends with 0 warnings. must-fix: a guard that does not fail when it should, a weakened test, a false doc, a commit-rule break. Verdict accept only with no must-fix.`
let fuRev = await agent(FU_REVIEW(`${fu}\n---\nX1 report:\n${fx}`, ''), { label: 'review follow-ups', phase: 'Follow-ups', schema: VERDICT })
let fuRound = 0
while (fuRound < 2 && (!fuRev || fuRev.verdict !== 'accept')) {
  fuRound++
  fu = await agent(RULES(WT, 'wt-sbx-a, wt-sbx-b') + CONTEXT + FIX((fuRev ? fuRev.must_fix : ['the follow-up review returned nothing; re-check F1 and F2']).map((m) => `[follow-up review] ${m}`).join('\n'), `fu${fuRound}`), { label: `fix follow-ups ${fuRound}`, phase: 'Follow-ups' })
  fuRev = await agent(FU_REVIEW(fu, JSON.stringify(fuRev)), { label: `recheck follow-ups ${fuRound}`, phase: 'Follow-ups', schema: VERDICT })
}
if (!fuRev || fuRev.verdict !== 'accept') {
  return { accepted: false, stoppedAt: 'follow-ups', a, b, comb, rounds, esc, cor, fu, fuRev }
}

phase('Close')
const status = await agent(RULES(WT, 'wt-sbx-a, wt-sbx-b') + STATUS + `\nAlso say in the note: work paused at the owner's 96% reading of the weekly allowance on 15 Dec at 23:50 UTC and resumed on 20 Dec; the two follow-ups F1 (the U-114 container cases fail instead of skipping on CI's Linux integration job, which now pre-pulls all three images) and F2 (the Mac Docker Desktop walk step is not walked by the owner). Also X1: U-114's own exchange case failed 2 in 7 runs because a walk that gave up reached write_file as a plain error; it is now a refusal like the others, red first, looped 30 of 30 green. X1 report:\n${fx}\n${flakeFixed ? ` Also the browser test e2e/connection.spec.ts failed once in the full Playwright run on the reviewed head (it passed alone there and at ${BASE}); its cause was fixed red first and reviewed, not re-run to green. Flake fix report:\n${flake}\n` : ''} Follow-up report:\n${fu}\nNits left by the last reviews, for the note's hand-over list:\n${JSON.stringify({ escape: esc.nits, correctness: cor.nits, followups: fuRev.nits, flake: flakeRev ? flakeRev.nits : [] })}`, { label: 'status note', phase: 'Close' })
const finalSuites = await agent(RULES(WT, 'wt-sbx-a, wt-sbx-b') + SUITES('The status note is the last commit; verify the final head.', 'sbx-suites-final', '/tmp/frbench/sbx-dk-final'), { label: 'every suite on the final head', phase: 'Close' })
return { accepted: true, a, b, comb, rounds, esc, cor, status, finalSuites, finalFailed: failed(finalSuites) }
