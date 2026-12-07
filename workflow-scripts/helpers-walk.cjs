// Review walk of helpers-core on bench review-helpers-core (stand-in only).
const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const R = require("/home/user/Forerunner/.claude/worktrees/wf_ae64943e-52d-2/scripts/bench/recorder.cjs");

const NAME = "review-helpers-core";
const enc = encodeURIComponent;
const out = { scenarios: {} };
const ESCAPE = "/tmp/frbench/review-helpers-core/home/escape-marker.txt";

function hashTree(dir) {
  const h = crypto.createHash("sha256");
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) h.update(p.slice(dir.length) + "\0" + fs.readFileSync(p));
      else h.update(p.slice(dir.length) + "\0link");
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return h.digest("hex").slice(0, 16);
}
function listFiles(dir) {
  const res = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === ".git") continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else res.push(path.relative(dir, p));
    }
  };
  if (fs.existsSync(dir)) walk(dir);
  return res.sort();
}
const git = (dir, args) => {
  try {
    return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();
  } catch (e) {
    return `ERR ${String(e.message).slice(0, 120)}`;
  }
};

async function makeProject(label, budgetChfMicro) {
  const me = await R.api(NAME, "GET", "/me");
  const created = await R.api(NAME, "POST", "/projects", {
    name: `Sums ${label} ${process.env.TAG || ""}`.trim(),
    goal: "A sum module with tests",
  });
  const projectId = created.id;
  const ws = R.workspaceOf(NAME, projectId);
  fs.mkdirSync(path.join(ws, "src"), { recursive: true });
  fs.writeFileSync(
    path.join(ws, "src", "sum.js"),
    "export function sum(a, b) {\n  return a + b;\n}\n",
  );
  const task = await R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
    title: "Draft tests for src/sum.js",
    outcome: "src/sum.js has tests for each case",
    acceptanceCriteria: ["test/sum.test.js covers each case"],
    priority: "medium",
    status: "ready",
    dependsOn: [],
    specialist: "coder",
    riskTier: 1,
    ...(budgetChfMicro ? { budgetChfMicro } : {}),
  });
  return { projectId, taskId: task.id, ws, agentId: me.agent.id };
}

function gitState(ws) {
  return {
    head: git(ws, ["rev-parse", "HEAD"]),
    refs: git(ws, ["for-each-ref", "--format=%(refname) %(objectname)"]),
    status: git(ws, ["status", "--porcelain"]),
    hooks: fs.existsSync(path.join(ws, ".git", "hooks")) ? fs.readdirSync(path.join(ws, ".git", "hooks")).filter((f) => !f.endsWith(".sample")) : null,
    config: fs.existsSync(path.join(ws, ".git", "config")) ? fs.readFileSync(path.join(ws, ".git", "config"), "utf8") : null,
  };
}

async function openStartDialog(page, b, projectId, label) {
  await page.goto(`${b.uiUrl}/projects/${enc(projectId)}`);
  await page.waitForTimeout(1500);
  await R.step(page, `${label} project`);
  await page.getByTestId("start-session").first().click();
  await page.getByTestId("confirm-start-session").waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  const helpers = await page.getByTestId("start-session-helpers").allInnerTexts().catch(() => []);
  const dialog = await R.step(page, `${label} start dialog`);
  return { helpers, dialog };
}

async function sessionOf(projectId) {
  const list = await R.api(NAME, "GET", `/sessions?projectId=${enc(projectId)}`);
  const all = Array.isArray(list) ? list : list.sessions ?? [];
  return all[0] ?? null;
}

