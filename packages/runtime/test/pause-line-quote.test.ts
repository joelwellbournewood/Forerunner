import type { EventRow } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import { chfOf } from "../src/daemon/event-lines.ts";
import { eventView } from "../src/daemon/views.ts";
import { pauseSentence } from "../src/session/budget-pause.ts";

/**
 * fixup3 live-early (R3; review2 live-early): a run paused or stopped at a limit says what it
 * spent inside its own sentence, among other figures (its budget, the room kept for its review,
 * the task's spend in all). The line the daemon serves names that "spent" figure and where it
 * starts (`costQuote`, `costQuoteAt`), so the session page says the line's part of the session's
 * spend there and nowhere else. Before, only a line that ends with its own figure had one: the
 * paused line said "it spent CHF 0.03" beside its CHF 0.02. Each form `pauseSentence` writes is
 * read here as the person's line says it (the run's sentence after the task's name); a real run
 * and the page: apps/ui/test/real-daemon-session-log-money.test.ts.
 */
describe("fixup3 live-early: a paused or stopped run's line names its own spend for the page (R3)", () => {
  const rate = 0.8;
  const chf = (usd: number) => chfOf(usd, rate);
  const usd = (n: number) => Math.round(n * 1_000_000);
  const wrapUp = {
    stoppedBy: "wrap_up",
    leftToDo: ["write the rest", "check the links"],
  } as unknown as Parameters<typeof pauseSentence>[0];
  const capStop = { stoppedBy: "run_cap", leftToDo: [] } as unknown as Parameters<
    typeof pauseSentence
  >[0];
  function line(summary: string, costUsdMicro: number) {
    const row: EventRow = {
      id: "ev_1",
      session_id: "sess_1",
      seq: 1,
      type: "task.finished",
      payload: {
        taskId: "task_1",
        title: "Write the guide",
        specialist: "coder",
        outcome: "paused",
        summary,
        costUsdMicro,
      },
      cost_usd_micro: costUsdMicro,
      redacted: false,
      created_at: "2026-12-07T09:00:00.000Z",
      updated_at: "2026-12-07T09:00:00.000Z",
      author_agent: null,
      author_human: null,
      version: 1,
    } as EventRow;
    return eventView(row, rate);
  }

  it.each([
    {
      form: "paused, its review's room reading the same figure",
      summary: pauseSentence(
        wrapUp,
        "its budget of CHF 0.06",
        usd(0.0375),
        usd(0.0375),
        chf,
        usd(0.0375),
        usd(0.0375),
      ),
      spent: usd(0.0375),
      says: ": it spent CHF 0.03 and listed 2 things",
    },
    {
      form: "paused, this run's spend and the task's in all",
      summary: pauseSentence(
        wrapUp,
        "its budget of CHF 0.30",
        usd(0.15),
        usd(0.375),
        chf,
        usd(0.3),
      ),
      spent: usd(0.15),
      says: ": this run spent CHF 0.12, CHF 0.24 in all,",
    },
    {
      form: "stopped before its next step",
      summary: pauseSentence(capStop, "its budget of CHF 0.05", usd(0.0375), usd(0.0625), chf),
      spent: usd(0.0375),
      says: ": it spent CHF 0.03, and its next step would have gone over.",
    },
    {
      form: "stopped at its budget",
      summary: pauseSentence(capStop, "its budget of CHF 0.03", usd(0.0375), usd(0.0375), chf),
      spent: usd(0.0375),
      says: ", after spending CHF 0.03.",
    },
    {
      form: "paused, under a centime",
      summary: pauseSentence(wrapUp, "its budget of CHF 0.01", 4_000, usd(0.0125), chf),
      spent: 4_000,
      says: ": it spent less than CHF 0.01 and listed",
    },
  ])("$form", ({ summary, spent, says }) => {
    const view = line(summary, spent);
    expect(view.text).toContain(says);
    const at = view.costQuoteAt ?? -1;
    const quote = view.costQuote ?? "";
    expect(quote, view.text).toMatch(/^(?:less than )?CHF \d+\.\d\d$/);
    // The quote is the run's own spend, where its sentence says it spent it.
    expect(view.text.startsWith(quote, at), view.text).toBe(true);
    expect(view.text.slice(0, at + quote.length), view.text).toMatch(
      /(?:: it spent |: this run spent |, after spending )(?:less than )?CHF \d+\.\d\d$/,
    );
    expect(says).toContain(quote);
  });

  it("names no figure for a paused line that spent nothing, nor for a sentence of an older wording", () => {
    expect(
      line(pauseSentence(capStop, "its budget of CHF 0.01", 0, usd(0.0125), chf), 0).costQuote,
    ).toBe(undefined);
    expect(line("The run paused at a budget.", usd(0.02)).costQuote).toBe(undefined);
  });
});
