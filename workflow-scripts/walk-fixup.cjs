// Fixup walk of w8h-github-words (review blocking 1): the result names up to three tasks that wait
// for GitHub, then "and N more". The person presses Start session and Start in the app; set-up
// (projects, tasks) goes through the daemon's routes; GitHub is cut with cut.mjs (API only).
const WT = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-6";
const R = require(`${WT}/scripts/bench/recorder.cjs`);
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const N = "fixup-w8h-github-words";
const OUT = `/tmp/frbench/${N}/steps/walk-fixup-result.json`;
const enc = encodeURIComponent;
const cut = (state) =>
  execFileSync("node", [`${WT}/scripts/bench/cut.mjs`, N, "github", state], { stdio: "inherit" });
const restart = () =>
  execFileSync("node", [`${WT}/scripts/bench/restart-daemon.mjs`, "--name", N], {
    stdio: "inherit",
  });

const FOUR = [
  "Write the opening hours in hours.md",
  "Write the menu in menu.md",
  "Write the team list in team.md",
  "Write the contact page in contact.md",
];
const NAMED = FOUR.slice(0, 3)
  .map((t) => `"${t}"`)
  .join(", ")
  .concat(" and 1 more");

const result = { checks: [] };
const check = (name, ok, detail) => {
  result.checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `: ${detail}`}`);
};

async function newestSession(projectId, notId) {
  return R.until(
    async () => {
      const list = await R.api(N, "GET", `/sessions?projectId=${enc(projectId)}`);
      const s = (list.sessions ?? list)[0];
      return s && s.id !== notId ? s : null;
    },
    30_000,
    300,
    "the new session",
  );
}

async function openProject(page, projectId, tab = "") {
  const t = R.bench(N);
  await page.goto(`${t.uiUrl}/projects/${enc(projectId)}${tab ? `/${tab}` : ""}`, {
    waitUntil: "domcontentloaded",
  });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(800);
}

/** Start session and Start, pressed in the app; waits for the session to end. */
async function startFromUi(page, projectId, label, notId) {
  await openProject(page, projectId);
  await page.getByTestId("start-session").first().click();
  const dialog = page.getByTestId("start-session-dialog");
  await dialog.waitFor({ state: "visible", timeout: 15_000 });
  await page.waitForTimeout(1500);
  const dialogText = await R.step(page, `${label} start dialog`);
  await dialog.getByTestId("confirm-start-session").click();
  const s = await newestSession(projectId, notId);
  const ended = await R.waitForSession(N, s.id, 240_000);
  return { id: s.id, dialogText, ended };
}

async function lastResult(page, projectId, label) {
  await openProject(page, projectId);
  const text = (await page.getByTestId("last-result").first().innerText()).trim();
  await R.step(page, `${label} overview last result`);
  return text;
}

async function sessionPage(page, sessionId, label) {
  const t = R.bench(N);
  await page.goto(`${t.uiUrl}/sessions/${enc(sessionId)}`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(800);
  const text = (await page.getByTestId("session-summary").first().innerText()).trim();
  await R.step(page, `${label} session page`);
  return text;
}

const coderCalls = () =>
  R.modelCalls(N, "specialist").filter((c) =>
    FOUR.some((t) => JSON.stringify(c.messages || "").includes(t)),
  ).length;

(async () => {
  let { browser, page } = await R.openApp(N);
  try {
    await R.skipSetup(page);
    const site = await R.api(N, "POST", "/projects", {
      name: "Club site",
      goal: "A small site for the club",
      repos: ["bench/seeded"],
    });
    const task = (projectId, title) =>
      R.api(N, "POST", `/projects/${enc(projectId)}/tasks`, {
        title,
        outcome: `${title.split(" in ")[1]} is written`,
        acceptanceCriteria: [],
        riskTier: 1,
        priority: "medium",
        status: "ready",
        specialist: "coder",
      });
    await task(site.id, "Write the welcome note in welcome.md");
    const first = await startFromUi(page, site.id, "a1 first session");
    result.first = first.ended.summary;

    for (const t of FOUR) await task(site.id, t);
    cut("off");
    const away = await startFromUi(page, site.id, "a2 four tasks while cut", first.id);
    const waits = `${NAMED}: their pull requests open at your next Start once GitHub answers.`;
    const awayLast = await lastResult(page, site.id, "a3 four tasks while cut");
    const awayPage = await sessionPage(page, away.id, "a4 four tasks while cut");
    result.away = { last: awayLast, page: awayPage };
    check("four waiting pull requests: one sentence on the Overview", awayLast.includes(waits), awayLast);
    check("four waiting pull requests: one sentence on the Session page", awayPage.includes(waits), awayPage);
    check(
      "no sentence per task",
      !/: its pull request opens at your next Start/.test(awayLast + awayPage),
      awayLast,
    );
    const calls = coderCalls();
    result.coderCallsAfterAway = calls;

    // A phone-width look at the Last result.
    await page.setViewportSize({ width: 375, height: 800 });
    await lastResult(page, site.id, "a5 four tasks while cut 375");
    await page.setViewportSize({ width: 1400, height: 900 });

    // Restart: the result stays as it was said.
    await browser.close();
    restart();
    ({ browser, page } = await R.openApp(N));
    const afterRestart = await lastResult(page, site.id, "a6 after restart");
    check("after a restart the Last result is the same", afterRestart === awayLast, afterRestart);

    // Still cut: Start only tries to open the kept pull requests.
    const still = await startFromUi(page, site.id, "a7 start still cut", away.id);
    result.stillDialog = still.dialogText;
    const stillLast = await lastResult(page, site.id, "a8 still cut");
    const stillWords = `GitHub still did not answer: the pull requests of ${NAMED} open at your next Start once it does.`;
    result.still = stillLast;
    check("still cut: one sentence", stillLast.includes(stillWords), stillLast);
    check("still cut: no coder call", coderCalls() === calls, `${coderCalls()} vs ${calls}`);

    // A project never run on this computer, while cut: its four tasks cannot begin.
    const notes = await R.api(N, "POST", "/projects", {
      name: "Club notes",
      goal: "Notes for the club",
      repos: ["bench/empty"],
    });
    for (const t of FOUR) await task(notes.id, t);
    const notesRun = await startFromUi(page, notes.id, "a9 club notes while cut");
    const notesLast = await lastResult(page, notes.id, "a10 club notes while cut");
    const couldNot = `${NAMED} could not begin because GitHub did not answer; they run at your next Start once GitHub answers.`;
    result.notes = notesLast;
    check("could not begin: one sentence", notesLast.includes(couldNot), notesLast);
    check("could not begin: never ready to continue", !notesLast.includes("ready to continue"), notesLast);
    await sessionPage(page, notesRun.id, "a11 club notes while cut");

    // GitHub answers: the next Start opens the four pull requests.
    cut("on");
    const back = await startFromUi(page, site.id, "a12 github back", still.id);
    const backLast = await lastResult(page, site.id, "a13 github back");
    result.back = backLast;
    check(
      "GitHub back: one sentence",
      backLast.includes(`GitHub answered: ${NAMED} have their pull requests now.`),
      backLast,
    );
    check("GitHub back: no coder call", coderCalls() === calls, `${coderCalls()} vs ${calls}`);
    result.backSession = back.id;
  } catch (e) {
    result.error = String(e && e.stack ? e.stack : e);
    console.log(result.error);
  } finally {
    result.ok = !result.error && result.checks.every((c) => c.ok);
    fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
    await browser.close().catch(() => undefined);
  }
})();
