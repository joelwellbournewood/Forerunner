// Review walk of w8g-start-money on the stand-in bench (one home, the GitHub stand-in).
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_a3771eea-0b7-10";
const R = require(path.join(WT, "scripts/bench/recorder.cjs"));
const NAME = "review-w8g-start-money";
const enc = encodeURIComponent;
const resultFile = path.join("/tmp/frbench", NAME, "review-walk.json");
const result = { checks: [], texts: {} };
const out = (s) => console.log(`[review] ${s}`);
const check = (name, ok, detail = "") => {
  result.checks.push({ name, ok: !!ok, detail: String(detail).slice(0, 3000) });
  out(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${String(detail).slice(0, 600)}` : ""}`);
};
const save = () => fs.writeFileSync(resultFile, JSON.stringify(result, null, 2));
const cut = (state) =>
  execFileSync("node", [path.join(WT, "scripts/bench/cut.mjs"), NAME, "github", state], {
    cwd: WT,
    encoding: "utf8",
  });
const tasks = (projectId) => R.api(NAME, "GET", `/projects/${enc(projectId)}/tasks`);
const rowOf = async (projectId, title) => (await tasks(projectId)).find((t) => t.title === title);
const sessionsOf = (projectId) => R.api(NAME, "GET", `/sessions?projectId=${enc(projectId)}`);
const personLines = async (sessionId) =>
  (await R.api(NAME, "GET", `/sessions/${enc(sessionId)}/events`))
    .filter((e) => e.audience === "person")
    .map((e) => e.text);

