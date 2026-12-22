// R3b start, copied from r2-0-ready.cjs (free, no model call): read fr-4 as it is after the restart: GET /me (cap), /costs, the
// project and its tasks, /skills, /sandbox; Settings screenshot; then the Sandbox card's documented
// way round once (Check again) when it does not read Ready. Never presses 'Download the sandbox'.
// Usage: S4_PROFILE=/home/frp/fr-4 S4_RUN=r3b node r3b-0-ready.cjs <label>
"use strict";
const R = require("./r3b-common.cjs");
const [label] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,40}$/.test(label || "")) throw new Error("usage: r3b-0-ready.cjs <label>");
R.run(`r3b-0-ready-${label}`, async () => {
  const l0 = R.ledgerShow();
  const me = await R.getSave(`${label}-me`, "/me");
  R.log(`GET /me monthlyCap ${JSON.stringify(me.json?.monthlyCap ?? null)}`);
  const costs = await R.getSave(`${label}-costs`, "/costs");
  R.log(`GET /costs: ${R.clean(JSON.stringify(costs.json)).slice(0, 1500)}`);
  const pj = await R.getSave(`${label}-projects`, "/projects");
  const list = Array.isArray(pj.json) ? pj.json : (pj.json?.projects ?? []);
  R.log(`PROJECTS: ${list.map((p) => `${p.id} "${p.name}"`).join("; ")}`);
  for (const p of list) {
    const ts = await R.tasks(p.id).catch(() => []);
    R.log(`TASKS of "${p.name}" (${ts.length}): ${ts.map((t) => `${t.title.slice(0, 50)}=${t.status}`).join(" | ")}`);
  }
  const sk = await R.getSave(`${label}-skills`, "/skills");
  for (const s of sk.json?.skills ?? []) R.log(`SKILL ${s.name}: enabled ${s.enabled} usedIn "${s.usedIn}" uses ${JSON.stringify(s.uses)}`);
  let sb = (await R.getSave(`${label}-sandbox`, "/sandbox")).json;
  R.log(`GET /sandbox: state ${sb?.state} ready ${sb?.ready} engine ${sb?.engine} checkedAt ${sb?.checkedAt} reason ${sb?.reason}`);
  const { page, close } = await R.open();
  await R.goto(page, "/settings");
  await R.sleep(2500);
  const body = R.clean(await page.locator("body").innerText());
  R.log(`SETTINGS cap row: ${body.match(/Monthly spending cap.{0,200}/)?.[0] ?? "(not found)"}`);
  R.log(`SETTINGS sandbox card: ${body.match(/Sandbox \(Docker\).{0,400}/)?.[0] ?? "(not found)"}`);
  await R.both(page, `${label}-01-settings`);
  if (!sb?.ready) {
    const btn = page.locator('[data-testid="sandbox-check"]:visible').first();
    await btn.waitFor({ timeout: 15000 });
    const words = R.clean(await btn.innerText());
    if (words !== "Check again") throw new Error(`sandbox button reads "${words}", not Check again`);
    await btn.scrollIntoViewIfNeeded();
    const tp = new Date().toISOString();
    await btn.click();
    R.log(`pressed Check again at ${tp}`);
    const t0 = Date.now();
    for (;;) {
      await R.sleep(2000);
      sb = (await R.get("/sandbox")).json;
      if (sb?.checkedAt && sb.checkedAt > tp && sb.state !== "checking") break;
      if (Date.now() - t0 > 90000) break;
    }
    R.saveJson(`${label}-sandbox-after-check`, sb);
    R.log(`GET /sandbox after Check again: state ${sb?.state} ready ${sb?.ready} engine ${sb?.engine} ${sb?.engineVersion ?? ""} checkedAt ${sb?.checkedAt} reason ${sb?.reason}`);
    await R.sleep(1500);
    const b2 = R.clean(await page.locator("body").innerText());
    R.log(`SETTINGS sandbox card now: ${b2.match(/Sandbox \(Docker\).{0,400}/)?.[0] ?? "(not found)"}`);
    await R.both(page, `${label}-02-sandbox-after-check`);
  }
  const l1 = R.ledgerShow();
  if (l1.rows !== l0.rows) throw new Error(`ledger rows changed ${l0.rows} -> ${l1.rows}`);
  await close();
});
