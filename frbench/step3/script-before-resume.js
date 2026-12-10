export const meta = {
  name: 'step3-f19-f20',
  description: 'Fix F19 (false "changed after the review" at Merge) and F20 (a skill added after the plan never reaches the planned task), each red-first, then independent review and one fixup round',
  phases: [{ title: 'Fix', detail: 'one implementer per finding, own worktree and branch, failing test first' }, { title: 'Review', detail: 'two independent reviewers per branch: behaviour at the boundary, and red-first plus rules' }, { title: 'Fixup', detail: 'one fixup round for must-fix review findings, then a short re-check' }],
}

const RULES = `
Working rules for this repository (binding; AGENTS.md and docs/maintainers/validation.md are the full text, read their Validation parts before writing a test):
- You are in your own git worktree of /home/user/Forerunner. The base branch is claude/nifty-knuth-f9udt0 (head 2f0d6900). Run "pnpm install --frozen-lockfile" first if node_modules is missing (wrap it as below).
- One heavy command at a time across the machine: wrap every pnpm install, every multi-file or package-wide test run, typecheck and lint in: flock /tmp/frbench/heavy.lock <command>. A single test file run (pnpm exec vitest run <file>) may run without the lock.
- Failing test first: write the test that reproduces the person's problem at the boundary the person uses, run it, SEE IT FAIL for the right reason, and keep the failing output for your report; then fix. Never weaken, skip or retry a test, or raise a timeout, to get green.
- A change to a module touches its maintainer doc (docs/maintainers/). A behaviour change to a decision gets an amendment in its ADR (docs/decisions/).
- Commits: signed (git commit -S), message ends with exactly these two lines:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RnhAjh3NRzs8pWu1az7fYz
- Never push. Never create a pull request. Never "git add -N". Never touch /home/frp, /tmp/frbench (except the lock file), other worktrees, or running processes you did not start; never pkill -f.
- Words the person sees: plain, short, true. No internal codes in sentences.
`

