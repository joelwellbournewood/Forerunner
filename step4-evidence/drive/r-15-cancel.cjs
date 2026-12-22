// R0-04 step 15: a task card's "Cancel task". The Tasks tab row has Cancel (action-cancel), which
// opens action-dialog with "Keep task" (dismiss-action) and the confirm button (confirm-action);
// the task drawer has the same action as drawer-action-cancel. This driver reads the drawer's
// button on the first task (not pressed), cancels the second task from its row, and checks the
// task is cancelled with no model call (ledger rows and no new stand-in run).
const C = require("./r-common.cjs");
const TITLE = "List the next three meetings";
C.run("r-15-cancel", async () => {
  const id = await C.projectId();
  const { page, close } = await C.open();
  const l0 = C.ledger();
  await C.goto(page, `/projects/${encodeURIComponent(id)}/tasks`);
  await C.sleep(1500);
  // The drawer's Cancel on the first task (read only).
  const first = page.locator('[data-testid="task-row"]', { hasText: "Write the club notes page" }).first();
  await first.locator('[data-testid="task-title"]').click();
  await C.sleep(1200);
  const drawerCancel = page.locator('[data-testid="drawer-action-cancel"]');
  C.log(`DRAWER: drawer-action-cancel ${await drawerCancel.count()} ("${C.clean(await drawerCancel.first().innerText().catch(() => ""))}")`);
  await C.both(page, "r15a-drawer-cancel-button");
  await page.keyboard.press("Escape");
  await C.sleep(800);
  // Cancel from the second task's row.
  const row = page.locator('[data-testid="task-row"]', { hasText: TITLE }).first();
  await row.waitFor({ timeout: 10000 });
  C.log(`ROW BEFORE: ${C.clean(await row.innerText())}`);
  await row.locator('[data-testid="action-cancel"]').click();
  await C.waitVisible(page, "action-dialog", { timeout: 10000 });
  const dlg = C.tid(page, "action-dialog");
  C.log(`CANCEL DIALOG: ${C.clean(await dlg.innerText())}`);
  C.log(`buttons: dismiss "${await C.text(page, "dismiss-action")}", confirm "${await C.text(page, "confirm-action")}"`);
  await C.both(page, "r15b-cancel-dialog");
  await C.tid(page, "confirm-action").click();
  const ts = await C.waitTasks(id, (t) => t.some((x) => x.title === TITLE && /cancel/i.test(x.status)), { timeout: 30000, what: "task cancelled" });
  await C.sleep(1200);
  C.log(`task status after: ${ts.find((x) => x.title === TITLE).status}`);
  C.log(`ROWS AFTER: ${JSON.stringify((await page.locator('[data-testid="task-row"]').allInnerTexts()).map(C.clean))}`);
  await C.both(page, "r15c-after-cancel");
  const l1 = C.ledger();
  C.log(`ledger rows ${l0.rows} -> ${l1.rows}`);
  if (l1.rows !== l0.rows) throw new Error("Cancel task made a model call");
  await C.stepApi("15-cancel");
  await close();
});
