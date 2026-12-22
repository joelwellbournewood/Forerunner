// R1 part D: a plain Start from the Overview (Start session -> the dialog read -> optional note from
// NOTE -> Start), recorded as partD_sessions[<key>]. Usage: node r1-startd.cjs <key>  (EST, NOTE env)
"use strict";
const R = require("./r1-common.cjs");
const key = process.argv[2];
if (!/^[a-z0-9-]{2,20}$/.test(key || "")) throw new Error("usage: r1-startd.cjs <key>");
R.run(`r1-startd-${key}`, async () => {
  const st = R.readState();
  const enc = encodeURIComponent(st.project_id);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}`);
  await R.sleep(2000);
  R.precheck(process.env.EST || "0.1");
  await R.click(page, "start-session", { expect: { visible: "start-session-dialog" } });
  await R.sleep(1500);
  const sd = R.tid(page, "start-session-dialog");
  R.log(`START DIALOG: ${R.clean(await sd.innerText()).slice(0, 1500)}`);
  if (process.env.NOTE) { await sd.locator('input[name="note"]').fill(process.env.NOTE); R.log(`NOTE typed: ${process.env.NOTE}`); }
  await R.both(page, `${key}-start-dialog`);
  const l0 = R.ledgerShow();
  const t0 = Date.now();
  await R.click(page, "confirm-start-session", { expect: { visible: "start-session-notice" }, settle: 20000 });
  R.log(`START NOTICE: ${await R.text(page, "start-session-notice")}`);
  let sid = null;
  const open = R.tid(page, "start-session-open");
  if (await open.count()) sid = decodeURIComponent(/\/sessions\/([^/?#]+)/.exec((await open.getAttribute("href")) ?? "")?.[1] ?? "");
  await sd.locator("button", { hasText: /^Close$/ }).last().click({ timeout: 3000 }).catch(async () => page.keyboard.press("Escape"));
  R.log(`SESSION ${sid}`);
  R.recordId("session", sid, `R1 part D ${key}`);
  const s2 = { ...(R.readState().partD_sessions ?? {}) };
  s2[key] = { id: sid, started_utc: new Date(t0).toISOString(), note: process.env.NOTE || null, base_usd: l0.usd };
  R.writeState({ partD_sessions: s2, running: [`session ${sid}`] });
  await close();
});
