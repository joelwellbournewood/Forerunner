// Routes what skills-run's review (fix-needed, 2 blocking, 11 non-blocking) and its fixup (cf7b7527) left (session lead,
// 2026-12-05 05:10 UTC). The fixup fixed B1 and B2 and also review NB0 (the dropped-skill lines are now person lines with a
// full stop: task.skill_note) and NB1 (no step line says 'use skill'); NB10 is a process note, not routed. The rest go to the
// later SK area that owns the code: skills-find (repository skill reads, the Extensions panel, the run's skills line),
// skills-agents (Used in and its labels), sk-carried-rest (a bench knob). Never-cut items first. place-sk-areas.cjs is NOT
// re-run. Tag "(skills-run review)". Idempotent: back up first, run twice, compare md5.
const fs = require("fs");
const TAG = "(skills-run review)";
const SRC_RV = "Source: /tmp/frbench/runW8-SK-review-skills-run.json (review of 29c126d3).";
const SRC_FX = "Source: /tmp/frbench/runW8-SK-fixup-skills-run.json (fixup cf7b7527).";
const FIND_FRONT = [
  { id: "W8j-skrv-repoauth", severity: "major", nc: true, src: SRC_RV, text: "Security (never cut, check first; review NB8): packages/runtime/src/skills/repo.ts fetches a project's repository skills with the auth of the first project whose base branch has the same name, so one project's GitHub credential can be used to read another project's repository, and a wrong credential can make a project's skills vanish without a word. First read how repo.ts picks the credential for each fetch. Each project's read must carry only that project's own credential (or none for a public repository), never another project's: a case with two projects on 'main' with different credentials on the stand-in git host, recording the credential of each request, that expects each fetch to carry only its own. In the same file: bound the memo map (one entry per project and commit, dropped when the project goes), and stop GET /skills from reading every project's repository on every call with up to 30 s of git timeout each (read on change or keep a short-lived list; one slow project never holds the list up); a case for each." },
  { id: "W8j-skrv-unusablecount", severity: "minor", nc: true, src: SRC_RV, text: "A false sentence the person reads (never cut; review NB3): Extensions says '3 of 4 enabled' counting skills that cannot be used (a folder whose name is not a skill name, a SKILL.md with no name and description), and their rows show a green 'On' on a disabled switch next to the problem sentence. A skill that cannot be used is never counted as enabled and never shows On: count only usable skills that are on, and show an unusable one with its problem sentence and no On; UI and real-daemon cases with the bench's Bad_Name and nodesc skills." },
  { id: "W8j-skrv-restartnone", severity: "major", nc: false, src: SRC_RV, text: "The person's switched-on skills go missing without a word (review NB2): after a restart while the GitHub API cannot be reached, GET /skills lists none of a project's repository skills and the next run gets 'Skills you may use: none' with no log line, because compose.ts keeps skillBases in memory only. First read what is kept on disk. Keep the last list read (and the commit it was read at) so a restart while GitHub is unreachable still lists the skills and, if their files are kept, loads them at that commit; when a project's skills cannot be read at all, the session log says so in one sentence naming the skills the run does not have and why, and Extensions says when they were last read. A real-daemon case with the stand-in git host down across a restart." },
];
const FIND_TAIL = [
  { id: "W8j-skrv-panelcommit", severity: "minor", nc: false, src: SRC_RV, text: "[words] The Extensions row shows a commit id ('From this project's repository, at b3bb4f7'): an id in the panel (core-experience design: names, not ids; review NB6). Say where the skill comes from and when it was read ('From this project's repository, read 5 December 14:02'), and keep the commit for the session log line only; a UI case." },
  { id: "W8j-skrv-runlinelong", severity: "minor", nc: false, src: SRC_RV, text: "[words] The session log's 'Skills for this run:' line repeats '(this project's repository, <commit>)' after every skill, so it gets long with several skills (review NB7). Name each source once with its skills ('Skills for this run, from this project's repository at bdda29e: release-notes, pdf.'), within the log line length rule; a case with three skills from one source and one from a fetched source once SK-19 lands." },
  { id: "W8j-skrv-tampered", severity: "minor", nc: false, src: SRC_RV, text: "[words] A tampered skill name stops the task as needs_human with no run, which SK-3(c) allows, but the person's words are only in the task's log (review NB9). First read where a needs_human task's reason is shown. Show the sentence where the person looks first (the task row's reason or the Inbox card): which skill, what is wrong with it and what to do; a real-daemon case that reads it through the UI client." },
];
const AGENTS_AFTER_USEIN = [
  { id: "W8j-skrv-everyagent", severity: "minor", nc: true, src: SRC_RV, text: "A false sentence the person reads (never cut; review NB4): the Extensions row says 'Used in: <project>: every agent' while chat, planning, the task check and the critic load no skill (only task runs do before this area), and the user guide says only tasks use skills for now. When this area ends, every agent the Used in line names must load the skill on the paths this area builds; an agent that still loads none (for example the cloud runner if SK-33 is cut) is not named, or the line says which agents do not use it yet. A real-daemon case per agent kind that reads the Used in line and that agent's loaded skills, and the guide sentence updated to match what is built." },
];
const AGENTS_TAIL = [
  { id: "W8j-skrv-labelcase", severity: "minor", nc: false, src: SRC_RV, text: "[words] Use in labels mix forms: 'every agent but Coder' against SK-5's 'every agent but the critic', and 'Writer marketing' for writer-marketing (review NB5). Use one form for each agent's name everywhere in Use in, the same name the rest of the app shows for that agent; a UI case that lists every registry specialist." },
];
const REST_TAIL = [
  { id: "W8j-skfx-benchrefused", severity: "minor", nc: false, src: SRC_FX, text: "[tests] The bench stand-in (testenv/src/bench/role-player.ts) cannot walk a refused skill read: it reads only a skill its listing names, at its second call, and cannot hold a specialist call or read an unlisted skill (skills-run fixup new problem 0). The refused lines are proven by real-daemon cases through the UI client; add a knob (for example FORERUNNER_BENCH_SKILL_READ=<name>, or a specialist-call hold like FORERUNNER_BENCH_CHAT_HOLD_MS) and extend scripts/bench/journeys/skills.cjs to read SK-2's two refused lines from the session log." },
];
const ALL = [...FIND_FRONT, ...FIND_TAIL, ...AGENTS_AFTER_USEIN, ...AGENTS_TAIL, ...REST_TAIL];
const IDS = ALL.map((i) => i.id);
const line = (i) => `[${i.severity}${i.nc ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${i.src}`;
const isNc = (p) => /never cut\]/.test(String(p));
const evid = (i) => (i.src === SRC_FX ? "/tmp/frbench/runW8-SK-fixup-skills-run.json" : "/tmp/frbench/runW8-SK-review-skills-run.json");
const triageOf = (i, area) => ({ n: i.id, item: line(i), decision: "fix", area, evidence: evid(i), note: `${i.nc ? "never cut " : ""}${TAG}` });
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
const NOTES = "Read runW8-SK-fixup-skills-run.json notes_for_other_areas 0-4 before starting (the task.skill_note person event and its payload; TaskStep's refusedSkill and skill_note variants; skillRefusalOf and skillRefusedLine; step lines say 'read the X skill', never 'use skill').";

