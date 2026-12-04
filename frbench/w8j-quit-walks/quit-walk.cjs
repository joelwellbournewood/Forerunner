// w8j-quit-wait bench walk: a task's push to GitHub held at the stand-in (a pre-receive hook
// that waits for a file), then Quit (POST /shutdown) while it is held.
//   node quit-walk.cjs <bench> <label>
// Part 1 (both): /shutdown's answer and /health while closing; the closing window's page as
//   windows.rs closing_html renders it with /health's words (only when /health has them);
//   whether the daemon goes before the push ends. If it stays past 20 s (the shell's old 15 s
//   limit), GitHub lets the push through and the daemon goes by itself; if it goes first, the
//   push is cut, as the shell's end of the process tree cut it.
// Then restart, what every place says, and a Start with nothing held: specialist calls per task.
// Part 2 (after only): the same hold, Quit, then Quit now (the process group ended hard), restart,
//   what every place says, a Start: the kept work is pushed and its pull request opened with no
//   specialist call.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const REPO = "/home/user/Forerunner/.claude/worktrees/wf_203c4758-f16-3";
const R = require(`${REPO}/scripts/bench/recorder.cjs`);
const [name, label] = process.argv.slice(2);
const OUT = `/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/quit-walk-${label}.json`;
const benchDir = path.join(process.env.FRBENCH_ROOT || "/tmp/frbench", name);
const gate = path.join(benchDir, "gate");
const result = { label, steps: [] };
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
  const bare = path.join(benchDir, "githost", "bench", "seeded.git");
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
async function pulls() {
  const g = githost();
  const res = await fetch(`${g.url}/repos/bench/seeded/pulls?state=all&per_page=100`, {
    headers: { authorization: `token ${g.token}` },
  });
  return (await res.json()).map((p) => ({ number: p.number, head: p.head.ref, state: p.state }));
}

/** The closing window's page as windows.rs closing_html renders it. */
function closingPage(line, quitNow) {
  const src = fs.readFileSync(`${REPO}/apps/desktop/src-tauri/src/windows.rs`, "utf8");
  const fn = src.slice(src.indexOf("pub fn closing_html("));
  const tpl = fn.slice(fn.indexOf('r#"') + 3, fn.indexOf('"#,'));
  const esc = (t) =>
    t
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  return tpl
    .replace("{line}", esc(line))
    .replace("{quit_now}", esc(quitNow))
    .replace("{href}", "quit-now")
    .replace(/\{\{/g, "{")
    .replace(/\}\}/g, "}");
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
    tasks: tasks.map((t) => ({
      title: t.title,
      status: t.status,
      display: t.display,
      prUrl: t.prUrl ?? null,
    })),
    lastResult: summary.lastSession ?? null,
    next: summary.next ?? [],
    inbox: inbox.messages.map((m) => m.body),
    requests: inbox.requests.map((r) => r.title ?? r.body ?? r.id),
    events,
  };
}

function specialistCalls() {
  const by = {};
  for (const c of R.modelCalls(name, "specialist")) {
    const k = c.task ?? "?";
    by[k] = (by[k] ?? 0) + 1;
  }
  return { total: R.modelCalls(name, "specialist").length, byTask: by };
}

async function shot(page, what) {
  await page.reload({ waitUntil: "domcontentloaded" }).catch(() => undefined);
  await sleep(1500);
  return R.step(page, `${label} ${what}`, { waitMs: 500 });
}

async function inboxShot(page, what) {
  await page.goto(`${R.bench(name).uiUrl}/inbox`, { waitUntil: "domcontentloaded" });
  await sleep(1500);
  return R.step(page, `${label} ${what}`, { waitMs: 500 });
}

async function overview(page, projectId) {
  await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
  await sleep(1000);
}

async function quitWhileHeld(page, ctx, part) {
  rm("held");
  await R.until(() => has("held"), 300_000, 500, "a task's push held at GitHub");
  log(`${part}: push held at GitHub`, { ref: fs.readFileSync(path.join(gate, "held"), "utf8").trim() });
  await shot(page, `${part} push held`);
  const b = R.bench(name);
  const answer = await R.apiRaw(name, "POST", "/shutdown", {});
  log(`${part}: POST /shutdown`, answer);
  await sleep(300);
  const health = await R.apiRaw(name, "GET", "/health").catch((e) => ({ error: e.message }));
  log(`${part}: GET /health while closing`, { closing: health.body?.closing ?? null });
  const closing = health.body?.closing;
  if (closing?.line) {
    const win = await ctx.newPage();
    await win.setViewportSize({ width: 480, height: 240 });
    await win.setContent(closingPage(closing.line, closing.quitNow ?? ""));
    const file = path.join(benchDir, "steps", `${label}-${part}-closing-window.png`);
    await win.screenshot({ path: file });
    fs.writeFileSync(file.replace(/\.png$/, ".txt"), await win.evaluate(() => document.body.innerText));
    await win.close();
    log(`${part}: closing window`, { png: file });
  } else log(`${part}: no closing words on /health: the shell shows nothing and waits 15 s`);
  return { b, closing };
}

