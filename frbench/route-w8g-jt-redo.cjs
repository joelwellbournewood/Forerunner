// Routes what the W8g redo of w8g-journey-tail left (session lead, 2026-12-01 21:50 UTC): fix 5c025e6, review PASS.
// Idempotent: tagged "(w8g-journey-tail redo rest)".
const fs = require("fs");
const TAG = "(w8g-journey-tail redo rest)";
const SRC = "Sources: runW8-W8g-fix-w8g-journey-tail.json (5c025e6), runW8-W8g-review-w8g-journey-tail.json (pass).";
const NC = [{ id: "W8g-jt2-guide-only", severity: "words", never_cut: true, text: "A guide sentence that may promise more than the app does (never cut until the live check shows it true; review non-blocking 4): docs/user-guide.md says 'The sentence names only whose work holds the brief', but when the model's plan.reason quotes no title the code falls back to every holder as an 'or' list. Either make the fallback name only the holders whose titles match the brief (a stand-in case where plan.reason quotes nothing), or soften the guide's 'only' to what the code does; keep the guide and the code in step." }];
const LOW = [
  { id: "W8g-jt2-closeerror", severity: "tests", never_cut: false, text: "IntakeBanner's close failure path (intake-close-error, describeError) has no UI case; validation rule 9 asks for the error text a person reads to be tested (review non-blocking 3). Add a UI case with the close refused." },
  { id: "W8g-jt2-fakeclosed", severity: "minor", never_cut: false, text: "The fake daemon's default intakeOf has no `closed` field while the real daemon always sends closed: false (fix new problem, review non-blocking 2). Send closed: false from the fake." },
  { id: "W8g-jt2-stale", severity: "polish", never_cut: false, text: "tests/e2e/scenarios/08-handover.scenario.test.ts:13 still says the peer is 'the world's `onePerson`', which no longer exists; and apps/ui/test/settings-all.test.tsx 'Yes, then × before its answer returns: ... and the setting is changed' asserts only the single tap (review non-blocking 5, 6). Fix the comment; assert the changed setting or rename the case." },
];
const FINAL = { id: "W8g-jt2-live", run: "F-W8-1", never_cut: false, text: "Real model (w8g-journey-tail redo): (a) a brief the project holds in part gets a plan of only the new part; (b) a wholly held brief's empty plan quotes the holding titles in plan.reason, so the nothing-new line names only that holder (otherwise W8g-jt2-guide-only softens the guide). " + TAG };
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const tri = (i, area) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area, evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` });
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const w = d.areas.find((x) => x.key === "w8f-words-fake");
  w.problems = w.problems.filter((p) => !String(p).includes(TAG));
  w.items = w.items.filter((x) => ![...NC, ...LOW].some((i) => i.id === x));
  w.problems.unshift(...NC.map(line)); w.items.unshift(...NC.map((i) => i.id));
  w.problems.push(...LOW.map(line)); w.items.push(...LOW.map((i) => i.id));
  w.counts = { items: w.items.length, never_cut: w.problems.filter((p) => /never cut\]/.test(String(p))).length };
  w.decisions = (w.decisions || []).filter((x) => !String(x).includes(TAG));
  w.decisions.push(`Session lead, 2026-12-01 21:50 UTC ${TAG}: added ${NC[0].id} first (never cut) and ${LOW.map((i) => i.id).join(", ")} at the end, from the W8g redo of w8g-journey-tail (review passed at 5c025e6).`);
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...NC.map((i) => tri(i, "w8f-words-fake")), ...LOW.map((i) => tri(i, "w8f-words-fake")));
  }
  if (d.final_check_additions && Array.isArray(d.final_check_additions.w8f_leftovers)) {
    d.final_check_additions.w8f_leftovers = d.final_check_additions.w8f_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8f_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, "words-fake", w.counts);
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const nc = JSON.parse(fs.readFileSync(NCF, "utf8"));
const arr = Array.isArray(nc) ? nc : nc.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...NC.map((i) => ({ ...i, area: "w8f-words-fake", note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(nc) ? keep : { ...nc, items: keep }, null, 2));
console.log("w8h-never-cut", keep.length);
