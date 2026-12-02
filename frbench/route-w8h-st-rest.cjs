// Routes what W8h's w8g-start-tail left (session lead, 2026-12-02 09:00 UTC): fix 3599e20 (new_problems), review fix-needed
// (1 blocking: holdgone on the person's other computer, for the fixup). Tag "(w8g-start-tail rest)". Idempotent.
const fs = require("fs");
const TAG = "(w8g-start-tail rest)";
const SRC = "Sources: runW8-W8h-fix-w8g-start-tail.json (3599e20), runW8-W8h-review-w8g-start-tail.json (fix-needed: holdgone on the other computer, for the fixup).";
const ST = [
  { id: "W8h-st2-typedbudget", severity: "major", never_cut: true, text: "Money (never cut; the fixer's new problem and review non-blocking 1, W8g-sm2-rate's sibling): apps/ui NewTaskDialog.tsx:235 and TaskDrawer.tsx:648/:683 turn a typed CHF task budget into USD at project.budget's rate; a project with no budget of its own carries Money 0/0, so the UI's default 0.80 is used. With FORERUNNER_CHF_PER_USD set, a typed CHF 1.00 is stored as USD 1.25 and shows as CHF 1.56. Convert at the daemon's rate (as W8g-sm2-rate did for the plan card and the Start dialog); UI cases with the variable set, the fake daemon in step." },
  { id: "W8h-st2-nodevice", severity: "major", never_cut: true, text: "Writing to the person's own work on another computer (never cut; review non-blocking 5): lastRunHere counts the work as here when this install's device id is null (a one-shot composed without device registration); on a shared store such a process could mark the other computer's kept work as gone. Treat a null device id as not here; a composed case on one store with two devices." },
  { id: "W8h-st2-statusbody", severity: "major", never_cut: true, text: "Security check (never cut until shown safe; the fixer's new problem and review non-blocking 10): in the B3 two-home case Bob's Forerunner updates the status issue's body (updateIssue #2). Check that the write touches only Bob's own part (his marker section, per ADR 0122 and the status-issue rules), never Ada's comment, marker or the guide part; add the assertion to the composed case, and fix the write if it can touch another Forerunner's part." },
];
const WF = [{ id: "W8h-st2-grouped", severity: "words", never_cut: true, text: "A promise kept after it is false (never cut; review non-blocking 8, the fixer's new problem): resultAfterWait (run-indicator.ts keptWorkGoneNow) rewrites only the one-task stored sentence; a grouped sentence ('\"A\" and \"B\": their pull requests open at your next Start once GitHub answers.') keeps its promise after one of them is gone, and status texts read elsewhere (chat's project status) see the gone mark only after a screen or start check runs the lazy sweep. Rewrite grouped sentences too and run the sweep before chat reads the status; unit and chat cases." }];
const WR = [
  { id: "W8h-st2-doccomments", severity: "polish", never_cut: false, text: "Misplaced doc comments (review non-blocking 2): keepsWorkFor sits between openWaitingPullRequest's JSDoc and the method (pr-executor.ts ~1469-1481); reviewWorktreeHere between prepareReview's JSDoc and prepareReview (~4039-4061); forgetGoneKeptWork between startCheckNow's JSDoc and startCheckNow (compose.ts ~4303-4307). Move each JSDoc back to its member." },
  { id: "W8h-st2-reviewhere", severity: "minor", never_cut: false, text: "reviewWorktreeHere's comment and capabilities.md say it makes no git or GitHub call, but for a repository project it calls gitHost.getRepo through targetOf/repoFor (and writes the known-repositories file) on every start check and plan with a pending review (review non-blocking 3). Decide repository-ness from project.repos without a GitHub read, or make the doc true." },
  { id: "W8h-st2-race", severity: "minor", never_cut: false, text: "forgetGoneKeptWork reads the waiting tasks and then checks for running sessions; a session that opens the pull request and ends between those awaits gets its reason overwritten with PR_KEPT_GONE_REASON while pr_url is set (review non-blocking 4). Re-read the reason before patching, or patch conditionally; a unit case." },
  { id: "W8h-st2-polish", severity: "words", never_cut: false, text: "After the gone mark (review non-blocking 6): the Last result repeats the title in one long line ('Did 1 task: \"X\". \"X\": the work kept here for GitHub is not on this computer any more, ...'); the Start dialog's refusal suggests adding a task rather than Redo; the Overview still says 'Changed by the last session: offline.md'. And monthKeptAtSentence drops the project's name when fewer than 12 characters fit, so with several stopped projects the bar does not say which one (review non-blocking 7). Fix the words; UI cases." },
  { id: "W8h-st2-exact", severity: "tests", never_cut: false, text: "The W8g-sm2-exacttext fallback case asserts the head of the sentence with startsWith only (review non-blocking 9); assert the whole sentence." },
];
const FINAL = { id: "W8h-st2-live", run: "F-W8-1", never_cut: false, text: "w8g-start-tail live checks (review): (1) real model with FORERUNNER_CHF_PER_USD=1.25: the plan card's total equals the session's 'It promised N tasks, about CHF X.'; (2) the stopped bar's Continue sentence with a real subscription limit and the cap below the budget; (3) a gone hold file on real GitHub; (4) own devices on one Postgres store: a review interrupted on one computer and continued on the other. " + TAG };
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const tri = (i, area) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area, evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` });
function counts(a) { a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length }; }
function add(a, items, pos) {
  a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = a.items.filter((x) => !items.some((i) => i.id === x));
  if (pos === "afterNC") { const k = a.problems.filter((p) => /never cut\]/.test(String(p))).length; a.problems.splice(k, 0, ...items.map(line)); a.items.splice(k, 0, ...items.map((i) => i.id)); }
  else { a.problems.push(...items.map(line)); a.items.push(...items.map((i) => i.id)); }
  counts(a);
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
  a.decisions.push(`Session lead, 2026-12-02 09:00 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from w8g-start-tail's fix and review. Items in this order: ${a.items.join(", ")}.`);
}
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  add(A("w8h-start-tests"), ST, "afterNC");
  add(A("w8f-words-fake"), WF, "afterNC");
  add(A("w8h-words-redo"), WR, "end");
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...ST.map((i) => tri(i, "w8h-start-tests")), ...WF.map((i) => tri(i, "w8f-words-fake")), ...WR.map((i) => tri(i, "w8h-words-redo")));
  }
  if (d.final_check_additions && Array.isArray(d.final_check_additions.w8f_leftovers)) {
    d.final_check_additions.w8f_leftovers = d.final_check_additions.w8f_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8f_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, "start-tests", A("w8h-start-tests").counts, "words-fake", A("w8f-words-fake").counts, "words-redo", A("w8h-words-redo").counts);
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8"));
const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...ST.map((i) => ({ ...i, area: "w8h-start-tests", note: TAG })), ...WF.map((i) => ({ ...i, area: "w8f-words-fake", note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2));
console.log("w8h-never-cut", keep.length);
