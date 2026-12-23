// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, run, SimulatedClock, SystemClock } from "@forerunner/platform";
import {
  type ComposeOptions,
  composeRuntime,
  type RuntimeApp,
} from "@forerunner/runtime/daemon/compose";
import { createDaemonApp } from "@forerunner/runtime/daemon/server";
import {
  githubSectionsTokens,
  githubSectionsUsdMicro,
  planEstimateUsdMicro,
  reviewPartUsdMicro,
} from "@forerunner/runtime/estimates/model";
import { projectWorkspaceDir } from "@forerunner/runtime/loop/docs";
import { briefGitHubSections } from "@forerunner/runtime/loop/status-read";
import { fileBudgetStopCard } from "@forerunner/runtime/session/budget-card";
import { clockTime } from "@forerunner/runtime/session/credential-wait";
import { reportLateStartFailure } from "@forerunner/runtime/session/late-approval";
import { isIntakeSession } from "@forerunner/runtime/session/recovery";
import { keepPending, workHash } from "@forerunner/runtime/session/review-pending";
import { noteStartMissed } from "@forerunner/runtime/session/start-missed";
import { SECRET_NAMES } from "@forerunner/runtime/setup/wizard";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GitHubHost } from "../../../packages/capabilities/src/githost/github.ts";
import { MemoryGitHost } from "../../../packages/capabilities/src/githost/memory.ts";
import {
  AcceptingCriticProvider,
  removeHomes,
  ScriptedProvider,
  settleSessions,
} from "../../../packages/runtime/test/helpers.ts";
import { ModelCallLog } from "../../../testenv/src/bench/call-log.ts";
import { benchOptionsFromEnv, createRolePlayer } from "../../../testenv/src/bench/role-player.ts";
import { FakeGitHost } from "../../../testenv/src/githost/fake-git-host.ts";
import {
  keyRule,
  messagesApiStandIn,
  standInFetch,
} from "../../../testenv/src/provider/messages-api.ts";
import { ApiError, createClient, type DaemonClient } from "../src/api/client.ts";
import { formatMoney, formatUsd } from "../src/lib/money.ts";
import { intakeCardOf, intakeCardTotal } from "../src/pages/InboxPage.tsx";
import { goalFromBrief } from "../src/pages/NewProjectDialog.tsx";
import { taskCapWords } from "../src/pages/project/TasksTab.tsx";
import {
  composeWithRolePlayer,
  eventually,
  NO_ENGINE,
  REGISTRY,
  ShiftedClock,
  setMonthlyCapUsd,
  untilAgentFree,
  WAITING_CALL,
  youPressMerge,
} from "./real-daemon-harness.ts";

/**
 * The UI's own client against the real daemon (U-008 in docs/status/UPDATE-LOG.md). The screen
 * tests run against `fake-daemon.ts`, which answered routes the daemon never had (the
 * next-session queue, the docs, the import) and a session from `POST /sessions` where the daemon
 * answers the scheduler's outcome; the screens passed their tests and failed in the app
 * (U-003 to U-006). Here the whole runtime is composed as `fr daemon` composes it, the client
 * the screens use calls it through `app.request`, and every answer is parsed with the UI's
 * schemas: a route the daemon lacks or an answer of another shape fails this file.
 *
 * Here: the money a start needs (the start check, the estimates and the plan
 * card's figure, the start line, the month's cap before a start).
 */

describe("the UI client against the real daemon: estimates start where the work costs ('cost', L-22)", () => {
  let rt: RuntimeApp;
  let client: DaemonClient;

  beforeAll(async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-cost-"));
    const clock = new SimulatedClock("2026-11-03T08:00:00Z");
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "ok" }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
    });
    const { app, token } = createDaemonApp(rt);
    client = createClient(
      {
        baseUrl: "http://daemon.test",
        token,
        source: "env",
        installId: null,
        platform: null,
        shellVersion: null,
      },
      (input, init) => Promise.resolve(app.request(input, init)),
    );
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
  });

  it("GET /projects/:id/start-check runs three tasks a person made in a $0.50 session", async () => {
    const project = await client.createProject({ name: "Notes site", goal: "A notes site" });
    // As New task sends them: no estimate and no budget of their own.
    for (const title of ["Write the home page", "Write the about page", "Write the contact page"])
      await client.createTask(project.id, {
        title,
        outcome: `${title} in plain HTML`,
        acceptanceCriteria: [],
        priority: "medium",
        status: "ready",
        dependsOn: [],
        specialist: "coder",
      });
    const check = await client.startCheck(project.id, { budgetUsdMicro: 500_000 });
    // Before: each started at half the coder's registry cap and "needs about $0.82, more
    // than this session's work budget of $0.40": nothing could run.
    expect(check.overBudget).toEqual([]);
    expect(check.runnable.map((t) => t.title)).toEqual([
      "Write the home page",
      "Write the about page",
      "Write the contact page",
    ]);
    for (const t of check.runnable) expect(t.estimate.usdMicro).toBeLessThanOrEqual(100_000);
  });

  // The walk of 2026-12-23: a task's budget of $0.05 "may leave too little for its review", and
  // then the run stopped before its first step ("it spent $0.00").
  it("a budget no step fits is named as too small, with the amount that is enough; that amount is", async () => {
    const project = await client.createProject({ name: "Tea site", goal: "A tea site" });
    const task = await client.createTask(project.id, {
      title: "Write the opening hours",
      outcome: "The opening hours in plain HTML",
      acceptanceCriteria: [],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      specialist: "coder",
    });
    // The test's model costs a tenth of a cent a step.
    await rt.store.task.patch(task.id, { budget_usd_micro: 1_000 });
    const lines = async () =>
      (await client.startCheck(project.id)).reviewMayWait.map((t) => t.line);
    const [own, ...more] = await lines();
    expect(more).toEqual([]);
    expect(own).toMatch(
      /^"Write the opening hours": its budget of less than \$0\.01 is too small to start with\. It needs about \$\d+\.\d\d\.$/,
    );
    const enough = Number(/needs about \$(\d+\.\d\d)/.exec(own ?? "")?.[1]) * 1_000_000;
    await rt.store.task.patch(task.id, { budget_usd_micro: Math.round(enough) });
    expect(await lines()).toEqual([]);
  });
});

// leftovers7-session (R-estimates): the plan card showed the plan's bounded guess per task while
// the Start dialog priced the same tasks with the learned estimates (`planEstimateUsdMicro`), so
// after a few tasks of a kind the two screens gave different amounts. `GET /inbox` now gives
// each plan task the figure the Start dialog will show (`planTasks[].estimateUsdMicro`), and the
// task keeps the plan's guess as its own estimate.
describe("the UI client against the real daemon: the plan card's figure is the Start dialog's (leftovers7-session)", () => {
  it("after three samples of a kind at half the guess, each plan task's figure equals what the Start dialog prices for the task it writes", async () => {
    // Each stand-in reply waits, so nothing the started session runs finishes (and teaches the
    // estimates more) before the figures are compared.
    const { rt, client } = await composeWithRolePlayer({ FORERUNNER_BENCH_DELAY_MS: "3000" });
    try {
      const brief = "A page that shows a random quote";
      const project = await client.createProject({
        name: "Learned quote",
        goal: goalFromBrief(brief),
        brief,
        intake: true,
      });
      await rt.intake.inFlight(project.id);
      const me = await client.me();
      const cardNow = async () =>
        (await client.inbox(me.id)).requests.find(
          (r) => r.projectId === project.id && r.status === "open",
        );
      const before = await cardNow();
      if (!before?.planTasks) throw new Error(`no plan card: ${JSON.stringify(before)}`);
      // Three finished tasks of each kind the plan holds, at half their estimates.
      for (const specialist of new Set(before.planTasks.map((t) => t.specialist))) {
        if (!specialist) continue;
        for (let tier = 0; tier <= 3; tier++)
          for (let i = 0; i < 3; i++)
            rt.estimates.observeTask(
              {
                id: `sample-${specialist}-${tier}-${i}`,
                specialist,
                risk_tier: tier,
                est_cost_usd_micro: 100_000,
                budget_usd_micro: 0,
              },
              { usdMicro: 50_000, wallMs: 60_000, at: new Date().toISOString() },
            );
      }
      const card = await cardNow();
      if (!card?.planTasks) throw new Error("no plan card after the samples");
      const view = intakeCardOf(card.changeCard);
      if (!view) throw new Error("the plan card did not read as one");
      const guess = new Map(view.firstSession.items.map((i) => [i.key, i.estimateUsdMicro]));
      const shown = card.planTasks.filter((t) => t.specialist !== null && guess.has(t.key ?? ""));
      expect(shown.length).toBeGreaterThan(0);

      // W8j-sgfu-stopcleanup: the session Approve and start begins, heard when the daemon says it
      // started (its row is in the Sessions list from then on).
      let onSession: (e: { type: string; projectId?: string | null }) => void = () => undefined;
      const sessionStarted = new Promise<void>((resolve) => {
        onSession = (e) => {
          if (e.type === "session.started" && e.projectId === project.id) resolve();
        };
        rt.events.on("session", onSession);
      });
      await client.answerRequest(card.id, { version: card.version, answer: "Approve and start" });
      const tasks = await rt.store.task.list({ project_id: project.id } as never, { limit: 50 });
      for (const t of shown) {
        const row = tasks.find((r) => r.title === t.title);
        if (!row) throw new Error(`no task "${t.title}"`);
        // The task keeps the plan's guess; the Start dialog prices it with what was learned,
        // which is what the card showed.
        expect(row.est_cost_usd_micro, t.title).toBe(guess.get(t.key ?? ""));
        expect(planEstimateUsdMicro(rt.estimates, row), t.title).toBe(t.estimateUsdMicro);
        // The card's work part is no longer the plan's own guess (before: always the guess).
        // d1116-budget-all (BA-6): the figure holds the task's review part too, so its work part
        // (the figure less that part) is what was learned, below the guess.
        const review =
          rt.estimates.estimate({
            specialist: row.specialist,
            risk_tier: row.risk_tier,
            est_cost_usd_micro: row.est_cost_usd_micro,
            outcome: row.outcome,
            acceptance_criteria: row.acceptance_criteria,
          }).reviewUsdMicro ?? 0;
        expect((t.estimateUsdMicro ?? 0) - review, t.title).toBeLessThan(
          guess.get(t.key ?? "") ?? 0,
        );
      }
      // Nothing is left running for the next case: Stop now on the session Approve and start
      // began, then a wait for the agent to be free. W8j-sg-planfigrace: the answer returns once
      // the scheduler took the start, so a read right after it can find no row yet.
      // W8j-sgfu-stopcleanup (sk-stopfix): a read that found nothing, or a Stop that missed,
      // passed slowly (untilAgentFree waited out the session's whole run, 31 to 37 s). So the
      // cleanup waits until the daemon says the session started, finds its row there, checks
      // that the run can be stopped (its stop is registered in the daemon's kill switch: since
      // sk-stopfix, before its row is written), stops it, and checks that the Stop ended it: a
      // Stop that misses fails here at once instead of passing slowly.
      await sessionStarted;
      rt.events.off("session", onSession);
      const open = (await client.sessions({ projectId: project.id })).filter((s) =>
        ["planned", "running", "paused"].includes(s.status),
      );
      expect(open.map((s) => s.status)).toEqual(["running"]);
      const sessionId = open[0]?.id ?? "";
      expect(rt.kill.activeCount({ sessionId })).toBe(1);
      const answer = await client.stopSession(sessionId);
      // Never "stopped" while the run still ends.
      expect(answer.status).not.toBe("stopped");
      await untilAgentFree(rt, client);
      const stopped = await client.session(sessionId);
      expect([stopped.status, stopped.statusText]).toEqual(["killed", "Stopped by you"]);
    } finally {
      await rt.close();
    }
  }, 120_000);
});

/**
 * d1116-budget-all, run C (BA-9): a task's budget counts one figure, its work, the critic's reviews
 * and any fixes. A task Make one project moved keeps the ledger rows of its earlier runs on the
 * project it came from; its row, its drawer and Costs > By task still read its whole figure, while
 * the Costs total stays the project's own (OJ-07 names the closed project's spend apart).
 */
