// Routes what fix:ci-time (e01c51ba, 25a49670; CI split into jobs, no limit raised) left: the Desktop app workflow's
// "UI unit tests (windows-latest)" job takes 54 to 55.6 of its 60 minutes (fe933779, 7a7a9324), almost all of it the one file
// apps/ui/test/real-daemon.test.ts (3251 s there). CI green on Windows is binding and no limit may be raised, so the split of that
// file goes right AFTER the never-cut items of sk-carried-rest (it may be built with the two never-cut Stop items as their own small
// fix before helpers-core); the slower-file notes go to the tail. place-sk-areas.cjs is NOT re-run. Tag "(ci-time fix)".
// Idempotent: back up first, run twice, compare md5. Run after route-sk-mergeskfind.cjs.
const fs = require("fs");
const TAG = "(ci-time fix)";
const SRC = "Source: /tmp/frbench/runW8-SK-ci-time.json (fix:ci-time problems_left; Desktop app runs on fe933779 and 7a7a9324, UI unit tests (windows-latest) 54 and 55 min of 60).";
const EVID = "/tmp/frbench/runW8-SK-ci-time.json";
const AFTER_NC = [
  { id: "W8j-ci-uiwinsplit", severity: "major", nc: false, text: "CI green on Windows (binding): the Desktop app workflow's 'UI unit tests (windows-latest)' job (desktop.yml ui-unit, timeout-minutes 60) took 54 min on fe933779 and 55 min on 7a7a9324 (39 to 55.6 min measured by fix:ci-time), and apps/ui/test/real-daemon.test.ts alone took 3251 s there (run 47497609629): one file of about 660 cases runs in one vitest worker, so a slower runner will cross 60 and cancel the installers. On Linux the same file sets the app tests job at 18 to 27 of 45 min. Split real-daemon.test.ts into several files by its describe groups (each keeps its own daemon setup, every case and every assertion kept word for word, no case moved between daemons that changes what it reads), so vitest runs them in parallel; never raise a timeout, never skip or retry a case, never weaken an assertion. Show the case count before and after is equal (list the names), every file passes alone and in the full UI suite 3 runs each on Linux, and read the job's minutes on Windows and Linux in the Desktop app and CI runs of the pushed head." },
];
const TAIL = [
  { id: "W8j-ci-depmergefile", severity: "tests", nc: false, text: "packages/runtime/test/dependent-branches-merge.test.ts takes 1496 to 2032 s on Windows (it runs git many times) and sets the length of CI's 'unit tests 2 of 2 (windows-latest)' (22.6 to 26.4 of 60 min measured, about 35 on the slowest runner). Split it by its describe groups the same way (every case kept, no limit raised) before it nears the limit; read the shard times after." },
  { id: "W8j-ci-fixedwaits", severity: "tests", nc: false, text: "Fixed real-timer waits fix:ci-time measured (not most of any step): scripts/bench-scripts.test.ts 21 to 23 s with one 12.3 s case that waits by design, cdp.test.ts about 15 s, email-watch about 8 s, session-live-stream about 6 s; in real-daemon.test.ts a 31 s case with FORERUNNER_BENCH_DELAY_MS 3000 and a 17 s case that waits for the 15 s heartbeat. Where a fake clock or a smaller injected interval proves the same thing, use it; keep each case's assertions." },
];
const ALL = [...AFTER_NC, ...TAIL];
const IDS = ALL.map((i) => i.id);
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
// never-cut items must be one block at the front
const firstNon = a.problems.findIndex((p) => !isNc(p));
if (firstNon <= 0) throw new Error("the area does not start with never-cut items");
if (a.problems.slice(firstNon).some(isNc)) throw new Error("never-cut items are not one block at the front");
const beforeId = a.items[firstNon];
a.problems.splice(firstNon, 0, ...AFTER_NC.map(line));
a.items.splice(firstNon, 0, ...AFTER_NC.map((i) => i.id));
const ti = d.triage.findIndex((x) => x.area === AREA && x.n === beforeId); if (ti < 0) throw new Error("no triage row for " + beforeId);
d.triage.splice(ti, 0, ...AFTER_NC.map(triageOf));
a.problems.push(...TAIL.map(line));
a.items.push(...TAIL.map((i) => i.id));
const j = lastIdx(d.triage, (x) => x.area === AREA);
d.triage.splice(j + 1, 0, ...TAIL.map(triageOf));
recount(a);
a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut, ${a.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
a.decisions.push(`Session lead, 2026-12-05 14:00 UTC ${TAG}: fix:ci-time split CI into jobs with no limit raised (e01c51ba, 25a49670; green on 61a1b11a). It left the Desktop app's Windows UI job at 54 to 55.6 of 60 min, almost all of it real-daemon.test.ts, so ${AFTER_NC.map((i) => i.id).join(", ")} goes right after the never-cut items and may be built with W8j-sgfu-stopmiss and W8j-sgfu-laterow as their own small fix before helpers-core. ${TAIL.map((i) => i.id).join(", ")} at the end.`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
const wa = w.areas.find((x) => x.key === AREA); if (!wa) throw new Error(AREA + " not in wave8-plan.json");
for (const f of ["problems", "items", "counts", "size", "decisions"]) if (a[f] !== undefined) wa[f] = JSON.parse(JSON.stringify(a[f]));
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
const rows = d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === AREA);
const order = JSON.stringify(a.items) === JSON.stringify(rows.map(([, x]) => x.n));
console.log(AREA, JSON.stringify(a.counts), "rows", rows.length, "contiguous", rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length, "items==rows(set)", JSON.stringify([...a.items].sort()) === JSON.stringify(rows.map(([, x]) => x.n).sort()), "order==", order, "at", firstNon, a.items.slice(firstNon - 1, firstNon + 2).join(","), "tail", a.items.slice(-3).join(","), "total", d.triage.length);
