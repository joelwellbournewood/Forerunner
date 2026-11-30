// Review walk for w8f-start-money: the month's cap before a start (W8e-left-8), the Start dialog,
// Stop all and "Continue where it stopped" (a UI start that names no budget).
const R = require("/home/user/Forerunner/.claude/worktrees/wf_639b5613-dc5-5/scripts/bench/recorder.cjs");
const N = "review-w8f-start-money";
const enc = encodeURIComponent;
const out = (...a) => console.log(...a);

(async () => {
  const me = await R.api(N, "GET", "/me");
  const project = await R.api(N, "POST", "/projects", { name: "Garden club", goal: "A small page" });
  for (const title of ["Write the README in README.md", "Write the FAQ in faq.md"])
    await R.api(N, "POST", `/projects/${enc(project.id)}/tasks`, {
      title,
      outcome: `${title} is done`,
      acceptanceCriteria: [],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      specialist: "coder",
      riskTier: 0,
    });
  const set = await R.api(N, "POST", "/commands/execute", {
    commands: [{ name: "budget.set", params: { scope: "month", amountChf: 1.6 } }],
    source: "ui",
    confirm: "tap",
  });
  out("month cap set:", set.status, set.reason ?? "");
  const noBudget = await R.api(N, "GET", `/projects/${enc(project.id)}/start-check`);
  out("start-check without budget: monthPause =", JSON.stringify(noBudget.monthPause), "monthLeft", JSON.stringify(noBudget.monthLeft), "sessionBudget", JSON.stringify(noBudget.sessionBudget));
  const withBudget = await R.api(N, "GET", `/projects/${enc(project.id)}/start-check?budgetUsdMicro=${noBudget.sessionBudget?.usdMicro ?? 6250000}`);
  out("start-check with budget: monthPause =", JSON.stringify(withBudget.monthPause), "blocked", JSON.stringify(withBudget.blocked));

  const { browser, page } = await R.openApp(N, { freshProfile: true });
  try {
    await R.skipSetup(page).catch(() => undefined);
    await page.goto(`${R.bench(N).uiUrl}/projects/${project.id}`);
    await page.waitForTimeout(2000);
    out(await R.step(page, "rv-01-overview-cap-lowered"));
    await page.getByTestId("start-session").first().click();
    await page.getByTestId("start-session-dialog").waitFor();
    await page.waitForTimeout(1500);
    out("--- dialog ---\n", await R.step(page, "rv-02-start-dialog-cap-lowered"));
    const confirm = page.getByTestId("confirm-start-session");
    out("confirm enabled:", await confirm.isEnabled().catch(() => "n/a"));
    await page.keyboard.press("Escape");
  } finally {
    await browser.close();
  }
  require("fs").writeFileSync(
    "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/walk-state.json",
    JSON.stringify({ projectId: project.id, agentId: me.agent.id }),
  );
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
