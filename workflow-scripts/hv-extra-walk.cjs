// Extra helpers walk for the helpers-visible merge (not committed). Usage:
//   node hv-extra-walk.cjs <bench name> <projectId of the container walk>
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const R = require("/home/user/Forerunner/scripts/bench/recorder.cjs");

const NAME = process.argv[2];
const P1 = process.argv[3];
const enc = encodeURIComponent;
const out = { checks: [], facts: {} };
const check = (name, ok, detail = "") => {
  out.checks.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
};
const fact = (k, v) => {
  out.facts[k] = v;
  console.log(`fact ${k}: ${JSON.stringify(v).slice(0, 1500)}`);
};
const b = R.bench(NAME);
const open = async (page, route) => {
  await page.goto(`${b.uiUrl}${route}`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(1500);
};
const SUM_JS = "export function sum(a, b) {\n  return a + b;\n}\n";

async function newProject(name) {
  const p = await R.api(NAME, "POST", "/projects", { name, goal: "A sum module with tests" });
  const ws = R.workspaceOf(NAME, p.id);
  fs.mkdirSync(path.join(ws, "src"), { recursive: true });
  fs.writeFileSync(path.join(ws, "src", "sum.js"), SUM_JS);
  return p;
}
async function newTask(projectId, title, extra = {}) {
  const made = await R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
    title,
    outcome: "src/sum.js has tests for each case",
    specialist: "coder",
    riskTier: 1,
    ...extra,
  });
  return made.task?.id ?? made.id;
}
const startCheck = (pid, q = "") => R.api(NAME, "GET", `/projects/${enc(pid)}/start-check${q}`);
async function runSession(pid, why) {
  const s = await R.startSession(NAME, pid, why);
  const id = s.session?.id;
  if (!id) throw new Error(`no session: ${JSON.stringify(s).slice(0, 400)}`);
  const ended = await R.waitForSession(NAME, id, 300_000);
  return { id, ended };
}
async function sessionFacts(sid) {
  const events = await R.api(NAME, "GET", `/sessions/${enc(sid)}/events`);
  const list = Array.isArray(events) ? events : (events.events ?? []);
  const session = await R.api(NAME, "GET", `/sessions/${enc(sid)}`);
  const person = list.filter((e) => e.audience === "person");
  const personSum = person.reduce((s, e) => s + ((e.lineCost ?? e.cost)?.usdMicro ?? 0), 0);
  const helperLines = list.filter((e) => String(e.type).startsWith("helper.")).map((e) => e.text);
  return { session, list, personSum, helperLines, spent: session.spent?.usdMicro ?? null };
}
async function taskFacts(tid) {
  const d = await R.api(NAME, "GET", `/tasks/${enc(tid)}`);
  const runs = (d.runs ?? []).map((r) => ({
    kind: r.kind,
    specialist: r.specialist,
    usd: r.cost?.usdMicro ?? null,
    chf: r.cost?.chfMicro ?? null,
    outcome: r.outcome ?? null,
  }));
  return { d, runs };
}
const sumKind = (runs, k) => runs.filter((r) => r.kind === k).reduce((s, r) => s + (r.usd ?? 0), 0);

