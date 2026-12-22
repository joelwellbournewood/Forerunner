// @vitest-environment node
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, run, SimulatedClock, SystemClock } from "@forerunner/platform";
import {
  type ComposeOptions,
  composeRuntime,
  type RuntimeApp,
} from "@forerunner/runtime/daemon/compose";
import { createDaemonApp } from "@forerunner/runtime/daemon/server";
import { calibrationSettingsOf } from "@forerunner/runtime/jobs/calibration";
import { handoverSettingsOf } from "@forerunner/runtime/jobs/handover";
import type { ModelRequest } from "@forerunner/runtime/provider/types";
import { fileBudgetStopCard } from "@forerunner/runtime/session/budget-card";
import { parseHandoff } from "@forerunner/runtime/session/budget-pause";
import { CREDENTIAL_WAIT_STOP } from "@forerunner/runtime/session/credential-wait";
import { INTERRUPTED_STOP_REASON, isIntakeSession } from "@forerunner/runtime/session/recovery";
import { INTERRUPTED_UPDATE_LEAD } from "@forerunner/runtime/session/recovery-words";
import { configPath, runSetup } from "@forerunner/runtime/setup/wizard";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GitOps } from "../../../packages/capabilities/src/githost/git.ts";
import { MemoryGitHost } from "../../../packages/capabilities/src/githost/memory.ts";
import {
  AcceptingCriticProvider,
  removeHomes,
  ScriptedProvider,
  settleSessions,
} from "../../../packages/runtime/test/helpers.ts";
import { openSqlite } from "../../../packages/state/src/db/sqlite.ts";
import { ModelCallLog } from "../../../testenv/src/bench/call-log.ts";
import { benchOptionsFromEnv, createRolePlayer } from "../../../testenv/src/bench/role-player.ts";
import { FakeProvider } from "../../../testenv/src/provider/fake-provider.ts";
import {
  cutRule,
  keyRule,
  messagesApiStandIn,
  standInFetch,
} from "../../../testenv/src/provider/messages-api.ts";
import { type ScriptedReply, textReply, toolReply } from "../../../testenv/src/provider/replies.ts";
import { ApiError, createClient, type DaemonClient } from "../src/api/client.ts";
import {
  chfMicroToUsdMicro,
  chfToMicro,
  floorToCents,
  formatChf,
  formatMoney,
  rateOf,
} from "../src/lib/money.ts";
import { ACTIONS, actionsFor } from "../src/lib/task-actions.ts";
import { intakeCardOf, intakeCardTotal } from "../src/pages/InboxPage.tsx";
import { goalFromBrief } from "../src/pages/NewProjectDialog.tsx";
import { latestRunByTask, taskCapWords } from "../src/pages/project/TasksTab.tsx";
import { CHF_REFUSALS_EXPECTED, probeChfRefusals } from "./chf-refusals.ts";
import {
  composeWithRolePlayer,
  eventually,
  NO_ENGINE,
  pairBeforeTheRule,
  REGISTRY,
  setMonthlyCapChf,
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
 * Here: budgets and caps (a pause at a budget, the month's cap, the CHF the
 * person sets at the day's rate, what was spent).
 */

describe("the UI client against the real daemon: a budget stop is a clean pause (budget-stop, ADR 0112)", () => {
  let rt: RuntimeApp;
  let client: DaemonClient;
  let criticCalls: ModelRequest[];

  beforeAll(async () => {
    // The stand-in writes the guide one part per call until it hears the wrap-up.
    ({ rt, client, criticCalls } = await composeWithRolePlayer({
      FORERUNNER_BENCH_LONG: "Write the guide",
    }));
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
  });

  it("a task whose budget is a few times its run's reserve hears the wrap-up and pauses: its words say so, no critic reviews it, its report is kept", async () => {
    const project = await client.createProject({ name: "Budget pause", goal: "A guide" });
    // What New task sends with a budget of CHF 0.036 (USD 0.045): about three times the reserve
    // of two stand-in calls its run's budget line names.
    const created = await client.createTask(project.id, {
      title: "Write the guide",
      outcome: "guide.md explains the club",
      acceptanceCriteria: ["guide.md exists"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 45_000,
      specialist: "coder",
      riskTier: 1,
    });
    const agentId = (await client.agents())[0]?.id ?? "";
    const started = await client.startSession({ agentId, projectId: project.id });
    const sessionId = started.session?.id ?? "";
    expect(sessionId, JSON.stringify(started)).toBeTruthy();
    await eventually(
      async () =>
        !["running", "paused", "planned"].includes((await client.session(sessionId)).status),
      "the session to end",
      async () => {
        const s = await client.session(sessionId);
        return `${s.status}: ${s.summary ?? ""}`;
      },
      20_000,
    );
    // The run's own lines: its budget line with the reserve, the wrap-up.
    const lines = (await client.sessionEvents(sessionId)).map((e) => e.text);
    expect(
      lines.some((l) =>
        /^This run may spend CHF [\d.]+: before a step that could take it past CHF [\d.]+ it is told to wrap up, keeping at least CHF [\d.]+ to finish\.$/.test(
          l,
        ),
      ),
      lines.join(" | "),
    ).toBe(true);
    expect(lines.some((l) => l.startsWith("Told the coder to wrap up"))).toBe(true);
    // The task's words say paused, with its card to open.
    const view = (await client.tasks(project.id)).find((t) => t.id === created.id);
    expect(view?.status).toBe("needs_human");
    expect(view?.display).toMatchObject({
      key: "answer",
      // d1109-oversize-pause (L3-left-3): a wrap-up pause reads as its card does (before: "Paused
      // at its budget" on the row, "paused before its budget ran out" on the card).
      label: "Paused before its budget ran out",
      blocker: { kind: "card", cardKind: "budget" },
    });
    // No critic call for it, and no try counted.
    expect(criticCalls.filter((c) => (c.origin?.label ?? "").includes(created.id))).toEqual([]);
    expect(view?.attempt).toBe(0);
    // Its run's report is kept, with the two headings (the drawer's run).
    const detail = await client.task(created.id);
    const work = detail.runs.filter((r) => r.kind === "work");
    expect(work).toHaveLength(1);
    expect(work[0]?.outcome).toBe("Paused");
    const report = `${work[0]?.report ?? ""}\n${work[0]?.fullReport ?? ""}`;
    expect(report).toContain("Where I stopped:");
    expect(report).toContain("Left to do:");
  }, 60_000);
});

describe("the UI client against the real daemon: a session ended at this month's cap names it (review of budget-stop)", () => {
  let rt: RuntimeApp;
  let client: DaemonClient;

  beforeAll(async () => {
    // The stand-in writes the guide one part per call until it hears the wrap-up, so the
    // month's cap stops it long before its own budget's line.
    ({ rt, client } = await composeWithRolePlayer({ FORERUNNER_BENCH_LONG: "Write the guide" }));
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
  });

  it("the session page, its result, its log and the Inbox Update say this month's cap, not the session's budget", async () => {
    // As Settings sends a lowered monthly cap (it applies at once).
    const lowered = await client.executeCommands({
      commands: [{ name: "budget.set", params: { scope: "month", amountChf: 0.02 } }],
      source: "ui",
      confirm: "tap",
    });
    expect(lowered.status, JSON.stringify(lowered)).toBe("done");
    const project = await client.createProject({ name: "Month cap", goal: "A guide" });
    // What New task sends with a budget of CHF 1.00: far above what is left this month.
    await client.createTask(project.id, {
      title: "Write the guide",
      outcome: "guide.md explains the club",
      acceptanceCriteria: ["guide.md exists"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 1_250_000,
      specialist: "coder",
      riskTier: 1,
    });
    const me = await client.me();
    const agentId = (await client.agents())[0]?.id ?? "";
    // A start without a typed budget (a budget card's Raise, the chat, a schedule).
    const started = await client.startSession({ agentId, projectId: project.id });
    const sessionId = started.session?.id ?? "";
    expect(sessionId, JSON.stringify(started)).toBeTruthy();
    await eventually(
      async () =>
        !["running", "paused", "planned"].includes((await client.session(sessionId)).status),
      "the session to end",
      async () => {
        const s = await client.session(sessionId);
        return `${s.status}: ${s.summary ?? ""}`;
      },
      20_000,
    );
    const session = await client.session(sessionId);
    // Before: "Stopped: the budget is used" and "The session's budget is used." at 1% of the
    // session's own CHF 5.00.
    expect(session.statusText).toBe("Ended before this month's cap ran out");
    expect(session.summary ?? "").toContain("Ended before this month's cap of CHF 0.02 ran out.");
    expect(session.summary ?? "").not.toMatch(/budget is used/);
    const lines = (await client.sessionEvents(sessionId)).map((e) => e.text);
    expect(
      lines.some((l) => /^Ended before this month's cap ran out: /.test(l)),
      lines.join(" | "),
    ).toBe(true);
    expect(lines.join(" | ")).not.toMatch(/budget is used/);
    const updates = (await client.inbox(me.id)).messages
      .filter((m) => m.projectId === project.id)
      .map((m) => m.body);
    expect(updates.join(" | ")).toContain("Ended before this month's cap of CHF 0.02 ran out.");
    expect(updates.join(" | ")).not.toMatch(/budget is used/);
  }, 60_000);
});

// R0-16 (U-116, never cut: money; spec I.5, ADR 0112 amended): at 80% of this month's cap or of
// the project's budget the session finishes its current task and starts no new one. Before, the
// line was only a warning event no one read: the runner took its next task while the month's
// spend was past 80%, the session ended "Done", and the second task's row said "Ready".
describe("the UI client against the real daemon: at 80% of the monthly cap or the project's budget no new task starts (U-116)", () => {
  const twoTasks = async (client: DaemonClient, projectId: string) => {
    const make = (title: string, file: string) =>
      client.createTask(projectId, {
        title,
        outcome: `${file} exists`,
        acceptanceCriteria: [`${file} exists`],
        priority: "medium",
        status: "ready",
        dependsOn: [],
        specialist: "coder",
        riskTier: 1,
      });
    // Run order: the first is older, at the same priority.
    const first = await make("Write the first page", "first.md");
    const second = await make("Write the second page", "second.md");
    return { first, second };
  };
  /** A model call's spend booked before the session (this month, the project when named). */
  const plant = async (rt: RuntimeApp, usdMicro: number, projectId?: string) => {
    const rate = rt.chfPerUsd();
    await rt.store.costLedger.record({
      human_id: rt.human.id,
      agent_id: rt.agent.id,
      ...(projectId ? { project_id: projectId } : {}),
      kind: "api",
      usd_micro: usdMicro,
      chf_micro: Math.round(usdMicro * rate),
      rate_chf_per_usd: rate,
      model: "stand-in",
      tokens_in: 0,
      tokens_out: 0,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      occurred_at: rt.clock.nowIso(),
    } as never);
  };
  const startAndEnd = async (client: DaemonClient, projectId: string) => {
    const agentId = (await client.agents())[0]?.id ?? "";
    const started = await client.startSession({ agentId, projectId });
    const sessionId = started.session?.id ?? "";
    expect(sessionId, JSON.stringify(started)).toBeTruthy();
    await eventually(
      async () =>
        !["running", "paused", "planned"].includes((await client.session(sessionId)).status),
      "the session to end",
      async () => {
        const s = await client.session(sessionId);
        return `${s.status}: ${s.summary ?? ""}`;
      },
      30_000,
    );
    return client.session(sessionId);
  };
  /** A limit raised as Settings sends it: a raise waits for this PC's OK. */
  const confirmed = async (
    client: DaemonClient,
    rt: RuntimeApp,
    sent: Awaited<ReturnType<DaemonClient["executeCommands"]>>,
  ) => {
    if (sent.status !== "pending") return sent;
    const me = await client.me();
    const deviceId =
      me.desktopDeviceId ??
      (
        await rt.store.device.register({
          owner_human_id: rt.human.id,
          name: "Desk",
          platform: "linux",
          public_key: ["pk-", "D".repeat(40)].join(""), // not-a-secret
          kind: "desktop",
        })
      ).id;
    return client.confirmCommand(sent.pendingId ?? "", { answer: "device", deviceId });
  };

  it("the month: the first task finishes, the second does not start, the session, its log, the Inbox and the row say why and what to do; a raised cap lets the next Start run it", async () => {
    // Each call of the first task's coder bills 40,000 more input tokens (about USD 0.04).
    const { rt, client } = await composeWithRolePlayer({
      FORERUNNER_BENCH_USAGE: "Write the first page:40000",
    });
    try {
      await setMonthlyCapChf(client, 1);
      const me = await client.me();
      // Spent before the session: 75% of the cap. The first task's calls take it past 80%.
      await plant(rt, Math.round(me.monthlyCap.usdMicro * 0.75));
      const project = await client.createProject({ name: "Month line", goal: "Two pages" });
      const { first, second } = await twoTasks(client, project.id);
      const session = await startAndEnd(client, project.id);
      const spent = (await rt.store.costLedger.sum({ humanId: rt.human.id })).usd_micro;
      const seen = `${session.status} ${session.statusText}: ${session.summary ?? ""}`;
      // Past the line, short of the cap: the 80% rule decided, not the cap's stop.
      expect(spent, seen).toBeGreaterThanOrEqual(Math.round(me.monthlyCap.usdMicro * 0.8));
      expect(spent, seen).toBeLessThan(me.monthlyCap.usdMicro);
      // The first task finished; the second never started (no run, still ready).
      expect((await client.task(first.id)).task.status, seen).toBe("done");
      const two = await client.task(second.id);
      expect(two.task.status, seen).toBe("ready");
      expect(two.runs, seen).toEqual([]);
      // The session's badge, its result, its log line and the Inbox Update say the line and the
      // way out. Before: "Done" and nothing of the line.
      expect(session.statusText).toBe("Stopped at 80% of this month's cap");
      const said =
        "No new task started past 80% of this month's cap of CHF 1.00: raise it in Settings, or wait for next month.";
      expect(session.summary ?? "").toContain(said);
      expect(session.summary ?? "").toContain('"Write the second page" did not start.');
      const lines = (await client.sessionEvents(session.id)).map((e) => e.text);
      expect(
        lines.some((l) =>
          /^"Write the second page" did not start: no new task starts past 80% of this month's cap of CHF 1\.00; raise it in Settings, or wait for next month\.$/.test(
            l,
          ),
        ),
        lines.join(" | "),
      ).toBe(true);
      const updates = (await client.inbox(me.id)).messages
        .filter((m) => m.projectId === project.id)
        .map((m) => m.body);
      expect(updates.join(" | ")).toContain(said);
      // The second task's row says it waits, why, and offers Open Settings.
      const row = (await client.tasks(project.id)).find((t) => t.id === second.id);
      expect(row?.display).toMatchObject({
        key: "cap",
        label: "Waits: this month's cap is past 80%",
        tone: "warn",
        detail:
          "No new task starts past 80% of this month's cap of CHF 1.00: raise it in Settings, or wait for next month.",
        blocker: { kind: "limit", settings: "/settings" },
      });
      expect(actionsFor(row?.display?.key ?? "ready", row)).toContain("open_settings");
      // Raised to CHF 2.00 (its 80% line is CHF 1.60): the row is ready again, and the next
      // Start runs the second task.
      await setMonthlyCapChf(client, 2, rt);
      const again = (await client.tasks(project.id)).find((t) => t.id === second.id);
      expect(again?.display?.key).toBe("ready");
      const next = await startAndEnd(client, project.id);
      expect((await client.task(second.id)).task.status, next.summary ?? "").toBe("done");
      expect(next.statusText).not.toMatch(/80%/);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  it("the project's budget: the first task finishes, the second does not start, every place says the project's budget; a raised budget lets the next Start run it", async () => {
    const { rt, client } = await composeWithRolePlayer({
      FORERUNNER_BENCH_USAGE: "Write the first page:40000",
    });
    try {
      const project = await client.createProject({ name: "Project line", goal: "Two pages" });
      const set = await client.executeCommands({
        commands: [
          { name: "budget.set", params: { scope: "project", amountChf: 1, project: project.id } },
        ],
        source: "ui",
        confirm: "tap",
      });
      expect(set.status, JSON.stringify(set)).toBe("done");
      const capUsdMicro = (await rt.store.project.mustGet(project.id)).budget_usd_micro ?? 0;
      expect(capUsdMicro).toBeGreaterThan(0);
      // Spent on this project before the session: 75% of its budget.
      await plant(rt, Math.round(capUsdMicro * 0.75), project.id);
      const me = await client.me();
      const { first, second } = await twoTasks(client, project.id);
      const session = await startAndEnd(client, project.id);
      const spent = (await rt.store.costLedger.sum({ projectId: project.id })).usd_micro;
      const seen = `${session.status} ${session.statusText}: ${session.summary ?? ""}`;
      expect(spent, seen).toBeGreaterThanOrEqual(Math.round(capUsdMicro * 0.8));
      expect(spent, seen).toBeLessThan(capUsdMicro);
      expect((await client.task(first.id)).task.status, seen).toBe("done");
      const two = await client.task(second.id);
      expect(two.task.status, seen).toBe("ready");
      expect(two.runs, seen).toEqual([]);
      expect(session.statusText).toBe("Stopped at 80% of the project's budget");
      const said =
        "No new task started past 80% of the project's budget of CHF 1.00: raise it in Settings.";
      expect(session.summary ?? "").toContain(said);
      const lines = (await client.sessionEvents(session.id)).map((e) => e.text);
      expect(
        lines.some((l) =>
          /^"Write the second page" did not start: no new task starts past 80% of the project's budget of CHF 1\.00; raise it in Settings\.$/.test(
            l,
          ),
        ),
        lines.join(" | "),
      ).toBe(true);
      const updates = (await client.inbox(me.id)).messages
        .filter((m) => m.projectId === project.id)
        .map((m) => m.body);
      expect(updates.join(" | ")).toContain(said);
      const row = (await client.tasks(project.id)).find((t) => t.id === second.id);
      expect(row?.display).toMatchObject({
        key: "cap",
        label: "Waits: the project's budget is past 80%",
        tone: "warn",
        detail:
          "No new task starts past 80% of the project's budget of CHF 1.00: raise it in Settings.",
        // The project's budget is under Other settings, as its budget card links it.
        blocker: { kind: "limit", settings: "/settings#other-settings" },
      });
      expect(actionsFor(row?.display?.key ?? "ready", row)).toContain("open_settings");
      const raised = await confirmed(
        client,
        rt,
        await client.executeCommands({
          commands: [
            { name: "budget.set", params: { scope: "project", amountChf: 2, project: project.id } },
          ],
          source: "ui",
        }),
      );
      expect(raised.status, JSON.stringify(raised)).toBe("done");
      expect((await client.tasks(project.id)).find((t) => t.id === second.id)?.display?.key).toBe(
        "ready",
      );
      const next = await startAndEnd(client, project.id);
      expect((await client.task(second.id)).task.status, next.summary ?? "").toBe("done");
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  // Review of fix/s4-eighty (nit 1): with this month already past its cap and the project past
  // its 80% line, the month's cap is what binds. Before, the boundary's read skipped the month
  // (a limit at its cap is no line) and returned the project's line: the row said "Waits: the
  // project's budget is past 80%", and a Start ended at once "Stopped at 80% of the project's
  // budget" with "raise it in Settings.", though raising the project's budget would not have let
  // anything run. A limit at or past its cap is no line for either: the task starts and meets the
  // month's stop, whose words name the month.
  it("this month past its cap and the project past its line: no 80% words for the project; the Start meets this month's cap and says so", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      await setMonthlyCapChf(client, 1);
      const me = await client.me();
      const project = await client.createProject({ name: "Both limits", goal: "Two pages" });
      const set = await client.executeCommands({
        commands: [
          { name: "budget.set", params: { scope: "project", amountChf: 1, project: project.id } },
        ],
        source: "ui",
        confirm: "tap",
      });
      expect(set.status, JSON.stringify(set)).toBe("done");
      const projectCap = (await rt.store.project.mustGet(project.id)).budget_usd_micro ?? 0;
      expect(projectCap).toBeGreaterThan(0);
      // This month: past its cap. The project: 85% of its budget, past its line, short of it.
      await plant(rt, Math.round(me.monthlyCap.usdMicro * 1.05));
      await plant(rt, Math.round(projectCap * 0.85), project.id);
      const { first } = await twoTasks(client, project.id);
      const row = (await client.tasks(project.id)).find((t) => t.id === first.id);
      expect(row?.display?.label ?? "").not.toMatch(/project's budget|80%/);
      expect(row?.display?.key, JSON.stringify(row?.display)).toBe("ready");
      const session = await startAndEnd(client, project.id);
      const seen = `${session.status} ${session.statusText}: ${session.summary ?? ""}`;
      expect(session.statusText, seen).not.toMatch(/80%|project's budget/);
      expect(session.statusText, seen).toMatch(/this month's cap/);
      expect(session.summary ?? "", seen).not.toMatch(/80%|project's budget/);
      expect(session.summary ?? "", seen).toMatch(/this month's cap/);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

describe("the UI client against the real daemon: a task paused at this month's cap offers Open Settings, not Answer (U-111)", () => {
  let rt: RuntimeApp;
  let client: DaemonClient;

  beforeAll(async () => {
    ({ rt, client } = await composeWithRolePlayer({ FORERUNNER_BENCH_LONG: "Write the guide" }));
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
  });

  it("W8j-lce-captask-answer: the Tasks row's buttons are Open Settings (to the card's own Settings link) and Cancel, with no Answer", async () => {
    // As Settings sends a lowered monthly cap: far below what the task's run may spend.
    await setMonthlyCapChf(client, 0.02);
    const project = await client.createProject({ name: "Capped club", goal: "A guide" });
    const created = await client.createTask(project.id, {
      title: "Write the guide",
      outcome: "guide.md explains the club",
      acceptanceCriteria: ["guide.md exists"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 1_250_000,
      specialist: "coder",
      riskTier: 1,
    });
    const agentId = (await client.agents())[0]?.id ?? "";
    const sessionId =
      (await client.startSession({ agentId, projectId: project.id })).session?.id ?? "";
    await eventually(
      async () =>
        !["running", "paused", "planned"].includes((await client.session(sessionId)).status),
      "the session to end",
      async () => (await client.session(sessionId)).status,
      20_000,
    );
    const row = (await client.tasks(project.id)).find((t) => t.id === created.id);
    expect(row?.display?.label).toBe("Paused before this month's cap ran out");
    const card = (await client.inbox((await client.me()).id)).requests.find(
      (r) => r.taskId === created.id && r.status === "open",
    );
    // The card asks nothing: it offers Cancel task and links Settings, where the cap is raised.
    expect(card?.choices?.map((c) => c.label)).toEqual(["Cancel task"]);
    expect(card?.links?.map((l) => [l.label, l.to])).toEqual([["Open Settings", "/settings"]]);
    // The buttons the Tasks row shows for it (TasksTab: every action but Edit and Change what it
    // waits for), and the drawer's. Before: Answer, which opened a card with nothing to answer.
    const offered = actionsFor(row?.display?.key ?? "ready", row);
    expect(offered.filter((a) => a !== "edit").map((a) => ACTIONS[a].label)).toEqual([
      "Open Settings",
      "Cancel",
    ]);
    expect(offered).not.toContain("answer");
    // The row says where that limit is raised, the card's own link.
    expect(row?.display?.blocker).toMatchObject({
      kind: "card",
      requestId: card?.id,
      cardKind: "budget",
      settings: "/settings",
    });
  }, 60_000);
});

describe("the UI client against the real daemon: a paused task keeps its work and continues from it (budget-resume, ADR 0112 amended)", () => {
  // The owner's decision of 2026-11-02 (budgets): a pause's work is saved in code on the task's
  // own branch, one card names the limit with Continue (CHF N more), which starts the next
  // session at once, and that session's brief starts from where the run stopped. Here a session
  // on the stand-in model runs a repository project's task on a local host.
  let rt: RuntimeApp;
  let client: DaemonClient;
  let criticCalls: ModelRequest[] = [];
  let specialistCalls: ModelRequest[] = [];
  let bare = "";
  let seedDir = "";
  const host = new MemoryGitHost("alice");
  const repo = { owner: "o", name: "resume" };
  const seedIdentity = { name: "Seed", email: "seed@example.test" };
  const gitOf = (dir: string, args: string[]) =>
    run(["git", "-C", dir, ...args], { allowFailure: true }).then((r) => r.stdout.trim());
  const hostBranches = async () =>
    (await run(["git", "--git-dir", bare, "for-each-ref", "--format=%(refname:short)"])).stdout
      .split(/\r?\n/)
      .filter(Boolean);
  const userText = (c: ModelRequest) => {
    const first = c.messages.find((m) => m.role === "user");
    return typeof first?.content === "string" ? first.content : JSON.stringify(first?.content);
  };
  const waitIdle = async (projectId: string, why: string) =>
    eventually(
      async () =>
        (await client.sessions({ projectId })).every(
          (s) => !["running", "paused", "planned"].includes(s.status),
        ),
      why,
      async () => (await client.tasks(projectId)).map((t) => `${t.title}=${t.status}`).join(", "),
      60_000,
    );

  beforeAll(async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-resume-"));
    bare = join(home, "resume.git");
    seedDir = join(home, "seed");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const seed = new GitOps({ cwd: seedDir, identity: seedIdentity });
    await seed.clone(bare);
    writeFileSync(join(seedDir, "README.md"), "# resume\n");
    await seed.commitAll("seed");
    await seed.push("main");
    await host.createRepo({ ...repo, private: true, cloneUrl: bare });
    // The stand-in writes the guides one part per call until it hears the wrap-up.
    ({ rt, client, criticCalls, specialistCalls } = await composeWithRolePlayer(
      { FORERUNNER_BENCH_LONG: "Write the guide" },
      { gitHost: host, tryIt: false },
    ));
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
  });

  it("the pause is a commit on the task's branch (nothing pushed); Continue (CHF N more) starts a session at once whose brief starts where it stopped; after main moved the run goes on from the branch, is reviewed once and files no new card", async () => {
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({
      name: "Resume",
      goal: "A guide for the club",
      repos: ["o/resume"],
    });
    // What New task sends with a budget of CHF 0.036 (USD 0.045): about three times the reserve
    // of two stand-in calls (budget-stop's journey).
    const task = await client.createTask(project.id, {
      title: "Write the guide in guide.md",
      outcome: "guide.md explains the club",
      acceptanceCriteria: ["guide.md exists"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 45_000,
      specialist: "coder",
      riskTier: 1,
    });
    const started = await client.startSession({ agentId, projectId: project.id });
    expect(started.session?.id, JSON.stringify(started)).toBeTruthy();
    await waitIdle(project.id, "the first session to end");
    // The row and its card name the limit; the card says what it did and left.
    const row = (await client.tasks(project.id)).find((t) => t.id === task.id);
    expect(row?.display).toMatchObject({
      // L3-left-3: the wrap-up pause's row reads as its card (before: "Paused at its budget").
      label: "Paused before its budget ran out",
      detail: "Continue or cancel in the Inbox.",
      cancelWork:
        "Its work so far is set aside unless a later task built on it; Undo brings it back.",
    });
    const me = await client.me();
    const card = (await client.inbox(me.id)).requests.find(
      (r) => r.taskId === task.id && r.status === "open",
    );
    // l3-handoff-checks (L3-research-2): it heard the wrap-up, so it paused before its budget
    // ran out; what it spent is the card's first sentence, and its note and each item left are
    // listed whole (before: '... paused at its budget of CHF 0.04' and 'Done: guide.md has N
    // parts; left: write the rest of guide.md, check guide.md against the criteria.').
    expect(card?.title).toBe('"Write the guide in guide.md" paused before its budget ran out');
    // A01 (W8j-lce-budgetround, ADR 0008 amendment of 2026-12-09): a budget stored off a centime
    // (CHF 0.036) reads cut to whole centimes, CHF 0.03 (before: CHF 0.04, half-up).
    expect(card?.body ?? "").toMatch(/^It spent CHF 0\.0\d of its budget of CHF 0\.03\.$/);
    expect(card?.lists?.map((l) => l.label)).toEqual(["Where it stopped", "Left to do"]);
    expect(card?.lists?.[0]?.items).toEqual([
      expect.stringMatching(/^guide\.md has \d+ parts?\.$/),
    ]);
    expect(card?.lists?.[1]?.items).toEqual([
      "write the rest of guide.md",
      "check guide.md against the criteria",
    ]);
    // The session's line names the same spend as the card.
    const said = (await client.sessionEvents(started.session?.id ?? ""))
      .map((e) => String((e as { text?: unknown }).text ?? ""))
      .find((l) => l.includes("paused before its budget"));
    expect(said ?? "").toContain(
      `ran out: it spent ${/^It spent (CHF \d+\.\d\d)/.exec(card?.body ?? "")?.[1]}`,
    );
    // The session page's "Tasks in this session" row says it the same way (fixup review of
    // l3-handoff-checks: before, "Paused at its budget of CHF 0.04" above "paused before ...").
    const here = await client.sessionTasks(started.session?.id ?? "");
    expect(here.tasks.map((t) => [t.title, t.here])).toEqual([
      ["Write the guide in guide.md", "Paused before its budget of CHF 0.03 ran out"],
    ]);
    const labels = (card?.choices ?? []).map((c) => c.label);
    expect(labels[0]).toMatch(/^Continue \(CHF \d+\.\d\d more\)$/);
    expect(labels.slice(1)).toEqual(["Cancel task"]);
    // The work is a commit of its own on the task's branch on this computer; nothing pushed.
    const taskRow = await rt.store.task.mustGet(task.id);
    const wt = join(rt.dirs.worktrees, taskRow.id);
    expect(await gitOf(wt, ["status", "--porcelain"])).toBe("");
    expect(await gitOf(wt, ["log", "-1", "--format=%s"])).toBe(
      "Work in progress: Write the guide in guide.md (paused at its budget)",
    );
    expect(await gitOf(wt, ["log", "-1", "--format=%b"])).toContain(
      "Left to do:\n- write the rest of guide.md",
    );
    expect(await gitOf(wt, ["rev-parse", "--abbrev-ref", "HEAD"])).toBe(taskRow.branch);
    expect(await hostBranches()).not.toContain(taskRow.branch);
    expect(
      (await host.listPullRequests(repo, { state: "all" })).filter(
        (p) => p.head.ref === taskRow.branch,
      ),
    ).toEqual([]);
    // No critic for the pause.
    expect(criticCalls.filter((c) => JSON.stringify(c.messages).includes(task.id))).toEqual([]);

    // Someone changes main meanwhile.
    const seed = new GitOps({ cwd: seedDir, identity: seedIdentity });
    writeFileSync(join(seedDir, "README.md"), "# resume\nchanged on main\n");
    await seed.commitAll("main moves on");
    await seed.push("main");

    // Continue, as the Inbox sends it: a session starts at once (no Start pressed).
    const sessionsBefore = (await client.sessions({ projectId: project.id })).length;
    const specialistBefore = specialistCalls.length;
    await client.answerRequest(card?.id ?? "", {
      version: card?.version ?? 0,
      answer: labels[0] ?? "",
    });
    await eventually(
      async () => (await client.sessions({ projectId: project.id })).length > sessionsBefore,
      "a session to start after Continue",
      async () =>
        JSON.stringify((await client.inbox(me.id)).requests.find((r) => r.id === card?.id)),
      15_000,
    );
    await waitIdle(project.id, "the continuing session to end");
    const done = await rt.store.task.mustGet(task.id);
    expect(done.status, done.reason).toBe("done");
    // Its brief started from where the run stopped: the note, the files, the to-do list.
    const resumed = specialistCalls
      .slice(specialistBefore)
      .map(userText)
      .find((t) => t.includes("Write the guide in guide.md"));
    expect(resumed).toContain("## Where the last run stopped");
    expect(resumed).toContain('Files it changed: "guide.md"');
    expect(resumed).toContain('- "write the rest of guide.md"');
    expect(resumed).not.toContain("It failed:");
    // Reviewed once (one session of critic calls), and no new card.
    const reviewed = criticCalls.filter((c) => JSON.stringify(c.messages).includes(task.id));
    expect(reviewed.length).toBeGreaterThan(0);
    expect(
      (await client.inbox(me.id)).requests.filter(
        (r) => r.taskId === task.id && r.status === "open",
      ),
    ).toEqual([]);
    // Its pull request carries the work in progress and main merged in (never rebased).
    const pr = (await host.listPullRequests(repo, { state: "open" })).find(
      (p) => p.head.ref === done.branch,
    );
    expect(pr, "the task's pull request").toBeDefined();
    const history = (await run(["git", "--git-dir", bare, "log", "--format=%s", done.branch ?? ""]))
      .stdout;
    expect(history).toContain(
      "Work in progress: Write the guide in guide.md (paused at its budget)",
    );
    expect(history).toContain("Bring in main");
    const readme = await run(["git", "--git-dir", bare, "show", `${done.branch}:README.md`]);
    expect(readme.stdout).toContain("changed on main");
  }, 150_000);

  it("with 'Push unfinished work to GitHub' on (Settings), a pause pushes its branch; Cancel names the stuck task, sets the work aside and deletes the branch there; Undo brings the work back", async () => {
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await pairBeforeTheRule(rt, client, {
      name: "Resume push",
      goal: "A guide and its summary",
      repos: ["o/resume"],
    });
    const row = (await client.settings()).find(
      (s) => s.key === "project.push_unfinished_work" && s.scopeId === project.id,
    );
    expect(row).toMatchObject({ label: "Push unfinished work to GitHub", value: false });
    const turnedOn = await client.executeCommands({
      commands: [
        {
          name: "settings.set",
          params: { key: "push_unfinished_work", value: true, project: project.id },
        },
      ],
      source: "ui",
    });
    expect(turnedOn.status).toBe("done");
    const task = await client.createTask(project.id, {
      title: "Write the guide for members",
      outcome: "members.md explains the club to members",
      acceptanceCriteria: ["members.md exists"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 45_000,
      specialist: "coder",
      riskTier: 1,
    });
    const after = await client.createTask(project.id, {
      title: "Sum up the members guide",
      outcome: "summary.md sums it up",
      acceptanceCriteria: ["summary.md exists"],
      priority: "medium",
      status: "ready",
      dependsOn: [task.id],
      specialist: "coder",
      riskTier: 1,
    });
    await client.startSession({ agentId, projectId: project.id });
    await waitIdle(project.id, "the session to end");
    const paused = await rt.store.task.mustGet(task.id);
    expect(paused.status).toBe("needs_human");
    const branch = paused.branch ?? "";
    expect(await hostBranches()).toContain(branch);
    // Cancel from the Tasks tab, as the dialog sends it: the line names the stuck task and the
    // work set aside; the branch leaves the host.
    const cancelled = await client.taskAction(task.id, {
      version: paused.version,
      action: "cancel",
    });
    expect(cancelled.change?.sentence).toBe(
      `Cancelled "Write the guide for members": its work so far is set aside; Undo brings it back. Its card in the Inbox was withdrawn. "${after.title}" waits on it and is stuck now.`,
    );
    const wt = join(rt.dirs.worktrees, task.id);
    expect(await gitOf(wt, ["ls-files", "members.md"])).toBe("");
    expect(await hostBranches()).not.toContain(branch);
    // Undo: the task is paused again with its card, and its work is back as work in progress.
    const undone = await client.undoChange(cancelled.change?.changeLogId ?? "");
    expect(undone.status, JSON.stringify(undone)).toBe("done");
    expect(JSON.stringify(undone)).toContain("Its work so far is back.");
    expect((await rt.store.task.mustGet(task.id)).status).toBe("needs_human");
    expect(await gitOf(wt, ["log", "-1", "--format=%s"])).toBe(
      "Work in progress: Write the guide for members (paused at its budget)",
    );
    expect(await gitOf(wt, ["ls-files", "members.md"])).toBe("members.md");
  }, 150_000);
});

describe("l3-money-engine, run L3", () => {
  /**
   * Live check 3's money and session-review findings (L3-run-5, L3-run-2, L3-run-8, L3-run-10),
   * on the bench's stand-in (the role-player) on a home on disk, so the same home can be
   * composed again. `holdNextCall()`: the next specialist call sends its message_start (the
   * input side of the bill, as the Messages API does) and then waits until its run is stopped,
   * as the reviewer's first call did when the person pressed Stop now.
   */
  async function world(env: Record<string, string> = {}) {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-l3-money-"));
    const bench = benchOptionsFromEnv(
      { FORERUNNER_BENCH_DELAY_MS: "0", ...env },
      new ModelCallLog({ file: join(home, "model-calls.jsonl") }),
    );
    const provider = createRolePlayer(bench);
    const stream = provider.stream.bind(provider);
    let held: (() => void) | null = null;
    const holdNextCall = () =>
      new Promise<void>((started) => {
        held = started;
      });
    provider.stream = (req) => {
      const label = req.origin?.label ?? "";
      const started = held;
      if (!started || label.startsWith("critic") || !label.includes(" on ")) return stream(req);
      held = null;
      return (async function* () {
        for await (const ev of stream(req)) {
          yield ev;
          if (ev.type !== "message_start") continue;
          started();
          await new Promise<void>((resolve) => {
            if (req.signal?.aborted) resolve();
            else req.signal?.addEventListener("abort", () => resolve(), { once: true });
          });
          yield { type: "error" as const, code: "aborted", message: "aborted", retryable: false };
          return;
        }
      })();
    };
    const open = async () => {
      const rt = await composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock: new SystemClock(),
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: new MemoryVault(),
        provider,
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
      return { rt, client };
    };
    return { open, bench, home, holdNextCall };
  }

  const ENDED = ["completed", "stopped", "failed", "killed"];
  const endOf = async (client: DaemonClient, sessionId: string) => {
    await eventually(
      async () => ENDED.includes((await client.session(sessionId)).status),
      `session ${sessionId} to end`,
      async () => (await client.session(sessionId)).status,
      30_000,
    );
    return client.session(sessionId);
  };
  /** The CHF figure a sentence names ("… CHF 0.04."), or null. */
  const chfIn = (text: string) => /CHF (\d+\.\d{2})/.exec(text)?.[1] ?? null;

  it("L3-run-5: a call Stop now cuts off is booked once: the task, the session, Costs and the month say one figure, also after a restart", async () => {
    // The plan's first task bills 60,000 input tokens more per call, so the cut-off call is
    // worth a few centimes (the live reviewer's was CHF 0.01).
    const w = await world({ FORERUNNER_BENCH_USAGE: "page:60000" });
    let { rt, client } = await w.open();
    try {
      const me = await client.me();
      const project = await client.createProject({
        name: "Quote page",
        goal: "A quote page",
        brief: "A page that shows a quote.",
        intake: true,
      });
      await rt.intake.inFlight(project.id);
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.projectId === project.id && r.status === "open",
      );
      // "Left this month" is the CHF the person set less the CHF booked with each ledger entry
      // (sk-carried-nc, W8j-mg4-loglines; ADR 0008 point 2), its USD that CHF at the day's rate.
      // So the month falls by the CHF the cut-off call was booked at, to the centime the person
      // reads; its USD fall is that CHF at the rate, which can differ by one micro-dollar from
      // the run's USD (two roundings: skills-run fixup, review blocking item 2, at 62,258
      // micro-dollars it fell by 62,257). A01 (W8j-mgsk-leftcent, ADR 0008 amendment of
      // 2026-12-09): what is left is cut to whole centimes toward zero, before and after, so it
      // falls by whole centimes (before: by the micro-francs booked, 50,527 here).
      const prefs = (await rt.store.human.mustGet(me.id)).notify_prefs as {
        monthly_cap_chf_micro?: number;
      };
      const capChf = prefs.monthly_cap_chf_micro ?? 0;
      expect(capChf).toBeGreaterThan(0);
      const ledgerBefore = (await rt.store.costLedger.sum({ humanId: me.id })).chf_micro;
      const monthBefore = (await client.startCheck(project.id)).monthLeft?.chfMicro ?? 0;
      expect(monthBefore).toBeGreaterThan(0);
      expect(monthBefore).toBe(floorToCents(capChf - ledgerBefore));
      const costsBefore = (await client.costs({ projectId: project.id })).totals.usdMicro;
      // Approve and start: the session's first specialist call is held after its message_start.
      const started = w.holdNextCall();
      await client.answerRequest(card?.id ?? "", {
        version: card?.version ?? 0,
        answer: "Approve and start",
      });
      await started;
      const sessionId =
        (await client.sessions({ projectId: project.id })).find((s) => !s.planning)?.id ?? "";
      expect(sessionId).not.toBe("");
      // Stop now, as the session page sends it.
      await client.stopSession(sessionId);
      const session = await endOf(client, sessionId);
      const run = (await rt.store.run.forSession(sessionId)).find((r) => r.specialist !== "critic");
      const taskId = run?.task_id ?? "";
      const runCost = run?.cost_usd_micro ?? 0;
      expect(runCost).toBeGreaterThan(0);
      // The ledger's rows for the session are the run's cost: the cut-off call is on it once,
      // booked in CHF at the day's rate.
      const booked = await rt.store.costLedger.sum({ sessionId });
      expect(booked.usd_micro).toBe(runCost);
      const bookedChf = booked.chf_micro;
      expect(bookedChf).toBe(Math.round(runCost * rt.chfPerUsd()));

      const read = async (c: DaemonClient) => {
        const task = (await c.task(taskId)).task;
        const s = await c.session(sessionId);
        const costs = await c.costs({ projectId: project.id });
        const row = (await c.sessionTasks(sessionId)).tasks.find((t) => t.id === taskId);
        return {
          task: task.spent?.usdMicro ?? task.actual.usdMicro,
          session: s.spent.usdMicro,
          sessionRow: row?.spent.usdMicro ?? null,
          byTask: costs.byTask.find((b) => b.key === taskId)?.cost.usdMicro ?? null,
          costs: costs.totals.usdMicro - costsBefore,
          monthFellChf: monthBefore - ((await c.startCheck(project.id)).monthLeft?.chfMicro ?? 0),
          sessionWords: chfIn(s.summary),
          rowWords: chfIn(row?.spentWords ?? ""),
        };
      };
      const seen = await read(client);
      const chf = seen.rowWords;
      expect(chf).not.toBeNull();
      expect(chf).not.toBe("0.00");
      expect(seen).toEqual({
        task: runCost,
        session: runCost,
        sessionRow: runCost,
        byTask: runCost,
        costs: runCost,
        monthFellChf: monthBefore - floorToCents(capChf - ledgerBefore - bookedChf),
        sessionWords: chf,
        rowWords: chf,
      });
      // The month's fall is the figure the row and the session say, in the person's CHF.
      expect(formatChf(seen.monthFellChf)).toBe(`CHF ${chf}`);
      // The session's result names that figure ("Stopped by you. … CHF 0.04.").
      expect(session.summary).toMatch(/^Stopped by you\b/);
      expect(session.summary).toContain(`CHF ${chf}`);
      // Restart: the same figures, read from the same home.
      await rt.close();
      ({ rt, client } = await w.open());
      expect(await read(client)).toEqual(seen);
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("L3-run-2: the session page's Details set the work against the plan's figure the person saw, after the critic sent the task back once", async () => {
    const w = await world({ FORERUNNER_BENCH_CRITIC_REJECT: "Send back" });
    const { rt, client } = await w.open();
    try {
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await client.createProject({ name: "Pairing tool", goal: "A tool" });
      const task = await client.createTask(project.id, {
        title: "Send back once: write page.md",
        outcome: "page.md exists",
        riskTier: 1,
        specialist: "coder",
      });
      const sessionId =
        (await client.startSession({ agentId, projectId: project.id })).session?.id ?? "";
      const ended = await endOf(client, sessionId);
      expect(ended.status).toBe("completed");
      // The task was taken twice in the session: sent back once, then accepted.
      const runs = (await rt.store.run.forSession(sessionId)).filter(
        (r) => r.specialist !== "critic",
      );
      expect(runs.map((r) => r.task_id)).toEqual([task.id, task.id]);
      const lines = (await client.sessionEvents(sessionId)).map((e) => [e.type, e.text]);
      const said = (type: string) => lines.filter(([t]) => t === type).map(([, text]) => text);
      // l4-money-pause, run L4 (L4-github-110): the figure the person saw is the promise's, said
      // once; the Plan line says how the task was chosen (before: "Plan: 1 task, about CHF x.").
      expect(said("session.planned")).toEqual(["Plan: 1 ready task in priority order."]);
      const planned = chfIn(said("session.promised")[0] ?? "");
      expect(planned).not.toBeNull();
      // d1116-budget-all (BA-8): the plan's estimate holds the review, so the planned task's
      // whole cost (both tries and their reviews) is set against it, the session's own checks
      // apart (before: 'the work cost CHF x against an estimate of CHF y, and the reviews ...').
      expect(said("critic.session_review_metrics")).toEqual([
        expect.stringMatching(
          new RegExp(
            `^Session review measured: 1 of 1 planned task done; the planned tasks cost (CHF \\d+\\.\\d{2}|less than CHF 0\\.01) against an estimate of CHF ${(planned ?? "").replace(".", "\\.")}(, and the session's own checks (CHF \\d+\\.\\d{2}|less than CHF 0\\.01))?\\.$`,
          ),
        ),
      ]);
      expect(said("critic.session_review")).toEqual([
        "Session review: accepted (grade 100, 0 findings).",
      ]);
      const reviews = await rt.store.review.list({ session_id: sessionId });
      const findings = await rt.store.finding.list({
        review_id: reviews.find((r) => r.task_id === null)?.id ?? "",
      });
      expect(findings.map((f) => f.description)).not.toContainEqual(
        expect.stringContaining("Plan lists the same task twice"),
      );
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("L3-run-8: a session whose only task asked the person questions says the work waits for their answers", async () => {
    const w = await world({ FORERUNNER_BENCH_ASK: "Contact page" });
    const { rt, client } = await w.open();
    try {
      const me = await client.me();
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await client.createProject({ name: "Chess club", goal: "A club site" });
      const task = await client.createTask(project.id, {
        title: "Contact page in contact.html",
        outcome: "contact.html exists",
        riskTier: 1,
        specialist: "coder",
      });
      const sessionId =
        (await client.startSession({ agentId, projectId: project.id })).session?.id ?? "";
      await endOf(client, sessionId);
      // The task waits on its questions card in the Inbox.
      expect((await client.task(task.id)).task.status).toBe("needs_human");
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.taskId === task.id && r.status === "open",
      );
      expect(card).toBeDefined();
      const lines = (await client.sessionEvents(sessionId)).map((e) => [e.type, e.text]);
      const review = lines.filter(([t]) => t === "critic.session_review").map(([, x]) => x);
      expect(review).toEqual([
        expect.stringMatching(
          /^Session review: the work waits for your answers \(grade \d+, \d+ findings?\)\.$/,
        ),
      ]);
      expect(lines.map(([, x]) => x).join("\n")).not.toContain("sent back for changes");
    } finally {
      await rt.close();
    }
  }, 120_000);
});

/**
 * l3-money-screens, run L3 (live check 3's L3-run-3 and L3-run-4), against the real daemon on the
 * fake provider (one micro-USD a token). The Tasks row's budget line said "of CHF 0.20 budget"
 * under a cost with the critic's reviews in it, while the budget counts the work only and the
 * run's line said "This run may spend CHF 0.11"; the drawer's run line kept its first figure
 * while the run spent on. These cases read what the screens read, from the routes they call.
 */
describe("l3-money-screens, run L3", () => {
  /** A daemon on the fake provider, its client, and its model calls. */
  async function world(replies: ScriptedReply[], name: string) {
    const home = mkdtempSync(join(tmpdir(), `fr-ui-real-l3money-${name}-`));
    const clock = new SimulatedClock("2026-11-15T09:00:00Z");
    const fake = new FakeProvider({ clock, latency: "none", onNoMatch: "echo", replies });
    const options: ComposeOptions = {
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: fake,
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    };
    const rt = await composeRuntime(options);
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
    return { rt, client, fake };
  }
  const isRole = (role: string) => (r: ModelRequest) =>
    (r.system ?? "").includes(`You are the ${role} specialist`);
  const firstCall = (r: ModelRequest) => !JSON.stringify(r.messages).includes("tool_result");
  /** The critic's first review asks for rework and costs USD 0.04; every later one accepts. */
  const review = (verdict: "revise" | "accept", times: number, inputTokens: number) =>
    toolReply(
      "submit_review",
      {
        grade: verdict === "accept" ? 92 : 40,
        confidence: "high",
        verdict,
        summary: verdict === "accept" ? "Criteria met." : "The pairing has no test yet.",
        findings: [],
        criteria: [],
        checks_run: [],
      },
      "Reviewing the evidence.",
      {
        when: (r: ModelRequest) =>
          (r.tools ?? []).some((t) => t.name === "submit_review") &&
          !JSON.stringify(r.messages.at(-1)?.content ?? "").includes("tool_result"),
        times,
        usage: { input_tokens: inputTokens, output_tokens: 100 },
      },
    );
  const coder: ScriptedReply[] = [
    toolReply("list_dir", { path: "." }, "Looking first.", {
      when: (r: ModelRequest) => isRole("coder")(r) && firstCall(r),
      usage: { input_tokens: 20_000, output_tokens: 100 },
      times: Number.POSITIVE_INFINITY,
    }),
    textReply("Wrote the pairing.\n\nLeft to do: nothing", {
      when: isRole("coder"),
      usage: { input_tokens: 25_000, output_tokens: 100 },
      times: Number.POSITIVE_INFINITY,
    }),
  ];
  const critic: ScriptedReply[] = [
    review("revise", 1, 40_000),
    review("accept", Number.POSITIVE_INFINITY, 1_000),
    textReply("Rationale recorded.", {
      when: { lastUserIncludes: "Review recorded" },
      times: Number.POSITIVE_INFINITY,
    }),
  ];
  /** Hold the coder's calls whose index (from 0) is in `held` until each is let go. */
  function holdCoder(fake: FakeProvider, held: number[]) {
    const gates = new Map(
      held.map((i) => {
        let open = () => {};
        const promise = new Promise<void>((r) => {
          open = r;
        });
        return [i, { promise, open }] as const;
      }),
    );
    let calls = 0;
    const stream = fake.stream.bind(fake);
    fake.stream = (r) => {
      if (!isRole("coder")(r)) return stream(r);
      const gate = gates.get(calls++);
      if (!gate) return stream(r);
      return (async function* () {
        await new Promise<void>((resolve) => {
          void gate.promise.then(resolve);
          if (r.signal?.aborted) resolve();
          r.signal?.addEventListener("abort", () => resolve(), { once: true });
        });
        yield* stream(r);
      })();
    };
    return {
      calls: () => calls,
      open: (i: number) => gates.get(i)?.open(),
      openAll: () => {
        for (const g of gates.values()) g.open();
      },
    };
  }
  async function swissTask(client: DaemonClient, budgetUsdMicro: number) {
    const project = await client.createProject({ name: "Chess tools", goal: "Club tools" });
    const task = await client.createTask(project.id, {
      title: "Write the Swiss pairing tool with tests",
      outcome: "A tool that pairs a Swiss round, with a test",
      acceptanceCriteria: ["a test covers the pairing"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro,
      specialist: "coder",
      riskTier: 1,
    });
    const agentId = (await client.agents())[0]?.id ?? "";
    const started = await client.startSession({ agentId, projectId: project.id });
    return { project, taskId: task.id, sessionId: started.session?.id ?? "" };
  }
  async function untilEnded(client: DaemonClient, sessionId: string) {
    await eventually(
      async () =>
        !["running", "paused", "planned"].includes((await client.session(sessionId)).status),
      "the session to end",
      async () => (await client.session(sessionId)).status,
      20_000,
    );
  }

  // d1116-budget-all (BA-9): the owner's "yes it should count critics reviews, and fixes." The
  // row's one figure is what the budget counts (before: 'CHF 0.11 of CHF 0.20 budget left;
  // reviews are not counted' under a cost with the review in it).
  it("L3-run-3: while the second run works after a review, the row's spent, actual and the ledger agree and its budget line is 'of CHF 0.20 budget'; that run's 'This run may spend' stays within what is left", async () => {
    const w = await world([...critic, ...coder], "cap");
    // The coder's calls 0 and 1 are the first run; call 2 is the second run's first.
    const hold = holdCoder(w.fake, [2]);
    const { rt, client } = w;
    try {
      const { project, taskId, sessionId } = await swissTask(client, 250_000);
      await eventually(
        async () => hold.calls() === 3,
        "the second run's first call",
        async () => `${hold.calls()} coder calls`,
        20_000,
      );
      const mayLine = async () =>
        (await client.sessionEvents(sessionId))
          .map((e) => e.text)
          .filter((t) => t.startsWith("This run may spend"))
          .at(-1) ?? "";
      // The second run's line is the second one written.
      await eventually(
        async () =>
          (await client.sessionEvents(sessionId)).filter((e) =>
            e.text.startsWith("This run may spend"),
          ).length === 2,
        "the second run's budget line",
        mayLine,
        20_000,
      );
      const line = await mayLine();
      const may = /^This run may spend (CHF \d+\.\d\d)/.exec(line)?.[1] ?? "";
      expect(may).not.toBe("");
      const row = (await client.tasks(project.id)).find((t) => t.id === taskId);
      if (!row) throw new Error("no row");
      expect(row.status).toBe("in_progress");
      expect(row.capSource).toBe("task_budget");
      // One figure: the cost on the row has the critic's review in it, and so has what the
      // budget counts, as the ledger books it.
      const ledger = await rt.store.costLedger.sum({ taskId });
      expect(row.spent?.usdMicro).toBe(row.actual.usdMicro);
      expect(row.actual.usdMicro).toBe(ledger.usd_micro);
      expect((await rt.store.run.forTask(taskId)).some((r) => r.specialist === "critic")).toBe(
        true,
      );
      // What the row says under that cost (TaskCap's words, as TasksTab renders them).
      const words = taskCapWords(row, row.specialist);
      expect(words?.text).toBe(`of ${formatMoney(row.budget)} budget`);
      expect(words?.title).toBe(
        "Its work, the critic's reviews and any fixes all count. The task pauses at this budget and keeps its work.",
      );
      // What is left is the budget less that figure; the second run may spend at most that.
      expect(row.cap.usdMicro).toBe(row.budget.usdMicro - row.actual.usdMicro);
      expect(chfToMicro(may.replace("CHF ", "")) ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(
        row.cap.chfMicro + 5_000,
      );
      hold.openAll();
      await untilEnded(client, sessionId);
      const done = (await client.tasks(project.id)).find((t) => t.id === taskId);
      expect(done?.status).toBe("done");
    } finally {
      hold.openAll();
      await rt.close();
    }
  }, 60_000);

  it("L3-run-4: each booked call moves the task's spend and its run's cost on the routes the drawer's re-read key follows, and never the task's version", async () => {
    const w = await world([...critic.slice(1), ...coder], "drawer");
    // The first run's two calls are held in turn: what the Tasks tab and the drawer read between.
    const hold = holdCoder(w.fake, [0, 1]);
    const { rt, client } = w;
    try {
      const { project, taskId, sessionId } = await swissTask(client, 0);
      await eventually(
        async () => hold.calls() === 1,
        "the coder's first call",
        async () => `${hold.calls()} coder calls`,
        20_000,
      );
      const row = async () => (await client.tasks(project.id)).find((t) => t.id === taskId);
      const latestRun = async () =>
        latestRunByTask(await client.runs(project.id, { limit: 500 })).get(taskId);
      const drawerRun = async () => (await client.task(taskId)).runs.find((r) => r.kind === "work");
      const opened = await row();
      // What the drawer reads when it opens: the run, nothing spent yet.
      expect(opened?.status).toBe("in_progress");
      expect((await drawerRun())?.cost.usdMicro).toBe(0);
      expect((await latestRun())?.cost.usdMicro).toBe(0);
      hold.open(0);
      await eventually(
        async () => hold.calls() === 2,
        "the coder's second call",
        async () => `${hold.calls()} coder calls`,
        20_000,
      );
      // The two parts of the drawer's key move: the row's spend and the polled run's cost.
      await eventually(
        async () =>
          ((await row())?.spent?.usdMicro ?? 0) > 0 &&
          ((await latestRun())?.cost.usdMicro ?? 0) > 0,
        "the first call's cost on the row and on the run",
        async () => JSON.stringify({ row: (await row())?.spent, run: (await latestRun())?.cost }),
        20_000,
      );
      const moved = await row();
      expect(moved?.status).toBe(opened?.status);
      // ...while the version the drawer and the row keep does not (ADR 0112 point 6).
      expect(moved?.version).toBe(opened?.version);
      // A re-read then finds the drawer's run line at the run's figure, not CHF 0.00.
      const run = await drawerRun();
      expect(run?.outcome).toBe("Running");
      expect(run?.cost.usdMicro).toBe((await latestRun())?.cost.usdMicro);
      expect(formatMoney(run?.cost ?? { usdMicro: 0, chfMicro: 0 })).not.toBe("CHF 0.00");
      expect(run?.cost.usdMicro).toBe(moved?.spent?.usdMicro);
      hold.open(1);
      await untilEnded(client, sessionId);
    } finally {
      hold.openAll();
      await rt.close();
    }
  }, 60_000);
});

describe("l4-money-pause, run L4", () => {
  // Live check 4 (2026-11-17) on a paused or capped run (ADR 0112): what the person reads of it,
  // through the routes the session page, the Sessions list and the Inbox use, with the daemon as
  // composed with the bench's stand-in.
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  /** The daemon with the stand-in, on a home of its own that the describe removes. */
  async function open(env: Record<string, string>) {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-l4-money-"));
    homes.push(home);
    const daemon = { FORERUNNER_HOME: home };
    return composeWithRolePlayer(env, {
      env: daemon,
      dirs: appDirs({ env: daemon }),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
    });
  }
  type Open = Awaited<ReturnType<typeof open>>;

  /** A coder task of the project, ready, priced at `usd` (its own estimate). */
  async function task(
    a: Open,
    projectId: string,
    title: string,
    usd: number,
    priority: "high" | "medium" | "low" = "medium",
  ) {
    const t = await a.client.createTask(projectId, {
      title,
      outcome: `${title} is done`,
      acceptanceCriteria: [],
      priority,
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
      specialist: "coder",
      riskTier: 1,
    });
    await a.rt.store.task.patch(t.id, { est_cost_usd_micro: Math.round(usd * 1_000_000) });
    return t;
  }

  /** POST /sessions as the Start dialog sends it; waits until the session ended. */
  async function startAndEnd(a: Open, projectId: string, budgetUsdMicro: number) {
    const started = await a.client.startSession({
      agentId: a.rt.agent.id,
      projectId,
      trigger: "manual",
      budgetUsdMicro,
    });
    const sessionId = started.session?.id ?? "";
    expect(sessionId, JSON.stringify(started)).toBeTruthy();
    await eventually(
      async () =>
        !["planned", "running", "paused"].includes((await a.client.session(sessionId)).status),
      "the session to end (at least 10 s of real time)",
      async () => `${(await a.client.session(sessionId)).status}`,
      60_000,
    );
    await settleSessions(a.rt);
    return sessionId;
  }

  it("L4-money-102: POST /sessions: the task after a larger one runs with what its wrap-up left; no session, row or line says the budget is used", async () => {
    const a = await open({
      FORERUNNER_BENCH_LONG: "Build the shop",
      FORERUNNER_BENCH_USAGE: "Build the shop:100000",
    });
    try {
      const project = await a.client.createProject({ name: "Bakery", goal: "A bakery page" });
      const big = await task(a, project.id, "Build the shop", 8, "high");
      const tagline = await task(a, project.id, "Write a tagline", 0.05);
      const sessionId = await startAndEnd(a, project.id, 2_000_000);
      const order = (await a.rt.store.event.list(sessionId))
        .filter((e) => e.type === "task.started")
        .map((e) => (e.payload as { taskId?: string }).taskId);
      expect(order).toEqual([big.id, tagline.id]);
      expect((await a.rt.store.task.mustGet(tagline.id)).status).toBe("done");
      const session = await a.client.session(sessionId);
      const used = /used the rest of this one|The session's budget is used|the budget is used/;
      expect(JSON.stringify(session)).not.toMatch(used);
      // The Sessions list: no row says it paused before a budget ran out and that it is used.
      const rows = (await a.client.projectSessions(project.id)).rows;
      for (const row of rows) expect(JSON.stringify(row)).not.toMatch(used);
      const lines = (await a.client.sessionEvents(sessionId)).map((e) => e.text ?? "").join(" | ");
      expect(lines).not.toMatch(used);
    } finally {
      await a.rt.close();
    }
  }, 120_000);

  it("L4-money-103: under a project budget of CHF 0.06 the session's log through the client names what is left of it as the run's figure, and nothing passes the budget", async () => {
    const a = await open({
      FORERUNNER_BENCH_LONG: "Write the club history",
      FORERUNNER_BENCH_USAGE: "Write the club history:2000",
    });
    try {
      const project = await a.client.createProject({ name: "Club", goal: "A club page" });
      await a.rt.store.project.patch(project.id, { budget_usd_micro: 75_000 });
      const t = await task(a, project.id, "Write the club history", 0.05);
      const sessionId = await startAndEnd(a, project.id, 2_000_000);
      const lines = (await a.client.sessionEvents(sessionId)).map((e) => e.text ?? "");
      const start = lines.find((l) => l.startsWith("This run may spend")) ?? "";
      // Review of L4-money-103: the whole line, its review's room and reserve included (it was
      // cut on screen at 200 characters: "... keeping a reserve of…").
      // A01 (W8j-mgsk-leftcent, ADR 0008 amendment of 2026-12-09): the rest of the budget is cut
      // to whole centimes toward zero; the planning call took a part of a centime of the CHF
      // 0.06, so CHF 0.05 is what the run may spend (before: CHF 0.06, half-up, and CHF 0.05).
      expect(start, lines.join(" | ")).toBe(
        "This run may spend CHF 0.05, the rest of the project's budget: it is told to wrap up before a step could pass CHF 0.04, keeping at least CHF 0.01 to finish.",
      );
      // Before: "This run may spend CHF 1.20: ..." and a hard stop at the project's budget.
      expect(lines.join(" | ")).not.toMatch(/This run may spend CHF 1\.\d\d/);
      const runs = await a.rt.store.run.forTask(t.id);
      expect(runs.reduce((s, r) => s + r.cost_usd_micro, 0)).toBeLessThanOrEqual(75_000);
    } finally {
      await a.rt.close();
    }
  }, 120_000);

  it("L4-money-103 (review): with its review's room kept inside the project's budget, the run's start line through the client is whole, every figure in it", async () => {
    const a = await open({
      FORERUNNER_BENCH_LONG: "Write the club history",
      FORERUNNER_BENCH_USAGE: "Write the club history:2000",
    });
    try {
      const project = await a.client.createProject({ name: "Club", goal: "A club page" });
      await a.rt.store.project.patch(project.id, { budget_usd_micro: 300_000 });
      await task(a, project.id, "Write the club history", 0.05);
      const sessionId = await startAndEnd(a, project.id, 2_000_000);
      const lines = (await a.client.sessionEvents(sessionId)).map((e) => e.text ?? "");
      const start = lines.find((l) => l.startsWith("This run may spend")) ?? "";
      // Before: "This run may spend CHF 0.xx, what is left of the project's budget less the CHF
      // 0.xx kept for its review: ... keeping a reserve of…", cut at 200 characters on screen.
      // A01 (W8j-lce-reviewround, ADR 0008 amendment of 2026-12-09): each figure cut to whole
      // centimes toward zero, the room kept for the review (CHF 0.0375) too: CHF 0.03, never
      // more than is kept (before: CHF 0.04, half-up).
      expect(start, lines.join(" | ")).toBe(
        "This run may spend CHF 0.20, the rest of the project's budget after CHF 0.03 for its review: it is told to wrap up before a step could pass CHF 0.16, keeping at least CHF 0.04 to finish.",
      );
      expect(start.length).toBeLessThanOrEqual(200);
    } finally {
      await a.rt.close();
    }
  }, 120_000);

  it("L4-money-112: a task sent back once and then accepted over its estimate: the session review's line says what it noted, never 'sent back'", async () => {
    // Review of L4-money-112: the work's calls are made dear (60,000 output tokens a call), so
    // the send-back and its second try take the task far over its estimate and the session
    // review is a revise (before, the case's review was "accepted (grade 100, 0 findings)" and it
    // passed without the fix).
    const a = await open({
      FORERUNNER_BENCH_CRITIC_REJECT: "Write the pairing list",
      FORERUNNER_BENCH_USAGE: "Write the pairing list:60000",
    });
    try {
      const project = await a.client.createProject({
        name: "Swiss pairing",
        goal: "A pairing list",
      });
      const t = await task(a, project.id, "Write the pairing list", 0.0001);
      const sessionId = await startAndEnd(a, project.id, 2_000_000);
      expect((await a.rt.store.task.mustGet(t.id)).status).toBe("done");
      const lines = (await a.client.sessionEvents(sessionId)).map((e) => e.text ?? "");
      const review = lines.find((l) => l.startsWith("Session review:")) ?? "";
      expect(review, lines.join(" | ")).toBe(
        // W8-guide-3: the brief's added decision line costs a few input tokens (1426% before).
        // helpers-visible (HL-14, HL-22): the coder is offered ask_helper by default and reads its
        // file's Helpers section, a few more input tokens a call (1427% before).
        // fixup2 of helpers-visible (item B): critic.md 1.5.0 lists the Helpers block as data, a
        // few more input tokens each of its two reviews (1448% before).
        // F24 part B: critic.md 1.6.0 (the person's notes, the skills, the skills-first step), the
        // longer submit_review description and the system line that has the critic call it again
        // when it refuses the review, a few more input tokens each review (1449% before).
        // F24 part B fixup: critic.md 1.6.0 also says how to grade a criterion a skill or note
        // disagrees with and lists the reviewer's own skills as guidance, a few more input tokens
        // each review (1452% before).
        // U-104 part A: critic.md 1.6.0 says how to read the files the checks wrote, and the coder
        // is told a test never writes into the project: a few more input tokens (1449% to 1450% on
        // its own). The F24 join: critic.md 1.7.0 is part B's text with part A's Check results
        // bullet, 24 tokens more than part B's in each review, the coder 1.2.0's line is in each
        // coder call, and part C's sentence in the submit_review description (an earlier finding
        // written down again is not fixed) is in each review (1453% before).
        // U-114: the coder's brief says git in the task folder reads only, one line more in each
        // coder call (1454% before).
        // U-117: critic.md 1.8.0 rewrites step 5, the test rule, and adds the review-rules
        // bullet, 216 tokens more of system prompt in each review call (1456% before). Its
        // review's fix adds step 5's "A minor test point is never alone a send-back.", 10 tokens
        // more in each review call (1460% before).
        "Session review: planned tasks cost CHF 0.37, over their estimate of CHF 0.02 by 1461%, with one task tried twice (grade 85, 1 finding).",
      );
      // The project's reviews: the session check is a review with no task, and its verdict is
      // the UI's to word ("noted"); the daemon's own summary never says "sent back".
      const reviews = await a.client.reviews(project.id);
      const check = reviews.reviews.find((r) => r.taskId === null);
      expect(check, JSON.stringify(reviews.reviews)).toBeDefined();
      expect(check?.verdict).toBe("revise");
      expect(check?.summary ?? "").not.toMatch(/sent back/);
      // l4c-workstate: what the client gets for the check's one finding, as the Reviews tab's
      // case (reviews.test.tsx, 'a noted finding shows what was noted and no To fix line') feeds
      // the fake: the action is the agent's, and the tab shows no "To fix" line for it.
      // The figure is the session review line's above (1454% before U-114, 1456% before U-117,
      // 1460% before U-117's review fix).
      expect(check?.findings.map((f) => [f.description, f.requiredAction])).toEqual([
        [
          "Planned tasks cost CHF 0.37, over their estimate of CHF 0.02 by 1461%, with one task tried twice",
          "Record the overrun against the estimate so the next plan is calibrated; split the work that overran",
        ],
      ]);
    } finally {
      await a.rt.close();
    }
  }, 120_000);

  it("L4-github-110: Approve and start on a plan of two tasks, the second waiting on the first: the session's Details state its size once, as its promise, and the brief it used is never a note 'for the next session'", async () => {
    const a = await open({});
    try {
      const brief = "A page that shows a random quote";
      const project = await a.client.createProject({
        name: "Quote page",
        goal: goalFromBrief(brief),
        brief,
        intake: true,
      });
      await a.rt.intake.inFlight(project.id);
      const me = await a.client.me();
      const card = (await a.client.inbox(me.id)).requests.find(
        (r) => r.projectId === project.id && r.status === "open",
      );
      if (!card) throw new Error("no plan card");
      await a.client.answerRequest(card.id, { version: card.version, answer: "Approve and start" });
      let sessionId = "";
      await eventually(
        async () => {
          const ss = await a.client.sessions({ projectId: project.id });
          sessionId = ss[0]?.id ?? "";
          return (
            ss.length > 0 && ss.every((x) => !["planned", "running", "paused"].includes(x.status))
          );
        },
        "the session Approve and start began to end (at least 10 s of real time)",
        async () => JSON.stringify(await a.client.sessions({ projectId: project.id })),
        60_000,
      );
      await settleSessions(a.rt);
      const tasks = await a.client.tasks(project.id);
      const lines = (await a.client.sessionEvents(sessionId)).map((e) => e.text ?? "");
      const said = lines.join(" | ");
      expect(tasks.length).toBe(2);
      // Before (live check 4's s2, the stand-in the same): "Plan: 1 task, about CHF 0.13. The
      // first session you approved with the project plan: 1 task in its order." beside "It
      // promised 2 tasks, about CHF 0.26.", then "Gave 1 note for the next session to ...".
      expect(
        lines.filter((l) => l.startsWith("Plan:")),
        said,
      ).toEqual(["Plan: the first session you approved with the project plan, in its order."]);
      // A01 (ADR 0008 amendment of 2026-12-09, W8f-left-24): the promise says its tasks' figures as
      // each reads (about CHF 0.12 and about CHF 0.13 below), added up; before, the sum cut, 0.26.
      expect(
        lines.filter((l) => l.startsWith("It promised")),
        said,
      ).toEqual(["It promised 2 tasks, about CHF 0.25."]);
      // The session's size is said once: no other line counts its tasks with a figure.
      expect(lines.filter((l) => /\b\d+ tasks?(?: in its order|, about CHF)/.test(l))).toEqual([
        "It promised 2 tasks, about CHF 0.25.",
      ]);
      expect(said).not.toMatch(/for the next session/);
      const build = tasks.find((t) => t.specialist === "coder");
      expect(lines).toContain(`Gave 1 note to "${build?.title}".`);
    } finally {
      await a.rt.close();
    }
  }, 150_000);

  it("L4-money-109: GET /settings: the project's review reserve row says it is kept for the critic's reviews", async () => {
    const a = await open({});
    try {
      await a.client.createProject({ name: "Reserve", goal: "A page" });
      const view = JSON.stringify(await a.client.settings());
      expect(view).toContain(
        "Share of each session budget on Reserve kept for the critic's reviews. Shown for information: sessions keep 20% whatever is stored here",
      );
      expect(view).not.toMatch(/review and fixes/);
      // L4b-left-11: the session budget's default in two decimals (design section 5, rule 7).
      expect(view).toContain("The most one session on Reserve may spend (CHF 5.00 unless set)");
    } finally {
      await a.rt.close();
    }
  }, 60_000);
});

/**
 * fixup-w8-l4-leftovers, wave 8 (L4i-left-28, the review's blocking item 2), through the UI's
 * client: a pause under the project's budget says "paused before it ran out" only while some of
 * it is left (the composed hard stop with room left is budget-pause.test.ts' 'w8-l4-leftovers,
 * wave 8' case). Here the stand-in bills each heron call 40,000 tokens more than it was checked
 * for, so the run went past the project's budget of CHF 0.06 (CHF 0.07): every place says it
 * paused, and the session stopped, at the budget, in one wording; none says "ended before".
 */
describe("w8-l4-leftovers, wave 8: a pause at the project's budget is said one way, true to what was spent (L4i-left-28)", () => {
  it("a run that went past the budget: the result, the badge, the task rows, the Sessions row, the card and the log say 'at' it", async () => {
    const { rt, client } = await composeWithRolePlayer({ FORERUNNER_BENCH_USAGE: "heron:40000" });
    try {
      const me = await client.me();
      const agentId = (await client.agents())[0]?.id ?? "";
      const project = await client.createProject({ name: "Bird notes", goal: "Notes about birds" });
      // The project's budget of CHF 0.06, as Settings sets it.
      await rt.store.project.patch(project.id, { budget_usd_micro: 75_000 });
      const heron = await client.createTask(project.id, {
        title: "Write the heron page",
        outcome: "heron.md exists",
        riskTier: 1,
        specialist: "coder",
        priority: "high",
      });
      await client.createTask(project.id, {
        title: "Write the owl page",
        outcome: "owl.md exists",
        riskTier: 1,
        specialist: "coder",
        priority: "low",
      });
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await eventually(
        async () =>
          ["completed", "stopped", "failed", "killed"].includes(
            (await client.session(sessionId)).status,
          ),
        "the session to end",
        async () => (await client.session(sessionId)).status,
        30_000,
      );
      await settleSessions(rt);
      const session = await client.session(sessionId);
      const run = (await rt.store.run.forTask(heron.id)).find((r) => r.specialist !== "critic");
      expect(run?.outcome).toBe("budget_exceeded");
      expect(
        (await rt.store.costLedger.sum({ projectId: project.id })).usd_micro,
      ).toBeGreaterThanOrEqual(75_000);
      expect(session.statusText).toBe("Stopped at the project's budget");
      expect(session.summary).toContain(
        '"Write the heron page" paused at the project\'s budget of CHF 0.06: it is ready again once you raise that budget, for your next Start.',
      );
      expect(session.summary).toContain("Stopped at the project's budget of CHF 0.06.");
      expect(session.summary).not.toMatch(/Ended before|paused before/);
      const here = (await client.sessionTasks(sessionId)).tasks.find((t) => t.id === heron.id);
      expect(here?.here).toBe("Paused at the project's budget of CHF 0.06");
      const row = (await client.projectSessions(project.id)).rows.find((r) => r.id === sessionId);
      expect(row?.gist).toBe('"Write the heron page" paused at the project\'s budget of CHF 0.06.');
      expect(row?.endedWords).toBe("Stopped at the project's budget");
      const task = (await client.tasks(project.id)).find((t) => t.id === heron.id);
      expect(task?.display?.label).toBe("Paused at the project's budget");
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.taskId === heron.id && r.status === "open",
      );
      expect(card?.title).toBe(
        '"Write the heron page" paused at the project\'s budget of CHF 0.06',
      );
      const lines = (await client.sessionEvents(sessionId)).map((e) => e.text);
      expect(
        lines.filter((l) => /^(Stopped at|Ended before) the project's budget/.test(l)),
      ).toEqual([
        expect.stringMatching(
          /^Stopped at the project's budget: 1 paused, 1 not started\. CHF \d+\.\d{2}\.$/,
        ),
      ]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);
});

/**
 * w8g-start-tail, wave 8 (W8g-sm2-rate, never cut; W8e-left-11's sibling): the plan card's
 * figures are in CHF at the daemon's rate (FORERUNNER_CHF_PER_USD, or the day's rate), the rate
 * Approve and start's start line says them at. Before, the card turned its USD figures into CHF
 * at the UI's default (0.80) while the start line used the daemon's: with the variable set the
 * card and the start line said two figures for one plan, and nothing said so.
 */
describe("w8g-start-tail, wave 8: the plan card's CHF is the daemon's rate (W8g-sm2-rate)", () => {
  it("FORERUNNER_CHF_PER_USD=1.25: the card's rows and total as the card shows them (GET /inbox) and Approve and start's start line (GET /sessions/:id/events) say one CHF figure", async () => {
    const { rt, client } = await composeWithRolePlayer({}, {}, { FORERUNNER_CHF_PER_USD: "1.25" });
    try {
      // The daemon's rate is the variable's (read once at compose).
      await new Promise((r) => setTimeout(r, 0));
      expect(rt.chfPerUsd()).toBe(1.25);
      const brief = "A page that shows a random quote";
      const project = await client.createProject({
        name: "Quote rate",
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
      const shown = intakeCardOf(card.changeCard);
      if (!shown) throw new Error("no plan card view");
      const onCard = intakeCardTotal(shown, card.planTasks);
      // Each row's figure is the daemon's CHF for that task (its USD at 1.25), as the row shows it.
      const priced = card.planTasks.filter((t) => (t.estimateUsdMicro ?? 0) > 0);
      expect(priced.length).toBeGreaterThan(0);
      for (const t of priced) {
        const row = [...shown.milestones.flatMap((m) => m.tasks), ...shown.looseTasks].find(
          (x) => x.title === t.title,
        );
        if (!row) throw new Error(`no row for ${t.title}`);
        expect(onCard.rowWords(row)).toBe(
          `about ${formatChf(Math.round((t.estimateUsdMicro ?? 0) * 1.25))}`,
        );
      }
      expect(onCard.totalWords).toBe(
        `About ${formatChf(onCard.shownChfMicro)} for the ${onCard.agentTasks} tasks.`,
      );
      await client.answerRequest(card.id, { version: card.version, answer: "Approve and start" });
      await settleSessions(rt);
      const sessions = (await rt.store.session.forProject(project.id)).filter(
        (x) => !isIntakeSession(x),
      );
      expect(sessions).toHaveLength(1);
      const events = await client.sessionEvents(sessions[0]?.id ?? "");
      const startLine = events.filter((e) => e.type === "session.promised").map((e) => e.text);
      expect(startLine).toEqual([
        `It promised ${onCard.agentTasks} tasks, about ${formatChf(onCard.shownChfMicro)}.`,
      ]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

/**
 * w8h-start-tests, wave 8 (W8h-st2-typedbudget, never cut: money; W8g-sm2-rate's sibling). A CHF
 * budget the person types for a task (New task, the drawer's Edit) reaches the daemon in USD at
 * the daemon's own rate. GET /projects/:id carries that rate as `rate` (one US dollar in CHF), the
 * pair the project page hands its dialogs. Before, they used the rate of the project's budget, and
 * a project with no budget of its own (the default, Money 0/0) carries none, so the UI's 0.80 was
 * used: at 1.25 a typed CHF 1.00 was stored as USD 1.25 and read back as CHF 1.56.
 */
describe("w8h-start-tests, wave 8: a typed task budget is sent at the daemon's rate (W8h-st2-typedbudget)", () => {
  it("FORERUNNER_CHF_PER_USD=1.25, a project with no budget: GET /projects/:id carries the rate; New task's CHF 1 is stored as USD 0.80 and read back as CHF 1.00, and Edit's CHF 2 as USD 1.60", async () => {
    const { rt, client } = await composeWithRolePlayer({}, {}, { FORERUNNER_CHF_PER_USD: "1.25" });
    try {
      const made = await client.createProject({ name: "Price page", goal: "A page of prices" });
      const view = await client.project(made.id);
      expect(view.budget).toEqual({ usdMicro: 0, chfMicro: 0 });
      expect(view.rate).toEqual({ usdMicro: 1_000_000, chfMicro: 1_250_000 });
      // The list carries it too (Home's cards).
      expect((await client.projects()).find((p) => p.id === made.id)?.rate).toEqual(view.rate);
      // New task's typed "1", converted as the dialog converts it, at the pair the page passes.
      const sent = chfMicroToUsdMicro(chfToMicro("1") ?? 0, rateOf(view.rate, view.budget));
      expect(sent).toBe(800_000);
      const created = await client.createTask(made.id, {
        title: "Write the price page",
        outcome: "price.html lists the prices",
        riskTier: 0,
        budgetUsdMicro: sent,
      });
      expect(created.budget).toEqual({ usdMicro: 800_000, chfMicro: 1_000_000 });
      // The drawer's Edit: the field reads the daemon's CHF, and a typed "2" goes at its rate.
      const row = (await client.tasks(made.id)).find((t) => t.id === created.id);
      expect(row?.budget.chfMicro).toBe(1_000_000);
      const edited = await client.updateTask(created.id, {
        version: row?.version ?? 0,
        budgetUsdMicro: chfMicroToUsdMicro(
          chfToMicro("2") ?? 0,
          rateOf(view.rate, row?.budget, view.budget),
        ),
      });
      expect(edited.budget).toEqual({ usdMicro: 1_600_000, chfMicro: 2_000_000 });
      expect(edited.change?.sentence).toBe('Changed "Write the price page": budget to CHF 2.00.');
    } finally {
      await rt.close();
    }
  }, 60_000);
});

// w8f-words-fake, wave 8 (W8h-st5-capshown, never cut: a money figure). With
// FORERUNNER_CHF_PER_USD=1.25 the first start stored the default monthly cap (CHF 150) in USD at
// 0.80 (USD 187.50) beside its CHF figure, so Settings said "CHF 150.00" while GET /me's cap and
// the Start dialog's "Left this month" said CHF 234.38 and 234.36. The default is stored at the
// daemon's own rate now, so every screen gives one figure, also after a restart.
describe("w8f-words-fake, wave 8: the default monthly cap at the daemon's rate (W8h-st5-capshown)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("FORERUNNER_CHF_PER_USD=1.25: Settings, GET /me and GET /projects/:id/start-check say CHF 150.00, also after a restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-wf-cap-"));
    homes.push(home);
    const over = {
      env: { FORERUNNER_HOME: home, FORERUNNER_CHF_PER_USD: "1.25" },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
    };
    const figures = async (client: DaemonClient, projectId: string) => {
      const row = (await client.settings()).find((s) => s.key === "human.monthly_cap");
      const me = await client.me();
      const check = await client.startCheck(projectId);
      return {
        settings: (row?.value as { chfMicro?: number } | undefined)?.chfMicro,
        me: me.monthlyCap.chfMicro,
        monthLeft: check.monthLeft?.chfMicro,
      };
    };
    const first = await composeWithRolePlayer({}, over);
    let projectId = "";
    try {
      projectId = (await first.client.createProject({ name: "Cap", goal: "A page" })).id;
      // The cap is CHF 150 everywhere; nothing was spent this month.
      expect(await figures(first.client, projectId)).toEqual({
        settings: 150_000_000,
        me: 150_000_000,
        monthLeft: 150_000_000,
      });
      // Enforced at the same figure: USD 120 at 1.25.
      expect((await first.rt.store.human.mustGet(first.rt.human.id)).monthly_cap_usd_micro).toBe(
        120_000_000,
      );
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    const again = await composeWithRolePlayer({}, over);
    try {
      expect(await figures(again.client, projectId)).toEqual({
        settings: 150_000_000,
        me: 150_000_000,
        monthLeft: 150_000_000,
      });
    } finally {
      await settleSessions(again.rt);
      await again.rt.close();
    }
  });
});

// w8f-words-fake, wave 8 (W8h-st5-drawerresend, never cut: writing to the person's own data).
// The drawer's Save sent the budget back on every save, converted from a field rounded to cents;
// it now sends the body below when only the title changed. The daemon keeps the budget as it was
// and the change's line names the title alone (the UI twin is words-fake-money.test.tsx).
describe("w8f-words-fake, wave 8: an Edit without a budget leaves the budget as it is (W8h-st5-drawerresend)", () => {
  it("PUT /tasks/:id with the drawer's body and no budgetUsdMicro, the daemon at 1.25: the planner's USD 1.50 stays, and the line says the title only", async () => {
    const { rt, client } = await composeWithRolePlayer({}, {}, { FORERUNNER_CHF_PER_USD: "1.25" });
    try {
      const project = await client.createProject({ name: "Shop", goal: "A page" });
      const task = await rt.store.task.insert({
        project_id: project.id,
        title: "Write the shipping page",
        outcome: "ship.html says how parcels go",
        acceptance_criteria: ["it lists the carriers"],
        status: "ready",
        priority: 5,
        risk_tier: 1,
        budget_usd_micro: 1_500_000,
        reason: "planned",
      } as never);
      const shown = (await client.tasks(project.id)).find((t) => t.id === task.id);
      expect(shown?.budget).toEqual({ usdMicro: 1_500_000, chfMicro: 1_875_000 });
      const changed = await client.updateTask(task.id, {
        version: task.version,
        title: "Write the shipping page in ship.md",
        outcome: "ship.html says how parcels go",
        acceptanceCriteria: ["it lists the carriers"],
        priority: shown?.priority ?? "medium",
        riskTier: 1,
        specialist: null,
      });
      expect(changed.change?.sentence ?? "").not.toContain("budget");
      expect((await rt.store.task.mustGet(task.id)).budget_usd_micro).toBe(1_500_000);
      expect((await client.tasks(project.id)).find((t) => t.id === task.id)?.budget).toEqual({
        usdMicro: 1_500_000,
        chfMicro: 1_875_000,
      });
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  });
});

// w8i-words-nc, wave 8 (W8h-wf6-capmigrate, never cut: a money figure). A store made before
// 7818717 kept the default monthly cap (CHF 150) in USD at 0.80 (USD 187.50) whatever the
// daemon's rate; with FORERUNNER_CHF_PER_USD=1.25 Settings then said CHF 150.00 while GET /me and
// the Start dialog said CHF 234.38, until the person set the cap. At start the default is stored
// again at the daemon's rate; a cap the person set stays as set.
describe("w8i-words-nc, wave 8: an old store's default monthly cap at the daemon's rate (W8h-wf6-capmigrate)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  const overOf = (home: string, env: Record<string, string>) => ({
    env: { FORERUNNER_HOME: home, ...env },
    dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
    stateUrl: `sqlite:${join(home, "state.sqlite")}`,
  });
  const figures = async (client: DaemonClient, projectId: string) => {
    const row = (await client.settings()).find((s) => s.key === "human.monthly_cap");
    const me = await client.me();
    const check = await client.startCheck(projectId);
    return {
      settings: (row?.value as { chfMicro?: number } | undefined)?.chfMicro,
      me: me.monthlyCap.chfMicro,
      monthLeft: check.monthLeft?.chfMicro,
    };
  };

  it("a store whose default cap was stored at 0.80, opened with FORERUNNER_CHF_PER_USD=1.25: Settings, GET /me and the start check say CHF 150.00, enforced at USD 120, also after another restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-capold-"));
    homes.push(home);
    // The old store: made at 0.80, as every store was before the default followed the rate.
    const old = await composeWithRolePlayer({}, overOf(home, {}));
    let projectId = "";
    try {
      projectId = (await old.client.createProject({ name: "Cap", goal: "A page" })).id;
      const made = await old.rt.store.human.mustGet(old.rt.human.id);
      expect(made.monthly_cap_usd_micro).toBe(187_500_000);
      // w8i-fake-drift (W8i-chf-anchor): no version marks the default now; the CHF figure is the
      // cap (an earlier version's mark is taken off at start: the anchor block's old-store case).
      expect("monthly_cap_default_usd_micro" in made.notify_prefs).toBe(false);
      expect(made.notify_prefs.monthly_cap_chf_micro).toBe(150_000_000);
    } finally {
      await settleSessions(old.rt);
      await old.rt.close();
    }
    for (let start = 0; start < 2; start++) {
      const at = await composeWithRolePlayer({}, overOf(home, { FORERUNNER_CHF_PER_USD: "1.25" }));
      try {
        // Before: settings 150_000_000 while me and monthLeft said 234_375_000.
        expect(await figures(at.client, projectId)).toEqual({
          settings: 150_000_000,
          me: 150_000_000,
          monthLeft: 150_000_000,
        });
        const human = await at.rt.store.human.mustGet(at.rt.human.id);
        expect(human.monthly_cap_usd_micro).toBe(120_000_000);
        expect("monthly_cap_default_usd_micro" in human.notify_prefs).toBe(false);
      } finally {
        await settleSessions(at.rt);
        await at.rt.close();
      }
    }
  });

  it("a cap the person set (CHF 100 at 0.80, lowered: no device needed) stays CHF 100.00 when the store is opened at 1.25 (W8i-chf-anchor: its USD at the day's rate)", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-capset-"));
    homes.push(home);
    const old = await composeWithRolePlayer({}, overOf(home, {}));
    try {
      const set = await old.client.executeCommands({
        commands: [{ name: "budget.set", params: { scope: "month", amountChf: 100 } }],
        source: "ui",
        confirm: "tap",
      });
      expect(set.status).toBe("done");
      expect((await old.rt.store.human.mustGet(old.rt.human.id)).monthly_cap_usd_micro).toBe(
        125_000_000,
      );
    } finally {
      await settleSessions(old.rt);
      await old.rt.close();
    }
    const at = await composeWithRolePlayer({}, overOf(home, { FORERUNNER_CHF_PER_USD: "1.25" }));
    try {
      // w8i-fake-drift (W8i-chf-anchor, the session lead's decision of 2026-12-03 08:15 UTC, ADR
      // 0008 point 2): the cap is the CHF figure the person set; its USD is built at the day's
      // rate (USD 80 at 1.25), so CHF 100.00 is never passed and every screen says it. The 03:50
      // rule kept USD 125 (CHF 156.25 at 1.25).
      expect((await at.rt.store.human.mustGet(at.rt.human.id)).monthly_cap_usd_micro).toBe(
        80_000_000,
      );
      const row = (await at.client.settings()).find((s) => s.key === "human.monthly_cap");
      expect((row?.value as { chfMicro?: number } | undefined)?.chfMicro).toBe(100_000_000);
      expect((await at.client.me()).monthlyCap.chfMicro).toBe(100_000_000);
    } finally {
      await settleSessions(at.rt);
      await at.rt.close();
    }
  });
});

// w8i-tests-carried, wave 8 (W8e-left-75; W8d-left-20's siblings): the restart's recovery ends a
// session the closed process left running (session/recovery.ts endedOutcome, the session.ended
// line it appends) with its own money words. A session that spent nothing names no amount there
// either: the Overview's Interrupted line, the session's row, its log's end line.
describe("w8i-tests-carried, wave 8: a session interrupted with nothing spent names no money after the restart (W8e-left-75)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("composed twice: 'Interrupted: Forerunner closed while this session ran. \"Write the menu\" is ready again.', the end line and the row with no CHF", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-interrupted-"));
    homes.push(home);
    const env = { FORERUNNER_HOME: home };
    const clock = new SimulatedClock("2026-12-03T08:00:00Z");
    const compose = (recoverSessions: boolean) =>
      composeRuntime({
        env,
        dirs: appDirs({ env }),
        config: null,
        clock,
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: new MemoryVault(),
        provider: new ScriptedProvider([{ text: "ok" }], clock),
        registryDir: REGISTRY,
        identity: { humanName: "Ada", agentName: "Alice", timezone: "UTC" },
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        startServices: false,
        statusDaemon: false,
        // The restart's recovery of what a closed process left running (design section 4.10).
        recoverSessions,
      });
    const first = await compose(false);
    const project = await first.store.project.insert({ name: "Club site", goal: "A menu" });
    const task = await first.store.task.insert({
      project_id: project.id,
      title: "Write the menu",
      outcome: "menu.html lists the dishes",
      acceptance_criteria: ["menu.html exists"],
      risk_tier: 1,
      status: "ready",
      priority: 5,
    });
    // The process dies while its session works on the task: its model call never answered, so
    // nothing was spent; the claim and the run are left as they were.
    let ghost = await first.store.session.insert({
      agent_id: first.agent.id,
      project_id: project.id,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 5_000_000,
      step_cap: 100,
      spent_usd_micro: 0,
      steps: 0,
      status: "planned",
      summary: "",
      handoff: {},
      runner: "pc",
      author_agent: first.agent.id,
    });
    ghost = await first.store.session.start(ghost.id, ghost.version);
    const claim = await first.store.task.claim(task.id, first.agent.id, 3_600_000);
    if (!claim.ok) throw new Error("claim failed");
    await first.store.task.transition(task.id, claim.task.version, "in_progress", "started", {
      agentId: first.agent.id,
    });
    await first.store.run.insert({
      task_id: task.id,
      session_id: ghost.id,
      specialist: "coder",
      model: "fake",
      provider: "fake",
      effort: "low",
      prompt_version: "v1",
      billing_source_id: null,
      outcome: "running",
      author_agent: first.agent.id,
    });
    await first.close();

    // Forerunner starts again on the same home: the recovery ends the session.
    const rt = await compose(true);
    try {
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
      const summary = await client.projectSummary(project.id);
      expect(summary.lastSession?.summary).toBe(
        'Interrupted: Forerunner closed while this session ran. "Write the menu" is ready again.',
      );
      expect(JSON.stringify(summary.lastSession)).not.toMatch(/CHF/);
      const row = (await client.projectSessions(project.id)).rows.find((r) => r.id === ghost.id);
      expect(row?.spentWords).toBe("");
      const lines = (await client.sessionEvents(ghost.id))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(lines.at(-1)).toBe("Interrupted: Forerunner closed: nothing done.");
      expect(lines.join("\n")).not.toMatch(/CHF/);
      expect((await client.tasks(project.id)).find((t) => t.id === task.id)?.status).toBe("ready");
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);
});

// w8i-tests-carried, wave 8 (W8e-left-66 b; W8d-left-25): a paused run's "Left to do" item was
// cut at 200 characters inside a word when the report was read, and at 220 when the card showed
// it. The report's items are kept up to 1000 characters; the card (GET /inbox) shows an item
// whole up to 400 and a longer one cut at its last whole sentence.
describe("w8i-tests-carried, wave 8: the budget card shows a long 'Left to do' item whole (W8e-left-66)", () => {
  it("a 300-character item whole; a 700-character one at its last whole sentence within 400, never inside a word", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const me = await client.me();
      const project = await client.createProject({ name: "Guide", goal: "A guide" });
      const t = await client.createTask(project.id, {
        title: "Write the guide",
        outcome: "guide.md has every part",
        specialist: "coder",
      });
      const row = await rt.store.task.mustGet(t.id);
      const waiting = await rt.store.task.transition(row.id, row.version, "needs_human", "paused", {
        agentId: rt.agent.id,
      });
      const step = (i: number) =>
        `Step ${i}: update part ${i} of the guide so its example uses the updated helper.`;
      const steps = (from: number, n: number) =>
        Array.from({ length: n }, (_, i) => step(from + i)).join(" ");
      const medium = steps(1, 4);
      const long = steps(5, 9);
      expect(medium.length).toBeGreaterThan(250);
      expect(medium.length).toBeLessThanOrEqual(400);
      expect(long.length).toBeGreaterThan(600);
      // The report as the run wrote it, read as a pause reads it.
      const handoff = parseHandoff(
        `Done.\n\nWhere I stopped: part 1 is written.\n\nLeft to do:\n- ${medium}\n- ${long}\n`,
      );
      expect(handoff.leftToDo).toEqual([medium, long]);
      await fileBudgetStopCard({
        store: rt.store,
        task: waiting,
        session: null,
        humanId: me.id,
        agentId: rt.agent.id,
        runId: null,
        stop: {
          capUsdMicro: 1_000_000,
          spentUsdMicro: 300_000,
          source: "session",
          specialist: "coder",
          stoppedBy: "wrap_up",
        },
        handoff: { ...handoff, stoppedBy: "wrap_up" },
        now: new Date().toISOString(),
        chfPerUsd: 0.8,
      });
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.taskId === t.id && r.status === "open",
      );
      const left = card?.lists?.find((l) => l.label === "Left to do")?.items ?? [];
      expect(left[0]).toBe(medium);
      // Steps 5 to 9 fit in 400 characters (374); step 10 would not (451). w8i-redo-minor-b
      // (W8i-tc-cutword): the cut item says it went on (" …"); before, it ended at step 9 with
      // no sign of the rest. An item shown whole has no mark.
      expect(left[1]).toBe(`${steps(5, 5)} …`);
      expect(left[1]?.length).toBeLessThanOrEqual(400);
      expect(left[0]).not.toContain("…");
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);
});

// w8i-carried-minor, wave 8 (W8i-wnc-capsibling, never cut: money figures that disagree; the
// session lead's decision of 2026-12-03 03:50 UTC: "a monthly cap is never raised at start unless
// it is known to be the untouched default"). The first start stores the default with a mark (the
// USD amount it was stored at); budget.set clears it. At start only a marked cap still at its
// marked amount is stored again at the daemon's rate. Any other cap keeps its USD amount, and
// Settings, GET /me and the start check give that one figure at the daemon's rate.
// w8i-fake-drift (W8i-chf-anchor, the session lead's decision of 2026-12-03 08:15 UTC, which
// replaces the 03:50 one): the cap is its CHF figure and every screen says it; its USD amount is
// built at the day's rate. The cases below keep their intent (one figure on every screen, no cap
// passed) and assert the new rule: CHF 100.00 set at 0.80 stays CHF 100.00 at 1.25 and 0.70.
describe("w8i-carried-minor, wave 8: the default monthly cap is stored again at a new rate, and no other cap is raised (W8i-wnc-capsibling)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  const overOf = (home: string, env: Record<string, string>) => ({
    env: { FORERUNNER_HOME: home, ...env },
    dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
    stateUrl: `sqlite:${join(home, "state.sqlite")}`,
  });
  const figures = async (client: DaemonClient, projectId: string) => {
    const row = (await client.settings()).find((s) => s.key === "human.monthly_cap");
    const me = await client.me();
    const check = await client.startCheck(projectId);
    return {
      settings: (row?.value as { chfMicro?: number } | undefined)?.chfMicro,
      me: me.monthlyCap.chfMicro,
      monthLeft: check.monthLeft?.chfMicro,
    };
  };

  it("a store whose default was made at 1.25, started with no rate set (0.80): Settings, GET /me and the start check say CHF 150.00, enforced at USD 187.50, also after another restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-capmark-"));
    homes.push(home);
    const first = await composeWithRolePlayer({}, overOf(home, { FORERUNNER_CHF_PER_USD: "1.25" }));
    let projectId = "";
    try {
      projectId = (await first.client.createProject({ name: "Cap", goal: "A page" })).id;
      expect((await first.rt.store.human.mustGet(first.rt.human.id)).monthly_cap_usd_micro).toBe(
        120_000_000,
      );
      expect(await figures(first.client, projectId)).toEqual({
        settings: 150_000_000,
        me: 150_000_000,
        monthLeft: 150_000_000,
      });
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    for (let start = 0; start < 2; start++) {
      const at = await composeWithRolePlayer({}, overOf(home, {}));
      try {
        // Before: Settings said CHF 150.00 while GET /me and the start check said CHF 96.00.
        expect(await figures(at.client, projectId)).toEqual({
          settings: 150_000_000,
          me: 150_000_000,
          monthLeft: 150_000_000,
        });
        expect((await at.rt.store.human.mustGet(at.rt.human.id)).monthly_cap_usd_micro).toBe(
          187_500_000,
        );
      } finally {
        await settleSessions(at.rt);
        await at.rt.close();
      }
    }
  });

  it("a cap the person set (CHF 100 at 0.80), then the rate changed to 1.25 and 0.70: Settings, GET /me and the start check all say CHF 100.00, its USD at the day's rate (W8i-chf-anchor)", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-capmark-set-"));
    homes.push(home);
    const first = await composeWithRolePlayer({}, overOf(home, {}));
    let projectId = "";
    try {
      projectId = (await first.client.createProject({ name: "Cap", goal: "A page" })).id;
      const set = await first.client.executeCommands({
        commands: [{ name: "budget.set", params: { scope: "month", amountChf: 100 } }],
        source: "ui",
        confirm: "tap",
      });
      expect(set.status).toBe("done");
      expect(await figures(first.client, projectId)).toEqual({
        settings: 100_000_000,
        me: 100_000_000,
        monthLeft: 100_000_000,
      });
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    for (const rate of ["1.25", "0.70"]) {
      const at = await composeWithRolePlayer({}, overOf(home, { FORERUNNER_CHF_PER_USD: rate }));
      try {
        // W8i-chf-anchor: USD 80 at 1.25, USD 142.857143 at 0.70 (the 03:50 rule kept USD 125:
        // CHF 156.25 at 1.25 passed the CHF 100.00 the person set).
        expect((await at.rt.store.human.mustGet(at.rt.human.id)).monthly_cap_usd_micro).toBe(
          rate === "1.25" ? 80_000_000 : 142_857_143,
        );
        expect(await figures(at.client, projectId)).toEqual({
          settings: 100_000_000,
          me: 100_000_000,
          monthLeft: 100_000_000,
        });
      } finally {
        await settleSessions(at.rt);
        await at.rt.close();
      }
    }
  });

  it("the default lowered as the person lowers it (CHF 1.60 at 0.80, where start-gate's cases once set USD 2.00 alone), then started at another rate: every screen says CHF 1.60, its USD at the day's rate (W8i-chf-anchor)", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-capmark-low-"));
    homes.push(home);
    const first = await composeWithRolePlayer({}, overOf(home, {}));
    let projectId = "";
    try {
      projectId = (await first.client.createProject({ name: "Cap", goal: "A page" })).id;
      await setMonthlyCapChf(first.client, 1.6);
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    const at = await composeWithRolePlayer({}, overOf(home, { FORERUNNER_CHF_PER_USD: "0.70" }));
    try {
      // USD 2.285714 at 0.70: CHF 1.60 is never passed.
      expect((await at.rt.store.human.mustGet(at.rt.human.id)).monthly_cap_usd_micro).toBe(
        2_285_714,
      );
      expect(await figures(at.client, projectId)).toEqual({
        settings: 1_600_000,
        me: 1_600_000,
        monthLeft: 1_600_000,
      });
    } finally {
      await settleSessions(at.rt);
      await at.rt.close();
    }
  });

  // fixup-w8i-carried-minor (review of 83739a81, blocking 2): the paths the cases above did not
  // walk. A store made before this version (no mark), a cap the person set back to the default's
  // own pair (CHF 150 at 0.80, USD 187.50), and the Undo that puts that pair back.
  // w8i-fake-drift (W8i-chf-anchor): each is CHF 150.00, so at 0.70 every screen says CHF 150.00
  // and its USD is USD 214.285714 (the 03:50 rule kept USD 187.50: CHF 131.25 on every screen).
  /** The store's monthly cap as it is kept: its USD amount and whether it carries the mark. */
  const kept = async (rt: RuntimeApp) => {
    const h = await rt.store.human.mustGet(rt.human.id);
    return {
      usd: h.monthly_cap_usd_micro,
      marked: "monthly_cap_default_usd_micro" in h.notify_prefs,
    };
  };
  /** Starts at 0.70 (twice): CHF 150.00 on every screen, USD 214.285714, unmarked. */
  const oneFigureAt070 = async (home: string, projectId: string) => {
    for (let start = 0; start < 2; start++) {
      const at = await composeWithRolePlayer({}, overOf(home, { FORERUNNER_CHF_PER_USD: "0.70" }));
      try {
        expect(await kept(at.rt)).toEqual({ usd: 214_285_714, marked: false });
        expect(await figures(at.client, projectId)).toEqual({
          settings: 150_000_000,
          me: 150_000_000,
          monthLeft: 150_000_000,
        });
      } finally {
        await settleSessions(at.rt);
        await at.rt.close();
      }
    }
  };
  /** budget.set month as Settings sends it: a lowering with a tap; a raise waits for this PC. */
  const setMonth = async (client: DaemonClient, amountChf: number, raise = false) => {
    const sent = await client.executeCommands({
      commands: [{ name: "budget.set", params: { scope: "month", amountChf } }],
      source: "ui",
      ...(raise ? {} : { confirm: "tap" as const }),
    });
    if (raise) expect(sent.status).toBe("pending");
    const r =
      sent.status === "pending"
        ? await client.confirmCommand(sent.pendingId ?? "", { answer: "device" })
        : sent;
    expect(r.status, JSON.stringify(r)).toBe("done");
    return r;
  };

  it("an old store's default (no mark: made before this version), started at 0.70: Settings, GET /me and the start check say CHF 150.00, its USD at the day's rate, also after another restart (W8i-chf-anchor)", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-capmark-old070-"));
    homes.push(home);
    const old = await composeWithRolePlayer({}, overOf(home, {}));
    let projectId = "";
    try {
      projectId = (await old.client.createProject({ name: "Cap", goal: "A page" })).id;
      expect(await kept(old.rt)).toEqual({ usd: 187_500_000, marked: false });
    } finally {
      await settleSessions(old.rt);
      await old.rt.close();
    }
    await oneFigureAt070(home, projectId);
  });

  it("the person sets the cap back to CHF 150 at the rate the default was stored at (CHF 100, then CHF 150, at 0.80); started at 0.70 every screen says CHF 150.00 (W8i-chf-anchor)", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-capmark-back-"));
    homes.push(home);
    const first = await composeWithRolePlayer({}, overOf(home, {}));
    let projectId = "";
    try {
      projectId = (await first.client.createProject({ name: "Cap", goal: "A page" })).id;
      expect(await kept(first.rt)).toEqual({ usd: 187_500_000, marked: false });
      await setMonth(first.client, 100);
      const back = await setMonth(first.client, 150, true);
      expect(back.sentence).toMatch(/^Raised the monthly cap from CHF 100\.00 to CHF 150\.00\./);
      // The default's own pair, set by the person: no longer the untouched default.
      expect(await kept(first.rt)).toEqual({ usd: 187_500_000, marked: false });
      expect(await figures(first.client, projectId)).toEqual({
        settings: 150_000_000,
        me: 150_000_000,
        monthLeft: 150_000_000,
      });
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    await oneFigureAt070(home, projectId);
  });

  it("the Undo of a lowered cap puts CHF 150 back (USD 187.50); started at 0.70 every screen says CHF 150.00, also when the store kept the mark through the change (an earlier version's) (W8i-chf-anchor)", async () => {
    for (const markKept of [false, true]) {
      const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-capmark-undo-"));
      homes.push(home);
      const first = await composeWithRolePlayer({}, overOf(home, {}));
      let projectId = "";
      try {
        projectId = (await first.client.createProject({ name: "Cap", goal: "A page" })).id;
        const lowered = await setMonth(first.client, 100);
        expect(await kept(first.rt)).toEqual({ usd: 125_000_000, marked: false });
        if (markKept) {
          // A version before the mark knew nothing of it, so its change kept it on.
          const h = await first.rt.store.human.mustGet(first.rt.human.id);
          await first.rt.store.human.patch(h.id, {
            notify_prefs: { ...h.notify_prefs, monthly_cap_default_usd_micro: 187_500_000 },
          });
        }
        // As the Changes list's Undo sends it: putting the higher cap back waits for this PC.
        const undo = await first.client.undoChange(lowered.changeLogId ?? "");
        expect(undo).toMatchObject({ status: "pending", decision: "needs_device" });
        const confirmed = await first.client.confirmCommand(undo.pendingId ?? "", {
          answer: "device",
        });
        expect(confirmed.sentence).toBe("Undone: the monthly cap is back to CHF 150.00.");
        expect(await kept(first.rt), `mark kept through the change: ${markKept}`).toEqual({
          usd: 187_500_000,
          marked: false,
        });
      } finally {
        await settleSessions(first.rt);
        await first.rt.close();
      }
      await oneFigureAt070(home, projectId);
    }
  }, 120_000);
});

// w8i-fake-drift, wave 8 (W8i-chf-anchor, never cut: money; ADR 0008 point 2 and the session
// lead's decision of 2026-12-03 08:15 UTC). The monthly cap is the CHF figure the person set (or
// the default CHF 150.00); the USD it is compared against is built from that figure at the day's
// rate wherever a cap is built (the start check, a session's start, each budget check). Before, a
// cap kept the USD amount it was stored at: CHF 100.00 set at 0.80 (USD 125) let CHF 156.25 be
// spent at 1.25, and every screen said CHF 156.25.
describe("w8i-fake-drift, wave 8: the monthly cap is the CHF figure the person set, at any rate (W8i-chf-anchor)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  const overOf = (home: string, env: Record<string, string>) => ({
    env: { FORERUNNER_HOME: home, ...env },
    dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
    stateUrl: `sqlite:${join(home, "state.sqlite")}`,
  });
  /** What Settings, GET /me and the Start dialog say of the cap, in CHF micro-units. */
  const figures = async (client: DaemonClient, projectId: string) => {
    const row = (await client.settings()).find((s) => s.key === "human.monthly_cap");
    const check = await client.startCheck(projectId);
    return {
      settings: (row?.value as { chfMicro?: number } | undefined)?.chfMicro,
      me: (await client.me()).monthlyCap.chfMicro,
      monthLeft: check.monthLeft?.chfMicro,
    };
  };
  /** budget.set month as Settings sends it: a lowering with a tap; a raise waits for this PC. */
  const setMonth = async (client: DaemonClient, amountChf: number, raise = false) => {
    const sent = await client.executeCommands({
      commands: [{ name: "budget.set", params: { scope: "month", amountChf } }],
      source: "ui",
      ...(raise ? {} : { confirm: "tap" as const }),
    });
    const r =
      sent.status === "pending"
        ? await client.confirmCommand(sent.pendingId ?? "", { answer: "device" })
        : sent;
    expect(r.status, JSON.stringify(r)).toBe("done");
    return r;
  };
  /** A model call's spend this month, booked at `rate` as the ledger books it. */
  const spend = async (rt: RuntimeApp, usdMicro: number, rate: number) => {
    await rt.store.costLedger.record({
      human_id: rt.human.id,
      agent_id: rt.agent.id,
      kind: "api",
      usd_micro: usdMicro,
      chf_micro: Math.round(usdMicro * rate),
      rate_chf_per_usd: rate,
      model: "claude-sonnet-5-5",
      tokens_in: 0,
      tokens_out: 0,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      occurred_at: rt.clock.nowIso(),
    } as never);
  };
  const refusal = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: unknown) => (e instanceof ApiError ? e.message : String(e)),
    );
  const monthSaid = (left: string) =>
    `That is more than what is left of your monthly cap (CHF ${left}). Give the session less, or raise the cap in Settings.`;
  const project = async (client: DaemonClient) => {
    const p = await client.createProject({ name: "Cap", goal: "A page" });
    await client.createTask(p.id, {
      title: "Write the note",
      outcome: "the note is written",
      acceptanceCriteria: [],
      riskTier: 0,
      priority: "medium",
      status: "ready",
      budgetUsdMicro: 0,
    });
    return p.id;
  };

  it("a cap set at CHF 100.00 at 0.80, started at 1.25 and at 0.70: every screen says CHF 100.00, the spend it allows is CHF 100.00, and a start that would pass it in CHF is refused", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-anchor-"));
    homes.push(home);
    const first = await composeWithRolePlayer({}, overOf(home, {}));
    let projectId = "";
    try {
      projectId = await project(first.client);
      await setMonth(first.client, 100);
      expect(await figures(first.client, projectId)).toEqual({
        settings: 100_000_000,
        me: 100_000_000,
        monthLeft: 100_000_000,
      });
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    // USD 40 spent on each day: CHF 50.00 at 1.25 (CHF 50.00 left of CHF 100.00); then USD 40 at
    // 0.70, CHF 28.00 booked (CHF 22.00 left). sk-carried-nc (W8j-mg4-loglines): the first day's
    // spend keeps the CHF 50.00 booked with it (ADR 0008 point 2), so the second day starts with
    // CHF 50.00 left, and a budget is refused at the CHF left. Before: USD 80 in all at 0.70, CHF
    // 56.00 at the day's rate (CHF 72.00 left before, CHF 44.00 after).
    const days = [
      { rate: 1.25, usd: 80_000_000, before: 100_000_000, left: "50.00", leftMicro: 50_000_000 },
      { rate: 0.7, usd: 142_857_143, before: 50_000_000, left: "22.00", leftMicro: 22_000_000 },
    ];
    for (const { rate, usd, before, left, leftMicro } of days) {
      const day = await composeWithRolePlayer(
        {},
        overOf(home, { FORERUNNER_CHF_PER_USD: String(rate) }),
      );
      try {
        // Before (at 1.25): CHF 156.25 on every screen, USD 125 kept.
        expect(await figures(day.client, projectId), `at ${rate}`).toEqual({
          settings: 100_000_000,
          me: 100_000_000,
          monthLeft: before,
        });
        expect((await day.client.me()).monthlyCap.usdMicro, `at ${rate}`).toBe(usd);
        await spend(day.rt, 40_000_000, rate);
        expect((await figures(day.client, projectId)).monthLeft, `at ${rate}`).toBe(leftMicro);
        // A session budget a centime above what is left, in CHF at the day's rate: refused.
        const over = Math.ceil((leftMicro + 10_000) / rate);
        expect(
          await refusal(
            day.client.startSession({
              agentId: day.rt.agent.id,
              projectId,
              trigger: "manual",
              budgetUsdMicro: over,
            }),
          ),
          `at ${rate}`,
        ).toBe(monthSaid(left));
        expect(await day.client.sessions({ projectId })).toHaveLength(0);
      } finally {
        await settleSessions(day.rt);
        await day.rt.close();
      }
    }
  }, 120_000);

  it("the default CHF 150.00, made at 0.80, started at 1.25 and at 0.70: every screen says CHF 150.00 and its USD follows the day's rate", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-anchor-default-"));
    homes.push(home);
    const first = await composeWithRolePlayer({}, overOf(home, {}));
    let projectId = "";
    try {
      projectId = await project(first.client);
      expect((await first.client.me()).monthlyCap).toEqual({
        usdMicro: 187_500_000,
        chfMicro: 150_000_000,
      });
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    for (const [rate, usd] of [
      [1.25, 120_000_000],
      [0.7, 214_285_714],
    ] as const) {
      const day = await composeWithRolePlayer(
        {},
        overOf(home, { FORERUNNER_CHF_PER_USD: String(rate) }),
      );
      try {
        // Before (at 0.70): USD 187.50 kept and CHF 131.25 on every screen.
        expect(await figures(day.client, projectId), `at ${rate}`).toEqual({
          settings: 150_000_000,
          me: 150_000_000,
          monthLeft: 150_000_000,
        });
        expect((await day.client.me()).monthlyCap.usdMicro, `at ${rate}`).toBe(usd);
        expect((await day.rt.store.human.mustGet(day.rt.human.id)).monthly_cap_usd_micro).toBe(usd);
      } finally {
        await settleSessions(day.rt);
        await day.rt.close();
      }
    }
  }, 120_000);

  it("an old store's caps read the same way after the upgrade: an earlier version's default mark, a cap it stored with its CHF figure, and a cap with no CHF figure (kept once at the upgrade's rate)", async () => {
    const cases = [
      {
        name: "the default with an earlier version's mark",
        prefs: { monthly_cap_chf_micro: 150_000_000, monthly_cap_default_usd_micro: 187_500_000 },
        usd: 187_500_000,
        shown: 150_000_000,
      },
      {
        name: "CHF 100 set by an earlier version (USD 125 at 0.80)",
        prefs: { monthly_cap_chf_micro: 100_000_000 },
        usd: 125_000_000,
        shown: 100_000_000,
      },
      {
        name: "USD 125 with no CHF figure (a store from before the CHF figure was kept)",
        prefs: {},
        usd: 125_000_000,
        // Kept at the upgrade's first start, at 1.25: CHF 156.25 from then on, at any rate.
        shown: 156_250_000,
      },
    ];
    for (const c of cases) {
      const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-anchor-old-"));
      homes.push(home);
      const old = await composeWithRolePlayer({}, overOf(home, {}));
      let projectId = "";
      try {
        projectId = await project(old.client);
        // The row as the earlier version left it.
        const h = await old.rt.store.human.mustGet(old.rt.human.id);
        const {
          monthly_cap_chf_micro: _chf,
          monthly_cap_default_usd_micro: _mark,
          ...rest
        } = h.notify_prefs;
        await old.rt.store.human.patch(h.id, {
          monthly_cap_usd_micro: c.usd,
          notify_prefs: { ...rest, ...c.prefs },
        } as never);
      } finally {
        await settleSessions(old.rt);
        await old.rt.close();
      }
      for (const rate of [1.25, 0.7]) {
        const day = await composeWithRolePlayer(
          {},
          overOf(home, { FORERUNNER_CHF_PER_USD: String(rate) }),
        );
        try {
          expect(await figures(day.client, projectId), `${c.name} at ${rate}`).toEqual({
            settings: c.shown,
            me: c.shown,
            monthLeft: c.shown,
          });
          const kept = await day.rt.store.human.mustGet(day.rt.human.id);
          expect(kept.notify_prefs.monthly_cap_chf_micro, c.name).toBe(c.shown);
          // The earlier version's mark changes nothing and is taken off.
          expect("monthly_cap_default_usd_micro" in kept.notify_prefs, c.name).toBe(false);
          expect((await day.client.me()).monthlyCap.usdMicro, `${c.name} at ${rate}`).toBe(
            Math.round(c.shown / rate),
          );
        } finally {
          await settleSessions(day.rt);
          await day.rt.close();
        }
      }
    }
  }, 180_000);

  // W8h-wf6-fakerate: the fake's twin is fake-drift-w8i.test.tsx 'CHF 100 set, then the rate
  // moves to 1.25: ...' (the same figures and the same refusal, word for word). sk-carried-nc
  // (W8j-mg4-loglines): the fake's month spend was booked at 0.80, so here too (CHF 30.00 booked,
  // CHF 70.00 left at any rate). Before: spent at 1.25, CHF 53.13 left, as the fake said it.
  it("the fake's month figures at 1.25: CHF 100 set at 0.80, USD 37.50 spent at 0.80, started at 1.25: GET /me {USD 80, CHF 100}, CHF 70.00 left, and the same refusal the fake gives", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-anchor-fake-"));
    homes.push(home);
    const first = await composeWithRolePlayer({}, overOf(home, {}));
    let projectId = "";
    try {
      projectId = await project(first.client);
      await setMonth(first.client, 100);
      await spend(first.rt, 37_500_000, 0.8);
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    const day = await composeWithRolePlayer({}, overOf(home, { FORERUNNER_CHF_PER_USD: "1.25" }));
    try {
      expect((await day.client.me()).monthlyCap).toEqual({
        usdMicro: 80_000_000,
        chfMicro: 100_000_000,
      });
      expect((await day.client.startCheck(projectId)).monthLeft).toEqual({
        usdMicro: 56_000_000,
        chfMicro: 70_000_000,
      });
      expect(
        await refusal(
          day.client.startSession({
            agentId: day.rt.agent.id,
            projectId,
            trigger: "manual",
            budgetUsdMicro: 56_010_000,
          }),
        ),
      ).toBe(monthSaid("70.00"));
    } finally {
      await settleSessions(day.rt);
      await day.rt.close();
    }
  }, 120_000);

  // W8i-chf-anchor's sibling (the session budget, ADR 0008 point 2 as amended 2026-12-03): the
  // project's session budget is the CHF figure the person set, its USD built at the day's rate
  // wherever a session's cap is read (the Start dialog's figure and the session's own cap).
  it("a project's session budget set at CHF 8.00 at 0.80, started at 1.25: the Start dialog and the session both say CHF 8.00, its USD at the day's rate", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-anchor-session-"));
    homes.push(home);
    const first = await composeWithRolePlayer({}, overOf(home, {}));
    let projectId = "";
    try {
      projectId = await project(first.client);
      const sent = await first.client.executeCommands({
        commands: [
          { name: "budget.set", params: { scope: "session", amountChf: 8, project: projectId } },
        ],
        source: "ui",
        confirm: "tap",
        projectId,
      });
      expect(sent.status, JSON.stringify(sent)).toBe("done");
      expect((await first.client.startCheck(projectId)).sessionBudget).toEqual({
        usdMicro: 10_000_000,
        chfMicro: 8_000_000,
      });
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    const day = await composeWithRolePlayer({}, overOf(home, { FORERUNNER_CHF_PER_USD: "1.25" }));
    try {
      // Before: USD 10.00 kept, so CHF 12.50 at 1.25 in the Start dialog and on the session.
      expect((await day.client.startCheck(projectId)).sessionBudget).toEqual({
        usdMicro: 6_400_000,
        chfMicro: 8_000_000,
      });
      const started = await day.client.startSession({
        agentId: day.rt.agent.id,
        projectId,
        trigger: "manual",
      });
      const sessionId = started.session?.id ?? "";
      expect(sessionId, JSON.stringify(started)).not.toBe("");
      const row = await day.rt.store.session.get(sessionId);
      expect(row?.budget_cap_usd_micro).toBe(6_400_000);
      const shown = (await day.client.sessions({ projectId })).find((x) => x.id === sessionId);
      expect(shown?.budgetCap).toEqual({ usdMicro: 6_400_000, chfMicro: 8_000_000 });
    } finally {
      await settleSessions(day.rt);
      await day.rt.close();
    }
  }, 120_000);
});

// w8i-redo-words, wave 8 (W8i-chf-sessiondefault, never cut: money; ADR 0008 point 2). A session
// on a project with no session budget of its own runs with the default, CHF 5.00, its USD built at
// the day's rate. Before, the daemon's default was a USD constant (USD 6.25, CHF 5.00 at 0.80)
// while Settings and budget.set said CHF 5.00 at any rate: at 1.25 the Start dialog said CHF 7.81
// and the session could spend CHF 7.81; at 0.70, CHF 4.38.
describe("w8i-redo-words, wave 8: the default session budget is CHF 5.00 at any rate (W8i-chf-sessiondefault)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  for (const [rate, usdMicro] of [
    ["0.70", 7_142_857],
    ["0.80", 6_250_000],
    ["1.25", 4_000_000],
  ] as const) {
    it(`at ${rate}: Settings, the Start dialog and the session all say CHF 5.00, and the session's cap is CHF 5.00 at that rate`, async () => {
      const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-session-default-"));
      homes.push(home);
      const day = await composeWithRolePlayer(
        {},
        {
          env: { FORERUNNER_HOME: home, FORERUNNER_CHF_PER_USD: rate },
          dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
          stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        },
      );
      try {
        const p = await day.client.createProject({ name: "Cap", goal: "A page" });
        await day.client.createTask(p.id, {
          title: "Write the note",
          outcome: "the note is written",
          acceptanceCriteria: [],
          riskTier: 0,
          priority: "medium",
          status: "ready",
          budgetUsdMicro: 0,
        });
        const row = (await day.client.settings({ scope: "project", scopeId: p.id })).find(
          (s) => s.key === "project.session_cap",
        );
        expect((row?.value as { chfMicro?: number } | undefined)?.chfMicro).toBe(5_000_000);
        expect((await day.client.startCheck(p.id)).sessionBudget).toEqual({
          usdMicro,
          chfMicro: 5_000_000,
        });
        const started = await day.client.startSession({
          agentId: day.rt.agent.id,
          projectId: p.id,
          trigger: "manual",
        });
        const sessionId = started.session?.id ?? "";
        expect(sessionId, JSON.stringify(started)).not.toBe("");
        // The cap the session's budget hook stops at: CHF 5.00 at the day's rate.
        expect((await day.rt.store.session.get(sessionId))?.budget_cap_usd_micro).toBe(usdMicro);
        const shown = (await day.client.sessions({ projectId: p.id })).find(
          (x) => x.id === sessionId,
        );
        expect(shown?.budgetCap).toEqual({ usdMicro, chfMicro: 5_000_000 });
      } finally {
        await settleSessions(day.rt);
        await day.rt.close();
      }
    }, 120_000);
  }
});

// w8i-redo-minor-b, wave 8 (W8i-tc-replycut, W8e-left-66 c): a run whose replies were cut off at
// their length limit and that then paused at a budget left a card that never named the cut (live
// check 4: CHF 0.05 paid for a reply nothing of which could be used). Through the app's own
// routed provider and the Anthropic SDK, against the Messages API stand-in in its max_tokens mode.
describe("w8i-redo-minor-b, wave 8: the budget card names a reply cut off at its length limit (W8i-tc-replycut)", () => {
  it("GET /inbox: the paused task's card says how many replies were cut and what they cost, before what it left", async () => {
    const key = ["sk-ant-api03-", "replycut", "6".repeat(40)].join(""); // not-a-secret
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-replycut-"));
    const model = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0" },
        new ModelCallLog({ file: join(home, "model-calls.jsonl") }),
      ),
    );
    const TITLE = "Write the heron page";
    const standIn = messagesApiStandIn({
      model,
      answerFor: keyRule({}),
      cutReply: cutRule({ words: [TITLE], times: 9 }),
    });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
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
      const me = await client.me();
      const project = await client.createProject({ name: "Birds", goal: "Bird pages" });
      await rt.store.project.patch(project.id, { budget_usd_micro: 100_000 });
      const t = await client.createTask(project.id, {
        title: TITLE,
        outcome: "heron.html exists",
        acceptanceCriteria: ["the page exists"],
        priority: "high",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 0,
        specialist: "coder",
        riskTier: 1,
      });
      const started = await client.startSession({
        agentId: rt.agent.id,
        projectId: project.id,
        trigger: "manual",
      });
      const sessionId = started.session?.id ?? "";
      await eventually(
        async () =>
          !["planned", "running", "paused"].includes((await client.session(sessionId)).status),
        "the session to end",
        async () => `${(await client.session(sessionId)).status}`,
        60_000,
      );
      await settleSessions(rt);
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.taskId === t.id && r.status === "open",
      );
      // The run looked at its folder; its next two replies were cut off (the stand-in's
      // max_tokens mode), and the project's budget refused the third call.
      expect((await rt.store.task.mustGet(t.id)).status).toBe("needs_human");
      expect((await rt.store.run.forTask(t.id)).map((r) => r.outcome)).toEqual(["budget_exceeded"]);
      const lines = (await client.sessionEvents(sessionId)).map((e) => e.text ?? "");
      expect(
        lines.filter((l) => l.includes("reply was cut off")),
        lines.join(" | "),
      ).toEqual([
        "The coder's reply was cut off at its length limit, so nothing of it could be used (CHF 0.03); it was asked again.",
        "The coder's reply was cut off at its length limit, so nothing of it could be used (CHF 0.03); it was asked again.",
      ]);
      expect(card?.title).toBe(
        '"Write the heron page" paused before the project\'s budget ran out',
      );
      // Before: "It stopped before it wrote anything. Ready again once ...", no word of the two
      // replies the run paid for. The figure is the two calls' sum (each about CHF 0.034), CHF
      // 0.068 cut to whole centimes: CHF 0.06, as the two lines' CHF 0.03 add up (A01, ADR 0008
      // amendment of 2026-12-09; before: CHF 0.07, half-up).
      // Review fixup (B2, design section 5 rule 1: a card body is at most two sentences): the
      // body stays what happened and what is next; the cut is said under "Where it stopped", as
      // when the run wrote its note (before the fixup the body was three sentences, the cut
      // first).
      expect(card?.body).toBe(
        "It stopped before it wrote anything. Ready again once you raise the project's budget in Settings; it runs at your next Start.",
      );
      expect(card?.lists ?? []).toEqual([
        {
          label: "Where it stopped",
          items: ["Two of its replies were cut off at their length limit (CHF 0.06)."],
        },
      ]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  it("GET /inbox: a run that wrote its note names the cut under 'Where it stopped', after the note", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const me = await client.me();
      const project = await client.createProject({ name: "Guide", goal: "A guide" });
      const t = await client.createTask(project.id, {
        title: "Write the guide",
        outcome: "guide.md has every part",
        specialist: "coder",
      });
      const row = await rt.store.task.mustGet(t.id);
      const waiting = await rt.store.task.transition(row.id, row.version, "needs_human", "paused", {
        agentId: rt.agent.id,
      });
      const handoff = parseHandoff(
        "Done.\n\nWhere I stopped: part 1 is written.\n\nLeft to do:\n- write part 2\n",
      );
      await fileBudgetStopCard({
        store: rt.store,
        task: waiting,
        session: null,
        humanId: me.id,
        agentId: rt.agent.id,
        runId: null,
        stop: {
          capUsdMicro: 1_000_000,
          spentUsdMicro: 300_000,
          source: "session",
          specialist: "coder",
          stoppedBy: "wrap_up",
        },
        handoff: { ...handoff, stoppedBy: "wrap_up", replyCut: { times: 1, costUsdMicro: 62_500 } },
        now: new Date().toISOString(),
        chfPerUsd: 0.8,
      });
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.taskId === t.id && r.status === "open",
      );
      expect(card?.lists).toEqual([
        {
          label: "Where it stopped",
          items: [
            "part 1 is written.",
            "One of its replies was cut off at its length limit (CHF 0.05).",
          ],
        },
        { label: "Left to do", items: ["write part 2"] },
      ]);
      // Said once: the body does not say it again.
      expect(card?.body ?? "").not.toContain("cut off");
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);
});

/**
 * w8j-chf-budgets, wave 8 (W8j-chf-project, W8j-chf-task, W8i-fd-capmoneyusd,
 * W8i-m7-sessioncapusd; the decision of 2026-12-03 10:55 UTC, ADR 0008's amendment of
 * 2026-12-03): every budget the person sets is the CHF amount they set; what it allows in US
 * dollars follows the day's rate. Before, the project's and a task's budget were stored in USD at
 * the rate of the day they were set, so CHF 20.00 set at 0.80 read CHF 31.25 at 1.25 and CHF
 * 17.50 at 0.70 (Settings, the project page, the task row), and Settings' budget per session
 * carried the USD stored (10000000 for CHF 8.00 at every rate).
 */
describe("w8j-chf-budgets, wave 8: every budget the person sets is the CHF set, its USD at the day's rate", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  const overOf = (home: string, env: Record<string, string>) => ({
    env: { FORERUNNER_HOME: home, ...env },
    dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
    stateUrl: `sqlite:${join(home, "state.sqlite")}`,
  });
  const at = (rate: string): Record<string, string> =>
    rate === "0.80" ? {} : { FORERUNNER_CHF_PER_USD: rate };
  /** Every place the person reads the budgets, and what the caps hook enforces. */
  const figures = async (
    rt: RuntimeApp,
    client: DaemonClient,
    projectId: string,
    taskId: string,
  ) => {
    const rows = await client.settings({ scope: "project", scopeId: projectId });
    const rowValue = (key: string) => rows.find((r) => r.key === key)?.value;
    const task = (await client.tasks(projectId)).find((t) => t.id === taskId);
    const project = await client.project(projectId);
    const stored = await rt.store.project.mustGet(projectId);
    const own = await rt.store.task.mustGet(taskId);
    return {
      settingsBudget: rowValue("project.budget"),
      settingsSession: rowValue("project.session_cap"),
      projectPage: project.budget,
      card: (await client.projects()).find((p) => p.id === projectId)?.budget,
      taskRow: task?.budget,
      sessionBudget: (await client.startCheck(projectId)).sessionBudget,
      enforced: { project: stored.budget_usd_micro, task: own.budget_usd_micro },
    };
  };
  const expected = (usd: { project: number; task: number; session: number }) => ({
    settingsBudget: { usdMicro: usd.project, chfMicro: 20_000_000 },
    settingsSession: { usdMicro: usd.session, chfMicro: 8_000_000 },
    projectPage: { usdMicro: usd.project, chfMicro: 20_000_000 },
    card: { usdMicro: usd.project, chfMicro: 20_000_000 },
    taskRow: { usdMicro: usd.task, chfMicro: 2_000_000 },
    sessionBudget: { usdMicro: usd.session, chfMicro: 8_000_000 },
    enforced: { project: usd.project, task: usd.task },
  });
  const AT = {
    "0.80": { project: 25_000_000, task: 2_500_000, session: 10_000_000 },
    "1.25": { project: 16_000_000, task: 1_600_000, session: 6_400_000 },
    "0.70": { project: 28_571_429, task: 2_857_143, session: 11_428_571 },
  } as const;

  it("CHF 20.00 for the project, CHF 2.00 for a task (New task) and CHF 8.00 per session, set at 0.80; the daemon started again at 1.25, 0.70 and 0.80: Settings, the project page and card, the task row and the start check say CHF 20.00, 2.00 and 8.00, and the caps enforced are those CHF at the day's rate", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8j-chf-"));
    homes.push(home);
    const first = await composeWithRolePlayer({}, overOf(home, {}));
    let projectId = "";
    let taskId = "";
    try {
      projectId = (await first.client.createProject({ name: "Club site", goal: "A page" })).id;
      for (const [scope, amountChf] of [
        ["project", 20],
        ["session", 8],
      ] as const) {
        const set = await first.client.executeCommands({
          commands: [{ name: "budget.set", params: { scope, amountChf, project: projectId } }],
          source: "ui",
          confirm: "tap",
        });
        expect(set.status, JSON.stringify(set)).toBe("done");
      }
      // New task's typed "2", sent as the CHF typed (the dialog's body).
      const task = await first.client.createTask(projectId, {
        title: "Write the menu page",
        outcome: "menu.html lists the dishes",
        riskTier: 0,
        budgetChfMicro: chfToMicro("2") ?? 0,
      });
      taskId = task.id;
      expect(task.budget).toEqual({ usdMicro: 2_500_000, chfMicro: 2_000_000 });
      expect(await figures(first.rt, first.client, projectId, taskId)).toEqual(
        expected(AT["0.80"]),
      );
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    for (const rate of ["1.25", "0.70", "0.80"] as const) {
      const day = await composeWithRolePlayer({}, overOf(home, at(rate)));
      try {
        // Before: CHF 31.25 / 3.13 at 1.25 and CHF 17.50 / 1.75 at 0.70; Settings' budget per
        // session carried USD 10.00 beside CHF 8.00 at every rate.
        expect(await figures(day.rt, day.client, projectId, taskId)).toEqual(expected(AT[rate]));
      } finally {
        await settleSessions(day.rt);
        await day.rt.close();
      }
    }
  }, 120_000);

  it("FORERUNNER_CHF_PER_USD=1.25: the drawer's Edit sends the CHF typed; the line says it, Undo puts back the CHF it had, and the chat's task.update with budget_chf_micro keeps the CHF said", async () => {
    const { rt, client } = await composeWithRolePlayer({}, {}, at("1.25"));
    try {
      const p = await client.createProject({ name: "Price page", goal: "A page of prices" });
      const created = await client.createTask(p.id, {
        title: "Write the price page",
        outcome: "price.html lists the prices",
        riskTier: 0,
        budgetChfMicro: 1_000_000,
      });
      expect(created.budget).toEqual({ usdMicro: 800_000, chfMicro: 1_000_000 });
      const edited = await client.updateTask(created.id, {
        version: created.version,
        budgetChfMicro: 2_400_000,
      });
      expect(edited.budget).toEqual({ usdMicro: 1_920_000, chfMicro: 2_400_000 });
      expect(edited.change?.sentence).toBe('Changed "Write the price page": budget to CHF 2.40.');
      const undone = await client.undoChange(edited.change?.undoToken ?? "");
      expect(undone.status, JSON.stringify(undone)).toBe("done");
      expect((await client.tasks(p.id)).find((t) => t.id === created.id)?.budget).toEqual({
        usdMicro: 800_000,
        chfMicro: 1_000_000,
      });
      const said = await client.executeCommands({
        commands: [
          { name: "task.update", params: { task: created.id, budget_chf_micro: 3_000_000 } },
        ],
        source: "ui",
        confirm: "tap",
      });
      expect(said.status, JSON.stringify(said)).toBe("done");
      expect((await client.tasks(p.id)).find((t) => t.id === created.id)?.budget).toEqual({
        usdMicro: 2_400_000,
        chfMicro: 3_000_000,
      });
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);

  it("an old store (before migration 0012: the project budget CHF 20.00 set with its CHF pair, another project's budget and a task's in USD alone) upgraded at 0.80 shows what it showed, and the CHF holds at 1.25 and 0.70", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8j-chf-old-"));
    homes.push(home);
    const first = await composeWithRolePlayer({}, overOf(home, {}));
    let paired = "";
    let bare = "";
    let taskId = "";
    try {
      paired = (await first.client.createProject({ name: "Club site", goal: "A page" })).id;
      bare = (await first.client.createProject({ name: "Bakery", goal: "A page" })).id;
      const set = await first.client.executeCommands({
        commands: [
          { name: "budget.set", params: { scope: "project", amountChf: 20, project: paired } },
        ],
        source: "ui",
        confirm: "tap",
      });
      expect(set.status, JSON.stringify(set)).toBe("done");
      taskId = (
        await first.client.createTask(bare, {
          title: "Write the bread page",
          outcome: "bread.html lists the loaves",
          riskTier: 0,
        })
      ).id;
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    // The store as 1.0.x left it: no CHF columns, schema version 11; the bare project's budget and
    // the task's set in USD alone (USD 25.00 and USD 2.50: CHF 20.00 and CHF 2.00 at 0.80).
    const db = await openSqlite(join(home, "state.sqlite"));
    try {
      await db.exec(`ALTER TABLE "project" DROP COLUMN "budget_chf_micro"`);
      await db.exec(`ALTER TABLE "task" DROP COLUMN "budget_chf_micro"`);
      await db.query(`DELETE FROM "schema_migrations" WHERE "version" = ?`, [12]);
      await db.query(`UPDATE "project" SET "budget_usd_micro" = ? WHERE "id" = ?`, [
        25_000_000,
        bare,
      ]);
      await db.query(`UPDATE "task" SET "budget_usd_micro" = ? WHERE "id" = ?`, [
        2_500_000,
        taskId,
      ]);
    } finally {
      await db.close();
    }
    const read = async (client: DaemonClient) => {
      const rows = await client.settings();
      const budgetOf = (id: string) =>
        rows.find((r) => r.key === "project.budget" && r.scopeId === id)?.value;
      return {
        paired: budgetOf(paired),
        bare: budgetOf(bare),
        task: (await client.tasks(bare)).find((t) => t.id === taskId)?.budget,
      };
    };
    for (const rate of ["0.80", "1.25", "0.70"] as const) {
      const day = await composeWithRolePlayer({}, overOf(home, at(rate)));
      try {
        const usd = AT[rate];
        expect(await read(day.client)).toEqual({
          paired: { usdMicro: usd.project, chfMicro: 20_000_000 },
          bare: { usdMicro: usd.project, chfMicro: 20_000_000 },
          task: { usdMicro: usd.task, chfMicro: 2_000_000 },
        });
      } finally {
        await settleSessions(day.rt);
        await day.rt.close();
      }
    }
  }, 120_000);

  it("a session at 1.25 under a project budget of CHF 0.06 set at 0.80 stops at CHF 0.06: nothing past it is spent, the result says CHF 0.06, and the caps hook holds USD 0.048", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8j-chf-stop-"));
    homes.push(home);
    const first = await composeWithRolePlayer({}, overOf(home, {}));
    let projectId = "";
    try {
      projectId = (
        await first.client.createProject({ name: "Bird notes", goal: "Notes about birds" })
      ).id;
      const set = await first.client.executeCommands({
        commands: [
          {
            name: "budget.set",
            params: { scope: "project", amountChf: 0.06, project: projectId },
          },
        ],
        source: "ui",
        confirm: "tap",
      });
      expect(set.status, JSON.stringify(set)).toBe("done");
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    const { rt, client } = await composeWithRolePlayer(
      { FORERUNNER_BENCH_USAGE: "heron:40000" },
      overOf(home, at("1.25")),
    );
    try {
      const me = await client.me();
      expect((await rt.store.project.mustGet(projectId)).budget_usd_micro).toBe(48_000);
      const heron = await client.createTask(projectId, {
        title: "Write the heron page",
        outcome: "heron.md exists",
        riskTier: 1,
        specialist: "coder",
        priority: "high",
      });
      const started = await client.startSession({ agentId: rt.agent.id, projectId });
      const sessionId = started.session?.id ?? "";
      expect(sessionId, JSON.stringify(started)).not.toBe("");
      await eventually(
        async () =>
          ["completed", "stopped", "failed", "killed"].includes(
            (await client.session(sessionId)).status,
          ),
        "the session to end",
        async () => (await client.session(sessionId)).status,
        30_000,
      );
      await settleSessions(rt);
      const session = await client.session(sessionId);
      // The stand-in's call costs USD 0.042 (CHF 0.0526 at 1.25); a second would pass the CHF 0.06
      // set, so the run paused before it: nothing past CHF 0.06 is spent at the day's rate.
      const spent = await rt.store.costLedger.sum({ projectId });
      expect(spent.usd_micro).toBeGreaterThan(0);
      expect(spent.usd_micro).toBeLessThanOrEqual(48_000);
      expect(spent.chf_micro).toBeLessThanOrEqual(60_000);
      expect(session.statusText).toBe("Ended before the project's budget ran out");
      // Before: "CHF 0.09" (USD 0.075 stored at 0.80, read at 1.25), and the hook held USD 0.075.
      expect(session.summary).toBe(
        "\"Write the heron page\" paused before the project's budget of CHF 0.06 ran out: it is ready again once you raise that budget, for your next Start.\nEnded before the project's budget of CHF 0.06 ran out. CHF 0.05.",
      );
      const task = (await client.tasks(projectId)).find((t) => t.id === heron.id);
      expect(task?.display?.label).toBe("Paused before the project's budget ran out");
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.taskId === heron.id && r.status === "open",
      );
      expect(card?.title).toBe(
        '"Write the heron page" paused before the project\'s budget ran out',
      );
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 90_000);
});

/**
 * w8j-chf-budgets, wave 8 (W8j-chf-credcap): the Claude subscription's allowance typed in
 * Settings is the CHF kept; the USD the plan share is worked out on follows the day's rate.
 * Before: CHF 160 set at 0.70 was stored as USD 228.57 and the field read CHF 285.71 at 1.25.
 */
describe("w8j-chf-budgets, wave 8: the allowance set in Settings is the CHF set", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  const overOf = (home: string, env: Record<string, string>) => ({
    env: { FORERUNNER_HOME: home, ...env },
    dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
    stateUrl: `sqlite:${join(home, "state.sqlite")}`,
  });

  it("CHF 160 a month set at 0.70 reads CHF 160 at 1.25, 0.80 and 0.70 in Settings, with its USD at each day's rate", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8j-plan-"));
    homes.push(home);
    const first = await composeWithRolePlayer({}, overOf(home, { FORERUNNER_CHF_PER_USD: "0.70" }));
    try {
      const saved = await first.client.setPlanAllowance(160);
      expect(saved).toMatchObject({ chfMonthly: 160, usdMonthly: 228.57, origin: "config" });
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    for (const [rate, usdMonthly] of [
      ["1.25", 128],
      ["0.80", 200],
      ["0.70", 228.57],
    ] as const) {
      const day = await composeWithRolePlayer(
        {},
        overOf(home, rate === "0.80" ? {} : { FORERUNNER_CHF_PER_USD: rate }),
      );
      try {
        expect(await day.client.planAllowance()).toMatchObject({
          chfMonthly: 160,
          usdMonthly,
          chfPerUsd: Number(rate),
          origin: "config",
        });
        // (This harness composes with `config: null`; the composed allowance and the billing
        // row's are packages/runtime/test/plan-allowance-route.test.ts's wave 8 case.)
      } finally {
        await settleSessions(day.rt);
        await day.rt.close();
      }
    }
  }, 120_000);
});

/**
 * w8j-carried-rest, wave 8 (W8j-chf-setupallowance, never cut: money; ADR 0008 point 2). The
 * allowance typed at `fr setup`'s question was asked in USD and kept as that USD only, so the CHF
 * Settings read moved with the rate until it was saved again there (CHF 160 meant at 0.80, typed
 * as USD 200, read CHF 250.00 at 1.25). The question asks in CHF and config.json keeps the CHF
 * typed (`planChfMonthly`), as a Settings save does.
 */
describe("w8j-carried-rest, wave 8: the allowance typed at setup is the CHF typed (W8j-chf-setupallowance)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  const overOf = (home: string, env: Record<string, string>) => ({
    env: { FORERUNNER_HOME: home, ...env },
    dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
    stateUrl: `sqlite:${join(home, "state.sqlite")}`,
  });

  it("CHF 160 a month typed at the setup question at 0.80 reads CHF 160 in Settings at 1.25, 0.70 and 0.80", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8j-setup-plan-"));
    homes.push(home);
    const oauth = ["sk-ant-oat01-", "setupallowance", "8".repeat(40)].join(""); // not-a-secret
    const asked: string[] = [];
    await runSetup(new MemoryVault(), {
      nonInteractive: false,
      installRecord: false,
      subscriptionToken: oauth,
      env: { FORERUNNER_HOME: home },
      prompt: async (question) => {
        asked.push(question);
        return question.trim().startsWith("Plan allowance") ? "160" : "";
      },
    });
    expect(asked.find((q) => q.trim().startsWith("Plan allowance"))).toMatch(
      /Enter an amount of CHF/,
    );
    for (const [rate, usdMonthly] of [
      ["1.25", 128],
      ["0.70", 228.57],
      ["0.80", 200],
    ] as const) {
      const day = await composeWithRolePlayer(
        {},
        overOf(home, rate === "0.80" ? {} : { FORERUNNER_CHF_PER_USD: rate }),
      );
      try {
        // Before: the 160 typed at the USD question read CHF 200.00 at 1.25 and 112.00 at 0.70.
        expect(await day.client.planAllowance()).toMatchObject({
          chfMonthly: 160,
          usdMonthly,
          chfPerUsd: Number(rate),
          origin: "config",
        });
      } finally {
        await settleSessions(day.rt);
        await day.rt.close();
      }
    }
  }, 120_000);
});

/**
 * w8j-chf-budgets, wave 8 (W8j-chf-credcap): a monthly job's run cap typed in Settings (the
 * calibration's "Budget for the run (CHF)") is the CHF kept; the run is held to that CHF's USD
 * at the day's rate. Before: stored as USD 10.00 only, it read CHF 12.50 at 1.25 and CHF 7.00
 * at 0.70, and the run was held to USD 10.00 at every rate.
 */
describe("w8j-chf-budgets, wave 8: a monthly job's run cap set in Settings is the CHF set", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  const overOf = (home: string, env: Record<string, string>) => ({
    env: { FORERUNNER_HOME: home, ...env },
    dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
    stateUrl: `sqlite:${join(home, "state.sqlite")}`,
  });

  it("the calibration's CHF 8.00 set at 0.80 reads CHF 8.00 at 1.25, 0.70 and 0.80, and the run's cap is its USD at each day's rate", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8j-jobs-"));
    homes.push(home);
    const first = await composeWithRolePlayer({}, overOf(home, {}));
    try {
      // What Settings sends for "CHF 8.00" at 0.80 (SettingsFields: budget_usd and budget_chf).
      const set = await first.client.executeCommands({
        commands: [
          {
            name: "settings.set",
            params: {
              key: "calibration",
              value: {
                enabled: true,
                day: 1,
                time: "06:00",
                budget_usd: 10,
                budget_chf: 8,
                tier: 1,
              },
            },
          },
        ],
        source: "ui",
        confirm: "tap",
      });
      expect(set.status, JSON.stringify(set)).toBe("done");
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    for (const [rate, usd] of [
      ["1.25", 6.4],
      ["0.70", 11.43],
      ["0.80", 10],
    ] as const) {
      const day = await composeWithRolePlayer(
        {},
        overOf(home, rate === "0.80" ? {} : { FORERUNNER_CHF_PER_USD: rate }),
      );
      try {
        const row = (await day.client.settings()).find((s) => s.key === "human.calibration");
        expect(row?.value).toMatchObject({ budget_chf: 8, budget_usd: usd });
        // The cap the run is held to: the CHF's USD at this day's rate.
        const prefs = (await day.rt.store.human.mustGet(day.rt.human.id)).notify_prefs;
        expect(calibrationSettingsOf(prefs, Number(rate)).budgetUsdMicro).toBe(
          Math.round(8_000_000 / Number(rate)),
        );
      } finally {
        await settleSessions(day.rt);
        await day.rt.close();
      }
    }
  }, 120_000);
});

/**
 * w8j-chf-budgets, wave 8 (the old-store check, 2026-12-04: "a store made by 3ca9f16b's code with
 * every budget set in CHF at 0.80 opened at 1.25 and 0.70: same CHF everywhere"). The earlier
 * version's Settings sent a monthly job's run cap as USD only (`budget_usd` 7.50 for CHF 6.00 at
 * 0.80) and kept the allowance as USD only (config.json's `planUsdMonthly` 200 for CHF 160), so
 * opened at 1.25 they read CHF 9.38, CHF 6.25 and CHF 250.00. A job cap stored as USD only reads
 * as its CHF at 0.80 (migration 0012's rate for a row without a CHF figure); the allowance's CHF is
 * the one that Settings save typed (its audit row), written to config.json at the start.
 */
describe("w8j-chf-budgets, wave 8: a store an earlier version wrote reads the CHF the person set", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  const overOf = (home: string, env: Record<string, string>) => ({
    env: { FORERUNNER_HOME: home, ...env },
    dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
    stateUrl: `sqlite:${join(home, "state.sqlite")}`,
  });

  it("the calibration's CHF 6.00, the handover test's CHF 4.00 and the allowance's CHF 160 set in an earlier version at 0.80 read CHF 6.00, 4.00 and 160 at 1.25 and 0.70, and the run caps are those CHF at each day's rate", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8j-old-"));
    homes.push(home);
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    const first = await composeWithRolePlayer({}, overOf(home, {}));
    let projectId = "";
    try {
      projectId = (await first.client.createProject({ name: "Club site", goal: "A page" })).id;
      // What the earlier version stored for the run caps typed in Settings at 0.80: USD only.
      const human = await first.rt.store.human.mustGet(first.rt.human.id);
      await first.rt.store.human.patch(human.id, {
        notify_prefs: {
          ...human.notify_prefs,
          calibration: { enabled: true, day: 1, time: "06:00", budget_usd: 7.5, tier: 1 },
        },
      });
      const project = await first.rt.store.project.mustGet(projectId);
      await first.rt.store.project.patch(projectId, {
        settings: {
          ...project.settings,
          handover: { enabled: true, day: 2, time: "08:00", budget_usd: 5 },
        },
      });
      // The allowance saved in Settings at 0.80; the earlier version kept only its USD.
      expect(await first.client.setPlanAllowance(160)).toMatchObject({ chfMonthly: 160 });
      const config = JSON.parse(readFileSync(configPath(dirs), "utf8")) as Record<string, unknown>;
      writeFileSync(
        configPath(dirs),
        `${JSON.stringify({ ...config, subscription: { planUsdMonthly: 200 } }, null, 2)}\n`,
      );
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    for (const [rate, calibrationUsd, handoverUsd, planUsd] of [
      ["1.25", 4.8, 3.2, 128],
      ["0.70", 8.57, 5.71, 228.57],
    ] as const) {
      const day = await composeWithRolePlayer({}, overOf(home, { FORERUNNER_CHF_PER_USD: rate }));
      try {
        const rows = await day.client.settings({ scope: "project", scopeId: projectId });
        expect(rows.find((s) => s.key === "human.calibration")?.value).toMatchObject({
          budget_chf: 6,
          budget_usd: calibrationUsd,
        });
        expect(rows.find((s) => s.key === "project.handover")?.value).toMatchObject({
          budget_chf: 4,
          budget_usd: handoverUsd,
        });
        expect(await day.client.planAllowance()).toMatchObject({
          chfMonthly: 160,
          usdMonthly: planUsd,
          chfPerUsd: Number(rate),
          origin: "config",
        });
        // The caps the runs are held to: those CHF at this day's rate.
        const prefs = (await day.rt.store.human.mustGet(day.rt.human.id)).notify_prefs;
        expect(calibrationSettingsOf(prefs, Number(rate)).budgetUsdMicro).toBe(
          Math.round(6_000_000 / Number(rate)),
        );
        const settings = (await day.rt.store.project.mustGet(projectId)).settings;
        expect(handoverSettingsOf(settings, Number(rate))?.budgetUsdMicro).toBe(
          Math.round(4_000_000 / Number(rate)),
        );
        // The CHF typed is kept in config.json from the first start on.
        const stored = JSON.parse(readFileSync(configPath(dirs), "utf8")) as {
          subscription?: Record<string, unknown>;
        };
        expect(stored.subscription).toMatchObject({ planChfMonthly: 160 });
      } finally {
        await settleSessions(day.rt);
        await day.rt.close();
      }
    }
  }, 120_000);
});

// w8j-start-truth, wave 8 (W8j-chf-queuedstart and W8j-rvchf-sessioncap, never cut: money; ADR
// 0008 point 2 and its amendment of 2026-12-04). A session's budget is the CHF the person typed;
// what it allows in US dollars follows the rate of the moment the session starts. Before, the
// Start dialog sent USD built at the day's rate, a Start kept for a credential's reset kept that
// USD, and the session kept its cap as USD: CHF 8.00 typed at 0.80 (USD 10.00) ran on CHF 12.50
// at 1.25 and on CHF 7.00 at 0.70, and the session's page read those figures after a restart.
describe("w8j-start-truth, wave 8: a session's budget is the CHF typed, at the rate of the day it runs (W8j-chf-queuedstart, W8j-rvchf-sessioncap)", () => {
  const oauth = ["sk-ant-oat01-", "starttruth", "8".repeat(40)].join(""); // not-a-secret
  const apiKey = ["sk-ant-api03-", "starttruth", "9".repeat(40)].join(""); // not-a-secret
  // 11:40 in Zurich.
  const resetAt = "2026-03-05T10:40:00.000Z";
  const CHF_8 = 8_000_000;
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  /** Claude Code on the subscription: at its limit on the first turn when `limitFirst`. */
  const claudeCode =
    (calls: string[], limitFirst: boolean): NonNullable<ComposeOptions["sdkQuery"]> =>
    ({ prompt }) => {
      calls.push(prompt);
      const atLimit = limitFirst && calls.length <= 1;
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
            id: `m${calls.length}`,
            content: [{ type: "text", text: "Wrote it. Lesson: none." }],
            usage: { input_tokens: 10, output_tokens: 5 },
          },
        };
        yield { type: "result", subtype: "success", is_error: false, result: "Wrote it." };
      })();
    };

  /** The daemon on `home` at `rate` CHF per USD (a start of the app on a day at that rate). */
  async function compose(
    home: string,
    clock: SimulatedClock,
    rate: number,
    calls: string[],
    limitFirst = false,
  ) {
    if (!homes.includes(home)) homes.push(home);
    const env = { FORERUNNER_HOME: home };
    const rt = await composeRuntime({
      env,
      dirs: appDirs({ env }),
      config: null,
      clock,
      chfPerUsd: rate,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault({ anthropic_subscription_token: oauth, anthropic_api_key: apiKey }),
      provider: new AcceptingCriticProvider(
        new ScriptedProvider([{ text: "Done on the API key. Lesson: none." }], clock),
      ),
      sdkQuery: claudeCode(calls, limitFirst),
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
    return { rt, client };
  }

  const addReady = (client: DaemonClient, projectId: string, title: string) =>
    client.createTask(projectId, {
      title,
      outcome: `${title} is done`,
      acceptanceCriteria: ["it is done"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
      specialist: "coder",
      riskTier: 0,
    });

  /** The subscription's row rests until `until` (its usage limit), as the router writes it. */
  async function restSubscription(rt: RuntimeApp, until: string) {
    const row = (await rt.store.billingSource.list({ human_id: rt.human.id }, { limit: 10 })).find(
      (r) => r.kind === "subscription",
    );
    if (!row) throw new Error("no subscription row");
    await rt.store.billingSource.update(row.id, row.version, {
      limits: { ...(row.limits as Record<string, unknown>), restingUntil: until } as never,
    });
  }

  /** The project's sessions started at the reset (the kept start's, or the continuation's). */
  const atReset = async (rt: RuntimeApp, projectId: string) =>
    (await rt.store.session.list({ project_id: projectId } as never, { limit: 10 })).filter(
      (s) => s.trigger === "budget_reset",
    );

  /** At the reset, the kept start starts; its session's row once it has ended. */
  async function startAtReset(rt: RuntimeApp, clock: SimulatedClock, projectId: string) {
    clock.set(Date.parse("2026-03-05T10:41:00Z"));
    expect(await rt.billing.waits.wake()).toBe(1);
    await eventually(
      async () => (await atReset(rt, projectId)).some((s) => s.ended_at),
      "the session started at the reset to end",
      async () => JSON.stringify((await atReset(rt, projectId)).map((s) => s.status)),
      20_000,
    );
    await settleSessions(rt);
    const [row] = await atReset(rt, projectId);
    if (!row) throw new Error("no session at the reset");
    return row;
  }

  it.each([
    [1.25, 6_400_000, 0.7, 11_428_571],
    [0.7, 11_428_571, 1.25, 6_400_000],
  ])(
    "POST /sessions with budgetChfMicro (CHF 8.00) kept at 0.80 for the reset and started at %s: the session runs on CHF 8.00 (USD %i); its page and its meter say CHF 8.00, also after a restart at %s",
    async (rate, usd, laterRate, laterUsd) => {
      const home = mkdtempSync(join(tmpdir(), "fr-ui-real-st-chf-kept-"));
      const clock = new SimulatedClock("2026-03-05T08:00:00Z");
      const calls: string[] = [];
      let projectId = "";
      let sessionId = "";
      const first = await compose(home, clock, 0.8, calls);
      try {
        const { client, rt } = first;
        const project = await client.createProject({ name: "Quote page", goal: "A note" });
        projectId = project.id;
        await addReady(client, project.id, "Write note A");
        await restSubscription(rt, resetAt);
        const agentId = (await client.agents())[0]?.id ?? "";
        // The Start dialog sends the CHF typed (before: the USD at the day's rate, USD 10.00).
        const kept = await client.startSession({
          agentId,
          projectId: project.id,
          budgetChfMicro: CHF_8,
        });
        expect(kept.result).toBe("kept");
        expect(await rt.store.session.list({ project_id: project.id } as never)).toEqual([]);
      } finally {
        await settleSessions(first.rt);
        await first.rt.close();
      }
      // The app starts again on a day at another rate; at the reset the kept Start starts.
      const second = await compose(home, clock, rate, calls);
      try {
        const row = await startAtReset(second.rt, clock, projectId);
        sessionId = row.id;
        // Where it stops: the cap it ran with is CHF 8.00 at today's rate (before: USD 10.00,
        // CHF 12.50 at 1.25 and CHF 7.00 at 0.70).
        expect(row.budget_cap_usd_micro).toBe(usd);
        expect(row.budget_cap_chf_micro).toBe(CHF_8);
        // The session's page and its meter (SpendBar reads `budgetCap`).
        expect((await second.client.session(sessionId)).budgetCap).toEqual({
          usdMicro: usd,
          chfMicro: CHF_8,
        });
        // Its log's first line says the same figure.
        const started = (await second.client.sessionEvents(sessionId)).find(
          (e) => e.type === "session.started",
        );
        expect(started?.text ?? "").toContain("CHF 8.00");
      } finally {
        await settleSessions(second.rt);
        await second.rt.close();
      }
      // W8j-rvchf-sessioncap: read again after a restart at a third rate, the cap is still the
      // CHF it ran with (before: USD kept, so CHF 8.00 read CHF 4.48 or CHF 14.63).
      const third = await compose(home, clock, laterRate, calls);
      try {
        expect((await third.client.session(sessionId)).budgetCap).toEqual({
          usdMicro: laterUsd,
          chfMicro: CHF_8,
        });
        const started = (await third.client.sessionEvents(sessionId)).find(
          (e) => e.type === "session.started",
        );
        expect(started?.text ?? "").toContain("CHF 8.00");
      } finally {
        await settleSessions(third.rt);
        await third.rt.close();
      }
    },
    120_000,
  );

  it("a Start an earlier version kept with USD 10.00 only is read at 0.80 (CHF 8.00) and runs on CHF 8.00 at 1.25 (USD 6.40)", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-st-chf-old-"));
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const calls: string[] = [];
    let projectId = "";
    const first = await compose(home, clock, 0.8, calls);
    try {
      const { client, rt } = first;
      const project = await client.createProject({ name: "Quote page", goal: "A note" });
      projectId = project.id;
      await addReady(client, project.id, "Write note A");
      await restSubscription(rt, resetAt);
      const agentId = (await client.agents())[0]?.id ?? "";
      expect((await client.startSession({ agentId, projectId: project.id })).result).toBe("kept");
      // As an earlier version stored it: the USD at the day's rate, no CHF figure.
      const row = (
        await rt.store.billingSource.list({ human_id: rt.human.id }, { limit: 10 })
      ).find((r) => r.kind === "subscription");
      if (!row) throw new Error("no subscription row");
      const limits = row.limits as { waiting?: Array<Record<string, unknown>> };
      const waiting = (limits.waiting ?? []).map((w) =>
        w.projectId === project.id
          ? { ...w, kept: { by: "person", budgetUsdMicro: 10_000_000, at: clock.nowIso() } }
          : w,
      );
      expect(waiting.some((w) => w.projectId === project.id)).toBe(true);
      await rt.store.billingSource.update(row.id, row.version, {
        limits: { ...limits, waiting } as never,
      });
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    const second = await compose(home, clock, 1.25, calls);
    try {
      const row = await startAtReset(second.rt, clock, projectId);
      expect(row.budget_cap_chf_micro).toBe(CHF_8);
      expect(row.budget_cap_usd_micro).toBe(6_400_000);
    } finally {
      await settleSessions(second.rt);
      await second.rt.close();
    }
  }, 120_000);

  it("a session started at 0.80 with CHF 8.00 that ended to wait: after a restart at 1.25 its page, Continue's figure and the session that goes on at the reset all hold CHF 8.00", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-st-chf-wait-"));
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const calls: string[] = [];
    let projectId = "";
    let sessionId = "";
    const first = await compose(home, clock, 0.8, calls, true);
    try {
      const { client, rt } = first;
      const project = await client.createProject({ name: "Quote page", goal: "A note" });
      projectId = project.id;
      await addReady(client, project.id, "Write note A");
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({
        agentId,
        projectId: project.id,
        budgetChfMicro: CHF_8,
      });
      expect(started.result).toBe("started");
      sessionId = started.session?.id ?? "";
      await eventually(
        async () =>
          !["running", "paused", "planned"].includes((await client.session(sessionId)).status),
        "the session to end at the limit",
        async () => (await client.session(sessionId)).status,
        20_000,
      );
      await settleSessions(rt);
      const ended = await client.session(sessionId);
      expect(ended.budgetCap).toEqual({ usdMicro: 10_000_000, chfMicro: CHF_8 });
      // The subscription's turn at its limit costs nothing.
      expect(ended.spent.usdMicro).toBe(0);
      expect(ended.waitBlock?.budgetLeft.chfMicro).toBe(CHF_8);
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    const second = await compose(home, clock, 1.25, calls, true);
    try {
      const { client, rt } = second;
      // While it waits, after the restart: the page, the meter and Continue's figure.
      const waiting = await client.session(sessionId);
      expect(waiting.budgetCap).toEqual({ usdMicro: 6_400_000, chfMicro: CHF_8 });
      expect(waiting.waitBlock?.budgetLeft).toEqual({ usdMicro: 6_400_000, chfMicro: CHF_8 });
      // At the reset it goes on with the rest of its budget: CHF 8.00, USD 6.40 today.
      const row = await startAtReset(rt, clock, projectId);
      expect((row.plan as { startedBy?: { by?: string } }).startedBy?.by).toBe("continuation");
      expect(row.budget_cap_chf_micro).toBe(CHF_8);
      expect(row.budget_cap_usd_micro).toBe(6_400_000);
    } finally {
      await settleSessions(second.rt);
      await second.rt.close();
    }
  }, 120_000);

  // fixup-w8j-start-truth (review blocking 1, validation rule 3). The Start dialog asks the start
  // check with the CHF typed (`GET /projects/:id/start-check?budgetChfMicro=`) each time the
  // figure changes, and shows the plan, the work left for later and the larger task from the
  // answer. Through the client against the real daemon at a rate other than 0.80: the session
  // budget is the CHF typed at today's rate, and the plan is sized with it. A task that fits the
  // work of CHF 8.00 but not that of the CHF 5.00 default runs only when CHF 8.00 is asked; the
  // query name or its handling drifting on the daemon would size the dialog with the default.
  it.each([
    [1.25, 6_400_000, 4_000_000],
    [0.7, 11_428_571, 7_142_857],
  ])(
    "GET start-check with budgetChfMicro (CHF 8.00) at %s: the session budget is CHF 8.00 (USD %i), and a task larger than the work of the CHF 5.00 default (USD %i) runs in it",
    async (rate, usd8, usd5) => {
      const home = mkdtempSync(join(tmpdir(), "fr-ui-real-st-chf-check-"));
      const clock = new SimulatedClock("2026-03-05T08:00:00Z");
      const { rt, client } = await compose(home, clock, rate, []);
      try {
        const project = await client.createProject({ name: "Quote page", goal: "A note" });
        const task = await addReady(client, project.id, "Write the long page");
        // The project's default (CHF 5.00) and the CHF typed, each at today's rate.
        const byDefault = await client.startCheck(project.id);
        expect(byDefault.sessionBudget).toEqual({ usdMicro: usd5, chfMicro: 5_000_000 });
        const typed = await client.startCheck(project.id, { budgetChfMicro: CHF_8 });
        expect(typed.sessionBudget).toEqual({ usdMicro: usd8, chfMicro: CHF_8 });
        const work5 = byDefault.workBudget.usdMicro;
        const work8 = typed.workBudget.usdMicro;
        expect(work5).toBeLessThan(work8);
        // Setup, not under test: the task's own estimate sits between the two work budgets (its
        // price is that estimate plus its review part, read from the check itself).
        const priceOf = (check: Awaited<ReturnType<DaemonClient["startCheck"]>>) =>
          [...check.runnable, ...check.overBudget].find((t) => t.taskId === task.id)?.estimate
            .usdMicro ??
          (check.oversized?.taskId === task.id ? check.oversized.estimate.usdMicro : undefined);
        await rt.store.task.patch(task.id, { est_cost_usd_micro: 1 });
        const small = priceOf(await client.startCheck(project.id, { budgetChfMicro: CHF_8 }));
        if (small === undefined) throw new Error("the check does not price the task");
        const between = Math.floor((work5 + work8) / 2);
        await rt.store.task.patch(task.id, { est_cost_usd_micro: between - (small - 1) });
        // With the CHF typed, it is the plan; nothing is left out or larger than the work.
        const fits = await client.startCheck(project.id, { budgetChfMicro: CHF_8 });
        const price = priceOf(fits) ?? 0;
        expect(price, `price ${price} between ${work5} and ${work8}`).toBeGreaterThan(work5);
        expect(price).toBeLessThanOrEqual(work8);
        expect(fits.sessionBudget).toEqual({ usdMicro: usd8, chfMicro: CHF_8 });
        expect(fits.runnable.map((t) => t.title)).toEqual(["Write the long page"]);
        expect(fits.overBudget).toEqual([]);
        expect(fits.oversized).toBeNull();
        // With the default, it is larger than the work: the dialog says so beside its Start.
        const without = await client.startCheck(project.id);
        expect(without.sessionBudget).toEqual({ usdMicro: usd5, chfMicro: 5_000_000 });
        expect(without.runnable).toEqual([]);
        expect(without.oversized?.taskId).toBe(task.id);
        // The CHF typed wins over a USD figure an older caller sends beside it.
        const both = await client.startCheck(project.id, {
          budgetChfMicro: CHF_8,
          budgetUsdMicro: 1_000_000,
        });
        expect(both.sessionBudget).toEqual({ usdMicro: usd8, chfMicro: CHF_8 });
        expect(both.runnable.map((t) => t.taskId)).toEqual([task.id]);
        // Nothing started: a check costs nothing and runs nothing.
        expect(await rt.store.session.list({ project_id: project.id } as never)).toEqual([]);
      } finally {
        await settleSessions(rt);
        await rt.close();
      }
    },
    60_000,
  );
});

/**
 * w8j-carried-rest, wave 8 (W8j-chf-jobdefaults, never cut: money; ADR 0008 point 2 and the
 * W8i-chf-sessiondefault rule). When the person set no run cap for the monthly calibration or
 * the handover test, the default was a USD constant (USD 10 and USD 5), so its CHF moved with
 * the rate: at 1.25 Settings said "up to about CHF 12.50" and the handover row CHF 6.25, at 0.70
 * CHF 7.00 and CHF 3.50, beside a set value that stays. The defaults are CHF 8.00 and CHF 4.00
 * now, the USD built at the day's rate as the session default CHF 5.00 is.
 */
describe("w8j-carried-rest, wave 8: the monthly jobs' default run caps are CHF (W8j-chf-jobdefaults)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("GET /settings, the calibration's run and the handover's run say CHF 8.00 and CHF 4.00 at 0.70, 0.80 and 1.25", async () => {
    for (const rate of ["0.70", "0.80", "1.25"] as const) {
      const home = mkdtempSync(join(tmpdir(), `fr-ui-real-w8j-jobdef-${rate}-`));
      homes.push(home);
      const day = await composeWithRolePlayer(
        {},
        {
          env: {
            FORERUNNER_HOME: home,
            ...(rate === "0.80" ? {} : { FORERUNNER_CHF_PER_USD: rate }),
          },
          dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
          stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        },
      );
      try {
        const project = await day.client.createProject({ name: "Kite club", goal: "The pages" });
        // The handover test turned on in Settings with no run cap of its own (its dialog's
        // budget left as it came).
        const on = await day.client.executeCommands({
          commands: [
            {
              name: "settings.set",
              params: {
                key: "handover",
                project: project.id,
                value: { enabled: true, day: 2, time: "08:00" },
              },
            },
          ],
          source: "ui",
          confirm: "tap",
        });
        expect(on.status, JSON.stringify(on)).toBe("done");
        const rows = await day.client.settings({ scope: "project", scopeId: project.id });
        const calibration = rows.find((s) => s.key === "human.calibration");
        // Before: 12.5 at 1.25, 7 at 0.70. The USD beside it is what CHF 8.00 allows today,
        // so the dialog sends the USD of the CHF typed at the day's rate.
        expect(calibration?.value, rate).toMatchObject({
          budget_chf: 8,
          budget_usd: Math.round((8 / Number(rate)) * 100) / 100,
        });
        expect(calibration?.description).toBe(
          "Once a month the critic is graded on the test sets: on by default, day 1 at 06:00, up to about CHF 8.00, grading the light review",
        );
        // Before: 6.25 at 1.25, 3.5 at 0.70.
        const handover = rows.find((s) => s.key === "project.handover");
        expect(handover?.value, rate).toMatchObject({
          enabled: true,
          budget_chf: 4,
          budget_usd: Math.round((4 / Number(rate)) * 100) / 100,
        });
        // The caps the runs are held to: CHF 8.00 and CHF 4.00 at this day's rate.
        const prefs = (await day.rt.store.human.mustGet(day.rt.human.id)).notify_prefs;
        expect(calibrationSettingsOf(prefs, Number(rate)).budgetUsdMicro, rate).toBe(
          Math.round(8_000_000 / Number(rate)),
        );
        const settings = (await day.rt.store.project.mustGet(project.id)).settings;
        expect(handoverSettingsOf(settings, Number(rate))?.budgetUsdMicro, rate).toBe(
          Math.round(4_000_000 / Number(rate)),
        );
      } finally {
        await settleSessions(day.rt);
        await day.rt.close();
      }
    }
  }, 120_000);
});

