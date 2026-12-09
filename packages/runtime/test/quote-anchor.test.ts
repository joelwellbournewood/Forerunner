import type { EventRow } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import { chfOf } from "../src/daemon/event-lines.ts";
import { eventView } from "../src/daemon/views.ts";
import { helperFinishedLine } from "../src/helpers/lines.ts";
import { pauseSentence } from "../src/session/budget-pause.ts";

/**
 * A01 (W8j-lce-quotematch, rule cost-quote-anchor; W8j-lce-stopquote, rule run-spent-quote; ADR
 * 0008 amendment of 2026-12-09). The session page says each line's part of the session's spend
 * in the place its sentence says its own figure (`costQuote` at `costQuoteAt`). That place is the
 * figure the runner's own sentence wrote, never a task's title or the model's words that read
 * the same: before, a paused line's quote was the last "it spent CHF x" anywhere in its text, so
 * '"Fix: it spent CHF 9.99" paused at a budget.' had its title's figure replaced by the line's
 * part, and a failed run whose words ended "(CHF 0.02)." had the model's figure replaced. And the
 * line names the most its part may read there (`costQuoteMost`: the limit its sentence names less
 * the room kept for its review, a helper's cap), so the page never says "paused before its budget
 * of CHF 0.04 ran out: it spent CHF 0.04" with CHF 0.01 kept for its review, nor a helper "stopped
 * at its cap of CHF 0.29 ... for CHF 0.30"; the page keeps "this run spent CHF 0.12, CHF 0.13 in
 * all" from reading "CHF 0.13, CHF 0.13 in all" (session-log-figures.test.ts). Real prices
 * (Sonnet's USD 3 per million tokens in, 15 out), the rates 0.70, 0.80 and 1.25 and
 * half-centimes. The page's side: apps/ui/test/session-log-figures.test.ts, session.test.tsx and
 * real-daemon-session-log-money.test.ts.
 */
const usd = (chf: number, rate: number) => Math.round((chf * 1_000_000) / rate);
/** USD micro of a Sonnet call of `inTok` tokens in and `outTok` out. */
const sonnet = (inTok: number, outTok: number) => inTok * 3 + outTok * 15;

function row(type: string, payload: Record<string, unknown>, cost: number): EventRow {
  return {
    id: "ev_1",
    session_id: "sess_1",
    seq: 1,
    type,
    payload,
    cost_usd_micro: cost,
    redacted: false,
    created_at: "2026-12-09T09:00:00.000Z",
    updated_at: "2026-12-09T09:00:00.000Z",
    author_agent: null,
    author_human: null,
    version: 1,
  } as EventRow;
}

const wrapUp = (n: number) =>
  ({
    stoppedBy: "wrap_up",
    leftToDo: Array.from({ length: n }, (_, i) => `step ${i + 1}`),
  }) as unknown as Parameters<typeof pauseSentence>[0];
const capStop = { stoppedBy: "run_cap", leftToDo: [] } as unknown as Parameters<
  typeof pauseSentence
>[0];

