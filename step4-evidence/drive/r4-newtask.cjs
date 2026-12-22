// R4 (copied from r3b-newtask.cjs, itself copied from r2-newtask.cjs): Tasks -> New task (free, no model call). Title, What done looks like, Criteria (one per line,
// separated by |), Who does it (NT_WHO: researcher|coder|...), no budget (the budget goes in through
// the drawer, as the methods say). Reads the created task back and its row; records the id.
// Usage: S4_PROFILE=... S4_RUN=r4 S4_PKEY=<key> NT_WHO=coder NT_TIER=1|2 node r4-newtask.cjs <label> <title> <outcome> <criteria|...>
"use strict";
const R = require("./r4-common.cjs");
const [label, TITLE, OUTCOME, CRIT] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,40}$/.test(label || "") || !TITLE || !OUTCOME) throw new Error("usage: r4-newtask.cjs <label> <title> <outcome> <criteria|...>");
const WHO = process.env.NT_WHO || "coder";
const TIER = process.env.NT_TIER || "";
R.run(`r4-newtask-${label}`, async () => {
  const l0 = R.ledgerShow();
  const id = R.projectOf();
  const enc = encodeURIComponent(id);
  const before = (await R.tasks(id)).map((t) => t.id);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}/tasks`);
  await R.sleep(2000);
  await page.locator('[data-testid="new-task"]:visible').first().click();
  const dlg = page.locator('[data-testid="new-task-dialog"]');
  await dlg.waitFor({ timeout: 10000 });
  for (let i = 0; i < 30 && (await dlg.locator('[data-testid="task-who"] option').count()) <= 2; i++) await R.sleep(500);
  R.log(`WHO options: ${JSON.stringify(await dlg.locator('[data-testid="task-who"] option').evaluateAll((os) => os.map((o) => `${o.value}=${o.textContent}`)))}`);
  await dlg.locator('[data-testid="task-title"]').fill(TITLE);
  await dlg.locator('[data-testid="task-outcome"]').fill(OUTCOME);
  if (CRIT) await dlg.locator('[data-testid="task-criteria"]').fill(CRIT.split("|").map((s) => s.trim()).filter(Boolean).join("\n"));
  await dlg.locator('[data-testid="task-who"]').selectOption(WHO);
  await R.sleep(500);
  R.log(`REVIEW LEVEL options: ${JSON.stringify(await dlg.locator('[data-testid="task-risk-tier"] option').evaluateAll((os) => os.map((o) => `${o.value}=${o.textContent}`)))}`);
  if (TIER) await dlg.locator('[data-testid="task-risk-tier"]').selectOption(TIER);
  R.log(`REVIEW LEVEL chosen: ${R.clean(await dlg.locator('[data-testid="task-risk-tier"] option:checked').innerText().catch(() => "?"))}`);
  await R.sleep(800);
  R.log(`DIALOG: ${R.clean(await dlg.innerText()).slice(0, 2500)}`);
  await R.both(page, `${label}-01-new-task`);
  await dlg.locator('[data-testid="create-task"]').click();
  await R.sleep(2500);
  const after = await R.tasks(id);
  const nt = after.find((t) => !before.includes(t.id));
  if (!nt) {
    R.log(`NO NEW TASK; dialog now: ${R.clean(await dlg.innerText().catch(() => "(gone)")).slice(-1500)}`);
    await R.both(page, `${label}-03-no-task`);
    throw new Error("no new task in GET tasks");
  }
  const full = await R.getSave(`${label}-new-task`, `/tasks/${nt.id}`);
  const t = full.json?.task ?? nt;
  R.log(`NEW TASK ${t.id}: "${t.title}" | status ${t.status} | specialist ${t.specialist} | riskTier ${t.riskTier} | budget ${JSON.stringify(t.budget ?? null)} | capSource ${t.capSource}`);
  const row = page.locator(`[data-testid="task-row"][data-task-id="${t.id}"]`);
  await row.waitFor({ timeout: 15000 }).catch(() => {});
  R.log(`ROW: ${R.clean(await row.innerText().catch(() => "?"))}`);
  await R.both(page, `${label}-02-row`);
  R.recordId("task", t.id, `R4 ${label}`);
  const st = R.readState();
  R.writeState({ tasks: { ...(st.tasks ?? {}), [label]: { id: t.id, title: t.title, project: id, specialist: t.specialist, riskTier: t.riskTier, created_utc: new Date().toISOString() } } });
  const l1 = R.ledgerShow();
  if (l1.rows !== l0.rows) R.log(`NOTE: ledger rows changed ${l0.rows} -> ${l1.rows}`);
  await close();
});