/**
 * w8j-plain-words, wave 8 (W8i-mb-capbuttons; design section 5: plain button words, sentence
 * case, each saying what it does): the monthly cap raised from Settings waits for an approval in
 * the app, and its Inbox card showed the stored options as buttons, "approve on device" and
 * "reject", in lower case with no line. It says "Approve" ("Makes the change now.") and "Reject"
 * ("Nothing changes."); a click on Approve in the Inbox raises the cap, and Reject on a second
 * one changes nothing.
 */
describe("w8j-plain-words, wave 8: the monthly cap's card says Approve and Reject (W8i-mb-capbuttons)", () => {
  it("POST /commands/execute budget.set month: the Inbox card's buttons are Approve and Reject with their lines; Approve raises the cap, Reject changes nothing", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8j-capbuttons-"));
    const env = { FORERUNNER_HOME: home };
    const { rt, client } = await composeWithRolePlayer(
      {},
      { env, dirs: appDirs({ env }), stateUrl: `sqlite:${join(home, "state.sqlite")}` },
    );
    try {
      const me = await client.me();
      const card = async (id: string) =>
        (await client.inbox(me.id)).requests.find((r) => r.id === id);
      const cap = await client.executeCommands({
        commands: [{ name: "budget.set", params: { scope: "month", amountChf: 250 } }],
        wordsUsed: "Settings: Monthly spending cap to 250",
        source: "ui",
      });
      expect(cap).toMatchObject({ status: "pending", decision: "needs_device" });
      const open = await card(cap.pendingId ?? "");
      // Before: [{ label: "approve on device", explain: null }, { label: "reject", ... }].
      expect(
        (open?.choices ?? []).map((c) => ({ label: c.label, explain: c.explain, tone: c.tone })),
      ).toEqual([
        { label: "Approve", explain: "Makes the change now.", tone: "primary" },
        { label: "Reject", explain: "Nothing changes.", tone: "secondary" },
      ]);
      await client.answerRequest(open?.id ?? "", {
        version: open?.version ?? 0,
        answer: "Approve",
      });
      await eventually(
        async () =>
          /^Raised the monthly cap from CHF \d+\.\d\d to CHF 250\.00\.$/.test(
            (await card(open?.id ?? ""))?.outcome ?? "",
          ),
        "the Approve in the Inbox raised the monthly cap",
        async () => (await card(open?.id ?? ""))?.outcome ?? "(no line)",
        15_000,
      );

      const again = await client.executeCommands({
        commands: [{ name: "budget.set", params: { scope: "month", amountChf: 400 } }],
        wordsUsed: "Settings: Monthly spending cap to 400",
        source: "ui",
      });
      const second = await card(again.pendingId ?? "");
      await client.answerRequest(second?.id ?? "", {
        version: second?.version ?? 0,
        answer: "Reject",
      });
      await eventually(
        async () => (await card(second?.id ?? ""))?.outcome === "You said no; nothing changed.",
        "the Reject in the Inbox changed nothing",
        async () => (await card(second?.id ?? ""))?.outcome ?? "(no line)",
        15_000,
      );
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

/**
 * A01 fixup1 (W8j-lce-budgetround; a sibling of the typed budgets the review of A01 did not name):
 * the subscription allowance is a CHF amount the person types. Before, POST /settings/plan-allowance
 * took 160.005 and kept CHF 160.01 (round2, half-up), a figure the person did not type; now it is
 * refused in the one sentence with `details.reason` "chf_decimals" and the allowance is unchanged,
 * also after a restart. The fake answers the same (settings-plan-allowance.test.tsx).
 */
describe("A01 fixup1: the allowance takes at most two decimals (W8j-lce-budgetround)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("POST /settings/plan-allowance with 160.005 is refused in the sentence and keeps nothing; 160.01 is kept as typed across a restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-a01-allow-"));
    homes.push(home);
    const over = {
      env: { FORERUNNER_HOME: home, FORERUNNER_CHF_PER_USD: "0.8" },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
    };
    const first = await composeWithRolePlayer({}, over);
    try {
      const refused = await first.client.setPlanAllowance(160.005).then(
        () => null,
        (e: unknown) => e,
      );
      expect(refused).toBeInstanceOf(ApiError);
      expect(refused).toMatchObject({
        status: 400,
        code: "validation",
        message: "A CHF amount has at most two decimals, like 0.01 or 0.02.",
        details: { reason: "chf_decimals" },
      });
      expect((await first.client.planAllowance()).chfMonthly).toBe(40);
      expect(await first.client.setPlanAllowance(160.01)).toMatchObject({ chfMonthly: 160.01 });
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    const again = await composeWithRolePlayer({}, over);
    try {
      expect((await again.client.planAllowance()).chfMonthly).toBe(160.01);
    } finally {
      await settleSessions(again.rt);
      await again.rt.close();
    }
  }, 60_000);
});

// sk-carried-nc, SK (W8j-rvcr-allowdefault, never cut: a money figure). The default plan
// allowance was USD 50 said at the day's rate, so Settings read "CHF 62.50 a month (the default)"
// at 1.25 and CHF 35.00 at 0.70: the default the person is offered changed with the rate. It is
// CHF 40.00 at every rate now (ADR 0008 point 2, amended 2026-12-04), its USD built at the day's
// rate, and it stays so after a restart.
describe("sk-carried-nc, SK: the default plan allowance is CHF 40.00 at the daemon's rate (W8j-rvcr-allowdefault)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("FORERUNNER_CHF_PER_USD=1.25: GET /settings/plan-allowance says CHF 40.00 (USD 32), the plan share is worked out on it, also after a restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-sk-allow-"));
    homes.push(home);
    const over = {
      env: { FORERUNNER_HOME: home, FORERUNNER_CHF_PER_USD: "1.25" },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
    };
    const first = await composeWithRolePlayer({}, over);
    try {
      const view = await first.client.planAllowance();
      expect(view).toMatchObject({
        chfMonthly: 40,
        usdMonthly: 32,
        chfPerUsd: 1.25,
        origin: "default",
      });
      expect(first.rt.billing.planAllowance.usdMicro).toBe(32_000_000);
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    const again = await composeWithRolePlayer({}, over);
    try {
      expect(await again.client.planAllowance()).toMatchObject({
        chfMonthly: 40,
        usdMonthly: 32,
        origin: "default",
      });
      expect(again.rt.billing.planAllowance.usdMicro).toBe(32_000_000);
    } finally {
      await settleSessions(again.rt);
      await again.rt.close();
    }
  });
});

