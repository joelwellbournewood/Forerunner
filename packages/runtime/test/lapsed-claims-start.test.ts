import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import type { ModelProvider, ModelRequest } from "../src/provider/types.ts";
import { removeHomes, ScriptedProvider, settleSessions } from "./helpers.ts";

/**
 * w8f-own-devices, wave 8 (W8e-left-33, W8-own-8): a claim the person's other device left behind
 * (it stopped renewing it: the computer slept, crashed or went away) lapsed, but only a session's
 * start released it, so the one start check counted no ready task and Start had nothing to run.
 * An in_review claim whose computer never came back stayed "Being reviewed" for good. Now the
 * start check reads lapsed claims before its ready count, and a lapsed in_review claim goes back
 * to ready. Composed on one store; the restart case composes again.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const T0 = "2026-11-30T08:00:00.000Z";
const CLAIM_MS = 30 * 60_000;

describe("w8f-own-devices, wave 8: a lapsed claim never blocks Start (W8e-left-33)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
    removeHomes(homes);
  });

  it("the start check releases a lapsed claim and a lapsed review claim before it counts, also after a restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-lapse-home-"));
    homes.push(home);
    const stateUrl = `sqlite:${join(home, "lapse.sqlite")}`;
    const clock = new SimulatedClock(T0);
    const compose = async () => {
      const rt = await composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl,
        vault: new MemoryVault(),
        provider: new ScriptedProvider([{ text: "ok" }], clock),
        registryDir: REGISTRY,
        identity: { humanName: "Ada", agentName: "Alice" },
        appVersion: "0.1.0-test",
        startServices: false,
      });
      open.push(rt);
      return rt;
    };
    const rt = await compose();
    const project = await rt.store.project.insert({
      name: "Club site",
      goal: "Menus",
      autonomy_level: 2,
    });
    const task = (title: string) =>
      rt.store.task.insert({
        project_id: project.id,
        title,
        outcome: `${title} works`,
        acceptance_criteria: ["works"],
        risk_tier: 0,
        status: "ready",
        priority: 5,
        est_cost_usd_micro: 100_000,
        reason: "seed",
      });
    const menu = await task("Fix the menu");
    const footer = await task("Fix the footer");
    // Her other computer claimed both and went away: one in progress, one being reviewed.
    const away = await rt.store.device.register({
      owner_human_id: rt.human.id,
      name: "ada-desk",
      platform: "linux",
      public_key: "ada-desk-key",
      kind: "desktop",
    });
    const now = clock.now();
    for (const t of [menu, footer])
      expect(
        (await rt.store.task.claim(t.id, rt.agent.id, CLAIM_MS, now, { deviceId: away.id })).ok,
      ).toBe(true);
    const claimed = await rt.store.task.mustGet(menu.id);
    await rt.store.task.transition(claimed.id, claimed.version, "in_progress", "working");
    const reviewed = await rt.store.task.mustGet(footer.id);
    const working = await rt.store.task.transition(
      reviewed.id,
      reviewed.version,
      "in_progress",
      "working",
    );
    await rt.store.task.transition(working.id, working.version, "in_review", "reviewing");

    // While the claims hold, nothing is ready.
    expect((await rt.startCheck(project.id)).ready).toBe(0);
    await rt.close();

    // The claims lapse; the desktop starts again and the person opens Start: the dialog's check
    // (GET /projects/:id/start-check) counts both tasks ready, and the one start check passes.
    clock.advance(CLAIM_MS + 60_000);
    const again = await compose();
    const { app, token } = createDaemonApp(again);
    const dialog = (await (
      await app.request(`/projects/${project.id}/start-check`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json()) as { ready: number };
    expect(dialog.ready).toBe(2);
    const passed = await again.startGate.check({ agentId: again.agent.id, projectId: project.id });
    expect(passed.check?.ready).toBe(2);
    for (const t of [menu, footer]) {
      const row = await again.store.task.mustGet(t.id);
      expect(row.status).toBe("ready");
      expect(row.claimed_by).toBeNull();
      expect(row.claimed_device).toBeNull();
      expect(row.reason).toBe("claim expired");
    }
  }, 60_000);
});

/**
 * w8g-own-devices, wave 8 (W8f-left-7, money): the runner stopped renewing a task's claim when
 * the specialist's run ended, before the critic's review. A review longer than the claim's TTL
 * (tier-0 check commands up to 10 minutes each, then the review itself) let the claim lapse,
 * and the next start check (the Start dialog, POST /sessions, the phone, start by itself) put
 * the task under review back to ready, so a second start paid for the same work again. Now the
 * claim is renewed through the review, and a start check renews every claim this process's runs
 * and reviews hold before it lapses anything (a computer that slept through a review). Another
 * device's lapsed review claim still lapses (the case above).
 */
