// Review walk for W8f-left-1 on bench rv-w8g-ghw (one home: ada, stand-in GitHub, org team).
// node walk.cjs <phase>
"use strict";
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const R = require("/home/user/Forerunner/.claude/worktrees/wf_fe3a49b9-5a5-2/scripts/bench/recorder.cjs");

const B = "rv-w8g-ghw";
const STATE = "/tmp/frbench/rv-w8g-ghw/walk-state.json";
const CUT = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/cut.sh";
const out = (s) => console.log(`[walk] ${s}`);
const st = () => (fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, "utf8")) : {});
const save = (s) => fs.writeFileSync(STATE, JSON.stringify(s, null, 1));

function cut(onOff) {
  const r = spawnSync("bash", [CUT, onOff], { encoding: "utf8" });
  out(`cut ${onOff}: ${r.status} ${r.stdout.trim()} ${r.stderr.trim()}`);
}

async function task(projectId, title, outcome) {
  const t = await R.api(B, "POST", `/projects/${encodeURIComponent(projectId)}/tasks`, {
    title,
    outcome,
    riskTier: 1,
    specialist: "coder",
  });
  return t.id ?? t.task?.id;
}

async function rows(projectId) {
  return R.api(B, "GET", `/projects/${encodeURIComponent(projectId)}/tasks`);
}

function brief(r) {
  return r.map((t) => ({
    title: t.title,
    status: t.status,
    label: t.display?.label,
    detail: t.display?.detail,
    reason: t.reason,
    prUrl: t.prUrl,
    actions: (t.actions ?? t.display?.actions ?? []).map?.((a) => a.label ?? a.key ?? a),
  }));
}

async function pressStart(page, projectId) {
  await page.goto(`${R.bench(B).uiUrl}/projects/${encodeURIComponent(projectId)}`, {
    waitUntil: "domcontentloaded",
  });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
  await R.skipSetup(page).catch(() => undefined);
  await page.getByTestId("start-session").first().click();
  const dialog = page.getByTestId("start-session-dialog");
  await dialog.waitFor({ state: "visible", timeout: 30_000 });
  await page.waitForTimeout(1500);
  const text = await dialog.innerText();
  const confirm = dialog.getByTestId("confirm-start-session");
  const enabled = await confirm.isEnabled().catch(() => false);
  return { dialog, text, confirm, enabled };
}

async function waitIdle(projectId, ms = 180_000) {
  await R.until(
    async () => {
      const listed = await R.api(B, "GET", `/sessions?projectId=${encodeURIComponent(projectId)}`);
      const s = (listed.sessions ?? listed)[0];
      return s && s.status !== "running" && s.status !== "starting" ? s : null;
    },
    ms,
    1000,
    "session to end",
  );
  const listed = await R.api(B, "GET", `/sessions?projectId=${encodeURIComponent(projectId)}`);
  return (listed.sessions ?? listed)[0];
}

