// Reviewer's walk of W8h-st5-ba7 on the bench: the Start dialog's and the plan card's figures
// read live and after a daemon restart, through done, Redo, done; and failed, Try again, done.
"use strict";
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const REPO = "/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-5";
const R = require(path.join(REPO, "scripts/bench/recorder.cjs"));
const N = "review-w8i-tests-carried";
const results = [];
const log = (s) => console.log(`[walk] ${s}`);

function restart(extraEnv = []) {
  const args = [path.join(REPO, "scripts/bench/restart-daemon.mjs"), "--name", N];
  for (const e of extraEnv) args.push("--env", e);
  execFileSync("node", args, { stdio: "inherit", cwd: REPO });
}

async function main() {
  let { browser, page } = await R.openApp(N);
  await R.skipSetup(page);
  const probe = await R.api(N, "POST", "/projects", { name: "Probe", goal: "Nothing runs here" });
  await R.api(N, "POST", `/projects/${probe.id}/tasks`, {
    title: "Write the probe file",
    outcome: "probe.txt holds one line",
    specialist: "coder",
  });
  const notes = await R.api(N, "POST", "/projects", { name: "Notes", goal: "Notes in files" });
  const a = await R.api(N, "POST", `/projects/${notes.id}/tasks`, {
    title: "Write notes/a.txt with one line",
    outcome: "notes/a.txt holds one line",
    specialist: "coder",
  });
  const brief = "A small tool that prints a packing list";
  const plans = await R.api(N, "POST", "/projects", {
    name: "Packing tool",
    goal: brief,
    brief,
    intake: true,
  });
  log(`projects ${probe.id} ${notes.id} ${plans.id}; task ${JSON.stringify(a).slice(0, 200)}`);

  const me = await R.api(N, "GET", "/me");
  const dialogFigure = async (label) => {
    await page.goto(`${R.bench(N).uiUrl}/projects/${probe.id}`);
    await page.getByTestId("start-session").click();
    const plan = page.getByTestId("start-session-plan");
    await plan.waitFor({ timeout: 15000 });
    const text = await plan.innerText();
    await R.step(page, `dialog-${label}`);
    await page.keyboard.press("Escape");
    return text;
  };
  const planCard = async (label) => {
    await page.goto(`${R.bench(N).uiUrl}/inbox`);
    await page.waitForTimeout(1500);
    const text = await R.step(page, `inbox-${label}`);
    const inbox = await R.api(N, "GET", `/inbox?humanId=${me.id}`);
    const card = inbox.requests.find((r) => r.projectId === plans.id && r.status === "open");
    return {
      shown: (text.match(/CHF \d+\.\d\d/g) ?? []).join(" "),
      planTasks: (card?.planTasks ?? []).map((t) => `${t.title}=${t.estimateUsdMicro}`).join("; "),
    };
  };
  const read = async (label) => {
    const r = { label, dialog: await dialogFigure(label), plan: await planCard(label) };
    results.push(r);
    log(JSON.stringify(r));
    return r;
  };
  const runNotes = async (taskId, want) => {
    await page.goto(`${R.bench(N).uiUrl}/projects/${notes.id}`);
    await page.getByTestId("start-session").click();
    await page.getByTestId("confirm-start-session").click();
    await R.until(
      async () => {
        const ts = await R.api(N, "GET", `/projects/${notes.id}/tasks`);
        const t = ts.find((x) => x.id === taskId);
        return t && want.includes(t.status) ? t : null;
      },
      120000,
      1000,
      `task to reach ${want}`,
    );
    // let the session end
    await page.waitForTimeout(3000);
    await R.step(page, `notes-after-run`);
  };
  const reopen = async () => {
    await browser.close();
    ({ browser, page } = await R.openApp(N));
  };
  const actOnRow = async (taskTitle, action) => {
    await page.goto(`${R.bench(N).uiUrl}/projects/${notes.id}/tasks`);
    const row = page.locator("tr", { hasText: taskTitle }).first();
    await row.waitFor({ timeout: 15000 });
    await row.getByTestId(`action-${action}`).click();
    const dlg = page.getByTestId("action-dialog");
    await dlg.waitFor({ timeout: 10000 });
    await R.step(page, `action-${action}-dialog`);
    await dlg.getByTestId("confirm-action").click();
    await page.waitForTimeout(1500);
    await R.step(page, `after-${action}`);
  };

  await read("start");
  await runNotes(a.id, ["done"]);
  await read("a-done");
  restart();
  await reopen();
  await read("a-done-restart");
  await actOnRow("Write notes/a.txt", "redo");
  await read("a-redo");
  restart();
  await reopen();
  await read("a-redo-restart");
  await runNotes(a.id, ["done"]);
  await read("a-done-again");
  restart();
  await reopen();
  await read("a-done-again-restart");

  // Try again on a failed task (model call fails: status failed).
  const e = await R.api(N, "POST", `/projects/${notes.id}/tasks`, {
    title: "Write notes/e.txt with one line",
    outcome: "notes/e.txt holds one line",
    specialist: "coder",
  });
  restart(["FORERUNNER_BENCH_FAIL=notes/e.txt", "FORERUNNER_BENCH_FAIL_MODE=error"]);
  await reopen();
  await runNotes(e.id, ["failed", "needs_human"]);
  const st = (await R.api(N, "GET", `/projects/${notes.id}/tasks`)).find((x) => x.id === e.id);
  log(`e status after failing: ${st.status}`);
  await read("e-failed");
  restart(["FORERUNNER_BENCH_FAIL=", "FORERUNNER_BENCH_FAIL_MODE="]);
  await reopen();
  await read("e-failed-restart");
  await actOnRow("Write notes/e.txt", "try_again");
  await read("e-try-again");
  restart();
  await reopen();
  await read("e-try-again-restart");
  await browser.close();
  require("node:fs").writeFileSync(
    path.join(R.bench(N).steps ?? "/tmp/frbench/review-w8i-tests-carried/steps", "walk-ba7.json"),
    JSON.stringify(results, null, 1),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
