// w8h-github-words bench walk (after): Stop now during the critic's review, then Start again
// (W8h-ghw3-stopreview); the Tasks tab's Status filter and a task that waits for GitHub
// (W8g-ghw2-filter); the Start dialog. Usage: node walk.cjs <bench>
const path = require("node:path");
const fs = require("node:fs");
const R = require("/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-4/scripts/bench/recorder.cjs");
const { execFileSync } = require("node:child_process");
const name = process.argv[2];
const out = {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = JSON.parse(fs.readFileSync(path.join("/tmp/frbench", name, "bench.json"), "utf8"));
  const me = await R.api(name, "GET", "/me");
  const project = await R.api(name, "POST", "/projects", {
    name: "Club site",
    goal: "A small site for the club",
    repos: ["bench/seeded"],
  });
  const NOTE = "Write the meeting note in meeting.md";
  const task = await R.api(name, "POST", `/projects/${project.id}/tasks`, {
    title: NOTE,
    outcome: "meeting.md holds one line",
    riskTier: 1,
    specialist: "coder",
  });
  const { browser, page } = await R.openApp(name, { freshProfile: true });
  try {
    await R.skipSetup(page).catch(() => {});
    const base = b.uiUrl;
    // 1. Start from the project's Start dialog.
    await page.goto(`${base}/projects/${project.id}/summary`);
    await page.waitForTimeout(1500);
    await page.getByTestId("start-session").click();
    await page.waitForTimeout(1500);
    out.dialog1 = await R.step(page, "w1-start-dialog");
    await page.getByTestId("confirm-start-session").click().catch(async () => {
      await page.getByRole("dialog").getByRole("button", { name: /^Start$/ }).click();
    });
    // 2. Wait for the critic's review, then Stop now on the session page.
    const sessionId = await R.until(
      async () => {
        const list = await R.api(name, "GET", `/sessions?projectId=${project.id}`);
        const s = (Array.isArray(list) ? list : list.sessions ?? [])[0];
        return s?.id ?? null;
      },
      60_000,
      500,
      "the session",
    );
    await R.until(
      async () => {
        const rows = await R.api(name, "GET", `/projects/${project.id}/tasks`);
        return rows.find((t) => t.id === task.id)?.status === "in_review" ? true : null;
      },
      120_000,
      300,
      "the review",
    );
    await page.goto(`${base}/sessions/${sessionId}`);
    await page.waitForTimeout(800);
    out.reviewing = await R.step(page, "w2-session-reviewing");
    await page.getByTestId("stop-now").click();
    await page.waitForTimeout(400);
    await page.getByTestId("stop-now-confirm").getByRole("button").first().click();
    await R.waitForSession(name, sessionId, 120_000);
    await page.waitForTimeout(1500);
    out.stopped = await R.step(page, "w3-session-stopped");
    const coderCalls1 = R.modelCalls(name, "specialist").length;
    // 3. Start again: the critic reviews the kept work; no coder call.
    await page.goto(`${base}/projects/${project.id}/summary`);
    await page.waitForTimeout(1200);
    await page.getByTestId("start-session").click();
    await page.waitForTimeout(1500);
    out.dialog2 = await R.step(page, "w4-start-dialog-again");
    await page.getByTestId("confirm-start-session").click().catch(async () => {
      await page.getByRole("dialog").getByRole("button", { name: /^Start$/ }).click();
    });
    const second = await R.until(
      async () => {
        const list = await R.api(name, "GET", `/sessions?projectId=${project.id}`);
        const s = (Array.isArray(list) ? list : list.sessions ?? []).find((x) => x.id !== sessionId);
        return s?.id ?? null;
      },
      60_000,
      500,
      "the second session",
    );
    await R.waitForSession(name, second, 180_000);
    await page.goto(`${base}/sessions/${second}`);
    await page.waitForTimeout(1500);
    const details = page.getByRole("button", { name: /Details/ });
    if (await details.count()) await details.first().click().catch(() => {});
    await page.waitForTimeout(500);
    out.second = await R.step(page, "w5-second-session-reviews-only");
    out.coderCalls = { afterStop: coderCalls1, afterSecond: R.modelCalls(name, "specialist").length };
    out.costs = await R.api(name, "GET", `/costs?projectId=${project.id}`);
    // 4. GitHub out of reach: a project never run here waits for GitHub; the Status filter.
    execFileSync("node", ["/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-4/scripts/bench/cut.mjs", name, "github", "off"]);
    const other = await R.api(name, "POST", "/projects", {
      name: "Club notes",
      goal: "Notes for the club",
      repos: ["bench/empty"],
    });
    await R.api(name, "POST", `/projects/${other.id}/tasks`, {
      title: "Write the notes page in notes.md",
      outcome: "notes.md holds the notes",
      riskTier: 1,
      specialist: "coder",
    });
    await R.api(name, "POST", `/projects/${other.id}/tasks`, {
      title: "Write the index after the notes",
      outcome: "index.md links the notes",
      riskTier: 1,
      specialist: "coder",
    });
    const s3 = await R.startSession(name, other.id);
    await R.waitForSession(name, s3.session?.id ?? s3.id, 120_000).catch(() => {});
    await page.goto(`${base}/projects/${other.id}/tasks`);
    await page.waitForTimeout(1500);
    out.tasksCut = await R.step(page, "w6-tasks-waiting-for-github");
    const filter = page.getByTestId("filter-status");
    out.filterOptions = await filter.locator("option").allTextContents();
    await filter.selectOption({ label: "Waiting for GitHub" });
    await page.waitForTimeout(800);
    out.filtered = await R.step(page, "w7-filter-waiting-for-github");
    await filter.selectOption({ label: "Waiting for a task" });
    await page.waitForTimeout(800);
    out.filteredTask = await R.step(page, "w8-filter-waiting-for-a-task");
    await page.setViewportSize({ width: 375, height: 800 });
    await filter.selectOption({ value: "" });
    await page.waitForTimeout(800);
    out.narrow = await R.step(page, "w9-tasks-375");
    execFileSync("node", ["/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-4/scripts/bench/cut.mjs", name, "github", "on"]);
  } finally {
    fs.writeFileSync(path.join("/tmp/frbench", name, "steps", "walk-result.json"), JSON.stringify(out, null, 2));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
