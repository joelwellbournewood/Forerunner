// live-early walk: before/after screenshots of what the person reads (bench fix-live-early).
"use strict";
const R = require("/home/user/Forerunner/.claude/worktrees/wf_9bd40464-0ea-1/scripts/bench/recorder.cjs");
const NAME = process.argv[2] || "fix-live-early";
const PHASE = process.argv[3] || "before";
const enc = encodeURIComponent;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (...a) => console.log(`[${PHASE}]`, ...a);

async function until(fn, ms, every = 1000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(every);
  }
}

(async () => {
  const set = await R.api(NAME, "POST", "/commands/execute", {
    commands: [{ name: "budget.set", params: { scope: "month", amountChf: 23.06 } }],
    source: "ui",
    confirm: "tap",
  });
  out("cap set", set.status);
  const { browser, page } = await R.openApp(NAME);
  try {
    let text = await R.step(page, `${PHASE} setup first`);
    if (/Set up Forerunner/.test(text)) {
      await page.getByLabel("Your name").fill("Robin");
      await page.getByRole("button", { name: "Continue", exact: true }).first().click();
      await sleep(800);
      await page.getByRole("button", { name: "Skip for now", exact: true }).first().click();
      await sleep(800);
      await page.getByRole("button", { name: "Skip for now", exact: true }).first().click();
      await sleep(800);
      text = await R.step(page, `${PHASE} setup done step (cap CHF 23.06)`);
      out("setup done:", (/Spending[^\n]*/.exec(text) || [""])[0]);
      await page.getByRole("button", { name: "Start using Forerunner", exact: true }).first().click();
      await sleep(800);
    }
    // A project from a brief: the plan waits.
    await page.getByRole("button", { name: "New project", exact: true }).first().click();
    await sleep(500);
    await page.getByLabel("Name").fill(`Quote page ${PHASE}`);
    await page.getByLabel("Goal").fill("A page that shows a random quote");
    await page.getByLabel("Brief").fill("A page that shows a random quote");
    await page.getByRole("button", { name: "Create project", exact: true }).first().click();
    await page.waitForURL(/\/projects\/[^/]+/, { timeout: 15_000 });
    const projectId = decodeURIComponent(/\/projects\/([^/?#]+)/.exec(page.url())[1]);
    await until(async () => {
      const inbox = await R.api(NAME, "GET", "/inbox");
      return JSON.stringify(inbox).includes("Plan for") ? inbox : null;
    }, 60_000);
    await page.goto(`${R.bench(NAME).uiUrl}/projects/${enc(projectId)}`);
    await sleep(1500);
    text = await R.step(page, `${PHASE} overview plan waiting`);
    out("overview:", text.replace(/\s+/g, " ").slice(0, 900));
    // Approve and start from the Inbox.
    await page.getByRole("link", { name: "Inbox", exact: false }).first().click();
    await sleep(1500);
    const card = page.getByTestId("request").filter({ hasText: "Plan for" }).first();
    await R.step(page, `${PHASE} inbox plan card`);
    await card.getByRole("button", { name: "Approve and start", exact: true }).first().click();
    await sleep(2000);
    const sessions = await until(async () => {
      const s = await R.api(NAME, "GET", `/projects/${enc(projectId)}/sessions`);
      const list = [...(s.working ?? []), ...(s.rows ?? [])];
      return Array.isArray(list) && list.length ? list : null;
    }, 30_000);
    const sessionId = sessions?.[0]?.id ?? sessions?.[0]?.sessionId;
    out("session", sessionId);
    await until(async () => {
      const v = await R.api(NAME, "GET", `/sessions/${enc(sessionId)}`);
      const st = v.session?.status ?? v.status;
      return st && st !== "running" ? v : null;
    }, 240_000, 2000);
    await page.goto(`${R.bench(NAME).uiUrl}/sessions/${enc(sessionId)}`);
    await sleep(2000);
    text = await R.step(page, `${PHASE} session page after a critic retry`);
    out("session page:", text.replace(/\s+/g, " ").slice(0, 2500));
    const costs = await R.api(NAME, "GET", `/sessions/${enc(sessionId)}`);
    out("session spend", JSON.stringify(costs.session?.spentUsdMicro ?? costs.spentUsdMicro ?? null));
    await page.goto(`${R.bench(NAME).uiUrl}/projects/${enc(projectId)}`);
    await sleep(1500);
    text = await R.step(page, `${PHASE} overview your files`);
    out("your files:", (/Your files[\s\S]{0,300}/.exec(text) || [""])[0].replace(/\s+/g, " "));
    // Chat: the words items the parser decides (no model call).
    const me = await R.api(NAME, "GET", "/me");
    const ask = (t) =>
      R.api(NAME, "POST", "/chat", {
        humanId: me.id,
        agentId: me.agent.id,
        projectId,
        projectTab: true,
        text: t,
      });
    const t1 = await R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
      title: "Add a .gitignore for node_modules",
      outcome: ".gitignore lists node_modules",
      acceptanceCriteria: [".gitignore exists"],
      priority: "low",
      status: "ready",
      dependsOn: [],
      specialist: "coder",
      riskTier: 1,
    });
    out("task", t1.id ?? t1.task?.id);
    for (const line of ["let's not do the gitignore for now", "ok, get the agents working on this"]) {
      const r = await ask(line);
      out(`chat "${line}" ->`, r.reply);
    }
    await page.goto(`${R.bench(NAME).uiUrl}/projects/${enc(projectId)}/chat`);
    await sleep(1500);
    await R.step(page, `${PHASE} chat read-backs`);
    // A task held at the monthly cap: the Tasks row.
    const p2 = await R.api(NAME, "POST", "/projects", { name: `Month cap ${PHASE}`, goal: "A guide" });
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
    const cap = Math.ceil((spent + 0.01) * 100) / 100;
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
    await page.goto(`${R.bench(NAME).uiUrl}/projects/${enc(p2.id)}/tasks`);
    await sleep(1500);
    text = await R.step(page, `${PHASE} tasks row at the monthly cap`);
    out("tasks tab:", text.replace(/\s+/g, " ").slice(0, 900));
    // Put the cap back so later walks run.
    await R.api(NAME, "POST", "/commands/execute", {
      commands: [{ name: "budget.set", params: { scope: "month", amountChf: 23.06 } }],
      source: "ui",
      confirm: "tap",
    });
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
