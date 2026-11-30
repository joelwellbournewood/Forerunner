// Review walk 2: an API start without a budget (its answer), Stop all, then the stopped bar's
// "Continue where it stopped" (a UI start that names no budget): is the person told the month's
// cap pauses the work?
const R = require("/home/user/Forerunner/.claude/worktrees/wf_639b5613-dc5-5/scripts/bench/recorder.cjs");
const N = "review-w8f-start-money";
const s = require("/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/walk-state.json");
const out = (...a) => console.log(...a);

(async () => {
  const started = await R.api(N, "POST", "/sessions", {
    agentId: s.agentId,
    projectId: s.projectId,
    trigger: "manual",
    reason: "review walk: API start without a budget",
  });
  const kill = await R.api(N, "POST", "/kill", { scope: "all", reason: "review walk" });
  out("API start answer:", JSON.stringify({ result: started.result, monthPause: started.monthPause }));
  out("kill:", JSON.stringify({ killActive: kill.killActive, stopped: kill.stopped ?? kill.sessions }));
  await new Promise((r) => setTimeout(r, 2000));
  const sessionsBefore = (await R.api(N, "GET", `/sessions?projectId=${s.projectId}`));
  const list = sessionsBefore.sessions ?? sessionsBefore;
  out("sessions after kill:", JSON.stringify(list.map((x) => ({ id: x.id.slice(-6), status: x.status }))));

  const { browser, page } = await R.openApp(N);
  try {
    await page.goto(`${R.bench(N).uiUrl}/projects/${s.projectId}`);
    await page.getByTestId("kill-banner").waitFor({ timeout: 20_000 });
    out("--- stopped ---\n", await R.step(page, "rv-03-stopped-bar"));
    await page.getByTestId("kill-continue").click();
    // What the person sees right after the press, and a few seconds on.
    await page.waitForTimeout(600);
    out("--- after Continue (0.6 s) ---\n", await R.step(page, "rv-04-after-continue"));
    await page.waitForTimeout(4000);
    out("--- after Continue (4.6 s) ---\n", await R.step(page, "rv-05-after-continue-later"));
  } finally {
    await browser.close();
  }
  const after = await R.api(N, "GET", `/sessions?projectId=${s.projectId}`);
  const l2 = after.sessions ?? after;
  out("sessions after Continue:", JSON.stringify(l2.map((x) => ({ id: x.id.slice(-6), status: x.status, startedBy: x.startedBy, reason: x.reason }))));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
