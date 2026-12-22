// Reads a project's Chat tab as shown (every human and agent bubble in order) and screenshots it.
// Usage: FRBENCH_ROOT=... node r5-readchat.cjs <bench> <projectId> <out.json> <shot.png>
const fs = require("node:fs");
const R = require("/tmp/frbench/audit-fix/scripts/bench/recorder.cjs");
const [bench, projectId, outFile, shot] = process.argv.slice(2);
(async () => {
  const { browser, page } = await R.openApp(bench, { path: `/projects/${encodeURIComponent(projectId)}/chat` });
  await page.waitForSelector('[data-testid="chat-input"]', { timeout: 30_000 });
  await page.waitForTimeout(2500);
  const url = page.url();
  const turns = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="chat-human"], [data-testid="chat-agent"]')].map((e) => ({
      who: e.getAttribute("data-testid") === "chat-human" ? "human" : "agent",
      text: e.innerText.trim(),
    })),
  );
  await page.screenshot({ path: shot, fullPage: true });
  fs.writeFileSync(outFile, JSON.stringify({ url, turns }, null, 1));
  console.log(JSON.stringify({ url, turns }, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
