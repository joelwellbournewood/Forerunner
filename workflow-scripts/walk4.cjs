// Review walk 4 (W8f-left-68, -15): the refused screen; which requests the app sends.
const fs = require("node:fs");
const R = require("/home/user/Forerunner/.claude/worktrees/wf_fe3a49b9-5a5-5/scripts/bench/recorder.cjs");
const N = "review-w8g-own-devices";
(async () => {
  const health = await fetch(JSON.parse(fs.readFileSync(`/tmp/frbench/${N}/bench.json`, "utf8")).daemonUrl + "/health").then((r) => r.json());
  console.log("health:", JSON.stringify(health).slice(0, 600));
  const { browser, page } = await R.openApp(N, { freshProfile: true });
  const asked = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.port === "49511") asked.push(`${r.method()} ${u.pathname}`);
  });
  try {
    await page.reload();
    await page.waitForTimeout(4000);
    console.log("--- refused screen ---\n" + (await R.step(page, "refused-screen")));
    console.log("requests to the daemon:", JSON.stringify([...new Set(asked)]));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
