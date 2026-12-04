// Review walk for w8j-chf-budgets. Usage: node walk.cjs <bench> <phase> <label>
//   phase set:  create the projects, set every budget through Settings and New task (any code)
//   phase read: read every screen the budgets show on
//   phase edit: Edit a task budget in the drawer, Undo, New task with a budget
//   phase stop: start a session on the small-budget project and read the result
const path = require("node:path");
const fs = require("node:fs");
const REPO = process.env.REPO_ROOT;
const R = require(path.join(REPO, "scripts/bench/recorder.cjs"));
const name = process.argv[2];
const phase = process.argv[3];
const label = process.argv[4] ?? phase;
const outFile = path.join(process.env.OUT_DIR, `${label}.json`);
const out = { phase, label };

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

async function changeSetting(page, rowLabel, scopeText, fill, shot) {
  await settings(page);
  let rows = page
    .getByTestId("setting-row")
    .filter({ has: page.getByTestId("setting-label").getByText(rowLabel, { exact: true }) });
  if (scopeText) rows = rows.filter({ hasText: scopeText });
  const n = await rows.count();
  if (!n) throw new Error(`no row ${rowLabel}`);
  await rows.first().getByTestId("setting-change").click();
  const dialog = page.getByTestId("setting-dialog");
  await dialog.waitFor();
  await fill(dialog);
  await R.step(page, `${label}-${shot}-typed`);
  await dialog.getByTestId("setting-apply").click();
  await page.waitForTimeout(1500);
  if (await dialog.getByTestId("command-yes").count()) {
    await R.step(page, `${label}-${shot}-card`);
    await dialog.getByTestId("command-yes").click();
  }
  await dialog.getByTestId("command-done").waitFor({ timeout: 15000 });
  const done = await R.step(page, `${label}-${shot}-done`);
  await dialog.getByTestId("command-close").click().catch(() => undefined);
  return done.split("\n").filter((l) => /CHF|budget|Budget/.test(l)).slice(-6);
}

async function project(nameText) {
  const ps = await R.api(name, "GET", "/projects");
  return ps.find((p) => p.name === nameText);
}

async function setPhase(page) {
  const budgets =
    (await project("Budgets")) ??
    (await R.api(name, "POST", "/projects", { name: "Budgets", goal: "Pages for the club" }));
  const birds =
    (await project("Bird notes")) ??
    (await R.api(name, "POST", "/projects", { name: "Bird notes", goal: "Notes about birds" }));
  out.projects = { budgets: budgets.id, birds: birds.id };
  const money = (v) => async (d) => {
    await d.getByTestId("setting-value").fill(v);
  };
  out.setProject = await changeSetting(page, "Project budget", "Budgets", money("20"), "project-20");
  out.setBirds = await changeSetting(page, "Project budget", "Bird notes", money("0.06"), "birds-006");
  out.setSession = await changeSetting(page, "Budget per session", "Budgets", money("8"), "session-8");
  out.setMonthly = await changeSetting(page, "Monthly spending cap", null, money("120"), "monthly-120");
  out.setCalibration = await changeSetting(
    page,
    "Monthly critic calibration",
    null,
    async (d) => {
      await d.getByTestId("setting-field-budget_chf").fill("6");
    },
    "calibration-6",
  );
  out.setHandover = await changeSetting(
    page,
    "Monthly handover test",
    "Budgets",
    async (d) => {
      const box = d.getByTestId("setting-field-enabled");
      if (!(await box.isChecked())) await box.check();
      await d.getByTestId("setting-field-budget_chf").fill("4");
    },
    "handover-4",
  );
  // The allowance (Advanced).
  await settings(page);
  const input = page.getByTestId("plan-allowance-input");
  await input.fill("160");
  await page.getByTestId("plan-allowance-save").click();
  await page.waitForTimeout(1500);
  out.allowance = (await page.getByTestId("plan-allowance-current").textContent()) ?? "";
  await R.step(page, `${label}-allowance-160`);
  // New task with a budget of 2 (Tasks tab).
  await page.goto(`${ui()}/projects/${budgets.id}/tasks`);
  await page.waitForTimeout(2500);
  await page.getByTestId("new-task").click();
  const dlg = page.getByRole("dialog");
  await dlg.getByTestId("task-title").fill("Write the menu page");
  await dlg.getByTestId("task-outcome").fill("menu.html lists the dishes");
  await dlg.getByTestId("task-budget").fill("2");
  await R.step(page, `${label}-newtask-2-typed`);
  await dlg.getByTestId("create-task").click();
  await page.waitForTimeout(2500);
  await R.step(page, `${label}-newtask-2-saved`);
  // A task on Bird notes for the stop walk.
  await page.goto(`${ui()}/projects/${birds.id}/tasks`);
  await page.waitForTimeout(2000);
  await page.getByTestId("new-task").click();
  const dlg2 = page.getByRole("dialog");
  await dlg2.getByTestId("task-title").fill("Write the heron page");
  await dlg2.getByTestId("task-outcome").fill("heron.md exists");
  await dlg2.getByTestId("create-task").click();
  await page.waitForTimeout(2000);
}

