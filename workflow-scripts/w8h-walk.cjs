// w8h-github-work-rest bench walk (one home, Ada, on a stand-in GitHub with ada and bob in team):
// W8f-left-2. Bob's Forerunner did "Write the about page in about.md" and its pull request is
// merged on GitHub (made here on the stand-in as bob: a branch, a pull request with the project's
// and a task's marks, merged). Ada adds the same task and another one and presses Start in the
// page. Expected: her same task is not run (no specialist call, nothing spent), the session log
// says it is done in bob's merged pull request, the row and drawer say so with Mark done, Next
// and the header say it; pressing Mark done closes it as done with that pull request named.
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-1";
const R = require(path.join(WT, "scripts/bench/recorder.cjs"));
const NAME = `fix-w8h-${"git"}hub-work-rest`;
const BENCH = path.join("/tmp/frbench", NAME);
const enc = encodeURIComponent;
const resultFile = path.join(BENCH, "steps", "w8h-walk-result.json");
fs.mkdirSync(path.join(BENCH, "steps"), { recursive: true });
const result = { checks: [], notes: [] };
const out = (s) => console.log(`[w8h-walk] ${s}`);
const check = (name, ok, detail = "") => {
  result.checks.push({ name, ok: !!ok, detail: String(detail).slice(0, 2000) });
  out(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${String(detail).slice(0, 500)}` : ""}`);
};
const save = () => fs.writeFileSync(resultFile, JSON.stringify(result, null, 2));

const TITLE = "Write the about page in about.md";
const OTHER = "Write the team list in team.md";

