import { SESSION_CAP_KEY, SESSION_OVERRIDE_KEY, SETTING_SPECS } from "@forerunner/commands";
import { describe, expect, it } from "vitest";
import { JOINED_INTO_KEY, WAS_LINKED_KEY } from "../src/daemon/join-words.ts";
import {
  BUDGET_SET_KEYS,
  RECORD_KEYS,
  settingsRouteRefusal,
} from "../src/daemon/settings-route.ts";
import { JOINED_FROM_KEY, TOGETHER_KEY, TOOK_OVER_KEY } from "../src/sources/repository-words.ts";

// w8-own-devices, wave 8 (W8-own-9): the settings route's refusals follow the commands' own key
// lists, so a key added to settings.set or budget.set is refused there too.
describe("w8-own-devices, wave 8: the settings route's owned keys", () => {
  it("budget.set's keys are the commands' constants, and every settings.set key is refused", () => {
    expect(Object.keys(BUDGET_SET_KEYS)).toEqual(
      expect.arrayContaining([SESSION_CAP_KEY, SESSION_OVERRIDE_KEY]),
    );
    // ADR 0128: a franc key written here would become a limit at the next start.
    for (const key of ["session_cap_chf_micro", "budget_chf_micro"])
      expect(settingsRouteRefusal(key, SETTING_SPECS)?.command).toBe("budget.set");
    for (const key of Object.keys(SETTING_SPECS))
      expect(settingsRouteRefusal(key, SETTING_SPECS)?.command).toBe("settings.set");
    for (const key of ["mirror", "sandbox", "browser"])
      expect(settingsRouteRefusal(key, SETTING_SPECS)).toBeNull();
  });

  // w8f-own-devices, wave 8 (W8e-left-24): the link history the join never carries
  // (project-join.ts NOT_CARRIED, by the commands' and the runtime's own constants) and the
  // ownership records ownsProject reads are refused, with the planning call's budget.
  it("refuses the link history, the ownership records and the planning call's budget", () => {
    for (const key of [
      TOGETHER_KEY,
      TOOK_OVER_KEY,
      JOINED_FROM_KEY,
      JOINED_INTO_KEY,
      WAS_LINKED_KEY,
      "removed_name",
      "members",
      "intake_budget_usd_micro",
    ]) {
      expect(Object.hasOwn(RECORD_KEYS, key)).toBe(true);
      expect(settingsRouteRefusal(key, SETTING_SPECS)?.command).toBeNull();
    }
    // The other ownership record is settings.set's (a high-risk change with a card).
    expect(settingsRouteRefusal("shared_with", SETTING_SPECS)?.command).toBe("settings.set");
    for (const key of Object.keys(RECORD_KEYS))
      expect(Object.hasOwn(SETTING_SPECS, key)).toBe(false);
  });
});
