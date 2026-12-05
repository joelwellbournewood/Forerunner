// Routes what the Windows stopghost investigation left (session lead, 2026-12-05 07:25 UTC): fix 84855a06 pushed (test only:
// untilAgentFree for the dead-daemon Stop case; review ok, merge did not cause it). problems_left 2 (skill read cost, ADR 0124
// point 5) goes after sk-carried-rest's major block; the sibling plan-figure race and the two review nits go after it too (a
// follow-up fix is planned right after the C-1 investigation; ids listed in SG_DONE are left out once fixed). Problems 1, 4-6 are
// tracking or record only (Desktop run on 84855a06, siblings logged, e2e in CI, none never cut). place-sk-areas.cjs is NOT re-run.
// Tag "(win-stopghost)". Idempotent: back up first, run twice, compare md5.
const fs = require("fs");
const TAG = "(win-stopghost)";
const SRC = "Source: /tmp/frbench/runW8-SK-winstopghost.json (fix 84855a06, pushed; review ok).";
const EVID = "/tmp/frbench/runW8-SK-winstopghost.json";
const AREA = "sk-carried-rest";
const DONE = (process.env.SG_DONE || "").split(",").filter(Boolean);
const MAJOR = [
  { id: "W8j-sg-planfigrace", severity: "major", text: "A Windows timing flake waiting to happen (stopghost problem 3, test only): the plan-figure case 'after three samples of a kind at half the guess ...' in apps/ui/test/real-daemon.test.ts (its stop loop near line 11275) stops only sessions in 'running'. Since the skills-run merge the Approve-and-start session is still 'planned' when the loop runs, so the case waits for that session's whole run: 3.2 s at the base, 30.7 s at the merge on Linux, 31 to 35 s on Windows, against eventually(..., 30_000), a fixed poll count. Stop sessions in planned, running and paused (as endWhatRuns does) or wait with untilAgentFree (84855a06); failing first with the slow-git reproduction (a git on PATH that sleeps 0.12 s), no raised limit, no retry." },
  { id: "W8j-sg-skillreadwait", severity: "major", text: "A Start or a run may wait on GitHub without a word (stopghost problem 2): for a project with a GitHub repository every session start and every run start reads the repository's skills (getRepo, git fetch --prune origin and rev-parse under the docs copy lock). Done in 581c5f7a (review ok): a run reads its skills once even when its planned specialist differs (resolveRunSkillsFor, ADR 0124 amendment 'one read per run'); what is left is below. C-57 measured 18 more git processes, 9 getRepo calls and about 333 ms more on Linux; on Windows seconds per run; with GitHub hanging, up to the 30 s request timeout plus the 30 s fetch timeout per read. First measure what the person sees with GitHub held by a proxy at a Start and at a run start (how long, and what the session page says meanwhile). If it waits without a word: after a short wait use the last fetched copy and say so in the run's log line (or say plainly that it waits for GitHub); record the change as an ADR 0124 point 5 amendment. Do not change what a run reads when GitHub answers. Cases with the held proxy for both starts." },
];
const MINOR = [
  { id: "W8j-sg-poolmsg", severity: "docs", text: "docs/maintainers/testing.md (about line 4045, the section 'A wait for the agent to be free goes on while its work moves') and 84855a06's commit body say '[vitest-pool]: Timeout terminating forks worker ... real-daemon.test.ts' came from the Stop case's session running on. It also shows on passing Windows runs (38a13a69 attempt 2 job 145577416048, 54776bf5 job 145505831423, e156a1d1 job 141478805802): a separate, pre-existing message. Correct the sentence and log the message on its own (stopghost review nit 1)." },
  { id: "W8j-sg-siblingrecord", severity: "docs", text: "AGENTS.md rule 8 and the validation.md checklist ask for the sibling search to be named: record in testing.md that the same fixed eventually(..., 'the agent to be free', 10_000) waits at real-daemon.test.ts:2416-2422, 2518-2523 and 7125-7131 (Windows 1.4-2.5 s, each case its own daemon) and the sessionEnds cases at :349-360 (5.3-7.8 s against a 20 s case limit) were read and need no change now, and that the Stop case still depends on earlier cases' leftover ready tasks (a per-case daemon, as W8h-flake-win did, would end that) (stopghost review nit 2)." },
];
const ALL = [...MAJOR, ...MINOR];
const IDS = ALL.map((i) => i.id);
const KEEP_MAJOR = MAJOR.filter((i) => !DONE.includes(i.id)), KEEP_MINOR = MINOR.filter((i) => !DONE.includes(i.id));
const line = (i) => `[${i.severity}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const isNc = (p) => /never cut\]/.test(String(p));
const triageOf = (i) => ({ n: i.id, item: line(i), decision: "fix", area: AREA, evidence: EVID, note: TAG });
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
const anchor = "W8j-skdoc-ulogids";
let k = a.problems.findIndex((p) => String(p).includes(`] ${anchor}:`)); if (k < 0) throw new Error(anchor + " not in problems");
a.problems.splice(k + 1, 0, ...KEEP_MAJOR.map(line));
a.problems.push(...KEEP_MINOR.map(line));
let j = a.items.indexOf(anchor); if (j < 0) throw new Error(anchor + " not in items");
a.items.splice(j + 1, 0, ...KEEP_MAJOR.map((i) => i.id));
a.items.push(...KEEP_MINOR.map((i) => i.id));
recount(a);
a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut, ${a.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
a.decisions.push(`Session lead, 2026-12-05 07:25 UTC ${TAG}: the Windows UI timeout on 38a13a69 was the test's fixed 10 s wait, not the merge (same 8 runs and 153 git calls at 54776bf5, 38a13a69 and 84855a06); fixed in 84855a06 (untilAgentFree, test only; review ok). Routed: ${IDS.join(", ")}${DONE.length ? `; already fixed and left out: ${DONE.join(", ")}` : ""}. W8j-sg-planfigrace, W8j-sg-poolmsg and W8j-sg-siblingrecord are planned as a follow-up fix after the C-1 investigation; if that follow-up lands, they are left out here.`);
j = d.triage.findIndex((x) => x.n === anchor && x.area === AREA); if (j < 0) throw new Error(anchor + " row not in " + AREA);
d.triage.splice(j + 1, 0, ...KEEP_MAJOR.map(triageOf));
j = lastIdx(d.triage, (x) => x.area === AREA);
d.triage.splice(j + 1, 0, ...KEEP_MINOR.map(triageOf));
const sr = d.areas.find((x) => x.key === "skills-run");
sr.decisions = (sr.decisions || []).filter((x) => !String(x).includes(TAG));
sr.decisions.push(`Session lead, 2026-12-05 07:25 UTC ${TAG}: Desktop app run 47484019808 on the skills-run merge 38a13a69 failed the Windows UI case 'stop on a session nothing runs' (13.4 s against a 10 s fixed-poll wait); it passed on the rerun (9.3 s). The investigation found the merge did not cause it (the case's project has no repository, so skills add no git or network work there) and fixed the test in 84855a06 (signed, verified). The skill read cost for repository projects is routed to ${AREA} as W8j-sg-skillreadwait.`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
for (const key of [AREA, "skills-run"]) {
  const wa = w.areas.find((x) => x.key === key), pa = d.areas.find((x) => x.key === key);
  if (!wa) throw new Error(key + " not in wave8-plan.json");
  for (const f of ["problems", "items", "counts", "size", "decisions"]) if (pa[f] !== undefined) wa[f] = JSON.parse(JSON.stringify(pa[f]));
}
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
const rows = d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === AREA);
console.log(AREA, JSON.stringify(a.counts), "rows", rows.length, "contiguous", rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length, "items==rows", JSON.stringify([...a.items].sort()) === JSON.stringify(rows.map(([, x]) => x.n).sort()), "order==", JSON.stringify(a.items) === JSON.stringify(rows.map(([, x]) => x.n)), "total", d.triage.length);
