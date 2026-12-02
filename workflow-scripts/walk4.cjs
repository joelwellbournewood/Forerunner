// Review walk 4 (w8h-github-words): GitHub cut during the coder's run (lastresult), the
// 'Waiting for GitHub' filter on a project never run here (filter, guide), GitHub back.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-5/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const N = "review-w8h-github-words";
const WT = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-5";
const SP = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad";
const OUT = `${SP}/walk4-result.json`;
const enc = encodeURIComponent;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cut = (state) =>
  execFileSync("node", [`${WT}/scripts/bench/cut.mjs`, N, "github", state], { stdio: "inherit" });

async function addTask(pid, title, outcome) {
  return R.api(N, "POST", `/projects/${enc(pid)}/tasks`, {
    title,
    outcome,
    acceptanceCriteria: [],
    riskTier: 1,
    priority: "medium",
    status: "ready",
    specialist: "coder",
  });
}

(async () => {
  const result = {};
  if (!process.env.SKIP_RESTART) execFileSync(
    "node",
    [`${WT}/scripts/bench/restart-daemon.mjs`, "--name", N, "--env", "FORERUNNER_BENCH_DELAY_MS=3000", "--env", "FORERUNNER_BENCH_CRITIC_DELAY_MS=0"],
    { stdio: "inherit" },
  );
  const site = (await R.api(N, "GET", "/projects")).find((p) => p.name === "Club site");
  // The office hours task is Bob's now: cancel it here so the session runs only the new task.
  const office = (await R.api(N, "GET", `/projects/${enc(site.id)}/tasks`)).find((t) =>
    t.title.startsWith("Write the office hours"),
  );
  if (office && office.status === "ready")
    await R.api(N, "POST", `/tasks/${enc(office.id)}/action`, { action: "cancel", version: office.version }).catch((e) => {
      result.cancelError = String(e);
    });
  // A second project on the same repository, never run here, made while GitHub answers.
  const had = (await R.api(N, "GET", "/projects")).find((p) => p.name === "Club notes");
  const notes = had || await R.api(N, "POST", "/projects", {
    name: "Club notes",
    goal: "Notes for the club",
    repos: ["team/empty"],
  });
  if (!had) {
    await addTask(notes.id, "Write the notes page in notes.md", "notes.md holds the notes");
    await addTask(notes.id, "Write the rules page in rules.md", "rules.md holds the rules");
  }
  const TITLE = "Write the opening hours in open.md";
  const siteTasks = await R.api(N, "GET", `/projects/${enc(site.id)}/tasks`);
  if (!siteTasks.some((t) => t.title === TITLE)) await addTask(site.id, TITLE, "open.md lists the opening hours");
  result.siteTasksBefore = siteTasks.map((t) => `${t.title}=${t.status}`);
  const { browser, page } = await R.openApp(N, { path: `/projects/${site.id}/summary` });
  try {
    await R.skipSetup(page).catch(() => undefined);
    // 1. A session on Club site; GitHub is cut while the coder works (before its push).
    const callsBefore = R.modelCalls(N, "specialist").length;
    const started = await R.startSession(N, site.id);
    const sid = started.session ? started.session.id : started.sessionId;
    result.sid = sid;
    await R.until(
      async () => (R.modelCalls(N, "specialist").length > callsBefore ? true : null),
      60_000,
      200,
      "the coder's first call",
    );
    cut("off");
    result.cutAt = new Date().toISOString();
    await R.waitForSession(N, sid, 180_000);
    await page.goto(`${R.bench(N).uiUrl}/projects/${site.id}/summary`);
    await page.waitForSelector('[data-testid="start-session"]', { timeout: 30_000 });
    result.overview = await R.step(page, "k1 overview after cut session", { waitMs: 1500 });
    result.summary = await R.api(N, "GET", `/projects/${enc(site.id)}/summary`);
    result.session = (await R.api(N, "GET", `/sessions/${enc(sid)}`)).summary;
    await page.goto(`${R.bench(N).uiUrl}/projects/${site.id}/tasks`);
    await page.waitForSelector('[data-testid="task-row"]', { timeout: 30_000 });
    result.tasksSite = await R.step(page, "k2 tasks after cut session", { waitMs: 1000 });
    // 2. Club notes while GitHub's API is cut: never run here.
    await page.goto(`${R.bench(N).uiUrl}/projects/${notes.id}/summary`);
    await page.waitForSelector('[data-testid="start-session"]', { timeout: 30_000 });
    await page.click('[data-testid="start-session"]');
    await page.waitForSelector('[data-testid="confirm-start-session"]', { timeout: 30_000 });
    result.notesDialog = await R.step(page, "k3 notes start dialog while cut");
    await page.click('[data-testid="confirm-start-session"]');
    const nsid = await R.until(
      async () => {
        const list = await R.api(N, "GET", `/sessions?projectId=${enc(notes.id)}`);
        const s = (Array.isArray(list) ? list : list.sessions || [])[0];
        return s ? s.id : null;
      },
      60_000,
      500,
      "the notes session",
    );
    await R.waitForSession(N, nsid, 180_000);
    result.notesSession = (await R.api(N, "GET", `/sessions/${enc(nsid)}`)).summary;
    await page.goto(`${R.bench(N).uiUrl}/projects/${notes.id}/tasks`);
    await page.waitForSelector('[data-testid="task-row"]', { timeout: 30_000 });
    await page.waitForTimeout(1000);
    result.notesRows = await page.$$eval('[data-testid="task-row"]', (rows) =>
      rows.map((r) => ({ status: r.getAttribute("data-status"), text: r.innerText })),
    );
    result.notesTasks = await R.step(page, "k4 notes tasks while cut");
    const filter = '[data-testid="filter-status"]';
    result.filterOptions = await page.$$eval(`${filter} option`, (os) => os.map((o) => o.textContent));
    await page.selectOption(filter, { label: "Waiting for GitHub" });
    await page.waitForTimeout(800);
    result.filteredGithub = await page.$$eval('[data-testid="task-row"]', (rows) =>
      rows.map((r) => r.getAttribute("data-status")),
    );
    await R.step(page, "k5 filter waiting for github");
    await page.selectOption(filter, { label: "Waiting for a task" });
    await page.waitForTimeout(800);
    result.filteredTask = await page.$$eval('[data-testid="task-row"]', (rows) =>
      rows.map((r) => r.getAttribute("data-status")),
    );
    await R.step(page, "k6 filter waiting for a task");
    await page.goto(`${R.bench(N).uiUrl}/projects/${notes.id}/summary`);
    await page.waitForSelector('[data-testid="start-session"]', { timeout: 30_000 });
    result.notesOverview = await R.step(page, "k7 notes overview while cut", { waitMs: 1000 });
    // 3. GitHub back: the next Start on Club site opens the waiting pull request, no model call.
    cut("on");
    await sleep(2000);
    const callsNow = R.modelCalls(N).length;
    const again = await R.startSession(N, site.id);
    const sid2 = again.session ? again.session.id : again.sessionId;
    if (sid2) await R.waitForSession(N, sid2, 120_000);
    result.sid2 = sid2 || null;
    result.again = again.session ? null : again;
    result.callsDelta = R.modelCalls(N).length - callsNow;
    result.session2 = sid2 ? (await R.api(N, "GET", `/sessions/${enc(sid2)}`)).summary : null;
    await page.goto(`${R.bench(N).uiUrl}/projects/${site.id}/summary`);
    await page.waitForSelector('[data-testid="start-session"]', { timeout: 30_000 });
    result.overviewBack = await R.step(page, "k8 overview github back", { waitMs: 1500 });
  } catch (e) {
    result.error = String(e && e.stack ? e.stack : e);
    await R.step(page, "error").catch(() => undefined);
  } finally {
    fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
    await browser.close();
  }
})();