describe("d1116-budget-all, run C", () => {
  const onHome = (host: MemoryGitHost) => {
    const work = mkdtempSync(join(tmpdir(), "fr-ui-real-budget-all-"));
    const home = join(work, "home");
    mkdirSync(home, { recursive: true });
    const env = { FORERUNNER_HOME: home };
    return {
      compose: () =>
        composeWithRolePlayer(
          {},
          {
            gitHost: host,
            tryIt: false,
            env,
            dirs: appDirs({ env }),
            stateUrl: `sqlite:${join(home, "state.sqlite")}`,
          },
        ),
    };
  };

  it("BA-9: a task Make one project moved keeps its whole figure: the row's spent equals its actual and its Costs > By task figure, while the Costs total stays the project's own; the same after the daemon starts again", async () => {
    const host = new MemoryGitHost("alice");
    await host.createRepo({ owner: "o", name: "site", private: true });
    const { compose } = onHome(host);
    let { rt, client } = await compose();
    try {
      const site = await rt.store.project.insert({
        name: "Site",
        goal: "A site",
        repos: ["o/site"],
      });
      const kite = await rt.store.project.insert({
        name: "Kite club",
        goal: "Kites",
        repos: ["https://github.com/O/site.git"],
      });
      // Kite club's task: its first run and the critic's review, booked to Kite club.
      const task = await rt.store.task.insert({
        project_id: kite.id,
        title: "Signup form",
        status: "ready",
        budget_usd_micro: 2_000_000,
      });
      const book = async (projectId: string, specialist: string, usd: number) => {
        await rt.store.costLedger.record({
          human_id: rt.human.id,
          project_id: projectId,
          task_id: task.id,
          kind: "api",
          usd_micro: usd,
          model: "claude-sonnet",
          specialist,
        });
        await rt.store.task.addCost(task.id, usd);
      };
      await book(kite.id, "coder", 400_000);
      await book(kite.id, "critic", 200_000);
      // Site's own spend, on no task (planning).
      await rt.store.costLedger.record({
        human_id: rt.human.id,
        project_id: site.id,
        kind: "api",
        usd_micro: 100_000,
        model: "claude-sonnet",
      });
      const joined = await client.executeCommands({
        commands: [{ name: "project.join", params: { keep: site.id, close: [kite.id] } }],
        wordsUsed: "Make one project (Overview)",
        source: "ui",
        projectId: site.id,
        confirm: "tap",
      });
      expect(joined.status).toBe("done");
      // The fix after it joined: a run and its review, booked to Site.
      await book(site.id, "coder", 150_000);
      await book(site.id, "critic", 50_000);
      const check = async (c: DaemonClient) => {
        const row = (await c.tasks(site.id)).find((t) => t.id === task.id);
        if (!row) throw new Error("no row");
        expect(row.actual.usdMicro).toBe(800_000);
        expect(row.spent?.usdMicro).toBe(800_000);
        expect(taskCapWords(row, row.specialist)?.text).toBe(
          `of ${formatMoney(row.budget)} budget`,
        );
        // The drawer reads the same row.
        expect((await c.task(task.id)).task.spent?.usdMicro).toBe(800_000);
        const costs = await c.costs({ projectId: site.id });
        expect(costs.byTask.find((b) => b.key === task.id)?.cost.usdMicro).toBe(800_000);
        // The total stays Site's own ledger's; Kite club's spend is named apart (OJ-07).
        expect(costs.totals.usdMicro).toBe(300_000);
        expect(costs.joinedSpend?.map((j) => j.spent.usdMicro)).toEqual([600_000]);
      };
      await check(client);
      await rt.close();
      ({ rt, client } = await compose());
      await check(client);
    } finally {
      await rt.close();
    }
  }, 60_000);

  it("BA-10: the real start check prices a task as the fake daemon does: its own estimate and its review part, within what is left of its budget", async () => {
    const host = new MemoryGitHost("alice");
    const { compose } = onHome(host);
    const { rt, client } = await compose();
    try {
      const project = await rt.store.project.insert({ name: "Club", goal: "A club site" });
      const footer = await rt.store.task.insert({
        project_id: project.id,
        title: "Add a footer line with the club's name to index.html",
        outcome: "index.html ends with a footer line naming the club",
        status: "ready",
        specialist: "coder",
        risk_tier: 1,
        est_cost_usd_micro: 60_000,
      });
      const tight = await rt.store.task.insert({
        project_id: project.id,
        title: "Write the Elo tool with tests",
        outcome: "elo.ts and its tests",
        status: "ready",
        specialist: "coder",
        risk_tier: 1,
        est_cost_usd_micro: 200_000,
        budget_usd_micro: 250_000,
      });
      await rt.store.task.addCost(tight.id, 100_000);
      const check = await client.startCheck(project.id);
      const priced = (id: string) =>
        [...check.runnable, ...check.overBudget].find((r) => r.taskId === id)?.estimate.usdMicro;
      const review = reviewPartUsdMicro({
        specialist: "coder",
        risk_tier: 1,
        outcome: footer.outcome,
        acceptance_criteria: footer.acceptance_criteria,
      });
      expect(review).toBeGreaterThan(0);
      expect(priced(footer.id)).toBe(60_000 + review);
      expect(priced(tight.id)).toBe(150_000);
      // The row the fake daemon's fixtures copy: spent equals actual; cap is the budget less it.
      const row = (await client.tasks(project.id)).find((t) => t.id === tight.id);
      expect(row?.actual.usdMicro).toBe(100_000);
      expect(row?.spent?.usdMicro ?? row?.actual.usdMicro).toBe(100_000);
      expect(row?.cap.usdMicro).toBe(150_000);
    } finally {
      await rt.close();
    }
  }, 60_000);
});

describe("w8-start-money, wave 8: the one start check (L4i-left-1)", () => {
  // L4i-left-1 (money): the phone's start went straight to the scheduler and skipped POST
  // /sessions' refusals. Now both ask the one start check, and a start without a budget is
  // measured at the project's session budget (the one it would run with).
  it("POST /sessions above the month's cap and the phone's start with the same budget refuse in one sentence; nothing runs", async () => {
    const { rt, client } = await composeWithRolePlayer(
      {},
      {
        remote: { enabled: true, pollMs: 3_600_000, heartbeatMs: 3_600_000, deviceName: "J's PC" },
      },
    );
    try {
      const agentId = rt.agent.id;
      const project = await client.createProject({ name: "Capped", goal: "Stay in the cap" });
      await client.createTask(project.id, {
        title: "Write the note",
        outcome: "the note is written",
        acceptanceCriteria: [],
        riskTier: 0,
        priority: "medium",
        status: "ready",
        budgetUsdMicro: 0,
      });
      await setMonthlyCapUsd(client, 1.6);
      const said =
        "That is more than what is left of your monthly cap ($1.60). Give the session less, or raise the cap in Settings.";
      const refusal = (p: Promise<unknown>) =>
        p.then(
          () => null,
          (e: unknown) => (e instanceof ApiError ? e.message : String(e)),
        );
      expect(
        await refusal(
          client.startSession({
            agentId,
            projectId: project.id,
            trigger: "manual",
            budgetUsdMicro: 5_000_000,
          }),
        ),
      ).toBe(said);
      const phone = await rt.store.device.register({
        owner_human_id: rt.human.id,
        name: "J's phone",
        platform: "android",
        public_key: ["pk-", "R".repeat(40)].join(""), // not-a-secret
        kind: "phone",
      });
      const row = await rt.store.remoteCommand.enqueue({
        device_id: phone.id,
        target: "pc",
        command: "start",
        params: { projectId: project.id, budgetUsdMicro: 5_000_000 } as never,
      });
      await rt.remote.watcher?.drain();
      const done = await rt.store.remoteCommand.mustGet(row.id);
      expect(done.status).toBe("failed");
      expect((done.result as { error?: string }).error).toBe(said);
      expect(await client.sessions({ projectId: project.id })).toEqual([]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  });

  it("Approve and start above the month's cap writes the tasks and starts nothing; the plan card's answered line says why in the start check's words", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      await setMonthlyCapUsd(client, 1.6);
      const brief = "A page that shows a random quote";
      const project = await client.createProject({
        name: "Capped quote",
        goal: goalFromBrief(brief),
        brief,
        intake: true,
      });
      await rt.intake.inFlight(project.id);
      const me = await client.me();
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.projectId === project.id && r.status === "open",
      );
      if (!card) throw new Error("no plan card");
      await client.answerRequest(card.id, { version: card.version, answer: "Approve and start" });
      const after = (await client.inbox(me.id)).requests.find((r) => r.id === card.id);
      expect(after?.outcome).toBe(
        "Plan approved: 2 tasks written; no session started, as it needs more than what is left of your monthly cap ($1.60).",
      );
      expect((await client.tasks(project.id)).map((t) => t.status)).toEqual(["ready", "ready"]);
      // The planning call has a session row of its own; no work session started.
      const work = (await rt.store.session.forProject(project.id)).filter(
        (x) => !isIntakeSession(x),
      );
      expect(work).toEqual([]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  });

  // W8b-left-2 (L4-money-105): a task whose kept result waits for its review is priced at its
  // review part in the Start dialog (before: its whole estimate less what its runs kept).
  it("GET /projects/:id/start-check prices a task whose kept result waits for its review at its review part", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const project = await client.createProject({ name: "Footer", goal: "A footer" });
      const created = await client.createTask(project.id, {
        title: "Write the footer",
        outcome: "footer.html is written",
        acceptanceCriteria: ["footer.html exists"],
        riskTier: 1,
        priority: "medium",
        status: "ready",
        budgetUsdMicro: 200_000,
      });
      const task = await rt.store.task.mustGet(created.id);
      const estimate = rt.estimates.estimate({
        specialist: task.specialist,
        risk_tier: task.risk_tier,
        est_cost_usd_micro: task.est_cost_usd_micro,
        budget_usd_micro: task.budget_usd_micro,
        outcome: task.outcome,
        acceptance_criteria: task.acceptance_criteria,
      });
      const before = await client.startCheck(project.id);
      expect(before.runnable.map((t) => [t.title, t.estimate.usdMicro])).toEqual([
        ["Write the footer", Math.min(estimate.usdMicro, 200_000)],
      ]);
      // The work ran and kept its result for the review (W15-27's review-only pass).
      // w8g-start-tail (W8h-od3-estimate): in the project's folder on this computer, unchanged,
      // as the pass needs it (a kept result whose work is not here is priced whole).
      const workspace = projectWorkspaceDir(rt.data.assets.projectsRoot, project.id);
      mkdirSync(workspace, { recursive: true });
      await run(["git", "init", "-b", "main", workspace]);
      writeFileSync(join(workspace, "footer.html"), "<footer>Footer</footer>\n");
      const session = await rt.store.session.insert({
        agent_id: rt.agent.id,
        project_id: project.id,
        trigger: "manual",
        runner: "pc",
        budget_cap_usd_micro: 1_000_000,
      });
      const ranRun = await rt.store.run.insert({
        session_id: session.id,
        task_id: task.id,
        specialist: "coder",
        model: "fake",
      });
      await keepPending(rt.store, ranRun.id, {
        attempt: task.attempt,
        specialist: "coder",
        summary: "Wrote footer.html.",
        finalReport: "Wrote footer.html.",
        changedFiles: ["footer.html"],
        workHash: workHash(workspace, ["footer.html"]),
      });
      const after = await client.startCheck(project.id);
      expect(after.runnable.map((t) => [t.title, t.estimate.usdMicro])).toEqual([
        ["Write the footer", estimate.reviewUsdMicro],
      ]);
      expect(estimate.reviewUsdMicro).toBeGreaterThan(0);
      expect(estimate.reviewUsdMicro).toBeLessThan(estimate.usdMicro);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  });

  // W8c-left-1 (money): the brief's GitHub sections ('## Merged on GitHub since your last session',
  // '## Announced on GitHub by another Forerunner') are counted in each task's figure: the plan
  // card and the Start dialog show the same figure, larger by exactly the sections' price.
  it("the plan card and GET /projects/:id/start-check count the brief's GitHub sections from the last status read, one figure on both", async () => {
    const { rt, client } = await composeWithRolePlayer(
      {},
      { gitHost: new MemoryGitHost(), startServices: false },
    );
    try {
      const brief = "A page that shows a random quote";
      const project = await client.createProject({
        name: "Quote with GitHub",
        goal: goalFromBrief(brief),
        brief,
        intake: true,
      });
      await rt.intake.inFlight(project.id);
      const me = await client.me();
      const cardOf = async () =>
        (await client.inbox(me.id)).requests.find(
          (r) => r.projectId === project.id && r.status === "open",
        );
      const before = await cardOf();
      if (!before?.planTasks) throw new Error("no plan card");
      const now = rt.clock.now();
      const at = (m: number) => new Date(now - m * 60_000).toISOString();
      const merged = Array.from({ length: 10 }, (_, i) => ({
        number: 100 + i,
        title: `Merged page ${i + 1}`,
        files: [`pages/merged-${i + 1}.html`],
        mergedAt: at(60 + i),
        login: "ada",
        flagged: false,
      }));
      const announced = Array.from({ length: 10 }, (_, i) => ({
        login: "ada",
        kind: "working" as const,
        title: `Ada's page ${i + 1}`,
        files: [`pages/ada-${i + 1}.html`],
        seenAt: at(5),
        until: null,
        flagged: false,
      }));
      const record = join(rt.dirs.data, "projects", project.id, "status-issue.json");
      mkdirSync(join(record, ".."), { recursive: true });
      writeFileSync(
        record,
        JSON.stringify({ lastRead: { at: at(1), issue: 1, writers: [], announced, merged } }),
      );
      const tokens = githubSectionsTokens(
        briefGitHubSections(merged, announced as never, now).join("\n"),
      );
      expect(rt.githubBriefTokens(project.id)).toBe(tokens);
      const sections = githubSectionsUsdMicro(tokens);
      expect(sections).toBeGreaterThan(0);
      const after = await cardOf();
      const figures = (c: typeof after) =>
        (c?.planTasks ?? []).map((t) => t.estimateUsdMicro ?? 0).filter((f) => f > 0);
      expect(figures(after)).toEqual(figures(before).map((f) => f + sections));
      // Approve and start (no services here: no session starts): the Start dialog shows the
      // card's figures.
      await client.answerRequest(after?.id ?? "", {
        version: after?.version ?? 0,
        answer: "Approve and start",
      });
      const check = await client.startCheck(project.id);
      const shown = [...check.runnable, ...check.later].map((t) => t.estimate.usdMicro).sort();
      expect(shown).toEqual([...figures(after)].sort());
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  });

  // L4i-left-34: a project whose only task the person paused said "Nothing can run: no task is
  // ready." with "Give your agent work first" beside it.
  it("GET /projects/:id/start-check with only a task the person paused names it: 'Nothing can run: \"X\", which you paused.' with Open Tasks", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const project = await client.createProject({ name: "Paused only", goal: "One task" });
      const task = await client.createTask(project.id, {
        title: "Write the intro",
        outcome: "intro.md is written",
        acceptanceCriteria: [],
        riskTier: 0,
        priority: "medium",
        status: "ready",
        budgetUsdMicro: 0,
      });
      await client.taskAction(task.id, { version: task.version, action: "pause" });
      const check = await client.startCheck(project.id);
      expect(check.blocked).toEqual({
        kind: "nothing_runnable",
        sentence: 'Nothing can run: "Write the intro", which you paused.',
        action: { kind: "link", label: "Open Tasks", to: `/projects/${project.id}/tasks` },
        holds: "paused",
      });
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  });

  // L4i-left-61 (R-inboxperf's sibling): GET /inbox read the project's start check twice for
  // each open plan card, only for its work budget.
  it("GET /inbox reads one start check for an open plan card", async () => {
    const { rt, client } = await composeWithRolePlayer({}, { startServices: false });
    try {
      const brief = "A page that shows a random quote";
      const project = await client.createProject({
        name: "Inbox reads",
        goal: goalFromBrief(brief),
        brief,
        intake: true,
      });
      await rt.intake.inFlight(project.id);
      const me = await client.me();
      const spy = vi.spyOn(rt, "startCheck");
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.projectId === project.id && r.status === "open",
      );
      expect(card?.planTasks?.length).toBeGreaterThan(0);
      expect(spy.mock.calls.filter(([id]) => id === project.id)).toHaveLength(1);
      spy.mockRestore();
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  });
});