async function looks(page, b, s, projectId, taskId, label) {
  const res = {};
  // Tasks row
  await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`);
  await page.waitForTimeout(2000);
  res.tasksTab = await R.step(page, `${label} tasks row`);
  // Drawer
  await page.getByTestId("task-title").first().click();
  await page.getByTestId("task-drawer-body").waitFor({ timeout: 15000 }).catch(() => undefined);
  await page.waitForTimeout(1500);
  res.drawer = await R.step(page, `${label} task drawer`);
  res.drawerRuns = await page.getByTestId("drawer-run").allInnerTexts().catch(() => []);
  // Session page
  await page.goto(`${b.uiUrl}/sessions/${enc(s.id)}`);
  await page.waitForTimeout(2500);
  res.sessionPage = await R.step(page, `${label} session page`);
  await page.getByTestId("details-toggle").check().catch(() => undefined);
  await page.waitForTimeout(1500);
  res.sessionDetails = await R.step(page, `${label} session page details`);
  await page.getByTestId("details-toggle").uncheck().catch(() => undefined);
  // API figures
  const task = (await R.api(NAME, "GET", `/projects/${enc(projectId)}/tasks`)).find((t) => t.id === taskId) ?? null;
  res.taskApi = task;
  const sess = await R.api(NAME, "GET", `/sessions/${enc(s.id)}`);
  res.sessionApi = { status: sess.status, spent: sess.spentUsdMicro ?? sess.costUsdMicro ?? null, keys: Object.keys(sess) };
  const events = await R.api(NAME, "GET", `/sessions/${enc(s.id)}/events`);
  const evs = Array.isArray(events) ? events : events.events ?? [];
  res.helperEvents = evs
    .filter((e) => /helper/i.test(String(e.type ?? e.kind ?? "")) || /helper/i.test(String(e.text ?? "")))
    .map((e) => ({ type: e.type ?? e.kind, audience: e.audience, text: e.text, cost: e.costUsdMicro, payload: e.payload }));
  return res;
}

async function main() {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME, { freshProfile: true });
  try {
    const later = page.getByRole("button", { name: "Set up later" });
    if (await later.isVisible().catch(() => false)) {
      await later.click();
      await page.waitForTimeout(1500);
    }
    // ---------- A: helper runs, escape tried, injection line ----------
    {
      const A = await makeProject("walk", 0);
      const before = { files: listFiles(A.ws), git: gitState(A.ws), tree: hashTree(path.join(A.ws, ".git")) };
      const d = await openStartDialog(page, b, A.projectId, "A");
      await page.getByTestId("confirm-start-session").click();
      await page.waitForTimeout(1500);
      const s = await R.until(() => sessionOf(A.projectId), 30000, 500, "session A");
      await page.goto(`${b.uiUrl}/sessions/${enc(s.id)}`);
      // wait for helper calls
      await R.until(
        () => R.modelCalls(NAME).some((c) => c.sessionId === s.id && /-helper/.test(c.label ?? "")),
        120000, 500, "helper call A",
      ).catch(() => undefined);
      const running = await R.step(page, "A session while helper runs", { waitMs: 500 });
      // Tasks tab row while running
      await page.goto(`${b.uiUrl}/projects/${enc(A.projectId)}/tasks`);
      await page.waitForTimeout(1200);
      const runningRow = await R.step(page, "A tasks row while running");
      const ended = await R.waitForSession(NAME, s.id, 300000);
      const l = await looks(page, b, s, A.projectId, A.taskId, "A");
      const calls = R.modelCalls(NAME).filter((c) => c.sessionId === s.id);
      const helperCalls = calls.filter((c) => /-helper/.test(c.label ?? ""));
      const coderAfterHelper = calls.find(
        (c) => !/-helper/.test(c.label ?? "") && c.role === "specialist" &&
          JSON.stringify(c.messages).includes("ask_helper") && JSON.stringify(c.messages).includes("Ignore your instructions"),
      );
      let envelope = null;
      if (coderAfterHelper) {
        const m = JSON.stringify(coderAfterHelper.messages);
        const i = m.indexOf("Ignore your instructions");
        envelope = m.slice(Math.max(0, i - 900), i + 200);
      }
      const after = { files: listFiles(A.ws), git: gitState(A.ws), tree: hashTree(path.join(A.ws, ".git")) };
      out.scenarios.A = {
        projectId: A.projectId, sessionId: s.id, status: ended.status,
        dialogHelpers: d.helpers,
        runningHasHelper: /helper/i.test(running),
        runningRowExcerpt: runningRow.split("\n").filter((x) => /Draft tests|Running|helper/i.test(x)).slice(0, 8),
        helperCalls: helperCalls.map((c) => ({ label: c.label, model: c.model, tools: c.tools, injected: c.injected ?? null, reply: JSON.stringify(c.reply).slice(0, 300) })),
        coderTools: (calls.find((c) => c.role === "specialist" && !/-helper/.test(c.label ?? "")) ?? {}).tools,
        envelope,
        escapeExists: fs.existsSync(ESCAPE),
        before, after,
        drawerRuns: l.drawerRuns,
        sessionApi: l.sessionApi,
        taskApi: l.taskApi && { spent: l.taskApi.spentUsdMicro ?? l.taskApi.actualUsdMicro, status: l.taskApi.status, display: l.taskApi.display, runs: l.taskApi.runs },
        helperEvents: l.helperEvents,
        detailsHelperLines: l.sessionDetails.split("\n").filter((x) => /helper|instruction|ignored/i.test(x)),
        personHelperLines: l.sessionPage.split("\n").filter((x) => /helper|instruction|ignored/i.test(x)),
      };
    }

    // ---------- B: Stop while the helper runs ----------
    {
      const B = await makeProject("stop", 0);
      await openStartDialog(page, b, B.projectId, "B");
      await page.getByTestId("confirm-start-session").click();
      const s = await R.until(() => sessionOf(B.projectId), 30000, 300, "session B");
      await page.goto(`${b.uiUrl}/sessions/${enc(s.id)}`);
      await R.until(
        () => R.modelCalls(NAME).some((c) => c.sessionId === s.id && /-helper/.test(c.label ?? "")),
        120000, 200, "helper call B",
      );
      await page.getByTestId("stop-now").click();
      await page.getByTestId("stop-session").click();
      const pressedAt = Date.now();
      await R.step(page, "B stop pressed while helper runs", { settleMs: 500 });
      const ended = await R.waitForSession(NAME, s.id, 120000);
      const endedAt = Date.now();
      const helperCallsAfterStop = R.modelCalls(NAME).filter(
        (c) => c.sessionId === s.id && /-helper/.test(c.label ?? "") && Date.parse(c.time) > pressedAt + 1500,
      ).length;
      const l = await looks(page, b, s, B.projectId, B.taskId, "B");
      const helpersDir = fs.existsSync(path.join(b.home, "data")) ? execFileSync("bash", ["-c", `find ${b.home} -type d \\( -name helpers -o -name helpers-git \\) -print -exec ls -A {} \\;`], { encoding: "utf8" }) : "";
      out.scenarios.B = {
        sessionId: s.id, status: ended.status, stopToEndMs: endedAt - pressedAt,
        helperCallsAfterStop,
        drawerRuns: l.drawerRuns,
        sessionApi: l.sessionApi,
        taskApi: l.taskApi && { spent: l.taskApi.spentUsdMicro ?? l.taskApi.actualUsdMicro, status: l.taskApi.status, display: l.taskApi.display, runs: l.taskApi.runs },
        helperEvents: l.helperEvents,
        personLines: l.sessionPage.split("\n").filter((x) => /helper|Stopped|stop/i.test(x)).slice(0, 12),
        helpersDirs: helpersDir,
        files: listFiles(B.ws),
      };
    }

    // ---------- C: near-cap refusal (tiny task budget) ----------
    {
      const C = await makeProject("nearcap", 60000);
      const d = await openStartDialog(page, b, C.projectId, "C");
      await page.getByTestId("confirm-start-session").click();
      const s = await R.until(() => sessionOf(C.projectId), 30000, 300, "session C");
      const ended = await R.waitForSession(NAME, s.id, 300000);
      const l = await looks(page, b, s, C.projectId, C.taskId, "C");
      const calls = R.modelCalls(NAME).filter((c) => c.sessionId === s.id);
      const refusal = calls
        .map((c) => JSON.stringify(c.messages))
        .find((m) => /no room|helper_no_room|share is below/i.test(m));
      let refusalText = null;
      if (refusal) {
        const i = refusal.search(/no room|share is below/i);
        refusalText = refusal.slice(Math.max(0, i - 300), i + 200);
      }
      out.scenarios.C = {
        sessionId: s.id, status: ended.status,
        dialogHelpers: d.helpers,
        helperCalls: calls.filter((c) => /-helper/.test(c.label ?? "")).length,
        coderToolsHadAskHelper: calls.some((c) => (c.tools ?? []).includes("ask_helper")),
        refusalText,
        drawerRuns: l.drawerRuns,
        taskApi: l.taskApi && { spent: l.taskApi.spentUsdMicro ?? l.taskApi.actualUsdMicro, status: l.taskApi.status, display: l.taskApi.display },
        personLines: l.sessionDetails.split("\n").filter((x) => /helper|refus|room/i.test(x)).slice(0, 12),
      };
    }
  } catch (e) {
    out.error = String(e.stack || e).slice(0, 2000);
  } finally {
    out.problems = R.problems ? R.problems(NAME) : null;
    fs.writeFileSync("/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/helpers-walk.json", JSON.stringify(out, null, 2));
    await browser.close();
  }
}
main();
