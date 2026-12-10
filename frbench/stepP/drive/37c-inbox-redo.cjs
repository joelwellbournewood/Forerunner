// Inbox: the #72 conflict card, press Redo; print the card before and after and any confirm.
const { open, shot, tid } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const t = () => new Date().toISOString().slice(11, 19);
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/inbox", page.url()).href);
  await page.waitForTimeout(2000);
  const card = page.locator('[data-testid="request-list"] > li', { hasText: "#72" }).first();
  console.log(t(), "CARD:", clean(await card.innerText()));
  const btns = await card.locator("button").evaluateAll((els) => els.map((e) => (e.getAttribute("data-testid") || "-") + "=" + e.textContent.trim()));
  console.log(t(), "BUTTONS:", btns.join(" ; "));
  await card.getByRole("button", { name: "Redo", exact: true }).click();
  await page.waitForTimeout(3000);
  const dlg = page.locator("[role=dialog], dialog[open]");
  if (await dlg.count()) console.log(t(), "DIALOG:", clean(await dlg.last().innerText()));
  console.log(t(), "LIST AFTER:", clean(await tid(page, "request-list").first().innerText()).slice(0, 600));
  await shot(page, "37c-inbox-redo");
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
