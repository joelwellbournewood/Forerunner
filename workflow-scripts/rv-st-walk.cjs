// Review walk for w8j-start-truth (reviewer's own, through the UI where the person acts).
//   node rv-st-walk.cjs <bench>
"use strict";
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");

const REPO = "/home/user/Forerunner/.claude/worktrees/wf_203c4758-f16-7";
const R = require(`${REPO}/scripts/bench/recorder.cjs`);
const [name] = process.argv.slice(2);
const OUT = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/rv-st-walk.json";
const result = { steps: [] };
const save = () => fs.writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
const log = (what, data) => {
  result.steps.push({ at: new Date().toISOString(), what, ...(data ? { data } : {}) });
  save();
  console.log(what, data ? JSON.stringify(data).slice(0, 1200) : "");
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cut = (state) =>
  execFileSync("node", [`${REPO}/scripts/bench/cut.mjs`, name, "github", state], {
    cwd: REPO,
    encoding: "utf8",
  }).trim();
const flat = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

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

async function allEnded(projectId, n) {
  return R.until(
    async () => {
      const sessions = await R.api(name, "GET", `/sessions?projectId=${projectId}`);
      const list = sessions.sessions ?? sessions;
      return list.length >= n && list.every((x) => !!x.endedAt) ? list : null;
    },
    300_000,
    1000,
    `${n} sessions of the project to end`,
  );
}

async function openProject(page, projectId) {
  await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-testid="project-header"]', { timeout: 20_000 });
  await sleep(2500);
}

async function overview(page, projectId, label) {
  await openProject(page, projectId);
  const text = await R.step(page, label, { waitMs: 500 });
  const header = flat(await page.locator('[data-testid="project-header"]').innerText());
  const files = page.locator('[data-testid="your-files"]');
  const rows = (await files.count())
    ? await files.locator('[data-testid="pr-waiting"]').allInnerTexts()
    : null;
  const last = page.locator('[data-testid="last-result"]');
  return {
    header,
    waitingRows: rows ? rows.map(flat) : null,
    lastResult: (await last.count()) ? flat(await last.innerText()) : null,
    filesBlock: (await files.count()) ? flat(await files.first().innerText()).slice(0, 900) : null,
    chars: text.length,
  };
}

async function openDialog(page) {
  await page.locator('[data-testid="start-session"]').click();
  const dialog = page.locator('[data-testid="start-session-dialog"]');
  await dialog.waitFor({ timeout: 10_000 });
  return dialog;
}

async function dialogState(dialog) {
  const field = dialog.getByLabel(/Session budget/);
  const plan = dialog.locator('[data-testid="start-session-plan"]');
  return {
    field: await field.inputValue(),
    plan: (await plan.count()) ? flat(await plan.innerText()) : null,
    text: flat(await dialog.innerText()),
  };
}

function watchPost(page) {
  const seen = { body: null };
  const on = (req) => {
    if (req.method() === "POST" && new URL(req.url()).pathname === "/sessions")
      seen.body = req.postDataJSON();
  };
  page.on("request", on);
  return { seen, off: () => page.off("request", on) };
}

