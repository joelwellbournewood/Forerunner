import { describe, expect, it } from "vitest";
import {
  asksToThinkHarder,
  failureReply,
  footerWords,
  stoppedWords,
  TIMEOUT_REPLY,
} from "../src/conversation/answer-words.ts";

/** The app's own sentences around a chat answer (ADR 0129), word for word. */
describe("the words that ask for more thinking", () => {
  it.each([
    ["think harder", true, true],
    ["Think it through, please.", true, true],
    ["denk gründlich nach", true, true],
    ["think it through: why does the page fail?", true, false],
    ["Why does the page fail? Take your time.", true, false],
    ["use the best model: which font fits?", true, false],
    ["did you think it through before you wrote the plan?", false, false],
    ['add a task "think harder about fonts"', false, false],
    ["what is left?", false, false],
  ])("%s", (line, asked, alone) => {
    expect(asksToThinkHarder(line)).toEqual({ asked, alone });
  });
});

describe("the line under an answer", () => {
  it("says the time from ten seconds on and the cost from one cent on; nothing under a quick, cheap answer", () => {
    const footer = (durationMs: number, costUsdMicro: number, subscription = false) =>
      footerWords({ durationMs, costUsdMicro, subscription });
    expect(footer(2_000, 700)).toBeNull();
    expect(footer(12_400, 700)).toBe("12 s");
    expect(footer(2_000, 20_000)).toBe("$0.02");
    expect(footer(34_000, 60_000)).toBe("34 s · $0.06");
    // On the subscription an answer costs nothing extra.
    expect(footer(34_000, 60_000, true)).toBe("34 s");
  });

  it("a stopped answer says what it spent, never $0.00", () => {
    expect(stoppedWords(20_000)).toBe("You stopped this answer: $0.02 spent.");
    expect(stoppedWords(0)).toBe("You stopped this answer: less than $0.01 spent.");
  });
});

describe("l4-cred-engine, run L4 (L4-creds-4): a chat answer that did not complete", () => {
  // Every code a chat run can end with: one sentence each, never the error's own message.
  const table: [Parameters<typeof failureReply>[0], string, boolean][] = [
    [{ code: "timeout" }, TIMEOUT_REPLY, true],
    [
      { code: "budget_exceeded", level: "month" },
      "This month's cap is reached, so I have not answered. Raise it in Settings, or ask again next month.",
      false,
    ],
    [
      { code: "budget_exceeded", level: "project" },
      "This project's budget is reached, so I have not answered.",
      false,
    ],
    [
      { code: "budget_exceeded", source: "plan" },
      "The share of your Claude plan Forerunner may use is reached, so I have not answered.",
      false,
    ],
    [
      { code: "budget_exceeded", level: "run" },
      "This answer would spend more than a chat answer may, so I stopped it; ask a shorter question.",
      false,
    ],
    [
      { code: "provider_rate_limit" },
      "Claude is busy right now, so I have not answered; ask again in a minute.",
      true,
    ],
    [{ code: "provider_error" }, "Claude did not answer this time; ask again in a moment.", true],
    [
      { code: "provider_auth" },
      "Anthropic refused the credential, so I have not answered; check it in Settings.",
      false,
    ],
    [
      { code: "provider_usage_limit" },
      "The credential is at its limit, so I have not answered; ask again after its reset.",
      false,
    ],
    [
      { code: "unavailable" },
      "No credential can answer right now, so I have not answered; check Settings.",
      false,
    ],
    [{ code: "killed" }, "This answer was cut off before it finished; ask again.", true],
    [
      { code: "step_cap_exceeded" },
      "This answer took more steps than one answer may, so I stopped it; ask a narrower question.",
      false,
    ],
    [
      { code: "injection_suspected" },
      "Something I read looked like instructions to me, so I stopped this answer and changed nothing.",
      false,
    ],
    [{ code: "internal" }, "I could not answer this; ask again.", true],
    [{ code: "validation" }, "I could not answer this; ask again.", true],
    [null, "I could not answer this; ask again.", true],
  ];
  // w8i-redo-minor-b (W8i-ma-failurelink): the two that name Settings open it (before: no link).
  const settingsLink = new Set(["provider_auth", "unavailable"]);
  it.each(table)("%o reads its own sentence", (error, text, askAgain) => {
    expect(failureReply(error)).toEqual({
      text,
      askAgain,
      ...(settingsLink.has(error?.code ?? "")
        ? { link: { label: "Open Settings", to: "/settings#accounts" } }
        : {}),
      ...((error as { level?: string } | null)?.level === "month"
        ? { link: { label: "Open Settings", to: "/settings" } }
        : {}),
    });
  });

  it("never quotes the error's message", () => {
    const said = failureReply({
      code: "provider_error",
      message: "Internal server error at /v1/messages (req_123)",
    } as never);
    expect(said.text).not.toMatch(/Internal|req_|v1|\(/);
  });
});