// sk-carried-nc, SK (W8j-mg4-loglines, never cut: a money figure). ADR 0008 point 2: each ledger
// entry keeps its CHF at the rate of its day, so what was spent never changes when the rate
// moves. The session page's log lines, the task's spent figure, its runs in the drawer, the
// project's spend, Costs, Settings' month on a credential and "Left this month" read the USD at
// today's rate: a session booked at 1.25 read "Session over: 1 done. CHF 0.03." and "Critic
// review ... CHF 0.02." there, and CHF 0.02 and CHF 0.01 at 0.70, beside a meter that kept CHF
// 0.03. Every one of them reads the CHF booked now; a started line's estimate reads at the rate
// its session's money was booked at (its start line's, when it booked nothing).
describe("sk-carried-nc, SK: what was spent reads the CHF booked with it at every later rate (W8j-mg4-loglines)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  const overOf = (home: string, env: Record<string, string>) => ({
    env: { FORERUNNER_HOME: home, ...env },
    dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
    stateUrl: `sqlite:${join(home, "state.sqlite")}`,
  });

  it("a session booked at 1.25, read at 1.25 and after a restart at 0.70: every figure of what it spent says the same CHF", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-sk-spent-"));
    homes.push(home);
    const first = await composeWithRolePlayer({}, overOf(home, { FORERUNNER_CHF_PER_USD: "1.25" }));
    let projectId = "";
    let sessionId = "";
    let quietId = "";
    let taskId = "";
    try {
      const project = await first.client.createProject({ name: "Ledger", goal: "A page" });
      projectId = project.id;
      const task = await first.rt.store.task.insert({
        project_id: project.id,
        title: "Write the price page",
        outcome: "price.md lists the prices",
        acceptance_criteria: ["it lists the prices"],
        status: "done",
        priority: 5,
        risk_tier: 1,
        budget_usd_micro: 400_000,
        reason: "done",
      } as never);
      taskId = task.id;
      // An API key the person added (turned off, so nothing here runs on it): Settings' month
      // figure is its own.
      const key = await first.rt.store.billingSource.insert({
        human_id: first.rt.human.id,
        kind: "api_key",
        label: "api_key",
        credential_ref: "anthropic_api_key",
        limits: {},
        enabled: false,
        priority: 1,
      });
      const sessionOf = (spent: number) =>
        first.rt.store.session.insert({
          agent_id: first.rt.agent.id,
          project_id: project.id,
          trigger: "manual",
          plan: {},
          // CHF 5.00 set at 1.25.
          budget_cap_usd_micro: 4_000_000,
          budget_cap_chf_micro: 5_000_000,
          step_cap: 100,
          spent_usd_micro: spent,
          steps: 3,
          status: "completed",
          ended_at: "2026-12-04T09:05:00.000Z",
          summary: "",
          handoff: {},
          runner: "pc",
        } as never);
      // Each start line as the runner writes it: the budget's CHF and its USD at 1.25.
      const startLine = {
        trigger: "manual",
        budgetCapUsdMicro: 4_000_000,
        budgetCapChfMicro: 5_000_000,
        stepCap: 100,
      };
      const session = await sessionOf(28_000);
      sessionId = session.id;
      await first.rt.store.event.append(session.id, "session.started", startLine);
      const run = await first.rt.store.run.insert({
        session_id: session.id,
        task_id: task.id,
        specialist: "coder",
        model: "fake",
        cost_usd_micro: 12_000,
      } as never);
      // The work (USD 0.012) and its review (USD 0.016), booked at 1.25: CHF 0.015 and CHF 0.02.
      for (const [usd, runId] of [
        [12_000, run.id],
        [16_000, null],
      ] as const) {
        await first.rt.store.costLedger.record({
          human_id: first.rt.human.id,
          agent_id: first.rt.agent.id,
          project_id: project.id,
          session_id: session.id,
          task_id: task.id,
          run_id: runId,
          billing_source_id: key.id,
          kind: "api",
          usd_micro: usd,
          chf_micro: Math.round(usd * 1.25),
          rate_chf_per_usd: 1.25,
          model: "fake",
          occurred_at: first.rt.clock.nowIso(),
        } as never);
      }
      const started = {
        taskId: task.id,
        title: task.title,
        specialist: "coder",
        estimateUsdMicro: 160_000,
      };
      await first.rt.store.event.append(session.id, "task.started", started);
      await first.rt.store.event.append(session.id, "critic.review", {
        taskId: task.id,
        subject: "price page",
        tier: 1,
        verdict: "accept",
        grade: 90,
        findings: 0,
        costUsdMicro: 16_000,
      });
      await first.rt.store.event.append(session.id, "session.ended", {
        status: "completed",
        completed: 1,
        spentUsdMicro: 28_000,
      });
      // A session that booked nothing: its started line's estimate reads at its budget's rate.
      const quiet = await sessionOf(0);
      quietId = quiet.id;
      await first.rt.store.event.append(quiet.id, "session.started", startLine);
      await first.rt.store.event.append(quiet.id, "task.started", started);
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    const about = (lines: string[]) =>
      lines.map((l) => l.match(/about CHF [\d.]+/)?.[0]).find(Boolean);
    const read = async (client: DaemonClient) => {
      const lines = (await client.sessionEvents(sessionId)).map((e) => e.text);
      const spentTask = (await client.tasks(projectId)).find((t) => t.id === taskId)?.spent;
      const costs = await client.costs({ projectId });
      return {
        review: lines.find((l) => l.startsWith("Critic review")),
        ended: lines.find((l) => l.startsWith("Session over")),
        estimate: about(lines),
        quietEstimate: about((await client.sessionEvents(quietId)).map((e) => e.text)),
        meter: (await client.session(sessionId)).spent.chfMicro,
        task: spentTask?.chfMicro,
        run: (await client.task(taskId)).runs.map((r) => r.cost.chfMicro),
        project: (await client.project(projectId)).spend.chfMicro,
        costs: [
          costs.totals.chfMicro,
          ...costs.byTask.map((b) => b.cost.chfMicro),
          ...(costs.byCredential ?? []).map((b) => b.cost.chfMicro),
        ],
        monthOnKey: (await client.billingOrder()).sources.find((x) => x.kind === "api_key")
          ?.monthSpent.chfMicro,
        monthLeft: (await client.startCheck(projectId)).monthLeft?.chfMicro,
      };
    };
    const booked = {
      review:
        "Critic review of the price page (a light review): accepted, grade 90, 0 findings, CHF 0.02.",
      // A01 (ADR 0008 amendment of 2026-12-09): the CHF 0.035 booked, cut to whole centimes
      // (before: CHF 0.04, half-up).
      ended: "Session over: 1 done. CHF 0.03.",
      estimate: "about CHF 0.20",
      quietEstimate: "about CHF 0.20",
      meter: 35_000,
      task: 35_000,
      run: [15_000],
      project: 35_000,
      costs: [35_000, 35_000, 35_000],
      monthOnKey: 35_000,
      // CHF 150.00 less the CHF 0.035 booked, cut to whole centimes (A01, W8j-mgsk-leftcent;
      // before: 149,965,000).
      monthLeft: 149_960_000,
    };
    for (const rate of ["1.25", "0.70"]) {
      const at = await composeWithRolePlayer({}, overOf(home, { FORERUNNER_CHF_PER_USD: rate }));
      try {
        expect(await read(at.client)).toEqual(booked);
      } finally {
        await settleSessions(at.rt);
        await at.rt.close();
      }
    }
  });
});

