import { describe, expect, it } from "vitest";
import { relativeTime } from "../src/lib/time.ts";

/**
 * w8-github-feed (W8-feed-7, walk C-17): an announcement's "until" 30 minutes ahead read "just
 * now", because relativeTime clamped every time to the past. A time ahead reads as ahead.
 */
describe("w8-github-feed, wave 8: relativeTime", () => {
  const now = Date.parse("2026-11-29T10:00:00.000Z");
  const at = (ms: number) => new Date(now + ms).toISOString();

  it("a time ahead reads 'in 30 min', 'in 2 h', 'tomorrow', 'in 3 days'", () => {
    expect(relativeTime(at(30 * 60_000), now)).toBe("in 30 min");
    expect(relativeTime(at(2 * 60 * 60_000), now)).toBe("in 2 h");
    expect(relativeTime(at(24 * 60 * 60_000), now)).toBe("tomorrow");
    expect(relativeTime(at(3 * 24 * 60 * 60_000), now)).toBe("in 3 days");
    expect(relativeTime(at(20_000), now)).toBe("in under a minute");
  });

  it("a time past reads as before: 'just now', '3 min ago', '2 h ago', 'yesterday'", () => {
    expect(relativeTime(at(-10_000), now)).toBe("just now");
    expect(relativeTime(at(-3 * 60_000), now)).toBe("3 min ago");
    expect(relativeTime(at(-2 * 60 * 60_000), now)).toBe("2 h ago");
    expect(relativeTime(at(-24 * 60 * 60_000), now)).toBe("yesterday");
  });
});
