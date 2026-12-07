// fixup-live-early walk, part 4 (after local midnight in Halifax, 7 Dec): rename the failed task
// through the drawer's Edit, change the cancelled task's dependencies through the daemon route,
// then the caller asks the chat (chat-facts.cjs) and reads the facts it was given.
const path = require("node:path");
const fs = require("node:fs");
const R = require(path.resolve("scripts/bench/recorder.cjs"));
const NAME = "fixup-live-early";
const P = "01a24e90-be07-72ed-80e5-bd0ca4f02ced";
const FAILED = "01a24e96-c0ba-726e-a453-0fdab9bae28f";
const CANCELLED = "01a24e95-cf7d-70c4-8ac4-a5c27f9adb52";
const NEW_TITLE = "Style the page with a print stylesheet for A4 paper";
(async () => {
  const ui = JSON.parse(fs.readFileSync("/tmp/frbench/fixup-live-early/bench.json", "utf8")).uiUrl;
  const before = {
    failed: (await R.api(NAME, "GET", `/tasks/${FAILED}`)).task,
    cancelled: (await R.api(NAME, "GET", `/tasks/${CANCELLED}`)).task,
  };
  console.log("before", {
    failed: [before.failed.title, before.failed.status, before.failed.updated_at ?? before.failed.updatedAt],
    cancelled: [before.cancelled.title, before.cancelled.status, before.cancelled.updated_at ?? before.cancelled.updatedAt],
  });
  const { browser, context, page } = await R.openApp(NAME, { path: `/projects/${P}/tasks` });
  try {
    await R.skipSetup(page);
    await page.goto(`${ui}/projects/${P}/tasks`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    const row = page.locator(`[data-testid="task-row"][data-task-id="${FAILED}"]`);
    await row.getByTestId("task-title").click();
    const drawer = page.getByTestId("task-drawer");
    await drawer.waitFor();
    await drawer.getByTestId("drawer-action-edit").click();
    const form = drawer.getByTestId("edit-task-form");
    await form.waitFor();
    await form.getByTestId("edit-title").fill(NEW_TITLE);
    await R.step(page, "B3 after midnight drawer Edit rename the failed task", { waitMs: 500 });
    await form.getByTestId("save-task").click();
    await R.until(
      async () => (await R.api(NAME, "GET", `/tasks/${FAILED}`)).task.title === NEW_TITLE,
      20_000,
      500,
      "the rename to be saved",
    );
    await R.step(page, "B3 after midnight drawer saved the rename", { waitMs: 1000 });
  } finally {
    await context.close().catch(() => undefined);
    if (browser) await browser.close().catch(() => undefined);
  }
  // The cancelled task's waits: the project's first other task that is not cancelled.
  const tasks = await R.api(NAME, "GET", `/projects/${P}/tasks`);
  const list = Array.isArray(tasks) ? tasks : tasks.tasks;
  const other = list.find((t) => t.id !== CANCELLED && t.status !== "cancelled");
  const c = (await R.api(NAME, "GET", `/tasks/${CANCELLED}`)).task;
  const dep = await R.apiRaw(NAME, "POST", `/tasks/${CANCELLED}/dependencies`, {
    version: c.version,
    dependsOn: [other.id],
    reason: "walk: an edit after the day it was cancelled",
  });
  console.log("dependencies", dep.status, JSON.stringify(dep.body ?? dep.json ?? dep.text).slice(0, 300));
  const after = {
    failed: (await R.api(NAME, "GET", `/tasks/${FAILED}`)).task,
    cancelled: (await R.api(NAME, "GET", `/tasks/${CANCELLED}`)).task,
  };
  console.log("after", {
    failed: [after.failed.title, after.failed.status, after.failed.updated_at ?? after.failed.updatedAt],
    cancelled: [after.cancelled.title, after.cancelled.status, after.cancelled.updated_at ?? after.cancelled.updatedAt, after.cancelled.dependsOn ?? after.cancelled.depends_on],
  });
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
