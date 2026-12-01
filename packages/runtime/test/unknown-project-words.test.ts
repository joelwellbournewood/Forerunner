import { NO_SUCH_PROJECT_WORDS } from "@forerunner/commands";
import { describe, expect, it } from "vitest";
import { NO_SUCH_PROJECT } from "../src/daemon/api-types.ts";

/**
 * w8g-own-devices, wave 8 (W8f-left-13): the commands refuse an active project this computer does
 * not have in the daemon's NO_SUCH_PROJECT words; they cannot import the daemon's types, so this
 * case keeps the two equal.
 */
describe("w8g-own-devices, wave 8: one sentence for a project this computer does not have (W8f-left-13)", () => {
  it("the commands' words are the daemon's", () => {
    expect(NO_SUCH_PROJECT_WORDS).toBe(NO_SUCH_PROJECT);
  });
});
