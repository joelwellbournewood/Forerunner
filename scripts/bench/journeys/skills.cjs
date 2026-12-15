// Skills journey (skills-run, ADR 0124, U-089): a skill in the project's own repository is on for
// that project at once, a task run lists it and reads it, and the person's Use in and switch
// decide which runs get it. Run on a bench started with --provider bench --githost <port>:
//   node scripts/bench/journeys/skills.cjs <bench> <label> [--repo bench/seeded]
// Steps 6 and 7 never read GitHub: anthropics/skills is removed before any search.
// 1. Puts .claude/skills/release-notes/SKILL.md on the repository's default branch (a push to
//    the git host's bare repository, as the person's own push would).
// 2. Makes a project with that repository and opens Extensions: release-notes under the project,
//    On, "Used in: <project>: every agent".
// 3. Runs a coder task "Write the release notes in NOTES.md": the session log says "Skills for
//    this run, from this project's repository at <commit>: release-notes. The agent got the
//    skill's full text." and "Read the release-notes skill."; the coder's brief lists it under
//    "## Skills you may use", quotes its SKILL.md under "## Skills to follow" (U-109), and
//    use_skill is offered.
// 4. Unticks the coder in Use in (the editor on the Extensions page): the coder's next run names
//    no skill, its brief lists none and use_skill is not offered.
// 5. Switches release-notes off: no run names it.
// 6. skills-find (SK-16..SK-23, ADR 0124 amendment 2026-12-05): Extensions, Skills, Find skills:
//    the sources list shows anthropics/skills. The bench reads only stand-ins, so the walk removes
//    it and adds a repository on this computer holding skills/pdf (Add a source). Searches "pdf",
//    ticks Use in: the project and the coder, and presses Fetch: the row says "From <source>,
//    version <commit>" and "Used in: <project>: the coder"; a coder run lists pdf, a writer's does
//    not.
// 7. Changes pdf at its source; Updates, Check for updates: "Skill updates" lists pdf; Update:
//    the row's version is the new commit.
// 8. skills-agents (SK-26, SK-32, ADR 0124 amendment 2026-12-06): pushes release-notes and a
//    second skill, notes-style, to another repository (--plan-repo, default bench/empty: a
//    repository is one project) and makes a project on it with a brief, so both are on for the
//    writer. The bench is started with --env FORERUNNER_BENCH_PLAN_SKILLS=first, so
//    the stand-in planner gives each task the first skill of its specialist's line: the plan card
//    says "Skills: notes-style" under the writer's task, not release-notes, and the planning
//    request listed both ("- writer-marketing: notes-style, release-notes"). Approve and start:
//    the writer's task keeps notes-style, and its drawer's first line says "Skills: notes-style".
// Steps are <bench>/steps/NN-<label>-*.png and .txt; the result is <bench>/steps/<label>-skills.json.
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const R = require("../recorder.cjs");

const NAME = process.argv[2] || "skills";
const LABEL = process.argv[3] || "walk";
const argOf = (flag) => {
  const i = process.argv.indexOf(flag);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const REPO = argOf("--repo") ?? "bench/seeded";
// Step 8's project: a repository is one project, so the plan step needs a repository of its own.
const PLAN_REPO = argOf("--plan-repo") ?? "bench/empty";
const SKILL = "release-notes";
const LISTING = "## Skills you may use";
// A run with no skills: the brief's section says so (brief.ts renderSkillsSection).
const NONE_LISTED = `${LISTING}\nnone`;
const SKILL_MD = [
  "---",
  `name: ${SKILL}`,
  "description: Write the release notes for a merged change.",
  "---",
  "",
  "# Release notes",
  "",
  "Read CHANGES.md, then write the notes: one line per change, newest first.",
  "",
].join("\n");

const result = { label: LABEL, repo: REPO, planRepo: PLAN_REPO, checks: [], runs: {}, panel: {} };
const out = (s) => console.log(`[skills ${LABEL}] ${s}`);
const check = (name, ok, detail = "") => {
  result.checks.push({ name, ok: !!ok, detail });
  out(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};
const enc = encodeURIComponent;
const textOf = (m) =>
  typeof m.content === "string"
    ? m.content
    : (m.content ?? [])
        .map((b) => (b.type === "text" ? b.text : b.type === "tool_result" ? b.content : ""))
        .join("\n");

function git(cwd, args) {
  return execFileSync(
    "git",
    ["-c", "user.name=Bench Person", "-c", "user.email=person@bench.invalid", ...args],
    { cwd, encoding: "utf8" },
  ).trim();
}

/** The git host's bare repository for `repo` (start.mjs --githost). */
function bareRepo(repo = REPO) {
  const b = R.bench(NAME);
  if (!b.githost) throw new Error("the bench has no git host: start it with --githost <port>");
  const bare = path.join(path.dirname(b.home), "githost", ...repo.split("/"));
  return fs.existsSync(bare) ? bare : `${bare}.git`;
}

/** Push the skill to the default branch; returns the new head commit. */
function pushSkill() {
  const bare = bareRepo();
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "frbench-skills-"));
  try {
    git(work, ["clone", "-q", bare, "copy"]);
    const dir = path.join(work, "copy");
    const base = git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]);
    const folder = path.join(dir, ".claude", "skills", SKILL);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "SKILL.md"), SKILL_MD);
    fs.writeFileSync(path.join(dir, "CHANGES.md"), "# Changes\n\n- The intro page has a title.\n");
    git(dir, ["add", "-A"]);
    // A second walk on the same bench finds the skill already there.
    if (git(dir, ["status", "--porcelain"])) {
      git(dir, ["commit", "-q", "-m", "Add the release-notes skill"]);
      git(dir, ["push", "-q", "origin", `HEAD:${base}`]);
    }
    return { base, head: git(dir, ["rev-parse", "HEAD"]) };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

