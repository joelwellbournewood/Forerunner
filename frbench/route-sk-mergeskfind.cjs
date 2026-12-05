// Routes what the skills-find merge (8b716ba4, 2026-12-05 13:55 UTC) left that no earlier script routed: one stale code comment, to the
// tail of sk-carried-rest. place-sk-areas.cjs is NOT re-run. Tag "(skills-find merge)". Idempotent: back up first, run twice, compare md5.
// Run after route-sk-winstopghost.cjs, route-sk-skillsfind-review.cjs, route-sk-cloudrunner-review.cjs and route-sk-sgfollowup.cjs.
const fs = require("fs");
const TAG = "(skills-find merge)";
const SRC = "Source: /tmp/frbench/runW8-SK-merge-skills-find.json (problems_left 3; the other leftovers were already routed by route-sk-skillsfind-review.cjs).";
const EVID = "/tmp/frbench/runW8-SK-merge-skills-find.json";
const TAIL = [
  { id: "W8j-mgsf-srcgitcomment", severity: "docs", nc: false, text: "packages/runtime/src/skills/source-git.ts:28 doc comment says a source is read again when the person 'opens Find skills with a copy older than an hour'; the code reads it at a search (GET /skills/search), and opening Find skills reads nothing (the user guide, apps.md, extensions.md and ADR 0124 item 17 were corrected in the merge 8b716ba4). Make the comment say a search re-reads a source whose last read is over an hour old or missing." },
];
const IDS = TAIL.map((i) => i.id);
const AREA = "sk-carried-rest";
const line = (i) => `[${i.severity}${i.nc ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const isNc = (p) => /never cut\]/.test(String(p));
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
a.problems.push(...TAIL.map(line));
a.items.push(...IDS);
const j = lastIdx(d.triage, (x) => x.area === AREA); if (j < 0) throw new Error("no " + AREA + " rows");
d.triage.splice(j + 1, 0, ...TAIL.map(triageOf));
recount(a);
a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut, ${a.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
a.decisions.push(`Session lead, 2026-12-05 13:55 UTC ${TAG}: the skills-find merge 8b716ba4 (pushed, 23 commits signed and verified) left one stale code comment, ${IDS.join(", ")} (end of the area). Its other leftovers were routed before: the review notes by route-sk-skillsfind-review.cjs, the shared .forerunner-skills folder to skills-agents (W8j-skfind-copyshared); the SK-8 container case is read in CI.`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
const wa = w.areas.find((x) => x.key === AREA); if (!wa) throw new Error(AREA + " not in wave8-plan.json");
for (const f of ["problems", "items", "counts", "size", "decisions"]) if (a[f] !== undefined) wa[f] = JSON.parse(JSON.stringify(a[f]));
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
const rows = d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === AREA);
const order = JSON.stringify(a.items) === JSON.stringify(rows.map(([, x]) => x.n));
console.log(AREA, JSON.stringify(a.counts), "rows", rows.length, "contiguous", rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length, "items==rows(set)", JSON.stringify([...a.items].sort()) === JSON.stringify(rows.map(([, x]) => x.n).sort()), "order==", order, "tail", a.items.slice(-3).join(","), "total", d.triage.length);
