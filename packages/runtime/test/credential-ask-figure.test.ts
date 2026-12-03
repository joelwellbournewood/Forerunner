import { SimulatedClock } from "@forerunner/platform";
import { afterAll, describe, expect, it } from "vitest";
import type { InboxView, StartCheckView } from "../src/daemon/api-types.ts";
import {
  credWorld,
  limitReply,
  runReply,
  seedProject,
  setPolicy,
  startSession,
} from "./cred-world.ts";
import { removeHomes, settleSessions } from "./helpers.ts";

/**
 * d1109-cred-screens (CS-8, CS-10's walk; design §5 rule 7, "about" for estimates): on the bench
 * the ask card the person answers read "about CHF 0.00" for a project with one task: the task
 * whose run met the subscription's limit is claimed while the card is filed, so the ready tasks
 * alone priced nothing. Composed with no injected provider (cred-world: the routed provider over
 * the Messages API stand-in and a scripted Claude Code), so the card is filed by the real router.
 */
const RESET = Date.parse("2026-10-31T14:00:00Z");
const homes: string[] = [];

afterAll(() => removeHomes(homes));

describe("d1109-cred-screens, run C: the ask card's figure counts the task that met the stop (CS-8)", () => {
  it("one task, claimed when the card is filed: the card prices its estimate, never CHF 0.00", async () => {
    const clock = new SimulatedClock("2026-10-31T09:00:00Z");
    const world = credWorld({ clock, prefix: "fr-ask-figure-" });
    homes.push(world.home);
    world.limitSubscription(RESET);
    const { rt, req } = await world.compose();
    await setPolicy(rt, "subscription_then_ask");
    // seedProject gives each task an estimate of USD 0.10.
    const { project } = await seedProject(rt, "Quote page", ["Style the page"]);
    await startSession(rt, project.id);
    await settleSessions(rt);
    const inbox = (await req<InboxView>("/inbox")).body;
    const card = inbox.requests.find((r) => (r.title ?? "").startsWith("Use your API key"));
    expect(card?.title).toBe("Use your API key until 15:00?");
    // The task's own estimate (USD 0.10, about CHF 0.08 to 0.10 at the stand-in's rate).
    expect(card?.body).toMatch(
      /^Your Claude subscription is at its limit until 15:00\. Your API key can do the waiting work now: about CHF 0\.(0[5-9]|1\d)\.$/,
    );
    expect(card?.choices?.[0]?.explain).toMatch(
      /^Your work and chat use your API key until 15:00: about CHF 0\.(0[5-9]|1\d) for what waits now\.$/,
    );
    for (const s of [card?.body ?? "", ...(card?.choices ?? []).map((c) => c.explain ?? "")]) {
      expect(s).not.toContain("CHF 0.00");
      expect(s).not.toContain("a cost per use");
    }
    // Nothing ran on the key while the card waits.
    expect(world.keyCalls()).toHaveLength(0);
    await settleSessions(rt);
    await rt.close();
  }, 90_000);
});

/**
 * l4-cred-screens, run L4 (L4-creds-15; live check 4's LC-C24: the ask card said "about CHF 0.10"
 * for work that then cost CHF 0.24 on the key, and the Start dialog said CHF 0.15 and the plan
 * card CHF 0.37 for the same work; ADR 0120 amended 2026-11-22). The waiting work has one figure:
 * the session's promise (the runnable task and its follower, each with its review part, the
 * owner's answer of 2026-11-16: "yes it should count critics reviews, and fixes") plus what is
 * left of a task a session holds, within the work budget. The ask card in GET /inbox and the
 * Start dialog's "Use API key" in GET /projects/:id/start-check say it alike. Before, the card
 * priced the held task at its raw estimate and left out its follower; the dialog priced the
 * runnable task alone.
 */
