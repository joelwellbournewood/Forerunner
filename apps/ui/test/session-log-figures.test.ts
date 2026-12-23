// @vitest-environment node
import { bookedMoney, eventViews, reviewCostsOf } from "@forerunner/runtime/daemon/views";
import { describe, expect, it } from "vitest";
import { BUILTIN_PRICING, costOf, usdWords } from "../../../packages/billing/src/index.ts";
import { pauseSentence } from "../../../packages/runtime/src/session/budget-pause.ts";
import type { EventRow } from "../../../packages/state/src/types.ts";
import { shownCost, shownFigures } from "../src/pages/SessionPage.tsx";

/**
 * fixup2 live-early (N5, W8j-lce-retrylogcost): over many random sessions at real prices, the amount
 * figures the session page shows add up, at the cents shown, to the spend it shows, with
 * Details on and off; each line's figure is how far it moves the running total as it reads, and
 * never "$0.00";
 * and a line whose text says its own figure says the one beside it. Each session books its runs
 * as the ledger does, and its lines are the daemon's own (`eventViews`, as
 * `GET /sessions/:id/events` reads them). The screen: session.test.tsx 'fixup2 live-early'.
 */
describe("fixup2 live-early: the session page's figures add up over random sessions at real prices (W8j-lce-retrylogcost)", () => {
  /** A seeded generator, so a failing session can be read again. */
  function generator(seed: number) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const MODELS = [
    "claude-haiku-5-5",
    "claude-sonnet-5-5",
    "claude-opus-5-5",
    "claude-fable-5-1",
    "claude-sonnet-4-5",
    "claude-opus-5-5-fast",
  ];
  const centsOf = (words: string) => {
    if (/^less than \$0\.01$/.test(words)) return 0;
    const m = /^\$(\d+)\.(\d\d)$/.exec(words.replace(/,/g, ""));
    if (!m) throw new Error(`not a figure: ${words}`);
    return Number(m[1]) * 100 + Number(m[2]);
  };

  /** A running total in the cents it reads: the nearest cent, and none until it holds one. */
  const totalCents = (micro: number) => (micro < 10_000 ? 0 : Math.round(micro / 10_000));

  function session(seed: number) {
    const rnd = generator(seed);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
    const rows: EventRow[] = [];
    const ledger = { usd_micro: 0, entries: 0 };
    const at = "2026-12-01T10:00:00.000Z";
    const row = (type: string, payload: Record<string, unknown>, cost: number): EventRow => ({
      id: `ev_${rows.length + 1}`,
      session_id: "sess_x",
      seq: rows.length + 1,
      type,
      payload: payload as EventRow["payload"],
      cost_usd_micro: cost,
      redacted: false,
      created_at: at,
      updated_at: at,
      author_agent: null,
      author_human: null,
      version: 1,
    });
    /** A model call at a real price, booked as the ledger books it. */
    const call = (tokensScale: number) => {
      const usd = costOf(
        {
          tokens_in: Math.floor(rnd() * 60_000 * tokensScale) + 200,
          tokens_out: Math.floor(rnd() * 8_000 * tokensScale) + 20,
          cache_read_tokens: rnd() < 0.5 ? Math.floor(rnd() * 120_000) : 0,
          cache_write_tokens: rnd() < 0.3 ? Math.floor(rnd() * 20_000) : 0,
        },
        pick(MODELS),
        BUILTIN_PRICING,
      );
      ledger.usd_micro += usd;
      ledger.entries += 1;
      return usd;
    };
    const steps = 1 + Math.floor(rnd() * 12);
    for (let i = 0; i < steps; i++) {
      const taskId = `t${i}`;
      const title = `Task ${i + 1}`;
      // Some runs cost under a cent; most a few cents to a dollar.
      const run = call(rnd() < 0.2 ? 0.02 : 1);
      rows.push(row("task.started", { taskId, title, specialist: "coder" }, 0));
      rows.push(
        row(
          "task.finished",
          { taskId, title, specialist: "coder", outcome: "done", costUsdMicro: run },
          run,
        ),
      );
      if (rnd() < 0.6) {
        const review = call(rnd() < 0.3 ? 0.05 : 0.6);
        const reviewId = `rev_${i}`;
        rows.push(
          row(
            "critic.review",
            {
              reviewId,
              taskId,
              subject: "work",
              tier: 1,
              verdict: "approve",
              grade: 90,
              findings: 0,
              costUsdMicro: review,
            },
            review,
          ),
        );
        rows.push(
          row(
            "critic.verdict",
            { taskId, title, reviewId, decision: "approve", verdict: "approve", grade: 90 },
            review,
          ),
        );
      }
    }
    const spent = bookedMoney(ledger);
    const lines = eventViews(rows, reviewCostsOf(rows));
    return { spent, lines };
  }

  it("adds up in each of 600 sessions, Details on and off, and says one figure on each line", () => {
    let ownAddUp = 0;
    let checked = 0;
    for (let seed = 1; seed <= 600; seed++) {
      const { spent, lines } = session(seed);
      const header = centsOf(usdWords(spent.usdMicro));
      for (const details of [false, true]) {
        const view = details ? lines : lines.filter((e) => e.audience === "person");
        // The lines carry the whole spend (the daemon's sum, tested on its own runs in
        // real-daemon-session-log-money.test.ts).
        expect(view.reduce((s, e) => s + shownCost(e, details).usdMicro, 0)).toBe(spent.usdMicro);
        const figures = shownFigures(view, details);
        const told = view
          .filter((e) => figures.has(e.id))
          .map(
            (e) =>
              `${figures.get(e.id)?.words} (own ${shownCost(e, details).usdMicro}): ${figures.get(e.id)?.text}`,
          )
          .join("\n");
        const where = `session ${seed}, Details ${details ? "on" : "off"}, spent ${spent.usdMicro} micro-dollars:\n${told}`;
        let sum = 0;
        let own = 0;
        let run = 0;
        for (const e of view) {
          const cost = shownCost(e, details);
          const figure = figures.get(e.id);
          if (!(cost.usdMicro > 0)) {
            expect(figure, where).toBeUndefined();
            continue;
          }
          if (!figure) throw new Error(`no figure on a line with a cost: ${where}`);
          expect(figure.words, where).not.toBe("$0.00");
          const c = centsOf(figure.words);
          sum += c;
          own += Math.round(cost.usdMicro / 10_000);
          // How far the line moves the running total as it reads.
          expect(c, where).toBe(totalCents(run + cost.usdMicro) - totalCents(run));
          run += cost.usdMicro;
          // A line that says its own figure says the one beside it, and no other.
          if (e.costQuote) {
            expect(
              figure.text.endsWith(`(${figure.words}).`) ||
                figure.text.endsWith(`, ${figure.words}.`),
              where,
            ).toBe(true);
          }
          const said = [...figure.text.matchAll(/(?:less than )?\$\d+\.\d\d/g)].map((m) => m[0]);
          expect(
            said.filter((w) => w !== figure.words),
            where,
          ).toEqual([]);
          checked += 1;
        }
        expect(sum, where).toBe(header);
        if (own === header) ownAddUp += 1;
      }
    }
    expect(checked).toBeGreaterThan(3_000);
    // Each line's own figure rounded alone adds up in only some of these views: the case is not
    // empty (1200 views read).
    expect(ownAddUp).toBeLessThan(1_000);
  });
});

