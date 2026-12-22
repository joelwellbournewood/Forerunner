// R4 (copied from r3b-start.cjs, itself copied from r2-start.cjs): Start session the person's way (Overview -> Start session -> the Start dialog): reads the dialog
// (text, the 'Session budget (CHF)' field and its hint), optionally empties the budget field
// (START_EMPTY=1, R2-05/R2-06), presses Start, reads the notice, keeps the POST /sessions answer
// from the page's network (its sentence), closes the dialog with Close (check 23) and records the
// session. A paid step: precheck with START_EST (the item's cost_usd).
// Usage: S4_PROFILE=... S4_RUN=r4 S4_PKEY=<key> START_EST=0.2 node r4-start.cjs <label> <state key>
"use strict";
const R = require("./r4-common.cjs");
const [label, KEY] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,50}$/.test(label || "") || !/^[A-Za-z0-9_]{1,40}$/.test(KEY || "")) throw new Error("usage: r4-start.cjs <label> <state key>");
const EST = process.env.START_EST || "unknown";
R.run(`r4-start-${label}`, async () => {
  const id = R.projectOf();
  const enc = encodeURIComponent(id);
  const RO = process.env.START_READONLY === "1";
  if (!RO) R.precheck(EST);
  const sc = await R.getSave(`${label}-start-check`, `/projects/${enc}/start-check`);
  R.log(`START-CHECK runnable ${JSON.stringify((sc.json?.runnable ?? []).map((x) => x.title ?? x))} sessionBudget ${JSON.stringify(sc.json?.sessionBudget)} monthLeft ${JSON.stringify(sc.json?.monthLeft)}`);
  const { page, close } = await R.open();
  const answers = [];
  page.on("response", async (resp) => {
    try {
      const u = new URL(resp.url());
      if (resp.request().method() === "POST" && /\/sessions$/.test(u.pathname)) {
        const body = await resp.text();
        answers.push({ status: resp.status(), body: R.scrub(body).slice(0, 4000), at: new Date().toISOString() });
      }
    } catch {}
  });
  await R.goto(page, `/projects/${enc}`);
  await R.sleep(2500);
  R.log(`OVERVIEW before Start: ${await R.mainText(page, 1500)}`);
  await R.both(page, `${label}-01-overview`);
  const dialogOpened = new Date().toISOString();
  await R.click(page, "start-session", { expect: { visible: "start-session-dialog" } });
  await R.sleep(2000);
  const dlg = R.tid(page, "start-session-dialog");
  const dtext = R.clean(await dlg.innerText());
  R.log(`START DIALOG: ${dtext.slice(0, 3000)}`);
  const field = dlg.locator('input[name="budget"]');
  const filled = await field.inputValue().catch(() => "?");
  R.log(`START budget field: "${filled}"`);
  await R.both(page, `${label}-02-dialog`);
  const out = { dialog: dtext.slice(0, 4000), budget_field: filled, dialog_opened_utc: dialogOpened };
  if (process.env.START_EMPTY === "1") {
    await field.fill("");
    await R.sleep(800);
    out.dialog_after_empty = R.clean(await dlg.innerText()).slice(0, 4000);
    R.log(`START DIALOG after emptying the field: ${out.dialog_after_empty.slice(0, 3000)}`);
    const startBtn = R.tid(page, "confirm-start-session");
    out.start_enabled = await startBtn.isEnabled();
    R.log(`Start enabled: ${out.start_enabled}`);
    await R.both(page, `${label}-03-dialog-emptied`);
  }
  if (RO) {
    out.readonly = true;
    out.dialog_opened_utc = dialogOpened;
    await dlg.getByRole("button", { name: "Cancel" }).click().catch(async () => page.keyboard.press("Escape"));
    await R.sleep(800);
    R.log(`read only: dialog opened ${dialogOpened}, closed with Cancel at ${new Date().toISOString()}`);
    R.saveJson(`${label}-start-readonly`, out);
    const st0 = R.readState();
    R.writeState({ last_start_dialog: { ...(st0.last_start_dialog ?? {}), [R.PROF]: dialogOpened } });
    await close();
    return;
  }
  const l0 = R.ledgerShow();
  const t0 = Date.now();
  out.start_utc = new Date(t0).toISOString();
  await R.click(page, "confirm-start-session", { expect: { visible: "start-session-notice" }, settle: 30000 });
  out.notice = await R.text(page, "start-session-notice");
  R.log(`START NOTICE (${((Date.now() - t0) / 1000).toFixed(1)} s): ${out.notice}`);
  await R.both(page, `${label}-04-notice`);
  let sid = null;
  const openLink = R.tid(page, "start-session-open");
  if (await openLink.count()) sid = decodeURIComponent(/\/sessions\/([^/?#]+)/.exec((await openLink.getAttribute("href")) ?? "")?.[1] ?? "");
  if (!sid) {
    const s = (await R.get(`/sessions?projectId=${enc}`)).json;
    const sl = Array.isArray(s) ? s : (s?.sessions ?? []);
    sid = sl.find((x) => /running|starting/.test(String(x.state ?? x.status)))?.id ?? sl[0]?.id;
  }
  out.session_id = sid;
  await R.sleep(1500);
  out.post_sessions = answers;
  R.log(`POST /sessions answers: ${JSON.stringify(answers).slice(0, 2500)}`);
  R.log(`SESSION id ${sid}`);
  R.recordId("session", sid, `R4 ${label}`);
  await dlg.getByRole("button", { name: "Close" }).click().catch(async () => page.keyboard.press("Escape"));
  await R.sleep(800);
  R.saveJson(`${label}-start`, out);
  const st = R.readState();
  R.writeState({ sessions: { ...(st.sessions ?? {}), [KEY]: { id: sid, project: id, started_utc: out.start_utc, base_usd: l0.usd, base_rows: l0.rows } }, running: [`session ${sid} (${R.PROF})`] });
  await close();
});
