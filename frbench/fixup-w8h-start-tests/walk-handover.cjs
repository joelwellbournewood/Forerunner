"use strict";
// Bench walk of the w8h-start-tests fix-up: the monthly handover test meets the API key's limit.
// Phase "setup": a project with the person's ready task, the handover test turned on in Settings
// (settings.set "handover", today at 00:01). Phase "after": once the daemon restarted with the
// schedule seen before its day (scheduler-fired.json), the scheduler ran the test: screenshots
// and the words of every place that reads its session.
const fs = require("node:fs");
const R = require(`${process.env.WT}/scripts/bench/recorder.cjs`);
const NAME = "fixup-w8h-start-tests";
const phase = process.argv[2];
const idsFile = `${__dirname}/ids.json`;
const out = [];
const log = (s) => {
  out.push(s);
  console.log(s);
};

async function setup() {
  const project = await R.api(NAME, "POST", "/projects", {
    name: "Limits",
    goal: "Keep a changelog",
  });
  const pv = await R.api(NAME, "GET", `/projects/${project.id}`);
  log(`project ${project.id} autonomy ${JSON.stringify(pv.autonomy ?? pv.autonomyLevel)}`);
  const task = await R.api(NAME, "POST", `/projects/${project.id}/tasks`, {
    title: "Write the changelog",
    outcome: "CHANGELOG.md lists the changes",
    acceptanceCriteria: ["CHANGELOG.md exists"],
    status: "ready",
  });
  log(`task ${JSON.stringify(task).slice(0, 200)}`);
  const me = await R.api(NAME, "GET", "/me");
  const zone = me.timezone ?? me.human?.timezone ?? "UTC";
  const day = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric" }).format(new Date()),
  );
  log(`zone ${zone} day ${day}`);
  const asked = await R.api(NAME, "POST", "/commands/execute", {
    commands: [
      {
        name: "settings.set",
        params: {
          key: "handover",
          value: { enabled: true, day, time: "00:01", budget_usd: 5 },
          project: project.id,
        },
      },
    ],
    source: "ui",
  });
  log(`settings.set handover: ${JSON.stringify(asked).slice(0, 300)}`);
  if (asked.status === "pending") {
    const yes = await R.api(NAME, "POST", `/commands/${asked.pendingId}/confirm`, {
      answer: "yes",
    });
    log(`confirmed: ${yes.status}`);
  }
  fs.writeFileSync(idsFile, JSON.stringify({ projectId: project.id }, null, 2));
}

async function after() {
  const { projectId } = JSON.parse(fs.readFileSync(idsFile, "utf8"));
  await R.until(
    async () => {
      const list = await R.api(NAME, "GET", `/sessions?projectId=${projectId}`);
      const rows = Array.isArray(list) ? list : (list.sessions ?? []);
      return rows.some((s) => s.agentName?.startsWith("Handover") && s.endedAt);
    },
    180_000,
    2000,
    "the handover test's session to end",
  );
  await R.until(
    async () => {
      const tasks = await R.api(NAME, "GET", `/projects/${projectId}/tasks`);
      const rows = tasks.tasks ?? tasks;
      return rows.some((t) => t.title.startsWith("Handover check") && t.status === "cancelled");
    },
    60_000,
    1000,
    "the job to cancel the seed",
  ).catch((e) => log(`seed: ${e.message}`));
  const list = await R.api(NAME, "GET", `/sessions?projectId=${projectId}`);
  const rows = Array.isArray(list) ? list : (list.sessions ?? []);
  const s = rows.find((r) => r.agentName?.startsWith("Handover"));
  log(`GET /sessions summary: ${JSON.stringify(s.summary)}`);
  const page = await R.api(NAME, "GET", `/sessions/${s.id}`);
  log(`GET /sessions/:id statusText: ${page.statusText}; waitBlock: ${JSON.stringify(page.waitBlock)}`);
  log(`credentialWait: ${JSON.stringify(page.handoff?.outcome?.credentialWait)}`);
  const events = await R.api(NAME, "GET", `/sessions/${s.id}/events`);
  for (const e of events.filter((e) => e.audience === "person")) log(`log: ${e.text}`);
  const summary = await R.api(NAME, "GET", `/projects/${projectId}/summary`);
  log(`Overview last session: ${JSON.stringify(summary.lastSession?.summary)}`);
  log(`Read aloud: ${summary.spoken}`);
  const tab = await R.api(NAME, "GET", `/projects/${projectId}/sessions`);
  const row = tab.rows.find((r) => r.id === s.id);
  log(`Sessions row: ${row.gist} | ${row.endedWords} | ${row.startedBy}`);
  const inbox = await R.api(NAME, "GET", "/inbox");
  for (const m of inbox.messages.filter((m) => m.projectId === projectId))
    log(`Inbox message: ${m.body.split("\n")[0]}`);
  const tasks = await R.api(NAME, "GET", `/projects/${projectId}/tasks`);
  for (const t of tasks.tasks ?? tasks) log(`task: ${t.title} -> ${t.status}`);
  const status = await R.api(NAME, "GET", `/projects/${projectId}`);
  log(`project status: ${JSON.stringify(status.status ?? status.statusLine ?? null).slice(0, 300)}`);

  const { browser, page: p } = await R.openApp(NAME);
  try {
    const ui = R.bench(NAME).uiUrl;
    await p.goto(ui);
    await p.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => undefined);
    await p.waitForTimeout(1500);
    await R.skipSetup(p);
    await p.waitForTimeout(1000);
    await p.goto(`${ui}/projects/${projectId}`);
    await p.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => undefined);
    await p.waitForTimeout(1500);
    await R.step(p, "overview-last-session");
    await p.goto(`${ui}/projects/${projectId}/sessions`);
    await p.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => undefined);
    await p.waitForTimeout(1000);
    await R.step(p, "sessions-tab");
    await p.goto(`${ui}/sessions/${s.id}`);
    await p.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => undefined);
    await p.waitForTimeout(1500);
    await R.step(p, "session-page");
    log(`session page text: ${(await p.locator("main").innerText()).replace(/\n/g, " | ").slice(0, 1500)}`);
    await p.goto(`${ui}/inbox`);
    await p.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => undefined);
    await p.waitForTimeout(1000);
    await R.step(p, "inbox");
    await p.goto(`${ui}/projects/${projectId}/tasks`);
    await p.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => undefined);
    await p.waitForTimeout(1000);
    await R.step(p, "tasks-tab");
  } finally {
    await browser.close();
  }
}

(async () => {
  if (phase === "setup") await setup();
  else await after();
  fs.writeFileSync(`${__dirname}/${phase}.txt`, `${out.join("\n")}\n`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
