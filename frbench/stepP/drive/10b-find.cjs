const { open, shot, tid, text } = require("./lib.cjs");
(async () => {
  const { browser, page } = await open();
  if (!page.url().endsWith("/extensions")) await page.goto(new URL("/extensions", page.url()).href);
  await tid(page, "find-skills").click();
  await tid(page, "find-skills-dialog").waitFor({ timeout: 10000 });
  await page.waitForTimeout(1500);
  console.log("DIALOG:", (await page.locator("dialog[open]").first().innerText()).replace(/\s+/g, " ").slice(0, 2500));
  console.log(await shot(page, "10b-find-skills"));
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
