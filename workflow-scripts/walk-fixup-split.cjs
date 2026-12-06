// Fixup walk (skills-agents B1, SK-27): on the skills journey's plan project (release-notes and
// notes-style both on for the writer), three draft writer tasks planned with skills [], with
// ["notes-style"] and with none given (null); each split by task.split through POST
// /commands/execute (what the suggestion card's yes sends); every part's GET /tasks/:id skills and
// its drawer's Skills line. Run from the worktree: node <this> <bench> <label>
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_a429f7b6-874-3";
const R = require(path.join(WT, "scripts/bench/recorder.cjs"));
const NAME = process.argv[2];
const LABEL = process.argv[3] || "walk";
const enc = encodeURIComponent;
const result = { checks: [], parts: [], drawers: {} };
const check = (name, ok, detail = "") => {
  result.checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${String(detail).slice(0, 400)}` : ""}`);
};
const CASES = [
  { key: "none", skills: [], whole: "Write the March and April notes", parts: ["Write the March notes", "Write the April notes"] },
  { key: "narrow", skills: ["notes-style"], whole: "Write the May and June notes", parts: ["Write the May notes", "Write the June notes"] },
  { key: "unset", skills: null, whole: "Write the July and August notes", parts: ["Write the July notes", "Write the August notes"] },
];

(async () => {
  const b = R.bench(NAME);
  const journey = JSON.parse(fs.readFileSync(path.join(path.join(process.env.FRBENCH_ROOT || "/tmp/frbench", NAME, "steps"), `${LABEL}-skills.json`), "utf8"));
  const projectId = journey.planProject;
  if (!projectId) throw new Error("the skills journey's result has no planProject");
  result.projectId = projectId;
  const plan = await R.api(NAME, "POST", `/projects/${enc(projectId)}/plan`, {
    tasks: CASES.map((c) => ({
      key: c.key,
      title: c.whole,
      outcome: `notes for ${c.parts.map((p) => p.split(" ")[2]).join(" and ")} say what changed`,
      acceptanceCriteria: c.parts.map((p) => `${p} lists that month's changes`),
      specialist: "writer-marketing",
      status: "draft",
      ...(c.skills === null ? {} : { skills: c.skills }),
    })),
    reason: "fixup walk: writer tasks the project manager gave none, one skill, or no list",
  });
  for (const c of CASES) {
    const t = plan.tasks.find((x) => x.title === c.whole);
    const stored = (await R.api(NAME, "GET", `/tasks/${enc(t.id)}`)).skills ?? null;
    check(`${c.whole}: planned as ${JSON.stringify(c.skills)}`, JSON.stringify(stored) === JSON.stringify(c.skills), JSON.stringify(stored));
    const r = await R.api(NAME, "POST", "/commands/execute", {
      commands: [
        {
          name: "task.split",
          params: {
            task: t.id,
            parts: c.parts.map((p) => ({ title: p, acceptance_criteria: [`${p} lists that month's changes`] })),
            order: "side_by_side",
          },
        },
      ],
      source: "ui",
      projectId,
      confirm: "tap",
    });
    result[`split-${c.key}`] = { status: r.status, sentence: r.sentence };
  }
  const tasks = await R.api(NAME, "GET", `/projects/${enc(projectId)}/tasks`);
  const list = (tasks.tasks ?? tasks).filter((x) => CASES.some((c) => c.parts.includes(x.title)));
  for (const x of list) {
    const c = CASES.find((k) => k.parts.includes(x.title));
    const skills = (await R.api(NAME, "GET", `/tasks/${enc(x.id)}`)).skills ?? null;
    result.parts.push({ title: x.title, specialist: x.specialist, status: x.status, skills });
    check(`${x.title} keeps ${JSON.stringify(c.skills)}`, JSON.stringify(skills) === JSON.stringify(c.skills), JSON.stringify(skills));
  }
  check("six parts", list.length === 6, list.map((x) => x.title).join("; "));
  const { browser, page } = await R.openApp(NAME, { freshProfile: true });
  await R.skipSetup(page).catch(() => undefined);
  try {
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`);
    await page.waitForTimeout(2500);
    for (const x of list) {
      const row = page.getByTestId("task-row").filter({ hasText: x.title }).first();
      if (!(await row.count())) {
        result.drawers[x.title] = "(no row)";
        continue;
      }
      await row.getByTestId("task-title").click();
      const body = page.getByTestId("task-drawer-body").first();
      await body.waitFor({ timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(1200);
      result.drawers[x.title] = await body.getByTestId("drawer-skills").first().innerText({ timeout: 2000 }).catch(() => null);
      await R.step(page, `fixup split part ${x.title.slice(0, 24)}`);
      await page.keyboard.press("Escape").catch(() => undefined);
      await page.waitForTimeout(600);
    }
    for (const p of CASES[0].parts)
      check(`${p}: no Skills line (planned none)`, result.drawers[p] === null, String(result.drawers[p]));
    for (const p of CASES[1].parts)
      check(`${p}: Skills: notes-style`, result.drawers[p] === "Skills: notes-style", String(result.drawers[p]));
  } finally {
    console.log(JSON.stringify(result, null, 1));
    fs.writeFileSync(path.join(path.join(process.env.FRBENCH_ROOT || "/tmp/frbench", NAME, "steps"), `${LABEL}-split.json`), JSON.stringify(result, null, 2));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
