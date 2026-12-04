// w8j-chf-budgets walk: `set` types every budget the person sets (in CHF) through the UI;
// `read <label>` reads every screen and route that shows them. Usage:
//   node w8j-walk.cjs <bench> set
//   node w8j-walk.cjs <bench> read <label>
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const R = require(process.env.FR_RECORDER);

const [, , bench, mode, label = "read"] = process.argv;
const out = path.join("/tmp/frbench", bench, "steps", "w8j-chf-walk.json");
const result = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : {};
const save = () => fs.writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);

const PROJECT = "Budgets";
const TASK = "Write the note";

async function changeSetting(page, key, fill, stepLabel) {
  await page.goto(`${R.bench(bench).uiUrl}/settings`);
  await page.waitForSelector('[data-testid="setting-row"]', { timeout: 20000 });
  const adv = page.locator('[data-testid="settings-advanced-summary"]');
  if (await adv.count()) {
    const open = await page.locator('[data-testid="settings-advanced"]').getAttribute("open");
    if (open === null) await adv.click();
  }
  const row = page.locator(`[data-testid="setting-row"][data-key="${key}"]`).last();
  await row.locator('[data-testid="setting-change"]').click();
  const dialog = page.locator('[data-testid="setting-dialog"]');
  await dialog.waitFor();
  await fill(dialog);
  await R.step(page, `${stepLabel} typed`);
  await dialog.locator('[data-testid="setting-apply"]').click();
  const yes = dialog.getByRole("button", { name: "Yes" });
  try {
    await yes.waitFor({ timeout: 8000 });
    const card = (await dialog.innerText()).replace(/\s+/g, " ");
    await R.step(page, `${stepLabel} card`);
    await yes.click();
    await page.waitForTimeout(1500);
    return card;
  } catch {
    await page.waitForTimeout(1500);
    return (await dialog.innerText()).replace(/\s+/g, " ");
  } finally {
    await R.step(page, `${stepLabel} done`);
    await page.keyboard.press("Escape").catch(() => {});
  }
}

async function setAll(page) {
  const b = R.bench(bench);
  let projects = await R.api(bench, "GET", "/projects");
  let project = (projects.projects ?? projects).find?.((p) => p.name === PROJECT);
  if (!project) {
    project = await R.api(bench, "POST", "/projects", {
      name: PROJECT,
      goal: "A page that says hello",
      switch: true,
    });
    project = project.project ?? project;
  }
  const projectId = project.id;
  let tasks = await R.api(bench, "GET", `/projects/${projectId}/tasks`);
  tasks = tasks.tasks ?? tasks;
  let task = tasks.find((t) => t.title === TASK);
  if (!task) {
    task = await R.api(bench, "POST", `/projects/${projectId}/tasks`, {
      title: TASK,
      outcome: "the note is written",
      criteria: ["the note is written"],
      riskTier: 0,
      status: "ready",
    });
    task = task.task ?? task;
  }
  result.projectId = projectId;
  result.taskId = task.id;
  result.set = result.set ?? {};
  if (!process.env.SKIP_FIRST3) result.set.projectBudget = await changeSetting(
    page,
    "project.budget",
    (d) => d.locator('[data-testid="setting-value"]').fill("20"),
    "set project budget 20",
  );
  if (!process.env.SKIP_FIRST3) result.set.sessionCap = await changeSetting(
    page,
    "project.session_cap",
    (d) => d.locator('[data-testid="setting-value"]').fill("8"),
    "set session budget 8",
  );
  if (!process.env.SKIP_FIRST3) result.set.monthlyCap = await changeSetting(
    page,
    "human.monthly_cap",
    (d) => d.locator('[data-testid="setting-value"]').fill("120"),
    "set monthly cap 120",
  );
  if (!process.env.SKIP_JOBS) result.set.calibration = await changeSetting(
    page,
    "human.calibration",
    (d) => d.locator('[data-testid="setting-field-budget_chf"]').fill("6"),
    "set calibration run cap 6",
  );
  if (!process.env.SKIP_JOBS) result.set.handover = await changeSetting(
    page,
    "project.handover",
    async (d) => {
      const on = d.locator('[data-testid="setting-field-enabled"]');
      if ((await on.count()) && !(await on.isChecked())) await on.check();
      await d.locator('[data-testid="setting-field-budget_chf"]').fill("4");
    },
    "set handover run cap 4",
  );
  // The plan allowance (Settings, Accounts and keys: the subscription's monthly allowance).
  await page.goto(`${b.uiUrl}/settings`);
  await page.waitForSelector('[data-testid="settings-advanced-summary"]', { timeout: 20000 });
  await page.locator('[data-testid="settings-advanced-summary"]').click();
  await page.waitForTimeout(1500);
  const plan = page.locator('[data-testid="plan-allowance-input"]');
  if (await plan.count()) {
    await plan.fill("160");
    await page.locator('[data-testid="plan-allowance-save"]').click();
    await page.waitForTimeout(1500);
    result.set.planAllowance = (
      await page.locator('[data-testid="plan-allowance-section"]').innerText()
    ).replace(/\s+/g, " ");
    await R.step(page, "set plan allowance 160");
  } else {
    result.set.planAllowance = "no plan allowance field";
  }
  // The task's own budget: the drawer's Edit.
  if (process.env.SKIP_TASK) return save();
  await page.goto(`${b.uiUrl}/projects/${projectId}/tasks?task=${task.id}`);
  await page.locator('[data-testid="drawer-action-edit"]').click();
  await page.locator('[data-testid="edit-budget"]').fill("2");
  await R.step(page, "set task budget 2 typed");
  await page.locator('[data-testid="save-task"]').click();
  await page.waitForTimeout(2000);
  await R.step(page, "set task budget 2 saved");
  save();
}

