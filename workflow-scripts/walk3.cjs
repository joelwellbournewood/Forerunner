// Review walk, stage 3: the time zone changed in the setup assistant (where the person sets it),
// then the very next Docs tab read; the Sessions tab and the Overview after the cut Start.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-14/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const NAME = "review-w8i-redo-minor-a";
const OUT = "/tmp/frbench/review-w8i-redo-minor-a/walk3.json";
(async () => {
  const out = {};
  const { browser, page } = await R.openApp(NAME);
  const ui = R.bench(NAME).uiUrl;
  try {
    const projects = await R.api(NAME, "GET", "/projects");
    const project = (projects.projects ?? projects)[0];
    const statusNote = async () =>
      (await R.api(NAME, "GET", `/projects/${project.id}/docs`)).find(
        (d) => d.path === "docs/status.md",
      )?.note;
    await page.goto(`${ui}/projects/${project.id}/sessions`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(1000);
    await page.goto(`${ui}/projects/${project.id}/docs`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(1000);
    out.noteBefore = await statusNote();
    out.docsBefore = await R.step(page, "docs-tab-before-zone");
    await page.goto(`${ui}/setup`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(1000);
    await page.getByRole("button", { name: "Back" }).first().click();
    await page.waitForTimeout(500);
    await R.step(page, "setup-assistant-welcome");
    const tz = page.getByTestId("setup-timezone");
    await tz.waitFor({ timeout: 15_000 });
    out.zoneShown = await tz.inputValue();
    if (!(await page.getByTestId("setup-name").inputValue())) await page.getByTestId("setup-name").fill("Ada");
    await tz.fill("Asia/Tokyo");
    await R.step(page, "setup-timezone-typed");
    await page.getByTestId("setup-next").click();
    await page.waitForTimeout(500);
    out.me = (await R.api(NAME, "GET", "/me")).timezone;
    // Straight to the Docs tab: the very next read.
    await page.goto(`${ui}/projects/${project.id}/docs`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(800);
    out.docsAfter = await R.step(page, "docs-tab-after-zone");
    out.noteAfter = await statusNote();
  } finally {
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
