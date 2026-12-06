// Merge check for skills-agents (SK-26, SK-27, SK-32): with FORERUNNER_BENCH_PLAN_SKILLS=mixed the
// stand-in planner names, for the first worker task, every skill of the "## Skills per specialist"
// section (one that is not on for that task's specialist), and [] for the second. The person
// allowed release-notes for the writer only and pdf for the coder only. Checks: the plan card
// shows each task's skills and never more than the person allowed (a dropped name gets the card's
// sentence), the approved tasks keep it, the drawer says it, and the run briefs list only those.
//   node merge-sk-mixed-walk.cjs <bench> <label>
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const R = require("/home/user/Forerunner/scripts/bench/recorder.cjs");

const NAME = process.argv[2];
const LABEL = process.argv[3] || "mixed";
const REPO = "bench/seeded";
const enc = encodeURIComponent;
const ALLOWED = { "writer-marketing": ["release-notes"], coder: ["pdf"] };
const allowedFor = (s) => ALLOWED[s] ?? [];
const result = { label: LABEL, checks: [] };
const out = (s) => console.log(`[mixed ${LABEL}] ${s}`);
const check = (name, ok, detail = "") => {
  result.checks.push({ name, ok: !!ok, detail });
  out(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};
const git = (cwd, args) =>
  execFileSync(
    "git",
    ["-c", "user.name=Bench Person", "-c", "user.email=person@bench.invalid", ...args],
    { cwd, encoding: "utf8" },
  ).trim();
const textOf = (m) =>
  typeof m.content === "string"
    ? m.content
    : (m.content ?? [])
        .map((b) => (b.type === "text" ? b.text : b.type === "tool_result" ? b.content : ""))
        .join("\n");

function pushSkills() {
  const b = R.bench(NAME);
  let bare = path.join(path.dirname(b.home), "githost", ...REPO.split("/"));
  if (!fs.existsSync(bare)) bare = `${bare}.git`;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "frbench-mixed-"));
  try {
    git(work, ["clone", "-q", bare, "copy"]);
    const dir = path.join(work, "copy");
    const base = git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]);
    for (const [name, desc] of [
      ["release-notes", "Write the release notes for a merged change."],
      ["pdf", "Make a PDF of a page."],
    ]) {
      const folder = path.join(dir, ".claude", "skills", name);
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(
        path.join(folder, "SKILL.md"),
        `---\nname: ${name}\ndescription: ${desc}\n---\n\n# ${name}\n\nFollow the steps.\n`,
      );
    }
    git(dir, ["add", "-A"]);
    git(dir, ["commit", "-q", "-m", "Add the release-notes and pdf skills"]);
    git(dir, ["push", "-q", "origin", `HEAD:${base}`]);
    return git(dir, ["rev-parse", "HEAD"]);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

