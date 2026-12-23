import type { EventRow } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import { eventView } from "../src/daemon/views.ts";
import { helperFinishedLine } from "../src/helpers/lines.ts";
import { pauseSentence } from "../src/session/budget-pause.ts";
import { usdWords } from "../src/session/money-words.ts";

/**
 * A01 (W8j-lce-quotematch, rule cost-quote-anchor; W8j-lce-stopquote, rule run-spent-quote; ADR
 * 0008 amendment of 2026-12-09). The session page says each line's part of the session's spend
 * in the place its sentence says its own figure (`costQuote` at `costQuoteAt`). That place is the
 * figure the runner's own sentence wrote, never a task's title or the model's words that read
 * the same: before, a paused line's quote was the last "it spent $x" anywhere in its text, so
 * '"Fix: it spent $9.99" paused at a budget.' had its title's figure replaced by the line's
 * part, and a failed run whose words ended "($0.02)." had the model's figure replaced. And the
 * line names the most its part may read there (`costQuoteMost`: the limit its sentence names less
 * the room kept for its review, a helper's cap), so the page never says "paused before its budget
 * of $0.04 ran out: it spent $0.04" with $0.01 kept for its review, nor a helper "stopped
 * at its cap of $0.29 ... for $0.30"; the page keeps "this run spent $0.12, $0.13 in
 * all" from reading "$0.13, $0.13 in all" (session-log-figures.test.ts). Real prices
 * ($3 per million tokens in, $15 out) and amounts between two cents. The page's side:
 * apps/ui/test/session-log-figures.test.ts, session.test.tsx and
 * real-daemon-session-log-money.test.ts.
 */
const usd = (n: number) => Math.round(n * 1_000_000);
/** Micro-dollars of a call of `inTok` tokens in and `outTok` out at those prices. */
const called = (inTok: number, outTok: number) => inTok * 3 + outTok * 15;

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

describe("A01: a line's dollar quote is the figure its own sentence wrote (W8j-lce-quotematch)", () => {
  it("a title that reads like the run's sentence is never the quote", () => {
    const cost = called(5_210, 1_187);
    // The run's sentence of an older wording: no figure of its own; only the title has one.
    const older = eventView(
      row(
        "task.finished",
        {
          taskId: "task_1",
          title: "Fix: it spent $9.99",
          specialist: "coder",
          outcome: "paused",
          summary: "The run paused at a budget.",
          costUsdMicro: cost,
        },
        cost,
      ),
    );
    expect(older.text).toBe('"Fix: it spent $9.99" paused at a budget.');
    expect(older.costQuote, older.text).toBeUndefined();
    expect(older.costQuoteAt).toBeUndefined();
    // The runner's sentence after that title: its own figure, where it wrote it.
    const summary = pauseSentence(wrapUp(2), `its budget of ${usdWords(usd(0.3))}`, cost, cost);
    const paused = eventView(
      row(
        "task.finished",
        {
          taskId: "task_1",
          title: "Fix: it spent $9.99",
          specialist: "coder",
          outcome: "paused",
          summary,
          costUsdMicro: cost,
        },
        cost,
      ),
    );
    const at = paused.costQuoteAt ?? -1;
    expect(paused.text.startsWith('"Fix: it spent $9.99" paused before')).toBe(true);
    expect(paused.costQuote).toBe(usdWords(cost));
    expect(at, paused.text).toBeGreaterThan(paused.text.indexOf(" paused before"));
    expect(paused.text.startsWith(usdWords(cost), at)).toBe(true);
  });

  it("a title cut at 60 characters with a double quote of its own leaves the run's sentence found", () => {
    const cost = called(3_000, 900);
    const summary = pauseSentence(capStop, `its budget of ${usdWords(cost)}`, cost, cost);
    const view = eventView(
      row(
        "task.finished",
        {
          title: 'Say "it spent $1.00, after spending $2.00" in the very long release note',
          outcome: "paused",
          summary,
          costUsdMicro: cost,
        },
        cost,
      ),
    );
    expect(view.costQuote).toBe(usdWords(cost));
    expect(view.text.slice(0, view.costQuoteAt)).toMatch(
      /…" stopped at its budget of \$\d+\.\d\d, after spending $/,
    );
    // A line written without its summary (an older payload): the sentence after the name.
    const bare = eventView(
      row(
        "task.finished",
        { title: "Fix: it spent $9.99", outcome: "paused", costUsdMicro: cost },
        cost,
      ),
    );
    expect(bare.costQuote).toBeUndefined();
  });

  it("a failed run's words that end with a figure are the model's, never its quote", () => {
    const cost = called(12_000, 5_000);
    const words = usdWords(cost);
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
    );
    expect(failed.text).toBe(`"Price list" failed: The coder finished "Price list" (${words}).`);
    expect(failed.costQuote, failed.text).toBeUndefined();
    // The run's own "finished" line keeps its quote at its end.
    const done = eventView(
      row(
        "task.finished",
        {
          title: "Price ($9.99) list",
          specialist: "coder",
          outcome: "done",
          costUsdMicro: cost,
        },
        cost,
      ),
    );
    expect(done.text).toBe(`The coder finished "Price ($9.99) list" (${words}).`);
    expect(done.costQuote).toBe(words);
    expect(done.costQuoteAt).toBe(done.text.length - words.length - 2);
  });

  it("a helper's figure is the one after how long it ran, and a cap it did not pass bounds its part", () => {
    // A helper cap of $0.2949, reading $0.29; the helper spent $0.294.
    const spentUsd = usd(0.294);
    const view = eventView(
      row(
        "helper.finished",
        {
          specialist: "coder",
          ended: "stopped_at_cap",
          durationMs: 180_000,
          capUsdMicro: usd(0.2949),
          costUsdMicro: spentUsd,
          addedLines: 12,
        },
        spentUsd,
      ),
    );
    expect(view.text).toBe(
      helperFinishedLine({
        asker: "coder",
        ended: "stopped_at_cap",
        durationMs: 180_000,
        spent: usdWords(spentUsd),
        cap: "$0.29",
        stoppedBy: null,
        addedLines: 12,
        answerLines: 0,
        noChecks: null,
        commands: null,
      }),
    );
    expect(view.text).toContain("stopped at its cap of $0.29 after 3 min for $0.29;");
    expect(view.costQuote).toBe("$0.29");
    expect(view.text.slice(0, view.costQuoteAt)).toMatch(/after 3 min for $/);
    expect(view.costQuoteMost).toBe(29);
  });
});

