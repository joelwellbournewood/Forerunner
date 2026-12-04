// Old-store money walk for the W8j merge: set every budget through the UI (mode "set"), then
// read every figure through the UI and the API (mode "read <label>").
//   node chf-walk.cjs set <bench>
//   node chf-walk.cjs read <bench> <label>
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const R = require("/home/user/Forerunner/scripts/bench/recorder.cjs");

const [mode, name, label] = process.argv.slice(2);
const OUT = path.join(
  "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad",
  `chf-walk-${name}.json`,
);
const STATE = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/chf-walk-state.json";
const PROJECT = "Budgets";
const TASK = "Write the bird note";

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE, "utf8"));
  } catch {
    return {};
  }
}
function saveState(s) {
  fs.writeFileSync(STATE, `${JSON.stringify(s, null, 2)}\n`);
}

async function settle(page, ms = 800) {
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => undefined);
  await page.waitForTimeout(ms);
}

async function openAdvanced(page) {
  const det = page.locator('[data-testid="settings-advanced"]');
  if ((await det.count()) && !(await det.evaluate((d) => d.open))) {
    await page.locator('[data-testid="settings-advanced-summary"]').click();
    await settle(page, 400);
  }
}

async function gotoSettings(page) {
  const b = R.bench(name);
  await page.goto(`${b.uiUrl}/settings`, { waitUntil: "domcontentloaded" });
  await settle(page, 1500);
  await R.skipSetup(page);
  await openAdvanced(page);
}

function rowsOf(page, key) {
  return page.locator(`[data-testid="setting-row"][data-key="${key}"]`);
}

/** Change one setting row through its dialog, answering its card Yes. */
async function changeSetting(page, key, fill) {
  await gotoSettings(page);
  const row = rowsOf(page, key).first();
  await row.waitFor({ timeout: 15000 });
  await row.locator('[data-testid="setting-change"]').click();
  const dlg = page.locator('[data-testid="setting-dialog"]');
  await dlg.waitFor({ timeout: 10000 });
  await fill(dlg);
  await R.step(page, `set ${key} typed`);
  await dlg.locator('[data-testid="setting-apply"]').click();
  const yes = dlg.locator('[data-testid="command-yes"]');
  const done = dlg.locator('[data-testid="command-done"]');
  const refused = dlg.locator('[data-testid="command-refused"]');
  await Promise.race([
    yes.waitFor({ timeout: 15000 }),
    done.waitFor({ timeout: 15000 }),
    refused.waitFor({ timeout: 15000 }),
  ]).catch(() => undefined);
  if (await yes.count()) {
    await R.step(page, `set ${key} card`);
    await yes.click();
    await Promise.race([
      done.waitFor({ timeout: 15000 }),
      refused.waitFor({ timeout: 15000 }),
    ]).catch(() => undefined);
  }
  const text = await dlg.innerText();
  await R.step(page, `set ${key} done`);
  const close = dlg.locator('[data-testid="command-close"]');
  if (await close.count()) await close.first().click();
  else await page.keyboard.press("Escape");
  await settle(page, 400);
  return text;
}