const FIXES = [
  {
    key: 'f19',
    branch: 'fix/f19-merge-base-modified',
    brief: `FINDING F19 (stops use): pressing Merge on a chain of pull requests stopped with a FALSE "changed after the review".
What the person saw on the real installed app (10 Dec, forerunner-sandbox): Merge on #70 ("Merges #66, #67, #68 and #69 first") merged #66 at 06:22:46Z, then recorded #67 as head_moved at 06:23:15Z with the sentence "#67 changed after the review: look at the new commits, then merge it yourself on GitHub, or redo the task from its row in Tasks.", then merged #68 and stopped. The Overview offered no Merge for #67.
Evidence it was false: the merge record's reviewed_head_sha 1052a813 equalled the pull request's head on GitHub; GitHub said mergeable_state clean; merging it on GitHub pinned to sha 1052a813 worked at once. The task folder (worktree) was still at 1052a81 and its reflog shows no merge of main into it, so the merge never reached the "bring the base in" step: the refusal came from the host's answer to the merge call.
Most likely cause (verify it, do not assume it): packages/runtime/src/loop/merge.ts, function hostRefused (about line 620): any host refusal matching /modified|head/i becomes status "head_moved". GitHub answers the merge call with HTTP 405 "Base branch was modified. Review and try the merge again." when the base branch moved moments before (here: #66 had just been merged into main) and its mergeability is still being recomputed. That is a passing state, not a change to the reviewed work. (GitHub's 409 "Head branch was modified. Review and try the merge again." means the head sha no longer matches: that one IS a real head move.) Also check the other head_moved sources in merge.ts (about lines 393, 426, 447, 466, 512) and in the chain/dependent-branch path (packages/runtime/src/session/dependent-branches.ts) for the same false positive, and say which one fired here.
What the fix must do for the person: when GitHub refuses with "Base branch was modified" (or any refusal while the pull request's head on GitHub is still the reviewed head), the app re-reads the pull request, waits briefly for GitHub to finish (bounded: a few seconds, a few tries), and merges; the chain goes on. Only if it still cannot, it says something true, e.g. that GitHub was still updating #67 after #66 was merged and to press Merge again, and the Overview still offers Merge for it. It must never call this "changed after the review". A real head move (the head sha differs from the reviewed one) must stay head_moved exactly as today.
Tests: reproduce at the boundary the person uses: the Merge press path (the daemon route or the merge tool the Overview's Merge button calls, with the merge-world / fake host the existing merge tests use: see packages/runtime/test/merge-world.ts, dependent-branches-merge.test.ts, pr-answers*.test.ts), with a host that answers the first merge call of #67 with 405 "Base branch was modified. Review and try the merge again." and then merges. Assert what the person sees: the chain merges all of them, the record says merged, and no "changed after the review" sentence/card appears. Add the case where it keeps refusing (bounded tries) and assert the true words and that Merge is still offered. Keep the existing real head-move tests green. If persisted state is involved, cover a restart per validation.md rule 4.`,
  },
  {
    key: 'f20',
    branch: 'fix/f20-late-skills',
    brief: `FINDING F20 (important): a skill the person adds after the plan never reaches the tasks the plan made, not even after Redo with a note naming it, and nothing says so.
What the person did on the real installed app (10 Dec): the plan was approved at 05:54 with one skill (kite-house-style); every planned task got task.skills = ["kite-house-style"]. At 06:33 the person fetched a second skill, kite-tests, from a local folder source and, under Use in, ticked only "the tester" and "the critic" for the project; the Extensions row said "Used in: Kite club season: the tester and the critic". Then they pressed Redo on the tester's task with the note "Follow the kite-tests skill I added ...". The run's log said "Read the project's skills: 2 skills on for this session." but "Skills for this run, from /home/frp/kite-skills at eaebb36: kite-house-style." with no kite-tests and no line saying it was left out. The tester never read it; the critic did not get it either. The task drawer showed "Skills: kite-house-style" with no way to change it.
Cause found: packages/runtime/src/skills/resolve.ts resolveRunSkillsFor (about line 495): a run's skills are narrowed to task.skills (the plan's names, SK-26/SK-27, ADR 0124 amendment 2026-12-05 "skills for every agent"); a skill switched on later is silently outside that list. Redo does not refresh it. Read ADR docs/decisions/0124-agents-use-skills.md and its amendments first, and the code paths that set task.skills (plan approval, chat-added tasks, Redo).
What the fix must do for the person: a skill that is on for the task's agent in this project and was added (fetched/installed) or switched on for that agent AFTER the task's skills were named joins the task's next run (Start or Redo), the critic's review of it as well when the critic is ticked, and the run's "Skills for this run, ..." line names it; the task drawer's "Skills:" line shows it. A skill that was already on for that agent when the plan named the task's skills, and that the plan left out, stays left out (the plan's narrowing, SK-26, keeps working). A skill switched off or unticked keeps today's drop lines. Decide how "after the task's skills were named" is known (for example: store when task.skills was set, or compare with the skill row's created time and the Use-in change time); explain the choice in the ADR amendment; avoid false joins of a skill whose row merely got a version update. Chat-added tasks must get the skills on for their agent (the plan step 40 expected this; check it).
Tests: at the boundary the person uses: the real session/run path that writes the "Skills for this run" log line and the brief the agent gets (see the existing skills-run / skills-agents tests under packages/runtime/test and the session executor tests), plus the daemon view behind the drawer's "Skills:" line (and its apps/ui real-daemon test file if that route's output changes; update apps/ui/test/fake-daemon.ts in the same commit if a route changes). Cover: skill fetched after the plan and ticked for the tester -> the tester's Redo run uses it and the line names it; the same for the critic's review; a skill on before the plan and left out by the plan -> still left out; a later version update of a left-out skill -> still left out; across a restart (compose the runtime twice on the same home) the late skill still joins.`,
  },
]

const REVIEW_LENSES = [
  { key: 'behaviour', prompt: 'Lens: BEHAVIOUR AT THE BOUNDARY. Does the change do what the person needs in the scenario described, through the real path the person uses (not just a unit)? Try to break it: other orderings, a second press, a restart, a real head move, a skill switched off later, Windows path quirks if paths are involved. Run the new tests and the nearby existing suites (with the heavy lock). Look for regressions in callers of the changed functions (grep every caller).' },
  { key: 'rules', prompt: 'Lens: RED-FIRST AND THE RULES. In your worktree, check out the branch detached, then revert ONLY the non-test source changes of the branch (git diff BASE..BRANCH -- . ":!**/test/**" ":!**/*.test.ts" | git apply -R) and run the new tests: they must FAIL for the right reason; restore and see them pass. Check validation.md rules 1-4 for this change (boundary, no internal-shape-only asserts, real daemon + fake updated together if a route changed, lifecycle/restart), the maintainer doc and ADR updates, the words the person sees, and that no test was weakened, skipped or given a longer timeout. Run lint and typecheck for the touched packages (with the heavy lock).' },
]

