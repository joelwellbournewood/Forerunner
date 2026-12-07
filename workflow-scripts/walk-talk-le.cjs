"use strict";
// Open Talk on bench fix-live-early and screenshot the conversation the walk had.
const REPO = process.env.FR_REPO;
const R = require(`${REPO}/scripts/bench/recorder.cjs`);
(async () => {
  const { context, page } = await R.openApp("fix-live-early", {
    path: `/projects/${process.argv[2]}`,
  });
  try {
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await page.getByRole("button", { name: "Talk" }).first().click();
    await new Promise((r) => setTimeout(r, 2500));
    await R.step(page, "live-early talk replies", { waitMs: 400 });
    const text = await page.locator("body").innerText();
    for (const l of text.split("\n")) {
      if (/Pause|Start a session|Switched|open it|for now|agents working|Cancelled|Shop/.test(l)) {
        console.log("LINE:", l);
      }
    }
  } finally {
    await context.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
