// R1 line 18 (set-up part, free): the books.html task's drawer -> Edit -> review level Full.
// The task is done (accepted, #79 waits for Merge), and a done task's drawer offers only Redo
// (task-actions.ts actionsFor 'done'), so Edit is not there: recorded, then the way round once:
// Redo (note: nothing known wrong; run again with the full review) -> the task is ready -> Edit ->
// "Full review: the work runs in Docker, isolated" -> Save. Reads row, drawer and API riskTier.
"use strict";
const R = require("./r1-common.cjs");
const TASK = "01a29b72-2c5a-76f3-a974-e330fd7f52e3";
const NOTE = "Nothing is known to be wrong: run it again with the full review, so the page and build.py are tried in Docker.";
R.run("r1-18a", async () => {
  const id = R.readState().project_id;
  const enc = encodeURIComponent(id);
  const t0 = await R.getSave("l18a-task-before", `/tasks/${TASK}`);
  R.log(`API before: status ${t0.json?.task?.status} riskTier ${t0.json?.task?.riskTier} prUrl ${t0.json?.task?.prUrl} attempt ${t0.json?.task?.attempt}`);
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
  const acts = R.clean(await drawer.locator('[data-testid="drawer-actions"]').innerText().catch(() => "?"));
  R.log(`DRAWER actions (done task): ${acts}`);
  R.log(`Edit offered: ${(await drawer.locator('[data-testid="drawer-action-edit"]').count()) > 0}`);
  await R.both(page, "l18a-01-done-drawer-no-edit");
  // Way round once: Redo, then Edit.
  await drawer.locator('[data-testid="drawer-action-redo"]').click();
  const dlg = page.locator('[data-testid="action-dialog"]');
  await dlg.waitFor({ timeout: 10000 });
  R.log(`REDO dialog: ${R.clean(await dlg.innerText())}`);
  await dlg.locator('[data-testid="action-note"]').fill(NOTE);
  await R.both(page, "l18a-02-redo-dialog");
  await dlg.locator('[data-testid="confirm-action"]').click();
  await R.sleep(2500);
  R.log(`TASK-MOVED line after Redo: ${R.clean(await page.locator('[data-testid="task-moved"]').innerText().catch(() => "(none)"))}`);
  const t1 = await R.getSave("l18a-task-after-redo", `/tasks/${TASK}`);
  R.log(`API after Redo: status ${t1.json?.task?.status} riskTier ${t1.json?.task?.riskTier} prUrl ${t1.json?.task?.prUrl} reason ${t1.json?.task?.reason}`);
  await R.both(page, "l18a-03-after-redo");
  if ((await drawer.count()) === 0 || !(await drawer.isVisible().catch(() => false))) {
    await row.locator('[data-testid="task-title"]').click();
    await drawer.waitFor({ timeout: 15000 });
    await R.sleep(1500);
  }
  R.log(`DRAWER actions after Redo: ${R.clean(await drawer.locator('[data-testid="drawer-actions"]').innerText().catch(() => "?"))}`);
  await drawer.locator('[data-testid="drawer-action-edit"]').click();
  const sel = drawer.locator('[data-testid="edit-risk-tier"]');
  await sel.waitFor({ timeout: 10000 });
  await sel.selectOption("2");
  await R.sleep(500);
  R.log(`EDIT docker note: ${R.clean(await drawer.locator('[data-testid="edit-docker-note"]').innerText().catch(() => "(none)"))}`);
  await R.both(page, "l18a-04-edit-full");
  await drawer.locator('[data-testid="save-task"]').click();
  await R.sleep(2500);
  await page.keyboard.press("Escape");
  await R.sleep(1000);
  R.log(`ROW after: ${R.clean(await row.innerText())}`);
  R.log(`TASK-MOVED line after Edit: ${R.clean(await page.locator('[data-testid="task-moved"]').innerText().catch(() => "(none)"))}`);
  await R.both(page, "l18a-05-row-after");
  const t2 = await R.getSave("l18a-task-after", `/tasks/${TASK}`);
  R.log(`API after Edit: status ${t2.json?.task?.status} riskTier ${t2.json?.task?.riskTier} version ${t2.json?.task?.version}`);
  const prs = await R.getSave("l18a-prs-after", `/projects/${enc}/pull-requests`);
  for (const x of prs.json?.waiting ?? []) R.log(`PR waiting #${x.number} ${x.kind} ${x.title} merge ${JSON.stringify(x.merge)}`);
  R.writeState({ line18_setup: { at: new Date().toISOString(), redo_note: NOTE, riskTier: t2.json?.task?.riskTier } });
  await close();
});
