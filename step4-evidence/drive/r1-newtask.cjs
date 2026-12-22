// R1 part D: Tasks -> 'New task' (free, no model call). Title, What done looks like, Criteria (one per
// line), Who does it: coder (NT_WHO overrides; "default" leaves the dialog's choice), the rest as the
// dialog opens (review level the project's default, no waits-for, priority, no budget). Reads the
// created task back (GET /tasks/<id>) and its row. Usage:
//   node r1-newtask.cjs <label> <title> <outcome> <criteria separated by |>
"use strict";
const R = require("./r1-common.cjs");
const [label, TITLE, OUTCOME, CRIT] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,40}$/.test(label || "") || !TITLE || !OUTCOME) throw new Error("usage: r1-newtask.cjs <label> <title> <outcome> <criteria|...>");
const WHO = process.env.NT_WHO || "coder";
R.run(`r1-newtask-${label}`, async () => {
  const id = R.readState().project_id;
  const enc = encodeURIComponent(id);
  const before = (await R.tasks(id)).map((t) => t.id);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}/tasks`);
  await page.locator('[data-testid="task-row"]').first().waitFor({ timeout: 15000 });
  await R.sleep(1000);
  await page.locator('[data-testid="new-task"]').click();
  const dlg = page.locator('[data-testid="new-task-dialog"]');
  await dlg.waitFor({ timeout: 10000 });
  for (let i = 0; i < 30 && (await dlg.locator('[data-testid="task-who"] option').count()) <= 2; i++) await R.sleep(500);
  await dlg.locator('[data-testid="task-title"]').fill(TITLE);
  await dlg.locator('[data-testid="task-outcome"]').fill(OUTCOME);
  if (CRIT) await dlg.locator('[data-testid="task-criteria"]').fill(CRIT.split("|").map((s) => s.trim()).filter(Boolean).join("\n"));
  if (WHO !== "default") await dlg.locator('[data-testid="task-who"]').selectOption(WHO);
  await R.sleep(800);
  R.log(`REVIEW LEVEL shown: ${R.clean(await dlg.locator('[data-testid="task-risk-tier"] option:checked').innerText().catch(() => "?"))}`);
  R.log(`WHO chosen: ${WHO}; notes: ${R.clean(await dlg.locator('[data-testid="task-who-note"]').allInnerTexts().then((a) => a.join(" | ")).catch(() => ""))}`);
  R.log(`DIALOG: ${R.clean(await dlg.innerText()).slice(0, 1800)}`);
  await R.both(page, `${label}-01-new-task`);
  await dlg.locator('[data-testid="create-task"]').click();
  await R.sleep(2500);
  R.log(`TASK-MOVED line: ${R.clean(await page.locator('[data-testid="task-moved"]').innerText().catch(() => "(none)"))}`);
  const after = await R.tasks(id);
  const nt = after.find((t) => !before.includes(t.id));
  if (!nt) throw new Error("no new task in GET tasks");
  const full = await R.getSave(`${label}-new-task`, `/tasks/${nt.id}`);
  const t = full.json?.task ?? nt;
  R.log(`NEW TASK ${t.id}: "${t.title}" | outcome "${t.outcome}" | criteria ${JSON.stringify(t.acceptanceCriteria)} | status ${t.status} | riskTier ${t.riskTier} | specialist ${t.specialist} | dependsOn ${JSON.stringify(t.dependsOn)} | budget ${JSON.stringify(t.budget ?? t.budgetUsdMicro ?? null)}`);
  const row = page.locator(`[data-testid="task-row"][data-task-id="${t.id}"]`);
  R.log(`ROW: ${R.clean(await row.innerText().catch(() => "?"))}`);
  await R.both(page, `${label}-02-row`);
  R.recordId("task", t.id, `R1 part D ${label}`);
  const st = R.readState();
  const nts = { ...(st.partD_tasks ?? {}) };
  nts[label] = { id: t.id, title: t.title, created_utc: new Date().toISOString() };
  R.writeState({ partD_tasks: nts });
  await close();
});
