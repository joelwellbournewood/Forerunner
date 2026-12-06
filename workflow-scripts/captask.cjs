"use strict";
const R = require("/home/user/Forerunner/.claude/worktrees/wf_9bd40464-0ea-1/scripts/bench/recorder.cjs");
const NAME = process.argv[2] || "fix-live-early";
const PHASE = process.argv[3] || "before";
const enc = encodeURIComponent;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const me = await R.api(NAME, "GET", "/me");
  const p2 = await R.api(NAME, "POST", "/projects", { name: `Month cap ${PHASE} 2`, goal: "A guide" });
  await R.api(NAME, "POST", `/projects/${enc(p2.id)}/tasks`, {
    title: "Write the guide for the month",
    outcome: "guide.md explains the club",
    acceptanceCriteria: ["guide.md exists"],
    priority: "medium",
    status: "ready",
    dependsOn: [],
    specialist: "coder",
    riskTier: 1,
  });
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const c = await R.api(NAME, "GET", `/costs?from=${enc(monthStart)}`);
  const spent = (c?.totals?.chfMicro ?? 0) / 1e6;
  const cap = Math.ceil(spent * 100) / 100;
  console.log("spent", spent, "cap", cap);
  await R.api(NAME, "POST", "/commands/execute", {
    commands: [{ name: "budget.set", params: { scope: "month", amountChf: cap } }],
    source: "ui",
    confirm: "tap",
  });
  const st = await R.api(NAME, "POST", "/sessions", {
    agentId: me.agent.id,
    projectId: p2.id,
    trigger: "manual",
    reason: "walk",
  });
  await R.waitForSession(NAME, st.session.id, 120_000).catch(() => null);
  const { browser, page } = await R.openApp(NAME);
  try {
    await page.goto(`${R.bench(NAME).uiUrl}/projects/${enc(p2.id)}/tasks`);
    await sleep(1500);
    const text = await R.step(page, `${PHASE} tasks row at the monthly cap`);
    console.log("tasks tab:", text.replace(/\s+/g, " ").slice(0, 1200));
  } finally {
    await browser.close();
    await R.api(NAME, "POST", "/commands/execute", {
      commands: [{ name: "budget.set", params: { scope: "month", amountChf: 23.06 } }],
      source: "ui",
      confirm: "tap",
    });
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
