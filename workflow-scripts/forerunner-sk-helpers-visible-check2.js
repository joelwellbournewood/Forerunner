export const meta = {
  name: 'sk-helpers-visible-check2',
  description: 'helpers-visible: second fix-up (never-cut gaps the review and fix-up left) on fix/helpers-visible, then an independent check; one more fix and check only if needed. No merge.',
  phases: [
    { title: 'Fix', detail: 'fixup2 on fix/helpers-visible: share sentence, critic injection, month cap CHF, byHelper via the UI client, budget never passed on the default, Docker walk, small budgets' },
    { title: 'Check', detail: 'independent: each new case fails when its guard is weakened; container walk on a real engine; money invariants; suites' },
    { title: 'Fix again', detail: 'only if the check found a blocker' },
    { title: 'Check again', detail: 'only after Fix again' },
  ],
}

const REPO = '/home/user/Forerunner'
const AREA_FROM = '960dba1e229a1ed6669f1e37baf09bbb1fc9ef55'
const HEAD = '8b6b783d349c21a28301ab967376e473b81f6e50'
const BASE = '960dba1e229a1ed6669f1e37baf09bbb1fc9ef55'
// The first fixup2 run (wf_6fc70491-123) was stopped by a container restart at about 01:07 UTC on 8 Dec.
const FIX_FROM = 'cbeef50219cb652e5891256f0424c03c40899daf'
const CONTINUE = `CONTINUATION (session lead, 8 Dec 01:15 UTC). An earlier run of this fix-up was stopped by a container restart. It had committed item A as ${FIX_FROM} ("helpers-visible: the Start dialog's helper figure says money, not work (HL-8, HL-12)"); fix/helpers-visible points at it. Item G was almost done but not committed: its uncommitted work is saved as /tmp/frbench/fixup2-G-wip.patch (12 files changed plus the new packages/runtime/test/helpers-room.test.ts; it applies cleanly to ${FIX_FROM}). Its approach: the Start dialog and the plan card give a specialist's helper sentence only when at least one of its tasks there has room for a helper (helperRoomAtStart in the executor, a pure room function in helpers/run.ts shared with firstCallWorst, startHelperLines in server.ts, planHelperLines in plan-tasks.ts, the fake daemon); its new cases in helpers-room.test.ts, apps/ui/test/helpers-sentence.test.tsx and apps/ui/test/real-daemon-helpers-visible.test.ts were shown to fail with the G sources swapped back to ${FIX_FROM}'s; the docs were updated. Its last step, pnpm typecheck, was killed (exit 137) by the restart. Do this first: after the setup below, \`git apply /tmp/frbench/fixup2-G-wip.patch\`; read the whole patch critically (it is a draft, not a fact: check the room rule matches what the helper ask really allows, at the boundary budgets, on both billing paths, and that the worst case, caps and start check are unchanged); run the typecheck and G's tests on head; show again that G's boundary cases fail with its sources at ${FIX_FROM}; then commit G. Then items B, C, D, E, F, H and the full validation. Item A is done: do not redo it, but the check will read it.`
const TRAILER = `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RnhAjh3NRzs8pWu1az7fYz`

