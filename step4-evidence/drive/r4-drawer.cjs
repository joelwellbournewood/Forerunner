// R4 (copied from r3b-drawer.cjs, itself copied from r1e-drawer.cjs): free read of one R4 task as a person sees it: its Tasks row, its drawer
// with 'See what was checked' opened (evidence-wrote lines), the review, screenshots, API detail and
// the task's findings. Usage: S4_RUN=r4 S4_PKEY=<project key> node r4-drawer.cjs <label> <task key>
"use strict";
const E = require("./r4-common.cjs");
const [label, key] = process.argv.slice(2);
E.run(`r4-drawer-${label}`, async () => {
  const id = E.projectOf();
  const enc = encodeURIComponent(id);
  const TASK = E.readState().tasks?.[key]?.id;
  if (!TASK) throw new Error(`no task ${key}`);
  const tj = await E.getSave(`${label}-task`, `/tasks/${TASK}`);
  const t = tj.json?.task;
  E.log(`API: ${t?.title} | status ${t?.status} (${t?.display?.label}) | sub ${E.clean(JSON.stringify(t?.display ?? null)).slice(0, 600)} | check ${JSON.stringify(t?.check)} | reason ${t?.reason}`);
  const { page, close } = await E.open();
  await E.goto(page, `/projects/${enc}/tasks`);
  const row = page.locator(`[data-testid="task-row"][data-task-id="${TASK}"]`);
  await row.waitFor({ timeout: 15000 });
  await E.sleep(1200);
  E.log(`ROW: ${E.clean(await row.innerText())}`);
  await E.both(page, `${label}-row`);
  await row.locator('[data-testid="task-title"]').click();
  const drawer = page.locator('[data-testid="task-drawer"]');
  await drawer.waitFor({ timeout: 15000 });
  await drawer.locator('[data-testid="task-drawer-body"]').waitFor({ timeout: 30000 }).catch(() => E.log("drawer body not loaded within 30 s"));
  await E.sleep(1500);
  const ev = drawer.locator('[data-testid="review-evidence"]');
  E.log(`'See what was checked' present: ${await ev.count()}`);
  if (await ev.count()) { await ev.locator("summary").click(); await E.sleep(1500); }
  const txt = E.clean(await drawer.innerText());
  E.log(`DRAWER (${txt.length} chars): ${txt.slice(0, 9000)}`);
  for (const k of ["drawer-status", "drawer-actions", "drawer-review", "drawer-check", "drawer-points", "review-evidence", "evidence-checks", "evidence-wrote", "evidence-tried", "evidence-not-checked", "drawer-files", "drawer-findings"]) {
    const n = await drawer.locator(`[data-testid="${k}"]`).count();
    if (n) E.log(`[${k}] x${n}: ${E.clean((await drawer.locator(`[data-testid="${k}"]`).allInnerTexts()).join(" | ")).slice(0, 2500)}`);
  }
  await E.both(page, `${label}-drawer`);
  await drawer.evaluate((el) => { el.scrollTop = el.scrollHeight; }).catch(() => {});
  await page.locator('[data-testid="task-drawer"] [data-testid="review-evidence"]').scrollIntoViewIfNeeded().catch(() => {});
  await E.both(page, `${label}-drawer-evidence`);
  await page.keyboard.press("Escape");
  await close();
});
