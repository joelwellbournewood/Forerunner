"use strict";
const R = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-17/scripts/bench/recorder.cjs";
const { openApp, step, api, apiRaw, until, skipSetup, waitForSession, problems } = require(R);
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const NAME = "review-w8f-words-fake";
const REPO = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-17";
const out = {};
const log = (k, v) => {
  out[k] = v;
  console.log(k, JSON.stringify(v));
};

async function startFromUi(page, projectId) {
  await page.goto(`${require(R).bench(NAME).uiUrl}/projects/${projectId}`);
  await page.getByTestId("start-session").click();
  const dialog = page.getByTestId("start-session-dialog");
  await dialog.waitFor();
  const confirm = dialog.getByTestId("confirm-start-session");
  await until(async () => await confirm.isEnabled(), 20_000, 300, "Start enabled");
  await page.waitForTimeout(800);
  const before = await dialog.innerText();
  await confirm.click();
  const notice = dialog.getByTestId("start-session-notice");
  await notice.waitFor({ timeout: 20_000 });
  return { dialog, before, notice };
}

async function settle(projectId) {
  const all = await until(
    async () => {
      const list = await api(NAME, "GET", `/sessions?projectId=${projectId}`);
      const arr = Array.isArray(list) ? list : (list.sessions ?? []);
      return arr.length && arr.every((s) => !["planned", "running", "paused"].includes(s.status))
        ? arr
        : null;
    },
    240_000,
    1000,
    "sessions to end",
  );
  return all;
}

(async () => {
  const { browser, page } = await openApp(NAME, { freshProfile: true });
  try {
    await skipSetup(page);
    const b = require(R).bench(NAME);
    // 1. Settings: monthly cap at 1.25
    await page.goto(`${b.uiUrl}/settings`);
    await page.waitForTimeout(1500);
    const settingsText = await step(page, "settings monthly cap at 1.25");
    log("settings_cap_lines", settingsText.split("\n").filter((l) => /cap|CHF/i.test(l)).slice(0, 12));
    const me = await api(NAME, "GET", "/me");
    log("me_monthlyCap", me.monthlyCap);
    log("health_before", (await api(NAME, "GET", "/health")).activeSessions);

    // 2. A repository project with one coder task
    const project = await api(NAME, "POST", "/projects", {
      name: "Club notes",
      goal: "The notes and the opening hours",
      repos: ["bench/seeded"],
    });
    const pid = project.id;
    log("project", pid);
    await api(NAME, "POST", `/projects/${pid}/tasks`, {
      title: "Write the notes page in notes.md",
      outcome: "notes.md holds the notes",
      acceptanceCriteria: ["notes.md exists"],
      riskTier: 1,
      specialist: "coder",
      status: "ready",
      priority: "high",
    });
    const s1 = await startFromUi(page, pid);
    log("dialog_before_start", s1.before.split("\n").filter((l) => /Left this month|CHF|cap/i.test(l)));
    await step(page, "start dialog first session started");
    log("health_during", (await api(NAME, "GET", "/health")).activeSessions);
    await page.keyboard.press("Escape");
    await settle(pid);
    await page.goto(`${b.uiUrl}/projects/${pid}`);
    await page.waitForTimeout(1500);
    const ov1 = await step(page, "overview after first task opened its PR");
    log("header1", (await api(NAME, "GET", `/projects/${pid}`)).statusLine);

    // 3. GitHub cut, second task
    execFileSync("node", ["scripts/bench/cut.mjs", NAME, "github", "off"], { cwd: REPO, stdio: "inherit" });
    await api(NAME, "POST", `/projects/${pid}/tasks`, {
      title: "Write the opening hours in open.md",
      outcome: "open.md holds the hours",
      acceptanceCriteria: ["open.md exists"],
      riskTier: 1,
      specialist: "coder",
      status: "ready",
      priority: "high",
    });
    await startFromUi(page, pid);
    await page.keyboard.press("Escape");
    await settle(pid);
    await page.goto(`${b.uiUrl}/projects/${pid}`);
    await page.waitForTimeout(2500);
    const ov2 = await step(page, "overview header with GitHub cut");
    log("header2", (await api(NAME, "GET", `/projects/${pid}`)).statusLine);
    log("rows2", (await api(NAME, "GET", `/projects/${pid}/tasks`)).map((t) => `${t.title}=${t.display?.label}`));
    log("ongithub2", await apiRaw(NAME, "GET", `/projects/${pid}/github`));
    log("home2", (await api(NAME, "GET", "/projects")).find((p) => p.id === pid)?.statusLine?.text);
    await page.goto(`${b.uiUrl}/`);
    await page.waitForTimeout(1500);
    await step(page, "home with GitHub cut");

    // 4. GitHub back, Start opens the kept pull request
    execFileSync("node", ["scripts/bench/cut.mjs", NAME, "github", "on"], { cwd: REPO, stdio: "inherit" });
    const s3 = await startFromUi(page, pid);
    log("notice3", await s3.notice.innerText());
    await page.waitForTimeout(3000);
    log("notice3_after3s", await s3.notice.innerText().catch(() => null));
    await step(page, "start dialog after GitHub back");
    await page.keyboard.press("Escape");
    await settle(pid);
    await page.goto(`${b.uiUrl}/projects/${pid}`);
    await page.waitForTimeout(2000);
    await step(page, "overview header after GitHub back");
    log("header3", (await api(NAME, "GET", `/projects/${pid}`)).statusLine);

    // 5. Drawer: title-only edit of a planner-style USD 1.50 budget at 1.25
    const t3 = await api(NAME, "POST", `/projects/${pid}/tasks`, {
      title: "Write the shipping page",
      outcome: "ship.md says how parcels go",
      acceptanceCriteria: ["it lists the carriers"],
      riskTier: 1,
      status: "draft",
      priority: "low",
      budgetUsdMicro: 1_500_000,
    });
    const t3id = t3.task?.id ?? t3.id;
    log("t3", { id: t3id, budget: (await api(NAME, "GET", `/projects/${pid}/tasks`)).find((t) => t.id === t3id)?.budget });
    await page.goto(`${b.uiUrl}/projects/${pid}/tasks`);
    await page.waitForTimeout(1500);
    const row = page.locator(`[data-testid="task-row"][data-task-id="${t3id}"]`);
    await row.getByTestId("task-title").click();
    const drawer = page.getByTestId("task-drawer");
    await drawer.waitFor();
    await drawer.getByTestId("drawer-action-edit").click();
    const form = drawer.getByTestId("edit-task-form");
    await form.waitFor();
    log("edit_budget_field", await form.getByTestId("edit-budget").inputValue());
    await form.getByTestId("edit-title").fill("Write the shipping page in ship.md");
    await step(page, "drawer edit title only");
    await form.getByTestId("save-task").click();
    await page.waitForTimeout(1500);
    const saved = await step(page, "drawer saved title only");
    log("moved_sentence", await page.getByTestId("task-moved-sentence").innerText().catch(() => null));
    log("t3_after", (await api(NAME, "GET", `/projects/${pid}/tasks`)).find((t) => t.id === t3id)?.budget);
    log("health_end", (await api(NAME, "GET", "/health")).activeSessions);
    log("problems", problems(NAME).length);
  } finally {
    fs.writeFileSync("/tmp/frbench/review-w8f-words-fake/walkA-result.json", JSON.stringify(out, null, 2));
    await browser.close();
  }
})().catch((e) => {
  console.error("WALK FAILED", e);
  process.exit(1);
});
