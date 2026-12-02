// Review walk A (w8g-start-tail, W8g-sm2-rate): plan card vs start line at FORERUNNER_CHF_PER_USD=1.25,
// and the Start dialog's typed budget on a project with no budget of its own.
"use strict";
const R = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-11/scripts/bench/recorder.cjs";
const { openApp, step, api, until, skipSetup, waitForSession } = require(R);
const NAME = "review-w8g-start-tail";
const out = (s) => console.log(`[walk-a] ${s}`);

(async () => {
  const { browser, page } = await openApp(NAME, { freshProfile: true });
  try {
    await skipSetup(page);
    await step(page, "a home");
    await page.getByRole("button", { name: "New project", exact: true }).first().click();
    await page.waitForTimeout(500);
    await page.getByLabel("Name").fill("Quote rate");
    await page.getByLabel(/^Brief/).fill("A page that shows a random quote");
    await page.getByRole("button", { name: "Create project", exact: true }).click();
    await page.waitForURL(/\/projects\/[^/]+/, { timeout: 15_000 });
    const projectId = decodeURIComponent(/\/projects\/([^/?#]+)/.exec(page.url())[1]);
    out(`project ${projectId}`);
    await until(
      async () => {
        const s = await api(NAME, "GET", `/projects/${encodeURIComponent(projectId)}/intake`);
        if (s.state === "failed") throw new Error(s.error);
        return s.state === "pending" ? s : null;
      },
      120_000,
      1000,
      "plan",
    );
    await page.getByRole("link", { name: /^Inbox/ }).first().click();
    await page.waitForTimeout(1500);
    await step(page, "a inbox plan card at 1.25");
    const card = page.getByTestId("request").filter({ hasText: 'Plan for "Quote rate"' });
    const rows = await card.getByTestId("intake-task").allInnerTexts();
    const total = await card.getByTestId("intake-total").innerText();
    out(`rows: ${JSON.stringify(rows)}`);
    out(`total: ${total}`);
    const inbox = await api(NAME, "GET", "/inbox");
    const req = inbox.requests.find((r) => r.projectId === projectId && r.status === "open");
    out(`planTasks: ${JSON.stringify(req?.planTasks?.map((t) => [t.title, t.estimateUsdMicro, t.estimate]))}`);
    const sessionsBefore = new Set((await api(NAME, "GET", `/sessions?projectId=${projectId}`)).map((s) => s.id));
    await card.getByRole("button", { name: "Approve and start", exact: true }).click();
    await page.waitForTimeout(2500);
    await step(page, "a inbox after approve and start");
    const sid = await until(
      async () =>
        (await api(NAME, "GET", `/sessions?projectId=${projectId}`)).find((s) => !sessionsBefore.has(s.id) && s.trigger !== "intake")?.id ?? null,
      30_000,
      1000,
      "session",
    );
    out(`session ${sid}`);
    await waitForSession(NAME, sid, 300_000);
    await page.goto(`${page.url().replace(/\/inbox.*$/, "")}/sessions/${sid}`);
    await page.waitForTimeout(2000);
    const sessText = await step(page, "a session page start line");
    const events = await api(NAME, "GET", `/sessions/${sid}/events`);
    const promised = (Array.isArray(events) ? events : events.events ?? []).filter((e) => e.type === "session.promised").map((e) => e.text);
    out(`promised: ${JSON.stringify(promised)}`);
    out(`session text head: ${sessText.split("\n").slice(0, 30).join(" | ")}`);
    // Part 2: a project with no budget of its own: Start dialog, type 5, Start.
    const p2 = await api(NAME, "POST", "/projects", { name: "Budget page", goal: "A page" });
    await api(NAME, "POST", `/projects/${p2.id}/tasks`, { title: "Write the notes in notes.md", outcome: "notes.md holds notes", riskTier: 1, specialist: "coder" });
    const proj = (await api(NAME, "GET", "/projects")).find((p) => p.id === p2.id);
    out(`project budget ${JSON.stringify(proj?.budget)}`);
    await page.goto(`${page.url().replace(/\/sessions.*$/, "")}/projects/${p2.id}`);
    await page.waitForTimeout(2000);
    await page.getByTestId("start-session").first().click();
    const dialog = page.getByTestId("start-session-dialog");
    await dialog.waitFor();
    await page.waitForTimeout(1500);
    const field = dialog.getByRole("textbox", { name: /Session budget/ });
    out(`default budget field: ${await field.inputValue()}`);
    await step(page, "a start dialog default");
    await field.fill("5");
    await page.waitForTimeout(1500);
    const dtext = await step(page, "a start dialog with chf 5 typed");
    out(`dialog: ${dtext.split("\n").filter((l) => /CHF|session|budget/i.test(l)).join(" | ").slice(0, 800)}`);
    const before2 = new Set((await api(NAME, "GET", `/sessions?projectId=${p2.id}`)).map((s) => s.id));
    await dialog.getByTestId("confirm-start-session").click();
    const sid2 = await until(
      async () => (await api(NAME, "GET", `/sessions?projectId=${p2.id}`)).find((s) => !before2.has(s.id))?.id ?? null,
      30_000,
      500,
      "session 2",
    );
    const s2 = await api(NAME, "GET", `/sessions/${sid2}`);
    out(`session2 budget: ${JSON.stringify(s2.budget ?? s2.budgetCap ?? s2.cap ?? null)}`);
    await waitForSession(NAME, sid2, 300_000);
    await page.goto(`${page.url().replace(/\/projects.*$/, "")}/sessions/${sid2}`);
    await page.waitForTimeout(2000);
    const t2 = await step(page, "a session two page");
    out(`session2 text: ${t2.split("\n").filter((l) => /budget|CHF/.test(l)).join(" | ").slice(0, 800)}`);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
