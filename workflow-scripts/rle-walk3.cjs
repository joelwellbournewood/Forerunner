const R = require("/home/user/Forerunner/.claude/worktrees/wf_9bd40464-0ea-2/scripts/bench/recorder.cjs");
const N = "review-live-early";
(async () => {
  const { browser, page } = await R.openApp(N, { path: "/projects/01a24e54-cb77-71b7-9a02-8e6d7b93bf20" });
  try {
    await R.skipSetup(page);
    await page.waitForTimeout(800);
    await page
      .getByRole("tab", { name: "Chat" })
      .or(page.getByRole("link", { name: "Chat", exact: true }))
      .first()
      .click();
    await page.waitForTimeout(1000);
    const box = page.getByRole("textbox").last();
    for (const line of ["let's not do the deploy notes for now", "No", "ok, get the agents working on this", "No"]) {
      if (line === "No") {
        const b = page.getByRole("button", { name: "No", exact: true });
        if (await b.count()) {
          await b.last().click();
          await page.waitForTimeout(1500);
          continue;
        }
      }
      await box.fill(line);
      await box.press("Enter");
      await page.waitForTimeout(3000);
      await R.step(page, `talk-${line.slice(0, 20)}`);
    }
    await R.step(page, "talk-read-backs");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error("WALK FAILED", e);
  process.exit(1);
});
