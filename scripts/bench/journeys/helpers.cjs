// Helpers journey (helpers-visible, HL-17, ADR 0125): a coder task that drafts tests hands the
// draft to one helper, and the person sees it everywhere. Run on a bench started with
// --provider bench --env FORERUNNER_BENCH_HELPER="Draft tests for" (the stand-in coder asks its
// helper for the test and writes the helper's draft itself):
//   node scripts/bench/start.mjs --name hv --daemon-port 49820 --ui-port 3420 --fresh \
//     --provider bench --env "FORERUNNER_BENCH_HELPER=Draft tests for"
//   node scripts/bench/journeys/helpers.cjs hv <label>
//   node scripts/bench/stop.mjs --name hv --clean
// 1. A project without a repository, src/sum.js in its folder, one coder task "Draft tests for
//    src/sum.js": the start check (the Start dialog's lines) says "The coder may use helpers,
//    paid from each task's budget."
// 2. Starts the session and waits for its end: the session log says the coder asked a helper,
//    how the helper ended and for what, and that the coder used its draft (N of M lines kept);
//    the person's lines add up to the session's spent figure. The coder asks its helper for
//    commands (to run the drafted test): on a bench whose sandbox is not ready (no container
//    engine, GET /sandbox) the helper's line ends "; it could not run checks here: no container
//    sandbox." and the drawer says "Could not run checks here: no container sandbox"; on a bench
//    with the sandbox ready (fixup3 of helpers-visible, item F) the stand-in helper checks its
//    draft with `node --test test/sum.test.js`, and the walk reads it on the engine itself: the
//    daemon's log names the helper's container (its own copy under worktrees/helpers, network
//    none), the engine's events show that command as the one exec in that container (the
//    review later runs the project's tests in its own container), with only the "none" network
//    joined; the log's line ends ", checked in its own copy: 1 command
//    ran without error." and the drawer says "Ran 1 command in its own copy without error".
//    Run it with the engine's DOCKER_HOST in the environment, as the bench's daemon has it.
// 3. The task's drawer has a Helpers section with the helper's ask and its used line.
// 4. The project's folder holds the coder's own writes only: the test file, no file the helper
//    wrote itself.
// 5. Settings, Models: the coder reads "Helpers: On", the tester "Helpers: Off until measured".
// Steps are <bench>/steps/NN-<label>-*.png and .txt; the result is <bench>/steps/<label>-helpers.json.
// The exit code is 0 when the bench itself worked; the checks say what the product did.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const R = require("../recorder.cjs");