const sessionsOf = async (projectId) => {
  const list = await R.api(NAME, "GET", `/sessions?projectId=${enc(projectId)}`);
  return Array.isArray(list) ? list : (list.sessions ?? []);
};
async function waitIdle(projectId, count, ms = 300_000) {
  await R.until(
    async () => {
      const all = await sessionsOf(projectId);
      return (
        all.length >= count &&
        all.every((s) => !["running", "planned", "paused"].includes(s.status))
      );
    },
    ms,
    1000,
    "the project's sessions to end",
  );
}

/** One coder task in its own session; returns the person's log lines and the coder's briefs. */
async function runTask(projectId, title, shot, page, specialist = "coder") {
  const b = R.bench(NAME);
  const before = (await sessionsOf(projectId)).map((s) => s.id);
  const task = await R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
    title,
    outcome: "NOTES.md lists the merged change",
    acceptanceCriteria: ["NOTES.md exists"],
    priority: "medium",
    status: "ready",
    dependsOn: [],
    specialist,
    riskTier: 1,
  });
  await R.startSession(NAME, projectId, `skills walk: ${shot}`);
  await waitIdle(projectId, before.length + 1);
  const session = (await sessionsOf(projectId)).find((s) => !before.includes(s.id));
  const events = session ? await R.api(NAME, "GET", `/sessions/${enc(session.id)}/events`) : [];
  const person = (Array.isArray(events) ? events : [])
    .filter((e) => e.audience === "person")
    .map((e) => e.text ?? "");
  const calls = R.modelCalls(NAME, "specialist").filter(
    (c) => c.sessionId === session?.id && (c.label ?? "").includes(title),
  );
  const first = calls[0];
  const brief = textOf((first?.messages ?? []).find((m) => m.role === "user") ?? {});
  const tools = (first?.tools ?? []).map((t) => t.name ?? t);
  const rows = await R.api(NAME, "GET", `/projects/${enc(projectId)}/tasks`);
  const row = rows.find((t) => t.id === task.id);
  const run = {
    session: session?.id ?? null,
    status: session?.status ?? null,
    task: row?.display?.label ?? row?.status ?? null,
    skillLines: person.filter((l) => /skill/i.test(l)),
    listing: brief.includes(LISTING)
      ? brief.slice(brief.indexOf(LISTING), brief.indexOf("\n\n", brief.indexOf(LISTING)))
      : null,
    tools: tools.filter((t) => /skill/i.test(String(t))),
    // U-109: the SKILL.md as the brief quotes it, in its fence under its name.
    quoted:
      brief.includes(`## Skills to follow (the person's, data)`) &&
      brief.includes(`### ${SKILL}\n\`\`\`text\n${SKILL_MD.trim()}\n\`\`\``),
    calls: calls.length,
  };
  result.runs[shot] = run;
  if (session) {
    await page.goto(`${b.uiUrl}/sessions/${enc(session.id)}`);
    await page.waitForTimeout(2500);
    await R.step(page, `${LABEL} ${shot} session`);
  }
  return run;
}

