// w8j-start-truth bench walk (before on 84b8305a, after on the branch):
//   node st-walk.cjs <bench> <label>
// 1. The Overview opens: GET reads of /summary, /pull-requests and /github in the first 6 s.
// 2. A task done with GitHub up (its pull request opened), then GitHub cut and a task done (its
//    pull request kept here): the header's count beside what the Overview lists to merge.
// 3. A third task ready, GitHub still cut: the Start dialog as it opens (budget field, hint) and
//    once the start check answered (the plan sentence names what the Start opens).
// 4. CHF 8 typed, GitHub back, Start: the request body (CHF or USD) and the session's cap.
// 5. A fourth task, Start twice: the second waits for the first, which does the last task; the
//    Overview's Last result beside the header's Done line.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const REPO = "/home/user/Forerunner/.claude/worktrees/wf_203c4758-f16-8";
const R = require(`${REPO}/scripts/bench/recorder.cjs`);
const [name, label] = process.argv.slice(2);
const OUT = `/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/fx-st-walk-${label}.json`;
const result = { label, steps: [] };
const save = () => fs.writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
const log = (what, data) => {
  result.steps.push({ at: new Date().toISOString(), what, ...(data ? { data } : {}) });
  save();
  console.log(what, data ? JSON.stringify(data).slice(0, 800) : "");
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cut = (state) =>
  execFileSync("node", [`${REPO}/scripts/bench/cut.mjs`, name, "github", state], {
    cwd: REPO,
    encoding: "utf8",
  }).trim();

async function addTask(projectId, title) {
  const t = await R.api(name, "POST", `/projects/${projectId}/tasks`, {
    title,
    outcome: `${title.replace(/^Write /, "")} exists`,
    criteria: [`${title.replace(/^Write /, "")} exists`],
    riskTier: 0,
    status: "ready",
  });
  return t.task ?? t;
}

async function runToEnd(projectId, why) {
  const s = await R.startSession(name, projectId, why);
  log(`Start (${why})`, { result: s.result, session: s.session?.id ?? null });
  if (s.session?.id) await R.waitForSession(name, s.session.id, 300_000);
  await R.until(
    async () => {
      const sessions = await R.api(name, "GET", `/sessions?projectId=${projectId}`);
      const list = sessions.sessions ?? sessions;
      return list.every((x) => !!x.endedAt) ? list : null;
    },
    300_000,
    1000,
    "every session of the project to end",
  );
  return s;
}


const checks = [];
function watchChecks(page, projectId) {
  page.on("response", async (res) => {
    const u = new URL(res.url());
    if (u.pathname !== `/projects/${projectId}/start-check`) return;
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    checks.push({
      query: Object.fromEntries(u.searchParams),
      sessionBudget: body?.sessionBudget ?? null,
      workBudget: body?.workBudget ?? null,
      runnable: (body?.runnable ?? []).map((t) => t.title),
      oversized: body?.oversized?.title ?? null,
    });
  });
}

async function overviewSays(page, projectId, what) {
  await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-testid="project-header"]', { timeout: 20_000 });
  await sleep(2500);
  const text = await R.step(page, `${label} ${what}`, { waitMs: 500 });
  const header = await page.locator('[data-testid="project-header"]').innerText();
  const files = page.locator('[data-testid="your-files"]');
  const waiting = (await files.count())
    ? await files.locator('[data-testid="pr-waiting"]').count()
    : null;
  const last = page.locator('[data-testid="last-result"]');
  const lastResult = (await last.count()) ? await last.innerText() : null;
  const summary = await R.api(name, "GET", `/projects/${projectId}/summary`);
  return {
    header: header.replace(/\s+/g, " ").trim(),
    overviewWaitingRows: waiting,
    lastResult,
    lastSummary: summary.lastSession?.summary ?? null,
    textChars: text.length,
  };
}

