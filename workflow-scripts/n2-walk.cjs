// fixup2-live-early walk, N2 (W8j-lce-factdates): a task written in the Tasks tab and cancelled
// from its drawer; its cancel is moved four days back in the state store (as if pressed then);
// it is renamed today (PUT /tasks/:id, the route the Tasks tab's Edit uses: a cancelled task's
// drawer offers Reopen only); then the person asks the project's Chat what happened to it, and
// the walk reads recall's result as the model received it (the model-call log).
//   FR_REPO=<checkout> node n2-walk.cjs
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const REPO = process.env.FR_REPO;
const R = require(`${REPO}/scripts/bench/recorder.cjs`);
const name = "fixup2-live-early";
const benchDir = path.join("/tmp/frbench", name);
const OUT = path.join(benchDir, "steps", "n2-walk.json");
const result = { steps: [] };
const log = (what, data) => {
  result.steps.push({ at: new Date().toISOString(), what, ...(data ? { data } : {}) });
  fs.writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
  console.log(what, data ? JSON.stringify(data).slice(0, 2500) : "");
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TITLE = "Write the April notes page";
const NEW_TITLE = "Write the April and May notes page";
const DAYS_BACK = 4;

async function main() {
  const prior = JSON.parse(fs.readFileSync(path.join(benchDir, "steps", "n1-walk.json"), "utf8"));
  const projectId = prior.projectId;
  const ui = R.bench(name).uiUrl;
  const { browser, context, page } = await R.openApp(name, { path: `/projects/${projectId}/tasks` });
  try {
    await R.skipSetup(page).catch(() => undefined);
    await page.goto(`${ui}/projects/${projectId}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    // 1. The person writes a task in the Tasks tab.
    await page.getByTestId("new-task").click();
    const dlg = page.getByTestId("new-task-dialog");
    await dlg.waitFor();
    await dlg.getByTestId("task-title").fill(TITLE);
    await dlg.getByTestId("task-outcome").fill("A notes page for April, linked from the home page.");
    await R.step(page, "N2 new task dialog", { waitMs: 300 });
    await dlg.getByTestId("create-task").click();
    const task = await R.until(
      async () => (await R.api(name, "GET", `/projects/${projectId}/tasks`)).find((t) => t.title === TITLE) ?? null,
      20_000,
      500,
      "the new task",
    );
    log("N2: task written", { id: task.id, status: task.status });
    // 2. Cancel it from its drawer.
    await page.goto(`${ui}/projects/${projectId}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    const row = page.locator(`[data-testid="task-row"][data-task-id="${task.id}"]`);
    await row.getByTestId("task-title").click();
    const drawer = page.getByTestId("task-drawer");
    await drawer.waitFor();
    await R.step(page, "N2 drawer before Cancel", { waitMs: 300 });
    await drawer.getByTestId("drawer-action-cancel").click();
    const confirm = page.getByTestId("action-dialog");
    await confirm.waitFor();
    await R.step(page, "N2 Cancel dialog", { waitMs: 300 });
    await confirm.getByTestId("confirm-action").click();
    await R.until(
      async () => (await R.api(name, "GET", `/tasks/${task.id}`)).task.status === "cancelled",
      20_000,
      500,
      "the task to be cancelled",
    );
    await sleep(800);
    await R.step(page, "N2 drawer after Cancel", { waitMs: 300 });
    // 3. The cancel moved four days back, as if pressed then (the state store's change record).
    const db = new DatabaseSync(path.join(benchDir, "home", "data", "state.sqlite"));
    const rows = db
      .prepare(
        "SELECT id, created_at, sentence, after FROM change_log WHERE project_id = ? AND after LIKE ? ORDER BY created_at DESC",
      )
      .all(projectId, `%${task.id}%`);
    const cancelRow = rows.find((r) => /cancelled/.test(r.after));
    if (!cancelRow) throw new Error(`no change record of the cancel (${rows.length} rows)`);
    const back = new Date(Date.parse(cancelRow.created_at) - DAYS_BACK * 86_400_000).toISOString();
    db.prepare("UPDATE change_log SET created_at = ?, updated_at = ? WHERE id = ?").run(back, back, cancelRow.id);
    db.close();
    log("N2: the cancel's record moved back", { id: cancelRow.id, sentence: cancelRow.sentence, from: cancelRow.created_at, to: back });
    // 4. Renamed today through the Edit route (a cancelled task's drawer offers only Reopen).
    const t = (await R.api(name, "GET", `/tasks/${task.id}`)).task;
    const put = await R.apiRaw(name, "PUT", `/tasks/${task.id}`, { version: t.version, title: NEW_TITLE });
    const renamed = (await R.api(name, "GET", `/tasks/${task.id}`)).task;
    log("N2: renamed today", {
      status: put.status,
      title: renamed.title,
      taskStatus: renamed.status,
      updated_at: renamed.updated_at ?? renamed.updatedAt,
    });
    await page.goto(`${ui}/projects/${projectId}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await sleep(800);
    await R.step(page, "N2 tasks after the rename", { waitMs: 300 });
    // 5. The person asks the project's Chat.
    await page.goto(`${ui}/projects/${projectId}/chat`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    const before = R.modelCalls(name).length;
    const question = "What happened to the April and May notes page?";
    await page.getByTestId("chat-input").fill(question);
    await page.getByTestId("chat-send").click();
    await R.until(
      () => {
        const calls = R.modelCalls(name).slice(before);
        return calls.some((c) => JSON.stringify(c).includes("recall")) && calls.length >= 2 ? true : null;
      },
      60_000,
      500,
      "the chat's recall and its answer",
    );
    await sleep(3000);
    const chatText = await R.step(page, "N2 chat answer about the cancelled task", { waitMs: 500 });
    const calls = R.modelCalls(name).slice(before);
    const blob = calls.map((c) => JSON.stringify(c)).join("\n").replace(/\\n/g, "\n");
    const hitLines = blob
      .split("\n")
      .filter((l) => /^r\d+ \[task, /.test(l.trim()))
      .map((l) => l.trim().slice(0, 240));
    log("N2: recall's task hits as the model received them", {
      cancelDay: back.slice(0, 10),
      renameDay: (renamed.updated_at ?? renamed.updatedAt ?? "").slice(0, 10),
      hitLines: [...new Set(hitLines)],
      roles: calls.map((c) => c.role),
    });
    log("N2: chat page", {
      lines: chatText
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => /April|cancel|Cancel|Dec/.test(l))
        .slice(0, 12),
    });
  } finally {
    await context.close().catch(() => undefined);
    if (browser) await browser.close().catch(() => undefined);
  }
}

main().catch((e) => {
  log("walk failed", { error: String(e.stack || e) });
  process.exit(1);
});
