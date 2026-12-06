const path = require("path");
const R = require("/home/user/Forerunner/.claude/worktrees/wf_a429f7b6-874-2/scripts/bench/recorder.cjs");
const NAME = process.argv[2];
const enc = encodeURIComponent;
(async () => {
  const b = R.bench(NAME);
  const projects = await R.api(NAME, "GET", "/projects");
  const project = projects.find((p) => p.name === "Club notes");
  const { browser, page } = await R.openApp(NAME, { freshProfile: true });
  await R.skipSetup(page).catch(() => undefined);
  const out = { api: {}, drawers: {} };
  try {
    const tasks = await R.api(NAME, "GET", `/projects/${enc(project.id)}/tasks`);
    const list = tasks.tasks ?? tasks;
    for (const t of list) out.api[t.title] = (await R.api(NAME, "GET", `/tasks/${enc(t.id)}`)).skills ?? null;
    await page.goto(`${b.uiUrl}/projects/${enc(project.id)}/tasks`);
    await page.waitForTimeout(2500);
    for (const t of list) {
      const row = page.getByTestId("task-row").filter({ hasText: t.title }).first();
      if (!(await row.count())) continue;
      await row.getByTestId("task-title").click();
      const body = page.getByTestId("task-drawer-body").first();
      await body.waitFor({ timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(1200);
      out.drawers[t.title] = await body.getByTestId("drawer-skills").first().innerText({ timeout: 2000 }).catch(() => null);
      if (t.title.startsWith("Write down")) await R.step(page, "review drawer after restart");
      await page.keyboard.press("Escape").catch(() => undefined);
      await page.waitForTimeout(600);
    }
  } finally {
    console.log(JSON.stringify(out, null, 1));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
