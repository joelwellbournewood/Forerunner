// Routes what W8j's w8j-chf-budgets (area 1) fix stage left (session lead, 2026-12-04 01:50 UTC): fix e545b9f4,
// not_done [] and new_problems (5). Never-cut items (money) first in their areas. Tag "(w8j-chf-budgets rest)".
// A REVIEW SECTION follows once the review is in. Idempotent: run it twice, the second run changes nothing.
const fs = require("fs");
const TAG = "(w8j-chf-budgets rest)";
const SRC = "Source: runW8-W8j-fix-w8j-chf-budgets.json (e545b9f4) new_problems and notes_for_other_areas.";
const NC = [
  { id: "W8j-chf-queuedstart", area: "w8j-start-truth", severity: "major", never_cut: true, text: "Money (never cut; ADR 0008 point 2): the Start dialog's session budget is still sent as USD worked out at the page's rate (budgetUsdMicro on POST /sessions), and a start the app keeps for later (a queued or kept start) keeps that USD, so a session queued at one rate and started after a rate change runs on a USD that is no longer the CHF the person typed. ADR 0008's w8j-chf-budgets amendment lists this under 'Limits that stay as they were'; that limit ends here. Fix: the Start dialog sends the CHF typed (budgetChfMicro, as New task and Edit already do since 6710d87a); POST /sessions and every kept or queued start keep the CHF and build the USD at the rate of the moment the session starts (one helper, packages/state/src/budget-chf.ts budgetAt/budgetWrite, or the billing default-cap helper); a start an earlier version kept with USD only reads at BUDGET_FILL_CHF_PER_USD as migration 0012 does. Failing-first cases: a start queued at 0.80 with CHF 8.00 typed and started at 1.25 and at 0.70 runs on CHF 8.00 (USD 6.40 / 11.43), real-daemon and fake daemon kept in step; amend ADR 0008 (remove the limit line) and the user guide if it says otherwise." },
  { id: "W8j-chf-jobdefaults", area: "w8j-carried-rest", severity: "major", never_cut: true, text: "Money (never cut; ADR 0008 point 2 and the W8i-chf-sessiondefault rule): the default run caps of the monthly calibration and the handover test are still USD constants (USD 10 and USD 5), so when the person has not set one its words move with the rate: at 1.25 Settings says 'Once a month the critic is graded ... up to about CHF 12' (12.50) and at 0.70 about CHF 7.00, beside a set value that stays (after-walk /tmp/frbench/fix-w8j-chf-budgets-shots/after/25-after-125-settings-money.txt). Make the defaults CHF constants (CHF 8.00 and CHF 4.00) with the USD built at the day's rate, as the session default CHF 5.00 is (defaultSessionCapUsdMicro); jobRunChf / jobBudgetUsdMicro in packages/runtime/src/jobs/calibration.ts read them; Settings, the job's run and the daemon's /settings say the same CHF at 0.70, 0.80 and 1.25 (failing-first, exact text); ADR 0008 and the user guide say the defaults are CHF." },
  { id: "W8j-chf-setupallowance", area: "w8j-carried-rest", severity: "major", never_cut: true, text: "Money (never cut; ADR 0008 point 2): a plan allowance or a key's monthly cap that comes from the setup question (or the CLI setup paths) is still kept as USD and said at the day's rate (ADR 0008 w8j amendment, 'Limits that stay as they were'), so the CHF the person reads moves with the rate until they save it again in Settings. Find every setup path that asks the person for an allowance or a cap (packages/runtime/src/setup, apps/cli setup, the onboarding screens): where the person types an amount, keep the CHF typed (planChfMicro / monthlyChfMicro, planChfMonthly in config.json) and build the USD at the day's rate; where the question asks in USD, ask in CHF (design: money is shown in CHF). FORERUNNER_PLAN_USD_MONTHLY stays an operator's explicit USD (say so in the ADR). Failing-first: an allowance typed at setup at 0.80 reads the same CHF at 1.25 and 0.70 in Settings and on the plan card; ADR 0008's limit lines updated." },
];
const MINOR = [
  { id: "W8j-chf-keycapscreen", area: "w8j-carried-rest", severity: "minor", text: "A key's monthly cap (limits.monthlyChfMicro) has no screen that writes it; the store and billing read it as CHF. If Settings' key rows already show the cap, add a set or change with read-back, Undo and a Changes entry, writing the CHF typed; if they do not show it, say in the report why none is needed now and leave the ADR line ('No screen writes a key's monthly cap yet') as it is." },
  { id: "W8j-chf-fakeoldstore", area: "w8j-carried-rest", severity: "tests", text: "The fake daemon (apps/ui/test/fake-daemon.ts) has no idea of an old store: it keeps what Settings sends (both fields), so UI tests cannot see the USD-only job caps or allowance an earlier version wrote. Add a seed for an earlier version's USD-only values that the fake reads at BUDGET_FILL_CHF_PER_USD as the real daemon does, with one UI case at 1.25 that reads the same CHF; only the real-daemon cases cover it now." },
  { id: "W8j-chf-handoverwords", area: "w8j-plain-words", severity: "words", text: "The handover test's Settings row (handoverWords) says no cap: 'Monthly handover test on, day 1 at 07:00 ...', while the calibration row says its cap; the CHF set shows only in Change. Make the row say its cap the same way the calibration row does (one sentence, exact-text case)." },
];
const SK = "Session lead, 2026-12-04 01:50 UTC " + TAG + ": migration 0012 is taken by w8j-chf-budgets (packages/state/src/migrations 0012-budget-chf: project.budget_chf_micro, task.budget_chf_micro). skills-agents takes the next free number on its base (0013 unless a later area took it); re-check packages/state/src/migrations at the area's base. ADR numbers are unchanged by W8j area 1 (it amended ADR 0008).";
const FINAL = { id: "W8j-chf-notes", run: "F-W8-1", never_cut: false, text: "w8j-chf-budgets notes: every stored budget goes through packages/state/src/budget-chf.ts (budgetAt, budgetWrite; UI code imports @forerunner/state/budget-chf); migration 0012 fills the CHF from the W8i settings pair, else the row's stored rate, else 0.80; openStore takes chfPerUsd. F re-checks one project budget and one task budget at two rates on the real model run. " + TAG };
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const ALL = [...NC, ...MINOR];
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const touched = [...new Set(ALL.map((i) => i.area))];
  for (const k of touched) {
    const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`);
    a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = a.items.filter((x) => !ALL.some((i) => i.id === x));
  }
  // Never-cut items go right after the area's existing never-cut items (before anything else).
  for (const i of NC) {
    const a = d.areas.find((x) => x.key === i.area);
    const isNc = (p) => /never cut\]/.test(String(p));
    let pi = 0; while (pi < a.problems.length && isNc(a.problems[pi])) pi++;
    a.problems.splice(pi, 0, line(i));
    const ncIds = a.items.filter((x) => a.problems.some((p) => isNc(p) && String(p).includes(`] ${x}:`)) && x !== i.id);
    let ii = 0; while (ii < a.items.length && ncIds.includes(a.items[ii])) ii++;
    a.items.splice(ii, 0, i.id);
  }
  // Minor items: before W8i-rv8-phoneclient / the last test items in carried-rest is not needed; append in order.
  for (const i of MINOR) { const a = d.areas.find((x) => x.key === i.area); a.problems.push(line(i)); a.items.push(i.id); }
  for (const k of touched) {
    const a = d.areas.find((x) => x.key === k);
    a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length };
    a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
    const mine = ALL.filter((i) => i.area === k).map((i) => i.id);
    a.decisions.push(`Session lead, 2026-12-04 01:50 UTC ${TAG}: from w8j-chf-budgets' fix report (new_problems): ${mine.join(", ")}. Never-cut money items come right after the area's earlier never-cut items.`);
    if (k === "w8j-carried-rest") a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut.`;
    if (k === "w8j-start-truth") a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut. Never-cut items first.`;
    if (k === "w8j-plain-words") a.size = `One area, ${a.items.length} items, none never cut (words). Last W8j area: as many as room allows, in the listed order; say which were reached.`;
  }
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...ALL.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: i.area, evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` })));
  }
  if (d.final_check_additions) {
    if (!Array.isArray(d.final_check_additions.w8j_leftovers)) d.final_check_additions.w8j_leftovers = [];
    d.final_check_additions.w8j_leftovers = d.final_check_additions.w8j_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8j_leftovers.push(FINAL);
  } else console.log(P, "no final_check_additions");
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  for (const k of touched) { const a = d.areas.find((x) => x.key === k); console.log(P.split("/").pop(), k, JSON.stringify(a.counts), a.items.slice(0, 6).join(",")); }
}
{
  const SF = "/tmp/frbench/skills-area-plan.json";
  const s = JSON.parse(fs.readFileSync(SF, "utf8"));
  const a = s.areas.find((x) => x.key === "skills-agents"); if (!a) throw new Error("skills-agents not in skills plan");
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG)); a.decisions.push(SK);
  fs.writeFileSync(SF, JSON.stringify(s, null, 2)); console.log("skills-agents decisions", a.decisions.length);
}
{
  const NCF = "/tmp/frbench/w8h-never-cut.json";
  const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
  const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG)); keep.push(...NC.map((i) => ({ ...i, note: TAG })));
  fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2)); console.log("never-cut list", keep.length);
}

