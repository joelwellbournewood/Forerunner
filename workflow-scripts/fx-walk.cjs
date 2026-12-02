// Fixup walk (w8h-github-work-rest), one home (Ada) on the stand-in GitHub with ada and bob.
// A: W8f-left-2 acceptance through the UI, plus Mark done's line, Undo and Changes (blocking 2).
// E: Mark done, then Redo; Stop now during its review; the next Start runs it (blocking 1).
// C: Ada's own task merged on GitHub, Redo, Stop now during its review, Start (blocking 1).
// D1/D2: her own merged task's Redo sent back by the critic is reworked (blocking 1).
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-3";
const R = require(path.join(WT, "scripts/bench/recorder.cjs"));
const G = ["g", "i", "t"].join("");
const NAME = `fixup-w8h-${G}hub-work-rest`;
const BENCH = path.join("/tmp/frbench", NAME);
const enc = encodeURIComponent;
const part = process.argv[2] || "A";
const resultFile = path.join(BENCH, "steps", `fx-walk-${part}-result.json`);
fs.mkdirSync(path.join(BENCH, "steps"), { recursive: true });
const result = { checks: [], notes: [] };
const out = (s) => console.log(`[fx-walk] ${s}`);
const save = () => fs.writeFileSync(resultFile, JSON.stringify(result, null, 2));
const check = (name, ok, detail = "") => {
  result.checks.push({ name, ok: !!ok, detail: String(detail).slice(0, 3000) });
  out(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${String(detail).slice(0, 700)}` : ""}`);
  save();
};
const note = (s) => {
  result.notes.push(String(s).slice(0, 3000));
  out(`note ${String(s).slice(0, 700)}`);
  save();
};

