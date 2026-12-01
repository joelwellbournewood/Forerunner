// Review walk 5 (W8f-left-17): a window without EventSource (polling) follows a zone saved elsewhere.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_fe3a49b9-5a5-5/scripts/bench/recorder.cjs");
const N = "review-w8g-own-devices";
const SESSION = process.argv[2];
(async () => {
  const { browser, page } = await R.openApp(N);
  try {
    await page.addInitScript(() => {
      // biome-ignore lint: test shim
      delete window.EventSource;
    });
    const origin = new URL(page.url()).origin;
    await page.goto(`${origin}/sessions/${SESSION}`);
    await page.waitForTimeout(3000);
    const h1 = async () => (await page.locator("h1").first().innerText()).trim();
    const status = async () =>
      (await page.locator("header").first().innerText()).split("\n").filter((l) => /connected/.test(l));
    console.log("before:", await h1(), JSON.stringify(await status()));
    await R.step(page, "polling-before-zone");
    await R.api(N, "POST", "/setup/profile", { timezone: "America/New_York" });
    const t0 = Date.now();
    let after = await h1();
    while (Date.now() - t0 < 20_000) {
      after = await h1();
      if (!after.includes("08:4")) break;
      await page.waitForTimeout(500);
    }
    console.log(`after ${Date.now() - t0} ms:`, after, JSON.stringify(await status()));
    await R.step(page, "polling-after-zone");
    await R.api(N, "POST", "/setup/profile", { timezone: "UTC" });
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
