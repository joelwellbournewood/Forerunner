// Routes what W8h's w8f-words-fake (area 6) left (session lead, 2026-12-02 18:15 UTC): fix 7818717 not_done,
// new_problems and its final-check note. Tag "(w8f-words-fake rest)". Idempotent. Also drops the stale id
// W8h-st5-handoverwords from area 6's items (area 5's fixup f89fe8d did it). Review items: re-run with additions.
const fs = require("fs");
const TAG = "(w8f-words-fake rest)";
const SRC = "Sources: runW8-W8h-fix-w8f-words-fake.json (7818717).";
const NC = [
  { id: "W8h-wf6-capmigrate", severity: "major", never_cut: true, text: "Money figure (never cut; area 6's not_done for W8h-st5-capshown): a store made before 7818717 with FORERUNNER_CHF_PER_USD set keeps its default monthly cap's USD figure stored at 0.80, so Settings and the Start dialog still disagree until the person sets the cap. At start, re-store a default cap the person never set at the daemon's rate (packages/runtime/src/daemon/compose.ts human insert ~:1822; the cap the person set stays as set); a case that opens an old store with the variable set." },
];
const TC = [
  { id: "W8h-wf6-mobile375", severity: "tests", never_cut: true, text: "A missing test of a money line (never cut; area 6's not_done for W8h-st5-mobilerate): the phone change card's CHF at the daemon's rate is asserted on the phone controller only (apps/ui/test/mobile-store.test.ts); render the phone screen at 375 px with FORERUNNER_CHF_PER_USD set and assert the card's figure." },
];
const FD = [
  { id: "W8h-wf6-fakerate", severity: "tests", never_cut: false, text: "Fake daemon drift (area 6's new problem, capshown's sibling): apps/ui/test/fake-daemon.ts converts monthLeftUsd at 0.8 whatever state.chfPerUsd says in fakeMonthPause (~:1471), the POST /sessions refusal (~:4739, ~:4773) and the start check (~:5059). Use state.chfPerUsd as the real daemon does; a fake-vs-real case at 1.25." },
];
const FINAL = { id: "W8h-wf6-live", run: "F-W8-1", never_cut: true, text: "w8f-words-fake live checks (fix notes): (1) two real desktops on one Postgres store, B powered off 31 minutes: on A the Tasks row, filter 'Not seen lately', drawer, Next, the session page (live and left open), the Sessions row, Chat 'what runs now?'; tray Quit on A asks nothing about B's session, on B it asks 'on this computer'; (2) real GitHub cut during a session: the header's 'opens once GitHub answers' and On GitHub's 'Last read from GitHub'; (3) a real refused key on the first Start: the open Start dialog's notice; (4) the phone with the state service at FORERUNNER_CHF_PER_USD=1.25: the change card's CHF. " + TAG };
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const tri = (i, area) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area, evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` });
function counts(a) { a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length }; }
function add(a, items) {
  a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = (a.items || []).filter((x) => !items.some((i) => i.id === x));
  const k = a.problems.filter((p) => /never cut\]/.test(String(p))).length;
  const nc = items.filter((i) => i.never_cut), rest = items.filter((i) => !i.never_cut);
  const kItems = a.items.filter((x) => a.problems.some((p) => /never cut\]/.test(String(p)) && String(p).includes(`] ${x}:`))).length;
  a.problems.splice(k, 0, ...nc.map(line)); a.items.splice(kItems, 0, ...nc.map((i) => i.id));
  a.problems.push(...rest.map(line)); a.items.push(...rest.map((i) => i.id));
  counts(a);
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
  a.decisions.push(`Session lead, 2026-12-02 18:15 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from w8f-words-fake's fix. Items in this order: ${a.items.join(", ")}.`);
}
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  const wf = A("w8f-words-fake"); wf.items = wf.items.filter((x) => x !== "W8h-st5-handoverwords"); counts(wf);
  add(A("w8i-words-nc"), NC);
  add(A("w8i-tests-carried"), TC);
  add(A("w8i-fake-drift"), FD);
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...NC.map((i) => tri(i, "w8i-words-nc")), ...TC.map((i) => tri(i, "w8i-tests-carried")), ...FD.map((i) => tri(i, "w8i-fake-drift")));
  }
  if (d.final_check_additions && Array.isArray(d.final_check_additions.w8f_leftovers)) {
    d.final_check_additions.w8f_leftovers = d.final_check_additions.w8f_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8f_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, "words-fake", wf.counts, "words-nc", A("w8i-words-nc").counts, "tests-carried", A("w8i-tests-carried").counts, "fake-drift", A("w8i-fake-drift").counts);
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8"));
const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...NC.map((i) => ({ ...i, area: "w8i-words-nc", note: TAG })), ...TC.map((i) => ({ ...i, area: "w8i-tests-carried", note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2));
console.log("w8h-never-cut", keep.length);