// skills-find: the never-cut pair and the major at the front (problems and triage in one order; items with the never-cut pair
// first and the major after the area's own never-cut SK-18 and SK-19); the minor three at the tail.
const fa = d.areas.find((x) => x.key === "skills-find");
clean(fa);
fa.problems.unshift(...FIND_FRONT.map(line));
fa.problems.push(...FIND_TAIL.map(line));
fa.items.unshift(...FIND_FRONT.filter((i) => i.nc).map((i) => i.id));
let j = fa.items.indexOf("SK-19"); if (j < 0) throw new Error("SK-19 not in skills-find items");
fa.items.splice(j + 1, 0, ...FIND_FRONT.filter((i) => !i.nc).map((i) => i.id));
fa.items.push(...FIND_TAIL.map((i) => i.id));
recount(fa);
fa.size = fa.size.replace(/^Medium-large: \d+ items\./, `Medium-large: ${fa.items.length} items.`).replace(/Never cut first: [^.]*\./, "Never cut first: W8j-skrv-repoauth (check first), W8j-skrv-unusablecount, SK-18, SK-19.");
fa.decisions = fa.decisions || [];
fa.decisions.push(`Session lead, 2026-12-05 05:10 UTC ${TAG}: skills-run's review and fixup left ${[...FIND_FRONT, ...FIND_TAIL].map((i) => i.id).join(", ")} here (this area owns the repository skill reads, the Extensions panel and the run's skills line): W8j-skrv-repoauth (security) and W8j-skrv-unusablecount (a false sentence) are never cut and come first, W8j-skrv-restartnone (major) after SK-19, the three word items at the end. ${NOTES}`);
const firstFind = d.triage.findIndex((x) => x.area === "skills-find"); if (firstFind < 0) throw new Error("no skills-find rows");
d.triage.splice(firstFind, 0, ...FIND_FRONT.map((i) => triageOf(i, "skills-find")));
const lastFind = lastIdx(d.triage, (x) => x.area === "skills-find");
d.triage.splice(lastFind + 1, 0, ...FIND_TAIL.map((i) => triageOf(i, "skills-find")));

