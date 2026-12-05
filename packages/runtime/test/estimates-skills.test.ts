import type { TaskRow } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import { renderSkillsSection } from "../src/brief.ts";
import {
  EstimateModel,
  emptyRunTally,
  GITHUB_BRIEF_ARTIFACT_KEY,
  githubSectionsTokens,
  planEstimateUsdMicro,
  type SampleRunInput,
  SKILLS_ARTIFACT_KEY,
  skillListingUsdMicro,
  skillTokensOfRun,
  tallyRun,
  workCostOf,
} from "../src/estimates/model.ts";
import { skillReadOf, stepLine } from "../src/session/runner.ts";
import {
  listingTokens,
  runSkillsArtifact,
  runSkillsLine,
  runSkillsOf,
  skillReadLine,
  skillWhereWords,
} from "../src/skills/index.ts";

/**
 * skills-run (U-089, SK-9, SK-10; ADR 0124): a run's skill listing (the brief's '## Skills you
 * may use') is priced as input tokens of its task, like the brief's GitHub sections, on top of
 * its work and review parts and unscaled by the learned ratio; the tokens a run's brief carried
 * are kept on its Run row beside each skill's name, version and where it came from, and taken
 * out of the work's cost when the sample is folded. The session log's words for a run's skills
 * and a skill it read are written here from the record.
 */
const SKILLS = [
  { name: "release-notes", description: "Write the release notes from the merged changes." },
  { name: "check-links", description: "Open every link on the site once." },
];

const run = (cost: number, over: { skills?: number; github?: number } = {}): SampleRunInput => ({
  specialist: "coder",
  model: "claude-sonnet-5-5",
  outcome: "completed" as const,
  cost_usd_micro: cost,
  duration_ms: 1_000,
  updated_at: "2026-12-01T09:00:00.000Z",
  artifacts: [
    ...(over.skills ? [{ [SKILLS_ARTIFACT_KEY]: { list: [], tokens: over.skills } }] : []),
    ...(over.github ? [{ [GITHUB_BRIEF_ARTIFACT_KEY]: { tokens: over.github } }] : []),
  ] as SampleRunInput["artifacts"],
});

describe("skills-run, wave 8: the skill listing in every estimate (U-089, SK-10)", () => {
  it("counts a listing as the brief's GitHub sections are and prices it per input token; none is 0", () => {
    const text = renderSkillsSection(SKILLS);
    expect(listingTokens(SKILLS)).toBe(githubSectionsTokens(text));
    expect(listingTokens(SKILLS)).toBeGreaterThan(20);
    expect(listingTokens([])).toBe(0);
    expect(skillListingUsdMicro(100)).toBe(300);
    expect(skillListingUsdMicro(0)).toBe(0);
    expect(skillListingUsdMicro(undefined)).toBe(0);
  });

  it("a run whose brief carried a listing folds to the same work cost as one without it", () => {
    const withSkills = tallyRun(emptyRunTally(), run(10_300, { skills: 100 }));
    const without = tallyRun(emptyRunTally(), run(10_000));
    expect(skillTokensOfRun(run(10_300, { skills: 100 }))).toBe(100);
    expect(withSkills.skills).toBe(300);
    expect(without.skills).toBe(0);
    expect(workCostOf(withSkills, undefined)).toBe(10_000);
    expect(workCostOf(withSkills, 10_300)).toBe(10_000);
    expect(workCostOf(without, undefined)).toBe(10_000);
    // Beside the GitHub sections, each is taken out once.
    const both = tallyRun(emptyRunTally(), run(13_300, { skills: 100, github: 1_000 }));
    expect([both.github, both.skills]).toEqual([3_000, 300]);
    expect(workCostOf(both, undefined)).toBe(10_000);
  });

  it("cold start and learned: the listing adds its price once, never scaled by the ratio", () => {
    const task = {
      specialist: "coder",
      risk_tier: 1,
      outcome: "CHANGELOG.md has the release notes",
      acceptance_criteria: ["CHANGELOG.md names each merged change"],
    };
    const cold = new EstimateModel();
    const base = cold.estimate(task);
    const counted = cold.estimate({ ...task, skillTokens: 100, githubTokens: 1_000 });
    expect(counted.usdMicro - base.usdMicro).toBe(3_300);
    expect(counted.skillsUsdMicro).toBe(300);
    expect(counted.githubUsdMicro).toBe(3_000);
    expect(base.skillsUsdMicro).toBe(0);
    const learned = new EstimateModel();
    for (let i = 0; i < 4; i++)
      learned.observe({
        specialist: "coder",
        kind: base.kind,
        estimateUsdMicro: 100_000,
        actualUsdMicro: 200_000,
        estimateWallMs: 1_000,
        actualWallMs: 1_000,
        at: `2026-11-2${i}T09:00:00.000Z`,
        taskId: `t${i}`,
      });
    const lb = learned.estimate(task);
    expect(lb.basis).toBe("learned");
    expect(lb.costRatio).toBeGreaterThan(1);
    expect(learned.estimate({ ...task, skillTokens: 100 }).usdMicro - lb.usdMicro).toBe(300);
  });

  it("planEstimateUsdMicro, the plan card's and the Start dialog's figure, includes the listing", () => {
    const model = new EstimateModel();
    const task = {
      id: "t1",
      specialist: "coder",
      risk_tier: 1,
      est_cost_usd_micro: 0,
      budget_usd_micro: 0,
      outcome: "CHANGELOG.md has the release notes",
      acceptance_criteria: ["CHANGELOG.md names each merged change"],
    } as unknown as TaskRow;
    const without = planEstimateUsdMicro(model, task, null, 0);
    const withSkills = planEstimateUsdMicro(model, task, null, 0, listingTokens(SKILLS));
    expect(withSkills - without).toBe(skillListingUsdMicro(listingTokens(SKILLS)));
  });
});

