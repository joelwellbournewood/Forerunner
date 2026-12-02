"use strict";
const R = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-17/scripts/bench/recorder.cjs";
const { openApp, step, api, until, skipSetup, problems, bench } = require(R);
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const NAME = "review-w8f-words-fake";
const REPO = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-17";
const HELPER = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/other-computer.ts";
const out = {};
const log = (k, v) => {
  out[k] = v;
  console.log(k, JSON.stringify(v));
};

(async () => {
  const b = bench(NAME);
  const { browser, context, page } = await openApp(NAME);
  try {
    await skipSetup(page);
    const me = await api(NAME, "GET", "/me");
    const project = await api(NAME, "POST", "/projects", { name: "Menu site", goal: "Menus that work" });
    const pid = project.id;
    const made = await api(NAME, "POST", `/projects/${pid}/tasks`, {
      title: "Fix the menu",
      outcome: "The menu opens on phones",
      acceptanceCriteria: ["it opens"],
      riskTier: 1,
      specialist: "writer",
      status: "ready",
      priority: "high",
    });
    const tid = made.task?.id ?? made.id;
    const setup = JSON.parse(
      execFileSync(process.execPath, ["--import", "tsx", HELPER, "setup", b.home, pid, tid, me.agent.id], {
        cwd: REPO,
        encoding: "utf8",
      }).trim().split("\n").pop(),
    );
    const sid = setup.sessionId;
    log("setup", setup);

    // Seen lately
    await page.goto(`${b.uiUrl}/projects/${pid}/tasks`);
    await page.waitForTimeout(2000);
    await step(page, "seen tasks tab");
    log("seen_row", (await api(NAME, "GET", `/projects/${pid}/tasks`)).find((t) => t.id === tid)?.display);
    log("seen_health", (await api(NAME, "GET", "/health")).activeSessions);
    // A second page left open on the session page
    const open = await context.newPage();
    await open.goto(`${b.uiUrl}/sessions/${sid}`, { waitUntil: "domcontentloaded" });
    await open.waitForTimeout(3000);
    const seenPage = await open.evaluate(() => document.body.innerText);
    fs.writeFileSync("/tmp/frbench/review-w8f-words-fake/steps/seen-session-page-open.txt", seenPage);
    await open.screenshot({ path: "/tmp/frbench/review-w8f-words-fake/steps/seen-session-page-open.png", fullPage: true });

    // The other computer goes quiet: its last signs move back 40 minutes
    log("gone", JSON.parse(
      execFileSync(process.execPath, ["--import", "tsx", HELPER, "gone", b.home], { cwd: REPO, encoding: "utf8" })
        .trim()
        .split("\n")
        .pop(),
    ));
    // The page left open changes by itself (no reload)
    const changed = await until(
      async () => {
        const t = await open.evaluate(() => document.body.innerText);
        return /last seen at/.test(t) ? t : null;
      },
      20_000,
      500,
      "the open session page to show the gone words",
    ).catch((e) => `NOT CHANGED: ${e.message}`);
    fs.writeFileSync("/tmp/frbench/review-w8f-words-fake/steps/gone-session-page-left-open.txt", changed);
    await open.screenshot({ path: "/tmp/frbench/review-w8f-words-fake/steps/gone-session-page-left-open.png", fullPage: true });
    log("open_page_changed", /last seen at/.test(changed) && !/\bLive\b/.test(changed));
    await open.close();

    // Gone: every screen
    await page.goto(`${b.uiUrl}/projects/${pid}/tasks`);
    await page.waitForTimeout(2000);
    const tasksText = await step(page, "gone tasks tab");
    log("gone_row", (await api(NAME, "GET", `/projects/${pid}/tasks`)).find((t) => t.id === tid)?.display);
    const row = page.locator(`[data-testid="task-row"][data-task-id="${tid}"]`);
    log("gone_row_actions", await row.locator("[data-testid^='action-']").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid"))));
    const filter = page.getByTestId("filter-status");
    log("filter_options", await filter.locator("option").allInnerTexts());
    await filter.selectOption({ label: "Not seen lately" });
    await page.waitForTimeout(800);
    log("filter_not_seen_rows", await page.getByTestId("task-row").evaluateAll((els) => els.map((e) => e.getAttribute("data-task-id"))));
    await step(page, "gone tasks filter not seen lately");
    await filter.selectOption({ label: "Running" });
    await page.waitForTimeout(800);
    log("filter_running_rows", await page.getByTestId("task-row").evaluateAll((els) => els.map((e) => e.getAttribute("data-task-id"))));
    await filter.selectOption({ label: "Not seen lately" });
    await page.waitForTimeout(500);
    await row.getByTestId("task-title").click();
    const drawer = page.getByTestId("task-drawer");
    await drawer.waitFor();
    await page.waitForTimeout(800);
    log("drawer_text", await drawer.innerText());
    await step(page, "gone task drawer");
    await page.keyboard.press("Escape");

    await page.goto(`${b.uiUrl}/projects/${pid}`);
    await page.waitForTimeout(2000);
    const ov = await step(page, "gone overview");
    log("summary_next", (await api(NAME, "GET", `/projects/${pid}/summary`)).next);
    log("status_line", (await api(NAME, "GET", `/projects/${pid}`)).statusLine);

    await page.goto(`${b.uiUrl}/projects/${pid}/sessions`);
    await page.waitForTimeout(2000);
    const st = await step(page, "gone sessions tab");
    const ps = await api(NAME, "GET", `/projects/${pid}/sessions`);
    log("sessions_row", (ps.working ?? []).map((r) => ({ spentWords: r.spentWords, elsewhere: r.elsewhere })));

    await page.goto(`${b.uiUrl}/sessions/${sid}`);
    await page.waitForTimeout(3000);
    const sp = await step(page, "gone session page fresh");
    log("session_tasks", (await api(NAME, "GET", `/sessions/${sid}/tasks`)).tasks.map((t) => ({ title: t.title, here: t.here })));
    log("session_page_has_run_line", /This run may spend/.test(sp));
    log("session_page_current_steps", await page.getByTestId("current-steps").count());

    await page.goto(`${b.uiUrl}/`);
    await page.waitForTimeout(2000);
    await step(page, "gone home");
    log("gone_health", (await api(NAME, "GET", "/health")).activeSessions);

    // 375 px
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`${b.uiUrl}/projects/${pid}/tasks`);
    await page.waitForTimeout(2000);
    await step(page, "gone tasks tab 375");
    await page.goto(`${b.uiUrl}/projects/${pid}/sessions`);
    await page.waitForTimeout(2000);
    await step(page, "gone sessions tab 375");
    await page.setViewportSize({ width: 1400, height: 900 });

    // Chat: what runs now?
    await page.goto(`${b.uiUrl}/projects/${pid}/chat`);
    await page.waitForTimeout(2000);
    out.pid = pid;
    out.tid = tid;
    out.sid = sid;
    log("problems", problems(NAME).length);
  } finally {
    fs.writeFileSync("/tmp/frbench/review-w8f-words-fake/walkB-result.json", JSON.stringify(out, null, 2));
    await browser.close();
  }
})().catch((e) => {
  console.error("WALK FAILED", e);
  process.exit(1);
});
