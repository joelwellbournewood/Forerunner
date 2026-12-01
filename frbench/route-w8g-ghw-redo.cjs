// Routes what the W8g redo of w8g-github-work left (session lead, 2026-12-01 13:25 UTC):
// review non-blocking (runW8-W8g-review-w8g-github-work.json) and fixup new_problems (runW8-W8g-fixup-w8g-github-work.json, head 4a0d7fd).
// Idempotent: tagged "(w8g-github-work redo rest)".
const fs = require("fs");
const TAG = "(w8g-github-work redo rest)";
const SRC = "Sources: runW8-W8g-fix-w8g-github-work.json (0a6ff74), runW8-W8g-review-w8g-github-work.json, runW8-W8g-fixup-w8g-github-work.json (fixup head 4a0d7fd).";
const FEED = [{ id: "W8g-ghw2-lapsed", severity: "words", never_cut: true, area: "w8f-feed-tail", text: "A false sentence the person reads (never cut; w8g-github-work review non-blocking, the fixer's new problem): when the status read fails and the last good read's line has lapsed, the runner keeps the task's needs-files or same-work wait (W8f-left-3), but the Tasks row and the Overview's Next read 'Ready': heldWhyNow (packages/runtime/src/daemon/server.ts) uses only fresh lines and has no record that the last read failed. Build a persisted 'last read failed' mark on the status board (packages/runtime/src/loop/status-board.ts, this area's file) and let heldWhyNow keep the held words while it is set. Done: a composed case (status read fails with the last read's line lapsed: row and Next say the task waits for the other's work in Next's words, not 'Ready'), a restart case, the fake daemon in the same commit." }];
const START = [{ id: "W8g-ghw2-handsoff", severity: "minor", never_cut: false, area: "w8g-start-money", text: "Hands-off setting (start_by_itself, off by default), not verified (w8g-github-work review non-blocking): a ready task with GITHUB_WAIT_REASON counts as runnable, so the sweeps could start sessions that only wait again (no model cost) while GitHub stays down. Verify with a failing case first; if real, leave GITHUB_WAIT_REASON tasks out of what a hands-off start counts, or start at most once per GitHub answer. Keep it consistent with W8g-ghw-B3 (a waiting pull request counts as a no-cost Start)." }];
const REST = [
  { id: "W8g-ghw2-filter", severity: "words", never_cut: true, text: "A false label the person reads (never cut; w8g-github-work review non-blocking): a ready task that could not begin because GitHub did not answer has display key 'waiting', so the Tasks tab's Status filter lists 'Waiting for GitHub' under 'Waiting for a task', which it is not. Give it a key or filter entry of its own (append-only in packages/runtime/src/daemon/api-types.ts; TasksTab filter), with a UI case and the fake daemon in step." },
  { id: "W8g-ghw2-redo-branch", severity: "major", never_cut: true, text: "Writing to the person's own work on GitHub, not verified (never cut until disproved; w8g-github-work review non-blocking): a Redo of a task whose pull request was merged, run while GitHub is down: lastKnownPr resumes on the old branch; if GitHub is still down at the push, the kept work keeps the old branch name and pushKept has no freshBranch rule, so its pull request may open on a branch name GitHub kept after the merge. Write the failing case first (composed, stand-in GitHub down at the push, then back); if real, give pushKept the same fresh-branch rule as the normal push; if not, record the evidence." },
  { id: "W8g-ghw2-lastresult", severity: "words", never_cut: false, text: "The Last result for a session whose task's pull request waits for GitHub reads 'Did 1 task: \"...\". Nothing left.' without the wait (w8g-github-work review non-blocking). Next and the row say it; add the wait to the Last result line." },
  { id: "W8g-ghw2-nextclause", severity: "words", never_cut: false, text: "While a done task's review waits for room, Next lists it as '\"<title>\": Review waits for room in its budget', its row label used as a clause (fixup new problem; there before this area). Give Next its own sentence for this case." },
  { id: "W8g-ghw2-title", severity: "polish", never_cut: false, text: "packages/runtime/src/session/github-wait.ts quoted() does not shorten titles while the other log lines use oneLine(title, 60): a very long title makes the log and result line long. Use oneLine(title, 60)." },
];
const FINAL = { id: "W8g-ghw2-heldrow-live", run: "F-W8-2", never_cut: false, text: "Real GitHub, two accounts on forerunner-sandbox (w8g-github-work review non-blocking): after the other person merges, look at a held task's row and drawer and at Next on real GitHub: they say it waits for the other's work, then leave it to the person; and walk GitHub down at a start and back (rule (A)) with the kept work's pull request opening once GitHub answers. " + TAG };
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const tri = (i, area) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area, evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` });
function addTo(a, items, where) {
  a.problems = a.problems.filter((p) => !String(p).includes(TAG));
  a.items = a.items.filter((x) => !items.some((i) => i.id === x));
  if (where === "first") { a.problems.unshift(...items.map(line)); a.items.unshift(...items.map((i) => i.id)); }
  else if (where === "afterFirst") { a.problems.splice(2, 0, ...items.map(line)); a.items.splice(2, 0, ...items.map((i) => i.id)); }
  else { // before the ADR line (last)
    const k = a.items.indexOf("W8g-ghw-adr"); const pk = a.problems.findIndex((p) => String(p).includes("W8g-ghw-adr:"));
    a.items.splice(k < 0 ? a.items.length : k, 0, ...items.map((i) => i.id));
    a.problems.splice(pk < 0 ? a.problems.length : pk, 0, ...items.map(line));
  }
  a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length };
  a.decisions = (a.decisions || []).filter((d) => !String(d).includes(TAG));
  a.decisions.push(`Session lead, 2026-12-01 13:25 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from the W8g redo of w8g-github-work (${items.filter((i) => i.never_cut).length ? "never-cut ones first in their class, never left in not_done" : "below the never-cut items"}). Items in this order: ${a.items.join(", ")}.`);
}
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  addTo(A("w8f-feed-tail"), FEED, "first");
  addTo(A("w8g-start-money"), START, "afterFirst");
  addTo(A("w8h-github-work-rest"), REST, "beforeAdr");
  const r = A("w8h-github-work-rest");
  r.size = `Medium: ${r.counts.items} items, ${r.counts.never_cut} never cut. Cut line: the never-cut items first; then W8g-ghw2-lastresult, -nextclause, -title; the ADR line is last.`;
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...FEED.map((i) => tri(i, "w8f-feed-tail")), ...START.map((i) => tri(i, "w8g-start-money")), ...REST.map((i) => tri(i, "w8h-github-work-rest")));
  }
  if (d.final_check_additions && Array.isArray(d.final_check_additions.w8f_leftovers)) {
    d.final_check_additions.w8f_leftovers = d.final_check_additions.w8f_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8f_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, "feed", A("w8f-feed-tail").counts, "start", A("w8g-start-money").counts, "rest", r.counts);
}
const NC = "/tmp/frbench/w8h-never-cut.json";
const nc = JSON.parse(fs.readFileSync(NC, "utf8"));
const arr = Array.isArray(nc) ? nc : nc.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...REST.filter((i) => i.never_cut).map((i) => ({ ...i, area: "w8h-github-work-rest", note: TAG })));
fs.writeFileSync(NC, JSON.stringify(Array.isArray(nc) ? keep : { ...nc, items: keep }, null, 2));
console.log("w8h-never-cut", keep.length);
