// Session lead money decision, 2026-12-03 08:15 UTC (revises 03:50's W8i-wnc-capmarker-decision after area 3's review
// NB3): ADR 0008 point 2 stands: caps are configured in CHF and their USD is built from the CHF at the day's rate.
// Routes W8i-chf-anchor (never cut) FIRST into area 4 w8i-fake-drift (the next area to start). Tag "(chf cap anchor)". Idempotent.
const fs = require("fs");
const TAG = "(chf cap anchor)";
const SRC = "Sources: ADR 0008 point 2; runW8-W8i-review-w8i-carried-minor.json NB3; packages/billing/src/rates.ts (the live daily ECB rate).";
const NC = [{ id: "W8i-chf-anchor", severity: "major", never_cut: true, text: "A cap the person set can be passed in CHF (never cut, money; SESSION LEAD DECISION 2026-12-03 08:15 UTC, revising the 03:50 decision): the rate is the live daily ECB rate (packages/billing/src/rates.ts), and since w8i-carried-minor (W8i-wnc-capsibling, merged with area 3) a monthly cap the person set keeps its stored USD, so its CHF moves every day: a cap set at CHF 100.00 at 0.80 allows CHF 156.25 of spend at 1.25 (the user guide's new paragraph 'One figure for the monthly cap' says exactly that). ADR 0008 point 2 says 'Caps are configured in CHF, converted to USD when the caps are built, and compared against usd_micro sums'. Decision: ADR 0008 stands. The monthly cap is the CHF figure the person set (or the default CHF 150.00); the USD it is compared against is built from that CHF at the day's rate wherever caps are built (start check, session start, each budget check), so the CHF the person set is never passed and every screen shows that same CHF figure. The default-cap mark then changes nothing and may be removed (keep any migration already shipped harmless). Then check every other budget the person sets in CHF (project, session, task, plan-share and wrap-up figures): apply the same rule where the change is contained; list any you cannot change safely, with the reason, for the session lead. Tests that set a cap by its USD amount alone (start-gate.test.ts's three lowered-cap cases and the like) set it the way the person does, in CHF through budget.set, keeping their intent (no start above the cap): never weakened. Cases: a cap set at CHF 100.00, the rate moved from 0.80 to 1.25 and to 0.70: the spend allowed is CHF 100.00 each time and every screen says CHF 100.00; a start that would pass it in CHF is refused; the default CHF 150.00 likewise; an old store's caps read the same way after the upgrade. Rewrite the user guide paragraph to say what is true ('Your monthly cap is the CHF amount you set; what it allows in US dollars follows the day's exchange rate.'), and add a dated amendment to ADR 0008 recording this round's change and the reason." }];
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const a = d.areas.find((x) => x.key === "w8i-fake-drift"); if (!a) throw new Error(P);
  a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = a.items.filter((x) => !NC.some((i) => i.id === x));
  a.problems.splice(0, 0, ...NC.map(line)); a.items.splice(0, 0, ...NC.map((i) => i.id));
  a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length };
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
  a.decisions.push(`Session lead, 2026-12-03 08:15 UTC ${TAG}: W8i-chf-anchor first (a money rule, ADR 0008). Items in this order: ${a.items.join(", ")}.`);
  if (Array.isArray(d.triage)) { d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG)); d.triage.push(...NC.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: "w8i-fake-drift", evidence: SRC, note: `${TAG} never cut` }))); }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, a.counts, a.items.slice(0, 3));
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8"));
const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...NC.map((i) => ({ ...i, area: "w8i-fake-drift", note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2));
const GF = "/tmp/frbench/phaseG-notes.json";
const g = JSON.parse(fs.readFileSync(GF, "utf8"));
const garr = Array.isArray(g) ? g : (g.items || g.notes);
const gi = garr.findIndex((x) => x.id === "W8i-wnc-capmarker-decision");
const note = "Session lead money decision, 2026-12-03 03:50 UTC, REVISED 08:15 after area 3's review: ADR 0008 point 2 stands: caps are configured in CHF; the USD they are compared against is built from the CHF at the day's (live ECB) rate, so the CHF the person set is never passed and every screen shows it; the 03:50 rule (a set cap keeps its USD) let the CHF cap be passed when the rate moved. Built in w8i-fake-drift (W8i-chf-anchor). UPDATE-LOG line for phase G. " + TAG;
if (gi >= 0) garr[gi] = { id: "W8i-wnc-capmarker-decision", note }; else garr.push({ id: "W8i-wnc-capmarker-decision", note });
fs.writeFileSync(GF, JSON.stringify(g, null, 2));
console.log("never-cut list", keep.length, "phaseG", garr.length);
