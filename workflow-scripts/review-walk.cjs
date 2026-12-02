// Reviewer walk for w8h-github-work-rest (W8f-left-2 acceptance, then a Redo regression probe).
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-2";
const R = require(path.join(WT, "scripts/bench/recorder.cjs"));
const NAME = "review-w8h-github-work-rest";
const BENCH = path.join("/tmp/frbench", NAME);
const enc = encodeURIComponent;
const resultFile = path.join(BENCH, "steps", "review-walk-result.json");
fs.mkdirSync(path.join(BENCH, "steps"), { recursive: true });
const result = { checks: [], notes: [] };
const out = (s) => console.log(`[review-walk] ${s}`);
const check = (name, ok, detail = "") => {
  result.checks.push({ name, ok: !!ok, detail: String(detail).slice(0, 3000) });
  out(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${String(detail).slice(0, 700)}` : ""}`);
};
const save = () => fs.writeFileSync(resultFile, JSON.stringify(result, null, 2));
const TITLE = "Write the about page in about.md";
const OTHER = "Write the team list in team.md";
const OWN = "Write the contact page in contact.md";
const hostCfg = JSON.parse(fs.readFileSync(path.join(BENCH, "githost.json"), "utf8"));
async function asLogin(login, method, p, body) {
  const res = await fetch(`${hostCfg.url}${p}`, {
    method,
    headers: {
      authorization: `token ${hostCfg.users[login].token}`,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${p}: ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
function bobBranch(branch) {
  const bare = path.join(BENCH, "githost", "team", "shared.git");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-walk-"));
  const g = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  g("clone", "-q", bare, "c");
  const c = path.join(dir, "c");
  const gc = (...args) => execFileSync("git", ["-C", c, ...args], { encoding: "utf8" }).trim();
  gc("checkout", "-q", "-b", branch);
  fs.writeFileSync(path.join(c, "about.md"), "# About\n\nThe team behind the site.\n");
  gc("add", "about.md");
  gc("-c", "user.name=Bob", "-c", "user.email=bob@users.noreply.example", "commit", "-q", "-m", TITLE);
  gc("push", "-q", "origin", branch);
  fs.rmSync(dir, { recursive: true, force: true });
}
const tasks = (projectId) => R.api(NAME, "GET", `/projects/${enc(projectId)}/tasks`);
const sessionsOf = (projectId) => R.api(NAME, "GET", `/sessions?projectId=${enc(projectId)}`);
async function personLines(sessionId) {
  return (await R.api(NAME, "GET", `/sessions/${enc(sessionId)}/events`))
    .filter((e) => e.audience === "person")
    .map((e) => e.text);
}
async function pressStart(page, b, projectId, label, waitEnd = true) {
  const before = new Set((await sessionsOf(projectId)).map((s) => s.id));
  await page.goto(`${b.uiUrl}/projects/${enc(projectId)}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
  await R.step(page, `${label}-before-start`);
  const startButton = page.getByTestId("start-session").first();
  await startButton.scrollIntoViewIfNeeded();
  await startButton.click({ timeout: 20_000 });
  const dialog = page.getByTestId("start-session-dialog");
  await dialog.waitFor({ state: "visible", timeout: 20_000 });
  const dialogText = await R.step(page, `${label}-start-dialog`);
  const confirm = dialog.getByTestId("confirm-start-session");
  if (await confirm.isDisabled()) return { started: false, dialog: await dialog.innerText() };
  await confirm.click();
  let id = null;
  await R.until(
    async () => {
      const s = (await sessionsOf(projectId)).find((x) => !before.has(x.id));
      if (s) id = s.id;
      return !!s && (!waitEnd || (s.status !== "running" && s.status !== "planned"));
    },
    240_000,
    1000,
    `${label}: the session`,
  );
  await page.waitForTimeout(1500);
  return { started: true, id, dialogText };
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
    const branch = "fr/b0b0b0b0-write-the-about-page-in-about-md";
    bobBranch(branch);
    const pr = await asLogin("bob", "POST", "/repos/team/shared/pulls", {
      title: TITLE,
      head: branch,
      base: "main",
      body: `${TITLE}.\n\n<!-- forerunner:pr project=${enc(projectId)} task=b0b0b0b0task -->`,
    });
    await asLogin("bob", "PUT", `/repos/team/shared/pulls/${pr.number}/merge`, { merge_method: "merge" });
    result.notes.push(`bob's pull request #${pr.number} merged`);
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
    const said = `"${TITLE}" is done in bob's merged pull request #${pr.number}: mark it done in Tasks.`;
    const label = `Done in bob's merged pull request #${pr.number}`;
    const started = await pressStart(page, b, projectId, "a01");
    check("A1 Start dialog opened and Start pressed", started.started, JSON.stringify(started).slice(0, 800));
    result.notes.push(`start dialog: ${started.dialogText}`);
    await page.goto(`${b.uiUrl}/sessions/${enc(started.id)}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const sessionText = await R.step(page, "a02-session-log");
    const lines = await personLines(started.id);
    check("A2 session log says it once", lines.filter((l) => l === said).length === 1, lines.join(" | "));
    check("A2b session page shows it", sessionText.includes(said), sessionText.slice(0, 1500));
    const detail = await R.api(NAME, "GET", `/tasks/${enc(task.id)}`);
    check("A3 no run of the same task", (detail.runs ?? []).length === 0, JSON.stringify(detail.runs ?? []).slice(0, 300));
    const costs = await R.api(NAME, "GET", `/costs?projectId=${enc(projectId)}`);
    const cost = costs.byTask.find((x) => x.key === task.id)?.cost.usdMicro ?? 0;
    check("A3b nothing spent on it", cost === 0, String(cost));
    const specialistCalls = R.modelCalls(NAME, "specialist").filter((r) =>
      JSON.stringify(r.messages ?? "").includes(`about.md`) && JSON.stringify(r.messages ?? "").includes("## Task"),
    ).length;
    result.notes.push(`specialist calls mentioning about.md in a task brief: ${specialistCalls}`);
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const row = page.locator(`[data-testid="task-row"][data-task-id="${task.id}"]`);
    await row.waitFor({ timeout: 20_000 });
    const rowText = await row.innerText();
    await R.step(page, "a04-tasks-row");
    check("A4 row: merged label, Mark done, no Pause", rowText.includes(label) && rowText.includes("Mark done") && !rowText.includes("Pause"), rowText);
    await row.getByTestId("task-title").click();
    const drawer = page.getByTestId("task-drawer");
    await drawer.waitFor({ timeout: 20_000 });
    await page.waitForTimeout(800);
    const drawerText = await drawer.innerText();
    await R.step(page, "a05-drawer");
    check("A5 drawer: sentence, Mark done with its explanation", drawerText.includes(said) && drawerText.includes("Mark done"), drawerText.slice(0, 1500));
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    const overview = await R.step(page, "a06-overview");
    check("A6 Next says it", overview.includes(said), overview.slice(0, 1500));
    const card = await R.api(NAME, "GET", `/projects/${enc(projectId)}`);
    check("A6b header", (card.statusLine?.text ?? "") === `1 task is done in bob's merged pull request #${pr.number}: mark it done`, card.statusLine?.text);
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const phone = await R.step(page, "a07-tasks-375");
    const hscroll = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check("A7 375 px: label shown, no horizontal scroll", phone.includes(label) && !hscroll, `hscroll=${hscroll}`);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const row2 = page.locator(`[data-testid="task-row"][data-task-id="${task.id}"]`);
    await row2.getByTestId("task-title").click();
    const drawer2 = page.getByTestId("task-drawer");
    await drawer2.getByTestId("drawer-action-mark_done").click();
    const dialog = page.getByTestId("action-dialog");
    await dialog.waitFor({ timeout: 20_000 });
    const dialogText = await dialog.innerText();
    await R.step(page, "a08-mark-done-dialog");
    check("A8 dialog explains Mark done, no note field", dialogText.includes("Closes it as done: the merged pull request did this work, so nothing runs.") && !dialogText.includes("Note for the agent"), dialogText);
    await dialog.getByTestId("confirm-action").click();
    await page.waitForTimeout(2500);
    const after = await R.step(page, "a09-after-mark-done");
    const now = (await tasks(projectId)).find((t) => t.id === task.id);
    check("A9 done with the pull request named", now?.status === "done" && now?.display?.label === label, `${now?.status} ${now?.display?.label}`);
    const undoShown = (await page.getByTestId("task-moved-undo").count()) > 0;
    const movedShown = (await page.getByTestId("task-moved").count()) > 0;
    check("A9b an Undo right after Mark done (design 3.5: every action has one Undo)", undoShown, `task-moved shown=${movedShown}, undo shown=${undoShown}; page: ${after.slice(0, 600)}`);
    const costs2 = await R.api(NAME, "GET", `/costs?projectId=${enc(projectId)}`);
    check("A9c still nothing spent on it", (costs2.byTask.find((x) => x.key === task.id)?.cost.usdMicro ?? 0) === 0, "");

    // Part B: a Redo of your own merged task, stopped during its review.
    const own = await R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
      title: OWN,
      outcome: "contact.md lists how to reach the team",
      riskTier: 1,
      specialist: "coder",
    });
    const s1 = await pressStart(page, b, projectId, "b01");
    check("B1 own task's first session ran", s1.started, "");
    let ownRow = (await tasks(projectId)).find((t) => t.id === own.id);
    result.notes.push(`own after first session: ${ownRow?.status} ${ownRow?.display?.label} branch=${ownRow?.branch} pr=${ownRow?.prUrl ?? ownRow?.pr_url}`);
    const prs = await asLogin("ada", "GET", "/repos/team/shared/pulls?state=all");
    const ownPr = prs.find((p) => p.title === OWN);
    check("B2 own pull request opened", !!ownPr, prs.map((p) => `#${p.number} ${p.title} ${p.state}`).join("; "));
    await asLogin("ada", "PUT", `/repos/team/shared/pulls/${ownPr.number}/merge`, { merge_method: "merge" });
    await page.waitForTimeout(3000);
    ownRow = (await tasks(projectId)).find((t) => t.id === own.id);
    // Redo with a note, pressed in the drawer.
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const ownLoc = page.locator(`[data-testid="task-row"][data-task-id="${own.id}"]`);
    await ownLoc.getByTestId("task-title").click();
    const d3 = page.getByTestId("task-drawer");
    await d3.getByTestId("drawer-action-redo").click();
    const rd = page.getByTestId("action-dialog");
    await rd.waitFor({ timeout: 20_000 });
    await rd.locator("textarea").fill("Add the office hours too");
    await R.step(page, "b03-redo-dialog");
    await rd.getByTestId("confirm-action").click();
    await page.waitForTimeout(2000);
    ownRow = (await tasks(projectId)).find((t) => t.id === own.id);
    check("B3 redo makes it ready", ownRow?.status === "ready", `${ownRow?.status} ${ownRow?.display?.label} ${ownRow?.reason ?? ""}`);
    const s2 = await pressStart(page, b, projectId, "b04", false);
    await R.until(
      async () => {
        const r = (await tasks(projectId)).find((t) => t.id === own.id);
        return r?.status === "in_review";
      },
      120_000,
      500,
      "the redo to be in review",
    );
    await page.goto(`${b.uiUrl}/sessions/${enc(s2.id)}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    await page.getByTestId("stop-now").click();
    await page.getByTestId("stop-session").click();
    await R.until(
      async () => (await R.api(NAME, "GET", `/sessions/${enc(s2.id)}`)).status !== "running",
      120_000,
      1000,
      "the stopped session to end",
    );
    await page.waitForTimeout(3000);
    await R.step(page, "b05-stopped");
    ownRow = (await tasks(projectId)).find((t) => t.id === own.id);
    result.notes.push(`own after stop: ${ownRow?.status} ${ownRow?.display?.label} branch=${ownRow?.branch}`);
    const s3 = await pressStart(page, b, projectId, "b06");
    const l3 = s3.id ? await personLines(s3.id) : [];
    result.notes.push(`third session (started=${s3.started}): ${l3.join(" | ")}; dialog: ${s3.dialogText ?? s3.dialog}`);
    if (s3.id) {
      await page.goto(`${b.uiUrl}/sessions/${enc(s3.id)}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1500);
      await R.step(page, "b07-third-session");
    }
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const ownText = await page.locator(`[data-testid="task-row"][data-task-id="${own.id}"]`).innerText();
    await R.step(page, "b08-own-row");
    check("B4 the redone task is not held by its own merged pull request", !/merged pull request/.test(ownText) && !l3.some((l) => /merged pull request/.test(l)), `row: ${ownText} | lines: ${l3.join(" | ")} | dialog: ${s3.dialogText ?? s3.dialog ?? ""}`);
  } catch (e) {
    check("walk", false, e.stack || String(e));
  } finally {
    save();
    await browser.close();
    out(`${result.checks.filter((c) => c.ok).length}/${result.checks.length} checks pass`);
  }
})();
