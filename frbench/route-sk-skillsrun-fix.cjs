// Routes the new problems skills-run's fix reported (session lead, 2026-12-05 03:40 UTC): fix 29c126d3 (14 commits, all SK
// items of the area built; review running). skills-find is next and has not started; the Use in naming item goes to the front of
// skills-agents (the area that owns per-agent use), the two pre-existing ones to the tail of sk-carried-rest. The fix's
// validation gap (UI suite, Playwright, injection not run on the final head) is covered by the review and the per-area merge,
// not routed. place-sk-areas.cjs is NOT re-run. Tag "(skills-run fix)". Idempotent: back up first, run twice, compare md5.
const fs = require("fs");
const TAG = "(skills-run fix)";
const SRC = "Source: /tmp/frbench/runW8-SK-fix-skills-run.json (29c126d3).";
const EVID = "/tmp/frbench/runW8-SK-fix-skills-run.json";
const TO_AGENTS = [
  { id: "W8j-skrun-useinnames", severity: "minor", nc: true, text: "A false sentence the person reads (never cut, check first; skills-run fix new problem 0): a Use in list may name an agent that does not exist (the registry's writing specialist is 'writer-marketing', not 'writer'); such a name matches no agent, so that agent's runs list no skill while the Extensions page (or a chat read-back) may say the skill is used by it. First read whether the panel, PUT /skills/:key/uses or chat can store a name that is not a registry specialist: if so, refuse it with a plain sentence that names the agents there are (PUT 400, chat read-back), and show only registry names; cases for the route, the panel and a chat request naming 'writer'." },
];
const TO_REST = [
  { id: "W8j-skrun-warnstored", severity: "minor", nc: false, text: "Executor warnings (for example the line for a skill switched on after the session started) go only to the run bus and are not stored apart from the session log line (skills-run fix new problem 1, pre-existing), so a page opened later cannot show them. Store them with the run (as the run's other records are) and show them where the session log shows its lines; a case that reopens the session page and reads the warning." },
  { id: "W8j-skrun-emailorder", severity: "minor", nc: false, text: "email_send with a secret reference the task was not granted is held for the person's approval before the secret check runs (skills-run fix new problem 2, pre-existing), so the person may be asked to approve a send that would be refused anyway. Run the secret check first and say plainly that the send cannot go (which secret is not granted to this task) instead of asking; a case where an ungranted reference never reaches an approval card." },
];
const ALL = [...TO_AGENTS, ...TO_REST];
const IDS = ALL.map((i) => i.id);
const line = (i) => `[${i.severity}${i.nc ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const isNc = (p) => /never cut\]/.test(String(p));
const triageOf = (i, area) => ({ n: i.id, item: line(i), decision: "fix", area, evidence: EVID, note: `${i.nc ? "never cut " : ""}${TAG}` });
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
function clean(a) {
  a.problems = a.problems.filter((p) => !String(p).includes(TAG));
  a.items = a.items.filter((x) => !IDS.includes(x));
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
}
d.triage = d.triage.filter((x) => !(String(x.note || "").includes(TAG) && IDS.includes(x.n)));
// skills-agents: the never-cut item at the very front
const ag = d.areas.find((x) => x.key === "skills-agents");
clean(ag);
// first in the area everywhere (problems, items, triage), so the order agrees in all three
ag.problems.unshift(...TO_AGENTS.map(line));
ag.items.unshift(...TO_AGENTS.map((i) => i.id));
recount(ag);
ag.decisions.push(`Session lead, 2026-12-05 03:40 UTC ${TAG}: skills-run's fix (29c126d3) found that a Use in list can name an agent that does not exist (registry name 'writer-marketing', not 'writer'): ${TO_AGENTS.map((i) => i.id).join(", ")}, never cut, first in this area. Read runW8-SK-fix-skills-run.json notes_for_other_areas 4, 5, 8 and 9 before starting (tokens outside task runs carry no skill; use_skill only on a non-empty set; the routes and where uses are stored; SDK_DISALLOWED_TOOLS).`);
let firstAgentsRow = d.triage.findIndex((x) => x.area === "skills-agents");
if (firstAgentsRow < 0) throw new Error("no skills-agents rows");
d.triage.splice(firstAgentsRow, 0, ...TO_AGENTS.map((i) => triageOf(i, "skills-agents")));
// sk-carried-rest: tail
const rest = d.areas.find((x) => x.key === "sk-carried-rest");
clean(rest);
rest.problems.push(...TO_REST.map(line));
rest.items.push(...TO_REST.map((i) => i.id));
recount(rest);
rest.size = `One area, ${rest.items.length} items, ${rest.counts.never_cut} never cut, ${rest.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
rest.decisions.push(`Session lead, 2026-12-05 03:40 UTC ${TAG}: two pre-existing problems skills-run's fix found go to the end: ${TO_REST.map((i) => i.id).join(", ")}.`);
const lastRest = lastIdx(d.triage, (x) => x.area === "sk-carried-rest");
d.triage.splice(lastRest + 1, 0, ...TO_REST.map((i) => triageOf(i, "sk-carried-rest")));
// skills-run's own record
const sr = d.areas.find((x) => x.key === "skills-run");
sr.decisions = (sr.decisions || []).filter((x) => !String(x).includes(TAG));
sr.decisions.push(`Session lead, 2026-12-05 03:40 UTC ${TAG}: fix 29c126d3 (14 commits) built SK-1..7, 9..13 and 15 (ADR 0124); bench skills journey 8/8 after (FAIL at check 1 before). Not run on the final head at report time: the UI vitest suite, Playwright local and pnpm test:injection (the review and the per-area merge run them). New problems: ${IDS.join(", ")} (routed). The merge adds the U-089 entry, the CHANGELOG line and the SK requirements rows the fix proposed (notes_for_other_areas 10-12).`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
// wave8-plan.json mirror
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
for (const key of ["skills-agents", "sk-carried-rest", "skills-run"]) {
  const wa = w.areas.find((x) => x.key === key), pa = d.areas.find((x) => x.key === key);
  if (!wa) throw new Error(key + " not in wave8-plan.json");
  for (const f of ["problems", "items", "counts", "size", "decisions"]) if (pa[f] !== undefined) wa[f] = JSON.parse(JSON.stringify(pa[f]));
}
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
for (const key of ["skills-agents", "sk-carried-rest"]) {
  const a = d.areas.find((x) => x.key === key); const rows = d.triage.map((x, k) => [k, x]).filter(([, x]) => x.area === key);
  console.log(key, JSON.stringify(a.counts), "rows", rows.length, rows[0][0] + "-" + rows[rows.length - 1][0], "contiguous", rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length, "first", rows.slice(0, 2).map(([, x]) => x.n).join(","), "last", rows.slice(-2).map(([, x]) => x.n).join(","), "items==rows", JSON.stringify([...a.items].sort()) === JSON.stringify(rows.map(([, x]) => x.n).sort()));
}
console.log("triage total", d.triage.length);
