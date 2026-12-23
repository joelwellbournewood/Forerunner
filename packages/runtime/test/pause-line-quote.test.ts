import type { EventRow } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import { eventView } from "../src/daemon/views.ts";
import { pauseSentence } from "../src/session/budget-pause.ts";

/**
 * fixup3 live-early (R3; review2 live-early): a run paused or stopped at a limit says what it
 * spent inside its own sentence, among other figures (its budget, the room kept for its review,
 * the task's spend in all). The line the daemon serves names that "spent" figure and where it
 * starts (`costQuote`, `costQuoteAt`), so the session page says the line's part of the session's
 * spend there and nowhere else. Before, only a line that ends with its own figure had one: the
 * paused line said "it spent $0.03" beside its $0.02. Each form `pauseSentence` writes is
 * read here as the person's line says it (the run's sentence after the task's name); a real run
 * and the page: apps/ui/test/real-daemon-session-log-money.test.ts.
 */
describe("fixup3 live-early: a paused or stopped run's line names its own spend for the page (R3)", () => {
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
    return eventView(row);
  }

  it.each([
    {
      form: "paused, its review's room reading the same figure",
      summary: pauseSentence(
        wrapUp,
        "its budget of $0.06",
        usd(0.03),
        usd(0.03),
        usd(0.03),
        usd(0.03),
      ),
      spent: usd(0.03),
      says: ": it spent $0.03 and listed 2 things",
    },
    {
      form: "paused, this run's spend and the task's in all",
      summary: pauseSentence(wrapUp, "its budget of $0.30", usd(0.12), usd(0.3), usd(0.24)),
      spent: usd(0.12),
      says: ": this run spent $0.12, $0.24 in all,",
    },
    {
      form: "stopped before its next step",
      summary: pauseSentence(capStop, "its budget of $0.05", usd(0.03), usd(0.05)),
      spent: usd(0.03),
      says: ": it spent $0.03, and its next step would have gone over.",
    },
    {
      form: "stopped at its budget",
      summary: pauseSentence(capStop, "its budget of $0.03", usd(0.03), usd(0.03)),
      spent: usd(0.03),
      says: ", after spending $0.03.",
    },
    {
      form: "paused, under a cent",
      summary: pauseSentence(wrapUp, "its budget of $0.01", 4_000, usd(0.01)),
      spent: 4_000,
      says: ": it spent less than $0.01 and listed",
    },
  ])("$form", ({ summary, spent, says }) => {
    const view = line(summary, spent);
    expect(view.text).toContain(says);
    const at = view.costQuoteAt ?? -1;
    const quote = view.costQuote ?? "";
    expect(quote, view.text).toMatch(/^(?:less than )?\$\d+\.\d\d$/);
    // The quote is the run's own spend, where its sentence says it spent it.
    expect(view.text.startsWith(quote, at), view.text).toBe(true);
    expect(view.text.slice(0, at + quote.length), view.text).toMatch(
      /(?:: it spent |: this run spent |, after spending )(?:less than )?\$\d+\.\d\d$/,
    );
    expect(says).toContain(quote);
  });

  it("names no figure for a paused line that spent nothing, nor for a sentence of an older wording", () => {
    expect(line(pauseSentence(capStop, "its budget of $0.01", 0, usd(0.01)), 0).costQuote).toBe(
      undefined,
    );
    expect(line("The run paused at a budget.", usd(0.02)).costQuote).toBe(undefined);
  });
});
