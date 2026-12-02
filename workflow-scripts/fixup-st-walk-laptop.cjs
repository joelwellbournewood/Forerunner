// Fixup walk (w8g-start-tail, review blocking 1), part 1, the laptop: work kept while GitHub's
// API was cut, GitHub on: the Start dialog still offers to open the waiting pull request here.
// Then a snapshot of the store is taken for the desk (part 2), and the laptop's Start opens it.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-12";
const { openApp, step, api, until, waitForSession, skipSetup } = require(`${WT}/scripts/bench/recorder.cjs`);
const NAME = "fixup-w8g-start-tail";
const HOME = "/tmp/frbench/fixup-w8g-start-tail/home";
const DESK = "/tmp/frbench/fixup-w8g-start-tail-desk/home";
const out = (s) => console.log(`[laptop] ${s}`);
const cut = (state) =>
  execFileSync("node", [`${WT}/scripts/bench/cut.mjs`, NAME, "github", state], { stdio: "inherit" });
const OFFLINE = "Write the offline note in offline.md";

async function startFromDialog(page, base, projectId) {
  await page.goto(`${base}/projects/${projectId}`);
  await page.waitForTimeout(2000);
  await skipSetup(page);
  await page.waitForTimeout(500);
  await page.getByTestId("start-session").first().click();
  const dialog = page.getByTestId("start-session-dialog");
  await dialog.waitFor();
  await page.waitForTimeout(1500);
  return dialog;
}

async function pressStart(page, base, pid, label) {
  const dialog = await startFromDialog(page, base, pid);
  const before = new Set((await api(NAME, "GET", `/sessions?projectId=${pid}`)).map((s) => s.id));
  await dialog.getByTestId("confirm-start-session").click();
  const sid = await until(
    async () =>
      (await api(NAME, "GET", `/sessions?projectId=${pid}`)).find((s) => !before.has(s.id))?.id ??
      null,
    30_000,
    500,
    label,
  );
  await waitForSession(NAME, sid);
  return sid;
}

(async () => {
  const { browser, page } = await openApp(NAME);
  const base = new URL(page.url()).origin;
  await skipSetup(page);
  const result = {};
  try {
    const me = await api(NAME, "GET", "/me");
    const project = await api(NAME, "POST", "/projects", {
      name: "Kept site",
      goal: "A site",
      repos: ["ada/shared"],
    });
    const pid = project.id;
    result.projectId = pid;
    await api(NAME, "POST", `/projects/${pid}/tasks`, {
      title: "Write the notes page in notes.md",
      outcome: "notes.md holds the notes",
      riskTier: 1,
      specialist: "coder",
    });
    await pressStart(page, base, pid, "s1");
    out("first session ended");
    const offline = await api(NAME, "POST", `/projects/${pid}/tasks`, {
      title: OFFLINE,
      outcome: "offline.md holds one line",
      riskTier: 1,
      specialist: "coder",
    });
    result.taskId = offline.id;
    cut("off");
    await pressStart(page, base, pid, "s2");
    cut("on");
    const row = (await api(NAME, "GET", `/projects/${pid}/tasks`)).find((t) => t.id === offline.id);
    result.laptopRow = row?.display;
    out(`laptop row: ${JSON.stringify(row?.display)}`);
    await page.goto(`${base}/projects/${pid}/tasks`);
    await page.waitForTimeout(2000);
    await step(page, "laptop tasks kept for github");
    const check = await api(NAME, "GET", `/projects/${pid}/start-check`);
    result.laptopCheck = { blocked: check.blocked, pullRequestsWaiting: check.pullRequestsWaiting };
    out(`laptop check: ${JSON.stringify(result.laptopCheck)}`);
    const dialog = await startFromDialog(page, base, pid);
    const dtext = await step(page, "laptop start dialog offers the waiting pull request");
    result.laptopDialog = dtext
      .split("\n")
      .filter((l) => /pull request|Nothing|session runs|opens/i.test(l));
    out(`laptop dialog: ${result.laptopDialog.join(" | ")}`);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    const summary = await api(NAME, "GET", `/projects/${pid}/summary`);
    result.laptopNext = summary.next;
    result.laptopLast = summary.lastSession?.summary;
    // The desk's snapshot of the store (one store, as two computers see it) and its own folders:
    // no worktrees, no device identity (it registers a device of its own), the same person.
    fs.rmSync(path.dirname(DESK), { recursive: true, force: true });
    fs.mkdirSync(path.join(DESK, "data"), { recursive: true });
    fs.cpSync(path.join(HOME, "config"), path.join(DESK, "config"), { recursive: true });
    fs.rmSync(path.join(DESK, "config", "desktop-device.json"), { force: true });
    const db = new DatabaseSync(path.join(HOME, "data", "state.sqlite"));
    db.exec(`VACUUM INTO '${path.join(DESK, "data", "state.sqlite")}'`);
    db.close();
    out("desk snapshot taken");
    // The laptop's Start opens the waiting pull request (GitHub answers).
    const before = (await api(NAME, "GET", `/inbox?humanId=${me.id}`)).messages?.map((m) => m.id) ?? [];
    const sid = await pressStart(page, base, pid, "s3");
    const session = await api(NAME, "GET", `/sessions/${sid}`);
    result.laptopStart = { status: session.status };
    const task = (await api(NAME, "GET", `/tasks/${offline.id}`)).task;
    result.laptopAfter = { prUrl: task.prUrl, label: task.display?.label };
    const inbox = await api(NAME, "GET", `/inbox?humanId=${me.id}`);
    result.laptopUpdates = (inbox.messages ?? [])
      .filter((m) => !before.includes(m.id) && m.projectId === pid)
      .map((m) => m.body);
    await page.goto(`${base}/projects/${pid}`);
    await page.waitForTimeout(2000);
    await step(page, "laptop overview after its start opened the pull request");
    out(`laptop after start: ${JSON.stringify(result.laptopStart)} ${JSON.stringify(result.laptopAfter)} ${JSON.stringify(result.laptopUpdates)}`);
  } finally {
    fs.writeFileSync(
      "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/fixup-st-laptop.json",
      JSON.stringify(result, null, 2),
    );
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