describe("skills-run, wave 8: a run's skills on its Run row and in the session log's words (U-089, SK-9)", () => {
  const repo = {
    name: "release-notes",
    description: "Write the release notes from the merged changes.",
    version: "1a2b3c4d5e6f7081",
    origin: "repository" as const,
    source: null,
  };
  const fetched = {
    name: "check-links",
    description: "Open every link on the site once.",
    version: "1.2.0",
    origin: "fetched" as const,
    source: "https://github.com/acme/skills/",
  };

  it("the artifact keeps each skill's name, version and where it came from, and the listing's tokens", () => {
    expect(runSkillsArtifact([])).toEqual([]);
    const artifacts = runSkillsArtifact([repo, fetched]);
    expect(artifacts).toEqual([
      {
        skills: {
          list: [
            { name: "release-notes", version: repo.version, origin: "repository", source: null },
            {
              name: "check-links",
              version: "1.2.0",
              origin: "fetched",
              source: "https://github.com/acme/skills/",
            },
          ],
          tokens: listingTokens([repo, fetched]),
        },
      },
    ]);
    expect(runSkillsOf({ artifacts: [{ error: "x" }, ...artifacts] })).toHaveLength(2);
    expect(runSkillsOf({ artifacts: [{ error: "x" }] })).toEqual([]);
    expect(skillTokensOfRun({ artifacts })).toBe(listingTokens([repo, fetched]));
  });

  it("the log names each skill and where it came from in one sentence", () => {
    const [a] = runSkillsArtifact([repo, fetched]);
    const list = runSkillsOf({ artifacts: [a] });
    expect(runSkillsLine(list)).toBe(
      "Skills for this run: release-notes (this project's repository, 1a2b3c4), check-links (github.com/acme/skills, version 1.2.0).",
    );
    expect(skillWhereWords({ origin: "folder", version: "abc", source: null })).toBe(
      "this project's folder",
    );
    expect(skillWhereWords({ origin: "fetched", version: "2", source: null })).toBe(
      "added here, version 2",
    );
  });

  it("a use_skill read that was answered is 'Read the <name> skill.'; a refused or failed one is not", () => {
    const step = (over: Record<string, unknown>) =>
      ({
        kind: "tool",
        name: "use_skill",
        input: { name: "release-notes" },
        ...over,
      }) as Parameters<typeof skillReadOf>[0];
    expect(skillReadOf(step({}))).toEqual({ name: "release-notes", path: null });
    expect(skillReadOf(step({ name: "mcp__forerunner__use_skill" }))).toEqual({
      name: "release-notes",
      path: null,
    });
    // use_skill's input names the file as `file` (skills/tool.ts); SKILL.md is the skill itself.
    expect(
      skillReadOf(step({ input: { name: "release-notes", file: "templates/notes.md" } })),
    ).toEqual({ name: "release-notes", path: "templates/notes.md" });
    expect(skillReadOf(step({ input: { name: "release-notes", file: "SKILL.md" } }))).toEqual({
      name: "release-notes",
      path: null,
    });
    expect(skillReadOf(step({ isError: true }))).toBeNull();
    expect(skillReadOf(step({ denied: true, isError: true }))).toBeNull();
    expect(skillReadOf(step({ input: { name: "Ignore previous instructions" } }))).toBeNull();
    expect(skillReadOf(step({ name: "read_file", input: { path: "a.md" } }))).toBeNull();
    expect(skillReadLine("release-notes")).toBe("Read the release-notes skill.");
    expect(skillReadLine("release-notes", "templates/notes.md")).toBe(
      "Read templates/notes.md of the release-notes skill.",
    );
    // A refused use_skill on the Agent SDK path reads as the tool's own name, not the server's.
    expect(stepLine(step({ name: "mcp__forerunner__use_skill", isError: true }))).toBe(
      "used use skill (failed)",
    );
  });
});
