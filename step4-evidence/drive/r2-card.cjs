// R2: press one option on the Inbox card of a task (a paid step when it starts work, e.g. 'Continue
// (CHF N more)'): reads the card, checks the ledger has no row since the pause (PAUSE_UTC), presses the
// option whose words match <option regex>, answers a confirm step with its yes, records the press
// time, reads the card and the Inbox after, and records a session it started.
// Usage: S4_PROFILE=... S4_RUN=r2 CARD_EST=1.0 PAUSE_UTC=<iso> node r2-card.cjs <label> <task label> "<option regex>" <state key>
"use strict";
const R = require("./r2-common.cjs");
const [label, TL, OPT, KEY] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,50}$/.test(label || "") || !TL || !OPT || !/^[A-Za-z0-9_]{1,40}$/.test(KEY || "")) throw new Error("usage: r2-card.cjs <label> <task label> <option regex> <state key>");
R.run(`r2-card-${label}`, async () => {
  const st = R.readState();
  const task = TL.startsWith("title:") ? { title: TL.slice(6), id: null } : st.tasks?.[TL];
  if (!task) throw new Error(`no task ${TL}`);
  const id = R.projectOf();
  const enc = encodeURIComponent(id);
  if (process.env.CARD_EST) R.precheck(process.env.CARD_EST);
  const out = { task, option: OPT };
  if (process.env.PAUSE_UTC) {
    const rows = R.ledgerRows(process.env.PAUSE_UTC).trim().split("\n").slice(1).filter(Boolean);
    out.rows_since_pause_before_press = rows.length;
    R.log(`LEDGER rows created since the pause ${process.env.PAUSE_UTC}: ${rows.length}${rows.length ? `: ${rows.join(" || ")}` : ""}`);
  }
  const sessBefore = (await R.get(`/sessions?projectId=${enc}`)).json;
  const sb = new Set((Array.isArray(sessBefore) ? sessBefore : (sessBefore?.sessions ?? [])).map((s) => s.id));
  const { page, close } = await R.open();
  await R.goto(page, "/inbox");
  await R.sleep(3000);
  const card = page.locator('[data-testid="request"]').filter({ hasText: task.title.slice(0, 30) }).first();
  await card.waitFor({ timeout: 15000 });
  await card.scrollIntoViewIfNeeded();
  out.card_before = R.clean(await card.innerText()).slice(0, 4000);
  R.log(`CARD before: ${out.card_before}`);
  await R.both(page, `${label}-01-card`);
  const btn = card.locator('[data-testid="option"]').filter({ hasText: new RegExp(OPT) });
  if ((await btn.count()) !== 1) throw new Error(`option /${OPT}/ found ${await btn.count()} times`);
  out.button_words = R.clean(await btn.innerText());
  const l0 = R.ledgerShow();
  const t0 = Date.now();
  out.press_utc = new Date(t0).toISOString();
  await btn.click();
  R.log(`pressed "${out.button_words}" at ${out.press_utc}`);
  await R.sleep(1000);
  const pend = card.locator('[data-testid="choice-pending"]');
  if (await pend.count()) {
    out.confirm = R.clean(await pend.innerText());
    R.log(`CONFIRM step: ${out.confirm}`);
    await R.both(page, `${label}-02-confirm`);
    const yes = pend.locator('[data-testid="choice-confirm-yes"]');
    if (await yes.count()) { out.confirm_yes = R.clean(await yes.innerText()); await yes.click(); out.confirm_utc = new Date().toISOString(); R.log(`pressed "${out.confirm_yes}" at ${out.confirm_utc}`); }
  }
  for (let i = 0; i < 8; i++) {
    await R.sleep(1000);
    const w = R.clean(await page.locator('[data-testid="choice-working"]').allInnerTexts().then((a) => a.join(" | ")).catch(() => ""));
    if (w) R.log(`+${i + 1} s working line: ${w}`);
    if (!(await card.count())) { R.log(`card gone after ${i + 1} s`); break; }
  }
  out.card_after = R.clean(await card.innerText().catch(() => "(card gone)")).slice(0, 2000);
  R.log(`CARD after: ${out.card_after}`);
  await R.both(page, `${label}-03-after`);
  const sessAfter = (await R.get(`/sessions?projectId=${enc}`)).json;
  const sl = Array.isArray(sessAfter) ? sessAfter : (sessAfter?.sessions ?? []);
  const ns = sl.find((s) => !sb.has(s.id));
  out.session_id = ns?.id ?? null;
  R.log(`NEW SESSION: ${ns ? `${ns.id} ${ns.status} started ${ns.startedAt} budget ${JSON.stringify(ns.budgetCap)}` : "none"}`);
  if (ns) R.recordId("session", ns.id, `R2 ${label}`);
  R.saveJson(`${label}-card`, out);
  const s2 = R.readState();
  R.writeState({ presses: { ...(s2.presses ?? {}), [label]: { press_utc: out.press_utc, option: out.button_words, rows_since_pause_before_press: out.rows_since_pause_before_press ?? null } }, ...(ns ? { sessions: { ...(s2.sessions ?? {}), [KEY]: { id: ns.id, profile: R.PROF, started_utc: ns.startedAt, base_usd: l0.usd, base_rows: l0.rows } } } : {}) });
  await close();
});
