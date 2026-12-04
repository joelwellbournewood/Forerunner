// sk-carried-nc bench walk (before / after): run from the worktree with
//   node walk_sk.cjs <repo> <bench> <label>
// on a bench started with --provider bench --env FORERUNNER_CHF_PER_USD=1.25
// --env "FORERUNNER_BENCH_LONG=Write the second".
// 1. Settings, Advanced: the plan allowance's default (W8j-rvcr-allowdefault).
// 2. A project with two tasks, a session running the second (long) one, then a hard end of the
//    daemon with the app open: header, Overview, Tasks and Home (W8j-rvpw-crashrunning).
"use strict";
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const [REPO, NAME, LABEL] = process.argv.slice(2);
const R = require(path.join(REPO, "scripts", "bench", "recorder.cjs"));
const enc = encodeURIComponent;
const out = (s) => console.log(`[walk ${LABEL}] ${s}`);
const result = { label: LABEL, lines: {} };

async function main() {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME);
  try {
    await R.skipSetup(page).catch(() => undefined);

    // 1. Settings, Advanced: the allowance.
    await page.goto(`${b.uiUrl}/settings`);
    await page.getByTestId("settings-advanced-summary").click();
    const allowance = page.getByTestId("plan-allowance-current");
    await allowance.waitFor({ timeout: 30_000 });
    await allowance.scrollIntoViewIfNeeded();
    result.lines.allowance = (await allowance.innerText()).trim();
    out(`allowance: ${result.lines.allowance}`);
    await R.step(page, `${LABEL} settings allowance at 1.25`);

    // 2. A session runs the long task; then the daemon ends hard with the app open.
    const project = await R.api(NAME, "POST", "/projects", {
      name: `Notes walk (${LABEL} ${new Date().toISOString().slice(11, 19)})`,
      goal: "Two notes",
    });
    const create = (title, file, dependsOn) =>
      R.api(NAME, "POST", `/projects/${enc(project.id)}/tasks`, {
        title,
        outcome: `${file} is written`,
        acceptanceCriteria: [`${file} exists`],
        priority: "medium",
        status: "ready",
        dependsOn,
        specialist: "coder",
        riskTier: 1,
      });
    const first = await create("Write the first note in first.md", "first.md", []);
    const second = await create("Write the second long note in second.md", "second.md", [first.id]);
    await page.goto(`${b.uiUrl}/projects/${enc(project.id)}`);
    await R.startSession(NAME, project.id, "sk-carried-nc walk");
    await R.until(
      async () => {
        const rows = await R.api(NAME, "GET", `/projects/${enc(project.id)}/tasks`);
        const t = rows.find((r) => r.id === second.id);
        return t && (t.status === "in_progress" || t.status === "claimed") ? t : null;
      },
      240_000,
      500,
      "the second task to run",
    );
    await page.waitForTimeout(4000);
    await R.step(page, `${LABEL} overview while the second task runs`);

    out("ending the daemon hard, the app stays open");
    execFileSync(
      process.execPath,
      [path.join(REPO, "scripts", "bench", "stop.mjs"), "--name", NAME, "--hard", "--keep-ui"],
      { stdio: "inherit" },
    );
    await R.until(
      async () => ((await page.evaluate(() => document.body.innerText)).includes("does not answer") ? true : null),
      90_000,
      1000,
      "the app to say the service does not answer",
    ).catch((e) => out(`not seen: ${e.message}`));
    await page.waitForTimeout(2000);
    const overview = await R.step(page, `${LABEL} overview after the hard end`);
    result.lines.overview = overview;
    await page.getByTestId("tab-tasks").click();
    await page.waitForTimeout(1500);
    result.lines.tasks = await R.step(page, `${LABEL} tasks after the hard end`);
    await page.getByRole("link", { name: "Home", exact: true }).first().click();
    await page.waitForTimeout(1500);
    result.lines.home = await R.step(page, `${LABEL} home after the hard end`);
    for (const [k, text] of Object.entries({ overview, tasks: result.lines.tasks, home: result.lines.home })) {
      result[`${k}SaysRunning`] = /\bRunning\b|works on|Open running session/.test(text);
      result[`${k}SaysNotKnown`] = /Not known now/.test(text);
    }
  } finally {
    await browser.close().catch(() => undefined);
  }
  const file = path.join(R.bench(NAME).steps, `${LABEL}-walk.json`);
  fs.writeFileSync(file, JSON.stringify(result, null, 2));
  out(`result: ${file}`);
  out(JSON.stringify({ allowance: result.lines.allowance, ...Object.fromEntries(Object.entries(result).filter(([k]) => k.endsWith("Running") || k.endsWith("Known"))) }));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
