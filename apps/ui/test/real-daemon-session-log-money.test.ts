// @vitest-environment node
import { dirname } from "@forerunner/platform/paths";
import type { RuntimeApp } from "@forerunner/runtime/daemon/compose";
import { afterEach, describe, expect, it } from "vitest";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import type { DaemonClient, EventView } from "../src/api/client.ts";
import { readSseStream } from "../src/api/sse.ts";
import { formatMoney } from "../src/lib/money.ts";
import { shownCost } from "../src/pages/SessionPage.tsx";
import { composeWithRolePlayer, eventually } from "./real-daemon-harness.ts";

/**
 * live-early (W8j-lce-retrylogcost; the regression of L4-money-110): the session page's person
 * lines carry what each step cost, so they add up to the session's spend. The live check read
 * 'The critic sent "Build the random quote page" back ... Trying again.' with the review's
 * $0.03, and the coder's second run ($0.016) only under Details: the lines said $0.16
 * against the session's $0.17. L4-money-110's fix kept only a run continued after a pause;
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
  ): Promise<{ client: DaemonClient; id: string; events: EventView[]; spentUsdMicro: number }> {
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
      id,
      events: await client.sessionEvents(id),
      spentUsdMicro: (await client.session(id)).spent.usdMicro,
    };
  }

  /** The dollar figures the person reads: the page's person lines, as the page shows them. */
  function personSum(events: readonly EventView[]): number {
    return events
      .filter((e) => e.audience === "person")
      .reduce((s, e) => s + shownCost(e, false).usdMicro, 0);
  }
  /**
   * fixup live-early (B2): the dollar figures Details shows, every line of the log as the page shows
   * it there. Each cost is on one line, so they add up to the session's spend as well; before,
   * the review's amount was on its "Critic review of the work" line and again on the critic's
   * verdict line (155722 spent, 256529 under Details on the reviewer's run).
   */
  function expectDetailsAddUp(events: readonly EventView[], spentUsdMicro: number): void {
    const sum = events.reduce((s, e) => s + shownCost(e, true).usdMicro, 0);
    const told = events
      .filter((e) => shownCost(e, true).usdMicro > 0)
      .map((e) => `${e.type} ${shownCost(e, true).usdMicro}: ${e.text}`);
    expect(sum, told.join("\n")).toBe(spentUsdMicro);
  }
  const lines = (events: readonly EventView[]) =>
    events.filter((e) => e.audience === "person").map((e) => e.text);

  it("a run the critic sent back keeps its own line with its amount: 'The coder tried \"X\" again ($0.02).'", async () => {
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
    expectDetailsAddUp(events, spentUsdMicro);
    const retry = runs[1];
    expect(retry?.audience).toBe("person");
    expect(retry?.text).toMatch(
      /^The (?:coder|designer|writer) tried "Build the random quote page" again \(\$\d+\.\d\d\)\.$/,
    );
    expect(lines(events).filter((l) => /^The critic sent .* back/.test(l))).toHaveLength(1);
  }, 90_000);

  it("a run that could not do the work has its amount on the critic's line, which tells it", async () => {
    const title = "Write the scope in docs/scope.md";
    const { events, spentUsdMicro } = await runSession(
      { FORERUNNER_BENCH_FAIL: title, FORERUNNER_BENCH_FAIL_TIMES: "1" },
      title,
      "docs/scope.md says what is in scope",
    );
    const runs = events.filter((e) => e.type === "task.finished");
    expect(runs.length, lines(events).join("\n")).toBeGreaterThanOrEqual(2);
    expect(personSum(events), lines(events).join("\n")).toBe(spentUsdMicro);
    expectDetailsAddUp(events, spentUsdMicro);
    const told = events.find(
      (e) => e.type === "critic.verdict" && /could not do .*Trying again\.$/.test(e.text),
    );
    expect(told?.audience).toBe("person");
    const ranFirst = runs[0];
    expect(ranFirst?.audience).toBe("detail");
    // The critic's line shows the run's amount and the review's: one figure for the one line.
    expect(shownCost(told as EventView, false).usdMicro).toBe(
      (told?.cost.usdMicro ?? 0) + (ranFirst?.cost.usdMicro ?? 0),
    );
    expect(ranFirst?.cost.usdMicro ?? 0).toBeGreaterThan(10_000);
    // Under Details the run's amount is on its own line and the review's on its "Critic review"
    // line: the critic's line shows neither again.
    expect(shownCost(told as EventView, true).usdMicro).toBe(0);
    expect(shownCost(ranFirst as EventView, true).usdMicro).toBe(ranFirst?.cost.usdMicro);
  }, 90_000);

  it("under Details the review's amount is on its 'Critic review' line once, never again on the critic's verdict line", async () => {
    const title = "Build the random quote page";
    const { client, id, events, spentUsdMicro } = await runSession(
      { FORERUNNER_BENCH_CRITIC_REJECT: title, FORERUNNER_BENCH_CRITIC_REJECT_TIMES: "1" },
      title,
      "index.html shows a random quote",
    );
    const reviews = events.filter((e) => e.type === "critic.review");
    const verdicts = events.filter((e) => e.type === "critic.verdict");
    expect(reviews.length, lines(events).join("\n")).toBe(2);
    expect(verdicts).toHaveLength(2);
    const reviewIdOf = (e: EventView) =>
      String((e.payload as Record<string, unknown> | null)?.reviewId ?? "");
    for (const verdict of verdicts) {
      const review = reviews.find((r) => reviewIdOf(r) === reviewIdOf(verdict));
      expect(review, verdict.text).toBeDefined();
      // The review's own line carries what it cost, in the view where it shows.
      expect(review?.audience).toBe("detail");
      expect(shownCost(review as EventView, true).usdMicro).toBeGreaterThan(0);
      expect(review?.text).toMatch(/^Critic review of the .*, \$\d+\.\d\d\.$/);
      // The person reads the review's amount on the critic's line (the review's own line is a
      // detail); under Details that figure is on the review's line, so the verdict shows none.
      expect(shownCost(verdict, false).usdMicro).toBe(review?.cost.usdMicro);
      expect(shownCost(verdict, true).usdMicro).toBe(0);
    }
    expect(personSum(events)).toBe(spentUsdMicro);
    expectDetailsAddUp(events, spentUsdMicro);

    // The same figures on a page of the log read after the review's own line (`afterSeq`), and
    // on the live stream the open session page reads: the daemon reads the review's line itself.
    const last = verdicts[verdicts.length - 1] as EventView;
    const page = await client.sessionEvents(id, last.seq - 1);
    expect(page[0]?.type).toBe("critic.verdict");
    expect(shownCost(page[0] as EventView, true).usdMicro).toBe(0);
    expect(shownCost(page[0] as EventView, false)).toEqual(shownCost(last, false));
    const reading = new AbortController();
    const streamed: EventView[] = [];
    const res = await client.raw({
      method: "GET",
      path: `/sessions/${id}/events`,
      query: { afterSeq: last.seq - 1 },
      accept: "text/event-stream",
      signal: reading.signal,
    });
    void (async () => {
      try {
        for await (const f of readSseStream(res)) {
          if (f.event === "session.event") streamed.push(JSON.parse(f.data) as EventView);
        }
      } catch {
        // closed below
      }
    })();
    try {
      await eventually(
        async () => streamed.some((e) => e.seq === last.seq),
        "the stream to send the critic's line",
        async () => JSON.stringify(streamed.map((e) => e.type)),
        10_000,
      );
    } finally {
      reading.abort();
    }
    const live = streamed.find((e) => e.seq === last.seq) as EventView;
    expect(shownCost(live, true).usdMicro).toBe(0);
    expect(shownCost(live, false)).toEqual(shownCost(last, false));
  }, 90_000);

  /**
   * F113, F123 (ADR 0128, amended with ADR 0131): a run and a review read the same amount in the line's
   * sentence, beside it, in the task's drawer and in "Tasks in this session". Before, the log said each
   * line's part of a running total: a review of $0.1069 read $0.11 there and $0.10 in the drawer.
   */
  it("one amount reads the same in the log, in the task's drawer and in 'Tasks in this session'", async () => {
    const title = "Build the random quote page";
    const { client, id, events } = await runSession(
      { FORERUNNER_BENCH_CRITIC_REJECT: title, FORERUNNER_BENCH_CRITIC_REJECT_TIMES: "1" },
      title,
      "index.html shows a random quote",
    );
    const spent = (await client.session(id)).spent;
    const [task] = (await client.sessionTasks(id)).tasks;
    const { runs } = await client.task(task?.id ?? "");
    const inDrawer = runs.map((r) => formatMoney(r.cost)).sort();
    const priced = events.filter((e) => /^(critic\.review|task\.finished)$/.test(e.type));
    const all = events.map((e) => `${e.type} ${e.cost.usdMicro}: ${e.text}`).join("\n");
    expect(priced, all).toHaveLength(4);
    for (const e of priced) {
      const words = formatMoney(e.cost);
      expect(e.text.endsWith(`(${words}).`) || e.text.endsWith(`, ${words}.`), e.text).toBe(true);
    }
    expect(priced.map((e) => formatMoney(e.cost)).sort(), all).toEqual(inDrawer);
    expect(task?.spentWords).toBe(formatMoney(spent));
    // The exact amounts hold the whole spend, Details off and on.
    for (const details of [false, true]) {
      const view = details ? events : events.filter((e) => e.audience === "person");
      expect(
        view.reduce((s, e) => s + shownCost(e, details).usdMicro, 0),
        all,
      ).toBe(spent.usdMicro);
    }
  }, 90_000);

  it("a run paused at its budget says what it spent as its row in the drawer does", async () => {
    const world = await composeWithRolePlayer({ FORERUNNER_BENCH_LONG: "Write the guide" });
    rt = world.rt;
    homes.push(dirname(world.rt.dirs.data));
    const { client } = world;
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name: "Budget pause", goal: "A guide" });
    const guide = await client.createTask(project.id, {
      title: "Write the guide",
      outcome: "guide.md explains the club",
      acceptanceCriteria: ["guide.md exists"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 40_000,
      specialist: "coder",
      riskTier: 1,
    });
    const started = await client.startSession({ agentId, projectId: project.id });
    const id = started.session?.id ?? "";
    await eventually(
      async () => !["running", "paused", "planned"].includes((await client.session(id)).status),
      "the session to end",
      async () => (await client.session(id)).status,
      60_000,
    );
    const line = (await client.sessionEvents(id)).find(
      (e) =>
        e.type === "task.finished" &&
        (e.payload as Record<string, unknown> | null)?.outcome === "paused",
    );
    if (!line) throw new Error("no paused line");
    expect(line.text).toContain(`: it spent ${formatMoney(line.cost)} and listed `);
    const [task] = (await client.sessionTasks(id)).tasks;
    expect(task?.spentWords).toBe(formatMoney(line.cost));
    const { runs } = await client.task(guide.id);
    expect(runs.map((r) => formatMoney(r.cost))).toEqual([formatMoney(line.cost)]);
  }, 90_000);
});
