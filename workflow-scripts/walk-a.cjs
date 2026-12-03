// Review walk A (w8i-redo-tests, W8i-tc-refreshcase): Redo pressed on the Tasks row in the UI,
// then a start through the project chat (typed, then Yes clicked), with no Start dialog opened
// after the Redo. Reads the session page's log line and the promise.
"use strict";
const R = require("/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-19/scripts/bench/recorder.cjs");
const NAME = "review-w8i-redo-tests";
const enc = encodeURIComponent;
const out = (s) => console.log(`[walk-a] ${s}`);

(async () => {
  const { browser, page } = await R.openApp(NAME);
  const b = R.bench(NAME);
  const open = async (route) => {
    await page.goto(`${b.uiUrl}${route}`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await page.waitForTimeout(1200);
  };
  try {
    const first = await page.evaluate(() => document.body.innerText);
    if (/Set up Forerunner/.test(first)) await R.skipSetup(page);
    const project = await R.api(NAME, "POST", "/projects", { name: "Trips", goal: "Trip notes in files" });
    const made = await R.api(NAME, "POST", `/projects/${enc(project.id)}/tasks`, {
      title: "Write trips/a.txt with one line",
      outcome: "trips/a.txt holds one line",
      specialist: "coder",
    });
    const taskId = made.task?.id ?? made.id;
    const cold = (await R.api(NAME, "GET", `/projects/${enc(project.id)}/start-check`)).runnable?.find(
      (t) => t.taskId === taskId,
    )?.estimate;
    out(`cold ${JSON.stringify(cold)}`);
    const s1 = await R.startSession(NAME, project.id, "first run");
    await R.waitForSession(NAME, s1.session?.id, 180_000);
    await open(`/projects/${enc(project.id)}/tasks`);
    await R.step(page, "A1 trips task done after first session");
    // The person presses Redo on the row.
    const redo = page.getByTestId("action-redo").first();
    if (!(await redo.isVisible().catch(() => false))) {
      // Row actions may sit behind the row: open it first.
      await page.getByText("Write trips/a.txt with one line").first().click();
      await page.waitForTimeout(600);
    }
    await R.step(page, "A2 before pressing Redo");
    await page.getByTestId("action-redo").first().click();
    await page.waitForTimeout(800);
    const afterRedoClick = await R.step(page, "A3 after pressing Redo");
    // A dialog may ask what is wrong: say it and confirm.
    const dialog = page.getByRole("dialog");
    if (await dialog.isVisible().catch(() => false)) {
      const box = dialog.locator("textarea, input[type=text]").first();
      if (await box.isVisible().catch(() => false)) await box.fill("Say the trip's month too.");
      const buttons = await dialog.getByRole("button").allInnerTexts();
      out(`dialog buttons: ${JSON.stringify(buttons)}`);
      const go = dialog.getByRole("button", { name: /^Redo/ }).last();
      await go.click();
      await page.waitForTimeout(1000);
    }
    await R.step(page, "A4 task ready again after Redo");
    const row = (await R.api(NAME, "GET", `/projects/${enc(project.id)}/tasks`)).find((t) => t.id === taskId);
    out(`row after Redo: ${row?.status}`);
    // Straight to the project's chat: "start a session", then Yes.
    await open(`/projects/${enc(project.id)}/chat`);
    let text = await R.step(page, "A5 project chat");
    const input = page.getByTestId("chat-input");
    await input.fill("start a session");
    await page.getByTestId("chat-send").click();
    await page.getByTestId("confirm-yes").waitFor({ timeout: 60_000 });
    text = await R.step(page, "A6 chat reads back the start");
    await page.getByTestId("confirm-yes").click();
    await page.waitForTimeout(2000);
    await R.step(page, "A7 after Yes");
    const sessions = await R.api(NAME, "GET", `/projects/${enc(project.id)}/sessions`);
    const rows = sessions.sessions ?? sessions.rows ?? sessions;
    const second = (Array.isArray(rows) ? rows : []).map((s) => s.id).find((id) => id !== s1.session?.id);
    out(`second session ${second ? "found" : "not found"}`);
    if (second) {
      await R.waitForSession(NAME, second, 180_000);
      const events = await R.api(NAME, "GET", `/sessions/${enc(second)}/events`);
      const list = Array.isArray(events) ? events : (events.events ?? []);
      out(`promised: ${JSON.stringify(list.filter((e) => e.type === "session.promised").map((e) => e.text))}`);
      await open(`/sessions/${enc(second)}`);
      text = await R.step(page, "A8 second session page");
      const line = /The coder started "Write trips\/a\.txt with one line" \(about CHF [0-9.]+\)\./.exec(text ?? "");
      out(`session page line: ${line?.[0] ?? "not found"}`);
    }
  } catch (e) {
    out(`error: ${e?.stack ?? e}`);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
