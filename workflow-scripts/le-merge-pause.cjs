// Merge live-early: the pause walk (W8j-stf-pauselevels) at the Advisor (0) and Assisted (1)
// levels, and the Skills panel's words under GitHub's secondary rate limit (W8j-stf-sourcewords).
//   node le-merge-pause.cjs <bench> <out.json>
// Pause: the bench's own proxy to the stand-in GitHub is frozen (SIGSTOP by its recorded pid)
// right after POST /sessions answers, so the session waits in its skills read ("reads the
// project's skills"); Stop after this task is pressed on the run bar's row, then the proxy is let
// go (SIGCONT).
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const R = require("/home/user/Forerunner/scripts/bench/recorder.cjs");

const NAME = process.argv[2] || "merge-le-walk";
const OUT = process.argv[3] || path.join(process.cwd(), "le-merge-pause.json");
const enc = encodeURIComponent;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const result = { bench: NAME, startedAt: new Date().toISOString(), checks: [], cases: {} };
const save = () => fs.writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
function check(name, ok, detail) {
  result.checks.push({ name, ok: !!ok, detail: detail ?? null });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` :: ${String(detail).slice(0, 600)}` : ""}`);
  save();
}
const b0 = R.bench(NAME);
const benchDir = path.dirname(b0.home);
const UI = b0.uiUrl;
const REPO = "bench/seeded";
const callsOf = (sid) => R.modelCalls(NAME).filter((c) => c.sessionId === sid).length;
/** A fresh repository on the stand-in GitHub (its own token, never printed): one per project. */
async function newRepo(name) {
  const info = JSON.parse(fs.readFileSync(path.join(benchDir, "githost.json"), "utf8"));
  const res = await fetch(`${info.url}/user/repos`, {
    method: "POST",
    headers: { authorization: `token ${info.token}`, accept: "application/vnd.github+json", "content-type": "application/json" },
    body: JSON.stringify({ name, private: true, auto_init: true }),
  });
  if (res.status !== 201 && res.status !== 422) throw new Error(`create ${name}: ${res.status}`);
  return `${info.login}/${name}`;
}

async function main() {
  const { browser, page } = await R.openApp(NAME, { freshProfile: true });
  try {
    if (page.url().includes("/setup")) await R.skipSetup(page).catch(() => undefined);
    for (const level of [0, 1]) {
      const c = { level };
      const project = await R.api(NAME, "POST", "/projects", {
        name: `Pause level ${level}`,
        goal: "A page that greets the visitor",
        repos: [await newRepo(`pause-level-${level}`)],
        autonomyLevel: level,
      });
      c.project = project.id;
      c.projectLevel = project.autonomyLevel ?? project.level ?? null;
      const task = await R.api(NAME, "POST", `/projects/${enc(project.id)}/tasks`, {
        title: "Create index.html",
        outcome: "index.html greets the visitor",
        priority: "medium",
        status: "ready",
        dependsOn: [],
        specialist: "coder",
        riskTier: 1,
      });
      const inbox0 = await R.api(NAME, "GET", "/inbox");
      const cards0 = (inbox0.requests ?? []).map((r) => r.id);
      const msgs0 = (inbox0.messages ?? []).map((m) => m.id);
      await page.goto(`${UI}/projects/${enc(project.id)}/summary`);
      await page.waitForTimeout(1500);
      const proxy = R.bench(NAME).pids?.githubProxy;
      if (!proxy) throw new Error("no GitHub proxy pid in bench.json");
      let frozen = false;
      try {
        const started = await R.startSession(NAME, project.id, `pause walk at level ${level}`);
        process.kill(proxy, "SIGSTOP");
        frozen = true;
        const sid = started.session?.id;
        c.session = sid;
        c.startResult = started.result;
        const btn = page.locator('[data-testid="run-stop"]').first();
        await btn.waitFor({ state: "visible", timeout: 8000 });
        await R.until(
          async () => /reads the project's skills|prepar/i.test((await page.getByTestId("run-text").first().textContent().catch(() => "")) ?? ""),
          8000,
          200,
          "the row's preparing line",
        ).catch(() => undefined);
        c.rowText = await page.getByTestId("run-text").first().textContent().catch(() => null);
        const evs = await R.api(NAME, "GET", `/sessions/${enc(sid)}/events`);
        c.typesAtPress = (Array.isArray(evs) ? evs : (evs.events ?? [])).map((e) => e.type);
        await R.step(page, `pause l${level} 1 preparing`);
        await btn.click();
        const respP = page.waitForResponse((r) => r.url().includes(`/sessions/${enc(sid)}/pause`) && r.request().method() === "POST", { timeout: 10_000 });
        await page.getByTestId("run-stop-after").click();
        c.callsAtPress = callsOf(sid);
        const answer = await (await respP).json().catch(() => null);
        c.answer = { status: answer?.status, statusText: answer?.statusText };
        await sleep(1500);
        process.kill(proxy, "SIGCONT");
        frozen = false;
        const s = await R.waitForSession(NAME, sid, 180_000);
        const list = await R.api(NAME, "GET", `/sessions/${enc(sid)}/events`);
        const ev = Array.isArray(list) ? list : (list.events ?? []);
        c.status = s.status;
        c.statusText = s.statusText;
        c.types = ev.map((e) => e.type);
        c.personLines = ev.filter((e) => e.audience !== "detail").map((e) => e.text);
        c.callsAtEnd = callsOf(sid);
        const t = (await R.api(NAME, "GET", `/projects/${enc(project.id)}/tasks`)).find((x) => x.id === task.id);
        c.task = t?.status ?? null;
        const inbox = await R.api(NAME, "GET", "/inbox");
        c.newCards = (inbox.requests ?? []).filter((r) => !cards0.includes(r.id)).map((r) => ({ kind: r.kind, why: (r.why ?? "").slice(0, 200) }));
        c.newMessages = (inbox.messages ?? []).filter((m) => !msgs0.includes(m.id)).map((m) => m.body);
        await page.goto(`${UI}/sessions/${enc(sid)}`);
        await page.waitForTimeout(2000);
        await R.step(page, `pause l${level} 2 session page`);
        await page.goto(`${UI}/inbox`);
        await page.waitForTimeout(1800);
        const inboxText = await R.step(page, `pause l${level} 3 inbox`);
        c.inboxShowsPlan = /Plan for "Pause level/.test(inboxText) || /plan for you to approve/i.test(inboxText);
        result.cases[`level${level}`] = c;
        check(`pauselevels L${level}: pressed while preparing (no task started at the press)`, !c.typesAtPress.includes("task.started"), c.typesAtPress.join(","));
        check(`pauselevels L${level}: ends 'Stopped after the task, as asked'`, c.statusText === "Stopped after the task, as asked", `${c.status} / ${c.statusText}`);
        check(`pauselevels L${level}: log says 'Stopped after the task, as asked: 1 not started.'`, c.personLines.includes("Stopped after the task, as asked: 1 not started."), c.personLines.join(" | "));
        check(`pauselevels L${level}: no plan card filed`, !c.types.includes("session.plan_filed") && c.newCards.length === 0 && !c.inboxShowsPlan, JSON.stringify(c.newCards));
        check(`pauselevels L${level}: no 'plan for you to approve' line`, !c.personLines.join(" ").includes("plan for you to approve"), null);
        check(`pauselevels L${level}: no model call after the press; task Ready`, c.callsAtEnd === c.callsAtPress && c.task === "ready", `${c.callsAtPress}->${c.callsAtEnd}, task ${c.task}`);
      } finally {
        if (frozen) process.kill(proxy, "SIGCONT");
      }
    }

    // ---- W8j-stf-sourcewords: the Skills panel while GitHub answers its secondary rate limit.
    {
      const c = {};
      const project = await R.api(NAME, "POST", "/projects", {
        name: "Limit site",
        goal: "A page",
        repos: [await newRepo("limit-site")],
      });
      c.project = project.id;
      const limitFile = path.join(benchDir, "githost-limit.json");
      fs.writeFileSync(limitFile, JSON.stringify({ status: 403, retryAfterSec: 600 }));
      await sleep(1500);
      try {
        const skills = await R.apiRaw(NAME, "GET", `/skills?projectId=${enc(project.id)}`);
        c.skillsRoute = JSON.stringify(skills.body).slice(0, 2500);
        await page.goto(`${UI}/extensions`);
        await page.waitForLoadState("networkidle").catch(() => undefined);
        await page.waitForTimeout(2500);
        let text = await R.step(page, "limit 1 extensions");
        const skillsTab = page.getByRole("tab", { name: /Skills/ });
        if (await skillsTab.count()) {
          await skillsTab.first().click();
          await page.waitForTimeout(2500);
        }
        text = await R.step(page, "limit 2 extensions skills");
        const lines = text.split("\n").filter((l) => /Limit site|limit|sign|git could not|GitHub/i.test(l));
        c.panelLines = lines.slice(0, 30);
        c.panelText = text.slice(0, 4000);
      } finally {
        fs.rmSync(limitFile, { force: true });
      }
      const log = fs.readFileSync(path.join(benchDir, "githost.log"), "utf8").split("\n").filter((l) => /secondary rate limit/.test(l));
      c.githostLog = log.slice(-4);
      result.cases.sourcewords = c;
      const all = c.panelText ?? "";
      check("sourcewords: the stand-in answered its secondary limit while the panel read", log.some((l) => /on/.test(l)), c.githostLog.join(" | "));
      check("sourcewords: the panel never says the project needs a sign-in or that git could not read", !/sign[- ]in|sign in|git could not read/i.test(all), c.panelLines.join(" | "));
      check("sourcewords: the panel says GitHub's limit", /GitHub's limit|rate limit/i.test(all), c.panelLines.join(" | "));
    }
  } finally {
    await browser.close();
  }
  result.problems = R.problems(NAME).slice(0, 30);
  result.endedAt = new Date().toISOString();
  save();
}

main().catch((e) => {
  result.error = String(e?.stack ?? e);
  save();
  console.error("WALK FAILED", e);
  process.exit(1);
});
