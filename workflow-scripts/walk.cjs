// Fixup walk for w8i-redo-minor-b (B1: no "Undo." as text in the Inbox's Done line and Answered;
// B2: a paused card's cut replies under "Where it stopped", its body two sentences).
const R = require("/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-17/scripts/bench/recorder.cjs");
const N = "fixup-w8i-redo-minor-b";

async function inboxCard(page, match) {
  const cards = await page.locator('[data-testid="request"]').all();
  for (const c of cards) if ((await c.textContent()).includes(match)) return c;
  return null;
}

async function answerYes(page, match) {
  await page.goto(`${page.url().split("#")[0].replace(/\/[^/]*$/, "")}/inbox`).catch(() => {});
  await page.getByRole("heading", { name: "Inbox" }).waitFor();
  const card = await R.until(() => inboxCard(page, match), 20_000, 500, `card ${match}`);
  const yes = card.locator('[data-testid="option"]').filter({ hasText: /^yes$/i });
  await yes.first().click();
  // Some options confirm once.
  const confirm = page.locator('[data-testid="option-confirm"]');
  if (await confirm.count()) await confirm.first().click();
}

(async () => {
  const out = {};
  const { browser, page } = await R.openApp(N, { freshProfile: true });
  try {
    if (await page.getByText("Set up later").count()) await R.skipSetup(page);
    const base = new URL(page.url()).origin;
    const me = await R.api(N, "GET", "/me");
    const project = await R.api(N, "POST", "/projects", { name: "Birds", goal: "Bird pages" });
    // The project's budget from Settings: a card that asks a yes.
    const b1 = await R.api(N, "POST", "/commands/execute", {
      commands: [{ name: "budget.set", params: { scope: "project", amountChf: 0.08, project: project.id } }],
      wordsUsed: "Settings: Project budget to 0.08",
      source: "ui",
      projectId: project.id,
    });
    out.b1 = b1.status;
    await page.goto(`${base}/inbox`);
    await R.step(page, "inbox-budget-card");
    await answerYes(page, "Birds");
    await R.until(
      async () =>
        (await page.locator('[data-testid="done-line"]').count()) > 0 ? true : null,
      20_000,
      500,
      "done line",
    );
    out.doneLine1 = await page.locator('[data-testid="done-line"]').first().textContent();
    await R.step(page, "inbox-after-yes-0.08");

    // The task whose replies are cut (FORERUNNER_BENCH_API_CUT), then a session.
    const task = await R.api(N, "POST", `/projects/${project.id}/tasks`, {
      title: "Write the heron page",
      outcome: "heron.html exists",
      acceptanceCriteria: ["the page exists"],
      priority: "high",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
      specialist: "coder",
      riskTier: 1,
    });
    const started = await R.startSession(N, project.id);
    const sessionId = started.session?.id;
    out.session = await R.waitForSession(N, sessionId, 240_000).then((s) => s.status);
    await page.goto(`${base}/inbox`);
    await page.getByRole("heading", { name: "Inbox" }).waitFor();
    const paused = await R.until(() => inboxCard(page, "paused"), 30_000, 1000, "paused card");
    out.pausedBody = await paused.locator('[data-testid="request-body"]').textContent();
    out.pausedLists = await paused.locator('[data-testid="request-list"]').allTextContents();
    await paused.scrollIntoViewIfNeeded();
    await R.step(page, "inbox-paused-card");
    await page.goto(`${base}/sessions/${sessionId}`);
    await page.waitForTimeout(1500);
    await R.step(page, "session-page");

    // Raise the project budget to CHF 3.00 (a Yes in the Inbox).
    await R.api(N, "POST", "/commands/execute", {
      commands: [{ name: "budget.set", params: { scope: "project", amountChf: 3, project: project.id } }],
      wordsUsed: "Settings: Project budget to 3",
      source: "ui",
      projectId: project.id,
    });
    await page.goto(`${base}/inbox`);
    await page.getByRole("heading", { name: "Inbox" }).waitFor();
    const raise = await R.until(() => inboxCard(page, "CHF 3.00"), 20_000, 500, "raise card");
    await raise.locator('[data-testid="option"]').filter({ hasText: /^yes$/i }).first().click();
    await R.until(
      async () => {
        const lines = await page.locator('[data-testid="done-line"]').allTextContents();
        return lines.some((l) => l.includes("CHF 3.00")) ? lines : null;
      },
      20_000,
      500,
      "raise done line",
    );
    out.doneLines = await page.locator('[data-testid="done-line"]').allTextContents();
    await R.step(page, "inbox-after-yes-3.00");

    // The monthly cap raised from Settings waits for this PC; this PC confirms it.
    const cap = await R.api(N, "POST", "/commands/execute", {
      commands: [{ name: "budget.set", params: { scope: "month", amountChf: 250 } }],
      wordsUsed: "Settings: Monthly spending cap to 250",
      source: "ui",
    });
    out.cap = { status: cap.status, decision: cap.decision };
    const confirmed = await R.api(N, "POST", `/commands/${cap.pendingId}/confirm`, { answer: "device" });
    out.capConfirmed = { status: confirmed.status, sentence: confirmed.sentence };
    // A merge-mode change (its line is cut at 160 characters).
    await R.api(N, "POST", "/commands/execute", {
      commands: [{ name: "settings.set", params: { key: "merge_mode", value: "after_review", project: project.id } }],
      wordsUsed: "Settings: Who merges accepted work to Merge automatically after review",
      source: "ui",
      projectId: project.id,
    });
    await page.goto(`${base}/inbox`);
    await page.getByRole("heading", { name: "Inbox" }).waitFor();
    const merge = await R.until(() => inboxCard(page, "merges"), 20_000, 500, "merge card");
    await merge.locator('[data-testid="option"]').filter({ hasText: /^yes$/i }).first().click();
    await page.waitForTimeout(1500);
    await page.goto(`${base}/inbox`);
    await page.getByRole("heading", { name: "Inbox" }).waitFor();
    await page.locator('[data-testid="answered"] summary').click();
    await page.waitForTimeout(500);
    out.answered = await page.locator('[data-testid="answered-line"]').allTextContents();
    await page.locator('[data-testid="answered"]').scrollIntoViewIfNeeded();
    await R.step(page, "inbox-answered");
    const inbox = await R.api(N, "GET", `/inbox?humanId=${me.id}`).catch(() => R.api(N, "GET", "/inbox"));
    out.outcomes = (inbox.requests ?? [])
      .filter((r) => r.status !== "open")
      .map((r) => r.outcome);
    out.bodyHasUndoText = /\bUndo\./.test(await page.locator("main").textContent());
    out.taskId = task.task?.id ?? task.id ?? null;
  } finally {
    console.log(JSON.stringify(out, null, 1));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
