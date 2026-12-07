// Reviewer walk for live-early on bench "review-live-early": setup Done step after budget.set,
// a session with a critic retry and a run that could not do the work (session page, Details off
// and on), and the chat read-backs in the Talk panel.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_9bd40464-0ea-2/scripts/bench/recorder.cjs");
const N = "review-live-early";
const out = [];
const say = (k, v) => {
  const line = `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`;
  out.push(line);
  console.log(line);
};

(async () => {
  // 1. The monthly cap lowered to CHF 23.06 (a lowering needs no paired computer).
  const sent = await R.api(N, "POST", "/commands/execute", {
    commands: [{ name: "budget.set", params: { scope: "month", amountChf: 23.06 } }],
    source: "ui",
    confirm: "tap",
  });
  say("budget.set", sent.status);
  const me = await R.api(N, "GET", "/me");
  say("GET /me monthlyCap", me.monthlyCap);

  const { browser, page } = await R.openApp(N, { freshProfile: true });
  try {
    // 2. The setup assistant, walked to Done as a person who skips both keys.
    await page.goto(page.url().replace(/#.*$/, "") + "#/setup").catch(() => undefined);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    let text = await R.step(page, "setup-first");
    const nameBox = page.getByLabel("Your name", { exact: true });
    if (await nameBox.count()) await nameBox.first().fill("Jo");
    const agentBox = page.getByLabel("Your agent's name", { exact: true });
    if (await agentBox.count()) await agentBox.first().fill("Alice");
    await page.waitForTimeout(300);
    for (let i = 0; i < 6 && !/Start using Forerunner/.test(text); i++) {
      const btns = ["Skip for now", "Skip", "Next", "Continue", "Set up later"];
      let clicked = false;
      for (const name of btns) {
        const b = page.getByRole("button", { name, exact: true });
        if ((await b.count()) && (await b.first().isEnabled())) {
          if (name === "Set up later") break;
          await b.first().click();
          clicked = true;
          break;
        }
      }
      await page.waitForTimeout(600);
      text = await page.evaluate(() => document.body.innerText);
      if (!clicked) break;
    }
    text = await R.step(page, "setup-done-step");
    say("setup Done spending", (text.match(/Spending is capped[^\n]*/) || ["(not found)"])[0]);
    const later = page.getByRole("button", { name: "Set up later", exact: true });
    if (await later.count()) await later.first().click();
    await page.waitForTimeout(500);

    // 3. A project whose session has a critic retry and a run that could not do the work.
    const p = await R.createPlannedProject(N, {
      project: "Quotes",
      goal: "A random quote page",
      brief: "A random quote page that shows a new quote on each visit.",
    });
    say("tasks", p.tasks.map((t) => t.title));
    const start = await R.startSession(N, p.projectId, "review walk");
    say("start", { status: start.status, sessionId: start.sessionId ?? start.session?.id });
    const sid = start.sessionId ?? start.session?.id;
    const ended = await R.waitForSession(N, sid, 300_000);
    say("session ended", { status: ended.status, spent: ended.spent ?? ended.cost ?? null });
    const events = await R.api(N, "GET", `/sessions/${encodeURIComponent(sid)}/events?limit=500`);
    const list = Array.isArray(events) ? events : events.events ?? events.items ?? [];
    let person = 0;
    let details = 0;
    for (const e of list) {
      const own = e.cost?.usdMicro ?? 0;
      const line = e.lineCost?.usdMicro ?? own;
      details += own;
      if (e.audience !== "detail") person += line;
      if (own > 0 || line > 0)
        say(`  line [${e.audience}] ${e.type}`, `${own}/${line} µUSD ${e.cost?.chfMicro}: ${e.text}`);
    }
    say("sum person lines (µUSD)", person);
    say("sum details lines (µUSD)", details);
    const sess = await R.api(N, "GET", `/sessions/${encodeURIComponent(sid)}`);
    say("session view spent", sess.spent ?? sess.costUsdMicro ?? sess.cost ?? Object.keys(sess));

    // The session page, Details off and on.
    await page.goto(page.url().replace(/#.*$/, "") + `#/sessions/${encodeURIComponent(sid)}`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.waitForTimeout(1500);
    text = await R.step(page, "session-page-details-off");
    const toggle = page.getByRole("checkbox", { name: /Details/i });
    if (await toggle.count()) await toggle.first().check();
    else {
      const b = page.getByRole("button", { name: /Details/i });
      if (await b.count()) await b.first().click();
    }
    await page.waitForTimeout(1000);
    text = await R.step(page, "session-page-details-on");

    // 4. The chat read-backs in the Talk panel on the project.
    await R.api(N, "POST", `/projects/${encodeURIComponent(p.projectId)}/tasks`, {
      title: "Write the deploy notes",
      outcome: "The deploy notes are written",
    });
    await page.goto(page.url().replace(/#.*$/, "") + `#/projects/${encodeURIComponent(p.projectId)}`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await page.keyboard.press("Control+k");
    await page.waitForTimeout(800);
    const box = page.getByRole("textbox").last();
    for (const line of ["let's not do the deploy notes for now", "no", "ok, get the agents working on this", "no"]) {
      await box.fill(line);
      await box.press("Enter");
      await page.waitForTimeout(2500);
    }
    text = await R.step(page, "talk-read-backs");
  } finally {
    await browser.close();
  }
  console.log("PROBLEMS", JSON.stringify(R.problems(N)).slice(0, 2000));
})().catch((e) => {
  console.error("WALK FAILED", e);
  process.exit(1);
});
