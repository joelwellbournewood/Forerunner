// w8j-carried-rest bench walk: a task's push to GitHub held at the stand-in (a pre-receive hook
// that waits for a file), then the bench's own stop (scripts/bench/stop.mjs --keep-ui) while it
// is held. GitHub lets the push through 15 s after the stop asks, unless the daemon is gone first
// (then the push is cut, as ending the process group cuts it).
//   FR_REPO=<checkout> node carried-walk.cjs <bench> <label>
// Records: stop.mjs's report line and how long it took (W8j-quit-benchstop); /health while
// closing; the open app once the daemon is gone (the connection pill, W8i-rv8-connectedpill);
// after a restart, the session's own end lines (W8j-quit-interrupted), every place's words, the
// pull requests; then a Start with nothing held to its end (the kept work, W8j-rvquit-nocritic).
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");

const REPO = process.env.FR_REPO;
if (!REPO) throw new Error("FR_REPO=<checkout> is needed");
const R = require(`${REPO}/scripts/bench/recorder.cjs`);
const [name, label] = process.argv.slice(2);
const OUT = `/tmp/frbench/w8j-carried-walks/carried-walk-${label}.json`;
const benchDir = path.join(process.env.FRBENCH_ROOT || "/tmp/frbench", name);
const gate = path.join(benchDir, "gate");
const result = { label, repo: REPO, steps: [] };
const save = () => fs.writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
const log = (what, data) => {
  result.steps.push({ at: new Date().toISOString(), what, ...(data ? { data } : {}) });
  save();
  console.log(what, data ? JSON.stringify(data).slice(0, 600) : "");
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const touch = (f) => fs.writeFileSync(path.join(gate, f), "");
const rm = (f) => fs.rmSync(path.join(gate, f), { force: true });
const has = (f) => fs.existsSync(path.join(gate, f));

function installHook() {
  fs.mkdirSync(gate, { recursive: true });
  for (const repo of ["seeded", "empty"]) installHookIn(repo);
}

function installHookIn(repo) {
  const bare = path.join(benchDir, "githost", "bench", `${repo}.git`);
  if (!fs.existsSync(bare)) throw new Error(`no stand-in repository at ${bare}`);
  fs.writeFileSync(
    path.join(bare, "hooks", "pre-receive"),
    [
      "#!/bin/sh",
      "input=$(cat)",
      "echo \"$input\" | grep -q ' refs/heads/fr/[0-9a-f]\\{8\\}-' || exit 0",
      `[ -e '${gate}/hold' ] || exit 0`,
      `echo "$input" > '${gate}/held'`,
      `while [ ! -e '${gate}/release' ] && [ ! -e '${gate}/cut' ]; do sleep 0.1; done`,
      `[ -e '${gate}/cut' ] && exit 1`,
      "exit 0",
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
}

const githost = () => JSON.parse(fs.readFileSync(path.join(benchDir, "githost.json"), "utf8"));
async function pulls(repo = "seeded") {
  const g = githost();
  const res = await fetch(`${g.url}/repos/bench/${repo}/pulls?state=all&per_page=100`, {
    headers: { authorization: `token ${g.token}` },
  });
  return (await res.json()).map((p) => ({ number: p.number, head: p.head.ref, state: p.state }));
}

async function said(projectId, sessionIds) {
  const tasks = await R.api(name, "GET", `/projects/${projectId}/tasks`);
  const summary = await R.api(name, "GET", `/projects/${projectId}/summary`);
  const inbox = await R.api(name, "GET", "/inbox");
  const events = {};
  for (const id of sessionIds)
    events[id] = (await R.api(name, "GET", `/sessions/${id}/events`))
      .filter((e) => e.audience === "person")
      .map((e) => e.text);
  return {
    tasks: tasks.map((t) => ({ title: t.title, status: t.status, display: t.display, prUrl: t.prUrl ?? null })),
    lastResult: summary.lastSession ?? null,
    inbox: inbox.messages.map((m) => m.body),
    requests: inbox.requests.map((r) => r.title ?? r.body ?? r.id),
    events,
  };
}

function specialistCalls() {
  const calls = R.modelCalls(name, "specialist");
  const critic = R.modelCalls(name, "critic");
  return { specialist: calls.length, critic: critic.length };
}

async function shot(page, what, reload = true) {
  if (reload) await page.reload({ waitUntil: "domcontentloaded" }).catch(() => undefined);
  await sleep(1500);
  return R.step(page, `${label} ${what}`, { waitMs: 500 });
}

function runScript(script, extra) {
  return new Promise((resolve) => {
    const t0 = Date.now();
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
    child.on("exit", (code) => resolve({ code, ms: Date.now() - t0, out: out.trim() }));
  });
}

/** Branches fr/* on the stand-in's repository, read from its files (the stand-in may be gone). */
function branchesOnGithub(repo) {
  const bare = path.join(benchDir, "githost", "bench", `${repo}.git`);
  const dir = path.join(bare, "refs", "heads", "fr");
  const loose = fs.existsSync(dir) ? fs.readdirSync(dir).map((b) => `fr/${b}`) : [];
  const packedFile = path.join(bare, "packed-refs");
  const packed = fs.existsSync(packedFile)
    ? fs
        .readFileSync(packedFile, "utf8")
        .split("\n")
        .filter((l) => l.includes(" refs/heads/fr/"))
        .map((l) => l.split(" refs/heads/")[1])
    : [];
  return [...new Set([...loose, ...packed])].sort();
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

/** A Start whose first push is held, then the bench script asked to stop the daemon while it is
 * held; GitHub lets the push through 15 s later unless the daemon is gone first (then it is cut). */
async function holdThenStop(page, projectId, repo, part, script, extra) {
  for (const f of ["release", "cut", "held"]) rm(f);
  touch("hold");
  const s = await R.startSession(name, projectId, `bench walk: ${part}`);
  const id = s.id ?? s.session?.id ?? null;
  log(`${part}: Start`, { session: id });
  await R.until(() => has("held"), 300_000, 500, "a task's push held at GitHub");
  let sessionId = id;
  if (!sessionId) {
    const listed = await R.api(name, "GET", `/sessions?projectId=${projectId}`);
    const rows = Array.isArray(listed) ? listed : (listed.sessions ?? []);
    sessionId = rows[0]?.id ?? null;
    log(`${part}: the running session`, { session: sessionId, startAnswerKeys: Object.keys(s) });
  }
  log(`${part}: push held at GitHub`, { ref: fs.readFileSync(path.join(gate, "held"), "utf8").trim() });
  await shot(page, `${part} push held`);
  const nodePid = R.bench(name).daemonNodePid;
  const running = runScript(script, extra);
  const t0 = Date.now();
  let health = null;
  let goneAt = null;
  let letThrough = null;
  while (true) {
    const ms = Date.now() - t0;
    if (goneAt === null && !alive(nodePid)) {
      goneAt = ms;
      if (letThrough === null) {
        touch("cut");
        log(`${part}: the daemon went with its push still held: the push is cut`, { msAfterAsk: ms });
      } else log(`${part}: the daemon went after the push went through`, { msAfterAsk: ms });
    }
    if (health === null && ms > 2000 && goneAt === null) {
      const h = await R.apiRaw(name, "GET", "/health").catch((e) => ({ error: e.message }));
      health = h.body?.closing ?? null;
      log(`${part}: GET /health while stopping`, { closing: health });
    }
    if (letThrough === null && goneAt === null && ms >= 15_000) {
      letThrough = ms;
      touch("release");
      log(`${part}: GitHub lets the push through`, { msAfterAsk: ms });
    }
    if (goneAt !== null || ms > 200_000) break;
    await sleep(250);
  }
  const done = await running;
  log(`${part}: scripts/bench/${script} ${extra.join(" ")}`, {
    exit: done.code,
    seconds: Math.round(done.ms / 100) / 10,
    out: done.out,
  });
  log(`${part}: branches fr/* on GitHub`, { branches: branchesOnGithub(repo) });
  rm("hold");
  return sessionId;
}

(async () => {
  installHook();
  for (const f of ["hold", "release", "cut", "held"]) rm(f);
  const projectId = await planProject("Notes site", "seeded");
  const second = await planProject("Notes site two", "empty");
  log("projects planned", { projectId, second });

  const { context, page } = await R.openApp(name, { path: `/projects/${projectId}`, freshProfile: true });
  await R.skipSetup(page).catch(() => undefined);
  await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
  await shot(page, "plan approved");

  // A: restart-daemon.mjs while a push is held.
  const sessions = [];
  const a = await holdThenStop(page, projectId, "seeded", "A restart", "restart-daemon.mjs", []);
  if (a) sessions.push(a);
  for (const f of ["release", "cut", "held"]) rm(f);
  log("A: pull requests after the restart", { pulls: await pulls() });
  await R.reconnect(page, name);
  await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
  await shot(page, "A after restart overview", false);
  if (a) {
    await page.goto(`${R.bench(name).uiUrl}/sessions/${a}`, { waitUntil: "domcontentloaded" });
    await shot(page, "A after restart stopped session", false);
  }
  log("A: what every place says after the restart", await said(projectId, sessions));
  const before = specialistCalls();

  // B: the next Start, nothing held, to its end.
  const s2 = await R.startSession(name, projectId, "bench walk: B nothing held");
  const s2id = s2.id ?? s2.session?.id ?? null;
  if (s2id) sessions.push(s2id);
  log("B: next Start", { session: s2id });
  if (s2id) await R.waitForSession(name, s2id, 600_000);
  await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
  await shot(page, "B next session ended overview", false);
  await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}/tasks`, { waitUntil: "domcontentloaded" });
  await shot(page, "B next session ended tasks", false);
  log("B: what every place says at the end", await said(projectId, sessions));
  log("B: pull requests", { pulls: await pulls() });
  log("B: model calls (before the next Start -> after)", { before, after: specialistCalls() });

  // C: stop.mjs --keep-ui while the second project's push is held; the open app after.
  await page.goto(`${R.bench(name).uiUrl}/projects/${second}`, { waitUntil: "domcontentloaded" });
  await holdThenStop(page, second, "empty", "C stop", "stop.mjs", ["--keep-ui"]);
  await sleep(6000);
  await shot(page, "C daemon stopped, app still open", false);
  await context.close();
  console.log("walk done:", OUT);
})().catch((e) => {
  log("walk failed", { error: String(e.stack || e) });
  process.exit(1);
});