// ===== REVIEW SECTION (session lead, 2026-12-04 02:35 UTC): review:w8j-chf-budgets passed with nothing blocking
// (runW8-W8j-review-w8j-chf-budgets.json). Items 2, 3 and 6 of its non_blocking are W8j-chf-jobdefaults,
// W8j-chf-handoverwords and W8j-chf-keycapscreen above. New: a session's own cap kept as USD (money, never cut, with
// W8j-chf-queuedstart), the missing Postgres data case for migration 0012 (a missing test of money, never cut), and the
// guide sentence on spent figures at the day's rate (words). Tag "(w8j-chf-budgets review rest)". Idempotent.
{
  const RTAG = "(w8j-chf-budgets review rest)";
  const RSRC = "Source: runW8-W8j-review-w8j-chf-budgets.json (review of e545b9f4, verdict pass) non_blocking.";
  const RNC = [
    { id: "W8j-rvchf-sessioncap", area: "w8j-start-truth", after: "W8j-chf-queuedstart", severity: "major", never_cut: true, text: "Money (never cut; ADR 0008 point 2), with W8j-chf-queuedstart: a session's own cap (sessions.budget_cap_usd_micro) is kept as USD, and the review saw a started or kept session's cap re-read at a new rate after a daemon restart. Write the failing-first case first (start a session with CHF 8.00 typed at 0.80, restart the daemon at 1.25 and at 0.70 while it runs or waits, read the session's cap in the session page, the run bar and the start check, and where it stops): the cap must stay the CHF typed at every rate, its USD built at the day's rate (keep the CHF beside the USD on the session row, or the one helper in packages/state/src/budget-chf.ts). If the case already passes on the area's base, say so with the case and keep it as a guard." },
    { id: "W8j-rvchf-pgfill", area: "w8j-carried-rest", after: "W8j-chf-setupallowance", severity: "tests", never_cut: true, text: "A missing test of money (never cut): migration 0012's Postgres SQL has no data case; the integration tests only run it on a v1 store with no budgets (the review checked the fill by hand on Postgres 16). Add a Postgres row case in packages/state/test/migrations.integration.test.ts: a store at v11 with a project budget and a task budget (USD only, with and without the W8i settings pair and the row's stored rate) migrates to the same CHF as the SQLite case (from the pair, else the row's rate, else 0.80)." },
  ];
  const RMINOR = [
    { id: "W8j-rvchf-spentrate", area: "w8j-plain-words", severity: "words", text: "Spent amounts are USD shown at the day's rate, so a paused task reads 'CHF 0.11 of CHF 0.12' at 1.25 and 'CHF 0.06 of CHF 0.12' at 0.70: the spent figure moves while the budget holds (review walk). This follows ADR 0008; make sure the user guide's money section says it in one plain sentence (what you spent is charged in US dollars and shown in CHF at today's rate, so it can change a little from day to day; your budgets stay as you set them), and that no screen says the opposite." },
  ];
  const RFINAL = { id: "W8j-rvchf-notes", run: "F-W8-1", never_cut: false, text: "w8j-chf-budgets review notes: validation.md rule 3 (fake daemon in the same commit) was met across the branch, not per commit (3448ca41 changed the routes; the fake came in 6710d87a). The review confirmed the unset job defaults move with the rate (an unset handover row's stored budget_chf reads 6.25 at 1.25, 3.5 at 0.70, 4 at 0.80): W8j-chf-jobdefaults covers the stored value too. The bench's --subscription stand-in cannot run work (documented in scripts/bench/README.md); spend checks need a bench without it. " + RTAG };
  const rline = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${RTAG} ${RSRC}`;
  const ALLR = [...RNC, ...RMINOR];
  for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
    const d = JSON.parse(fs.readFileSync(P, "utf8"));
    const touched = [...new Set(ALLR.map((i) => i.area))];
    for (const k of touched) { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); a.problems = a.problems.filter((p) => !String(p).includes(RTAG)); a.items = a.items.filter((x) => !ALLR.some((i) => i.id === x)); }
    for (const i of RNC) {
      const a = d.areas.find((x) => x.key === i.area);
      const pi = a.problems.findIndex((p) => String(p).includes(`] ${i.after}:`)); const ii = a.items.indexOf(i.after);
      if (pi < 0 || ii < 0) throw new Error(`${i.after} not in ${i.area} (${P})`);
      a.problems.splice(pi + 1, 0, rline(i)); a.items.splice(ii + 1, 0, i.id);
    }
    for (const i of RMINOR) { const a = d.areas.find((x) => x.key === i.area); a.problems.push(rline(i)); a.items.push(i.id); }
    for (const k of touched) {
      const a = d.areas.find((x) => x.key === k);
      a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length };
      a.decisions = (a.decisions || []).filter((x) => !String(x).includes(RTAG));
      const mine = ALLR.filter((i) => i.area === k).map((i) => i.id);
      a.decisions.push(`Session lead, 2026-12-04 02:35 UTC ${RTAG}: from the w8j-chf-budgets review's non-blocking items: ${mine.join(", ")}.${k === "w8j-carried-rest" ? " The review also saw an unset handover row's stored budget_chf move with the rate (6.25 at 1.25, 3.5 at 0.70): W8j-chf-jobdefaults covers it." : ""}`);
      if (k === "w8j-carried-rest") a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut.`;
      if (k === "w8j-start-truth") a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut. Never-cut items first.`;
      if (k === "w8j-plain-words") a.size = `One area, ${a.items.length} items, none never cut (words). Last W8j area: as many as room allows, in the listed order; say which were reached.`;
    }
    if (Array.isArray(d.triage)) {
      d.triage = d.triage.filter((t) => !String(t.note || "").includes(RTAG));
      d.triage.push(...ALLR.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: i.area, evidence: RSRC, note: `${RTAG}${i.never_cut ? " never cut" : ""}` })));
    }
    if (d.final_check_additions) {
      if (!Array.isArray(d.final_check_additions.w8j_leftovers)) d.final_check_additions.w8j_leftovers = [];
      d.final_check_additions.w8j_leftovers = d.final_check_additions.w8j_leftovers.filter((x) => x.id !== RFINAL.id);
      d.final_check_additions.w8j_leftovers.push(RFINAL);
    }
    fs.writeFileSync(P, JSON.stringify(d, null, 2));
    for (const k of touched) { const a = d.areas.find((x) => x.key === k); console.log(P.split("/").pop(), k, JSON.stringify(a.counts), a.items.slice(0, 7).join(",")); }
  }
  const NCF = "/tmp/frbench/w8h-never-cut.json";
  const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
  const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(RTAG)); keep.push(...RNC.map((i) => ({ ...i, note: RTAG })));
  fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2)); console.log("never-cut list", keep.length);
}
