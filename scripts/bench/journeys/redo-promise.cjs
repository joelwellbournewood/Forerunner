// Redo-then-start journey (w8i-redo-tests, W8i-tc-refreshcase): a task runs and is done, Redo
// is pressed, and the next start comes straight through POST /sessions with no Start dialog read
// first. The session's log line "It promised 1 task, about CHF x." should name the figure of a
// task with no sample (the Redo takes the run's own sample out), the same as the Start dialog
// read before anything ran.
//   node scripts/bench/start.mjs --name rp --daemon-port 47950 --ui-port 1550 --fresh --provider bench
//   node scripts/bench/journeys/redo-promise.cjs rp <label>
//   node scripts/bench/stop.mjs --name rp --clean
// Steps are <bench>/steps/NN-<label>-*.png and .txt; the result is
// <bench>/steps/<label>-redo-promise.json. The exit code is 0 when the bench itself worked; the
// checks say what the product did.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const R = require("../recorder.cjs");

const NAME = process.argv[2] || "rp";
const LABEL = process.argv[3] || "run";
const b = R.bench(NAME);
const result = { label: LABEL, checks: [], notes: [] };
const out = (s) => console.log(`[redo-promise ${LABEL}] ${s}`);
const check = (name, ok, detail = "") => {
  result.checks.push({ name, ok: !!ok, detail });
  out(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};
const step = (page, s, o) => R.step(page, `${LABEL} ${s}`, o);
const enc = encodeURIComponent;
const open = async (page, route) => {
  await page.goto(`${b.uiUrl}${route}`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(1200);
};
const promised = async (sessionId) => {
  const events = await R.api(NAME, "GET", `/sessions/${enc(sessionId)}/events`);
  const list = Array.isArray(events) ? events : (events.events ?? []);
  return list
    .filter((e) => e.type === "session.promised")
    .map((e) => e.text ?? e.message ?? e.payload?.text ?? JSON.stringify(e));
};
const spec = {
  title: "Write notes/a.txt with one line",
  outcome: "notes/a.txt holds one line",
  specialist: "coder",
};

(async () => {
  const { browser, page } = await R.openApp(NAME);
  try {
    const first = await page.evaluate(() => document.body.innerText);
    if (/Set up Forerunner/.test(first)) await R.skipSetup(page);

    const project = await R.api(NAME, "POST", "/projects", {
      name: "Notes",
      goal: "Notes in files",
    });
    const made = await R.api(NAME, "POST", `/projects/${enc(project.id)}/tasks`, spec);
    const taskId = made.task?.id ?? made.id;
    result.projectId = project.id;
    const cold = (
      await R.api(NAME, "GET", `/projects/${enc(project.id)}/start-check`)
    ).runnable?.find((t) => t.taskId === taskId)?.estimate;
    result.cold = cold;
    out(`cold figure: ${JSON.stringify(cold)}`);
    await open(page, `/projects/${enc(project.id)}/tasks`);
    await step(page, "notes task before any run");

    const s1 = await R.startSession(NAME, project.id, "first run");
    const firstId = s1.session?.id;
    await R.waitForSession(NAME, firstId, 180_000);
    const firstPromise = await promised(firstId);
    result.firstPromise = firstPromise;
    await open(page, `/projects/${enc(project.id)}/tasks`);
    await step(page, "task done after the first session");

    const tasks = await R.api(NAME, "GET", `/projects/${enc(project.id)}/tasks`);
    const row = (Array.isArray(tasks) ? tasks : tasks.tasks).find((t) => t.id === taskId);
    check("the task is done after the first session", row?.status === "done", row?.status);
    await R.api(NAME, "POST", `/tasks/${enc(taskId)}/action`, {
      version: row.version,
      action: "redo",
    });
    await open(page, `/projects/${enc(project.id)}/tasks`);
    await step(page, "task ready again after Redo");

    // Straight after the Redo: no Start dialog, no start check, the start itself.
    const s2 = await R.startSession(NAME, project.id, "right after Redo");
    const secondId = s2.session?.id;
    await R.waitForSession(NAME, secondId, 180_000);
    const secondPromise = await promised(secondId);
    result.secondPromise = secondPromise;
    await open(page, `/sessions/${enc(secondId)}`);
    const text = await step(page, "second session log with its figure");
    const chf = cold ? `CHF ${(cold.chfMicro / 1e6).toFixed(2)}` : "?";
    check(
      "the start right after Redo promises the figure of a task with no sample",
      secondPromise.some((t) => t.includes(`It promised 1 task, about ${chf}.`)),
      `${secondPromise.join(" | ")} (cold ${chf})`,
    );
    // The session page says the promise per task, on the line its specialist starts it.
    const line = `The coder started "${spec.title}" (about ${chf}).`;
    check(
      "the session page says the same figure where the task starts",
      (text ?? "").includes(line),
      line,
    );
  } catch (e) {
    result.notes.push(`bench error: ${e?.stack ?? e}`);
    out(`bench error: ${e?.message ?? e}`);
    process.exitCode = 1;
  } finally {
    fs.writeFileSync(
      path.join(b.steps, `${LABEL}-redo-promise.json`),
      `${JSON.stringify(result, null, 2)}\n`,
    );
    await browser.close();
  }
})();