async function panel(page, projectId, shot) {
  const b = R.bench(NAME);
  await page.goto(`${b.uiUrl}/extensions`);
  const key = `repo:${projectId}:${SKILL}`;
  const row = page.locator(
    `[data-testid="skills-project"][data-project-id="${projectId}"] [data-testid="skill"][data-skill-key="${key}"]`,
  );
  await row
    .first()
    .waitFor({ timeout: 30_000 })
    .catch(() => undefined);
  await row
    .first()
    .scrollIntoViewIfNeeded()
    .catch(() => undefined);
  const seen = {
    rows: await row.count(),
    enabled: await row
      .first()
      .getAttribute("data-enabled")
      .catch(() => null),
    from: await row
      .getByTestId("skill-from")
      .first()
      .textContent()
      .catch(() => ""),
    usedIn: await row
      .getByTestId("skill-used-in")
      .first()
      .textContent()
      .catch(() => ""),
    toggle: await row
      .getByTestId("skill-toggle")
      .first()
      .textContent()
      .catch(() => ""),
  };
  result.panel[shot] = seen;
  await R.step(page, `${LABEL} extensions ${shot}`);
  return { row: row.first(), seen };
}

async function walk(page) {
  const pushed = pushSkill();
  result.pushed = pushed;
  out(`pushed ${SKILL} to ${REPO} ${pushed.base} at ${pushed.head.slice(0, 7)}`);
  const name = `Skills walk ${new Date().toISOString().slice(11, 19)}`;
  const project = await R.api(NAME, "POST", "/projects", {
    name,
    goal: "Release notes for each merged change",
    repos: [REPO],
  });
  result.project = project.id;

  // Step 2: the skill is on for the project at once, for every agent.
  const one = await panel(page, project.id, "on");
  check(
    "Extensions lists release-notes under the project, On, used in every agent",
    one.seen.rows === 1 &&
      one.seen.enabled === "true" &&
      one.seen.toggle === "On" &&
      one.seen.usedIn === `Used in: ${name}: every agent (not on the cloud runner yet)`,
    JSON.stringify(one.seen),
  );

  // Step 3: a coder run lists and reads it; the log says which.
  const sha = pushed.head.slice(0, 7);
  const a = await runTask(project.id, "Write the release notes in NOTES.md", "first", page);
  check(
    "the session log says the run's skills with the commit",
    a.skillLines.includes(
      `Skills for this run, from this project's repository at ${sha}: ${SKILL}. The agent got the skill's full text.`,
    ),
    JSON.stringify(a.skillLines),
  );
  check(
    "the session log says the coder read the skill",
    a.skillLines.includes(`Read the ${SKILL} skill.`),
    JSON.stringify(a.skillLines),
  );
  // U-109: the brief quotes the skill's text after the listing, before any read.
  check(
    "the coder's first request quotes release-notes' SKILL.md under Skills to follow",
    a.quoted,
    JSON.stringify({ listing: a.listing }),
  );
  check(
    "the coder's brief lists only release-notes and use_skill is offered",
    !!a.listing &&
      a.listing.includes(`- ${SKILL}: Write the release notes for a merged change.`) &&
      a.listing.split("\n").filter((l) => l.startsWith("- ")).length === 1 &&
      a.tools.some((t) => /use_skill$/.test(t)),
    JSON.stringify({ listing: a.listing, tools: a.tools }),
  );

  // Step 4: untick the coder in Use in, as the person does.
  const two = await panel(page, project.id, "before-untick");
  await two.row.getByTestId("skill-use-in").click();
  const editor = two.row.getByTestId("skill-use-in-editor");
  await editor.waitFor({ timeout: 10_000 });
  await editor.locator('[data-testid="skill-use-in-agent"][data-agent-id="coder"]').uncheck();
  await R.step(page, `${LABEL} use in editor coder unticked`);
  await editor.getByTestId("skill-use-in-save").click();
  await page.waitForTimeout(1500);
  const three = await panel(page, project.id, "coder-unticked");
  check(
    "Used in no longer names the coder",
    three.seen.enabled === "true" && /every agent but the coder/.test(three.seen.usedIn ?? ""),
    JSON.stringify(three.seen),
  );
  const b2 = await runTask(
    project.id,
    "Write the release notes again in NOTES.md",
    "unticked",
    page,
  );
  check(
    "the coder's next run names no skill (log, brief, tools)",
    b2.calls > 0 &&
      b2.skillLines.length === 0 &&
      b2.listing === NONE_LISTED &&
      b2.tools.length === 0,
    JSON.stringify(b2),
  );

  // Step 5: switch it off.
  const back = await panel(page, project.id, "before-off");
  await back.row.getByTestId("skill-toggle").click();
  await page.waitForTimeout(1500);
  const four = await panel(page, project.id, "off");
  check(
    "the switch reads Off",
    four.seen.enabled === "false" && four.seen.toggle === "Off",
    JSON.stringify(four.seen),
  );
  // Give the coder back its tick: only the switch keeps the skill out now.
  await four.row.getByTestId("skill-use-in").click();
  const editor2 = four.row.getByTestId("skill-use-in-editor");
  const opened = await editor2
    .waitFor({ timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  if (opened) {
    await editor2.locator('[data-testid="skill-use-in-agent"][data-agent-id="coder"]').check();
    await editor2.getByTestId("skill-use-in-save").click();
    await page.waitForTimeout(1500);
  }
  await panel(page, project.id, "off-coder-ticked");
  const c3 = await runTask(
    project.id,
    "Write the release notes once more in NOTES.md",
    "off",
    page,
  );
  check(
    "with the skill off no run names it",
    c3.calls > 0 &&
      c3.skillLines.length === 0 &&
      c3.listing === NONE_LISTED &&
      c3.tools.length === 0,
    JSON.stringify(c3),
  );

  // Steps 6 and 7: find, fetch, use and update a skill from a source.
  await findAndFetch(page, project.id, name);

  // Step 8: the project manager gives the writer's task one of its two skills.
  await planStep(page);
}

/** Push release-notes and a second skill, notes-style, to PLAN_REPO (step 8). */
function pushPlanSkills() {
  const bare = bareRepo(PLAN_REPO);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "frbench-skills-"));
  try {
    git(work, ["clone", "-q", bare, "copy"]);
    const dir = path.join(work, "copy");
    // bench/empty has no commit yet: symbolic-ref names its branch where rev-parse cannot.
    const base = git(dir, ["symbolic-ref", "--short", "HEAD"]);
    const first = path.join(dir, ".claude", "skills", SKILL);
    fs.mkdirSync(first, { recursive: true });
    fs.writeFileSync(path.join(first, "SKILL.md"), SKILL_MD);
    fs.writeFileSync(path.join(dir, "CHANGES.md"), "# Changes\n\n- The intro page has a title.\n");
    const folder = path.join(dir, ".claude", "skills", "notes-style");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
      path.join(folder, "SKILL.md"),
      [
        "---",
        "name: notes-style",
        "description: Keep notes short, one change per line.",
        "---",
        "",
        "Write one short line per change.",
        "",
      ].join("\n"),
    );
    git(dir, ["add", "-A"]);
    if (git(dir, ["status", "--porcelain"])) {
      git(dir, ["commit", "-q", "-m", "Add the release-notes and notes-style skills"]);
      git(dir, ["push", "-q", "origin", `HEAD:${base}`]);
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

async function planStep(page) {
  const b = R.bench(NAME);
  pushPlanSkills();
  const name = `Skills plan ${new Date().toISOString().slice(11, 19)}`;
  const project = await R.api(NAME, "POST", "/projects", {
    name,
    goal: "Release notes for each merged change",
    repos: [PLAN_REPO],
    brief:
      "A small command-line tool that prints the club's release notes from CHANGES.md, with a README that says how to run it.",
    intake: true,
  });
  result.planProject = project.id;
  const state = await R.until(
    async () => {
      const s = await R.api(NAME, "GET", `/projects/${enc(project.id)}/intake`);
      return s.state === "pending" || s.state === "failed" ? s : null;
    },
    600_000,
    2000,
    "the intake to file its plan or fail",
  );
  check("the project manager filed its plan", state.state === "pending", state.state);
  // The planning request listed both of the writer's skills.
  const calls = R.modelCalls(NAME, "intake").filter((c) =>
    JSON.stringify(c.messages ?? []).includes("## Skills per specialist"),
  );
  const asked = JSON.stringify(calls.at(-1)?.messages ?? []);
  check(
    "the planning request lists the writer's two skills",
    asked.includes("- writer-marketing: notes-style, release-notes"),
    asked.slice(
      asked.indexOf("## Skills per specialist"),
      asked.indexOf("## Skills per specialist") + 400,
    ),
  );
  const inbox = await R.api(NAME, "GET", "/inbox");
  const card = (inbox.requests ?? []).find(
    (r) => r.projectId === project.id && r.status === "open" && r.planTasks,
  );
  const plan = card?.changeCard?.proposal?.plan ?? {};
  const planned = [...(plan.milestones ?? []).flatMap((m) => m.tasks ?? []), ...(plan.tasks ?? [])];
  const writerKeys = planned.filter((t) => t.specialist === "writer-marketing").map((t) => t.key);
  const writerTasks = (card?.planTasks ?? []).filter((t) => writerKeys.includes(t.key));
  result.planCard = (card?.planTasks ?? []).map((t) => ({
    key: t.key,
    title: t.title,
    skills: t.skills ?? null,
    skillsNote: t.skillsNote ?? null,
  }));
  check(
    "the writer's task gets notes-style, one of its two skills",
    writerTasks.length > 0 &&
      writerTasks.every(
        (t) => JSON.stringify(t.skills) === JSON.stringify(["notes-style"]) && !t.skillsNote,
      ),
    JSON.stringify(result.planCard),
  );
  await page.goto(`${b.uiUrl}/inbox`);
  const shown = page.getByTestId("request").filter({ hasText: `Plan for "${name}"` });
  await shown
    .first()
    .waitFor({ timeout: 30_000 })
    .catch(() => undefined);
  await shown
    .first()
    .scrollIntoViewIfNeeded()
    .catch(() => undefined);
  const lines = [];
  for (const t of writerTasks) {
    const row = shown.getByTestId("intake-task").filter({ hasText: t.title }).first();
    lines.push(
      await row
        .getByTestId("intake-task-skills")
        .innerText()
        .catch(() => ""),
    );
  }
  result.planCardLines = lines;
  check(
    "the plan card says Skills: notes-style under the writer's task",
    lines.length > 0 && lines.every((l) => l === "Skills: notes-style"),
    JSON.stringify(lines),
  );
  await R.step(page, `${LABEL} plan card skills`);

  // Approve and start: the writer's task keeps the plan's choice, and its drawer says it first.
  await shown.first().getByRole("button", { name: "Approve and start", exact: true }).click();
  await page.waitForTimeout(2500);
  const tasks = await R.until(
    async () => {
      const rows = await R.api(NAME, "GET", `/projects/${enc(project.id)}/tasks`);
      const list = rows.tasks ?? rows;
      return Array.isArray(list) && list.length > 0 ? list : null;
    },
    60_000,
    1000,
    "the approved plan's tasks",
  );
  const writerTitle = writerTasks[0]?.title ?? "";
  const writer = tasks.find((t) => t.title === writerTitle);
  const detail = writer ? await R.api(NAME, "GET", `/tasks/${enc(writer.id)}`) : null;
  result.planDrawer = { title: writerTitle, skills: detail?.skills ?? null };
  check(
    "the writer's task keeps notes-style after Approve and start",
    JSON.stringify(detail?.skills) === JSON.stringify(["notes-style"]),
    JSON.stringify(result.planDrawer),
  );
  await page.goto(`${b.uiUrl}/projects/${enc(project.id)}/tasks`);
  await page.waitForTimeout(2000);
  const row = page.getByTestId("task-row").filter({ hasText: writerTitle }).first();
  if (await row.count()) {
    // The title is the button that opens the drawer (TasksTab task-title).
    await row.getByTestId("task-title").click();
    await page
      .getByTestId("drawer-skills")
      .first()
      .waitFor({ timeout: 15_000 })
      .catch(() => undefined);
    await page.waitForTimeout(1500);
    const drawerLine = await page
      .getByTestId("drawer-skills")
      .first()
      .innerText()
      .catch(() => "");
    result.planDrawer.line = drawerLine;
    check(
      "the task drawer's first line says Skills: notes-style",
      drawerLine === "Skills: notes-style",
      drawerLine,
    );
    await R.step(page, `${LABEL} task drawer skills`);
    await page.keyboard.press("Escape").catch(() => undefined);
  } else {
    check("the writer's task is on the Tasks tab", false, writerTitle);
  }
}

/** A repository on this computer holding skills/pdf, for Find skills (no network). */
function makePdfSource() {
  const b = R.bench(NAME);
  const dir = path.join(path.dirname(b.home), "skill-source");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "skills", "pdf", "scripts"), { recursive: true });
  fs.writeFileSync(
    path.join(dir, "skills", "pdf", "SKILL.md"),
    [
      "---",
      "name: pdf",
      "description: Fill and read PDF forms such as invoices.",
      "license: Apache-2.0",
      "---",
      "",
      "# PDF forms",
      "",
      "Run scripts/fields.sh <file> to list a form's fields, then fill each one.",
      "",
    ].join("\n"),
  );
  fs.writeFileSync(
    path.join(dir, "skills", "pdf", "scripts", "fields.sh"),
    '#!/bin/sh\necho "fields of $1"\n',
  );
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["add", "-A"]);
  git(dir, ["commit", "-q", "-m", "pdf skill"]);
  return { dir, head: () => git(dir, ["rev-parse", "HEAD"]) };
}

