// Reviewer's walk of W8e-left-75 on the bench: a crash while a task's first model call is pending
// (nothing spent), then the restart's recovery: the Overview's Last result, the session's row and
// its page's last line name no money.
"use strict";
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const REPO = "/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-5";
const R = require(path.join(REPO, "scripts/bench/recorder.cjs"));
const N = "review-w8i-tests-carried";
const log = (s) => console.log(`[crash] ${s}`);

function restart(extra = []) {
  const args = [path.join(REPO, "scripts/bench/restart-daemon.mjs"), "--name", N, ...extra];
  execFileSync("node", args, { stdio: "inherit", cwd: REPO });
}

async function main() {
  restart(["--env", "FORERUNNER_BENCH_DELAY_MS=120000"]);
  let { browser, page } = await R.openApp(N);
  const menu = await R.api(N, "POST", "/projects", { name: "Club menu", goal: "A menu page" });
  await R.api(N, "POST", `/projects/${menu.id}/tasks`, {
    title: "Write the menu",
    outcome: "menu.html lists the dishes",
    specialist: "coder",
  });
  await page.goto(`${R.bench(N).uiUrl}/projects/${menu.id}`);
  await page.getByTestId("start-session").click();
  await page.getByTestId("confirm-start-session").click();
  await R.until(
    async () => {
      const ts = await R.api(N, "GET", `/projects/${menu.id}/tasks`);
      return ts[0]?.status === "in_progress" ? ts[0] : null;
    },
    60000,
    500,
    "task in progress",
  );
  await page.waitForTimeout(2000);
  await R.step(page, "menu-running");
  await browser.close();
  restart(["--hard", "--env", "FORERUNNER_BENCH_DELAY_MS="]);
  ({ browser, page } = await R.openApp(N));
  await page.goto(`${R.bench(N).uiUrl}/projects/${menu.id}`);
  await page.waitForTimeout(2500);
  const overview = await R.step(page, "menu-after-crash-overview");
  log(`overview: ${overview.split("\n").slice(0, 30).join(" | ")}`);
  const summary = await R.api(N, "GET", `/projects/${menu.id}/summary`);
  log(`lastSession: ${JSON.stringify(summary.lastSession)}`);
  const sessions = await R.api(N, "GET", `/projects/${menu.id}/sessions`);
  log(`rows: ${JSON.stringify(sessions.rows?.map((r) => [r.statusText ?? r.status, r.spentWords]))}`);
  const id = sessions.rows?.[0]?.id;
  await page.goto(`${R.bench(N).uiUrl}/projects/${menu.id}/sessions`);
  await page.waitForTimeout(1500);
  await R.step(page, "menu-sessions-tab");
  await page.goto(`${R.bench(N).uiUrl}/sessions/${id}`);
  await page.waitForTimeout(2500);
  const sp = await R.step(page, "menu-session-page");
  log(`session page: ${sp.split("\n").slice(-25).join(" | ")}`);
  const ts = await R.api(N, "GET", `/projects/${menu.id}/tasks`);
  log(`task: ${ts[0]?.status}`);
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
