// Review walk part 2 for w8j-start-truth: a second Start while one runs (from the command
// palette, CHF 8 typed) finds every task done; then a daemon restart at another rate.
//   node rv-st-walk2.cjs <bench> <projectId> <sessionIdChf8> <phase: queue|after-restart>
"use strict";
const fs = require("node:fs");

const REPO = "/home/user/Forerunner/.claude/worktrees/wf_203c4758-f16-7";
const R = require(`${REPO}/scripts/bench/recorder.cjs`);
const [name, projectId, chfSession, phase] = process.argv.slice(2);
const OUT = `/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/rv-st-walk2-${phase}.json`;
const result = { steps: [] };
const save = () => fs.writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
const log = (what, data) => {
  result.steps.push({ at: new Date().toISOString(), what, ...(data ? { data } : {}) });
  save();
  console.log(what, data ? JSON.stringify(data).slice(0, 1500) : "");
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

async function openProject(page) {
  await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-testid="project-header"]', { timeout: 20_000 });
  await sleep(2500);
}
async function dialogState(dialog) {
  const plan = dialog.locator('[data-testid="start-session-plan"]');
  return {
    field: await dialog.getByLabel(/Session budget/).inputValue(),
    plan: (await plan.count()) ? flat(await plan.innerText()) : null,
    text: flat(await dialog.innerText()),
  };
}

(async () => {
  const { context, page } = await R.openApp(name, { path: "/" });
  await R.skipSetup(page);
  if (phase === "queue") {
    await R.api(name, "POST", `/projects/${projectId}/tasks`, {
      title: "Write the members page",
      outcome: "members page exists",
      criteria: ["members page exists"],
      riskTier: 0,
      status: "ready",
    });
    await openProject(page);
    await page.locator('[data-testid="start-session"]').click();
    let dialog = page.locator('[data-testid="start-session-dialog"]');
    await dialog.waitFor({ timeout: 10_000 });
    await sleep(1200);
    await dialog.locator('[data-testid="confirm-start-session"]').click();
    await sleep(600);
    await page.keyboard.press("Escape").catch(() => undefined);
    await sleep(300);
    // The second Start: the command palette's "Start session: Club site".
    await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-testid="project-header"]', { timeout: 20_000 });
    await sleep(400);
    await page.locator("body").click({ position: { x: 5, y: 5 } }).catch(() => undefined);
    await page.keyboard.press("Control+k");
    await sleep(800);
    const pal = await R.step(page, "G0 palette while one runs", { settleMs: 1 });
    log("palette text", { lines: pal.split("\n").filter((l) => /Start|ACTIONS|Open/i.test(l)).slice(0, 12) });
    const entry = page.getByText(/^Start session: Club site/).first();
    log("palette entry", { found: await entry.count() });
    await entry.click();
    dialog = page.locator('[data-testid="start-session-dialog"]');
    await dialog.waitFor({ timeout: 10_000 });
    await sleep(1000);
    await dialog.getByLabel(/Session budget/).fill("8");
    await sleep(800);
    log("second dialog while one runs", await dialogState(dialog));
    await R.step(page, "G1 second start dialog while one runs", { settleMs: 1 });
    let body = null;
    const on = (req) => {
      if (req.method() === "POST" && new URL(req.url()).pathname === "/sessions")
        body = req.postDataJSON();
    };
    page.on("request", on);
    await dialog.locator('[data-testid="confirm-start-session"]').click();
    await R.until(() => body, 15_000, 200, "POST /sessions");
    page.off("request", on);
    await sleep(800);
    log("second start", { body, notice: flat(await dialog.innerText()) });
    await R.step(page, "G2 second start notice", { settleMs: 1 });
    await page.keyboard.press("Escape").catch(() => undefined);
    const list = await R.until(
      async () => {
        const s = await R.api(name, "GET", `/sessions?projectId=${projectId}`);
        const all = s.sessions ?? s;
        return all.length >= 9 && all.every((x) => !!x.endedAt) ? all : null;
      },
      300_000,
      1000,
      "both sessions to end",
    );
    log("sessions", {
      sessions: list.slice(0, 3).map((x) => ({
        id: x.id,
        status: x.status,
        budgetCap: x.budgetCap,
        summary: x.summary,
      })),
    });
    await openProject(page);
    const text = await R.step(page, "G3 overview after the start that waited", { waitMs: 500 });
    const last = page.locator('[data-testid="last-result"]');
    log("overview", {
      header: flat(await page.locator('[data-testid="project-header"]').innerText()),
      lastResult: (await last.count()) ? flat(await last.innerText()) : null,
      chars: text.length,
    });
    const newest = list[0];
    await page.goto(`${R.bench(name).uiUrl}/sessions/${newest.id}`, { waitUntil: "domcontentloaded" });
    await sleep(2500);
    const sp = await R.step(page, "G4 session page of the start that waited");
    log("waited session page", { lines: sp.split("\n").filter((l) => l.trim()).slice(0, 30) });
  } else {
    await page.goto(`${R.bench(name).uiUrl}/sessions/${chfSession}`, { waitUntil: "domcontentloaded" });
    await sleep(3000);
    const sp = await R.step(page, "H1 session page chf 8 after restart at 0.70");
    log("session page after restart", { lines: sp.split("\n").filter((l) => /CHF/.test(l)).slice(0, 12) });
    log("session route after restart", { budgetCap: (await R.api(name, "GET", `/sessions/${chfSession}`)).budgetCap });
    await openProject(page);
    await R.api(name, "POST", `/projects/${projectId}/tasks`, {
      title: "Write the jobs page",
      outcome: "jobs page exists",
      criteria: ["jobs page exists"],
      riskTier: 0,
      status: "ready",
    });
    await openProject(page);
    await page.locator('[data-testid="start-session"]').click();
    const dialog = page.locator('[data-testid="start-session-dialog"]');
    await dialog.waitFor({ timeout: 10_000 });
    await sleep(2000);
    log("dialog at 0.70", await dialogState(dialog));
    await R.step(page, "H2 dialog at 0.70");
    await page.keyboard.press("Escape").catch(() => undefined);
    const check = await R.api(
      name,
      "GET",
      `/projects/${projectId}/start-check?budgetChfMicro=8000000`,
    );
    const plain = await R.api(name, "GET", `/projects/${projectId}/start-check`);
    log("start-check with budgetChfMicro=8000000 vs none (real daemon, 0.70)", {
      withChf: { sessionBudget: check.sessionBudget, runnable: (check.runnable ?? []).map((t) => t.title) },
      none: { sessionBudget: plain.sessionBudget },
    });
  }
  log("problems", R.problems(name).slice(-20));
  await context.close();
})().catch((e) => {
  log("walk failed", { error: String(e?.stack ?? e).slice(0, 2000) });
  process.exit(1);
});
