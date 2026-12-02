// W8h-st2-typedbudget bench walk: the daemon at 1.25 CHF per USD, a project with no budget.
// usage: node walk-typed.cjs <bench name> <label prefix: before|after>
const R = require("/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-13/scripts/bench/recorder.cjs");

(async () => {
  const name = process.argv[2];
  const tag = process.argv[3];
  const project = await R.api(name, "POST", "/projects", {
    name: `Price page ${tag}`,
    goal: "A page of prices",
  });
  const view = await R.api(name, "GET", `/projects/${project.id}`);
  console.log("project budget", JSON.stringify(view.budget), "rate", JSON.stringify(view.rate));
  const { browser, page } = await R.openApp(name);
  try {
    await R.skipSetup(page).catch(() => undefined);
    await page.goto(`${new URL(page.url()).origin}/projects/${project.id}/tasks`);
    await page.getByTestId("new-task").click();
    const dialog = page.getByTestId("new-task-dialog");
    await dialog.getByTestId("task-title").fill("Write the price page");
    await dialog.getByTestId("task-outcome").fill("price.html lists the prices");
    await dialog.getByTestId("task-budget").fill("1");
    await R.step(page, `${tag}-new-task-typed-chf-1`);
    await dialog.getByTestId("create-task").click();
    await page.getByText("Write the price page").first().waitFor();
    await page.waitForTimeout(500);
    const text = await R.step(page, `${tag}-tasks-row-after-create`);
    const tasks = await R.api(name, "GET", `/projects/${project.id}/tasks`);
    const t = tasks.find((x) => x.title === "Write the price page");
    console.log("stored budget", JSON.stringify(t.budget));
    console.log("row text has", (text.match(/CHF [0-9.]+ budget/) || ["(none)"])[0]);
    await page
      .getByTestId("task-row")
      .filter({ hasText: "Write the price page" })
      .getByTestId("task-title")
      .click();
    const drawer = page.getByTestId("task-drawer");
    await drawer.getByTestId("drawer-action-edit").click();
    const field = drawer.getByTestId("edit-budget");
    console.log("drawer field", await field.inputValue());
    await R.step(page, `${tag}-drawer-edit-budget-field`);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
