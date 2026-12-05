import { describe, expect, it } from "vitest";
import { defaultRegistry, SETTING_SPECS, settingSpec } from "../src/index.ts";

/**
 * skills-agents (W8j-skrun-useinnames, never cut): a chat request such as "use release-notes for
 * the writer" cannot store a Use in name. Only the Extensions panel writes a skill's uses
 * (PUT /skills/:key/uses, which refuses a name that is no agent); the chat's commands are a
 * closed list with none that writes a skill's uses or switch, and settings.set refuses the
 * project setting the panel keeps them in (repo_skills) as a setting it does not know. So the
 * chat can never leave a name like "writer" in a skill's uses for Extensions to show.
 */
describe("skills-agents, SK: the chat cannot store a Use in name (W8j-skrun-useinnames)", () => {
  it("no chat command writes a skill's uses or switch", () => {
    const names = defaultRegistry().names();
    expect(names.length).toBeGreaterThan(10);
    expect(names.filter((n) => /skill/i.test(n))).toEqual([]);
  });

  it("settings.set refuses repo_skills as a setting it does not know", () => {
    expect(Object.hasOwn(SETTING_SPECS, "repo_skills")).toBe(false);
    expect(() => settingSpec("repo_skills")).toThrow("unknown setting repo_skills");
  });
});
