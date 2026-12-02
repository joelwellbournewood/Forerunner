// Review walk 2 (w8h-github-words): Bob's comment appears between two Start dialogs (dialogstale),
// the held row's Cost column (heldcost), and the On GitHub block while GitHub is cut (cutline).
const R = require("/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-5/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const N = "review-w8h-github-words";
const WT = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-5";
const SP = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad";
const OUT = `${SP}/walk2-result.json`;
const enc = encodeURIComponent;
const G = JSON.parse(fs.readFileSync(`/tmp/frbench/${N}/githost.json`, "utf8"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function gh(login, method, route, body) {
  const res = await fetch(`${G.url}${route}`, {
    method,
    headers: {
      authorization: `token ${G.users[login].token}`,
      accept: "application/vnd.github+json",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  if (res.status >= 400) throw new Error(`${method} ${route} -> ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const clock = (d) => `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
const stamp = (d) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${clock(d)} UTC`;

function bobComment(key, working) {
  const now = new Date();
  const until = new Date(now.getTime() + 60 * 60_000);
  const lines = [
    `<!-- forerunner:status-writer v1 key=${key} writer=0123456789abcdef -->`,
    `**Bob agent (Forerunner)** · bob · updated ${stamp(now)}`,
    "",
  ];
  if (working.length) {
    lines.push("Working on now");
    for (const t of working) lines.push(`- "${t}" · since ${clock(now)} · until ${clock(until)} UTC`);
    lines.push("");
  } else lines.push("Nothing in progress.", "");
  lines.push(`Last session (${stamp(new Date(now.getTime() - 120_000))}): did 1 task: "Write the about page in about.md".`, "");
  lines.push("<!-- forerunner:agent -->");
  return lines.join("\n");
}

async function dialogText(page) {
  await page.click('[data-testid="start-session"]');
  const t0 = Date.now();
  await page.waitForSelector(
    '[data-testid="start-session-plan"], [data-testid="start-session-blocked"]',
    { timeout: 30_000 },
  );
  const ms = Date.now() - t0;
  await page.waitForTimeout(500);
  const plan = await page.$('[data-testid="start-session-plan"]');
  const blocked = await page.$('[data-testid="start-session-blocked"]');
  return {
    ms,
    plan: plan ? await plan.textContent() : null,
    blocked: blocked ? await blocked.textContent() : null,
    startDisabled: await page
      .$eval('[data-testid="confirm-start-session"]', (b) => b.disabled)
      .catch(() => null),
  };
}

async function closeDialog(page) {
  const cancel = await page.$('[data-testid="start-session-dialog"] >> text=Cancel');
  if (cancel) await cancel.click();
  else await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
}

(async () => {
  const result = {};
  const project = (await R.api(N, "GET", "/projects")).find((p) => p.name === "Club site");
  const pid = project.id;
  const TITLE = "Write the office hours in hours.md";
  const tasks = await R.api(N, "GET", `/projects/${enc(pid)}/tasks`);
  let task = tasks.find((t) => t.title === TITLE);
  if (!task)
    task = (
      await R.api(N, "POST", `/projects/${enc(pid)}/tasks`, {
        title: TITLE,
        outcome: "hours.md lists the office hours",
        acceptanceCriteria: [],
        riskTier: 1,
        priority: "medium",
        status: "ready",
        specialist: "coder",
      })
    ).task;
  const issue = (await gh("bob", "GET", "/repos/team/shared/issues?state=all")).find((i) =>
    i.title.startsWith("Forerunner status"),
  );
  result.issue = issue.number;
  const { browser, page } = await R.openApp(N, { path: `/projects/${pid}/summary` });
  try {
    await R.skipSetup(page).catch(() => undefined);
    await page.goto(`${R.bench(N).uiUrl}/projects/${pid}/summary`);
    await page.waitForSelector('[data-testid="start-session"]', { timeout: 30_000 });
    // 1. The dialog before Bob works on it.
    result.dialog1 = await dialogText(page);
    await R.step(page, "g1 dialog before bob");
    await closeDialog(page);
    // 2. Bob's Forerunner says it works on the same task now.
    const posted = await gh("bob", "POST", `/repos/team/shared/issues/${issue.number}/comments`, {
      body: bobComment(pid, [TITLE]),
    });
    result.bobCommentId = posted.id;
    result.postedAt = new Date().toISOString();
    await sleep(12_000);
    // 3. The dialog again, 12 s later (the board's shown poll is once a minute).
    result.dialog2 = await dialogText(page);
    result.dialog2At = new Date().toISOString();
    await R.step(page, "g2 dialog after bob works on it");
    await closeDialog(page);
    // 4. The Tasks tab: the held row, desktop and 375 px.
    await page.goto(`${R.bench(N).uiUrl}/projects/${pid}/tasks`);
    await page.waitForSelector('[data-testid="task-row"]', { timeout: 30_000 });
    await page.waitForTimeout(1500);
    result.rows = await page.$$eval('[data-testid="task-row"]', (rows) =>
      rows.map((r) => ({
        id: r.getAttribute("data-task-id"),
        status: r.getAttribute("data-status"),
        text: r.innerText,
        cap: r.querySelector('[data-testid="task-cap"]')?.textContent ?? null,
      })),
    );
    await R.step(page, "g3 tasks held row");
    await page.setViewportSize({ width: 375, height: 900 });
    await page.waitForTimeout(800);
    result.rows375 = await page.$$eval('[data-testid="task-row"]', (rows) =>
      rows.map((r) => ({
        status: r.getAttribute("data-status"),
        cap: r.querySelector('[data-testid="task-cap"]')?.textContent ?? null,
      })),
    );
    await R.step(page, "g4 tasks held row 375");
    await page.setViewportSize({ width: 1400, height: 900 });
    // 5. The Overview: On GitHub shows bob's Forerunner.
    await page.goto(`${R.bench(N).uiUrl}/projects/${pid}/summary`);
    await page.waitForSelector('[data-testid="on-github"]', { timeout: 90_000 });
    result.onGithub1 = await page.textContent('[data-testid="on-github"]');
    await R.step(page, "g5 overview on github");
    // 6. GitHub cut for this home: a Start dialog reads it (and fails), then the Overview.
    execFileSync("node", [`${WT}/scripts/bench/cut.mjs`, N, "github", "off"], { stdio: "inherit" });
    result.cutAt = new Date().toISOString();
    await sleep(11_000);
    result.dialogCut = await dialogText(page);
    await R.step(page, "g6 dialog while cut");
    await closeDialog(page);
    await page.reload();
    await page.waitForSelector('[data-testid="on-github"]', { timeout: 30_000 });
    await R.until(
      async () => ((await page.$('[data-testid="on-github-unread"]')) ? true : (await page.reload(), null)),
      90_000,
      5_000,
      "the unread line",
    ).catch((e) => {
      result.unreadWaitError = String(e);
    });
    result.onGithubCut = await page.textContent('[data-testid="on-github"]');
    await R.step(page, "g7 overview while cut");
    result.githubViewCut = await R.api(N, "GET", `/projects/${enc(pid)}/github`);
    // 7. A restart while cut: the line stays.
    execFileSync("node", [`${WT}/scripts/bench/restart-daemon.mjs`, "--name", N], { stdio: "inherit" });
    await sleep(3000);
    await page.goto(`${R.bench(N).uiUrl}/projects/${pid}/summary`);
    await page.waitForSelector('[data-testid="on-github"]', { timeout: 60_000 });
    await page.waitForTimeout(1500);
    result.onGithubAfterRestart = await page.textContent('[data-testid="on-github"]');
    await R.step(page, "g8 overview after restart while cut");
    // 8. GitHub back: the line goes within about a minute.
    execFileSync("node", [`${WT}/scripts/bench/cut.mjs`, N, "github", "on"], { stdio: "inherit" });
    const back = Date.now();
    await R.until(
      async () => {
        await page.reload();
        await page.waitForSelector('[data-testid="on-github"]', { timeout: 30_000 });
        return (await page.$('[data-testid="on-github-unread"]')) ? null : true;
      },
      150_000,
      10_000,
      "the unread line to go",
    ).catch((e) => {
      result.backWaitError = String(e);
    });
    result.backAfterMs = Date.now() - back;
    result.onGithubBack = await page.textContent('[data-testid="on-github"]');
    await R.step(page, "g9 overview github back");
  } catch (e) {
    result.error = String(e && e.stack ? e.stack : e);
    await R.step(page, "error").catch(() => undefined);
  } finally {
    fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
    await browser.close();
  }
})();
