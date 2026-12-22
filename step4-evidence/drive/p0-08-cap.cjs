// Step 4 R0-08 (paid profile /home/frp/fr-4, run r0; copied from r-04-cap.cjs with labels cap-* and the probe words checked): Settings -> Basics -> "Monthly spending cap" -> Change -> CHF 40
// -> Preview and apply -> Yes; Undo of the lowering must ask to confirm on this device (No);
// the zero-cost raise probe: Change -> CHF 60 -> read the dialog -> No. The cap must read
// CHF 40 after. No model call: settings commands only.
for (const n of Object.keys(process.env)) if (/^(FORERUNNER_ANTHROPIC|FORERUNNER_TEST|ANTHROPIC|GH_TOKEN|GITHUB_TOKEN)/.test(n)) delete process.env[n];
const C = require("./r-common.cjs");
if (C.PROFILE !== "/home/frp/fr-4") { console.error("REFUSED: p0-08 runs on /home/frp/fr-4 only"); process.exit(2); }
const LABEL = "Monthly spending cap";
const row = (page) => page.locator('[data-testid="setting-row"]:visible', { hasText: LABEL }).first();
async function openChange(page) {
  await C.goto(page, "/settings");
  await C.waitVisible(page, "settings-basics", { timeout: 20000 });
  await row(page).waitFor({ timeout: 15000 });
  C.log(`ROW: ${C.clean(await row(page).innerText())}`);
  await row(page).locator('[data-testid="setting-change"]').click();
  await C.waitVisible(page, "setting-value", { timeout: 10000 });
  return C.openDialog(page);
}
async function dialogText(page) {
  return C.clean(await C.openDialog(page).innerText());
}
C.run("p0-08-cap", async () => {
  const { page, close } = await C.open();
  const led0 = C.ledger();
  const me0 = await C.get("/me");
  C.log(`GET /me monthlyCap before: ${JSON.stringify(me0.json?.monthlyCap)}`);
  // 1. Lower to CHF 40.
  let dlg = await openChange(page);
  C.log(`CHANGE DIALOG: ${(await dialogText(page)).slice(0, 700)}`);
  await C.tid(dlg, "setting-value").fill("40");
  await C.both(page, "cap-01-typed-40");
  await C.click(page, "setting-apply", { expect: { visible: "command-pending" } });
  const pend = await C.text(page, "command-pending");
  C.log(`CAP 40 READBACK (decision ${await C.tid(page, "command-pending").getAttribute("data-decision")}): ${pend}`);
  C.log(`CAP 40 yes button: "${await C.text(page, "command-yes")}"`);
  await C.both(page, "cap-02-40-readback");
  await C.click(page, "command-yes", { expect: { visible: "command-done" } });
  C.log(`CAP 40 DONE: ${await C.text(page, "command-done")}`);
  await C.both(page, "cap-03-40-done");
  // 2. Undo of the lowering (a raise back to CHF 150) must ask to confirm on this device; No.
  if (await C.vis(page, "command-undo").count()) {
    await C.tid(page, "command-undo").click();
    const asked = await C.waitFor(page, { visible: "command-pending" }, 10000);
    if (asked) {
      C.log(`UNDO asks (decision ${await C.tid(page, "command-pending").getAttribute("data-decision")}): ${await C.text(page, "command-pending")}`);
      C.log(`UNDO needs-device line: "${await C.text(page, "needs-device")}" | button: "${await C.text(page, "command-yes")}"`);
      await C.both(page, "cap-04-undo-asks");
      await C.click(page, "command-no", { expect: { visible: "command-cancelled" } });
      C.log(`UNDO answered No: ${await C.text(page, "command-cancelled")}`);
    } else {
      C.log(`UNDO DID NOT ASK: ${await C.text(page, "setting-undone").catch(() => "")} | ${await dialogText(page)}`);
      await C.both(page, "cap-04-undo-no-ask");
    }
  } else C.log("no Undo button on the done card");
  await C.tid(page, "command-close").click().catch(() => page.keyboard.press("Escape"));
  // 3. The row after a reload.
  await page.reload();
  await row(page).waitFor({ timeout: 15000 });
  const after = C.clean(await row(page).innerText());
  C.log(`ROW AFTER: ${after}`);
  if (!/CHF 40\.00/.test(after)) throw new Error(`the cap does not read CHF 40.00 after: ${after}`);
  await C.both(page, "cap-05-row-40");
  // 4. The raise probe: CHF 60 -> read -> No.
  dlg = await openChange(page);
  await C.tid(dlg, "setting-value").fill("60");
  await C.click(page, "setting-apply", { expect: { visible: "command-pending" } });
  C.log(`PROBE 60 (decision ${await C.tid(page, "command-pending").getAttribute("data-decision")}): ${await C.text(page, "command-pending")}`);
  C.log(`PROBE needs-device line: "${await C.text(page, "needs-device")}"`);
  C.log(`PROBE yes button: "${await C.text(page, "command-yes")}"`);
  {
    const words = C.clean(await C.text(page, "command-pending")) + " " + C.clean(await C.text(page, "needs-device").catch(() => ""));
    const yes = C.clean(await C.text(page, "command-yes"));
    C.log(`PROBE words have 'High risk: confirmation in the app on a paired device. This desktop counts as one': ${/High risk: confirmation in the app on a paired device\. This desktop counts as one/.test(words)}; button is exactly 'Confirm on this device': ${yes === "Confirm on this device"}`);
  }
  await C.both(page, "cap-raise-dialog");
  await C.click(page, "command-no", { expect: { visible: "command-cancelled" } });
  C.log(`PROBE answered No: ${await C.text(page, "command-cancelled")}`);
  await C.tid(page, "command-close").click().catch(() => page.keyboard.press("Escape"));
  await page.reload();
  await row(page).waitFor({ timeout: 15000 });
  const final = C.clean(await row(page).innerText());
  C.log(`ROW FINAL: ${final}`);
  if (!/CHF 40\.00/.test(final)) throw new Error(`the cap does not read CHF 40.00 after the probe: ${final}`);
  const me = await C.get("/me");
  C.log(`GET /me monthlyCap: ${JSON.stringify(me.json?.monthlyCap)}`);
  await C.both(page, "cap-07-final");
  await C.stepApi("08-cap");
  const led1 = C.ledger();
  if (led1.rows !== led0.rows) throw new Error(`ledger rows changed ${led0.rows} -> ${led1.rows}`);
  await close();
});
