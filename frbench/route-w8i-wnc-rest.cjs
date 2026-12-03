// Routes what W8i's w8i-words-nc (area 1) left (session lead, 2026-12-03 02:20 UTC): fix 4c22a86 not_done and
// new_problems. Tag "(w8i-words-nc rest)". Idempotent. Review items: re-run with additions.
const fs = require("fs");
const TAG = "(w8i-words-nc rest)";
const SRC = "Sources: runW8-W8i-fix-w8i-words-nc.json (4c22a86).";
const RW = [
  { id: "W8i-wnc-oneplace", severity: "words", never_cut: false, text: "One place for a session's wait to go on (W8e-left-67's rest; SESSION LEAD DECISION 2026-12-03 02:20 UTC): the run bar keeps the wait on every page (owner D8) and the project's header line keeps it as the project's status sentence (design section 2); on the Overview, Working now names the session and points to the line above instead of repeating the wait sentence (as the Last result now does). Change Working now only; exact-text UI cases on a waiting Overview at 1280 and 375 px." },
];
const MN = [
  { id: "W8i-wnc-waitfield", severity: "minor", never_cut: false, text: "Sturdier than a regex (area 1's new problem): pointAtWorkingNow (apps/ui SummaryTab.tsx) rewrites the daemon's stored wait sentence with a regex on '; then your session goes on.'. Give the summary a daemon field (for example lastSession.waitsToGoOn) and read it, so a rewording in result.ts cannot break the pointer; the fake daemon in step." },
];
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
  a.decisions.push(`Session lead, 2026-12-03 02:20 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from w8i-words-nc. Items in this order: ${a.items.join(", ")}.`);
}
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  add(A("w8i-redo-words"), RW);
  add(A("w8i-carried-minor"), MN);
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...RW.map((i) => tri(i, "w8i-redo-words")), ...MN.map((i) => tri(i, "w8i-carried-minor")));
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, "redo-words", A("w8i-redo-words").counts, "carried-minor", A("w8i-carried-minor").counts);
}
const GF = "/tmp/frbench/phaseG-notes.json";
const g = JSON.parse(fs.readFileSync(GF, "utf8"));
const garr = Array.isArray(g) ? g : (g.items || g.notes);
const gid = "W8i-wnc-oneplace-decision";
const gnote = { id: gid, note: "Session lead decision, 2026-12-03 02:20 UTC: a session's wait to go on is said by the run bar (every page, owner D8) and the project's header line (its status sentence); the Overview's Working now and Last result point to it instead of repeating it. Also accepted: CancelWaitButton's one-line consequence shows on Home project rows too (design section 3). UPDATE-LOG line for phase G. " + TAG };
const gi = garr.findIndex((x) => x.id === gid); if (gi >= 0) garr[gi] = gnote; else garr.push(gnote);
fs.writeFileSync(GF, JSON.stringify(g, null, 2));
console.log("phaseG-notes", garr.length);