(async () => {
  const created = await R.api(name, "POST", "/projects", {
    name: "Club site",
    goal: "A small site with an about, a contact and an FAQ page",
    repos: ["ada/shared"],
    switch: true,
  });
  const projectId = created.id ?? created.project?.id;
  log("project", { projectId });
  await addTask(projectId, "Write the about page");

  const { context, page } = await R.openApp(name, { path: "/", freshProfile: true });
  log("setup skipped", { skipped: await R.skipSetup(page) });

  // A. First Start through the dialog, default budget, GitHub up.
  await openProject(page, projectId);
  let dialog = await openDialog(page);
  await sleep(1500);
  log("A1 dialog", await dialogState(dialog));
  await R.step(page, "A1 start dialog default");
  let post = watchPost(page);
  await dialog.locator('[data-testid="confirm-start-session"]').click();
  await R.until(() => post.seen.body, 15_000, 200, "POST /sessions");
  post.off();
  log("A2 POST body (default)", post.seen.body);
  await sleep(1000);
  await R.step(page, "A2 after start");
  await page.keyboard.press("Escape").catch(() => undefined);
  await allEnded(projectId, 1);
  log("A3 overview after first task", await overview(page, projectId, "A3 overview first task done"));

  // B. The Overview's reads as it opens from the Inbox (dev build: StrictMode).
  const opens = [];
  for (let i = 0; i < 2; i++) {
    await page.goto(`${R.bench(name).uiUrl}/inbox`, { waitUntil: "domcontentloaded" });
    await sleep(3000);
    const reads = {};
    const fin = {};
    const counting = (req) => {
      if (req.method() !== "GET") return;
      const p = new URL(req.url()).pathname;
      for (const end of ["summary", "pull-requests", "github"])
        if (p === `/projects/${projectId}/${end}`) reads[end] = (reads[end] ?? 0) + 1;
    };
    const done = (req) => {
      if (req.method() !== "GET") return;
      const p = new URL(req.url()).pathname;
      for (const end of ["summary", "pull-requests", "github"])
        if (p === `/projects/${projectId}/${end}`) fin[end] = (fin[end] ?? 0) + 1;
    };
    page.on("request", counting);
    page.on("requestfinished", done);
    // The person clicks the project in the navigation, as from the Inbox.
    const link = page.locator(`a[href="/projects/${projectId}"]`).first();
    if (await link.count()) await link.click();
    else await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
    await sleep(6000);
    page.off("request", counting);
    page.off("requestfinished", done);
    opens.push({ sent: reads, answered: fin });
  }
  log("B reads as the Overview opens (sent, answered)", opens);

  // C. GitHub cut: a second task, Start through the dialog: its pull request is kept here.
  log("cut GitHub", { out: cut("off") });
  await addTask(projectId, "Write the contact page");
  await openProject(page, projectId);
  dialog = await openDialog(page);
  await sleep(1500);
  log("C1 dialog (GitHub cut)", await dialogState(dialog));
  await R.step(page, "C1 start dialog github cut");
  await dialog.locator('[data-testid="confirm-start-session"]').click();
  await sleep(1500);
  await page.keyboard.press("Escape").catch(() => undefined);
  await allEnded(projectId, 2);
  log("C2 overview with one kept, GitHub cut", await overview(page, projectId, "C2 overview kept github cut"));
  log("GitHub back", { out: cut("on") });
  await sleep(2000);
  log("C3 overview with one kept, GitHub back", await overview(page, projectId, "C3 overview kept github back"));
  const prs = await R.api(name, "GET", `/projects/${projectId}/pull-requests`);
  log("C3 pull-requests route", {
    waiting: (prs.waiting ?? []).map((p) => ({ kind: p.kind, title: p.title })),
  });

  // D. GitHub hangs (its proxy stopped): a third task, the dialog as it opens.
  await addTask(projectId, "Write the FAQ page");
  await openProject(page, projectId);
  const proxyPid = R.bench(name).pids.githubProxy;
  process.kill(proxyPid, "SIGSTOP");
  log("GitHub hangs", { proxyPid });
  try {
    dialog = await openDialog(page);
    await sleep(700);
    const early = await dialogState(dialog);
    await R.step(page, "D1 dialog while github hangs", { settleMs: 1 });
    log("D1 dialog while GitHub hangs (0.7 s)", early);
    await sleep(2000);
    log("D1b dialog while GitHub hangs (2.7 s)", await dialogState(dialog));
    await dialog
      .locator('[data-testid="start-session-plan"]')
      .waitFor({ timeout: 20_000 })
      .catch(() => undefined);
    await sleep(800);
    log("D2 dialog once answered (GitHub still hangs)", await dialogState(dialog));
    await R.step(page, "D2 dialog answered github hangs");
  } finally {
    process.kill(proxyPid, "SIGCONT");
    log("GitHub answers again");
  }
  await page.keyboard.press("Escape").catch(() => undefined);
  await sleep(1500);

  // E. GitHub answers: the dialog names the kept pull request; CHF 8 typed; Start.
  await openProject(page, projectId);
  dialog = await openDialog(page);
  await dialog.locator('[data-testid="start-session-plan"]').waitFor({ timeout: 20_000 });
  await sleep(1200);
  log("E1 dialog with a ready task and a kept pull request", await dialogState(dialog));
  await R.step(page, "E1 dialog names kept pr");
  const field = dialog.getByLabel(/Session budget/);
  await field.fill("");
  await sleep(500);
  log("E2 field emptied", await dialogState(dialog));
  await field.fill("8");
  await sleep(1200);
  log("E3 CHF 8 typed", await dialogState(dialog));
  await R.step(page, "E3 dialog chf 8 typed");
  post = watchPost(page);
  await dialog.locator('[data-testid="confirm-start-session"]').click();
  await R.until(() => post.seen.body, 15_000, 200, "POST /sessions");
  post.off();
  log("E4 POST body (CHF 8 typed)", post.seen.body);
  await sleep(1500);
  const open = page.locator('[data-testid="start-session-open"]');
  let sessionId = null;
  if (await open.count()) {
    const href = await open.getAttribute("href");
    sessionId = href?.split("/").pop() ?? null;
  }
  await page.keyboard.press("Escape").catch(() => undefined);
  await allEnded(projectId, 3);
  if (!sessionId) {
    const list = await R.api(name, "GET", `/sessions?projectId=${projectId}`);
    sessionId = (list.sessions ?? list)[0]?.id ?? null;
  }
  const s = await R.api(name, "GET", `/sessions/${sessionId}`);
  log("E5 session cap (route)", { sessionId, budgetCap: s.budgetCap, summary: s.summary });
  await page.goto(`${R.bench(name).uiUrl}/sessions/${sessionId}`, { waitUntil: "domcontentloaded" });
  await sleep(2500);
  const sp = await R.step(page, "E5 session page chf 8");
  log("E5 session page CHF lines", {
    lines: sp.split("\n").filter((l) => /CHF/.test(l)).slice(0, 12),
  });
  log("E6 overview after the third Start", await overview(page, projectId, "E6 overview both prs opened"));

  // F. A fourth task; Start; a second Start while it runs (CHF 8 typed), then both end.
  await addTask(projectId, "Write the terms page");
  await openProject(page, projectId);
  dialog = await openDialog(page);
  await sleep(1200);
  await dialog.locator('[data-testid="confirm-start-session"]').click();
  await sleep(800);
  await page.keyboard.press("Escape").catch(() => undefined);
  // The header now offers Open running session; the person starts again from Home.
  await page.goto(`${R.bench(name).uiUrl}/`, { waitUntil: "domcontentloaded" });
  await sleep(1500);
  const homeText = await R.step(page, "F1 home while it runs", { settleMs: 1 });
  log("F1 home while it runs", { lines: homeText.split("\n").filter((l) => /Club site|Start|running|Working/.test(l)).slice(0, 10) });
  const homeStart = page.getByRole("button", { name: /^Start/ });
  log("F1 start buttons on Home", { count: await homeStart.count() });
  let queued = null;
  if (await homeStart.count()) {
    await homeStart.first().click();
    dialog = page.locator('[data-testid="start-session-dialog"]');
    await dialog.waitFor({ timeout: 10_000 });
    await sleep(1200);
    await dialog.getByLabel(/Session budget/).fill("8");
    await sleep(1000);
    log("F2 second dialog while one runs", await dialogState(dialog));
    await R.step(page, "F2 second dialog while one runs", { settleMs: 1 });
    post = watchPost(page);
    await dialog.locator('[data-testid="confirm-start-session"]').click();
    await R.until(() => post.seen.body, 15_000, 200, "POST /sessions");
    post.off();
    await sleep(1000);
    queued = flat(await dialog.innerText());
    log("F3 second start body and notice", { body: post.seen.body, notice: queued });
    await page.keyboard.press("Escape").catch(() => undefined);
  }
  const n = queued ? 5 : 4;
  await allEnded(projectId, n);
  log("F4 overview after the Start that waited", await overview(page, projectId, "F4 overview all done"));
  const list = await R.api(name, "GET", `/sessions?projectId=${projectId}`);
  log("F5 sessions", {
    sessions: (list.sessions ?? list).map((x) => ({
      id: x.id,
      status: x.status,
      budgetCap: x.budgetCap,
      summary: x.summary,
    })),
  });
  result.sessionId = sessionId;
  result.projectId = projectId;
  save();
  log("model calls", R.formatCallSummary(R.callSummary(R.modelCalls(name))));
  log("problems", R.problems(name).slice(-20));
  await context.close();
})().catch((e) => {
  log("walk failed", { error: String(e?.stack ?? e).slice(0, 2000) });
  process.exit(1);
});
