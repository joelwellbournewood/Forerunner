// Prints the chat panel's text after the last occurrence of argv[2].
const { open, shot } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
(async () => {
  const { browser, page } = await open();
  if (!/\/projects\//.test(page.url())) await page.goto(new URL("/projects/01a25e7f-7aa7-73df-84e2-c320a10f4daa", page.url()).href);
  await page.getByRole("link", { name: "Chat", exact: true }).or(page.getByRole("tab", { name: "Chat", exact: true })).first().click();
  await page.waitForTimeout(1500);
  const t = clean(await page.locator("main").first().innerText());
  const i = t.lastIndexOf(process.argv[2] || "");
  console.log(t.slice(Math.max(0, i)).slice(0, 1500));
  await shot(page, process.argv[3] || "chatread");
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