async function readPhase(page) {
  const budgets = await project("Budgets");
  const birds = await project("Bird notes");
  await settings(page);
  const text = await R.step(page, `${label}-settings`);
  const lines = text.split("\n");
  const grab = (re) => lines.filter((l) => re.test(l));
  out.settings = {
    session: lines.slice(lines.indexOf("Budget per session"), lines.indexOf("Budget per session") + 3),
    monthly: lines.slice(lines.indexOf("Monthly spending cap"), lines.indexOf("Monthly spending cap") + 2),
    allowance: grab(/^Now: /),
    rows: grab(/Project budget|Monthly critic calibration|Monthly handover test\t|Budget per session\t|Monthly spending cap\t/),
  };
  out.api = {
    settings: (await R.api(name, "GET", "/settings")).filter((r) =>
      ["project.budget", "project.session_cap", "human.calibration", "project.handover", "human.monthly_cap"].includes(r.key),
    ).map((r) => ({ key: r.key, scope: r.scopeId, value: r.value })),
    allowance: await R.api(name, "GET", "/settings/plan-allowance"),
  };
  // Home cards.
  await page.goto(`${ui()}/`);
  await page.waitForTimeout(2500);
  const home = await R.step(page, `${label}-home`);
  out.home = home.split("\n").filter((l) => /CHF/.test(l));
  // Project page overview.
  await page.goto(`${ui()}/projects/${budgets.id}/summary`);
  await page.waitForTimeout(2500);
  const ov = await R.step(page, `${label}-project-overview`);
  out.overview = ov.split("\n").filter((l) => /CHF|budget/i.test(l));
  // Tasks tab row and the drawer.
  await page.goto(`${ui()}/projects/${budgets.id}/tasks`);
  await page.waitForTimeout(2500);
  const tasksText = await R.step(page, `${label}-tasks`);
  out.tasks = tasksText.split("\n").filter((l) => /CHF/.test(l));
  const rows = page.getByTestId("task-row");
  out.rows = [];
  for (let i = 0; i < (await rows.count()); i++) {
    out.rows.push({
      title: (await rows.nth(i).getByTestId("task-title").textContent()) ?? "",
      cap: (await rows.nth(i).getByTestId("task-cap").textContent().catch(() => "")) ?? "",
    });
  }
  const menu = rows.filter({ hasText: "Write the menu page" });
  if (await menu.count()) {
    await menu.first().getByTestId("task-title").click();
    const drawer = page.getByTestId("task-drawer");
    await drawer.waitFor();
    await page.waitForTimeout(1200);
    const dt = await R.step(page, `${label}-drawer`);
    out.drawer = dt.split("\n").filter((l) => /CHF|budget/i.test(l));
    await drawer.getByTestId("drawer-action-edit").click();
    const form = drawer.getByTestId("edit-task-form");
    await form.waitFor();
    out.editBudget = await form.getByTestId("edit-budget").inputValue();
    await R.step(page, `${label}-drawer-edit`);
    await page.keyboard.press("Escape");
  }
  // The Start dialog.
  await page.goto(`${ui()}/projects/${budgets.id}/summary`);
  await page.waitForTimeout(2000);
  const start = page.getByRole("button", { name: /Start session/ });
  if (await start.count()) {
    await start.first().click();
    await page.waitForTimeout(2000);
    const st = await R.step(page, `${label}-start-dialog`);
    out.startDialog = st.split("\n").filter((l) => /CHF|budget/i.test(l));
    await page.keyboard.press("Escape");
  }
  out.startCheck = await R.api(name, "GET", `/projects/${budgets.id}/start-check`).catch((e) => String(e));
  out.birdsBudget = (await R.api(name, "GET", `/projects/${birds.id}`)).budget;
}

