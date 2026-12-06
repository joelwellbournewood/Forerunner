import { describe, expect, it } from "vitest";
import { sessionCapFromSettings } from "../src/loop/commands.ts";

/**
 * w8i-fake-drift, wave 8 (W8i-chf-anchor's sibling, ADR 0008 point 2 as amended 2026-12-03): a
 * session budget the person set is the CHF figure, its USD built at the day's rate, for the
 * project's budget and for a budget set "until" a time. Before, a session read the USD amount
 * stored when it was set (USD 10 for CHF 8 at 0.80), so at 1.25 it could spend CHF 12.50. The
 * person's boundary is real-daemon-budgets.test.ts 'a project's session budget set at CHF 8.00 at
 * 0.80, started at 1.25'. w8j-plain-words (W8j-fxst-floorfirst): it also returns the CHF set
 * (`chfMicro`), null for the default and for an old store, so the start check builds its CHF
 * figures from it rather than back from the floored USD.
 */
describe("sessionCapFromSettings: the CHF figure set, at the day's rate (W8i-chf-anchor)", () => {
  const now = Date.parse("2026-12-03T09:00:00Z");
  const setting = { session_cap_usd_micro: 10_000_000, session_cap_chf_micro: 8_000_000 };
  const override = {
    session_budget_override: {
      cap_usd_micro: 25_000_000,
      cap_chf_micro: 20_000_000,
      expires_at: "2026-12-03T18:00:00Z",
    },
  };

  it("the project's session budget, CHF 8.00 set at 0.80: USD 6.40 at 1.25, USD 11.428571 at 0.70", () => {
    expect(sessionCapFromSettings(setting, now, 4_000_000, 1.25)).toEqual({
      usdMicro: 6_400_000,
      chfMicro: 8_000_000,
      origin: "setting",
      expiresAt: null,
    });
    expect(sessionCapFromSettings(setting, now, 4_000_000, 0.7).usdMicro).toBe(11_428_571);
  });

  it("a budget set until 18:00, CHF 20.00 at 0.80: USD 16 at 1.25; once it lapses, the project's", () => {
    expect(sessionCapFromSettings({ ...setting, ...override }, now, 4_000_000, 1.25)).toEqual({
      usdMicro: 16_000_000,
      chfMicro: 20_000_000,
      origin: "override",
      expiresAt: "2026-12-03T18:00:00Z",
    });
    const later = Date.parse("2026-12-03T18:30:00Z");
    expect(sessionCapFromSettings({ ...setting, ...override }, later, 4_000_000, 1.25)).toEqual({
      usdMicro: 6_400_000,
      chfMicro: 8_000_000,
      origin: "setting",
      expiresAt: null,
    });
  });

  it("a budget with no CHF figure (an old store), or a caller with no rate: the USD amount stored", () => {
    expect(
      sessionCapFromSettings({ session_cap_usd_micro: 10_000_000 }, now, 4_000_000, 1.25),
    ).toEqual({ usdMicro: 10_000_000, chfMicro: null, origin: "setting", expiresAt: null });
    expect(sessionCapFromSettings(setting, now, 4_000_000).usdMicro).toBe(10_000_000);
    expect(sessionCapFromSettings({}, now, 4_000_000, 1.25)).toEqual({
      usdMicro: 4_000_000,
      chfMicro: null,
      origin: "default",
      expiresAt: null,
    });
  });
});