const IMPL_SCHEMA = { type: 'object', properties: {
  branch: { type: 'string' }, head: { type: 'string', description: 'full sha of the branch head after your last commit' },
  root_cause: { type: 'string', description: 'which code path fired, with file:line, and how you confirmed it' },
  red_first: { type: 'string', description: 'the failing test output before the fix (short excerpt) and the test names' },
  changes: { type: 'array', items: { type: 'string' }, description: 'file: what changed' },
  tests_run: { type: 'string', description: 'commands run after the fix and their pass/fail counts' },
  person_words: { type: 'array', items: { type: 'string' }, description: 'every new or changed sentence the person sees, verbatim' },
  open_points: { type: 'string' } }, required: ['branch', 'head', 'root_cause', 'red_first', 'changes', 'tests_run', 'person_words', 'open_points'] }
const REVIEW_SCHEMA = { type: 'object', properties: {
  verdict: { type: 'string', enum: ['accept', 'fix_needed'] },
  must_fix: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, evidence: { type: 'string' }, fix_hint: { type: 'string' } }, required: ['title', 'evidence', 'fix_hint'] } },
  nits: { type: 'array', items: { type: 'string' } },
  checked: { type: 'string', description: 'what you ran and read, with results' } }, required: ['verdict', 'must_fix', 'nits', 'checked'] }

const reviewOf = (f, impl, round) => parallel(REVIEW_LENSES.map((l) => () => agent(
  `${RULES}\nYou are an independent reviewer. You did not write this change and you are not anchored on the author's view: judge the code and tests yourself.\nIn your worktree run: git fetch is not needed (same repository); git checkout --detach ${f.branch}. BASE = 2f0d6900 (claude/nifty-knuth-f9udt0). Read: git diff 2f0d6900..${f.branch}.\n\nTHE PROBLEM THE CHANGE MUST SOLVE (the person's view):\n${f.brief}\n\n${l.prompt}\n\nReturn verdict accept only if the person's problem is solved at the boundary and nothing must change; list must_fix items with exact evidence (file:line, command output) and a fix hint. Do not modify the branch.`,
  { label: `review:${f.key}:${l.key}:r${round}`, phase: 'Review', schema: REVIEW_SCHEMA, isolation: 'worktree' })))

const results = await pipeline(
  FIXES,
  (f) => agent(`${RULES}\nYou are fixing one finding from a real project run of the Forerunner desktop app. Create branch ${f.branch} from 2f0d6900 in your worktree (git checkout -b ${f.branch} 2f0d6900) and work there.\n\n${f.brief}\n\nDeliver: the failing test first (show it fail), the fix, the docs/ADR updates, all tests you touched and the nearby suites green (heavy lock), and signed commits on ${f.branch}. When done, run "git checkout --detach" so the branch is free for reviewers, and report.`,
    { label: `fix:${f.key}`, phase: 'Fix', schema: IMPL_SCHEMA, isolation: 'worktree' }),
  async (impl, f) => {
    if (!impl) return { key: f.key, impl: null }
    const r1 = (await reviewOf(f, impl, 1)).filter(Boolean)
    const must = r1.flatMap((r) => r.must_fix || [])
    if (!must.length) return { key: f.key, impl, reviews: r1, fixup: null, recheck: null }
    const fix = await agent(`${RULES}\nYou are doing the fixup round for branch ${f.branch}. In your worktree: git checkout ${f.branch} (it is free; if git says it is checked out elsewhere, use git checkout -B ${f.branch}-fixup ${f.branch} and report that branch name).\n\nTHE PROBLEM:\n${f.brief}\n\nTHE AUTHOR'S REPORT:\n${JSON.stringify(impl).slice(0, 6000)}\n\nINDEPENDENT REVIEWERS' MUST-FIX ITEMS (each needs a failing test first where it is a behaviour bug; if you are sure one is wrong, say why with evidence instead of changing code):\n${JSON.stringify(must, null, 1).slice(0, 12000)}\n\nFix them, keep every rule, commit signed, then git checkout --detach and report.`,
      { label: `fixup:${f.key}`, phase: 'Fixup', schema: IMPL_SCHEMA, isolation: 'worktree' })
    const recheck = fix ? await agent(`${RULES}\nYou are an independent re-checker. In your worktree: git checkout --detach ${fix.branch || f.branch}. The reviewers asked for these must-fix items:\n${JSON.stringify(must, null, 1).slice(0, 10000)}\nThe fixup author reports:\n${JSON.stringify(fix).slice(0, 6000)}\nFor EACH item: is it really fixed (run its test; for behaviour items revert the fixup's source change and confirm its new test fails, then restore)? Any new problem introduced? Run the touched packages' tests and typecheck with the heavy lock. Return accept only if every item is fixed or convincingly refuted.`,
      { label: `recheck:${f.key}`, phase: 'Fixup', schema: REVIEW_SCHEMA, isolation: 'worktree' }) : null
    return { key: f.key, impl, reviews: r1, fixup: fix, recheck }
  },
)
return results
