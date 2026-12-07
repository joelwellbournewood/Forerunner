// @vitest-environment node
import {
  bookedMoney,
  bookedRate,
  eventViews,
  reviewCostsOf,
} from "@forerunner/runtime/daemon/views";
import { describe, expect, it } from "vitest";
import {
  BUILTIN_PRICING,
  costOf,
  formatChf,
  usdToChfMicro,
} from "../../../packages/billing/src/index.ts";
import type { EventRow } from "../../../packages/state/src/types.ts";
import { shownCost, shownFigures } from "../src/pages/SessionPage.tsx";

/**
 * fixup2 live-early (N5, W8j-lce-retrylogcost): over many random sessions at real prices, the CHF
 * figures the session page shows add up, at the centimes shown, to the spend it shows, with
 * Details on and off; each line's figure is within a centime of its own and never "CHF 0.00";
 * and a line whose text says its own figure says the one beside it. Each session books its runs
 * as the ledger does (each run's CHF at its day's rate, two days for a session over midnight),
 * and its lines are the daemon's own (`eventViews` at the session's booked rate, as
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
  /** CHF per USD on days the rate has had (ADR 0008: the day's rate; the defaults 0.80, 1.25, 0.70). */
  const RATES = [0.7712, 0.7958, 0.8, 0.8034, 0.8806, 0.9137, 1.25, 0.7];
  const centimesOf = (words: string) => {
    if (/^less than CHF 0\.01$/.test(words)) return 0;
    const m = /^CHF (\d+)\.(\d\d)$/.exec(words.replace(/'/g, ""));
    if (!m) throw new Error(`not a figure: ${words}`);
    return Number(m[1]) * 100 + Number(m[2]);
  };

  function session(seed: number) {
    const rnd = generator(seed);
    const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
    const days = [pick(RATES), pick(RATES)];
    const rows: EventRow[] = [];
    const ledger = { usd_micro: 0, chf_micro: 0, entries: 0 };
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
    /** A model call at a real price, booked as the ledger books it (CHF at its day's rate). */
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
      ledger.chf_micro += usdToChfMicro(
        usd,
        rnd() < 0.8 ? (days[0] as number) : (days[1] as number),
      );
      ledger.entries += 1;
      return usd;
    };
    const steps = 1 + Math.floor(rnd() * 12);
    for (let i = 0; i < steps; i++) {
      const taskId = `t${i}`;
      const title = `Task ${i + 1}`;
      // Some runs cost under a centime; most a few centimes to a franc.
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
    const spent = bookedMoney(ledger, 0.8);
    const lines = eventViews(rows, bookedRate(ledger, 0.8), reviewCostsOf(rows));
    return { spent, lines };
  }

  it("adds up in each of 600 sessions, Details on and off, and says one figure on each line", () => {
    let ownAddUp = 0;
    let checked = 0;
    for (let seed = 1; seed <= 600; seed++) {
      const { spent, lines } = session(seed);
      const header = centimesOf(
        formatChf(spent.chfMicro) === "CHF 0.00" && spent.chfMicro > 0
          ? "less than CHF 0.01"
          : formatChf(spent.chfMicro),
      );
      for (const details of [false, true]) {
        const view = details ? lines : lines.filter((e) => e.audience === "person");
        // The lines carry the whole spend (the daemon's sum, tested on its own runs in
        // real-daemon-session-log-money.test.ts).
        expect(view.reduce((s, e) => s + shownCost(e, details).usdMicro, 0)).toBe(spent.usdMicro);
        const figures = shownFigures(view, details, spent);
        const told = view
          .filter((e) => figures.has(e.id))
          .map(
            (e) =>
              `${figures.get(e.id)?.words} (own ${shownCost(e, details).chfMicro}): ${figures.get(e.id)?.text}`,
          )
          .join("\n");
        const where = `session ${seed}, Details ${details ? "on" : "off"}, spent ${spent.chfMicro} µCHF:\n${told}`;
        let sum = 0;
        let own = 0;
        for (const e of view) {
          const cost = shownCost(e, details);
          const figure = figures.get(e.id);
          if (!(cost.chfMicro > 0)) {
            expect(figure, where).toBeUndefined();
            continue;
          }
          if (!figure) throw new Error(`no figure on a line with a cost: ${where}`);
          expect(figure.words, where).not.toBe("CHF 0.00");
          const c = centimesOf(figure.words);
          sum += c;
          own += Math.round(cost.chfMicro / 10_000);
          // Within a centime of the line's own CHF.
          expect(Math.abs(c * 10_000 - cost.chfMicro), where).toBeLessThan(10_000 + 2);
          // A line that says its own figure says the one beside it, and no other.
          if (e.costQuote) {
            expect(
              figure.text.endsWith(`(${figure.words}).`) ||
                figure.text.endsWith(`, ${figure.words}.`),
              where,
            ).toBe(true);
          }
          const said = [...figure.text.matchAll(/(?:less than )?CHF \d+\.\d\d/g)].map((m) => m[0]);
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
