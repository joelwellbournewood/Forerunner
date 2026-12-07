import { ForerunnerError } from "@forerunner/platform";
import { describe, expect, it } from "vitest";
import {
  sourceLabel,
  sourceProblemOf,
  sourceProblemOfError,
  sourceStatusLine,
} from "../src/skills/find-words.ts";
import { repoSkillsUnreadableLine } from "../src/skills/view.ts";

/**
 * live-early (W8j-stf-sourcewords): why a source or a project's repository cannot be read, in the
 * words the skills panel and Find skills show. GitHub's own refusals say what happened: its rate
 * limit (with when it lifts), a 5xx, another refusal; never "git could not read it" when git was
 * never asked, and GitHub's secondary limit (a 403) never reads as a missing sign-in. The
 * real-daemon case through the UI client is real-daemon-skills.test.ts "W8j-stf-sourcewords".
 */
describe("live-early: the words for a source GitHub refused to read (W8j-stf-sourcewords)", () => {
  const limit = (details: Record<string, unknown>) =>
    new ForerunnerError("provider_rate_limit", "GitHub API rate limit exceeded", {
      retryable: true,
      details,
    });
  // live-early fixup: the GitHub host throws the secondary limit as a rate limit with GitHub's
  // words and `resetAt` from its Retry-After (it was a `tool_not_allowed` with `retryAt`).
  const secondary = (details: Record<string, unknown>) =>
    new ForerunnerError(
      "provider_rate_limit",
      "GET /repos/o/x -> 403: You have exceeded a secondary rate limit. Please wait a few minutes before you try again.",
      { retryable: true, details: { status: 403, path: "/repos/o/x", ...details } },
    );

  it("GitHub's rate limit says when it lifts, in the person's zone", () => {
    const e = limit({ resetAt: "2026-12-05T13:02:00.000Z" });
    expect(sourceProblemOfError(e, "Europe/Zurich")).toBe(
      "GitHub's limit on reads is reached until 5 December 14:02",
    );
    expect(sourceProblemOfError(e)).toBe(
      "GitHub's limit on reads is reached until 5 December 13:02",
    );
    expect(repoSkillsUnreadableLine(sourceProblemOfError(e, "Europe/Zurich"))).toBe(
      "This project's skills cannot be read now: GitHub's limit on reads is reached until 5 December 14:02.",
    );
  });

  it("a rate limit with no usable time says so without one (the host's reset 0 is no time)", () => {
    expect(sourceProblemOfError(limit({}))).toBe("GitHub's limit on reads is reached for now");
    expect(sourceProblemOfError(limit({ resetAt: "1970-01-01T00:00:00.000Z" }))).toBe(
      "GitHub's limit on reads is reached for now",
    );
    expect(sourceProblemOf("GitHub GraphQL rate limit exceeded")).toBe(
      "GitHub's limit on reads is reached for now",
    );
  });

  it("GitHub's secondary limit (a 403) is a limit with its Retry-After, or a few minutes; never a sign-in", () => {
    expect(sourceProblemOfError(secondary({ resetAt: "2026-12-05T13:04:00.000Z" }), "UTC")).toBe(
      "GitHub's limit on reads is reached until 5 December 13:04",
    );
    expect(sourceProblemOfError(secondary({}))).toBe(
      "GitHub's limit on reads is reached for a few minutes",
    );
  });

  it("a 5xx GitHub answered, or its retries ran out, is GitHub not answering; another API refusal is a refusal", () => {
    expect(sourceProblemOf("GET /repos/o/x -> 502: Bad Gateway")).toBe(
      "GitHub could not answer the read",
    );
    expect(sourceProblemOf("GET /repos/o/x -> 504: Gateway Timeout")).toBe(
      "GitHub could not answer the read",
    );
    expect(sourceProblemOf("GitHub request failed after retries: GET /repos/o/x")).toBe(
      "GitHub could not answer the read",
    );
    expect(sourceProblemOf("GET /repos/o/x -> 422: Validation Failed")).toBe(
      "GitHub refused the read",
    );
  });

  it("git's own answers keep their words; its HTTP 5xx and 429 say what the host did", () => {
    const at = (m: string) => sourceProblemOf(m);
    expect(
      at(
        "fatal: unable to access 'https://github.com/o/x.git/': The requested URL returned error: 502",
      ),
    ).toBe("it could not answer the read");
    expect(
      at(
        "fatal: unable to access 'https://github.com/o/x.git/': The requested URL returned error: 429",
      ),
    ).toBe("it allows no more reads for now");
    expect(
      at("fatal: could not read Username for 'https://github.com': terminal prompts disabled"),
    ).toBe("it needs a sign-in this computer does not have");
    expect(at("GET /repos/o/x -> 401: Bad credentials")).toBe(
      "it needs a sign-in this computer does not have",
    );
    expect(at("fatal: repository 'https://github.com/o/x.git/' not found")).toBe(
      "it was not found at that address",
    );
    expect(at("GitHub API unreachable at https://api.github.com: getaddrinfo ENOTFOUND")).toBe(
      "it could not be reached",
    );
    expect(at("git fetch exited with code 128")).toBe("git could not read it");
  });

  it("Find skills' line for a source names the source and the reason", () => {
    expect(
      sourceStatusLine(
        sourceLabel({ kind: "git", url: "anthropics/skills" }, null),
        "2026-12-05T12:00:00.000Z",
        "GitHub's limit on reads is reached for a few minutes",
        "Europe/Zurich",
      ),
    ).toBe(
      "anthropics/skills cannot be read now: GitHub's limit on reads is reached for a few minutes; the list is from 5 December 13:00.",
    );
    expect(
      sourceStatusLine(
        sourceLabel({ kind: "git", url: "anthropics/skills" }, null),
        null,
        "GitHub could not answer the read",
      ),
    ).toBe("anthropics/skills cannot be read now: GitHub could not answer the read.");
  });
});
