// W8h-ghwd-recovery bench walk: the daemon ends hard while the critic reviews; the restart, the
// Start dialog's estimate, the next Start, the coder calls and GET /costs.
// Usage: node walk-recovery.cjs <repo> <bench> <out.json>
const path = require("node:path");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const [WT, N, OUT] = process.argv.slice(2);
const R = require(path.join(WT, "scripts/bench/recorder.cjs"));
const enc = encodeURIComponent;
const restart = (...extra) =>
  execFileSync("node", [`${WT}/scripts/bench/restart-daemon.mjs`, "--name", N, ...extra], {
    stdio: "inherit",
  });

async function shot(url, label) {
  const { browser, page } = await R.openApp(N, { path: "/" });
  await R.skipSetup(page).catch(() => undefined);
  await page.goto(`${R.bench(N).uiUrl}${url}`);
  await page.waitForTimeout(2500);
  const text = await R.step(page, label);
  await browser.close();
  return text;
}

(async () => {
  const result = {};
  try {
    restart("--env", "FORERUNNER_BENCH_CRITIC_DELAY_MS=8000", "--env", "FORERUNNER_BENCH_DELAY_MS=250");
    const site = await R.api(N, "POST", "/projects", { name: "Club site", goal: "A welcome page" });
    const TITLE = "Write the welcome note in welcome.md";
    await R.api(N, "POST", `/projects/${enc(site.id)}/tasks`, {
      title: TITLE,
      outcome: "welcome.md says welcome",
      riskTier: 1,
      specialist: "coder",
    });
    const coderCalls = () =>
      R.modelCalls(N, "specialist").filter((c) => JSON.stringify(c.messages || "").includes(TITLE)).length;
    const costs = async () =>
      ((await R.api(N, "GET", `/costs?projectId=${enc(site.id)}`)).bySpecialist || []).map((b) => [
        b.key,
        b.runs,
      ]);
    const started = await R.startSession(N, site.id);
    const sid = started.session ? started.session.id : started.sessionId;
    await R.until(
      async () => {
        const t = (await R.api(N, "GET", `/projects/${enc(site.id)}/tasks`)).find((x) => x.title === TITLE);
        return t && t.status === "in_review" ? true : null;
      },
      90_000,
      300,
      "the task in review",
    );
    result.coderCallsFirst = coderCalls();
    result.costsBefore = await costs();
    restart("--hard");
    await new Promise((r) => setTimeout(r, 3000));
    const after = (await R.api(N, "GET", `/projects/${enc(site.id)}/tasks`)).find((x) => x.title === TITLE);
    result.afterCrash = { status: after.status, label: after.display && after.display.label };
    result.firstSession = (await R.api(N, "GET", `/sessions/${enc(sid)}`)).summary;
    const check = await R.api(N, "GET", `/projects/${enc(site.id)}/start-check`);
    result.dialog = (check.runnable || []).map((r) => [r.title, r.estimate && r.estimate.chfMicro]);
    result.tasksShot = (await shot(`/projects/${site.id}/tasks`, "recovery-tasks-ready-after-hard-end"))
      .split("\n")
      .filter((l) => /welcome|Ready|CHF/.test(l));
    const again = await R.startSession(N, site.id);
    const sid2 = again.session ? again.session.id : again.sessionId;
    await R.waitForSession(N, sid2, 120_000);
    result.coderCallsAfterSecond = coderCalls();
    result.secondEvents = (await R.api(N, "GET", `/sessions/${enc(sid2)}/events`))
      .filter((e) => e.audience === "person")
      .map((e) => e.text);
    result.costsAfter = await costs();
    result.sessionShot = (await shot(`/sessions/${sid2}`, "recovery-second-session-reviews-only"))
      .split("\n")
      .filter((l) => /critic|coder|Session over|welcome/.test(l));
  } catch (e) {
    result.error = String(e && e.stack ? e.stack : e);
  } finally {
    fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
    console.log(JSON.stringify(result, null, 1));
  }
})();
