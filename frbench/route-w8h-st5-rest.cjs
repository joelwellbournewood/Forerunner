// Routes what W8h's w8h-start-tests (area 5) left (session lead, 2026-12-02): fix ca42241 not_done and new_problems (15:00),
// review fix-needed NB3-NB6 (16:00; the blocking handover words, NB1, NB2 and NB7 go to the fixup via ARGS.fixupNotes).
// Tag "(w8h-start-tests rest)". Idempotent.
const fs = require("fs");
const TAG = "(w8h-start-tests rest)";
const SRC = "Sources: runW8-W8h-fix-w8h-start-tests.json (ca42241), runW8-W8h-review-w8h-start-tests.json (fix-needed), runW8-W8h-fixup-w8h-start-tests.json (f89fe8d).";
const WF = [
  { id: "W8h-st5-capshown", severity: "major", never_cut: true, text: "Money figure (never cut; area 5 review NB3, pre-existing, daemon side): with FORERUNNER_CHF_PER_USD=1.25 Settings shows the monthly cap as CHF 150.00 (stored usd 187.5M) while /me's cap and the Start dialog say 'Left this month: CHF 234.36': the default cap is stored in USD at 0.80 and shown at 1.25. Store and show the default cap at the daemon's rate so every screen gives the same figure; cases with the variable set (daemon, UI, fake daemon in step)." },
  { id: "W8h-st5-mobilerate", severity: "major", never_cut: true, text: "Money figure (never cut; area 5 review NB4, the sibling of W8h-st2-typedbudget): apps/ui/src/mobile/change-card.ts chfPerUsdFrom derives the rate from the projects' budget and spend pairs and falls back to 0.8 when none has one. Use the daemon's rate (ProjectCard.rate or the summary's rate); a phone case at 375 px with FORERUNNER_CHF_PER_USD set." },
  { id: "W8h-st5-drawerresend", severity: "major", never_cut: true, text: "Writing to the person's own data (never cut; area 5 review NB5): the task drawer's Save always resends the budget converted back from a field rounded to cents, so a budget that is not a whole number of cents at the rate (a planner's USD 1.5M at 1.25 shows 1.88 and is saved back as USD 1.504M) changes and the daemon reports 'budget to CHF 1.88' when the person changed only the title. Send the budget only when the person changed the field; UI case and a daemon case." },
  { id: "W8h-st5-refusedstarted", severity: "words", never_cut: true, text: "A false sentence the person reads (never cut; area 5 review NB6): after a refused key, the Start dialog still says 'Started: the session works until ...' when the session has already stopped to wait. Say what happened (it stopped to wait for the key, and what to do); exact-text UI case and the real-daemon case." },
];
const WR = [
  { id: "W8h-st5-handoverdocs", severity: "major", never_cut: true, text: "Money (never cut; area 5 fixup's new problem; SESSION LEAD DECISION 2026-12-02 16:45 UTC): when the handover test's session stops for a Claude credential (the subscription's limit or a refused key), the job still records a stuck place ('the seeded task ended ready, not done: the change was not made') and files a ready docs task 'Docs: where the handover agent got stuck (<date>)', which the person's next Start runs and pays for although the agent was not stuck. Decision: a stop for a credential is not a stuck place: the job files no docs task for it and records the test as stopped at the limit (it runs again next month). Change stuckPlaces/the report in packages/runtime/src/jobs/handover.ts; a case with a limited first call (no docs task, no paid run at the next Start, the report's words) and one with a real stuck place (docs task still filed); add one sentence to the ADR 0118 amendment." },
  { id: "W8h-st5-handoverreport", severity: "words", never_cut: false, text: "Design section 5 rules 3 and 6 (area 5 fixup's new problem, pre-existing): the handover job's Inbox report (formatHandoverReport in packages/runtime/src/jobs/handover.ts) shows the session id, the docs task id, a raw state and a file path ('Session 01a23784-... stopped: 0 done, 1 not started; task ready; CHF 0.00.', 'Docs task filed: 01a23784-...', 'Report: /tmp/.../handover-2026-12-02.json'). Use names and plain words (the session's time, the docs task's title, what happened), no ids or paths; exact-text case." },
  { id: "W8h-st5-chftwo", severity: "words", never_cut: false, text: "Design section 5 rule 7 (area 5 review NB6): 'Changed \"X\": budget to CHF 2.' (formatChfShort) is not two decimals; money in sentences is always CHF with two decimals. Fix the change sentence and its cases." },
];
const TC = [
  { id: "W8h-st5-ba7", severity: "tests", never_cut: true, text: "A missing test of a money line (never cut; W8f-left-44 BA-7, not built in area 5): composed restart cases where the estimates read live equal the estimates after composing twice: (a) done, Redo, done; (b) failed, Try again, done; (c) merged by the watcher; (d) cancelled in the Inbox; the Start dialog's and the plan card's figures equal before and after. Unit cases exist (packages/runtime/test/estimates.test.ts:1234, :224, :594; wiring.test.ts:149)." },
  { id: "W8h-st5-heldjob", severity: "tests", never_cut: false, text: "W8f-left-44 L4-creds-12 (not built in area 5): verify whether a calibration or model-watch call the credential router holds under the 'wait' rule (CE-3, billing-pick.ts:645) fails the job (month not done, 'calibration failed' logged once) or waits; add a case with a held critic call in jobs/calibration.ts and models/watch.ts runOnce, and make a held call leave the period not done with one log line." },
  { id: "W8h-st5-benchlimit", severity: "tests", never_cut: false, text: "W8f-left-44 L4-creds-13 bench half (not built in area 5): a Claude Code stand-in on the bench that does work and reports the subscription limit (testenv/src/bench mode plus one bench step)." },
];
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const tri = (i, area) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area, evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` });
function counts(a) { a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length }; }
function add(a, items, pos) {
  a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = a.items.filter((x) => !items.some((i) => i.id === x));
  if (pos === "afterNC") { const k = a.problems.filter((p) => /never cut\]/.test(String(p))).length; const nc = items.filter((i) => i.never_cut), rest = items.filter((i) => !i.never_cut); a.problems.splice(k, 0, ...nc.map(line)); a.items.splice(k, 0, ...nc.map((i) => i.id)); a.problems.push(...rest.map(line)); a.items.push(...rest.map((i) => i.id)); }
  else { a.problems.push(...items.map(line)); a.items.push(...items.map((i) => i.id)); }
  counts(a);
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
  a.decisions.push(`Session lead, 2026-12-02 16:00 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from w8h-start-tests's fix and review. Items in this order: ${a.items.join(", ")}.`);
}
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  if (!A("w8i-tests-carried").items) A("w8i-tests-carried").items = [];
  add(A("w8f-words-fake"), WF, "afterNC");
  add(A("w8h-words-redo"), WR, "afterNC");
  add(A("w8i-tests-carried"), TC, "afterNC");
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...WF.map((i) => tri(i, "w8f-words-fake")), ...WR.map((i) => tri(i, "w8h-words-redo")), ...TC.map((i) => tri(i, "w8i-tests-carried")));
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, "words-fake", A("w8f-words-fake").counts, "tests-carried", A("w8i-tests-carried").counts, "words-redo", A("w8h-words-redo").counts);
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8"));
const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...WF.map((i) => ({ ...i, area: "w8f-words-fake", note: TAG })), ...WR.filter((i) => i.never_cut).map((i) => ({ ...i, area: "w8h-words-redo", note: TAG })), ...TC.filter((i) => i.never_cut).map((i) => ({ ...i, area: "w8i-tests-carried", note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2));
console.log("w8h-never-cut", keep.length);
// Phase G note: the ADR 0118 point 6 decision.
const GF = "/tmp/frbench/phaseG-notes.json";
const g = JSON.parse(fs.readFileSync(GF, "utf8"));
const garr = Array.isArray(g) ? g : (g.items || g.notes);
const gid = "W8h-st5-adr0118";
const gnote = { id: gid, note: "Session lead decision, 2026-12-02 15:00 UTC: confirmed the ADR 0118 amendment from w8h-start-tests (ca42241): the monthly handover test's session keeps no continuation, because the owner's money rule allows a session nobody pressed only for the person's own session going on. UPDATE-LOG line for phase G. " + TAG };
const gi = garr.findIndex((x) => x.id === gid); if (gi >= 0) garr[gi] = gnote; else garr.push(gnote);
fs.writeFileSync(GF, JSON.stringify(g, null, 2));
console.log("phaseG-notes", garr.length);
