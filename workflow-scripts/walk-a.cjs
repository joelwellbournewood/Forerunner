// Review walk A (skills-agents): release-notes on for the writer only, pdf for the coder only,
// a plan from Add to it with FORERUNNER_BENCH_PLAN_SKILLS=mixed, the plan card, Approve and
// start, the briefs, the drawers. Run from the worktree: node <this> review-skills-agents
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_a429f7b6-874-2";
const R = require(path.join(WT, "scripts/bench/recorder.cjs"));
const NAME = process.argv[2] || "review-skills-agents";
const OUT = process.argv[3] || "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/walk-a.json";
const enc = encodeURIComponent;
const result = { checks: [] };
const check = (name, ok, detail = "") => {
  result.checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${String(detail).slice(0, 600)}` : ""}`);
};
const git = (cwd, args) =>
  execFileSync("git", ["-c", "user.name=Bench", "-c", "user.email=b@bench.invalid", ...args], {
    cwd,
    encoding: "utf8",
  }).trim();
const textOf = (m) =>
  typeof m.content === "string"
    ? m.content
    : (m.content ?? []).map((b) => (b.type === "text" ? b.text : b.type === "tool_result" ? b.content : "")).join("\n");

function pushSkills() {
  const b = R.bench(NAME);
  let bare = path.join(path.dirname(b.home), "githost", "bench", "seeded");
  if (!fs.existsSync(bare)) bare = `${bare}.git`;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "frbench-review-"));
  try {
    git(work, ["clone", "-q", bare, "copy"]);
    const dir = path.join(work, "copy");
    const base = git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]);
    for (const [name, description, body] of [
      ["release-notes", "Write the release notes for a merged change.", "Read CHANGES.md, then one line per change."],
      ["pdf", "Read and fill PDF forms.", "Use the form's field names."],
    ]) {
      const f = path.join(dir, ".claude", "skills", name);
      fs.mkdirSync(f, { recursive: true });
      fs.writeFileSync(path.join(f, "SKILL.md"), `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`);
    }
    fs.writeFileSync(path.join(dir, "CHANGES.md"), "# Changes\n\n- The intro page has a title.\n");
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "-q", "-m", "Add two skills"]);
    git(dir, ["push", "-q", "origin", `HEAD:${base}`]);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

async function setUseIn(page, projectId, skill, agentId) {
  const b = R.bench(NAME);
  await page.goto(`${b.uiUrl}/extensions`);
  const key = `repo:${projectId}:${skill}`;
  const row = page.locator(`[data-testid="skill"][data-skill-key="${key}"]`).first();
  await row.waitFor({ timeout: 60_000 });
  await row.getByTestId("skill-use-in").click();
  const editor = row.getByTestId("skill-use-in-editor");
  await editor.waitFor({ timeout: 10_000 });
  const boxes = editor.getByTestId("skill-use-in-agent");
  const n = await boxes.count();
  for (let i = 0; i < n; i++) {
    const box = boxes.nth(i);
    const id = await box.getAttribute("data-agent-id");
    const want = id === agentId;
    if ((await box.isChecked()) !== want) await box.click();
  }
  result[`editor-${skill}`] = await editor.innerText();
  await R.step(page, `review use in ${skill} editor`);
  await editor.getByTestId("skill-use-in-save").click();
  await page.waitForTimeout(1500);
  const used = await row.innerText();
  result[`row-${skill}`] = used;
  await R.step(page, `review use in ${skill} saved`);
  return used;
}