// A01 (W8j-mgsk-leftcent, W8j-lce-budgetround, never cut: money; ADR 0008's amendment of
// 2026-12-09). A figure of what is left, or of what may be spent, is never more than it is: it is
// cut to whole centimes toward zero, and a Continue starts with exactly the figure its Update
// names. Before, after a crash with 4,986,712 micro-CHF left the desktop's Update said "the CHF
// 4.99 left" (half-up) while the phone's card said CHF 4.98 (floored on its own), the start check
// said 4,986,712 left this month, and a Continue started with the USD left turned back to CHF at
// the day's rate (CHF 5.61 at 0.70 after a spend booked at 0.80). A budget typed with more than
// two decimals reached the store as it was.
describe("A01: what is left is cut to whole centimes on every screen, and the Continue starts with that figure (W8j-mgsk-leftcent)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  const overOf = (home: string, env: Record<string, string>) => ({
    env: { FORERUNNER_HOME: home, ...env },
    dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
    stateUrl: `sqlite:${join(home, "state.sqlite")}`,
  });
  /**
   * A long history of calls booked at 0.80 (real prices, a half-centime every third call) whose
   * CHF adds up to `totalChf`: the last call takes what is missing.
   */
  const history = (totalChf: number, perCallUsd: number) => {
    const rows: Array<{ usd: number; chf: number }> = [];
    let chf = 0;
    for (let i = 0; i < 39; i++) {
      const usd = perCallUsd + i * 2_011 + (i % 3 === 0 ? 6_250 : 0);
      rows.push({ usd, chf: Math.round(usd * 0.8) });
      chf += Math.round(usd * 0.8);
    }
    const last = totalChf - chf;
    expect(last).toBeGreaterThan(0);
    rows.push({ usd: Math.round(last / 0.8), chf: last });
    return rows;
  };
  const book = async (
    rt: RuntimeApp,
    rows: Array<{ usd: number; chf: number }>,
    where: { projectId?: string; sessionId?: string } = {},
  ) => {
    for (const { usd, chf } of rows)
      await rt.store.costLedger.record({
        human_id: rt.human.id,
        agent_id: rt.agent.id,
        project_id: where.projectId ?? null,
        session_id: where.sessionId ?? null,
        kind: "api",
        usd_micro: usd,
        chf_micro: chf,
        rate_chf_per_usd: 0.8,
        model: "claude-sonnet-5-5",
        occurred_at: rt.clock.nowIso(),
      } as never);
  };
  const refusal = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: unknown) => (e instanceof ApiError ? e.message : String(e)),
    );
  // CHF 10.00 set, CHF 5.013288 booked: 4,986,712 micro-CHF left.
  const LEFT_EXACT = 4_986_712;
  const LEFT = 4_980_000;
  const task = {
    title: "Welcome page in welcome.html",
    outcome: "welcome.html greets the bakery's visitors",
    riskTier: 1,
    specialist: "coder",
  };

  it("a session interrupted with 4,986,712 micro-CHF left: the Update says CHF 4.98 at 0.80 and after a restart at 1.25, and the Continue at 0.70 starts with CHF 4.98", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-a01-leftcent-"));
    homes.push(home);
    const first = await composeWithRolePlayer({}, overOf(home, { FORERUNNER_CHF_PER_USD: "0.80" }));
    let projectId = "";
    let interruptedId = "";
    try {
      const project = await first.client.createProject({ name: "Bakery site", goal: "Pages" });
      projectId = project.id;
      const page = await first.client.createTask(project.id, task);
      const rows = history(10_000_000 - LEFT_EXACT, 100_000);
      const interrupted = await first.rt.store.session.insert({
        agent_id: first.rt.agent.id,
        project_id: project.id,
        trigger: "manual",
        plan: {},
        budget_cap_usd_micro: 12_500_000,
        budget_cap_chf_micro: 10_000_000,
        step_cap: 100,
        spent_usd_micro: rows.reduce((n, r) => n + r.usd, 0),
        steps: 40,
        status: "stopped",
        ended_at: first.rt.clock.nowIso(),
        summary: "",
        handoff: { stop_reason: INTERRUPTED_STOP_REASON, released: [page.id] },
        runner: "pc",
      } as never);
      interruptedId = interrupted.id;
      await book(first.rt, rows, { projectId, sessionId: interrupted.id });
      await first.rt.store.message.send({
        from_agent_id: first.rt.agent.id,
        to_human_id: first.rt.human.id,
        project_id: project.id,
        type: "info",
        body: `${INTERRUPTED_UPDATE_LEAD} "Welcome page in welcome.html" is ready again.`,
        requires_ack: false,
        author_agent: first.rt.agent.id,
      } as never);
    } finally {
      await first.rt.close();
    }
    const offered = async (client: DaemonClient) => {
      const me = await client.me();
      return (await client.inbox(me.id)).messages.find((m) =>
        m.body.startsWith(INTERRUPTED_UPDATE_LEAD),
      )?.action;
    };
    for (const rate of [0.8, 1.25]) {
      const day = await composeWithRolePlayer(
        {},
        overOf(home, { FORERUNNER_CHF_PER_USD: String(rate) }),
      );
      try {
        const action = await offered(day.client);
        expect(action?.explain, `at ${rate}`).toBe(
          "Opens Start with the rest of your last session and the CHF 4.98 left of its budget.",
        );
        // One figure: the CHF the Update names, and the USD that CHF allows at the day's rate.
        expect(action?.budgetLeft, `at ${rate}`).toEqual({
          chfMicro: LEFT,
          usdMicro: Math.round(LEFT / rate),
        });
      } finally {
        await day.rt.close();
      }
    }
    // At 0.70 the Continue, as the Start dialog sends it, starts with the CHF the Update names.
    const last = await composeWithRolePlayer({}, overOf(home, { FORERUNNER_CHF_PER_USD: "0.70" }));
    try {
      expect((await offered(last.client))?.budgetLeft?.chfMicro).toBe(LEFT);
      const goesOn = await last.client.startSession({
        agentId: last.rt.agent.id,
        projectId,
        continues: interruptedId,
      });
      expect(goesOn.result, JSON.stringify(goesOn)).toBe("started");
      expect(goesOn.session?.budgetCap).toEqual({
        chfMicro: LEFT,
        usdMicro: Math.round(LEFT / 0.7),
      });
      expect(formatChf(goesOn.session?.budgetCap.chfMicro ?? 0)).toBe("CHF 4.98");
    } finally {
      await settleSessions(last.rt);
      await last.rt.close();
    }
  }, 120_000);

  it("a session stopped to wait for Claude with 4,986,712 micro-CHF left: its page's Continue says CHF 4.98 and carries 4,980,000", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-a01-waitleft-"));
    homes.push(home);
    const at = await composeWithRolePlayer({}, overOf(home, { FORERUNNER_CHF_PER_USD: "1.25" }));
    try {
      const project = await at.client.createProject({ name: "Bakery site", goal: "Pages" });
      await at.client.createTask(project.id, task);
      const rows = history(10_000_000 - LEFT_EXACT, 100_000);
      const waited = await at.rt.store.session.insert({
        agent_id: at.rt.agent.id,
        project_id: project.id,
        trigger: "manual",
        plan: {},
        budget_cap_usd_micro: 8_000_000,
        budget_cap_chf_micro: 10_000_000,
        step_cap: 100,
        spent_usd_micro: rows.reduce((n, r) => n + r.usd, 0),
        steps: 40,
        status: "stopped",
        ended_at: at.rt.clock.nowIso(),
        summary: "",
        handoff: { stop_reason: CREDENTIAL_WAIT_STOP },
        runner: "pc",
      } as never);
      await book(at.rt, rows, { projectId: project.id, sessionId: waited.id });
      const block = (await at.client.session(waited.id)).waitBlock;
      expect(block?.state).toBe("stopped");
      expect(block?.explain).toBe(
        "Opens Start with the rest of this session and the CHF 4.98 left of its budget.",
      );
      expect(block?.budgetLeft).toEqual({ chfMicro: LEFT, usdMicro: Math.round(LEFT / 1.25) });
    } finally {
      await settleSessions(at.rt);
      await at.rt.close();
    }
  }, 60_000);

  it("4,986,712 micro-CHF left of the month's cap: the start check says 4,980,000 at 0.80 and after a restart at 1.25 and 0.70, CHF 4.99 is refused naming CHF 4.98, and CHF 4.98 starts", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-a01-monthleft-"));
    homes.push(home);
    const first = await composeWithRolePlayer({}, overOf(home, { FORERUNNER_CHF_PER_USD: "0.80" }));
    let projectId = "";
    try {
      const project = await first.client.createProject({ name: "Cap", goal: "A page" });
      projectId = project.id;
      await first.client.createTask(project.id, task);
      // The default cap, CHF 150.00, less CHF 145.013288 booked this month.
      await book(first.rt, history(150_000_000 - LEFT_EXACT, 4_400_000));
    } finally {
      await first.rt.close();
    }
    for (const rate of [0.8, 1.25, 0.7]) {
      const day = await composeWithRolePlayer(
        {},
        overOf(home, { FORERUNNER_CHF_PER_USD: String(rate) }),
      );
      try {
        const check = await day.client.startCheck(projectId);
        expect(check.monthLeft, `at ${rate}`).toEqual({
          chfMicro: LEFT,
          usdMicro: Math.round(LEFT / rate),
        });
        expect(
          await refusal(
            day.client.startSession({
              agentId: day.rt.agent.id,
              projectId,
              trigger: "manual",
              budgetChfMicro: 4_990_000,
            }),
          ),
          `at ${rate}`,
        ).toBe(
          "That is more than what is left of your monthly cap (CHF 4.98). Give the session less, or raise the cap in Settings.",
        );
        expect(await day.client.sessions({ projectId }), `at ${rate}`).toHaveLength(0);
        if (rate === 0.7) {
          const started = await day.client.startSession({
            agentId: day.rt.agent.id,
            projectId,
            trigger: "manual",
            budgetChfMicro: LEFT,
          });
          expect(started.result, JSON.stringify(started)).toBe("started");
          expect(started.session?.budgetCap.chfMicro).toBe(LEFT);
        }
      } finally {
        await settleSessions(day.rt);
        await day.rt.close();
      }
    }
  }, 120_000);
});

