// Reads the Inbox as the app shows it (cards, badge) and the githost's pull requests; screenshot.
// Usage: FRBENCH_ROOT=... node r5-inbox.cjs <bench> <outDir> <label>
const fs = require("node:fs");
const path = require("node:path");
const R = require("/tmp/frbench/audit-fix/scripts/bench/recorder.cjs");
const [bench, outDir, label] = process.argv.slice(2);
(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const { browser, page } = await R.openApp(bench, { path: "/inbox" });
  await page.waitForTimeout(3000);
  const text = await page.evaluate(() => document.querySelector("main")?.innerText ?? document.body.innerText);
  const badge = await page.evaluate(() => [...document.querySelectorAll("header a, nav a")].map((a) => a.innerText.trim()).filter((t) => /^Inbox/.test(t)));
  await page.screenshot({ path: path.join(outDir, `${label}-inbox.png`), fullPage: true });
  const gh = R.bench(bench).githost;
  let pulls = null;
  try {
    const r = await fetch(`${gh.url}/repos/bench/seeded/pulls?state=all`);
    pulls = (await r.json()).map((p) => ({ number: p.number, title: p.title, state: p.state, merged: p.merged ?? null, head: p.head?.ref }));
  } catch (e) { pulls = String(e); }
  const out = { badge, text: text.slice(0, 4000), pulls };
  fs.writeFileSync(path.join(outDir, `${label}-inbox.json`), JSON.stringify(out, null, 1));
  console.log(JSON.stringify(out, null, 1).slice(0, 3000));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
