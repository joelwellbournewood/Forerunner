const R = require("/home/user/Forerunner/.claude/worktrees/wf_a429f7b6-874-2/scripts/bench/recorder.cjs");
const NAME = process.argv[2];
const enc = encodeURIComponent;
(async () => {
  const b = R.bench(NAME);
  const projects = await R.api(NAME, "GET", "/projects");
  const project = projects.find((p) => p.name === "Club notes");
  const out = {};
  out.onWriter = await R.api(NAME, "GET", `/skills`).then((s) => (Array.isArray(s) ? s : s.skills ?? []).map((x) => ({ name: x.name, on: x.on ?? x.enabled, usedIn: x.usedIn }))).catch((e) => String(e));
  const plan = await R.api(NAME, "POST", `/projects/${enc(project.id)}/plan`, {
    tasks: [
      {
        key: "march",
        title: "Write the March and April notes",
        outcome: "notes/march.md and notes/april.md say what changed",
        acceptanceCriteria: ["notes/march.md lists March's changes", "notes/april.md lists April's changes"],
        specialist: "writer-marketing",
        status: "draft",
        skills: [],
      },
    ],
    reason: "review: a writer task the project manager gave no skill",
  });
  const t = plan.tasks[0];
  out.planned = { id: t.id, skills: (await R.api(NAME, "GET", `/tasks/${enc(t.id)}`)).skills };
  const r = await R.api(NAME, "POST", "/commands/execute", {
    commands: [
      {
        name: "task.split",
        params: {
          task: t.id,
          parts: [
            { title: "Write the March notes", acceptance_criteria: ["notes/march.md lists March's changes"] },
            { title: "Write the April notes", acceptance_criteria: ["notes/april.md lists April's changes"] },
          ],
          order: "side_by_side",
        },
      },
    ],
    source: "ui",
    projectId: project.id,
    confirm: "tap",
  });
  out.split = { status: r.status, sentence: r.sentence };
  const tasks = await R.api(NAME, "GET", `/projects/${enc(project.id)}/tasks`);
  const list = (tasks.tasks ?? tasks).filter((x) => /March|April/.test(x.title));
  out.parts = [];
  for (const x of list) out.parts.push({ title: x.title, specialist: x.specialist, status: x.status, skills: (await R.api(NAME, "GET", `/tasks/${enc(x.id)}`)).skills });
  console.log(JSON.stringify(out, null, 1));
  const { browser, page } = await R.openApp(NAME, { freshProfile: true });
  await R.skipSetup(page).catch(() => undefined);
  try {
    await page.goto(`${b.uiUrl}/projects/${enc(project.id)}/tasks`);
    await page.waitForTimeout(2500);
    out.drawers = {};
    for (const x of list) {
      const row = page.getByTestId("task-row").filter({ hasText: x.title }).first();
      if (!(await row.count())) continue;
      await row.getByTestId("task-title").click();
      const body = page.getByTestId("task-drawer-body").first();
      await body.waitFor({ timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(1200);
      out.drawers[x.title] = await body.getByTestId("drawer-skills").first().innerText({ timeout: 2000 }).catch(() => null);
      await R.step(page, `review split part ${x.title.slice(0, 24)}`);
      await page.keyboard.press("Escape").catch(() => undefined);
      await page.waitForTimeout(600);
    }
  } finally {
    console.log(JSON.stringify(out.drawers, null, 1));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
