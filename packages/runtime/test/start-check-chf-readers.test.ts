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
 * sk-carried-nc (W8j-rvpw-floorpaths, never cut: money). W8j-fxst-floorfirst built the Start
 * dialog's CHF figures from the CHF set (CHF 8.00 less its reserve is CHF 6.40 exactly), but the
 * other readers of the start check still asked it with the USD only: chat's start (its refusal
 * check and its larger-task warning), the one start gate every start passes, and POST /sessions'
 * "Use API key" path. Their check then had no CHF and the sentences turned the floored USD back
 * at the day's rate: CHF 6_399_999 micro at 0.70 for CHF 8.00. The text rounds the same today,
 * but two paths for one figure can drift apart. Every reader now goes through the one CHF-first
 * check (`startCheckNow` with the CHF set). Each case records the checks its reader read (the
 * module's `startCheck`, wrapped) and reads their work budget: exactly CHF 6.40 for CHF 8.00
 * and CHF 4.00 for CHF 5.00, at 0.70.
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
const RATE = 0.7;

describe("sk-carried-nc: every Start reader reads the work budget from the CHF set (W8j-rvpw-floorpaths)", () => {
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
  /** USD 11.428571 and USD 7.142857: CHF 8.00 and CHF 5.00 at 0.70. */
  const USD_OF = { 8: 11_428_571, 5: 7_142_857 } as const;
  /**
   * The work budgets (micro-CHF) of the checks read since the case began at the session budget
   * of that start (other readers, such as the project's own line, read the project's check at
   * the same time).
   */
  const workChf = (chf?: 8 | 5) =>
    recorded.checks
      .filter((c) => chf === undefined || c.sessionBudgetUsdMicro === USD_OF[chf])
      .map((c) => c.workBudgetChfMicro);

  beforeAll(async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-floorpaths-"));
    homes.push(home);
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      chfPerUsd: RATE,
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

  it("the Start dialog (GET start-check) with CHF 8.00 and with the default CHF 5.00", async () => {
    const at8 = (await (
      await req(`/projects/${projectId}/start-check?budgetChfMicro=8000000`)
    ).json()) as { workBudget: { chfMicro: number } };
    expect(at8.workBudget.chfMicro).toBe(6_400_000);
    const at5 = (await (await req(`/projects/${projectId}/start-check`)).json()) as {
      workBudget: { chfMicro: number };
    };
    expect(at5.workBudget.chfMicro).toBe(4_000_000);
    expect(workChf()).toEqual([6_400_000, 4_000_000]);
  });

  it("chat's start with CHF 8: its refusal check and its warning read CHF 6.40", async () => {
    const asked = await say("start a session with 8 chf");
    expect(asked.status).toBe(200);
    const readback = (asked.body.pendingConfirmation as { readback?: string } | undefined)
      ?.readback;
    expect(readback).toBe(
      'Start a session on Shop (up to CHF 8.00)? "Build the shop" needs more than its work budget of CHF 6.40: it pauses with its work kept and asks you to continue.',
    );
    // The gate's check (the refusals) and the warning's: both from the CHF set. Before: no CHF
    // on either, so the warning turned USD 9.142856 back at 0.70 (CHF 6_399_999 micro).
    expect(workChf(8).length).toBeGreaterThanOrEqual(2);
    expect(new Set(workChf(8))).toEqual(new Set([6_400_000]));
    await say("no");
  });

  it("chat's start with no budget (the default CHF 5.00): both checks read CHF 4.00", async () => {
    const asked = await say("start a session");
    const readback = (asked.body.pendingConfirmation as { readback?: string } | undefined)
      ?.readback;
    expect(readback).toBe(
      'Start a session on Shop (up to CHF 5.00)? "Build the shop" needs more than its work budget of CHF 4.00: it pauses with its work kept and asks you to continue.',
    );
    expect(workChf(5).length).toBeGreaterThanOrEqual(2);
    expect(new Set(workChf(5))).toEqual(new Set([4_000_000]));
    await say("no");
  });

  it("the start gate (as every start asks it) with CHF 8.00 and CHF 5.00", async () => {
    const at8 = await rt.startGate.check({
      agentId: rt.agent.id,
      projectId,
      budgetUsdMicro: 11_428_571,
      budgetChfMicro: 8_000_000,
    });
    expect(at8.check?.workBudgetChfMicro).toBe(6_400_000);
    const at5 = await rt.startGate.check({
      agentId: rt.agent.id,
      projectId,
      budgetUsdMicro: 7_142_857,
      budgetChfMicro: 5_000_000,
    });
    expect(at5.check?.workBudgetChfMicro).toBe(4_000_000);
    expect(new Set(workChf(8))).toEqual(new Set([6_400_000]));
    expect(new Set(workChf(5))).toEqual(new Set([4_000_000]));
  });

  it("POST /sessions (with Stop all on, so nothing starts) and its 'Use API key' path read CHF 6.40 and CHF 4.00", async () => {
    const sessionsBefore = (await rt.store.session.forProject(projectId)).map((s) => s.id);
    const stop = await req("/kill", { method: "POST", body: JSON.stringify({ scope: "all" }) });
    expect(stop.status).toBeLessThan(300);
    try {
      for (const [chf, work] of [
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
              budgetChfMicro: chf * 1_000_000,
              ...(useOtherCredential ? { useOtherCredential: true } : {}),
            }),
          });
          const what = `CHF ${chf}${useOtherCredential ? ", Use API key" : ""}`;
          // Refused (Stop all, or no key offered): nothing started.
          expect(res.status, what).toBeGreaterThanOrEqual(400);
          expect(workChf(chf).length, what).toBeGreaterThanOrEqual(1);
          expect(new Set(workChf(chf)), what).toEqual(new Set([work]));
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
