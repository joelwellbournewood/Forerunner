// Review of w8h-own-devices-rest: a hard end while the critic reviews, then the next Start, as a person.
// Usage: node rv-recovery.cjs <repo> <bench>
const path = require("node:path");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const [repo, N] = process.argv.slice(2);
const R = require(path.join(repo, "scripts/bench/recorder.cjs"));
const OUT = "/tmp/frbench/review-w8h-own-devices-rest/steps/rv-recovery-result.json";
const enc = encodeURIComponent;
const TITLE = "Write the welcome note in welcome.md";
const restart = (...extra) =>
  execFileSync("node", [path.join(repo, "scripts/bench/restart-daemon.mjs"), "--name", N, ...extra], {
    stdio: "inherit",
  });

(async () => {
  const result = {};
  let app;
  try {
    app = await R.openApp(N, { path: "/" });
    const { page } = app;
    await R.skipSetup(page);
    const project = await R.api(N, "POST", "/projects", { name: "Bakery notes", goal: "A welcome note" });
    result.projectId = project.id;
    await R.api(N, "POST", `/projects/${enc(project.id)}/tasks`, {
      title: TITLE,
      outcome: "welcome.md says welcome",
      acceptanceCriteria: [],
      riskTier: 1,
      priority: "medium",
      status: "ready",
      specialist: "coder",
    });
    const coderCalls = () =>
      R.modelCalls(N, "specialist").filter((c) => JSON.stringify(c.messages || "").includes(TITLE)).length;
    const criticCalls = () =>
      R.modelCalls(N, "critic").filter((c) => JSON.stringify(c.messages || "").includes(TITLE)).length;
    await page.goto(`${R.bench(N).uiUrl}/projects/${enc(project.id)}`);
    await page.getByTestId("start-session").first().click();
    await page.getByTestId("confirm-start-session").waitFor({ timeout: 20_000 });
    await page.waitForTimeout(1500);
    result.dialog1 = await R.step(page, "rv1-start-dialog-first");
    await page.getByTestId("confirm-start-session").click();
    // The session page opens or the overview shows the bar; find the session.
    const sid = await R.until(
      async () => {
        const list = await R.api(N, "GET", `/sessions?projectId=${enc(project.id)}`);
        return list[0]?.id ?? null;
      },
      30_000,
      500,
      "the first session",
    );
    result.firstSession = sid;
    await R.until(
      async () => {
        const evs = await R.api(N, "GET", `/sessions/${enc(sid)}/events`);
        return evs.some((e) => e.type === "critic.review_started") ? true : null;
      },
      120_000,
      300,
      "the critic's review under way",
    );
    await page.goto(`${R.bench(N).uiUrl}/sessions/${enc(sid)}`);
    await page.waitForTimeout(1500);
    result.reviewing = await R.step(page, "rv2-first-session-critic-reviewing");
    result.coderCallsFirst = coderCalls();
    result.criticCallsFirst = criticCalls();
    const costs1 = await R.api(N, "GET", `/costs?projectId=${enc(project.id)}`);
    result.costsFirst = costs1.bySpecialist;
    await app.browser.close();
    app = null;

    // The hard end (a killed process), then Forerunner starts again.
    restart("--hard");
    app = await R.openApp(N, { path: `/projects/${enc(project.id)}/tasks` });
    const p2 = app.page;
    await p2.waitForTimeout(2500);
    const task = (await R.api(N, "GET", `/projects/${enc(project.id)}/tasks`)).find((t) => t.title === TITLE);
    result.afterCrash = { status: task.status, label: task.display?.label, attempt: task.attempt };
    result.tasksAfter = await R.step(p2, "rv3-tasks-after-hard-end");
    result.firstSummary = (await R.api(N, "GET", `/sessions/${enc(sid)}`)).summary;
    await p2.goto(`${R.bench(N).uiUrl}/sessions/${enc(sid)}`);
    await p2.waitForTimeout(1500);
    result.firstSessionPage = await R.step(p2, "rv4-first-session-interrupted");
    const check = await R.api(N, "GET", `/projects/${enc(project.id)}/start-check`);
    result.startCheck = { ready: check.ready, runnable: check.runnable };
    await p2.goto(`${R.bench(N).uiUrl}/projects/${enc(project.id)}`);
    await p2.waitForTimeout(1500);
    await p2.getByTestId("start-session").first().click();
    await p2.getByTestId("confirm-start-session").waitFor({ timeout: 20_000 });
    await p2.waitForTimeout(1500);
    result.dialog2 = await R.step(p2, "rv5-start-dialog-after-hard-end");
    await p2.getByTestId("confirm-start-session").click();
    const sid2 = await R.until(
      async () => {
        const list = await R.api(N, "GET", `/sessions?projectId=${enc(project.id)}`);
        const s = list.find((x) => x.id !== sid);
        return s?.id ?? null;
      },
      30_000,
      500,
      "the second session",
    );
    result.secondSession = sid2;
    await R.waitForSession(N, sid2, 180_000);
    await p2.goto(`${R.bench(N).uiUrl}/sessions/${enc(sid2)}`);
    await p2.waitForTimeout(2000);
    result.secondPage = await R.step(p2, "rv6-second-session-reviews-only");
    result.secondEvents = (await R.api(N, "GET", `/sessions/${enc(sid2)}/events`))
      .filter((e) => e.audience === "person")
      .map((e) => e.text);
    result.coderCallsAfter = coderCalls();
    result.criticCallsAfter = criticCalls();
    const costs2 = await R.api(N, "GET", `/costs?projectId=${enc(project.id)}`);
    result.costsAfter = costs2.bySpecialist;
    const t2 = (await R.api(N, "GET", `/projects/${enc(project.id)}/tasks`)).find((t) => t.title === TITLE);
    result.final = { status: t2.status, label: t2.display?.label };
    await p2.goto(`${R.bench(N).uiUrl}/costs`);
    await p2.waitForTimeout(2000);
    result.costsPage = await R.step(p2, "rv7-costs-page");
    result.problems = R.problems(N).length;
  } catch (e) {
    result.error = String(e && e.stack ? e.stack : e);
  } finally {
    fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
    if (app) await app.browser.close().catch(() => undefined);
  }
})();