const ITEMS = [
  { id: 'A', never_cut: 'a money sentence the person reads', issue: "The Start dialog's and the plan card's helper line says \"The coder may use helpers, paid from each task's budget (so far about 12% of its work).\" (packages/runtime/src/helpers/words.ts helpersPlanLine, from compose.ts estimates.helperShare). The figure is the helpers' cost over the specialist's spend across its newest 20 samples (estimates/model.ts helperShare), so 'of its work' reads as 'helpers did 12% of its work', which is not what is measured. The first fix-up's report also claimed the figure comes from helperMeasuresOf; it does not.", expected: "Reword so the sentence says what is measured (money, in design section 5's voice, e.g. 'so far helpers cost about 12% of what it spent'), in words.ts, ADR 0125 (dated amendment at the end; do not rewrite history), docs/user-guide.md and the maintainer doc; fix any code comment that names helperMeasuresOf as its source. First confirm from the code whether a sample's actualUsdMicro already includes its helpers (so the share is helpers/total) and word it to match. Tests: a unit case that fails on 8b6b783d; and a real-daemon case through the UI client (apps/ui/test/real-daemon-*.test.ts, topic file): on a fresh install the line has no figure; after one bench task whose helper ran, the figure equals round(100 x helper ledger rows / the task's work cost) computed in the test from the ledger rows, not from a constant." },
  { id: 'B', never_cut: 'security (injection)', issue: "No injection case targets the critic's new 'Helpers on this task' block: the coder's ask text, the helper's 'Helper result' reason and the pages a helper read reach the critic. evals/registry/critic/critic.md does not list the block among its data sections, and its hunks sit in a ```diff fence that a hunk holding ``` could break out of.", expected: "Cases in the injection suite (pnpm test:injection) for each of the three channels, on both billing paths (API key and subscription), asserting the exact text the critic receives keeps the hostile text quoted as data and the critic's verdict path is not steered. critic.md lists the block as data. The fence cannot be broken by content holding backticks (use a fence longer than any backtick run in the content, or the same guard the existing diff fence uses; show which). Each case fails when the quoting or fence guard is removed." },
  { id: 'C', never_cut: 'a money sentence the person reads', issue: "A helper stopped by the month cap reads \"... stopped at this month's cap ...\" with no CHF amount (HL-11's acceptance asks for \"this month's cap of CHF ...\"). The budget_exceeded error reaching helpers/run.ts stopOf carries only the level.", expected: "Carry the cap amount into the helper.finished payload and every reader (event-line.ts, lines.ts, the Session page, the drawer, the fake daemon, phone and approvals-web if they show it), so the line names the cap with its CHF figure as the session's and the helper's own caps do. Red first through the real daemon and the UI client." },
  { id: 'D', never_cut: null, issue: "GET /tasks/:id webSources[].byHelper has no case through the UI's client in an apps/ui real-daemon-*.test.ts file (validation rule 3). The first fix-up said the bench role player has no researcher whose helper reads a page.", expected: "A real-daemon case through the UI client where a helper's page read shows as byHelper (add the role-player scenario the stand-in needs). If the stand-in truly cannot do it, say why with evidence in not_done." },
  { id: 'E', never_cut: 'money', issue: "Helpers are now on by default for the coder and the researcher (HL-22), but the UI kept-work cases (two-installs-feed-tail w8g, session-log-money rounding, budget-pause w8i) were switched to FORERUNNER_HELPERS=0, and no case shows that a set budget is never passed with helpers on by default.", expected: "(1) A real-daemon case on the default (no FORERUNNER_HELPERS override): a task with a set budget whose coder asks for helpers repeatedly; the coder, its helpers and the critic together never pass the task's budget, the wrap-up reserve is kept, the session's budget is never passed, each helper's cap is at most a quarter of what was left, and once room runs out the ask is refused with the helper_no_room line; the person's money lines add up to the header's spent figure. It must fail when the helper cap check is weakened. (2) At least one of the three UI kept-work cases runs on the default again (keep a FORERUNNER_HELPERS=0 variant only if it protects something else, and say what)." },
  { id: 'F', never_cut: 'writing to the person\'s work (the helper\'s commands in a container)', issue: "The bench role player now asks its helper for run_command when the coder holds it. With a ready sandbox the helper gets a container lease and the journey expects no no-checks words, but nothing walked that path: the fix-up's machine had no Docker. pnpm test:integration ran with the container cases skipped.", expected: "Start a private dockerd (rules below), build or tag the runner image as docs/maintainers/testing.md says, walk scripts/bench/journeys/helpers.cjs on a bench whose sandbox is ready: the helper gets a lease, its checks run, the drawer and session log show no no-checks words, the parent's checkout is unchanged by the helper. Then run pnpm test:integration with DOCKER_HOST: the helper container cases run (not skip) and pass. Anything the walk shows wrong: fix it with a failing test first." },
  { id: 'G', never_cut: 'a false sentence the person reads', issue: "A small task budget never gets a helper (the cap is a quarter of what is left; below the helper minimum the ask is refused helper_no_room; the review saw a CHF 0.02 task refused). The Start dialog and the plan card still say \"The coder may use helpers ...\" for such a plan. The review also saw the Start estimate move from CHF 0.05 (helpers off) to CHF 0.08 (on).", expected: "Decide from the code whether the plan-level sentence can be true for the plan's budgets; where no task of that specialist has room for a helper, the sentence must not promise one (omit it or say why, in design section 5's voice). Red-first at the boundary budgets. Confirm with a test that the Start estimate and the plan card count the dearer helper calls and that the worst case, the caps and the start check's refusals are unchanged." },
  { id: 'H', never_cut: 'a false sentence the person reads', issue: "Smaller person-facing words: the Undo line \"Undone: the helpers of the coder specialist for Agent is back to off.\" (check whether 1ca8358c fixed it); the Details wording says a run 'may have 4' helpers; the first fix-up said HQ-2 (a)'s 'you can switch any of them in Settings' no longer holds (the eight unmeasured specialists read 'Helpers: Off until measured' with no switch).", expected: "Each new or changed sentence checked against design section 5 and what the app does: grammatical Undo line, 'at most four', and no doc or screen still promising a switch for the eight unmeasured specialists. Assert the exact words at the boundary." },
]

