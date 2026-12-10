// Step 22 (fast): page open first; when task <title> has run <after> s, press the visible Stop, Stop now, confirm; time it.
const d0 = () => require("/home/frp/fr-p/runtime/daemon.json");
const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const P = "01a25e7f-7aa7-73df-84e2-c320a10f4daa";
const [TITLE, AFTERS] = process.argv.slice(2); const AFTER = Number(AFTERS || 4) * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ts = () => new Date().toISOString().slice(11, 23);
async function tasks() { const d = d0(); return (await fetch(`${d.url}/projects/${P}/tasks`, { headers: { Authorization: "Bearer " + d.token } })).json(); }
const vis = (page, id) => page.locator(`[data-testid="${id}"]:visible`).first();
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL(`/projects/${P}`, page.url()).href);
  let started = null; const deadline = Date.now() + 90 * 60000;
  for (;;) {
    if (Date.now() > deadline) { console.log(ts(), "STOP: never ran"); process.exit(7); }
    let t; try { t = await tasks(); } catch { await sleep(1000); continue; }
    const c = t.find((x) => x.title.startsWith(TITLE));
    if (c?.status === "in_progress") { if (!started) { started = Date.now(); console.log(ts(), "started:", c.title); } }
    else if (started) { console.log(ts(), "left in_progress before the delay:", c?.status, JSON.stringify(c?.display)); process.exit(8); }
    if (started && Date.now() - started >= AFTER) break;
    await sleep(700);
  }
  await vis(page, "run-stop").click({ timeout: 8000 });
  console.log(ts(), "MENU:", clean(await vis(page, "run-stop-menu").innerText()));
  await vis(page, "run-stop-now").click();
  console.log(ts(), "CONFIRM:", clean(await vis(page, "stop-now-confirm").innerText()));
  await shot(page, "22a-stop-confirm");
  const t0 = Date.now();
  await vis(page, "run-stop-now-confirm").click();
  console.log(ts(), "PRESSED confirm");
  for (let i = 0; i < 80; i++) {
    const c = (await tasks()).find((x) => x.title.startsWith(TITLE));
    if (c.status !== "in_progress") { console.log(ts(), `left in_progress after ${Date.now() - t0} ms:`, c.status, JSON.stringify(c.display)); break; }
    await sleep(250);
  }
  await page.waitForTimeout(4000);
  console.log(ts(), "PAGE AFTER:", clean(await page.locator("main").first().innerText()).slice(0, 1000));
  await shot(page, "22b-after-stop");
  await browser.close().catch(() => {});
})().catch((e) => { console.error(ts(), "FAILED:", e.message.split("\n")[0]); process.exit(1); });
