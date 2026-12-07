// fixup-live-early walk, B1: the project Overview's pull request list, before and while GitHub
// answers its secondary rate limit. Usage: node walk-b1.cjs <label>
const path = require("node:path");
const fs = require("node:fs");
const R = require(path.resolve("scripts/bench/recorder.cjs"));
const NAME = "fixup-live-early";
const P = "01a24e98-bfba-7053-8663-ff8b1c643fbb";
const label = process.argv[2] || "B1";
(async () => {
  const ui = JSON.parse(fs.readFileSync("/tmp/frbench/fixup-live-early/bench.json", "utf8")).uiUrl;
  const pr = await R.apiRaw(NAME, "GET", `/projects/${P}/pull-requests`);
  console.log("GET pull-requests", pr.status, JSON.stringify(pr.body).slice(0, 500));
  const { browser, context, page } = await R.openApp(NAME, { path: "/" });
  try {
    await R.skipSetup(page);
    await page.goto(`${ui}/projects/${P}`);
    await page.waitForTimeout(2500);
    const text = await R.step(page, `${label} project overview`, { waitMs: 1000 });
    const lines = text
      .split("\n")
      .filter((l) => /GitHub|pull request|limit|token|Connect/i.test(l))
      .slice(0, 20);
    console.log(lines.join("\n"));
    const connect = await page.getByRole("button", { name: /Connect GitHub/ }).count();
    const connectLink = await page.getByRole("link", { name: /Connect GitHub/ }).count();
    console.log("Connect GitHub controls:", connect + connectLink);
  } finally {
    await context.close().catch(() => undefined);
    if (browser) await browser.close().catch(() => undefined);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
