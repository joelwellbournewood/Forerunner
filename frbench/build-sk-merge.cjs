// Usage: node build-sk-merge.cjs <area key> <base sha (origin/claude/nifty-knuth-f9udt0 now)> <previous fix branch already merged, or "-">
// Writes /tmp/frbench/merge-sk-<key>.js: one merge agent for one reviewed SK area, modelled on merge-5-draft.js (W8j),
// with the checks that area needs (old store and money for sk-carried-nc; Postgres for a migration; the injection suite's
// skill and helper channels; state-api and approvals-web where touched). Launch with Workflow scriptPath.
const fs = require("fs");
const [key, BASE, prev = "-"] = process.argv.slice(2);
if (!key || !BASE) throw new Error("usage: node build-sk-merge.cjs <key> <base sha> [previous fix branch or -]");
const ph = JSON.parse(fs.readFileSync("/tmp/frbench/phaseE.json", "utf8"));
const area = ph.areas.find((a) => a.key === key);
if (!area || area.sub_run !== "SK") throw new Error(`${key} is not an SK area in phaseE.json`);
const EXTRA = {
  "sk-carried-nc": `- money checks on the merged code with an old store (never cut: W8j-mg4-loglines, W8j-rvpw-floorpaths, W8j-rvpw-appliedcap, W8j-rvcr-allowdefault). Step 0 below builds the old store before the merge. Open it with the merged code as bench merge-sk-nc at 0.80, then restart at 1.25 and 0.70 (scripts/bench/restart-daemon.mjs --env FORERUNNER_CHF_PER_USD=<rate>). At each rate read and write down: each old session's first feed line keeps the CHF it was started with; every spent figure (meter 'CHF x of CHF y', task budget lines, totals, the session log lines) now reads the CHF recorded with it and does not move with the rate (W8j-mg4-loglines: this is the fix to check; say exactly which figures still move); start-check with budgetChfMicro 8000000 gives workBudget chfMicro exactly 6400000 and 5000000 gives 4000000, and the chat start warning, the start gate and POST /sessions with useOtherCredential read the same (W8j-rvpw-floorpaths); Settings 'Budget per session' CHF 8.00; the plan allowance in CHF (W8j-rvcr-allowdefault, W8j-rvcr-allowformat: 'CHF 160.00 a month'); no USD anywhere the person reads. Screenshot the session page, Settings and the Start dialog at each rate, look at them, say what you saw in 'money'.
- the Quit walks (W8j-rvcr-mergequit: Merge, then Quit while the merge is in flight: no false 'merge in the app failed' record; W8j-rvcr-readyopenpr; W8j-rvquit-*): as the fix report says, on the bench; say what you saw in 'area_walk'.
- the phone and approvals web (W8j-fxpw-phoneinbox, W8j-fxpw-approvalsraw, W8j-fxfu-approvalscount): services/state-api's tests and apps/approvals-web's tests; read the same card and Update on the desktop, the phone (state-api with a throwaway Postgres cluster, as /tmp/frbench/runW8-W8j-merge-4.json field validation says) and approvals-web, and say in 'area_walk' whether the words and counts match.
- the crash walk (W8j-rvpw-crashrunning, never cut): hard-kill the daemon with the app open during a run: the run bar, header, Last result, task line and buttons say 'Not known now' or nothing, never running; after the restart, the true state.`,
  "skills-run": `- the injection suite with the skill channel on both billing paths (pnpm test:injection; say which skill cases ran); the live harness dry runs (pnpm --filter @forerunner/live test).
- the skills walk on the bench: a skill in the project's repository is on for that project; a task run loads exactly the skills switched on for it and the session log says which; a skill the person did not enable is never loaded (never cut). Say what you saw in 'area_walk'.`,
  "skills-find": `- the injection suite (a fetched skill's text is data); the skills walk on the bench: find a skill in a trusted source, fetch it with one press, choose projects and agents, update it from the Updates page; a skill's scripts run only where the run may run commands. Say what you saw in 'area_walk'.
- the merge meets 581c5f7a (one skills read per run: resolveRunSkillsFor in packages/runtime/src/skills/resolve.ts, the forRun port in packages/runtime/src/daemon/compose.ts, skillsForRun in packages/runtime/src/session/executor.ts): keep both, so a run still reads its project's skills once (packages/runtime/test/skills-read-once.test.ts passes) and with this area's per-project credential and last read; say how in 'conflicts'.
- the U-099 'Check in the app' steps use the app's own words ('Used in: Invoices: Coder', 'From <source>, version <commit>'), not 'Invoices: the coder'; read each step against the bench and fix the words in docs/status/UPDATE-LOG.md (a false step is a false sentence the owner reads). Check that U-099 and U-100 each appear exactly once in docs/status/UPDATE-LOG.md.
- docs/user-guide.md sentences the skills-find review found untrue, fixed at the merge: with sdk.hostCommands on, tasks on a Claude subscription can run a skill's scripts (the copy is made for cc:Bash), so do not say they cannot; sources are read again at the first search when older than an hour, not when Find skills opens; files whose names Windows cannot hold are left out of a fetched skill (say so next to the rule about skill names). Read each sentence against the code (copy-in.ts, fetch.ts, the Find skills dialog) and say what you changed in 'docs'. The review also found text conflicts with the work branch in docs/user-guide.md and scripts/bench/README.md: keep both sides.
- the Linux container case for SK-8 (sandbox.integration.test.ts 'skills-find, SK-8') cannot run here (no Docker): say so in 'validation' and read its result in CI's Linux job after the push.`,
  "skills-agents": `- the migration: git diff --stat ${BASE} HEAD -- packages/state/src/migrations shows skills-agents' migration (the next free number, expected 0014); run pnpm test:integration WITH Postgres (a throwaway cluster, as /tmp/frbench/runW8-W8j-merge-4.json field validation says) and an upgrade from a store built with ${BASE}'s code (say what you saw in 'migration').
- the injection suite with the skill channel for the project manager, chat and the critic; the plan card walk: the specialist's skills the task gets are shown and never more than the person allowed (never cut). Say what you saw in 'area_walk'.`,
  "helpers-core": `- the injection suite with the helper channel on both billing paths (a helper's result reaches the model as data); a helper never writes, never pushes, merges or comments, gets only skills its parent holds, runs on the cheaper model and its cost counts in the task's budget (never cut: read the cases and walk one on the bench). This machine has no Docker: the Linux container suite cannot run here; say so in 'validation' and check that the copy case exists and runs in CI's Linux job. Say what you saw in 'area_walk'.`,
  "helpers-visible": `- the helpers walk on the bench: the session log, the task's record and the Performance page show every helper, its cost in CHF and whether its work was used; Settings switches a specialist's helpers off and the next run has none. Say what you saw in 'area_walk'.
- the U-entry check steps (never cut, a false sentence the owner reads): helpers-core's live check (d) in docs/status/UPDATE-LOG.md says the injection notice 'Instructions in an agent\'s answer were ignored' shows in the Inbox; it is an urgent notification (notifications/producers.ts). Read every helper U-entry 'Check in the app' step against the bench and fix the words where they are wrong. See /tmp/frbench/helpers-visible-merge-extra.md.
- the helper container case (packages/runtime/test/helpers-container.integration.test.ts) on your own dockerd with every path under /tmp/frbench/merge-hv-dk and DOCKER_HOST set to its socket; say that it RAN (its describe title names the engine). Docker Hub may answer 429: pull the same image from mirror.gcr.io and tag it buildpack-deps:bookworm-scm, changing no test file. Stop the dockerd by the PID in its pidfile and remove the folder. After the push, read the CI Linux job's integration log for that case's title: a skip is not a pass; say plainly if it skipped.
- every item in /tmp/frbench/helpers-visible-merge-extra.md (read it whole): say for each what you checked and what you saw; the HL-22 money item is never cut (helpers on by default make the coder's calls dearer: the Start estimate, the plan card and the caps must count it, and a set budget is never exceeded).`,
  "live-early": `- the injection suite (pnpm test:injection): name the cases that cover W8j-stf-pausesender (a message whose body claims to be this session's own pause but comes from another agent is never set aside; read the from_agent_id check in packages/runtime/src/session/runner.ts) and W8j-lce-caveatabsent, and say they ran (never cut).
- the chat walk on the bench with the stand-in model, as the fix report lists: a recall question about a merged task answers from the record with its date (W8j-lce-absentwords, W8j-lce-factdates: no 'Shall I look that up?'); 'review the decisions for conflicts' finds the recorded decisions (W8j-lce-recallkind); 'let's not do X for now' is put off, not cancelled (W8j-lce-fornowpause); the chat footer's CHF and seconds equal the recorded turn's cost and time (W8j-lce-footernudge); a retry the critic sent back has its own cost line on the session page (W8j-lce-retrylogcost); the setup assistant's last screen states the caps this install has (W8j-lce-setupcap); Your files shows the project by name (W8j-lce-folder-id). Screenshot what you read, look at it, say what you saw in 'area_walk'.
- the pause walk (W8j-stf-pauselevels, never cut): at the Assisted and Advisor levels a pause pressed before the first task files no plan card, and the docs/user-guide.md sentence about it matches what the bench shows; say what you saw in 'area_walk'.
- the pull-request junk check (W8j-lce-pycache-repo, never cut): on the GitHub stand-in, a task whose run leaves tests/__pycache__/*.pyc opens a pull request with no __pycache__ or .pyc file; read the pull request's file list on the stand-in.
- the skills panel words (W8j-stf-sourcewords, never cut): with the GitHub stand-in answering 403 with a secondary rate limit, the panel does not say the project needs a sign-in; read what it says.
- No real-model run here: these are real-model findings and count as fixed only after the final check (step F) measures them again; say so in 'area_walk'.`,
  "sk-carried-rest": `- the races and fake-drift items: run each named UI test 5 times in a row (vitest --repeat or a loop) and say whether any failed; the walks the fix report lists, at least three. Say what you saw in 'area_walk'.`,
};
if (!EXTRA[key]) throw new Error(`no merge checks written for ${key}`);
const oldStore = key === "sk-carried-nc";
const prompt = `Merge one reviewed SK area of Forerunner into the work branch and push it.

Repository: the main checkout /home/user/Forerunner, on branch claude/nifty-knuth-f9udt0. It must be clean and equal to origin/claude/nifty-knuth-f9udt0 (expected ${BASE}); stop and report if not. Run every command from /home/user/Forerunner or with absolute paths; do not leave the shell in another directory.
${oldStore ? `
Step 0, before merging (the old store for the money check): build an old store with ${BASE}'s code at FORERUNNER_CHF_PER_USD 0.80 in a scratch worktree (git worktree add --detach /tmp/frbench/merge-sk-oldcode ${BASE}; pnpm install --frozen-lockfile there under the lock) and a bench named merge-sk-nc-old with its own home /tmp/frbench-merge-sk-home, on daemon port 49618, UI 3218 and the GitHub stand-in 49619 (check they are free with node or curl; ss is not installed). Through the UI, as /tmp/frbench/runW8-W8j-merge-3.json field old_store says: a project with Budget per session CHF 8 set in Settings; a Start with CHF 7 typed that runs to its end; a default Start; the intake session. Stop that bench without --clean and remove the scratch worktree.
` : ""}
Merge: \`git merge --no-ff --no-edit fix/${key}\` (SK area ${key}: ${area.title}; reports /tmp/frbench/runW8-SK-fix-${key}.json, /tmp/frbench/runW8-SK-review-${key}.json and, if present, /tmp/frbench/runW8-SK-fixup-${key}.json).${prev !== "-" ? ` fix/${key} was built on ${prev}, which is already merged; the merge must bring exactly ${key}'s own commits (check git diff ${BASE} HEAD --stat against git diff ${prev} fix/${key} --stat).` : ""} Where git reports conflicts, keep both sides' intent as /tmp/frbench/phaseE.json shared_files_sk says; list each conflict and how you resolved it.
The merge commit must be signed (check with \`git cat-file -p <sha> | grep -q 'BEGIN SSH SIGNATURE'\`) and its message must be the default 'Merge branch ...' subject ending with exactly these two lines:
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01RnhAjh3NRzs8pWu1az7fYz
No model identifiers anywhere else. The money rule is ADR 0008 point 2 and its dated amendments (docs/decisions/0008-money.md). The skills and helpers rules are the owner's D10 and its three addenda (/tmp/frbench/owner-decisions-2026-11-09.md).

Then validate the merged tree. Machine rule: one heavy command at a time, each as \`flock /tmp/frbench/heavy.lock <command>\`. The SK workflow runs its next area at the same time in its own worktree: never touch .claude/worktrees/* or its benches (fix-*, review-*, fixup-* on ports 49660-49690 and 3260-3290).
- pnpm install --frozen-lockfile ; pnpm audit --audit-level high
- DOCS_CHECK_BASE=origin/claude/nifty-knuth-f9udt0 pnpm check (it must say which docs it checked). Lint must have 0 warnings.
- the UI suite: cd apps/ui && npx vitest run --config vitest.config.ts ; Playwright with the local config (copy /tmp/frbench/pw-local.config.template.ts in as apps/ui/playwright.local.config.ts for the run, remove it after; never commit it)
- every service git diff --stat ${BASE} HEAD -- services shows (its package.json test command) and the approvals-web tests (cd apps/approvals-web && pnpm test) if apps/approvals-web changed; say what ran in 'services'.
- pnpm test:integration (with Postgres if git diff --stat ${BASE} HEAD -- packages/state shows changes) ; pnpm test:e2e ; pnpm test:injection
- the desktop shell if apps/desktop/src-tauri changed: cargo fmt --check, cargo clippy --all-targets -- -D warnings and cargo test with CARGO_TARGET_DIR=/tmp/frbench/cargo-target, each under the lock; say what ran in 'cargo' ('not changed' otherwise).
- the migration: say in 'migration' what git diff --stat ${BASE} HEAD -- packages/state/src/migrations shows.
${EXTRA[key]}
- the bench smoke journey: node scripts/bench/start.mjs --name merge-sk --daemon-port 49620 --ui-port 3220 --fresh (stand-in model), then node scripts/bench/journeys/smoke.cjs merge-sk, then node scripts/bench/stop.mjs --name merge-sk --clean. Stop every bench, cluster, scratch home and worktree you started (stop.mjs needs --name; never pkill -f).
If a suite fails, find whether the merge caused it (run the same test on fix/${key} and on ${BASE}); fix only a real merge break with a signed commit (trailers as above), never weaken a test, and say what you did. If it is not a merge break and you cannot fix it safely, do not push: report.
If all pass: check every commit in ${BASE}..HEAD has an SSH signature, then \`git push -u origin claude/nifty-knuth-f9udt0\` (retry up to 4 times on network errors with 2, 4, 8, 16 s waits; never force). Confirm with git ls-remote. Stand-in model only; never use FORERUNNER_ANTHROPIC_API_KEY or FORERUNNER_TEST_GITHUB_TOKEN. Never print or log any token or key. Report.`;
const MERGE = {
  type: "object",
  properties: {
    pushed: { type: "boolean" }, head_sha: { type: "string" },
    merged: { type: "array", items: { type: "string" } },
    conflicts: { type: "array", items: { type: "string" } },
    validation: { type: "array", items: { type: "string" } },
    migration: { type: "string" }, services: { type: "string" }, cargo: { type: "string" },
    money: { type: "string" }, area_walk: { type: "string" },
    smoke: { type: "string" }, signatures: { type: "string" },
    problems_left: { type: "array", items: { type: "string" } },
  },
  required: ["pushed", "head_sha", "merged", "conflicts", "validation", "migration", "services", "cargo", "money", "area_walk", "smoke", "signatures", "problems_left"],
};
const out = `export const meta = {
  name: 'forerunner-sk-merge-${key}',
  description: 'Merge SK area ${key} (reviewed) onto ${BASE} with full validation, the area checks, smoke, signature check and push',
  phases: [{ title: 'Merge' }],
}
const MERGE = ${JSON.stringify(MERGE)}
phase('Merge')
const r = await agent(${JSON.stringify(prompt)}, { label: 'merge:sk-${key}', phase: 'Merge', schema: MERGE })
return r
`;
new (Object.getPrototypeOf(async function () {}).constructor)("args", "agent", "pipeline", "parallel", "log", "phase", out.replace(/^export const meta = /m, "const meta = "));
const path = `/tmp/frbench/merge-sk-${key}.js`;
fs.writeFileSync(path, out);
console.log(path, "prompt chars", prompt.length);
