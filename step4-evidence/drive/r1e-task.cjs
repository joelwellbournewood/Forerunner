// R1 part E (R1-00): Tasks -> 'New task' on the watch-check project (free). Title and 'What done looks
// like' are the plan's sentence; no criteria; Who does it: coder; the rest as the dialog opens.
// Usage: node r1e-task.cjs <key> <sentence>
"use strict";
const E = require("./r1e-common.cjs");
const [key, SENT] = process.argv.slice(2);
if (!/^[a-z0-9-]{2,20}$/.test(key || "") || !SENT) throw new Error("usage: r1e-task.cjs <key> <sentence>");
E.run(`r1e-task-${key}`, async () => {
  const id = E.projectE();
  const enc = encodeURIComponent(id);
  const before = (await E.tasks(id)).map((t) => t.id);
  const { page, close } = await E.open();
  await E.goto(page, `/projects/${enc}/tasks`);
  await page.locator('[data-testid="new-task"]').first().waitFor({ timeout: 15000 });
  await E.sleep(1000);
  await page.locator('[data-testid="new-task"]').first().click();
  const dlg = page.locator('[data-testid="new-task-dialog"]');
  await dlg.waitFor({ timeout: 10000 });
  for (let i = 0; i < 30 && (await dlg.locator('[data-testid="task-who"] option').count()) <= 2; i++) await E.sleep(500);
  await dlg.locator('[data-testid="task-title"]').fill(SENT);
  await dlg.locator('[data-testid="task-outcome"]').fill(SENT);
  await dlg.locator('[data-testid="task-who"]').selectOption("coder");
  await E.sleep(800);
  E.log(`REVIEW LEVEL shown: ${E.clean(await dlg.locator('[data-testid="task-risk-tier"] option:checked').innerText().catch(() => "?"))}`);
  E.log(`DIALOG: ${E.clean(await dlg.innerText()).slice(0, 1500)}`);
  await E.both(page, `e-${key}-01-new-task`);
  await dlg.locator('[data-testid="create-task"]').click();
  await E.sleep(2500);
  const nt = (await E.tasks(id)).find((t) => !before.includes(t.id));
  if (!nt) throw new Error("no new task in GET tasks");
  const full = await E.getSave(`e-${key}-new-task`, `/tasks/${nt.id}`);
  const t = full.json?.task ?? nt;
  E.log(`NEW TASK ${t.id}: "${t.title}" | outcome "${t.outcome}" | status ${t.status} | riskTier ${t.riskTier} | specialist ${t.specialist}`);
  const row = page.locator(`[data-testid="task-row"][data-task-id="${t.id}"]`);
  E.log(`ROW: ${E.clean(await row.innerText().catch(() => "?"))}`);
  await E.both(page, `e-${key}-02-row`);
  E.recordId("task", t.id, `R1 part E ${key}`);
  const tasks = { ...(E.partE().tasks ?? {}) };
  tasks[key] = { id: t.id, title: t.title, created_utc: new Date().toISOString(), riskTier: t.riskTier };
  E.setE({ tasks });
  await close();
});