async function setPhase() {
  const st = loadState();
  const { page, browser } = await R.openApp(name);
  try {
    await settle(page, 1500);
    await R.skipSetup(page);
    const b = R.bench(name);
    // 1. New project through the Home page's New project dialog.
    await page.goto(`${b.uiUrl}/`, { waitUntil: "domcontentloaded" });
    await settle(page, 1000);
    await R.skipSetup(page);
    await page.locator('[data-testid="new-project"]').first().click();
    const np = page.locator('[data-testid="new-project-dialog"]');
    await np.waitFor({ timeout: 10000 });
    await np.locator('input[name="name"]').fill(PROJECT);
    await np
      .locator('textarea[name="brief"]')
      .fill("A one-page site with notes on the birds in the garden.");
    await R.step(page, "new project typed");
    await np.locator('[data-testid="create-project"]').click();
    await page.waitForURL(/\/projects\//, { timeout: 30000 });
    await settle(page, 1500);
    const projectId = decodeURIComponent(/\/projects\/([^/?#]+)/.exec(page.url())[1]);
    st.projectId = projectId;
    saveState(st);
    await R.step(page, "new project created");

    const results = {};
    // 2. Project budget CHF 20.
    results.projectBudget = await changeSetting(page, "project.budget", (d) =>
      d.locator('[data-testid="setting-value"]').fill("20"),
    );
    // 3. Budget per session CHF 8.
    results.sessionCap = await changeSetting(page, "project.session_cap", (d) =>
      d.locator('[data-testid="setting-value"]').fill("8"),
    );
    // 4. Monthly spending cap CHF 120.
    results.monthlyCap = await changeSetting(page, "human.monthly_cap", (d) =>
      d.locator('[data-testid="setting-value"]').fill("120"),
    );
    // 5. Calibration run cap CHF 6.
    results.calibration = await changeSetting(page, "human.calibration", async (d) => {
      await d.locator('[data-testid="setting-field-budget_chf"]').fill("6");
    });
    // 6. Handover test on at CHF 4.
    results.handover = await changeSetting(page, "project.handover", async (d) => {
      const on = d.locator('[data-testid="setting-field-enabled"]');
      if (!(await on.isChecked())) await on.check();
      await d.locator('[data-testid="setting-field-budget_chf"]').fill("4");
    });
    // 7. The subscription allowance CHF 160.
    await gotoSettings(page);
    const pa = page.locator('[data-testid="plan-allowance-section"]');
    await pa.scrollIntoViewIfNeeded();
    await pa.locator('[data-testid="plan-allowance-input"]').fill("160");
    await R.step(page, "set plan allowance typed");
    await pa.locator('[data-testid="plan-allowance-save"]').click();
    await page
      .locator('[data-testid="plan-allowance-saved"]')
      .waitFor({ timeout: 10000 })
      .catch(() => undefined);
    await settle(page, 800);
    results.allowance = await pa.innerText();
    await R.step(page, "set plan allowance saved");
    // 8. A task with a budget of CHF 2 through New task.
    await page.goto(`${b.uiUrl}/projects/${encodeURIComponent(projectId)}/tasks`, {
      waitUntil: "domcontentloaded",
    });
    await settle(page, 1500);
    await page.locator('[data-testid="new-task"]').click();
    const nt = page.locator('[data-testid="new-task-dialog"]');
    await nt.waitFor({ timeout: 10000 });
    await nt.locator('[data-testid="task-title"]').fill(TASK);
    await nt.locator('[data-testid="task-outcome"]').fill("the bird note is written in notes.md");
    await nt.locator('[data-testid="task-budget"]').fill("2");
    await R.step(page, "new task typed");
    await nt.locator('[data-testid="create-task"]').click();
    await nt.waitFor({ state: "detached", timeout: 15000 }).catch(() => undefined);
    await settle(page, 1200);
    await R.step(page, "new task created");
    const tasks = await R.api(name, "GET", `/projects/${encodeURIComponent(projectId)}/tasks`);
    const list = Array.isArray(tasks) ? tasks : (tasks.tasks ?? tasks.items ?? []);
    const t = list.find((x) => x.title === TASK);
    st.taskId = t?.id ?? null;
    saveState(st);
    fs.writeFileSync(
      OUT.replace(/\.json$/, "-set.json"),
      `${JSON.stringify({ projectId, taskId: st.taskId, results }, null, 2)}\n`,
    );
    console.log(JSON.stringify({ projectId, taskId: st.taskId }, null, 2));
  } finally {
    await browser.close();
  }
}

/** Every text and tooltip a person can see on the page that names USD or a dollar sign. */
async function usdSeen(page) {
  return page.evaluate(() => {
    const hits = [];
    const re = /\bUSD\b|US\$|\$\s?\d|\bdollars?\b/i;
    const body = document.body.innerText;
    for (const line of body.split("\n")) if (re.test(line)) hits.push(`text: ${line.trim()}`);
    for (const el of document.querySelectorAll("[title],[aria-label],[placeholder]")) {
      for (const a of ["title", "aria-label", "placeholder"]) {
        const v = el.getAttribute(a);
        if (v && re.test(v)) hits.push(`${a}: ${v}`);
      }
    }
    return hits;
  });
}

async function readPhase() {
  const st = loadState();
  const projectId = st.projectId;
  const taskId = st.taskId;
  const pid = encodeURIComponent(projectId);
  const out = { label, at: new Date().toISOString(), api: {}, ui: {}, usd: {} };
  // API reads.
  const settings = await R.api(name, "GET", "/settings");
  const list = Array.isArray(settings) ? settings : (settings.settings ?? []);
  const keys = [
    "project.budget",
    "project.session_cap",
    "human.monthly_cap",
    "human.calibration",
    "project.handover",
  ];
  out.api.settings = list
    .filter((s) => keys.includes(s.key) && (s.scope !== "project" || s.scopeId === projectId))
    .map((s) => ({ key: s.key, value: s.value }));
  out.api.planAllowance = await R.api(name, "GET", "/settings/plan-allowance").catch((e) => ({
    error: String(e.message),
  }));
  const sc = await R.api(name, "GET", `/projects/${pid}/start-check`);
  out.api.startCheck = {
    sessionBudget: sc.sessionBudget ?? null,
    monthLeft: sc.monthLeft ?? null,
    keys: Object.keys(sc),
  };
  const task = await R.api(name, "GET", `/tasks/${encodeURIComponent(taskId)}`).catch((e) => ({
    error: String(e.message),
  }));
  out.api.task = { budget: task.budget ?? task.task?.budget ?? null };
  const me = await R.api(name, "GET", "/me").catch(() => null);
  out.api.meMonthlyCap = me?.monthlyCap ?? null;

  const { page, browser } = await R.openApp(name);
  try {
    await settle(page, 1500);
    // Settings.
    await gotoSettings(page);
    for (const k of keys) {
      out.ui[k] = await rowsOf(page, k).evaluateAll((els) =>
        els.map((e) => e.innerText.replace(/\s+/g, " ").trim()),
      );
    }
    out.ui.planAllowance = (
      await page
        .locator('[data-testid="plan-allowance-current"]')
        .innerText()
        .catch(() => "(none)")
    ).trim();
    out.usd.settings = await usdSeen(page);
    await R.step(page, `${label} settings`);
    // The money rows one by one (the page scrolls inside its own frame, so the full-page shot
    // shows only part of Settings): one picture with every row the person reads.
    const shotDir = path.join("/tmp/frbench", name, "steps");
    const rowsShot = path.join(shotDir, `${label}-settings-money-rows.png`);
    await page.evaluate(
      ({ keys }) => {
        const keep = [];
        for (const k of keys)
          for (const el of document.querySelectorAll(`[data-testid="setting-row"][data-key="${k}"]`))
            keep.push(el.cloneNode(true));
        const pa = document.querySelector('[data-testid="plan-allowance-section"]');
        if (pa) keep.push(pa.cloneNode(true));
        const box = document.createElement("div");
        box.id = "__money_rows";
        box.style.cssText =
          "position:fixed;inset:0;z-index:99999;background:white;padding:16px;overflow:auto;font-size:14px";
        const h = document.createElement("h2");
        h.textContent = "Settings rows as shown (copied from the page)";
        box.appendChild(h);
        for (const el of keep) {
          el.style.borderBottom = "1px solid #ddd";
          el.style.display = "block";
          el.style.padding = "6px 0";
          box.appendChild(el);
        }
        document.body.appendChild(box);
      },
      { keys },
    );
    await page.screenshot({ path: rowsShot });
    out.ui.settingsRowsShot = rowsShot;
    await page.evaluate(() => document.getElementById("__money_rows")?.remove());
    // Tasks row.
    const b = R.bench(name);
    await page.goto(`${b.uiUrl}/projects/${pid}/tasks`, { waitUntil: "domcontentloaded" });
    await settle(page, 1500);
    const row = page.locator('[data-testid="task-row"]', { hasText: TASK }).first();
    out.ui.taskRow = (await row.innerText()).replace(/\s+/g, " ").trim();
    out.ui.taskCap = await row
      .locator('[data-testid="task-cap"]')
      .evaluateAll((els) => els.map((e) => ({ text: e.innerText, title: e.getAttribute("title") })));
    out.usd.tasks = await usdSeen(page);
    await R.step(page, `${label} tasks`);
    // Drawer and its Edit field.
    await row.locator('[data-testid="task-title"]').click();
    const drawer = page.locator('[data-testid="task-drawer"]');
    await drawer.waitFor({ timeout: 10000 });
    await settle(page, 600);
    out.ui.drawerTop = (await drawer.innerText()).replace(/\s+/g, " ").trim().slice(0, 400);
    out.usd.drawer = await usdSeen(page);
    await R.step(page, `${label} task drawer`);
    await drawer.locator('[data-testid="drawer-action-edit"]').click();
    await drawer.locator('[data-testid="edit-budget"]').waitFor({ timeout: 10000 });
    out.ui.editBudget = await drawer.locator('[data-testid="edit-budget"]').inputValue();
    out.ui.editBudgetLabel = await drawer
      .locator('[data-testid="edit-budget"]')
      .evaluate((e) => e.closest("label,div")?.innerText ?? "");
    out.usd.edit = await usdSeen(page);
    await R.step(page, `${label} task edit budget`);
    await page.keyboard.press("Escape");
    await settle(page, 600);
    // Start dialog (opened, read, closed: nothing started).
    await page.goto(`${b.uiUrl}/projects/${pid}`, { waitUntil: "domcontentloaded" });
    await settle(page, 1500);
    await page.locator('[data-testid="start-session"]').first().click();
    const dlg = page.locator('[data-testid="start-session-dialog"]');
    await dlg.waitFor({ timeout: 10000 });
    await settle(page, 1500);
    const budgetInput = dlg.locator('input[name="budget"]');
    out.ui.startPrefill = (await budgetInput.count()) ? await budgetInput.inputValue() : "(none)";
    const dlgText = await dlg.innerText();
    out.ui.startLeftThisMonth = (/Left this month: [^\n.]*\.\d*/.exec(dlgText) || ["(none)"])[0];
    out.ui.startDialogMoney = dlgText
      .split("\n")
      .filter((l) => /CHF|budget/i.test(l))
      .map((l) => l.trim());
    out.usd.start = await usdSeen(page);
    await R.step(page, `${label} start dialog`);
    await page.keyboard.press("Escape");
    await settle(page, 600);
    // The plan card (Inbox).
    await page.goto(`${b.uiUrl}/inbox`, { waitUntil: "domcontentloaded" });
    await settle(page, 2000);
    const inbox = await page.evaluate(() => document.body.innerText);
    out.ui.planCard = inbox
      .split("\n")
      .filter((l) => /CHF|plan|budget|Approve/i.test(l))
      .map((l) => l.trim())
      .slice(0, 40);
    out.usd.inbox = await usdSeen(page);
    await R.step(page, `${label} inbox plan card`);
  } finally {
    await browser.close();
  }
  out.problems = R.problems(name).slice(-10);
  const file = OUT.replace(/\.json$/, `-${label}.json`);
  fs.writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
  console.log(JSON.stringify(out, null, 2));
}

(async () => {
  if (mode === "set") await setPhase();
  else if (mode === "read") await readPhase();
  else throw new Error("mode: set | read");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
