// Review walk B (w8i-redo-tests, W8g-jt2-closeerror): the nothing-new line on a project page,
// Close pressed while the background service is stopped, then again once it is back.
// Phase "make": the project and its nothing-new line. Phase "refused": press Close (daemon off).
// Phase "back": press Close again (daemon restarted).
"use strict";
const R = require("/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-19/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const NAME = "review-w8i-redo-tests";
const PHASE = process.argv[2];
const enc = encodeURIComponent;
const out = (s) => console.log(`[walk-b ${PHASE}] ${s}`);
const STATE = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/walk-b.json";
const BRIEF = "A one-page site for the kite club with the club's opening hours.";

(async () => {
  const { browser, page } = await R.openApp(NAME);
  const b = R.bench(NAME);
  const open = async (route) => {
    await page.goto(`${b.uiUrl}${route}`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
  };
  try {
    if (PHASE === "make") {
      const made = await R.createPlannedProject(NAME, { project: "Kite club", goal: "The club's site", brief: BRIEF });
      out(`tasks: ${JSON.stringify(made.tasks.map((t) => `${t.title}=${t.status}`))}`);
      await R.api(NAME, "POST", `/projects/${enc(made.projectId)}/intake`, { brief: BRIEF });
      const s = await R.until(
        async () => {
          const st = await R.api(NAME, "GET", `/projects/${enc(made.projectId)}/intake`);
          return st.state === "drafting" ? null : st;
        },
        90_000,
        1000,
        "the second intake",
      );
      out(`second intake: ${JSON.stringify({ state: s.state, note: s.note, closed: s.closed })}`);
      fs.writeFileSync(STATE, JSON.stringify({ projectId: made.projectId }));
      await open(`/projects/${enc(made.projectId)}`);
      const t = await R.step(page, "B1 project page with the nothing-new line");
      out(`banner shown: ${/Nothing new to plan/.test(t ?? "")}`);
    } else {
      const { projectId } = JSON.parse(fs.readFileSync(STATE, "utf8"));
      await open(`/projects/${enc(projectId)}`);
      if (PHASE === "refused") {
        // Open while the service still answered, then the service went away (stopped before
        // this phase): the page may show its own offline state; press Close on the line.
        const banner = page.getByTestId("intake-banner");
        const shown = await banner.isVisible().catch(() => false);
        out(`banner visible with the service off: ${shown}`);
        await R.step(page, "B2 project page, service off");
        if (shown) {
          await banner.getByRole("button", { name: "Close" }).click();
          await page.waitForTimeout(1500);
          const err = await page.getByTestId("intake-close-error").innerText().catch(() => "(none)");
          out(`close error: ${err}`);
          await R.step(page, "B3 Close pressed, service off");
        }
      } else if (PHASE === "refused-live") {
        // The page is open while the service answers; the caller stops the service while
        // this phase waits, then it presses Close.
        const banner = page.getByTestId("intake-banner");
        out(`banner visible: ${await banner.isVisible().catch(() => false)}`);
        fs.writeFileSync(`${STATE}.ready`, "1");
        await R.until(async () => (fs.existsSync(`${STATE}.stopped`) ? true : null), 120_000, 500, "the stop");
        await page.waitForTimeout(500);
        await R.step(page, "B2 project page open, service just stopped");
        await banner.getByRole("button", { name: "Close" }).click();
        await page.waitForTimeout(2000);
        const err = await page.getByTestId("intake-close-error").innerText().catch(() => "(none)");
        out(`close error: ${err}`);
        out(`banner still there: ${await banner.isVisible().catch(() => false)}`);
        await R.step(page, "B3 Close pressed while the service is stopped");
        fs.writeFileSync(`${STATE}.pressed`, "1");
        await R.until(async () => (fs.existsSync(`${STATE}.back`) ? true : null), 180_000, 500, "the restart");
        await R.reconnect(page, NAME).catch(() => undefined);
        await page.waitForTimeout(3000);
        const still = await banner.isVisible().catch(() => false);
        out(`after restart, banner visible: ${still}`);
        await R.step(page, "B4 service back, before pressing Close again");
        if (still) {
          await banner.getByRole("button", { name: "Close" }).click();
          await page.waitForTimeout(2000);
        }
        out(`after second Close, banner visible: ${await banner.isVisible().catch(() => false)}`);
        out(`error words left: ${await page.getByTestId("intake-close-error").isVisible().catch(() => false)}`);
        await R.step(page, "B5 Close pressed again, service back");
      }
    }
  } catch (e) {
    out(`error: ${e?.stack ?? e}`);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
