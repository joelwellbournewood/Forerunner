// Usage: node start.cjs <label> ["<note>"]: project header Start session; read the dialog; optional note; Start.
const { open, shot, tid } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const [label, note] = process.argv.slice(2);
const ts = () => new Date().toISOString().slice(11, 19);
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/projects/01a25e7f-7aa7-73df-84e2-c320a10f4daa", page.url()).href);
  await page.locator('[data-testid="start-session"]:visible').first().click();
  const dlg = tid(page, "start-session-dialog");
  await dlg.waitFor({ timeout: 15000 });
  await page.waitForTimeout(2500);
  console.log(ts(), "DIALOG:", clean(await dlg.innerText()).slice(0, 1500));
  if (note) await dlg.getByLabel("Note for this session (optional)").fill(note);
  await shot(page, `${label}-start-dialog`);
  await tid(page, "confirm-start-session").click();
  console.log(ts(), "PRESSED Start");
  await page.waitForTimeout(6000);
  console.log(ts(), "HEADER:", clean(await page.locator("header").first().innerText()).slice(0, 400));
  await shot(page, `${label}-after-start`);
  await browser.close().catch(() => {});
})().catch((e) => { console.error(ts(), "FAILED:", e.message.split("\n")[0]); process.exit(1); });
