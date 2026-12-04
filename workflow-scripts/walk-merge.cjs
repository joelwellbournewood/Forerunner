// Review walk M for w8j-carried-rest: Quit while a Merge pressed in the app is held at the
// stand-in GitHub (a reference-transaction hook holds the update of main).
//   FR_REPO=<checkout> node walk-merge.cjs
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const REPO = process.env.FR_REPO;
const R = require(`${REPO}/scripts/bench/recorder.cjs`);
const name = "review-w8j-carried-rest";
const benchDir = path.join("/tmp/frbench", name);
const gate = path.join(benchDir, "mgate");
const OUT = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/walk-merge-result.json";
const result = { steps: [] };
const log = (what, data) => {
  result.steps.push({ at: new Date().toISOString(), what, ...(data ? { data } : {}) });
  fs.writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
  console.log(what, data ? JSON.stringify(data).slice(0, 2500) : "");
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const has = (f) => fs.existsSync(path.join(gate, f));

function installHook() {
  fs.mkdirSync(gate, { recursive: true });
  const bare = path.join(benchDir, "githost", "bench", "seeded.git");
  fs.writeFileSync(
    path.join(bare, "hooks", "reference-transaction"),
    [
      "#!/bin/sh",
      "input=$(cat)",
      '[ "$1" = "prepared" ] || exit 0',
      "echo \"$input\" | grep -q ' refs/heads/main$' || exit 0",
      `[ -e '${gate}/hold' ] || exit 0`,
      `echo "$input" > '${gate}/held'`,
      `while [ ! -e '${gate}/release' ]; do sleep 0.1; done`,
      "exit 0",
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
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
    child.on("exit", (code) => resolve({ code, ms: Date.now() - t0, out: out.trim().slice(-1500) }));
  });
}

const githost = () => JSON.parse(fs.readFileSync(path.join(benchDir, "githost.json"), "utf8"));
async function pulls() {
  const g = githost();
  const res = await fetch(`${g.url}/repos/bench/seeded/pulls?state=all&per_page=100`, {
    headers: { authorization: `token ${g.token}` },
  });
  return (await res.json()).map((p) => ({ number: p.number, head: p.head.ref, state: p.state, merged: p.merged ?? null }));
}

async function main() {
  const created = await R.api(name, "POST", "/projects", {
    name: "Kite notes",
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
  const me = await R.api(name, "GET", "/me");
  const inbox = await R.api(name, "GET", `/inbox?humanId=${me.id}`);
  const card = inbox.requests.find((r) => r.id === pending.requestId);
  await R.api(name, "POST", `/requests/${card.id}/answer`, { version: card.version, answer: "approve" });
  // Approve and start: wait for that session to end (no task running or being reviewed).
  await R.until(
    async () => {
      const tasks = await R.api(name, "GET", `/projects/${projectId}/tasks`);
      const s = await R.api(name, "GET", `/projects/${projectId}/summary`);
      const busy = tasks.some((t) => ["running", "in_review"].includes(t.status));
      return tasks.length > 0 && !busy && s.lastSession && s.lastSession.stopReason ? s : null;
    },
    600_000,
    2000,
    "the first session to end",
  );
  log("M: first session ended", { pulls: await pulls() });
  installHook();
  const { context, page } = await R.openApp(name, { path: `/projects/${projectId}`, freshProfile: true });
  await R.skipSetup(page).catch(() => undefined);
  try {
    await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await sleep(1500);
    await R.step(page, "M before merge overview", { waitMs: 400 });
    fs.writeFileSync(path.join(gate, "hold"), "");
    const btn = page.getByTestId("pr-merge").first();
    await btn.click();
    log("M: pressed Merge in the app");
    await sleep(600);
    // a confirm dialog, if any
    const dlg = page.getByRole("dialog");
    if (await dlg.count()) {
      log("M: a dialog opened", { text: await dlg.innerText() });
      await R.step(page, "M merge dialog", { waitMs: 300 });
      await dlg.getByRole("button", { name: /Merge/ }).first().click();
    }
    await R.until(() => has("held"), 60_000, 250, "the merge held at GitHub");
    log("M: merge held", { ref: fs.readFileSync(path.join(gate, "held"), "utf8").trim() });
    await R.step(page, "M merge held overview", { waitMs: 300 });
    const running = runScript("restart-daemon.mjs", []);
    const t0 = Date.now();
    let health = null;
    let released = false;
    while (true) {
      const ms = Date.now() - t0;
      if (health === null && ms > 2500) {
        const h = await R.apiRaw(name, "GET", "/health").catch((e) => ({ error: e.message }));
        health = h.body?.closing ?? h.error ?? null;
        log("M: GET /health while Quit waits", { closing: health });
      }
      if (!released && ms >= 9000) {
        released = true;
        fs.writeFileSync(path.join(gate, "release"), "");
        log("M: GitHub finishes the merge", { msAfterQuit: ms });
      }
      if (released && ms > 9500) break;
      await sleep(250);
    }
    const done = await running;
    log("M: restart-daemon.mjs", { exit: done.code, seconds: Math.round(done.ms / 100) / 10, out: done.out });
    fs.rmSync(path.join(gate, "hold"), { force: true });
    await R.reconnect(page, name);
    await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await sleep(2500);
    await R.step(page, "M after restart overview", { waitMs: 400 });
    const tasks = await R.api(name, "GET", `/projects/${projectId}/tasks`);
    log("M: after restart", {
      pulls: await pulls(),
      tasks: tasks.map((t) => ({ title: t.title, status: t.status, reason: t.reason ?? null, prUrl: t.prUrl ?? null })),
    });
  } finally {
    await context.close();
  }
}

main().catch((e) => {
  log("walk failed", { error: String(e.stack || e) });
  process.exit(1);
});
