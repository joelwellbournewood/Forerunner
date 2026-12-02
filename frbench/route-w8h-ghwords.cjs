// Routes what W8h's w8h-github-words left (session lead, 2026-12-02 04:08 UTC): fix d3f8bfb (new_problems) and review
// fix-needed (1 blocking: the Last result's 'and N more' cap, for the fixup). Routed while the fixup runs because
// w8h-own-devices-rest starts right after it; none of these is in the fixup's scope. Tag "(w8h-github-words rest)".
const fs = require("fs");
const TAG = "(w8h-github-words rest)";
const SRC = "Sources: runW8-W8h-fix-w8h-github-words.json (d3f8bfb), runW8-W8h-review-w8h-github-words.json (fix-needed: the Last result's cap, for the fixup).";
const OD = [{ id: "W8h-ghwd-recovery", severity: "major", never_cut: true, text: "Money (never cut; review non-blocking 1, W8h-ghw3-stopreview's sibling): packages/runtime/src/session/recovery.ts reviewBackToReady (startup recovery after a hard end, and lapseClaims for a review claim that lapsed) puts an in_review task back to Ready without keepForReview, so the next Start runs the specialist again and pays twice (bench walk 5: /tmp/frbench/review-w8h-github-words/steps/walk5-result.json, script walk5-hard-end-during-review.cjs). Keep the specialist's result for review in both paths (as W8h-ghw3-stopreview did for Stop now); a composed case with a hard end during the critic's call and a restart: GET /costs shows no second specialist run." }];
const WF = [
  { id: "W8h-ghwd-credfilter", severity: "words", never_cut: true, text: "A false label (never cut; the fixer's new problem, W8g-ghw2-filter's sibling): a ready task that a Claude credential holds still has display key 'waiting' (packages/runtime/src/daemon/task-words.ts, the credentialWait branch after the GitHub wait), so the Tasks tab's Status filter lists it under 'Waiting for a task'. Append a key (e.g. 'claude') with its own filter entry, as W8g-ghw2-filter did for GitHub; UI case and the fake daemon in step." },
  { id: "W8h-ghwd-header", severity: "words", never_cut: true, text: "A false sentence (never cut; review non-blocking 2, lastresult's sibling): the Overview header says 'Done: all 2 tasks. 2 pull requests wait for you to merge.' while one of them has not opened yet ('its pull request opens at your next Start once GitHub answers') (daemon/project-status.ts). Count only opened pull requests as waiting to merge and say the other's wait in the same line; a real-daemon case." },
  { id: "W8h-ghwd-cutread", severity: "words", never_cut: true, text: "Two lines that read as a contradiction (never cut; review non-blocking 4): right after GitHub is cut, the On GitHub block reads 'GitHub cannot be read right now (since 03:22).' directly above 'Read from GitHub just now.' (bench steps 15 and 16). While the cannot-be-read line shows, say 'Last read from GitHub ...'; a UI case." },
];
const WR = [
  { id: "W8h-ghwd-oneplace", severity: "words", never_cut: false, text: "Session lead's decision on review non-blocking 3 (design section 5 rule 10, one place per fact): the Overview's Last result and Next repeat the identical sentence for a waiting pull request. Keep the full sentence in Next; the Last result names the waiting pull requests in a short clause ('2 pull requests open once GitHub answers'), within its cap." },
  { id: "W8h-ghwd-allwait", severity: "words", never_cut: false, text: "A project whose tasks all wait for GitHub shows the header '<project> · 0 of 2 done · Open Tasks' with no word of GitHub (project-status.ts has no branch for the GitHub wait; fixer's new problem, review non-blocking 7). Say they wait for GitHub; a real-daemon case." },
  { id: "W8h-ghwd-clock", severity: "minor", never_cut: false, text: "GitHubFeed.fresh (daemon/github-feed.ts) waits with a raw setTimeout, not the Clock; while GitHub hangs (not refuses), every start-check, including the budget field's re-checks as it is typed, waits up to 5 s on the same in-flight read (review non-blocking 5). Use the Clock and do not re-check per keystroke while a read is in flight; a unit case with a fake clock." },
];
const FINAL = { id: "W8h-ghwd-live", run: "F-W8-1", never_cut: false, text: "Real GitHub (w8h-github-words): time the Start dialog on real GitHub and on a network that drops packets (GitHubFeed.fresh waits up to 5 s); walk W8g-feed2-firstsight with two homes and the GraphQL comment edit history on github.com. " + TAG };
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const tri = (i, area) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area, evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` });
function counts(a) { a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length }; }
function add(a, items, pos) {
  a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = a.items.filter((x) => !items.some((i) => i.id === x));
  if (pos === "first") { a.problems.unshift(...items.map(line)); a.items.unshift(...items.map((i) => i.id)); }
  else { a.problems.push(...items.map(line)); a.items.push(...items.map((i) => i.id)); }
  counts(a);
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
  a.decisions.push(`Session lead, 2026-12-02 04:08 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} ${pos === "first" ? "first (never cut)" : "at the end"} from w8h-github-words' fix and review. Items in this order: ${a.items.join(", ")}.`);
}
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  add(A("w8h-own-devices-rest"), OD, "first");
  add(A("w8f-words-fake"), WF, "first");
  add(A("w8h-words-redo"), WR, "end");
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...OD.map((i) => tri(i, "w8h-own-devices-rest")), ...WF.map((i) => tri(i, "w8f-words-fake")), ...WR.map((i) => tri(i, "w8h-words-redo")));
  }
  if (d.final_check_additions && Array.isArray(d.final_check_additions.w8f_leftovers)) {
    d.final_check_additions.w8f_leftovers = d.final_check_additions.w8f_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8f_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, "own-devices-rest", A("w8h-own-devices-rest").counts, "words-fake", A("w8f-words-fake").counts, "words-redo", A("w8h-words-redo").counts);
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8"));
const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...OD.map((i) => ({ ...i, area: "w8h-own-devices-rest", note: TAG })), ...WF.map((i) => ({ ...i, area: "w8f-words-fake", note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2));
console.log("w8h-never-cut", keep.length);
