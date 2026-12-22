// R0-04 step 8: Approve. Approve sits on the plan card (option "Approve and start" -> Yes), which
// the stand-in cannot make (step 7). So this driver looks for it once more, and when it is not
// there adds two tasks by hand through Tasks -> New task -> Create task (POST /projects/:id/tasks,
// no model call: the ledger row count must not change), so the rest of the walk has tasks to run.
// Exit 5 (not reachable on the stand-in) for Approve itself, with the hand-made tasks recorded.
const C = require("./r-common.cjs");
const TASKS = [
  { title: "Write the club notes page", outcome: "index.html has a heading \"Club notes\".", criteria: "index.html exists\nIt has an h1 that reads Club notes" },
  { title: "List the next three meetings", outcome: "index.html lists the next three meetings.", criteria: "A list with three meeting dates under the heading" },
];
C.run("r-08-approve", async () => {
  const id = await C.projectId();
  const { page, close } = await C.open();
  await C.goto(page, "/inbox");
  await C.sleep(1500);
  const approve = page.locator('[data-testid="option"]', { hasText: /Approve/ });
  const approveCount = await approve.count();
  C.log(`plan card Approve options in the Inbox: ${approveCount}`);
  await C.both(page, "r08a-inbox-no-plan-card");
  if (approveCount > 0) throw new Error("a plan card is there after all: this driver must then press Approve and start -> Yes (not written for the stand-in)");
  const l0 = C.ledger();
  const d0 = C.daemonLogLines();
  const before = (await C.tasks(id)).length;
  await C.goto(page, `/projects/${encodeURIComponent(id)}/tasks`);
  for (const [i, t] of TASKS.entries()) {
    if ((await C.tasks(id)).some((x) => x.title === t.title)) {
      C.log(`task "${t.title}" is already there (an earlier run of this driver): not added again`);
      continue;
    }
    await C.click(page, "new-task", { expect: { visible: "new-task-dialog" } });
    const dlg = C.tid(page, "new-task-dialog");
    const f = (x) => dlg.locator(`[data-testid="${x}"]`);
    await f("task-title").fill(t.title);
    await f("task-outcome").fill(t.outcome);
    await f("task-criteria").fill(t.criteria);
    C.log(`NEW TASK DIALOG ${i + 1}: review level "${C.clean(await f("task-risk-tier").locator("option:checked").innerText())}", who "${C.clean(await f("task-who").locator("option:checked").innerText())}", priority "${C.clean(await f("task-priority").locator("option:checked").innerText())}"`);
    await C.both(page, `r08b-new-task-${i + 1}`);
    await f("create-task").click();
    await C.waitTasks(id, (ts) => ts.some((x) => x.title === t.title), { timeout: 30000, what: `task "${t.title}"` });
    await C.waitFor(page, async (p) => (await p.locator('[data-testid="new-task-dialog"]').count()) === 0, 10000);
    const made = (await C.tasks(id)).find((x) => x.title === t.title);
    C.recordId("task", made.id, t.title);
    C.log(`task ${i + 1} made: ${made.id} status ${made.status}`);
  }
  await C.sleep(1500);
  const rows = await page.locator('[data-testid="task-row"]').allInnerTexts();
  C.log(`TASK ROWS: ${JSON.stringify(rows.map(C.clean))}`);
  await C.both(page, "r08c-tasks");
  const l1 = C.ledger();
  const d1 = C.daemonLogLines();
  C.log(`tasks ${before} -> ${(await C.tasks(id)).length}; ledger rows ${l0.rows} -> ${l1.rows}; daemon-shell.log lines ${d0} -> ${d1}`);
  if (l1.rows !== l0.rows) throw new Error("adding a task by hand changed the ledger");
  await C.stepApi("08-approve");
  await close();
  throw new C.NotReachable("Approve is on the plan card, which the stand-in cannot make; two tasks were added by hand (New task -> Create task) with no ledger change so the walk goes on");
});
