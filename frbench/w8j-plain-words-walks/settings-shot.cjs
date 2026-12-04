"use strict";
// The monthly handover test set with a cap, then Settings -> Advanced: its row (W8j-chf-handoverwords).
const R = require(`${process.env.FR_REPO}/scripts/bench/recorder.cjs`);
const [name, label, projectId] = process.argv.slice(2);
(async () => {
  const set = await R.apiRaw(name, "POST", "/commands/execute", {
    commands: [
      {
        name: "settings.set",
        params: {
          key: "handover",
          value: { enabled: true, day: 1, time: "07:00", budget_chf: 5 },
          project: projectId,
        },
      },
    ],
    confirm: "tap",
  });
  console.log("settings.set:", set.status, set.body?.card?.sentence ?? JSON.stringify(set.body).slice(0, 300));
  const { context, page } = await R.openApp(name, { path: "/settings" });
  page.setDefaultNavigationTimeout(120_000);
  await R.skipSetup(page).catch(() => undefined);
  await page.goto(`${R.bench(name).uiUrl}/settings`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("settings-advanced-summary").click();
  await new Promise((r) => setTimeout(r, 1500));
  const row = page.getByText(/monthly handover test/i).first();
  await row.scrollIntoViewIfNeeded().catch(() => undefined);
  const text = await R.step(page, `${label} settings advanced handover row`, { waitMs: 500 });
  console.log(
    text
      .split("\n")
      .filter((l) => /handover|up to CHF/i.test(l))
      .join("\n"),
  );
  await context.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
