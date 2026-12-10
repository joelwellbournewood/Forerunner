// Step 37: Tasks tab, the tests task's row: Redo with a note, confirm; print dialog text and the row after.
const { open, shot, tid } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const t = () => new Date().toISOString().slice(11, 19);
const TITLE = "Add node --test tests for data, calendar files and page";
const NOTE = "Follow the kite-tests skill I added: name each test file after the page it checks, start each file with a // Checks: line, and fix today to 2027-03-01 instead of reading the clock.";
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/projects/01a25e7f-7aa7-73df-84e2-c320a10f4daa", page.url()).href);
  await page.getByRole("link", { name: "Tasks", exact: true }).first().click();
  await page.waitForTimeout(1500);
  const row = page.locator("tr", { has: page.locator('[data-testid="task-title"]', { hasText: TITLE }) }).first();
  console.log(t(), "ROW BEFORE:", clean(await row.innerText()));
  const btns = await row.locator('[data-testid^="action-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid") + "=" + e.textContent.trim() + " [" + (e.getAttribute("title") || "") + "]"));
  console.log(t(), "ACTIONS:", btns.join(" ; "));
  await row.locator('[data-testid="action-redo"]').click();
  await tid(page, "action-dialog").waitFor({ timeout: 10000 });
  console.log(t(), "DIALOG:", clean(await tid(page, "action-dialog").innerText()));
  await tid(page, "action-note").fill(NOTE);
  await shot(page, "37-redo-dialog");
  await tid(page, "confirm-action").click();
  await page.waitForTimeout(3000);
  const still = await tid(page, "action-dialog").count();
  console.log(t(), "DIALOG STILL OPEN:", still, still ? clean(await tid(page, "action-dialog").innerText()) : "");
  console.log(t(), "ROW AFTER:", clean(await row.innerText()));
  await shot(page, "37-redo-after");
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
