// fixup-w8j-quit-wait bench walk: Take this work out answered in the Inbox, its take-out push
// held at GitHub (a pre-receive hook on the stand-in), then Quit (POST /shutdown as the desktop
// shell sends it): the answer and /health say "sync", the daemon stays until GitHub takes the
// push, then ends; the one take-out pull request is open.
//   node quit-sync-walk.cjs <bench> <label>
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const R = require("/home/user/Forerunner/.claude/worktrees/wf_203c4758-f16-5/scripts/bench/recorder.cjs");

const NAME = process.argv[2];
const LABEL = process.argv[3] || "after";
const b = R.bench(NAME);
const root = path.dirname(b.steps);
const gh = JSON.parse(fs.readFileSync(path.join(root, "githost.json"), "utf8"));
const result = { label: LABEL, checks: [], notes: [] };
const out = (s) => console.log(`[quit-sync ${LABEL}] ${s}`);
const check = (name, ok, detail = "") => {
  result.checks.push({ name, ok: !!ok, detail });
  out(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};
const enc = encodeURIComponent;
const ghApi = async (method, route, body) => {
  const res = await fetch(`${gh.url}${route}`, {
    method,
    headers: {
      authorization: `token ${gh.token}`,
      accept: "application/vnd.github+json",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
};
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const gate = path.join(root, "gate");
  fs.rmSync(gate, { recursive: true, force: true });
  fs.mkdirSync(gate, { recursive: true });
  const bare = path.join(root, "githost", "bench", "seeded.git");
  fs.writeFileSync(
    path.join(bare, "hooks", "pre-receive"),
    [
      "#!/bin/sh",
      "grep -q ' refs/heads/.*-take-out$' || exit 0",
      `[ -e '${gate}/hold' ] || exit 0`,
      `: > '${gate}/held'`,
      `while [ ! -e '${gate}/release' ] && [ ! -e '${gate}/cut' ]; do sleep 0.1; done`,
      `[ -e '${gate}/cut' ] && exit 1`,
      "exit 0",
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
  const project = await R.api(NAME, "POST", "/projects", {
    name: "Kite club",
    goal: "The club's pages",
    repos: ["bench/seeded"],
  });
  const a = await R.api(NAME, "POST", `/projects/${enc(project.id)}/tasks`, {
    title: "Write kite/club.txt with one line",
    outcome: "kite/club.txt holds one line",
    riskTier: 1,
    specialist: "coder",
  });
  const aId = a.task?.id ?? a.id;
  const bt = await R.api(NAME, "POST", `/projects/${enc(project.id)}/tasks`, {
    title: "Write kite/club-day.txt after the club file",
    outcome: "kite/club-day.txt names the club day",
    riskTier: 1,
    specialist: "coder",
    dependsOn: [aId],
  });
  const bId = bt.task?.id ?? bt.id;
  const started = await R.startSession(NAME, project.id);
  const sessionId = started.session?.id ?? started.id;
  const ended = await R.waitForSession(NAME, sessionId, 300_000);
  out(`session ended: ${ended.status}`);
  const tasks = await R.api(NAME, "GET", `/projects/${enc(project.id)}/tasks`);
  const prOf = (id) => Number(/\/pull\/(\d+)/.exec(tasks.find((t) => t.id === id)?.prUrl ?? "")?.[1]);
  const [prA, prB] = [prOf(aId), prOf(bId)];
  check("both tasks have a pull request", prA > 0 && prB > 0, `#${prA} #${prB}`);
  const closed = await ghApi("PATCH", `/repos/bench/seeded/pulls/${prA}`, { state: "closed" });
  const merged = await ghApi("PUT", `/repos/bench/seeded/pulls/${prB}/merge`, {});
  check("A closed and B merged on GitHub", closed.status === 200 && merged.body?.merged === true);
  const me = await R.api(NAME, "GET", "/me");
  const card = await R.until(
    async () =>
      (await R.api(NAME, "GET", `/inbox?humanId=${enc(me.id ?? me.human?.id ?? "")}`)).requests.find(
        (r) => r.taskId === aId && r.status === "open",
      ) ?? null,
    60_000,
    1000,
    "the Take this work out card",
  );
  check(
    "the card offers Take this work out",
    JSON.stringify(card.choices?.map((c) => c.label)) === JSON.stringify(["Take this work out", "Keep it"]),
  );

  // The person presses Take this work out in the Inbox (the real UI).
  fs.writeFileSync(path.join(gate, "hold"), "");
  const { page, browser } = await R.openApp(NAME, { freshProfile: true });
  await page.goto(`${b.uiUrl}/inbox`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
  if (await R.skipSetup(page)) {
    await page.goto(`${b.uiUrl}/inbox`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
  }
  await R.step(page, `${LABEL} inbox card`);
  await page.getByRole("button", { name: "Take this work out" }).first().click();
  await R.until(async () => fs.existsSync(path.join(gate, "held")), 60_000, 200, "the take-out push at GitHub");
  check("the take-out's push reached GitHub and is held there", true);
  await R.step(page, `${LABEL} take-out pushing`);

  // Quit, as the desktop shell asks it.
  const daemonPid = R.bench(NAME).pids.daemon;
  const nodePid = R.bench(NAME).daemonNodePid;
  const quit = await R.apiRaw(NAME, "POST", "/shutdown", {});
  result.notes.push({ shutdown: quit });
  check("POST /shutdown answers 202 with finishing: sync", quit.status === 202 && quit.body?.finishing === "sync", JSON.stringify(quit.body));
  const health = async () => (await fetch(`${b.daemonUrl}/health`)).json();
  const closing = (await health()).closing;
  result.notes.push({ closingWhileHeld: closing });
  check(
    "/health says the closing window's words",
    closing?.finishing === "sync" &&
      closing?.line === "Finishing a sync with GitHub; Forerunner quits when it is done." &&
      closing?.quitNow === "Quitting now stops the sync; Forerunner syncs again when it starts.",
    JSON.stringify(closing),
  );
  // The shell waits with no time limit while it says so; the daemon stays past 15 s.
  await sleep(16_000);
  const stillClosing = (await health().catch(() => null))?.closing ?? null;
  check("16 s later the daemon still answers and still finishes the sync", stillClosing?.finishing === "sync", JSON.stringify(stillClosing));
  const before = await ghApi("GET", "/repos/bench/seeded/pulls?state=all&per_page=100");
  check("no take-out pull request yet", before.body.filter((p) => p.title.startsWith("Take out:")).length === 0);

  // GitHub takes the push.
  fs.writeFileSync(path.join(gate, "release"), "");
  const t0 = Date.now();
  await R.until(async () => !alive(nodePid), 30_000, 200, "the daemon to end");
  result.notes.push({ endedMsAfterRelease: Date.now() - t0 });
  check("the daemon ended once GitHub took the push", true, `${Date.now() - t0} ms after release`);
  const outs = (await ghApi("GET", "/repos/bench/seeded/pulls?state=open&per_page=100")).body.filter((p) =>
    p.title.startsWith("Take out:"),
  );
  check("one take-out pull request is open", outs.length === 1, outs.map((p) => `#${p.number} ${p.title}`).join(", "));
  await R.step(page, `${LABEL} after quit`).catch(() => undefined);
  await browser.close().catch(() => undefined);
  result.notes.push({ daemonPid, daemonLogTail: R.daemonLog(NAME, 30) });
  fs.writeFileSync(path.join(b.steps, `${LABEL}-quit-sync.json`), JSON.stringify(result, null, 2));
  out(`result: ${path.join(b.steps, `${LABEL}-quit-sync.json`)}`);
})().catch((e) => {
  console.error(e);
  fs.writeFileSync(path.join(b.steps, `${LABEL}-quit-sync.json`), JSON.stringify({ ...result, error: String(e?.stack ?? e) }, null, 2));
  process.exit(1);
});