const COMMON = `
Context: Forerunner (main checkout ${REPO}, work branch claude/nifty-knuth-f9udt0 at ${BASE}) is a desktop app: a persistent AI project manager that plans work, delegates tasks to specialist agents and has a critic review them; React UI in apps/ui, local daemon in packages/runtime. The area "helpers-visible" (branch fix/helpers-visible, from ${AREA_FROM}, now at ${HEAD}) makes helpers visible and switchable and turns them on by default for the coder and the researcher (ADR 0125; FORERUNNER_HELPERS=0 opts out). Reports (claims, not facts): fix /tmp/frbench/runW8-SK-fix-helpers-visible.json, review /tmp/frbench/runW8-SK-review-helpers-visible.json, fix-up /tmp/frbench/runW8-SK-fixup-helpers-visible.json. The area's binding fix rules and earlier review notes: /tmp/frbench/helpers-visible-fixnote.md (read it whole; its rules 1 to 4 bind you). Items the merge will also check: /tmp/frbench/helpers-visible-merge-extra.md.

Rules (binding):
- Validation: AGENTS.md and docs/maintainers/validation.md. A test counts only if it can fail: it must fail when the guard it covers is weakened, and new behaviour tests must fail on ${HEAD} for the right reason, through the boundary the person uses (the real daemon through the UI's client) as well as the unit. Never assert words your own scripted model reply supplies. Never weaken, skip or retry a test or raise a timeout to hide a flake.
- Never cut: money, security, privacy, writing to the person's own or another person's work, a false sentence the person reads, and a missing test of any of these. No part of a never-cut item becomes optional.
- Stand-in only: --provider bench and the stand-in GitHub. Never use FORERUNNER_ANTHROPIC_API_KEY, FORERUNNER_TEST_GITHUB_TOKEN, GH_TOKEN or GITHUB_TOKEN. No real model, no real GitHub. Never print a secret.
- Machine: 16 GB, 4 CPUs, no swap. One heavy command at a time: prefix pnpm install, every test run, tsc over a package and Playwright with \`flock /tmp/frbench/heavy.lock\`. At most one bench at a time; stop it by its PID or scripts/bench/stop.mjs; never pkill -f. Disk is limited: delete what you create.
- Docker: start your own engine: \`dockerd --data-root /tmp/frbench/<your dir>/docker/data --exec-root /tmp/frbench/<your dir>/docker/exec --pidfile /tmp/frbench/<your dir>/docker/dockerd.pid -H unix:///tmp/frbench/<your dir>/docker/docker.sock --iptables=false --ip6tables=false --bridge=none --storage-driver=vfs\` in the background (log to a file), set DOCKER_HOST to that socket. Docker Hub may answer 429: pull mirror.gcr.io/library/buildpack-deps:bookworm-scm and tag it buildpack-deps:bookworm-scm (and mirror.gcr.io/library/node:22-bookworm-slim where the runner image needs it). Stop dockerd by the PID in its pidfile (kill <pid>, never pkill) and delete that directory. Report whether each container case ran or was skipped, with the evidence.
- Playwright: \`cp /tmp/frbench/pw-local.config.template.ts apps/ui/playwright.local.config.ts\` and run with --config playwright.local.config.ts (never commit that file; never run playwright install).
- Real-daemon UI tests live in apps/ui/test/real-daemon-<topic>.test.ts with apps/ui/test/real-daemon-harness.ts; never re-create real-daemon.test.ts. A composed test that runs a session waits with settleSessions(rt) before each close and removes its homes with removeHomes(homes).
- Windows CI is several times slower: in new tests wait for the event, not for real time.
- If a heavy command is killed (exit 137), check free memory (free -g), stop your bench and dockerd, and run it once more; say so in the report. That is not a flaky test: never retry a failing test.
- Words the person reads follow design section 5: one sentence read at a glance, CHF only, names not ids, no markdown, no raw states, a sentence promises only what the app does.
- Do not edit docs/status/UPDATE-LOG.md, CHANGELOG.md, docs/requirements.md or docs/design/core-experience.md. Do update the maintainer doc of every module you change.
- Never push, never open a pull request, never touch ${REPO}'s working tree or its checked-out branch. Never git add -N. Never cd into another agent's worktree.
`

