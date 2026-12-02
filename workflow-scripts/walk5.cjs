// Review walk 5 (sibling check): the daemon ends hard while the critic reviews; the next Start.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-5/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const N = "review-w8h-github-words";
const WT = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-5";
const SP = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad";
const OUT = `${SP}/walk5-result.json`;
const enc = encodeURIComponent;
const restart = (...extra) =>
  execFileSync("node", [`${WT}/scripts/bench/restart-daemon.mjs`, "--name", N, ...extra], { stdio: "inherit" });

(async () => {
  const result = {};
  try {
    restart("--env", "FORERUNNER_BENCH_CRITIC_DELAY_MS=8000", "--env", "FORERUNNER_BENCH_DELAY_MS=250");
    const site = (await R.api(N, "GET", "/projects")).find((p) => p.name === "Club site");
    const TITLE = "Write the welcome note in welcome.md";
    await R.api(N, "POST", `/projects/${enc(site.id)}/tasks`, {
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
    restart("--hard");
    await new Promise((r) => setTimeout(r, 3000));
    const after = (await R.api(N, "GET", `/projects/${enc(site.id)}/tasks`)).find((x) => x.title === TITLE);
    result.afterCrash = { status: after.status, label: after.display && after.display.label };
    result.firstSession = (await R.api(N, "GET", `/sessions/${enc(sid)}`)).summary;
    const check = await R.api(N, "GET", `/projects/${enc(site.id)}/start-check`);
    result.startCheck = JSON.stringify(check).slice(0, 600);
    const again = await R.startSession(N, site.id);
    const sid2 = again.session ? again.session.id : again.sessionId;
    await R.waitForSession(N, sid2, 120_000);
    result.coderCallsAfterSecond = coderCalls();
    result.secondEvents = (await R.api(N, "GET", `/sessions/${enc(sid2)}/events`))
      .filter((e) => e.audience === "person")
      .map((e) => e.text);
  } catch (e) {
    result.error = String(e && e.stack ? e.stack : e);
  } finally {
    fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
  }
})();
