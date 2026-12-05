// Review walk for sk-carried-nc. node rv_sknc_walk.cjs <repo> <bench> <phase>
// phase "money1": at 1.25 - Settings allowance, a project on bench/seeded with two tasks, a session,
//   the Done line as the session ends, then the spent figures everywhere.
// phase "money2": after a daemon restart at 0.70 - the same screens again.
// phase "crash": a session runs the long task, the daemon ends hard with the app open, screens;
//   then the daemon starts again and the screens say the truth.
"use strict";
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const [REPO, NAME, PHASE] = process.argv.slice(2);
const R = require(path.join(REPO, "scripts", "bench", "recorder.cjs"));
const enc = encodeURIComponent;
const out = (s) => console.log(`[rv ${PHASE}] ${s}`);
const stateFile = path.join(R.bench(NAME).steps, "rv-state.json");
const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, "utf8")) : {};
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));
const body = (page) => page.evaluate(() => document.body.innerText);

async function allowance(page, b, label) {
  await page.goto(`${b.uiUrl}/settings`);
  await page.getByTestId("settings-advanced-summary").click();
  const a = page.getByTestId("plan-allowance-current");
  await a.waitFor({ timeout: 30_000 });
  await a.scrollIntoViewIfNeeded();
  const text = (await a.innerText()).trim();
  out(`allowance: ${text}`);
  await R.step(page, `${label} settings allowance`);
  return text;
}

async function moneyScreens(page, b, label) {
  const pid = state.moneyProject;
  const sid = state.moneySession;
  const got = {};
  await page.goto(`${b.uiUrl}/sessions/${enc(sid)}`);
  await page.waitForTimeout(2500);
  got.session = await R.step(page, `${label} session page`);
  await page.goto(`${b.uiUrl}/projects/${enc(pid)}/tasks`);
  await page.waitForTimeout(2500);
  got.tasks = await R.step(page, `${label} tasks tab`);
  // open the first task's drawer
  const row = page.getByTestId("task-row").first();
  if (await row.count()) {
    await row.click().catch(() => undefined);
    await page.waitForTimeout(1500);
    got.drawer = await R.step(page, `${label} task drawer`);
    await page.keyboard.press("Escape").catch(() => undefined);
  }
  await page.goto(`${b.uiUrl}/projects/${enc(pid)}/costs`);
  await page.waitForTimeout(2500);
  got.costs = await R.step(page, `${label} costs tab`);
  await page.goto(`${b.uiUrl}/projects/${enc(pid)}`);
  await page.waitForTimeout(2500);
  got.overview = await R.step(page, `${label} overview`);
  // Start dialog: Left this month
  const start = page.getByTestId("start-session");
  if (await start.count()) {
    await start.click();
    await page.waitForTimeout(2500);
    got.startDialog = await R.step(page, `${label} start dialog`);
    await page.keyboard.press("Escape").catch(() => undefined);
  }
  await page.goto(`${b.uiUrl}/settings`);
  await page.getByTestId("settings-advanced-summary").click().catch(() => undefined);
  await page.waitForTimeout(1500);
  got.settings = await R.step(page, `${label} settings advanced`);
  // API figures
  got.api = {
    tasks: (await R.api(NAME, "GET", `/projects/${enc(pid)}/tasks`)).map((t) => ({
      title: t.title,
      spent: t.spent,
    })),
    project: (await R.api(NAME, "GET", `/projects/${enc(pid)}`)).spend,
    costs: (await R.api(NAME, "GET", `/projects/${enc(pid)}/costs`).catch((e) => String(e))).totals,
    startCheck: (await R.api(NAME, "GET", `/projects/${enc(pid)}/start-check`)).monthLeft,
    events: (await R.api(NAME, "GET", `/sessions/${enc(sid)}/events`))
      .map((e) => e.text ?? e.line ?? e.summary ?? null)
      .filter((t) => typeof t === "string" && /CHF/.test(t)),
  };
  return got;
}

