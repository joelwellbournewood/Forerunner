// fixup-live-early walk, part 3 (before local midnight in Halifax): Cancel task, then Yes,
// cancel task, on the Inbox card of "Style the page in styles.css" only.
const path = require("node:path");
const fs = require("node:fs");
const R = require(path.resolve("scripts/bench/recorder.cjs"));
const NAME = "fixup-live-early";
const P = "01a24e90-be07-72ed-80e5-bd0ca4f02ced";
const T = "01a24e95-cf7d-70c4-8ac4-a5c27f9adb52";
(async () => {
  const ui = JSON.parse(fs.readFileSync("/tmp/frbench/fixup-live-early/bench.json", "utf8")).uiUrl;
  const { browser, context, page } = await R.openApp(NAME, { path: "/inbox" });
  try {
    await R.skipSetup(page);
    await page.goto(`${ui}/inbox`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    const buttons = page.getByRole("button", { name: "Cancel task", exact: true });
    const n = await buttons.count();
    let idx = -1;
    for (let i = 0; i < n; i++) {
      const own = await buttons.nth(i).evaluate((b) => {
        let el = b.parentElement;
        while (el && !/failed/.test(el.innerText)) el = el.parentElement;
        return el ? el.innerText : "";
      });
      if (
        own.includes('"Style the page in styles.css" failed 4 times') &&
        !own.includes("print stylesheet")
      )
        idx = i;
    }
    if (idx < 0) throw new Error(`no Cancel task button of its own on the styles.css card (${n})`);
    await buttons.nth(idx).click();
    await page.getByText('Cancel "Style the page in styles.css"?').waitFor({ timeout: 10_000 });
    const yes = page.getByRole("button", { name: "Yes, cancel task", exact: true });
    if ((await yes.count()) !== 1) throw new Error(`${await yes.count()} confirm buttons`);
    await yes.click();
    await R.until(
      async () => (await R.api(NAME, "GET", `/tasks/${T}`)).task.status === "cancelled",
      20_000,
      500,
      "the task to be cancelled",
    );
    await R.step(page, "B3 Inbox after Yes cancel task", { waitMs: 800 });
    const t = (await R.api(NAME, "GET", `/tasks/${T}`)).task;
    console.log("cancelled", t.status, t.updated_at ?? t.updatedAt, new Date().toISOString());
    await page.goto(`${ui}/projects/${P}/tasks`);
    await R.step(page, "B3 Tasks one failed one cancelled before local midnight", {
      waitMs: 1500,
    });
  } finally {
    await context.close().catch(() => undefined);
    if (browser) await browser.close().catch(() => undefined);
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
