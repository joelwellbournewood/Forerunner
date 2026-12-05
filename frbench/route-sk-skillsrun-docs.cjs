// Routes what the skills-run docs workflow found (session lead, 2026-12-05 06:25 UTC): docs commit aea8f536 pushed (entry U-099,
// since U-089 already belonged to the D4 oversize work; CHANGELOG; user guide; requirement C.8 in progress). Its independent
// checker found code problems the docs now state plainly. skills-agents (not started) gets two never-cut items after its existing
// never-cut pair (the session log line whose words do not fit a merge or a first tick; cloud-runner task runs that load no skill
// while the panel says every agent) and two minor items at its tail; sk-carried-rest gets the log-ID gap as major (after
// W8j-mgsr-pillflake) and the bench steps at its tail. skills-find (running) is not changed; restartnone and unusablecount are its
// own items (unusablecount done in f87619e7); a decision records that restartnone is a false sentence (never cut at its merge).
// place-sk-areas.cjs is NOT re-run. Tag "(skills-run docs)". Idempotent: back up first, run twice, compare md5.
const fs = require("fs");
const TAG = "(skills-run docs)";
const SRC = "Source: /tmp/frbench/runW8-SK-docs-skills-run.json (docs aea8f536, pushed; verify and finish problems_left).";
const EVID = "/tmp/frbench/runW8-SK-docs-skills-run.json";
const AG_NC = [
  { id: "W8j-skdoc-afterstartline", severity: "minor", text: "A false sentence the person reads (never cut; docs check): the session log line '<name> was switched on after this session started; it is used from the next session.' (packages/runtime/src/session/executor.ts:546-548, used at :943) is also written for a skill merged to the default branch after the session started and for a skill that was On with no agent ticked and is ticked for its first agent later (resolve.ts:301-311 and uses.ts:45-50 decide what the session grant holds): nobody switched anything on. Write the cause the person did: switched on / added to the project's repository / set to be used by <agent> after this session started, each 'it is used from the next session'. Cases for each cause through the real daemon (the session log the person reads), and the U-099 entry's sentence that names the three causes updated to the new words." },
  { id: "W8j-skdoc-cloudrunner", severity: "major", text: "A false sentence the person reads (never cut; docs check): task runs on the cloud runner load no skill (services/cloud-runner/src/runner.ts:492-507 builds its LoopTaskExecutor with no skills port; grant() at :536-542 has no allowedSkills; executor.ts:914-918 then returns none), so their brief says 'none' with no log line, while the Extensions row says 'Used in: <project>: every agent' and ADR 0124 says both billing paths load the same set; no test covers the cloud runner. First read whether the cloud runner has the project's default branch (its clone) and the person's switches and Use in (synced state): if so, give it the same skills port, grant and session log lines as this computer's runs (one resolver, resolveRunSkills); if not, the cloud run's session log says plainly that cloud runs use no skill, and the Used in row and the user guide say so. A cloud-runner case with a skill switched on for the coder (listing and use_skill, or the plain line), and the U-099 entry, CHANGELOG, user guide and requirement C.8 updated. Do it with W8j-skrv-everyagent (same row)." },
];
const AG_TAIL = [
  { id: "W8j-skdoc-apikeytest", severity: "tests", text: "No skills test sends an API key over the Messages API stand-in (docs check): packages/runtime/test/skills-run.test.ts:216 runs a ScriptedProvider with billing source 'fake' through LoopAgentDriver, so the plan's 'LoopAgentDriver over the stand-in Messages API' (SK-1 acceptance) is not literally met. Add a composed case with an API-key credential through the provider that talks to testenv's Messages API stand-in: the recorded request carries '## Skills you may use' with exactly the run's skills and the use_skill tool, and a use_skill call returns SKILL.md. The chat, planning and critic cases this area adds take the same two paths (API key over the stand-in, subscription through the queryImpl seam)." },
  { id: "W8j-skdoc-untickmidrun", severity: "minor", text: "Unticking an agent in Use in during a run does not stop that run's later reads (docs check): skills/tool.ts:109-116 admit checks the run token and the switch, not the uses, so a held run keeps reading the skill after the person unticked its agent; the docs now say a Use in change applies from the agent's next run. First read ADR 0124's points on Use in and the switch: if an untick should stop later reads as the switch does, add the uses check to admit with the same refused-read log line (a case that unticks while the run is held); if not, record the reason in ADR 0124 and make the Use in editor's own words say 'from each agent's next run'. Either way a case." },
];
const REST_MAJOR = [
  { id: "W8j-skdoc-ulogids", severity: "major", text: "The update log has no entries for U-089 to U-098 (docs check): those IDs belong to the D4 oversize work and other run C items (docs/status/handoff/NEXT-SESSION.md:484 allocates U-089 to U-096; commits 9df4a901, fe4e0a95, 2e741071, 04f9aa43, 4c807c59, ea6a04c1, 958babdf, 08034016, 8a0cb6b9 and test names such as packages/runtime/test/oversized-task.test.ts:14 and apps/ui/test/real-daemon.test.ts:15845 name U-089), and U-097 and U-098 are named in plans and commits, but docs/status/UPDATE-LOG.md has none of them, so the owner, who walks each U-entry's 'Check in the app' steps before a release, cannot check those fixes. The skills work's commits, test describe names, scripts/bench/journeys/skills.cjs:1 and the maintainer docs quoting those test names say U-089 while its entry is U-099. Write each missing entry (problem, fix, tests, Check in the app, status) from the commits and the code, each sentence checked against the code; rename the skills tests' describe names, the journey header and the quoted names to U-099 (code and docs, not history); the Next release line lists them. An independent read-only check of every sentence before the push." },
];
const REST_TAIL = [
  { id: "W8j-skdoc-benchlive", severity: "tests", text: "The bench cannot walk the skills entry's Check in the app steps 6 and 7 (docs check): switching a skill on while a session runs (the next run says it is used from the next session) and switching it off while a run waits (the refused read). The refused read is covered only by apps/ui/test/real-daemon.test.ts:48103 (it holds the coder's first model call) and the unit cases; nobody has walked the steps. Give the bench role player a hold (the same seam the real-daemon case uses) and add steps 6 and 7 to scripts/bench/journeys/skills.cjs with screenshots of the session log the person reads; also step 4's 'a run by another agent still lists it'. The journey passes on a fresh bench." },
];
const ALL = [...AG_NC, ...AG_TAIL, ...REST_MAJOR, ...REST_TAIL];
const IDS = ALL.map((i) => i.id);
const ncIds = new Set(AG_NC.map((i) => i.id));
const line = (i) => `[${i.severity}${ncIds.has(i.id) ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const isNc = (p) => /never cut\]/.test(String(p));
const triageOf = (i, area) => ({ n: i.id, item: line(i), decision: "fix", area, evidence: EVID, note: `${ncIds.has(i.id) ? "never cut " : ""}${TAG}` });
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
// skills-agents: never-cut pair after W8j-skrv-everyagent (problems, items, triage); minor at the tail
const ag = d.areas.find((x) => x.key === "skills-agents");
clean(ag);
const anchorAg = "W8j-skrv-everyagent";
let k = ag.problems.findIndex((p) => String(p).includes(`] ${anchorAg}:`)); if (k < 0) throw new Error("no " + anchorAg + " problem");
ag.problems.splice(k + 1, 0, ...AG_NC.map(line));
ag.problems.push(...AG_TAIL.map(line));
k = ag.items.indexOf(anchorAg); if (k < 0) throw new Error(anchorAg + " not in items");
ag.items.splice(k + 1, 0, ...AG_NC.map((i) => i.id));
ag.items.push(...AG_TAIL.map((i) => i.id));
recount(ag);
ag.size = ag.size
  .replace(/^Medium-large: \d+ items\./, `Medium-large: ${ag.items.length} items.`)
  .replace(/Never cut first: [^.]*\./, "Never cut first: W8j-skrun-useinnames (check first), W8j-skrv-everyagent with W8j-skdoc-cloudrunner (check first), W8j-skdoc-afterstartline, SK-28, SK-29's price, SK-31's money and the monthly check's none.");
ag.decisions.push(`Session lead, 2026-12-05 06:25 UTC ${TAG}: the skills-run docs check (aea8f536; entry U-099) found two false sentences the person reads that belong here: ${AG_NC.map((i) => i.id).join(", ")} (never cut, after W8j-skrv-everyagent), and ${AG_TAIL.map((i) => i.id).join(", ")} at the end. The docs now state each as it is today; when this area fixes one, update the U-099 entry, CHANGELOG, docs/user-guide.md and requirement C.8 in the same commit.`);
k = d.triage.findIndex((x) => x.n === anchorAg && x.area === "skills-agents"); if (k < 0) throw new Error(anchorAg + " row missing");
d.triage.splice(k + 1, 0, ...AG_NC.map((i) => triageOf(i, "skills-agents")));
k = lastIdx(d.triage, (x) => x.area === "skills-agents");
d.triage.splice(k + 1, 0, ...AG_TAIL.map((i) => triageOf(i, "skills-agents")));
// sk-carried-rest: the log-ID item after W8j-mgsr-pillflake (the last major), the bench steps at the tail
const rest = d.areas.find((x) => x.key === "sk-carried-rest");
clean(rest);
const anchorRest = "W8j-mgsr-pillflake";
k = rest.problems.findIndex((p) => String(p).includes(`] ${anchorRest}:`)); if (k < 0) throw new Error("no " + anchorRest + " problem");
rest.problems.splice(k + 1, 0, ...REST_MAJOR.map(line));
rest.problems.push(...REST_TAIL.map(line));
k = rest.items.indexOf(anchorRest); if (k < 0) throw new Error(anchorRest + " not in items");
rest.items.splice(k + 1, 0, ...REST_MAJOR.map((i) => i.id));
rest.items.push(...REST_TAIL.map((i) => i.id));
recount(rest);
rest.size = `One area, ${rest.items.length} items, ${rest.counts.never_cut} never cut, ${rest.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
rest.decisions.push(`Session lead, 2026-12-05 06:25 UTC ${TAG}: the skills-run docs check found U-089 to U-098 have no update-log entries (U-089 was the D4 oversize work's; the skills entry is U-099): ${REST_MAJOR.map((i) => i.id).join(", ")} (major, after ${anchorRest}); the bench steps the skills entry's steps 6 and 7 need: ${REST_TAIL.map((i) => i.id).join(", ")} (end).`);
k = d.triage.findIndex((x) => x.n === anchorRest && x.area === "sk-carried-rest"); if (k < 0) throw new Error(anchorRest + " row missing");
d.triage.splice(k + 1, 0, ...REST_MAJOR.map((i) => triageOf(i, "sk-carried-rest")));
k = lastIdx(d.triage, (x) => x.area === "sk-carried-rest");
d.triage.splice(k + 1, 0, ...REST_TAIL.map((i) => triageOf(i, "sk-carried-rest")));
// skills-find (running; only its record) and skills-run's record
const sf = d.areas.find((x) => x.key === "skills-find");
sf.decisions = (sf.decisions || []).filter((x) => !String(x).includes(TAG));
sf.decisions.push(`Session lead, 2026-12-05 06:25 UTC ${TAG}: the skills-run docs check found that after a restart with GitHub out of reach the Extensions page says 'No skills yet. A skill in a project's repository ... shows here' while the skills exist: W8j-skrv-restartnone is a false sentence the person reads, so it is never cut at this area's per-area merge (if not done here, it goes first into skills-agents). W8j-skrv-unusablecount was done in f87619e7. The U-099 entry, CHANGELOG and user guide state both as they are at aea8f536; update them in the commit that fixes each.`);
const sr = d.areas.find((x) => x.key === "skills-run");
sr.decisions = (sr.decisions || []).filter((x) => !String(x).includes(TAG));
sr.decisions.push(`Session lead, 2026-12-05 06:25 UTC ${TAG}: docs pushed as aea8f536 (fast-forward from 38a13a69, GitHub verified): update-log entry U-099 (U-089 was already the D4 oversize work's; a bullet explains that the skills commits and tests say U-089), CHANGELOG, user guide, requirement C.8 (in progress), K.6's Test column, testing.md and bench README. Bench skills journey 8/8 on 38a13a69; the two path tests pass. The checker's code findings were routed: ${IDS.join(", ")}.`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
for (const key of ["skills-agents", "sk-carried-rest", "skills-find", "skills-run"]) {
  const wa = w.areas.find((x) => x.key === key), pa = d.areas.find((x) => x.key === key);
  if (!wa) throw new Error(key + " not in wave8-plan.json");
  for (const f of ["problems", "items", "counts", "size", "decisions"]) if (pa[f] !== undefined) wa[f] = JSON.parse(JSON.stringify(pa[f]));
}
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
for (const key of ["skills-agents", "sk-carried-rest"]) {
  const a = d.areas.find((x) => x.key === key); const rows = d.triage.map((x, i) => [i, x]).filter(([, x]) => x.area === key);
  console.log(key, JSON.stringify(a.counts), "rows", rows.length, "contiguous", rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length, "items==rows", JSON.stringify([...a.items].sort()) === JSON.stringify(rows.map(([, x]) => x.n).sort()), "first", a.items.slice(0, 4).join(","));
}
console.log("triage total", d.triage.length);
