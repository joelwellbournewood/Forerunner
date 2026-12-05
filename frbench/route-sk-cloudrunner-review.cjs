// Routes what review:cloudrunner-overnight (verdict ok, 2026-12-05 12:30 UTC) left as non-blocking notes on 8b003557 (the
// overnight case holds the clock while the session works). Nothing here is never cut: the product was not at fault and nothing
// reached a person. Both items go to the tail of sk-carried-rest (the last SK area; skills-agents already read the plan at its
// start). place-sk-areas.cjs is NOT re-run. Tag "(cloud-runner review)". Idempotent: back up first, run twice, compare md5.
const fs = require("fs");
const TAG = "(cloud-runner review)";
const SRC = "Source: /tmp/frbench/runW8-SK-cloudrunner.json (investigate + review of 8b003557, verdict ok).";
const EVID = "/tmp/frbench/runW8-SK-cloudrunner.json";
const TAIL = [
  { id: "W8j-cro-timersheld", severity: "tests", nc: false, text: "The overnight case (services/cloud-runner/test/runner.integration.test.ts:189-203 and :218-220) now holds the SimulatedClock at 01:00:01 while the session works, so the runner's own timers (heartbeat, 30 s inbox poll, 60 s schedule tick, 500 ms command poll, unlock tick) never fire during the session and the 'started before 01:30' and 'ended by 07:30' assertions can no longer fail (cloud-runner review finding 7). Keep the timers firing during the session by moving the clock in small steps (for example 1 simulated second per waitFor poll, each step far below the 30-minute run timeout) instead of holding it, so both assertions can fail again; never raise waitFor's 10 s or a test timeout, never add a retry. Show the case still passes 5/5 with the 300 ms WallTimeProvider and that a session held past 07:30 makes it fail." },
  { id: "W8j-cro-docrerun", severity: "docs", nc: false, text: "docs/maintainers/cloud-runner.md:474-475 says 'its re-run on the same commit passed'; attempt 2 of CI run 47497609655 passed only the Integration step and its check (ubuntu-latest) job ended cancelled at the next step (cloud-runner review nit 8; the commit message says it correctly). Say 'its re-run passed the integration step'. In the same Tests section name the sibling search AGENTS.md rule 8 asks for (review nit 9): no other case moves the clock past a run timeout while a session runs on Postgres; runner.test.ts:206 starts its session in the last minute of its 2 h advance (about 1 simulated minute during the run); the e2e scenario world and email-watch's advanceUntil were read too." },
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
a.decisions.push(`Session lead, 2026-12-05 12:30 UTC ${TAG}: the cloud-runner overnight failure on 7a7a9324 was the test's own clock driving (it moved the SimulatedClock about 8 simulated hours per real second while a run worked, so the coder's 30-minute run timeout fired after a few hundred ms of real work on a busy runner); not C-1, no person impact, no money. Fix 8b003557 (pushed) and its review (ok) left ${IDS.join(", ")} (end of the area; neither is never cut).`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
const wa = w.areas.find((x) => x.key === AREA); if (!wa) throw new Error(AREA + " not in wave8-plan.json");
for (const f of ["problems", "items", "counts", "size", "decisions"]) if (a[f] !== undefined) wa[f] = JSON.parse(JSON.stringify(a[f]));
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
const rows = d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === AREA);
const order = JSON.stringify(a.items) === JSON.stringify(rows.map(([, x]) => x.n));
console.log(AREA, JSON.stringify(a.counts), "rows", rows.length, "contiguous", rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length, "items==rows(set)", JSON.stringify([...a.items].sort()) === JSON.stringify(rows.map(([, x]) => x.n).sort()), "order==", order, "tail", a.items.slice(-3).join(","), "total", d.triage.length);
