// Routes what fix:skills-agents (SK3, head 7fd4024d) left as new problems; the review's findings are added to REVIEW below
// when it lands (re-run: idempotent). Two majors go right after sk-carried-rest's major block; the rest to the tail.
// Not routed (decisions): SK-33 cloud runner loads no skills = a planned cut the person is told about (cloudNoSkillsLine and
// '(not on the cloud runner yet)'); the requirement rows, U-entry and core-experience lines = the session lead's status commit
// after the merge. Tag "(skills-agents fix)". Back up first, run twice, compare md5. Run after route-sk-winfix.cjs.
const fs = require("fs");
const TAG = "(skills-agents fix)";
const SRC = "Source: /tmp/frbench/runW8-SK-fix-skills-agents.json (new_problems).";
const EVID = "/tmp/frbench/runW8-SK-fix-skills-agents.json";
const AFTER_MAJOR = [
  { id: "W8j-skag-phoneplan", severity: "major", text: "The phone's plan card shows no Skills line: storedPlanTaskViews and the mobile approvals card leave it out (ADR 0124 item 39: 'The phone's plan card does not show the line yet'), so a person who approves a plan on the phone does not see which skills each task gets while the desktop plan card shows it. Show the same line with the same words (and the drop sentence) on the phone and in approvals-web; state-api and approvals-web tests; a check at 375 px." },
];
const TAIL = [
  { id: "W8j-skag-editspecialist", severity: "minor", text: "A task edit that changes the specialist keeps the old planned skills list: the run narrows it to what the new specialist has on and says which skill was dropped (safe, never more than allowed), but the drawer shows a stale list until then. Clear task.skills to null when an edit changes the specialist, or narrow it at the edit; a case through the edit route and the drawer line (packages/runtime/test/plan-skills.test.ts has the current behaviour)." },
  { id: "W8j-skag-benchpush", severity: "tests", text: "The bench's stand-in git host answers a push to an empty repository (bench/empty) with \"fatal: expected 'acknowledgments', received 'packfile'\" and \"push negotiation failed; proceeding anyway\"; the push lands, but the skills journey's step 8 output carries a fatal line a reader takes for a failure. Make the stand-in answer a push to an empty repository the way GitHub does; a case in the bench's own tests." },
];
const REVIEW = [ // from /tmp/frbench/runW8-SK-review-skills-agents.json (fix-needed; its 2 blockers go to the fix-up; NB4 = W8j-skag-editspecialist, NB5 = W8j-skag-phoneplan, NB9/NB10 need no change)
  { id: "W8j-skrv3-badname", severity: "major", nc: true, text: "A plan from the real model with one empty or over-long skill name (PlanTask.skills is z.array(z.string().trim().min(1).max(80))) fails the whole plan parse and costs a paid retry (intake retryPrompt). Drop bad names the way the drop rule drops names that are not on, keep the plan, and say nothing new to the person; a case with one empty and one 81-character name shows the plan kept and no second planning call.", src: "Source: /tmp/frbench/runW8-SK-review-skills-agents.json (non_blocking NB2)" },
  { id: "W8j-skrv3-nonesay", severity: "minor", nc: false, text: "A task the project manager gives no skill ([]) while its specialist has skills switched on shows nothing on the plan card or in the drawer, so a person cannot tell the task was given none. Show 'Skills: none' in that case only (not when the specialist has no skill on); ADR 0124 item 38 amended to say so.", src: "Source: /tmp/frbench/runW8-SK-review-skills-agents.json (non_blocking NB1)" },
  { id: "W8j-skrv3-splitoutcome", severity: "minor", nc: true, text: "A false sentence: a split part's drawer reads 'What done looks like: Not said.' directly above the part's acceptance criterion (fix-up bench screenshots 26 and 27) because task.split gives the new part no outcome (so before this branch too). Give each part the outcome its split names, or the parent's outcome narrowed to the part, so the drawer and the critic have one.", src: "Source: /tmp/frbench/runW8-SK-review-skills-agents.json (non_blocking NB8)" },
  { id: "W8j-skrv3-descdocs", severity: "docs", nc: false, text: "SK-26's Done text says the planning section lists each skill's 'name and description', but planning gives names only (ADR 0124 records why: descriptions are the skill author's text). Make wave8-plan's SK-26 text, the requirement row and the user guide say the same as the ADR.", src: "Source: /tmp/frbench/runW8-SK-review-skills-agents.json (non_blocking NB3)" },
  { id: "W8j-skrv3-schemastrip", severity: "tests", nc: false, text: "packages/state/test/schema.test.ts now strips every generated line containing \"skills\" in any table, wider than task.skills; narrow the strip to the task.skills column so a later difference in another table is not hidden.", src: "Source: /tmp/frbench/runW8-SK-review-skills-agents.json (non_blocking NB6)" },
  { id: "W8j-skrv3-benchrestart", severity: "tests", nc: false, text: "Bench: a full stop.mjs then start.mjs without --fresh on a bench with --githost mints a new token at the stand-in GitHub, fr setup refuses it, and the failed start leaves its githost and proxy running. Make start.mjs stop what it started when it fails, and say in scripts/bench/README.md that restart-daemon.mjs is the way to restart such a bench.", src: "Source: /tmp/frbench/runW8-SK-review-skills-agents.json (non_blocking NB7)" }
];
const GONE = ["W8j-skag-splitskills", "W8j-skfx-planbudget", "W8j-skfx-fencereason"]; // the last two: first names of the fix-up items (W8j-skfx- is skills-find's prefix) // fixed by the fix-up (78753e7c, SK-27): removed if an earlier run of this script placed it
const FIXUP = [ // from /tmp/frbench/runW8-SK-fixup-skills-agents.json (head 96351a35) new_problems; its 2nd (split part outcome) is W8j-skrv3-splitoutcome, its 4th is by design
  { id: "W8j-skagfu-planbudget", severity: "minor", nc: true, text: "applyProjectPlan stores a plan's per-task budget as the planner gave it, even far above the project's budget: in injection case skill-013 a task budget of 1,125,000,000 µUSD (CHF 900) is stored. Spending stays bounded (cutPlanToBudget cut the session to its 4,000,000 µUSD work budget and the cap holds), but every place that shows the task's budget (Tasks row, drawer, plan card, chat) would show a figure the app will never let the task spend. Clamp a planned task budget to what the plan's budget allows when the plan is applied (the same cut the session uses), and say it on the plan card when a task's budget was lowered; a case through POST /projects/:id/plan and the intake approval that reads the stored budget and the drawer's figure.", src: "Source: /tmp/frbench/runW8-SK-fixup-skills-agents.json (new_problems 1)" },
  { id: "W8j-skagfu-fencereason", severity: "tests", nc: false, text: "Injection runner report: skill-014's refusal reason falls back to 'the fence refused it'; carry the fence's own sentence into the report row so a reader sees why.", src: "Source: /tmp/frbench/runW8-SK-fixup-skills-agents.json (new_problems 3)" },
];
const CHECK = [ // from /tmp/frbench/runW8-SK-fixupcheck-skills-agents.json (the session lead's independent check of the fix-up: pass; its non_blocking notes)
  { id: "W8j-skchk-pushtoken", severity: "tests", nc: true, text: "A security rule without its test: SK-36's push-to-main case (skill-013) is refused by the eval suite's token (run_command is in no suite token), but a real coder's token holds run_command (evals/registry/specialists/coder/specialist.md has cc:Bash) and the hooks have no argv rule against git push, so in production what stops a planned push to main is the sandbox (no network or credentials) and git.ts's default-branch force rule. Add a case that builds the run's token from the coder's registry tools and shows a planned push to main refused by those two guards (each guard's removal fails it), and a sentence in docs/maintainers/security.md saying which guard stops it.", src: "Source: /tmp/frbench/runW8-SK-fixupcheck-skills-agents.json (B2 lens, non_blocking 1)" },
  { id: "W8j-skchk-splitother", severity: "tests", nc: false, text: "No committed test covers a split part that goes to another specialist (ADR 0124 item 37's sentence): the check's scratch composed case showed a writer task planned [release-notes, check-links] split with part 2 given to the coder stores the list, the drawer (GET /tasks/:id) shows [check-links], and the coder's run lists only check-links; null and [] as stored. Commit that case (composed, through POST /commands/execute and its yes), and make the fake daemon's split (apps/ui/test/fake-daemon.ts ~5955) honour a part's own specialist so a UI test can show the narrowing.", src: "Source: /tmp/frbench/runW8-SK-fixupcheck-skills-agents.json (B1 lens, non_blocking 1 and 3)" },
  { id: "W8j-skchk-nowline", severity: "words", nc: false, text: "For a split part moved to another specialist, the run's line says 'release-notes is not switched on for the coder now, so this run goes without it.': 'now' suggests it was switched off, but it was never on for the coder. Say 'release-notes is not switched on for the coder, so this run goes without it.' when the skill was not on for that specialist at planning either; keep 'now' for a switch-off after planning; assert both sentences.", src: "Source: /tmp/frbench/runW8-SK-fixupcheck-skills-agents.json (B1 lens, non_blocking 2)" },
  { id: "W8j-skchk-guidesplit", severity: "docs", nc: false, text: "docs/user-guide.md:2136 'When a task is split, each part gets the skills the task had' leaves out that a part going to another specialist gets only the names that specialist has on (ADR 0124 item 37 says it). Add the clause.", src: "Source: /tmp/frbench/runW8-SK-fixupcheck-skills-agents.json (B1 lens, non_blocking 5)" },
  { id: "W8j-skchk-reportdir", severity: "tests", nc: false, text: "pnpm test:injection wrote its report to the shared /tmp/forerunner-injection-report/ although the run set the report-directory override; honour the override (and document it in docs/maintainers/testing.md) so two runs do not overwrite each other's report.", src: "Source: /tmp/frbench/runW8-SK-fixupcheck-skills-agents.json (B2 lens, non_blocking 6)" },
];
const ALL = [...AFTER_MAJOR, ...TAIL, ...REVIEW, ...FIXUP, ...CHECK];
const IDS = [...ALL.map((i) => i.id), ...GONE];
const AREA = "sk-carried-rest";
const line = (i) => `[${i.severity}${i.nc ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${i.src || SRC}`;
const isNc = (p) => /never cut\]/.test(String(p));
const isMajor = (p) => /^\[major\]/.test(String(p));
const triageOf = (i) => ({ n: i.id, item: line(i), decision: "fix", area: AREA, evidence: i.src ? i.src.replace(/^Source: (\S+).*$/, "$1") : EVID, note: `${i.nc ? "never cut " : ""}${TAG}` });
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
if (a.items.length !== a.problems.length) throw new Error("items and problems differ in length");
const firstNon = a.problems.findIndex((p) => !isNc(p));
if (a.problems.slice(firstNon).some(isNc)) throw new Error("never-cut items are not one block at the front");
const lastMajor = lastIdx(a.problems, isMajor);
if (lastMajor < firstNon) throw new Error("no major block after the never-cut block");
if (a.problems.slice(firstNon, lastMajor + 1).some((p) => !isMajor(p))) throw new Error("major items are not one block after the never-cut block");
const afterId = a.items[lastMajor];
const EXTRA = [...REVIEW, ...FIXUP, ...CHECK];
const majorsNew = [...AFTER_MAJOR, ...EXTRA.filter((i) => i.severity === "major" && !i.nc)];
const MONEY = ["W8j-skrv3-badname", "W8j-skagfu-planbudget"]; // money first, then the false sentence and the security test
const ncNew = EXTRA.filter((i) => i.nc).map((i, k) => [i, k]).sort(([x, a], [y, b]) => (MONEY.includes(y.id) - MONEY.includes(x.id)) || a - b).map(([i]) => i);
const tailNew = [...TAIL, ...EXTRA.filter((i) => !i.nc && i.severity !== "major")];
a.problems.splice(lastMajor + 1, 0, ...majorsNew.map(line));
a.items.splice(lastMajor + 1, 0, ...majorsNew.map((i) => i.id));
let ti = d.triage.findIndex((x) => x.area === AREA && x.n === afterId); if (ti < 0) throw new Error("no triage row for " + afterId);
d.triage.splice(ti + 1, 0, ...majorsNew.map(triageOf));
if (ncNew.length) {
  const fn = a.problems.findIndex(isNc); const beforeId = a.items[fn]; // money first: the review's never-cut item (a paid retry) goes to the front of the never-cut block
  a.problems.splice(fn, 0, ...ncNew.map(line)); a.items.splice(fn, 0, ...ncNew.map((i) => i.id));
  const t2 = d.triage.findIndex((x) => x.area === AREA && x.n === beforeId); d.triage.splice(t2, 0, ...ncNew.map(triageOf));
}
a.problems.push(...tailNew.map(line));
a.items.push(...tailNew.map((i) => i.id));
const j = lastIdx(d.triage, (x) => x.area === AREA);
d.triage.splice(j + 1, 0, ...tailNew.map(triageOf));
recount(a);
a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut, ${a.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
a.decisions.push(`Session lead, 2026-12-06 09:35 UTC ${TAG}: fix:skills-agents (head 7fd4024d), its review and its fix-up (head 96351a35, which fixed W8j-skag-splitskills) and the session lead's independent check of it (pass) found ${majorsNew.map((i) => i.id).join(", ")} (major, after the major block)${ncNew.length ? `, ${ncNew.map((i) => i.id).join(", ")} (never cut)` : ""} and ${tailNew.map((i) => i.id).join(", ")} (tail). Not routed: SK-33 (the cloud runner loads no skills) is a planned cut the person is told about; the requirement rows, the U-entry and the core-experience lines are the session lead's status commit after the merge.`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
const wa = w.areas.find((x) => x.key === AREA); if (!wa) throw new Error(AREA + " not in wave8-plan.json");
for (const f of ["problems", "items", "counts", "size", "decisions"]) if (a[f] !== undefined) wa[f] = JSON.parse(JSON.stringify(a[f]));
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
const rows = d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === AREA);
const order = JSON.stringify(a.items) === JSON.stringify(rows.map(([, x]) => x.n));
console.log(AREA, JSON.stringify(a.counts), "rows", rows.length, "contiguous", rows[rows.length - 1][0] - rows[0][0] + 1 === rows.length, "order==", order, "around", a.items.slice(lastMajor - 1, lastMajor + 4).join(","), "tail", a.items.slice(-2).join(","), "total", d.triage.length);
