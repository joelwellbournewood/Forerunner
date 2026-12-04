export const meta = {
  name: 'forerunner-w8j-merge-5',
  description: 'Merge W8j area 5 (w8j-plain-words, reviewed) onto 9f0d2587 with full validation, state-api tests, cargo, money checks incl. an old store at three rates, the area walks, smoke, signature check and push',
  phases: [{ title: 'Merge' }],
}
const BASE = '9f0d2587'
const MERGE = {
  type: 'object',
  properties: {
    pushed: { type: 'boolean' }, head_sha: { type: 'string' },
    merged: { type: 'array', items: { type: 'string' } },
    conflicts: { type: 'array', items: { type: 'string' } },
    validation: { type: 'array', items: { type: 'string' } },
    migration: { type: 'string' },
    services: { type: 'string' },
    cargo: { type: 'string' },
    money: { type: 'string' },
    old_store: { type: 'string' },
    area_walk: { type: 'string' },
    smoke: { type: 'string' }, signatures: { type: 'string' },
    problems_left: { type: 'array', items: { type: 'string' } },
  },
  required: ['pushed', 'head_sha', 'merged', 'conflicts', 'validation', 'migration', 'services', 'cargo', 'money', 'old_store', 'area_walk', 'smoke', 'signatures', 'problems_left'],
}
phase('Merge')
const r = await agent(`Merge one reviewed W8j area of Forerunner into the work branch and push it.

Repository: the main checkout /home/user/Forerunner, on branch claude/nifty-knuth-f9udt0. It must be clean and equal to origin/claude/nifty-knuth-f9udt0 (expected ${BASE}: W8j areas 1 to 4); stop and report if not. Run every command from /home/user/Forerunner or with absolute paths; do not leave the shell in another directory.

Step 0, before merging (the old store for the money check): build an old store with ${BASE}'s code at FORERUNNER_CHF_PER_USD 0.80. Use a scratch worktree at ${BASE} (git worktree add --detach /tmp/frbench/merge-w47-oldcode ${BASE}; pnpm install --frozen-lockfile there under the lock) and a bench named merge-w43e-old with its own scratch home /tmp/frbench-merge-w43e-home, on daemon port 49618, UI 3218 and the GitHub stand-in 49619 (check they are free with node or curl; ss is not installed). Through the UI, as merge-3 did (its report /tmp/frbench/runW8-W8j-merge-3.json, field old_store, has the exact steps that worked): a project with Budget per session CHF 8 set in Settings; a Start with CHF 7 typed that runs to its end; a default Start (8.00 prefilled); the intake session. Then stop that bench (node scripts/bench/stop.mjs --name merge-w43e-old, without --clean so the home stays) and remove the scratch worktree (git worktree remove --force /tmp/frbench/merge-w47-oldcode).

Merge: \`git merge --no-ff --no-edit fix/w8j-plain-words\` (W8j area 5, plain words: its fix commits on top of f06d6c04, which is area 4's branch merged onto 64312082 and has exactly ${BASE}'s tree; reports /tmp/frbench/runW8-W8j-fix-w8j-plain-words.json, /tmp/frbench/runW8-W8j-review-w8j-plain-words.json and, if present, /tmp/frbench/runW8-W8j-fixup-w8j-plain-words.json). Because f06d6c04 and ${BASE} have the same tree, the merge should bring exactly area 5's changes (check: after the merge, \`git diff ${BASE} HEAD --stat\` equals \`git diff f06d6c04 fix/w8j-plain-words --stat\`). Git may report criss-cross conflicts because the two sides reached the same tree by different merges; where it does, take area 5's side (it already holds area 4) and check the result: the merged tree must equal fix/w8j-plain-words's tree (\`git rev-parse HEAD^{tree} fix/w8j-plain-words^{tree}\`). List each conflict and how you resolved it.
The merge commit must be signed (the repo's git config signs; check with \`git cat-file -p <sha> | grep -q 'BEGIN SSH SIGNATURE'\`) and its message must be the default 'Merge branch ...' subject ending with exactly these two lines:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RnhAjh3NRzs8pWu1az7fYz
No model identifiers anywhere else. The money rule is ADR 0008 point 2 and its dated amendments (docs/decisions/0008-money.md): every budget the person sets is the CHF they set; its USD is built at the day's rate.

Then validate the merged tree. Machine rule: one heavy command at a time, each as \`flock /tmp/frbench/heavy.lock <command>\`. No other workflow runs now; never touch .claude/worktrees/wf_203c4758-f16-11 (area 5's worktree) or its benches.
- pnpm install --frozen-lockfile
- pnpm audit --audit-level high
- DOCS_CHECK_BASE=origin/claude/nifty-knuth-f9udt0 pnpm check (it must say which docs it checked; 'nothing was checked' is a failure here). Lint must have 0 warnings.
- the UI suite: cd apps/ui && npx vitest run --config vitest.config.ts
- services: area 5 changed services/state-api (routes/inbox.ts, views.ts, its tests). Run its own tests (its package.json's test command) and any other service git diff --stat ${BASE} HEAD -- services shows; say what ran in 'services'.
- pnpm test:integration (Postgres is not needed unless git diff --stat ${BASE} HEAD -- packages/state shows changes; if it does, run it with a throwaway cluster as merge-4 did: its report /tmp/frbench/runW8-W8j-merge-4.json, field validation, says how).
- pnpm test:e2e ; pnpm test:injection
- the approvals-web tests (cd apps/approvals-web && pnpm test)
- Playwright for the UI with the machine's local config (copy /tmp/frbench/pw-local.config.template.ts in as apps/ui/playwright.local.config.ts for the run, remove it after; it is untracked and must not be committed)
- the migration: git diff --stat ${BASE} HEAD -- packages/state/src/migrations must be empty (area 5 adds no migration; skills-agents takes 0014 later); say so in 'migration'. If it is not empty, stop and report.
- the desktop shell (area 5 changed apps/desktop/src-tauri/src/windows.rs: W8j-rvquit-closex, the closing window's X is Quit now): cargo fmt --check, cargo clippy --all-targets -- -D warnings and cargo test in apps/desktop/src-tauri with CARGO_TARGET_DIR=/tmp/frbench/cargo-target, each under the lock. Read the change and say in 'cargo' what the X now does and which test covers it.
- money checks on the merged code with the old store (say what you saw in 'old_store' and 'money'): open /tmp/frbench-merge-w43e-home with the merged code as bench merge-w43e (same ports; scripts/bench/README.md and scripts/bench/restart-daemon.mjs say how to point a bench at an existing home; read the merge-3 report for what worked) at 0.80, then restart at 1.25, then at 0.70 (scripts/bench/restart-daemon.mjs --env FORERUNNER_CHF_PER_USD=<rate>). At each rate read:
  * W8j-mg3-startedline (never cut): each old session's first feed line, 'You started the session with a budget of CHF ...', says the CHF the person set (CHF 7.00, CHF 8.00, and the intake's CHF figure) at every rate, not a figure rebuilt from USD at today's rate.
  * W8j-fxst-floorfirst (never cut): GET start-check?budgetChfMicro=8000000 for the project: sessionBudget chfMicro 8000000 and workBudget chfMicro exactly 6400000 at every rate (merge-3 saw 6399999 at 0.70; that must be gone), and a budget of CHF 5 gives workBudget chfMicro exactly 4000000 at every rate.
  * Settings 'Budget per session' CHF 8.00 at every rate; session caps CHF 7.00 / 8.00 from the API at every rate; the Start dialog's prefill 8.00.
  * Spent figures (meter 'CHF x of CHF y', task budget lines, totals, log lines): write down what each says at each rate. Known and routed, not a blocker here: spent CHF is still rebuilt at today's rate (W8j-mg4-loglines, queued in the skills wave); docs/user-guide.md's money section now says so (commit 0e82d33d), which is true of today's code. Only report it; do not fix it here.
  * No USD in any text or tooltip the person sees.
  Screenshot the session page, Settings and the Start dialog at each rate, look at the shots, and say exactly what you saw.
- the area walks on bench merge-w43e (fresh home or the same one; say which), screenshots looked at, said in 'area_walk':
  * W8j-rvst-nothingran (never cut): a Start queued behind the session doing the project's last task (the palette's queued Start while that session runs; a Start with nothing left at all is refused at POST /sessions with a 400, so this is the only way to reach it) ends with 'Ended: nothing was left to run' in its status, Sessions row and log end line, and its result says the same fact once (NOTHING_LEFT_END, session.ended.nothingLeft). Read the fix report's fixed entry for the exact words and steps.
  * W8j-fxcr-stalerun (never cut): with the app open during a run, Quit (node scripts/bench/stop.mjs --keep-ui, or as the fix report says), then the page: the run bar and Working now say 'Not known now' (RUN_NOT_KNOWN) or show no running entry, with no pulsing dot, no minutes and no red Stop; the pill and banner say not connected; after the restart the page shows the true state.
  * W8j-rvquit-closex: from the cargo read above (the desktop app cannot run here).
  * Each other item the fix report lists as fixed with a bench step: spot-check at least three, chosen from different screens.
- the bench smoke journey: node scripts/bench/start.mjs --name merge-w43e --daemon-port 49618 --ui-port 3218 --fresh (stand-in model), then node scripts/bench/journeys/smoke.cjs merge-w43e, then node scripts/bench/stop.mjs --name merge-w43e --clean. Stop every bench, scratch home and worktree you started (stop.mjs needs --name; never pkill -f). Remove /tmp/frbench-merge-w43e-home at the end.
If a suite fails, find whether the merge caused it (run the same test on fix/w8j-plain-words and on ${BASE}); fix only a real merge break with a signed commit (trailers as above), never weaken a test, and say what you did. If it is not a merge break and you cannot fix it safely, do not push: report.
If all pass: check every commit in ${BASE}..HEAD has an SSH signature, then \`git push -u origin claude/nifty-knuth-f9udt0\` (retry up to 4 times on network errors with 2, 4, 8, 16 s waits; never force). Confirm with git ls-remote. Never print or log any token or key. Report.`, { label: 'merge:w8j-5', phase: 'Merge', schema: MERGE })
return r
