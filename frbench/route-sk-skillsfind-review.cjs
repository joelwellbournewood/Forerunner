// Routes what review:skills-find (verdict pass, 2026-12-05 11:35 UTC) left as non-blocking notes and two leftovers of the
// statuswrite investigation (581c5f7a; review ok). skills-agents is already running (it read the plan at its start), so every item
// goes to sk-carried-rest: the two false sentences on the Updates page as never cut after the area's never-cut block, the
// restart point (check first) right after W8j-sg-skillreadwait, the rest at the tail. The three user-guide sentences the review
// found untrue are fixed at the skills-find merge (EXTRA in build-sk-merge.cjs), not routed. place-sk-areas.cjs is NOT re-run.
// Tag "(skills-find review)". Idempotent: back up first, run twice, compare md5.
const fs = require("fs");
const TAG = "(skills-find review)";
const SRC = "Source: /tmp/frbench/runW8-SK-review-skills-find.json (review of ee965bf0, verdict pass) and /tmp/frbench/runW8-SK-winstatuswrite.json (581c5f7a).";
const EVID = "/tmp/frbench/runW8-SK-review-skills-find.json";
const NC = [
  { id: "W8j-skfrv-updatesempty", severity: "minor", nc: true, text: "A false sentence the person reads (never cut; skills-find review note 6): the empty Skill updates sentence 'Every fetched skill is on its source's newest version.' also shows when a source cannot be read, which says more than is known. When a source cannot be read, name it and say its skills could not be checked (and when they last were); say 'newest' only for skills whose source was read. Cases: one source down and one up, both down, both up (real daemon and the Updates page)." },
  { id: "W8j-skfrv-changedfiles", severity: "minor", nc: true, text: "A false sentence the person reads (never cut; skills-find review note 7): changedFiles lists files left out for Windows (CON.txt, 'trail.') as changed whenever the source commit moves, so the Skill updates row names files that never changed. Compare only the files that are kept (and say left-out files once, as the row does at fetch); a case where only the commit moves and the left-out files are unchanged lists no changed file." },
];
const AFTER_SKILLREAD = [
  { id: "W8j-sg-emptyrestart", severity: "minor", nc: false, text: "Check first (statuswrite investigation problem 2, read from code): on the first skills read after a daemon restart, a failed GitHub repository read gives an empty view (the last read was held only in memory), so that run has none of the repository's skills and the session log does not say so. skills-find added .last.json for the Extensions list (W8j-skrv-restartnone, review: holds); first read whether the run's read (compose.ts forRun, the skillCatalog.last fallback) also uses it once merged. If it does, say so in the report with the case that proves it; if not, use the last read for the run and say in the run's skill line that the list is from the last read at <time>, with a real-daemon case (restart, GitHub down, run start)." },
];
const TAIL = [
  { id: "W8j-skfrv-nofolderline", severity: "minor", nc: false, text: "NO_SKILL_FOLDER_LINE (packages/runtime/src/skills/copy-in.ts:36, model-facing) says 'it has no working folder to run commands in' for every API-key run without a copy; with a worktree but no sandbox, or no run_command tool, that reason is wrong (skills-find review note 3). Give the true reason per case (no sandbox, no command tool, no working folder); unit cases per reason." },
  { id: "W8j-skfrv-clonecap", severity: "minor", nc: false, text: "SourceReader.cloneAt (packages/runtime/src/skills/source-git.ts:248-252) checks the 200 MB cap only after the full shallow clone is on disk, so a very large source is downloaded before it is refused (the 2-minute limit bounds it; skills-find review note 4). Stop the clone once the cap is passed (watch the folder size or use a partial/sparse clone) and refuse with the same sentence; a case with a source over the cap that is refused before it is fully written." },
  { id: "W8j-skfrv-sourcelabel", severity: "words", nc: false, text: "The unreachable-source line repeats the source's label right under the row that already names it ('…src2, folder skills cannot be read now: …'; skills-find review note 8). Say 'It cannot be read now: <reason>' under the row; UI case." },
  { id: "W8j-skfrv-localpath", severity: "words", nc: false, text: "A local source shows its full path in the run line and the row ('from /tmp/frbench/…/skill-source at 01ef61c'; skills-find review note 11). Show the folder's name (and the full path on hover or in the source list); cases for the run line and the row." },
  { id: "W8j-skfrv-ghesource", severity: "minor", nc: false, text: "On GitHub Enterprise an owner/name source resolves to gitRemoteBase or github.com, not the GHE host, unless gitRemoteBase is set (skills-find review note 13; safe: no token goes there). Resolve owner/name to the install's GitHub host, or say in the Add source field which host owner/name means; a case with a GHE base." },
  { id: "W8j-skfrv-skillbadge", severity: "minor", nc: false, text: "Extension rows still show the raw 'enabled' status badge and 'cost CHF 0.00' for skills (skills-find review note 15, pre-existing): a skill costs nothing by itself and its on/off is the switch. Leave the badge and the cost out for skill rows (or say what the cost means); UI case." },
  { id: "W8j-sg-docsgitcalls", severity: "minor", nc: false, text: "The docs session end makes about 41 git calls (repeated rev-parse, ls-tree, checkout; statuswrite investigation problem 5, pre-existing), which is why the loop-docs pull-request cases take about 5 s on Windows and grow under runner load. Cut the repeats (read each ref once per end); keep loop-docs.test.ts's assertions and measure the git count before and after with the counting wrapper (/tmp/frbench/sw-measure)." },
];
const ALL = [...NC, ...AFTER_SKILLREAD, ...TAIL];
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
const rowIdx = (id) => d.triage.findIndex((x) => x.n === id && x.area === AREA);
// never cut after the last never-cut line / item / row
let k = lastIdx(a.problems, isNc); if (k < 0) throw new Error("no never-cut block");
const ncAnchorId = /\] ([^:]+):/.exec(String(a.problems[k]))[1];
a.problems.splice(k + 1, 0, ...NC.map(line));
let j = a.items.indexOf(ncAnchorId); if (j < 0) throw new Error(ncAnchorId + " not in items");
a.items.splice(j + 1, 0, ...NC.map((i) => i.id));
j = rowIdx(ncAnchorId); if (j < 0) throw new Error(ncAnchorId + " row missing");
d.triage.splice(j + 1, 0, ...NC.map(triageOf));
// the restart point right after W8j-sg-skillreadwait
const sr = "W8j-sg-skillreadwait";
k = a.problems.findIndex((p) => String(p).includes(`] ${sr}:`)); if (k < 0) throw new Error(sr + " line missing");
a.problems.splice(k + 1, 0, ...AFTER_SKILLREAD.map(line));
j = a.items.indexOf(sr); if (j < 0) throw new Error(sr + " not in items");
a.items.splice(j + 1, 0, ...AFTER_SKILLREAD.map((i) => i.id));
j = rowIdx(sr); if (j < 0) throw new Error(sr + " row missing");
d.triage.splice(j + 1, 0, ...AFTER_SKILLREAD.map(triageOf));
// the rest at the tail
a.problems.push(...TAIL.map(line));
a.items.push(...TAIL.map((i) => i.id));
j = lastIdx(d.triage, (x) => x.area === AREA);
d.triage.splice(j + 1, 0, ...TAIL.map(triageOf));
recount(a);
a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut, ${a.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
a.decisions.push(`Session lead, 2026-12-05 11:35 UTC ${TAG}: review:skills-find passed ee965bf0 (no blocking finding). Its notes: ${NC.map((i) => i.id).join(", ")} never cut (false sentences on the Updates page), after ${ncAnchorId}; ${TAIL.filter((i) => i.id.startsWith("W8j-skfrv")).map((i) => i.id).join(", ")} at the end; the shared copy folder note is W8j-skfind-copyshared (skills-agents). The statuswrite investigation (581c5f7a, review ok) left ${AFTER_SKILLREAD.map((i) => i.id).join(", ")} (check first, after ${sr}, whose line now says the double read is done) and W8j-sg-docsgitcalls (end). Its point that a session start and its first run start each read the skills (two fetches seconds apart) is what ADR 0124 points 5 and 8 require: a decision for the owner, not an item.`);
const sf = d.areas.find((x) => x.key === "skills-find");
sf.decisions = (sf.decisions || []).filter((x) => !String(x).includes(TAG));
sf.decisions.push(`Session lead, 2026-12-05 11:35 UTC ${TAG}: review passed (blocking none; claims checked hold: repoauth, unusablecount, SK-16..24, SK-8, restartnone, panelcommit, runlinelong). The merge fixes the three user-guide sentences the review found untrue (sdk.hostCommands lets subscription tasks run a skill's scripts; sources are re-read at the first search, not when Find skills opens; files with names Windows cannot hold are left out) and resolves the text conflicts with aea8f536 in docs/user-guide.md and scripts/bench/README.md.`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
for (const key of [AREA, "skills-find"]) {
  const wa = w.areas.find((x) => x.key === key), pa = d.areas.find((x) => x.key === key);
  if (!wa) throw new Error(key + " not in wave8-plan.json");
  for (const f of ["problems", "items", "counts", "size", "decisions"]) if (pa[f] !== undefined) wa[f] = JSON.parse(JSON.stringify(pa[f]));
}
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
const rows = d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === AREA);
const order = JSON.stringify(a.items) === JSON.stringify(rows.map(([, x]) => x.n));
console.log(AREA, JSON.stringify(a.counts), "rows", rows.length, "contiguous", rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length, "items==rows(set)", JSON.stringify([...a.items].sort()) === JSON.stringify(rows.map(([, x]) => x.n).sort()), "order==", order, "nc after", ncAnchorId, "tail", a.items.slice(-3).join(","), "total", d.triage.length);
