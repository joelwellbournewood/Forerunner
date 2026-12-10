const { open, shot, tid } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
(async () => {
  const { browser, page } = await open({ reload: true });
  const base = new URL("/", page.url()).href;
  await page.goto(base + "projects/01a25e7f-7aa7-73df-84e2-c320a10f4daa"); await page.waitForTimeout(3000);
  console.log("PROJECT:", clean(await page.locator("main").first().innerText()).slice(0, 1600));
  await shot(page, "29a-project");
  await page.getByRole("link", { name: "Tasks", exact: true }).first().click(); await page.waitForTimeout(1500);
  const rows = clean(await page.locator("main").first().innerText());
  console.log("TASKS:", rows.slice(0, 1800));
  await shot(page, "29b-tasks");
  await page.goto(base + "inbox"); await page.waitForTimeout(2500);
  console.log("INBOX:", clean(await page.locator("main").first().innerText()).slice(0, 900));
  await shot(page, "29c-inbox");
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
