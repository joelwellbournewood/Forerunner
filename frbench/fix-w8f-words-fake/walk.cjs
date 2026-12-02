// w8f-words-fake bench walk (AFTER): the money and refused-key items on one bench started with
// --fresh --provider bench-api --api-key refused --env FORERUNNER_CHF_PER_USD=1.25.
const R = require(process.argv[2] + "/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const name = process.argv[3];
const out = {};
(async () => {
  const { browser, page } = await R.openApp(name, { freshProfile: true });
  try {
    await R.skipSetup(page).catch(() => undefined);
    const b = R.bench(name);
    // W8h-st5-capshown: Settings' monthly cap and /me at the daemon's rate.
    await page.goto(`${b.uiUrl}/settings`);
    await page.waitForTimeout(1500);
    out.settings = await R.step(page, "settings-monthly-cap");
    out.me = (await R.api(name, "GET", "/me")).monthlyCap;
    // A project with two coder tasks; one with a planner's USD 1.50 budget.
    const project = await R.api(name, "POST", "/projects", { name: "Club notes", goal: "Two notes" });
    out.project = project.id;
    await R.api(name, "POST", `/projects/${project.id}/tasks`, {
      title: "Write the opening hours in hours.md",
      outcome: "hours.md lists the opening hours",
      riskTier: 1,
      specialist: "coder",
      budgetUsdMicro: 1_500_000,
    });
    await R.api(name, "POST", `/projects/${project.id}/tasks`, {
      title: "Write the menu in menu.md",
      outcome: "menu.md lists the dishes",
      riskTier: 1,
      specialist: "coder",
    });
    // W8h-st5-capshown + W8h-st5-refusedstarted: the Start dialog, then Start on a refused key.
    await page.goto(`${b.uiUrl}/projects/${project.id}`);
    await page.getByTestId("start-session").click();
    const dialog = page.getByTestId("start-session-dialog");
    await dialog.waitFor();
    await page.waitForTimeout(1500);
    out.dialog = await R.step(page, "start-dialog-month-left");
    await page.getByTestId("confirm-start-session").click();
    const notice = page.getByTestId("start-session-notice");
    await notice.waitFor();
    out.noticeFirst = await notice.textContent();
    await R.step(page, "start-dialog-started");
    await R.until(
      async () => !/^Started:/.test((await notice.textContent()) || ""),
      30_000,
      "the dialog to follow its session",
    ).catch(() => undefined);
    out.noticeAfter = await notice.textContent();
    await R.step(page, "start-dialog-after-refusal");
    await page.keyboard.press("Escape").catch(() => undefined);
    // W8h-ghwd-credfilter: the Tasks tab's Status filter.
    await page.goto(`${b.uiUrl}/projects/${project.id}/tasks`);
    await page.getByTestId("task-row").first().waitFor();
    out.filterOptions = await page.getByTestId("filter-status").locator("option").allTextContents();
    await page.getByTestId("filter-status").selectOption({ label: "Waiting for Claude" });
    await page.waitForTimeout(800);
    out.filtered = await page.getByTestId("task-row").allTextContents();
    await R.step(page, "tasks-filter-waiting-for-claude");
    await page.getByTestId("filter-status").selectOption({ label: "Waiting for a task" });
    await page.waitForTimeout(800);
    out.waitingForTask = await page.getByTestId("task-row").count();
    await page.getByTestId("filter-status").selectOption({ label: "All" });
    // W8h-st5-drawerresend: Edit only the title of the planner-priced task.
    const row = page.getByTestId("task-row").filter({ hasText: "Write the opening hours" });
    await row.getByTestId("task-title").click();
    const drawer = page.getByTestId("task-drawer");
    await drawer.getByTestId("drawer-action-edit").click();
    out.budgetField = await drawer.getByTestId("edit-budget").inputValue();
    await drawer.getByTestId("edit-title").fill("Write the opening hours in open.md");
    await R.step(page, "drawer-edit-title-only");
    await drawer.getByTestId("save-task").click();
    await page.getByTestId("task-moved-sentence").waitFor();
    out.moved = await page.getByTestId("task-moved-sentence").textContent();
    await R.step(page, "drawer-saved-title-only");
    const tasks = await R.api(name, "GET", `/projects/${project.id}/tasks`);
    out.budgetAfter = tasks.find((t) => t.title === "Write the opening hours in open.md")?.budget;
    // At the phone's width, the Tasks tab with the filter.
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`${b.uiUrl}/projects/${project.id}/tasks`);
    await page.getByTestId("task-row").first().waitFor();
    await R.step(page, "tasks-375");
  } finally {
    fs.writeFileSync(`${R.bench(name).steps}/walk-result.json`, JSON.stringify(out, null, 2));
    console.log(JSON.stringify(out, null, 2));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
