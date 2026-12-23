import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import type { StartCheck } from "../src/session/start-check.ts";
import { removeHomes, ScriptedProvider, settleSessions } from "./helpers.ts";

/**
 * sk-carried-nc (W8j-rvpw-floorpaths, never cut: money). The Start dialog's figures come from the
 * budget set ($8.00 less its reserve is $6.40), and every other reader of the start check goes
 * through the same check (`startCheckNow`): chat's start (its refusal check and its larger-task
 * warning), the one start gate every start passes, and POST /sessions' "Use API key" path. Two
 * paths for one figure can drift apart. Each case records the checks its reader read (the module's
 * `startCheck`, wrapped) and reads their work budget: exactly $6.40 for $8.00 and $4.00 for $5.00.
 */
const recorded = vi.hoisted(() => ({ checks: [] as StartCheck[] }));
vi.mock("../src/session/start-check.ts", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/session/start-check.ts")>();
  return {
    ...real,
    startCheck: async (...args: Parameters<typeof real.startCheck>) => {
      const check = await real.startCheck(...args);
      recorded.checks.push(check);
      return check;
    },
  };
});

const REGISTRY = join(process.cwd(), "evals", "registry");
type Json = Record<string, unknown>;

describe("sk-carried-nc: every Start reader reads the work budget from the amount set (W8j-rvpw-floorpaths)", () => {
  const homes: string[] = [];
  let rt: RuntimeApp;
  let app: ReturnType<typeof createDaemonApp>["app"];
  let token = "";
  let projectId = "";
  const clock = new SimulatedClock("2026-12-04T09:00:00Z");
  const req = (path: string, init: RequestInit = {}) =>
    app.request(path, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        ...(init.headers ?? {}),
      },
    });
  const say = async (text: string) => {
    const res = await req("/chat", {
      method: "POST",
      body: JSON.stringify({ humanId: rt.human.id, agentId: rt.agent.id, projectId, text }),
    });
    return { status: res.status, body: (await res.json()) as Json };
  };
  /**
   * The work budgets (micro-dollars) of the checks read since the case began at the session budget
   * of that start (other readers, such as the project's own line, read the project's check at
   * the same time).
   */
  const workUsd = (usd?: 8 | 5) =>
    recorded.checks
      .filter((c) => usd === undefined || c.sessionBudgetUsdMicro === usd * 1_000_000)
      .map((c) => c.workBudgetUsdMicro);

  beforeAll(async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-floorpaths-"));
    homes.push(home);
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "ok" }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "Ada", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
      startServices: false,
    });
    ({ app, token } = createDaemonApp(rt));
    const project = await rt.store.project.insert({
      name: "Shop",
      goal: "A shop",
      autonomy_level: 2,
    });
    projectId = project.id;
    // One ready task larger than any work budget here, so a start reads its warning.
    await rt.store.task.insert({
      project_id: projectId,
      title: "Build the shop",
      outcome: "The shop works",
      acceptance_criteria: ["it works"],
      risk_tier: 0,
      status: "ready",
      priority: 5,
      est_cost_usd_micro: 40_000_000,
      reason: "seed",
    });
  });
  afterAll(async () => {
    await settleSessions(rt);
    await rt.close();
    removeHomes(homes);
  });
  beforeEach(() => {
    recorded.checks.length = 0;
  });

  it("the Start dialog (GET start-check) with $8.00 and with the default $5.00", async () => {
    const at8 = (await (
      await req(`/projects/${projectId}/start-check?budgetUsdMicro=8000000`)
    ).json()) as { workBudget: { usdMicro: number } };
    expect(at8.workBudget.usdMicro).toBe(6_400_000);
    const at5 = (await (await req(`/projects/${projectId}/start-check`)).json()) as {
      workBudget: { usdMicro: number };
    };
    expect(at5.workBudget.usdMicro).toBe(4_000_000);
    expect(workUsd()).toEqual([6_400_000, 4_000_000]);
  });

  it("chat's start with $8: its refusal check and its warning read $6.40", async () => {
    const asked = await say("start a session with 8 dollars");
    expect(asked.status).toBe(200);
    const readback = (asked.body.pendingConfirmation as { readback?: string } | undefined)
      ?.readback;
    expect(readback).toBe(
      'Start a session on Shop (up to $8.00)? "Build the shop" needs more than its work budget of $6.40: it pauses with its work kept and asks you to continue.',
    );
    // The gate's check (the refusals) and the warning's: both from the amount set.
    expect(workUsd(8).length).toBeGreaterThanOrEqual(2);
    expect(new Set(workUsd(8))).toEqual(new Set([6_400_000]));
    await say("no");
  });

  it("chat's start with no budget (the default $5.00): both checks read $4.00", async () => {
    const asked = await say("start a session");
    const readback = (asked.body.pendingConfirmation as { readback?: string } | undefined)
      ?.readback;
    expect(readback).toBe(
      'Start a session on Shop (up to $5.00)? "Build the shop" needs more than its work budget of $4.00: it pauses with its work kept and asks you to continue.',
    );
    expect(workUsd(5).length).toBeGreaterThanOrEqual(2);
    expect(new Set(workUsd(5))).toEqual(new Set([4_000_000]));
    await say("no");
  });

  it("the start gate (as every start asks it) with $8.00 and $5.00", async () => {
    const at8 = await rt.startGate.check({
      agentId: rt.agent.id,
      projectId,
      budgetUsdMicro: 8_000_000,
    });
    expect(at8.check?.workBudgetUsdMicro).toBe(6_400_000);
    const at5 = await rt.startGate.check({
      agentId: rt.agent.id,
      projectId,
      budgetUsdMicro: 5_000_000,
    });
    expect(at5.check?.workBudgetUsdMicro).toBe(4_000_000);
    expect(new Set(workUsd(8))).toEqual(new Set([6_400_000]));
    expect(new Set(workUsd(5))).toEqual(new Set([4_000_000]));
  });

  it("POST /sessions (with Stop all on, so nothing starts) and its 'Use API key' path read $6.40 and $4.00", async () => {
    const sessionsBefore = (await rt.store.session.forProject(projectId)).map((s) => s.id);
    const stop = await req("/kill", { method: "POST", body: JSON.stringify({ scope: "all" }) });
    expect(stop.status).toBeLessThan(300);
    try {
      for (const [usd, work] of [
        [8, 6_400_000],
        [5, 4_000_000],
      ] as const) {
        for (const useOtherCredential of [false, true]) {
          recorded.checks.length = 0;
          const res = await req("/sessions", {
            method: "POST",
            body: JSON.stringify({
              agentId: rt.agent.id,
              projectId,
              budgetUsdMicro: usd * 1_000_000,
              ...(useOtherCredential ? { useOtherCredential: true } : {}),
            }),
          });
          const what = `$${usd}${useOtherCredential ? ", Use API key" : ""}`;
          // Refused (Stop all, or no key offered): nothing started.
          expect(res.status, what).toBeGreaterThanOrEqual(400);
          expect(workUsd(usd).length, what).toBeGreaterThanOrEqual(1);
          expect(new Set(workUsd(usd)), what).toEqual(new Set([work]));
        }
      }
      expect((await rt.store.session.forProject(projectId)).map((s) => s.id)).toEqual(
        sessionsBefore,
      );
    } finally {
      rt.kill.resume();
    }
  });
});
