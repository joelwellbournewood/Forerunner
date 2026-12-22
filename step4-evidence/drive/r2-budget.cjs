// R2: a task's budget typed in its drawer (free, no model call): Tasks -> the row -> drawer -> Edit ->
// 'Budget (CHF, optional)' -> <value> -> Save; reads the answer (an error under the form, or the
// saved drawer), the drawer's status line, the row, and GET /tasks/<id> (budget, capSource).
// Usage: S4_PROFILE=... S4_RUN=r2 node r2-budget.cjs <label> <task label in state.tasks> <value>
"use strict";
const R = require("./r2-common.cjs");
const [label, TL, VALUE] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,50}$/.test(label || "") || !TL || VALUE === undefined) throw new Error("usage: r2-budget.cjs <label> <task label> <value>");
R.run(`r2-budget-${label}`, async () => {
  const l0 = R.ledgerShow();
  const id = R.projectOf();
  const enc = encodeURIComponent(id);
  const task = R.readState().tasks?.[TL];
  if (!task) throw new Error(`no task ${TL} in state`);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}/tasks`);
  const row = page.locator(`[data-testid="task-row"][data-task-id="${task.id}"]`);
  await row.waitFor({ timeout: 15000 });
  await R.sleep(1200);
  R.log(`ROW BEFORE: ${R.clean(await row.innerText())}`);
  await row.locator('[data-testid="task-title"]').click();
  const drawer = page.locator('[data-testid="task-drawer"]');
  await drawer.waitFor({ timeout: 15000 });
  await drawer.locator('[data-testid="task-drawer-body"]').waitFor({ timeout: 30000 }).catch(() => {});
  await R.sleep(1200);
  R.log(`DRAWER BEFORE: ${R.clean(await drawer.innerText()).slice(0, 1500)}`);
  await drawer.locator('[data-testid="drawer-action-edit"]').click();
  const form = drawer.locator('[data-testid="edit-task-form"]');
  await form.waitFor({ timeout: 10000 });
  const field = form.locator('[data-testid="edit-budget"]');
  R.log(`EDIT budget field opened with "${await field.inputValue()}"`);
  await field.fill(VALUE);
  await R.both(page, `${label}-01-typed`);
  const t0 = Date.now();
  await form.locator('[data-testid="save-task"]').click();
  await R.sleep(2500);
  const stillOpen = (await form.count()) > 0;
  const formText = stillOpen ? R.clean(await form.innerText()) : "";
  const alerts = R.clean(await drawer.locator('[role="alert"]').allInnerTexts().then((a) => a.join(" | ")).catch(() => ""));
  R.log(`AFTER SAVE (+${Date.now() - t0} ms): form ${stillOpen ? "still open" : "closed"}; alerts "${alerts}"`);
  if (stillOpen) R.log(`FORM TEXT: ${formText.slice(0, 1200)}`);
  await R.both(page, `${label}-02-after-save`);
  const out = { value: VALUE, form_open: stillOpen, alerts, form_text: formText.slice(0, 1500) };
  if (stillOpen) {
    // Leave the refused value: Cancel the edit (nothing saved).
    const cancel = form.getByRole("button", { name: "Cancel" });
    if (await cancel.count()) await cancel.click();
    await R.sleep(800);
  }
  out.drawer = R.clean(await drawer.innerText()).slice(0, 3000);
  R.log(`DRAWER AFTER: ${out.drawer.slice(0, 1500)}`);
  await R.both(page, `${label}-03-drawer`);
  await page.keyboard.press("Escape");
  await R.sleep(800);
  out.row = R.clean(await row.innerText());
  R.log(`ROW AFTER: ${out.row}`);
  await R.both(page, `${label}-04-row`);
  const tj = await R.getSave(`${label}-task`, `/tasks/${task.id}`);
  const t = tj.json?.task;
  out.api = { budget: t?.budget, capSource: t?.capSource, status: t?.status };
  R.log(`API budget ${JSON.stringify(t?.budget)} capSource ${t?.capSource} status ${t?.status}`);
  R.saveJson(`${label}-budget`, out);
  const l1 = R.ledgerShow();
  if (l1.rows !== l0.rows) R.log(`NOTE: ledger rows changed ${l0.rows} -> ${l1.rows}`);
  await close();
});
