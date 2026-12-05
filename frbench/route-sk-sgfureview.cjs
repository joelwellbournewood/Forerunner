// Routes what review:sg-followup (verdict fix-needed, 2026-12-05 14:00 UTC) found on aed4da55 and 61a1b11a. Its blocking finding is a
// test weakness, not a person-facing fault: the plan-figure case's new cleanup can miss its Stop and then passes slowly (up to 90 s)
// instead of failing. It goes right AFTER the never-cut block of sk-carried-rest (before W8j-ci-uiwinsplit), to be built with
// W8j-sgfu-stopmiss and W8j-sgfu-laterow, which change the same case. Two notes go to the tail. The review's confirmation of
// W8j-sgfu-stopmiss is recorded in the decision line only (the item belongs to route-sk-sgfollowup.cjs). place-sk-areas.cjs is NOT
// re-run. Tag "(sg-followup review)". Idempotent: back up first, run twice, compare md5. Run after route-sk-citime.cjs.
const fs = require("fs");
const TAG = "(sg-followup review)";
const SRC = "Source: /tmp/frbench/runW8-SK-winstatuswrite.json (followup_review: review:sg-followup, verdict fix-needed).";
const EVID = "/tmp/frbench/runW8-SK-winstatuswrite.json";
const AFTER_NC = [
  { id: "W8j-sgfu-stopcleanup", severity: "major", nc: false, text: "Blocking finding of review:sg-followup (finding 2): the plan-figure case's new cleanup (apps/ui/test/real-daemon.test.ts:11282-11285, aed4da55) reads the sessions once right after Approve and start answers and stops what it finds; whether that is fast depends on event-loop order (the read lands 1 to 3 ms between session.insert and session.start, the Stop route's live check about 1 ms after kill.register). With small changes to the awaits the read found no row, stopped nothing, and untilAgentFree waited out the whole run: the case passed in 37 s (31.3 s with a 400 ms delay before kill.register). So a missed Stop passes slowly, up to untilAgentFree's 90 s instead of the old 30 s bound, which in effect raises the limit. Fix: before Stop, wait until the run can be stopped (rt.kill.activeCount({ sessionId }) > 0, or a 'running' row of the project with a registered kill), then Stop it and assert the session ends 'killed' with 'Stopped by you', so a miss fails instead of passing slowly. Keep every assertion of the case; never raise a wait; show it fails when the Stop misses (the review's 400 ms delay before kill.register) and passes 5 runs. Build it with W8j-sgfu-stopmiss and W8j-sgfu-laterow (same case, same window)." },
];
const TAIL = [
  { id: "W8j-sgfu-plannedblind", severity: "tests", nc: false, text: "review:sg-followup finding 6: the waits of the form every(s => s.status !== 'running') that follow a start (for example C-57 at apps/ui/test/real-daemon.test.ts:8297) count a 'planned' session as ended, the same blind spot the plan-figure case had. CI times for C-57 did not change after the skills-run merge (7.3 to 8.8 s on Linux), so none has been hit yet. Make each such wait require the session to have been seen running or ended (or wait on its end event); keep every assertion; list each site changed." },
  { id: "W8j-sgfu-docfigures", severity: "docs", nc: false, text: "review:sg-followup nit 4: docs/maintainers/testing.md:4145 (and aed4da55's message) gives '3.2 s at 54776bf5 and 30.8 s on the merge on Linux', which are local figures; the Linux CI runner shows 3.4 s (job 145505831414) and 31.2 s (jobs 145561367602 and 145577416988). Say where each figure was measured." },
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
for (const need of ["W8j-sgfu-stopmiss", "W8j-sgfu-laterow", "W8j-ci-uiwinsplit"]) if (!a.items.includes(need)) throw new Error(need + " missing: run route-sk-sgfollowup.cjs and route-sk-citime.cjs first");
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
a.decisions.push(`Session lead, 2026-12-05 14:05 UTC ${TAG}: review:sg-followup (verdict fix-needed) confirmed the case's assertions are unchanged and the slowdown is gone (3.3 s; CI 3.4 s Linux, 3.6 s Windows before the merge). It CONFIRMED W8j-sgfu-stopmiss by experiment: with a 400 ms delay before kill.register, Stop now answered 'stopped' while both tasks ran to done and CHF 0.04 was spent (row 'stopped', 'Did 2 tasks ... CHF 0.04'). Its blocking finding, ${AFTER_NC.map((i) => i.id).join(", ")}, is a test that passes slowly when its Stop misses; it goes right after the never-cut block, to be built with W8j-sgfu-stopmiss and W8j-sgfu-laterow (with W8j-ci-uiwinsplit after it) as their own small fix before helpers-core. ${TAIL.map((i) => i.id).join(", ")} at the end. Its notes 3, 5 and 7 need nothing (pool line docs true; the author's 'git fetch' remark is not in any doc; nothing left behind).`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
const wa = w.areas.find((x) => x.key === AREA); if (!wa) throw new Error(AREA + " not in wave8-plan.json");
for (const f of ["problems", "items", "counts", "size", "decisions"]) if (a[f] !== undefined) wa[f] = JSON.parse(JSON.stringify(a[f]));
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
const rows = d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === AREA);
const order = JSON.stringify(a.items) === JSON.stringify(rows.map(([, x]) => x.n));
console.log(AREA, JSON.stringify(a.counts), "rows", rows.length, "contiguous", rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length, "items==rows(set)", JSON.stringify([...a.items].sort()) === JSON.stringify(rows.map(([, x]) => x.n).sort()), "order==", order, "first", a.items.slice(0, 2).join(","), "at", firstNon, a.items.slice(firstNon - 1, firstNon + 3).join(","), "tail", a.items.slice(-2).join(","), "total", d.triage.length);
