// Routes the Windows CI failure on the skills-find merge head 8b716ba4 (run 47527482264, job 145697143586 'unit tests 1 of 2
// (windows-latest)', 3 failures in tests the merge added; every other job green). CI green on Windows is binding, so this item is
// built FIRST after the reset, as its own small fix on claude/nifty-knuth-f9udt0 (fix, independent review, push), before the
// skills-agents continuation. In the plan it sits right after the never-cut block of sk-carried-rest (it is not in a never-cut class)
// and before W8j-sgfu-stopcleanup. place-sk-areas.cjs is NOT re-run. Tag "(win red 8b716ba4)". Idempotent: back up first, run twice,
// compare md5. Run after route-sk-sgfureview.cjs.
const fs = require("fs");
const TAG = "(win red 8b716ba4)";
const SRC = "Source: /tmp/frbench/ci-8b71-unit1-win.log (job 145697143586) and /tmp/frbench/runW8-SK-ci-time.json (review, finding 4 and problems_left 2).";
const EVID = "/tmp/frbench/ci-8b71-unit1-win.log";
const AFTER_NC = [
  { id: "W8j-win-skfindred", severity: "major", nc: false, text: "CI red on Windows (binding; build FIRST after the reset, as its own fix): run 47527482264 on 8b716ba4, 'unit tests 1 of 2 (windows-latest)' failed 3 cases the skills-find merge added (Linux and every other job green). (1) packages/runtime/test/skills-sources.test.ts, 'skills-find, SK-14: names Windows cannot hold': 'the reader keeps spaces and accents and leaves out the rest with one sentence' and 'Fetch stores only what Windows can hold, as files, and the row says what was left out, also after a restart' both fail with ENOENT opening '...\\\\read\\\\tricky\\\\what?.md' and '...\\\\plain-source\\\\tricky\\\\what?.md': the test writes the fixture file 'what?.md' to disk, which Windows cannot create, so the case never reaches its assertions there. Build those fixtures so they exist on every computer (for example a git tree made with git hash-object and git update-index --cacheinfo, or the source the product really reads on Windows), keep every assertion, and make the Windows run check what a Windows person gets (the name left out, the row naming it, the rest fetched). (2) packages/runtime/test/skills-find-repo.test.ts, 'skills-find, SK: the skills list is never held up by one slow project ... (W8j-skrv-repoauth)' > 'a project whose read hangs shows its last list and the others are listed within the wait' (2226 ms): 'expected [] to deeply equal [ Array(2) ]', so on Windows the hanging project showed no list instead of its last one. Find whether this is the test (a first read that has not finished within the wait on a slow runner, a path or clock difference) or the product (the last read not kept or not found on Windows); if the product, fix it, because the person would see no skills for that project. Failing first: reproduce each on Linux where possible (for (2) with the same timings and a slower first read), never skip a case on Windows, never raise a wait or add a retry. Show all three pass in CI on Windows and Linux." },
];
const IDS = AFTER_NC.map((i) => i.id);
const AREA = "sk-carried-rest";
const line = (i) => `[${i.severity}${i.nc ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const isNc = (p) => /never cut\]/.test(String(p));
const triageOf = (i) => ({ n: i.id, item: line(i), decision: "fix", area: AREA, evidence: EVID, note: `${i.nc ? "never cut " : ""}${TAG}` });
const P1 = "/tmp/frbench/phaseE.json", P2 = "/tmp/frbench/wave8-plan.json";
const d = JSON.parse(fs.readFileSync(P1, "utf8"));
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
if (!a.items.includes("W8j-sgfu-stopcleanup")) throw new Error("run route-sk-sgfureview.cjs first");
const firstNon = a.problems.findIndex((p) => !isNc(p));
if (firstNon <= 0) throw new Error("the area does not start with never-cut items");
if (a.problems.slice(firstNon).some(isNc)) throw new Error("never-cut items are not one block at the front");
const beforeId = a.items[firstNon];
a.problems.splice(firstNon, 0, ...AFTER_NC.map(line));
a.items.splice(firstNon, 0, ...IDS);
const ti = d.triage.findIndex((x) => x.area === AREA && x.n === beforeId); if (ti < 0) throw new Error("no triage row for " + beforeId);
d.triage.splice(ti, 0, ...AFTER_NC.map(triageOf));
recount(a);
a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut, ${a.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
a.decisions.push(`Session lead, 2026-12-05 14:45 UTC ${TAG}: the skills-find merge head 8b716ba4 is red on Windows only (3 new skills cases in 'unit tests 1 of 2 (windows-latest)'). ${IDS.join(", ")} is built FIRST after the reset as its own small fix on claude/nifty-knuth-f9udt0 (fix, independent review, push, CI green on both), before the skills-agents continuation; then the never-cut Stop items with W8j-sgfu-stopcleanup and W8j-ci-uiwinsplit.`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
const wa = w.areas.find((x) => x.key === AREA); if (!wa) throw new Error(AREA + " not in wave8-plan.json");
for (const f of ["problems", "items", "counts", "size", "decisions"]) if (a[f] !== undefined) wa[f] = JSON.parse(JSON.stringify(a[f]));
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
const rows = d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === AREA);
const order = JSON.stringify(a.items) === JSON.stringify(rows.map(([, x]) => x.n));
console.log(AREA, JSON.stringify(a.counts), "rows", rows.length, "contiguous", rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length, "items==rows(set)", JSON.stringify([...a.items].sort()) === JSON.stringify(rows.map(([, x]) => x.n).sort()), "order==", order, "at", firstNon, a.items.slice(firstNon - 1, firstNon + 3).join(","), "total", d.triage.length);
