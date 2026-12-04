// Wrap-up line walk for the W8j merge (merged code, bench without the subscription stand-in).
//   node wrap-walk.cjs setup <bench>          New project, project budget CHF 2.00 in Settings
//   node wrap-walk.cjs run <bench> <label> <task title>   New task, Start, wait, read the log
"use strict";
const fs = require("node:fs");
const R = require("/home/user/Forerunner/scripts/bench/recorder.cjs");

const [mode, name, label, title] = process.argv.slice(2);
const STATE = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/wrap-walk-state.json";
const PROJECT = process.env.WRAP_PROJECT ?? "Wrap notes";

const load = () => {
  try {
    return JSON.parse(fs.readFileSync(STATE, "utf8"));
  } catch {
    return {};
  }
};
const save = (s) => fs.writeFileSync(STATE, `${JSON.stringify(s, null, 2)}\n`);

async function settle(page, ms = 800) {
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => undefined);
  await page.waitForTimeout(ms);
}

async function setup() {
  const st = load();
  const { page, browser } = await R.openApp(name);
  try {
    const b = R.bench(name);
    await settle(page, 1500);
    await page.goto(`${b.uiUrl}/`, { waitUntil: "domcontentloaded" });
    await settle(page, 1000);
    await R.skipSetup(page);
    await page.locator('[data-testid="new-project"]').first().click();
    const np = page.locator('[data-testid="new-project-dialog"]');
    await np.waitFor({ timeout: 10000 });
    await np.locator('input[name="name"]').fill(PROJECT);
    await np.locator('input[name="goal"]').fill("Short notes are written in notes files.");
    await R.step(page, "wrap new project typed");
    await np.locator('[data-testid="create-project"]').click();
    await page.waitForURL(/\/projects\//, { timeout: 30000 }).catch(async (e) => {
      await R.step(page, "wrap new project not opened");
      throw e;
    });
    await settle(page, 1500);
    st.projectId = decodeURIComponent(/\/projects\/([^/?#]+)/.exec(page.url())[1]);
    save(st);
    await R.step(page, "wrap project created");
    // Settings: the project's budget CHF 2.00.
    await page.goto(`${b.uiUrl}/settings`, { waitUntil: "domcontentloaded" });
    await settle(page, 1500);
    const det = page.locator('[data-testid="settings-advanced"]');
    if (!(await det.evaluate((d) => d.open)))
      await page.locator('[data-testid="settings-advanced-summary"]').click();
    const row = page
      .locator('[data-testid="setting-row"][data-key="project.budget"]')
      .filter({
        has: page.locator('[data-testid="setting-scope"]', { hasText: new RegExp(`^${PROJECT}$`) }),
      })
      .first();
    await row.waitFor({ timeout: 15000 });
    await row.locator('[data-testid="setting-change"]').click();
    const dlg = page.locator('[data-testid="setting-dialog"]');
    await dlg.locator('[data-testid="setting-value"]').fill("2");
    await dlg.locator('[data-testid="setting-apply"]').click();
    const yes = dlg.locator('[data-testid="command-yes"]');
    const done = dlg.locator('[data-testid="command-done"]');
    await Promise.race([yes.waitFor({ timeout: 15000 }), done.waitFor({ timeout: 15000 })]).catch(
      () => undefined,
    );
    if (await yes.count()) await yes.click();
    await done.waitFor({ timeout: 15000 });
    st.setText = (await dlg.innerText()).replace(/\s+/g, " ").trim();
    await R.step(page, "wrap project budget 2 done");
    await dlg.locator('[data-testid="command-close"]').first().click();
    await settle(page, 600);
    st.rowAfter = (await row.innerText()).replace(/\s+/g, " ").trim();
    save(st);
    console.log(JSON.stringify(st, null, 2));
  } finally {
    await browser.close();
  }
}

async function run() {
  const st = load();
  const pid = encodeURIComponent(st.projectId);
  const { page, browser } = await R.openApp(name);
  const out = { label, title };
  try {
    const b = R.bench(name);
    await settle(page, 1500);
    await page.goto(`${b.uiUrl}/projects/${pid}/tasks`, { waitUntil: "domcontentloaded" });
    await settle(page, 1500);
    await page.locator('[data-testid="new-task"]').click();
    const nt = page.locator('[data-testid="new-task-dialog"]');
    await nt.waitFor({ timeout: 10000 });
    await nt.locator('[data-testid="task-title"]').fill(title);
    await nt.locator('[data-testid="task-outcome"]').fill(`${title} is done`);
    await nt.locator('[data-testid="create-task"]').click();
    await nt.waitFor({ state: "detached", timeout: 15000 }).catch(() => undefined);
    await settle(page, 1000);
    await R.step(page, `${label} task added`);
    const rowsOf = (list) => (Array.isArray(list) ? list : (list?.rows ?? list?.sessions ?? []));
    const before = new Set(rowsOf(await R.api(name, "GET", `/projects/${pid}/sessions`)).map((s) => s.id));
    await page.goto(`${b.uiUrl}/projects/${pid}`, { waitUntil: "domcontentloaded" });
    await settle(page, 1500);
    await page.locator('[data-testid="start-session"]').first().click();
    const confirm = page.locator('[data-testid="confirm-start-session"]');
    await confirm.waitFor({ timeout: 15000 });
    await settle(page, 1500);
    out.startDialog = (await page.locator('[data-testid="start-session-dialog"]').innerText())
      .split("\n")
      .filter((l) => /CHF|budget|month/i.test(l))
      .map((l) => l.trim());
    await R.step(page, `${label} start dialog`);
    await confirm.click();
    const session = await R.until(
      async () => {
        const list = await R.api(name, "GET", `/projects/${pid}/sessions`);
        const arr = rowsOf(list);
        return arr.find((s) => !before.has(s.id)) ?? null;
      },
      30000,
      500,
      "the new session",
    );
    out.sessionId = session.id;
    await readSession(page, b, st, out, session.id);
  } finally {
    await browser.close();
  }
  writeOut(out);
}

function writeOut(out) {
  fs.writeFileSync(
    STATE.replace("state.json", `${out.label}.json`),
    `${JSON.stringify(out, null, 2)}\n`,
  );
  console.log(JSON.stringify({ ...out, allLines: undefined }, null, 2));
}

async function readOnly(sessionId) {
  const st = load();
  const { page, browser } = await R.openApp(name);
  const out = { label, sessionId };
  try {
    const b = R.bench(name);
    await settle(page, 1500);
    await readSession(page, b, st, out, sessionId);
  } finally {
    await browser.close();
  }
  writeOut(out);
}

async function readSession(page, b, st, out, sessionId) {
  const session = { id: sessionId };
  {
    const ended = await R.waitForSession(name, session.id, 600000);
    out.status = ended.status;
    const events = await R.api(name, "GET", `/sessions/${encodeURIComponent(session.id)}/events`);
    const lines = (events?.events ?? events ?? []).map((e) => e.text ?? "");
    out.budgetLines = lines.filter((s) => /This run may spend|wrap|reserve|budget/i.test(s));
    out.allLines = lines;
    await page.goto(`${b.uiUrl}/sessions/${encodeURIComponent(session.id)}`, {
      waitUntil: "domcontentloaded",
    });
    await settle(page, 1500);
    const details = page.locator('[data-testid="details-toggle"]');
    if ((await details.count()) && !(await details.first().isChecked()))
      await details.first().check();
    await settle(page, 1000);
    const text = await R.step(page, `${label} session log`);
    out.pageLines = text.split("\n").filter((l) => /This run may spend/.test(l));
    const settings = await R.api(name, "GET", "/settings");
    out.projectBudgetApi = (Array.isArray(settings) ? settings : settings.settings)
      .filter((s) => s.key === "project.budget" && s.scopeId === st.projectId)
      .map((s) => s.value);
    const sess = await R.api(name, "GET", `/sessions/${encodeURIComponent(session.id)}`);
    out.sessionBudgetCap = sess?.budgetCap ?? sess?.session?.budgetCap ?? null;
    out.sessionSpent = sess?.spent ?? sess?.session?.spent ?? null;
  }
}

(async () => {
  if (mode === "setup") await setup();
  else if (mode === "run") await run();
  else if (mode === "read") await readOnly(title);
  else throw new Error("mode: setup | run");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
