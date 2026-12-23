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
 * A01 (SK-hv-2, never cut: money). A session the person started that ended to wait for its Claude credential keeps
 * its continuation with the rest of its budget, and its page says that figure: "Waiting until
 * 11:40, then it goes on with ..." over the meter, and Continue's "the $... left of its budget".
 * What is left is the amount set less the amount its ledger booked, cut to whole cents, and the
 * continuation goes on with exactly that amount. Before, the runner kept the amount set less the
 * session row's live counter: the counter misses what only the ledger books (the critic's review
 * of a finished task), so the continuation went on with more than the page named, and more than
 * was left of the amount set.
 */
describe("A01: a session that ended to wait for its Claude credential goes on with the amount its page names (SK-hv-2)", () => {
  const oauth = ["sk-ant-oat01-", "contmoney", "8".repeat(40)].join(""); // not-a-secret
  const apiKey = ["sk-ant-api03-", "contmoney", "9".repeat(40)].join(""); // not-a-secret
  // 11:40 in Zurich.
  const resetAt = "2026-03-05T10:40:00.000Z";
  const USD_8 = 8_000_000;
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

  /** The daemon on `home` (a start of the app). */
  async function compose(home: string, clock: SimulatedClock, calls: string[]) {
    if (!homes.includes(home)) homes.push(home);
    const env = { FORERUNNER_HOME: home };
    const rt = await composeRuntime({
      env,
      dirs: appDirs({ env }),
      config: null,
      clock,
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

  /** What is left of $8.00 once `bookedUsd` is spent, cut to whole cents. */
  const leftOf = (bookedUsd: number) => Math.floor((USD_8 - bookedUsd) / 10_000) * 10_000;

  it("a session with $8.00 that spent on a reviewed task, then ended to wait: its page and the continuation kept name the $8.00 less what its ledger booked, and after a restart the session that goes on at the reset runs on exactly that amount", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-cont-money-"));
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const calls: string[] = [];
    let projectId = "";
    let sessionId = "";
    let left = -1;
    const first = await compose(home, clock, calls);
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
        budgetUsdMicro: USD_8,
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
      // More than a cent was spent, so what is left is not $7.99.
      expect(booked.usd_micro).toBeGreaterThan(10_000);
      left = leftOf(booked.usd_micro);
      const ended = await client.session(sessionId);
      // The meter: the amount its ledger booked. The page: it goes on with what is left of that.
      expect(ended.budgetCap.usdMicro).toBe(USD_8);
      expect(ended.spent.usdMicro).toBe(booked.usd_micro);
      expect(ended.waitBlock?.state).toBe("goes_on");
      expect(ended.waitBlock?.budgetLeft.usdMicro).toBe(left);
      // The continuation kept is that figure: with what it spent, never more than $8.00.
      // Before, $7.99 beside the page's $7.90: the session row's live counter it read missed
      // the critic's review.
      const kept = await keptContinuationOf(rt.store, project.id);
      expect(kept?.kept.continues).toBe(sessionId);
      expect(kept?.kept.budgetUsdMicro).toBe(left);
      expect((kept?.kept.budgetUsdMicro ?? 0) + booked.usd_micro).toBeLessThanOrEqual(USD_8);
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    const second = await compose(home, clock, calls);
    try {
      const { client, rt } = second;
      // While it waits, after the restart: the same amount.
      const waiting = await client.session(sessionId);
      expect(waiting.waitBlock?.budgetLeft).toEqual({ usdMicro: left });
      expect((await keptContinuationOf(rt.store, projectId))?.kept.budgetUsdMicro).toBe(left);
      // At the reset it goes on with exactly that amount.
      const row = await startAtReset(rt, clock, projectId);
      expect((row.plan as { startedBy?: { by?: string } }).startedBy?.by).toBe("continuation");
      expect(row.budget_cap_usd_micro).toBe(left);
    } finally {
      await settleSessions(second.rt);
      await second.rt.close();
    }
  }, 120_000);
});
