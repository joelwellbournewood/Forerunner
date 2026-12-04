export const meta = {
  name: 'forerunner-w8j-postmerge-5',
  description: 'After the W8j workflow merged area 5 (w8j-plain-words): the checks its generic merge does not run (state-api and approvals-web tests, an old store at three rates, the area walks), read-only unless a merge break needs a signed fix',
  phases: [{ title: 'Check' }],
}
// Fill before launch: HEAD = the head the W8j workflow's merge:wave43 pushed (origin/claude/nifty-knuth-f9udt0).
const BASE = '9f0d2587'
const HEAD = 'd639a9e5'
const CHECK = {
  type: 'object',
  properties: {
    head_checked: { type: 'string' },
    services: { type: 'string' },
    approvals_web: { type: 'string' },
    old_store: { type: 'string' },
    money: { type: 'string' },
    area_walk: { type: 'string' },
    cargo_read: { type: 'string' },
    fixes_pushed: { type: 'array', items: { type: 'string' } },
    problems_left: { type: 'array', items: { type: 'string' } },
  },
  required: ['head_checked', 'services', 'approvals_web', 'old_store', 'money', 'area_walk', 'cargo_read', 'fixes_pushed', 'problems_left'],
}
phase('Check')
const r = await agent(`Check one merged W8j area of Forerunner the way a person would meet it, after the wave's own merge.

What happened: the W8j workflow's merge step merged W8j area 5 (w8j-plain-words, branch fix/w8j-plain-words) into claude/nifty-knuth-f9udt0 and pushed ${HEAD}; ${BASE} was the head before it (W8j areas 1 to 4). That merge ran pnpm check, integration, e2e, the live harness dry runs, injection, the unit and UI suites, Playwright and cargo; it did NOT run the services' own tests, the approvals web tests, the money checks on an old store, or the area walks. Do those. Reports to read first: /tmp/frbench/runW8-W8j-fix-w8j-plain-words.json, /tmp/frbench/runW8-W8j-review-w8j-plain-words.json, /tmp/frbench/runW8-W8j-fixup-w8j-plain-words.json if it exists, and /tmp/frbench/runW8-W8j-merge-3.json (field old_store: how an old store was built and read through the UI last time).

Rules: do not touch the main checkout /home/user/Forerunner's working tree or branch. Work in scratch worktrees you create under /tmp/frbench (git -C /home/user/Forerunner worktree add --detach /tmp/frbench/pm5-new ${HEAD}; and /tmp/frbench/pm5-old at ${BASE}); pnpm install --frozen-lockfile in each under the lock; remove both at the end (git -C /home/user/Forerunner worktree remove --force <path>). One heavy command at a time, each as \`flock /tmp/frbench/heavy.lock <command>\`. Benches on daemon port 49618, UI 3218, GitHub stand-in 49619 (check they are free with node or curl; ss is not installed); stop each with node scripts/bench/stop.mjs --name <name> (needs --name; never pkill -f). Stand-in model only (--provider bench); never use FORERUNNER_ANTHROPIC_API_KEY or FORERUNNER_TEST_GITHUB_TOKEN. The money rule is ADR 0008 point 2 and its dated amendments (docs/decisions/0008-money.md): every budget the person sets is the CHF they set; its USD is built at the day's rate.

1. In pm5-new: services/state-api's own tests (its package.json test command; area 5 changed routes/inbox.ts, views.ts and routes.test.ts) and every other service git diff --stat ${BASE} ${HEAD} -- services shows; the approvals web tests (cd apps/approvals-web && pnpm test). Say what ran and the counts.
2. The old store (never cut: W8j-mg3-startedline, W8j-fxst-floorfirst). From pm5-old (${BASE}'s code), bench pm5-old with home /tmp/frbench-pm5-home at FORERUNNER_CHF_PER_USD 0.80: through the UI, a project with Budget per session CHF 8 set in Settings; a Start with CHF 7 typed that runs to its end; a default Start (8.00 prefilled); the intake session. Stop that bench without --clean so the home stays. Then open the same home from pm5-new (${HEAD}'s code) as bench pm5-new at 0.80, then restart at 1.25, then at 0.70 (scripts/bench/restart-daemon.mjs --env FORERUNNER_CHF_PER_USD=<rate>). At each rate read and write down:
  * each old session's first feed line 'You started the session with a budget of CHF ...': it must say the CHF the person set (CHF 7.00, CHF 8.00, the intake's CHF) at every rate;
  * GET start-check?budgetChfMicro=8000000 for the project: sessionBudget chfMicro 8000000 and workBudget chfMicro exactly 6400000 at every rate (merge-3 saw 6399999 at 0.70); and budgetChfMicro=5000000 gives workBudget chfMicro exactly 4000000 at every rate;
  * Settings 'Budget per session' CHF 8.00; the session caps CHF 7.00 / 8.00 from the API; the Start dialog's prefill 8.00;
  * the spent figures (meter 'CHF x of CHF y', task budget lines, totals, log lines) as they read at each rate. Known and routed, not a failure here: spent CHF is still rebuilt at today's rate (W8j-mg4-loglines, queued in the skills wave), and docs/user-guide.md's money section says so (true of today's code). Only record them.
  * No USD in any text or tooltip the person sees.
  Screenshot the session page, Settings and the Start dialog at each rate, look at the shots, and say exactly what you saw.
3. The area walks on bench pm5-new (a fresh home is fine; say which), screenshots looked at:
  * W8j-rvst-nothingran (never cut): a Start queued behind the session doing the project's last task (the palette's queued Start while that session runs; a Start with nothing left at all is refused at POST /sessions with a 400, so the queued Start is the way to reach it) ends with 'Ended: nothing was left to run' in its status, Sessions row and log end line, and its result says the same fact once. Also note what the person sees when a Start with nothing left is refused (the 400): is it in words?
  * W8j-fxcr-stalerun (never cut): with the app open during a run, stop the service (node scripts/bench/stop.mjs --name pm5-new --keep-ui, or as the fix report says), then the page: the run bar and Working now say 'Not known now' or show no running entry, with no pulsing dot, no minutes and no red Stop; the pill and banner say not connected; after the restart the page shows the true state.
  * The fix-up's two fixes (the review's B1 and B2; read /tmp/frbench/runW8-W8j-fixup-w8j-plain-words.json): on the phone (the UI at 375 px wide, through the real services/state-api, not the fake state service: the fix-up could not, because state-api needs Postgres (FORERUNNER_STATE_URL); start a throwaway cluster the way /tmp/frbench/runW8-W8j-merge-4.json field validation says, point state-api at it, pair the phone view with it as scripts/bench/README.md or services/state-api's README says, and remove the cluster at the end; if that cannot be done here, say exactly why in area_walk and read the same cards from GET /inbox of the real state-api's routes test instead), the nav Inbox badge, the 'Needs you (N)' heading and the desktop's Inbox count say the same number for the same open cards; a monthly cap or change card on the phone shows the title, the buttons with their lines and a collapsed Details, as the desktop does, with no raw block.
  * Known and routed, not a failure here (only record what you see): after a hard kill of the service with the app open (not Quit), whether the header, Last result, the task line and 'Open running session' still say a session runs (W8j-rvpw-crashrunning, queued in the SK wave).
  * At least three other fixed items from the fix report's 'fixed' list, from different screens (for example the monthly cap card's Approve and Reject, a kept-work Update that names its pull request, the Updates screen with no request id).
4. Read apps/desktop/src-tauri/src/windows.rs (W8j-rvquit-closex: the closing window's X is Quit now; on_close, quit_now_chosen) and say in cargo_read what the X does and which cargo test covers it (the merge ran cargo).
If something fails, find whether the merge caused it (compare fix/w8j-plain-words and ${BASE}). A real merge break that is small and safe: fix it in a scratch worktree on a branch from ${HEAD} with a failing test first, a signed commit ending with exactly
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RnhAjh3NRzs8pWu1az7fYz
and push it only as a fast-forward of origin/claude/nifty-knuth-f9udt0 (git push origin HEAD:claude/nifty-knuth-f9udt0, retry up to 4 times on network errors with 2, 4, 8, 16 s; never force; first check origin has not moved). Anything else: report it in problems_left with evidence (file:line, screenshot path), most serious first; say which are never cut (money, security, privacy, writing to the person's work, a false sentence the person reads). Remove /tmp/frbench-pm5-home and both worktrees at the end. Never print or log any token or key. Report.`, { label: 'postmerge:w8j-5', phase: 'Check', schema: CHECK })
return r
