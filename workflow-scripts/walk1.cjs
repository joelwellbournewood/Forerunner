// Review walk, stage 1: a project on ada/shared, two tasks, a Start pressed in the UI.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-14/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const NAME = "review-w8i-redo-minor-a";
const OUT = "/tmp/frbench/review-w8i-redo-minor-a/walk1.json";
(async () => {
  const out = {};
  const { browser, page } = await R.openApp(NAME);
  try {
    await R.skipSetup(page);
    const project = await R.api(NAME, "POST", "/projects", {
      name: "Club site",
      goal: "Pages for the club",
      repos: ["ada/shared"],
    });
    out.projectId = project.id;
    for (const title of ["Write the about page in about.md", "Write the news page in news.md"])
      await R.api(NAME, "POST", `/projects/${project.id}/tasks`, {
        title,
        outcome: `${title} is done`,
        riskTier: 1,
        specialist: "coder",
      });
    await page.goto(`${R.bench(NAME).uiUrl}/projects/${project.id}`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    out.beforeStart = await R.step(page, "overview-before-start");
    await page.getByTestId("start-session").click();
    await page.getByTestId("confirm-start-session").waitFor();
    await page.waitForTimeout(1500);
    out.dialog = await R.step(page, "start-dialog");
    await page.getByTestId("confirm-start-session").click();
    const sessions = await R.until(
      async () => {
        const s = await R.api(NAME, "GET", `/projects/${project.id}/sessions`);
        const row = s.rows?.[0];
        return row && !row.working ? s : null;
      },
      180_000,
      1000,
      "the session to end",
    );
    out.sessions = sessions;
    await page.keyboard.press("Escape").catch(() => undefined);
    await page.goto(`${R.bench(NAME).uiUrl}/projects/${project.id}`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(1500);
    out.overview = await R.step(page, "overview-after-first-session");
    out.statusLine = (await R.api(NAME, "GET", `/projects/${project.id}`)).statusLine;
    out.summary = (await R.api(NAME, "GET", `/projects/${project.id}/summary`)).lastSession;
  } finally {
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
