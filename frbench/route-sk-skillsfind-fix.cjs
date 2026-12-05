// Routes the new problems skills-find's fix reported (session lead, 2026-12-05 10:10 UTC): fix ee965bf0 (16 commits, all SK
// items of the area built except the cut-line ones; review running). The copy-in items go to skills-agents (the area that owns
// per-agent use and will touch copy-in): the never-cut check after the area's never-cut block, the major after it. The token
// item (security) and its missing boundary test go after sk-carried-rest's never-cut block; the bench and Windows test items to its
// tail. The U-entry wording item is done at the skills-find merge (EXTRA in build-sk-merge.cjs), not routed.
// place-sk-areas.cjs is NOT re-run. Tag "(skills-find fix)". Idempotent: back up first, run twice, compare md5.
const fs = require("fs");
const TAG = "(skills-find fix)";
const SRC = "Source: /tmp/frbench/runW8-SK-fix-skills-find.json (ee965bf0).";
const EVID = "/tmp/frbench/runW8-SK-fix-skills-find.json";
const AG_NC = [
  { id: "W8j-skfind-gitexclude", severity: "minor", nc: true, text: "Writing to the person's own work (never cut, check first; skills-find fix new problem 2): packages/runtime/src/loop/docs.ts:1753 writes only the [TRY_DIR] exclude line when the repository tracks files, so a .forerunner-skills copy in that working folder is not in .git/info/exclude and git status shows it untracked (the push guard NEVER_PUSHED still refuses it). First read whether a run's working folder can ever be the person's own checkout or a folder they commit from: if so, the copy must never show in their git status (exclude it as [TRY_DIR] is, or copy outside the working tree) and a case reads git status after a run with a fetched skill; if not, say so in the report with the code that guarantees it." },
];
const AG_MAJOR = [
  { id: "W8j-skfind-copyshared", severity: "major", nc: false, text: "One skills copy folder is shared by two runs (skills-find fix new problem 1): SkillCopies (packages/runtime/src/skills/copy-in.ts, copyIn) uses one .forerunner-skills folder per working folder, and a project without a repository uses its workspace folder, so a writer run going at the same time as a coder run sees the coder's copied skill files (use_skill still refuses a skill the writer does not hold). D10: each agent gets only the skills it was given. Give each run its own copy folder and remove it when the run ends; a case with a coder and a writer run at the same time in one project with no repository: the writer's folder has none of the coder's skill files and its read of one is refused." },
];
const REST_NC = [
  { id: "W8j-skfind-importtoken", severity: "minor", nc: true, text: "Security (never cut; skills-find fix new problem 0): packages/runtime/src/data/import.ts:746 decides the token's home as new URL(this.deps.gitRemoteBase ?? DEFAULT_GIT_REMOTE_BASE).origin, the pattern SK-17 fixed for skill sources. On a GitHub Enterprise or stand-in install with no gitRemoteBase, an import of a github.com repository would send that host's token to github.com. Reuse githubTokenHome (packages/runtime/src/skills/source-git.ts) so a token goes only to the host it belongs to; cases: an import from a host the token is not for carries no token, and an import from its own host does." },
  { id: "W8j-skfind-httptokentest", severity: "tests", nc: true, text: "A missing test of security (never cut; skills-find fix not_done 2): the token-to-host rule for skill sources is proven only through composeRuntime's SourceReader.tokenFor; no case clones a source over smart HTTP from the fake git host and reads the request headers. Add the boundary case: a search and a Fetch from a source on the token's own host send the token header, and a source on another host gets none (read the headers the fake git host received)." },
];
const REST_MINOR = [
  { id: "W8j-skfind-benchfeed", severity: "minor", nc: false, text: "The bench's Updates, Check for updates (POST /updates/check) also asks the app's real release feed on api.github.com, which answered 403 on the bench (skills-find fix new problem 3, pre-existing). Point the bench's release feed at the stand-in so the walk reads only the stand-in, and a bench check that the Updates page shows no feed error." },
  { id: "W8j-skfind-winheldfile", severity: "tests", nc: false, text: "SK-23's held-file retry is unproven on Windows (skills-find fix not_done 0): pruneStore (packages/runtime/src/skills/fetch.ts) catches a failed rmSync, leaves the version and tries again at a later start, but no test holds a stored file open on Windows (EBUSY/EPERM). Add a Windows-only case (runs in CI's Windows job) that holds a stored file open, removes the skill, reads that the version is kept and nothing false is said, then releases it and reads that the next start removes it." },
];
const ALL = [...AG_NC, ...AG_MAJOR, ...REST_NC, ...REST_MINOR];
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
const rowIdx = (id, area) => d.triage.findIndex((x) => x.n === id && x.area === area);

