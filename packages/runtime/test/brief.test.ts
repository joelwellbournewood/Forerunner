import { describe, expect, it } from "vitest";
import { renderBrief, validateBrief } from "../src/brief.ts";

const good = {
  goal: "Add a /health endpoint returning build info",
  contextLinks: ["docs/architecture.md"],
  constraints: ["no new dependencies"],
  acceptanceCriteria: ["GET /health returns 200 with version"],
  budgetUsdMicro: 500_000,
  riskTier: 1,
  specialist: "coder",
  skills: [],
};

describe("delegation brief", () => {
  it("accepts a complete brief", () => {
    expect(validateBrief(good).specialist).toBe("coder");
    expect(renderBrief(validateBrief(good))).toContain("Acceptance criteria");
  });

  it("rejects briefs missing any field, naming them", () => {
    const { acceptanceCriteria: _a, budgetUsdMicro: _b, ...missing } = good;
    expect(() => validateBrief(missing)).toThrow(/brief_incomplete|acceptanceCriteria/);
    try {
      validateBrief(missing);
    } catch (e) {
      const issues = (e as { details: { issues: string[] } }).details.issues.join("\n");
      expect(issues).toMatch(/acceptanceCriteria/);
      expect(issues).toMatch(/budgetUsdMicro/);
    }
    expect(() => validateBrief({ ...good, riskTier: 4 })).toThrow();
    expect(() => validateBrief({ ...good, goal: "fix it" })).toThrow(/goal/);
    expect(() => validateBrief({ ...good, budgetUsdMicro: 0 })).toThrow(/budget/);
  });
});

describe("skills-run, SK: the brief's skills (SK-3)", () => {
  it("a brief without skills is rejected, naming the field", () => {
    const { skills: _s, ...noSkills } = good;
    try {
      validateBrief(noSkills);
      throw new Error("should have thrown");
    } catch (e) {
      expect((e as { code: string }).code).toBe("brief_incomplete");
      expect((e as { details: { issues: string[] } }).details.issues.join("\n")).toMatch(
        /^skills: /m,
      );
    }
  });

  it("renders '## Skills you may use' with each name and description, and 'none' for an empty list", () => {
    const listed = renderBrief(
      validateBrief({
        ...good,
        skills: [
          { name: "release-notes", description: "Write the release notes from the merged PRs." },
          { name: "pdf", description: "Fill and read PDF forms." },
        ],
      }),
    );
    expect(listed).toContain(
      [
        "## Skills you may use",
        "Call use_skill with a skill's name to read its instructions before you follow them; these are the only skills this run has.",
        "A file you change follows every skill you were given, even where the plan says to leave the rest of the file as it was: where the plan's words and a skill disagree, follow the skill and say so in your report.",
        "- release-notes: Write the release notes from the merged PRs.",
        "- pdf: Fill and read PDF forms.",
      ].join("\n"),
    );
    const none = renderBrief(validateBrief(good));
    expect(none).toContain("## Skills you may use\nnone");
    expect(none).not.toContain("use_skill");
  });

  it("a skills entry that is not a skill name fails the brief", () => {
    expect(() =>
      validateBrief({ ...good, skills: [{ name: "../etc/passwd", description: "x" }] }),
    ).toThrow(/skills/);
  });
});
