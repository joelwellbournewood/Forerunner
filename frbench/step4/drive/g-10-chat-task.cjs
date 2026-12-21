// Gaps pass (21 Dec), gap 2: add tasks through the project's chat with "add a task: <title>"
// (a fixed-pattern command, packages/commands/src/intent.ts:940-1003: no model call). First run
// (10:49Z) found it adds at once with no read-back ('Added "<title>" to <project>. It runs at your
// next Start. Undo'), so the driver waits for that answer. G10_TASKS holds the titles, separated
// by "|". Checks after each: the task is listed by GET /projects/:id/tasks and the cost ledger
// has no new row.
const C = require("./r-common.cjs");
C.run("g-10-chat-task", async () => {
  if (C.PROFILE !== "/home/frp/fr-4-rehearsal2") throw new Error(`wrong profile ${C.PROFILE}`);
  const id = await C.projectId();
  const titles = String(process.env.G10_TASKS || "").split("|").map((s) => s.trim()).filter(Boolean);
  if (!titles.length || titles.some((t) => !/^[A-Za-z0-9 .,'()_-]{3,120}$/.test(t))) throw new Error(`G10_TASKS must hold 1+ plain titles: ${JSON.stringify(titles)}`);
  const { page, close } = await C.open();
  const before = await C.tasks(id);
  C.log(`tasks before: ${before.length} ${JSON.stringify(before.map((t) => `${t.title}: ${t.status}`))}`);
  let n = 0;
  for (const title of titles) {
    n++;
    if (before.some((t) => t.title === title)) {
      const t = before.find((x) => x.title === title);
      C.log(`task "${title}" is there already (${t.id}, ${t.status}): not added again`);
      if (!C.runId("task") || !require("node:fs").readFileSync("/tmp/frbench/step4/driver-ids.json", "utf8").includes(t.id)) C.recordId("task", t.id, `chat: add a task: ${title} (added at 10:49Z, read-back wait timed out)`);
      continue;
    }
    const l0 = C.ledger();
    const t0 = Date.now();
    const r = await C.chat(page, id, `add a task: ${title}`, { timeout: 60000, label: `g10-task${n}` });
    C.log(`TASK ${n} ANSWER (${Date.now() - t0} ms): ${C.clean(r.after ?? r.tail)}`);
    await C.both(page, `g10-task${n}-answered`);
    const ok = await C.waitTasks(id, (ts) => ts.some((t) => t.title === title), { timeout: 20000, what: `task "${title}" listed` }).then(() => true, () => false);
    const l1 = C.ledger();
    if (l1.rows !== l0.rows) throw new Error(`"add a task" made a model call: ledger rows ${l0.rows} -> ${l1.rows}`);
    if (!ok) throw new Error(`task "${title}" not listed by GET tasks after Yes`);
    const t = (await C.tasks(id)).find((x) => x.title === title);
    C.recordId("task", t.id, `chat: add a task: ${title}`);
    C.log(`task ${t.id}: status ${t.status}, outcome ${JSON.stringify(t.outcome ?? null)}, criteria ${JSON.stringify(t.acceptance_criteria ?? t.criteria ?? null)}`);
  }
  await C.goto(page, `/projects/${encodeURIComponent(id)}/tasks`);
  await C.sleep(1500);
  C.log(`TASK ROWS: ${JSON.stringify((await page.locator('[data-testid="task-row"]').allInnerTexts()).map(C.clean))}`);
  await C.both(page, "g10-tasks-tab");
  await C.stepApi(`g10-tasks-${id.slice(-6)}`);
  await close();
});