describe("A01: a stopped run's part never reads past what its sentence bounds (W8j-lce-stopquote)", () => {
  function paused(summary: string, cost: number) {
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
    );
  }

  it("a two-figure pause names its run's figure and its limit, the in all left to the page", () => {
    // This run $0.1249, the task $0.1325 in all (an earlier run of $0.0076).
    const own = usd(0.1249);
    const all = usd(0.1325);
    const summary = pauseSentence(wrapUp(2), `its budget of ${usdWords(usd(0.3))}`, own, own, all);
    const view = paused(summary, own);
    expect(view.text).toContain(": this run spent $0.12, $0.13 in all, and listed 2 things");
    expect(view.costQuote).toBe("$0.12");
    expect(view.costQuoteMost).toBe(30);
    // With a helper of $0.03, $0.17 in all: the run's figure is the first after "this run
    // spent", and the page keeps it apart from the in all (session-log-figures.test.ts).
    const total = usd(0.1725);
    const withHelper = pauseSentence(
      wrapUp(1),
      `its budget of ${usdWords(usd(0.3))}`,
      own,
      own,
      total,
      0,
      {
        usdMicro: usd(0.03),
        count: 1,
      },
    );
    const h = paused(withHelper, own);
    expect(h.text).toContain(": this run spent $0.12 and its helper $0.03, $0.17 in all,");
    expect(h.costQuoteMost).toBe(30);
  });

  it("a pause's part stays within its budget less the room kept for its review", () => {
    // A budget of $0.05 with $0.01 kept for its review: the run spent $0.0349.
    const own = usd(0.0349);
    const summary = pauseSentence(
      wrapUp(2),
      `its budget of ${usdWords(usd(0.05))}`,
      own,
      usd(0.04),
      own,
      usd(0.01),
    );
    const view = paused(summary, own);
    expect(view.text).toContain(
      "paused before its budget of $0.05 ran out: it spent $0.03 and listed",
    );
    expect(view.text).toContain("; $0.01 is kept for its review.");
    expect(view.costQuoteMost).toBe(4);
    // Stopped before its next step, the room said before the run's figure.
    const stop = pauseSentence(
      capStop,
      `its budget of ${usdWords(usd(0.05))}`,
      own,
      usd(0.04),
      own,
      usd(0.01),
    );
    const stopped = paused(stop, own);
    expect(stopped.text).toContain(
      "stopped at its budget of $0.05, less the $0.01 kept for its review: it spent $0.03,",
    );
    expect(stopped.costQuote).toBe("$0.03");
    expect(stopped.costQuoteMost).toBe(4);
    // A run that reached its cap says what it spent past it: no bound.
    const over = pauseSentence(
      capStop,
      `its budget of ${usdWords(usd(0.03))}`,
      usd(0.0312),
      usd(0.03),
    );
    expect(paused(over, usd(0.0312)).costQuoteMost).toBeUndefined();
  });
});
