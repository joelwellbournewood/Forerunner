// Merge sk-stopfix: the stop walk and the unreadable-repository skills panel, on a bench started
// with --provider bench --githost <port> (stand-in model, stand-in GitHub).
//   node stop-walk.cjs <bench> <out.json>
// Case 1: Stop now on the run bar's row in the session's first second (nothing held).
// Case 2: Stop all at once on another start (nothing held).
// Case 3: Stop after this task while the session reads its skills: this bench's own proxy to the
//         stand-in GitHub is frozen by its recorded PID (SIGSTOP) right after POST /sessions
//         answers, so the skills read waits; it is let go (SIGCONT) after the press.
// Case 4: a project whose repository cannot be read (GitHub cut for this home with cut.mjs before
//         the first look at Extensions, Skills): the panel says why, never "No skills yet".
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const R = require("/home/user/Forerunner/scripts/bench/recorder.cjs");

const NAME = process.argv[2] || "merge-sk-walk";
const OUT = process.argv[3] || path.join(process.cwd(), "stop-walk.json");
const enc = encodeURIComponent;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const result = { bench: NAME, startedAt: new Date().toISOString(), checks: [], cases: {} };
const save = () => fs.writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
function check(name, ok, detail) {
  result.checks.push({ name, ok: !!ok, detail: detail ?? null });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` :: ${detail}` : ""}`);
  save();
}

const b0 = R.bench(NAME);
const benchDir = path.dirname(b0.home);
const REPO = "bench/seeded";
const REPO2 = "bench/empty";
function bare(repo) {
  const p = path.join(benchDir, "githost", ...repo.split("/"));
  return fs.existsSync(p) ? p : `${p}.git`;
}
function refs(repo) {
  return execFileSync("git", ["--git-dir", bare(repo), "for-each-ref", "--format=%(refname) %(objectname)"], {
    encoding: "utf8",
  })
    .trim()
    .split("\n")
    .filter(Boolean)
    .sort();
}
function ghLines() {
  const f = path.join(benchDir, "githost-requests.jsonl");
  if (!fs.existsSync(f)) return [];
  return fs
    .readFileSync(f, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}
const pushesSince = (n) => ghLines().slice(n).filter((r) => /receive-pack/.test(r.path ?? ""));
const writesSince = (n) =>
  ghLines()
    .slice(n)
    .filter((r) => ["POST", "PATCH", "PUT", "DELETE"].includes(r.method) && !/upload-pack/.test(r.path ?? ""));
const callsOf = (sid) => R.modelCalls(NAME).filter((c) => c.sessionId === sid).length;

async function sessionEnd(sid, taskId, projectId) {
  const s = await R.waitForSession(NAME, sid, 180_000);
  const events = await R.api(NAME, "GET", `/sessions/${enc(sid)}/events`);
  const list = Array.isArray(events) ? events : (events.events ?? []);
  const task = (await R.api(NAME, "GET", `/projects/${enc(projectId)}/tasks`)).find((t) => t.id === taskId);
  return {
    status: s.status,
    statusText: s.statusText,
    task: task?.status ?? null,
    types: list.map((e) => e.type),
    personLines: list.filter((e) => e.audience === "person").map((e) => e.text),
  };
}

async function runEntryFor(page, timeout = 5000) {
  const btn = page.locator('[data-testid="run-stop"]').first();
  await btn.waitFor({ state: "visible", timeout });
  return btn;
}

async function newTask(projectId, title) {
  return R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
    title,
    outcome: "NOTES.md says what changed",
    acceptanceCriteria: ["NOTES.md exists"],
    priority: "medium",
    status: "ready",
    dependsOn: [],
    specialist: "coder",
    riskTier: 1,
  });
}

async function main() {
  const { browser, page } = await R.openApp(NAME, { freshProfile: true });
  try {
    if (page.url().includes("/setup")) await R.skipSetup(page).catch(() => undefined);
    const project = await R.api(NAME, "POST", "/projects", {
      name: "Stop walk",
      goal: "Notes for the stop walk",
      repos: [REPO],
    });
    result.project = project.id;
    const task = await newTask(project.id, "Write the notes in NOTES.md");
    result.task = task.id;
    await page.goto(`${b0.uiUrl}/projects/${enc(project.id)}`);
    await page.waitForTimeout(2000);
    await R.step(page, "skstop 0 project ready");

    // Case 1: Stop on the row in its first second.
    {
      const c = {};
      const refs0 = refs(REPO);
      const gh0 = ghLines().length;
      const started = await R.startSession(NAME, project.id, "stop walk: Stop on the row");
      const tAnswer = Date.now();
      const sid = started.session?.id;
      c.session = sid;
      c.startResult = started.result;
      const btn = await runEntryFor(page);
      await btn.click();
      await page.getByTestId("run-stop-now").click();
      const respP = page.waitForResponse((r) => r.url().includes(`/sessions/${enc(sid)}/stop`) && r.request().method() === "POST", { timeout: 10_000 });
      await page.getByTestId("run-stop-now-confirm").click();
      const tPress = Date.now();
      c.pressAfterMs = tPress - tAnswer;
      c.callsAtPress = callsOf(sid);
      const resp = await respP;
      const answer = await resp.json().catch(() => null);
      c.answer = { status: answer?.status, statusText: answer?.statusText };
      await R.step(page, "skstop 1 after Stop now");
      const end = await sessionEnd(sid, task.id, project.id);
      Object.assign(c, end);
      c.callsAtEnd = callsOf(sid);
      c.pushes = pushesSince(gh0).length;
      c.githubWrites = writesSince(gh0).map((r) => `${r.method} ${r.path}`);
      c.refsUnchanged = JSON.stringify(refs(REPO)) === JSON.stringify(refs0);
      await page.goto(`${b0.uiUrl}/sessions/${enc(sid)}`);
      await page.waitForTimeout(2000);
      c.pageStatus = await page.getByTestId("session-status").first().textContent().catch(() => null);
      await R.step(page, "skstop 1 session page");
      result.cases.rowStop = c;
      check("case 1: pressed within the first second of the start's answer", c.pressAfterMs <= 1000, `${c.pressAfterMs} ms; ${c.callsAtPress} model calls at the press`);
      check("case 1: the Stop answer never says stopped while the run works", answer?.status !== "stopped" || c.callsAtEnd === c.callsAtPress, JSON.stringify(c.answer));
      check("case 1: ends 'Stopped by you'", end.statusText === "Stopped by you", `${end.status} / ${end.statusText}`);
      check("case 1: no task done (task Ready)", end.task === "ready", end.task);
      check("case 1: nothing pushed (no receive-pack, refs unchanged, no GitHub write)", c.pushes === 0 && c.refsUnchanged && c.githubWrites.length === 0, JSON.stringify({ pushes: c.pushes, writes: c.githubWrites }));
      check("case 1: no model call after the press", c.callsAtEnd === c.callsAtPress, `${c.callsAtPress} -> ${c.callsAtEnd}`);
    }

    // Case 2: Stop all at once on another start.
    {
      await page.goto(`${b0.uiUrl}/projects/${enc(project.id)}`);
      await page.waitForTimeout(1500);
      const c = {};
      const refs0 = refs(REPO);
      const gh0 = ghLines().length;
      const started = await R.startSession(NAME, project.id, "stop walk: Stop all");
      const tAnswer = Date.now();
      const sid = started.session?.id;
      c.session = sid;
      c.startResult = started.result;
      const btn = await runEntryFor(page);
      await btn.click();
      await page.getByTestId("kill-switch").click();
      const respP = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith("/kill") && r.request().method() === "POST", { timeout: 10_000 });
      await page.getByTestId("kill-confirm-stop").click();
      c.pressAfterMs = Date.now() - tAnswer;
      c.callsAtPress = callsOf(sid);
      const report = await (await respP).json().catch(() => null);
      c.report = report ? { killActive: report.killActive, stoppedRuns: report.stoppedRuns } : null;
      const end = await sessionEnd(sid, task.id, project.id);
      Object.assign(c, end);
      c.callsAtEnd = callsOf(sid);
      const state = await R.api(NAME, "GET", "/kill").catch((e) => ({ error: String(e) }));
      c.killState = { killActive: state.killActive, stoppedProjects: state.stoppedProjects };
      await page.waitForTimeout(1000);
      c.banner = await page.getByTestId("kill-banner").textContent().catch(() => null);
      c.bannerContinue = await page.getByTestId("kill-continue").isVisible().catch(() => false);
      await R.step(page, "skstop 2 Stop all banner");
      c.pushes = pushesSince(gh0).length;
      c.githubWrites = writesSince(gh0).map((r) => `${r.method} ${r.path}`);
      c.refsUnchanged = JSON.stringify(refs(REPO)) === JSON.stringify(refs0);
      check("case 2: pressed within the first second of the start's answer", c.pressAfterMs <= 1500, `${c.pressAfterMs} ms (menu + confirm); ${c.callsAtPress} model calls at the press`);
      check("case 2: Stop all counts the session (stoppedRuns 1)", c.report?.stoppedRuns === 1, JSON.stringify(c.report));
      check("case 2: the stopped bar's Continue names its project", Array.isArray(c.killState.stoppedProjects) && c.killState.stoppedProjects.includes(project.id) && c.bannerContinue, JSON.stringify({ ...c.killState, bannerContinue: c.bannerContinue }));
      check("case 2: ends 'Stopped: Stop all'", end.status === "killed" && end.statusText === "Stopped: Stop all", `${end.status} / ${end.statusText}`);
      check("case 2: no task done (task Ready)", end.task === "ready", end.task);
      check("case 2: nothing pushed", c.pushes === 0 && c.refsUnchanged && c.githubWrites.length === 0, JSON.stringify({ pushes: c.pushes, writes: c.githubWrites }));
      check("case 2: no model call after the press", c.callsAtEnd === c.callsAtPress, `${c.callsAtPress} -> ${c.callsAtEnd}`);
      // Allow sessions again (no start): the person's other button.
      const resumeP = page.waitForResponse((r) => r.url().includes("/kill/resume") && r.request().method() === "POST", { timeout: 10_000 });
      await page.getByTestId("kill-resume").click();
      const resumed = await (await resumeP).json().catch(() => null);
      c.resume = resumed ? { killActive: resumed.killActive, stoppedProjects: resumed.stoppedProjects } : null;
      check("case 2: Allow sessions again names the project it stopped", resumed?.killActive === false && (resumed?.stoppedProjects ?? []).includes(project.id), JSON.stringify(c.resume));
      result.cases.stopAll = c;
    }

    // Case 3: Stop after this task while the session reads its skills.
    {
      await page.goto(`${b0.uiUrl}/projects/${enc(project.id)}`);
      await page.waitForTimeout(1500);
      const c = {};
      const refs0 = refs(REPO);
      const gh0 = ghLines().length;
      const proxy = R.bench(NAME).pids?.githubProxy;
      if (!proxy) throw new Error("no GitHub proxy pid in bench.json");
      let frozen = false;
      try {
        const started = await R.startSession(NAME, project.id, "stop walk: Stop after this task");
        process.kill(proxy, "SIGSTOP");
        frozen = true;
        const tAnswer = Date.now();
        const sid = started.session?.id;
        c.session = sid;
        c.startResult = started.result;
        const btn = await runEntryFor(page);
        // The row says it reads the project's skills.
        await R.until(async () => /reads the project's skills/.test((await page.getByTestId("run-text").first().textContent().catch(() => "")) ?? ""), 8000, 200, "the row's skills line").catch(() => undefined);
        c.rowText = await page.getByTestId("run-text").first().textContent().catch(() => null);
        const evs = await R.api(NAME, "GET", `/sessions/${enc(sid)}/events`);
        c.typesAtPress = (Array.isArray(evs) ? evs : []).map((e) => e.type);
        await R.step(page, "skstop 3 reads the skills");
        await btn.click();
        await R.step(page, "skstop 3 stop menu");
        const respP = page.waitForResponse((r) => r.url().includes(`/sessions/${enc(sid)}/pause`) && r.request().method() === "POST", { timeout: 10_000 });
        await page.getByTestId("run-stop-after").click();
        c.pressAfterMs = Date.now() - tAnswer;
        c.callsAtPress = callsOf(sid);
        const answer = await (await respP).json().catch(() => null);
        c.answer = { status: answer?.status, statusText: answer?.statusText };
        await sleep(1500);
        process.kill(proxy, "SIGCONT");
        frozen = false;
        const end = await sessionEnd(sid, task.id, project.id);
        Object.assign(c, end);
        c.callsAtEnd = callsOf(sid);
        c.pushes = pushesSince(gh0).length;
        c.githubWrites = writesSince(gh0).map((r) => `${r.method} ${r.path}`);
        c.refsUnchanged = JSON.stringify(refs(REPO)) === JSON.stringify(refs0);
        await page.goto(`${b0.uiUrl}/sessions/${enc(sid)}`);
        await page.waitForTimeout(2000);
        await R.step(page, "skstop 3 session page");
        check("case 3: the press came while the session read its skills", c.typesAtPress.includes("session.skills_reading") && !c.typesAtPress.includes("session.skills_read") && /reads the project's skills/.test(c.rowText ?? ""), JSON.stringify({ row: c.rowText, types: c.typesAtPress.slice(-4) }));
        check("case 3: the answer says Stopping after this task", /after this task/i.test(c.answer.statusText ?? "") || c.answer.status === "paused", JSON.stringify(c.answer));
        check("case 3: ends 'Stopped after the task, as asked'", end.statusText === "Stopped after the task, as asked", `${end.status} / ${end.statusText}`);
        check("case 3: the log counts the task not started", end.personLines.some((l) => /Stopped after the task, as asked: 1 not started\./.test(l ?? "")), JSON.stringify(end.personLines.slice(-4)));
        check("case 3: no task done (task Ready)", end.task === "ready", end.task);
        check("case 3: nothing pushed", c.pushes === 0 && c.refsUnchanged && c.githubWrites.length === 0, JSON.stringify({ pushes: c.pushes, writes: c.githubWrites }));
        check("case 3: no model call after the press", c.callsAtEnd === c.callsAtPress, `${c.callsAtPress} -> ${c.callsAtEnd}`);
      } finally {
        if (frozen) process.kill(proxy, "SIGCONT");
      }
      result.cases.stopAfter = c;
    }

    // Case 4: a project whose repository cannot be read.
    {
      const c = {};
      const p2 = await R.api(NAME, "POST", "/projects", { name: "Unreadable walk", goal: "Skills panel when GitHub is gone", repos: [REPO2] });
      c.project = p2.id;
      execFileSync("node", ["/home/user/Forerunner/scripts/bench/cut.mjs", NAME, "github", "off"], { stdio: "inherit" });
      try {
        await page.goto(`${b0.uiUrl}/extensions`);
        const group = page.locator(`[data-testid="skills-project"][data-project-id="${p2.id}"]`);
        await R.until(async () => (await group.getByTestId("skills-unreadable").count()) > 0, 60_000, 500, "the unreadable line").catch(() => undefined);
        await group.scrollIntoViewIfNeeded().catch(() => undefined);
        c.groupText = await group.textContent().catch(() => null);
        c.unreadable = await group.getByTestId("skills-unreadable").textContent().catch(() => null);
        c.reading = await group.getByTestId("skills-reading").textContent().catch(() => null);
        c.noneShown = await page.getByTestId("skills-none").isVisible().catch(() => false);
        c.noSkillsYetText = (await page.locator("body").textContent()).includes("No skills yet");
        const view = await R.api(NAME, "GET", "/skills");
        c.route = (view.unreadable ?? []).find((u) => u.projectId === p2.id) ?? null;
        await R.step(page, "skstop 4 skills panel unreadable");
        check("case 4: the panel says why the project's skills cannot be read", /cannot be read now: its repository could not be reached\./.test(c.unreadable ?? ""), c.unreadable);
        check("case 4: never 'No skills yet'", !c.noneShown && !c.noSkillsYetText, JSON.stringify({ noneShown: c.noneShown, text: c.noSkillsYetText }));
        check("case 4: GET /skills names the project under unreadable", !!c.route, JSON.stringify(c.route));
      } finally {
        execFileSync("node", ["/home/user/Forerunner/scripts/bench/cut.mjs", NAME, "github", "on"], { stdio: "inherit" });
      }
      await sleep(1500);
      await page.goto(`${b0.uiUrl}/extensions`);
      const group = page.locator(`[data-testid="skills-project"][data-project-id="${p2.id}"]`);
      await R.until(async () => (await group.getByTestId("skills-unreadable").count()) === 0, 60_000, 1000, "the line to go").catch(() => undefined);
      c.afterOn = {
        unreadable: await group.getByTestId("skills-unreadable").count(),
        noneShown: await page.getByTestId("skills-none").isVisible().catch(() => false),
      };
      await R.step(page, "skstop 4 skills panel after GitHub is back");
      check("case 4: once GitHub answers, the cannot-be-read line goes", c.afterOn.unreadable === 0, JSON.stringify(c.afterOn));
      result.cases.unreadable = c;
    }
  } finally {
    result.problems = R.problems(NAME);
    result.endedAt = new Date().toISOString();
    save();
    await browser.close().catch(() => undefined);
  }
}

main().then(
  () => {
    const failed = result.checks.filter((c) => !c.ok);
    console.log(`\n${result.checks.length - failed.length} of ${result.checks.length} checks passed`);
    process.exit(failed.length ? 1 : 0);
  },
  (e) => {
    result.error = String(e?.stack ?? e);
    save();
    console.error(e);
    process.exit(2);
  },
);
