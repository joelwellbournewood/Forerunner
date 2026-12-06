// Fill a store with the base code (0e86b11e) for the skills-agents upgrade check: a repository
// skill (release-notes on bench/seeded), a project on that repository with a plan approved and run,
// and a task the person wrote. Run with the base worktree's recorder on a bench started from it.
//   node merge-sk-old-fill.cjs <bench> <recorder.cjs path> <out.json>
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const NAME = process.argv[2];
const R = require(process.argv[3]);
const OUT = process.argv[4];
const REPO = "bench/seeded";
const enc = encodeURIComponent;
const git = (cwd, args) =>
  execFileSync(
    "git",
    ["-c", "user.name=Bench Person", "-c", "user.email=person@bench.invalid", ...args],
    { cwd, encoding: "utf8" },
  ).trim();

function pushSkill() {
  const b = R.bench(NAME);
  let bare = path.join(path.dirname(b.home), "githost", ...REPO.split("/"));
  if (!fs.existsSync(bare)) bare = `${bare}.git`;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "frbench-oldfill-"));
  try {
    git(work, ["clone", "-q", bare, "copy"]);
    const dir = path.join(work, "copy");
    const base = git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]);
    const folder = path.join(dir, ".claude", "skills", "release-notes");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
      path.join(folder, "SKILL.md"),
      "---\nname: release-notes\ndescription: Write the release notes for a merged change.\n---\n\n# Release notes\n\nOne line per change.\n",
    );
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "-q", "-m", "Add the release-notes skill"]);
    git(dir, ["push", "-q", "origin", `HEAD:${base}`]);
    return git(dir, ["rev-parse", "HEAD"]);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

async function main() {
  const b = R.bench(NAME);
  const result = { bench: NAME };
  const { browser, page } = await R.openApp(NAME);
  try {
    await R.skipSetup(page).catch(() => undefined);
    result.pushed = pushSkill();
    const name = "Old store notes";
    const project = await R.api(NAME, "POST", "/projects", {
      name,
      goal: "Release notes for each merged change",
      repos: [REPO],
      brief:
        "A small command-line tool that prints the club's release notes from CHANGES.md, with a README that says how to run it.",
      intake: true,
    });
    result.project = project.id;
    const state = await R.until(
      async () => {
        const s = await R.api(NAME, "GET", `/projects/${enc(project.id)}/intake`);
        return s.state === "pending" || s.state === "failed" ? s : null;
      },
      600_000,
      2000,
      "the plan",
    );
    result.intake = state.state;
    await page.goto(`${b.uiUrl}/inbox`);
    const shown = page.getByTestId("request").filter({ hasText: `Plan for "${name}"` });
    await shown.first().waitFor({ timeout: 30_000 });
    await R.step(page, "old plan card");
    await shown.first().getByRole("button", { name: "Approve and start", exact: true }).click();
    await page.waitForTimeout(2500);
    await R.until(
      async () => {
        const list = await R.api(NAME, "GET", `/sessions?projectId=${enc(project.id)}`);
        const all = Array.isArray(list) ? list : (list.sessions ?? []);
        return all.length > 0 &&
          all.every((s) => !["running", "planned", "paused"].includes(s.status))
          ? all
          : null;
      },
      900_000,
      2000,
      "the session to end",
    );
    // A task the person writes.
    const own = await R.api(NAME, "POST", `/projects/${enc(project.id)}/tasks`, {
      title: "Write the June notes",
      outcome: "NOTES.md has the June changes",
      acceptanceCriteria: ["NOTES.md lists June"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      specialist: "writer-marketing",
      riskTier: 1,
    });
    result.ownTask = own.id;
    const rows = await R.api(NAME, "GET", `/projects/${enc(project.id)}/tasks`);
    const list = rows.tasks ?? rows;
    result.tasks = [];
    for (const t of list) {
      const d = await R.api(NAME, "GET", `/tasks/${enc(t.id)}`);
      result.tasks.push({
        id: t.id,
        title: t.title,
        specialist: t.specialist,
        status: t.status,
        hasSkillsField: Object.hasOwn(d, "skills"),
      });
    }
    const sessions = await R.api(NAME, "GET", `/sessions?projectId=${enc(project.id)}`);
    result.sessions = (Array.isArray(sessions) ? sessions : (sessions.sessions ?? [])).map((s) => ({
      id: s.id,
      status: s.status,
    }));
    const skills = await R.api(NAME, "GET", "/skills");
    result.skillsRows = (skills.skills ?? []).map((s) => ({ key: s.key, usedIn: s.usedIn }));
    await page.goto(`${b.uiUrl}/projects/${enc(project.id)}/tasks`);
    await page.waitForTimeout(2000);
    await R.step(page, "old tasks tab");
  } finally {
    await browser.close();
  }
  fs.writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