describe("w8g-own-devices, wave 8: a review on this computer keeps its task (W8f-left-7)", () => {
  type Json = Record<string, unknown>;
  const accept = {
    tools: [
      {
        name: "submit_review",
        input: {
          grade: 92,
          confidence: "high",
          verdict: "accept",
          summary: "menu.html lists the dishes.",
          findings: [],
          criteria: [],
          checks_run: [],
        },
      },
    ],
  };
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
    removeHomes(homes);
  });

  const write = (path: string, content: string) => ({
    tools: [{ name: "write_file", input: { path, content } }],
  });

  it("the claim's TTL passes while the critic reviews: the task stays in review, nothing runs it again, nothing more is spent", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-review-claim-home-"));
    homes.push(home);
    const clock = new SimulatedClock(T0);
    // The specialist writes a page and reports; the critic's review then takes as long as the
    // case says (its checks and its call: a gate the case opens), then accepts.
    const scripted = new ScriptedProvider(
      [
        write("menu.html", "<h1>Menu</h1>\n"),
        { text: "Wrote menu.html." },
        accept,
        { text: "Accepted." },
        { text: "a second run would be paid here" },
      ],
      clock,
    );
    let openGate: () => void = () => undefined;
    const gate = new Promise<void>((r) => {
      openGate = r;
    });
    let reviewing = false;
    const provider: ModelProvider & { calls: ModelRequest[] } = {
      name: scripted.name,
      calls: scripted.calls,
      listModels: () => scripted.listModels(),
      countTokens: (t) => scripted.countTokens(t),
      async *stream(r) {
        if ((r.tools ?? []).some((t) => t.name === "submit_review") && !reviewing) {
          reviewing = true;
          await gate;
        }
        yield* scripted.stream(r);
      },
      complete: (r) => scripted.complete(r),
    };
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "review.sqlite")}`,
      vault: new MemoryVault(),
      provider,
      registryDir: REGISTRY,
      identity: { humanName: "Ada", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
      startServices: false,
      sandboxDetection: {
        engine: "none",
        problem: "not_installed",
        reason: "test: no engine",
        checkedAt: clock.nowIso(),
      },
    });
    open.push(rt);
    const { app, token } = createDaemonApp(rt);
    const req = (path: string, init: RequestInit = {}) =>
      app.request(path, {
        ...init,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          ...(init.headers ?? {}),
        },
      });
    const project = await rt.store.project.insert({
      name: "Club site",
      goal: "Menus",
      autonomy_level: 2,
    });
    const task = await rt.store.task.insert({
      project_id: project.id,
      title: "Fix the menu",
      outcome: "menu.html lists the dishes",
      acceptance_criteria: ["menu.html exists"],
      risk_tier: 1,
      status: "ready",
      priority: 5,
      specialist: "coder",
      est_cost_usd_micro: 100_000,
      reason: "seed",
    });
    const started = await req("/sessions", {
      method: "POST",
      body: JSON.stringify({ agentId: rt.agent.id, projectId: project.id, trigger: "manual" }),
    });
    expect(started.status).toBe(202);
    const sessionId = (((await started.json()) as Json).session as Json).id as string;
    // Real time, at least 10 s: the run's two calls, then the critic's review under way.
    const deadline = Date.now() + 20_000;
    for (;;) {
      const now = await rt.store.task.mustGet(task.id);
      if (reviewing && now.status === "in_review") break;
      if (Date.now() > deadline)
        throw new Error(
          `timed out waiting for the critic's review: ${provider.calls.length} calls, task ${now.status}`,
        );
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(provider.calls.length).toBe(2);
    const costs = async () => JSON.stringify(await (await req("/costs")).json());
    const spentBefore = await costs();
    expect((await rt.store.task.mustGet(task.id)).claimed_by).toBe(rt.agent.id);

    // The review goes on past the claim's TTL (30 minutes), five minutes at a time.
    for (let m = 0; m < 35; m += 5) await clock.advance(5 * 60_000);

    // The person opens Start: the dialog's check counts nothing ready.
    const dialog = (await (await req(`/projects/${project.id}/start-check`)).json()) as Json;
    expect(dialog.ready).toBe(0);
    const inReview = await rt.store.task.mustGet(task.id);
    expect(inReview.status).toBe("in_review");
    expect(inReview.claimed_by).toBe(rt.agent.id);
    expect(Date.parse(String(inReview.claim_expires))).toBeGreaterThan(clock.now());
    // The one start check every start reads (POST /sessions, the phone, start by itself).
    const passed = await rt.startGate.check({ agentId: rt.agent.id, projectId: project.id });
    expect(passed.check?.ready).toBe(0);
    expect((await rt.store.task.mustGet(task.id)).status).toBe("in_review");
    // A computer that slept through the review: its row reads lapsed before the renewal's timer
    // fires again; the start check renews what this process still reviews before it lapses.
    await rt.store.task.renewClaim(task.id, rt.agent.id, 0, clock.now() - 60_000);
    const woke = (await (await req(`/projects/${project.id}/start-check`)).json()) as Json;
    expect(woke.ready).toBe(0);
    expect((await rt.store.task.mustGet(task.id)).status).toBe("in_review");
    // One specialist run (its two calls), and nothing more spent.
    expect(provider.calls.length).toBe(2);
    expect(await costs()).toBe(spentBefore);

    // The person stops the session: the review ends and the task is ready again.
    expect((await req(`/sessions/${sessionId}/stop`, { method: "POST", body: "{}" })).status).toBe(
      200,
    );
    openGate();
    await settleSessions(rt);
    expect((await rt.store.task.mustGet(task.id)).status).toBe("ready");
  }, 60_000);
});