// A01 (W8j-lce-budgetround, never cut: money; live-early finding 23). A task given CHF 0.015
// "paused at its budget of CHF 0.02", and CHF 0.008 read "CHF 0.01": the stored limit was
// rounded half-up, and every typed path took any number of decimals. A typed budget has at most
// two decimals, refused in one sentence on every path; a limit already stored off a centime reads
// cut to whole centimes, "less than CHF 0.01" under a centime.
describe("A01: a typed CHF budget has at most two decimals, and a stored one off a centime never reads above it (W8j-lce-budgetround)", () => {
  const SAID = "A CHF amount has at most two decimals, like 0.01 or 0.02.";
  const refusal = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: unknown) => (e instanceof ApiError ? e.message : String(e)),
    );

  it("CHF 0.015 is refused on a task, a project, a start, budget.set and a monthly job's cap; nothing is kept", async () => {
    const { rt, client } = await composeWithRolePlayer({}, {}, {});
    try {
      const project = await client.createProject({ name: "Guide", goal: "A guide" });
      const t = await client.createTask(project.id, {
        title: "Write the guide",
        outcome: "guide.md has every part",
        specialist: "coder",
      });
      expect(
        await refusal(
          client.createTask(project.id, {
            title: "Write the index",
            outcome: "index.md lists the parts",
            budgetChfMicro: 15_000,
          }),
        ),
      ).toBe(SAID);
      expect(
        await refusal(
          client.updateTask(t.id, { version: t.version, budgetChfMicro: 15_000 } as never),
        ),
      ).toBe(SAID);
      expect(
        await refusal(
          client.createProject({ name: "Atlas", goal: "A map", budgetChfMicro: 8_000 } as never),
        ),
      ).toBe(SAID);
      expect(
        await refusal(
          client.startSession({
            agentId: rt.agent.id,
            projectId: project.id,
            trigger: "manual",
            budgetChfMicro: 4_985_000,
          }),
        ),
      ).toBe(SAID);
      const viaChat = JSON.stringify(
        await client.executeCommands({
          commands: [
            {
              name: "budget.set",
              params: { scope: "project", project: project.id, amountChf: 0.015 },
            },
          ],
          source: "ui",
          confirm: "tap",
        }),
      );
      expect(viaChat).toContain(SAID);
      const job = JSON.stringify(
        await client.executeCommands({
          commands: [
            {
              name: "settings.set",
              params: { key: "calibration", value: { enabled: true, budget_chf: 0.015 } },
            },
          ],
          source: "ui",
          confirm: "tap",
        }),
      );
      expect(job).toContain(SAID);
      // A01 (part b): the amount above which chat asks first is a CHF figure too; before, CHF
      // 0.015 was kept and Settings said CHF 0.01 while chat went on without asking up to 0.015.
      const askAbove = JSON.stringify(
        await client.executeCommands({
          commands: [{ name: "settings.set", params: { key: "chat_ask_above", value: 0.015 } }],
          source: "ui",
          confirm: "tap",
        }),
      );
      expect(askAbove).toContain(SAID);
      expect((await rt.store.human.mustGet(rt.human.id)).notify_prefs.chat_ask_above).toBe(
        undefined,
      );
      // A01 fixup1: every way the UI's client sends 0.015, chat's own commands included (the
      // review removed the session.start and task refines with no case failing), answered as the
      // fake answers them (money-typed-a01.test.tsx runs the same probe against the fake).
      expect(
        await probeChfRefusals(client, {
          projectId: project.id,
          taskId: t.id,
          taskVersion: t.version,
          agentId: rt.agent.id,
        }),
      ).toEqual(CHF_REFUSALS_EXPECTED);
      expect((await client.tasks(project.id)).map((x) => x.title)).toEqual(["Write the guide"]);
      expect((await rt.store.task.mustGet(t.id)).budget_chf_micro ?? 0).toBe(0);
      expect(await client.sessions({ projectId: project.id })).toHaveLength(0);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);

  for (const rate of [0.7, 0.8, 1.25]) {
    it(`at ${rate}: a task stored with CHF 0.015 pauses "at its budget of CHF 0.01", one with CHF 0.008 at "less than CHF 0.01", and its row says no more`, async () => {
      const { rt, client } = await composeWithRolePlayer(
        {},
        { env: { FORERUNNER_CHF_PER_USD: String(rate) } },
      );
      try {
        const me = await client.me();
        const project = await client.createProject({ name: "Guide", goal: "A guide" });
        for (const [chf, said] of [
          [15_000, "CHF 0.01"],
          [8_000, "less than CHF 0.01"],
        ] as const) {
          const t = await client.createTask(project.id, {
            title: `Write part ${chf}`,
            outcome: "the part is written",
            specialist: "coder",
          });
          // A budget stored before the rule (an earlier version took any decimals).
          await rt.store.task.patch(t.id, { budget_chf_micro: chf } as never);
          const row = await rt.store.task.mustGet(t.id);
          await rt.store.task.transition(row.id, row.version, "needs_human", "paused", {
            agentId: rt.agent.id,
          });
          const waiting = await rt.store.task.mustGet(t.id);
          await fileBudgetStopCard({
            store: rt.store,
            task: waiting,
            session: null,
            humanId: me.id,
            agentId: rt.agent.id,
            runId: null,
            stop: {
              capUsdMicro: waiting.budget_usd_micro,
              spentUsdMicro: waiting.budget_usd_micro,
              source: "task_budget",
              specialist: "coder",
              stoppedBy: "budget",
            },
            handoff: {
              ...parseHandoff("Done.\n\nWhere I stopped: half.\n\nLeft to do:\n- the rest\n"),
              stoppedBy: "budget",
            },
            now: new Date().toISOString(),
            chfPerUsd: rate,
          });
          const card = (await client.inbox(me.id)).requests.find(
            (r) => r.taskId === t.id && r.status === "open",
          );
          expect(card?.title, `${chf} at ${rate}`).toBe(
            `"Write part ${chf}" paused at its budget of ${said}`,
          );
          const shown = (await client.tasks(project.id)).find((x) => x.id === t.id);
          expect(shown?.budget.chfMicro).toBe(chf);
          expect(formatMoney(shown?.budget ?? { usdMicro: 0, chfMicro: 0 })).not.toMatch(
            /CHF 0\.02/,
          );
          // The limit is said cut to whole centimes; the Continue's raise stays a whole amount
          // rounded up (ADR 0112: what it adds, never less than the run needs).
          expect(card?.why).toBe(`${card?.title}.`);
          expect(card?.choices?.[0]?.label).toMatch(/^Continue \(CHF \d+\.\d\d more\)$/);
        }
      } finally {
        await settleSessions(rt);
        await rt.close();
      }
    }, 60_000);
  }
});
