// R1 line 14 (second part, free): on the Chat tab, which of the person's lines carry 'Make this a
// task' (the footer line and the Peru question are the last two); press it under "the footer should
// show the year", read the New task dialog as it opens (title, what done looks like, criteria,
// review level, who, priority, budget), press Create, read the created line and the new task.
"use strict";
const R = require("./r1-common.cjs");
const LINE = "the footer should show the year";
R.run("r1-14c", async () => {
  const id = R.readState().project_id;
  const enc = encodeURIComponent(id);
  const before = (await R.tasks(id)).map((t) => t.id);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}/chat`);
  await page.locator('[data-testid="chat-human"]').first().waitFor({ timeout: 15000 });
  await R.sleep(2000);
  const humans = page.locator('[data-testid="chat-human"]');
  const n = await humans.count();
  const map = [];
  for (let i = 0; i < n; i++) {
    const h = humans.nth(i);
    const said = R.clean(await h.innerText()).replace(/Make this a task$/, "").trim();
    map.push({ said: said.slice(0, 90), makeTask: (await h.locator('[data-testid="make-task"]').count()) > 0 });
  }
  R.log(`PERSON LINES and 'Make this a task' (${n}): ${JSON.stringify(map)}`);
  R.saveJson("l14c-make-task-map", map);
  const target = humans.filter({ hasText: LINE }).last();
  await target.scrollIntoViewIfNeeded();
  await R.both(page, "l14c-01-chat-lines");
  await target.locator('[data-testid="make-task"]').click();
  const dlg = page.locator('[data-testid="new-task-dialog"]');
  await dlg.waitFor({ timeout: 10000 });
  await R.sleep(1200);
  const val = async (tid) => dlg.locator(`[data-testid="${tid}"]`).inputValue().catch(() => "?");
  const selText = async (tid) => dlg.locator(`[data-testid="${tid}"] option:checked`).innerText().catch(() => "?");
  const fields = {
    title: await val("task-title"),
    outcome: await val("task-outcome"),
    criteria: await val("task-criteria"),
    review: await selText("task-risk-tier"),
    who: await selText("task-who"),
    priority: await selText("task-priority"),
    budget: await val("task-budget"),
  };
  R.log(`NEW TASK DIALOG as opened: ${JSON.stringify(fields)}`);
  R.log(`DIALOG text: ${R.clean(await dlg.innerText()).slice(0, 1200)}`);
  await R.both(page, "l14c-02-new-task-dialog");
  await dlg.locator('[data-testid="create-task"]').click();
  await page.locator('[data-testid="task-created"]').waitFor({ timeout: 15000 }).catch(() => {});
  await R.sleep(1000);
  R.log(`CREATED line: ${R.clean(await page.locator('[data-testid="task-created"]').innerText().catch(() => "(none)"))}`);
  await R.both(page, "l14c-03-created");
  const after = await R.tasks(id);
  const nt = after.find((t) => !before.includes(t.id));
  if (nt) {
    const full = await R.getSave("l14c-new-task", `/tasks/${nt.id}`);
    const t = full.json?.task ?? nt;
    R.log(`NEW TASK ${t.id}: title "${t.title}" | outcome "${t.outcome}" | criteria ${JSON.stringify(t.acceptanceCriteria)} | status ${t.status} | riskTier ${t.riskTier} | specialist ${t.specialist} | priority ${t.priority}`);
    R.recordId("task", t.id, "R1 line 14 footer task (Make this a task)");
    R.writeState({ footer_task: { id: t.id, title: t.title, criteria: t.acceptanceCriteria, created_utc: new Date().toISOString() } });
  } else R.log("NO NEW TASK found in GET tasks");
  await close();
});
