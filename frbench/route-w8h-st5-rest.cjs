// Routes what W8h's w8h-start-tests (area 5) fix left (session lead, 2026-12-02 15:00 UTC): fix ca42241 not_done and
// new_problems. Tag "(w8h-start-tests rest)". Idempotent. Review items are added by re-running with the review report.
const fs = require("fs");
const TAG = "(w8h-start-tests rest)";
const SRC = "Sources: runW8-W8h-fix-w8h-start-tests.json (ca42241).";
const WF = [{ id: "W8h-st5-handoverwords", severity: "words", never_cut: true, text: "A false sentence the person reads (never cut; area 5's new problem): the handover test's session no longer keeps a continuation (w8h-start-tests ca42241, ADR 0118 amendment, confirmed by the session lead), but a handover session that ends at a credential wait still says 'Waits until 15:00 (your subscription's limit); then it runs at your next Start.' while its job cancels the seed: the words promise a run nobody will make. Say what is true (the test ended unfinished at the limit; next month's test tries again), in jobs/handover.ts or the runner's schedule wording; a unit case with the exact sentence and the UI case where it shows. Also in docs/decisions/0118-who-starts-a-session.md change the amendment's 'for the session lead to confirm' to 'confirmed by the session lead, 2026-12-02'." }];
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
  a.decisions.push(`Session lead, 2026-12-02 15:00 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from w8h-start-tests's fix. Items in this order: ${a.items.join(", ")}.`);
}
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  if (!A("w8i-tests-carried").items) A("w8i-tests-carried").items = [];
  add(A("w8f-words-fake"), WF, "afterNC");
  add(A("w8i-tests-carried"), TC, "afterNC");
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...WF.map((i) => tri(i, "w8f-words-fake")), ...TC.map((i) => tri(i, "w8i-tests-carried")));
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, "words-fake", A("w8f-words-fake").counts, "tests-carried", A("w8i-tests-carried").counts);
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8"));
const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...WF.map((i) => ({ ...i, area: "w8f-words-fake", note: TAG })), ...TC.filter((i) => i.never_cut).map((i) => ({ ...i, area: "w8i-tests-carried", note: TAG })));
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
