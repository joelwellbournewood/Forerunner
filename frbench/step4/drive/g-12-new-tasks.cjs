// Gaps pass (21 Dec), gap 2: the stand-in session ends in about a second (10:56:43.70Z ->
// 10:56:44.68Z with two tasks), so "Stop now"'s confirm lost the race at 10:56:44Z. This adds
// G12_COUNT plain tasks through the Tasks tab's New task dialog (TasksTab.tsx:446 "new-task",
// NewTaskDialog.tsx:205-245: POST /projects/:id/tasks, status ready; no model call), so a session
// has more to run and the Stop kinds can be pressed while it works. Titles are
// "Stop walk task <n>: <word>" with an outcome and one criterion. Ledger rows must not change.
const C = require("./r-common.cjs");
C.run("g-12-new-tasks", async () => {
  if (C.PROFILE !== "/home/frp/fr-4-rehearsal2") throw new Error(`wrong profile ${C.PROFILE}`);
  const id = await C.projectId();
  const count = Number(process.env.G12_COUNT || "10");
  const from = Number(process.env.G12_FROM || "1");
  if (!Number.isInteger(count) || count < 1 || count > 20 || !Number.isInteger(from) || from < 1) throw new Error("G12_COUNT 1-20, G12_FROM >= 1");
  const words = ["dates", "titles", "places", "links", "order", "years", "names", "tags", "notes", "times", "rooms", "hosts", "costs", "pages", "lists", "dots", "rows", "cols", "keys", "ends"];
  const { page, close } = await C.open();
  const l0 = C.ledger();
  await C.goto(page, `/projects/${encodeURIComponent(id)}/tasks`);
  await C.sleep(1200);
  // G12_TITLES ("|"-separated) names the tasks instead (hooks-site, 11:11Z: its chat input was
  // not shown after the failed plan, so the New task dialog adds its tasks).
  const named = String(process.env.G12_TITLES || "").split("|").map((x) => x.trim()).filter(Boolean);
  const list = named.length ? named : Array.from({ length: count }, (_, i) => `Stop walk task ${from + i}: check the ${words[(from + i - 1) % words.length]} in events.json`);
  for (let n = from; n < from + list.length; n++) {
    const title = list[n - from];
    if ((await C.tasks(id)).some((t) => t.title === title)) { C.log(`"${title}" is there already`); continue; }
    await C.click(page, "new-task", { expect: { visible: "new-task-dialog" } });
    const dlg = C.tid(page, "new-task-dialog");
    await dlg.locator('[data-testid="task-title"]').fill(title);
    await dlg.locator('[data-testid="task-outcome"]').fill(named.length ? "Done as the title says." : `Every event in events.json has its ${words[(n - 1) % words.length]} checked.`);
    await dlg.locator('[data-testid="task-criteria"]').fill("node --test passes");
    if (n === from) await C.both(page, "g12-new-task-dialog");
    await C.click(page, "create-task", { expect: { hidden: "new-task-dialog" } });
    await C.waitTasks(id, (ts) => ts.some((t) => t.title === title && t.status === "ready"), { timeout: 15000, what: `"${title}" ready` });
    const t = (await C.tasks(id)).find((x) => x.title === title);
    C.recordId("task", t.id, `New task dialog: ${title}`);
    C.log(`added ${t.id} "${title}": ${t.status}`);
  }
  await C.sleep(800);
  await C.both(page, "g12-tasks-tab");
  const l1 = C.ledger();
  if (l1.rows !== l0.rows) throw new Error(`New task made a model call: ledger rows ${l0.rows} -> ${l1.rows}`);
  const ts = await C.tasks(id);
  C.log(`TASKS (${ts.length}): ${JSON.stringify(ts.map((t) => `${t.title}: ${t.status}`))}`);
  await close();
});