(async () => {
  const created = await R.api(name, "POST", "/projects", {
    name: "Start truth",
    goal: "A small site with an about, a contact and an FAQ page",
    repos: ["ada/shared"],
    switch: true,
  });
  const projectId = created.id ?? created.project?.id;
  log("project", { projectId });
  await addTask(projectId, "Write the about page");

  const { context, page } = await R.openApp(name, { path: "/", freshProfile: true });
  log("setup skipped", { skipped: await R.skipSetup(page) });
  watchChecks(page, projectId);

  // 2. One pull request opened, one kept here while GitHub is cut.
  await runToEnd(projectId, "bench walk: the about page");
  log("2a. after the first task", await overviewSays(page, projectId, "first task done"));

  // 1. The Overview opens (nothing runs): count its reads, three times.
  const opens = [];
  for (let i = 0; i < 3; i++) {
    await page.goto(`${R.bench(name).uiUrl}/inbox`, { waitUntil: "domcontentloaded" });
    await sleep(3000);
    const reads = {};
    const counting = (req) => {
      if (req.method() !== "GET") return;
      const p = new URL(req.url()).pathname;
      for (const end of ["summary", "pull-requests", "github"])
        if (p === `/projects/${projectId}/${end}`) reads[end] = (reads[end] ?? 0) + 1;
    };
    page.on("request", counting);
    await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`, {
      waitUntil: "domcontentloaded",
    });
    await sleep(6000);
    page.off("request", counting);
    opens.push(reads);
  }
  await R.step(page, `${label} overview opened`);
  log("1. the Overview's reads as it opens (first 6 s, three opens)", opens);
  log("cut GitHub", { out: cut("off") });
  await addTask(projectId, "Write the contact page");
  await runToEnd(projectId, "bench walk: the contact page");
  log("2b. header and Overview with one kept", await overviewSays(page, projectId, "kept one"));

  // 3. The Start dialog with a third task ready, GitHub still cut.
  await addTask(projectId, "Write the FAQ page");
  await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-testid="start-session"]', { timeout: 20_000 });
  await sleep(1500);
  await page.locator('[data-testid="start-session"]').click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ timeout: 10_000 });
  const budget = dialog.locator('input[name="budget"]');
  const opened = {
    field: await budget.inputValue(),
    text: (await dialog.innerText()).replace(/\s+/g, " "),
  };
  await R.step(page, `${label} dialog as it opens`, { settleMs: 1 });
  log("3a. the Start dialog as it opens", opened);
  await dialog
    .locator('[data-testid="start-session-plan"]')
    .waitFor({ timeout: 20_000 })
    .catch(() => undefined);
  await sleep(1000);
  const answered = {
    field: await budget.inputValue(),
    plan: (await dialog.locator('[data-testid="start-session-plan"]').count())
      ? await dialog.locator('[data-testid="start-session-plan"]').innerText()
      : null,
    text: (await dialog.innerText()).replace(/\s+/g, " "),
  };
  await R.step(page, `${label} dialog answered`);
  log("3b. the Start dialog once the start check answered", answered);

  // 4. CHF 8 typed; GitHub back; Start.
  await budget.fill("8");
  await sleep(800);
  log("4a. after typing 8", { text: (await dialog.innerText()).replace(/\s+/g, " ") });
  await R.until(() => checks.find((c) => c.query.budgetChfMicro), 15_000, 200, "the check with CHF 8");
  log("4a'. the start checks the dialog asked (query and answer)", checks.slice());
  await R.step(page, `${label} dialog CHF 8 typed`);
  log("GitHub back", { out: cut("on") });
  let body = null;
  const onReq = (req) => {
    if (req.method() === "POST" && new URL(req.url()).pathname === "/sessions")
      body = req.postDataJSON();
  };
  page.on("request", onReq);
  await dialog.locator('[data-testid="confirm-start-session"]').click();
  await R.until(() => body, 15_000, 200, "POST /sessions");
  page.off("request", onReq);
  log("4b. the Start's request body", {
    budgetChfMicro: body.budgetChfMicro ?? null,
    budgetUsdMicro: body.budgetUsdMicro ?? null,
  });
  await sleep(1500);
  const sessions = await R.api(name, "GET", `/sessions?projectId=${projectId}`);
  const newest = (sessions.sessions ?? sessions)[0];
  if (newest) {
    const ended = await R.waitForSession(name, newest.id, 300_000);
    log("4c. the session's cap", { budgetCap: ended.budgetCap, summary: ended.summary });
    await page.goto(`${R.bench(name).uiUrl}/sessions/${newest.id}`, { waitUntil: "domcontentloaded" });
    await sleep(2500);
    await R.step(page, `${label} session page CHF 8`);
  }
  log("4d. Overview after the third Start", await overviewSays(page, projectId, "third task done"));

  // 5. A fourth task; Start twice: the second waits for the first, which does the last task.
  await addTask(projectId, "Write the terms page");
  const first = await R.startSession(name, projectId, "bench walk: the terms page");
  const second = await R.startSession(name, projectId, "bench walk: pressed again");
  log("5a. two Starts", {
    first: { result: first.result, session: first.session?.id ?? null },
    second: { result: second.result, ahead: second.ahead ?? null },
  });
  await R.until(
    async () => {
      const list = await R.api(name, "GET", `/sessions?projectId=${projectId}`);
      const all = list.sessions ?? list;
      const n = second.result === "queued" ? 5 : 4;
      return all.length >= n && all.every((x) => !!x.endedAt) ? all : null;
    },
    300_000,
    1000,
    "both sessions to end",
  );
  log("5b. Overview after the Start that waited", await overviewSays(page, projectId, "all done"));
  // 6. The daemon starts again on a day at 0.70: the dialog asks with CHF 8 typed.
  execFileSync("node", [`${REPO}/scripts/bench/restart-daemon.mjs`, "--name", name, "--env", "FORERUNNER_CHF_PER_USD=0.70"], { cwd: REPO, encoding: "utf8" });
  await sleep(3000);
  await addTask(projectId, "Write the links page");
  checks.length = 0;
  await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-testid="start-session"]', { timeout: 30_000 });
  await sleep(1500);
  await page.locator('[data-testid="start-session"]').click();
  const d2 = page.getByRole("dialog");
  await d2.waitFor({ timeout: 10_000 });
  await d2.locator('[data-testid="start-session-plan"]').waitFor({ timeout: 20_000 }).catch(() => undefined);
  const b2 = d2.locator('input[name="budget"]');
  await R.until(async () => ((await b2.inputValue()) ? true : null), 15_000, 200, "the default filled in");
  await b2.fill("8");
  await R.until(() => checks.find((c) => c.query.budgetChfMicro), 15_000, 200, "the check with CHF 8 at 0.70");
  await sleep(800);
  await R.step(page, `${label} dialog CHF 8 typed at 0.70`);
  log("6. at 0.70: the start checks the dialog asked (query and answer)", {
    checks: checks.slice(),
    plan: (await d2.locator('[data-testid="start-session-plan"]').count()) ? await d2.locator('[data-testid="start-session-plan"]').innerText() : null,
    hint: (await d2.innerText()).replace(/\s+/g, " ").slice(0, 600),
  });
  await page.keyboard.press("Escape");
  log("model calls", R.formatCallSummary(R.callSummary(R.modelCalls(name))));
  log("problems", R.problems(name).slice(-20));
  await context.close();
})().catch((e) => {
  log("walk failed", { error: String(e?.stack ?? e).slice(0, 2000) });
  process.exit(1);
});