async function main() {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME);
  try {
    await R.skipSetup(page).catch(() => undefined);
    if (PHASE === "money1") {
      state.allowance125 = await allowance(page, b, "m1");
      const project = await R.api(NAME, "POST", "/projects", {
        name: "Money walk",
        goal: "Two notes",
        repos: ["bench/seeded"],
      });
      state.moneyProject = project.id;
      const create = (title, file, dependsOn) =>
        R.api(NAME, "POST", `/projects/${enc(project.id)}/tasks`, {
          title,
          outcome: `${file} is written`,
          acceptanceCriteria: [`${file} exists`],
          priority: "medium",
          status: "ready",
          dependsOn,
          specialist: "coder",
          riskTier: 1,
        });
      const first = await create("Write the first note in first.md", "first.md", []);
      await create("Write the third note in third.md", "third.md", [first.id]);
      await page.goto(`${b.uiUrl}/projects/${enc(project.id)}`);
      const started = await R.startSession(NAME, project.id, "review walk");
      state.moneySession = started.sessionId ?? started.id ?? started.session?.id;
      out(`session ${state.moneySession}`);
      save();
      const ended = await R.waitForSession(NAME, state.moneySession, 400_000);
      out(`session ended: ${ended.status}`);
      // the Done line right as the session ends (W8j-fxpw-docslag)
      const p0 = await R.api(NAME, "GET", `/projects/${enc(project.id)}`);
      state.doneLineAtEnd = p0.statusLine?.text ?? null;
      out(`Done line at end: ${state.doneLineAtEnd}`);
      await page.waitForTimeout(800);
      const hdr = await page.getByTestId("project-header").innerText().catch(() => "");
      state.headerAtEnd = hdr;
      await R.step(page, "m1 overview as the session ends");
      state.m1 = await moneyScreens(page, b, "m1");
      save();
    } else if (PHASE === "money2") {
      state.allowance070 = await allowance(page, b, "m2");
      state.m2 = await moneyScreens(page, b, "m2");
      save();
    } else if (PHASE === "crash") {
      const project = await R.api(NAME, "POST", "/projects", {
        name: "Crash walk",
        goal: "Two notes",
      });
      state.crashProject = project.id;
      const create = (title, file, dependsOn) =>
        R.api(NAME, "POST", `/projects/${enc(project.id)}/tasks`, {
          title,
          outcome: `${file} is written`,
          acceptanceCriteria: [`${file} exists`],
          priority: "medium",
          status: "ready",
          dependsOn,
          specialist: "coder",
          riskTier: 1,
        });
      const first = await create("Write the first note in first.md", "first.md", []);
      const second = await create("Write the second long note in second.md", "second.md", [
        first.id,
      ]);
      await page.goto(`${b.uiUrl}/projects/${enc(project.id)}`);
      const started = await R.startSession(NAME, project.id, "review crash walk");
      state.crashSession = started.sessionId ?? started.id ?? started.session?.id;
      save();
      await R.until(
        async () => {
          const rows = await R.api(NAME, "GET", `/projects/${enc(project.id)}/tasks`);
          const t = rows.find((r) => r.id === second.id);
          return t && (t.status === "in_progress" || t.status === "claimed") ? t : null;
        },
        300_000,
        500,
        "the second task to run",
      );
      await page.waitForTimeout(4000);
      await R.step(page, "c1 overview while the second task runs");
      out("ending the daemon hard, the app stays open");
      execFileSync(
        process.execPath,
        [path.join(REPO, "scripts", "bench", "stop.mjs"), "--name", NAME, "--hard", "--keep-ui"],
        { stdio: "inherit" },
      );
      await R.until(
        async () => ((await body(page)).includes("does not answer") ? true : null),
        90_000,
        1000,
        "the app to say the service does not answer",
      ).catch((e) => out(`not seen: ${e.message}`));
      await page.waitForTimeout(2000);
      const c = {};
      c.overview = await R.step(page, "c2 overview after the hard end");
      await page.getByTestId("tab-tasks").click();
      await page.waitForTimeout(2000);
      c.tasks = await R.step(page, "c3 tasks after the hard end");
      await page.getByRole("link", { name: "Home", exact: true }).first().click();
      await page.waitForTimeout(2000);
      c.home = await R.step(page, "c4 home after the hard end");
      await page.goto(`${b.uiUrl}/projects/${enc(project.id)}/sessions`);
      await page.waitForTimeout(2500);
      c.sessions = await R.step(page, "c5 sessions tab after the hard end (fresh load)");
      await page.goto(`${b.uiUrl}/sessions/${enc(state.crashSession)}`);
      await page.waitForTimeout(2500);
      c.sessionPage = await R.step(page, "c6 session page after the hard end (fresh load)");
      state.crash = c;
      save();
      out("starting the daemon again");
      execFileSync(
        process.execPath,
        [path.join(REPO, "scripts", "bench", "restart-daemon.mjs"), "--name", NAME],
        { stdio: "inherit" },
      );
      await R.until(
        async () => ((await body(page)).includes("does not answer") ? null : true),
        120_000,
        1000,
        "the app to be connected again",
      ).catch((e) => out(`not seen: ${e.message}`));
      await page.goto(`${b.uiUrl}/projects/${enc(project.id)}`);
      await page.waitForTimeout(4000);
      const a = {};
      a.overview = await R.step(page, "c7 overview after the restart");
      await page.getByTestId("tab-tasks").click();
      await page.waitForTimeout(2000);
      a.tasks = await R.step(page, "c8 tasks after the restart");
      await page.goto(`${b.uiUrl}/inbox`);
      await page.waitForTimeout(2500);
      a.inbox = await R.step(page, "c9 inbox after the restart");
      await page.getByRole("link", { name: "Home", exact: true }).first().click();
      await page.waitForTimeout(2000);
      a.home = await R.step(page, "c10 home after the restart");
      state.afterCrash = a;
      save();
    }
  } finally {
    await browser.close().catch(() => undefined);
  }
  out(`state: ${stateFile}`);
}

main().catch((e) => {
  console.error(e);
  save();
  process.exit(1);
});
