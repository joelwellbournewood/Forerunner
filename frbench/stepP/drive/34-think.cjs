// Step 14: a hard question with "use a stronger model": ask line first, then Go ahead once.
const { execFileSync } = require("node:child_process");
const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const ledger = () => execFileSync("python3", ["-I", "-c", "import sqlite3;c=sqlite3.connect('file:/home/frp/fr-p/data/state.sqlite?mode=ro',uri=True);print(c.execute('select round(coalesce(sum(usd_micro),0)/1e6,4),round(coalesce(sum(chf_micro),0)/1e6,4),count(*) from cost_ledger').fetchone())"]).toString().trim();
const Q = "think it through: the tests and the season page were written by different tasks. Which pull requests waiting for me should I merge first, in which order, and why?";
(async () => {
  const { browser, page } = await open();
  if (!/\/projects\//.test(page.url())) await page.goto(new URL("/projects/01a25e7f-7aa7-73df-84e2-c320a10f4daa", page.url()).href);
  await page.getByRole("link", { name: "Chat", exact: true }).or(page.getByRole("tab", { name: "Chat", exact: true })).first().click();
  const input = page.locator('input[aria-label="Chat message"]').first();
  await input.waitFor({ timeout: 15000 });
  console.log("ledger before:", ledger());
  const footersBefore = await tid(page, "chat-footer").count();
  await input.fill(Q);
  const t0 = Date.now();
  await input.press("Enter");
  const go = tid(page, "chat-go-ahead");
  const gotAsk = await go.first().waitFor({ timeout: 25000 }).then(() => true, () => false);
  console.log(`ask shown: ${gotAsk} after ${Math.round((Date.now() - t0) / 1000)} s; ledger at ask:`, ledger());
  console.log("OFFER:", clean((await tid(page, "chat-offer").allInnerTexts()).at(-1) ?? "(none)"));
  console.log("THINK button:", await tid(page, "chat-think").count());
  await shot(page, "34a-ask");
  if (!gotAsk) { await page.waitForFunction((n) => document.querySelectorAll(`[data-testid="chat-footer"]`).length > n, footersBefore, { timeout: 200000 }).catch(() => {}); const m = clean(await page.locator("main").first().innerText()); console.log("NO ASK; ANSWER:", m.slice(m.lastIndexOf("in which order, and why?")).slice(0, 2600)); console.log("FOOTER:", clean((await tid(page, "chat-footer").allInnerTexts()).at(-1) ?? "(none)")); console.log("ledger after:", ledger()); process.exit(0); }
  const t1 = Date.now();
  await go.first().click();
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid="chat-footer"]').length > n, footersBefore, { timeout: 300000 }).catch(() => {});
  await page.waitForTimeout(3000);
  console.log(`answer after ${Math.round((Date.now() - t1) / 1000)} s; go-ahead buttons now: ${await go.count()}`);
  console.log("FOOTER:", clean((await tid(page, "chat-footer").allInnerTexts()).at(-1) ?? "(none)"));
  const main = clean(await page.locator("main").first().innerText());
  console.log("ANSWER TAIL:", main.slice(main.lastIndexOf("in which order, and why?")).slice(0, 2600));
  console.log("ledger after:", ledger());
  await shot(page, "34b-answer");
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
