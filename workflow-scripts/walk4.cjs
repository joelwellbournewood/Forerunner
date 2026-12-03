// Review walk, stage 4: GitHub reachable again, then hanging (this bench's own proxy paused),
// the Start dialog opened and its budget field typed: how long each start check takes.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-14/scripts/bench/recorder.cjs");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const NAME = "review-w8i-redo-minor-a";
const REPO = "/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-14";
const OUT = "/tmp/frbench/review-w8i-redo-minor-a/walk4.json";
const bench = JSON.parse(fs.readFileSync("/tmp/frbench/review-w8i-redo-minor-a/bench.json", "utf8"));
const PROXY = bench.pids.githubProxy;
(async () => {
  const out = { checks: [] };
  out.cut = execFileSync("node", [`${REPO}/scripts/bench/cut.mjs`, NAME, "github", "on"], {
    encoding: "utf8",
  });
  const { browser, page } = await R.openApp(NAME);
  const ui = R.bench(NAME).uiUrl;
  const t0 = Date.now();
  const started = new Map();
  page.on("request", (req) => {
    if (req.url().includes("/start-check")) started.set(req, Date.now());
  });
  const done = (req, how) => {
    if (!started.has(req)) return;
    const s = started.get(req);
    out.checks.push({
      how,
      at: ((s - t0) / 1000).toFixed(1),
      ms: Date.now() - s,
      q: new URL(req.url()).search,
    });
  };
  page.on("requestfinished", (req) => done(req, "finished"));
  page.on("requestfailed", (req) => done(req, `failed ${req.failure()?.errorText ?? ""}`));
  let stopped = false;
  try {
    const projects = await R.api(NAME, "GET", "/projects");
    const project = (projects.projects ?? projects)[0];
    await page.goto(`${ui}/projects/${project.id}`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    // Let the feed read GitHub once while it answers, then make it hang.
    await page.waitForTimeout(4000);
    process.kill(PROXY, "SIGSTOP");
    stopped = true;
    out.pausedAt = ((Date.now() - t0) / 1000).toFixed(1);
    // Past the board's freshness window, so the dialog's check reads GitHub again.
    await page.waitForTimeout(12_000);
    out.openedAt = ((Date.now() - t0) / 1000).toFixed(1);
    await page.getByTestId("start-session").click();
    await page.getByTestId("confirm-start-session").waitFor();
    const budget = page.locator('input[name="budget"]');
    await budget.waitFor();
    await page.waitForTimeout(1000);
    for (const ch of ["3", "4", "5", "6"]) {
      await budget.focus();
      await page.keyboard.press("End");
      await page.keyboard.type(ch);
      await page.waitForTimeout(2500);
    }
    await page.waitForTimeout(6000);
    out.dialog = await R.step(page, "start-dialog-github-hangs");
  } finally {
    if (stopped) process.kill(PROXY, "SIGCONT");
    fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