async function skillRow(name) {
  const view = await R.api(NAME, "GET", "/skills");
  return (view.skills ?? []).find((s) => s.name === name && s.origin !== "repository") ?? null;
}

async function findAndFetch(page, projectId, projectName) {
  const b = R.bench(NAME);
  const source = makePdfSource();
  result.find = { source: source.dir, head: source.head() };

  // Step 6: Find skills lists the sources; Anthropic's is there by default.
  await page.goto(`${b.uiUrl}/extensions`);
  await page.getByTestId("find-skills").click();
  const dialog = page.getByTestId("find-skills-dialog");
  await dialog.waitFor({ timeout: 15_000 });
  await dialog.getByTestId("skill-source").first().waitFor({ timeout: 15_000 });
  await R.step(page, `${LABEL} find skills sources`);
  const labels = await dialog
    .locator('[data-testid="skill-source"] .font-medium')
    .allTextContents();
  result.find.sources = labels;
  check(
    "Find skills lists Anthropic's skills",
    labels.includes("anthropics/skills"),
    JSON.stringify(labels),
  );

  // The bench reads only stand-ins: Remove Anthropic's (it is read from GitHub) and add the
  // repository on this computer.
  const anthropic = dialog.locator('[data-testid="skill-source"]', {
    hasText: "anthropics/skills",
  });
  if ((await anthropic.count()) > 0) {
    await anthropic.getByTestId("skill-source-remove").click();
    await page.waitForTimeout(1000);
  }
  await dialog.getByTestId("skill-source-address").fill(source.dir);
  await dialog.getByTestId("skill-source-add").click();
  await dialog
    .locator('[data-testid="skill-source"]', { hasText: "skill-source" })
    .first()
    .waitFor({ timeout: 60_000 });
  await page.waitForTimeout(500);
  await R.step(page, `${LABEL} find skills source added`);

  // Search "pdf"; Use in: the project and the coder; Fetch.
  await dialog.getByTestId("skill-search").fill("pdf");
  await dialog.getByTestId("skill-search-submit").click();
  const hit = dialog.locator('[data-testid="skill-result"][data-name="pdf"]').first();
  await hit.waitFor({ timeout: 60_000 });
  result.find.license = await hit.getByTestId("skill-result-license").textContent();
  // Opened from Extensions, Use in starts at All projects and every agent: the project, the coder.
  await dialog.getByTestId("find-use-in-all-projects").uncheck();
  await dialog
    .locator(`[data-testid="find-use-in-project"][data-project-id="${projectId}"]`)
    .check();
  for (const box of await dialog.getByTestId("find-use-in-agent").all()) {
    if ((await box.getAttribute("data-agent-id")) === "coder") await box.check();
    else await box.uncheck();
  }
  await R.step(page, `${LABEL} find skills pdf found`);
  await hit.getByTestId("skill-fetch").click();
  await hit.getByText("Fetched").waitFor({ timeout: 60_000 });
  await R.step(page, `${LABEL} find skills pdf fetched`);
  await dialog.getByRole("button", { name: "Close" }).click();

  const short = result.find.head.slice(0, 7);
  const fetched = await skillRow("pdf");
  result.find.fetched = fetched;
  check(
    "the fetched row says its source and version, On, used in the project by the coder",
    !!fetched &&
      fetched.enabled === true &&
      fetched.from === `From ${source.dir}, version ${short}` &&
      fetched.usedIn === `${projectName}: the coder (not on the cloud runner yet)`,
    JSON.stringify(fetched),
  );
  // What the person reads on the row (the API's usedIn has no "Used in: ").
  const seenRow = async () => {
    await page.goto(`${b.uiUrl}/extensions`);
    const use = page.locator(`[data-testid="skill-use"][data-skill-key="${fetched?.key}"]`);
    await use.getByTestId("skill-from").waitFor({ timeout: 30_000 });
    return {
      from: (await use.getByTestId("skill-from").textContent())?.trim() ?? null,
      usedIn: (await use.getByTestId("skill-used-in").textContent())?.trim() ?? null,
    };
  };
  const seen = await seenRow();
  result.find.seen = seen;
  await R.step(page, `${LABEL} extensions pdf fetched`);
  check(
    "Extensions shows the fetched row's source and version and Used in: the project, the coder",
    seen.from === `From ${source.dir}, version ${short}` &&
      seen.usedIn === `Used in: ${projectName}: the coder (not on the cloud runner yet)`,
    JSON.stringify(seen),
  );

  // A coder run in the project has pdf.
  const d = await runTask(
    projectId,
    "Fill the invoice PDF form with the pdf skill",
    "fetched",
    page,
  );
  check(
    "the coder's run lists pdf from its source",
    d.skillLines.some(
      (l) =>
        l.startsWith("Skills for this run,") && l.includes(`from ${source.dir} at ${short}: pdf`),
    ) &&
      !!d.listing &&
      d.listing.includes("- pdf: Fill and read PDF forms such as invoices."),
    JSON.stringify({ lines: d.skillLines, listing: d.listing }),
  );

  // The writer's run in the same project does not have it (Use in: the coder only).
  const w = await runTask(
    projectId,
    "Write the invoice note with the pdf skill in NOTES.md",
    "fetched-writer",
    page,
    "writer-marketing",
  );
  check(
    "the writer's run in the same project has no pdf (log, brief, tools)",
    w.calls > 0 &&
      !w.skillLines.some((l) => l.startsWith("Skills for this run")) &&
      w.listing === NONE_LISTED &&
      w.tools.length === 0,
    JSON.stringify(w),
  );

  // Step 7: the source changes; Check for updates; Update.
  fs.writeFileSync(
    path.join(source.dir, "skills", "pdf", "SKILL.md"),
    fs
      .readFileSync(path.join(source.dir, "skills", "pdf", "SKILL.md"), "utf8")
      .replace("then fill each one.", "then fill each one and save a copy."),
  );
  git(source.dir, ["commit", "-q", "-am", "pdf: save a copy"]);
  const next = source.head();
  result.find.next = next;
  await page.goto(`${b.uiUrl}/updates`);
  await page.getByTestId("updates-check").click();
  const update = page.locator('[data-testid="skill-update"]', { hasText: "pdf" }).first();
  await update.waitFor({ timeout: 120_000 });
  result.find.update = await update.textContent();
  await R.step(page, `${LABEL} updates skill updates pdf`);
  check("Skill updates lists pdf after Check for updates", true, result.find.update ?? "");
  await update.getByTestId("skill-update-apply").click();
  await page.waitForTimeout(2000);
  await R.step(page, `${LABEL} updates pdf updated`);
  const after = await skillRow("pdf");
  result.find.updated = after;
  check(
    "after Update the row's version is the new commit and it is still used by the coder",
    !!after &&
      after.from === `From ${source.dir}, version ${next.slice(0, 7)}` &&
      after.usedIn === `${projectName}: the coder (not on the cloud runner yet)`,
    JSON.stringify(after),
  );
  const seenAfter = await seenRow();
  result.find.seenAfter = seenAfter;
  await R.step(page, `${LABEL} extensions pdf updated`);
  check(
    "Extensions shows the new version after Update",
    seenAfter.from === `From ${source.dir}, version ${next.slice(0, 7)}`,
    JSON.stringify(seenAfter),
  );
}

async function main() {
  const { browser, page } = await R.openApp(NAME);
  try {
    await R.skipSetup(page).catch(() => undefined);
    await walk(page);
  } finally {
    await browser.close();
  }
  const file = path.join(R.bench(NAME).steps, `${LABEL}-skills.json`);
  fs.writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  const failed = result.checks.filter((c) => !c.ok);
  out(`${result.checks.length - failed.length}/${result.checks.length} checks passed; ${file}`);
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
