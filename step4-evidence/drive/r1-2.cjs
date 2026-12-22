// R1 line 2: project banner 'Open the plan' -> the plan card; read it, no typing. No model call.
"use strict";
const fs = require("node:fs");
const R = require("./r1-common.cjs");
const P = require("./r1-plancard.cjs");
R.run("r1-2", async () => {
  const id = R.readState().project_id;
  const l0 = R.ledgerShow();
  const { page, close } = await R.open();
  const { card, reqId } = await P.openPlanFromBanner(page, id, "l2");
  const seen = await P.readPlanCard(page, card, "l2");
  const { req } = await P.proposalOf(reqId);
  R.saveJson("plan-1-card", seen);
  R.saveJson("plan-1-request", req);
  fs.writeFileSync("/tmp/frbench/step4/logs/r1/plan-1-card.txt", `${seen.text}\n`);
  const plan = req?.changeCard?.proposal?.plan ?? {};
  const tasks = [...(plan.tasks ?? []), ...((plan.milestones ?? []).flatMap((m) => m.tasks ?? []))];
  for (const t of tasks) R.log(`PROPOSAL task ${t.key}: "${t.title}" ${t.specialist} dependsOn ${JSON.stringify(t.dependsOn)} budget ${t.budgetUsdMicro} skills ${JSON.stringify(t.skills ?? null)} criteria ${JSON.stringify(t.acceptanceCriteria)}`);
  const fz = P.freezeCount(req);
  R.log(`FREEZE criteria: ${fz.hits.length} of ${fz.tasks} tasks' criteria: ${JSON.stringify(fz.hits)}`);
  R.log(`skills_shown on the card: ${JSON.stringify(req?.changeCard?.skills_shown ?? null)}; brief_chars ${req?.changeCard?.brief_chars} truncated ${req?.changeCard?.brief_truncated}`);
  R.saveJson("plan-1-freeze", fz);
  const l1 = R.ledgerShow();
  if (l1.rows !== l0.rows) R.log(`NOTE: ledger rows moved ${l0.rows} -> ${l1.rows} during line 2 (no call expected)`);
  R.writeState({ lines_done: ["1", "2"], next_line: "2a", plan_requests: { plan1: reqId } });
  await close();
});
