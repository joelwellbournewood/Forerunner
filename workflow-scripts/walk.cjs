// Review walk for w8g-github-work on bench rv-w8g-ghw (one home, stand-in GitHub, API cut).
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const REPO = "/home/user/Forerunner/.claude/worktrees/wf_a3771eea-0b7-2";
const R = require(path.join(REPO, "scripts/bench/recorder.cjs"));
const N = "rv-w8g-ghw";
const out = {};
const phase = process.argv[2] || "all";

const cut = (state) =>
  execFileSync("node", [path.join(REPO, "scripts/bench/cut.mjs"), N, "github", state], {
    stdio: "inherit",
  });

async function pressStart(page, projectId, label) {
  await page.goto(`${R.bench(N).uiUrl}/projects/${projectId}/summary`);
  await page.waitForSelector('[data-testid="start-session"]', { timeout: 30000 });
  await page.click('[data-testid="start-session"]');
  await page.waitForSelector('[data-testid="confirm-start-session"]', { timeout: 30000 });
  await page.waitForTimeout(1500);
  const disabled = await page.$eval('[data-testid="confirm-start-session"]', (b) => b.disabled);
  if (disabled) {
    const txt = await R.step(page, `${label}-start-dialog-disabled`);
    return { disabled: true, text: txt };
  }
  const before = await R.api(N, "GET", `/projects/${projectId}/sessions`);
  await page.click('[data-testid="confirm-start-session"]');
  const s = await R.until(
    async () => {
      const now = await R.api(N, "GET", `/projects/${projectId}/sessions`);
      const ids = new Set([...(before.working || []), ...(before.rows || [])].map((x) => x.id));
      const rows = [...(now.working || []), ...(now.rows || [])];
      return rows.find((x) => !ids.has(x.id)) || null;
    },
    60000,
    1000,
    "new session",
  );
  const sid = s.id || s.sessionId;
  await R.waitForSession(N, sid, 300000);
  return { sessionId: sid };
}

async function shots(page, projectId, label, taskId, opts = {}) {
  const ui = R.bench(N).uiUrl;
  await page.goto(`${ui}/projects/${projectId}/tasks`);
  await page.waitForSelector('[data-testid="task-row"]', { timeout: 30000 });
  await page.waitForTimeout(1500);
  out[`${label}-tasks`] = await R.step(page, `${label}-tasks`);
  if (taskId) {
    await page.goto(`${ui}/projects/${projectId}/tasks?task=${taskId}`);
    await page.waitForTimeout(2500);
    out[`${label}-drawer`] = await R.step(page, `${label}-drawer`);
  }
  await page.goto(`${ui}/projects/${projectId}/summary`);
  await page.waitForTimeout(2500);
  out[`${label}-overview`] = await R.step(page, `${label}-overview`);
  if (opts.sessionId) {
    await page.goto(`${ui}/sessions/${opts.sessionId}`);
    await page.waitForTimeout(2500);
    out[`${label}-session`] = await R.step(page, `${label}-session`);
  }
  await page.goto(`${ui}/inbox`);
  await page.waitForTimeout(2000);
  out[`${label}-inbox`] = await R.step(page, `${label}-inbox`);
  if (opts.narrow) {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`${ui}/projects/${projectId}/tasks`);
    await page.waitForTimeout(2000);
    out[`${label}-tasks-375`] = await R.step(page, `${label}-tasks-375`, { fullPage: true });
    if (taskId) {
      await page.goto(`${ui}/projects/${projectId}/tasks?task=${taskId}`);
      await page.waitForTimeout(2000);
      out[`${label}-drawer-375`] = await R.step(page, `${label}-drawer-375`, { fullPage: true });
    }
    await page.setViewportSize({ width: 1400, height: 900 });
  }
}

const costOf = async (projectId, taskId) => {
  const c = await R.api(N, "GET", `/costs?projectId=${projectId}`);
  return (c.byTask || []).find((b) => b.key === taskId)?.cost?.usdMicro ?? 0;
};
const rowOf = async (projectId, taskId) => {
  const rows = await R.api(N, "GET", `/projects/${projectId}/tasks`);
  const r = rows.find((t) => t.id === taskId);
  return r ? { status: r.status, label: r.display?.label, detail: r.display?.detail, actions: r.actions } : null;
};
const specialistCalls = (title) =>
  R.modelCalls(N).filter((c) => JSON.stringify(c).includes(title) && c.role === "specialist").length;

