// @vitest-environment node
import { dirname } from "@forerunner/platform/paths";
import type { RuntimeApp } from "@forerunner/runtime/daemon/compose";
import { afterEach, describe, expect, it } from "vitest";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import type { DaemonClient, EventView } from "../src/api/client.ts";
import { shownCost } from "../src/pages/SessionPage.tsx";
import { composeWithRolePlayer, eventually } from "./real-daemon-harness.ts";

/**
 * live-early (W8j-lce-retrylogcost; the regression of L4-money-110): the session page's person
 * lines carry what each step cost, so they add up to the session's spend. The live check read
 * 'The critic sent "Build the random quote page" back ... Trying again.' with the review's
 * CHF 0.03, and the coder's second run (CHF 0.016) only under Details: the lines said CHF 0.16
 * against the session's CHF 0.17. L4-money-110's fix kept only a run continued after a pause;
 * its test asserted that rule on one payload, never the sum the person reads.
 *
 * Every run here costs what its tokens cost at the stand-in's price (1 micro-USD a token), at
 * the sizes the live run had (16 000 tokens a specialist call, 30 000 a review call).
 */
describe("the session page's person lines add up to the session's spend (W8j-lce-retrylogcost)", () => {
  let rt: RuntimeApp | undefined;
  const homes: string[] = [];
  afterEach(async () => {
    if (rt) {
      await settleSessions(rt);
      await rt.close();
    }
    rt = undefined;
    removeHomes(homes.splice(0));
  });

  async function runSession(
    env: Record<string, string>,
    title: string,
    outcome: string,
  ): Promise<{ client: DaemonClient; events: EventView[]; spentUsdMicro: number }> {
    const world = await composeWithRolePlayer({
      FORERUNNER_BENCH_USAGE: `${title}:16000`,
      FORERUNNER_BENCH_CRITIC_USAGE: `${title}:30000`,
      ...env,
    });
    rt = world.rt;
    homes.push(dirname(world.rt.dirs.data));
    const { client } = world;
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name: "Quote page", goal: "A quote page" });
    await client.createTask(project.id, { title, outcome, riskTier: 1 });
    const started = await client.startSession({ agentId, projectId: project.id });
    const id = started.session?.id ?? "";
    expect(id).toBeTruthy();
    await eventually(
      async () => !["running", "paused"].includes((await client.session(id)).status),
      "the session to end",
      async () => "",
      60_000,
    );
    return {
      client,
      events: await client.sessionEvents(id),
      spentUsdMicro: (await client.session(id)).spent.usdMicro,
    };
  }

  /** The CHF figures the person reads: the page's person lines, as the page shows them. */
  function personSum(events: readonly EventView[]): number {
    return events
      .filter((e) => e.audience === "person")
      .reduce((s, e) => s + shownCost(e, false).usdMicro, 0);
  }
  /** Under Details every line shows its own figure, so no figure is told there twice. */
  function expectOwnFiguresUnderDetails(events: readonly EventView[]): void {
    for (const e of events) expect(shownCost(e, true)).toEqual(e.cost);
  }
  const lines = (events: readonly EventView[]) =>
    events.filter((e) => e.audience === "person").map((e) => e.text);

  it("a run the critic sent back keeps its own line with its CHF: 'The coder tried \"X\" again (CHF 0.02).'", async () => {
    const title = "Build the random quote page";
    const { events, spentUsdMicro } = await runSession(
      { FORERUNNER_BENCH_CRITIC_REJECT: title, FORERUNNER_BENCH_CRITIC_REJECT_TIMES: "1" },
      title,
      "index.html shows a random quote",
    );
    const runs = events.filter((e) => e.type === "task.finished");
    expect(runs, lines(events).join("\n")).toHaveLength(2);
    expect(spentUsdMicro).toBeGreaterThan(0);
    // The invariant: what the person's lines say adds up to what the session spent.
    expect(personSum(events), lines(events).join("\n")).toBe(spentUsdMicro);
    expectOwnFiguresUnderDetails(events);
    const retry = runs[1];
    expect(retry?.audience).toBe("person");
    expect(retry?.text).toMatch(
      /^The (?:coder|designer|writer) tried "Build the random quote page" again \(CHF \d+\.\d\d\)\.$/,
    );
    expect(lines(events).filter((l) => /^The critic sent .* back/.test(l))).toHaveLength(1);
  }, 90_000);

  it("a run that could not do the work has its CHF on the critic's line, which tells it", async () => {
    const title = "Write the scope in docs/scope.md";
    const { events, spentUsdMicro } = await runSession(
      { FORERUNNER_BENCH_FAIL: title, FORERUNNER_BENCH_FAIL_TIMES: "1" },
      title,
      "docs/scope.md says what is in scope",
    );
    const runs = events.filter((e) => e.type === "task.finished");
    expect(runs.length, lines(events).join("\n")).toBeGreaterThanOrEqual(2);
    expect(personSum(events), lines(events).join("\n")).toBe(spentUsdMicro);
    expectOwnFiguresUnderDetails(events);
    const told = events.find(
      (e) => e.type === "critic.verdict" && /could not do .*Trying again\.$/.test(e.text),
    );
    expect(told?.audience).toBe("person");
    const ranFirst = runs[0];
    expect(ranFirst?.audience).toBe("detail");
    // The critic's line shows the run's CHF and the review's: one figure for the one line.
    expect(shownCost(told as EventView, false).usdMicro).toBe(
      (told?.cost.usdMicro ?? 0) + (ranFirst?.cost.usdMicro ?? 0),
    );
    expect(ranFirst?.cost.usdMicro ?? 0).toBeGreaterThan(10_000);
  }, 90_000);
});
