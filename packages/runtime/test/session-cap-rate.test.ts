import { describe, expect, it } from "vitest";
import { sessionCapFromSettings } from "../src/loop/commands.ts";

/**
 * w8i-fake-drift, wave 8 (ADR 0128): the session budget a project's settings hold. A budget set
 * "until" a time counts while its window is open, else the project's own, else the default, and
 * the answer says which it was.
 */
describe("sessionCapFromSettings: the budget the person set", () => {
  const now = Date.parse("2026-12-03T09:00:00Z");
  const setting = { session_cap_usd_micro: 8_000_000 };
  const override = {
    session_budget_override: { cap_usd_micro: 20_000_000, expires_at: "2026-12-03T18:00:00Z" },
  };

  it("the project's session budget, $8.00", () => {
    expect(sessionCapFromSettings(setting, now, 5_000_000)).toEqual({
      usdMicro: 8_000_000,
      origin: "setting",
      expiresAt: null,
    });
  });

  it("a budget of $20.00 set until 18:00; once it lapses, the project's", () => {
    expect(sessionCapFromSettings({ ...setting, ...override }, now, 5_000_000)).toEqual({
      usdMicro: 20_000_000,
      origin: "override",
      expiresAt: "2026-12-03T18:00:00Z",
    });
    const later = Date.parse("2026-12-03T18:30:00Z");
    expect(sessionCapFromSettings({ ...setting, ...override }, later, 5_000_000)).toEqual({
      usdMicro: 8_000_000,
      origin: "setting",
      expiresAt: null,
    });
  });

  it("no budget set: the default", () => {
    expect(sessionCapFromSettings({}, now, 5_000_000)).toEqual({
      usdMicro: 5_000_000,
      origin: "default",
      expiresAt: null,
    });
  });
});
