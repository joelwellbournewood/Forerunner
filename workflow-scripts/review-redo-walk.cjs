// Review walk for w8i-redo-words (reviewer's own; not the fixer's script).
//   REPO=<worktree> node review-redo-walk.cjs <bench>
// A bench at FORERUNNER_CHF_PER_USD=1.25 with a GitHub stand-in. Steps as a person:
//  A. Settings: the session budget row of a project with no budget of its own.
//  B. The Start dialog's budget field; Start; the session's cap; the Session page meter's hover.
//  C. GitHub cut; a task accepted while the pull request cannot open; the Overview's Next and
//     Last result (oneplace); the session page.
//  D. The kept work removed; the Overview (Last result, Changed by the last session); the Start
//     dialog's sentence (Redo); no "Give your agent work first".
//  E. Settings "When work is ready": Yes then Close at once; the row afterwards.
//  F. Every [title] on Tasks, Costs, Settings, Session pages: no USD.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const REPO = process.env.REPO;
const R = require(path.join(REPO, "scripts/bench/recorder.cjs"));

const NAME = process.argv[2];
const b = R.bench(NAME);
const enc = encodeURIComponent;
const result = { checks: [] };
const check = (name, ok, detail) => {
  result.checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` :: ${detail}` : ""}`);
};
const text = async (page) => (await page.evaluate(() => document.body.innerText)).replace(/\r/g, "");
const usdTitles = async (page) =>
  page
    .locator("[title]")
    .evaluateAll((els) => els.map((e) => e.getAttribute("title") ?? "").filter((t) => /USD/.test(t)));
const moneyTitles = async (page) =>
  page
    .locator("[title]")
    .evaluateAll((els) => els.map((e) => e.getAttribute("title") ?? "").filter((t) => /CHF|USD/.test(t)));

async function waitIdle(projectId, ms = 240_000) {
  await R.until(
    async () => {
      const list = await R.api(NAME, "GET", `/sessions?projectId=${enc(projectId)}`);
      const all = Array.isArray(list) ? list : (list.sessions ?? []);
      return all.length > 0 && all.every((s) => !["running", "planned", "paused"].includes(s.status));
    },
    ms,
    1000,
    "the project's sessions to end",
  );
}

async function openStartDialog(page, projectId) {
  await page.goto(`${b.uiUrl}/projects/${enc(projectId)}`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("summary").waitFor({ timeout: 20_000 });
  await page.getByTestId("start-session").first().click();
  const dialog = page.getByTestId("start-session-dialog");
  await dialog.waitFor({ timeout: 10_000 });
  await page.waitForTimeout(1500);
  return dialog;
}

async function main() {
  const { browser, page } = await R.openApp(NAME);
  try {
    await page.goto(b.uiUrl, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    await R.skipSetup(page);
    const me = await R.api(NAME, "GET", "/me");
    const project = await R.api(NAME, "POST", "/projects", {
      name: "Kept site",
      goal: "A small site",
      repos: ["bench/seeded"],
    });
    result.projectId = project.id;
    const create = (title, file) =>
      R.api(NAME, "POST", `/projects/${enc(project.id)}/tasks`, {
        title,
        outcome: `${file} is written`,
        acceptanceCriteria: [`${file} exists`],
        priority: "medium",
        status: "ready",
        budgetUsdMicro: 0,
        specialist: "coder",
        riskTier: 1,
      });

    // A. Settings: the session budget row.
    await page.goto(`${b.uiUrl}/settings`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    const capRow = page.locator('[data-testid="setting-row"][data-key="project.session_cap"]').first();
    const capRowText = (await capRow.innerText().catch(() => "")).replace(/\s+/g, " ").trim();
    await R.step(page, "a settings session budget at 1.25");
    check("A Settings session budget row reads CHF 5.00 at 1.25", /CHF 5\.00/.test(capRowText), capRowText);
    const settingsView = await R.api(NAME, "GET", `/settings?scope=project&scopeId=${enc(project.id)}`).catch((e) => String(e));
    result.settingsCap = Array.isArray(settingsView) ? settingsView.find((s) => s.key === "project.session_cap") : settingsView;

    // B. The Start dialog's figure; Start; the session's cap; the meter.
    const first = await create("Write the notes page in notes.md", "notes.md");
    let dialog = await openStartDialog(page, project.id);
    const budgetField = dialog.getByRole("textbox", { name: /Session budget/ });
    const filled = await budgetField.inputValue().catch(() => "");
    await R.step(page, "b start dialog default budget");
    check("B Start dialog's session budget field reads 5.00 at 1.25", filled === "5.00", filled);
    result.startDialogB = await dialog.innerText();
    await dialog.getByTestId("confirm-start-session").click();
    await page.waitForTimeout(2000);
    await waitIdle(project.id);
    const sessions1 = await R.api(NAME, "GET", `/sessions?projectId=${enc(project.id)}`);
    const all1 = Array.isArray(sessions1) ? sessions1 : (sessions1.sessions ?? []);
    const s1 = all1[0];
    result.session1 = { id: s1?.id, status: s1?.status, budgetCap: s1?.budgetCap, spent: s1?.spent };
    check(
      "B the session's cap is CHF 5.00 (USD 4.00 at 1.25)",
      s1?.budgetCap?.chfMicro === 5_000_000 && s1?.budgetCap?.usdMicro === 4_000_000,
      JSON.stringify(s1?.budgetCap),
    );
    await page.goto(`${b.uiUrl}/sessions/${enc(s1.id)}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);
    const meter = page.getByTestId("session-spend").first();
    const meterTitle = await meter.getAttribute("title").catch(() => null);
    const meterText = (await meter.innerText().catch(() => "")).replace(/\s+/g, " ");
    await meter.hover().catch(() => undefined);
    await R.step(page, "b session page meter hover");
    check("B the meter's tooltip is in CHF, no USD", !!meterTitle && !/USD/.test(meterTitle) && /CHF/.test(meterTitle), `${meterTitle} | shown: ${meterText}`);
    check("B no [title] with USD on the session page", (await usdTitles(page)).length === 0, JSON.stringify(await moneyTitles(page)));
    result.session1Page = await text(page);

    // C. GitHub cut; a task accepted while its pull request cannot open.
    execFileSync("node", [path.join(REPO, "scripts/bench/cut.mjs"), NAME, "github", "off"], { stdio: "inherit" });
    const OFFLINE = "Write the offline note in offline.md";
    const offline = await create(OFFLINE, "offline.md");
    const started = await R.startSession(NAME, project.id, "review walk: GitHub cut");
    result.startedOffline = started?.result;
    await waitIdle(project.id);
    const rowOf = async () => (await R.api(NAME, "GET", `/projects/${enc(project.id)}/tasks`)).find((t) => t.id === offline.id);
    const row1 = await rowOf();
    result.offlineRow = row1?.display;
    check("C the task is accepted with its pull request waiting", /pull request opens once GitHub answers/.test(row1?.display?.label ?? ""), row1?.display?.label);
    const sum1 = await R.api(NAME, "GET", `/projects/${enc(project.id)}/summary`);
    result.summaryWaiting = { next: sum1.next, last: sum1.lastSession?.summary, changed: sum1.lastSession?.changedFiles };
    const fullLine = `"${OFFLINE}": its pull request opens at your next Start once GitHub answers.`;
    check("C Next says when the pull request opens", (sum1.next ?? []).includes(fullLine), JSON.stringify(sum1.next));
    check(
      "C the Last result says it once, shorter",
      (sum1.lastSession?.summary ?? "").includes(`Did 1 task: "${OFFLINE}". Its pull request waits for GitHub.`) &&
        !(sum1.lastSession?.summary ?? "").includes("opens at your next Start"),
      sum1.lastSession?.summary,
    );
    await page.goto(`${b.uiUrl}/projects/${enc(project.id)}`, { waitUntil: "domcontentloaded" });
    await page.getByTestId("summary").waitFor({ timeout: 20_000 });
    await page.waitForTimeout(2000);
    await R.step(page, "c overview pull request waits for github");
    const ov1 = await text(page);
    result.overviewWaiting = ov1;
    check("C the Overview shows the full sentence exactly once", ov1.split(fullLine).length - 1 === 1, `count ${ov1.split(fullLine).length - 1}`);
    const sessionsC = await R.api(NAME, "GET", `/sessions?projectId=${enc(project.id)}`);
    const sC = (Array.isArray(sessionsC) ? sessionsC : (sessionsC.sessions ?? []))[0];
    await page.goto(`${b.uiUrl}/sessions/${enc(sC.id)}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);
    await R.step(page, "c session page keeps the full sentence");
    const sp = await text(page);
    check("C the session page keeps the full sentence", sp.includes(fullLine), "");

    // GitHub back; the kept work removed (the task's folder), as a reinstall or a cleanup would.
    execFileSync("node", [path.join(REPO, "scripts/bench/cut.mjs"), NAME, "github", "on"], { stdio: "inherit" });
    const root = path.join(b.home, "worktrees");
    const hit = fs.existsSync(root) ? fs.readdirSync(root).filter((d) => d.includes(offline.id)) : [];
    result.removed = hit.map((d) => path.join(root, d));
    for (const d of hit) fs.rmSync(path.join(root, d), { recursive: true, force: true });
    check("D the task's kept folder was found and removed", hit.length > 0, JSON.stringify(hit));

    // D. The Start dialog first (its check runs the gone sweep), then the Overview.
    dialog = await openStartDialog(page, project.id);
    const dText = await dialog.innerText();
    result.startDialogD = dText;
    await R.step(page, "d start dialog kept work gone");
    const goneBlocked = `Nothing can run: the kept work of "${OFFLINE}" is gone; Redo it in Tasks.`;
    check("D the Start dialog says Redo it in Tasks", dText.includes(goneBlocked), dText.replace(/\n+/g, " | "));
    check("D no 'Give your agent work first'", !dText.includes("Give your agent work first"), "");
    const unblock = dialog.getByTestId("start-session-unblock");
    check("D its link reads Open Tasks", (await unblock.innerText().catch(() => "")).trim() === "Open Tasks", "");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
    const sum2 = await R.api(NAME, "GET", `/projects/${enc(project.id)}/summary`);
    result.summaryGone = { next: sum2.next, last: sum2.lastSession?.summary, changed: sum2.lastSession?.changedFiles };
    const goneFirst = `Did 1 task: "${OFFLINE}". The work kept here for GitHub is not on this computer any more, so no pull request opens. Redo does it again.`;
    check("D the Last result names the task once", (sum2.lastSession?.summary ?? "").split("\n")[0] === goneFirst, sum2.lastSession?.summary);
    check("D no 'Changed by the last session: offline.md'", !(sum2.lastSession?.changedFiles ?? []).includes("offline.md"), JSON.stringify(sum2.lastSession?.changedFiles));
    await page.goto(`${b.uiUrl}/projects/${enc(project.id)}`, { waitUntil: "domcontentloaded" });
    await page.getByTestId("summary").waitFor({ timeout: 20_000 });
    await page.waitForTimeout(2000);
    await R.step(page, "d overview kept work gone");
    const ov2 = await text(page);
    result.overviewGone = ov2;
    check("D the Overview never says Changed by the last session: offline.md", !/Changed by the last session:[^\n]*offline\.md/.test(ov2), "");
    // Tasks: the row's words, Redo offered.
    await page.goto(`${b.uiUrl}/projects/${enc(project.id)}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    await R.step(page, "d tasks row kept work gone");
    check("F no [title] with USD on Tasks", (await usdTitles(page)).length === 0, JSON.stringify(await moneyTitles(page)));
    await page.goto(`${b.uiUrl}/projects/${enc(project.id)}/costs`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    await R.step(page, "f costs no usd tooltips");
    check("F no [title] with USD on Costs", (await usdTitles(page)).length === 0, JSON.stringify(await moneyTitles(page)));

    // E. Settings: "When work is ready" Yes, then Close at once.
    await page.goto(`${b.uiUrl}/settings`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    check("F no [title] with USD on Settings", (await usdTitles(page)).length === 0, JSON.stringify(await moneyTitles(page)));
    const key = "project.start_by_itself";
    const row = page.locator(`[data-testid="setting-row"][data-key="${key}"]`).first();
    const det = page.locator("details").filter({ has: row }).first();
    if ((await det.count()) && !(await det.evaluate((d) => d.open))) await det.locator("summary").first().click();
    await row.scrollIntoViewIfNeeded();
    const value = async () => (await row.getByTestId("setting-value-cell").innerText().catch(() => "")).trim();
    result.whenReadyBefore = await value();
    await row.getByTestId("setting-change").click();
    const sd = page.getByTestId("setting-dialog");
    await sd.getByTestId("setting-value").selectOption("true");
    await sd.getByTestId("setting-apply").click();
    const asked = await sd.getByTestId("command-pending").waitFor({ timeout: 5_000 }).then(() => true).catch(() => false);
    result.whenReadyAsked = asked;
    if (asked) {
      await R.step(page, "e when work is ready confirm card");
      result.whenReadyCard = await sd.innerText();
      await sd.getByTestId("command-yes").click();
    }
    await sd.getByRole("button", { name: "Close" }).click();
    await sd.waitFor({ state: "hidden", timeout: 10_000 });
    result.whenReadyRightAfter = await value();
    let after = "";
    for (let i = 0; i < 24; i++) {
      after = await value();
      if (after === "Start a session by itself") break;
      await page.waitForTimeout(500);
    }
    result.whenReadyAfter = after;
    await R.step(page, "e when work is ready after close");
    check("E the row shows the new value after Yes then Close", after === "Start a session by itself", `${result.whenReadyBefore} -> ${result.whenReadyRightAfter} -> ${after}`);
    // Put it back off so nothing starts by itself on the bench.
    await row.getByTestId("setting-change").click();
    await sd.getByTestId("setting-value").selectOption("false");
    await sd.getByTestId("setting-apply").click();
    if (await sd.getByTestId("command-pending").waitFor({ timeout: 5_000 }).then(() => true).catch(() => false))
      await sd.getByTestId("command-yes").click();
    await page.waitForTimeout(1500);
    await sd.getByRole("button", { name: "Close" }).click().catch(() => undefined);
    result.whenReadyEnd = await value();
    void me;
    void first;
  } finally {
    fs.writeFileSync(path.join(b.home, "..", "steps", "review-walk-result.json"), JSON.stringify(result, null, 2));
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
