// Fixup walk of w8g-github-work on the stand-in bench (one home, stand-in GitHub, provider bench).
// Rule (A) re-walk plus the review's B5 path: kept work whose review waits for room, its pull
// request opened by a Start once GitHub answers, then Continue and Start: the accept goes on to
// the merge step.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_a3771eea-0b7-3";
const R = require(path.join(WT, "scripts/bench/recorder.cjs"));
const NAME = `fixup-w8g-${"git"}hub-work`;
const PHASE = process.argv[2] || "all";
const enc = encodeURIComponent;
if (PHASE === "clean")
  fs.rmSync(path.join("/tmp/frbench", NAME, "steps"), { recursive: true, force: true });
fs.mkdirSync(path.join("/tmp/frbench", NAME, "steps"), { recursive: true });
const resultFile = path.join("/tmp/frbench", NAME, "steps", "fx-walk-result.json");
const result = fs.existsSync(resultFile)
  ? JSON.parse(fs.readFileSync(resultFile, "utf8"))
  : { checks: [], notes: [] };
const out = (s) => console.log(`[fx-walk] ${s}`);
const check = (name, ok, detail = "") => {
  result.checks.push({ name, ok: !!ok, detail: String(detail).slice(0, 2000) });
  out(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${String(detail).slice(0, 600)}` : ""}`);
};
const save = () => fs.writeFileSync(resultFile, JSON.stringify(result, null, 2));
const cut = (state) =>
  execFileSync("node", [path.join(WT, "scripts/bench/cut.mjs"), NAME, `${"git"}hub`, state], {
    cwd: WT,
    encoding: "utf8",
  });

async function tasks(projectId) {
  return R.api(NAME, "GET", `/projects/${enc(projectId)}/tasks`);
}
async function rowOf(projectId, title) {
  return (await tasks(projectId)).find((t) => t.title === title);
}
async function personLines(sessionId) {
  return (await R.api(NAME, "GET", `/sessions/${enc(sessionId)}/events`))
    .filter((e) => e.audience === "person")
    .map((e) => e.text);
}
const specialistCallsFor = (title) =>
  R.modelCalls(NAME, "specialist").filter((r) => JSON.stringify(r).includes(title)).length;
const costOf = async (projectId, taskId) =>
  (await R.api(NAME, "GET", `/costs?projectId=${enc(projectId)}`)).byTask.find(
    (b) => b.key === taskId,
  )?.cost.usdMicro ?? 0;

async function sessionsOf(projectId) {
  return R.api(NAME, "GET", `/sessions?projectId=${enc(projectId)}`);
}

