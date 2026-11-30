import {
  MONTHLY_CAP_CHF_KEY,
  PROJECT_BUDGET_CHF_KEY,
  SESSION_CAP_CHF_KEY,
  SESSION_CAP_KEY,
  SESSION_OVERRIDE_KEY,
  SETTING_SPECS,
} from "@forerunner/commands";
import { describe, expect, it } from "vitest";
import { BUDGET_SET_KEYS, settingsRouteRefusal } from "../src/daemon/settings-route.ts";

// w8-own-devices, wave 8 (W8-own-9): the settings route's refusals follow the commands' own key
// lists, so a key added to settings.set or budget.set is refused there too.
describe("w8-own-devices, wave 8: the settings route's owned keys", () => {
  it("budget.set's keys are the commands' constants, and every settings.set key is refused", () => {
    expect(Object.keys(BUDGET_SET_KEYS).sort()).toEqual(
      [
        SESSION_CAP_KEY,
        SESSION_CAP_CHF_KEY,
        SESSION_OVERRIDE_KEY,
        PROJECT_BUDGET_CHF_KEY,
        MONTHLY_CAP_CHF_KEY,
      ].sort(),
    );
    for (const key of Object.keys(SETTING_SPECS))
      expect(settingsRouteRefusal(key, SETTING_SPECS)?.command).toBe("settings.set");
    for (const key of ["mirror", "sandbox", "browser"])
      expect(settingsRouteRefusal(key, SETTING_SPECS)).toBeNull();
  });
});
