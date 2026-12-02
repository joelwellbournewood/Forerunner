// Review walk 1 (w8h-github-words): Stop now during the critic's review, then Start again.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-5/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const N = "review-w8h-github-words";
const OUT = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/walk1-result.json";
const enc = encodeURIComponent;

(async () => {
  const result = {};
  const existing = (await R.api(N, "GET", "/projects")).find?.((p) => p.name === "Club site");
  const project = existing || await R.api(N, "POST", "/projects", {
    name: "Club site",
    goal: "A small site for the club",
    repos: ["team/shared"],
  });
  const pid = project.id;
  result.projectId = pid;
  const TITLE = "Write the meeting note in meeting.md";
  if (!existing) await R.api(N, "POST", `/projects/${enc(pid)}/tasks`, {
    title: TITLE,
    outcome: "meeting.md holds the meeting note",
    acceptanceCriteria: [],
    riskTier: 1,
    priority: "medium",
    status: "ready",
    specialist: "coder",
  });
  const { browser, page } = await R.openApp(N, { path: `/projects/${pid}/summary`, freshProfile: true });
  try {
    await R.skipSetup(page);
    await page.goto(`${R.bench(N).uiUrl}/projects/${pid}/summary`);
    await page.waitForSelector('[data-testid="start-session"]', { timeout: 30_000 });
    await page.click('[data-testid="start-session"]');
    await page.waitForSelector('[data-testid="start-session-plan"]', { timeout: 30_000 });
    result.plan1 = await page.textContent('[data-testid="start-session-plan"]');
    await R.step(page, "w1 start dialog");
    await page.click('[data-testid="confirm-start-session"]');
    const sid = await R.until(
      async () => {
        const list = await R.api(N, "GET", `/sessions?projectId=${enc(pid)}`);
        const s = (Array.isArray(list) ? list : list.sessions || []).find((x) => x.status === "running");
        return s ? s.id : null;
      },
      60_000,
      500,
      "a running session",
    );
    result.first = sid;
    await R.until(
      async () => {
        const tasks = await R.api(N, "GET", `/projects/${enc(pid)}/tasks`);
        return tasks.find((t) => t.title === TITLE && t.status === "in_review") ? true : null;
      },
      90_000,
      300,
      "the task in review",
    );
    await page.goto(`${R.bench(N).uiUrl}/sessions/${sid}`);
    await page.waitForSelector('[data-testid="stop-now"]', { timeout: 30_000 });
    result.reviewing = await R.step(page, "w2 session reviewing");
    const coderBefore = R.modelCalls(N, "specialist").length;
    await page.click('[data-testid="stop-now"]');
    result.confirm = await page.textContent('[data-testid="stop-now-confirm"]');
    await page.click('[data-testid="stop-session"]');
    await R.waitForSession(N, sid, 60_000);
    result.stopped = await R.step(page, "w3 session stopped", { waitMs: 1500 });
    result.coderCallsAfterStop = R.modelCalls(N, "specialist").length;
    result.coderCallsBeforeStop = coderBefore;
    // The Tasks tab after the stop.
    await page.goto(`${R.bench(N).uiUrl}/projects/${pid}/tasks`);
    await page.waitForSelector('[data-testid="task-row"]', { timeout: 30_000 });
    result.tasksAfterStop = await R.step(page, "w4 tasks after stop", { waitMs: 1000 });
    // Start again: the dialog's price.
    await page.goto(`${R.bench(N).uiUrl}/projects/${pid}/summary`);
    await page.waitForSelector('[data-testid="start-session"]', { timeout: 30_000 });
    result.overviewAfterStop = await R.step(page, "w5 overview after stop", { waitMs: 1000 });
    await page.click('[data-testid="start-session"]');
    await page.waitForSelector('[data-testid="start-session-plan"]', { timeout: 30_000 });
    result.plan2 = await page.textContent('[data-testid="start-session-plan"]');
    await R.step(page, "w6 start dialog again");
    await page.click('[data-testid="confirm-start-session"]');
    const sid2 = await R.until(
      async () => {
        const list = await R.api(N, "GET", `/sessions?projectId=${enc(pid)}`);
        const s = (Array.isArray(list) ? list : list.sessions || []).find(
          (x) => x.id !== sid && ["running", "completed", "stopped", "failed", "killed"].includes(x.status),
        );
        return s ? s.id : null;
      },
      60_000,
      500,
      "the second session",
    );
    result.second = sid2;
    await R.waitForSession(N, sid2, 120_000);
    await page.goto(`${R.bench(N).uiUrl}/sessions/${sid2}`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    const details = await page.$('text=Details');
    if (details) await details.click().catch(() => undefined);
    result.secondPage = await R.step(page, "w7 second session", { waitMs: 1500 });
    result.coderCallsAfterSecond = R.modelCalls(N, "specialist").length;
    const costs = await R.api(N, "GET", `/costs?projectId=${enc(pid)}`);
    result.bySpecialist = costs.bySpecialist;
    await page.goto(`${R.bench(N).uiUrl}/projects/${pid}/summary`);
    await page.waitForSelector('[data-testid="start-session"]', { timeout: 30_000 });
    result.overviewEnd = await R.step(page, "w8 overview after second", { waitMs: 1500 });
    result.events2 = (await R.api(N, "GET", `/sessions/${enc(sid2)}/events`))
      .filter((e) => e.audience === "person")
      .map((e) => e.text);
  } catch (e) {
    result.error = String(e && e.stack ? e.stack : e);
    await R.step(page, "error").catch(() => undefined);
  } finally {
    fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
    await browser.close();
  }
})();
