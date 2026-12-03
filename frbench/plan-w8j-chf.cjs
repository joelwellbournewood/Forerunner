// Session lead, 2026-12-03 10:55 UTC: area 4 (w8i-fake-drift) made the monthly cap CHF-anchored (ADR 0008 point 2) and
// listed the other CHF budgets it could not change in place. Decision: every budget the person sets in CHF is anchored
// in CHF the same way. (1) The default session cap's USD constant goes FIRST into area 5 w8i-redo-words (small, money,
// shows CHF 5.00 but runs at USD 6.25). (2) The rest becomes a new sub-run W8j (wave 43) with one area w8j-chf-budgets,
// after W8i. Tag "(W8j chf)". Idempotent.
const fs = require("fs");
const TAG = "(W8j chf)";
const SRC = "Sources: runW8-W8i-fix-w8i-fake-drift.json (a992fa6) not_done and new_problems; ADR 0008 point 2; the 08:15 decision (W8i-chf-anchor).";
const DEF = { id: "W8i-chf-sessiondefault", severity: "major", never_cut: true, text: "A session budget shown in CHF and run in USD (never cut, money; area 4's new problem): the runtime's default session cap is a USD constant (DEFAULT_SESSION_CAP_USD_MICRO, 8 runtime places, and the cloud runner's session cap) while commands' sessionBudgetOf builds the default CHF 5.00 at the rate: at 1.25 Settings and budget.set read CHF 5.00 but a session with no project budget runs with USD 6.25 (CHF 7.81); at today's real rate (about 0.88) it is about CHF 5.50. Make the default session cap CHF 5.00 built at the day's rate in every place (one helper), so the CHF the person reads is the CHF a session may spend; cases at 0.70, 0.80 and 1.25 (a session with no project budget stops at CHF 5.00, and Settings says CHF 5.00)." };
const AREA = {
  key: "w8j-chf-budgets",
  title: "Every budget the person sets in CHF is kept in CHF: the project budget, task budgets, the credential monthly caps and the wrap-up line, each with its USD built from the CHF at the day's rate (ADR 0008).",
  items: ["W8j-chf-project", "W8j-chf-task", "W8j-chf-credcap", "W8j-chf-wrapup", "W8j-chf-tests"],
  problems: [
    `[major, never cut] W8j-chf-project: The project budget is kept in USD (project.budget_usd_micro, with settings.budget_chf_micro beside it), so with the day's live rate the CHF the person set moves and a session can spend more CHF than the project budget they set. SESSION LEAD DECISION 2026-12-03 10:55 UTC: ADR 0008 point 2 (caps and budgets are configured in CHF and their USD is built at the day's rate) holds for every budget the person sets. Store shape: the CHF figure the person set is the stored value (a CHF column, or the CHF already kept beside it made the source of truth); a migration (the next free number, 0012 at b23f0e1) fills it for existing rows from the CHF pair already stored where there is one, else from the USD at the rate stored with the row, else at 0.80 (the rate those rows were written at); every reader (settings-view, request-words, views, compose, join-preview, estimates/model, start-check, budget-card, checklist, executor, runner, commands readback-check, task.ts, project-join, budget.ts) reads the USD from one helper that builds it from the CHF at the day's rate. Cases: a project budget set at CHF 20.00, the rate at 0.70, 0.80 and 1.25: every screen says CHF 20.00 and a session stops at CHF 20.00 of spend; an old store upgrades and shows what it showed. ${TAG} ${SRC}`,
    `[major, never cut] W8j-chf-task: Task budgets are kept in USD (task.budget_usd_micro across the planner, runner and Tasks tab) the same way: anchor them in CHF with the same helper and migration rule; a typed CHF task budget is the CHF the task may spend whatever the rate; the planner's figures and the Tasks tab read the same helper; cases at three rates and after an upgrade. ${TAG} ${SRC}`,
    `[major, never cut] W8j-chf-credcap: Credential monthly caps (and any other CHF figure the person sets on Settings, Accounts and keys) are kept in USD: anchor them in CHF the same way; cases at three rates. ${TAG} ${SRC}`,
    `[major, never cut] W8j-chf-wrapup: The wrap-up line and any other CHF amount the app derives from a person's budget: where it is an amount (not a share), build it from the CHF at the day's rate; where it is a share of a budget (the plan share), confirm it follows the budget's CHF and say so in the ADR. ${TAG} ${SRC}`,
    `[tests, never cut] W8j-chf-tests: Tests that set a budget by its USD amount alone are moved to set it the way the person does (CHF through the commands), keeping their intent (nothing passes a budget): never weakened; the fake daemon in step; an ADR 0008 amendment (dated) records the rule for every budget and the migration; the user guide says 'Every budget you set is the CHF amount you set; what it allows in US dollars follows the day's exchange rate.' ${TAG} ${SRC}`,
  ],
  decisions: [`Session lead, 2026-12-03 10:55 UTC ${TAG}: W8j is one area, money only, after W8i's merge; ADR 0008 point 2 for every budget the person sets; a migration with the next free number; one helper for the USD at the day's rate.`],
  u_entries: [], root_causes: ["Budgets were stored in USD at the rate of the day they were set, while ADR 0008 says they are configured in CHF; the rate is the live daily ECB rate, so the CHF the person set moved."],
  fix_scope: "Wave 8 area w8j-chf-budgets, sub-run W8j (wave 43): ADR 0008's CHF anchoring for every budget the person sets. Items in this order: W8j-chf-project, W8j-chf-task, W8j-chf-credcap, W8j-chf-wrapup, W8j-chf-tests.",
  files: ["packages/billing (money, rates), packages/state (migrations: the next free number; repos for project, task, credential), packages/commands/src/commands/budget.ts and task.ts, packages/runtime (compose, start-check, budget-card, checklist, executor, runner, estimates/model, settings-view, request-words, views, join-preview, project-join), apps/ui (Settings, Tasks, Start dialog), apps/ui/test/fake-daemon.ts, docs/decisions/0008-money.md, docs/user-guide.md, docs/maintainers (the modules touched)"],
  acceptance: ["Every budget the person sets reads the same CHF on every screen at any day's rate, and no session, task or project spends more CHF than its budget; an old store upgrades with every figure it showed; the start-gate and budget tests keep their intent through the person's boundary."],
  depends_on: ["W8i merged"], handoff_items: [], owner_questions: [],
  size: "One area, five items, all never cut. Cut line: none (money).",
  sub_run: "W8j", wave: 43,
};
AREA.counts = { items: AREA.items.length, never_cut: AREA.problems.filter((p) => /never cut\]/.test(p)).length };
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  d.areas = d.areas.filter((a) => a.key !== AREA.key); d.areas.push(JSON.parse(JSON.stringify(AREA)));
  const w = d.areas.find((a) => a.key === "w8i-redo-words"); if (!w) throw new Error(P);
  w.problems = w.problems.filter((p) => !String(p).includes(TAG)); w.items = w.items.filter((x) => x !== DEF.id);
  w.problems.splice(0, 0, line(DEF)); w.items.splice(0, 0, DEF.id);
  w.counts = { items: w.items.length, never_cut: w.problems.filter((p) => /never cut\]/.test(String(p))).length };
  w.decisions = (w.decisions || []).filter((x) => !String(x).includes(TAG));
  w.decisions.push(`Session lead, 2026-12-03 10:55 UTC ${TAG}: W8i-chf-sessiondefault first (money). Items in this order: ${w.items.join(", ")}.`);
  if (Array.isArray(d.sub_runs)) {
    d.sub_runs = d.sub_runs.filter((s) => s.name !== "W8j");
    d.sub_runs.push({ name: "W8j", wave: 43, keys: ["w8j-chf-budgets"], depends_on_sub_runs: ["W8i"], note: `W8j (session lead, 2026-12-03 10:55 UTC ${TAG}): one money area after W8i's merge: ADR 0008's CHF anchoring for every budget the person sets (project, task, credential caps, wrap-up), with a migration (the next free number) and one helper for the USD at the day's rate. Same rules as W8i. Fix agents: run pnpm check with DOCS_CHECK_BASE=origin/claude/nifty-knuth-f9udt0 so the docs check runs in a worktree.` });
  }
  if (Array.isArray(d.triage)) { d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG)); d.triage.push({ n: DEF.id, item: `${DEF.id}: ${DEF.text}`, decision: "fix", area: "w8i-redo-words", evidence: SRC, note: `${TAG} never cut` }); for (const it of AREA.items) d.triage.push({ n: it, item: it, decision: "fix", area: AREA.key, evidence: SRC, note: `${TAG} never cut` }); }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, "redo-words", w.counts, "w8j area", AREA.counts, "sub_runs", (d.sub_runs || []).map((s) => s.name).slice(-3));
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8"));
const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push({ ...DEF, area: "w8i-redo-words", note: TAG }, ...AREA.items.map((id) => ({ id, never_cut: true, area: AREA.key, note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2));
const GF = "/tmp/frbench/phaseG-notes.json";
const g = JSON.parse(fs.readFileSync(GF, "utf8")); const garr = Array.isArray(g) ? g : (g.items || g.notes);
const gid = "W8j-chf-decision"; const gn = { id: gid, note: "Session lead decision, 2026-12-03 10:55 UTC (money): ADR 0008 point 2 holds for every budget the person sets: the stored value is the CHF the person set; one helper builds the USD at the day's (live ECB) rate; a migration fills the CHF for existing rows. The default session cap goes first (w8i-redo-words); the rest is sub-run W8j, area w8j-chf-budgets. UPDATE-LOG line for phase G. " + TAG };
const gi = garr.findIndex((x) => x.id === gid); if (gi >= 0) garr[gi] = gn; else garr.push(gn); fs.writeFileSync(GF, JSON.stringify(g, null, 2));
console.log("never-cut list", keep.length, "phaseG", garr.length);