async function editPhase(page) {
  const budgets = await project("Budgets");
  await page.goto(`${ui()}/projects/${budgets.id}/tasks`);
  await page.waitForTimeout(2500);
  const rows = page.getByTestId("task-row");
  await rows.filter({ hasText: "Write the menu page" }).first().getByTestId("task-title").click();
  const drawer = page.getByTestId("task-drawer");
  await drawer.waitFor();
  await drawer.getByTestId("drawer-action-edit").click();
  const form = drawer.getByTestId("edit-task-form");
  await form.waitFor();
  await form.getByTestId("edit-budget").fill(process.env.EDIT_TO ?? "3");
  await form.getByTestId("save-task").click();
  await page.waitForTimeout(2000);
  const moved = await R.step(page, `${label}-edit-3-saved`);
  out.moved = moved.split("\n").filter((l) => /Changed|budget|CHF|Undo/.test(l)).slice(0, 12);
  out.afterEdit = (await R.api(name, "GET", `/projects/${budgets.id}/tasks`)).map((t) => ({
    title: t.title,
    budget: t.budget,
  }));
  await page.keyboard.press("Escape");
  await page.waitForTimeout(800);
  const undo = page.getByTestId("task-moved-undo");
  if (await undo.count()) {
    await undo.first().click();
    await page.waitForTimeout(2000);
    const u = await R.step(page, `${label}-edit-undone`);
    out.undone = u.split("\n").filter((l) => /Undone|budget|CHF/.test(l)).slice(0, 8);
  }
  out.afterUndo = (await R.api(name, "GET", `/projects/${budgets.id}/tasks`)).map((t) => ({
    title: t.title,
    budget: t.budget,
  }));
  // New task with CHF 1.50 at this rate.
  await page.goto(`${ui()}/projects/${budgets.id}/tasks`);
  await page.waitForTimeout(2000);
  await page.getByTestId("new-task").click();
  const dlg = page.getByRole("dialog");
  await dlg.getByTestId("task-title").fill("Write the hours page");
  await dlg.getByTestId("task-outcome").fill("hours.html lists the hours");
  await dlg.getByTestId("task-budget").fill("1.50");
  await dlg.getByTestId("create-task").click();
  await page.waitForTimeout(2500);
  await R.step(page, `${label}-newtask-150-saved`);
  out.afterNew = (await R.api(name, "GET", `/projects/${budgets.id}/tasks`)).map((t) => ({
    title: t.title,
    budget: t.budget,
  }));
}

async function stopPhase(page) {
  const birds = await project("Bird notes");
  out.birdsBudget = (await R.api(name, "GET", `/projects/${birds.id}`)).budget;
  await page.goto(`${ui()}/projects/${birds.id}/summary`);
  await page.waitForTimeout(2500);
  await R.step(page, `${label}-birds-overview`);
  const started = await R.startSession(name, birds.id, "review walk: budget stop at another rate");
  out.started = started.session?.id ?? started;
  if (started.session?.id) {
    await R.waitForSession(name, started.session.id, 120_000).catch((e) => (out.waitErr = String(e)));
    const s = await R.api(name, "GET", `/sessions/${started.session.id}`);
    out.session = { status: s.status, statusText: s.statusText, summary: s.summary, spent: s.spent ?? s.cost };
    await page.goto(`${ui()}/sessions/${started.session.id}`);
    await page.waitForTimeout(3000);
    const sp = await R.step(page, `${label}-session-page`);
    out.sessionPage = sp.split("\n").filter((l) => /CHF|budget/i.test(l)).slice(0, 20);
  }
  await page.goto(`${ui()}/inbox`);
  await page.waitForTimeout(2500);
  const ib = await R.step(page, `${label}-inbox`);
  out.inbox = ib.split("\n").filter((l) => /CHF|budget/i.test(l)).slice(0, 20);
  out.birdsAfter = (await R.api(name, "GET", `/projects/${birds.id}`)).budget;
}

(async () => {
  const { browser, page } = await R.openApp(name);
  try {
    await R.skipSetup(page).catch(() => undefined);
    if (phase === "set") await setPhase(page);
    else if (phase === "read") await readPhase(page);
    else if (phase === "edit") await editPhase(page);
    else if (phase === "stop") await stopPhase(page);
    else if (phase === "raise") {
      out.raised = await changeSetting(page, "Project budget", "Bird notes", async (d) => {
        await d.getByTestId("setting-value").fill(process.env.RAISE_TO ?? "0.30");
      }, "birds-raise");
      await stopPhase(page);
      const birds = await project("Bird notes");
      out.birdsSpent = await R.api(name, "GET", `/projects/${birds.id}`).then((p) => ({ budget: p.budget, spent: p.spent, spentMonth: p.spentThisMonth }));
      out.birdsTasks = (await R.api(name, "GET", `/projects/${birds.id}/tasks`)).map((t) => ({ title: t.title, status: t.status, spent: t.spent ?? t.cost }));
    }
  } catch (e) {
    out.error = String(e?.stack ?? e);
    await R.step(page, `${label}-error`).catch(() => undefined);
  } finally {
    fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
    await browser.close();
  }
})();
