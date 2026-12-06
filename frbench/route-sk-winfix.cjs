// Routes what fix:win-skfindred (f83fefa3, 0e86b11e; review pass; pushed as 0e86b11e on 2026-12-06 07:00 UTC) left and found.
// W8j-win-skfindred is DONE: it is taken out of sk-carried-rest (with a decision line). New items: one never cut (a false sentence:
// a project whose first repository read fails with nothing kept shows no skills and 'No skills yet', and the new 'still being read
// ... the next look shows them' line is not kept when that read then fails) goes at the END of the never-cut block; one major
// (Windows project copy) right after the never-cut block; the rest to the tail. place-sk-areas.cjs is NOT re-run. Tag
// "(win-skfindred fix)". Idempotent: back up first, run twice, compare md5. Run after route-sk-winred.cjs.
const fs = require("fs");
const TAG = "(win-skfindred fix)";
const SRC = "Source: /tmp/frbench/runW8-SK-win-skfindred.json (fix new_problems and not_done; review non_blocking).";
const EVID = "/tmp/frbench/runW8-SK-win-skfindred.json";
const DONE = ["W8j-win-skfindred"];
const NC_END = [
  { id: "W8j-wf-firstfail", severity: "major", nc: true, text: "A false sentence the person reads (never cut; there before, made sharper by 0e86b11e): a project whose FIRST repository-skills read fails with nothing kept (its copy cannot be made, the repository is unreachable, or a slow read that then fails) gets an empty view: the Skills panel shows nothing for it and, when no other skill exists, says 'No skills yet'; after 0e86b11e a slow read that then fails first shows 'This project's skills are still being read from its repository; the next look at this list shows them.' and then 'No skills yet', so that promise is not kept. Say in plain words that the project's skills cannot be read now and why (the same words the fetched rows use), and never 'No skills yet' for a project whose read failed. Failing first at the person's boundary: a SkillCatalog case (first read fails quickly; slow then fails), a real-daemon GET /skills case with the fake daemon in step, and an apps/ui extensions case for the panel line." },
];
const AFTER_NC = [
  { id: "W8j-wf-wincopy", severity: "major", nc: false, text: "On Windows a project whose own repository holds a name Windows cannot hold (what?.md, a:b.txt, CON.txt, README.md beside readme.md) cannot get its working copy: docs.refreshCopy makes a full clone with checkout and Git for Windows refuses it (exit 128, 'invalid path'), so the docs, the Files tab and run worktrees fail for that project; repository skills are read from objects and are not affected after 0e86b11e. Decide with evidence: a sparse or no-checkout copy with the unsafe paths left out and said once on the project (the same left-out sentence as SK-14), or a plain refusal that names the files; never a half-written worktree a run then pushes from. Failing first with a plumbed repository (hash-object, update-index --cacheinfo with core.protectNTFS=false) on every platform; CI on Windows." },
];
const TAIL = [
  { id: "W8j-wf-stagefolder", severity: "minor", nc: false, text: "SkillLibrary.stage passes input.folder to reader.leftOutAt without normalizing it: an API caller sending 'tricky/' gets absent [] and the row's left-out sentence misses the Windows names that were never written. Normalize the folder once at the route; a case with a trailing slash and with './'." },
  { id: "W8j-wf-lfs", severity: "minor", nc: false, text: "The skill source reader now writes each blob as stored (git cat-file), so .gitattributes eol and filter conversion and the Git LFS smudge are no longer applied: a source whose files are LFS pointers is read as pointer text even where LFS is installed. Say it in ADR 0124's amendment and the user guide's Find skills paragraph; if an LFS pointer is met, leave the file out with its own reason in the left-out sentence rather than handing pointer text to a model; a case with a pointer file." },
  { id: "W8j-wf-symlink", severity: "minor", nc: false, text: "A source file that is a symlink or a submodule is now recorded as left out ('link' or 'other') and a SKILL.md that is a symlink is not indexed for search. Check the left-out sentence names these in plain words (not 'link'/'other'), and that Find skills says why such a skill is not offered; a case for each." },
  { id: "W8j-wf-diskholds", severity: "tests", nc: false, text: "skills-sources.test.ts: diskHolds catches every error and returns false, so on a runner whose temp folder folds capitals the folder route would drop silently. Assert which routes ran per platform (skill source and project repository always; folder where the disk holds the names) so a dropped route fails the case." },
];
const ALL = [...NC_END, ...AFTER_NC, ...TAIL];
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
// undo this script's own earlier run
a.problems = a.problems.filter((p) => !String(p).includes(TAG));
a.items = a.items.filter((x) => !IDS.includes(x));
a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
d.triage = d.triage.filter((x) => !(String(x.note || "").includes(TAG) && IDS.includes(x.n)));
// the done item leaves the area (route-sk-winred.cjs adds it back when re-run before this one)
const doneIdx = a.items.map((x, j) => [x, j]).filter(([x]) => DONE.includes(x)).map(([, j]) => j).reverse();
for (const j of doneIdx) { a.items.splice(j, 1); a.problems.splice(j, 1); }
d.triage = d.triage.filter((x) => !(x.area === AREA && DONE.includes(x.n)));
if (a.items.length !== a.problems.length) throw new Error("items and problems differ in length");
const firstNon = a.problems.findIndex((p) => !isNc(p));
if (firstNon <= 0) throw new Error("the area does not start with never-cut items");
if (a.problems.slice(firstNon).some(isNc)) throw new Error("never-cut items are not one block at the front");
const beforeId = a.items[firstNon];
// never-cut item at the end of the never-cut block, then the major right after it
a.problems.splice(firstNon, 0, ...NC_END.map(line), ...AFTER_NC.map(line));
a.items.splice(firstNon, 0, ...NC_END.map((i) => i.id), ...AFTER_NC.map((i) => i.id));
const ti = d.triage.findIndex((x) => x.area === AREA && x.n === beforeId); if (ti < 0) throw new Error("no triage row for " + beforeId);
d.triage.splice(ti, 0, ...NC_END.map(triageOf), ...AFTER_NC.map(triageOf));
// tail
a.problems.push(...TAIL.map(line));
a.items.push(...TAIL.map((i) => i.id));
const j = lastIdx(d.triage, (x) => x.area === AREA);
d.triage.splice(j + 1, 0, ...TAIL.map(triageOf));
recount(a);
a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut, ${a.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
a.decisions.push(`Session lead, 2026-12-06 07:05 UTC ${TAG}: W8j-win-skfindred is done (fix f83fefa3 and 0e86b11e, independent review pass, Windows CI green on the backup ref, pushed as 0e86b11e): taken out of this area. The fix and its review found ${NC_END.map((i) => i.id).join(", ")} (never cut, a false sentence: at the end of the never-cut block), ${AFTER_NC.map((i) => i.id).join(", ")} (major, right after the never-cut block) and ${TAIL.map((i) => i.id).join(", ")} (tail).`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
const wa = w.areas.find((x) => x.key === AREA); if (!wa) throw new Error(AREA + " not in wave8-plan.json");
for (const f of ["problems", "items", "counts", "size", "decisions"]) if (a[f] !== undefined) wa[f] = JSON.parse(JSON.stringify(a[f]));
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
const rows = d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === AREA);
const order = JSON.stringify(a.items) === JSON.stringify(rows.map(([, x]) => x.n));
const ncBlock = a.problems.findIndex((p) => !isNc(p));
console.log(AREA, JSON.stringify(a.counts), "rows", rows.length, "contiguous", rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length, "items==rows(set)", JSON.stringify([...a.items].sort()) === JSON.stringify(rows.map(([, x]) => x.n).sort()), "order==", order, "ncblock", ncBlock, "noNcAfter", !a.problems.slice(ncBlock).some(isNc), "around", a.items.slice(ncBlock - 1, ncBlock + 3).join(","), "tail", a.items.slice(-2).join(","), "total", d.triage.length, "hasDone", a.items.includes("W8j-win-skfindred"));
