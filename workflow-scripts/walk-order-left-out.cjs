// W8f-left-48 walk: a task check folds an order into the step it adds and leaves it out.
"use strict";
const path = require("node:path");
const REPO = "/home/user/Forerunner/.claude/worktrees/wf_a3771eea-0b7-11";
const R = require(path.join(REPO, "scripts/bench/recorder.cjs"));
const NAME = process.argv[2];
(async () => {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME, { freshProfile: true });
  try {
    await R.skipSetup(page);
    const made = await R.api(NAME, "POST", "/projects", { name: "Page", goal: "A small page" });
    const id = made.id;
    const first = await R.api(NAME, "POST", `/projects/${encodeURIComponent(id)}/tasks`, {
      title: "Create the page",
      outcome: "index.html exists",
      riskTier: 0,
      specialist: "coder",
      priority: "high",
    });
    await R.api(NAME, "POST", `/projects/${encodeURIComponent(id)}/tasks`, {
      title: "Style the page",
      outcome: "styles.css exists",
      riskTier: 0,
      specialist: "coder",
      dependsOn: [first.id],
    });
    await page.goto(`${b.uiUrl}/projects/${encodeURIComponent(id)}`, {
      waitUntil: "domcontentloaded",
    });
    await page.getByTestId("start-session").click();
    const dialog = page.getByTestId("start-session-dialog");
    await dialog.getByTestId("confirm-start-session").click();
    await dialog.getByTestId("start-session-notice").waitFor({ timeout: 30_000 });
    const sessions = await R.api(NAME, "GET", `/sessions?projectId=${encodeURIComponent(id)}`);
    const sid = (sessions.sessions ?? sessions)[0]?.id;
    await R.until(
      async () => {
        const s = await R.api(NAME, "GET", `/sessions/${encodeURIComponent(sid)}`);
        return s.status && s.status !== "running" ? s : null;
      },
      180_000,
      1000,
      "the session to end",
    );
    await page.goto(`${b.uiUrl}/sessions/${encodeURIComponent(sid)}`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForTimeout(2000);
    // Open every Details so the left-out line shows.
    for (const d of await page.locator("details").all()) await d.evaluate((e) => (e.open = true));
    const text = await R.step(page, "order-left-out-session");
    const line = text.split("\n").find((l) => l.includes("Left out")) ?? "(none)";
    console.log(`[walk] left-out line: ${line}`);
    const events = await R.api(NAME, "GET", `/sessions/${encodeURIComponent(sid)}/events`);
    const leftOut = (events.events ?? events).filter((e) => /left_out|left-out/i.test(e.type));
    console.log(`[walk] events: ${JSON.stringify(leftOut.map((e) => e.text ?? e.payload))}`);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