describe("A01: a line's CHF quote is the figure its own sentence wrote (W8j-lce-quotematch)", () => {
  it.each([0.7, 0.8, 1.25])(
    "a title that reads like the run's sentence is never the quote, at %s",
    (rate) => {
      const cost = sonnet(5_210, 1_187);
      const chf = (u: number) => chfOf(u, rate);
      // The run's sentence of an older wording: no figure of its own; only the title has one.
      const older = eventView(
        row(
          "task.finished",
          {
            taskId: "task_1",
            title: "Fix: it spent CHF 9.99",
            specialist: "coder",
            outcome: "paused",
            summary: "The run paused at a budget.",
            costUsdMicro: cost,
          },
          cost,
        ),
        rate,
      );
      expect(older.text).toBe('"Fix: it spent CHF 9.99" paused at a budget.');
      expect(older.costQuote, older.text).toBeUndefined();
      expect(older.costQuoteAt).toBeUndefined();
      // The runner's sentence after that title: its own figure, where it wrote it.
      const summary = pauseSentence(
        wrapUp(2),
        `its budget of ${chf(usd(0.3, rate))}`,
        cost,
        cost,
        chf,
      );
      const paused = eventView(
        row(
          "task.finished",
          {
            taskId: "task_1",
            title: "Fix: it spent CHF 9.99",
            specialist: "coder",
            outcome: "paused",
            summary,
            costUsdMicro: cost,
          },
          cost,
        ),
        rate,
      );
      const at = paused.costQuoteAt ?? -1;
      expect(paused.text.startsWith('"Fix: it spent CHF 9.99" paused before')).toBe(true);
      expect(paused.costQuote).toBe(chf(cost));
      expect(at, paused.text).toBeGreaterThan(paused.text.indexOf(" paused before"));
      expect(paused.text.startsWith(chf(cost), at)).toBe(true);
    },
  );

  it("a title cut at 60 characters with a double quote of its own leaves the run's sentence found", () => {
    const rate = 0.8;
    const cost = sonnet(3_000, 900);
    const chf = (u: number) => chfOf(u, rate);
    const summary = pauseSentence(capStop, `its budget of ${chf(cost)}`, cost, cost, chf);
    const view = eventView(
      row(
        "task.finished",
        {
          title: 'Say "it spent CHF 1.00, after spending CHF 2.00" in the very long release note',
          outcome: "paused",
          summary,
          costUsdMicro: cost,
        },
        cost,
      ),
      rate,
    );
    expect(view.costQuote).toBe(chf(cost));
    expect(view.text.slice(0, view.costQuoteAt)).toMatch(
      /…" stopped at its budget of CHF \d+\.\d\d, after spending $/,
    );
    // A line written without its summary (an older payload): the sentence after the name.
    const bare = eventView(
      row(
        "task.finished",
        { title: "Fix: it spent CHF 9.99", outcome: "paused", costUsdMicro: cost },
        cost,
      ),
      rate,
    );
    expect(bare.costQuote).toBeUndefined();
  });

  it("a failed run's words that end with a figure are the model's, never its quote", () => {
    for (const rate of [0.7, 0.8, 1.25]) {
      const cost = sonnet(12_000, 5_000);
      const words = chfOf(cost, rate);
      const failed = eventView(
        row(
          "task.finished",
          {
            title: "Price list",
            specialist: "coder",
            outcome: "failed",
            summary: `The coder finished "Price list" (${words}).`,
            costUsdMicro: cost,
          },
          cost,
        ),
        rate,
      );
      expect(failed.text).toBe(`"Price list" failed: The coder finished "Price list" (${words}).`);
      expect(failed.costQuote, failed.text).toBeUndefined();
      // The run's own "finished" line keeps its quote at its end.
      const done = eventView(
        row(
          "task.finished",
          {
            title: "Price (CHF 9.99) list",
            specialist: "coder",
            outcome: "done",
            costUsdMicro: cost,
          },
          cost,
        ),
        rate,
      );
      expect(done.text).toBe(`The coder finished "Price (CHF 9.99) list" (${words}).`);
      expect(done.costQuote).toBe(words);
      expect(done.costQuoteAt).toBe(done.text.length - words.length - 2);
    }
  });

  it("a helper's figure is the one after how long it ran, and a cap it did not pass bounds its part", () => {
    for (const rate of [0.7, 0.8, 1.25]) {
      const chf = (u: number) => chfOf(u, rate);
      // A helper cap of CHF 0.296 (a half-centime), reading CHF 0.29; the helper spent CHF 0.294.
      const spentUsd = usd(0.294, rate);
      const view = eventView(
        row(
          "helper.finished",
          {
            specialist: "coder",
            ended: "stopped_at_cap",
            durationMs: 180_000,
            capUsdMicro: usd(0.296, rate),
            costUsdMicro: spentUsd,
            addedLines: 12,
          },
          spentUsd,
        ),
        rate,
      );
      expect(view.text).toBe(
        helperFinishedLine({
          asker: "coder",
          ended: "stopped_at_cap",
          durationMs: 180_000,
          spent: chf(spentUsd),
          cap: "CHF 0.29",
          stoppedBy: null,
          addedLines: 12,
          answerLines: 0,
          noChecks: null,
          commands: null,
        }),
      );
      expect(view.text).toContain("stopped at its cap of CHF 0.29 after 3 min for CHF 0.29;");
      expect(view.costQuote).toBe("CHF 0.29");
      expect(view.text.slice(0, view.costQuoteAt)).toMatch(/after 3 min for $/);
      expect(view.costQuoteMost).toBe(29);
    }
  });
});