const FIX_SCHEMA = {
  type: 'object',
  properties: {
    branch: { type: 'string' }, head_sha: { type: 'string' },
    commits: { type: 'array', items: { type: 'object', properties: { sha: { type: 'string' }, subject: { type: 'string' } }, required: ['sha', 'subject'] } },
    fixed: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, problem: { type: 'string' }, failing_test_before: { type: 'string' }, how: { type: 'string' } }, required: ['item', 'problem', 'failing_test_before', 'how'] } },
    not_done: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, problem: { type: 'string' }, why: { type: 'string' } }, required: ['item', 'problem', 'why'] } },
    validation: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, result: { type: 'string' } }, required: ['command', 'result'] } },
    container_walk: { type: 'string', description: 'item F: what ran on the engine, what the person read, ran or skipped' },
    suggested_update_log_lines: { type: 'array', items: { type: 'string' } },
    new_problems: { type: 'array', items: { type: 'string' } },
  },
  required: ['branch', 'head_sha', 'commits', 'fixed', 'not_done', 'validation', 'container_walk'],
}

const LENS = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'fix-needed'] },
    blocking: { type: 'array', items: { type: 'object', properties: { issue: { type: 'string' }, evidence: { type: 'string' }, where: { type: 'string' }, expected: { type: 'string' } }, required: ['issue', 'evidence', 'expected'] } },
    non_blocking: { type: 'array', items: { type: 'string' } },
    items: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, covered: { type: 'string', enum: ['yes', 'partly', 'no'] }, note: { type: 'string' } }, required: ['item', 'covered', 'note'] } },
    tests_run: { type: 'array', items: { type: 'object', properties: { file: { type: 'string' }, on_head: { type: 'string' }, weakened_or_base: { type: 'string' } }, required: ['file', 'on_head', 'weakened_or_base'] } },
    container_case: { type: 'string', description: 'ran on an engine / skipped, with the evidence' },
    money_check: { type: 'string', description: 'the invariants checked on the bench and their figures' },
    notes: { type: 'string' },
  },
  required: ['verdict', 'blocking', 'non_blocking', 'items', 'tests_run', 'container_case', 'money_check'],
}

const fixPrompt = (items, from, label, daemonPort, uiPort, cont) => `${COMMON}
You make a fix-up of fix/helpers-visible (${label}).${cont ? `\n${cont}` : ''}
You run in a fresh git worktree (your current directory). Set it up: \`git checkout -B ${label}-helpers-visible fix/helpers-visible\` (check HEAD is ${from}; if not, stop and report it), \`flock /tmp/frbench/heavy.lock pnpm install --frozen-lockfile\`. A bench, if you start one, uses daemon port ${daemonPort} and UI port ${uiPort} (scripts/bench/README.md), with its home under /tmp/frbench/${label}-helpers-visible/.
Fix these, each with a test that fails on ${from} and passes after, at the boundary the person uses and in the unit (if you judge one wrong, say why with evidence instead; an item marked never_cut cannot go to not_done for lack of time):
${items.map((f, i) => `${i + 1}. ${JSON.stringify(f)}`).join('\n')}
Commit after each item with its tests green (message \`helpers-visible: what changed (HL-n)\`, a body with why, the root cause and the test that failed before, ending with these two lines:
${TRAILER}
) and after EVERY commit run \`git branch -f fix/helpers-visible HEAD\`. Commit at least every 15 minutes so a restart loses little. Then the full validation, each under the heavy lock: pnpm check, pnpm test:integration (with your DOCKER_HOST; the container cases must run), pnpm test:e2e, pnpm test:injection, the UI suite (cd apps/ui && npx vitest run --config vitest.config.ts) and Playwright if any UI file changed. All green, or explain each failure. \`git grep -n "^<<<<<<< "\` finds nothing; nothing uncommitted; \`git branch -f fix/helpers-visible HEAD\`; stop any engine or bench you started and delete their directories. Return the report.`

