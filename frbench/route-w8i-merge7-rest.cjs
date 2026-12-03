// (w8i merge-7 rest) merge-7 (eabe4b6b) problems_left: the project budget moving with the rate is already W8j-chf-project
// (evidence added as a decision note); the stale session_cap usdMicro in GET /settings (seen at merge-4 and merge-7) was never
// routed: it goes to w8j-chf-budgets, never cut (money a client can read). One note to the final check. Idempotent.
const fs = require("fs");
const TAG = "(w8i merge-7 rest)";
const SRC = "Source: runW8-W8i-merge-7.json (eabe4b6b) problems_left and old_store; runW8-W8i-merge-4.json old_store_caps.";
const ITEM = { id: "W8i-m7-sessioncapusd", severity: "major", never_cut: true, text: "Money a client can read (never cut): GET /settings project.session_cap returns the usdMicro stored when the budget was set (10000000 for CHF 8 set at 0.80) at every later rate, while its chfMicro and the CHF on the page are right and the start check's sessionBudget USD follows the rate (6.40 at 1.25, 11.428571 at 0.70). Build the row's USD from the CHF at the day's rate (the same helper the start check uses), so every reader of GET /settings (Settings, the phone, approvals-web) gets one figure; a case at three rates on an old store." };
const NOTE = `Session lead, 2026-12-03 21:35 UTC ${TAG}: merge-7's old-store walk confirmed W8j-chf-project on the bench: a project budget set as CHF 3.00 at 0.80 reads 'Project budget CHF 4.69' at 1.25 and 'CHF 2.63' at 0.70 (Settings > Advanced; GET /settings project.budget chfMicro 4687500 and 2625000). Stored only as budget_usd_micro (packages/commands/src/commands/budget.ts:428), shown at the day's rate (packages/runtime/src/daemon/settings-view.ts:241). Screenshots /tmp/frbench/m44-oldstore/steps/.`;
const FINAL = { id: "W8i-m7-notes", run: "F-W8-1", never_cut: false, text: "merge-7 notes: an answered change card saved before eabe4b6b has no change_card.applied, so its Answered line reads 'You answered \"Yes\".' rather than the change it made (never 'Undo.'): acceptable for old cards; check in F that every card answered after the upgrade says its change. Check CI and the Desktop app on eabe4b6b on Windows. " + TAG };
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const a = d.areas.find((x) => x.key === "w8j-chf-budgets"); if (!a) throw new Error("no w8j-chf-budgets in " + P);
  a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = a.items.filter((x) => x !== ITEM.id);
  const k = a.problems.filter((p) => /never cut\]/.test(String(p))).length;
  const kItems = a.items.filter((x) => a.problems.some((p) => /never cut\]/.test(String(p)) && String(p).includes(`] ${x}:`))).length;
  a.problems.splice(k, 0, line(ITEM)); a.items.splice(kItems, 0, ITEM.id);
  a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length };
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG)); a.decisions.push(NOTE);
  if (Array.isArray(d.triage)) { d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG)); d.triage.push({ n: ITEM.id, item: `${ITEM.id}: ${ITEM.text}`, decision: "fix", area: "w8j-chf-budgets", evidence: SRC, note: `${TAG} never cut` }); }
  if (d.final_check_additions) {
    if (!Array.isArray(d.final_check_additions.w8i_leftovers)) d.final_check_additions.w8i_leftovers = [];
    d.final_check_additions.w8i_leftovers = d.final_check_additions.w8i_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8i_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2)); console.log(P, JSON.stringify(a.counts));
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG)); keep.push({ ...ITEM, area: "w8j-chf-budgets", note: TAG });
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2)); console.log("never-cut list", keep.length);
