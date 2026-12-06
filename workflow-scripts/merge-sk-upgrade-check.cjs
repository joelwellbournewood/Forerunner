// After the merged daemon opened the store the base code wrote (merge-sk-old): old tasks read back,
// their skills (stored NULL) are every skill on for their specialist, the drawer says so, the old
// sessions are still there, and Add to it plans with the new "Skills:" line on the card.
//   node merge-sk-upgrade-check.cjs <bench> <old-fill.json>
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const R = require("/home/user/Forerunner/scripts/bench/recorder.cjs");

const NAME = process.argv[2];
const before = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));
const enc = encodeURIComponent;
const result = { checks: [] };
const check = (name, ok, detail = "") => {
  result.checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};

async function main() {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME);
  try {
    await R.skipSetup(page).catch(() => undefined);
    const pid = before.project;
    const rows = await R.api(NAME, "GET", `/projects/${enc(pid)}/tasks`);
    const list = rows.tasks ?? rows;
    result.tasks = [];
    for (const t of before.tasks) {
      const now = list.find((x) => x.id === t.id);
      const d = await R.api(NAME, "GET", `/tasks/${enc(t.id)}`);
      result.tasks.push({
        title: t.title,
        statusBefore: t.status,
        statusNow: now?.status ?? null,
        skills: d.skills ?? null,
      });
    }
    check(
      "every task the base code wrote reads back with the same status",
      result.tasks.every((t) => t.statusNow === t.statusBefore),
      JSON.stringify(result.tasks.map((t) => [t.title, t.statusBefore, t.statusNow])),
    );
    const skillsRow = await R.api(NAME, "GET", "/skills");
    result.skillsRows = (skillsRow.skills ?? []).map((s) => ({ key: s.key, usedIn: s.usedIn }));
    check(
      "the old tasks (stored NULL) get every skill on for their specialist: release-notes",
      result.tasks.every((t) => JSON.stringify(t.skills) === JSON.stringify(["release-notes"])),
      JSON.stringify(result.tasks.map((t) => [t.title, t.skills])),
    );
    const sessions = await R.api(NAME, "GET", `/sessions?projectId=${enc(pid)}`);
    const sl = Array.isArray(sessions) ? sessions : (sessions.sessions ?? []);
    check(
      "the base code's sessions are still listed with their status",
      before.sessions.every((s) => sl.find((x) => x.id === s.id)?.status === s.status),
      JSON.stringify(sl.map((s) => [s.id.slice(-6), s.status])),
    );
    // The drawer of the task the person wrote before the upgrade.
    await page.goto(`${b.uiUrl}/projects/${enc(pid)}/tasks`);
    await page.waitForTimeout(2500);
    const own = before.tasks.find((t) => t.id === before.ownTask);
    const row = page.getByTestId("task-row").filter({ hasText: own.title }).first();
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
    check(
      "an old task's drawer says Skills: release-notes",
      result.drawerLine === "Skills: release-notes",
      result.drawerLine,
    );
    await R.step(page, "upgraded old task drawer");
    await page.keyboard.press("Escape").catch(() => undefined);
    // Add to it on the upgraded store: the plan names each task's skills.
    await R.api(NAME, "POST", `/projects/${enc(pid)}/intake`, {
      brief: "Add a page that lists the club's events from events.json, with a test for it.",
    });
    const state = await R.until(
      async () => {
        const s = await R.api(NAME, "GET", `/projects/${enc(pid)}/intake`);
        return s.state === "pending" || s.state === "failed" || s.state === "nothing_new" ? s : null;
      },
      600_000,
      2000,
      "the new plan",
    );
    result.intake = state.state;
    const inbox = await R.api(NAME, "GET", "/inbox");
    const card = (inbox.requests ?? []).find(
      (r) => r.projectId === pid && r.status === "open" && r.planTasks,
    );
    result.card = (card?.planTasks ?? []).map((t) => ({
      title: t.title,
      skills: t.skills ?? null,
      skillsNote: t.skillsNote ?? null,
    }));
    check(
      "a plan made on the upgraded store names each task's skills, within what is on",
      result.card.length > 0 &&
        result.card.every((t) => (t.skills ?? []).every((s) => s === "release-notes")) &&
        result.card.some((t) => JSON.stringify(t.skills) === JSON.stringify(["release-notes"])),
      JSON.stringify(result.card),
    );
    await page.goto(`${b.uiUrl}/inbox`);
    await page.waitForTimeout(2500);
    const lines = await page
      .getByTestId("intake-task-skills")
      .allInnerTexts()
      .catch(() => []);
    result.cardLines = lines;
    check(
      "the plan card shows Skills: release-notes lines",
      lines.length > 0 && lines.every((l) => l === "Skills: release-notes"),
      JSON.stringify(lines),
    );
    await R.step(page, "upgraded plan card");
  } finally {
    await browser.close();
  }
  const file = path.join(R.bench(NAME).steps, "upgrade-check.json");
  fs.writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  const failed = result.checks.filter((c) => !c.ok);
  console.log(`${result.checks.length - failed.length}/${result.checks.length} checks passed; ${file}`);
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
