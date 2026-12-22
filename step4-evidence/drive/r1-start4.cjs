// R1 part C: Start session 4 (Overview -> Start session -> the Start dialog; its text and figures are
// read). Line 4's note is typed again in 'Note for this session (optional)' (as part B did for
// session 2): the books redo and the how-to redo were line 4's tasks. Then Start; the notice is
// read and the dialog closed with Close.
"use strict";
const R = require("./r1-common.cjs");
const NOTE = "Every list on a page ends with the line 'Take one, leave one.'";
const EST = process.env.R1_EST || "1.6";
R.run("r1-start4", async () => {
  const st = R.readState();
  const id = st.project_id;
  const enc = encodeURIComponent(id);
  R.precheck(EST);
  const sc = await R.getSave("s4-start-check-before", `/projects/${enc}/start-check`);
  R.log(`START-CHECK runnable ${JSON.stringify(sc.json?.runnable)} later ${JSON.stringify((sc.json?.later ?? []).map((x) => x.title))} sessionBudget ${JSON.stringify(sc.json?.sessionBudget)}`);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}`);
  await R.sleep(2500);
  R.log(`OVERVIEW before Start: ${await R.mainText(page, 1500)}`);
  await R.both(page, "s4-01-overview-before");
  await R.click(page, "start-session", { expect: { visible: "start-session-dialog" } });
  await R.sleep(1500);
  const dlg = R.tid(page, "start-session-dialog");
  R.log(`START DIALOG: ${R.clean(await dlg.innerText()).slice(0, 2500)}`);
  R.log(`START budget field: "${await dlg.locator('input[name="budget"]').inputValue().catch(() => "?")}"`);
  await R.both(page, "s4-02-start-dialog");
  await dlg.locator('input[name="note"]').fill(NOTE);
  R.log(`NOTE typed: ${NOTE}`);
  await R.both(page, "s4-03-start-dialog-note");
  const l0 = R.ledgerShow();
  const t0 = Date.now();
  await R.click(page, "confirm-start-session", { expect: { visible: "start-session-notice" }, settle: 20000 });
  R.log(`START NOTICE (${((Date.now() - t0) / 1000).toFixed(1)} s): ${await R.text(page, "start-session-notice")}`);
  await R.both(page, "s4-04-start-notice");
  let sid = null;
  const open = R.tid(page, "start-session-open");
  if (await open.count()) sid = decodeURIComponent(/\/sessions\/([^/?#]+)/.exec((await open.getAttribute("href")) ?? "")?.[1] ?? "");
  if (!sid) {
    const s = (await R.get(`/sessions?projectId=${enc}`)).json;
    const sl = Array.isArray(s) ? s : (s?.sessions ?? []);
    sid = sl.find((x) => /running|starting/.test(String(x.state ?? x.status)))?.id ?? sl[0]?.id;
  }
  R.log(`SESSION 4 id ${sid}`);
  R.recordId("session", sid, "R1 part C fourth session (books try again, footer cancel retry, how-to with sign-off)");
  await dlg.getByRole("button", { name: "Close" }).click().catch(async () => page.keyboard.press("Escape"));
  await R.sleep(1000);
  R.writeState({ session4: { id: sid, started_utc: new Date(t0).toISOString(), note: NOTE, base_usd: l0.usd }, running: [`session ${sid}`] });
  await close();
});
