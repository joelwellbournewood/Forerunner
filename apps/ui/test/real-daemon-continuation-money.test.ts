// @vitest-environment node
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import {
  type ComposeOptions,
  composeRuntime,
  type RuntimeApp,
} from "@forerunner/runtime/daemon/compose";
import { createDaemonApp } from "@forerunner/runtime/daemon/server";
import { keptContinuationOf } from "@forerunner/runtime/wiring/billing-pick";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it } from "vitest";
import {
  AcceptingCriticProvider,
  removeHomes,
  ScriptedProvider,
  settleSessions,
} from "../../../packages/runtime/test/helpers.ts";
import { createClient, type DaemonClient } from "../src/api/client.ts";
import { eventually, NO_ENGINE, REGISTRY } from "./real-daemon-harness.ts";

/**
 * A01 (SK-hv-2, rule continue-budget-chf-roundtrip, never cut: money; ADR 0008's amendment of
 * 2026-12-09). A session the person started that ended to wait for its Claude credential keeps
 * its continuation with the rest of its budget, and its page says that figure: "Waiting until
 * 11:40, then it goes on with ..." over the meter, and Continue's "the CHF x left of its budget".
 * The CHF figure is the budget (W8i-chf-anchor): what is left is the CHF set less the CHF its
 * ledger booked, cut to whole centimes, and the continuation goes on with exactly that CHF
 * whatever the rate at the reset, its USD built at that day's rate. Before, the runner kept the
 * CHF set less the session row's live USD counter at the rate of the moment: the counter misses
 * what only the ledger books (the critic's review of a finished task), so the continuation went
 * on with more than the page named, and more than was left of the CHF set.
 */
describe("A01: a session that ended to wait for its Claude credential goes on with the CHF its page names (SK-hv-2)", () => {
  const oauth = ["sk-ant-oat01-", "contmoney", "8".repeat(40)].join(""); // not-a-secret
  const apiKey = ["sk-ant-api03-", "contmoney", "9".repeat(40)].join(""); // not-a-secret
  // 11:40 in Zurich.
  const resetAt = "2026-03-05T10:40:00.000Z";
  const CHF_8 = 8_000_000;
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  /** Claude Code on the subscription: answers its first turn, at its limit on the second. */
  const claudeCode =
    (calls: string[]): NonNullable<ComposeOptions["sdkQuery"]> =>
    ({ prompt }) => {
      calls.push(prompt);
      const atLimit = calls.length === 2;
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
            usage: { input_tokens: 2_400, output_tokens: 700 },
          },
        };
        yield { type: "result", subtype: "success", is_error: false, result: "Wrote it." };
      })();
    };

  /** The daemon on `home` at `rate` CHF per USD (a start of the app on a day at that rate). */
  async function compose(home: string, clock: SimulatedClock, rate: number, calls: string[]) {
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
      // The critic reviews on the API key and reads the work at length (60,000 tokens a call).
      provider: new AcceptingCriticProvider(
        new ScriptedProvider([{ text: "Done on the API key. Lesson: none." }], clock),
        0,
        60_000,
      ),
      sdkQuery: claudeCode(calls),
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

  const atReset = async (rt: RuntimeApp, projectId: string) =>
    (await rt.store.session.list({ project_id: projectId } as never, { limit: 10 })).filter(
      (s) => s.trigger === "budget_reset",
    );

  /** At the reset, the kept continuation starts; its session's row once it has ended. */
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

  /** What is left of CHF 8.00 once `bookedChf` is spent, cut to whole centimes (ADR 0008). */
  const leftOf = (bookedChf: number) => Math.floor((CHF_8 - bookedChf) / 10_000) * 10_000;

  it.each([
    [0.7, 1.25],
    [0.8, 0.7],
    [1.25, 0.7],
  ])(
    "a session at %s with CHF 8.00 that spent on a reviewed task, then ended to wait: its page and the continuation kept name the CHF 8.00 less what its ledger booked, and after a restart at %s the session that goes on at the reset runs on exactly that CHF",
    async (rate, laterRate) => {
      const home = mkdtempSync(join(tmpdir(), "fr-ui-real-cont-chf-"));
      const clock = new SimulatedClock("2026-03-05T08:00:00Z");
      const calls: string[] = [];
      let projectId = "";
      let sessionId = "";
      let left = -1;
      const first = await compose(home, clock, rate, calls);
      try {
        const { client, rt } = first;
        const project = await client.createProject({ name: "Quote page", goal: "Two notes" });
        projectId = project.id;
        await addReady(client, project.id, "Write note A");
        await addReady(client, project.id, "Write note B");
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
        // Note A was done and reviewed (both booked), note B met the subscription's limit.
        expect((await client.tasks(project.id)).map((t) => [t.title, t.status])).toEqual(
          expect.arrayContaining([
            ["Write note A", "done"],
            ["Write note B", "ready"],
          ]),
        );
        const booked = await rt.store.costLedger.sum({ sessionId });
        expect(booked.entries).toBeGreaterThanOrEqual(2);
        // More than a centime was spent, so what is left is not CHF 7.99 at any of the rates.
        expect(booked.chf_micro).toBeGreaterThan(10_000);
        left = leftOf(booked.chf_micro);
        const ended = await client.session(sessionId);
        // The meter: the CHF its ledger booked. The page: it goes on with what is left of that.
        expect(ended.budgetCap.chfMicro).toBe(CHF_8);
        expect(ended.spent.chfMicro).toBe(booked.chf_micro);
        expect(ended.waitBlock?.state).toBe("goes_on");
        expect(ended.waitBlock?.budgetLeft.chfMicro).toBe(left);
        // The continuation kept is that figure: with what it spent, never more than CHF 8.00.
        // Before, CHF 7.99 (0.70, 0.80) and CHF 7.98 (1.25) beside the page's CHF 7.90, 7.89 and
        // 7.83: the session row's live counter it read missed the critic's review.
        const kept = await keptContinuationOf(rt.store, project.id);
        expect(kept?.kept.continues).toBe(sessionId);
        expect(kept?.kept.budgetChfMicro).toBe(left);
        expect((kept?.kept.budgetChfMicro ?? 0) + booked.chf_micro).toBeLessThanOrEqual(CHF_8);
      } finally {
        await settleSessions(first.rt);
        await first.rt.close();
      }
      const second = await compose(home, clock, laterRate, calls);
      try {
        const { client, rt } = second;
        // While it waits, after the restart at another rate: the same CHF, its USD of today.
        const usdLeft = Math.round(left / laterRate);
        const waiting = await client.session(sessionId);
        expect(waiting.waitBlock?.budgetLeft).toEqual({ usdMicro: usdLeft, chfMicro: left });
        expect((await keptContinuationOf(rt.store, projectId))?.kept.budgetChfMicro).toBe(left);
        // At the reset it goes on with exactly that CHF, the USD it allows at today's rate.
        const row = await startAtReset(rt, clock, projectId);
        expect((row.plan as { startedBy?: { by?: string } }).startedBy?.by).toBe("continuation");
        expect(row.budget_cap_chf_micro).toBe(left);
        expect(row.budget_cap_usd_micro).toBe(usdLeft);
      } finally {
        await settleSessions(second.rt);
        await second.rt.close();
      }
    },
    120_000,
  );
});
