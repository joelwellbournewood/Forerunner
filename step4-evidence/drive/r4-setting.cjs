// R4 (copied from r2-setting.cjs): read or change one Settings row the person's way (free, no model call): Settings -> the row
// (data-key, and the scope badge's name when given) -> Change -> value -> Preview and apply -> the
// read-back -> its yes button ('Yes' or 'Confirm on this device'), or No with mode 'probe'.
// Logs the row before/after, the dialog, the read-back, the decision, the needs-device line, the
// yes button's words, the done line and the press times (UTC). The ledger must not move.
// Usage: node r4-setting.cjs <label> <key e.g. project.push_unfinished_work|human.monthly_cap> <scope name|-> read
//        node r4-setting.cjs <label> <key> <scope|-> set <value>      (select: option value; input: typed)
//        node r4-setting.cjs <label> <key> <scope|-> probe <value>    (read the read-back, press No)
"use strict";
const R = require("./r4-common.cjs");
const [label, KEY, SCOPE, MODE, VALUE] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,50}$/.test(label || "") || !/^[a-z_.]+$/.test(KEY || "") || !SCOPE || !/^(read|set|probe)$/.test(MODE || "")) throw new Error("usage: r4-setting.cjs <label> <key> <scope|-> read|set|probe [value]");
function rowOf(page) {
  let row = page.locator(`[data-testid="setting-row"][data-key="${KEY}"]:visible`);
  if (SCOPE !== "-") row = row.filter({ has: page.locator('[data-testid="setting-scope"]', { hasText: new RegExp(`^\\s*${SCOPE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`) }) });
  return row.first();
}
// Rows in "Other settings" sit inside the closed Advanced section: open it as a person does.
async function openAdvancedIfNeeded(page) {
  if ((await rowOf(page).count()) > 0) return;
  const sum = page.locator('[data-testid="settings-advanced-summary"]:visible').first();
  if (await sum.count()) {
    await sum.click();
    R.log("opened the Advanced section (settings-advanced-summary)");
    await R.sleep(1200);
  }
}
R.run(`r4-setting-${label}`, async () => {
  const l0 = R.ledgerShow();
  const { page, close } = await R.open();
  await R.goto(page, "/settings");
  await R.waitVisible(page, "settings-basics", { timeout: 20000 }).catch(() => {});
  await R.sleep(2500);
  await openAdvancedIfNeeded(page);
  const row = rowOf(page);
  await row.waitFor({ timeout: 20000 });
  await row.scrollIntoViewIfNeeded();
  const before = R.clean(await row.innerText());
  R.log(`ROW BEFORE (${KEY}, ${SCOPE}): ${before}`);
  await R.both(page, `${label}-01-row`);
  const out = { key: KEY, scope: SCOPE, mode: MODE, value: VALUE ?? null, before };
  if (MODE !== "read") {
    await row.locator('[data-testid="setting-change"]').click();
    await R.tid(page, "setting-value").waitFor({ timeout: 10000 });
    const dlg = R.openDialog(page);
    out.dialog = R.clean(await dlg.innerText()).slice(0, 1500);
    R.log(`CHANGE DIALOG: ${out.dialog}`);
    const field = R.tid(dlg, "setting-value");
    const tag = await field.evaluate((el) => el.tagName.toLowerCase());
    if (tag === "select") {
      const opts = await field.locator("option").evaluateAll((os) => os.map((o) => ({ value: o.value, label: (o.textContent || "").trim() })));
      R.log(`select options: ${JSON.stringify(opts)}`);
      const hit = opts.find((o) => o.value === VALUE) ?? opts.find((o) => o.label.toLowerCase() === String(VALUE).toLowerCase());
      if (!hit) throw new Error(`no option ${VALUE}`);
      await field.selectOption(hit.value);
    }
    else await field.fill(VALUE);
    await R.both(page, `${label}-02-typed`);
    const t0 = Date.now();
    out.apply_utc = new Date(t0).toISOString();
    await R.tid(page, "setting-apply").click();
    await R.waitFor(page, async (p) => (await R.vis(p, "command-pending").count()) > 0 || (await R.vis(p, "command-done").count()) > 0, 60000);
    out.readback_ms = Date.now() - t0;
    if ((await R.vis(page, "command-pending").count()) === 0) {
      out.applied_without_readback = true;
      out.after_answer = await R.text(page, "command-done").catch(() => "");
      R.log(`APPLIED WITHOUT A READ-BACK after ${out.readback_ms} ms: ${out.after_answer} | dialog: ${R.clean(await R.openDialog(page).innerText().catch(() => "")).slice(0, 800)}`);
      await R.both(page, `${label}-03-done-no-readback`);
      R.saveJson(`${label}-setting`, out);
      await R.tid(page, "command-close").click().catch(() => page.keyboard.press("Escape"));
      await close();
      return;
    }
    out.decision = await R.tid(page, "command-pending").getAttribute("data-decision");
    out.readback = await R.text(page, "command-pending");
    out.needs_device = await R.text(page, "needs-device").catch(() => "");
    out.yes_button = await R.text(page, "command-yes").catch(() => "");
    R.log(`READ-BACK after ${out.readback_ms} ms (decision ${out.decision}): ${out.readback}`);
    R.log(`needs-device: "${out.needs_device}" | yes button: "${out.yes_button}"`);
    await R.both(page, `${label}-03-readback`);
    if (MODE === "probe") {
      await R.click(page, "command-no", { expect: { visible: "command-cancelled" } });
      out.answer = "No";
      out.after_answer = await R.text(page, "command-cancelled");
    } else {
      out.yes_utc = new Date().toISOString();
      await R.click(page, "command-yes", { expect: async (p) => (await R.vis(p, "command-done").count()) > 0 || (await R.vis(p, "command-failed").count()) > 0 || (await R.vis(p, "command-error").count()) > 0, settle: 30000 });
      out.answer = out.yes_button;
      out.done_utc = new Date().toISOString();
      out.after_answer = (await R.text(page, "command-done").catch(() => "")) || (await R.text(page, "command-failed").catch(() => "")) || (await R.text(page, "command-error").catch(() => "")) || R.clean(await R.openDialog(page).innerText().catch(() => "")).slice(0, 800);
    }
    R.log(`AFTER ANSWER (${out.answer}): ${out.after_answer}`);
    await R.both(page, `${label}-04-answered`);
    await R.tid(page, "command-close").click().catch(() => page.keyboard.press("Escape"));
    await page.reload();
    await R.sleep(2500);
    await openAdvancedIfNeeded(page);
    const row2 = rowOf(page);
    await row2.waitFor({ timeout: 20000 });
    await row2.scrollIntoViewIfNeeded();
    out.after = R.clean(await row2.innerText());
    R.log(`ROW AFTER: ${out.after}`);
    await R.both(page, `${label}-05-row-after`);
  }
  R.saveJson(`${label}-setting`, out);
  const l1 = R.ledgerShow();
  if (l1.rows !== l0.rows) R.log(`NOTE: ledger rows changed ${l0.rows} -> ${l1.rows} during the settings step (something else ran)`);
  await close();
});