describe("l4-cred-screens, run L4: one figure for the waiting work (L4-creds-15)", () => {
  it("A and its follower B, priced with their review parts: the ask card and the Start dialog say the same figure, more than A's raw estimate", async () => {
    const clock = new SimulatedClock("2026-10-31T09:00:00Z");
    const world = credWorld({ clock, prefix: "fr-ask-figure-l4-" });
    homes.push(world.home);
    world.limitSubscription(RESET);
    const { rt, req } = await world.compose();
    try {
      await setPolicy(rt, "subscription_then_ask");
      const project = await rt.store.project.insert({
        name: "Quote page",
        goal: "A quote page",
        autonomy_level: 2,
      });
      const seed = { outcome: "the page is styled", acceptance_criteria: ["it is done"] };
      const a = await rt.store.task.insert({
        project_id: project.id,
        title: "Style the page",
        ...seed,
        risk_tier: 0,
        status: "ready",
        priority: 5,
        est_cost_usd_micro: 100_000,
        reason: "seed",
      });
      await rt.store.task.insert({
        project_id: project.id,
        title: "Write the copy",
        ...seed,
        risk_tier: 0,
        status: "ready",
        priority: 4,
        est_cost_usd_micro: 100_000,
        depends_on: [a.id],
        reason: "seed",
      });
      // The planner's figures: each task's work plus its review part.
      const planned = rt.estimates.estimate({
        specialist: a.specialist,
        risk_tier: a.risk_tier,
        est_cost_usd_micro: a.est_cost_usd_micro,
        budget_usd_micro: a.budget_usd_micro,
        outcome: a.outcome,
        acceptance_criteria: a.acceptance_criteria,
      });
      expect(planned.reviewUsdMicro ?? 0).toBeGreaterThan(0);
      await startSession(rt, project.id);
      await settleSessions(rt);
      const inbox = (await req<InboxView>("/inbox")).body;
      const card = inbox.requests.find((r) => (r.title ?? "").startsWith("Use your API key"));
      const chfOf = (s: string | null | undefined) => /about (CHF \d+\.\d\d)/.exec(s ?? "")?.[1];
      const onCard = chfOf(card?.body);
      expect(onCard, card?.body ?? "no ask card").toBeDefined();
      expect(chfOf(card?.choices?.[0]?.explain)).toBe(onCard);
      // The Start dialog's "Use API key" says the same figure, and its plan names both tasks.
      const check = (
        await req<StartCheckView>(`/projects/${encodeURIComponent(project.id)}/start-check`)
      ).body;
      expect(check.runnable.map((t) => t.title)).toEqual(["Style the page"]);
      expect(check.later.map((t) => t.title)).toEqual(["Write the copy"]);
      expect(chfOf(check.credential?.runOut?.use.explain)).toBe(onCard);
      // It is the promise of A and B with their review parts: their two figures as the dialog
      // prices them, more than A's raw estimate (USD 0.10) alone.
      const both = [...check.runnable, ...check.later].reduce(
        (sum, t) => sum + t.estimate.chfMicro,
        0,
      );
      const figure = Number((onCard ?? "CHF 0").slice(4));
      expect(Math.abs(figure - both / 1_000_000)).toBeLessThanOrEqual(0.011);
      const rawA = check.runnable[0]?.estimate;
      const rawAChf = rawA ? (100_000 * rawA.chfMicro) / rawA.usdMicro / 1_000_000 : 0;
      expect(figure).toBeGreaterThan(rawAChf + 0.01);
      // Nothing ran on the key while the card waits.
      expect(world.keyCalls()).toHaveLength(0);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 90_000);
});

/**
 * w8i-carried-minor, wave 8 (W8i-tc-estlag, never cut: money figures that can lag; the review of
 * 83739a81, blocking 1). The ask card's figure is priced inside a session, from the live
 * estimates: the session's start folded what changed (a task closed outside a session, one that
 * Redo opened again), but a Redo while the session runs was still a sample when the stop came,
 * so the card priced the waiting work with what that task had taught, a figure the Start dialog
 * no longer showed. The ask now folds first (compose's `ask`, `refreshEstimates`).
 */
describe("w8i-carried-minor, wave 8: the ask card reads the estimates as the Start dialog does after a Redo (W8i-tc-estlag)", () => {
  it("a done task redone while the session runs, then the subscription stops: the card's 'about CHF x' is the Start dialog's figure", async () => {
    const clock = new SimulatedClock("2026-10-31T09:00:00Z");
    const world = credWorld({ clock, prefix: "fr-ask-figure-redo-" });
    homes.push(world.home);
    const { rt, req } = await world.compose();
    let release: () => void = () => undefined;
    try {
      await setPolicy(rt, "subscription_then_ask");
      // One coder task of tier 0 at USD 1.00: done on the subscription, it teaches the key.
      const { project, tasks } = await seedProject(rt, "Notes", ["Write notes/d.txt"], {
        estimateUsdMicro: 1_000_000,
      });
      const d = tasks[0];
      if (!d) throw new Error("no seeded task");
      const startByDialog = () =>
        req<{ session?: { id?: string } }>("/sessions", {
          agentId: rt.agent.id,
          projectId: project.id,
          trigger: "manual",
        });
      expect((await startByDialog()).status).toBe(202);
      await settleSessions(rt);
      expect((await rt.store.task.mustGet(d.id)).status).toBe("done");
      const samples = async () =>
        (await req<{ overall: { samples: number } }>("/costs/estimates")).body.overall.samples;
      expect(await samples()).toBe(1);

      // Two more tasks of the same kind, before the done one in the plan's order. The first
      // one's run is held while the case acts; the second one's first call meets the
      // subscription's limit, so it has spent nothing when the card is filed (the card counts it
      // whole, as the Start dialog counts it once it is ready again).
      await rt.store.task.patch(d.id, { priority: 1 });
      for (const [i, title] of ["Write notes/e.txt", "Write notes/f.txt"].entries())
        await rt.store.task.insert({
          project_id: project.id,
          title,
          outcome: `${title} is done`,
          acceptance_criteria: ["it is done"],
          risk_tier: 0,
          status: "ready",
          priority: 4 - i,
          est_cost_usd_micro: 1_000_000,
          reason: "seed",
        });
      let reached: () => void = () => undefined;
      const atHeld = new Promise<void>((r) => {
        reached = r;
      });
      const gate = new Promise<void>((r) => {
        release = r;
      });
      world.setRunScript((_options, n) =>
        (async function* () {
          if (n === 2) {
            reached();
            await gate;
          }
          if (n >= 3) {
            world.limitSubscription(RESET);
            yield* limitReply(RESET);
            return;
          }
          yield* runReply(n);
        })(),
      );
      expect((await startByDialog()).status).toBe(202);
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        atHeld,
        new Promise((_, no) => {
          timer = setTimeout(
            () => no(new Error("the second session's first run did not begin within 20 s")),
            20_000,
          );
        }),
      ]).finally(() => clearTimeout(timer));
      // While it runs: Redo on the done task (the Tasks tab's action). Its sample is what the
      // session's start folded; the Start dialog no longer counts it.
      const before = await rt.store.task.mustGet(d.id);
      const redo = await req(`/tasks/${encodeURIComponent(d.id)}/action`, {
        version: before.version,
        action: "redo",
      });
      expect(redo.status).toBe(200);
      release();
      await settleSessions(rt);
      const statuses = Object.fromEntries(
        (await rt.store.task.forProject(project.id, {}, { limit: 10 })).map((t) => [
          t.title,
          t.status,
        ]),
      );
      expect(statuses).toEqual({
        "Write notes/d.txt": "ready",
        "Write notes/e.txt": "done",
        "Write notes/f.txt": "ready",
      });

      const inbox = (await req<InboxView>("/inbox")).body;
      const card = inbox.requests.find(
        (r) => r.status === "open" && (r.title ?? "").startsWith("Use your API key"),
      );
      const chfOf = (s: string | null | undefined) => /about (CHF \d+\.\d\d)/.exec(s ?? "")?.[1];
      const onCard = chfOf(card?.body);
      expect(onCard, card?.body ?? "no ask card").toBeDefined();
      // The Start dialog, read after the card: its "Use API key" figure for the same work.
      const check = (
        await req<StartCheckView>(`/projects/${encodeURIComponent(project.id)}/start-check`)
      ).body;
      // Before: the card priced the redone task's key with its own sample still in it.
      expect(chfOf(check.credential?.runOut?.use.explain)).toBe(onCard);
      expect(world.keyCalls()).toHaveLength(0);
    } finally {
      release();
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});