const pick = (rows, key) =>
  (rows.settings ?? rows).filter((s) => s.key === key).map((s) => ({ key: s.key, value: s.value }));

async function readAll(page) {
  const b = R.bench(bench);
  const { projectId, taskId } = result;
  const at = {};
  const settings = await R.api(bench, "GET", "/settings");
  at.settingsApi = [
    ...pick(settings, "human.monthly_cap"),
    ...pick(settings, "project.budget"),
    ...pick(settings, "project.session_cap"),
    ...pick(settings, "human.calibration"),
    ...pick(settings, "project.handover"),
  ];
  at.planAllowanceApi = await R.api(bench, "GET", "/settings/plan-allowance").catch((e) => ({
    error: String(e),
  }));
  const tv = await R.api(bench, "GET", `/projects/${projectId}/tasks`);
  const t = (tv.tasks ?? tv).find((x) => x.id === taskId);
  at.taskApi = t ? { budget: t.budget } : null;
  const me = await R.api(bench, "GET", "/me").catch(() => null);
  at.meCap = me ? (me.monthlyCap ?? me.monthly_cap ?? null) : null;
  const sc = await R.api(bench, "GET", `/projects/${projectId}/start-check`).catch(() => null);
  at.startCheck = sc ? { sessionBudget: sc.sessionBudget, monthlyCap: sc.monthlyCap } : null;

  await page.goto(`${b.uiUrl}/settings`);
  await page.waitForSelector('[data-testid="setting-row"]', { timeout: 20000 });
  const adv = page.locator('[data-testid="settings-advanced-summary"]');
  if (await adv.count()) await adv.click();
  await page.waitForTimeout(800);
  const rowText = async (key) => {
    const rows = page.locator(`[data-testid="setting-row"][data-key="${key}"]`);
    const n = await rows.count();
    const texts = [];
    for (let i = 0; i < n; i++) texts.push((await rows.nth(i).innerText()).replace(/\s+/g, " "));
    return texts;
  };
  at.settings = {
    projectBudget: await rowText("project.budget"),
    sessionCap: await rowText("project.session_cap"),
    monthlyCap: await rowText("human.monthly_cap"),
    calibration: await rowText("human.calibration"),
    handover: await rowText("project.handover"),
  };
  const plan = page.locator('[data-testid="plan-allowance-section"]');
  at.planAllowance = (await plan.count())
    ? (await plan.innerText()).replace(/\s+/g, " ")
    : "no plan allowance section";
  await page
    .locator('[data-testid="setting-row"][data-key="project.budget"]')
    .last()
    .scrollIntoViewIfNeeded();
  await R.step(page, `${label} settings project budget`);
  await page.locator('[data-testid="setting-row"][data-key="human.monthly_cap"]').first().scrollIntoViewIfNeeded();
  await R.step(page, `${label} settings money`);
  if (await plan.count()) {
    await plan.scrollIntoViewIfNeeded();
    await R.step(page, `${label} plan allowance`);
  }
  await page.goto(`${b.uiUrl}/projects/${projectId}/tasks?task=${taskId}`);
  await page.waitForSelector(`[data-testid="task-row"][data-task-id="${taskId}"]`, {
    timeout: 20000,
  });
  await page.waitForTimeout(800);
  at.taskRow = (
    await page.locator(`[data-testid="task-row"][data-task-id="${taskId}"]`).innerText()
  ).replace(/\s+/g, " ");
  const drawer = page.locator('[role="dialog"], [data-testid="task-drawer"]').last();
  at.drawerTop = (await drawer.innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 300);
  await R.step(page, `${label} task drawer`);
  await page.locator('[data-testid="drawer-action-edit"]').click();
  at.editBudget = await page.locator('[data-testid="edit-budget"]').inputValue();
  await R.step(page, `${label} task edit budget`);
  result[`at_${label}`] = at;
  save();
  console.log(JSON.stringify(at, null, 1));
}

(async () => {
  const { browser, page } = await R.openApp(bench);
  try {
    await R.skipSetup(page).catch(() => {});
    if (mode === "set") await setAll(page);
    else await readAll(page);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
