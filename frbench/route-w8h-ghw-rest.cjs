// Routes what W8h's w8h-github-work-rest left (session lead, 2026-12-02 02:00 UTC): fix 4eebe9d (new_problems), review
// fix-needed (B1, B2: the fixup builds those). Routed before the fixup ends because w8h-github-words starts right after it
// and reads phaseE.json at start; none of these is in the fixup's scope (B1, B2). Idempotent: tagged "(w8h-github-work-rest rest)".
const fs = require("fs");
const TAG = "(w8h-github-work-rest rest)";
const SRC = "Sources: runW8-W8h-fix-w8h-github-work-rest.json (4eebe9d), runW8-W8h-review-w8h-github-work-rest.json (fix-needed: B1 own merged redo, B2 Mark done's Undo, both for the fixup).";
const NC = [
  { id: "W8h-ghw3-stopreview", severity: "major", never_cut: true, text: "Money (never cut; the fixer's new problem and review non-blocking 7, W8g-ghw-B5case's sibling): when the person presses Stop now during the critic's review of any work (not only work whose pull request waits for GitHub), the task goes back to Ready and the next session runs the specialist again, paying twice. packages/runtime/src/session/runner.ts 'session stopped during the review' (about :4062) keeps the result for a review-only pass only for prWaitsForGitHub. Keep the specialist's result for every stopped review (the review-only pass reviews it next session, no specialist call); a composed case: Stop now during the critic's call, then Start: GET /costs shows no second specialist run, the review runs once." },
  { id: "W8h-ghw3-heldcost", severity: "words", never_cut: true, text: "A money sentence that promises a run (never cut; the fixer's new problem 3 and review non-blocking 2): a held task's Tasks row (any 'held' key, including the merged one) shows 'each run stops at CHF 2.40 (the coder's limit)' in the Cost column though no Start runs it (apps/ui TasksTab TaskCap for unfinished tasks; there before W8h; screenshot /tmp/frbench/fix-w8h-github-work-rest/steps/07-06-tasks-375.png). Show no per-run cap on a held row (or say it runs only once released), with UI cases at 375 px and desktop width." },
  { id: "W8h-ghw3-dialogstale", severity: "words", never_cut: true, text: "A false promise in the Start dialog (never cut; review non-blocking 1): the dialog uses the board's earlier read, so it can say 'This session runs \"Write the office hours in hours.md\" (about CHF 0.02)' for a task the session then holds (the other's merged same work, or a wait read since), and the session runs nothing. Read the board (or the holds) fresh for the dialog's plan sentence, or word it as 'if nothing holds it'; a composed case where the hold appears between two reads." },
];
const LOW = [
  { id: "W8h-ghw3-redomark", severity: "minor", never_cut: false, text: "W8f-left-2's corner (the fixer's new problem 2): a task the person redid here after Mark done, which then fails and is tried again, may read the merged hold again because its reason is no longer 'Redo asked by you'. Check against the fixup's Redo rule (9ab9a204, 'a task you redo is done here'); if it still happens, keep the redo intent through a retry, with a composed case." },
  { id: "W8h-ghw3-label", severity: "words", never_cut: false, text: "The held merged label uses the GitHub login unshortened (sameWorkMergedLabel through prOwnerWords); the other held labels cut it with shortTitle(login, 40). Shorten it the same way (review non-blocking 3)." },
  { id: "W8h-ghw3-fakecode", severity: "minor", never_cut: false, text: "The fake daemon's mark_done refusal answers code 'conflict' while the real daemon answers 'validation' (both 409); make them the same (review non-blocking 4)." },
  { id: "W8h-ghw3-jargon", severity: "words", never_cut: false, text: "The conflict card's new pushedMeanwhile steps name 'origin/<branch>' (git words); say it in the person's words, as the other card steps should (review non-blocking 5)." },
  { id: "W8h-ghw3-repeat", severity: "polish", never_cut: false, text: "Every Start in a project logs each held merged task's line again (review non-blocking 6); say it once per hold, as other holds should." },
];
const G = { id: "W8h-ghw3-design35", target: "session-lead", severity: "words", never_cut: false, text: "Design section 3.5's table still lists Mark done among the removed buttons; W8h's w8h-github-work-rest offers it only on a held row whose same work another Forerunner merged (ADR 0122's amendment), with Undo and a Changes line after the fixup. Add the row the fixer suggested to docs/design/core-experience.md 3.5: 'Ready, done in another Forerunner's merged pull request | Mark done | Closes it as done: the merged pull request did this work' (with its Undo). " + TAG };
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const tri = (i, area) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area, evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` });
function counts(a) { a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length }; }
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  const g = A("w8h-github-words");
  g.problems = g.problems.filter((p) => !String(p).includes(TAG)); g.items = g.items.filter((x) => !NC.some((i) => i.id === x));
  g.problems.unshift(...NC.map(line)); g.items.unshift(...NC.map((i) => i.id)); counts(g);
  g.size = `${g.counts.items} items, ${g.counts.never_cut} never cut (W8h split; ${TAG} added three never-cut items first). Cut line: the never-cut items first, then the rest in order; the last may end in not_done with the evidence.`;
  g.decisions = (g.decisions || []).filter((x) => !String(x).includes(TAG));
  g.decisions.push(`Session lead, 2026-12-02 02:00 UTC ${TAG}: added ${NC.map((i) => i.id).join(", ")} first (never cut) from w8h-github-work-rest's fix and review; this area may touch runner.ts's stopped-review branch, TasksTab's cost cell for held rows and the Start dialog's plan sentence for these items only. Items in this order: ${g.items.join(", ")}.`);
  const w = A("w8h-words-redo");
  w.problems = w.problems.filter((p) => !String(p).includes(TAG)); w.items = w.items.filter((x) => !LOW.some((i) => i.id === x));
  w.problems.push(...LOW.map(line)); w.items.push(...LOW.map((i) => i.id)); counts(w);
  w.decisions = (w.decisions || []).filter((x) => !String(x).includes(TAG));
  w.decisions.push(`Session lead, 2026-12-02 02:00 UTC ${TAG}: added ${LOW.map((i) => i.id).join(", ")} from w8h-github-work-rest's fix and review.`);
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...NC.map((i) => tri(i, "w8h-github-words")), ...LOW.map((i) => tri(i, "w8h-words-redo")));
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, "github-words", g.counts, "words-redo", w.counts);
}
const GP = "/tmp/frbench/phaseG-notes.json";
const gn = JSON.parse(fs.readFileSync(GP, "utf8"));
gn.items = gn.items.filter((x) => x.id !== G.id); gn.items.push(G);
fs.writeFileSync(GP, JSON.stringify(gn, null, 1));
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8"));
const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...NC.map((i) => ({ ...i, area: "w8h-github-words", note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2));
console.log("phaseG-notes", gn.items.length, "w8h-never-cut", keep.length);