(async () => {
  installHook();
  rm("hold");
  rm("release");
  rm("cut");
  rm("held");
  // A project on the stand-in's bench/seeded, planned and approved.
  const created = await R.api(name, "POST", "/projects", {
    name: "Notes site",
    goal: "A small notes site",
    brief: "A small notes site with a home page and a notes page.",
    repos: ["bench/seeded"],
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
  log("project planned", { projectId, tasks: (await R.api(name, "GET", `/projects/${projectId}/tasks`)).map((t) => t.title) });

  const { context, page } = await R.openApp(name, { path: `/projects/${projectId}`, freshProfile: true });
  await shot(page, "plan approved");

  // Part 1: Quit while a push is held.
  touch("hold");
  const s1 = await R.startSession(name, projectId, "bench walk: part 1");
  const sessions = [s1.session?.id].filter(Boolean);
  log("part 1: Start", { start: s1 });
  const { b } = await quitWhileHeld(page, context, "part1");
  const nodePid = b.daemonNodePid;
  const t0 = Date.now();
  let goneAt = null;
  const timeline = [];
  while (Date.now() - t0 < 20_000) {
    if (!alive(nodePid)) {
      goneAt = Date.now() - t0;
      break;
    }
    const h = await R.apiRaw(name, "GET", "/health").catch(() => null);
    timeline.push({ ms: Date.now() - t0, closing: h?.body?.closing?.finishing ?? null });
    await sleep(2000);
  }
  log("part 1: the 20 s after /shutdown", { goneAtMs: goneAt, timeline, pushStillHeld: !has("release") && !has("cut") });
  if (goneAt === null) {
    await shot(page, "part1 quit waits past 15 s");
    touch("release");
    const t1 = Date.now();
    await R.until(() => !alive(nodePid), 120_000, 250, "the daemon to go once the push went through");
    log("part 1: GitHub let the push through; the daemon went by itself", { msAfterRelease: Date.now() - t1 });
  } else {
    // The daemon went with the push still held: the shell ends the process tree (15 s), which
    // cuts the push.
    touch("cut");
    log("part 1: the daemon went while its push was held; the push is cut");
  }
  log("part 1: pull requests after Quit", { pulls: await pulls() });
  const restart = (extra = []) =>
    execFileSync("node", [`${REPO}/scripts/bench/restart-daemon.mjs`, "--name", name, ...extra], {
      cwd: REPO,
      encoding: "utf8",
    });
  log("part 1: restart", { out: restart().trim() });
  rm("release");
  rm("cut");
  await R.reconnect(page, name);
  await shot(page, "part1 after restart overview");
  await inboxShot(page, "part1 after restart inbox");
  await overview(page, projectId);
  log("part 1: what every place says after the restart", await said(projectId, sessions));
  log("part 1: specialist calls before the next Start", specialistCalls());

  if (label === "after") {
    // Part 2: the next Start with the hold still on: the kept review first, then the next push is
    // held; Quit, then Quit now.
    const s2 = await R.startSession(name, projectId, "bench walk: part 2");
    sessions.push(s2.session?.id);
    log("part 2: Start", { start: s2 });
    await quitWhileHeld(page, context, "part2");
    log("part 2: Quit now: the process group ended hard", { out: restart(["--hard"]).trim() });
    touch("cut");
    await sleep(1000);
    rm("hold");
    rm("cut");
    await R.reconnect(page, name);
    await shot(page, "part2 after quit now overview");
    await inboxShot(page, "part2 after quit now inbox");
    await overview(page, projectId);
    log("part 2: what every place says after Quit now", await said(projectId, sessions));
    log("part 2: pull requests after Quit now", { pulls: await pulls() });
    log("part 2: specialist calls before the next Start", specialistCalls());
  } else rm("hold");

  // A Start with nothing held, to the session's end.
  const before = specialistCalls();
  const s3 = await R.startSession(name, projectId, "bench walk: last");
  const s3id = s3.session?.id;
  sessions.push(s3id);
  log("last: Start", { start: s3 });
  if (s3id) await R.waitForSession(name, s3id, 600_000);
  await shot(page, "last session ended overview");
  await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}/tasks`, { waitUntil: "domcontentloaded" });
  await sleep(1500);
  await R.step(page, `${label} last session ended tasks`, { waitMs: 500 });
  log("last: what every place says", await said(projectId, sessions));
  log("last: pull requests", { pulls: await pulls() });
  log("last: specialist calls (before -> after)", { before, after: specialistCalls() });
  await context.close();
  console.log("walk done:", OUT);
})().catch((e) => {
  log("walk failed", { error: String(e.stack || e) });
  process.exit(1);
});
