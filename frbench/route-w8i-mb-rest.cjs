// Routes what W8i's w8i-redo-minor-b (area 7) left (session lead, 2026-12-03 19:25 UTC): fix ea78d134 not_done and new_problems,
// and the review's non-blocking items (the two blocking items are in the running fixup). Money items go to w8j-chf-budgets
// (never cut first); tests to w8i-redo-tests (area 8, not started); one Start sentence to w8j-start-truth; ids and raw words
// on screens become a new W8j area, w8j-plain-words. Tag "(w8i-redo-minor-b rest)". Idempotent.
const fs = require("fs");
const TAG = "(w8i-redo-minor-b rest)";
const SRC = "Sources: runW8-W8i-fix-w8i-redo-minor-b.json (ea78d134) not_done and new_problems; runW8-W8i-review-w8i-redo-minor-b.json non_blocking.";
const CHF = [
  { id: "W8i-mb-cutround", severity: "major", never_cut: true, text: "Money the person reads (never cut): the paused-before-the-budget card's cut-replies figure (W8i-tc-replycut) is a sum of each call's CHF rounded separately, so it can differ from the ledger's total by CHF 0.01. Sum the exact amounts (micro-USD at the day's rate) and round once; a case with three calls whose rounded parts sum differently from the rounded total." },
  { id: "W8i-mb-estscope", severity: "major", never_cut: true, text: "Estimates can be stale (never cut, money; area 7 review): oneEstimateRead's AsyncLocalStorage scope (packages/runtime/src/daemon/compose.ts around 2843; server.ts GET middleware) is inherited by timers and async work started inside a GET and by the long-lived SSE GET streams (server.ts around 481, 2765, 3446, 4292), so an estimate read later in that work reuses the first read until the stream ends. Scope the one-read cache to the request's own synchronous answer (exit the store before streams and timers, or key it by request and clear it when the response is sent); a case where an SSE stream stays open across a price change and a later estimate reads the new figure." },
  { id: "W8i-mb-stateapichf", severity: "minor", never_cut: false, text: "The state service (services/state-api) stores change cards as the sender gives them and formats no CHF itself, so an old phone build can leave 'CHF 15' (no decimals) there. Format CHF with two decimals where the service builds or returns card text, or note why it cannot; a case." },
];
const TESTS = [
  { id: "W8i-ma-syncpage", severity: "minor", never_cut: false, text: "Not done in area 7 (plan in its report): syncPrAnswers / answeredPrCards (packages/runtime pr-answers.ts:191) pages through all the person's answered decision cards at every sync. (1) a HumanRequestRepo method (packages/state/src/repos/human-request.ts) for the human's answered decision requests with updated_at >= ?, ordered by updated_at and id, paged; (2) a per-daemon in-memory watermark: highest updated_at seen minus a few minutes; (3) the first sync after a daemon start still reads everything, so a take-out cut short by a crash is still found; (4) a state docs.ts entry, a case with many old applied cards that checks only new ones are read, and a restart case." },
  { id: "W8i-mb-holdthinui", severity: "minor", never_cut: false, text: "The holdthin two-installs case (area 7) calls scheduler.requestStart directly; add the same case through the UI client's Start (the person's boundary), as the grouped case does." },
  { id: "W8i-mb-e2eguard", severity: "minor", never_cut: false, text: "pnpm check does not run tests/e2e, so a RuntimeApp field the phase 5 harness (tests/e2e/src/gate5-daemon.ts) builds by hand can go missing unseen until test:e2e (it happened with oneEstimateRead). Add a typecheck-time guard (a satisfies over the harness's field list, or build it from the real composer) so pnpm check catches it." },
  { id: "W8i-mb-biome", severity: "minor", never_cut: false, text: "Pre-existing biome useOptionalChain warnings at packages/runtime/src/.../task.ts:1280 and 1632 and executor.ts:2772: fix them without changing behaviour." },
];
const ST = [
  { id: "W8i-mb-alldone", severity: "minor", never_cut: false, text: "After a Start pressed when every task was done, the Overview says 'Nothing could run: no task is ready.' beside 'Done: all 2 tasks' (pre-existing; area 7 bench 08-after-overview.png). When every task is done, say that nothing was left to run (one sentence, no repeat of the Done line); a case." },
];
const PW = [
  { id: "W8i-mb-commitid", severity: "minor", never_cut: false, text: "person-questions.ts:1074 writes '(request <id>)' into the answers' commit message in the person's workspace, which can reach GitHub through the pull request. Write the question's words, not an id; a case on the commit message." },
  { id: "W8i-mb-phoneraw", severity: "minor", never_cut: false, text: "The phone Inbox (apps/ui/src/mobile/InboxScreen.tsx:131) shows the raw request.why, the steps, and raw risk and kind badges ('[high]' step labels), against design section 5 (no raw states). Show the same plain sentences and labels the desktop Inbox shows; a 375px case." },
  { id: "W8i-mb-watchid", severity: "minor", never_cut: false, text: "daemon/adapters.ts:88: the model watch's recommendedAction says 'Decide in the inbox (request <id>)' (tests/e2e/scenarios/phase7-gate.integration.test.ts:922 asserts it). Say where to decide without the id; change the assertion to the new sentence." },
  { id: "W8i-mb-modelid", severity: "minor", never_cut: false, text: "person-questions.ts:724/725 and findings.ts:757 give request ids to the model in tool results and agent messages; a model can echo them to the person. Give the model the question's title, or strip ids from what it can say back (the chat already removes tool names); a case where the model echoes the result." },
  { id: "W8i-mb-calibcode", severity: "minor", never_cut: false, text: "The calibration's non-held 'review_errors: ...' reason is still a raw code in the notice. Say it in words, as the held-reviews reason now does." },
  { id: "W8i-mb-capbuttons", severity: "minor", never_cut: false, text: "The month-cap card's buttons are the raw lowercase options 'approve on device' and 'reject' (pre-existing). Use the card's plain button words (sentence case, says what happens)." },
  { id: "W8i-mb-applied160", severity: "minor", never_cut: false, text: "The applied line of an answered change card is cut at 160 characters, so the merge-mode Done line ends '...once the critic…'. Use a shorter applied sentence for the card (what changed, from and to), so it is never cut in the Inbox." },
  { id: "W8i-mb-oldplural", severity: "minor", never_cut: false, text: "Old stored session-review cards can still read '1 of the 2 tasks ... are done' (plural mismatch); new cards use plainPlurals. Re-word old cards when read, or note why not; a case with an old stored card." },
  { id: "W8i-mb-fakeceiling", severity: "minor", never_cut: false, text: "The fake state service still says 'Raise the monthly hard ceiling' ('ceiling' is listed in design section 5 rule 6). Use the real service's words." },
];
const WAREA = {
  key: "w8j-plain-words", title: "No id, raw code or raw state reaches the person: on the phone, in the Inbox, in commit messages, or through the model.",
  items: [], problems: [], decisions: [], u_entries: [], root_causes: ["Each writer builds its own sentence and some still pass ids, codes or raw fields through (commit messages, the model watch, the phone Inbox, calibration notices); the fake service has its own words."],
  fix_scope: "Wave 8 area w8j-plain-words, sub-run W8j (wave 43), after w8j-start-truth: ids, raw codes and raw states that still reach the person.",
  files: ["packages/runtime (person-questions.ts, findings.ts, daemon/adapters.ts, calibration notices, answered cards), apps/ui (mobile/InboxScreen.tsx, Inbox), services/state-api fake, tests/e2e phase7 gate, docs/maintainers"],
  acceptance: ["No screen, card, commit message or model-facing result the person can see carries a request id or raw code; the phone Inbox says what the desktop Inbox says; each changed sentence has a case."],
  depends_on: ["W8i merged"], handoff_items: [], owner_questions: [], size: "One area, nine minor items.", sub_run: "W8j", wave: 43,
};
const FINAL = { id: "W8i-mb-notes", run: "F-W8-1", never_cut: false, text: "w8i-redo-minor-b notes: (1) The review did not walk failedresult, blockerlength, the fakecode held row or mobilechf on the bench (they need failure mocks, GitHub, two homes or the phone); the named fake/real twins cover them at GET /inbox: walk them in F. (2) W8h-ghw3-fakecode: the daemon answers code 'conflict' (cause 'validation'), not 'validation'; the fake now matches. (3) Review B2: if the cut sentence moves under Details, a test must open Details (the fixup was asked to). " + TAG };
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const tri = (i, area) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area, evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` });
function counts(a) { a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length }; }
function add(a, items) {
  a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = (a.items || []).filter((x) => !items.some((i) => i.id === x));
  const k = a.problems.filter((p) => /never cut\]/.test(String(p))).length;
  const kItems = a.items.filter((x) => a.problems.some((p) => /never cut\]/.test(String(p)) && String(p).includes(`] ${x}:`))).length;
  const nc = items.filter((i) => i.never_cut), rest = items.filter((i) => !i.never_cut);
  a.problems.splice(k, 0, ...nc.map(line)); a.items.splice(kItems, 0, ...nc.map((i) => i.id));
  a.problems.push(...rest.map(line)); a.items.push(...rest.map((i) => i.id));
  counts(a);
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
  a.decisions.push(`Session lead, 2026-12-03 19:25 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from w8i-redo-minor-b. Items in this order: ${a.items.join(", ")}.`);
}
const ROUTE = [["w8j-chf-budgets", CHF], ["w8i-redo-tests", TESTS], ["w8j-start-truth", ST], ["w8j-plain-words", PW]];
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  if (!d.areas.find((a) => a.key === WAREA.key)) d.areas.push(JSON.parse(JSON.stringify(WAREA)));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  // W8i-ma-syncpage was already in w8i-redo-minor-b (not done there): remove it from minor-b so it is listed once.
  const mb = A("w8i-redo-minor-b"); const hit = (p) => String(p).includes("] W8i-ma-syncpage:");
  if (mb.problems.some(hit) || mb.items.includes("W8i-ma-syncpage")) { mb.problems = mb.problems.filter((p) => !hit(p)); mb.items = mb.items.filter((x) => x !== "W8i-ma-syncpage"); counts(mb); }
  for (const [k, items] of ROUTE) add(A(k), items);
  if (Array.isArray(d.sub_runs)) { const s = d.sub_runs.find((x) => x.name === "W8j"); if (s && !s.keys.includes(WAREA.key)) s.keys.push(WAREA.key); }
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    for (const [k, items] of ROUTE) d.triage.push(...items.map((i) => tri(i, k)));
  }
  if (d.final_check_additions) {
    if (!Array.isArray(d.final_check_additions.w8i_leftovers)) d.final_check_additions.w8i_leftovers = [];
    d.final_check_additions.w8i_leftovers = d.final_check_additions.w8i_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8i_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, ROUTE.map(([k]) => `${k} ${JSON.stringify(A(k).counts)}`).join("; "), "minor-b", JSON.stringify(mb.counts), "W8j keys", JSON.stringify((d.sub_runs || []).find((x) => x.name === "W8j")?.keys));
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...CHF.filter((i) => i.never_cut).map((i) => ({ ...i, area: "w8j-chf-budgets", note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2));
console.log("never-cut list", keep.length);
const G = "/tmp/frbench/phaseG-notes.json"; const g = JSON.parse(fs.readFileSync(G, "utf8"));
g.items = g.items.filter((x) => x.id !== "W8i-mb-changelog");
g.items.push({ id: "W8i-mb-changelog", note: "UPDATE-LOG and CHANGELOG lines suggested by w8i-redo-minor-b (check against what merged, and the fixup's B1/B2): see notes_for_other_areas in /tmp/frbench/runW8-W8i-fix-w8i-redo-minor-b.json (last entry). " + TAG });
fs.writeFileSync(G, JSON.stringify(g, null, 2)); console.log("phaseG notes", g.items.length);
