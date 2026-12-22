// @vitest-environment node
import { dirname } from "@forerunner/platform/paths";
import type { RuntimeApp } from "@forerunner/runtime/daemon/compose";
import { afterEach, describe, expect, it } from "vitest";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import type { DaemonClient, EventView } from "../src/api/client.ts";
import { readSseStream } from "../src/api/sse.ts";
import { formatChf } from "../src/lib/money.ts";
import {
  sessionTaskWords,
  shownCost,
  shownFigures,
  taskFigures,
} from "../src/pages/SessionPage.tsx";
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

  /** The CHF figures the person reads: the page's person lines, as the page shows them. */
  function personSum(events: readonly EventView[]): number {
    return events
      .filter((e) => e.audience === "person")
      .reduce((s, e) => s + shownCost(e, false).usdMicro, 0);
  }
  /**
   * fixup live-early (B2): the CHF figures Details shows, every line of the log as the page shows
   * it there. Each cost is on one line, so they add up to the session's spend as well; before,
   * the review's CHF was on its "Critic review of the work" line and again on the critic's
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
    expectDetailsAddUp(events, spentUsdMicro);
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
    expectDetailsAddUp(events, spentUsdMicro);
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
    // Under Details the run's CHF is on its own line and the review's on its "Critic review"
    // line: the critic's line shows neither again.
    expect(shownCost(told as EventView, true).usdMicro).toBe(0);
    expect(shownCost(ranFirst as EventView, true).usdMicro).toBe(ranFirst?.cost.usdMicro);
  }, 90_000);

  it("under Details the review's CHF is on its 'Critic review' line once, never again on the critic's verdict line", async () => {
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
      expect(review?.text).toMatch(/^Critic review of the .*, CHF \d+\.\d\d\.$/);
      // The person reads the review's CHF on the critic's line (the review's own line is a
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
   * fixup2 live-early (N5): the figures the page shows add up at the centimes it shows them, to
   * the spend it shows, with Details off and on, and a line's words say the figure beside it:
   * the daemon names the words each run's and review's line says its own figure in
   * (`costQuote`, at the line's end), which the page says that line's part of the spend in.
   * Many random sessions at real prices: session-log-figures.test.ts; the screen:
   * session.test.tsx 'fixup2 live-early'.
   */
  it("the CHF figures beside the lines add up to the session's spend as the page shows them, and each line says one figure", async () => {
    const title = "Build the random quote page";
    const { client, id, events } = await runSession(
      { FORERUNNER_BENCH_CRITIC_REJECT: title, FORERUNNER_BENCH_CRITIC_REJECT_TIMES: "1" },
      title,
      "index.html shows a random quote",
    );
    const spent = (await client.session(id)).spent;
    const centimes = (words: string) =>
      /^less than /.test(words) ? 0 : Math.round(Number(words.replace(/^CHF /, "")) * 100);
    const quoted = events.filter((e) => e.costQuote);
    // Every run and every review says its own figure at its end, and the daemon names it.
    expect(
      quoted.map((e) => e.type).sort(),
      events.map((e) => `${e.type}: ${e.text}`).join("\n"),
    ).toEqual(["critic.review", "critic.review", "task.finished", "task.finished"]);
    for (const e of quoted) {
      expect(
        e.text.endsWith(`(${e.costQuote}).`) || e.text.endsWith(`, ${e.costQuote}.`),
        e.text,
      ).toBe(true);
    }
    for (const details of [false, true]) {
      const view = details ? events : events.filter((e) => e.audience === "person");
      const figures = shownFigures(view, details, spent);
      const read = view
        .filter((e) => figures.has(e.id))
        .map((e) => `${figures.get(e.id)?.words}: ${figures.get(e.id)?.text}`);
      const sum = [...figures.values()].reduce((s, f) => s + centimes(f.words), 0);
      // The header's figure, as the page says it (`formatChf`: whole centimes toward zero since
      // A01, ADR 0008; before, half-up on the micro amount).
      expect(sum, read.join("\n")).toBe(Math.floor(spent.chfMicro / 10_000));
      for (const f of figures.values()) {
        const said = new Set(
          [...f.text.matchAll(/(?:less than )?CHF \d+\.\d\d/g)].map((m) => m[0]),
        );
        expect(
          [...said].filter((w) => w !== f.words),
          f.text,
        ).toEqual([]);
      }
    }
  }, 90_000);

  /**
   * fixup3 live-early (R3; review2 live-early): a run paused at its budget says what it spent
   * inside its own sentence ('"Write the guide" paused before its budget of CHF 0.04 ran out: it
   * spent CHF 0.03 and listed 2 things left to do.'), and that figure was its own spend rounded
   * alone, while the figure beside the line is its part of the session's running total. After a
   * priced task (CHF 0.0475 of the session), the guide's CHF 0.0252 moves the total from CHF 0.05
   * to CHF 0.07: its line read "it spent CHF 0.03" beside CHF 0.02, and "Tasks in this session"
   * said CHF 0.03 too, its tasks adding up to CHF 0.08 against the session's CHF 0.07. The daemon
   * now names that "spent" figure (`costQuote`, `costQuoteAt`), the page says the line's part in
   * its place, and "Tasks in this session" says the figures of each task's lines (`taskFigures`).
   */
  it("a run paused at its budget after a priced task says the figure beside its line, and 'Tasks in this session' says the same", async () => {
    // The usages put the guide's spend on a rounding edge (the guide's CHF 0.0224: its line's
    // part reads CHF 0.03 where its own figure cut alone reads CHF 0.02). A01 (ADR 0008): the
    // review's usage is 11,000 (was 4,375) so the edge holds once every figure is cut to whole
    // centimes toward zero (the session's spend before the guide ends past CHF 0.058, where
    // before CHF 0.0537 rounded half-up made the edge). They are sized for the daemon's
    // default since HL-22, helpers offered: each coder call carries its Helpers section and
    // ask_helper (fixup2 of helpers-visible, item E: before, this case started its daemon with
    // FORERUNNER_HELPERS=0 and no longer ran the journey the person has).
    // F24 part B fixup: critic.md 1.6.0 grew (how to grade a criterion a skill disagrees with,
    // the reviewer's own skills as guidance), so the review's usage is 10,500 (was 11,000): the
    // session's spend before the guide is CHF 0.0689 (CHF 0.0701 at 11,000, past the edge), and
    // the guide's CHF 0.0224 still takes the total from CHF 0.06 to CHF 0.09. U-117's critic.md
    // 1.8.0 (216 tokens more) put it at CHF 0.0697, and its review's fix (10 tokens more) at CHF
    // 0.069772 (the Alpha page's spend, read from this case's session on 22 Dec 2026: its work
    // and its review), still under the edge: the next growth of the critic's prompt may cross
    // it, and then the usage is re-sized again.
    const world = await composeWithRolePlayer({
      FORERUNNER_BENCH_LONG: "Write the guide",
      FORERUNNER_BENCH_USAGE: "Alpha:11403",
      FORERUNNER_BENCH_CRITIC_USAGE: "Alpha:10500",
    });
    rt = world.rt;
    homes.push(dirname(world.rt.dirs.data));
    const { client } = world;
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name: "Budget pause", goal: "A guide" });
    const alpha = await client.createTask(project.id, {
      title: "Alpha page",
      outcome: "Alpha page exists",
      acceptanceCriteria: ["alpha exists"],
      priority: "high",
      status: "ready",
      dependsOn: [],
      specialist: "coder",
      riskTier: 1,
    });
    const guide = await client.createTask(project.id, {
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
    const started = await client.startSession({ agentId, projectId: project.id });
    const id = started.session?.id ?? "";
    expect(id).toBeTruthy();
    await eventually(
      async () => !["running", "paused", "planned"].includes((await client.session(id)).status),
      "the session to end",
      async () => (await client.session(id)).status,
      60_000,
    );
    // The coder's runs were offered a helper, as on the person's own install.
    const coderTools = world.specialistCalls
      .filter((c) => / on (Alpha page|Write the guide)$/.test(c.origin?.label ?? ""))
      .map((c) => (c.tools ?? []).map((t) => t.name));
    expect(coderTools.length).toBeGreaterThan(0);
    for (const tools of coderTools) expect(tools).toContain("ask_helper");
    const spent = (await client.session(id)).spent;
    const events = await client.sessionEvents(id);
    const tasks = (await client.sessionTasks(id)).tasks;
    const all = events.map((e) => `${e.type} ${e.cost.chfMicro}: ${e.text}`).join("\n");
    const centimes = (words: string) =>
      /^less than /.test(words) ? 0 : Math.round(Number(words.replace(/^CHF /, "")) * 100);
    // The header as the page says it: whole centimes toward zero (A01; before, half-up).
    const header = Math.floor(spent.chfMicro / 10_000);
    const paused = events.find(
      (e) =>
        e.type === "task.finished" &&
        (e.payload as Record<string, unknown> | null)?.outcome === "paused",
    );
    expect(paused, all).toBeDefined();
    const line = paused as EventView;
    expect(line.text).toMatch(
      /^"Write the guide" paused before its budget of CHF \d+\.\d\d ran out: it spent CHF \d+\.\d\d and listed /,
    );
    const said = (text: string) => /: it spent ((?:less than )?CHF \d+\.\d\d)/.exec(text)?.[1];

    for (const details of [false, true]) {
      const view = details ? events : events.filter((e) => e.audience === "person");
      const figures = shownFigures(view, details, spent);
      const read = view
        .filter((e) => figures.has(e.id))
        .map((e) => `${figures.get(e.id)?.words}: ${figures.get(e.id)?.text}`)
        .join("\n");
      const shown = figures.get(line.id);
      expect(shown, read).toBeDefined();
      // The case this is about: the line's part of the session's spend reads otherwise than its
      // own spend rounded alone (CHF 0.02 beside the run's CHF 0.0252).
      expect(shown?.words, read).not.toBe(formatChf(line.cost.chfMicro));
      // The words beside the line are the words its sentence says it spent.
      expect(said(shown?.text ?? ""), read).toBe(shown?.words);
      // Its budget is still named as it was set.
      expect(shown?.text, read).toMatch(/paused before its budget of CHF 0\.0\d ran out/);
      // And the figures beside the lines add up to the session's spend, as before.
      const sum = [...figures.values()].reduce((s, f) => s + centimes(f.words), 0);
      expect(sum, read).toBe(header);
      // A01 (W8j-lce-sharetasks): "Tasks in this session", as the page builds it for this view,
      // says the guide's figure as its paused line says it spent, Details on or off (one figure
      // for one fact). Before, the panel said the Details-off figures while the log under
      // Details said the line's share of another running total.
      const panelNow = sessionTaskWords(events, spent, tasks);
      expect(panelNow.get(guide.id), read).toBe(shown?.words);
    }

    // "Tasks in this session" says each task's figure as its lines in the log say it (Details
    // off): the guide's is the figure its paused line says it spent, and the tasks with the lines
    // of no task add up to the session's spend.
    const person = events.filter((e) => e.audience === "person");
    const figures = shownFigures(person, false, spent);
    const panel = taskFigures(person, figures, tasks);
    const ofTask = (taskId: string) =>
      person
        .filter(
          (e) =>
            figures.has(e.id) && (e.payload as Record<string, unknown> | null)?.taskId === taskId,
        )
        .reduce((s, e) => s + centimes(figures.get(e.id)?.words ?? ""), 0);
    const listed = tasks.map((t) => `"${t.title}" ${panel.get(t.id)} (${t.spentWords})`).join("\n");
    expect(
      tasks.map((t) => t.id),
      listed,
    ).toEqual([alpha.id, guide.id]);
    for (const t of tasks) expect(centimes(panel.get(t.id) ?? ""), listed).toBe(ofTask(t.id));
    expect(panel.get(guide.id), listed).toBe(said(figures.get(line.id)?.text ?? ""));
    const noTask = person
      .filter(
        (e) =>
          figures.has(e.id) &&
          !tasks.some((t) => (e.payload as Record<string, unknown> | null)?.taskId === t.id),
      )
      .reduce((s, e) => s + centimes(figures.get(e.id)?.words ?? ""), 0);
    expect(tasks.reduce((s, t) => s + centimes(panel.get(t.id) ?? ""), 0) + noTask, listed).toBe(
      header,
    );
  }, 90_000);
});
