// Review walk for w8f-start-money: the month's cap before a start, the Settings row, held work.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_639b5613-dc5-5/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const path = require("node:path");
const N = "review-w8f-start-money";
const out = {};
const log = (k, v) => {
  out[k] = v;
  console.log(`== ${k}:`, typeof v === "string" ? v : JSON.stringify(v, null, 1));
};

(async () => {
  const { browser, page } = await R.openApp(N, { freshProfile: true });
  try {
    await R.skipSetup(page).catch(() => {});
    const me = await R.api(N, "GET", "/me");
    const agentId = me.agent.id;
    const project = await R.api(N, "POST", "/projects", { name: "Cap check", goal: "Two notes" });
    const mk = (title, file) =>
      R.api(N, "POST", `/projects/${project.id}/tasks`, {
        title,
        outcome: `${file} is written`,
        acceptanceCriteria: [`${file} exists`],
        riskTier: 0,
        priority: "medium",
        status: "ready",
        budgetUsdMicro: 0,
      });
    const t1 = await mk("Write the welcome note in welcome.md", "welcome.md");
    const t2 = await mk("Write the about note in about.md", "about.md");
    const t3 = await mk("Write the contact note in contact.md", "contact.md");
    const t4 = await mk("Write the rules note in rules.md", "rules.md");
    log("project", project.id);

    // W8e-left-12: Settings, the When work is ready row.
    await page.goto(`${R.bench(N).uiUrl}/settings`);
    await page.waitForTimeout(1500);
    const adv = page.getByRole("button", { name: /Advanced/ }).first();
    if (await adv.count()) await adv.click().catch(() => {});
    await page.waitForTimeout(800);
    const row = page.getByText("When work is ready").first();
    if (await row.count()) await row.scrollIntoViewIfNeeded().catch(() => {});
    const settingsText = await R.step(page, "settings-when-work-is-ready");
    log(
      "settings row text has new words",
      settingsText.includes("tasks already ready wait for your Start"),
    );

    // The month's cap: CHF 1.60 (what Settings' monthly cap writes).
    const set = await R.api(N, "POST", "/commands/execute", {
      commands: [{ name: "budget.set", params: { scope: "month", amountChf: 1.6 } }],
      source: "ui",
    });
    if (set.pendingId)
      await R.api(N, "POST", `/commands/${set.pendingId}/confirm`, { answer: "yes" });
    log("cap set", set.status);

    // Kind 2 at the wire: the start check without a budget.
    const check = await R.api(N, "GET", `/projects/${project.id}/start-check`);
    log("start-check no budget monthPause", check.monthPause);
    log("start-check monthLeft", check.monthLeft);
    log("start-check sessionBudget", check.sessionBudget);

    // Kind 1 in the UI: the Start dialog with its prefilled budget.
    await page.goto(`${R.bench(N).uiUrl}/projects/${project.id}`);
    await page.getByTestId("start-session").first().click();
    await page.getByTestId("start-session-dialog").waitFor();
    await page.waitForTimeout(1500);
    const dlg = await R.step(page, "start-dialog-capped");
    log("start dialog mentions cap", /monthly cap/.test(dlg));
    log(
      "start dialog cap lines",
      dlg.split("\n").filter((l) => /cap|Left this month|pauses/i.test(l)),
    );
    await page.keyboard.press("Escape");

    // A session within the cap runs (budget CHF 0.40), then Stop all ends it.
    const started = await R.api(N, "POST", "/sessions", {
      agentId,
      projectId: project.id,
      trigger: "manual",
      budgetUsdMicro: 500_000,
      reason: "review walk",
    });
    log("first start", { result: started.result, monthPause: started.monthPause ?? null });
    await page.waitForTimeout(5000);
    const kill = await R.api(N, "POST", "/kill", { scope: "all", reason: "review walk" }).catch(
      (e) => ({ error: String(e) }),
    );
    log("kill", kill);
    await page.goto(`${R.bench(N).uiUrl}/projects/${project.id}`);
    await page.getByTestId("kill-banner").waitFor({ timeout: 20_000 });
    await page.waitForTimeout(3000);
    const stoppedText = await R.step(page, "stopped-bar-before-continue");
    log(
      "stopped bar lines",
      stoppedText.split("\n").filter((l) => /stopped|Continue|cap|pauses/i.test(l)),
    );
    log("stopped screen says the cap pauses", /cap has CHF .* left/.test(stoppedText));
    const checkStopped = await R.api(N, "GET", `/projects/${project.id}/start-check`);
    log("start-check while stopped: monthPause", checkStopped.monthPause);

    // Press Continue where it stopped (POST /sessions without a budget).
    await page.getByTestId("kill-continue").click();
    await page.waitForTimeout(4000);
    const afterText = await R.step(page, "after-continue-where-it-stopped");
    log("after continue: says the cap pauses", /cap has CHF .* left|pauses there/.test(afterText));
    const sessions = await R.api(N, "GET", `/sessions?projectId=${project.id}`);
    log(
      "sessions after continue",
      sessions.map((s) => ({ id: s.id, status: s.status, budget: s.budgetUsdMicro ?? s.budget })),
    );
    fs.writeFileSync(
      path.join(R.bench(N).steps, "walk1.json"),
      JSON.stringify({ ...out, t: [t1.id, t2.id, t3.id, t4.id] }, null, 1),
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error("WALK FAILED", e);
  process.exit(1);
});
