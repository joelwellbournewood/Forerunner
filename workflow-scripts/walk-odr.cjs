// w8h-own-devices-rest bench walk: two homes of one person on one store (A made the data; B is
// bound to it by FORERUNNER_STATE_URL and FORERUNNER_HUMAN, its model replies held 60 s each).
// Usage: node walk-odr.cjs <repo> <A> <B> <phase>
const path = require("node:path");
const fs = require("node:fs");
const [repo, A, B, phase] = process.argv.slice(2);
const R = require(path.join(repo, "scripts/bench/recorder.cjs"));
const OUT = path.join(R.bench(A).home, "..", "walk-odr.json");
const pick = (t, re) => t.split("\n").filter((l) => re.test(l));

async function shot(name, url, label, before) {
  const { browser, page } = await R.openApp(name, { path: "/" });
  await R.skipSetup(page).catch(() => undefined);
  await page.goto(`${R.bench(name).uiUrl}${url}`);
  await page.waitForTimeout(2500);
  if (before) await before(page);
  const text = await R.step(page, label);
  await browser.close();
  return text;
}

async function main() {
  const result = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
  if (phase === "elsewhere") {
    const project = await R.api(A, "POST", "/projects", { name: "Menu site", goal: "Menus that work" });
    await R.api(A, "POST", `/projects/${project.id}/tasks`, {
      title: "Write the menu page in menu.md",
      outcome: "menu.md lists the dishes",
      riskTier: 1,
      specialist: "coder",
    });
    const started = await R.startSession(B, project.id, "B starts the menu");
    const sessionId = started.session?.id;
    await R.until(
      async () => {
        const s = await R.api(B, "GET", `/sessions/${sessionId}`);
        return s.status === "running" && s.currentTask ? s : null;
      },
      60_000,
      1000,
      "B's task to start",
    );
    result.projectId = project.id;
    result.sessionId = sessionId;
    // A, while B is seen: Stop ▾ offers Stop all alone, with where it runs.
    result.seenMenu = pick(
      await shot(A, "/", "seen-stop-menu-stop-all-alone", async (page) => {
        await page.getByTestId("run-stop").first().click();
        await page.waitForTimeout(400);
      }),
      /Menu site|Club site|Stop|runs on your other computer/,
    );
    result.seenSession = pick(
      await shot(A, `/sessions/${sessionId}`, "seen-session-page-no-stops"),
      /Working|other computer|Stop|Live/,
    );
    // B's computer dies hard: every process, the daemon's node process too.
    const b = R.bench(B);
    for (const pid of [...Object.values(b.pids || {}), b.daemonNodePid].filter(Boolean)) {
      try {
        process.kill(Number(pid), "SIGKILL");
      } catch {}
    }
    // 40 minutes pass without a sign of B: its device row and its session's last write.
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(path.join(R.bench(A).home, "data", "state.sqlite"));
    const back = new Date(Date.now() - 40 * 60_000).toISOString();
    const row = db.prepare('SELECT device_id FROM "session" WHERE id = ?').get(sessionId);
    db.prepare('UPDATE "device" SET last_seen = ?, created_at = ? WHERE id = ?').run(back, back, row.device_id);
    db.prepare('UPDATE "session" SET updated_at = ? WHERE id = ?').run(back, sessionId);
    db.close();
    result.goneHome = pick(
      await shot(A, "/", "gone-home-not-seen-lately"),
      /Menu site|Club site|Not seen lately|Working now|Open the session|Open running session/,
    );
    result.goneMenu = pick(
      await shot(A, "/", "gone-stop-menu-last-seen", async (page) => {
        await page.getByTestId("run-stop").first().click();
        await page.waitForTimeout(400);
      }),
      /Menu site|Club site|Stop|last seen/,
    );
    result.goneSession = pick(
      await shot(A, `/sessions/${sessionId}`, "gone-session-page-last-seen"),
      /Working|other computer|Stop|Live|last seen|Its task/,
    );
    result.goneSessions = pick(
      await shot(A, `/projects/${project.id}/sessions`, "gone-sessions-tab-no-pulse", async (page) => {
        result.pulse = await page.locator('[data-testid="session-row-working"] .animate-pulse').count();
      }),
      /other computer|Club site/,
    );
    result.goneProject = pick(
      await shot(A, `/projects/${project.id}/tasks`, "gone-project-header-open-the-session"),
      /Open the session|Open running session|last seen/,
    );
    result.api = {
      running: (await R.api(A, "GET", "/running")).map((r) => ({
        text: r.text,
        stop: r.stop,
        explain: r.explain,
        elsewhere: r.elsewhere,
      })),
      session: await R.api(A, "GET", `/sessions/${sessionId}`).then((s) => ({
        statusText: s.statusText,
        elsewhere: s.elsewhere,
      })),
    };
  }
  if (phase === "unknown") {
    result.unknown = pick(
      await shot(A, "/projects/01a2c3d4-0000-7000-8000-00000000dead/summary", "unknown-project-open-home"),
      /no such project|Open Home|Retry/,
    );
  }
  if (phase === "refused") {
    // C points at A's store with nothing naming the person: the refused screen, loaded at /settings.
    const before = R.problems(B).length;
    result.refusedSettings = pick(
      await shot(B, "/settings", "refused-at-settings-reads-nothing"),
      /Forerunner data|FORERUNNER_HUMAN/,
    );
    result.refusedProblems = R.problems(B).slice(before);
  }
  fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
  console.log(JSON.stringify(result, null, 1));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
