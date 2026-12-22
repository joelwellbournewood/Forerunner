// R1 part C: free read of one task as a person sees it: its Tasks row, its drawer (status, skills,
// criteria, actions, runs, the review with 'See what was checked' opened), screenshots, and the
// API detail. Usage: S4_PROFILE=/home/frp/fr-4 S4_RUN=r1 node r1-drawer.cjs <label> <task_id>
"use strict";
const R = require("./r1-common.cjs");
const [label, TASK] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,50}$/.test(label || "") || !/^[0-9a-f-]{36}$/.test(TASK || "")) throw new Error("usage: r1-drawer.cjs <label> <task_id>");
R.run(`r1-drawer-${label}`, async () => {
  const id = R.readState().project_id;
  const enc = encodeURIComponent(id);
  const tj = await R.getSave(`${label}-task`, `/tasks/${TASK}`);
  const t = tj.json?.task;
  R.log(`API: ${t?.title} | status ${t?.status} (${t?.display?.label}) | riskTier ${t?.riskTier} | attempt ${t?.attempt} | prUrl ${t?.prUrl} | check ${JSON.stringify(t?.check)} | blocker ${R.clean(JSON.stringify(t?.display?.blocker ?? null)).slice(0, 400)}`);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}/tasks`);
  const row = page.locator(`[data-testid="task-row"][data-task-id="${TASK}"]`);
  await row.waitFor({ timeout: 15000 });
  await R.sleep(1200);
  R.log(`ROW: ${R.clean(await row.innerText())}`);
  await row.locator('[data-testid="task-title"]').click();
  const drawer = page.locator('[data-testid="task-drawer"]');
  await drawer.waitFor({ timeout: 15000 });
  await drawer.locator('[data-testid="task-drawer-body"]').waitFor({ timeout: 30000 }).catch(() => R.log("drawer body not loaded within 30 s"));
  await R.sleep(1500);
  const ev = drawer.locator('[data-testid="review-evidence"]');
  if (await ev.count()) {
    await ev.locator("summary").click();
    await R.sleep(1500);
  }
  const txt = R.clean(await drawer.innerText());
  R.log(`DRAWER (${txt.length} chars): ${txt.slice(0, 9000)}`);
  for (const k of ["drawer-status", "drawer-skills", "drawer-criteria", "drawer-actions", "drawer-review", "drawer-check", "drawer-points", "review-evidence", "evidence-checks", "evidence-tried", "evidence-not-checked", "drawer-files"]) {
    const n = await drawer.locator(`[data-testid="${k}"]`).count();
    if (n) R.log(`[${k}] ${R.clean(await drawer.locator(`[data-testid="${k}"]`).first().innerText()).slice(0, 2500)}`);
  }
  await R.both(page, `${label}-drawer`);
  await drawer.evaluate((el) => { el.scrollTop = el.scrollHeight; }).catch(() => {});
  await page.locator('[data-testid="task-drawer"] [data-testid="drawer-review"]').scrollIntoViewIfNeeded().catch(() => {});
  await R.both(page, `${label}-drawer-review`);
  await page.keyboard.press("Escape");
  await close();
});
