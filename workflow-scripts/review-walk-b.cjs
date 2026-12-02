// Reviewer walk part B2: the failed redo, Try again, Start.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-2";
const R = require(path.join(WT, "scripts/bench/recorder.cjs"));
const NAME = "review-w8h-github-work-rest";
const BENCH = path.join("/tmp/frbench", NAME);
const enc = encodeURIComponent;
const resultFile = path.join(BENCH, "steps", "review-walk-b-result.json");
const result = { checks: [], notes: [] };
const out = (s) => console.log(`[review-walk-b] ${s}`);
const check = (name, ok, detail = "") => {
  result.checks.push({ name, ok: !!ok, detail: String(detail).slice(0, 3000) });
  out(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${String(detail).slice(0, 900)}` : ""}`);
};
const OWN = "Write the contact page in contact.md";
const tasks = (projectId) => R.api(NAME, "GET", `/projects/${enc(projectId)}/tasks`);
const sessionsOf = (projectId) => R.api(NAME, "GET", `/sessions?projectId=${enc(projectId)}`);
async function personLines(sessionId) {
  return (await R.api(NAME, "GET", `/sessions/${enc(sessionId)}/events`))
    .filter((e) => e.audience === "person")
    .map((e) => e.text);
}
(async () => {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME);
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    const [project] = await R.api(NAME, "GET", "/projects");
    const projectId = project.id;
    const own = (await tasks(projectId)).find((t) => t.title === OWN);
    result.notes.push(`own before: ${own.status} ${own.display?.label} branch=${own.branch} pr=${own.prUrl}`);
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const loc = page.locator(`[data-testid="task-row"][data-task-id="${own.id}"]`);
    await loc.getByTestId("task-title").click();
    const d = page.getByTestId("task-drawer");
    await d.getByTestId("drawer-action-try_again").click();
    const dlg = page.getByTestId("action-dialog");
    await dlg.waitFor({ timeout: 20_000 });
    await R.step(page, "c01-try-again-dialog");
    await dlg.getByTestId("confirm-action").click();
    await page.waitForTimeout(2500);
    let row = (await tasks(projectId)).find((t) => t.id === own.id);
    result.notes.push(`after Try again: ${row.status} ${row.display?.key} ${row.display?.label} reason=${row.reason}`);
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const rowText = await page.locator(`[data-testid="task-row"][data-task-id="${own.id}"]`).innerText();
    await R.step(page, "c02-row-after-try-again");
    check("C1 after Try again the row is Ready, not held by its own merged pull request", !/merged pull request/.test(rowText), rowText);
    // Start.
    const before = new Set((await sessionsOf(projectId)).map((s) => s.id));
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    const ov = await R.step(page, "c03-overview-before-start");
    result.notes.push(`overview: ${ov.slice(0, 1200)}`);
    await page.getByTestId("start-session").first().click({ timeout: 20_000 });
    const dialog = page.getByTestId("start-session-dialog");
    await dialog.waitFor({ state: "visible", timeout: 20_000 });
    const dialogText = await dialog.innerText();
    await R.step(page, "c04-start-dialog");
    result.notes.push(`start dialog: ${dialogText}`);
    const confirm = dialog.getByTestId("confirm-start-session");
    if (await confirm.isDisabled()) {
      check("C2 Start is offered for the person's Try again", false, dialogText);
    } else {
      await confirm.click();
      let id = null;
      await R.until(
        async () => {
          const s = (await sessionsOf(projectId)).find((x) => !before.has(x.id));
          if (s) id = s.id;
          return !!s && s.status !== "running" && s.status !== "planned";
        },
        240_000,
        1000,
        "the session",
      );
      const lines = await personLines(id);
      await page.goto(`${b.uiUrl}/sessions/${enc(id)}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1500);
      await R.step(page, "c05-session");
      check("C2 the session runs the task again (not held)", !lines.some((l) => /merged pull request/.test(l)), lines.join(" | "));
    }
    row = (await tasks(projectId)).find((t) => t.id === own.id);
    result.notes.push(`end: ${row.status} ${row.display?.label}`);
  } catch (e) {
    check("walk", false, e.stack || String(e));
  } finally {
    fs.writeFileSync(resultFile, JSON.stringify(result, null, 2));
    for (const n of result.notes) out(`note: ${n.slice(0, 1500)}`);
    await browser.close();
  }
})();
