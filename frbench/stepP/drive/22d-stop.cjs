// Step 22 watcher: when C has run for about 40 s, press Stop, Stop now, confirm (UI); measure how fast it stops.
const d0 = () => require("/home/frp/fr-p/runtime/daemon.json");
const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const P = "01a25e7f-7aa7-73df-84e2-c320a10f4daa";
const C = process.argv[2]; const AFTER = Number(process.argv[3] || 25) * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ts = () => new Date().toISOString().slice(11, 19);
async function tasks() {
  const d = d0();
  return (await fetch(`${d.url}/projects/${P}/tasks`, { headers: { Authorization: "Bearer " + d.token } })).json();
}
(async () => {
  let started = null;
  const deadline = Date.now() + 90 * 60000;
  for (;;) {
    if (Date.now() > deadline) { console.log(ts(), "STOP: C never ran for 40 s within 45 min"); process.exit(7); }
    let t; try { t = await tasks(); } catch { await sleep(3000); continue; }
    const c = t.find((x) => x.title === C);
    const running = t.filter((x) => x.status === "in_progress").map((x) => x.title);
    if (c?.status === "in_progress") { if (!started) { started = Date.now(); console.log(ts(), "C started; running:", running.join(" + ")); } }
    else if (started) { console.log(ts(), "C left in_progress before 40 s:", c?.status, JSON.stringify(c?.display)); process.exit(8); }
    if (started && Date.now() - started >= AFTER) {
      if (running.length !== 1) { console.log(ts(), "more than one task running, not stopping:", running); process.exit(9); }
      break;
    }
    await sleep(3000);
  }
  const { browser, page } = await open();
  await page.goto(new URL(`/projects/${P}`, page.url()).href);
  await page.locator(`[data-testid="run-stop"]:visible`).first().waitFor({ timeout: 15000 });
  console.log(ts(), "RUN INDICATOR:", clean(await page.locator("header").first().innerText()).slice(0, 300));
  await page.locator(`[data-testid="run-stop"]:visible`).first().click();
  await tid(page, "run-stop-menu").waitFor({ timeout: 5000 });
  console.log(ts(), "MENU:", clean(await text(page, "run-stop-menu")));
  await page.locator(`[data-testid="run-stop-now"]:visible`).first().click();
  console.log(ts(), "CONFIRM:", clean(await text(page, "stop-now-confirm")));
  await shot(page, "22a-stop-confirm");
  const t0 = Date.now();
  await page.locator(`[data-testid="run-stop-now-confirm"]:visible`).first().click();
  for (let i = 0; i < 60; i++) {
    const c = (await tasks()).find((x) => x.title === C);
    if (c.status !== "in_progress") { console.log(ts(), `C left in_progress after ${Date.now() - t0} ms:`, c.status, JSON.stringify(c.display)); break; }
    await sleep(250);
  }
  await page.waitForTimeout(3000);
  console.log(ts(), "HEADER AFTER:", clean(await page.locator("header").first().innerText()).slice(0, 300));
  console.log(ts(), "PAGE AFTER:", clean(await page.locator("main").first().innerText()).slice(0, 900));
  await shot(page, "22b-after-stop");
  await browser.close().catch(() => {});
})().catch((e) => { console.error(ts(), "FAILED:", e.message.split("\n")[0]); process.exit(1); });
