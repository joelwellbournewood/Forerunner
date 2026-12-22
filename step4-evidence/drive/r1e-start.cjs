// R1 part E (R1-00): Overview 'Start session' on the watch-check project -> the dialog read -> Start.
// Then waits (state, not sleep) until the session ends, logging each change of the task statuses.
// Usage: node r1e-start.cjs <key> [est_usd]
"use strict";
const E = require("./r1e-common.cjs");
const [key, est] = process.argv.slice(2);
if (!/^[a-z0-9-]{2,20}$/.test(key || "")) throw new Error("usage: r1e-start.cjs <key> [est]");
E.run(`r1e-start-${key}`, async () => {
  const id = E.projectE();
  const enc = encodeURIComponent(id);
  E.precheck(est || "0.2");
  const { page, close } = await E.open();
  await E.goto(page, `/projects/${enc}`);
  await E.sleep(2000);
  await E.click(page, "start-session", { expect: { visible: "start-session-dialog" } });
  await E.sleep(1500);
  const sd = E.tid(page, "start-session-dialog");
  E.log(`START DIALOG: ${E.clean(await sd.innerText()).slice(0, 1500)}`);
  await E.both(page, `e-${key}-start-dialog`);
  const l0 = E.ledgerShow();
  const t0 = Date.now();
  await E.click(page, "confirm-start-session", { expect: { visible: "start-session-notice" }, settle: 20000 });
  E.log(`START NOTICE: ${await E.text(page, "start-session-notice")}`);
  let sid = null;
  const open = E.tid(page, "start-session-open");
  if (await open.count()) sid = decodeURIComponent(/\/sessions\/([^/?#]+)/.exec((await open.getAttribute("href")) ?? "")?.[1] ?? "");
  await sd.locator("button", { hasText: /^Close$/ }).last().click({ timeout: 3000 }).catch(async () => page.keyboard.press("Escape"));
  E.log(`SESSION ${sid} started ${new Date(t0).toISOString()}`);
  if (sid) E.recordId("session", sid, `R1 part E ${key}`);
  const ss = { ...(E.partE().sessions ?? {}) };
  ss[key] = { id: sid, started_utc: new Date(t0).toISOString(), base_usd: l0.usd };
  E.setE({ sessions: ss });
  let last = "";
  for (;;) {
    const ts = await E.tasks(id).catch(() => []);
    const s = sid ? (await E.get(`/sessions/${encodeURIComponent(sid)}`)).json : null;
    const st = s?.session ?? s;
    const now = `session ${st?.status ?? st?.state} | ${ts.map((t) => `${t.title.slice(0, 40)}: ${t.status} (${t.display?.label ?? ""})`).join("; ")}`;
    if (now !== last) { E.log(`+${((Date.now() - t0) / 1000).toFixed(0)} s ${now}`); last = now; }
    if (/completed|ended|stopped|failed|interrupted|killed/.test(String(st?.status ?? st?.state))) { E.log(`SESSION ENDED: ${st?.status ?? st?.state} at ${new Date().toISOString()} summary ${E.clean(JSON.stringify(st?.summary ?? st?.outcome ?? st?.result ?? null)).slice(0, 600)}`); break; }
    if (require("node:fs").existsSync("/tmp/frbench/step4/logs/r1/watch-stop.flag")) { E.log("WATCH FLAG: spend passed 1.5x the estimate"); break; }
    if (Date.now() - t0 > 900000) { E.log("TIMEOUT 15 min"); break; }
    await E.sleep(2000);
  }
  ss[key] = { ...ss[key], ended_utc: new Date().toISOString() };
  E.setE({ sessions: ss });
  await E.goto(page, `/sessions/${encodeURIComponent(sid)}`);
  await E.sleep(2500);
  E.log(`SESSION PAGE: ${await E.mainText(page, 3000)}`);
  await E.both(page, `e-${key}-session-page`);
  if (sid) {
    E.saveJson(`e-${key}-session`, (await E.get(`/sessions/${encodeURIComponent(sid)}`)).json);
    E.saveJson(`e-${key}-session-log`, (await E.get(`/sessions/${encodeURIComponent(sid)}/events?afterSeq=0`)).json);
  }
  E.folderState(`after-${key}`);
  const l1 = E.ledgerShow();
  E.log(`ledger USD ${l0.usd} -> ${l1.usd} (rows ${l0.rows} -> ${l1.rows})`);
  await close();
});
