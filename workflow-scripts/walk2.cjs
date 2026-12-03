// Review walk, stage 2: GitHub cut, a Start that only meets GitHub, the Docs Status row's time,
// a time zone changed in Settings and the very next Docs read.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-14/scripts/bench/recorder.cjs");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const NAME = "review-w8i-redo-minor-a";
const REPO = "/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-14";
const OUT = "/tmp/frbench/review-w8i-redo-minor-a/walk2.json";
const cut = (state) =>
  execFileSync("node", [`${REPO}/scripts/bench/cut.mjs`, NAME, "github", state], {
    encoding: "utf8",
  });
(async () => {
  const out = {};
  const { browser, page } = await R.openApp(NAME);
  const ui = R.bench(NAME).uiUrl;
  try {
    const projects = await R.api(NAME, "GET", "/projects");
    const project = (projects.projects ?? projects)[0];
    out.projectId = project.id;
    out.cut = cut("off");
    await R.api(NAME, "POST", `/projects/${project.id}/tasks`, {
      title: "Write the offline note in offline.md",
      outcome: "offline.md says what to do offline",
      riskTier: 1,
      specialist: "coder",
    });
    await page.goto(`${ui}/projects/${project.id}`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.getByTestId("start-session").click();
    await page.getByTestId("confirm-start-session").waitFor();
    await page.waitForTimeout(6500);
    out.dialog = await R.step(page, "start-dialog-github-cut");
    await page.getByTestId("confirm-start-session").click();
    const before = (await R.api(NAME, "GET", `/projects/${project.id}/sessions`)).rows.length;
    const sessions = await R.until(
      async () => {
        const s = await R.api(NAME, "GET", `/projects/${project.id}/sessions`);
        return s.rows.length > before && !s.rows[0].working ? s : null;
      },
      180_000,
      1000,
      "the second session to end",
    );
    out.rows = sessions.rows.map((r) => ({ gist: r.gist, ended: r.endedWords, spent: r.spentWords }));
    await page.keyboard.press("Escape").catch(() => undefined);
    await page.goto(`${ui}/projects/${project.id}`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(1500);
    out.overview = await R.step(page, "overview-after-cut-session");
    out.statusLine = (await R.api(NAME, "GET", `/projects/${project.id}`)).statusLine?.text;
    out.lastResult = (await R.api(NAME, "GET", `/projects/${project.id}/summary`)).lastSession?.summary;
    await page.goto(`${ui}/projects/${project.id}/sessions`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(1000);
    out.sessionsTab = await R.step(page, "sessions-tab-after-cut-session");
    // The Docs tab's Status row while the status waits for GitHub.
    const statusNote = async () =>
      (await R.api(NAME, "GET", `/projects/${project.id}/docs`)).find(
        (d) => d.path === "docs/status.md",
      )?.note;
    out.noteUtc = await statusNote();
    await page.goto(`${ui}/projects/${project.id}/docs`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(1000);
    out.docsUtc = await R.step(page, "docs-tab-utc");
    // Settings: Time zone, Change, Asia/Tokyo.
    await page.goto(`${ui}/settings`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    const row = page.locator('[data-testid="setting-row"][data-key="human.timezone"], [data-testid="setting-row"][data-key="timezone"]').first();
    await row.scrollIntoViewIfNeeded().catch(() => undefined);
    if (!(await row.isVisible())) {
      const summaries = page.locator("summary");
      for (let i = 0; i < (await summaries.count()); i++) await summaries.nth(i).click().catch(() => undefined);
    }
    await row.getByTestId("setting-change").click();
    const value = page.getByTestId("setting-value").first();
    await value.waitFor();
    await R.step(page, "settings-timezone-dialog");
    await value.fill("Asia/Tokyo");
    await page.getByTestId("setting-apply").click();
    await page.waitForTimeout(800);
    out.settingsAfter = await R.step(page, "settings-timezone-applied");
    out.me = (await R.api(NAME, "GET", "/me")).timezone;
    // Straight to the Docs tab: the very next read.
    await page.goto(`${ui}/projects/${project.id}/docs`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(800);
    out.docsTokyo = await R.step(page, "docs-tab-tokyo");
    out.noteTokyo = await statusNote();
  } finally {
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
