// Review of w8h-own-devices-rest: the unknown project page, and a daemon that does not answer.
// Usage: node rv-misc.cjs <repo> <A> <D>
const path = require("node:path");
const fs = require("node:fs");
const [repo, A, D] = process.argv.slice(2);
const R = require(path.join(repo, "scripts/bench/recorder.cjs"));
const OUT = "/tmp/frbench/review-w8h-own-devices-rest/steps/rv-misc-result.json";

(async () => {
  const result = {};
  {
    const { browser, page } = await R.openApp(A, { path: "/projects/01a2c3d4-0000-7000-8000-00000000dead/summary" });
    await page.waitForTimeout(2500);
    const text = await R.step(page, "unknown-project");
    result.unknown = text.split("\n").filter((l) => /project|Retry|Open Home/.test(l));
    result.unknownButtons = await page.getByTestId("error-banner").locator("button, a").allInnerTexts();
    await page.getByTestId("unknown-project-home").click();
    await page.waitForTimeout(1500);
    result.afterOpenHome = page.url();
    result.home = (await R.step(page, "unknown-project-open-home-pressed")).split("\n").slice(0, 20);
    await browser.close();
  }
  {
    // A daemon that does not answer (nothing listens): the page still shows with its own error.
    const { browser, page } = await R.openApp(D, { path: "/settings", profile: false, reconnect: false });
    await page.waitForTimeout(4000);
    const text = await R.step(page, "daemon-not-answering-at-settings");
    result.notAnswering = text.split("\n").slice(0, 25);
    await browser.close();
  }
  fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
  console.log(JSON.stringify(result, null, 1));
})();
