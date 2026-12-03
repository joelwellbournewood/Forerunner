// Review walk, stage 6: Redo of a done task from the Tasks tab with a note, then a Start:
// the task is done again (a coder run), not only reviewed again.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-14/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const NAME = "review-w8i-redo-minor-a";
const OUT = "/tmp/frbench/review-w8i-redo-minor-a/walk6.json";
const CALLS = "/tmp/frbench/review-w8i-redo-minor-a/home/bench/model-calls.jsonl";
(async () => {
  const out = {};
  const { browser, page } = await R.openApp(NAME);
  const ui = R.bench(NAME).uiUrl;
  try {
    const projects = await R.api(NAME, "GET", "/projects");
    const project = (projects.projects ?? projects)[0];
    await page.goto(`${ui}/projects/${project.id}/tasks`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(1000);
    const row = page.getByTestId("task-row").filter({ hasText: "Write the about page" }).first();
    await row.getByTestId("action-redo").click();
    await page.getByTestId("action-note").fill("Add a line with the club's email address.");
    out.dialog = await R.step(page, "redo-dialog");
    await page.getByTestId("confirm-action").click();
    await page.waitForTimeout(1500);
    out.tasksAfterRedo = await R.step(page, "tasks-after-redo");
    const callsBefore = fs.existsSync(CALLS) ? fs.readFileSync(CALLS, "utf8").split("\n").filter(Boolean).length : 0;
    await page.goto(`${ui}/projects/${project.id}`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.getByTestId("start-session").click();
    await page.getByTestId("confirm-start-session").waitFor();
    await page.waitForTimeout(2500);
    out.startDialog = await R.step(page, "start-dialog-after-redo");
    const before = (await R.api(NAME, "GET", `/projects/${project.id}/sessions`)).rows.length;
    await page.getByTestId("confirm-start-session").click();
    const sessions = await R.until(
      async () => {
        const s = await R.api(NAME, "GET", `/projects/${project.id}/sessions`);
        return s.rows.length > before && !s.rows[0].working ? s : null;
      },
      240_000,
      1000,
      "the redo session to end",
    );
    out.row = sessions.rows[0];
    const lines = fs.readFileSync(CALLS, "utf8").split("\n").filter(Boolean).slice(callsBefore);
    out.calls = lines.map((l) => {
      try {
        const j = JSON.parse(l);
        return { role: j.role ?? j.specialist ?? j.kind ?? j.purpose, model: j.model };
      } catch {
        return l.slice(0, 120);
      }
    });
    await page.keyboard.press("Escape").catch(() => undefined);
    await page.goto(`${ui}/projects/${project.id}`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(1500);
    out.overview = await R.step(page, "overview-after-redo-session");
  } finally {
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