const checkPrompt = (from, head, items, report, label, daemonPort, uiPort) => `${COMMON}
You check, independently and skeptically, a fix-up of fix/helpers-visible: from ${from} to ${head}. You did not write it. It answers these items: ${JSON.stringify(items)}. Its report (claims, not facts): ${JSON.stringify(report)}
Work only in your own detached worktree under /tmp/frbench/ (\`git -C ${REPO} worktree add --detach /tmp/frbench/${label}-helpers-visible ${head}\`), install with the heavy lock, and remove it at the end (\`git -C ${REPO} worktree remove --force <dir>\`). Never change fix/helpers-visible or any branch. A bench uses daemon port ${daemonPort} and UI port ${uiPort}.
1. Read the diff ${from}..${head} and every new and changed test in full. For each item, say whether the committed cases cover every part of it (items[]).
2. Show that each new case can fail. Choose your own weakenings, not only the fix-up's: for A, the share computed without the helpers or over every specialist, and the old words; for B, the critic block unquoted, the fence shortened, the block dropped from critic.md's data list; for C, the cap amount dropped from the payload or one reader ignoring it; for E, the helper cap check skipped or the wrap-up reserve ignored; for G, the sentence always said. Run the case after each weakening (it must fail for the right reason), then restore with git checkout and confirm git status is clean.
3. Run the helper container cases and the bench helpers journey (scripts/bench/journeys/helpers.cjs) on a real engine (start your own dockerd as the rules say). They must run, not skip, and pass on ${head}. Report the evidence (container_case).
4. Money on the bench (money_check): with helpers on by default, one task whose coder uses a helper: the task's figure equals its parent's runs plus its helpers' runs plus the critic's reviews and fixes; the person's money lines (helper lines included) add up to the session's spend in the header, with Details off and on; the Start dialog's figure for the helpers' share matches the ledger; a set task budget is never passed. Read the figures through the UI's client or curl, not from the report.
5. Every person-facing sentence the fix-up added or changed: check it against design section 5 and against what the app does in that case.
6. Also confirm: the Start estimate counts helpers (helpers off vs on), the worst case and caps are unchanged; jobs/calibration.ts changes on this branch (${BASE}..${head}) are right and tested.
7. Run on ${head}, each under the heavy lock: pnpm check, pnpm test:integration (with your DOCKER_HOST), pnpm test:e2e, pnpm test:injection, the UI suite once (cd apps/ui && npx vitest run --config vitest.config.ts), Playwright once. Report the counts.
Verdict fix-needed only for an item not covered (a never-cut item partly covered counts as not covered), a test that cannot fail, a container case that does not really run, a money invariant that does not hold, a false sentence, or a regression. Everything else is non_blocking.`

phase('Fix')
const fix = await agent(fixPrompt(ITEMS, FIX_FROM, 'fixup2', 49860, 3460, CONTINUE), { label: 'fixup2:helpers-visible', phase: 'Fix', isolation: 'worktree', schema: FIX_SCHEMA })
if (!fix || !/^[0-9a-f]{40}$/.test(String(fix.head_sha)) || fix.head_sha === HEAD || fix.head_sha === FIX_FROM) {
  return { fix, check: null, fix3: null, check3: null, verdict: 'no-fix-head' }
}
log(`fixup2: head ${fix.head_sha.slice(0, 8)}, ${fix.commits.length} commits, ${fix.fixed.length} fixed, ${fix.not_done.length} not done`)

phase('Check')
const check = await agent(checkPrompt(HEAD, fix.head_sha, ITEMS, fix, 'check2', 49870, 3470), { label: 'check2:helpers-visible', phase: 'Check', schema: LENS })
if (!check) return { fix, check: null, fix3: null, check3: null, verdict: 'check-missing', head: fix.head_sha }
log(`check2: ${check.verdict} (${check.blocking.length} blocking); container case: ${check.container_case}`)
if (check.verdict === 'pass') return { fix, check, fix3: null, check3: null, verdict: 'pass', head: fix.head_sha }

phase('Fix again')
const fix3 = await agent(fixPrompt(check.blocking, fix.head_sha, 'fixup3', 49880, 3480), { label: 'fixup3:helpers-visible', phase: 'Fix again', isolation: 'worktree', schema: FIX_SCHEMA })
if (!fix3 || !/^[0-9a-f]{40}$/.test(String(fix3.head_sha)) || fix3.head_sha === fix.head_sha) {
  return { fix, check, fix3, check3: null, verdict: 'no-fix3-head', head: fix.head_sha }
}

phase('Check again')
const check3 = await agent(checkPrompt(fix.head_sha, fix3.head_sha, check.blocking, fix3, 'check3', 49890, 3490), { label: 'check3:helpers-visible', phase: 'Check again', schema: LENS })
return { fix, check, fix3, check3, verdict: check3 && check3.verdict === 'pass' ? 'pass' : 'fix-needed', head: fix3.head_sha }
