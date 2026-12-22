// R1 line 3: on the second plan, 'Change the plan' with the line's words; read the read-back (the
// card's Done line), wait for the new plan card and read it as in line 2.
"use strict";
const fs = require("node:fs");
const R = require("./r1-common.cjs");
const P = require("./r1-plancard.cjs");
const CHANGE = "Put the hosting research first, give it a budget of CHF 1.00, and add a test that books.csv has at least 12 books.";
R.run("r1-3", async () => {
  const st = R.readState();
  const id = st.project_id;
  const req2 = st.plan_requests.plan2;
  R.precheck(0.2);
  const { page, close } = await R.open();
  const { card } = await P.openPlanFromBanner(page, id, "l3-01");
  const ch = card.locator('[data-testid="option"]').filter({ hasText: /^\s*Change the plan\s*$/ });
  await ch.click();
  const box = card.locator('[data-testid="choice-pending"]');
  await box.waitFor({ timeout: 10000 });
  R.log(`CHANGE BOX: ${R.clean(await box.innerText())}`);
  await box.locator('[data-testid="choice-text"]').fill(CHANGE);
  await card.scrollIntoViewIfNeeded();
  await R.both(page, "l3-02-change-typed");
  const t0 = Date.now();
  await box.locator('[data-testid="choice-send"]').click();
  R.log(`sent Change the plan: "${CHANGE}"`);
  // The read-back: the card's Done line in the Inbox.
  await R.waitFor(page, async () => (await page.locator(`[data-testid="request"][data-request-id="${req2}"] [data-testid="option"]`).count()) === 0, 30000);
  await R.sleep(1500);
  const main = await R.mainText(page, 2500);
  R.log(`INBOX after Change the plan (${((Date.now() - t0) / 1000).toFixed(1)} s): ${main}`);
  const doneLines = (await page.locator('[data-testid="done-line"], [data-testid="answered-line"]').allInnerTexts().catch(() => [])).map(R.clean);
  R.log(`DONE/ANSWERED LINES: ${JSON.stringify(doneLines)}`);
  await R.both(page, "l3-03-readback");
  const me = (await R.get("/me")).json;
  const inbox = (await R.get(`/inbox?humanId=${encodeURIComponent(me.id)}`)).json;
  R.saveJson("l3-inbox-after-change", inbox);
  const answered = (inbox?.requests ?? []).find((r) => r.id === req2);
  R.log(`ANSWERED plan 2: outcome "${answered?.outcome}" answer ${JSON.stringify(answered?.answer)}`);
  // The new plan.
  let s = null;
  for (;;) {
    s = (await R.get(`/projects/${encodeURIComponent(id)}/intake`)).json;
    if (s?.state && s.state !== "drafting" && s.requestId && s.requestId !== req2) break;
    if (Date.now() - t0 > 300000) break;
    await R.sleep(1000);
  }
  const tPlan = Date.now();
  R.log(`INTAKE after ${((tPlan - t0) / 1000).toFixed(1)} s: ${R.clean(JSON.stringify(s)).slice(0, 400)}`);
  R.saveJson("l3-intake-plan3", s);
  if (s?.state !== "pending") throw new Error(`the new plan is not pending: ${s?.state}`);
  const { card: card3, reqId } = await P.openPlanFromBanner(page, id, "l3-04");
  const seen = await P.readPlanCard(page, card3, "l3-05");
  const { req } = await P.proposalOf(reqId);
  R.saveJson("plan-3-card", seen);
  R.saveJson("plan-3-request", req);
  fs.writeFileSync("/tmp/frbench/step4/logs/r1/plan-3-card.txt", `${seen.text}\n`);
  const plan = req?.changeCard?.proposal?.plan ?? {};
  const tasks = [...(plan.tasks ?? []), ...((plan.milestones ?? []).flatMap((m) => m.tasks ?? []))];
  for (const t of tasks) R.log(`PROPOSAL task ${t.key}: "${t.title}" ${t.specialist} dependsOn ${JSON.stringify(t.dependsOn)} budgetUsdMicro ${t.budgetUsdMicro} criteria ${JSON.stringify(t.acceptanceCriteria)}`);
  R.log(`firstSession: ${JSON.stringify(req?.changeCard?.proposal?.firstSession)}`);
  R.log(`plan_figures: ${JSON.stringify(req?.changeCard?.plan_figures ?? null)}`);
  const fz = P.freezeCount(req);
  R.log(`FREEZE criteria: ${fz.hits.length}: ${JSON.stringify(fz.hits)}`);
  R.saveJson("plan-3-freeze", fz);
  R.writeState({ lines_done: ["1", "2", "2a", "3"], next_line: "4", plan_requests: { ...st.plan_requests, plan3: reqId }, plan3_draft_seconds: (tPlan - t0) / 1000 });
  await close();
});
