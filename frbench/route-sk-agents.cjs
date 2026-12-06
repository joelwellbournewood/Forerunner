// Routes what fix:skills-agents (SK3, head 7fd4024d) left as new problems; the review's findings are added to REVIEW below
// when it lands (re-run: idempotent). Two majors go right after sk-carried-rest's major block; the rest to the tail.
// Not routed (decisions): SK-33 cloud runner loads no skills = a planned cut the person is told about (cloudNoSkillsLine and
// '(not on the cloud runner yet)'); the requirement rows, U-entry and core-experience lines = the session lead's status commit
// after the merge. Tag "(skills-agents fix)". Back up first, run twice, compare md5. Run after route-sk-winfix.cjs.
const fs = require("fs");
const TAG = "(skills-agents fix)";
const SRC = "Source: /tmp/frbench/runW8-SK-fix-skills-agents.json (new_problems).";
const EVID = "/tmp/frbench/runW8-SK-fix-skills-agents.json";
const AFTER_MAJOR = [
  { id: "W8j-skag-splitskills", severity: "major", text: "A split loses the plan's skills: the parts a task split adds get task.skills NULL (ADR 0124 item 37, as built), so each part runs with every skill switched on for its specialist instead of the project manager's narrower choice (more skill listing tokens on every run, and the part's drawer says every skill). Copy the parent's list to each part (still narrowed at run start to what the part's specialist has on now, with the same 'not switched on now' line), and amend ADR 0124 item 37. Failing first at the person's boundary: a real-daemon case that splits a planned task and reads each part's drawer 'Skills:' line and its run's 'Skills for this run' line; the fake daemon in step." },
  { id: "W8j-skag-phoneplan", severity: "major", text: "The phone's plan card shows no Skills line: storedPlanTaskViews and the mobile approvals card leave it out (ADR 0124 item 39: 'The phone's plan card does not show the line yet'), so a person who approves a plan on the phone does not see which skills each task gets while the desktop plan card shows it. Show the same line with the same words (and the drop sentence) on the phone and in approvals-web; state-api and approvals-web tests; a check at 375 px." },
];
const TAIL = [
  { id: "W8j-skag-editspecialist", severity: "minor", text: "A task edit that changes the specialist keeps the old planned skills list: the run narrows it to what the new specialist has on and says which skill was dropped (safe, never more than allowed), but the drawer shows a stale list until then. Clear task.skills to null when an edit changes the specialist, or narrow it at the edit; a case through the edit route and the drawer line (packages/runtime/test/plan-skills.test.ts has the current behaviour)." },
  { id: "W8j-skag-benchpush", severity: "tests", text: "The bench's stand-in git host answers a push to an empty repository (bench/empty) with \"fatal: expected 'acknowledgments', received 'packfile'\" and \"push negotiation failed; proceeding anyway\"; the push lands, but the skills journey's step 8 output carries a fatal line a reader takes for a failure. Make the stand-in answer a push to an empty repository the way GitHub does; a case in the bench's own tests." },
];
const REVIEW = []; // filled from /tmp/frbench/runW8-SK-review-skills-agents.json when the review lands
const ALL = [...AFTER_MAJOR, ...TAIL, ...REVIEW];
const IDS = ALL.map((i) => i.id);
const AREA = "sk-carried-rest";
const line = (i) => `[${i.severity}${i.nc ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const isNc = (p) => /never cut\]/.test(String(p));
const isMajor = (p) => /^\[major\]/.test(String(p));
const triageOf = (i) => ({ n: i.id, item: line(i), decision: "fix", area: AREA, evidence: EVID, note: `${i.nc ? "never cut " : ""}${TAG}` });
const P1 = "/tmp/frbench/phaseE.json", P2 = "/tmp/frbench/wave8-plan.json";
const d = JSON.parse(fs.readFileSync(P1, "utf8"));
const lastIdx = (arr, f) => { let k = -1; arr.forEach((x, j) => { if (f(x)) k = j; }); return k; };
function recount(a) {
  const c = { ...(a.counts || {}) };
  c.items = a.items.length;
  for (const sev of Object.keys(c)) if (!["items", "never_cut"].includes(sev)) c[sev] = a.problems.filter((p) => new RegExp(`^\\[${sev}[,\\]]`).test(String(p))).length;
  c.never_cut = a.problems.filter(isNc).length;
  for (const p of a.problems) { const m = /^\[([a-zA-Z]+)[,\]]/.exec(String(p)); if (m && !(m[1] in c)) c[m[1]] = a.problems.filter((q) => new RegExp(`^\\[${m[1]}[,\\]]`).test(String(q))).length; }
  a.counts = c;
}
const a = d.areas.find((x) => x.key === AREA);
a.problems = a.problems.filter((p) => !String(p).includes(TAG));
a.items = a.items.filter((x) => !IDS.includes(x));
a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
d.triage = d.triage.filter((x) => !(String(x.note || "").includes(TAG) && IDS.includes(x.n)));
if (a.items.length !== a.problems.length) throw new Error("items and problems differ in length");
const firstNon = a.problems.findIndex((p) => !isNc(p));
if (a.problems.slice(firstNon).some(isNc)) throw new Error("never-cut items are not one block at the front");
const lastMajor = lastIdx(a.problems, isMajor);
if (lastMajor < firstNon) throw new Error("no major block after the never-cut block");
if (a.problems.slice(firstNon, lastMajor + 1).some((p) => !isMajor(p))) throw new Error("major items are not one block after the never-cut block");
const afterId = a.items[lastMajor];
const majorsNew = [...AFTER_MAJOR, ...REVIEW.filter((i) => i.severity === "major" && !i.nc)];
const ncNew = REVIEW.filter((i) => i.nc);
const tailNew = [...TAIL, ...REVIEW.filter((i) => !i.nc && i.severity !== "major")];
a.problems.splice(lastMajor + 1, 0, ...majorsNew.map(line));
a.items.splice(lastMajor + 1, 0, ...majorsNew.map((i) => i.id));
let ti = d.triage.findIndex((x) => x.area === AREA && x.n === afterId); if (ti < 0) throw new Error("no triage row for " + afterId);
d.triage.splice(ti + 1, 0, ...majorsNew.map(triageOf));
if (ncNew.length) {
  const fn = a.problems.findIndex((p) => !isNc(p)); const beforeId = a.items[fn];
  a.problems.splice(fn, 0, ...ncNew.map(line)); a.items.splice(fn, 0, ...ncNew.map((i) => i.id));
  const t2 = d.triage.findIndex((x) => x.area === AREA && x.n === beforeId); d.triage.splice(t2, 0, ...ncNew.map(triageOf));
}
a.problems.push(...tailNew.map(line));
a.items.push(...tailNew.map((i) => i.id));
const j = lastIdx(d.triage, (x) => x.area === AREA);
d.triage.splice(j + 1, 0, ...tailNew.map(triageOf));
recount(a);
a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut, ${a.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
a.decisions.push(`Session lead, 2026-12-06 09:35 UTC ${TAG}: fix:skills-agents (head 7fd4024d) found ${majorsNew.map((i) => i.id).join(", ")} (major, after the major block)${ncNew.length ? `, ${ncNew.map((i) => i.id).join(", ")} (never cut)` : ""} and ${tailNew.map((i) => i.id).join(", ")} (tail). Not routed: SK-33 (the cloud runner loads no skills) is a planned cut the person is told about; the requirement rows, the U-entry and the core-experience lines are the session lead's status commit after the merge.`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
const wa = w.areas.find((x) => x.key === AREA); if (!wa) throw new Error(AREA + " not in wave8-plan.json");
for (const f of ["problems", "items", "counts", "size", "decisions"]) if (a[f] !== undefined) wa[f] = JSON.parse(JSON.stringify(a[f]));
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
const rows = d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === AREA);
const order = JSON.stringify(a.items) === JSON.stringify(rows.map(([, x]) => x.n));
console.log(AREA, JSON.stringify(a.counts), "rows", rows.length, "contiguous", rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length, "order==", order, "around", a.items.slice(lastMajor - 1, lastMajor + 4).join(","), "tail", a.items.slice(-2).join(","), "total", d.triage.length);
