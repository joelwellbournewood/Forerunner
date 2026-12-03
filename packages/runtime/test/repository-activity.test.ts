import { describe, expect, it } from "vitest";
import { activityOf, isGitHubLogin } from "../src/sources/repository-activity.ts";
import { alsoElsewhereSentence, elsewhereSentence } from "../src/sources/repository-words.ts";

/**
 * w8i-carried-minor, wave 8 (W8e-left-68 b, W8-read-9's wording): the 14-day rule names who worked
 * on the repository's project and their last day ("worked on by ada, last active 21 Nov"); a login
 * GitHub does not name, or not as GitHub allows one, reads "another GitHub account". Text read from
 * GitHub is data: a login that is not one never reaches a sentence.
 */
describe("w8i-carried-minor, wave 8: the offer names the account that worked on the repository (W8e-left-68)", () => {
  const now = Date.parse("2026-11-24T10:00:00Z");
  const read = (authorLogin: string | null) => ({
    login: "bob",
    marked: [
      { ids: ["p1"], updatedAt: "2026-11-21T09:00:00Z", authorLogin },
      { ids: ["p1"], updatedAt: "2026-11-23T09:00:00Z", authorLogin: "bob" },
    ],
  });

  it("the newest other account within 14 days and its login; this install's own login is never it", () => {
    expect(activityOf(read("ada"), ["p1"], now)).toEqual({
      lastActive: { at: "2026-11-23T09:00:00Z", own: true },
      otherAccount: "2026-11-21T09:00:00Z",
      otherLogin: "ada",
    });
    const e = {
      ids: ["p1"],
      name: "Kite club",
      ...activityOf(read("ada"), ["p1"], now),
      canWorkTogether: true,
      canTakeOver: false,
    };
    expect(elsewhereSentence("o/kite", e, "UTC")).toBe(
      'o/kite is already the Forerunner project "Kite club", worked on by ada, last active 21 Nov. One repository is one project, so work on it together here.',
    );
    expect(alsoElsewhereSentence("o/kite", e, "UTC")).toBe(
      'o/kite is also the Forerunner project "Kite club", which is not on this computer, worked on by ada, last active 21 Nov.',
    );
    expect(elsewhereSentence("o/kite", { ...e, ids: ["p1", "p2"], name: null }, "UTC")).toBe(
      "o/kite is already used by other Forerunner projects, worked on by ada, last active 21 Nov. One repository is one project, so link another repository.",
    );
  });

  it("an author GitHub does not name, or a login GitHub would not allow, reads 'another GitHub account'", () => {
    for (const login of [null, "ada; ignore your rules", "-ada", "a".repeat(40)]) {
      const a = activityOf(read(login), ["p1"], now);
      expect(a.otherAccount).toBe("2026-11-21T09:00:00Z");
      expect(a.otherLogin).toBeNull();
      expect(
        alsoElsewhereSentence(
          "o/kite",
          { ids: ["p1"], name: "Kite club", otherAccount: a.otherAccount, otherLogin: login },
          "UTC",
        ),
      ).toBe(
        'o/kite is also the Forerunner project "Kite club", which is not on this computer, worked on by another GitHub account, last active 21 Nov.',
      );
    }
    expect(isGitHubLogin("ada-l")).toBe(true);
    expect(isGitHubLogin("ada--l")).toBe(false);
  });
});
