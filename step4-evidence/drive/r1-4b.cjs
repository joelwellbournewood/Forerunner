// R1 line 4, follow-up read (no call): the books task's drawer after its send-backs (the
// repository's old 'node --test' check), for the finding's evidence.
"use strict";
const R = require("./r1-common.cjs");
R.run("r1-4b", async () => {
  const id = R.readState().project_id;
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${encodeURIComponent(id)}/tasks`);
  await R.sleep(2000);
  await page.getByText("Create books.csv, build.py, books.html and style.css", { exact: false }).first().click();
  await R.sleep(2000);
  const drawer = page.locator('[role="dialog"], aside, [data-testid="task-drawer"]').last();
  R.log(`BOOKS TASK DRAWER: ${R.clean(await drawer.innerText().catch(() => "")).slice(0, 3500)}`);
  await R.both(page, "l4b-01-books-drawer");
  await close();
});