/**
 * A01 (W8j-lce-quotematch, W8j-lce-stopquote; ADR 0008 amendment of 2026-12-09): over many random
 * sessions of paused runs at real prices and half-cent caps, each line says its part where its own sentence wrote its figure (never in a task's title that
 * reads like it), no sentence reads past what it bounds (its budget less the room kept for its
 * review, a helper's cap, the task's spend in all: "this run spent $0.13, $0.13 in all"
 * before), and the parts still add up to the spend.
 */
describe("A01: a paused run's part is said where its sentence wrote it, within what it bounds (W8j-lce-quotematch, W8j-lce-stopquote)", () => {
  function generator(seed: number) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const TITLES = [
    "Fix: it spent $9.99",
    "Write the guide",
    "Say: this run spent $0.01, $0.02 in all",
  ];
  const centsOf = (words: string) => {
    if (/^less than \$0\.01$/.test(words)) return 0;
    const m = /^\$(\d+)\.(\d\d)$/.exec(words.replace(/,/g, ""));
    if (!m) throw new Error(`not a figure: ${words}`);
    return Number(m[1]) * 100 + Number(m[2]);
  };
  const wrapUp = { stoppedBy: "wrap_up", leftToDo: ["a", "b"] } as unknown as Parameters<
    typeof pauseSentence
  >[0];
  const capStop = { stoppedBy: "run_cap", leftToDo: [] } as unknown as Parameters<
    typeof pauseSentence
  >[0];

  function session(seed: number) {
    const rnd = generator(seed);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
    const rows: EventRow[] = [];
    const ledger = { usd_micro: 0, entries: 0 };
    const at = "2026-12-09T10:00:00.000Z";
    const row = (type: string, payload: Record<string, unknown>, cost: number): EventRow => ({
      id: `ev_${rows.length + 1}`,
      session_id: "sess_x",
      seq: rows.length + 1,
      type,
      payload: payload as EventRow["payload"],
      cost_usd_micro: cost,
      redacted: false,
      created_at: at,
      updated_at: at,
      author_agent: null,
      author_human: null,
      version: 1,
    });
    const book = (usd: number) => {
      ledger.usd_micro += usd;
      ledger.entries += 1;
      return usd;
    };
    /** A Sonnet call's cost ($3 per million in, $15 out) near `dollars`, in micro-dollars. */
    const near = (dollars: number) => {
      const micro = Math.max(1_000, Math.round(dollars * 1_000_000));
      const out = Math.floor(rnd() * 2_000);
      return Math.max(1, Math.round((micro - out * 15) / 3)) * 3 + out * 15;
    };
    const steps = 2 + Math.floor(rnd() * 10);
    for (let i = 0; i < steps; i++) {
      const taskId = `t${i}`;
      const title = pick(TITLES);
      const budgetCents = 3 + Math.floor(rnd() * 40);
      const room = rnd() < 0.5 ? Math.floor(budgetCents / 4) + rnd() * 0.009 : 0;
      // The run spends just under what it may, to the half-cent.
      const own = near(Math.max(0.004, (budgetCents - room) / 100 - rnd() * 0.012));
      const earlier = rnd() < 0.4 ? near(0.001 + rnd() * 0.012) : 0;
      const helper = rnd() < 0.35 ? near(0.002 + rnd() * 0.02) : 0;
      // An earlier run of the task was in an earlier session: in its spend in all, not here.
      if (helper) {
        const cap = Math.round(helper + rnd() * 6_000);
        rows.push(
          row(
            "helper.finished",
            {
              taskId,
              specialist: "coder",
              ended: rnd() < 0.5 ? "stopped_at_cap" : "finished",
              durationMs: 60_000 * Math.floor(rnd() * 5),
              capUsdMicro: cap,
              costUsdMicro: book(helper),
              addedLines: 4,
            },
            helper,
          ),
        );
      }
      book(own);
      const budget = budgetCents * 10_000;
      const summary = pauseSentence(
        rnd() < 0.7 ? wrapUp : capStop,
        `its budget of ${usdWords(budget)}`,
        own,
        Math.round((budgetCents - room) * 10_000),
        earlier + own + helper,
        Math.round(room * 10_000),
        { usdMicro: helper, count: helper ? 1 : 0 },
      );
      rows.push(row("task.started", { taskId, title, specialist: "coder" }, 0));
      rows.push(
        row(
          "task.finished",
          { taskId, title, specialist: "coder", outcome: "paused", summary, costUsdMicro: own },
          own,
        ),
      );
    }
    const spent = bookedMoney(ledger);
    const lines = eventViews(rows, reviewCostsOf(rows));
    return { spent, lines };
  }

  it("in each of 400 sessions: the quote in the run's sentence, within its bounds, adding up", () => {
    let bound = 0;
    let collapsed = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const { spent, lines } = session(seed);
      const header = centsOf(usdWords(spent.usdMicro));
      const view = lines.filter((e) => e.audience === "person");
      const figures = shownFigures(view, false);
      const where = `session ${seed}:\n${view
        .filter((e) => figures.has(e.id))
        .map(
          (e) =>
            `${figures.get(e.id)?.words} (own ${e.cost.usdMicro}, most ${e.costQuoteMost}): ${figures.get(e.id)?.text}`,
        )
        .join("\n")}`;
      let sum = 0;
      let run = 0;
      for (const e of view) {
        const figure = figures.get(e.id);
        if (!figure) continue;
        const c = centsOf(figure.words);
        sum += c;
        // Within a cent of the line's own figure; the line that takes the total past its first
        // cent also carries what the lines before it left unsaid (under a cent), so it is within
        // a cent and a half.
        const most = run < 10_000 ? 15_000 : 10_000;
        expect(Math.abs(c * 10_000 - e.cost.usdMicro), where).toBeLessThanOrEqual(most);
        run += e.cost.usdMicro;
        const title = (e.payload as { title?: string } | undefined)?.title;
        // A title that reads like the run's sentence stays as the person wrote it.
        if (title && e.type === "task.finished")
          expect(figure.text.startsWith(`"${title}" `), where).toBe(true);
        if (e.costQuote === undefined) continue;
        // The figure beside the line is the one its sentence says, where it wrote it (or, said
        // in one figure, "it spent" in "this run spent"'s place).
        const at = e.costQuoteAt ?? -1;
        const one = e.text.slice(0, at).endsWith("this run spent ")
          ? at - "this run spent ".length + "it spent ".length
          : -1;
        const here = figure.text.startsWith(figure.words, at)
          ? at
          : one >= 0 && figure.text.startsWith(`it spent ${figure.words}`, one - "it spent ".length)
            ? one
            : -1;
        expect(here, where).toBeGreaterThanOrEqual(0);
        if (here === one) collapsed += 1;
        if (e.costQuoteMost !== undefined) {
          expect(c, where).toBeLessThanOrEqual(e.costQuoteMost);
          if (c === e.costQuoteMost) bound += 1;
        }
        // Never one figure said twice in the run's sentence ("$0.13, $0.13 in all"), nor
        // the run's with its helpers' over the task's in all.
        const pair =
          /this run spent ((?:less than )?\$[\d.]+)(?: and its helpers? ((?:less than )?\$[\d.]+))?, ((?:less than )?\$[\d.]+) in all/.exec(
            figure.text,
          );
        if (pair?.[1] && pair[3]) {
          expect(pair[1], where).not.toBe(pair[3]);
          expect(centsOf(pair[1]) + (pair[2] ? centsOf(pair[2]) : 0), where).toBeLessThanOrEqual(
            centsOf(pair[3]),
          );
        }
      }
      expect(sum, where).toBe(header);
    }
    // The bounds were reached and some sentences said in one figure (the case is not empty).
    expect(bound).toBeGreaterThan(20);
    expect(collapsed).toBeGreaterThan(5);
  });
});
