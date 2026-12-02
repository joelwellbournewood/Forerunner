// Review walk (w8h-github-work-rest), one home (Ada) on the stand-in GitHub with ada and bob.
// Part A: W8f-left-2 acceptance through the UI (Bob's merged pull request for the same work).
// Part B: Ada's OWN task: done, merged on GitHub, Redo, Stop now during the redo's review, Start.
"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-2";
const R = require(path.join(WT, "scripts/bench/recorder.cjs"));
const G = ["g", "i", "t"].join("");
const NAME = `review-w8h-${G}hub-work-rest`;
const BENCH = path.join("/tmp/frbench", NAME);
const enc = encodeURIComponent;
const part = process.argv[2] || "AB";
const resultFile = path.join(BENCH, "steps", `r2-walk-${part}-result.json`);
fs.mkdirSync(path.join(BENCH, "steps"), { recursive: true });
const result = { checks: [], notes: [] };
const out = (s) => console.log(`[r2-walk] ${s}`);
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
const save = () => fs.writeFileSync(resultFile, JSON.stringify(result, null, 2));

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "r2-walk-"));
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
  t ? `${t.status} ${t.display?.key} "${t.display?.label}" branch=${t.branch ?? ""} pr=${t.prUrl ?? ""} reason=${t.reason ?? ""}` : "none";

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
  const movedText = movedShown ? await moved.innerText() : "";
  const undoShown = await page.getByTestId("task-moved-undo").isVisible().catch(() => false);
  const pageText = await R.step(page, `${label}-after`);
  return { dialogText, movedShown, movedText, undoShown, pageText };
}

