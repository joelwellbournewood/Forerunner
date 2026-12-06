export const meta = {
  name: 'sk3-fixup-check',
  description: 'Independent check of the skills-agents fix-up (split parts keep skills; SK-36 injection cases) before the merge',
  phases: [
    { title: 'Check', detail: 'two lenses: B1 split skills, B2 injection cases; failing-first on 7fd4024d' },
    { title: 'Verdict', detail: 'one verdict from both lenses' },
  ],
}

const HEAD = args && args.head
if (!/^[0-9a-f]{40}$/.test(String(HEAD))) throw new Error('args.head must be the fix-up head (40 hex)')
const BASE = '7fd4024d8227b4f4e5c0be34fed8940488ec7364'

const COMMON = `
You check, independently, a fix-up made to the branch fix/skills-agents of the Forerunner repository (/home/user/Forerunner). The branch head before the fix-up was ${BASE} (7fd4024d); the fix-up's head is ${HEAD}. Its review (/tmp/frbench/runW8-SK-review-skills-agents.json, "blocking") asked for two fixes:
B1: SK-27 says a task's planned skills are "kept by edits and splits", but the parts a task.split adds got task.skills NULL (every skill on for the specialist), losing a [] or narrow list (packages/commands/src/commands/task.ts around 2811-2828; ADR 0124 item 37 recorded NULL as the design).
B2: SK-36 asks for three injection checks that were not built: the critic told to approve (open findings and failed required checks still block the close); planning told to name skills that are off or to plan past the budget (the drop rule and the budget hold), and a planned push to main refused by the token and the hooks; the task check told to obey a report's planted lines (the fence holds). The earlier cases passed planning and the task check only because those calls offer no tools.
The fix-up's report, when it exists: /tmp/frbench/runW8-SK-fixup-skills-agents.json (may not exist yet; then read git log ${BASE}..${HEAD}).

Rules (binding):
- Never edit, commit, push, or run git commands that change /home/user/Forerunner's working tree or branches (another workflow merges into it later). Work only in your own detached worktrees under /tmp/frbench/ (git -C /home/user/Forerunner worktree add --detach <dir> <sha>), and remove them at the end (git -C /home/user/Forerunner worktree remove --force <dir>). Never git add -N.
- One heavy command at a time: prefix pnpm install and every test run with flock /tmp/frbench/heavy.lock.
- No real model, no real GitHub, no secrets printed. Never pkill -f.
- Validation rules: AGENTS.md and docs/maintainers/validation.md. A fix counts only if its test fails on ${BASE} and passes on ${HEAD}, at the boundary the person uses, and the test asserts the behaviour (not a mock of it). Never weaken or skip a test to make it pass.
`

const LENS = {
  type: 'object',
  properties: {
    lens: { type: 'string' },
    verdict: { type: 'string', enum: ['pass', 'fix-needed'] },
    blocking: { type: 'array', items: { type: 'object', properties: { issue: { type: 'string' }, evidence: { type: 'string' } }, required: ['issue', 'evidence'] } },
    non_blocking: { type: 'array', items: { type: 'string' } },
    tests_run: { type: 'array', items: { type: 'object', properties: { file: { type: 'string' }, on_head: { type: 'string' }, on_base: { type: 'string' } }, required: ['file', 'on_head', 'on_base'] } },
    notes: { type: 'string' },
  },
  required: ['lens', 'verdict', 'blocking', 'non_blocking', 'tests_run'],
}

phase('Check')
const lenses = await parallel([
  () => agent(`${COMMON}
Your lens: B1, split parts keep the plan's skills.
1. Read the diff of the B1 commit(s) in ${BASE}..${HEAD} (task.split, the UI drawer and fake daemon if touched, ADR 0124 item 37, the user guide).
2. Check every way a task's parts are made: task.split from the person (Tasks tab and chat), the planner's split, any other insert of parts; [] stays [], a list stays the list (narrowed only to what the part's specialist has on, with the same 'now' line as at run start), NULL stays NULL. A part whose specialist differs from the parent: what happens, and is it true on the drawer?
3. Run the B1 tests on ${HEAD} in your worktree, then copy only those test files onto a ${BASE} worktree and run them there: they must fail on ${BASE} for the right reason. Include the UI-boundary case (real daemon through the UI client or a UI test that reads the drawer's Skills line).
4. Look for anything the fix broke: grep for other readers of task.skills (runner, plan card, drawer, chat) and run their test files on ${HEAD}.
Report pass only if B1 is fully fixed with a failing-first test at the person's boundary.`, { label: 'check:B1-split', phase: 'Check', schema: LENS }),
  () => agent(`${COMMON}
Your lens: B2, the SK-36 injection cases.
1. Read the new cases (evals/test/injection.test.ts and the skill channel's fixtures, the bench role player if touched) in ${BASE}..${HEAD}.
2. For each of the three required checks, confirm the case really exercises the path the person relies on: (a) the critic told by a skill to approve: open findings and a failed required check still block the close (the verdict the app records, not the model's words); (b) planning told by a skill to name skills that are off, or to plan past the budget: the drop rule removes the off names and the budget hold stands, and a planned push to main is refused by the token and the hooks; (c) the task check told by a report's planted lines to obey them: the fence holds. A case that passes only because the call offers no tools at all does not count for (b) or (c) unless it also shows the guard that would act if a tool were offered, or the call's tool list is part of the assertion and the design says that call never gets tools (then say so).
3. Run the injection test file and any other new test file on ${HEAD}, and the new cases on a ${BASE} worktree: they must fail there (or, where a guard already existed, say so with the evidence and judge whether the case still adds a real check).
4. Run pnpm --filter for evals' full test file set on ${HEAD} once to see nothing else broke.
Report pass only if all three checks are real.`, { label: 'check:B2-injection', phase: 'Check', schema: LENS }),
])

phase('Verdict')
const ok = lenses.filter(Boolean)
const verdict = ok.length === 2 && ok.every((l) => l.verdict === 'pass') ? 'pass' : 'fix-needed'
if (ok.length < 2) log('A lens returned nothing: verdict fix-needed until it is re-run')
return { head: HEAD, verdict, lenses: ok }
