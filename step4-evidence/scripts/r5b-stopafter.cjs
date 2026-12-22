// R5b-04: Start session on a project's Overview, then (mode "stop") close the Start dialog with
// Close and press Stop ▾ -> Stop after this task while the run bar shows the session preparing;
// (mode "alone") start and press nothing until the first task runs. Records the press time, the
// run bar's words, the session's end (status, summary), screenshots, and the Inbox's Needs you.
// Usage: FRBENCH_ROOT=... node r5b-stopafter.cjs <bench> <projectId> <label> <outDir> stop|alone
const fs = require("node:fs");
const path = require("node:path");
const R = require("/tmp/frbench/audit-fix/scripts/bench/recorder.cjs");
const [bench, projectId, label, outDir, mode] = process.argv.slice(2);
const enc = encodeURIComponent;
const out = { label, mode, steps: [] };
const note = (what, extra = {}) => {
  const s = { at: new Date().toISOString(), what, ...extra };
  out.steps.push(s);
  console.log(`${s.at} ${what} ${JSON.stringify(extra).slice(0, 400)}`);
};
const save = () => fs.writeFileSync(path.join(outDir, `${label}.json`), JSON.stringify(out, null, 1));
(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const { browser, page } = await R.openApp(bench, { path: `/projects/${enc(projectId)}/overview` });
  const shot = async (n) => page.screenshot({ path: path.join(outDir, `${label}-${n}.png`), fullPage: false });
  const barText = async () =>
    page.evaluate(() => [...document.querySelectorAll('[data-testid="run-indicator-bar"] [data-testid="run-entry"]')].map((e) => e.innerText.replace(/\s+/g, " ").trim()));
  try {
    await page.waitForSelector('[data-testid="start-session"]', { timeout: 30_000 });
    await page.waitForTimeout(1500);
    await shot("01-overview");
    await page.click('[data-testid="start-session"]');
    await page.waitForSelector('[data-testid="start-session-dialog"]', { timeout: 15_000 });
    await page.waitForTimeout(1500);
    note("start dialog", { text: (await page.locator('[data-testid="start-session-dialog"]').innerText()).replace(/\s+/g, " ").slice(0, 900) });
    await shot("02-dialog");
    const clickRetry = async (loc, ms) => {
      const t = Date.now();
      for (;;) {
        try {
          await loc.click({ timeout: 1500 });
          return true;
        } catch (e) {
          if (Date.now() - t > ms) return false;
        }
      }
    };
    const dlg = page.locator('[data-testid="start-session-dialog"]');
    await page.click('[data-testid="confirm-start-session"]');
    out.startAt = new Date().toISOString();
    if (mode === "stop") {
      // As fast as a quick person: Close the dialog, then Stop ▾ -> Stop after this task.
      await dlg.getByText("Close", { exact: true }).click({ timeout: 20_000 });
      out.closeAt = new Date().toISOString();
      out.barAtClose = await barText();
      const ok1 = await clickRetry(page.locator('[data-testid="run-indicator-bar"] [data-testid="run-stop"]').first(), 15_000);
      out.menuAt = new Date().toISOString();
      out.barAtMenu = await barText();
      const ok2 = ok1 && (await clickRetry(page.locator('[data-testid="run-stop-after"]').first(), 5_000));
      out.pressAt = ok2 ? new Date().toISOString() : null;
      note("pressed Stop after this task", { ok1, ok2, startAt: out.startAt, closeAt: out.closeAt, menuAt: out.menuAt, pressAt: out.pressAt, barAtClose: out.barAtClose, barAtMenu: out.barAtMenu });
      await page.waitForTimeout(1500);
      note("run bar after press", { bar: await barText(), error: await page.evaluate(() => [...document.querySelectorAll('[data-testid="kill-error"], [data-testid="run-error"]')].map((e) => e.innerText)) });
      await shot("06-after-press");
    } else {
      await page.waitForSelector('[data-testid="start-session-notice"]', { timeout: 30_000 }).catch(() => undefined);
      note("dialog after Start", { text: (await dlg.innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 600) });
      await shot("03-started");
      await dlg.getByText("Close", { exact: true }).click();
      note("pressed Close", { bar: await barText() });
    }
    // The session's id: the newest session of the project.
    const sl = await R.api(bench, "GET", "/sessions").catch(() => null);
    const sessions = (Array.isArray(sl) ? sl : (sl?.sessions ?? [])).filter((x) => x.projectId === projectId);
    sessions.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
    const sessionId = sessions[0]?.id ?? null;
    out.sessionId = sessionId;
    note("run bar", { bar: await barText(), sessionId });
    await shot("04-bar");
    // Follow the session to its end (stop) or until its first task has run (alone).
    const t0 = Date.now();
    let s = null;
    let firstRun = null;
    while (Date.now() - t0 < (mode === "stop" ? 360_000 : 900_000)) {
      if (sessionId) s = await R.api(bench, "GET", `/sessions/${enc(sessionId)}`).catch(() => null);
      const tasks = await R.api(bench, "GET", `/projects/${enc(projectId)}/tasks`).catch(() => null);
      const list = Array.isArray(tasks) ? tasks : (tasks?.tasks ?? []);
      const moving = list.filter((t) => !["ready", "waiting", "paused", "cancelled", "draft"].includes(t.status) && t.title !== "Add the hello line to the README");
      if (mode === "alone" && moving.length && !firstRun) {
        firstRun = { at: new Date().toISOString(), tasks: moving.map((t) => ({ title: t.title, status: t.status })) };
        note("first task moving", firstRun);
      }
      if (s && s.endedAt) break;
      await new Promise((r) => setTimeout(r, 3000));
    }
    out.session = s && { id: s.id, status: s.status, statusText: s.statusText, stopReason: s.stopReason, summary: s.summary, startedAt: s.startedAt, endedAt: s.endedAt };
    out.firstRun = firstRun;
    note("session", out.session ?? {});
    if (sessionId) {
      await page.goto(`${R.bench(bench).uiUrl}/sessions/${enc(sessionId)}`);
      await page.waitForTimeout(2500);
      out.sessionPage = (await page.evaluate(() => document.querySelector("main")?.innerText ?? "")).slice(0, 2500);
      await page.screenshot({ path: path.join(outDir, `${label}-07-session.png`), fullPage: true });
    }
    await page.goto(`${R.bench(bench).uiUrl}/inbox`);
    await page.waitForTimeout(2500);
    out.inbox = (await page.evaluate(() => document.querySelector("main")?.innerText ?? "")).slice(0, 2500);
    await page.screenshot({ path: path.join(outDir, `${label}-08-inbox.png`), fullPage: true });
    note("inbox", { needsYou: (out.inbox.match(/Needs you \((\d+)\)/) ?? [])[1] ?? null });
  } finally {
    save();
    await browser.close();
  }
})().catch((e) => { console.error(e); save(); process.exit(1); });
