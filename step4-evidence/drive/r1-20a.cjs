// R1 line 20 (set-up part, free): Tasks -> 'New task', who does it: reviewer. Title "Review the
// pages for accessibility"; What done looks like: the plan's line in full. Nothing else changed
// (review level, waits-for, priority, budget left as the dialog opens). Reads the dialog's
// reviewer line (task-who-writes-no-file) and the created task.
"use strict";
const R = require("./r1-common.cjs");
const TITLE = "Review the pages for accessibility";
const TEXT = "Review swap/index.html, swap/books.html and swap/how.html for accessibility (headings, alt text, colour contrast) and write what to fix. Change no file.";
R.run("r1-20a", async () => {
  const id = R.readState().project_id;
  const enc = encodeURIComponent(id);
  const before = (await R.tasks(id)).map((t) => t.id);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}/tasks`);
  await page.locator('[data-testid="task-row"]').first().waitFor({ timeout: 15000 });
  await R.sleep(1000);
  await page.locator('[data-testid="new-task"]').click();
  const dlg = page.locator('[data-testid="new-task-dialog"]');
  await dlg.waitFor({ timeout: 10000 });
  // wait until the specialists list has loaded (more than the two fixed choices)
  for (let i = 0; i < 30 && (await dlg.locator('[data-testid="task-who"] option').count()) <= 2; i++) await R.sleep(500);
  const who = (await dlg.locator('[data-testid="task-who"] option').allInnerTexts()).map(R.clean);
  R.log(`WHO choices: ${JSON.stringify(who)}`);
  await dlg.locator('[data-testid="task-title"]').fill(TITLE);
  await dlg.locator('[data-testid="task-outcome"]').fill(TEXT);
  const rv = await dlg.locator('[data-testid="task-who"] option').evaluateAll((os) => os.map((o) => [o.value, o.textContent]));
  const reviewer = rv.find(([v]) => v === "reviewer");
  if (!reviewer) throw new Error(`no reviewer choice: ${JSON.stringify(rv)}`);
  await dlg.locator('[data-testid="task-who"]').selectOption("reviewer");
  await R.sleep(800);
  R.log(`REVIEWER line: ${R.clean(await dlg.locator('[data-testid="task-who-writes-no-file"]').innerText().catch(() => "(none)"))}`);
  R.log(`DIALOG: ${R.clean(await dlg.innerText()).slice(0, 1500)}`);
  await R.both(page, "l20a-01-new-task-reviewer");
  await dlg.locator('[data-testid="create-task"]').click();
  await R.sleep(2500);
  R.log(`TASK-MOVED line: ${R.clean(await page.locator('[data-testid="task-moved"]').innerText().catch(() => "(none)"))}`);
  const after = await R.tasks(id);
  const nt = after.find((t) => !before.includes(t.id));
  if (!nt) throw new Error("no new task in GET tasks");
  const full = await R.getSave("l20a-new-task", `/tasks/${nt.id}`);
  const t = full.json?.task ?? nt;
  R.log(`NEW TASK ${t.id}: "${t.title}" | outcome "${t.outcome}" | criteria ${JSON.stringify(t.acceptanceCriteria)} | status ${t.status} | riskTier ${t.riskTier} | specialist ${t.specialist} | dependsOn ${JSON.stringify(t.dependsOn)}`);
  const row = page.locator(`[data-testid="task-row"][data-task-id="${t.id}"]`);
  R.log(`ROW: ${R.clean(await row.innerText().catch(() => "?"))}`);
  await R.both(page, "l20a-02-row");
  R.recordId("task", t.id, "R1 line 20 reviewer task");
  R.writeState({ reviewer_task: { id: t.id, title: t.title, created_utc: new Date().toISOString() } });
  await close();
});
