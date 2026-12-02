// Review walk B (w8g-start-tail, W8g-sm2-holdgone and W8g-sm2-prupdate): accepted work kept while
// GitHub's API was cut; its folder removed; GitHub on: Tasks row, drawer, Start dialog, Overview.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-11";
const { openApp, step, api, until, waitForSession } = require(`${WT}/scripts/bench/recorder.cjs`);
const NAME = "review-w8g-start-tail";
const HOME = "/tmp/frbench/review-w8g-start-tail/home";
const out = (s) => console.log(`[walk-b] ${s}`);
const cut = (state) =>
  execFileSync("node", [`${WT}/scripts/bench/cut.mjs`, NAME, "github", state], { stdio: "inherit" });
const OFFLINE = "Write the offline note in offline.md";

async function startFromDialog(page, base, projectId) {
  await page.goto(`${base}/projects/${projectId}`);
  await page.waitForTimeout(2000);
  await page.getByTestId("start-session").first().click();
  const dialog = page.getByTestId("start-session-dialog");
  await dialog.waitFor();
  await page.waitForTimeout(1500);
  return dialog;
}

(async () => {
  const { browser, page } = await openApp(NAME);
  const base = new URL(page.url()).origin;
  try {
    const project = await api(NAME, "POST", "/projects", {
      name: "Kept site",
      goal: "A site",
      repos: ["ada/shared"],
    });
    const pid = project.id;
    out(`project ${pid}`);
    await api(NAME, "POST", `/projects/${pid}/tasks`, {
      title: "Write the notes page in notes.md",
      outcome: "notes.md holds the notes",
      riskTier: 1,
      specialist: "coder",
    });
    // First session with GitHub answering: this computer gets the project's copy.
    let dialog = await startFromDialog(page, base, pid);
    let before = new Set((await api(NAME, "GET", `/sessions?projectId=${pid}`)).map((s) => s.id));
    await dialog.getByTestId("confirm-start-session").click();
    let sid = await until(async () => (await api(NAME, "GET", `/sessions?projectId=${pid}`)).find((s) => !before.has(s.id))?.id ?? null, 30_000, 500, "s1");
    await waitForSession(NAME, sid);
    out("first session ended");
    const offline = await api(NAME, "POST", `/projects/${pid}/tasks`, {
      title: OFFLINE,
      outcome: "offline.md holds one line",
      riskTier: 1,
      specialist: "coder",
    });
    cut("off");
    dialog = await startFromDialog(page, base, pid);
    before = new Set((await api(NAME, "GET", `/sessions?projectId=${pid}`)).map((s) => s.id));
    await dialog.getByTestId("confirm-start-session").click();
    sid = await until(async () => (await api(NAME, "GET", `/sessions?projectId=${pid}`)).find((s) => !before.has(s.id))?.id ?? null, 30_000, 500, "s2");
    await waitForSession(NAME, sid);
    const rows = await api(NAME, "GET", `/projects/${pid}/tasks`);
    out(`row while cut: ${rows.find((t) => t.id === offline.id)?.display?.label}`);
    await page.goto(`${base}/projects/${pid}/tasks`);
    await page.waitForTimeout(2000);
    await step(page, "b tasks kept while github is cut");
    cut("on");
    // Before the folder goes: the Start dialog offers to open the waiting pull request.
    dialog = await startFromDialog(page, base, pid);
    const offered = await step(page, "b start dialog offers the waiting pull request");
    out(`dialog before removal: ${offered.split("\n").filter((l) => /pull request|Nothing|session runs|opens/i.test(l)).join(" | ")}`);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    // The task's folder is removed (as by hand).
    const folder = path.join(HOME, "worktrees", offline.id);
    out(`folder exists: ${fs.existsSync(folder)}; hold: ${fs.existsSync(path.join(folder, ".git", "forerunner-push-held.json"))}`);
    fs.rmSync(folder, { recursive: true, force: true });
    await page.goto(`${base}/projects/${pid}/tasks`);
    await page.waitForTimeout(2500);
    const tasksText = await step(page, "b tasks after the folder is gone");
    out(`tasks: ${tasksText.split("\n").filter((l) => /Accepted|gone|offline/i.test(l)).join(" | ")}`);
    await page.getByText(OFFLINE, { exact: false }).first().click();
    await page.waitForTimeout(1500);
    const drawer = await step(page, "b drawer of the gone task");
    out(`drawer: ${drawer.split("\n").filter((l) => /kept|gone|Redo|pull request/i.test(l)).join(" | ")}`);
    dialog = await startFromDialog(page, base, pid);
    const dtext = await step(page, "b start dialog after the folder is gone");
    out(`dialog after removal: ${dtext.split("\n").filter((l) => /pull request|Nothing|session runs|opens|ready/i.test(l)).join(" | ")}`);
    const startDisabled = await dialog.getByTestId("confirm-start-session").isDisabled().catch(() => null);
    out(`Start disabled: ${startDisabled}`);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click().catch(() => undefined);
    await page.goto(`${base}/projects/${pid}`);
    await page.waitForTimeout(2000);
    const ov = await step(page, "b overview after the folder is gone");
    out(`overview: ${ov.split("\n").slice(0, 40).join(" | ").slice(0, 1500)}`);
    const sessions = await api(NAME, "GET", `/sessions?projectId=${pid}`);
    out(`sessions: ${sessions.length}`);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
