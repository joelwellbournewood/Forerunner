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
  const sid = "01a24e54-cfcf-73b1-ace7-c6d4e98a9396";
  const p = { projectId: "01a24e54-cb77-71b7-9a02-8e6d7b93bf20" };
  const { browser, page } = await R.openApp(N, {});
  await R.skipSetup(page);
  try {
    let text = "";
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
    await page.goto("http://127.0.0.1:3350" + `/sessions/${encodeURIComponent(sid)}`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await R.skipSetup(page);
    await page.waitForTimeout(800);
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
    await page.goto("http://127.0.0.1:3350" + `/projects/${encodeURIComponent(p.projectId)}`);
    await page.waitForLoadState("networkidle").catch(() => undefined);
    await R.skipSetup(page);
    await page.waitForTimeout(800);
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
