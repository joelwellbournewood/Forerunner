// Step 15: Change the plan (events.js plain script, .ics names, README note as its own task); read the new card.
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const ledger = () => execFileSync("python3", ["-I", "-c", "import sqlite3;c=sqlite3.connect('file:/home/frp/fr-p/data/state.sqlite?mode=ro',uri=True);print(c.execute('select round(coalesce(sum(usd_micro),0)/1e6,4),round(coalesce(sum(chf_micro),0)/1e6,4),count(*) from cost_ledger').fetchone())"]).toString().trim();
const CHANGE = "Three changes. Keep the club days in kite/events.js, made from kite/season-2027.txt (which stays as it is), as a plain script that sets window.KITE_CLUB_DAYS and is loaded with a normal script tag, not JSON loaded with fetch and not a module, because the pages must work when opened straight from the folder. Put one .ics file per club day in kite/calendar/, named like 2027-03-07-lake-day.ics, plus kite/calendar/season-2027.ics with all eight club days. And make the README note its own task, separate from the links.";
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/inbox", page.url()).href);
  const card = tid(page, "intake-card").first();
  await card.waitFor({ timeout: 15000 });
  const first = await card.innerText();
  console.log("cards before:", await tid(page, "intake-card").count(), "| ledger:", ledger());
  await page.locator('[data-testid="option"]', { hasText: "Change the plan" }).first().click();
  await tid(page, "choice-text").fill(CHANGE);
  await shot(page, "15a-change-typed");
  const t0 = Date.now();
  await tid(page, "choice-send").click();
  // wait until the card's text differs from the first plan (the redraft), up to 5 minutes
  await page.waitForFunction((old) => {
    const c = document.querySelector('[data-testid="intake-card"]');
    return c && c.innerText !== old && /About CHF/.test(c.innerText) && !/Drafting|Redrafting/i.test(c.innerText);
  }, first, { timeout: 300000 }).catch(() => {});
  console.log(`new card after ${Math.round((Date.now() - t0) / 1000)} s; cards now: ${await tid(page, "intake-card").count()}`);
  const c2 = tid(page, "intake-card").first();
  for (const d of await c2.locator("details").all()) { if (!(await d.getAttribute("open"))) await d.locator("summary").first().click().catch(() => {}); }
  await page.waitForTimeout(800);
  const full = await c2.innerText();
  fs.writeFileSync("/tmp/frbench/stepP/plan-card-2.txt", full);
  console.log(full);
  console.log("ledger after:", ledger());
  await c2.screenshot({ path: "/tmp/frbench/stepP/shots/15b-plan-card-2.png" });
  console.log("INBOX:", clean(await page.locator("main").first().innerText()).slice(0, 400));
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
