// Routes what w8g-github-work's fixup left (runW8-W8g-fixup-w8g-github-work.json, head bf2e2b8) — session lead, 2026-12-01 08:25 UTC:
// (1) review blocking 3 (the 'next Start opens its pull request' promise while Start is refused with nothing else ready) to
//     w8g-start-money, which owns start-check.ts, start-blocked.ts and StartSessionDialog.tsx (rule W8g-8) and has not started yet;
// (2) never-cut W8f-left-2 and -5, the review's composed case for blocking 5, W8f-left-4's UI cases at both widths, the user
//     guide's false 'cannot begin without GitHub' line, openWaitingPullRequest's push without the rebuild and its force push over
//     the person's own branch, and the ADR 0122 decision (j) line to a new first W8h area 'w8h-github-work-rest' (owning the same
//     files as w8g-github-work) and /tmp/frbench/w8h-never-cut.json.
// Idempotent: tagged "(w8g-github-work rest)".
const fs = require("fs");
const TAG = "(w8g-github-work rest)";
const SRC = "Sources: runW8-W8g-fix-w8g-github-work.json, runW8-W8g-review-w8g-github-work.json, runW8-W8g-fixup-w8g-github-work.json (fixup head bf2e2b8).";
const B3 = {
  id: "W8g-ghw-B3", severity: "major", never_cut: true,
  text: "A false sentence the person reads (never cut; w8g-github-work's review blocking 3, left by its fixup because the files are this area's under rule W8g-8): a done task whose pull request waits for GitHub says on its row, in Next and in the user guide that 'your next Start once GitHub answers opens its pull request' (packages/runtime/src/session/github-wait.ts PR_WAITS_DETAIL :29-30, prWaitsNext :55-57; docs/user-guide.md), but with nothing else ready the start check refuses the Start ('Nothing can run: no task is ready.', packages/runtime/src/session/start-blocked.ts :208 `if (runsWork(r) || f.busy) return null;`). Build the reviewer's preferred fix: a pull request waiting to be opened counts as something a Start does at no cost (startCheck returns the waiting pull requests; start-blocked lets such a Start through; StartSessionDialog's planSentence says it opens the waiting pull request and costs nothing); a Start then opens it when GitHub answers. Done: two-home composed case (GitHub off during the run, back after: the Start is not refused and opens the pull request with no model call; GET /costs unchanged), the Start dialog's exact sentence in a UI case, the fake daemon in the same commit, a real-daemon start-check case.",
};
const REST = [
  { id: "W8f-left-2", severity: "major", never_cut: true, text: "Money (never cut; left by w8g-github-work's fix and fixup for context): once the other Forerunner merges its pull request for the same work, the task here becomes Ready again and the next Start pays for a run. Build: next to sameWorkWaiting in packages/runtime/src/loop/status-read.ts (about :366-384) a matcher over githubRead.read.merged (same title and every file); use it in the before-claim leave rule in packages/runtime/src/session/runner.ts (about :2960, just after `const same = sameWorkWaiting(...)`), leaving the task to the person with one log line and Next's words; offer a 'Mark done' action (task-actions.ts, TasksTab/TaskDrawer held branch, api-types/contracts; a route only if needed). Two-home composed case (Bob merges; Ada's Start pays nothing for it), restart case, real-daemon and fake-daemon cases." },
  { id: "W8f-left-5", severity: "tests", never_cut: true, text: "A missing test of a never-cut line (W8e-left-4): pushHeldWork's non-access push failure has no case. The branch is in pushKept (packages/capabilities/src/githost/pr-executor.ts, the catch after git.push); an 'unreachable' failure now ends in githubWait. Write the http case in the shape of two-installs-feed-tail.test.ts 'a kept push is brought up to date' (about :782) with the kept push rejected by a stand-in pre-receive refusal: outcome 'failed', the exact pushFailedWords sentence, the hold file kept, no specialist call, GET /costs unchanged." },
  { id: "W8g-ghw-B5case", severity: "tests", never_cut: true, text: "A missing test of a never-cut line (W8f-left-1, review blocking 5): the composed case 'GitHub drops during the run, the review is refused, then GitHub is down at the next session and comes back' was not written (the data path has a unit case; prepareReview's guard is covered by reading only). Write it in apps/ui/test/two-installs-feed-tail.test.ts with holdModelCalls on the critic role and stopSession, then two Starts: the kept work is not paid again and its pull request opens once GitHub answers." },
  { id: "W8g-ghw-4ui", severity: "tests", never_cut: true, text: "A missing test of a never-cut line (W8f-left-4): UI cases at 375 px and desktop width for a held task's row and drawer. Add next to the heldWhy case in apps/ui/test/project.test.tsx (about :1290): harness.daemon.state.heldWhy set, the row label and the drawer line in Next's exact words at both widths, and no Pause." },
  { id: "W8g-ghw-guide", severity: "words", never_cut: true, text: "A false sentence the person reads (w8g-github-work review non-blocking 2): docs/user-guide.md:166 says 'A task that has not begun on this computer yet cannot begin without GitHub: its row reads 'Waiting for GitHub''. On the bench, with only GitHub's API down, a new task with no copy cloned over git from the remembered address, ran and was kept. Make the sentence true for both cases (API down but git up; both down), checked by a composed case for each, and keep the row's words in step." },
  { id: "W8g-ghw-push", severity: "major", never_cut: true, text: "Writing to the person's own work on GitHub (w8g-github-work review non-blocking 4): openWaitingPullRequest (packages/capabilities/src/githost/pr-executor.ts) pushes the kept commit without the rebuild step (ADR 0111) and force-pushes when the host branch is not an ancestor of the kept commit, which can overwrite a commit the person pushed to their own task branch on GitHub while the work waited. Bring it in line with executeIn's push (rebuild, then mergeMoved or rebaseOnto, no force over commits that are not Forerunner's own), with a case where the person pushed a commit to the branch while GitHub was down for this computer: the commit survives." },
  { id: "W8g-ghw-adr", severity: "words", never_cut: false, text: "Decision (j) record (session lead, 2026-12-01): append a dated amendment to docs/decisions/0122-*.md: no Inbox card for a task that waits for another Forerunner's pull request; the row, drawer, Next, the Ready line and the session log say it." },
];
// (1) B3 into w8g-start-money, first.
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const sm = d.areas.find((a) => a.key === "w8g-start-money");
  if (!sm) throw new Error("no w8g-start-money in " + P);
  sm.problems = sm.problems.filter((p) => !String(p).includes(TAG));
  sm.problems.unshift(`[${B3.severity}, never cut] ${B3.id}: ${B3.text} ${TAG} ${SRC}`);
  sm.items = [B3.id, ...sm.items.filter((x) => x !== B3.id)];
  sm.counts = { items: sm.items.length, never_cut: sm.problems.filter((p) => /never cut\]/.test(String(p))).length };
  sm.fix_scope = String(sm.fix_scope).replace(/Items in this order: /, `Items in this order: ${B3.id}, `).replace(new RegExp(`${B3.id}, ${B3.id}, `, "g"), `${B3.id}, `);
  // (2) the new first W8h area.
  const key = "w8h-github-work-rest";
  const gw = d.areas.find((a) => a.key === "w8g-github-work");
  const area = {
    key,
    title: "What w8g-github-work could not finish: work the other person already merged is never paid for again, a kept push that fails says so, the outage's pull request is pushed without overwriting your own commits, and the guide says only what is true.",
    problems: REST.map((i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`),
    decisions: [
      "Session lead, 2026-12-01 08:25 UTC: this area takes what w8g-github-work's fix and fixup left for lack of context (both ran out after the larger items). Its never-cut items come first and are never left in not_done. Start from W8g's merge. Rule W8g-2 (w8g-github-work's regions of pr-executor.ts, runner.ts, status-read.ts, server.ts projectTaskViews, task-actions.ts and the two-installs tests) applies to this area as it did to w8g-github-work. " + TAG,
      ...(gw ? gw.decisions.filter((x) => !String(x).includes("06:20 UTC fixup note")) : []),
    ],
    u_entries: [],
    root_causes: [],
    fix_scope: `Wave 8 area ${key}, sub-run W8h (wave 41). Items in this order: ${REST.map((i) => i.id).join(", ")}. ${TAG}`,
    files: gw ? gw.files : [],
    acceptance: REST.map((i) => `${i.id}: ${i.text.split("Done:")[1] || "built with its failing-first case at the person's boundary, as the item says."}`.slice(0, 600)),
    depends_on: ["w8g-github-work (merged in W8g)"],
    handoff_items: [],
    owner_questions: [],
    size: `Medium: ${REST.length} items, ${REST.filter((i) => i.never_cut).length} never cut. Cut line: none above the ADR line; the ADR line is last.`,
    sub_run: "W8h",
    wave: 41,
    items: REST.map((i) => i.id),
    counts: { items: REST.length, never_cut: REST.filter((i) => i.never_cut).length },
  };
  const at = d.areas.findIndex((a) => a.key === key);
  if (at >= 0) d.areas[at] = area; else d.areas.push(area);
  if (Array.isArray(d.sub_runs)) {
    const h = d.sub_runs.find((s) => s.name === "W8h");
    if (h) { h.keys = [key, ...h.keys.filter((k) => k !== key)]; if (!String(h.note).includes(TAG)) h.note += ` Session lead, 2026-12-01 08:25 UTC: ${key} runs first in W8h; it carries never-cut items w8g-github-work could not finish. ${TAG}`; }
  }
  if (P.endsWith("phaseE.json")) {
    d.triage = (d.triage || []).filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push({ n: B3.id, item: `${B3.id}: ${B3.text}`, decision: "fix", area: "w8g-start-money", evidence: SRC, note: `${TAG} never cut` });
    for (const i of REST) d.triage.push({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: key, evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` });
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 1));
}
// (3) the open never-cut list for W8h.
const NC = "/tmp/frbench/w8h-never-cut.json";
const nc = fs.existsSync(NC) ? JSON.parse(fs.readFileSync(NC, "utf8")) : { why: "Never-cut items (money, security, privacy, writing to another person's or the person's own work, a false sentence the person reads, a missing test of a never-cut line) still open after a W8g area; built in W8h. The session lead classes reviewer non-blocking items by the never-cut rule.", items: [] };
nc.items = nc.items.filter((x) => !String(x.why || "").includes(TAG));
for (const i of REST.filter((x) => x.never_cut)) nc.items.push({ area: "w8g-github-work", stage: "after fixup (bf2e2b8)", problem: `${i.id}: ${i.text.slice(0, 400)}`, why: `Routed to W8h's first area w8h-github-work-rest. ${TAG}` });
nc.items.push({ area: "w8g-github-work", stage: "after fixup (bf2e2b8)", problem: `${B3.id}: ${B3.text.slice(0, 300)}`, why: `Routed to w8g-start-money (W8g, not started yet; rule W8g-8 owns the files). ${TAG}` });
fs.writeFileSync(NC, JSON.stringify(nc, null, 1));
console.log("start-money gets", B3.id, "; W8h first area w8h-github-work-rest with", REST.length, "items; w8h-never-cut", nc.items.length);