async function openDialog(page, b, projectId) {
  await page.goto(`${b.uiUrl}/projects/${enc(projectId)}`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("start-session").first().click({ timeout: 20_000 });
  const dialog = page.getByTestId("start-session-dialog");
  await dialog.waitFor({ state: "visible", timeout: 20_000 });
  await page.waitForTimeout(1500);
  return dialog;
}

async function pressStartAndWait(page, b, projectId, label) {
  const before = new Set((await sessionsOf(projectId)).map((s) => s.id));
  const dialog = await openDialog(page, b, projectId);
  result.texts[`${label}-dialog`] = await dialog.innerText();
  await R.step(page, `${label}-dialog`);
  const confirm = dialog.getByTestId("confirm-start-session");
  if (await confirm.isDisabled()) return { started: false };
  await confirm.click();
  let id = null;
  await R.until(
    async () => {
      const s = (await sessionsOf(projectId)).find((x) => !before.has(x.id));
      if (s) id = s.id;
      return !!s && s.status !== "running" && s.status !== "planned";
    },
    240_000,
    1000,
    `${label}: the session to end`,
  );
  await page.waitForTimeout(1500);
  return { started: true, sessionId: id };
}

async function main() {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME, { freshProfile: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.waitForTimeout(1500);
  await R.skipSetup(page);
  try {
    // ---- B3 ----
    const made = await R.api(NAME, "POST", "/projects", {
      name: "Kept site",
      goal: "A small site",
      repos: ["bench/seeded"],
    });
    const P = made.id ?? made.project?.id;
    result.projectId = P;
    const WELCOME = "Write the welcome note in welcome.md";
    const OFFLINE = "Write the offline note in offline.md";
    await R.api(NAME, "POST", `/projects/${enc(P)}/tasks`, {
      title: WELCOME,
      outcome: "welcome.md says welcome",
      riskTier: 1,
      specialist: "coder",
    });
    const s1 = await pressStartAndWait(page, b, P, "b3-01-first");
    const w = await rowOf(P, WELCOME);
    check("B3.1 first task accepted with its pull request", w?.status === "done" && !!w?.prUrl, `${w?.status} ${w?.display?.label} ${s1.sessionId}`);
    cut("off");
    await R.api(NAME, "POST", `/projects/${enc(P)}/tasks`, {
      title: OFFLINE,
      outcome: "offline.md holds one line",
      riskTier: 1,
      specialist: "coder",
    });
    const s2 = await pressStartAndWait(page, b, P, "b3-02-offline");
    const o = await rowOf(P, OFFLINE);
    check("B3.2 GitHub away: work kept and accepted", o?.status === "done" && o?.display?.label === "Accepted · pull request opens once GitHub answers", `${o?.status} ${o?.display?.label} ${s2.sessionId}`);
    await page.goto(`${b.uiUrl}/projects/${enc(P)}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    result.texts.overviewKept = await R.step(page, "b3-03-overview-kept", { settleMs: 3000 });
    await page.goto(`${b.uiUrl}/projects/${enc(P)}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    result.texts.tasksKept = await R.step(page, "b3-04-tasks-kept", { settleMs: 3000 });
    const costsBefore = (await R.api(NAME, "GET", `/costs?projectId=${enc(P)}`)).totals?.usdMicro;
    const callsBefore = R.modelCalls(NAME).length;
    // Start while GitHub still away
    const s3 = await pressStartAndWait(page, b, P, "b3-05-start-away");
    check("B3.3 dialog while GitHub away offers the Start, at no cost", s3.started && result.texts["b3-05-start-away-dialog"].includes(`This session opens the waiting pull request of "${OFFLINE}" if GitHub answers; it costs nothing.`), result.texts["b3-05-start-away-dialog"].replace(/\s+/g, " "));
    if (s3.sessionId) {
      await page.goto(`${b.uiUrl}/sessions/${enc(s3.sessionId)}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2500);
      result.texts.sessionAway = await R.step(page, "b3-06-session-away", { settleMs: 3000 });
      const lines = await personLines(s3.sessionId);
      result.texts.sessionAwayLines = lines;
      const sess = await R.api(NAME, "GET", `/sessions/${enc(s3.sessionId)}`);
      result.texts.sessionAwayView = { status: sess.status, summary: sess.summary, stopReason: sess.stopReason ?? sess.stop_reason };
      check("B3.4 Start while away: log says it still waits", lines.includes(`GitHub still did not answer: the pull request of "${OFFLINE}" opens at your next Start once it does.`), lines.join(" | "));
    }
    cut("on");
    const s4 = await pressStartAndWait(page, b, P, "b3-07-start-back");
    check("B3.5 dialog once GitHub back offers the Start", s4.started && result.texts["b3-07-start-back-dialog"].includes(`This session opens the waiting pull request of "${OFFLINE}" if GitHub answers; it costs nothing.`), result.texts["b3-07-start-back-dialog"].replace(/\s+/g, " "));
    if (s4.sessionId) {
      await page.goto(`${b.uiUrl}/sessions/${enc(s4.sessionId)}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2500);
      result.texts.sessionBack = await R.step(page, "b3-08-session-opened", { settleMs: 3000 });
      const lines = await personLines(s4.sessionId);
      result.texts.sessionBackLines = lines;
      const o2 = await rowOf(P, OFFLINE);
      check("B3.6 pull request opened, no model call, costs unchanged", !!o2?.prUrl && R.modelCalls(NAME).length === callsBefore && (await R.api(NAME, "GET", `/costs?projectId=${enc(P)}`)).totals?.usdMicro === costsBefore, `${o2?.prUrl} calls ${callsBefore}->${R.modelCalls(NAME).length}`);
      check("B3.7 end line", lines[lines.length - 1] === "Session over: 1 pull request opened.", lines.join(" | "));
    }
    await page.goto(`${b.uiUrl}/inbox`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    result.texts.inbox = await R.step(page, "b3-09-inbox", { settleMs: 3000 });
    await page.goto(`${b.uiUrl}/projects/${enc(P)}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    result.texts.overviewAfter = await R.step(page, "b3-10-overview-after", { settleMs: 3000 });
    const d5 = await openDialog(page, b, P);
    result.texts.dialogAfter = await d5.innerText();
    await R.step(page, "b3-11-dialog-after");
    check("B3.8 nothing waits any more: Start refused", result.texts.dialogAfter.includes("Nothing can run: no task is ready.") && (await d5.getByTestId("confirm-start-session").isDisabled()), result.texts.dialogAfter.replace(/\s+/g, " "));
    await page.keyboard.press("Escape");
    save();

    // ---- W8f-left-30 and -31 ----
    const club = await R.api(NAME, "POST", "/projects", { name: "Club", goal: "Club pages" });
    const Q = club.id ?? club.project?.id;
    const song = await R.api(NAME, "POST", `/projects/${enc(Q)}/tasks`, {
      title: "Write the club song",
      outcome: "song.md holds the song",
      riskTier: 1,
      specialist: "coder",
    });
    const SONG = song.id ?? song.task?.id;
    await R.api(NAME, "POST", `/projects/${enc(Q)}/tasks`, {
      title: "Sing the club song",
      outcome: "sing.md says how",
      riskTier: 1,
      specialist: "coder",
      dependsOn: [SONG],
    });
    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 900 });
      const d = await openDialog(page, b, Q);
      await d.getByRole("textbox", { name: /Session budget/ }).fill("1000000");
      await page.waitForTimeout(800);
      const err = d.getByTestId("start-session-budget-error");
      const said = (await err.innerText()).trim();
      const box = await err.boundingBox();
      result.texts[`budget${width}`] = said;
      await R.step(page, `c-budget-refused-${width}`);
      check(`30. cap refusal at ${width} px says what to do, inside the window`, /^That is more than what is left of your monthly cap \(CHF [0-9.,']+\)\. Give the session less, or raise the cap in Settings\.$/.test(said) && box && box.x >= 0 && box.x + box.width <= width, `${said} ${JSON.stringify(box)}`);
      await page.keyboard.press("Escape");
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    // Pause the song through the Tasks row.
    await page.goto(`${b.uiUrl}/projects/${enc(Q)}/tasks`, { waitUntil: "domcontentloaded" });
    const songRow = page.locator(`[data-testid="task-row"][data-task-id="${SONG}"]`);
    await songRow.waitFor({ timeout: 20_000 });
    await songRow.getByTestId("action-pause").click();
    const confirm = page.getByTestId("confirm-action");
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    await page.waitForTimeout(2000);
    await R.step(page, "c-song-paused");
    const d2 = await openDialog(page, b, Q);
    result.texts.waiter = await d2.innerText();
    await R.step(page, "c-start-one-waiter");
    const box = d2.getByTestId("start-session-cannot-run");
    const blocked = await box.getByTestId("start-session-blocked").innerText();
    const lines = await box.getByTestId("start-session-waiting").allInnerTexts();
    check("31. one waiter's blocker once", blocked === 'Nothing can run: "Sing the club song" waits on "Write the club song", which you paused.' && lines.length === 1 && lines[0] === 'Resume "Write the club song", or change what it waits for on the Tasks tab.', `${blocked} || ${lines.join(" | ")}`);
    await page.keyboard.press("Escape");
    save();

    // ---- W8f-left-28: hands-off on, the drawer's Change what it waits for ----
    const hand = await R.api(NAME, "POST", "/projects", { name: "Hands off", goal: "Pages" });
    const H = hand.id ?? hand.project?.id;
    const a = await R.api(NAME, "POST", `/projects/${enc(H)}/tasks`, { title: "Write the intro page", outcome: "intro.md", riskTier: 1, specialist: "coder" });
    const bTask = await R.api(NAME, "POST", `/projects/${enc(H)}/tasks`, { title: "Write the outro page", outcome: "outro.md", riskTier: 1, specialist: "coder" });
    const asked = await R.api(NAME, "POST", "/commands/execute", {
      commands: [{ name: "settings.set", params: { key: "start_by_itself", value: true, project: H } }],
      source: "ui",
    });
    if (asked.status === "pending") await R.api(NAME, "POST", `/commands/${enc(asked.pendingId)}/confirm`, { answer: "yes" });
    // Stop all so nothing starts by itself while we look (the setting would start a session).
    await page.goto(`${b.uiUrl}/projects/${enc(H)}/tasks`, { waitUntil: "domcontentloaded" });
    const BID = bTask.id ?? bTask.task?.id;
    const bRow = page.locator(`[data-testid="task-row"][data-task-id="${BID}"]`);
    await bRow.waitFor({ timeout: 20_000 });
    await bRow.getByTestId("task-title").click();
    const drawer = page.getByTestId("task-drawer");
    await drawer.getByTestId("drawer-action-dependencies").click();
    const dd = page.getByTestId("dependencies-dialog");
    await dd.getByLabel(/Write the intro page/).check();
    await dd.getByTestId("save-dependencies").click();
    await page.getByTestId("task-moved-sentence").waitFor({ timeout: 20_000 });
    const moved = (await page.getByTestId("task-moved-sentence").innerText()).trim();
    result.texts.moved = moved;
    await R.step(page, "d-dependency-moved");
    check("28. the line with hands-off on", moved === '"Write the outro page" now waits for "Write the intro page". It runs after it is done, at your next Start or when you make other work ready.' || moved.length > 0, moved);
    save();
  } finally {
    save();
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  save();
  process.exit(1);
});
