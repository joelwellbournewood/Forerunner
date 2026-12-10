// Steps 17-19 while S waits: S budget 0.24 by Edit; S gets "All months" by chat; R on hold by chat.
const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const S = "Build kite/season.html with month filter and Next club day line";
const R = "Add a short note on the season page to README.md";
async function chat(page, line, label) {
  await page.getByRole("link", { name: "Chat", exact: true }).first().click();
  const input = page.locator('input[aria-label="Chat message"]').first();
  await input.waitFor({ timeout: 15000 });
  const yesBefore = await tid(page, "confirm-yes").count();
  await input.fill(line);
  await input.press("Enter");
  const got = await page.waitForFunction((n) => document.querySelectorAll('[data-testid="confirm-yes"]').length > n, yesBefore, { timeout: 120000 }).then(() => true, () => false);
  if (!got) { const m = clean(await page.locator("main").first().innerText()); console.log(`${label} NO READBACK; tail:`, m.slice(m.lastIndexOf(line.slice(0, 25))).slice(0, 900)); await shot(page, `${label}-noreadback`); return; }
  console.log(`${label} READBACK:`, clean(await page.locator('[data-testid="pending-confirmation"]').last().innerText()));
  await shot(page, `${label}-readback`);
  await tid(page, "confirm-yes").last().click();
  await page.waitForTimeout(5000);
  const m = clean(await page.locator("main").first().innerText());
  console.log(`${label} AFTER:`, m.slice(m.lastIndexOf("(you said yes)")).slice(0, 500));
  await shot(page, `${label}-done`);
}
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/projects/01a25e7f-7aa7-73df-84e2-c320a10f4daa", page.url()).href);
  // 17
  await page.getByRole("link", { name: "Tasks", exact: true }).first().click();
  await page.locator('[data-testid="task-title"]', { hasText: S }).first().click();
  await tid(page, "drawer-action-edit").click();
  await tid(page, "edit-budget").fill("0.24");
  await tid(page, "save-task").click();
  await page.waitForTimeout(2500);
  const dr = clean(await page.locator("dialog[open], aside, [role=dialog]").last().innerText());
  console.log("17 DRAWER:", dr.slice(0, 900));
  await shot(page, "17-s-budget");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(800);
  // 18, 19
  await chat(page, `change "${S}": the month filter also needs an "All months" choice, and that is what the page shows first`, "18");
  await chat(page, `put "${R}" on hold until I have seen the season page`, "19");
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