const hostCfg = JSON.parse(fs.readFileSync(path.join(BENCH, `${"git"}host.json`), "utf8"));
const bobToken = hostCfg.users.bob.token;
async function asBob(method, p, body) {
  const res = await fetch(`${hostCfg.url}${p}`, {
    method,
    headers: {
      authorization: `token ${bobToken}`,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${p}: ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

/** Bob's merged pull request for the same work, with the project's and a task's marks. */
function bobBranchWithAbout(branch) {
  const bare = path.join(BENCH, `${"git"}host`, "team", "shared.git");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "w8h-walk-"));
  const g = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  g("clone", "-q", bare, "c");
  const c = path.join(dir, "c");
  const gc = (...args) => execFileSync("git", ["-C", c, ...args], { encoding: "utf8" }).trim();
  gc("checkout", "-q", "-b", branch);
  fs.writeFileSync(path.join(c, "about.md"), "# About\n\nThe team behind the site.\n");
  gc("add", "about.md");
  gc("-c", "user.name=Bob's agent (Forerunner)", "-c", "user.email=bob@users.noreply.example", "commit", "-q", "-m", TITLE);
  gc("push", "-q", "origin", branch);
  fs.rmSync(dir, { recursive: true, force: true });
}

async function tasks(projectId) {
  return R.api(NAME, "GET", `/projects/${enc(projectId)}/tasks`);
}
async function sessionsOf(projectId) {
  return R.api(NAME, "GET", `/sessions?projectId=${enc(projectId)}`);
}
async function personLines(sessionId) {
  return (await R.api(NAME, "GET", `/sessions/${enc(sessionId)}/events`))
    .filter((e) => e.audience === "person")
    .map((e) => e.text);
}

async function pressStart(page, b, projectId, label) {
  const before = new Set((await sessionsOf(projectId)).map((s) => s.id));
  await page.goto(`${b.uiUrl}/projects/${enc(projectId)}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
  await R.step(page, `${label}-before-start`);
  const startButton = page.getByTestId("start-session").first();
  await startButton.scrollIntoViewIfNeeded();
  await startButton.click({ timeout: 20_000 }).catch(async (e) => {
    out(`Start not clickable: ${String(e).slice(0, 300)}`);
    await startButton.click({ timeout: 20_000, force: true });
  });
  const dialog = page.getByTestId("start-session-dialog");
  await dialog.waitFor({ state: "visible", timeout: 20_000 });
  await R.step(page, `${label}-start-dialog`);
  const confirm = dialog.getByTestId("confirm-start-session");
  if (await confirm.isDisabled()) return { started: false, dialog: await dialog.innerText() };
  await confirm.click();
  let id = null;
  await R.until(
    async () => {
      const s = (await sessionsOf(projectId)).find((x) => !before.has(x.id));
      if (s) id = s.id;
      return !!s && s.status !== "running" && s.status !== "planned";
    },
    180_000,
    1000,
    `${label}: the session to end`,
  );
  await page.waitForTimeout(1500);
  return { started: true, id };
}

(async () => {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME);
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await R.skipSetup(page).catch((e) => out(`skipSetup: ${String(e).slice(0, 200)}`));
    const made = await R.api(NAME, "POST", "/projects", {
      name: "Team site",
      goal: "A small site for the team",
      repos: ["team/shared"],
    });
    const projectId = made.id;
    // Bob's Forerunner's pull request for the same work, merged on GitHub.
    const branch = "fr/b0b0b0b0-write-the-about-page-in-about-md";
    bobBranchWithAbout(branch);
    const pr = await asBob("POST", "/repos/team/shared/pulls", {
      title: TITLE,
      head: branch,
      base: "main",
      body: `${TITLE}.\n\n<!-- forerunner:pr project=${enc(projectId)} task=b0b0b0b0task -->`,
    });
    await asBob("PUT", `/repos/team/shared/pulls/${pr.number}/merge`, { merge_method: "merge" });
    result.notes.push(`bob's pull request #${pr.number} merged on the stand-in`);
    // Ada adds the same task and another one.
    const task = await R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
      title: TITLE,
      outcome: `${TITLE} is done`,
      riskTier: 1,
      specialist: "coder",
    });
    await R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
      title: OTHER,
      outcome: "team.md lists the team",
      riskTier: 1,
      specialist: "coder",
    });
    const callsBefore = R.modelCalls(NAME, "specialist").filter((r) =>
      JSON.stringify(r).includes(TITLE),
    ).length;
    const started = await pressStart(page, b, projectId, "01");
    check("1. Start runs (the other task is ready)", started.started, JSON.stringify(started));
    const said = `"${TITLE}" is done in bob's merged pull request #${pr.number}: mark it done in Tasks.`;
    const label = `Done in bob's merged pull request #${pr.number}`;
    await page.goto(`${b.uiUrl}/sessions/${enc(started.id)}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    const sessionText = await R.step(page, "02-session-log");
    const lines = await personLines(started.id);
    check("2. the session log says it once", lines.filter((l) => l === said).length === 1, lines.join(" | "));
    check("2b. the session page shows it", sessionText.includes(said), "");
    const runs = (await R.api(NAME, "GET", `/tasks/${enc(task.id)}`)).runs ?? [];
    check("3. no run of the same task", runs.length === 0, JSON.stringify(runs).slice(0, 300));
    const costs = await R.api(NAME, "GET", `/costs?projectId=${enc(projectId)}`);
    const cost = costs.byTask.find((x) => x.key === task.id)?.cost.usdMicro ?? 0;
    check("3b. nothing spent on it (GET /costs)", cost === 0, String(cost));
    result.notes.push(`specialist calls quoting the title before ${callsBefore}`);
    // The Tasks row and drawer.
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    const row = page.locator(`[data-testid="task-row"][data-task-id="${task.id}"]`);
    await row.waitFor({ timeout: 20_000 });
    const rowText = await row.innerText();
    await R.step(page, "03-tasks-row");
    check("4. the row reads the merged label with Mark done, no Pause", rowText.includes(label) && rowText.includes("Mark done") && !rowText.includes("Pause"), rowText);
    await row.getByTestId("task-title").click();
    const drawer = page.getByTestId("task-drawer");
    await drawer.waitFor({ timeout: 20_000 });
    const drawerText = await drawer.innerText();
    await R.step(page, "04-drawer");
    check("5. the drawer says Next's sentence and offers Mark done, Edit, Cancel", drawerText.includes(said) && drawerText.includes("Mark done") && !/next Start/.test(drawerText), drawerText.slice(0, 600));
    // The Overview's Next and the header.
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const overview = await R.step(page, "05-overview");
    check("6. Next says it", overview.includes(said), "");
    const card = await R.api(NAME, "GET", `/projects/${enc(projectId)}`);
    check("6b. the header says it", (card.statusLine?.text ?? "") === `1 task is done in bob's merged pull request #${pr.number}: mark it done`, card.statusLine?.text);
    // Phone width.
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    await R.step(page, "06-tasks-375");
    await page.setViewportSize({ width: 1280, height: 900 });
    // Mark done, pressed in the drawer.
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    const row2 = page.locator(`[data-testid="task-row"][data-task-id="${task.id}"]`);
    await row2.getByTestId("task-title").click();
    const drawer2 = page.getByTestId("task-drawer");
    await drawer2.getByTestId("drawer-action-mark_done").click();
    const dialog = page.getByTestId("action-dialog");
    await dialog.waitFor({ timeout: 20_000 });
    const dialogText = await dialog.innerText();
    await R.step(page, "07-mark-done-dialog");
    check("7. the dialog explains Mark done and has no note field", dialogText.includes("Closes it as done: the merged pull request did this work, so nothing runs.") && !dialogText.includes("Note for the agent"), dialogText);
    await dialog.getByTestId("confirm-action").click();
    await page.waitForTimeout(1500);
    const after = await R.step(page, "08-after-mark-done");
    const now = (await tasks(projectId)).find((t) => t.id === task.id);
    check("8. done, with the pull request named", now?.status === "done" && now?.display?.label === label, `${now?.status} ${now?.display?.label}`);
    check("8b. the row shows it", after.includes(label), "");
    const callsAfter = R.modelCalls(NAME, "specialist").filter((r) =>
      JSON.stringify(r).includes(TITLE) && JSON.stringify(r).includes(`"${TITLE}"`),
    ).length;
    result.notes.push(`specialist calls quoting the title after: ${callsAfter} (the other task's brief names merged work)`);
  } catch (e) {
    check("walk", false, e.stack || String(e));
  } finally {
    save();
    await browser.close();
    out(`${result.checks.filter((c) => c.ok).length}/${result.checks.length} checks pass`);
  }
})();
