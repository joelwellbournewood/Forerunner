// R1 part B: Start for the tasks the first session could not run (the home page waited for the
// question; line 6 answered it; the first session had ended at 01:57:53Z). Overview -> 'Start
// session' -> the Start dialog: its text and figures are read (R1-02's open point), the field
// 'Note for this session (optional)' gets line 4's note again (the first session's note, consumed
// by that session: these tasks belonged to it in the plan), then Start; the notice is read and
// the dialog closed with Close.
"use strict";
const R = require("./r1-common.cjs");
const NOTE = "Every list on a page ends with the line 'Take one, leave one.'";
const EST = process.env.R1_EST || "1.0";
R.run("r1-start2", async () => {
  const st = R.readState();
  const id = st.project_id;
  const enc = encodeURIComponent(id);
  R.precheck(EST);
  const sc = await R.getSave("s2-start-check-before", `/projects/${enc}/start-check`);
  R.log(`START-CHECK runnable ${JSON.stringify(sc.json?.runnable)} later ${JSON.stringify((sc.json?.later ?? []).map((x) => x.title))} sessionBudget ${JSON.stringify(sc.json?.sessionBudget)}`);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}`);
  await R.sleep(2500);
  R.log(`OVERVIEW before Start: ${await R.mainText(page, 1500)}`);
  await R.both(page, "s2-01-overview-before");
  await R.click(page, "start-session", { expect: { visible: "start-session-dialog" } });
  await R.sleep(1500);
  const dlg = R.tid(page, "start-session-dialog");
  R.log(`START DIALOG: ${R.clean(await dlg.innerText()).slice(0, 2500)}`);
  R.log(`START budget field: "${await dlg.locator('input[name="budget"]').inputValue().catch(() => "?")}"`);
  await R.both(page, "s2-02-start-dialog");
  await dlg.locator('input[name="note"]').fill(NOTE);
  R.log(`NOTE typed: ${NOTE}`);
  await R.both(page, "s2-03-start-dialog-note");
  const l0 = R.ledgerShow();
  const t0 = Date.now();
  await R.click(page, "confirm-start-session", { expect: { visible: "start-session-notice" }, settle: 20000 });
  R.log(`START NOTICE (${((Date.now() - t0) / 1000).toFixed(1)} s): ${await R.text(page, "start-session-notice")}`);
  await R.both(page, "s2-04-start-notice");
  let sid = null;
  const open = R.tid(page, "start-session-open");
  if (await open.count()) sid = decodeURIComponent(/\/sessions\/([^/?#]+)/.exec((await open.getAttribute("href")) ?? "")?.[1] ?? "");
  if (!sid) {
    const s = (await R.get(`/sessions?projectId=${enc}`)).json;
    const sl = Array.isArray(s) ? s : (s?.sessions ?? []);
    sid = sl.find((x) => /running|starting/.test(String(x.state ?? x.status)))?.id ?? sl[0]?.id;
  }
  R.log(`SESSION 2 id ${sid}`);
  R.recordId("session", sid, "R1 part B second session (after line 6)");
  await dlg.getByRole("button", { name: "Close" }).click().catch(async () => page.keyboard.press("Escape"));
  await R.sleep(1000);
  R.writeState({ session2: { id: sid, started_utc: new Date(t0).toISOString(), note: NOTE, base_usd: l0.usd }, running: [`session ${sid}`] });
  await close();
});
