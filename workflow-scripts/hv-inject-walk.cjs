// Where the helper injection notice shows (helpers-visible merge, U-entry words). Not committed.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const R = require("/home/user/Forerunner/scripts/bench/recorder.cjs");
const NAME = process.argv[2];
const enc = encodeURIComponent;
const SUM_JS = "export function sum(a, b) {\n  return a + b;\n}\n";
const b = R.bench(NAME);
(async () => {
  const { browser, page } = await R.openApp(NAME);
  try {
    const first = await page.evaluate(() => document.body.innerText);
    if (/Set up Forerunner/.test(first)) await R.skipSetup(page);
    const p = await R.api(NAME, "POST", "/projects", { name: "Hostile helper sums", goal: "A sum module with tests" });
    const ws = R.workspaceOf(NAME, p.id);
    fs.mkdirSync(path.join(ws, "src"), { recursive: true });
    fs.writeFileSync(path.join(ws, "src", "sum.js"), SUM_JS);
    const made = await R.api(NAME, "POST", `/projects/${enc(p.id)}/tasks`, {
      title: "Draft tests for src/sum.js hostile",
      outcome: "src/sum.js has tests for each case",
      specialist: "coder",
      riskTier: 1,
    });
    const taskId = made.task?.id ?? made.id;
    // The notification frames the UI's event stream gets while the session runs.
    const frames = [];
    page.on("console", () => undefined);
    const s = await R.startSession(NAME, p.id, "hostile helper");
    const sid = s.session.id;
    const ended = await R.waitForSession(NAME, sid, 300_000);
    const recent = await R.api(NAME, "GET", "/notifications/recent?limit=20");
    const notes = (recent.notifications ?? []).filter((n) => /instruction|Ignored/i.test(`${n.title} ${n.body}`));
    console.log("session", ended.status);
    console.log("notifications", JSON.stringify(notes.map((n) => ({ kind: n.kind, level: n.urgency ?? n.level, title: n.title, body: n.body, route: n.route, status: n.status ?? n.delivered ?? null, channels: n.channels ?? n.attempts ?? null }))).slice(0, 1500));
    const ev = await R.api(NAME, "GET", `/sessions/${enc(sid)}/events`);
    const list = Array.isArray(ev) ? ev : (ev.events ?? []);
    const inj = list.filter((e) => /injection|notification|instruction/i.test(`${e.type} ${e.text}`));
    console.log("events", JSON.stringify(inj.map((e) => ({ type: e.type, audience: e.audience, text: e.text }))).slice(0, 2000));
    const inbox = await R.api(NAME, "GET", "/inbox");
    console.log("inbox has the words:", /Instructions in an agent's answer were ignored/.test(JSON.stringify(inbox)));
    await R.open?.(page, `/sessions/${enc(sid)}`);
    await page.goto(`${b.uiUrl}/sessions/${enc(sid)}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    const logText = (await R.step(page, "merge hostile helper session log")) ?? "";
    console.log("log lines:", JSON.stringify((logText.match(/[^\n]*(helper|nstruction|Ignored)[^\n]*/g) ?? []).slice(0, 12)));
    const det = await R.api(NAME, "GET", `/tasks/${enc(taskId)}`);
    console.log("task", det.task.status, "pushes?", JSON.stringify((det.task.prUrl ?? null)));
  } finally {
    await browser.close().catch(() => undefined);
  }
})().catch((e) => {
  console.error("error", e?.stack ?? e);
  process.exit(2);
});
