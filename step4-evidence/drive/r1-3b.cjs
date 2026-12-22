// R1 line 3, follow-up read (no call): how the approved plan's research task shows its budget and
// criteria to a person (Tasks tab, the task's drawer), for "at CHF 1.00" and "all money in CHF".
"use strict";
const R = require("./r1-common.cjs");
const TASK = "01a29b72-2c59-77a3-b5cf-f245d3b60a2d";
R.run("r1-3b", async () => {
  const id = R.readState().project_id;
  const t = await R.getSave("l3b-task-hosting", `/tasks/${TASK}`);
  R.log(`TASK API budget ${JSON.stringify(t?.budget ?? t?.task?.budget ?? null)}`);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${encodeURIComponent(id)}/tasks`);
  await R.sleep(2000);
  R.log(`TASKS TAB: ${await R.mainText(page, 2500)}`);
  await R.both(page, "l3b-01-tasks");
  const row = page.getByText("Compare three free hosting options in hosting.md", { exact: false }).first();
  await row.click();
  await R.sleep(2000);
  const drawer = page.locator('[role="dialog"], aside, [data-testid="task-drawer"]').last();
  const txt = R.clean(await drawer.innerText().catch(() => ""));
  R.log(`TASK DRAWER: ${txt.slice(0, 3000)}`);
  R.log(`DRAWER money: ${JSON.stringify((txt.match(/(CHF|USD|\$)\s?[0-9.,]+|[0-9.,]+\s?(CHF|USD)/g) || []))}`);
  await R.both(page, "l3b-02-hosting-drawer");
  await close();
});
