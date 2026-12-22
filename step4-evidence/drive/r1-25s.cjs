// R1 line 25: Settings 'Merge automatically after review' on, the person's way: Overview
// "Merging: you press Merge · Change" -> Settings row -> Change -> select -> Preview and apply ->
// the read-back -> yes; then the row after a reload and the Overview's merge line.
"use strict";
const R = require("./r1-common.cjs");
R.run("r1-25s", async () => {
  const st = R.readState();
  const enc = encodeURIComponent(st.project_id);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}`);
  await R.tid(page, "merge-mode-change").waitFor({ timeout: 20000 });
  await R.tid(page, "merge-mode-change").click();
  await R.sleep(2500);
  R.log(`URL after Change: ${page.url().replace(/^https?:\/\/[^/]+/, "")}`);
  const keys = await page.locator('[data-testid="setting-row"]').evaluateAll((rs) => rs.map((r) => r.getAttribute("data-key")));
  R.log(`setting rows: ${keys.join(", ")}`);
  const row = page.locator('[data-testid="setting-row"][data-key*="merge_mode"]:visible').first();
  await row.waitFor({ timeout: 15000 });
  await row.scrollIntoViewIfNeeded();
  R.log(`MERGE ROW: ${R.clean(await row.innerText())}`);
  await R.both(page, "l25s-01-row");
  await row.locator('[data-testid="setting-change"]').click();
  await R.tid(page, "setting-value").waitFor({ timeout: 10000 });
  const dlg = R.openDialog(page);
  R.log(`CHANGE DIALOG: ${R.clean(await dlg.innerText()).slice(0, 900)}`);
  await R.tid(dlg, "setting-value").selectOption("after_review");
  await R.both(page, "l25s-02-picked");
  const t0 = Date.now();
  await R.tid(page, "setting-apply").click();
  await R.tid(page, "command-pending").waitFor({ timeout: 45000 });
  R.log(`READ-BACK after ${Date.now() - t0} ms (decision ${await R.tid(page, "command-pending").getAttribute("data-decision")}): ${await R.text(page, "command-pending")}`);
  R.log(`yes button: "${await R.text(page, "command-yes")}"`);
  await R.both(page, "l25s-03-readback");
  await R.click(page, "command-yes", { expect: { visible: "command-done" } });
  R.log(`DONE: ${await R.text(page, "command-done")}`);
  R.log(`merge mode on at ${new Date().toISOString()}`);
  await R.both(page, "l25s-04-done");
  await R.tid(page, "command-close").click().catch(() => page.keyboard.press("Escape"));
  await page.reload();
  await row.waitFor({ timeout: 15000 });
  R.log(`MERGE ROW AFTER: ${R.clean(await row.innerText())}`);
  await R.goto(page, `/projects/${enc}`);
  await R.tid(page, "merge-mode").waitFor({ timeout: 20000 });
  R.log(`OVERVIEW: ${await R.text(page, "merge-mode")}`);
  await R.both(page, "l25s-05-overview");
  R.writeState({ merge_mode: { value: "after_review", set_utc: new Date().toISOString() } });
  await close();
});