(async () => {
  const { browser, page } = await R.openApp(NAME);
  try {
    const first = await page.evaluate(() => document.body.innerText);
    if (/Set up Forerunner/.test(first)) await R.skipSetup(page);

    const FROM_E = process.argv[4] === "E";
    let P3, t4;
    if (FROM_E) {
      const ps = await R.api(NAME, "GET", "/projects");
      const pl = Array.isArray(ps) ? ps : (ps.projects ?? []);
      P3 = pl.find((p) => p.name === "Session budget sums");
      const tl3 = await R.api(NAME, "GET", `/projects/${enc(P3.id)}/tasks`);
      t4 = (Array.isArray(tl3) ? tl3 : (tl3.tasks ?? []))[0].id;
    } else {
    // A. The container walk's task: its record, money and the log's CHF words.
    const tasks1 = await R.api(NAME, "GET", `/projects/${enc(P1)}/tasks`);
    const tl = Array.isArray(tasks1) ? tasks1 : (tasks1.tasks ?? []);
    const t1 = tl[0];
    const T1 = await taskFacts(t1.id);
    fact("A.task1.runs", T1.runs);
    fact("A.task1.money", { actual: T1.d.task.actual, spent: T1.d.task.spent, budget: T1.d.task.budget });
    fact("A.task1.helpers", (T1.d.helpers ?? []).map((h) => ({ ended: h.ended, cost: h.cost, used: h.used, checks: h.checks, model: h.model })));
    const work1 = sumKind(T1.runs, "work");
    const help1 = sumKind(T1.runs, "helper");
    const rev1 = sumKind(T1.runs, "review");
    const actual1 = T1.d.task.actual?.usdMicro ?? null;
    check("A: task1 figure = work + helper + review", actual1 === work1 + help1 + rev1, { actual1, work1, help1, rev1 });
    check("A: task1 record lists its helper with a CHF cost and whether its work was used",
      (T1.d.helpers ?? []).length === 1 && typeof T1.d.helpers[0].cost?.chfMicro === "number" && /kept|used/i.test(JSON.stringify(T1.d.helpers[0].used ?? "")),
      JSON.stringify(T1.d.helpers?.[0]?.used ?? null));

    // B. The Start dialog's sentence says money once a sample has a helper.
    const t2 = await newTask(P1, "Draft tests for src/sum.js once more", { budgetChfMicro: 70_000 });
    const sc2 = await startCheck(P1);
    fact("B.startCheck.helpers", sc2.helpers);
    const m = /so far about (\d+)% of its spend went to them/.exec((sc2.helpers ?? []).join(" "));
    const expectPct = Math.round((100 * help1) / (work1 + help1));
    check("B: the Start dialog's helper sentence says money, its share as the ledger gives it",
      !!m && Math.abs(Number(m[1]) - expectPct) <= 1, { said: m?.[1] ?? null, ledger: expectPct });

    // C. A budgeted task with a helper on by default: never past its budget.
    const s2 = await runSession(P1, "budgeted helper task");
    const T2 = await taskFacts(t2);
    const S2 = await sessionFacts(s2.id);
    const budget2 = T2.d.task.budget?.usdMicro || null;
    const actual2 = T2.d.task.actual?.usdMicro ?? null;
    fact("C.task2", { status: T2.d.task.status, budget: T2.d.task.budget, actual: T2.d.task.actual, spent: T2.d.task.spent, runs: T2.runs, helpers: T2.d.helpers, sessionStatus: s2.ended.status });
    fact("C.task2.helperLines", S2.helperLines);
    check("C: a task budget the person set is not passed with helpers on", budget2 !== null && actual2 !== null && actual2 <= budget2, { actual2, budget2 });
    check("C: task2 figure = work + helper + review", actual2 === sumKind(T2.runs, "work") + sumKind(T2.runs, "helper") + sumKind(T2.runs, "review"), T2.runs);
    check("C: session spent = task figure = the person's lines", S2.spent === actual2 && S2.personSum === S2.spent, { spent: S2.spent, actual2, personSum: S2.personSum });

    // D. No sentence where no task has room.
    const P2 = await newProject("Tiny budget sums");
    await newTask(P2.id, "Draft tests for src/sum.js tiny", { budgetChfMicro: 10_000 });
    const sc3 = await startCheck(P2.id);
    fact("D.tinyTask.helpers", sc3.helpers);
    check("D: a project whose only coder task has CHF 0.01 gets no helper sentence", (sc3.helpers ?? []).length === 0, sc3.helpers);
    P3 = await newProject("Session budget sums");
    t4 = await newTask(P3.id, "Draft tests for src/sum.js plain");
    const sc4small = await startCheck(P3.id, "?budgetChfMicro=10000");
    const sc4 = await startCheck(P3.id);
    fact("D.sessionBudget.helpers", { small: sc4small.helpers, none: sc4.helpers });
    check("D: a session budget of CHF 0.01 gets no helper sentence", (sc4small.helpers ?? []).length === 0, sc4small.helpers);
    check("D: the same project without a session budget gets the sentence with money", (sc4.helpers ?? []).some((l) => /so far about \d+% of its spend went to them/.test(l)), sc4.helpers);
    await open(page, `/projects/${enc(P3.id)}/tasks`);
    const startButton = page.getByRole("button", { name: /^Start/ }).first();
    if (await startButton.count()) {
      await startButton.click().catch(() => undefined);
      await page.waitForTimeout(1500);
      const dlg = (await R.step(page, "merge start dialog helpers")) ?? "";
      check("D: the Start dialog on the page shows the money sentence", /so far about \d+% of its spend went to them/.test(dlg), (dlg.match(/The coder may use helpers[^\n]*/) ?? [""])[0]);
      await page.keyboard.press("Escape").catch(() => undefined);
    }

    }
    // E. Settings: switch the coder's helpers off through the page.
    const openModels = async () => {
      await open(page, "/settings");
      const advanced = page.getByTestId("settings-advanced-summary");
      if (await advanced.count()) await advanced.click().catch(() => undefined);
      await page.getByTestId("model-settings").first().scrollIntoViewIfNeeded().catch(() => undefined);
      await page.waitForTimeout(800);
    };
    await openModels();
    const row = page.locator('[data-testid="model-settings-row"][data-kind="specialist"][data-name="coder"]').first();
    await row.waitFor({ timeout: 20_000 });
    const cellBefore = await row.getByTestId("model-setting-helpers").innerText();
    await row.getByTestId("model-setting-helpers-change").click();
    const dialog = page.getByTestId("setting-dialog");
    await dialog.waitFor({ timeout: 10_000 });
    await dialog.getByTestId("setting-value").selectOption("off");
    await dialog.getByTestId("setting-apply").click();
    const sentence = await dialog.getByTestId("command-sentence").innerText({ timeout: 20_000 }).catch(() => null);
    fact("E.switchSentence", sentence);
    await dialog.getByTestId("command-close").click().catch(() => undefined);
    await page.waitForTimeout(1500);
    const cellAfter = await page.locator('[data-testid="model-settings-row"][data-kind="specialist"][data-name="coder"]').first().getByTestId("model-setting-helpers").innerText();
    await R.step(page, "merge settings coder helpers off");
    check("E: Settings switches the coder's helpers off", /Helpers: On/.test(cellBefore) && /Helpers: Off$/.test(cellAfter.trim()), { cellBefore, cellAfter });
    const sc5 = await startCheck(P3.id);
    fact("E.startCheckAfterOff", sc5.helpers);
    check("E: the Start dialog has no coder helper sentence once switched off", !(sc5.helpers ?? []).some((l) => /coder/.test(l)), sc5.helpers);
    const s3 = await runSession(P3.id, "helpers switched off");
    const T4 = await taskFacts(t4);
    const S3 = await sessionFacts(s3.id);
    fact("E.task4", { status: T4.d.task.status, runs: T4.runs, helpers: T4.d.helpers ?? null, helperLines: S3.helperLines, sessionStatus: s3.ended.status });
    check("E: the next run has no helper: no helper row, no helper line, no Helpers section",
      !T4.runs.some((r) => r.kind === "helper") && S3.helperLines.length === 0 && !(T4.d.helpers ?? []).length,
      { kinds: T4.runs.map((r) => r.kind), helperLines: S3.helperLines });
    check("E: session spent = task figure = the person's lines (helpers off)", S3.spent === T4.d.task.actual?.usdMicro && S3.personSum === S3.spent, { spent: S3.spent, personSum: S3.personSum });

    // F. Undo in Changes.
    await open(page, "/changes");
    const undo = page.getByTestId("change-undo").first();
    let undoText = null;
    if (await undo.count()) {
      const item = page.locator("li").filter({ has: undo }).first();
      fact("F.changeRow", (await item.innerText()).slice(0, 400));
      await undo.click();
      await page.waitForTimeout(2500);
      undoText = (await R.step(page, "merge changes undo helpers")) ?? "";
      fact("F.undoneLine", (undoText.match(/Undone:[^\n]*/) ?? [null])[0]);
    }
    await openModels();
    const cellUndo = await page.locator('[data-testid="model-settings-row"][data-kind="specialist"][data-name="coder"]').first().getByTestId("model-setting-helpers").innerText().catch(() => null);
    check("F: Undo puts the coder's helpers back on", /Helpers: On/.test(cellUndo ?? ""), cellUndo);

    // G. The Performance page: no wrong or half-built helper line.
    await open(page, "/performance");
    const perfText = (await R.step(page, "merge performance")) ?? "";
    const perf = await R.api(NAME, "GET", "/performance");
    const specs = [...new Set((perf.samples ?? []).map((s) => s.specialist))];
    const perModes = (perf.modes ?? []).map((m) => ({ mode: m.mode, n: m.samples ?? m.count ?? m.n ?? null }));
    fact("G.performance", { specialists: specs, modes: perModes, helperWords: (perfText.match(/[^\n]*[Hh]elper[^\n]*/g) ?? []) });
    check("G: the Performance page shows no helper line", !/helper/i.test(perfText), (perfText.match(/[^\n]*[Hh]elper[^\n]*/g) ?? []).join(" | "));
    fs.writeFileSync(path.join(b.dir ?? path.dirname(b.logs.daemon), "steps", "merge-extra.json"), JSON.stringify(out, null, 1));
  } finally {
    await browser.close().catch(() => undefined);
  }
  const failed = out.checks.filter((c) => !c.ok).length;
  console.log(`done: ${out.checks.length - failed} of ${out.checks.length} ok`);
})().catch((e) => {
  console.error("walk error:", e?.stack ?? e);
  process.exit(2);
});
