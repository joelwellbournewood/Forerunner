// Spend walk: budgets set through the UI at the bench rate, sessions that really spend.
const path = require("node:path");
const fs = require("node:fs");
const REPO = process.env.REPO_ROOT;
const R = require(path.join(REPO, "scripts/bench/recorder.cjs"));
const name = process.argv[2];
const label = process.argv[3] ?? "spend";
const out = { label };
const ui = () => R.bench(name).uiUrl;

async function settings(page) {
  await page.goto(`${ui()}/settings`);
  await page.waitForTimeout(2500);
  const adv = page.getByTestId("settings-advanced-summary");
  if (await adv.count()) {
    const open = await page.getByTestId("settings-advanced").evaluate((d) => d.open);
    if (!open) await adv.click();
    await page.waitForTimeout(800);
  }
}
async function changeSetting(page, rowLabel, scopeText, value, shot) {
  await settings(page);
  let rows = page
    .getByTestId("setting-row")
    .filter({ has: page.getByTestId("setting-label").getByText(rowLabel, { exact: true }) });
  if (scopeText) rows = rows.filter({ hasText: scopeText });
  await rows.first().getByTestId("setting-change").click();
  const dialog = page.getByTestId("setting-dialog");
  await dialog.waitFor();
  await dialog.getByTestId("setting-value").fill(value);
  await dialog.getByTestId("setting-apply").click();
  await page.waitForTimeout(1500);
  if (await dialog.getByTestId("command-yes").count()) await dialog.getByTestId("command-yes").click();
  await dialog.getByTestId("command-done").waitFor({ timeout: 15000 });
  const done = await R.step(page, `${label}-${shot}`);
  await dialog.getByTestId("command-close").click().catch(() => undefined);
  return done.split("\n").filter((l) => /CHF/.test(l)).slice(-3);
}
async function newTask(page, projectId, title, budget) {
  await page.goto(`${ui()}/projects/${projectId}/tasks`);
  await page.waitForTimeout(2000);
  await page.getByTestId("new-task").click();
  const dlg = page.getByRole("dialog");
  await dlg.getByTestId("task-title").fill(title);
  await dlg.getByTestId("task-outcome").fill(`${title} is done`);
  if (budget) await dlg.getByTestId("task-budget").fill(budget);
  await dlg.getByTestId("create-task").click();
  await page.waitForTimeout(2000);
}
async function startThroughDialog(page, projectId, budget, shot) {
  await page.goto(`${ui()}/projects/${projectId}/summary`);
  await page.waitForTimeout(2500);
  await page.getByRole("button", { name: /Start session/ }).first().click();
  await page.waitForTimeout(2000);
  const box = page.locator('input[name="budget"]');
  if (budget) await box.fill(budget);
  await R.step(page, `${label}-${shot}-dialog`);
  const before = new Set((await R.api(name, "GET", "/sessions")).map((s) => s.id));
  await page.getByTestId("confirm-start-session").click();
  let id = null;
  await R.until(
    async () => {
      const all = await R.api(name, "GET", "/sessions");
      const s = all.find((x) => !before.has(x.id) && x.projectId === projectId);
      id = s?.id ?? null;
      return Boolean(id);
    },
    30000,
    1000,
    "session started",
  );
  await R.waitForSession(name, id, 240000).catch((e) => (out[`${shot}WaitErr`] = String(e)));
  const s = await R.api(name, "GET", `/sessions/${id}`);
  const tasks = await R.api(name, "GET", `/projects/${projectId}/tasks`);
  const proj = await R.api(name, "GET", `/projects/${projectId}`);
  await page.goto(`${ui()}/sessions/${id}`);
  await page.waitForTimeout(3000);
  const sp = await R.step(page, `${label}-${shot}-session`);
  return {
    id,
    status: s.status,
    statusText: s.statusText,
    budgetCap: s.budgetCap,
    spent: s.spent,
    summary: s.summary,
    tasks: tasks.map((t) => ({ title: t.title, status: t.status, budget: t.budget, spent: t.spent ?? t.cost })),
    project: { budget: proj.budget, spent: proj.spent ?? proj.spentTotal },
    page: sp.split("\n").filter((l) => /CHF|budget/i.test(l)).slice(0, 14),
  };
}

(async () => {
  const { browser, page } = await R.openApp(name);
  try {
    await R.skipSetup(page).catch(() => undefined);
    if (process.env.MODE === "taskstop") {
      const d = await R.api(name, "POST", "/projects", { name: "Cranes", goal: "Notes about cranes" });
      await newTask(page, d.id, "Write the heron essay", "0.12");
      out.D = await startThroughDialog(page, d.id, "", "task-012");
      await page.goto(`${ui()}/projects/${d.id}/tasks`);
      await page.waitForTimeout(2500);
      const tt = await R.step(page, `${label}-task-012-tasks`);
      out.Dtasks = tt.split("\n").filter((l) => /CHF|budget/i.test(l)).slice(0, 10);
      await page.goto(`${ui()}/inbox`);
      await page.waitForTimeout(2500);
      const ib = await R.step(page, `${label}-inbox`);
      out.inbox = ib.split("\n").filter((l) => /CHF|budget/i.test(l)).slice(0, 20);
      return;
    }
    // A: task budget CHF 0.20 typed in New task; no project budget.
    const a = await R.api(name, "POST", "/projects", { name: "Herons", goal: "Notes about herons" });
    await newTask(page, a.id, "Write the heron page", "0.20");
    out.A = await startThroughDialog(page, a.id, "", "task-020");
    // B: project budget CHF 0.30 through Settings.
    const b = await R.api(name, "POST", "/projects", { name: "Egrets", goal: "Notes about egrets" });
    out.Bset = await changeSetting(page, "Project budget", "Egrets", "0.30", "egrets-030");
    await newTask(page, b.id, "Write the heron list", "");
    await newTask(page, b.id, "Write the heron map", "");
    out.B = await startThroughDialog(page, b.id, "", "project-030");
    // C: session budget CHF 0.40 typed in the Start dialog.
    const c = await R.api(name, "POST", "/projects", { name: "Storks", goal: "Notes about storks" });
    await newTask(page, c.id, "Write the heron diary", "");
    await newTask(page, c.id, "Write the heron atlas", "");
    await newTask(page, c.id, "Write the heron song", "");
    out.C = await startThroughDialog(page, c.id, "0.40", "session-040");
    await page.goto(`${ui()}/inbox`);
    await page.waitForTimeout(2500);
    const ib = await R.step(page, `${label}-inbox`);
    out.inbox = ib.split("\n").filter((l) => /CHF|budget/i.test(l)).slice(0, 20);
    out.problems = R.problems(name);
  } catch (e) {
    out.error = String(e?.stack ?? e);
    await R.step(page, `${label}-error`).catch(() => undefined);
  } finally {
    fs.writeFileSync(path.join(process.env.OUT_DIR, `${label}.json`), JSON.stringify(out, null, 2));
    await browser.close();
  }
})();
