"use strict";
const path = require("node:path");
const fs = require("node:fs");
const R = require(path.join(process.env.REPO, "scripts/bench/recorder.cjs"));
const NAME = process.argv[2];
(async () => {
  const walk = JSON.parse(
    fs.readFileSync(path.join(R.bench(NAME).home, "..", "steps", "review-walk.json"), "utf8"),
  );
  const pid = walk.projectId;
  const { browser, page } = await R.openApp(NAME, { path: `/projects/${pid}` });
  try {
    await page.getByTestId("start-session").first().click();
    const dialog = page.getByTestId("start-session-dialog");
    await dialog.waitFor({ timeout: 10_000 });
    await page.waitForTimeout(1200);
    await R.step(page, "at 070 start dialog before start");
    await dialog.getByRole("button", { name: "Start", exact: true }).click();
    await page.waitForTimeout(2000);
    await R.step(page, "at 070 after start");
    const sessions = await R.api(NAME, "GET", `/sessions?projectId=${pid}`);
    const s = sessions[0];
    const done = await R.waitForSession(NAME, s.id, 240_000);
    await page.goto(`${R.bench(NAME).uiUrl}/sessions/${s.id}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const text = await R.step(page, "at 070 session page");
    await page.goto(`${R.bench(NAME).uiUrl}/projects/${pid}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const overview = await R.step(page, "at 070 overview after session");
    const row = (await R.api(NAME, "GET", `/sessions?projectId=${pid}`)).find((x) => x.id === s.id);
    console.log(
      JSON.stringify(
        {
          status: row.status,
          budgetCap: row.budgetCap,
          spent: row.spent ?? row.cost,
          sessionPage: text.slice(0, 1500),
          overview: overview.slice(0, 1200),
        },
        null,
        1,
      ),
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
