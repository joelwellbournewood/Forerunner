// Step 7: the Claude key and the GitHub key go in through the setup screens, as a person pastes them.
// The values come from this process's environment only (set on this one command); nothing prints them,
// and no screenshot is taken while a key box could hold one.
const { open, shot, tid } = require("./lib.cjs");
const KEY = process.env.ANTHROPIC_API_KEY, GH = process.env.FR_GH_TOKEN;
if (!KEY || !GH) { console.error("missing key or token in env"); process.exit(2); }
const vis = async (page, id, t = 1500) => tid(page, id).first().isVisible({ timeout: t }).catch(() => false);
(async () => {
  const { browser, page } = await open({ reload: true });
  await tid(page, "setup-page").waitFor({ timeout: 30000 });
  if (await vis(page, "setup-name")) {
    console.log("on Welcome:", await tid(page, "setup-name").inputValue(), "/", await tid(page, "setup-agent-name").inputValue(), "/", await tid(page, "setup-timezone").inputValue());
    await tid(page, "setup-next").click();
  }
  await tid(page, "setup-anthropic-input").waitFor({ timeout: 20000 });
  await tid(page, "setup-anthropic-input").fill(KEY);
  await tid(page, "setup-anthropic-check").click();
  await tid(page, "setup-check-result").first().waitFor({ timeout: 60000 });
  await page.waitForTimeout(1000);
  console.log("Claude check:", (await tid(page, "setup-check-result").first().innerText()).replace(/\s+/g, " "));
  console.log("Claude next button:", (await tid(page, "setup-next").innerText()).trim());
  await tid(page, "setup-next").click();
  await tid(page, "setup-github-input").waitFor({ timeout: 20000 });
  await tid(page, "setup-github-input").fill(GH);
  await tid(page, "setup-github-check").click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="setup-check-result"]').length > 0 && !/Checking/i.test(document.querySelector('[data-testid="setup-check-result"]').innerText), null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1500);
  console.log("GitHub check:", (await tid(page, "setup-check-result").first().innerText()).replace(/\s+/g, " ").slice(0, 600));
  if (await vis(page, "setup-github-repos")) console.log("GitHub repos:", (await tid(page, "setup-github-repos").innerText()).replace(/\s+/g, " ").slice(0, 400));
  console.log("GitHub next button:", (await tid(page, "setup-next").innerText()).trim());
  await tid(page, "setup-next").click();
  await tid(page, "setup-done").waitFor({ timeout: 20000 });
  console.log("Done screen:", (await tid(page, "setup-page").innerText()).replace(/\s+/g, " ").slice(0, 900));
  console.log("shot:", await shot(page, "07-setup-done"));
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