/**
 * w8f-start-money, wave 8 (W8e-left-8; the session lead's decision (b) of 2026-11-30, ADR 0118
 * amended 2026-11-30): before any start the person knows what the month's cap does to it. A start
 * that names a budget, or is measured at the project's, is refused above what is left of the cap
 * in one sentence; a start that names none is not refused, and is told before it starts that the
 * cap pauses its work there: in the start check asked without a budget, in POST /sessions' answer
 * for an API caller, and on the phone's row. Through the UI's client.
 */
describe("w8f-start-money, wave 8: the month's cap before every start (W8e-left-8)", () => {
  const PAUSE =
    "This month's cap has $1.60 left: the work pauses there until you raise the cap or the month ends.";
  const REFUSED =
    "That is more than what is left of your monthly cap ($1.60). Give the session less, or raise the cap in Settings.";
  const refusal = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: unknown) => (e instanceof ApiError ? e.message : String(e)),
    );

  it("a start that names no budget: the start check without a budget, POST /sessions' answer and the phone's plain start row say the cap pauses the work; none is refused", async () => {
    const { rt, client } = await composeWithRolePlayer(
      {},
      {
        remote: { enabled: true, pollMs: 3_600_000, heartbeatMs: 3_600_000, deviceName: "J's PC" },
      },
    );
    try {
      const agentId = rt.agent.id;
      const made = async (name: string) => {
        const project = await client.createProject({ name, goal: "Stay in the cap" });
        await client.createTask(project.id, {
          title: `Write the note of ${name}`,
          outcome: "the note is written",
          acceptanceCriteria: [],
          riskTier: 0,
          priority: "medium",
          status: "ready",
          budgetUsdMicro: 0,
        });
        return project;
      };
      const api = await made("Paused by the cap");
      const phoneProject = await made("Paused on the phone");
      // $1.60 left of the month; the project's session budget is above.
      await setMonthlyCapUsd(client, 1.6);
      const asked = await client.startCheck(api.id);
      expect(asked.monthPause).toBe(PAUSE);
      expect(asked.blocked).toBeNull();
      // Asked with a budget (the Start dialog always sends one) there is no pause sentence: a
      // budget within what is left runs, a larger one is refused (the next case).
      expect(
        (await client.startCheck(api.id, { budgetUsdMicro: 1_000_000 })).monthPause,
      ).toBeNull();
      const started = await client.startSession({ agentId, projectId: api.id, trigger: "manual" });
      expect(started.result).toBe("started");
      expect(started.monthPause).toBe(PAUSE);
      // The phone's plain start row (no budget) is not refused either; its row says the same.
      const phone = await rt.store.device.register({
        owner_human_id: rt.human.id,
        name: "J's phone",
        platform: "android",
        public_key: ["pk-", "P".repeat(40)].join(""), // not-a-secret
        kind: "phone",
      });
      const row = await rt.store.remoteCommand.enqueue({
        device_id: phone.id,
        target: "pc",
        command: "start",
        params: { projectId: phoneProject.id } as never,
      });
      await rt.remote.watcher?.drain();
      const done = await rt.store.remoteCommand.mustGet(row.id);
      expect(done.status, JSON.stringify(done.result)).toBe("done");
      expect((done.result as { monthPause?: string }).monthPause).toBe(PAUSE);
      // Under the cap, no sentence: the project's budget fits what is left.
      await setMonthlyCapUsd(client, 400);
      expect((await client.startCheck(api.id)).monthPause).toBeNull();
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 90_000);

  it("a start that names a budget or is measured at the project's is refused in one sentence: the Start dialog, chat's start, the phone's own Start and Continue on a budget card", async () => {
    const { rt, client } = await composeWithRolePlayer(
      {},
      {
        remote: { enabled: true, pollMs: 3_600_000, heartbeatMs: 3_600_000, deviceName: "J's PC" },
      },
    );
    try {
      const agentId = rt.agent.id;
      const me = await client.me();
      const project = await client.createProject({ name: "Capped start", goal: "Stay in it" });
      await client.createTask(project.id, {
        title: "Write the note",
        outcome: "the note is written",
        acceptanceCriteria: [],
        riskTier: 0,
        priority: "medium",
        status: "ready",
        budgetUsdMicro: 0,
      });
      await setMonthlyCapUsd(client, 1.6);
      // The Start dialog: its budget (the project's, prefilled) is named.
      expect(
        await refusal(
          client.startSession({
            agentId,
            projectId: project.id,
            trigger: "manual",
            budgetUsdMicro: 5_000_000,
          }),
        ),
      ).toBe(REFUSED);
      // Chat's "start a session": measured at the project's session budget.
      const chat = await client.executeCommands({
        commands: [{ name: "session.start", params: { project: project.id } }],
        source: "ui",
      });
      expect(chat.status).toBe("refused");
      expect(chat.reason).toBe(REFUSED);
      // The phone's own Start (its plan envelope's session.start, no budget named): measured too.
      const phone = await rt.store.device.register({
        owner_human_id: rt.human.id,
        name: "J's phone",
        platform: "android",
        public_key: ["pk-", "Q".repeat(40)].join(""), // not-a-secret
        kind: "phone",
      });
      const row = await rt.store.remoteCommand.enqueue({
        device_id: phone.id,
        target: "pc",
        command: "start",
        params: {
          v: 1,
          kind: "plan",
          plan: [{ name: "session.start", params: { runner: "pc", project: project.id } }],
          wordsUsed: "start a session on my PC",
          clientId: "c-w8f-start-money-1",
          confirmedAt: new Date().toISOString(),
        } as never,
      });
      await rt.remote.watcher?.drain();
      const done = await rt.store.remoteCommand.mustGet(row.id);
      expect(done.status).toBe("failed");
      expect((done.result as { error?: string }).error).toBe(REFUSED);
      // Continue on a budget card: the $2.00 it names is above the $1.60 left.
      const paused = await client.createTask(project.id, {
        title: "Long report",
        outcome: "report.md is written",
        acceptanceCriteria: [],
        riskTier: 0,
        priority: "medium",
        status: "ready",
        budgetUsdMicro: 50_000_000,
      });
      const before = await rt.store.task.mustGet(paused.id);
      const waiting = await rt.store.task.transition(
        before.id,
        before.version,
        "needs_human",
        "paused",
        { agentId },
      );
      const { request } = await fileBudgetStopCard({
        store: rt.store,
        task: waiting,
        session: null,
        humanId: me.id,
        agentId,
        runId: null,
        stop: {
          capUsdMicro: 2_000_000,
          spentUsdMicro: 2_000_000,
          source: "session",
          specialist: "coder",
          stoppedBy: "wrap_up",
        },
        handoff: { stopped: "Half of it.", leftToDo: ["The rest"], stoppedBy: "wrap_up" },
        now: new Date().toISOString(),
      });
      await client.answerRequest(request.id, {
        version: request.version,
        answer: "Continue ($2.00 more)",
      });
      await rt.syncApprovals();
      const answered = (await client.inbox(me.id)).requests.find((r) => r.id === request.id);
      expect(answered?.outcome).toBe(
        'Gave "Long report" $2.00 more: no session started, as it needs more than what is left of your monthly cap ($1.60).',
      );
      expect(await client.sessions({ projectId: project.id })).toEqual([]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 90_000);
});

/**
 * w8f-start-money, wave 8 (W8e-left-94): GET /projects/:id/start-check and POST /sessions read
 * the ready tasks another Forerunner's fresh line holds from the status board's last read (no
 * GitHub call): not counted or priced; with nothing else to run, the held sentence and no Start.
 */
describe("w8f-start-money, wave 8: the start check leaves out what another Forerunner works on (W8e-left-94)", () => {
  it("GET /projects/:id/start-check prices only the free task, and names a held only task with no Start; POST /sessions refuses in the same sentence", async () => {
    const { rt, client } = await composeWithRolePlayer(
      {},
      { gitHost: new MemoryGitHost(), startServices: false },
    );
    try {
      const held = "Write the about page in about.md";
      const free = "Write the contact page in contact.md";
      const now = rt.clock.now();
      const at = (m: number) => new Date(now - m * 60_000).toISOString();
      const made = async (name: string, titles: string[]) => {
        const project = await client.createProject({ name, goal: "Team pages" });
        for (const title of titles)
          await client.createTask(project.id, {
            title,
            outcome: `${title} is done`,
            acceptanceCriteria: [],
            riskTier: 0,
            priority: "medium",
            status: "ready",
            budgetUsdMicro: 0,
          });
        // ada's Forerunner announced it works on about.md (the board's last read, as GitHub
        // gave it two minutes ago).
        const announced = [
          {
            login: "ada",
            kind: "working" as const,
            title: held,
            files: ["about.md"],
            seenAt: at(2),
            // A Working on now line holds its files until its time runs out (half an hour on).
            until: at(-30),
            flagged: false,
          },
        ];
        const record = join(rt.dirs.data, "projects", project.id, "status-issue.json");
        mkdirSync(join(record, ".."), { recursive: true });
        writeFileSync(
          record,
          JSON.stringify({ lastRead: { at: at(1), issue: 1, writers: [], announced, merged: [] } }),
        );
        return project;
      };
      const both = await made("Team pages", [held, free]);
      const mixed = await client.startCheck(both.id);
      expect(mixed.ready).toBe(1);
      expect(mixed.runnable.map((t) => t.title)).toEqual([free]);
      expect(mixed.blocked).toBeNull();
      const onlyHeld = await made("About page", [held]);
      const said = `"${held}" waits while ada's Forerunner works on it.`;
      const only = await client.startCheck(onlyHeld.id);
      expect(only.ready).toBe(0);
      expect(only.runnable).toEqual([]);
      expect(only.blocked).toEqual({
        kind: "nothing_runnable",
        sentence: said,
        action: null,
        holds: "others",
      });
      const refused = await client
        .startSession({ agentId: rt.agent.id, projectId: onlyHeld.id, trigger: "manual" })
        .then(
          () => null,
          (e: unknown) => (e instanceof ApiError ? e.message : String(e)),
        );
      expect(refused).toBe(said);
      expect(await client.sessions({ projectId: onlyHeld.id })).toEqual([]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  });
});

/**
 * w8f-start-money, wave 8 (W8e-left-12): Settings' "When work is ready" row says what turning
 * "Start a session by itself" on does to the tasks ready now (they wait for the person's Start),
 * as its yes card does; before, the row promised a start for "work you made ready".
 */
describe("w8f-start-money, wave 8: the 'When work is ready' row says the tasks ready now wait (W8e-left-12)", () => {
  it("GET /settings: the project's row description, exact text", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const project = await client.createProject({ name: "Quote page", goal: "A page" });
      const row = (await client.settings()).find(
        (s) => s.key === "project.start_by_itself" && s.scopeId === project.id,
      );
      expect(row?.description).toBe(
        "Wait for my Start (the default), or Start a session by itself when work you make ready on Quote page can run; tasks already ready wait for your Start, and nothing starts in your quiet hours or while sessions are stopped",
      );
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  });
});

/**
 * w8f-start-money, wave 8 (W8e-left-11; W8b-left-27's never-cut line "a start line whose working
 * estimate differs from the card's either matches it or says it changed"): with a learned
 * estimate (a first session taught the coder's ratio), the plan card's figure from GET /inbox and
 * the session's start line ("It promised 2 tasks, about $X.") from GET /sessions/:id/events
 * are one figure; a start line that repriced silently fails here.
 */
describe("w8f-start-money, wave 8: the start line's figure is the plan card's (W8e-left-11)", () => {
  it("learned estimate: Approve and start's start line reads 'It promised N tasks, about $X.' with the plan card's tasks and figure as the card shows them, read through GET /inbox and GET /sessions/:id/events (w8g-start-money, W8f-left-24)", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const agentId = rt.agent.id;
      // A first session teaches the coder's ratio: the estimate is learned from then on.
      const first = await client.createProject({ name: "Teach", goal: "One page" });
      await client.createTask(first.id, {
        title: "Write the header in header.html",
        outcome: "header.html is written",
        acceptanceCriteria: ["header.html exists"],
        riskTier: 0,
        priority: "medium",
        status: "ready",
        budgetUsdMicro: 0,
      });
      const taught = await client.startSession({ agentId, projectId: first.id, trigger: "manual" });
      const taughtId = taught.session?.id ?? "";
      const end = Date.now() + 60_000;
      while ((await client.session(taughtId)).status === "running") {
        if (Date.now() > end) throw new Error("the teaching session did not end in 60 s");
        await new Promise((r) => setTimeout(r, 50));
      }
      await settleSessions(rt);
      // Learned from the first session's run (its ratio), no longer the registry's default.
      expect(["learned", "calibrated"]).toContain(
        rt.estimates.estimate({
          specialist: "coder",
          risk_tier: 1,
          outcome: "a page is written",
          acceptance_criteria: ["it exists"],
        }).basis,
      );
      const brief = "A page that shows a random quote";
      const project = await client.createProject({
        name: "Quote learned",
        goal: goalFromBrief(brief),
        brief,
        intake: true,
      });
      await rt.intake.inFlight(project.id);
      const me = await client.me();
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.projectId === project.id && r.status === "open",
      );
      if (!card?.planTasks) throw new Error("no plan card");
      // w8g-start-money (W8f-left-24, never cut): the card's figure as the person reads it on the
      // card (`intakeCardTotal`, the IntakeCard's own rule: the rows' figures, each rounded to the
      // cent, added up), never the payload's numbers.
      const shown = intakeCardOf(card.changeCard);
      if (!shown) throw new Error("no plan card view");
      const onCard = intakeCardTotal(shown, card.planTasks);
      expect(onCard.shownUsdMicro).toBeGreaterThan(0);
      expect(onCard.totalWords).toBe(
        `About ${formatUsd(onCard.shownUsdMicro)} for the ${onCard.agentTasks} tasks.`,
      );
      await client.answerRequest(card.id, { version: card.version, answer: "Approve and start" });
      await settleSessions(rt);
      const sessions = (await rt.store.session.forProject(project.id)).filter(
        (x) => !isIntakeSession(x),
      );
      expect(sessions).toHaveLength(1);
      // The start line as the session page shows it (GET /sessions/:id/events, its text): the
      // card's tasks and the card's figure, exact. The code never reprices between the card and
      // the start (the 'changed' branch is gone: no such sentence exists), so a start line whose
      // figure differs from the card's fails here.
      const events = await client.sessionEvents(sessions[0]?.id ?? "");
      const startLine = events.filter((e) => e.type === "session.promised").map((e) => e.text);
      expect(startLine).toEqual([
        `It promised ${onCard.agentTasks} tasks, about ${formatUsd(onCard.shownUsdMicro)}.`,
      ]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

/**
 * fixup-w8f-start-money, wave 8 (W8e-left-8; the session lead's decision (b) of 2026-11-30, ADR
 * 0118 amended 2026-11-30): the stopped bar's Continue where it stopped starts its sessions with
 * no budget. GET /kill says, before the press, the month's cap sentence for the projects it would
 * start, through the UI's client; Continue's own start (POST /sessions without a budget) answers
 * the same sentence and is not refused. Before, nothing was said and a session started above
 * what was left (the review of w8f-start-money, bench walk step 2).
 */
describe("fixup-w8f-start-money, wave 8: GET /kill says the month's cap before Continue where it stopped (W8e-left-8)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  const PAUSE =
    "This month's cap has $1.60 left: the work pauses there until you raise the cap or the month ends.";

  async function compose(home: string) {
    const env = { FORERUNNER_HOME: home };
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const provider = new ScriptedProvider([WAITING_CALL, WAITING_CALL, WAITING_CALL], clock);
    const rt = await composeRuntime({
      env,
      dirs: appDirs({ env }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: new AcceptingCriticProvider(provider),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
    });
    const { app, token } = createDaemonApp(rt);
    const client = createClient(
      {
        baseUrl: "http://daemon.test",
        token,
        source: "env",
        installId: null,
        platform: null,
        shellVersion: null,
      },
      (input, init) => Promise.resolve(app.request(input, init)),
    );
    return { rt, client, provider };
  }

  it("GET /kill names the project Stop all stopped and says the cap pauses its work before Continue; Continue's start answers the same and is not refused; with room left nothing is said", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8f-kill-"));
    homes.push(home);
    const { rt, client, provider } = await compose(home);
    try {
      const agentId = rt.agent.id;
      const project = (name: string) =>
        client.createProject({ name, goal: "Two pages", autonomyLevel: 2 });
      const a = await project("Stopped work");
      const b = await project("Other work");
      for (const p of [a, b])
        await client.createTask(p.id, {
          title: `Write ${p.name}.html`,
          outcome: "the page exists",
          riskTier: 0,
        });
      // Sessions run: nothing is said while sessions are allowed.
      expect(await client.killState()).toEqual({
        killActive: false,
        stoppedProjects: [],
        monthPause: null,
      });
      const runOnA = async () => {
        const calls = provider.calls.length;
        const started = await client.startSession({ agentId, projectId: a.id });
        const id = started.session?.id ?? "";
        await eventually(
          async () => provider.calls.length > calls,
          "the stopped project's run",
          async () => `session ${(await client.session(id)).status}`,
          10_000,
        );
        return id;
      };
      const stopAll = async (id: string) => {
        await client.kill({ scope: "all", reason: "stop all from the UI" });
        await eventually(
          async () => (await client.session(id)).stopReason === "stop_all",
          "the session to end by Stop all",
          async () => `session ${(await client.session(id)).status}`,
          10_000,
        );
      };
      await stopAll(await runOnA());
      // Room left this month: the bar says nothing of the cap.
      expect(await client.killState()).toEqual({
        killActive: true,
        stoppedProjects: [a.id],
        monthPause: null,
      });
      // $1.60 left of the month; the project's session budget is above.
      await setMonthlyCapUsd(client, 1.6);
      expect(await client.killState()).toEqual({
        killActive: true,
        stoppedProjects: [a.id],
        monthPause: PAUSE,
      });
      // Continue where it stopped, as the bar sends it: the resume names the project, then its
      // start names no budget: it starts, and its answer says the same sentence.
      expect((await client.resume()).stoppedProjects).toEqual([a.id]);
      const check = await client.startCheck(a.id);
      expect(check.blocked).toBeNull();
      expect(check.monthPause).toBe(PAUSE);
      const calls = provider.calls.length;
      const started = await client.startSession({
        agentId,
        projectId: a.id,
        trigger: "manual",
        reason: "continue where it stopped",
      });
      expect(started.result).toBe("started");
      expect(started.monthPause).toBe(PAUSE);
      await eventually(
        async () => provider.calls.length > calls,
        "Continue's run",
        async () => `session ${(await client.session(started.session?.id ?? "")).status}`,
        10_000,
      );
      // Sessions allowed again: GET /kill says nothing.
      expect(await client.killState()).toEqual({
        killActive: false,
        stoppedProjects: [],
        monthPause: null,
      });
      await stopAll(started.session?.id ?? "");
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 90_000);
});

/**
 * fixup-w8f-start-money, wave 8 (W8e-left-9, the review of w8f-start-money): GET /projects/:id's
 * status line and GET /projects/:id/summary's Next say a kept start the month's cap refused at its
 * time in words computed when read, through the UI's client: the figure left now; once the person
 * raises the cap in Settings, no line and a Next with no figure; the next start clears both.
 * Before, the words were stored at the reset and kept their old figure. The wake that records the
 * fact is the composed case in packages/runtime/test/start-gate.test.ts; the fact is seeded here.
 */
describe("fixup-w8f-start-money, wave 8: a missed kept start's line and Next are true when read (W8e-left-9)", () => {
  it("GET /projects/:id and /summary name what is left now; raised in Settings, the line goes and Next keeps the fact with no figure; the next start clears it", async () => {
    const { rt, client } = await composeWithRolePlayer({}, {});
    try {
      const agentId = rt.agent.id;
      const project = await client.createProject({ name: "Missed start", goal: "Stay in the cap" });
      await client.createTask(project.id, {
        title: "Write the note",
        outcome: "the note is written",
        acceptanceCriteria: [],
        riskTier: 0,
        priority: "medium",
        status: "ready",
        budgetUsdMicro: 0,
      });
      // $1.60 left (a $1.60 cap); the Start kept for 10:02 had a $4.00 budget.
      await setMonthlyCapUsd(client, 1.6);
      const at = "2026-10-31T09:02:00.000Z";
      await noteStartMissed(rt.store, project.id, {
        at,
        continuation: false,
        budgetUsdMicro: 4_000_000,
      });
      const tz = rt.human.timezone;
      const when = clockTime(at, tz, Date.now());
      // w8g-start-money (W8f-left-26): the line says what to do (its own case below); the
      // figure left now is Next's.
      expect((await client.project(project.id)).statusLine?.text).toBe(
        `Not started at ${when}: raise this month's cap in Settings`,
      );
      expect((await client.projectSummary(project.id)).next?.[0]).toBe(
        `Your Start at ${when} did not run: this month's cap has $1.60 left, below its $4.00 budget.`,
      );
      // Raised as Settings raises it: this computer's OK.
      const raise = await client.executeCommands({
        commands: [{ name: "budget.set", params: { scope: "month", amountUsd: 80 } }],
        source: "ui",
      });
      expect(raise.status).toBe("pending");
      expect(
        (await client.confirmCommand(raise.pendingId ?? "", { answer: "device" })).status,
      ).toBe("done");
      const card = await client.project(project.id);
      expect(card.statusLine?.text).not.toContain("Not started");
      const next = (await client.projectSummary(project.id)).next;
      expect(next?.[0]).toBe(
        `Your Start at ${when} did not run: the month's cap had too little left then.`,
      );
      expect(JSON.stringify(next)).not.toContain("$1.60");
      // The next start of the project clears it.
      const started = await client.startSession({
        agentId,
        projectId: project.id,
        trigger: "manual",
      });
      expect(started.result).toBe("started");
      await settleSessions(rt);
      expect((await client.projectSummary(project.id)).next?.join(" ") ?? "").not.toContain(
        "did not run",
      );
      expect((await client.project(project.id)).statusLine?.text ?? "").not.toContain(
        "Not started",
      );
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 90_000);
});

// w8g-start-money, wave 8 (W8f-left-25): a stopped project whose Continue where it stopped is kept
// for a Claude credential's reset ("Start at 09:30"), with this month's cap below its session
// budget: GET /kill says, before the press, when and on what condition it starts (the kept
// answer's words with the cap's condition); Continue's own start (POST /sessions, no budget) is
// kept and its answer says the condition again. Before, GET /kill said nothing for it (its kept
// start is measured at its time, not paused) and the person learned it only after the reset.
describe("w8g-start-money, wave 8: the stopped bar says a kept Continue's money condition before the press (W8f-left-25)", () => {
  // w8i-redo-tests (W8g-sm2-tmpdir): the case's home is removed after it whatever happened in it
  // (a close that throws included); before, the case's own finally removed it only after a close
  // that worked.
  const homes: string[] = [];
  afterEach(() => {
    const done = homes.splice(0);
    removeHomes(done);
    for (const home of done) expect(existsSync(home), `${home} is left`).toBe(false);
  });
  it("GET /kill: 'Continue starts Kept page at 09:30 if this month's cap has $5.00 left ($2.40 now).' (w8g-start-tail, W8g-sm2-monthkept: what Continue does, at most 100 characters); Continue's start is kept with 'It starts then only if ...'; with the cap raised nothing is said", async () => {
    const key = ["sk-ant-api03-", "keptcontinue", "8".repeat(40)].join(""); // not-a-secret
    const clock = new SimulatedClock("2026-11-09T08:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8g-kept-continue-"));
    homes.push(home);
    const model = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0" },
        new ModelCallLog({ file: join(home, "model-calls.jsonl") }),
      ),
    );
    const standIn = messagesApiStandIn({ model, clock, answerFor: keyRule({}) });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault({ anthropic_api_key: key }),
      fetchImpl: standInFetch(standIn, {
        fallback: async () => new Response("not here", { status: 404 }),
      }),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    const { app, token } = createDaemonApp(rt);
    const client = createClient(
      {
        baseUrl: "http://daemon.test",
        token,
        source: "env",
        installId: null,
        platform: null,
        shellVersion: null,
      },
      (input, init) => Promise.resolve(app.request(input, init)),
    );
    try {
      const agentId = rt.agent.id;
      const project = await client.createProject({ name: "Kept page", goal: "A page" });
      await client.createTask(project.id, {
        title: "Write the kept page",
        outcome: "The page is written",
        acceptanceCriteria: ["it is written"],
        priority: "medium",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 0,
        specialist: "coder",
        riskTier: 0,
      });
      // A session of the project ran and Stop all ended it (the kill switch's own record).
      const session = await rt.store.session.insert({
        agent_id: agentId,
        project_id: project.id,
        trigger: "manual",
        plan: {},
        budget_cap_usd_micro: 5_000_000,
        step_cap: 10,
        spent_usd_micro: 0,
        steps: 0,
      } as never);
      rt.kill.register({
        agentId,
        sessionId: session.id,
        controller: new AbortController(),
        label: "run",
      } as never);
      await client.kill({ scope: "all", reason: "stop all from the UI" });
      // The only key rests until 08:30 UTC (09:30 in Zurich): Continue's start is kept for then.
      const src = (await rt.store.billingSource.list({} as never, { limit: 20 })).find(
        (s) => s.kind === "api_key",
      );
      if (!src) throw new Error("no api_key source");
      await rt.store.billingSource.patch(src.id, {
        limits: { ...src.limits, restingUntil: "2026-11-09T08:30:00Z" },
      });
      // Room this month: nothing is said.
      expect(await client.killState()).toEqual({
        killActive: true,
        stoppedProjects: [project.id],
        monthPause: null,
      });
      // $2.40 left of the month; the project's session budget is $5.00.
      await setMonthlyCapUsd(client, 2.4);
      // w8g-start-tail (W8g-sm2-monthkept, never cut): the bar's sentence says what Continue does
      // (Allow sessions again starts nothing), within design section 5's 100 characters. Before:
      // 'A session of Kept page starts at 09:30 only if ...' (108), a start stated as a fact.
      const bar = await client.killState();
      expect(bar).toEqual({
        killActive: true,
        stoppedProjects: [project.id],
        monthPause:
          "Continue starts Kept page at 09:30 if this month's cap has $5.00 left ($2.40 now).",
      });
      expect(bar.monthPause?.length).toBeLessThanOrEqual(100);
      // Continue where it stopped, as the bar sends it: the resume, then a start with no budget.
      expect((await client.resume()).stoppedProjects).toEqual([project.id]);
      expect((await client.startCheck(project.id)).blocked?.startLabel).toBe("Start at 09:30");
      const kept = await client.startSession({
        agentId,
        projectId: project.id,
        trigger: "manual",
        reason: "continue where it stopped",
      });
      expect(kept).toMatchObject({
        result: "kept",
        session: null,
        sentence: "A session of Kept page starts at 09:30.",
        monthPause:
          "It starts then only if this month's cap has its $5.00 budget left ($2.40 now).",
      });
      // Stopped again with the cap raised to $64: the bar says nothing of the cap.
      await client.kill({ scope: "all", reason: "stop all from the UI" });
      await setMonthlyCapUsd(client, 64, rt);
      expect((await client.killState()).monthPause).toBeNull();
    } finally {
      await rt.kill.stop("all", "test over", { by: "you", freeze: false }).catch(() => undefined);
      // w8g-start-tail: the case's home is removed (the review of w8g-start-money saw it left),
      // by the describe's afterEach.
      await rt.close();
    }
  }, 120_000);
});

// w8g-start-money, wave 8 (W8f-left-26): the missed-start line says what to do, with the
// project line's Open Settings (design section 5 rule 8), and it no longer hides a Stuck task:
// with a failed task holding another, the line is the Stuck line and Next keeps the missed fact
// first. Through the UI's client; the fake daemon computes the same (start-money-w8g.test.tsx).
describe("w8g-start-money, wave 8: the missed-start line says what to do and never hides Stuck (W8f-left-26)", () => {
  it("GET /projects/:id: 'Not started at HH:MM: raise this month's cap in Settings' with Open Settings; with a failed task another waits on, the Stuck line, and Next still says the missed fact first", async () => {
    const { rt, client } = await composeWithRolePlayer({}, {});
    try {
      const project = await client.createProject({ name: "Missed and stuck", goal: "A page" });
      const first = await client.createTask(project.id, {
        title: "Write the header",
        outcome: "the header is written",
        acceptanceCriteria: [],
        riskTier: 0,
        priority: "medium",
        status: "ready",
        budgetUsdMicro: 0,
      });
      await setMonthlyCapUsd(client, 1.6);
      const at = "2026-10-31T09:02:00.000Z";
      await noteStartMissed(rt.store, project.id, {
        at,
        continuation: false,
        budgetUsdMicro: 4_000_000,
      });
      const when = clockTime(at, rt.human.timezone, Date.now());
      const missedNext = `Your Start at ${when} did not run: this month's cap has $1.60 left, below its $4.00 budget.`;
      expect((await client.project(project.id)).statusLine).toMatchObject({
        text: `Not started at ${when}: raise this month's cap in Settings`,
        action: { kind: "link", label: "Open Settings", to: "/settings" },
      });
      expect((await client.projectSummary(project.id)).next?.[0]).toBe(missedNext);
      // The first task failed and a second one waits on it: the line is the Stuck line.
      await client.createTask(project.id, {
        title: "Style the header",
        outcome: "the header is styled",
        acceptanceCriteria: [],
        riskTier: 0,
        priority: "medium",
        status: "ready",
        dependsOn: [first.id],
        budgetUsdMicro: 0,
      });
      await rt.store.task.patch(first.id, { status: "failed", reason: "the model call failed" });
      expect((await client.project(project.id)).statusLine?.text).toBe(
        'Stuck: "Write the header" failed; 1 task waits on it',
      );
      expect((await client.projectSummary(project.id)).next?.[0]).toBe(missedNext);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 90_000);
});

// w8g-start-money, wave 8 (W8f-left-29; W8e-left-14's rest): the warning when the start that
// follows an answer could not be made, read where the person reads it (GET /inbox's messages,
// through the UI's client), exact text: at most two sentences, one thing to do, the task's title
// cut as the Tasks row cuts it. The plan case goes the whole way: a plan approved while this
// month's cap is below the project's session budget, so the approval sync's start is refused.
describe("w8g-start-money, wave 8: a start that could not follow an answer is said in two sentences (W8f-left-29)", () => {
  it("GET /inbox: 'The plan you approved for Plan cap could not be started: that is more than what is left of your monthly cap ($1.60). Give the session less, or raise the cap in Settings.'", async () => {
    const { rt, client } = await composeWithRolePlayer({}, {});
    try {
      const project = await client.createProject({
        name: "Plan cap",
        goal: "A page",
        autonomyLevel: 1,
      });
      await client.createTask(project.id, {
        title: "Write the page in index.html",
        outcome: "index.html is written",
        acceptanceCriteria: ["it exists"],
        riskTier: 0,
        priority: "medium",
        status: "ready",
        budgetUsdMicro: 0,
      });
      // Assisted: the session files its plan for the person's approval and runs nothing.
      const started = await client.startSession({
        agentId: rt.agent.id,
        projectId: project.id,
        trigger: "manual",
      });
      expect(started.result).toBe("started");
      await settleSessions(rt);
      const card = (await client.inbox(rt.human.id)).requests.find(
        (r) => r.projectId === project.id && r.status === "open" && r.kind === "approval",
      );
      if (!card) throw new Error("no plan card");
      const approve = card.options.find((o) => /approve/i.test(o)) ?? "";
      expect(approve).not.toBe("");
      // $1.60 left this month; the project's session budget is $5.00.
      await setMonthlyCapUsd(client, 1.6);
      await client.answerRequest(card.id, { version: card.version, answer: approve });
      await rt.syncApprovals();
      await settleSessions(rt);
      const warnings = (await client.inbox(rt.human.id)).messages
        .filter((m) => m.projectId === project.id && m.type === "warning")
        .map((m) => m.body);
      expect(warnings).toEqual([
        "The plan you approved for Plan cap could not be started: that is more than what is left of your monthly cap ($1.60). Give the session less, or raise the cap in Settings.",
      ]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 90_000);

  it("GET /inbox: the follow-up of a late answer names the task cut to 60 characters, in two sentences", async () => {
    const { rt, client } = await composeWithRolePlayer({}, {});
    try {
      const project = await client.createProject({ name: "Late answer", goal: "A repo" });
      const long =
        "Delete the old repository of the club's garden pages after moving every page to the new one";
      const task = await client.createTask(project.id, {
        title: long,
        outcome: "the old repository is gone",
        acceptanceCriteria: [],
        riskTier: 0,
        priority: "medium",
        status: "ready",
        budgetUsdMicro: 0,
      });
      const key = `delete_repo:${"a".repeat(64)}`;
      const row = await rt.store.humanRequest.insert({
        human_id: rt.human.id,
        project_id: project.id,
        task_id: task.id,
        kind: "approval",
        why: "this needs your yes",
        steps: [],
        options: ["yes", "no"],
        blocking: true,
        risk: "high",
        author_agent: rt.agent.id,
        change_card: { key, tool: "delete_repo", actionClass: "destructive" },
      } as never);
      await reportLateStartFailure(
        { store: rt.store, clock: rt.clock, humanId: rt.human.id, agentId: rt.agent.id },
        row.id,
        new Error('The project "Late answer" was removed, so nothing of it runs.'),
      );
      const warnings = (await client.inbox(rt.human.id)).messages
        .filter((m) => m.projectId === project.id && m.type === "warning")
        .map((m) => m.body);
      expect(warnings).toEqual([
        'The follow-up of your answer on "Delete the old repository of the club\'s garden pages after…" could not be started: the project "Late answer" was removed, so nothing of it runs. Start the agent by hand; the task is ready and your answer stands.',
      ]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 90_000);
});

/**
 * w8g-start-tail, wave 8 (W8h-od3-estimate, never cut: money). A task's review the person's
 * laptop could not finish (a limit refused it, or the laptop ended hard while the critic ran)
 * keeps the finished work's result for the review-only pass. The Start dialog priced the task at
 * its review part wherever it was opened. On the person's other computer (one store, its own
 * folders) the work is not there, so the pass cannot prepare it and the specialist runs again:
 * the dialog's estimate and the session's start line were too low for that run (the session
 * budget still held). Now the review part is the price only where the kept work is here and
 * unchanged, as the pass itself checks; elsewhere the task is priced whole. Two homes on one
 * store, each driven through the UI's client; the restart case composes the other computer again.
 */
describe("w8g-start-tail, wave 8: a review kept on your other computer is priced with its rerun (W8h-od3-estimate)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("local project: the laptop that ran the work prices the kept review at its review part; her desk (same store, its own folders) prices the whole task in GET /projects/:id/start-check, also after a restart, and its session's start line says the same figure while the coder runs again", async () => {
    const root = mkdtempSync(join(tmpdir(), "fr-ui-real-w8h-review-here-"));
    homes.push(root);
    const stateUrl = `sqlite:${join(root, "state.sqlite")}`;
    const laptopHome = join(root, "laptop");
    const deskHome = join(root, "desk");
    const composeAt = (home: string, env: Record<string, string> = {}) =>
      composeWithRolePlayer(
        {},
        {
          env: { FORERUNNER_HOME: home, ...env },
          dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
          stateUrl,
          startServices: false,
        },
      );
    const laptop = await composeAt(laptopHome);
    let laptopOpen = true;
    let desk: Awaited<ReturnType<typeof composeAt>> | null = null;
    try {
      const humanId = laptop.rt.human.id;
      const project = await laptop.client.createProject({ name: "Club notes", goal: "Notes" });
      const created = await laptop.client.createTask(project.id, {
        title: "Write the footer in footer.md",
        outcome: "footer.md is written",
        acceptanceCriteria: ["footer.md exists"],
        riskTier: 1,
        priority: "medium",
        status: "ready",
        budgetUsdMicro: 0,
        specialist: "coder",
      });
      const task = await laptop.rt.store.task.mustGet(created.id);
      const estimate = laptop.rt.estimates.estimate({
        specialist: task.specialist,
        risk_tier: task.risk_tier,
        est_cost_usd_micro: task.est_cost_usd_micro,
        budget_usd_micro: task.budget_usd_micro,
        outcome: task.outcome,
        acceptance_criteria: task.acceptance_criteria,
      });
      expect(estimate.reviewUsdMicro).toBeGreaterThan(0);
      expect(estimate.reviewUsdMicro).toBeLessThan(estimate.usdMicro);
      // The laptop's coder wrote footer.md in the project's folder there; the review did not
      // finish, so the run kept its result for the review-only pass.
      const workspace = projectWorkspaceDir(laptop.rt.data.assets.projectsRoot, project.id);
      mkdirSync(workspace, { recursive: true });
      await run(["git", "init", "-b", "main", workspace]);
      writeFileSync(join(workspace, "footer.md"), "Footer\n");
      const session = await laptop.rt.store.session.insert({
        agent_id: laptop.rt.agent.id,
        project_id: project.id,
        trigger: "manual",
        runner: "pc",
        budget_cap_usd_micro: 1_000_000,
      });
      const ran = await laptop.rt.store.run.insert({
        session_id: session.id,
        task_id: task.id,
        specialist: "coder",
        model: "fake",
      });
      await keepPending(laptop.rt.store, ran.id, {
        attempt: task.attempt,
        specialist: "coder",
        summary: "Wrote footer.md.",
        finalReport: "Wrote footer.md.",
        changedFiles: ["footer.md"],
        workHash: workHash(workspace, ["footer.md"]),
      });
      await laptop.rt.store.session.patch(session.id, {
        status: "completed",
        ended_at: laptop.rt.clock.nowIso(),
      } as never);
      const priceOf = async (client: DaemonClient) =>
        (await client.startCheck(project.id)).runnable.map((t) => [t.title, t.estimate.usdMicro]);
      // Here the kept work is in place: only the review is left to pay.
      expect(await priceOf(laptop.client)).toEqual([
        ["Write the footer in footer.md", estimate.reviewUsdMicro],
      ]);
      await settleSessions(laptop.rt);
      await laptop.rt.close();
      laptopOpen = false;

      // Her desk: the same store, its own folders. The work is not here, so the specialist runs
      // again: the task is priced whole (before: its review part).
      desk = await composeAt(deskHome, { FORERUNNER_HUMAN: humanId });
      expect(desk.rt.human.id).toBe(humanId);
      expect(await priceOf(desk.client)).toEqual([
        ["Write the footer in footer.md", estimate.usdMicro],
      ]);
      await settleSessions(desk.rt);
      await desk.rt.close();
      desk = null;
      desk = await composeAt(deskHome, { FORERUNNER_HUMAN: humanId });
      expect(await priceOf(desk.client)).toEqual([
        ["Write the footer in footer.md", estimate.usdMicro],
      ]);
      // Its Start: the coder runs again, and the start line says the dialog's figure.
      const started = await desk.client.startSession({
        agentId: desk.rt.agent.id,
        projectId: project.id,
      });
      await settleSessions(desk.rt);
      expect(desk.specialistCalls.length).toBeGreaterThan(0);
      const events = await desk.client.sessionEvents(started.session?.id ?? "");
      expect(events.filter((e) => e.type === "session.promised").map((e) => e.text)).toEqual([
        `It promised 1 task, about ${formatUsd(estimate.usdMicro)}.`,
      ]);
    } finally {
      if (desk) {
        await settleSessions(desk.rt);
        await desk.rt.close();
      }
      if (laptopOpen) {
        await settleSessions(laptop.rt);
        await laptop.rt.close();
      }
    }
  }, 120_000);
});

// w8i-tests-carried, wave 8 (W8h-st5-ba7, never cut; d1116-budget-all BA-7, validation rule 4):
// the live learner takes a task's sample at its close, the fold after a restart reads each
// finished task once from its final rows. The figures a person reads (the Start dialog's and an
// open plan card's) must be the same before and after the daemon starts again, through every
// way a task closes, opens again and closes once more: done, Redo, done; failed, Try again, done;
// merged on GitHub and read by the watcher; cancelled in the Inbox.
describe("w8i-tests-carried, wave 8: the estimates read live equal the estimates after a restart (W8h-st5-ba7)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  type Composed = Awaited<ReturnType<typeof composeWithRolePlayer>>;
  /**
   * A home the case composes again (a restart), one clock across both, with a plan card and a
   * probe task whose figures the case compares: both are coder work of the default tier, the key
   * the work tasks teach.
   */
  async function world(over: Partial<ComposeOptions> = {}) {
    const work = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-ba7-"));
    homes.push(work);
    const home = join(work, "home");
    mkdirSync(home, { recursive: true });
    const env = { FORERUNNER_HOME: home };
    const clock = new ShiftedClock("2026-12-03T08:00:00Z");
    const compose = () =>
      composeWithRolePlayer(
        {},
        {
          env,
          dirs: appDirs({ env }),
          stateUrl: `sqlite:${join(home, "state.sqlite")}`,
          clock,
          tryIt: false,
          ...over,
        },
      );
    let cur: Composed = await compose();
    const me = await cur.client.me();
    const agentId = (await cur.client.agents())[0]?.id ?? "";
    // The plan card: a brief's plan, left open (a coder task among its tasks).
    const brief = "A small tool that prints a packing list";
    const plans = await cur.client.createProject({
      name: "Packing tool",
      goal: goalFromBrief(brief),
      brief,
      intake: true,
    });
    await cur.rt.intake.inFlight(plans.id);
    // The Start dialog's probe: a coder task on a project no session runs.
    const probe = await cur.client.createProject({ name: "Probe", goal: "Nothing runs here" });
    await cur.client.createTask(probe.id, {
      title: "Write the probe file",
      outcome: "probe.txt holds one line",
      specialist: "coder",
    });
    const figures = async () => {
      const check = await cur.client.startCheck(probe.id);
      const dialog = Object.fromEntries(
        [...check.runnable, ...check.overBudget].map((r) => [r.title, r.estimate.usdMicro]),
      );
      const card = (await cur.client.inbox(me.id)).requests.find(
        (r) => r.projectId === plans.id && r.status === "open",
      );
      if (!card?.planTasks) throw new Error("the plan card is not open");
      const plan = Object.fromEntries(card.planTasks.map((t) => [t.title, t.estimateUsdMicro]));
      return { dialog, plan };
    };
    return {
      me,
      agentId,
      get rt() {
        return cur.rt;
      },
      get client() {
        return cur.client;
      },
      get bench() {
        return cur.bench;
      },
      figures,
      /** The figures read live, then after the daemon starts again on the same home. */
      async sameAfterRestart(what: string) {
        const live = await figures();
        await settleSessions(cur.rt);
        await cur.rt.close();
        cur = await compose();
        expect(await figures(), what).toEqual(live);
        return live;
      },
      /** A Start on the project, as the dialog's Start sends it; waits for the session's end. */
      async runSession(projectId: string) {
        const started = await cur.client.startSession({ agentId, projectId });
        const id = started.session?.id ?? "";
        expect(id, JSON.stringify(started)).not.toBe("");
        await eventually(
          async () => !["running", "paused"].includes((await cur.client.session(id)).status),
          "the session to end (60 s)",
          async () =>
            (await cur.client.tasks(projectId)).map((t) => `${t.title}=${t.status}`).join(", "),
          60_000,
        );
        await settleSessions(cur.rt);
      },
      async close() {
        await settleSessions(cur.rt);
        await cur.rt.close();
      },
    };
  }
  const statusOf = async (client: DaemonClient, projectId: string, taskId: string) =>
    (await client.tasks(projectId)).find((t) => t.id === taskId)?.status;

  it("(a) done, Redo, done: the Start dialog's and the plan card's figures are the same before and after each restart", async () => {
    const w = await world();
    try {
      const project = await w.client.createProject({ name: "Notes", goal: "Notes in files" });
      const a = await w.client.createTask(project.id, {
        title: "Write notes/a.txt with one line",
        outcome: "notes/a.txt holds one line",
        specialist: "coder",
      });
      const before = await w.figures();
      await w.runSession(project.id);
      expect(await statusOf(w.client, project.id, a.id)).toBe("done");
      const done = await w.sameAfterRestart("after the task is done");
      // The figures read what the task taught (else the comparison would prove nothing).
      expect(done.dialog).not.toEqual(before.dialog);
      expect(done.plan).not.toEqual(before.plan);

      // Redo: the task is ready again; what it taught is no sample until it closes again.
      const row = (await w.client.tasks(project.id)).find((t) => t.id === a.id);
      await w.client.taskAction(a.id, { version: row?.version ?? 0, action: "redo" });
      expect(await statusOf(w.client, project.id, a.id)).toBe("ready");
      await w.sameAfterRestart("after Redo, before it runs again");

      await w.runSession(project.id);
      expect(await statusOf(w.client, project.id, a.id)).toBe("done");
      await w.sameAfterRestart("after it is done again");
    } finally {
      await w.close();
    }
  }, 240_000);

  /** The task's open card in the Inbox, answered with the option string the card shows. */
  const answerCard = async (
    w: Awaited<ReturnType<typeof world>>,
    projectId: string,
    taskId: string,
    label: string,
  ) => {
    const card = (await w.client.inbox(w.me.id)).requests.find(
      (r) => r.projectId === projectId && r.taskId === taskId && r.status === "open",
    );
    const choice = card?.choices?.find((c) => c.label === label)?.label;
    expect(choice, JSON.stringify(card?.choices ?? card)).toBe(label);
    return w.client.answerRequest(card?.id ?? "", {
      version: card?.version ?? 0,
      answer: choice ?? "",
    });
  };

  it("(b) failed, Try again (the Inbox), done: the figures are the same before and after each restart, for a task that failed its tries and one whose model call failed", async () => {
    const w = await world();
    try {
      const project = await w.client.createProject({ name: "Lists", goal: "Lists in files" });
      const b = await w.client.createTask(project.id, {
        title: "Write lists/b.txt with one line",
        outcome: "lists/b.txt holds one line",
        specialist: "coder",
      });
      // Its specialist reports it could not do the work, every try of this session: '"..."
      // failed twice' waits for the person's decision.
      w.bench.fail = ["lists/b.txt"];
      await w.runSession(project.id);
      w.bench.fail = [];
      expect(await statusOf(w.client, project.id, b.id)).toBe("needs_human");
      await w.sameAfterRestart("after it failed its tries");

      const tried = await answerCard(w, project.id, b.id, "Try again");
      expect(tried.outcome).toBe(
        'Trying "Write lists/b.txt with one line" again: it runs at your next Start.',
      );
      expect(await statusOf(w.client, project.id, b.id)).toBe("ready");
      await w.sameAfterRestart("after Try again, before it runs again");

      await w.runSession(project.id);
      expect(await statusOf(w.client, project.id, b.id)).toBe("done");
      await w.sameAfterRestart("after it is done");

      // Its model call fails ("Claude did not answer"): the task is failed, a finished status.
      const e = await w.client.createTask(project.id, {
        title: "Write lists/e.txt with one line",
        outcome: "lists/e.txt holds one line",
        specialist: "coder",
      });
      w.bench.fail = ["lists/e.txt"];
      w.bench.failMode = "error";
      await w.runSession(project.id);
      w.bench.fail = [];
      w.bench.failMode = "report";
      expect(await statusOf(w.client, project.id, e.id)).toBe("failed");
      await w.sameAfterRestart("after its model call failed");
      await answerCard(w, project.id, e.id, "Try again");
      expect(await statusOf(w.client, project.id, e.id)).toBe("ready");
      await w.sameAfterRestart("after Try again on the failed task");
      await w.runSession(project.id);
      expect(await statusOf(w.client, project.id, e.id)).toBe("done");
      await w.sameAfterRestart("after the failed task is done");
    } finally {
      await w.close();
    }
  }, 240_000);

  it("(d) failed its tries, then cancelled in the Inbox: the figures are the same before and after each restart", async () => {
    const w = await world();
    try {
      const project = await w.client.createProject({ name: "Labels", goal: "Labels in files" });
      const c = await w.client.createTask(project.id, {
        title: "Write labels/c.txt with one line",
        outcome: "labels/c.txt holds one line",
        specialist: "coder",
      });
      const before = await w.figures();
      w.bench.fail = ["labels/c.txt"];
      await w.runSession(project.id);
      w.bench.fail = [];
      expect(await statusOf(w.client, project.id, c.id)).toBe("needs_human");
      await w.sameAfterRestart("after it failed its tries");

      const cancelled = await answerCard(w, project.id, c.id, "Cancel task");
      expect(cancelled.outcome).toBe('"Write labels/c.txt with one line" was cancelled.');
      expect(await statusOf(w.client, project.id, c.id)).toBe("cancelled");
      const after = await w.sameAfterRestart("after it was cancelled in the Inbox");
      // Closed outside a session, its tries teach the estimates (else nothing was compared).
      expect(after.dialog).not.toEqual(before.dialog);
    } finally {
      await w.close();
    }
  }, 240_000);

  it("(c) done with its pull request, then merged on GitHub and read by the watcher: the figures are the same before and after each restart", async () => {
    const root = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-ba7-host-"));
    homes.push(root);
    const clock = new SystemClock();
    const host = await FakeGitHost.start({ rootDir: join(root, "host"), clock });
    try {
      host.createUser({ login: "alice", name: "Alice", email: "alice@example.test" });
      await host.createRepo({
        owner: "alice",
        name: "kites",
        private: true,
        defaultBranch: "main",
        initialFiles: { "README.md": "# kites\n" },
      });
      const REPO = { owner: "alice", name: "kites" };
      const token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
      const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock });
      const vault = new MemoryVault();
      await vault.set(SECRET_NAMES.github, token);
      const w = await world({
        gitHost: github,
        vault,
        // The watcher's poll is driven by the case (pollOnce), never by the clock.
        githostWatch: { enabled: true, pollMs: 86_400_000 },
        config: {
          version: 1,
          profile: "default",
          timezone: "UTC",
          githubApiBase: host.baseUrl,
          anthropicApiBase: "http://an.test",
          repos: [],
          credentials: { github: true, anthropic: false, anthropicSubscription: false },
          stateUrl: "sqlite::memory:",
        },
      });
      try {
        const project = await youPressMerge(
          w.rt,
          await w.client.createProject({
            name: "Kite club",
            goal: "The club's pages",
            repos: ["alice/kites"],
          }),
        );
        const k = await w.client.createTask(project.id, {
          title: "Write kite/club.txt with one line",
          outcome: "kite/club.txt holds one line",
          specialist: "coder",
        });
        const before = await w.figures();
        await w.runSession(project.id);
        const row = await w.rt.store.task.mustGet(k.id);
        expect(row.status).toBe("done");
        const pr = Number(/\/pull\/(\d+)/.exec(row.pr_url ?? "")?.[1]);
        expect(pr, row.pr_url ?? "no pull request").toBeGreaterThan(0);
        const waiting = await w.sameAfterRestart("after it is done, its pull request waiting");
        expect(waiting.dialog).not.toEqual(before.dialog);

        // The person merges it on GitHub; the watcher's next poll reads it, with no session.
        expect((await github.mergePullRequest(REPO, pr, { method: "merge" })).merged).toBe(true);
        await w.rt.githostWatcher?.pollOnce();
        await host.settle();
        await w.sameAfterRestart("after the watcher read the merge");
        expect(await w.client.sessions({ projectId: project.id })).toHaveLength(1);
      } finally {
        await w.close();
      }
    } finally {
      await host.stop();
    }
  }, 240_000);
});

// w8i-carried-minor, wave 8 (W8i-tc-estlag, never cut: money figures that can lag). The live
// estimates were refreshed before the Start dialog, the plan card, every start check and a
// session's start (w8i-tests-carried), but GET /costs/estimates (Settings' Performance view of how
// close the estimates came) read the model as it stood: after a Redo it still counted the task's
// sample that the Start dialog no longer used, until some other screen refreshed it.
describe("w8i-carried-minor, wave 8: every reader of the estimates reads them as the Start dialog does (W8i-tc-estlag)", () => {
  it("after a Redo, GET /costs/estimates no longer counts the task's sample, before any other screen is read; after it is done again it counts it once", async () => {
    const { rt, client } = await composeWithRolePlayer({}, { tryIt: false });
    try {
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await client.createProject({ name: "Notes", goal: "Notes in files" });
      const a = await client.createTask(project.id, {
        title: "Write notes/a.txt with one line",
        outcome: "notes/a.txt holds one line",
        specialist: "coder",
      });
      const run = async () => {
        const started = await client.startSession({ agentId, projectId: project.id });
        const id = started.session?.id ?? "";
        expect(id, JSON.stringify(started)).not.toBe("");
        await eventually(
          async () => !["running", "paused"].includes((await client.session(id)).status),
          "the session to end (60 s)",
          async () =>
            (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", "),
          60_000,
        );
        await settleSessions(rt);
      };
      const samplesOf = async () => {
        const view = await client.costEstimates();
        return {
          overall: view.overall.samples,
          ofA: view.recent.filter((s) => s.task_id === a.id).length,
        };
      };
      await run();
      expect((await client.tasks(project.id)).find((t) => t.id === a.id)?.status).toBe("done");
      const done = await samplesOf();
      expect(done.ofA).toBe(1);
      // Redo: the task is ready again; no other screen is read before GET /costs/estimates.
      const row = (await client.tasks(project.id)).find((t) => t.id === a.id);
      await client.taskAction(a.id, { version: row?.version ?? 0, action: "redo" });
      // Before: { overall: done.overall, ofA: 1 } until the Start dialog or a plan card was read.
      expect(await samplesOf()).toEqual({ overall: done.overall - 1, ofA: 0 });
      await run();
      expect(await samplesOf()).toEqual(done);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 180_000);

  // fixup-w8i-carried-minor (review of 83739a81, blocking 1): chat's start warning after a Redo.
  // The warning reads the estimates through the start gate's check (which folds them) and then
  // folds them itself, so it says what the Start dialog says. The case is built so the Redo
  // decides the warning: what the redone task taught brings its figure under the session's work
  // budget; without that sample it is over it.
  it("after a Redo, 'start a session' in chat reads back the larger-task warning the redone task's figure now needs, as the Start dialog says it", async () => {
    const { rt, client } = await composeWithRolePlayer({}, { tryIt: false });
    try {
      const me = await client.me();
      const agentId = (await client.agents())[0]?.id ?? "";
      const spec = {
        title: "Write notes/a.txt with one line",
        outcome: "notes/a.txt holds one line",
        specialist: "coder",
      };
      const project = await client.createProject({ name: "Notes", goal: "Notes in files" });
      const a = await client.createTask(project.id, spec);
      // The same task on a project no session runs: the Start dialog's figure for it.
      const probe = await client.createProject({ name: "Probe", goal: "Nothing runs here" });
      await client.createTask(probe.id, spec);
      const figureOf = async () =>
        (await client.startCheck(probe.id)).runnable[0]?.estimate.usdMicro ?? 0;
      const cold = await figureOf();
      const started = await client.startSession({ agentId, projectId: project.id });
      const id = started.session?.id ?? "";
      expect(id, JSON.stringify(started)).not.toBe("");
      await eventually(
        async () => !["running", "paused"].includes((await client.session(id)).status),
        "the session to end (60 s)",
        async () =>
          (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", "),
        60_000,
      );
      await settleSessions(rt);
      expect((await client.tasks(project.id)).find((t) => t.id === a.id)?.status).toBe("done");
      const learned = await figureOf();
      // What the task taught lowers the figure (else the case would prove nothing).
      expect(learned, `cold ${cold}, learned ${learned}`).toBeLessThan(cold * 0.8);
      // A session budget whose work budget (80 %) lies between the two figures.
      const capUsd = Math.ceil((learned + cold) / 2 / 0.8);
      const row = await rt.store.project.mustGet(project.id);
      await rt.store.project.patch(project.id, {
        settings: { ...row.settings, session_cap_usd_micro: capUsd },
      });
      // Redo: the task is ready again; no screen is read before the chat's start.
      const before = (await client.tasks(project.id)).find((t) => t.id === a.id);
      await client.taskAction(a.id, { version: before?.version ?? 0, action: "redo" });
      const say = (text: string) =>
        client.chat({
          humanId: me.id,
          agentId: rt.agent.id,
          projectId: project.id,
          projectTab: true,
          text,
          source: "text",
        });
      const asked = await say("start a session");
      // Before (no fold on this path): the read-back said no warning, the task at its learned
      // figure under the work budget.
      expect(asked.pendingConfirmation?.readback).toMatch(
        /^Start a session on Notes \(up to \$\d+\.\d\d\)\? "Write notes\/a\.txt with one line" needs more than its work budget of \$\d+\.\d\d: it pauses with its work kept and asks you to continue\.$/,
      );
      // The Start dialog, read after: the same task is the larger one.
      const check = await client.startCheck(project.id);
      expect(check.oversized?.title).toBe(spec.title);
      expect(asked.pendingConfirmation?.readback).toContain(
        `work budget of $${(check.workBudget.usdMicro / 1_000_000).toFixed(2)}:`,
      );
      // Nothing starts: the person says no.
      await say("no");
      expect(await client.sessions({ projectId: project.id })).toHaveLength(1);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 180_000);

  // fixup-w8i-carried-minor (review of 83739a81, blocking 1): the kept start's reader
  // (`startKeptWhen`) after a Redo. Its answer is whether a session would take work, which no
  // figure decides (packages/runtime/test/kept-start-estimates.test.ts pins why), so this case
  // shows the reader at the person's boundary after a Redo: the redone task is the only work,
  // and chat's start while the subscription rests is kept for its reset for it.
  it("after a Redo of the only done task while the subscription rests, chat's start is kept for the reset ('at 11:40'), nothing starts", async () => {
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-keptredo-"));
    const resetAt = "2026-03-05T10:40:00.000Z";
    const oauth = ["sk-ant-oat01-", "keptredo", "8".repeat(40)].join(""); // not-a-secret
    const apiKey = ["sk-ant-api03-", "keptredo", "9".repeat(40)].join(""); // not-a-secret
    const sdkCalls: string[] = [];
    // The subscription serves the first task run, then is at its limit until 11:40 (Zurich).
    const sdkQuery: NonNullable<ComposeOptions["sdkQuery"]> = ({ prompt }) => {
      sdkCalls.push(prompt);
      const atLimit = sdkCalls.length > 1;
      return (async function* () {
        yield { type: "system", subtype: "init", session_id: "sdk" };
        if (atLimit) {
          yield {
            type: "rate_limit_event",
            rate_limit_info: { status: "rejected", resetsAt: Date.parse(resetAt) / 1000 },
          };
          yield {
            type: "assistant",
            error: "rate_limit",
            message: { content: [{ type: "text", text: "You've hit your limit" }] },
          };
          yield { type: "result", subtype: "success", is_error: true, result: "limit" };
          return;
        }
        yield {
          type: "assistant",
          message: {
            id: `m${sdkCalls.length}`,
            content: [{ type: "text", text: "Wrote it. Lesson: none." }],
            usage: { input_tokens: 10, output_tokens: 5 },
          },
        };
        yield { type: "result", subtype: "success", is_error: false, result: "Wrote it." };
      })();
    };
    const onKey = new ScriptedProvider([{ text: "Done on the API key. Lesson: none." }], clock);
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault({ anthropic_subscription_token: oauth, anthropic_api_key: apiKey }),
      provider: new AcceptingCriticProvider(onKey),
      sdkQuery,
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    const { app, token } = createDaemonApp(rt);
    const client = createClient(
      {
        baseUrl: "http://daemon.test",
        token,
        source: "env",
        installId: null,
        platform: null,
        shellVersion: null,
      },
      (input, init) => Promise.resolve(app.request(input, init)),
    );
    const ended = (s: { status: string }) => !["running", "paused", "planned"].includes(s.status);
    try {
      const project = await client.createProject({ name: "Map notes", goal: "A note" });
      const a = await client.createTask(project.id, {
        title: "Write notes/map.md",
        outcome: "notes/map.md holds the map",
        specialist: "coder",
      });
      const b = await client.createTask(project.id, {
        title: "Write notes/key.md",
        outcome: "notes/key.md holds the key",
        specialist: "coder",
        dependsOn: [a.id],
      });
      const agentId = (await client.agents())[0]?.id ?? "";
      const runOnce = async () => {
        const started = await client.startSession({ agentId, projectId: project.id });
        const id = started.session?.id ?? "";
        expect(id, JSON.stringify(started)).not.toBe("");
        await eventually(
          async () => ended(await client.session(id)),
          "the session to end (20 s)",
          async () => (await client.session(id)).status,
          20_000,
        );
      };
      // The first session does A on the subscription, then B's run meets its limit; the person
      // cancels the wait to go on, and B is cancelled: nothing is left to run.
      await runOnce();
      expect((await client.tasks(project.id)).find((t) => t.id === a.id)?.status).toBe("done");
      await client.cancelContinuation(project.id);
      const rowB = (await client.tasks(project.id)).find((t) => t.id === b.id);
      await client.taskAction(b.id, { version: rowB?.version ?? 0, action: "cancel" });
      const say = () =>
        client.executeCommands({
          commands: [{ name: "session.start", params: { project: project.id } }],
          wordsUsed: "run it now",
          source: "text",
          projectId: project.id,
        });
      // With nothing to run, chat's start keeps nothing for the reset.
      const before = await say();
      expect((before as { readback?: string }).readback ?? "").not.toMatch(/ at 11:40 /);
      if (before.status === "pending") await client.cancelCommand(before.pendingId ?? "");
      // Redo: A is the only work again, and the kept start's reader sees it.
      const rowA = (await client.tasks(project.id)).find((t) => t.id === a.id);
      await client.taskAction(a.id, { version: rowA?.version ?? 0, action: "redo" });
      const asked = await say();
      expect(asked.status, JSON.stringify(asked)).toBe("pending");
      expect((asked as { readback?: string }).readback).toMatch(
        /^Start a session on Map notes at 11:40 \(up to \$\d+\.\d{2}\)\?$/,
      );
      await client.cancelCommand(asked.pendingId ?? "");
      expect(await client.sessions({ projectId: project.id })).toHaveLength(1);
      expect(rt.scheduler.isActive(rt.agent.id)).toBe(false);
    } finally {
      await settleSessions(rt);
      await rt.close();
      removeHomes([home]);
    }
  }, 120_000);
});

// w8i-redo-minor-b, wave 8 (W8i-tc-tidy NB7, the review of w8i-tests-carried): every start check
// refreshes the estimates (two store queries) so that no figure lags; a read that makes several
// start checks refreshed them once for each: GET /inbox once for the plan cards and once more for
// each card's start check, on every poll, and GET /kill once per stopped project. One GET reads the
// store as it stands once.
describe("w8i-redo-minor-b, wave 8: one GET refreshes the estimates once (W8i-tc-tidy)", () => {
  it("GET /inbox with two open plan cards and GET /kill with two stopped projects each refresh once; the next GET refreshes again", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const me = await client.me();
      const projects: { id: string }[] = [];
      for (const name of ["Herons", "Owls"]) {
        const p = await client.createProject({
          name,
          goal: `${name} pages`,
          brief: `A page about ${name.toLowerCase()}.`,
          intake: true,
        });
        await rt.intake.inFlight(p.id);
        projects.push(p);
      }
      const open = (await client.inbox(me.id)).requests.filter(
        (r) => r.status === "open" && projects.some((p) => p.id === r.projectId),
      );
      expect(open).toHaveLength(2);
      const refresh = vi.spyOn(rt.estimates, "refresh");
      await client.inbox(me.id);
      // Before: 3 (the plan cards' refresh, then one per card's start check).
      expect(refresh).toHaveBeenCalledTimes(1);
      refresh.mockClear();
      await client.inbox(me.id);
      expect(refresh).toHaveBeenCalledTimes(1);

      // Stop all stopped a session in each project.
      const sessions: { id: string }[] = [];
      for (const p of projects)
        sessions.push(
          await rt.store.session.insert({
            agent_id: rt.agent.id,
            project_id: p.id,
            trigger: "manual",
            plan: {},
            budget_cap_usd_micro: 1_000_000,
            step_cap: 10,
            spent_usd_micro: 0,
            steps: 0,
            status: "planned",
            summary: "",
            handoff: {},
            runner: "pc",
            author_agent: rt.agent.id,
          }),
        );
      vi.spyOn(rt.kill, "isFrozen").mockReturnValue(true);
      vi.spyOn(rt.kill, "stoppedSessions").mockReturnValue(sessions.map((s) => s.id));
      refresh.mockClear();
      const kill = await client.killState();
      expect(kill.stoppedProjects).toEqual(projects.map((p) => p.id));
      // Before: 2 (one per stopped project's start check).
      expect(refresh).toHaveBeenCalledTimes(1);
      // Each GET is a read of its own: the next one refreshes again.
      refresh.mockClear();
      await client.startCheck(projects[0]?.id ?? "");
      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      vi.restoreAllMocks();
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

// w8i-redo-tests, wave 8 (W8i-tc-refreshcase, never cut: money figures that can lag). The live
// estimates are refreshed by every start check and by a session's start (w8i-tests-carried,
// w8i-carried-minor), but each per-reader case opened the Start dialog (or another screen that
// refreshes) before the start, so none showed a start alone reading the fresh figure. Here a Redo
// is followed straight by POST /sessions, chat's start and the phone's start, with nothing read
// between: the session's start line ("It promised 1 task, about $X.") and its figure are the
// task's figure without its own sample, not the one its first run taught.
describe("w8i-redo-tests, wave 8: a start right after a Redo promises the fresh figure, no Start dialog read first (W8i-tc-refreshcase)", () => {
  const spec = {
    title: "Write notes/a.txt with one line",
    outcome: "notes/a.txt holds one line",
    specialist: "coder",
  };
  const ended = (s: { status: string }) => !["running", "paused", "planned"].includes(s.status);

  /** Notes with one task that ran and is done, then Redo pressed; the figures the case decides by. */
  async function redone() {
    const composed = await composeWithRolePlayer(
      {},
      {
        tryIt: false,
        remote: { enabled: true, pollMs: 3_600_000, heartbeatMs: 3_600_000, deviceName: "J's PC" },
      },
    );
    const { rt, client } = composed;
    const project = await client.createProject({ name: "Notes", goal: "Notes in files" });
    const a = await client.createTask(project.id, spec);
    // The same task on a project no session runs: the Start dialog's figure for it once a ran.
    const probe = await client.createProject({ name: "Probe", goal: "Nothing runs here" });
    await client.createTask(probe.id, spec);
    // The Start dialog's figure for a before anything ran: no sample of the coder yet. The Redo
    // takes a's own sample out again, so this is the fresh figure of the start after it.
    const cold = (await client.startCheck(project.id)).runnable.find(
      (t) => t.taskId === a.id,
    )?.estimate;
    if (!cold) throw new Error("a is not in the Start dialog's work");
    const started = await client.startSession({ agentId: rt.agent.id, projectId: project.id });
    const first = started.session?.id ?? "";
    expect(first, JSON.stringify(started)).not.toBe("");
    await eventually(
      async () => ended(await client.session(first)),
      "the first session to end (at least 60 s)",
      async () => (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", "),
      60_000,
    );
    await settleSessions(rt);
    const row = (await client.tasks(project.id)).find((t) => t.id === a.id);
    expect(row?.status).toBe("done");
    // What a's run taught: the figure a start would promise for it if its sample stayed in.
    const learned = (await client.startCheck(probe.id)).runnable[0]?.estimate;
    // The case decides only if the two figures differ.
    expect(
      learned?.usdMicro ?? 0,
      `cold ${cold.usdMicro}, learned ${learned?.usdMicro}`,
    ).toBeLessThan(cold.usdMicro * 0.8);
    // Redo on the Tasks tab; from here nothing is read before the start.
    await client.taskAction(a.id, { version: row?.version ?? 0, action: "redo" });
    return { ...composed, project, first, cold };
  }

  /** The start after the Redo: its session's start line and figure, once it ended. */
  async function promiseOfNext(
    client: DaemonClient,
    projectId: string,
    first: string,
  ): Promise<{ text: string; usdMicro: number | undefined }[]> {
    let next = "";
    await eventually(
      async () => {
        next = (await client.sessions({ projectId })).find((s) => s.id !== first)?.id ?? "";
        return next !== "" && ended(await client.session(next));
      },
      "the start after the Redo to run and end (at least 60 s)",
      async () =>
        (await client.sessions({ projectId })).map((s) => `${s.id}=${s.status}`).join(", "),
      60_000,
    );
    return (await client.sessionEvents(next))
      .filter((e) => e.type === "session.promised")
      .map((e) => ({
        text: e.text,
        usdMicro: (e.payload as { estimateUsdMicro?: number } | null)?.estimateUsdMicro,
      }));
  }
  const fresh = (cold: { usdMicro: number }) => [
    { text: `It promised 1 task, about ${formatUsd(cold.usdMicro)}.`, usdMicro: cold.usdMicro },
  ];

  it("POST /sessions right after a Redo: the start line promises the task's fresh figure, not the one its first run taught", async () => {
    const { rt, client, project, first, cold } = await redone();
    try {
      const started = await client.startSession({ agentId: rt.agent.id, projectId: project.id });
      expect(started.session?.id ?? started.result, JSON.stringify(started)).toBeTruthy();
      // Without the start's own refresh: the figure the first run taught (its sample kept).
      expect(await promiseOfNext(client, project.id, first)).toEqual(fresh(cold));
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 180_000);

  it("chat's 'start a session' then 'yes' right after a Redo: the start line promises the task's fresh figure", async () => {
    const { rt, client, project, first, cold } = await redone();
    try {
      const me = await client.me();
      const say = (text: string) =>
        client.chat({
          humanId: me.id,
          agentId: rt.agent.id,
          projectId: project.id,
          projectTab: true,
          text,
          source: "text",
        });
      const asked = await say("start a session");
      expect(asked.pendingConfirmation?.readback).toMatch(/^Start a session on Notes /);
      await say("yes");
      expect(await promiseOfNext(client, project.id, first)).toEqual(fresh(cold));
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 180_000);

  it("the phone's Start right after a Redo: its start check passes and the start line promises the task's fresh figure", async () => {
    const { rt, client, project, first, cold } = await redone();
    try {
      const phone = await rt.store.device.register({
        owner_human_id: rt.human.id,
        name: "J's phone",
        platform: "android",
        public_key: ["pk-", "F".repeat(40)].join(""), // not-a-secret
        kind: "phone",
      });
      const row = await rt.store.remoteCommand.enqueue({
        device_id: phone.id,
        target: "pc",
        command: "start",
        params: { projectId: project.id } as never,
      });
      await rt.remote.watcher?.drain();
      const done = await rt.store.remoteCommand.mustGet(row.id);
      expect(done.status, JSON.stringify(done.result)).toBe("done");
      expect(await promiseOfNext(client, project.id, first)).toEqual(fresh(cold));
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 180_000);
});
