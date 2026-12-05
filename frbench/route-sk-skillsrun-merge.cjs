// Routes what the per-area merge of skills-run left (session lead, 2026-12-05 05:32 UTC): merge 38a13a69 pushed; every suite
// green; Playwright 48 on the second run after one failure of apps/ui/e2e/connection.spec.ts line 40 (the connected pill test
// read 0 open streams within 527 ms while earlier specs' streams were still open). The hardening goes to sk-carried-rest as a
// major item (a flaky test can turn CI red on a push), after the area's last major item. place-sk-areas.cjs is NOT re-run.
// Tag "(skills-run merge)". Idempotent: back up first, run twice, compare md5.
const fs = require("fs");
const TAG = "(skills-run merge)";
const SRC = "Source: /tmp/frbench/runW8-SK-merge-skills-run.json (merge 38a13a69, pushed).";
const AREA = "sk-carried-rest";
const MAJOR = [
  { id: "W8j-mgsr-pillflake", severity: "major", text: "A flaky Playwright test can turn CI red (skills-run merge problem 0): apps/ui/e2e/connection.spec.ts (the connected pill case, W8i-rv8-connectedpill) failed once at line 40 at the merge (it expected the open event streams to reach 0 and read a non-zero count within 527 ms, because streams from earlier specs on the same stand-in were still open); it passed on the rerun. Make the case wait for the state it tests instead of timing: before page.goto, end the stand-in's open streams (a test-only POST /__test/end-streams on the stand-in, or poll its stream count until it is 0 with a bounded wait and a clear failure message), then assert. Do not raise a timeout to hide it and do not skip or retry the case. Run the spec 20 times in a row (--repeat-each=20) and the whole Playwright suite twice; both green." },
];
const IDS = MAJOR.map((i) => i.id);
const line = (i) => `[${i.severity}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const isNc = (p) => /never cut\]/.test(String(p));
const triageOf = (i) => ({ n: i.id, item: line(i), decision: "fix", area: AREA, evidence: "/tmp/frbench/runW8-SK-merge-skills-run.json", note: TAG });
const P1 = "/tmp/frbench/phaseE.json", P2 = "/tmp/frbench/wave8-plan.json";
const d = JSON.parse(fs.readFileSync(P1, "utf8"));
const a = d.areas.find((x) => x.key === AREA);
const lastIdx = (arr, f) => { let k = -1; arr.forEach((x, j) => { if (f(x)) k = j; }); return k; };
a.problems = a.problems.filter((p) => !String(p).includes(TAG));
a.items = a.items.filter((x) => !IDS.includes(x));
a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
d.triage = d.triage.filter((x) => !(String(x.note || "").includes(TAG) && IDS.includes(x.n)));
const anchor = "W8j-mgsk-mergehang";
let k = lastIdx(a.problems, (p) => /^\[major/.test(String(p))); if (k < 0) throw new Error("no major block");
if (!String(a.problems[k]).includes(anchor)) throw new Error("last major is not " + anchor);
a.problems.splice(k + 1, 0, ...MAJOR.map(line));
let j = a.items.indexOf(anchor); if (j < 0) throw new Error(anchor + " not in items");
a.items.splice(j + 1, 0, ...IDS);
j = d.triage.findIndex((x) => x.n === anchor && x.area === AREA); if (j < 0) throw new Error(anchor + " row missing");
d.triage.splice(j + 1, 0, ...MAJOR.map(triageOf));
// recount every severity the area uses
const c = { ...(a.counts || {}) };
c.items = a.items.length;
c.never_cut = a.problems.filter(isNc).length;
for (const sev of Object.keys(c)) if (!["items", "never_cut"].includes(sev)) c[sev] = a.problems.filter((p) => new RegExp(`^\\[${sev}[,\\]]`).test(String(p))).length;
a.counts = c;
a.size = `One area, ${a.items.length} items, ${c.never_cut} never cut, ${c.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
a.decisions.push(`Session lead, 2026-12-05 05:32 UTC ${TAG}: skills-run merged and pushed as 38a13a69 (all suites green; smoke 25/25). Its one problem left, a Playwright flake in connection.spec.ts, became ${IDS.join(", ")} (major, after the existing major items).`);
const sr = d.areas.find((x) => x.key === "skills-run");
sr.decisions = (sr.decisions || []).filter((x) => !String(x).includes(TAG));
sr.decisions.push(`Session lead, 2026-12-05 05:32 UTC ${TAG}: merged and pushed as 38a13a69 (check 6999/7, integration 30, e2e 28, live 63 with 17 skipped, injection 120/120, UI 2213, Playwright 48 on the second run; smoke 25/25). Leftover routed: ${IDS.join(", ")} to ${AREA}. The U-089 entry, CHANGELOG line and requirements rows follow in a docs commit.`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
for (const key of [AREA, "skills-run"]) {
  const wa = w.areas.find((x) => x.key === key), pa = d.areas.find((x) => x.key === key);
  if (!wa) throw new Error(key + " not in wave8-plan.json");
  for (const f of ["problems", "items", "counts", "size", "decisions"]) if (pa[f] !== undefined) wa[f] = JSON.parse(JSON.stringify(pa[f]));
}
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
const rows = d.triage.map((x, i) => [i, x]).filter(([, x]) => x.area === AREA);
console.log(AREA, JSON.stringify(a.counts), "rows", rows.length, "contiguous", rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length, "items==rows", JSON.stringify([...a.items].sort()) === JSON.stringify(rows.map(([, x]) => x.n).sort()), "total", d.triage.length);
