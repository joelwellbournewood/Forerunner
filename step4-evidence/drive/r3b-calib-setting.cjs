// R3b-07 (free in itself, no model call): Settings -> the 'Monthly critic calibration' row -> Change ->
// the fields (Grade the critic every month / Day of the month / Time / Budget for the run (CHF) /
// Review graded) -> Preview and apply -> the read-back -> its yes button. Logs the row before and
// after, the dialog, the read-back and the done line with UTC times. 'read' only reads the row.
// Usage: S4_RUN=r3b node r3b-calib-setting.cjs <label> read
//        S4_RUN=r3b node r3b-calib-setting.cjs <label> set <day> <HH:MM> [budget_chf]
"use strict";
const R = require("./r3b-common.cjs");
const [label, MODE, DAY, TIME, CHF] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,50}$/.test(label || "") || !/^(read|set)$/.test(MODE || "")) throw new Error("usage: r3b-calib-setting.cjs <label> read|set <day> <HH:MM> [chf]");
if (MODE === "set" && (!/^\d{1,2}$/.test(DAY || "") || !/^\d{2}:\d{2}$/.test(TIME || ""))) throw new Error("set needs <day> <HH:MM>");
function rowOf(page) {
  return page.locator('[data-testid="setting-row"][data-key$="calibration"]:visible').first();
}
async function openAdvancedIfNeeded(page) {
  if ((await rowOf(page).count()) > 0) return;
  const sum = page.locator('[data-testid="settings-advanced-summary"]:visible').first();
  if (await sum.count()) {
    await sum.click();
    R.log("opened the Advanced section (settings-advanced-summary)");
    await R.sleep(1200);
  }
}
R.run(`r3b-calib-setting-${label}`, async () => {
  const l0 = R.ledgerShow();
  const { page, close } = await R.open();
  await R.goto(page, "/settings");
  await R.sleep(3000);
  await openAdvancedIfNeeded(page);
  const row = rowOf(page);
  await row.waitFor({ timeout: 20000 });
  await row.scrollIntoViewIfNeeded();
  const out = { mode: MODE, day: DAY ?? null, time: TIME ?? null, chf: CHF ?? null, data_key: await row.getAttribute("data-key") };
  out.before = R.clean(await row.innerText());
  R.log(`ROW BEFORE (${out.data_key}): ${out.before}`);
  await R.both(page, `${label}-01-row`);
  if (MODE === "set") {
    await row.locator('[data-testid="setting-change"]').click();
    const dlg = R.openDialog(page);
    await dlg.locator('[data-testid="setting-fields"]').waitFor({ timeout: 10000 });
    out.dialog = R.clean(await dlg.innerText()).slice(0, 2000);
    R.log(`CHANGE DIALOG: ${out.dialog}`);
    const en = dlg.locator('[data-testid="setting-field-enabled"]');
    if (!(await en.isChecked())) await en.check();
    await dlg.locator('[data-testid="setting-field-day"]').fill(String(Number(DAY)));
    await dlg.locator('[data-testid="setting-field-time"]').fill(TIME);
    if (CHF) await dlg.locator('[data-testid="setting-field-budget_chf"]').fill(CHF);
    out.fields = {
      enabled: await en.isChecked(),
      day: await dlg.locator('[data-testid="setting-field-day"]').inputValue(),
      time: await dlg.locator('[data-testid="setting-field-time"]').inputValue(),
      budget_chf: await dlg.locator('[data-testid="setting-field-budget_chf"]').inputValue(),
      tier: await dlg.locator('[data-testid="setting-field-tier"]').inputValue().catch(() => "?"),
    };
    R.log(`FIELDS: ${JSON.stringify(out.fields)}`);
    await R.both(page, `${label}-02-typed`);
    const t0 = Date.now();
    out.apply_utc = new Date(t0).toISOString();
    await R.tid(page, "setting-apply").click();
    await R.waitFor(page, async (p) => (await R.vis(p, "command-pending").count()) > 0 || (await R.vis(p, "command-done").count()) > 0, 60000);
    if ((await R.vis(page, "command-pending").count()) > 0) {
      out.readback = await R.text(page, "command-pending");
      out.yes_button = await R.text(page, "command-yes").catch(() => "");
      R.log(`READ-BACK after ${Date.now() - t0} ms: ${out.readback} | yes button "${out.yes_button}"`);
      await R.both(page, `${label}-03-readback`);
      out.yes_utc = new Date().toISOString();
      await R.click(page, "command-yes", { expect: async (p) => (await R.vis(p, "command-done").count()) > 0 || (await R.vis(p, "command-failed").count()) > 0 || (await R.vis(p, "command-error").count()) > 0, settle: 30000 });
    }
    out.done_utc = new Date().toISOString();
    out.after_answer = (await R.text(page, "command-done").catch(() => "")) || (await R.text(page, "command-failed").catch(() => "")) || (await R.text(page, "command-error").catch(() => ""));
    R.log(`AFTER ANSWER: ${out.after_answer}`);
    await R.both(page, `${label}-04-answered`);
    await R.tid(page, "command-close").click().catch(() => page.keyboard.press("Escape"));
    await page.reload();
    await R.sleep(3000);
    await openAdvancedIfNeeded(page);
    const row2 = rowOf(page);
    await row2.waitFor({ timeout: 20000 });
    await row2.scrollIntoViewIfNeeded();
    out.after = R.clean(await row2.innerText());
    R.log(`ROW AFTER: ${out.after}`);
    await R.both(page, `${label}-05-row-after`);
  }
  R.saveJson(`${label}-calib-setting`, out);
  const l1 = R.ledgerShow();
  if (l1.rows !== l0.rows) R.log(`NOTE: ledger rows changed ${l0.rows} -> ${l1.rows} during the settings step (something else ran)`);
  await close();
});
