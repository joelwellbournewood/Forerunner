// R1 line 28: the Memory page (R1-19: the send-back lessons listed), then the Inbox: 'Mark all read (N)'
// pressed, the count before and after, and again after a reload.
"use strict";
const R = require("./r1-common.cjs");
R.run("r1-28m", async () => {
  const { page, close } = await R.open();
  await R.goto(page, "/memory");
  for (let i = 0; i < 60 && /Loading Forerunner/.test(await R.mainText(page, 200)); i++) await R.sleep(500);
  await R.sleep(2500);
  const mem = await R.mainText(page, 8000);
  R.log(`MEMORY: ${mem}`);
  R.log(`MEMORY mentions 'node --test': ${(mem.match(/node --test/g) || []).length}; 'Check failed': ${(mem.match(/Check failed/g) || []).length}`);
  await R.both(page, "l28-06-memory");
  await R.goto(page, "/inbox");
  for (let i = 0; i < 60 && /Loading Forerunner/.test(await R.mainText(page, 200)); i++) await R.sleep(500);
  await R.sleep(2500);
  const hdr = async () => R.clean(await page.locator('[data-testid="header"]').innerText().catch(() => ""));
  R.log(`HEADER before: ${await hdr()}`);
  const btn = page.locator("button", { hasText: /^Mark all read \(\d+\)$/ });
  R.log(`Mark all read button: ${(await btn.count()) ? await btn.first().innerText() : "(none)"}`);
  R.log(`INBOX before: ${(await R.mainText(page, 2500))}`);
  await R.both(page, "l28-08-inbox-before");
  if (await btn.count()) {
    await btn.first().click();
    await R.sleep(3000);
    R.log(`HEADER after: ${await hdr()}`);
    R.log(`button after: ${(await page.locator("button", { hasText: /Mark all read/ }).count()) ? await page.locator("button", { hasText: /Mark all read/ }).first().innerText() : "(none)"}`);
    await R.both(page, "l28-09-inbox-after");
    await page.reload();
    for (let i = 0; i < 60 && /Loading Forerunner/.test(await R.mainText(page, 200)); i++) await R.sleep(500);
    await R.sleep(3000);
    R.log(`HEADER after reload: ${await hdr()}`);
    R.log(`button after reload: ${(await page.locator("button", { hasText: /Mark all read/ }).count()) ? await page.locator("button", { hasText: /Mark all read/ }).first().innerText() : "(none)"}`);
    await R.both(page, "l28-10-inbox-reload");
  }
  await close();
});