// skills-agents: never-cut check after the last never-cut line / item / row, then the major right after it
const ag = d.areas.find((x) => x.key === "skills-agents");
clean(ag);
let k = lastIdx(ag.problems, isNc); if (k < 0) throw new Error("no never-cut block in skills-agents");
ag.problems.splice(k + 1, 0, ...AG_NC.map(line), ...AG_MAJOR.map(line));
const ncIds = ag.problems.filter(isNc).map((p) => /\] ([^:]+):/.exec(String(p))[1]).filter((id) => !IDS.includes(id));
const lastNcItem = lastIdx(ag.items, (x) => ncIds.includes(x)); if (lastNcItem < 0) throw new Error("no never-cut item in skills-agents");
const agAnchor = ag.items[lastNcItem];
ag.items.splice(lastNcItem + 1, 0, ...AG_NC.map((i) => i.id), ...AG_MAJOR.map((i) => i.id));
recount(ag);
ag.decisions.push(`Session lead, 2026-12-05 10:10 UTC ${TAG}: skills-find's fix (ee965bf0) found two copy-in problems that belong with per-agent use: ${AG_NC.map((i) => i.id).join(", ")} (never cut, check first) and ${AG_MAJOR.map((i) => i.id).join(", ")} (major), after this area's never-cut items. Read runW8-SK-fix-skills-find.json notes_for_other_areas (copy-in.ts, SkillCopies, NEVER_PUSHED) before starting.`);
let j = rowIdx(agAnchor, "skills-agents"); if (j < 0) throw new Error(agAnchor + " row not in skills-agents");
d.triage.splice(j + 1, 0, ...AG_NC.map((i) => triageOf(i, "skills-agents")), ...AG_MAJOR.map((i) => triageOf(i, "skills-agents")));

// sk-carried-rest: never cut after the last never-cut line, minor at the tail
const rest = d.areas.find((x) => x.key === "sk-carried-rest");
clean(rest);
k = lastIdx(rest.problems, isNc); if (k < 0) throw new Error("no never-cut block in sk-carried-rest");
rest.problems.splice(k + 1, 0, ...REST_NC.map(line));
rest.problems.push(...REST_MINOR.map(line));
const restAnchor = "W8j-c1-errorlinesecret";
j = rest.items.indexOf(restAnchor); if (j < 0) throw new Error(restAnchor + " not in sk-carried-rest items");
rest.items.splice(j + 1, 0, ...REST_NC.map((i) => i.id));
rest.items.push(...REST_MINOR.map((i) => i.id));
recount(rest);
rest.size = `One area, ${rest.items.length} items, ${rest.counts.never_cut} never cut, ${rest.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
rest.decisions.push(`Session lead, 2026-12-05 10:10 UTC ${TAG}: skills-find's fix (ee965bf0) found a token sent to the wrong host on import and a missing boundary test of the skill sources' token rule: ${REST_NC.map((i) => i.id).join(", ")} (never cut, after ${restAnchor}); ${REST_MINOR.map((i) => i.id).join(", ")} at the end.`);
j = rowIdx(restAnchor, "sk-carried-rest"); if (j < 0) throw new Error(restAnchor + " row not in sk-carried-rest");
d.triage.splice(j + 1, 0, ...REST_NC.map((i) => triageOf(i, "sk-carried-rest")));
j = lastIdx(d.triage, (x) => x.area === "sk-carried-rest");
d.triage.splice(j + 1, 0, ...REST_MINOR.map((i) => triageOf(i, "sk-carried-rest")));

// skills-find's own record
const sf = d.areas.find((x) => x.key === "skills-find");
sf.decisions = (sf.decisions || []).filter((x) => !String(x).includes(TAG));
sf.decisions.push(`Session lead, 2026-12-05 10:10 UTC ${TAG}: fix ee965bf0 (16 commits) built W8j-skrv-repoauth, W8j-skrv-unusablecount (never cut), SK-14, SK-16..SK-25 and the area's minor items (U-099); check, integration, e2e 28, UI 2234, Playwright 48, injection 121/121 green; bench skills journey 16/16. Not done (cut line): SK-23's Windows held-file retry test, the HTTP half of SK-17's search case, the SK-8 container case (no Docker here; it runs in CI's Linux job). New problems routed: ${IDS.join(", ")}. At the merge: the U-099 'Check in the app' steps use the app's words ('Used in: Invoices: Coder', 'From <source>, version <commit>'), and 581c5f7a (resolveRunSkillsFor, the forRun port) is merged by hand where it meets this area's resolve.ts and compose.ts changes.`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
// wave8-plan.json mirror
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
for (const key of ["skills-agents", "sk-carried-rest", "skills-find"]) {
  const wa = w.areas.find((x) => x.key === key), pa = d.areas.find((x) => x.key === key);
  if (!wa) throw new Error(key + " not in wave8-plan.json");
  for (const f of ["problems", "items", "counts", "size", "decisions"]) if (pa[f] !== undefined) wa[f] = JSON.parse(JSON.stringify(pa[f]));
}
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
for (const key of ["skills-agents", "sk-carried-rest"]) {
  const a = d.areas.find((x) => x.key === key); const rows = d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === key);
  console.log(key, JSON.stringify(a.counts), "rows", rows.length, rows[0][0] + "-" + rows[rows.length - 1][0], "contiguous", rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length, "items==rows", JSON.stringify([...a.items].sort()) === JSON.stringify(rows.map(([, x]) => x.n).sort()), "around new:", a.items.slice(Math.max(0, a.items.indexOf(IDS.find((id) => a.items.includes(id))) - 1), a.items.indexOf(IDS.find((id) => a.items.includes(id))) + 3).join(","), "last", a.items.slice(-2).join(","));
}
console.log("triage total", d.triage.length);