async function shoot(page, at, label) {
  await page.goto(`${R.bench(B).uiUrl}${at}`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
  await R.skipSetup(page).catch(() => undefined);
  await page.waitForTimeout(1500);
  return R.step(page, label);
}

async function main() {
  const phase = process.argv[2];
  const s = st();
  const app = await R.openApp(B, { path: "/" });
  const page = app.page;
  await R.skipSetup(page).catch(() => undefined);
  try {
    if (phase === "setup") {
      const p1 = await R.api(B, "POST", "/projects", {
        name: "Team site",
        goal: "A small site for the team",
        repos: ["team/shared"],
      });
      const p2 = await R.api(B, "POST", "/projects", {
        name: "Notes site",
        goal: "A notes page",
        repos: ["team/empty"],
      });
      s.p1 = p1.id;
      s.p2 = p2.id;
      save(s);
      out(`projects ${p1.id} ${p2.id}`);
      s.t1 = await task(s.p1, "Write the welcome note in welcome.md", "welcome.md holds one line");
      save(s);
      const start = await pressStart(page, s.p1);
      out(`start dialog: ${start.text.replace(/\n/g, " | ")}`);
      await R.step(page, "first-start-dialog");
      await start.confirm.click();
      const sess = await waitIdle(s.p1);
      out(`first session ${sess.id} ${sess.status}`);
      s.s1 = sess.id;
      save(s);
      await shoot(page, `/projects/${s.p1}/tasks`, "after-first-session-tasks");
      out(JSON.stringify(brief(await rows(s.p1)), null, 1));
    }
    if (phase === "offline") {
      cut("off");
      s.t2 = await task(s.p1, "Write the offline note in offline.md", "offline.md holds one line");
      s.t3 = await task(s.p2, "Write the notes page in notes.md", "notes.md holds one line");
      save(s);
      const start = await pressStart(page, s.p1);
      out(`start dialog p1 (API cut): ${start.text.replace(/\n/g, " | ")}`);
      await R.step(page, "offline-start-dialog-p1");
      await start.confirm.click();
      const sess = await waitIdle(s.p1);
      s.s2 = sess.id;
      save(s);
      out(`offline session p1 ${sess.id} ${sess.status}`);
      out(JSON.stringify(brief(await rows(s.p1)), null, 1));
      await shoot(page, `/projects/${s.p1}/tasks`, "offline-p1-tasks");
      await shoot(page, `/sessions/${sess.id}`, "offline-p1-session");
      await shoot(page, `/projects/${s.p1}`, "offline-p1-overview");
      await shoot(page, "/inbox", "offline-inbox");
      // Project 2: its first task while the API is cut (nothing known of it here).
      const start2 = await pressStart(page, s.p2);
      out(`start dialog p2 (API cut): ${start2.text.replace(/\n/g, " | ")}`);
      await R.step(page, "offline-start-dialog-p2");
      await start2.confirm.click();
      const sess2 = await waitIdle(s.p2);
      s.s3 = sess2.id;
      save(s);
      out(`offline session p2 ${sess2.id} ${sess2.status}`);
      out(JSON.stringify(brief(await rows(s.p2)), null, 1));
      await shoot(page, `/projects/${s.p2}/tasks`, "offline-p2-tasks");
      await shoot(page, `/sessions/${sess2.id}`, "offline-p2-session");
      await shoot(page, `/projects/${s.p2}`, "offline-p2-overview");
      await shoot(page, "/inbox", "offline-inbox-2");
      const summary = await R.api(B, "GET", `/projects/${s.p1}/summary`).catch((e) => String(e));
      out(`p1 summary next: ${JSON.stringify(summary.next ?? summary)}`);
      const summary2 = await R.api(B, "GET", `/projects/${s.p2}/summary`).catch((e) => String(e));
      out(`p2 summary next: ${JSON.stringify(summary2.next ?? summary2)}`);
      const costs = await R.api(B, "GET", `/costs?projectId=${s.p1}`).catch((e) => String(e));
      out(`p1 costs byTask: ${JSON.stringify(costs.byTask ?? costs)}`);
    }
    if (phase === "back-nothing-else") {
      cut("on");
      // GitHub answers again; p1 has only the done task whose pull request waits.
      const start = await pressStart(page, s.p1);
      out(`start dialog p1 (back, nothing else): enabled=${start.enabled} ${start.text.replace(/\n/g, " | ")}`);
      await R.step(page, "back-start-dialog-p1-nothing-else");
      if (start.enabled) {
        await start.confirm.click();
        await page.waitForTimeout(3000);
        await R.step(page, "back-start-pressed-p1-nothing-else");
        const sess = await waitIdle(s.p1, 60_000).catch((e) => String(e));
        out(`after press: ${JSON.stringify(sess)}`);
      }
      out(JSON.stringify(brief(await rows(s.p1)), null, 1));
    }
    if (phase === "back") {
      s.t4 = await task(s.p1, "Write the team list in team.md", "team.md lists the team");
      save(s);
      const start = await pressStart(page, s.p1);
      out(`start dialog p1 (back): ${start.text.replace(/\n/g, " | ")}`);
      await R.step(page, "back-start-dialog-p1");
      await start.confirm.click();
      const sess = await waitIdle(s.p1);
      s.s4 = sess.id;
      save(s);
      out(`back session p1 ${sess.id} ${sess.status}`);
      out(JSON.stringify(brief(await rows(s.p1)), null, 1));
      await shoot(page, `/projects/${s.p1}/tasks`, "back-p1-tasks");
      await shoot(page, `/sessions/${sess.id}`, "back-p1-session");
      await shoot(page, `/projects/${s.p1}`, "back-p1-overview");
      const costs = await R.api(B, "GET", `/costs?projectId=${s.p1}`).catch((e) => String(e));
      out(`p1 costs byTask: ${JSON.stringify(costs.byTask ?? costs)}`);
      const start2 = await pressStart(page, s.p2);
      out(`start dialog p2 (back): ${start2.text.replace(/\n/g, " | ")}`);
      await start2.confirm.click();
      const sess2 = await waitIdle(s.p2);
      out(`back session p2 ${sess2.id} ${sess2.status}`);
      out(JSON.stringify(brief(await rows(s.p2)), null, 1));
      await shoot(page, `/projects/${s.p2}/tasks`, "back-p2-tasks");
      await shoot(page, `/sessions/${sess2.id}`, "back-p2-session");
    }

    if (phase === "drawer") {
      const p3 = await R.api(B, "POST", "/projects", { name: "Help site", goal: "A help page", repos: ["team/empty"] }).catch((e) => ({ error: String(e) }));
      out(`p3: ${JSON.stringify(p3).slice(0, 300)}`);
      s.p3 = p3.id;
      save(s);
      cut("off");
      s.t5 = await task(s.p1, "Write the help note in help.md", "help.md holds one line");
      s.t6 = await task(s.p3, "Write the help page in help.md", "help.md holds one line");
      save(s);
      let st1 = await pressStart(page, s.p1);
      await st1.confirm.click();
      await waitIdle(s.p1);
      let st3 = await pressStart(page, s.p3);
      await st3.confirm.click();
      await waitIdle(s.p3);
      out(JSON.stringify(brief(await rows(s.p1)), null, 1));
      out(JSON.stringify(brief(await rows(s.p3)), null, 1));
      await shoot(page, `/projects/${s.p1}/tasks`, "drawer-p1-tasks");
      await page.locator(`[data-task-id="${s.t5}"]`).getByTestId("task-title").click();
      await page.waitForTimeout(1500);
      await R.step(page, "drawer-p1-pr-waits");
      await shoot(page, `/projects/${s.p3}/tasks`, "drawer-p3-tasks");
      await page.locator(`[data-task-id="${s.t6}"]`).getByTestId("task-title").click();
      await page.waitForTimeout(1500);
      await R.step(page, "drawer-p3-github-wait");
      await page.setViewportSize({ width: 375, height: 800 });
      await shoot(page, `/projects/${s.p1}/tasks`, "mobile-p1-tasks");
      await shoot(page, `/projects/${s.p3}/tasks`, "mobile-p3-tasks");
      await shoot(page, `/projects/${s.p3}`, "mobile-p3-overview");
      cut("on");
    }

    if (phase === "drawer2") {
      // API is cut; p1 has t5 ready. p2's repository address is not known here (removed by the reviewer).
      const t5 = (await rows(s.p1)).find((t) => t.title === "Write the help note in help.md");
      s.t5 = t5.id;
      s.t6 = await task(s.p2, "Write the help page in help.md", "help.md holds one line");
      save(s);
      const st1 = await pressStart(page, s.p1);
      await st1.confirm.click();
      await waitIdle(s.p1);
      const st3 = await pressStart(page, s.p2);
      await st3.confirm.click();
      await waitIdle(s.p2);
      out(JSON.stringify(brief(await rows(s.p1)), null, 1));
      out(JSON.stringify(brief(await rows(s.p2)), null, 1));
      await shoot(page, `/projects/${s.p1}/tasks`, "drawer-p1-tasks");
      await page.locator(`[data-task-id="${s.t5}"]`).getByTestId("task-title").click();
      await page.waitForTimeout(1500);
      await R.step(page, "drawer-p1-pr-waits");
      await shoot(page, `/projects/${s.p2}/tasks`, "drawer-p2-tasks");
      await page.locator(`[data-task-id="${s.t6}"]`).getByTestId("task-title").click();
      await page.waitForTimeout(1500);
      await R.step(page, "drawer-p2-github-wait");
      await page.setViewportSize({ width: 375, height: 800 });
      await shoot(page, `/projects/${s.p1}/tasks`, "mobile-p1-tasks");
      await shoot(page, `/projects/${s.p2}/tasks`, "mobile-p2-tasks");
      await shoot(page, `/projects/${s.p2}`, "mobile-p2-overview");
      cut("on");
    }
    if (phase === "mobile") {
      await page.setViewportSize({ width: 375, height: 800 });
      await shoot(page, `/projects/${s.p1}/tasks`, "mobile-p1-tasks");
    }
  } finally {
    await app.browser.close().catch(() => undefined);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
