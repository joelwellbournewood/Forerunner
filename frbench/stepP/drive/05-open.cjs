const { open, shot, tid, text } = require("./lib.cjs");
(async () => {
  const { browser, page } = await open({ reload: true });
  await tid(page, "setup-page").waitFor({ timeout: 30000 });
  console.log("setup-page visible; steps:", await page.locator(".setup-steps, [data-testid=setup-steps]").allInnerTexts().catch(() => []));
  console.log("first heading:", (await page.locator("h1,h2").first().innerText()).trim());
  console.log("connection:", (await page.getByText(/connected|not connected|cannot reach/i).first().innerText().catch(() => "none")).trim());
  console.log("shot:", await shot(page, "05-setup-chromium"));
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
