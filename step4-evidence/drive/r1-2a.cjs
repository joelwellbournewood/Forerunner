// R1 line 2a: plan card 'Reject' (the plan names a reason box: look for one and type the reason if
// it is there), then the project page 'Draft a new plan'; the new plan card is read as in line 2.
// GitHub: the docs pull request that Reject opens is read with REST (session gh, read only) by the
// shell around this driver.
"use strict";
const fs = require("node:fs");
const R = require("./r1-common.cjs");
const P = require("./r1-plancard.cjs");
const REASON = "Please make the tasks smaller: one page per task.";
R.run("r1-2a", async () => {
  const st = R.readState();
  const id = st.project_id;
  const req1 = st.plan_requests.plan1;
  const { page, close } = await R.open();
  await R.goto(page, `/inbox#card-${encodeURIComponent(req1)}`);
  const card = page.locator(`[data-testid="request"][data-request-id="${req1}"]`);
  await card.waitFor({ timeout: 30000 });
  await R.sleep(1000);
  const rej = card.locator('[data-testid="option"]').filter({ hasText: /^\s*Reject\s*$/ });
  if ((await rej.count()) !== 1) throw new Error(`Reject buttons: ${await rej.count()}`);
  const rejLine = R.clean(await rej.locator("xpath=..").innerText());
  R.log(`REJECT as shown before the press: "${rejLine}"`);
  // A reason box: any text field on the card before the press.
  const fieldsBefore = await card.locator("textarea:visible, input[type=text]:visible, input:not([type]):visible").count();
  R.log(`text fields on the card before Reject: ${fieldsBefore}`);
  await card.scrollIntoViewIfNeeded();
  await R.both(page, "l2a-01-before-reject");
  await rej.click();
  R.log("pressed Reject");
  await R.sleep(600);
  const box = card.locator('[data-testid="choice-pending"]');
  let reasonTyped = false;
  if (await box.count()) {
    R.log(`AFTER Reject a box: ${R.clean(await box.innerText())}`);
    await R.both(page, "l2a-02-reject-box");
    const ta = box.locator('[data-testid="choice-text"]');
    if (await ta.count()) {
      await ta.fill(REASON);
      reasonTyped = true;
      await box.locator('[data-testid="choice-send"]').click();
    } else if (await box.locator('[data-testid="choice-confirm-yes"]').count()) {
      await box.locator('[data-testid="choice-confirm-yes"]').click();
    }
  } else R.log("no reason box and no confirm after Reject: the answer went at once");
  await R.waitFor(page, async () => (await page.locator(`[data-testid="request"][data-request-id="${req1}"] [data-testid="option"]`).count()) === 0, 30000);
  await R.sleep(1500);
  R.log(`INBOX after Reject: ${await R.mainText(page, 1500)}`);
  await R.both(page, "l2a-03-after-reject-inbox");
  // The project page.
  await R.goto(page, `/projects/${encodeURIComponent(id)}`);
  const banner = page.locator('[data-testid="intake-banner"]').first();
  await R.waitFor(page, async () => (await banner.getAttribute("data-state").catch(() => null)) === "rejected", 30000);
  const rejectedText = R.clean(await banner.innerText().catch(() => ""));
  R.log(`PROJECT BANNER after Reject: state ${await banner.getAttribute("data-state").catch(() => null)}: "${rejectedText}"`);
  R.log(`PROJECT PAGE: ${await R.mainText(page, 1200)}`);
  await R.both(page, "l2a-04-project-rejected");
  R.saveJson("l2a-intake-after-reject", (await R.get(`/projects/${encodeURIComponent(id)}/intake`)).json);
  R.saveJson("l2a-pull-requests-after-reject", (await R.get(`/projects/${encodeURIComponent(id)}/pull-requests`)).json);
  fs.writeFileSync("/tmp/frbench/step4/logs/r1/l2a-reject.json", JSON.stringify({ rejLine, fieldsBefore, reasonTyped, rejectedText, at: new Date().toISOString() }, null, 1));
  // Draft a new plan.
  R.precheck(0.15);
  const retry = page.locator('[data-testid="intake-retry"]:visible').first();
  await retry.waitFor({ timeout: 15000 });
  R.log(`pressing "${R.clean(await retry.innerText())}"`);
  const t0 = Date.now();
  await retry.click();
  await R.waitFor(page, async () => (await banner.getAttribute("data-state").catch(() => null)) === "drafting", 15000);
  R.log(`BANNER after Draft a new plan (${((Date.now() - t0) / 1000).toFixed(1)} s): ${R.clean(await banner.innerText().catch(() => ""))}`);
  await R.both(page, "l2a-05-drafting");
  let s = null;
  for (;;) {
    s = (await R.get(`/projects/${encodeURIComponent(id)}/intake`)).json;
    if (s?.state && s.state !== "drafting" && s.requestId && s.requestId !== req1) break;
    if (Date.now() - t0 > 300000) break;
    await R.sleep(1000);
  }
  const tPlan = Date.now();
  R.log(`INTAKE after ${((tPlan - t0) / 1000).toFixed(1)} s: ${R.clean(JSON.stringify(s)).slice(0, 500)}`);
  R.saveJson("l2a-intake-plan2", s);
  if (s?.state !== "pending") throw new Error(`the new plan is not pending: ${s?.state}`);
  const { card: card2, reqId } = await P.openPlanFromBanner(page, id, "l2a-06");
  const seen = await P.readPlanCard(page, card2, "l2a-07");
  const { req } = await P.proposalOf(reqId);
  R.saveJson("plan-2-card", seen);
  R.saveJson("plan-2-request", req);
  fs.writeFileSync("/tmp/frbench/step4/logs/r1/plan-2-card.txt", `${seen.text}\n`);
  const plan = req?.changeCard?.proposal?.plan ?? {};
  const tasks = [...(plan.tasks ?? []), ...((plan.milestones ?? []).flatMap((m) => m.tasks ?? []))];
  for (const t of tasks) R.log(`PROPOSAL task ${t.key}: "${t.title}" ${t.specialist} dependsOn ${JSON.stringify(t.dependsOn)} criteria ${JSON.stringify(t.acceptanceCriteria)}`);
  const fz = P.freezeCount(req);
  R.log(`FREEZE criteria: ${fz.hits.length}: ${JSON.stringify(fz.hits)}`);
  R.saveJson("plan-2-freeze", fz);
  R.writeState({ lines_done: ["1", "2", "2a"], next_line: "3", plan_requests: { ...st.plan_requests, plan2: reqId }, plan2_draft_seconds: (tPlan - t0) / 1000 });
  await close();
});