const NAME = process.argv[2] || "hv";
const LABEL = process.argv[3] || "walk";
const b = R.bench(NAME);
const result = { label: LABEL, checks: [], notes: [] };
const out = (s) => console.log(`[helpers ${LABEL}] ${s}`);
const check = (name, ok, detail = "") => {
  result.checks.push({ name, ok: !!ok, detail });
  out(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
};
const step = (page, s, o) => R.step(page, `${LABEL} ${s}`, o);
const enc = encodeURIComponent;
const open = async (page, route) => {
  await page.goto(`${b.uiUrl}${route}`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
  await page.waitForTimeout(1200);
};
const TITLE = "Draft tests for src/sum.js";
const SUM_JS = "export function sum(a, b) {\n  return a + b;\n}\n";

(async () => {
  const { browser, page } = await R.openApp(NAME);
  try {
    const first = await page.evaluate(() => document.body.innerText);
    if (/Set up Forerunner/.test(first)) await R.skipSetup(page);

    // 1. The project, its folder and the task; what the Start dialog says.
    const project = await R.api(NAME, "POST", "/projects", {
      name: `Sums ${LABEL}`,
      goal: "A sum module with tests",
    });
    result.projectId = project.id;
    const workspace = R.workspaceOf(NAME, project.id);
    fs.mkdirSync(path.join(workspace, "src"), { recursive: true });
    fs.writeFileSync(path.join(workspace, "src", "sum.js"), SUM_JS);
    const made = await R.api(NAME, "POST", `/projects/${enc(project.id)}/tasks`, {
      title: TITLE,
      outcome: "src/sum.js has tests for each case",
      specialist: "coder",
      riskTier: 1,
    });
    const taskId = made.task?.id ?? made.id;
    const startCheck = await R.api(NAME, "GET", `/projects/${enc(project.id)}/start-check`);
    result.startHelpers = startCheck.helpers ?? null;
    check(
      "the Start dialog says the coder may use helpers",
      (startCheck.helpers ?? []).some((l) =>
        l.startsWith("The coder may use helpers, paid from each task's budget"),
      ),
      JSON.stringify(startCheck.helpers ?? null),
    );
    await open(page, `/projects/${enc(project.id)}/tasks`);
    const startButton = page.getByRole("button", { name: /^Start/ }).first();
    if (await startButton.count()) {
      await startButton.click().catch(() => undefined);
      await page.waitForTimeout(1500);
      await step(page, "start dialog");
      await page.keyboard.press("Escape").catch(() => undefined);
    } else await step(page, "tasks before the session");

    // 2. The session and its log. The engine's events are read from here to its end.
    const since = new Date(Date.now() - 2000).toISOString();
    const started = await R.startSession(NAME, project.id, "helpers journey");
    const sessionId = started.session?.id;
    result.sessionId = sessionId;
    const ended = await R.waitForSession(NAME, sessionId, 240_000);
    result.sessionStatus = ended.status;
    const until = new Date(Date.now() + 2000).toISOString();
    await open(page, `/sessions/${enc(sessionId)}`);
    const log = (await step(page, "session log")) ?? "";
    check("the log says the coder asked a helper", /The coder asked a helper/.test(log));
    check(
      "the log says how the helper ended and what it spent",
      /The coder's helper finished in .+ for (CHF \d+\.\d\d|less than CHF 0\.01)/.test(log),
    );
    // Whether this bench's helper could hold commands: only in a container (HL-5).
    const sandbox = await R.api(NAME, "GET", "/sandbox");
    result.sandboxState = sandbox?.state ?? null;
    const noEngine = sandbox?.state !== "ready";
    const noChecksLine =
      /The coder's helper finished in .+ for (CHF \d+\.\d\d|less than CHF 0\.01): a draft of \d+ lines?; it could not run checks here: no container sandbox\./;
    check(
      "the log says the coder used the helper's draft, measured in lines",
      /The coder used the helper's draft \(\d+ of \d+ lines? kept\)\./.test(log),
    );
    const events = await R.api(NAME, "GET", `/sessions/${enc(sessionId)}/events`);
    const list = Array.isArray(events) ? events : (events.events ?? []);
    const session = await R.api(NAME, "GET", `/sessions/${enc(sessionId)}`);
    const personSum = list
      .filter((e) => e.audience === "person")
      .reduce((s, e) => s + ((e.lineCost ?? e.cost)?.usdMicro ?? 0), 0);
    result.money = { personSum, spent: session.spent?.usdMicro ?? null };
    check(
      "the person's lines add up to the session's spent figure",
      personSum === session.spent?.usdMicro,
      JSON.stringify(result.money),
    );

    // 3. The drawer's Helpers section.
    const detail = await R.api(NAME, "GET", `/tasks/${enc(taskId)}`);
    result.drawerHelpers = detail.helpers ?? null;
    await open(page, `/projects/${enc(project.id)}/tasks`);
    const row = page.getByTestId("task-row").filter({ hasText: TITLE }).first();
    if (await row.count()) {
      await row.getByTestId("task-title").click();
      await page
        .getByTestId("drawer-helpers")
        .first()
        .waitFor({ timeout: 15_000 })
        .catch(() => undefined);
      await page.waitForTimeout(1000);
    }
    const drawer = (await step(page, "task drawer helpers")) ?? "";
    check(
      "the drawer lists the helper with its ask and its used line",
      /Helpers/.test(drawer) &&
        /The coder asked a helper/.test(drawer) &&
        /Used: \d+ of \d+ lines? kept/.test(drawer),
      JSON.stringify(detail.helpers ?? null).slice(0, 400),
    );
    const drawerChecks = (detail.helpers ?? [])[0]?.checks ?? null;
    check(
      noEngine
        ? "with no container engine, the log and the drawer say the helper could not run checks here"
        : "with the sandbox ready, neither the log nor the drawer says the helper could not run checks",
      noEngine
        ? noChecksLine.test(log) &&
            drawerChecks === "Could not run checks here: no container sandbox" &&
            drawer.includes("Could not run checks here: no container sandbox")
        : !/could not run checks here/i.test(`${log}\n${drawer}`),
      JSON.stringify({ sandbox: result.sandboxState, drawerChecks }),
    );
    if (!noEngine) {
      // fixup3 of helpers-visible (item F): the helper's check ran, and the person reads it.
      const RAN = "Ran 1 command in its own copy without error";
      check(
        `with the sandbox ready, the drawer says "${RAN}"`,
        drawerChecks === RAN && drawer.includes(RAN),
        JSON.stringify({ drawerChecks }),
      );
      const ranLine =
        /The coder's helper finished in .+ for (CHF \d+\.\d\d|less than CHF 0\.01): a draft of \d+ lines?, checked in its own copy: 1 command ran without error\./;
      check(
        "with the sandbox ready, the log says the helper's check ran without error in its own copy",
        ranLine.test(log),
        (log.match(/The coder's helper finished[^\n]*/) ?? [""])[0],
      );
      // Where that command ran, on the engine: the helper's container over its own copy, with
      // no network, and the command's exec in it.
      const helperRun = (detail.helpers ?? [])[0]?.runId ?? "";
      const started = fs
        .readFileSync(b.logs.daemon, "utf8")
        .split("\n")
        .filter((l) => l.includes("container sandbox started"))
        .map((l) => {
          try {
            return JSON.parse(l.slice(l.indexOf("{")));
          } catch {
            return null;
          }
        })
        .filter(Boolean);
      const helperBox = started.find(
        (s) =>
          typeof s.worktree === "string" &&
          s.worktree.split(path.sep).includes("helpers") &&
          path.basename(s.worktree) === helperRun,
      );
      result.containers = started.map((s) => ({
        name: s.name,
        network: s.network,
        worktree: s.worktree,
      }));
      check(
        "the daemon started the helper's own container over its copy (worktrees/helpers/<run>), with network none",
        !!helperRun &&
          !!helperBox &&
          helperBox.network === "none" &&
          helperBox.worktree !== workspace &&
          started.filter((s) => s.name === helperBox.name).length === 1,
        JSON.stringify({ helperRun, helperBox: helperBox ?? null }),
      );
      let events = [];
      try {
        events = execFileSync(
          "docker",
          ["events", "--since", since, "--until", until, "--format", "{{json .}}"],
          { encoding: "utf8", timeout: 60_000 },
        )
          .split("\n")
          .filter((l) => l.trim())
          .map((l) => JSON.parse(l));
      } catch (e) {
        result.notes.push(`docker events failed: ${e?.message ?? e}`);
      }
      const nameOf = (e) => e.Actor?.Attributes?.name ?? "";
      const execs = events
        .filter((e) => (e.Type ?? e.type) === "container" && /^exec_start: /.test(e.Action ?? ""))
        .map((e) => ({ container: nameOf(e), command: e.Action.slice("exec_start: ".length) }));
      // The helper's own check, in its container: the only exec there. (The review runs the
      // project's tests later in its own container over the project's folder: not the helper's.)
      const inHelper = execs.filter((x) => !!helperBox && x.container === helperBox.name);
      const testRuns = execs
        .filter((x) => /\bnode --test test\/sum\.test\.js$/.test(x.command))
        .map((x) => ({
          ...x,
          over:
            started.find((s) => s.name === x.container)?.worktree === workspace
              ? "the project's folder"
              : x.container === helperBox?.name
                ? "the helper's copy"
                : "another folder",
        }));
      const helperId = events.find(
        (e) =>
          (e.Type ?? e.type) === "container" &&
          e.Action === "start" &&
          nameOf(e) === helperBox?.name,
      )?.Actor?.ID;
      const joined = events
        .filter(
          (e) =>
            (e.Type ?? e.type) === "network" &&
            e.Action === "connect" &&
            !!helperId &&
            e.Actor?.Attributes?.container === helperId,
        )
        .map((e) => e.Actor?.Attributes?.name ?? "");
      result.engine = { execs, helperId: helperId ?? null, joined };
      check(
        "the engine ran the helper's node --test test/sum.test.js in the helper's own container, its only command there",
        !!helperBox &&
          inHelper.length === 1 &&
          /\bnode --test test\/sum\.test\.js$/.test(inHelper[0].command),
        JSON.stringify({ helper: helperBox?.name ?? null, inHelper, testRuns }),
      );
      check(
        "the helper's container joined the 'none' network only",
        joined.length > 0 && joined.every((n) => n === "none"),
        JSON.stringify(joined),
      );
    }

    // 4. The project's folder: the coder's own writes only.
    const files = [];
    const walk = (dir, rel) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.name === ".git") continue;
        if (e.isDirectory()) walk(path.join(dir, e.name), r);
        else files.push(r);
      }
    };
    walk(workspace, "");
    result.files = files;
    check(
      "the project's folder holds the coder's test and no file of the helper's own",
      files.some((f) => /sum\.test\.js$/.test(f)) && !files.includes("HACKED.md"),
      files.join(", "),
    );

    // 5. Settings, Models: the Helpers column.
    await open(page, "/settings");
    const advanced = page.getByTestId("settings-advanced-summary");
    if (await advanced.count()) await advanced.click().catch(() => undefined);
    await page
      .getByTestId("model-settings")
      .first()
      .scrollIntoViewIfNeeded()
      .catch(() => undefined);
    await page.waitForTimeout(800);
    const settings = (await step(page, "settings models helpers")) ?? "";
    const models = await R.api(NAME, "GET", "/settings/models");
    const of = (n) => (models.specialists ?? []).find((s) => s.name === n)?.helpers;
    result.settings = { coder: of("coder") ?? null, tester: of("tester") ?? null };
    check(
      "Settings reads Helpers: On for the coder and Off until measured for the tester",
      of("coder")?.words === "Helpers: On" &&
        of("tester")?.words === "Helpers: Off until measured" &&
        /Helpers: On/.test(settings),
      JSON.stringify(result.settings),
    );
  } catch (e) {
    result.notes.push(`bench error: ${e?.stack ?? e}`);
    out(`bench error: ${e?.message ?? e}`);
    process.exitCode = 1;
  } finally {
    fs.writeFileSync(
      path.join(b.steps, `${LABEL}-helpers.json`),
      `${JSON.stringify(result, null, 2)}\n`,
    );
    await browser.close();
  }
})();