// skills-agents: the never-cut item right after W8j-skrun-useinnames everywhere; the minor one at the tail.
const ag = d.areas.find((x) => x.key === "skills-agents");
clean(ag);
let k = ag.problems.findIndex((p) => String(p).includes("W8j-skrun-useinnames:")); if (k < 0) throw new Error("useinnames not in problems");
ag.problems.splice(k + 1, 0, ...AGENTS_AFTER_USEIN.map(line));
ag.problems.push(...AGENTS_TAIL.map(line));
k = ag.items.indexOf("W8j-skrun-useinnames"); if (k < 0) throw new Error("useinnames not in items");
ag.items.splice(k + 1, 0, ...AGENTS_AFTER_USEIN.map((i) => i.id));
ag.items.push(...AGENTS_TAIL.map((i) => i.id));
recount(ag);
ag.size = ag.size.replace(/^Medium-large: \d+ items\./, `Medium-large: ${ag.items.length} items.`).replace(/Never cut first: [^.]*\./, "Never cut first: W8j-skrun-useinnames (check first), W8j-skrv-everyagent, SK-28, SK-29's price, SK-31's money and the monthly check's none.");
ag.decisions.push(`Session lead, 2026-12-05 05:10 UTC ${TAG}: skills-run's review found 'Used in: every agent' while only task runs load skills (W8j-skrv-everyagent, never cut, right after W8j-skrun-useinnames: when this area ends the line names only agents that load the skill) and mixed label forms (W8j-skrv-labelcase, at the end). ${NOTES}`);
let r = d.triage.findIndex((x) => x.area === "skills-agents" && x.n === "W8j-skrun-useinnames"); if (r < 0) throw new Error("useinnames row");
d.triage.splice(r + 1, 0, ...AGENTS_AFTER_USEIN.map((i) => triageOf(i, "skills-agents")));
r = lastIdx(d.triage, (x) => x.area === "skills-agents");
d.triage.splice(r + 1, 0, ...AGENTS_TAIL.map((i) => triageOf(i, "skills-agents")));

// sk-carried-rest: the bench knob at the tail.
const rest = d.areas.find((x) => x.key === "sk-carried-rest");
clean(rest);
rest.problems.push(...REST_TAIL.map(line));
rest.items.push(...REST_TAIL.map((i) => i.id));
recount(rest);
rest.size = `One area, ${rest.items.length} items, ${rest.counts.never_cut} never cut, ${rest.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
rest.decisions.push(`Session lead, 2026-12-05 05:10 UTC ${TAG}: the bench cannot walk a refused skill read (skills-run fixup new problem 0): ${REST_TAIL.map((i) => i.id).join(", ")} at the end.`);
r = lastIdx(d.triage, (x) => x.area === "sk-carried-rest");
d.triage.splice(r + 1, 0, ...REST_TAIL.map((i) => triageOf(i, "sk-carried-rest")));

// skills-run's own record
const sr = d.areas.find((x) => x.key === "skills-run");
sr.decisions = (sr.decisions || []).filter((x) => !String(x).includes(TAG));
sr.decisions.push(`Session lead, 2026-12-05 05:10 UTC ${TAG}: review of 29c126d3: fix-needed. B1 a refused use_skill read showed 'was not allowed to use use skill' (no skill, no reason); B2 the UI suite was red (L3-run-5 monthFell 62257 against 62258 at 0.80). The rest held: bench journey 8/8, Playwright 48, injection 120/120, integration 30, e2e 28, a key-shaped file in a skill never reached a model. Fixup 39e33cee + cf7b7527 (fix/skills-run = cf7b7527): B1 fixed (task.skill_note person lines name the skill and why; also review NB0 and NB1), B2 fixed (the case compares the month's fall in the CHF booked); check 6999/7 skipped, integration 30, e2e 28, UI 2213 (to completion), Playwright 48, injection 120/120, bench 8/8 plus the switched-on-after-Start walk. Not walked on the bench: the refused-read line (proven through real-daemon cases). Routed: ${IDS.join(", ")}. NB10 (process) not routed. The SK workflow's own merge stage (merge:wave44, started 04:42) merged fix/skills-run into the main checkout because the five later areas failed to start in that run.`);

fs.writeFileSync(P1, JSON.stringify(d, null, 1));
// wave8-plan.json mirror
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
for (const key of ["skills-find", "skills-agents", "sk-carried-rest", "skills-run"]) {
  const wa = w.areas.find((x) => x.key === key), pa = d.areas.find((x) => x.key === key);
  if (!wa) throw new Error(key + " not in wave8-plan.json");
  for (const f of ["problems", "items", "counts", "size", "decisions"]) if (pa[f] !== undefined) wa[f] = JSON.parse(JSON.stringify(pa[f]));
}
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
for (const key of ["skills-find", "skills-agents", "sk-carried-rest"]) {
  const a = d.areas.find((x) => x.key === key); const rows = d.triage.map((x, i) => [i, x]).filter(([, x]) => x.area === key);
  console.log(key, JSON.stringify(a.counts), "rows", rows.length, rows[0][0] + "-" + rows[rows.length - 1][0], "contiguous", rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length, "first", rows.slice(0, 3).map(([, x]) => x.n).join(","), "last", rows.slice(-2).map(([, x]) => x.n).join(","), "items==rows", JSON.stringify([...a.items].sort()) === JSON.stringify(rows.map(([, x]) => x.n).sort()), "items0-4", a.items.slice(0, 5).join(","));
  console.log("  size:", a.size.slice(0, 200));
}
console.log("triage total", d.triage.length);
