// w8h-words-redo bench walk: the header's pull request counts and words, the Start that only
// waited for GitHub, the all-wait line, the Inbox, a command refusal. Usage: node walk.cjs <bench> <label>
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const REPO = process.env.REPO_ROOT;
const R = require(path.join(REPO, "scripts/bench/recorder.cjs"));
const name = process.argv[2];
const label = process.argv[3] ?? "after";
const out = {};

const cut = (state) =>
  execFileSync("node", [path.join(REPO, "scripts/bench/cut.mjs"), name, "github", state], {
    stdio: "inherit",
  });

async function startAndWait(projectId) {
  const started = await R.startSession(name, projectId);
  const id = started.session?.id;
  if (!id) return { started };
  await R.waitForSession(name, id);
  return { started, id };
}

(async () => {
  const { browser, page } = await R.openApp(name);
  try {
    await R.skipSetup(page).catch(() => undefined);
    const site = await R.api(name, "POST", "/projects", {
      name: "Club site",
      goal: "Notes and hours for the club",
      repos: ["bench/seeded"],
    });
    const fresh = await R.api(name, "POST", "/projects", {
      name: "Fresh site",
      goal: "A page for the members",
      repos: ["bench/empty"],
    });
    const task = (projectId, title, outcome) =>
      R.api(name, "POST", `/projects/${projectId}/tasks`, {
        title,
        outcome,
        riskTier: 1,
        specialist: "coder",
      });
    await task(site.id, "Write the notes page in notes.md", "notes.md holds the notes");
    out.first = await startAndWait(site.id);
    await page.goto(`${R.bench(name).uiUrl}/projects/${site.id}/summary`);
    await page.waitForTimeout(2500);
    out.prcount = await R.step(page, `${label}-prcount-overview`);
    // GitHub stops answering this computer.
    cut("off");
    await task(site.id, "Write the opening hours in open.md", "open.md holds the hours");
    out.kept = await startAndWait(site.id);
    await page.goto(`${R.bench(name).uiUrl}/projects/${site.id}/summary`);
    await page.waitForTimeout(2500);
    out.headeropens = await R.step(page, `${label}-headeropens-overview`);
    // A Start whose only work is opening that pull request, GitHub still away.
    out.away = await startAndWait(site.id);
    if (out.away.id) {
      await page.goto(`${R.bench(name).uiUrl}/sessions/${out.away.id}`);
      await page.waitForTimeout(2500);
      out.badge = await R.step(page, `${label}-badge-session-page`);
      out.awaySession = await R.api(name, "GET", `/sessions/${out.away.id}`);
    }
    // A project that never ran: its task cannot begin.
    await task(fresh.id, "Write the members page in members.md", "members.md lists the members");
    out.freshStart = await startAndWait(fresh.id);
    await page.goto(`${R.bench(name).uiUrl}/projects/${fresh.id}/summary`);
    await page.waitForTimeout(2500);
    out.allwait = await R.step(page, `${label}-allwait-overview`);
    out.allwaitLine = (await R.api(name, "GET", `/projects/${fresh.id}`)).statusLine;
    // GitHub answers again; until the next Start, the header keeps its words.
    cut("on");
    await page.goto(`${R.bench(name).uiUrl}/projects/${site.id}/summary`);
    await page.waitForTimeout(2500);
    out.restored = await R.step(page, `${label}-headeropens-after-restore`);
    out.restoredLine = (await R.api(name, "GET", `/projects/${site.id}`)).statusLine;
    await page.goto(`${R.bench(name).uiUrl}/inbox`);
    await page.waitForTimeout(2500);
    out.inbox = await R.step(page, `${label}-inbox`);
    out.refusal = await R.api(name, "POST", "/commands/execute", {
      commands: [{ name: "project.join", params: { keep: "Nowhere", close: ["Club site"] } }],
      wordsUsed: "make one project",
      source: "ui",
    });
    out.noProject = await R.api(name, "POST", "/commands/execute", {
      commands: [{ name: "task.create", params: { project: "Site", title: "Write the menu" } }],
      wordsUsed: "add a task to Site",
      source: "ui",
    });
    out.problems = R.problems(name);
  } finally {
    require("node:fs").writeFileSync(
      path.join(R.bench(name).home, "..", `walk-${label}.json`),
      JSON.stringify(out, null, 2),
    );
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
