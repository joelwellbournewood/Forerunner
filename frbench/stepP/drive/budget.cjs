// Usage: node budget.cjs <label> "<title start>" <CHF>: Tasks tab, open the task drawer, Edit, set the budget, Save; print the drawer.
const { open, shot, tid } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const [label, title, chf] = process.argv.slice(2);
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/projects/01a25e7f-7aa7-73df-84e2-c320a10f4daa", page.url()).href);
  await page.getByRole("link", { name: "Tasks", exact: true }).first().click();
  await page.locator('[data-testid="task-title"]', { hasText: title }).first().click();
  await page.waitForTimeout(1000);
  console.log("DRAWER BEFORE:", clean(await page.locator("dialog[open], aside, [role=dialog]").last().innerText()).slice(0, 700));
  await tid(page, "drawer-action-edit").click();
  await tid(page, "edit-budget").fill(chf);
  await tid(page, "save-task").click();
  await page.waitForTimeout(2500);
  console.log("DRAWER AFTER:", clean(await page.locator("dialog[open], aside, [role=dialog]").last().innerText()).slice(0, 900));
  await shot(page, `${label}-budget`);
  await page.keyboard.press("Escape");
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
