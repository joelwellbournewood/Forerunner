"use strict";
const R = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-17/scripts/bench/recorder.cjs";
const { openApp, step, api, until, skipSetup, problems, bench } = require(R);
const NAME = "review-w8f-words-fake";
(async () => {
  const b = bench(NAME);
  const { browser, page } = await openApp(NAME, { freshProfile: true });
  try {
    await skipSetup(page);
    const project = await api(NAME, "POST", "/projects", { name: "Notes", goal: "Two notes" });
    const pid = project.id;
    for (const title of ["Write note A in a.md", "Write note B in b.md"])
      await api(NAME, "POST", `/projects/${pid}/tasks`, {
        title,
        outcome: `${title} done`,
        acceptanceCriteria: ["it exists"],
        riskTier: 1,
        specialist: "writer",
        status: "ready",
        priority: "medium",
      });
    await page.goto(`${b.uiUrl}/projects/${pid}`);
    await page.waitForTimeout(1500);
    await page.getByTestId("start-session").click();
    const dialog = page.getByTestId("start-session-dialog");
    await dialog.waitFor();
    const confirm = dialog.getByTestId("confirm-start-session");
    await until(async () => await confirm.isEnabled(), 20_000, 300, "Start enabled");
    await page.waitForTimeout(800);
    console.log("dialog before:", JSON.stringify((await dialog.innerText()).split("\n").slice(0, 8)));
    await step(page, "refused start dialog before start");
    await confirm.click();
    const notice = dialog.getByTestId("start-session-notice");
    await notice.waitFor({ timeout: 20_000 });
    console.log("notice first:", JSON.stringify(await notice.innerText()));
    await step(page, "refused start dialog right after start");
    const final = await until(
      async () => {
        const t = await notice.innerText();
        return /^Started:/.test(t) ? null : t;
      },
      30_000,
      500,
      "the notice to change",
    ).catch((e) => `UNCHANGED: ${e.message}`);
    console.log("notice later:", JSON.stringify(final));
    await step(page, "refused start dialog after the session stopped");
    await page.keyboard.press("Escape");
    await page.goto(`${b.uiUrl}/projects/${pid}/tasks`);
    await page.waitForTimeout(1500);
    const rows = await api(NAME, "GET", `/projects/${pid}/tasks`);
    console.log("rows:", JSON.stringify(rows.map((t) => [t.title, t.display?.key, t.display?.label])));
    const filter = page.getByTestId("filter-status");
    await filter.selectOption({ label: "Waiting for Claude" });
    await page.waitForTimeout(800);
    console.log("Waiting for Claude:", JSON.stringify(await page.getByTestId("task-row").evaluateAll((els) => els.map((e) => e.innerText.split("\n")[0]))));
    await step(page, "tasks filter waiting for claude");
    await filter.selectOption({ label: "Waiting for a task" });
    await page.waitForTimeout(800);
    console.log("Waiting for a task:", JSON.stringify(await page.getByTestId("task-row").evaluateAll((els) => els.map((e) => e.innerText.split("\n")[0]))));
    await step(page, "tasks filter waiting for a task");
    await filter.selectOption({ label: "All" });
    await page.waitForTimeout(500);
    const first = page.getByTestId("task-row").first();
    console.log("row actions:", JSON.stringify(await first.locator("[data-testid^='action-']").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")))));
    await page.setViewportSize({ width: 375, height: 800 });
    await page.waitForTimeout(800);
    await step(page, "tasks 375 waiting for claude");
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto(`${b.uiUrl}/projects/${pid}`);
    await page.waitForTimeout(1500);
    const ov = await step(page, "overview after refused key");
    console.log("status line:", JSON.stringify((await api(NAME, "GET", `/projects/${pid}`)).statusLine));
    console.log("problems:", problems(NAME).length);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error("WALK FAILED", e);
  process.exit(1);
});