/** Start on the project page, as the person presses it; waits for the new session to end. */
async function pressStart(page, b, projectId, label) {
  const before = new Set((await sessionsOf(projectId)).map((s) => s.id));
  await page.goto(`${b.uiUrl}/projects/${enc(projectId)}`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("start-session").click({ timeout: 20_000 });
  const dialog = page.getByTestId("start-session-dialog");
  await dialog.waitFor({ state: "visible", timeout: 20_000 });
  const confirm = dialog.getByTestId("confirm-start-session");
  if (await confirm.isDisabled()) {
    const text = await dialog.innerText();
    await R.step(page, `${label}-start-dialog-disabled`);
    return { started: false, dialog: text };
  }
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
  return { started: true, sessionId: id };
}

async function shoot(page, b, route, label, opts = {}) {
  await page.goto(`${b.uiUrl}${route}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(opts.waitMs ?? 1500);
  return R.step(page, label, { settleMs: 4000 });
}

async function main() {
  const b = R.bench(NAME);
  const me = await R.api(NAME, "GET", "/me");
  const { browser, page } = await R.openApp(NAME, { freshProfile: true });
  await page.waitForTimeout(1500);
  await R.skipSetup(page);
  try {
    // 1. Team site on team/shared; one task runs with GitHub answering.
    const made = await R.api(NAME, "POST", "/projects", {
      name: "Team site",
      goal: "A small site for the team",
      repos: ["team/shared"],
    });
    const P = made.id ?? made.project?.id;
    result.projectId = P;
    const WELCOME = "Write the welcome note in welcome.md";
    await R.api(NAME, "POST", `/projects/${enc(P)}/tasks`, {
      title: WELCOME,
      outcome: "welcome.md says welcome",
      riskTier: 1,
      specialist: "coder",
    });
    const s1 = await pressStart(page, b, P, "01-first");
    const w = await rowOf(P, WELCOME);
    check("1. the first task is accepted with its pull request", w?.status === "done" && !!w?.prUrl, `${w?.status} ${w?.display?.label}`);
    await shoot(page, b, `/projects/${enc(P)}/tasks`, "01-first-tasks");
    const welcomeCoder = specialistCallsFor(WELCOME);
    const welcomeRuns = R.modelCalls(NAME, "specialist").filter((r) => JSON.stringify(r).includes(WELCOME));
    // The coder's spend on the bench, to give the B5 task a budget its run fits and its review does not.
    const welcomeTask = await rowOf(P, WELCOME);
    const welcomeCost = await costOf(P, welcomeTask.id);
    result.notes.push({ welcomeCoder, welcomeCost, welcomeUsd: welcomeRuns.map((r) => r.usd) });
    save();

    // 2. GitHub's API is cut. The offline note (rule A) and the away note (B5: a budget of its own
    //    that lets the coder's run go and leaves too little for the review).
    out(cut("off"));
    const OFFLINE = "Write the offline note in offline.md";
    const AWAY = "Write the away note in away.md";
    await R.api(NAME, "POST", `/projects/${enc(P)}/tasks`, {
      title: OFFLINE,
      outcome: "offline.md holds one line",
      riskTier: 1,
      specialist: "coder",
    });
    const coderUsd = welcomeRuns.reduce((n, r) => n + Number(r.usd ?? 0), 0);
    const awayBudget = Math.round(coderUsd * 1_000_000 * 1.6) || 12_000;
    result.notes.push({ awayBudget });
    await R.api(NAME, "POST", `/projects/${enc(P)}/tasks`, {
      title: AWAY,
      outcome: "away.md holds one line",
      riskTier: 1,
      specialist: "coder",
      budgetUsdMicro: awayBudget,
    });
    const s2 = await pressStart(page, b, P, "02-cut");
    const off = await rowOf(P, OFFLINE);
    check(
      "2. the offline note is kept: row and drawer line in words",
      off?.status === "done" &&
        off?.display?.label === "Accepted · pull request opens once GitHub answers" &&
        off?.display?.detail ===
          "Its work is kept on this computer, and your next Start once GitHub answers opens its pull request.",
      JSON.stringify(off?.display),
    );
    const lines2 = await personLines(s2.sessionId);
    check(
      "2. the log says the offline note is kept, no Failed, no address",
      lines2.includes(
        `"${OFFLINE}" is kept on this computer because GitHub did not answer; its pull request opens at your next Start once GitHub answers.`,
      ) && !/Failed|https?:|127\.0\.0\.1|unreachable|ECONNREFUSED/.test(lines2.join("\n")),
      lines2.join(" | "),
    );
    const away = await rowOf(P, AWAY);
    check(
      "2. the away note's work is kept and its review waits for room (B5 setup)",
      away?.status === "needs_human" &&
        lines2.includes(
          `"${AWAY}" is kept on this computer because GitHub did not answer; its pull request opens at your next Start once GitHub answers.`,
        ),
      `${away?.status} ${away?.display?.label} | ${lines2.join(" | ")}`,
    );
    const summary2 = await R.api(NAME, "GET", `/projects/${enc(P)}/summary`);
    check(
      "2. Next says the offline note's pull request opens at the next Start",
      (summary2.next ?? []).includes(
        `"${OFFLINE}": its pull request opens at your next Start once GitHub answers.`,
      ),
      JSON.stringify(summary2.next),
    );
    await shoot(page, b, `/projects/${enc(P)}/tasks`, "02-cut-tasks");
    await shoot(page, b, `/projects/${enc(P)}/tasks?task=${enc(off.id)}`, "02-cut-offline-drawer");
    await shoot(page, b, `/projects/${enc(P)}/tasks?task=${enc(away.id)}`, "02-cut-away-drawer");
    await shoot(page, b, `/projects/${enc(P)}`, "02-cut-overview");
    await shoot(page, b, `/sessions/${enc(s2.sessionId)}`, "02-cut-session");
    await shoot(page, b, `/inbox`, "02-cut-inbox");
    const inbox2 = await R.api(NAME, "GET", `/inbox?humanId=${enc(me.id)}`);
    const awayCard = inbox2.requests.find((r) => r.taskId === away.id && r.status === "open");
    check(
      "2. one card for the away note says the review waits for room; none for the offline note",
      awayCard?.body === "The work is done; its review waits for room in the budget." &&
        !inbox2.requests.some((r) => r.taskId === off.id && r.status === "open"),
      JSON.stringify(awayCard && { title: awayCard.title, body: awayCard.body, choices: awayCard.choices?.map((c) => c.label) }),
    );
    const awayCoder = specialistCallsFor(AWAY);
    const offlineCoder = specialistCallsFor(OFFLINE);
    const offlineCost = await costOf(P, off.id);
    const awayCost = await costOf(P, away.id);
    result.notes.push({ awayCoder, offlineCoder, offlineCost, awayCost });
    save();

    // 3. GitHub back; another task; Start: both kept works' pull requests open, no model call.
    out(cut("on"));
    const TEAM = "Write the team list in team.md";
    await R.api(NAME, "POST", `/projects/${enc(P)}/tasks`, {
      title: TEAM,
      outcome: "team.md lists the team",
      riskTier: 1,
      specialist: "coder",
    });
    const s3 = await pressStart(page, b, P, "03-back");
    const lines3 = await personLines(s3.sessionId);
    const offNow = await rowOf(P, OFFLINE);
    const awayNow = await rowOf(P, AWAY);
    const num = (u) => Number(/\/pull\/(\d+)/.exec(u ?? "")?.[1] ?? 0);
    check(
      "3. the log says both pull requests opened once GitHub answered",
      lines3.includes(`GitHub answered: "${OFFLINE}" has its pull request #${num(offNow?.prUrl)} now.`) &&
        lines3.includes(`GitHub answered: "${AWAY}" has its pull request #${num(awayNow?.prUrl)} now.`),
      lines3.join(" | "),
    );
    check(
      "3. the offline note reads Accepted · waiting for you to merge; the away note's review still waits",
      offNow?.display?.label === "Accepted · waiting for you to merge" && awayNow?.status === "needs_human",
      `${offNow?.display?.label} / ${awayNow?.status} ${awayNow?.display?.label}`,
    );
    check(
      "3. no coder call and no spend for the kept works",
      specialistCallsFor(OFFLINE) === offlineCoder &&
        specialistCallsFor(AWAY) === awayCoder &&
        (await costOf(P, off.id)) === offlineCost &&
        (await costOf(P, away.id)) === awayCost,
      JSON.stringify({ offline: [specialistCallsFor(OFFLINE), offlineCoder], away: [specialistCallsFor(AWAY), awayCoder] }),
    );
    await shoot(page, b, `/sessions/${enc(s3.sessionId)}`, "03-back-session");
    await shoot(page, b, `/projects/${enc(P)}/tasks`, "03-back-tasks");

    // 4. B5: Continue on the away note's card (pressed in the Inbox), then Start.
    await page.goto(`${b.uiUrl}/inbox`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    const card = page.locator(`[data-testid="request"][data-request-id="${awayCard.id}"]`);
    await card.waitFor({ state: "visible", timeout: 20_000 });
    await R.step(page, "04-b5-card-before-continue");
    await card.getByRole("button", { name: /^Continue \(CHF/ }).click();
    await page.waitForTimeout(2500);
    await R.step(page, "04-b5-after-continue");
    const afterContinue = await rowOf(P, AWAY);
    result.notes.push({ afterContinue: `${afterContinue?.status} ${afterContinue?.display?.label}` });
    let s4 = { started: false };
    if (afterContinue?.status === "ready") s4 = await pressStart(page, b, P, "04-b5");
    else {
      // A session the answer started by itself.
      await R.until(
        async () => !(await sessionsOf(P)).some((s) => s.status === "running"),
        180_000,
        1000,
        "the session Continue started to end",
      );
      s4 = { started: true, sessionId: (await sessionsOf(P))[0]?.id };
    }
    const lines4 = await personLines(s4.sessionId);
    const awayDone = await rowOf(P, AWAY);
    check(
      "4. B5: the critic reviews the kept work with no coder call",
      lines4.includes(`The critic reviews "${AWAY}": its work was done in an earlier session.`) &&
        specialistCallsFor(AWAY) === awayCoder,
      lines4.join(" | "),
    );
    check(
      "4. B5: the accept goes on to the merge step: the log says it waits for your merge",
      lines4.includes(`Pull request #${num(awayDone?.prUrl)} waits for you to merge it: press Merge on the Overview.`),
      lines4.join(" | "),
    );
    check(
      "4. B5: the row reads Accepted · waiting for you to merge (before the fix: Done)",
      awayDone?.status === "done" && awayDone?.display?.label === "Accepted · waiting for you to merge",
      `${awayDone?.status} ${awayDone?.display?.label}`,
    );
    const prs = await R.api(NAME, "GET", `/projects/${enc(P)}/pull-requests`);
    check(
      "4. B5: the Overview lists its pull request waiting for Merge",
      JSON.stringify(prs).includes(`"number":${num(awayDone?.prUrl)}`),
      JSON.stringify((prs.waiting ?? []).map((p) => [p.number, p.title])),
    );
    await shoot(page, b, `/sessions/${enc(s4.sessionId)}`, "04-b5-session");
    await shoot(page, b, `/projects/${enc(P)}/tasks`, "04-b5-tasks");
    await shoot(page, b, `/projects/${enc(P)}/tasks?task=${enc(away.id)}`, "04-b5-drawer");
    await shoot(page, b, `/projects/${enc(P)}`, "04-b5-overview");

    // 5. A project never run here (team/empty) while the API is cut: the task waits, nothing spent.
    out(cut("off"));
    const notes = await R.api(NAME, "POST", `/projects`, {
      name: "Notes site",
      goal: "Notes for the team",
      repos: ["team/empty"],
    });
    const N = notes.id ?? notes.project?.id;
    const NOTES = "Write the notes page in notes.md";
    await R.api(NAME, "POST", `/projects/${enc(N)}/tasks`, {
      title: NOTES,
      outcome: "notes.md holds the notes",
      riskTier: 1,
      specialist: "coder",
    });
    const s5 = await pressStart(page, b, N, "05-cannot-begin");
    const nrow = await rowOf(N, NOTES);
    const lines5 = await personLines(s5.sessionId);
    const said = `"${NOTES}" could not begin because GitHub did not answer; it runs at your next Start once GitHub answers.`;
    check(
      "5. the task waits: row, log, nothing spent",
      nrow?.status === "ready" &&
        nrow?.display?.label === "Waiting for GitHub" &&
        nrow?.display?.detail === "It runs at your next Start once GitHub answers." &&
        lines5.includes(said) &&
        specialistCallsFor(NOTES) === 0 &&
        (await costOf(N, nrow.id)) === 0,
      `${JSON.stringify(nrow?.display)} | ${lines5.join(" | ")}`,
    );
    const sum5 = await R.api(NAME, "GET", `/projects/${enc(N)}/summary`);
    check(
      "5. Last result says it, never ready to continue",
      (sum5.lastSession?.summary ?? "").includes(said) &&
        !(sum5.lastSession?.summary ?? "").includes("ready to continue"),
      sum5.lastSession?.summary,
    );
    await shoot(page, b, `/projects/${enc(N)}/tasks`, "05-cannot-begin-tasks");
    await shoot(page, b, `/sessions/${enc(s5.sessionId)}`, "05-cannot-begin-session");
    await shoot(page, b, `/projects/${enc(N)}`, "05-cannot-begin-overview");
    out(cut("on"));
    const s6 = await pressStart(page, b, N, "06-runs");
    const nrow6 = await rowOf(N, NOTES);
    check(
      "6. with GitHub back the next Start runs it",
      nrow6?.status === "done",
      `${nrow6?.status} ${nrow6?.display?.label} | ${(await personLines(s6.sessionId)).join(" | ")}`,
    );
    await shoot(page, b, `/projects/${enc(N)}/tasks`, "06-runs-tasks");
    const problems = R.problems(NAME);
    result.problems = problems;
    check("no page or route problems recorded", problems.length === 0, JSON.stringify(problems).slice(0, 1500));
  } finally {
    save();
    await browser.close();
  }
  const failed = result.checks.filter((c) => !c.ok);
  out(`${result.checks.length - failed.length} of ${result.checks.length} checks pass`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  save();
  process.exit(2);
});
