// Usage: node chat.cjs <label> <yes|wait> "<line>"
// Types one chat line on the project page. "yes": waits for a new read-back and presses Yes. "wait": waits 12 s for the answer.
const { open, shot, tid } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const [label, mode, line] = process.argv.slice(2);
const ts = () => new Date().toISOString().slice(11, 19);
(async () => {
  const { browser, page } = await open();
  if (!/\/projects\//.test(page.url())) await page.goto(new URL("/projects/01a25e7f-7aa7-73df-84e2-c320a10f4daa", page.url()).href);
  await page.getByRole("link", { name: "Chat", exact: true }).or(page.getByRole("tab", { name: "Chat", exact: true })).first().click();
  const input = page.locator('input[aria-label="Chat message"]').first();
  await input.waitFor({ timeout: 15000 });
  const main = page.locator("main").first();
  const yesBefore = await tid(page, "confirm-yes").count();
  await input.fill(line);
  console.log(ts(), "SENT:", line);
  await input.press("Enter");
  const tail = async () => { const t = clean(await main.innerText()); const i = t.lastIndexOf(line.slice(0, 25)); return t.slice(Math.max(0, i)).slice(0, 900); };
  if (mode === "yes") {
    await page.waitForFunction((n) => document.querySelectorAll('[data-testid="confirm-yes"]').length > n, yesBefore, { timeout: 90000 });
    console.log(ts(), "READBACK:", clean(await page.locator('[data-testid="pending-confirmation"]').last().innerText()));
    await shot(page, `${label}-readback`);
    await tid(page, "confirm-yes").last().click();
    await page.waitForTimeout(5000);
    console.log(ts(), "AFTER YES:", await tail());
  } else {
    await page.waitForTimeout(Number(process.env.WAIT || 12000));
    console.log(ts(), "ANSWER:", await tail());
  }
  await shot(page, `${label}-done`);
  await browser.close().catch(() => {});
})().catch((e) => { console.error(ts(), "FAILED:", e.message.split("\n")[0]); process.exit(1); });
