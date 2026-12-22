// R1 part E step 0 (free): the window answers, the Settings sandbox card, GET /health, projects.
"use strict";
const E = require("./r1e-common.cjs");
E.run("r1e-0-ready", async () => {
  const l = E.ledgerShow();
  const h = await E.getSave("e0-health", "/health");
  E.log(`GET /health: ${E.clean(JSON.stringify(h.json)).slice(0, 1200)}`);
  const sb = await E.getSave("e0-sandbox", "/sandbox");
  E.log(`GET /sandbox: ${E.clean(JSON.stringify(sb.json)).slice(0, 1200)}`);
  const pj = await E.getSave("e0-projects", "/projects");
  E.log(`GET /projects: ${E.clean(JSON.stringify((pj.json?.projects ?? pj.json ?? []).map?.((p) => ({ id: p.id, name: p.name, repos: p.repos })) ?? pj.json)).slice(0, 800)}`);
  const { page, close } = await E.open();
  await E.goto(page, "/");
  await E.sleep(2500);
  E.log(`HOME: ${await E.mainText(page, 1200)}`);
  await E.both(page, "e0-01-home");
  await E.goto(page, "/settings");
  await E.sleep(3000);
  const body = E.clean(await page.locator("body").innerText());
  E.log(`SETTINGS sandbox card: ${body.match(/Sandbox \(Docker\).{0,500}/)?.[0] ?? "(sandbox card text not found)"}`);
  E.log(`SETTINGS cap row: ${body.match(/Monthly spending cap.{0,200}/)?.[0] ?? "(cap row not found)"}`);
  const sbx = page.getByText("Sandbox (Docker)").first();
  if (await sbx.count()) { await sbx.scrollIntoViewIfNeeded().catch(() => {}); await E.sleep(800); }
  await E.both(page, "e0-02-settings-sandbox");
  E.log(`ledger rows ${l.rows}`);
  await close();
});
