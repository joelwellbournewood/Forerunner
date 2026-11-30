// Review walk for w8-start-money (bench review-w8-start-money).
"use strict";
const path = require("node:path");
const R = require(path.join(process.argv[2], "scripts/bench/recorder.cjs"));
const N = "review-w8-start-money";
const out = {};

async function main() {
  const { browser, page } = await R.openApp(N, { freshProfile: true });
  try {
    await R.skipSetup(page).catch(() => undefined);
    const me = await R.api(N, "GET", "/me");
    // Setup (not under test): two projects with one ready task each.
    const money = await R.api(N, "POST", "/projects", { name: "Walk money", goal: "A small page" });
    await R.api(N, "POST", `/projects/${money.id}/tasks`, {
      title: "Write the welcome page",
      outcome: "index.html is written",
      acceptanceCriteria: ["index.html exists"],
      priority: "high",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
      specialist: "coder",
      riskTier: 1,
    });
    const paused = await R.api(N, "POST", "/projects", { name: "Paused only", goal: "One task" });
    await R.api(N, "POST", `/projects/${paused.id}/tasks`, {
      title: "Write the intro",
      outcome: "intro.md is written",
      acceptanceCriteria: ["intro.md exists"],
      priority: "high",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
      specialist: "coder",
      riskTier: 1,
    });

    // 1. Settings: monthly spending cap CHF 1.60, through the Settings row.
    await page.goto(`${R.bench(N).uiUrl ?? `http://127.0.0.1:${R.bench(N).uiPort}`}/settings`);
    await page.waitForTimeout(1500);
    const capRow = page.getByTestId("setting-row").filter({ hasText: "Monthly spending cap" }).first();
    await capRow.getByTestId("setting-change").click();
    await page.getByTestId("setting-value").fill("1.60");
    await page.getByTestId("setting-apply").click();
    await page.waitForTimeout(1000);
    out.capCard = await R.step(page, "settings-cap-card");
    const yes = page.getByRole("button", { name: /^(Yes|Apply|Confirm|Yes, apply)/ }).first();
    if (await yes.count()) await yes.click();
    await page.waitForTimeout(1000);
    out.capDone = await R.step(page, "settings-cap-done");

    // 2. Start dialog on Walk money: the default budget is above what is left of the month.
    await page.goto(`http://127.0.0.1:${R.bench(N).uiPort}/projects/${money.id}`);
    await page.waitForTimeout(1500);
    await page.getByTestId("start-session").click();
    await page.waitForTimeout(2000);
    out.dialogCap = await R.step(page, "start-dialog-month-cap");
    out.dialogCapStartDisabled = await page.getByTestId("confirm-start-session").isDisabled();
    // POST /sessions with the dialog's default budget answers the same sentence.
    const pressed = await R.apiRaw(N, "POST", "/sessions", {
      agentId: me.agent.id,
      projectId: money.id,
      trigger: "manual",
      budgetUsdMicro: 6_250_000,
    }).catch((e) => ({ error: String(e) }));
    out.postSessions = pressed;
    await page.keyboard.press("Escape");

    // 3. Chat: "start a session on Walk money", read back, yes: refused in the same words.
    await page.goto(`http://127.0.0.1:${R.bench(N).uiPort}/projects/${money.id}/chat`);
    await page.waitForTimeout(1500);
    await page.getByTestId("chat-input").fill("start a session on Walk money");
    await page.getByTestId("chat-send").click();
    await page.waitForTimeout(4000);
    out.chatAsk = await R.step(page, "chat-start-ask");
    const chatYes = page.getByRole("button", { name: /^Yes/ }).last();
    if (await chatYes.count()) {
      await chatYes.click();
      await page.waitForTimeout(4000);
    }
    out.chatAnswer = await R.step(page, "chat-start-answer");
    out.moneySessions = (await R.api(N, "GET", `/sessions?projectId=${money.id}`)).length;

    // 4. Paused only: pause the task on its Tasks row, then Start session.
    await page.goto(`http://127.0.0.1:${R.bench(N).uiPort}/projects/${paused.id}/tasks`);
    await page.waitForTimeout(1500);
    await page.getByTestId("action-pause").first().click();
    await page.waitForTimeout(500);
    const confirm = page.getByTestId("confirm-action");
    if (await confirm.count()) await confirm.click();
    await page.waitForTimeout(1500);
    out.pausedRow = await R.step(page, "paused-task-row");
    await page.goto(`http://127.0.0.1:${R.bench(N).uiPort}/projects/${paused.id}`);
    await page.waitForTimeout(1500);
    await page.getByTestId("start-session").click();
    await page.waitForTimeout(2000);
    out.dialogPaused = await R.step(page, "start-dialog-paused-only");
    await page.keyboard.press("Escape");

    // 5. Approve and start a new plan with the cap that low.
    const planned = await R.createPlannedProject(N, {
      project: "Quote page",
      goal: "A page that shows a random quote",
      brief: "A page that shows a random quote",
      approve: false,
    });
    await page.goto(`http://127.0.0.1:${R.bench(N).uiPort}/inbox`);
    await page.waitForTimeout(2000);
    out.planCard = await R.step(page, "plan-card");
    await page.getByRole("button", { name: "Approve and start" }).first().click();
    await page.waitForTimeout(1500);
    const ok = page.getByRole("button", { name: /^(Yes|Confirm|Approve and start)$/ }).last();
    if ((await ok.count()) && (await ok.isVisible())) await ok.click().catch(() => undefined);
    await page.waitForTimeout(4000);
    out.planAnswered = await R.step(page, "plan-card-answered");
    const inbox = await R.api(N, "GET", "/inbox");
    out.planOutcome = inbox.requests.find((r) => r.id === planned.requestId)?.outcome ?? null;
    const sess = await R.api(N, "GET", `/sessions?projectId=${planned.projectId}`);
    out.planSessions = sess.map((s) => [s.trigger, s.status]);

    // 6. Settings: "When work is ready" for Walk money: Start a session by itself, its yes card.
    await page.goto(`http://127.0.0.1:${R.bench(N).uiPort}/settings`);
    await page.waitForTimeout(1500);
    const adv = page.getByTestId("settings-advanced-summary");
    if (await adv.count()) await adv.click();
    const sbi = page
      .getByTestId("setting-row")
      .filter({ hasText: "When work is ready" })
      .filter({ hasText: "Walk money" })
      .first();
    out.sbiRows = await page.getByTestId("setting-row").filter({ hasText: "When work is ready" }).count();
    if (await sbi.count()) {
      await sbi.getByTestId("setting-change").click();
      await page.waitForTimeout(500);
      const sel = page.getByTestId("setting-value");
      const tag = await sel.evaluate((e) => e.tagName).catch(() => "");
      if (tag === "SELECT") {
        const options = await sel.locator("option").allTextContents();
        out.sbiOptions = options;
        await sel.selectOption({ label: "Start a session by itself" }).catch(() => undefined);
      }
      await page.getByTestId("setting-apply").click();
      await page.waitForTimeout(1500);
      out.sbiCard = await R.step(page, "start-by-itself-yes-card");
    }
    out.problems = R.problems(N).slice(-20);
  } finally {
    await browser.close();
  }
}

main()
  .then(() => {
    console.log(JSON.stringify(out, null, 1));
  })
  .catch((e) => {
    console.log(JSON.stringify(out, null, 1));
    console.error("WALK FAILED", e);
    process.exit(1);
  });