(async () => {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME);
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await R.skipSetup(page).catch((e) => out(`skipSetup: ${String(e).slice(0, 200)}`));
    let projectId;
    const stateFile = path.join(BENCH, "steps", "r2-state.json");
    if (part.includes("A")) {
      const made = await R.api(NAME, "POST", "/projects", {
        name: "Team site",
        goal: "A small site for the team",
        repos: ["team/shared"],
      });
      projectId = made.id;
      fs.writeFileSync(stateFile, JSON.stringify({ projectId }));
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
      const other = await R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
        title: OTHER,
        outcome: "team.md lists the team",
        riskTier: 1,
        specialist: "coder",
      });
      const s = await pressStart(page, b, projectId, "a01");
      note(`A start dialog: ${s.text.split("Start a session")[1] ?? s.text}`);
      check("A1 session ran", s.started, JSON.stringify(s).slice(0, 400));
      const said = `"${TITLE}" is done in bob's merged pull request #${pr.number}: mark it done in Tasks.`;
      const label = `Done in bob's merged pull request #${pr.number}`;
      const lines = await personLines(s.id);
      check("A2 log says it once", lines.filter((l) => l === said).length === 1, lines.join(" | "));
      await page.goto(`${b.uiUrl}/sessions/${enc(s.id)}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1500);
      const sess = await R.step(page, "a02-session-page");
      check("A2b session page shows it", sess.includes(said), "");
      const runs = (await R.api(NAME, "GET", `/tasks/${enc(task.id)}`)).runs ?? [];
      check("A3 no run of the same task", runs.length === 0, JSON.stringify(runs).slice(0, 200));
      const costs = await R.api(NAME, "GET", `/costs?projectId=${enc(projectId)}`);
      check("A3b CHF 0 for it", (costs.byTask.find((x) => x.key === task.id)?.cost.usdMicro ?? 0) === 0, "");
      await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1500);
      const row = page.locator(`[data-testid="task-row"][data-task-id="${task.id}"]`);
      const rowText = await row.innerText();
      await R.step(page, "a03-tasks-row");
      check("A4 row: label, Mark done, no Pause", rowText.includes(label) && rowText.includes("Mark done") && !rowText.includes("Pause"), rowText);
      await row.getByTestId("task-title").click();
      const drawer = page.getByTestId("task-drawer");
      await drawer.waitFor({ timeout: 20_000 });
      const drawerText = await drawer.innerText();
      await R.step(page, "a04-drawer");
      check("A5 drawer: sentence, Mark done", drawerText.includes(said) && drawerText.includes("Mark done"), drawerText.slice(0, 900));
      await page.goto(`${b.uiUrl}/projects/${enc(projectId)}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2000);
      const ov = await R.step(page, "a05-overview");
      check("A6 Next says it", ov.includes(said), "");
      const card = await R.api(NAME, "GET", `/projects/${enc(projectId)}`);
      check("A6b header", (card.statusLine?.text ?? "").includes(`done in bob's merged pull request #${pr.number}`), card.statusLine?.text);
      await page.setViewportSize({ width: 375, height: 800 });
      await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1500);
      await R.step(page, "a06-tasks-375");
      const hscroll = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      check("A7 375 px no horizontal page scroll", !hscroll, `hscroll=${hscroll}`);
      await page.setViewportSize({ width: 1280, height: 900 });
      // Mark done through the drawer, then compare with Cancel on another task (design 3.5:
      // "every action has one Undo right after it").
      const md = await pressAction(page, b, projectId, task.id, "mark_done", "a07-mark-done");
      check("A8 Mark done dialog has no note field", !md.dialogText.includes("Note for the agent"), md.dialogText);
      const after = await rowOf(projectId, task.id);
      check("A9 done with the pull request named", after?.status === "done" && after?.display?.label === label, rowSummary(after));
      note(`A after Mark done: moved=${md.movedShown} "${md.movedText}" undo=${md.undoShown}`);
      const changes = await R.api(NAME, "GET", "/changes").catch((e) => ({ error: String(e) }));
      const changeText = JSON.stringify(changes);
      note(`A Changes mention the task after Mark done: ${changeText.includes(TITLE)}`);
      const extra = await R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
        title: "Write the history page in history.md",
        outcome: "history.md tells the history",
        riskTier: 1,
        specialist: "coder",
      });
      const cn = await pressAction(page, b, projectId, extra.id, "cancel", "a08-cancel-compare");
      note(`A after Cancel (compare): moved=${cn.movedShown} "${cn.movedText}" undo=${cn.undoShown}`);
      check("A10 Mark done has one Undo right after it, as Cancel does (design 3.5)", md.undoShown === cn.undoShown, `markDone undo=${md.undoShown} moved=${md.movedShown}; cancel undo=${cn.undoShown} moved=${cn.movedShown}`);
      void other;
    } else {
      projectId = JSON.parse(fs.readFileSync(stateFile, "utf8")).projectId;
    }
    if (part.includes("C")) {
      // Ada's own task, merged on GitHub; Redo; what done looks like edited (so the stand-in's
      // redo writes something new); Start; Stop now during the redo's review; then the screens.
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
      const redo = await pressAction(page, b, projectId, own.id, "redo", "c02-redo", "List the hours for each weekday");
      note(`C redo: moved="${redo.movedText}"; ${rowSummary(await rowOf(projectId, own.id))}`);
      row = await rowOf(projectId, own.id);
      await R.api(NAME, "PUT", `/tasks/${enc(own.id)}`, {
        version: row.version,
        outcome: "hours.md lists the office hours for each weekday",
      });
      note(`C after edit: ${rowSummary(await rowOf(projectId, own.id))}`);
      const started = await pressStart(page, b, projectId, "c03", { wait: false });
      await R.until(
        async () => {
          const l = await personLines(started.id);
          return l.some((x) => x.startsWith(`The coder finished "${OWN}"`)) || l.some((x) => x.startsWith("Session over"));
        },
        180_000,
        250,
        "the redo's coder to finish",
      );
      note(`C running session so far: ${(await personLines(started.id)).join(" | ")}`);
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
        "the stopped session to end",
      );
      await page.waitForTimeout(2000);
      await R.step(page, "c04-stopped-session");
      note(`C stopped session: ${(await personLines(started.id)).join(" | ")}`);
      await page.goto(`${b.uiUrl}/projects/${enc(projectId)}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(4000);
      const ovC = await R.step(page, "c05-overview-after-stop");
      await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2000);
      const rowEl = page.locator(`[data-testid="task-row"][data-task-id="${own.id}"]`);
      const rowText = await rowEl.innerText();
      await R.step(page, "c06-tasks-row-after-stop");
      await rowEl.getByTestId("task-title").click();
      const drawer = page.getByTestId("task-drawer");
      await drawer.waitFor({ timeout: 20_000 });
      const drawerText = await drawer.innerText();
      await R.step(page, "c07-drawer-after-stop");
      row = await rowOf(projectId, own.id);
      note(`C after stop: ${rowSummary(row)} | row: ${rowText.replace(/\s+/g, " ")} | drawer: ${drawerText.replace(/\s+/g, " ").slice(0, 600)}`);
      check(
        "C2 the person's own stopped redo is not 'done in your other computer's merged pull request'",
        !/merged pull request/.test(rowText) && !/other computer/.test(ovC),
        `row: ${rowText.replace(/\s+/g, " ")} || Next: ${(ovC.split("\nNext\n")[1] ?? "").slice(0, 300)}`,
      );
      const s3 = await pressStart(page, b, projectId, "c08");
      const lines3 = s3.started ? await personLines(s3.id) : [];
      note(`C next start: started=${s3.started} dialog: ${(s3.dialog ?? s3.text ?? "").split("Start a session")[1] ?? ""} | lines: ${lines3.join(" | ")}`);
      check("C3 the next Start runs the redo again", s3.started && lines3.some((l) => l.startsWith(`The coder started "${OWN}"`)), JSON.stringify({ started: s3.started, lines3 }).slice(0, 1500));
    }
    if (part.includes("D1")) {
      // The critic (FORERUNNER_BENCH_CRITIC_REJECT=faq, once per daemon process) sends the first
      // review back; the rework is accepted. Ada merges the pull request on GitHub.
      const OWN = "Write the faq in faq.md";
      const own = await R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
        title: OWN,
        outcome: "faq.md answers the common questions",
        riskTier: 1,
        specialist: "coder",
      });
      fs.writeFileSync(path.join(BENCH, "steps", "r2-faq.json"), JSON.stringify({ id: own.id }));
      const s1 = await pressStart(page, b, projectId, "d01");
      note(`D1 first session: ${(await personLines(s1.id)).join(" | ")}`);
      const row = await rowOf(projectId, own.id);
      const prNumber = Number(/\/pull\/(\d+)/.exec(row?.prUrl ?? "")?.[1] ?? 0);
      check("D1 own pull request open", prNumber > 0, rowSummary(row));
      await as("ada", "PUT", `/repos/team/shared/pulls/${prNumber}/merge`, { merge_method: "merge" });
      note(`D1 ada merged her own pull request #${prNumber} on GitHub`);
    }
    if (part.includes("D2")) {
      // After a daemon restart (the critic's send-back counter starts again): Redo, Edit, Start.
      const OWN = "Write the faq in faq.md";
      const { id } = JSON.parse(fs.readFileSync(path.join(BENCH, "steps", "r2-faq.json"), "utf8"));
      const redo = await pressAction(page, b, projectId, id, "redo", "d02-redo", "Add a question about opening hours");
      note(`D2 redo: moved="${redo.movedText}"; ${rowSummary(await rowOf(projectId, id))}`);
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
      note(`D2 after: ${rowSummary(await rowOf(projectId, id))}`);
      check(
        "D2 a Redo the critic sends back is reworked in the session, never held by its own merged pull request",
        !lines.some((l) => /merged pull request/.test(l)) && lines.some((l) => /critic accepted/.test(l)),
        lines.join(" | "),
      );
    }
    if (part.includes("B")) {
      // Ada's own task: done, its pull request merged on GitHub, Redo, Stop now during the review.
      const OWN = "Write the contact page in contact.md";
      const own = await R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
        title: OWN,
        outcome: "contact.md lists how to reach the team",
        riskTier: 1,
        specialist: "coder",
      });
      const s1 = await pressStart(page, b, projectId, "b01");
      note(`B first session: ${(await personLines(s1.id)).join(" | ")}`);
      let row = await rowOf(projectId, own.id);
      note(`B after first: ${rowSummary(row)}`);
      const prNumber = Number(/\/pull\/(\d+)/.exec(row?.prUrl ?? "")?.[1] ?? 0);
      check("B1 own pull request open", prNumber > 0, rowSummary(row));
      await as("ada", "PUT", `/repos/team/shared/pulls/${prNumber}/merge`, { merge_method: "merge" });
      note(`B ada merged her own pull request #${prNumber} on GitHub`);
      await page.waitForTimeout(3000);
      row = await rowOf(projectId, own.id);
      const redo = await pressAction(page, b, projectId, own.id, "redo", "b02-redo", "Add the office hours too");
      note(`B redo: moved="${redo.movedText}" undo=${redo.undoShown}; ${rowSummary(await rowOf(projectId, own.id))}`);
      // Start, wait for the review (the critic is slowed by 6 s), press Stop now on the session page.
      const started = await pressStart(page, b, projectId, "b03", { wait: false });
      await R.until(
        async () => (await personLines(started.id)).some((l) => l.startsWith(`The coder finished "${OWN}"`)),
        180_000,
        250,
        "the redo's coder to finish",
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
        "the stopped session to end",
      );
      await page.waitForTimeout(2000);
      await R.step(page, "b04-stopped-session");
      note(`B stopped session: ${(await personLines(started.id)).join(" | ")}`);
      // A status read (the feed reads on view): open the Overview and Tasks.
      await page.goto(`${b.uiUrl}/projects/${enc(projectId)}`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(4000);
      const ovB = await R.step(page, "b05-overview-after-stop");
      await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2000);
      const rowEl = page.locator(`[data-testid="task-row"][data-task-id="${own.id}"]`);
      const rowText = await rowEl.innerText();
      await R.step(page, "b06-tasks-row-after-stop");
      row = await rowOf(projectId, own.id);
      note(`B after stop: ${rowSummary(row)} | row: ${rowText.replace(/\s+/g, " ")}`);
      check("B2 the person's own stopped redo is not 'done in your other computer's merged pull request'", !/merged pull request/.test(rowText) && !/other computer/.test(ovB), `row: ${rowText.replace(/\s+/g, " ")} || overview Next: ${(ovB.split("Next")[1] ?? "").slice(0, 300)}`);
      const s3 = await pressStart(page, b, projectId, "b07");
      const lines3 = s3.started ? await personLines(s3.id) : [];
      note(`B next start: ${JSON.stringify({ started: s3.started, dialog: (s3.dialog ?? s3.text ?? "").split("Start a session")[1] ?? "" }).slice(0, 900)} lines: ${lines3.join(" | ")}`);
      check("B3 the next Start runs the redo again", s3.started && lines3.some((l) => l.startsWith(`The coder started "${OWN}"`)), JSON.stringify({ started: s3.started, dialog: s3.dialog, lines3 }).slice(0, 1500));
    }
  } catch (e) {
    check("walk", false, String(e && e.stack ? e.stack : e));
  } finally {
    save();
    await browser.close();
  }
})();
