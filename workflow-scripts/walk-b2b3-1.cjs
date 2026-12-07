// fixup-live-early walk, part 1: a project with a brief, the plan approved, one session that
// ends with "Style the page" failed (FORERUNNER_BENCH_FAIL), then B2: the session page with
// Details on, and the Details figures against the session's spend.
const path = require("node:path");
const fs = require("node:fs");
const R = require(path.resolve("scripts/bench/recorder.cjs"));
const NAME = "fixup-live-early";
const OUT = "/tmp/frbench/fixup-live-early/steps/walk-b2b3.json";

(async () => {
  const result = { startedAt: new Date().toISOString() };
  const { projectId, tasks } = await R.createPlannedProject(NAME, {
    project: "Shortcut page",
    goal: "A small web page",
    brief:
      "Build a small web page: an index.html skeleton, a stylesheet in styles.css and keyboard shortcuts in a script.",
  });
  result.projectId = projectId;
  result.tasksPlanned = tasks.map((t) => ({ id: t.id, title: t.title, status: t.status }));
  const started = await R.startSession(NAME, projectId, "fixup-live-early walk");
  const sessionId = started.session?.id ?? started.id ?? started.sessionId;
  result.start = { sessionId, keys: Object.keys(started) };
  const ended = await R.waitForSession(NAME, sessionId, 300_000);
  result.sessionEnded = { status: ended.status, endedAt: ended.endedAt ?? ended.ended_at };
  const after = await R.api(NAME, "GET", `/projects/${projectId}/tasks`);
  result.tasksAfter = after.map((t) => ({
    id: t.id,
    title: t.title,
    status: t.status,
    updated_at: t.updated_at ?? t.updatedAt,
  }));
  result.failedAt = new Date().toISOString();
  const session = await R.api(NAME, "GET", `/sessions/${sessionId}`);
  result.sessionKeys = Object.keys(session);
  result.sessionMoney = Object.fromEntries(
    Object.entries(session).filter(([k]) => /cost|spen|usd|chf/i.test(k)),
  );
  const events = await R.api(NAME, "GET", `/sessions/${sessionId}/events`);
  const list = Array.isArray(events) ? events : (events.events ?? []);
  result.eventCount = list.length;
  let detailSum = 0;
  let lineSum = 0;
  const costLines = [];
  for (const e of list) {
    const d = (e.detailCost ?? e.cost)?.chfMicro ?? 0;
    const l = (e.lineCost ?? e.cost)?.chfMicro ?? 0;
    detailSum += d;
    lineSum += l;
    if (d > 0 || l > 0 || (e.cost?.chfMicro ?? 0) > 0)
      costLines.push({
        kind: e.kind ?? e.type,
        text: String(e.text ?? e.summary ?? "").slice(0, 110),
        cost: e.cost?.chfMicro,
        detailCost: e.detailCost?.chfMicro,
        lineCost: e.lineCost?.chfMicro,
      });
  }
  result.detailSumChfMicro = detailSum;
  result.lineSumChfMicro = lineSum;
  result.costLines = costLines;

  const { browser, context, page } = await R.openApp(NAME);
  const close = async () => { await context.close().catch(() => undefined); if (browser) await browser.close().catch(() => undefined); };
  await page.goto(`${JSON.parse(fs.readFileSync("/tmp/frbench/fixup-live-early/bench.json", "utf8")).uiUrl}/projects/${projectId}/tasks`);
  await R.step(page, "B3 tasks after the session (Style the page failed)", { waitMs: 1500 });
  const ui = JSON.parse(fs.readFileSync("/tmp/frbench/fixup-live-early/bench.json", "utf8")).uiUrl;
  await page.goto(`${ui}/sessions/${sessionId}`);
  await R.step(page, "B2 session log, Details off", { waitMs: 1500 });
  await page.getByTestId("details-toggle").check();
  result.detailsText = await R.step(page, "B2 session log, Details on", { waitMs: 1500 });
  await close();
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2).slice(0, 6000));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
