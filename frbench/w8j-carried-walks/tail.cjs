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

/** Branches fr/* on the stand-in's bench/seeded, read from its files (the stand-in may be gone). */
function branchesOnGithub() {
  const bare = path.join(benchDir, "githost", "bench", "seeded.git");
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

async function planProject(title) {
  const created = await R.api(name, "POST", "/projects", {
    name: title,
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
  return projectId;
}

/** A Start whose first push is held, then the bench script asked to stop the daemon while it is
 * held; GitHub lets the push through 15 s later unless the daemon is gone first (then it is cut). */
async function holdThenStop(page, projectId, part, script, extra) {
  for (const f of ["release", "cut", "held"]) rm(f);
  touch("hold");
  const s = await R.startSession(name, projectId, `bench walk: ${part}`);
  const id = s.id ?? s.session?.id ?? null;
  log(`${part}: Start`, { session: id });
  await R.until(() => has("held"), 300_000, 500, "a task's push held at GitHub");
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
  log(`${part}: branches fr/* on GitHub`, { branches: branchesOnGithub() });
  rm("hold");
  return id;
}

(async () => {
  installHook();
  for (const f of ["hold", "release", "cut", "held"]) rm(f);
  const projectId = await planProject("Notes site");
  const second = await planProject("Notes site two");
  log("projects planned", { projectId, second });

  const { context, page } = await R.openApp(name, { path: `/projects/${projectId}`, freshProfile: true });
  await R.skipSetup(page).catch(() => undefined);
  await page.goto(`${R.bench(name).uiUrl}/projects/${projectId}`, { waitUntil: "domcontentloaded" });
  await shot(page, "plan approved");

  // A: restart-daemon.mjs while a push is held.
  const sessions = [];
  const a = await holdThenStop(page, projectId, "A restart", "restart-daemon.mjs", []);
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
  await holdThenStop(page, second, "C stop", "stop.mjs", ["--keep-ui"]);
  await sleep(6000);
  await shot(page, "C daemon stopped, app still open", false);
  await context.close();
  console.log("walk done:", OUT);
})().catch((e) => {
  log("walk failed", { error: String(e.stack || e) });
  process.exit(1);
});
