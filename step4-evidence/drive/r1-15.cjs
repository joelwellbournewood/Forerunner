// R1 line 15: Tasks -> the footer task while it runs -> 'Cancel' (row button) -> the dialog's
// words -> 'Cancel task'; then 'Undo' on the line above the list. Waits (API, read-only) until the
// footer task's status is running (up to WAIT_S), then acts at once. Measures: press -> the run's
// end (task status leaves running; the run's outcome and duration from GET /tasks/<id>), the
// task folder (git status --no-optional-locks, as frp, read-only) after Cancel and after Undo,
// the GitHub branch / pull request for the task (REST, done by the caller), and the status after Undo.
"use strict";
const { spawnSync } = require("node:child_process");
const R = require("./r1-common.cjs");
const WAIT_S = Number(process.env.WAIT_S || 900);
function wt(taskId, tag) {
  const dir = `/home/frp/fr-4/worktrees/${taskId}`;
  const r = spawnSync("runuser", ["-u", "frp", "--", "env", "-i", "PATH=/usr/bin:/bin", "git", "-C", dir, "--no-optional-locks", "status", "--porcelain", "--branch"], { encoding: "utf8", timeout: 20000, cwd: "/tmp" });
  const d = spawnSync("runuser", ["-u", "frp", "--", "env", "-i", "PATH=/usr/bin:/bin", "git", "-C", dir, "--no-optional-locks", "log", "--oneline", "-3"], { encoding: "utf8", timeout: 20000, cwd: "/tmp" });
  R.log(`WORKTREE ${tag} ${dir}: exit ${r.status} status: ${R.clean(r.stdout || r.stderr).slice(0, 800)} | log: ${R.clean(d.stdout || d.stderr).slice(0, 400)}`);
}
R.run("r1-15", async () => {
  const st = R.readState();
  const id = st.project_id;
  const enc = encodeURIComponent(id);
  const TASK = st.footer_task?.id;
  if (!TASK) throw new Error("no footer task id in the state file");
  const t0 = Date.now();
  let task = null;
  for (;;) {
    task = (await R.get(`/tasks/${TASK}`)).json?.task;
    if (task?.status === "running" || task?.display?.key === "running") break;
    if (["done", "cancelled", "in_review", "failed"].includes(task?.status)) throw new Error(`footer task reached ${task.status} before it was seen running`);
    if (Date.now() - t0 > WAIT_S * 1000) throw new Error(`footer task not running within ${WAIT_S} s (status ${task?.status})`);
    await R.sleep(1000);
  }
  R.log(`FOOTER TASK running seen at ${new Date().toISOString()} (after ${((Date.now() - t0) / 1000).toFixed(0)} s of waiting); display ${R.clean(JSON.stringify(task.display)).slice(0, 300)}`);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}/tasks`);
  const row = page.locator(`[data-testid="task-row"][data-task-id="${TASK}"]`);
  await row.waitFor({ timeout: 15000 });
  await R.sleep(600);
  R.log(`ROW running: ${R.clean(await row.innerText())}`);
  await R.both(page, "l15-01-row-running");
  wt(TASK, "while running");
  await row.locator('[data-testid="action-cancel"]').click();
  const dlg = page.locator('[data-testid="action-dialog"]');
  await dlg.waitFor({ timeout: 10000 });
  const words = R.clean(await dlg.locator('[data-testid="action-explain"]').innerText());
  R.log(`CANCEL DIALOG: ${R.clean(await dlg.innerText())}`);
  R.log(`CANCEL WORDS: ${words}`);
  await R.both(page, "l15-02-cancel-dialog");
  const tPress = Date.now();
  await dlg.locator('[data-testid="confirm-action"]').click();
  R.log(`pressed 'Cancel task' at ${new Date(tPress).toISOString()}`);
  let after = null;
  for (let i = 0; i < 120; i++) {
    after = (await R.get(`/tasks/${TASK}`)).json;
    if (after?.task?.status !== "running" && after?.task?.display?.key !== "running") break;
    await R.sleep(250);
  }
  const tEnd = Date.now();
  R.log(`STATUS after Cancel: ${after?.task?.status} (${after?.task?.display?.label}) seen ${((tEnd - tPress) / 1000).toFixed(2)} s after the press`);
  await R.sleep(1500);
  const moved = R.clean(await page.locator('[data-testid="task-moved"]').innerText().catch(() => "(none)"));
  R.log(`LINE after Cancel: ${moved}`);
  R.log(`ROW after Cancel: ${R.clean(await row.innerText().catch(() => "(row gone)"))}`);
  await R.both(page, "l15-03-after-cancel");
  // the run record: wait until the run has its outcome
  let run = null;
  for (let i = 0; i < 40; i++) {
    const tj = (await R.get(`/tasks/${TASK}`)).json;
    run = (tj?.runs ?? [])[0] ?? null;
    if (run && run.outcome && run.outcome !== "Running") { after = tj; break; }
    await R.sleep(500);
  }
  R.log(`RUN record: ${R.clean(JSON.stringify(run)).slice(0, 900)}`);
  R.saveJson("l15-task-after-cancel", after);
  wt(TASK, "after Cancel");
  await R.sleep(3000);
  wt(TASK, "after Cancel +3 s");
  // Undo
  const undo = page.locator('[data-testid="task-moved-undo"]');
  const hasUndo = (await undo.count()) > 0;
  R.log(`Undo offered: ${hasUndo}`);
  if (hasUndo) {
    const tU = Date.now();
    await undo.click();
    R.log(`pressed Undo at ${new Date(tU).toISOString()}`);
    await R.sleep(2500);
    R.log(`LINE after Undo: ${R.clean(await page.locator('[data-testid="task-moved"]').innerText().catch(() => "(none)"))}`);
    R.log(`ROW after Undo: ${R.clean(await row.innerText().catch(() => "(row gone)"))}`);
    await R.both(page, "l15-04-after-undo");
    const u = await R.getSave("l15-task-after-undo", `/tasks/${TASK}`);
    R.log(`STATUS after Undo: ${u.json?.task?.status} (${u.json?.task?.display?.label}); readyClause ${u.json?.task?.readyClause}; branch ${u.json?.task?.branch}; prUrl ${u.json?.task?.prUrl}`);
    wt(TASK, "after Undo");
  }
  R.writeState({ line15: { running_seen: new Date(t0).toISOString(), cancel_pressed: new Date(tPress).toISOString(), status_left_running_s: (tEnd - tPress) / 1000, words, moved } });
  await close();
});
