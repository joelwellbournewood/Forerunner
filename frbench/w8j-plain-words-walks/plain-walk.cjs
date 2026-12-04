// w8j-plain-words bench walk (after): what the person reads on the screens this area changed.
//   FR_REPO=<checkout> node plain-walk.cjs <bench> <label>
// A: a Start whose push is held at the stand-in; restart-daemon.mjs while it is held; GitHub lets
//    the push through 15 s later, so its pull request opens while Quit waits (W8j-rvquit-prword).
//    The Inbox after the restart (desktop and at phone width).
// B: the next Start to its end: the header's Done line (W8j-st-docsform), the session page.
// C: a Start with nothing left: the session page's end line (W8j-rvst-nothingran).
// D: the monthly handover test set with a cap: the Settings row (W8j-chf-handoverwords).
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const REPO = process.env.FR_REPO;
if (!REPO) throw new Error("FR_REPO=<checkout> is needed");
const R = require(`${REPO}/scripts/bench/recorder.cjs`);
const [name, label] = process.argv.slice(2);
const OUT = `/tmp/frbench/w8j-plain-words-walks/plain-walk-${label}.json`;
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

function installHook(repo) {
  fs.mkdirSync(gate, { recursive: true });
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

async function said(projectId) {
  const tasks = await R.api(name, "GET", `/projects/${projectId}/tasks`);
  const project = await R.api(name, "GET", `/projects/${projectId}`);
  const inbox = await R.api(name, "GET", "/inbox");
  return {
    statusLine: project.statusLine ?? project.status ?? null,
    tasks: tasks.map((t) => ({ title: t.title, status: t.status, label: t.display?.label, prUrl: t.prUrl ?? null })),
    inbox: inbox.messages.map((m) => m.body),
    requests: inbox.requests.map((r) => r.title ?? r.id),
  };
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

function sessionIdOf(s) {
  return s.id ?? s.session?.id ?? s.result?.session?.id ?? null;
}

async function runningSession(projectId) {
  const listed = await R.api(name, "GET", `/sessions?projectId=${projectId}`);
  const rows = Array.isArray(listed) ? listed : (listed.sessions ?? []);
  return rows[0]?.id ?? null;
}

(async () => {
  const projectId = await planProject("Notes site", "seeded");
  installHook("seeded");
  for (const f of ["hold", "release", "cut", "held"]) rm(f);
  log("project planned", { projectId });

  const { context, page } = await R.openApp(name, { path: `/projects/${projectId}`, freshProfile: true });
  await R.skipSetup(page).catch(() => undefined);
  const ui = () => R.bench(name).uiUrl;
  await page.goto(`${ui()}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
  await shot(page, "plan approved");

  // A: a push held, Quit (restart-daemon.mjs), GitHub lets it through while Quit waits.
  touch("hold");
  const a = await R.startSession(name, projectId, "bench walk: A held push");
  log("A: Start", { keys: Object.keys(a), session: sessionIdOf(a) });
  await R.until(() => has("held"), 300_000, 500, "a task's push held at GitHub");
  const aId = sessionIdOf(a) ?? (await runningSession(projectId));
  log("A: push held", { ref: fs.readFileSync(path.join(gate, "held"), "utf8").trim(), session: aId });
  const nodePid = R.bench(name).daemonNodePid;
  const running = runScript("restart-daemon.mjs", []);
  const t0 = Date.now();
  let released = false;
  while (Date.now() - t0 < 200_000) {
    if (!released && Date.now() - t0 >= 15_000) {
      touch("release");
      released = true;
      log("A: GitHub lets the push through", { msAfterAsk: Date.now() - t0 });
    }
    if (!alive(nodePid)) break;
    await sleep(250);
  }
  const done = await running;
  log("A: restart-daemon.mjs", { exit: done.code, out: done.out });
  rm("hold");
  await R.reconnect(page, name);
  log("A: what every place says after the restart", await said(projectId));
  await page.goto(`${ui()}/inbox`, { waitUntil: "domcontentloaded" });
  await shot(page, "A after restart inbox", false);
  if (aId) {
    await page.goto(`${ui()}/sessions/${aId}`, { waitUntil: "domcontentloaded" });
    await shot(page, "A after restart stopped session", false);
  }

  // B: the next Start to its end.
  const b = await R.startSession(name, projectId, "bench walk: B next Start");
  const bId = sessionIdOf(b) ?? (await runningSession(projectId));
  log("B: Start", { session: bId });
  if (bId) await R.waitForSession(name, bId, 600_000);
  await page.goto(`${ui()}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
  await shot(page, "B ended overview done line", false);
  if (bId) {
    await page.goto(`${ui()}/sessions/${bId}`, { waitUntil: "domcontentloaded" });
    await shot(page, "B ended session", false);
  }
  log("B: what every place says at the end", await said(projectId));
  await page.goto(`${ui()}/inbox`, { waitUntil: "domcontentloaded" });
  await shot(page, "B inbox desktop", false);

  // C: a Start with nothing left.
  const c = await R.apiRaw(name, "POST", "/sessions", {
    agentId: (await R.api(name, "GET", "/me")).agent.id,
    projectId,
    trigger: "manual",
    reason: "bench walk: C nothing left",
  });
  const cId = sessionIdOf(c.body ?? {});
  log("C: Start with nothing left", { status: c.status, body: c.body });
  if (cId) {
    await R.waitForSession(name, cId, 300_000);
    await page.goto(`${ui()}/sessions/${cId}`, { waitUntil: "domcontentloaded" });
    await shot(page, "C nothing left session", false);
    const ev = await R.api(name, "GET", `/sessions/${cId}/events`);
    log("C: the session's lines", {
      lines: ev.filter((e) => e.audience === "person").map((e) => e.text),
    });
  }

  // D: the monthly handover test with a cap.
  const me = await R.api(name, "GET", "/me");
  const set = await R.apiRaw(name, "POST", "/commands/execute", {
    commands: [
      {
        name: "settings.set",
        params: {
          key: "handover",
          value: { enabled: true, day: 1, time: "07:00", budget_chf: 5 },
          project: projectId,
        },
      },
    ],
    confirm: "tap",
  });
  log("D: settings.set handover", { status: set.status, body: set.body, me: me.agent?.name ?? null });
  await page.goto(`${ui()}/settings`, { waitUntil: "domcontentloaded" });
  await shot(page, "D settings handover row", false);

  // The Inbox at phone width (the desktop app on a narrow window).
  const narrow = await R.openApp(name, {
    path: "/inbox",
    viewport: { width: 390, height: 844 },
    profile: false,
  });
  await R.skipSetup(narrow.page).catch(() => undefined);
  await narrow.page.goto(`${ui()}/inbox`, { waitUntil: "domcontentloaded" });
  await sleep(1500);
  await R.step(narrow.page, `${label} inbox at phone width`, { waitMs: 500 });
  await narrow.browser.close();
  await context.close();
  console.log("walk done:", OUT);
})().catch((e) => {
  log("walk failed", { error: String(e.stack || e) });
  process.exit(1);
});
