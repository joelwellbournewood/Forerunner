// w8j-plain-words bench walk (after), part 2: the kept-work Update after a hard end.
//   FR_REPO=<checkout> node kept-walk.cjs <bench> <label>
// The critic answers slowly (FORERUNNER_BENCH_CRITIC_DELAY_MS), so a task's pull request is open
// while its review runs; the daemon then ends hard (restart-daemon.mjs --hard, a crash).
// E1: the Update after the first hard end (W8j-rvquit-prword: "keeps its work in pull request #N").
// E2: the next Start reviews the kept task; a second hard end while it does; the Inbox holds one
//     Update for that task (W8j-rvquit-staleupdate).
// E3: the critic at its normal speed, a Start to the end: the header's Done line.
"use strict";
const fs = require("node:fs");
const { spawn } = require("node:child_process");

const REPO = process.env.FR_REPO;
if (!REPO) throw new Error("FR_REPO=<checkout> is needed");
const R = require(`${REPO}/scripts/bench/recorder.cjs`);
const [name, label] = process.argv.slice(2);
const OUT = `/tmp/frbench/w8j-plain-words-walks/kept-walk-${label}.json`;
const result = { label, repo: REPO, steps: [] };
const save = () => fs.writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
const log = (what, data) => {
  result.steps.push({ at: new Date().toISOString(), what, ...(data ? { data } : {}) });
  save();
  console.log(what, data ? JSON.stringify(data).slice(0, 700) : "");
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function runScript(script, extra) {
  return new Promise((resolve) => {
    const child = spawn("node", [`${REPO}/scripts/bench/${script}`, "--name", name, ...extra], {
      cwd: REPO,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (d) => {
      out += d;
    });
    child.stderr.on("data", (d) => {
      out += d;
    });
    child.on("exit", (code) => resolve({ code, out: out.trim() }));
  });
}

async function planProject(title, repo) {
  const created = await R.api(name, "POST", "/projects", {
    name: title,
    goal: "A small notes site",
    brief: "A small notes site with a home page and a notes page.",
    repos: [`bench/${repo}`],
    intake: true,
    switch: true,
  });
  const projectId = created.id;
  const pending = await R.until(
    async () => {
      const s = await R.api(name, "GET", `/projects/${projectId}/intake`);
      if (s.state === "failed") throw new Error(`intake failed: ${s.error}`);
      return s.state === "pending" ? s : null;
    },
    120_000,
    1000,
    "the plan",
  );
  const inbox = await R.api(name, "GET", "/inbox");
  const card = inbox.requests.find((r) => r.id === pending.requestId);
  await R.api(name, "POST", `/requests/${card.id}/answer`, { version: card.version, answer: "approve" });
  await R.until(
    async () => (await R.api(name, "GET", `/projects/${projectId}/tasks`)).length > 0,
    60_000,
    500,
    "the tasks",
  );
  return projectId;
}

async function runningSession(projectId) {
  const listed = await R.api(name, "GET", `/sessions?projectId=${projectId}`);
  const rows = Array.isArray(listed) ? listed : (listed.sessions ?? []);
  return rows[0]?.id ?? null;
}

async function personLines(sessionId) {
  return (await R.api(name, "GET", `/sessions/${sessionId}/events`))
    .filter((e) => e.audience === "person")
    .map((e) => e.text);
}

async function said(projectId) {
  const tasks = await R.api(name, "GET", `/projects/${projectId}/tasks`);
  const project = await R.api(name, "GET", `/projects/${projectId}`);
  const inbox = await R.api(name, "GET", "/inbox");
  return {
    statusLine: project.statusLine?.text ?? null,
    tasks: tasks.map((t) => ({ title: t.title, status: t.status, label: t.display?.label, prUrl: t.prUrl ?? null })),
    inbox: inbox.messages.map((m) => m.body),
  };
}

async function shot(page, what) {
  await sleep(1500);
  return R.step(page, `${label} ${what}`, { waitMs: 500 });
}

(async () => {
  const resume = process.env.WALK_PROJECT || null;
  let r = null;
  if (!resume) {
    r = await runScript("restart-daemon.mjs", ["--env", "FORERUNNER_BENCH_CRITIC_DELAY_MS=45000"]);
    log("slow critic: restart-daemon.mjs", r);
  }
  const projectId =
    resume ?? (await planProject(process.env.WALK_TITLE || "Notes site two", process.env.WALK_REPO || "empty"));
  log(resume ? "resumed at E1's inbox" : "project planned", { projectId });
  const { context, page } = await R.openApp(name, { path: `/projects/${projectId}` });
  page.setDefaultNavigationTimeout(120_000);
  const ui = () => R.bench(name).uiUrl;
  if (!resume) {

  // E1: a Start; once a task's pull request is open and the critic reviews it, the daemon ends hard.
  await R.startSession(name, projectId, "bench walk: E1");
  const e1 = await R.until(() => runningSession(projectId), 60_000, 500, "the session");
  const opened = await R.until(
    async () => (await personLines(e1)).find((l) => /in pull request #\d+/.test(l)) ?? null,
    300_000,
    500,
    "a task's pull request open",
  );
  await sleep(3000);
  log("E1: open while the critic reviews", { session: e1, line: opened, lines: await personLines(e1) });
  r = await runScript("restart-daemon.mjs", ["--hard"]);
  log("E1: restart-daemon.mjs --hard", r);
  await R.reconnect(page, name);
  log("E1: what every place says after the hard end", await said(projectId));
  }
  await page.goto(`${ui()}/inbox`, { waitUntil: "domcontentloaded" });
  await shot(page, "E1 inbox after hard end");

  // E2: the next Start reviews the kept task; a second hard end while it does.
  const before = await runningSession(projectId);
  await R.startSession(name, projectId, "bench walk: E2");
  const e2 = await R.until(
    async () => {
      const id = await runningSession(projectId);
      return id && id !== before ? id : null;
    },
    60_000,
    500,
    "the second session",
  );
  await R.until(
    async () => (await personLines(e2)).find((l) => /critic|review/i.test(l)) ?? null,
    120_000,
    500,
    "the kept task's review",
  );
  await sleep(3000);
  log("E2: the kept task's review runs", { session: e2, lines: await personLines(e2) });
  r = await runScript("restart-daemon.mjs", ["--hard"]);
  log("E2: restart-daemon.mjs --hard", r);
  await R.reconnect(page, name);
  log("E2: what every place says after the second hard end", await said(projectId));
  await page.goto(`${ui()}/inbox`, { waitUntil: "domcontentloaded" });
  await shot(page, "E2 inbox after second hard end");

  // E3: the critic at its normal speed; a Start to its end.
  r = await runScript("restart-daemon.mjs", ["--env", "FORERUNNER_BENCH_CRITIC_DELAY_MS="]);
  log("E3: critic at normal speed: restart-daemon.mjs", r);
  await R.reconnect(page, name);
  const last = await runningSession(projectId);
  await R.startSession(name, projectId, "bench walk: E3");
  const e3 = await R.until(
    async () => {
      const id = await runningSession(projectId);
      return id && id !== last ? id : null;
    },
    60_000,
    500,
    "the third session",
  );
  await R.waitForSession(name, e3, 600_000);
  log("E3: what every place says at the end", await said(projectId));
  await page.goto(`${ui()}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
  await shot(page, "E3 overview done line");
  await page.goto(`${ui()}/inbox`, { waitUntil: "domcontentloaded" });
  await shot(page, "E3 inbox at the end");
  await context.close();
  console.log("walk done:", OUT);
})().catch((e) => {
  log("walk failed", { error: String(e.stack || e) });
  process.exit(1);
});