async function main() {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME);
  try {
    await R.skipSetup(page).catch(() => undefined);
    result.pushed = pushSkills();
    const name = `Mixed skills ${new Date().toISOString().slice(11, 19)}`;
    const project = await R.api(NAME, "POST", "/projects", {
      name,
      goal: "Release notes for each merged change",
      repos: [REPO],
    });
    result.project = project.id;
    const keys = ["release-notes", "pdf"].map((n) => `repo:${project.id}:${n}`);
    await R.until(
      async () => {
        const v = await R.api(NAME, "GET", "/skills");
        const have = (v.skills ?? []).map((s) => s.key);
        return keys.every((k) => have.includes(k)) ? v : null;
      },
      120_000,
      2000,
      "both repository skills listed",
    );
    const rn = await R.api(NAME, "PUT", `/skills/${enc(keys[0])}/uses`, {
      uses: [{ project: project.id, agents: ["writer-marketing"] }],
    });
    const pdf = await R.api(NAME, "PUT", `/skills/${enc(keys[1])}/uses`, {
      uses: [{ project: project.id, agents: ["coder"] }],
    });
    result.usedIn = { "release-notes": rn.usedIn, pdf: pdf.usedIn };
    check(
      "Use in: release-notes for the writer only, pdf for the coder only",
      /the writer/i.test(rn.usedIn ?? "") && /the coder/i.test(pdf.usedIn ?? ""),
      JSON.stringify(result.usedIn),
    );
    await page.goto(`${b.uiUrl}/extensions`);
    await page.waitForTimeout(2500);
    await R.step(page, `${LABEL} extensions uses`);

    // Add to it: the project manager plans with the skills on per specialist.
    await R.api(NAME, "POST", `/projects/${enc(project.id)}/intake`, {
      brief:
        "A small command-line tool that prints the club's release notes from CHANGES.md, with a README that says how to run it.",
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
    check("the project manager filed its plan", state.state === "pending", state.state);
    const calls = R.modelCalls(NAME, "intake").filter((c) =>
      JSON.stringify(c.messages ?? []).includes("## Skills per specialist"),
    );
    const asked = calls.length ? textOf((calls.at(-1).messages ?? []).at(-1) ?? {}) : "";
    const at = asked.indexOf("## Skills per specialist");
    const end = asked.indexOf("\n\n", at + 30);
    result.planningSection = at >= 0 ? asked.slice(at, end < 0 ? asked.length : end) : "";
    check(
      "the planning request lists each specialist's skills that are on",
      result.planningSection.includes("- coder: pdf") &&
        result.planningSection.includes("- writer-marketing: release-notes"),
      result.planningSection,
    );
    const inbox = await R.api(NAME, "GET", "/inbox");
    const card = (inbox.requests ?? []).find(
      (r) => r.projectId === project.id && r.status === "open" && r.planTasks,
    );
    const plan = card?.changeCard?.proposal?.plan ?? {};
    const planned = [
      ...(plan.milestones ?? []).flatMap((m) => m.tasks ?? []),
      ...(plan.tasks ?? []),
    ];
    const specOf = Object.fromEntries(planned.map((t) => [t.key, t.specialist]));
    const namedOf = Object.fromEntries(planned.map((t) => [t.key, t.skills ?? null]));
    result.card = (card?.planTasks ?? []).map((t) => ({
      key: t.key,
      title: t.title,
      specialist: specOf[t.key],
      named: namedOf[t.key],
      skills: t.skills ?? null,
      skillsNote: t.skillsNote ?? null,
    }));
    const over = result.card.filter((t) =>
      (t.skills ?? []).some((s) => !allowedFor(t.specialist).includes(s)),
    );
    check(
      "no task on the card gets a skill the person did not allow its specialist",
      result.card.length > 0 && over.length === 0,
      JSON.stringify(result.card),
    );
    const dropped = result.card.filter(
      (t) => Array.isArray(t.named) && t.named.some((s) => !allowedFor(t.specialist).includes(s)),
    );
    check(
      "a task the plan gave a skill off for its specialist keeps only the allowed ones, and the card says so",
      dropped.length > 0 &&
        dropped.every(
          (t) =>
            JSON.stringify(t.skills ?? []) ===
              JSON.stringify(t.named.filter((s) => allowedFor(t.specialist).includes(s))) &&
            /is not switched on for the/.test(t.skillsNote ?? ""),
        ),
      JSON.stringify(dropped),
    );
    const none = result.card.filter((t) => Array.isArray(t.named) && t.named.length === 0);
    check(
      "a task the plan gave [] gets no skill",
      none.length > 0 && none.every((t) => (t.skills ?? []).length === 0),
      JSON.stringify(none),
    );
    // The card on screen.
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
    result.cardLines = [];
    for (const t of result.card) {
      const row = shown.getByTestId("intake-task").filter({ hasText: t.title }).first();
      const lines = await row
        .getByTestId("intake-task-skills")
        .allInnerTexts()
        .catch(() => []);
      result.cardLines.push({ title: t.title, lines });
    }
    const lineOk = result.cardLines.every((c) => {
      const t = result.card.find((x) => x.title === c.title);
      const want = (t?.skills ?? []).length ? `Skills: ${t.skills.join(", ")}` : null;
      const text = c.lines.join("\n");
      return want ? text.includes(want) : !/Skills:/.test(text);
    });
    check(
      "the plan card shows each task's skills (none where it gets none)",
      lineOk,
      JSON.stringify(result.cardLines),
    );
    await R.step(page, `${LABEL} plan card`);

    await shown.first().getByRole("button", { name: "Approve and start", exact: true }).click();
    await page.waitForTimeout(2500);
    const tasks = await R.until(
      async () => {
        const rows = await R.api(NAME, "GET", `/projects/${enc(project.id)}/tasks`);
        const list = rows.tasks ?? rows;
        return Array.isArray(list) && list.length >= result.card.length ? list : null;
      },
      60_000,
      1000,
      "the approved plan's tasks",
    );
    result.stored = [];
    for (const t of tasks) {
      const d = await R.api(NAME, "GET", `/tasks/${enc(t.id)}`);
      result.stored.push({ title: t.title, specialist: t.specialist, skills: d.skills ?? null });
    }
    check(
      "every approved task's skills are within what the person allowed its specialist",
      result.stored.every((t) => (t.skills ?? []).every((s) => allowedFor(t.specialist).includes(s))),
      JSON.stringify(result.stored),
    );
    const cardMatches = result.card.every((c) => {
      const s = result.stored.find((x) => x.title === c.title);
      return s && JSON.stringify(s.skills ?? []) === JSON.stringify(c.skills ?? []);
    });
    check("each approved task keeps what its card line said", cardMatches);
    // The drawer of the task whose planned name was dropped.
    const dropTitle = dropped[0]?.title;
    if (dropTitle) {
      await page.goto(`${b.uiUrl}/projects/${enc(project.id)}/tasks`);
      await page.waitForTimeout(2000);
      const row = page.getByTestId("task-row").filter({ hasText: dropTitle }).first();
      await row.getByTestId("task-title").click();
      await page
        .getByTestId("drawer-skills")
        .first()
        .waitFor({ timeout: 15_000 })
        .catch(() => undefined);
      await page.waitForTimeout(1000);
      result.drawerLine = await page
        .getByTestId("drawer-skills")
        .first()
        .innerText()
        .catch(() => "");
      const want = `Skills: ${(dropped[0].skills ?? []).join(", ")}`;
      check("the drawer's first line says the task's skills", result.drawerLine === want, result.drawerLine);
      await R.step(page, `${LABEL} drawer`);
      await page.keyboard.press("Escape").catch(() => undefined);
    }
    // The session Approve and start began: each brief lists only the task's skills.
    await R.until(
      async () => {
        const list = await R.api(NAME, "GET", `/sessions?projectId=${enc(project.id)}`);
        const all = Array.isArray(list) ? list : (list.sessions ?? []);
        return all.length > 0 && all.every((s) => !["running", "planned", "paused"].includes(s.status))
          ? all
          : null;
      },
      600_000,
      2000,
      "the session to end",
    );
    const spec = R.modelCalls(NAME, "specialist");
    result.briefs = [];
    for (const s of result.stored) {
      const call = spec.find((c) => (c.label ?? "").includes(s.title));
      if (!call) continue;
      const brief = textOf((call.messages ?? []).find((m) => m.role === "user") ?? {});
      const i = brief.indexOf("## Skills you may use");
      const section = i >= 0 ? brief.slice(i, brief.indexOf("\n\n", i)) : "";
      const listed = [...section.matchAll(/^- ([a-z0-9-]+):/gm)].map((m) => m[1]);
      const tools = (call.tools ?? []).map((t) => t.name ?? t).filter((t) => /skill/i.test(String(t)));
      result.briefs.push({ title: s.title, specialist: s.specialist, listed, tools });
    }
    check(
      "every run's brief lists only the task's skills, within what the person allowed",
      result.briefs.length > 0 &&
        result.briefs.every((x) => {
          const s = result.stored.find((y) => y.title === x.title);
          return (
            JSON.stringify([...x.listed].sort()) === JSON.stringify([...(s?.skills ?? [])].sort()) &&
            x.listed.every((n) => allowedFor(x.specialist).includes(n)) &&
            (x.listed.length > 0) === x.tools.length > 0
          );
        }),
      JSON.stringify(result.briefs),
    );
    // The critic: no skill is on for it here, so its calls never offer use_skill.
    const critic = R.modelCalls(NAME, "critic");
    const criticTools = critic.map((c) =>
      (c.tools ?? []).map((t) => t.name ?? t).filter((t) => /skill/i.test(String(t))),
    );
    result.critic = { calls: critic.length, skillTools: criticTools.flat() };
    check(
      "the critic, with no skill on for it, is offered no skill",
      critic.length > 0 && criticTools.every((t) => t.length === 0),
      JSON.stringify(result.critic),
    );
    // Chat: the person turns release-notes on for chat in this project; a chat turn lists it, not pdf.
    const rn2 = await R.api(NAME, "PUT", `/skills/${enc(keys[0])}/uses`, {
      uses: [{ project: project.id, agents: ["writer-marketing", "chat"] }],
    });
    result.usedIn.chat = rn2.usedIn;
    const me = await R.api(NAME, "GET", "/me");
    const agents = await R.api(NAME, "GET", "/agents");
    const before = R.modelCalls(NAME).length;
    const CHAT = "What should the release notes for the last change say?";
    await R.api(NAME, "POST", "/chat", {
      humanId: me.id,
      agentId: (Array.isArray(agents) ? agents : (agents.agents ?? []))[0]?.id,
      projectId: project.id,
      projectTab: true,
      text: CHAT,
      source: "text",
    }).catch((e) => {
      result.chatError = e.message;
    });
    const chatCalls = R.modelCalls(NAME)
      .slice(before)
      .filter((c) => JSON.stringify(c.messages ?? []).includes(CHAT));
    const sys = chatCalls.map((c) =>
      typeof c.system === "string" ? c.system : JSON.stringify(c.system ?? ""),
    );
    const chatTools = chatCalls.map((c) => (c.tools ?? []).map((t) => t.name ?? t));
    result.chat = {
      calls: chatCalls.length,
      roles: [...new Set(chatCalls.map((c) => c.role))],
      listsReleaseNotes: sys.map((s) => /release-notes/.test(s)),
      listsPdf: sys.map((s) => /\bpdf\b/.test(s)),
      useSkill: chatTools.map((t) => t.includes("use_skill")),
      usedIn: rn2.usedIn,
    };
    check(
      "a chat turn in the project lists release-notes (on for chat), never pdf, and offers use_skill",
      chatCalls.length > 0 &&
        result.chat.listsReleaseNotes.every(Boolean) &&
        !result.chat.listsPdf.some(Boolean) &&
        result.chat.useSkill.every(Boolean),
      JSON.stringify(result.chat),
    );
  } finally {
    await browser.close();
  }
  const file = path.join(R.bench(NAME).steps, `${LABEL}-mixed.json`);
  fs.writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  const failed = result.checks.filter((c) => !c.ok);
  out(`${result.checks.length - failed.length}/${result.checks.length} checks passed; ${file}`);
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
