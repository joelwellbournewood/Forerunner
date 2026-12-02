// Reviewer walk part D: the redo's pull request opens, Stop now during its review, then Start.
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-2";
const R = require(path.join(WT, "scripts/bench/recorder.cjs"));
const NAME = "review-w8h-github-work-rest";
const BENCH = path.join("/tmp/frbench", NAME);
const enc = encodeURIComponent;
const resultFile = path.join(BENCH, "steps", "review-walk-d-result.json");
const result = { checks: [], notes: [] };
const out = (s) => console.log(`[review-walk-d] ${s}`);
const check = (name, ok, detail = "") => {
  result.checks.push({ name, ok: !!ok, detail: String(detail).slice(0, 3000) });
  out(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${String(detail).slice(0, 1200)}` : ""}`);
};
const OWN = "Write the contact page in contact.md";
const tasks = (projectId) => R.api(NAME, "GET", `/projects/${enc(projectId)}/tasks`);
const sessionsOf = (projectId) => R.api(NAME, "GET", `/sessions?projectId=${enc(projectId)}`);
async function personLines(sessionId) {
  return (await R.api(NAME, "GET", `/sessions/${enc(sessionId)}/events`))
    .filter((e) => e.audience === "person")
    .map((e) => e.text);
}
function changeMainContact() {
  const bare = path.join(BENCH, "githost", "team", "shared.git");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-walk-d-"));
  const g = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  g("clone", "-q", bare, "c");
  const c = path.join(dir, "c");
  const gc = (...args) => execFileSync("git", ["-C", c, ...args], { encoding: "utf8" }).trim();
  fs.writeFileSync(path.join(c, "contact.md"), "# Contact\n\nAn older line someone changed.\n");
  gc("add", "contact.md");
  gc("-c", "user.name=Ada", "-c", "user.email=ada@users.noreply.example", "commit", "-q", "-m", "Change contact.md");
  gc("push", "-q", "origin", "HEAD:main");
  fs.rmSync(dir, { recursive: true, force: true });
}
async function startFromUi(page, b, projectId, label) {
  const before = new Set((await sessionsOf(projectId)).map((s) => s.id));
  await page.goto(`${b.uiUrl}/projects/${enc(projectId)}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
  await page.getByTestId("start-session").first().click({ timeout: 20_000 });
  const dialog = page.getByTestId("start-session-dialog");
  await dialog.waitFor({ state: "visible", timeout: 20_000 });
  const dialogText = await dialog.innerText();
  await R.step(page, `${label}-start-dialog`);
  const confirm = dialog.getByTestId("confirm-start-session");
  if (await confirm.isDisabled()) return { started: false, dialogText };
  await confirm.click();
  let id = null;
  await R.until(
    async () => {
      const s = (await sessionsOf(projectId)).find((x) => !before.has(x.id));
      if (s) id = s.id;
      return !!s;
    },
    60_000,
    500,
    "the session to exist",
  );
  return { started: true, id, dialogText };
}
(async () => {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME);
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    const [project] = await R.api(NAME, "GET", "/projects");
    const projectId = project.id;
    changeMainContact();
    let own = (await tasks(projectId)).find((t) => t.title === OWN);
    // Try again (the failed redo), pressed in the drawer.
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    await page.locator(`[data-testid="task-row"][data-task-id="${own.id}"]`).getByTestId("task-title").click();
    await page.getByTestId("task-drawer").getByTestId("drawer-action-try_again").click();
    const dlg = page.getByTestId("action-dialog");
    await dlg.waitFor({ timeout: 20_000 });
    await dlg.getByTestId("confirm-action").click();
    await page.waitForTimeout(2000);
    const s1 = await startFromUi(page, b, projectId, "d01");
    await R.until(
      async () => (await tasks(projectId)).find((t) => t.id === own.id)?.status === "in_review",
      120_000,
      300,
      "the redo to be in review",
    );
    own = (await tasks(projectId)).find((t) => t.id === own.id);
    result.notes.push(`in review: branch=${own.branch} pr=${own.prUrl}`);
    await page.goto(`${b.uiUrl}/sessions/${enc(s1.id)}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(800);
    await page.getByTestId("stop-now").click();
    await page.getByTestId("stop-session").click();
    await R.until(
      async () => (await R.api(NAME, "GET", `/sessions/${enc(s1.id)}`)).status !== "running",
      120_000,
      1000,
      "the stopped session to end",
    );
    await page.waitForTimeout(3000);
    await R.step(page, "d02-stopped-session");
    result.notes.push(`stopped session: ${(await personLines(s1.id)).join(" | ")}`);
    own = (await tasks(projectId)).find((t) => t.id === own.id);
    result.notes.push(`after stop: ${own.status} ${own.display?.key} ${own.display?.label} branch=${own.branch} pr=${own.prUrl} reason=${own.reason}`);
    const s2 = await startFromUi(page, b, projectId, "d03");
    result.notes.push(`start dialog: ${s2.dialogText}`);
    let lines = [];
    if (s2.started) {
      await R.until(
        async () => {
          const s = await R.api(NAME, "GET", `/sessions/${enc(s2.id)}`);
          return s.status !== "running" && s.status !== "planned";
        },
        240_000,
        1000,
        "the next session to end",
      );
      lines = await personLines(s2.id);
      await page.goto(`${b.uiUrl}/sessions/${enc(s2.id)}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1500);
      await R.step(page, "d04-next-session");
    }
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const rowText = await page.locator(`[data-testid="task-row"][data-task-id="${own.id}"]`).innerText();
    await R.step(page, "d05-own-row");
    await page.locator(`[data-testid="task-row"][data-task-id="${own.id}"]`).getByTestId("task-title").click();
    await page.waitForTimeout(1000);
    const drawerText = await page.getByTestId("task-drawer").innerText();
    await R.step(page, "d06-own-drawer");
    await page.goto(`${b.uiUrl}/projects/${enc(projectId)}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2500);
    const ov = await R.step(page, "d07-overview");
    check(
      "D1 the redo the person stopped runs again at the next Start, never held by its own merged pull request",
      !lines.some((l) => /merged pull request/.test(l)) && !/merged pull request/.test(rowText),
      `dialog: ${s2.dialogText} || lines: ${lines.join(" | ")} || row: ${rowText} || drawer: ${drawerText.slice(0, 600)} || overview: ${ov.slice(0, 800)}`,
    );
  } catch (e) {
    check("walk", false, e.stack || String(e));
  } finally {
    fs.writeFileSync(resultFile, JSON.stringify(result, null, 2));
    for (const n of result.notes) out(`note: ${n.slice(0, 1500)}`);
    await browser.close();
  }
})();
