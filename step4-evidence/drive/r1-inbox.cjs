// R1 part C: free read of the Inbox as a person sees it: each request card (task, title, body,
// options with their lines, free-text box), the messages, screenshots.
// Usage: S4_PROFILE=/home/frp/fr-4 S4_RUN=r1 node r1-inbox.cjs <label>
"use strict";
const R = require("./r1-common.cjs");
const [label] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,50}$/.test(label || "")) throw new Error("usage: r1-inbox.cjs <label>");
R.run(`r1-inbox-${label}`, async () => {
  const { page, close } = await R.open();
  await R.goto(page, "/inbox");
  await R.sleep(3000);
  const cards = page.locator('[data-testid="request"]');
  const n = await cards.count();
  R.log(`INBOX header: ${R.clean(await page.locator("main").first().innerText()).slice(0, 300)}`);
  R.log(`REQUEST CARDS: ${n}`);
  const out = [];
  for (let i = 0; i < n; i++) {
    const c = cards.nth(i);
    const g = async (tid) => R.clean(await c.locator(`[data-testid="${tid}"]`).allInnerTexts().then((a) => a.join(" | ")).catch(() => ""));
    const card = { task: await g("request-task"), title: await g("request-title"), body: await g("request-body"), options: await g("options"), freeText: (await c.locator('[data-testid="free-text"]').count()) > 0, text: R.clean(await c.innerText()).slice(0, 1500) };
    out.push(card);
    R.log(`CARD ${i + 1}: ${JSON.stringify(card)}`);
  }
  R.saveJson(`${label}-inbox`, out);
  await R.both(page, `${label}-inbox`);
  await page.mouse.wheel(0, 1500);
  await R.sleep(800);
  await R.both(page, `${label}-inbox-2`);
  await close();
});