(async () => {
  const b = R.bench(NAME);
  const existing = (await R.api(NAME, "GET", "/projects")).find((p) => p.name === "Club notes");
  if (!existing) pushSkills();
  const project =
    existing ??
    (await R.api(NAME, "POST", "/projects", {
      name: "Club notes",
      goal: "Release notes for each merged change",
      repos: ["bench/seeded"],
    }));
  result.projectId = project.id;
  const { browser, page } = await R.openApp(NAME, { freshProfile: true });
  await R.skipSetup(page).catch(() => undefined);
  try {
    const rn = await setUseIn(page, project.id, "release-notes", "writer-marketing");
    check("release-notes used by the writer only", /Used in: Club notes: the writer \(not on the cloud runner yet\)/.test(rn), rn);
    const pdf = await setUseIn(page, project.id, "pdf", "coder");
    check("pdf used by the coder only", /Used in: Club notes: the coder \(not on the cloud runner yet\)/.test(pdf), pdf);

    // Add to it: a brief for the project that exists (the New project offer's Add to it).
    const was = await R.api(NAME, "GET", `/projects/${enc(project.id)}/intake`).catch(() => ({}));
    if (was.state !== "pending") await R.api(NAME, "POST", `/projects/${enc(project.id)}/intake`, {
      brief:
        "A small command-line tool that prints the club's release notes from CHANGES.md, with a README that says how to run it.",
      background: true,
    });
    const state = await R.until(
      async () => {
        const s = await R.api(NAME, "GET", `/projects/${enc(project.id)}/intake`);
        return s.state === "pending" || s.state === "failed" ? s : null;
      },
      600_000,
      2000,
      "the plan",
    );
    check("the plan is filed", state.state === "pending", state.state);
    const calls = R.modelCalls(NAME, "intake").filter((c) => JSON.stringify(c.messages ?? []).includes("## Skills per specialist"));
    const asked = calls.length ? textOf((calls.at(-1).messages ?? [])[0] ?? {}) : "";
    const section = asked.slice(asked.indexOf("## Skills per specialist"));
    result.section = section.slice(0, 800);
    check("planning request lists coder: pdf and writer-marketing: release-notes", section.includes("- coder: pdf\n- writer-marketing: release-notes"), section.slice(0, 600));

    await page.goto(`${b.uiUrl}/inbox`);
    const card = page.getByTestId("intake-card").first();
    await card.waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    const rows = card.getByTestId("intake-task");
    const lines = [];
    for (let i = 0; i < (await rows.count()); i++) lines.push(await rows.nth(i).innerText());
    result.cardLines = lines;
    console.log(JSON.stringify(lines, null, 1));
    await R.step(page, "review plan card mixed");
    const note = await card.getByTestId("intake-task-skills-note").allInnerTexts();
    check("drop sentence on the card", note.includes("pdf is not switched on for the writer in this project, so this task goes without it."), JSON.stringify(note));

    const inbox = await R.api(NAME, "GET", "/inbox");
    const req = (inbox.requests ?? []).find((r) => r.projectId === project.id && r.status === "open" && r.planTasks);
    result.planTasks = (req?.planTasks ?? []).map((t) => ({ key: t.key, title: t.title, skills: t.skills ?? null, skillsNote: t.skillsNote ?? null, est: t.estimateUsdMicro }));
    console.log(JSON.stringify(result.planTasks, null, 1));
    const before = (await R.api(NAME, "GET", `/sessions?projectId=${enc(project.id)}`));
    const beforeIds = (Array.isArray(before) ? before : before.sessions ?? []).map((s) => s.id);
    await page.getByTestId("request").filter({ hasText: 'Plan for "Club notes"' }).first().getByRole("button", { name: "Approve and start", exact: true }).click();
    await page.waitForTimeout(3000);
    await R.step(page, "review after approve and start");
    // Wait for the work's session to end.
    await R.until(
      async () => {
        const l = await R.api(NAME, "GET", `/sessions?projectId=${enc(project.id)}`);
        const all = (Array.isArray(l) ? l : l.sessions ?? []).filter((s) => !beforeIds.includes(s.id));
        return all.length > 0 && all.every((s) => !["running", "planned", "paused"].includes(s.status)) ? all : null;
      },
      900_000,
      3000,
      "the work's session to end",
    );
    const tasks = await R.api(NAME, "GET", `/projects/${enc(project.id)}/tasks`);
    const list = tasks.tasks ?? tasks;
    result.tasks = [];
    for (const t of list) {
      const d = await R.api(NAME, "GET", `/tasks/${enc(t.id)}`);
      result.tasks.push({ id: t.id, title: t.title, specialist: t.specialist, status: t.status, skills: d.skills ?? null });
    }
    console.log(JSON.stringify(result.tasks, null, 1));
    // Briefs.
    const spec = R.modelCalls(NAME, "specialist");
    result.briefs = {};
    for (const t of list) {
      const c = spec.find((x) => JSON.stringify(x.messages ?? []).includes(t.title));
      const brief = c ? textOf((c.messages ?? []).find((m) => m.role === "user") ?? {}) : "";
      const at = brief.indexOf("## Skills you may use");
      result.briefs[t.title] = {
        listing: at >= 0 ? brief.slice(at, brief.indexOf("\n\n", at) > 0 ? brief.indexOf("\n\n", at) : at + 300) : null,
        tools: (c?.tools ?? []).map((x) => x.name ?? x).filter((n) => /skill/.test(String(n))),
      };
    }
    console.log(JSON.stringify(result.briefs, null, 1));
    // Drawers on the Tasks tab.
    await page.goto(`${b.uiUrl}/projects/${enc(project.id)}/tasks`);
    await page.waitForTimeout(2500);
    result.drawers = {};
    for (const t of list) {
      const row = page.getByTestId("task-row").filter({ hasText: t.title }).first();
      if (!(await row.count())) continue;
      await row.getByTestId("task-title").click();
      const body = page.getByTestId("task-drawer-body").first();
      await body.waitFor({ timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(1500);
      const line = await body.getByTestId("drawer-skills").first().innerText({ timeout: 2000 }).catch(() => null);
      result.drawers[t.title] = line;
      await R.step(page, `review drawer ${t.title.slice(0, 30)}`);
      await page.keyboard.press("Escape").catch(() => undefined);
      await page.waitForTimeout(800);
    }
    console.log(JSON.stringify(result.drawers, null, 1));
  } finally {
    fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  process.exit(1);
});