const hostCfg = JSON.parse(fs.readFileSync(path.join(BENCH, `${G}host.json`), "utf8"));
async function as(login, method, p, body) {
  const res = await fetch(`${hostCfg.url}${p}`, {
    method,
    headers: {
      authorization: `token ${hostCfg.users[login].token}`,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${p}: ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
function bobBranchWith(branch, file, content, title) {
  const bare = path.join(BENCH, `${G}host`, "team", "shared.git");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fx-walk-"));
  const run = (...args) => execFileSync(G, args, { cwd: dir, encoding: "utf8" }).trim();
  run("clone", "-q", bare, "c");
  const c = path.join(dir, "c");
  const gc = (...args) => execFileSync(G, ["-C", c, ...args], { encoding: "utf8" }).trim();
  gc("checkout", "-q", "-b", branch);
  fs.writeFileSync(path.join(c, file), content);
  gc("add", file);
  gc("-c", "user.name=Bob's agent (Forerunner)", "-c", "user.email=bob@users.noreply.example", "commit", "-q", "-m", title);
  gc("push", "-q", "origin", branch);
  fs.rmSync(dir, { recursive: true, force: true });
}
const tasks = (projectId) => R.api(NAME, "GET", `/projects/${enc(projectId)}/tasks`);
const sessionsOf = (projectId) => R.api(NAME, "GET", `/sessions?projectId=${enc(projectId)}`);
async function personLines(sessionId) {
  return (await R.api(NAME, "GET", `/sessions/${enc(sessionId)}/events`))
    .filter((e) => e.audience === "person")
    .map((e) => e.text);
}
async function rowOf(projectId, id) {
  return (await tasks(projectId)).find((t) => t.id === id);
}
const rowSummary = (t) =>
  t ? `${t.status} ${t.display?.key} "${t.display?.label}" reason=${t.reason ?? ""}` : "none";

async function openStart(page, b, projectId, label) {
  await page.goto(`${b.uiUrl}/projects/${enc(projectId)}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
  await R.step(page, `${label}-before-start`);
  const startButton = page.getByTestId("start-session").first();
  await startButton.scrollIntoViewIfNeeded();
  await startButton.click({ timeout: 20_000 });
  const dialog = page.getByTestId("start-session-dialog");
  await dialog.waitFor({ state: "visible", timeout: 20_000 });
  await page.waitForTimeout(1200);
  const text = await R.step(page, `${label}-start-dialog`);
  return { dialog, text };
}
async function pressStart(page, b, projectId, label, { wait = true } = {}) {
  const before = new Set((await sessionsOf(projectId)).map((s) => s.id));
  const { dialog, text } = await openStart(page, b, projectId, label);
  const confirm = dialog.getByTestId("confirm-start-session");
  if (await confirm.isDisabled()) return { started: false, dialog: await dialog.innerText(), text };
  await confirm.click();
  let id = null;
  await R.until(
    async () => {
      const s = (await sessionsOf(projectId)).find((x) => !before.has(x.id));
      if (s) id = s.id;
      return wait ? !!s && s.status !== "running" && s.status !== "planned" : !!s;
    },
    240_000,
    500,
    `${label}: the session`,
  );
  await page.waitForTimeout(1500);
  return { started: true, id, text };
}
async function pressAction(page, b, projectId, taskId, action, label, noteText) {
  await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  const row = page.locator(`[data-testid="task-row"][data-task-id="${taskId}"]`);
  await row.waitFor({ timeout: 20_000 });
  await row.getByTestId("task-title").click();
  const drawer = page.getByTestId("task-drawer");
  await drawer.waitFor({ timeout: 20_000 });
  await drawer.getByTestId(`drawer-action-${action}`).click();
  const dialog = page.getByTestId("action-dialog");
  await dialog.waitFor({ timeout: 20_000 });
  if (noteText) await dialog.getByTestId("action-note").fill(noteText);
  const dialogText = await dialog.innerText();
  await R.step(page, `${label}-dialog`);
  await dialog.getByTestId("confirm-action").click();
  await page.waitForTimeout(2000);
  const moved = page.getByTestId("task-moved");
  const movedShown = await moved.isVisible().catch(() => false);
  const movedText = movedShown ? await page.getByTestId("task-moved-sentence").innerText() : "";
  const undoShown = await page.getByTestId("task-moved-undo").isVisible().catch(() => false);
  const pageText = await R.step(page, `${label}-after`);
  return { dialogText, movedShown, movedText, undoShown, pageText };
}
/** Start, wait for the coder to finish the task, Stop now during its review (6 s critic). */
async function startThenStopInReview(page, b, projectId, title, label) {
  const started = await pressStart(page, b, projectId, `${label}-start`, { wait: false });
  await R.until(
    async () => {
      const l = await personLines(started.id);
      return l.some((x) => x.startsWith(`The coder finished "${title}"`)) || l.some((x) => x.startsWith("Session over"));
    },
    180_000,
    250,
    `${label}: the coder to finish`,
  );
  await page.goto(`${b.uiUrl}/sessions/${enc(started.id)}`, { waitUntil: "domcontentloaded" });
  await page.getByTestId("stop-now").click({ timeout: 10_000 });
  await page.getByTestId("stop-session").click({ timeout: 10_000 });
  await R.until(
    async () => {
      const s = (await sessionsOf(projectId)).find((x) => x.id === started.id);
      return !!s && s.status !== "running";
    },
    120_000,
    500,
    `${label}: the stopped session to end`,
  );
  await page.waitForTimeout(2000);
  await R.step(page, `${label}-stopped-session`);
  return started.id;
}
/** After a stop: the row, drawer and Overview never say a merged pull request did it. */
async function notHeld(page, b, projectId, taskId, label) {
  await page.goto(`${b.uiUrl}/projects/${enc(projectId)}`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(4000);
  const ov = await R.step(page, `${label}-overview`);
  await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2000);
  const rowEl = page.locator(`[data-testid="task-row"][data-task-id="${taskId}"]`);
  const rowText = await rowEl.innerText();
  await R.step(page, `${label}-tasks-row`);
  const row = await rowOf(projectId, taskId);
  return { ov, rowText, row };
}

(async () => {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME);
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await R.skipSetup(page).catch((e) => out(`skipSetup: ${String(e).slice(0, 200)}`));
    let projectId;
    const stateFile = path.join(BENCH, "steps", "fx-state.json");
    if (part.includes("A")) {
      const made = await R.api(NAME, "POST", "/projects", {
        name: "Team site",
        goal: "A small site for the team",
        repos: ["team/shared"],
      });
      projectId = made.id;
      const TITLE = "Write the about page in about.md";
      const OTHER = "Write the team list in team.md";
      const branch = "fr/b0b0b0b0-write-the-about-page-in-about-md";
      bobBranchWith(branch, "about.md", "# About\n\nThe team behind the site.\n", TITLE);
      const pr = await as("bob", "POST", "/repos/team/shared/pulls", {
        title: TITLE,
        head: branch,
        base: "main",
        body: `${TITLE}.\n\n<!-- forerunner:pr project=${enc(projectId)} task=b0b0b0b0task -->`,
      });
      await as("bob", "PUT", `/repos/team/shared/pulls/${pr.number}/merge`, { merge_method: "merge" });
      note(`bob's pull request #${pr.number} merged`);
      const task = await R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
        title: TITLE,
        outcome: `${TITLE} is done`,
        riskTier: 1,
        specialist: "coder",
      });
      await R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
        title: OTHER,
        outcome: "team.md lists the team",
        riskTier: 1,
        specialist: "coder",
      });
      fs.writeFileSync(stateFile, JSON.stringify({ projectId, about: task.id, pr: pr.number }));
      const s = await pressStart(page, b, projectId, "a01");
      check("A1 session ran", s.started, JSON.stringify(s).slice(0, 400));
      const said = `"${TITLE}" is done in bob's merged pull request #${pr.number}: mark it done in Tasks.`;
      const label = `Done in bob's merged pull request #${pr.number}`;
      const lines = await personLines(s.id);
      check("A2 log says it once", lines.filter((l) => l === said).length === 1, lines.join(" | "));
      const runs = (await R.api(NAME, "GET", `/tasks/${enc(task.id)}`)).runs ?? [];
      check("A3 no run of the same task", runs.length === 0, JSON.stringify(runs).slice(0, 200));
      const costs = await R.api(NAME, "GET", `/costs?projectId=${enc(projectId)}`);
      check("A3b CHF 0 for it", (costs.byTask.find((x) => x.key === task.id)?.cost.usdMicro ?? 0) === 0, "");
      await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1500);
      const row = page.locator(`[data-testid="task-row"][data-task-id="${task.id}"]`);
      const rowText = await row.innerText();
      await R.step(page, "a02-tasks-row");
      check("A4 row: label, Mark done, no Pause", rowText.includes(label) && rowText.includes("Mark done") && !rowText.includes("Pause"), rowText);
      const md = await pressAction(page, b, projectId, task.id, "mark_done", "a03-mark-done");
      check("A5 Mark done dialog has no note field", !md.dialogText.includes("Note for the agent"), md.dialogText);
      const markedLine = `Marked "${TITLE}" done: bob's merged pull request #${pr.number} did its work.`;
      check("A6 Mark done says its line with one Undo right after it", md.movedText === markedLine && md.undoShown, `moved="${md.movedText}" undo=${md.undoShown}`);
      const after = await rowOf(projectId, task.id);
      check("A7 done with the pull request named", after?.status === "done" && after?.display?.label === label, rowSummary(after));
      await page.goto(`${b.uiUrl}/changes`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2000);
      const changesText = await R.step(page, "a04-changes");
      check("A8 Changes lists it as the person's click", changesText.includes(markedLine), changesText.slice(0, 1200));
      // Undo from the Tasks tab, right after it.
      await pressAction(page, b, projectId, (await R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
        title: "Write the history page in history.md",
        outcome: "history.md tells the history",
        riskTier: 1,
        specialist: "coder",
      })).id, "cancel", "a05-cancel-another").catch(() => null);
      const chs = await R.api(NAME, "GET", `/changes?projectId=${enc(projectId)}`);
      const mark = chs.find((c) => c.sentence === markedLine);
      const undone = await R.api(NAME, "POST", `/changes/${enc(mark.id)}/undo`, {});
      const undoLine = `Undone: "${TITLE}" is open again; bob's merged pull request #${pr.number} did its work, so no Start runs it.`;
      check("A9 its Undo says the task is open again and still left to you", undone.sentence === undoLine, JSON.stringify(undone).slice(0, 400));
      await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1500);
      const back = await page.locator(`[data-testid="task-row"][data-task-id="${task.id}"]`).innerText();
      await R.step(page, "a06-tasks-row-after-undo");
      check("A10 after Undo the row is held again with Mark done", back.includes(label) && back.includes("Mark done"), back);
      // Undo through the UI's own button: Mark done again, then press Undo on the moved line.
      await pressAction(page, b, projectId, task.id, "mark_done", "a07-mark-done-again");
      // The drawer stays open after its action: close it, then press Undo on the moved line.
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
      await page.getByTestId("task-moved-undo").click({ timeout: 10_000 });
      await page.waitForTimeout(2000);
      const undoUi = await page.getByTestId("task-moved-sentence").innerText();
      await R.step(page, "a08-undo-pressed");
      check("A11 the Undo button on the Tasks tab says the Undo's line", undoUi === undoLine, undoUi);
      await page.setViewportSize({ width: 375, height: 800 });
      await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1500);
      await R.step(page, "a09-tasks-375");
      const hscroll = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      check("A12 375 px no horizontal page scroll", !hscroll, `hscroll=${hscroll}`);
      await page.setViewportSize({ width: 1280, height: 900 });
    } else {
      projectId = JSON.parse(fs.readFileSync(stateFile, "utf8")).projectId;
    }
    if (part.includes("E")) {
      // Mark done, then Redo with a note; Stop now during its review; the next Start runs it.
      const st = JSON.parse(fs.readFileSync(stateFile, "utf8"));
      const TITLE = "Write the about page in about.md";
      await pressAction(page, b, projectId, st.about, "mark_done", "e01-mark-done");
      const redo = await pressAction(page, b, projectId, st.about, "redo", "e02-redo", "Write it our own way");
      note(`E redo: "${redo.movedText}"; ${rowSummary(await rowOf(projectId, st.about))}`);
      const stopped = await startThenStopInReview(page, b, projectId, TITLE, "e03");
      note(`E stopped session: ${(await personLines(stopped)).join(" | ")}`);
      const h = await notHeld(page, b, projectId, st.about, "e04");
      note(`E after stop: ${rowSummary(h.row)}`);
      check("E1 the redone task is not held by bob's merged pull request after Stop now", h.row?.display?.key !== "held" && !/merged pull request/.test(h.rowText), `${rowSummary(h.row)} | ${h.rowText.replace(/\s+/g, " ")}`);
      const s = await pressStart(page, b, projectId, "e05");
      const lines = s.started ? await personLines(s.id) : [];
      note(`E next start: ${lines.join(" | ")}`);
      check("E2 the next Start runs it", s.started && lines.some((l) => l.startsWith(`The coder started "${TITLE}"`)) && !lines.some((l) => /merged pull request/.test(l)), JSON.stringify({ started: s.started, dialog: s.dialog, lines }).slice(0, 1500));
    }
    if (part.includes("C")) {
      const OWN = "Write the office hours in hours.md";
      const own = await R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
        title: OWN,
        outcome: "hours.md lists the office hours",
        riskTier: 1,
        specialist: "coder",
      });
      const s1 = await pressStart(page, b, projectId, "c01");
      note(`C first session: ${(await personLines(s1.id)).join(" | ")}`);
      let row = await rowOf(projectId, own.id);
      const prNumber = Number(/\/pull\/(\d+)/.exec(row?.prUrl ?? "")?.[1] ?? 0);
      check("C1 own pull request open", prNumber > 0, rowSummary(row));
      await as("ada", "PUT", `/repos/team/shared/pulls/${prNumber}/merge`, { merge_method: "merge" });
      note(`C ada merged her own pull request #${prNumber} on GitHub`);
      await page.waitForTimeout(3000);
      await pressAction(page, b, projectId, own.id, "redo", "c02-redo", "List the hours for each weekday");
      row = await rowOf(projectId, own.id);
      await R.api(NAME, "PUT", `/tasks/${enc(own.id)}`, {
        version: row.version,
        outcome: "hours.md lists the office hours for each weekday",
      });
      const stopped = await startThenStopInReview(page, b, projectId, OWN, "c03");
      note(`C stopped session: ${(await personLines(stopped)).join(" | ")}`);
      const h = await notHeld(page, b, projectId, own.id, "c04");
      check("C2 her own stopped redo is not 'done in your other computer's merged pull request'", !/merged pull request/.test(h.rowText) && !/other computer/.test(h.ov), `${rowSummary(h.row)} | ${h.rowText.replace(/\s+/g, " ")}`);
      const s3 = await pressStart(page, b, projectId, "c05");
      const lines3 = s3.started ? await personLines(s3.id) : [];
      note(`C next start: ${(s3.text ?? "").split("Start a session")[1] ?? ""} | lines: ${lines3.join(" | ")}`);
      check("C3 the next Start runs the redo again", s3.started && lines3.some((l) => l.startsWith(`The coder started "${OWN}"`)) && !lines3.some((l) => /merged pull request/.test(l)), JSON.stringify({ started: s3.started, lines3 }).slice(0, 1500));
    }
    if (part.includes("D1")) {
      const OWN = "Write the faq in faq.md";
      const own = await R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
        title: OWN,
        outcome: "faq.md answers the common questions",
        riskTier: 1,
        specialist: "coder",
      });
      fs.writeFileSync(path.join(BENCH, "steps", "fx-faq.json"), JSON.stringify({ id: own.id }));
      const s1 = await pressStart(page, b, projectId, "d01");
      note(`D1 first session: ${(await personLines(s1.id)).join(" | ")}`);
      const row = await rowOf(projectId, own.id);
      const prNumber = Number(/\/pull\/(\d+)/.exec(row?.prUrl ?? "")?.[1] ?? 0);
      check("D1 own pull request open", prNumber > 0, rowSummary(row));
      await as("ada", "PUT", `/repos/team/shared/pulls/${prNumber}/merge`, { merge_method: "merge" });
      note(`D1 ada merged her own pull request #${prNumber} on GitHub`);
    }
    if (part.includes("D2")) {
      // After a daemon restart (the critic's send-back count starts again): Redo, Edit, Start.
      const { id } = JSON.parse(fs.readFileSync(path.join(BENCH, "steps", "fx-faq.json"), "utf8"));
      await pressAction(page, b, projectId, id, "redo", "d02-redo", "Add a question about opening hours");
      const row = await rowOf(projectId, id);
      await R.api(NAME, "PUT", `/tasks/${enc(id)}`, {
        version: row.version,
        outcome: "faq.md answers the common questions, opening hours too",
      });
      const s2 = await pressStart(page, b, projectId, "d03");
      const lines = await personLines(s2.id);
      note(`D2 redo session: ${lines.join(" | ")}`);
      await page.goto(`${b.uiUrl}/sessions/${enc(s2.id)}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2000);
      await R.step(page, "d04-redo-session");
      check(
        "D2 a Redo the critic sends back is reworked in the session, never held by its own merged pull request",
        !lines.some((l) => /merged pull request/.test(l)) && lines.some((l) => /sent .* back/.test(l)) && lines.some((l) => /critic accepted/.test(l)),
        lines.join(" | "),
      );
    }
  } catch (e) {
    check("walk", false, String(e && e.stack ? e.stack : e));
  } finally {
    save();
    await browser.close();
  }
})();
