// After the gone mark: press Redo on the row as the person does, then open the Start dialog.
"use strict";
const path = require("node:path");
const R = require(path.join(process.env.REPO, "scripts/bench/recorder.cjs"));
const NAME = process.argv[2];
const PROJECT = process.argv[3];
(async () => {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME);
  try {
    await page.goto(`${b.uiUrl}/projects/${encodeURIComponent(PROJECT)}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    const row = page.getByTestId("task-row").filter({ hasText: "Write the offline note in offline.md" }).first();
    await row.getByRole("button", { name: "Redo" }).click();
    await page.waitForTimeout(1500);
    await R.step(page, "h redo pressed");
    await page.getByRole("dialog").getByRole("button", { name: "Redo", exact: true }).click();
    const confirm = null;
    console.log("buttons after Redo:", JSON.stringify(await page.getByRole("button").allInnerTexts()));
    void confirm;
    await page.waitForTimeout(1500);
    await R.step(page, "h tasks after redo");
    await page.goto(`${b.uiUrl}/projects/${encodeURIComponent(PROJECT)}`, { waitUntil: "domcontentloaded" });
    await page.getByTestId("summary").waitFor({ timeout: 20_000 });
    await page.getByTestId("start-session").first().click();
    const dialog = page.getByTestId("start-session-dialog");
    await dialog.waitFor({ timeout: 10_000 });
    await page.waitForTimeout(1500);
    console.log("dialog:", (await dialog.innerText()).replace(/\n+/g, " | "));
    await R.step(page, "h start dialog after redo");
    await page.keyboard.press("Escape");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