(async () => {
  const fs = require("node:fs");
  const stateFile = path.join(R.bench(N).home, "..", "walk-state.json");
  const st = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, "utf8")) : {};
  const { browser, page } = await R.openApp(N, { freshProfile: phase === "1" || phase === "all" });
  try {
    await page.waitForTimeout(2000);
    if ((await page.content()).includes("Set up later")) await R.skipSetup(page);
    if (phase === "1" || phase === "all") {
      const p = await R.api(N, "POST", "/projects", { name: "Team site", goal: "The team's site", repos: ["team/shared"] });
      st.p1 = p.id || p.project?.id;
      const t1 = await R.api(N, "POST", `/projects/${st.p1}/tasks`, { title: "Write the welcome note in welcome.md", outcome: "welcome.md says welcome", riskTier: 1, specialist: "coder" });
      st.t1 = t1.task?.id || t1.id;
      out.s1 = await pressStart(page, st.p1, "01");
      out.t1row = await rowOf(st.p1, st.t1);
      await shots(page, st.p1, "02-first", st.t1);
      // Cut the API, add the offline task, Start.
      cut("off");
      const t2 = await R.api(N, "POST", `/projects/${st.p1}/tasks`, { title: "Write the offline note in offline.md", outcome: "offline.md holds one line", riskTier: 1, specialist: "coder" });
      st.t2 = t2.task?.id || t2.id;
      out.s2 = await pressStart(page, st.p1, "03");
      st.s2 = out.s2.sessionId;
      out.t2row = await rowOf(st.p1, st.t2);
      out.t2cost = await costOf(st.p1, st.t2);
      out.t2calls = specialistCalls("Write the offline note in offline.md");
      out.summary2 = (await R.api(N, "GET", `/projects/${st.p1}/summary`)).next;
      out.events2 = (await R.api(N, "GET", `/sessions/${st.s2}/events`)).filter((e) => e.audience === "person").map((e) => e.text);
      await shots(page, st.p1, "04-offline", st.t2, { sessionId: st.s2, narrow: true });
      fs.writeFileSync(stateFile, JSON.stringify(st));
    }
    if (phase === "2" || phase === "all") {
      cut("on");
      // B3 (routed to w8g-start-money): nothing else ready.
      out.s3 = await pressStart(page, st.p1, "05-back-nothing-else");
      const t3 = await R.api(N, "POST", `/projects/${st.p1}/tasks`, { title: "Write the team list in team.md", outcome: "team.md lists the team", riskTier: 1, specialist: "coder" });
      st.t3 = t3.task?.id || t3.id;
      out.s4 = await pressStart(page, st.p1, "06");
      out.events4 = (await R.api(N, "GET", `/sessions/${out.s4.sessionId}/events`)).filter((e) => e.audience === "person").map((e) => e.text);
      out.t2rowAfter = await rowOf(st.p1, st.t2);
      out.t2costAfter = await costOf(st.p1, st.t2);
      out.t2callsAfter = specialistCalls("Write the offline note in offline.md");
      out.summary4 = (await R.api(N, "GET", `/projects/${st.p1}/summary`)).next;
      await shots(page, st.p1, "07-back", st.t2, { sessionId: out.s4.sessionId });
      fs.writeFileSync(stateFile, JSON.stringify(st));
    }
    if (phase === "3" || phase === "all") {
      // A project never run here (team/empty): cut, add a task, Start.
      const p2 = await R.api(N, "POST", "/projects", { name: "Notes site", goal: "Notes for the team", repos: ["team/empty"] });
      st.p2 = p2.id || p2.project?.id;
      const t4 = await R.api(N, "POST", `/projects/${st.p2}/tasks`, { title: "Write the notes page in notes.md", outcome: "notes.md holds the notes", riskTier: 1, specialist: "coder" });
      st.t4 = t4.task?.id || t4.id;
      cut("off");
      out.s5 = await pressStart(page, st.p2, "08");
      out.t4row = await rowOf(st.p2, st.t4);
      out.t4cost = await costOf(st.p2, st.t4);
      out.events5 = (await R.api(N, "GET", `/sessions/${out.s5.sessionId}/events`)).filter((e) => e.audience === "person").map((e) => e.text);
      out.summary5 = await R.api(N, "GET", `/projects/${st.p2}/summary`);
      out.session5 = await R.api(N, "GET", `/sessions/${out.s5.sessionId}`);
      await shots(page, st.p2, "09-cannot-begin", st.t4, { sessionId: out.s5.sessionId, narrow: true });
      // Press Start again while still cut: does it stay waiting, nothing spent?
      out.s6 = await pressStart(page, st.p2, "10-again-cut");
      out.t4rowAgain = await rowOf(st.p2, st.t4);
      cut("on");
      out.s7 = await pressStart(page, st.p2, "11-back");
      out.t4rowBack = await rowOf(st.p2, st.t4);
      await shots(page, st.p2, "12-notes-back", st.t4, { sessionId: out.s7.sessionId });
      fs.writeFileSync(stateFile, JSON.stringify(st));
    }
  } finally {
    fs.writeFileSync(path.join(R.bench(N).home, "..", `walk-${phase}.json`), JSON.stringify(out, null, 1));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