describe("A01: a stopped run's part never reads past what its sentence bounds (W8j-lce-stopquote)", () => {
  function paused(summary: string, cost: number, rate: number) {
    return eventView(
      row(
        "task.finished",
        {
          title: "Write the guide",
          specialist: "coder",
          outcome: "paused",
          summary,
          costUsdMicro: cost,
        },
        cost,
      ),
      rate,
    );
  }

  it.each([0.7, 0.8, 1.25])(
    "a two-figure pause names its run's figure and its limit, the in all left to the page, at %s",
    (rate) => {
      const chf = (u: number) => chfOf(u, rate);
      // This run CHF 0.1250, the task CHF 0.1325 in all (an earlier run of CHF 0.0075).
      const own = usd(0.125, rate);
      const all = usd(0.1325, rate);
      const summary = pauseSentence(
        wrapUp(2),
        `its budget of ${chf(usd(0.3, rate))}`,
        own,
        own,
        chf,
        all,
      );
      const view = paused(summary, own, rate);
      expect(view.text).toContain(
        ": this run spent CHF 0.12, CHF 0.13 in all, and listed 2 things",
      );
      expect(view.costQuote).toBe("CHF 0.12");
      expect(view.costQuoteMost).toBe(30);
      // With a helper of CHF 0.03, CHF 0.17 in all: the run's figure is the first after "this run
      // spent", and the page keeps it apart from the in all (session-log-figures.test.ts).
      const total = usd(0.1725, rate);
      const withHelper = pauseSentence(
        wrapUp(1),
        `its budget of ${chf(usd(0.3, rate))}`,
        own,
        own,
        chf,
        total,
        0,
        {
          usdMicro: usd(0.03, rate),
          count: 1,
        },
      );
      const h = paused(withHelper, own, rate);
      expect(h.text).toContain(
        ": this run spent CHF 0.12 and its helper CHF 0.03, CHF 0.17 in all,",
      );
      expect(h.costQuoteMost).toBe(30);
    },
  );

  it.each([0.7, 0.8, 1.25])(
    "a pause's part stays within its budget less the room kept for its review, at %s",
    (rate) => {
      const chf = (u: number) => chfOf(u, rate);
      // A budget of CHF 0.05 with CHF 0.01 kept for its review: the run spent CHF 0.0395.
      const own = usd(0.0395, rate);
      const summary = pauseSentence(
        wrapUp(2),
        `its budget of ${chf(usd(0.05, rate))}`,
        own,
        usd(0.04, rate),
        chf,
        own,
        usd(0.01, rate),
      );
      const view = paused(summary, own, rate);
      expect(view.text).toContain(
        "paused before its budget of CHF 0.05 ran out: it spent CHF 0.03 and listed",
      );
      expect(view.text).toContain("; CHF 0.01 is kept for its review.");
      expect(view.costQuoteMost).toBe(4);
      // Stopped before its next step, the room said before the run's figure.
      const stop = pauseSentence(
        capStop,
        `its budget of ${chf(usd(0.05, rate))}`,
        own,
        usd(0.04, rate),
        chf,
        own,
        usd(0.01, rate),
      );
      const stopped = paused(stop, own, rate);
      expect(stopped.text).toContain(
        "stopped at its budget of CHF 0.05, less the CHF 0.01 kept for its review: it spent CHF 0.03,",
      );
      expect(stopped.costQuote).toBe("CHF 0.03");
      expect(stopped.costQuoteMost).toBe(4);
      // A run that reached its cap says what it spent past it: no bound.
      const over = pauseSentence(
        capStop,
        `its budget of ${chf(usd(0.03, rate))}`,
        usd(0.0312, rate),
        usd(0.03, rate),
        chf,
      );
      expect(paused(over, usd(0.0312, rate), rate).costQuoteMost).toBeUndefined();
    },
  );
});
