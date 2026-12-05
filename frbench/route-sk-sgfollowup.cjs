// Routes what fix:sg-followup (61a1b11a, 2026-12-05 13:26 UTC; W8j-sg-planfigrace, -poolmsg, -siblingrecord fixed) found while
// probing: two person-facing Stop problems, both never cut (a session the person cannot stop keeps working and spending, and
// writes to the person's work), go to the very FRONT of sk-carried-rest (money first; skills-agents already read the plan at
// its start, helpers-core and helpers-visible are about helpers). The test-isolation note goes to the tail. place-sk-areas.cjs is
// NOT re-run. Tag "(sg-followup fix)". Idempotent: back up first, run twice, compare md5. Run it after route-sk-winstopghost.cjs,
// route-sk-skillsfind-review.cjs and route-sk-cloudrunner-review.cjs when those are re-run.
const fs = require("fs");
const TAG = "(sg-followup fix)";
const SRC = "Source: /tmp/frbench/runW8-SK-winstatuswrite.json (followup: fix:sg-followup, 61a1b11a; probe outputs in the session scratchpad stopwin.out and laterow.out).";
const EVID = "/tmp/frbench/runW8-SK-winstatuswrite.json";
const FRONT = [
  { id: "W8j-sgfu-stopmiss", severity: "major", nc: true, text: "Money and the person's work (never cut, there before this week; sg-followup problem 0): Stop now can miss a session that has just started, and the session keeps working. POST /sessions answers at session.started before kill.register has run (runner.start in packages/runtime awaits context.forSession in between); a Stop in that window takes the dead-session path of POST /sessions/:id/stop, answers 'stopped' and emits session.ended, but the agent stays active: in the probe (Headroom compression probe taking 500 ms) it made 1 specialist call and 2 critic reviews, finished the task 'Create index.html', wrote the docs status, and the row ended 'stopped' with 'Did 1 task'. Without the probe the same Stop killed it (0 calls, 'killed', 'Stopped by you'). Register the kill before session.started, or record a pending stop for a running row with no registered kill that runner.start honours before any model call; the person's Stop must always stop the work and never say 'stopped' while work goes on. Failing first: a real-daemon case that stops in that window (a slow context step) and checks no model call, no task done, no push and the row 'killed' with 'Stopped by you'; also Stop all in the same window. Dates from 7f782289; POST /sessions answers at session.started since d64d0ecb." },
  { id: "W8j-sgfu-laterow", severity: "major", nc: true, text: "Money and a false picture (never cut, caused by the skills-run merge; sg-followup problem 1): for a project linked to GitHub the session row can appear long after the session starts, while its agent already works: with the stand-in git host's getRepo delayed 20 s, POST /sessions answered at 55.1 s with 'started' and session null and the row first showed in GET /sessions at 60.2 s, already 'running'. In the gap the Sessions list shows no row and there is no session page to press Stop on (Stop all is still honoured at runner.start). Cause: runSession awaits sessionSkillClaims (SkillCatalog.forProject, RepoSkills.read, the copy port's repoOfProject and gitHost.getRepo, git fetch with a 30 s timeout under docs.withCopy) before runner.start writes the row; the POST route also makes two getRepo reads before requestStart. Write the row first (planned, with a 'Reading the project's skills' line the person sees) or read the skills after the row exists, so the person always sees the session and can stop it from the first second; keep ADR 0124's one read per run (581c5f7a). Failing first: a real-daemon case with a delayed getRepo that reads the row and presses Stop within the first second (no model call, row 'killed'); the UI shows the row while skills are read." },
];
const TAIL = [
  { id: "W8j-sgfu-deaddaemoniso", severity: "tests", nc: false, text: "The dead-daemon Stop case ('stop on a session nothing runs (a dead daemon's)', apps/ui/test/real-daemon.test.ts) still depends on ready tasks that earlier cases of its describe block leave (eight runs at its last Start; sg-followup problem 4, recorded in testing.md). Give it its own daemon as W8h-flake-win did for U-043's describe; keep every assertion; show it passes alone and in the full file, 5 runs each." },
];
const ALL = [...FRONT, ...TAIL];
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
if (!isNc(a.problems[0])) throw new Error("the area does not start with a never-cut item");
// front, in problems, items and triage alike
a.problems.unshift(...FRONT.map(line));
a.items.unshift(...FRONT.map((i) => i.id));
const first = d.triage.findIndex((x) => x.area === AREA); if (first < 0) throw new Error("no " + AREA + " rows");
d.triage.splice(first, 0, ...FRONT.map(triageOf));
// tail
a.problems.push(...TAIL.map(line));
a.items.push(...TAIL.map((i) => i.id));
const j = lastIdx(d.triage, (x) => x.area === AREA);
d.triage.splice(j + 1, 0, ...TAIL.map(triageOf));
recount(a);
a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut, ${a.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
a.decisions.push(`Session lead, 2026-12-05 13:40 UTC ${TAG}: fix:sg-followup (aed4da55, 61a1b11a; pushed) fixed W8j-sg-planfigrace, W8j-sg-poolmsg and W8j-sg-siblingrecord (left out by route-sk-winstopghost.cjs with SG_DONE). Its probes found two Stop problems a person meets: ${FRONT.map((i) => i.id).join(", ")}, never cut, FIRST in this area (a session the person cannot stop keeps spending and writing). If skills-agents' merge is done first, these two may be built as their own small fix before helpers-core: the owner's plan order stays, but never-cut money items do not wait behind helpers. ${TAIL.map((i) => i.id).join(", ")} at the end.`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
const wa = w.areas.find((x) => x.key === AREA); if (!wa) throw new Error(AREA + " not in wave8-plan.json");
for (const f of ["problems", "items", "counts", "size", "decisions"]) if (a[f] !== undefined) wa[f] = JSON.parse(JSON.stringify(a[f]));
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
const rows = d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === AREA);
const order = JSON.stringify(a.items) === JSON.stringify(rows.map(([, x]) => x.n));
console.log(AREA, JSON.stringify(a.counts), "rows", rows.length, "contiguous", rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length, "items==rows(set)", JSON.stringify([...a.items].sort()) === JSON.stringify(rows.map(([, x]) => x.n).sort()), "order==", order, "first", a.items.slice(0, 3).join(","), "tail", a.items.slice(-2).join(","), "total", d.triage.length);
