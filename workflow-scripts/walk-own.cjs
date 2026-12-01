// w8g-own-devices bench walk: two homes of one person on one store (A made the data; B is bound
// to it by FORERUNNER_STATE_URL and FORERUNNER_HUMAN). Usage: node walk-own.cjs <repo> <A> <B> <phase>
// phase "devices": Settings > Devices on A with both rows.
// phase "gone": B's held session, B killed hard, its last sign set 40 minutes back; A's run bar,
//   Stop menu, Stop now and the Sessions tab.
const path = require("node:path");
const fs = require("node:fs");
const [repo, A, B, phase] = process.argv.slice(2);
const R = require(path.join(repo, "scripts/bench/recorder.cjs"));

async function main() {
  if (phase === "devices") {
    const { browser, page } = await R.openApp(A, { path: "/settings" });
    await R.skipSetup(page).catch(() => undefined);
    await page.goto(`${R.bench(A).uiUrl}/settings`);
    await page.waitForTimeout(1500);
    await page.getByTestId("settings-advanced-summary").click();
    await page.waitForTimeout(1500);
    const devices = page.getByTestId("device-row").first();
    await devices.scrollIntoViewIfNeeded().catch(() => undefined);
    const text = await R.step(page, "devices-two-rows-one-name");
    console.log(JSON.stringify({ devicesText: text.split("\n").filter((l) => /Forerunner|vm|this device|Desktop/.test(l)) }));
    await browser.close();
    return;
  }
  if (phase === "gone") {
    const me = await R.api(A, "GET", "/me");
    const project = await R.api(A, "POST", "/projects", { name: "Club site", goal: "Menus that work" });
    await R.api(A, "POST", `/projects/${project.id}/tasks`, {
      title: "Write the menu page in menu.md",
      outcome: "menu.md lists the dishes",
      riskTier: 1,
      specialist: "coder",
    });
    // B (its replies held 60 s each) starts a session on the shared project.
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
    // A, while B is seen: the run bar names B's session as working.
    const one = await R.openApp(A, { path: "/" });
    await R.skipSetup(one.page).catch(() => undefined);
    await one.page.goto(`${R.bench(A).uiUrl}/`);
    await one.page.waitForTimeout(2500);
    const live = await R.step(one.page, "run-bar-other-computer-seen");
    console.log(JSON.stringify({ live: live.split("\n").filter((l) => /Club site/.test(l)) }));
    await one.browser.close();
    // B's computer dies hard (crash, or asleep for good).
    const b = R.bench(B);
    for (const pid of Object.values(b.pids || {})) {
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
    const two = await R.openApp(A, { path: "/" });
    await two.page.goto(`${R.bench(A).uiUrl}/`);
    await two.page.waitForTimeout(2500);
    const gone = await R.step(two.page, "run-bar-other-computer-gone");
    await two.page.getByTestId("run-stop").first().click();
    await two.page.waitForTimeout(300);
    const menu = await R.step(two.page, "stop-menu-gone-stop-all-line");
    await two.page.getByTestId("run-stop-now").click();
    await two.page.getByTestId("run-stop-now-confirm").click();
    await two.page.waitForTimeout(1000);
    const stopNow = await R.step(two.page, "stop-now-gone-sentence");
    await two.page.goto(`${R.bench(A).uiUrl}/projects/${project.id}/sessions`);
    await two.page.waitForTimeout(2500);
    const sessions = await R.step(two.page, "sessions-tab-gone-row");
    const pick = (t, re) => t.split("\n").filter((l) => re.test(l));
    console.log(
      JSON.stringify(
        {
          gone: pick(gone, /Club site/),
          menu: pick(menu, /Stops|Stop/),
          stopNow: pick(stopNow, /other computer/),
          sessions: pick(sessions, /other computer|Club site/),
          api: (await R.api(A, "GET", "/running")).map((r) => [r.text, r.elsewhere]),
        },
        null,
        1,
      ),
    );
    await two.browser.close();
    fs.writeFileSync(path.join(R.bench(A).home, "..", "gone-session.txt"), sessionId);
    return;
  }
  if (phase === "refused") {
    const { browser, page } = await R.openApp(A, { path: "/" });
    await page.waitForTimeout(2500);
    const text = await R.step(page, "refused-screen-says-what-to-set");
    console.log(JSON.stringify({ refused: text.split("\n").filter((l) => /Forerunner data|FORERUNNER_HUMAN/.test(l)) }));
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
