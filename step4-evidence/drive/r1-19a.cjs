// R1 line 19 (set-up part, free): Tasks -> the how.html task's drawer -> Edit -> review level
// "Full review and your sign-off" (tier 3) -> Save. Reads the row's review-level words before and
// after, the drawer, the select's choices, and GET /tasks/<id> riskTier.
"use strict";
const R = require("./r1-common.cjs");
const TASK = "01a29b72-2c5b-75e2-b30d-3bba8b7a2f4c";
R.run("r1-19a", async () => {
  const id = R.readState().project_id;
  const enc = encodeURIComponent(id);
  const t0 = await R.getSave("l19a-task-before", `/tasks/${TASK}`);
  R.log(`API before: status ${t0.json?.task?.status} riskTier ${t0.json?.task?.riskTier}`);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}/tasks`);
  const row = page.locator(`[data-testid="task-row"][data-task-id="${TASK}"]`);
  await row.waitFor({ timeout: 15000 });
  await R.sleep(1200);
  R.log(`ROW before: ${R.clean(await row.innerText())}`);
  await row.locator('[data-testid="task-title"]').click();
  const drawer = page.locator('[data-testid="task-drawer"]');
  await drawer.waitFor({ timeout: 15000 });
  await R.sleep(1500);
  R.log(`DRAWER actions: ${R.clean(await drawer.locator('[data-testid="drawer-actions"]').innerText().catch(() => "?"))}`);
  await R.both(page, "l19a-01-drawer");
  await drawer.locator('[data-testid="drawer-action-edit"]').click();
  const sel = drawer.locator('[data-testid="edit-risk-tier"]');
  await sel.waitFor({ timeout: 10000 });
  const opts = (await sel.locator("option").allInnerTexts()).map(R.clean);
  R.log(`EDIT review level choices: ${JSON.stringify(opts)}; selected ${await sel.inputValue()}`);
  await sel.selectOption("3");
  await R.sleep(500);
  R.log(`EDIT docker note: ${R.clean(await drawer.locator('[data-testid="edit-docker-note"]').innerText().catch(() => "(none)"))}`);
  R.log(`EDIT form: ${R.clean(await drawer.locator('[data-testid="edit-task-form"]').innerText()).slice(0, 1500)}`);
  await R.both(page, "l19a-02-edit-tier3");
  await drawer.locator('[data-testid="save-task"]').click();
  await R.sleep(2500);
  R.log(`DRAWER after save: ${R.clean(await drawer.innerText().catch(() => "(closed)")).slice(0, 1500)}`);
  await R.both(page, "l19a-03-after-save");
  await page.keyboard.press("Escape");
  await R.sleep(1000);
  R.log(`ROW after: ${R.clean(await row.innerText())}`);
  R.log(`TASK-MOVED line: ${R.clean(await page.locator('[data-testid="task-moved"]').innerText().catch(() => "(none)"))}`);
  await R.both(page, "l19a-04-row-after");
  const t1 = await R.getSave("l19a-task-after", `/tasks/${TASK}`);
  R.log(`API after: status ${t1.json?.task?.status} riskTier ${t1.json?.task?.riskTier} version ${t1.json?.task?.version}`);
  R.writeState({ line19_setup: { at: new Date().toISOString(), riskTier: t1.json?.task?.riskTier } });
  await close();
});
