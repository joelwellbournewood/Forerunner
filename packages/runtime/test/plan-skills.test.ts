import { describe, expect, it } from "vitest";
import { PlanTask, shapeProjectPlan } from "../src/session/project-plan.ts";
import {
  namedSkillsNow,
  notOnForTaskLine,
  notOnNowLine,
  PLAN_SKILLS_RULE,
  plannedSkills,
  planSkillsSection,
  resolveRunSkillsFor,
  type SkillEntry,
  shownFor,
  skillsOnFor,
  skillsSeenFor,
  skillsShownCard,
  skillsShownOf,
  taskSkillsNow,
} from "../src/skills/index.ts";

function entry(over: Partial<SkillEntry> & { name: string }): SkillEntry {
  return {
    key: `repo:p1:${over.name}`,
    description: `${over.name} skill`,
    version: "abc1234",
    origin: "repository",
    projectId: "p1",
    enabled: true,
    uses: [{ project: "p1", agents: "all" }],
    folder: "/x",
    files: ["SKILL.md"],
    problem: null,
    note: null,
    source: null,
    ...over,
  };
}

/**
 * skills-agents (SK-26, SK-27, SK-32; ADR 0124's amendment of 2026-12-06): the project manager
 * names which of a specialist's skills each task gets. The planning message's section and the
 * sentences are model-facing and person-facing text: asserted exactly.
 */
describe("skills-agents, SK-26: the plan names each task's skills", () => {
  it("the planning message's section lists each specialist's skills, sorted; none when no specialist has one", () => {
    expect(
      planSkillsSection([
        { specialist: "writer-marketing", skills: ["release-notes", "brand-voice"] },
        { specialist: "tester", skills: [] },
        { specialist: "coder", skills: ["pdf", "pdf"] },
      ]),
    ).toBe(
      [
        "## Skills per specialist",
        'These specialists have skills switched on in this project. For each task, name the ones it needs in "skills", from its specialist\'s line only. Leave "skills" out to give the task every skill on its specialist\'s line, or write "skills": [] for none.',
        "- coder: pdf",
        "- writer-marketing: brand-voice, release-notes",
      ].join("\n"),
    );
    expect(PLAN_SKILLS_RULE).toBe(
      'These specialists have skills switched on in this project. For each task, name the ones it needs in "skills", from its specialist\'s line only. Leave "skills" out to give the task every skill on its specialist\'s line, or write "skills": [] for none.',
    );
    expect(planSkillsSection([{ specialist: "coder", skills: [] }])).toBe("");
    expect(planSkillsSection([])).toBe("");
  });

  it("a plan task's skills: absent, null, [] and a list are read as written; one name is a list of one", () => {
    const base = { title: "Write the notes", outcome: "NOTES.md" };
    expect(PlanTask.parse(base).skills).toBeUndefined();
    expect(PlanTask.parse({ ...base, skills: null }).skills).toBeNull();
    expect(PlanTask.parse({ ...base, skills: [] }).skills).toEqual([]);
    expect(PlanTask.parse({ ...base, skills: ["release-notes"] }).skills).toEqual([
      "release-notes",
    ]);
    expect(PlanTask.parse({ ...base, skills: "release-notes" }).skills).toEqual(["release-notes"]);
    expect(PlanTask.safeParse({ ...base, skills: [""] }).success).toBe(false);
    const shaped = shapeProjectPlan(
      {
        milestones: [],
        tasks: [
          { key: "a", title: "Task A", outcome: "Out A", skills: ["pdf", "pdf", "release-notes"] },
          { key: "b", title: "Task B", outcome: "Out B", skills: [] },
          { key: "c", title: "Task C", outcome: "Out C" },
        ],
      },
      { name: "P", small_project_mode: false },
    );
    expect(shaped.unassigned.map((t) => t.skills)).toEqual([["pdf", "release-notes"], [], null]);
  });

  it("the drop rule: names not on for the specialist are dropped; null stays every one", () => {
    expect(plannedSkills(null, ["release-notes"])).toEqual({ skills: null, dropped: [] });
    expect(plannedSkills(undefined, ["release-notes"])).toEqual({ skills: null, dropped: [] });
    expect(plannedSkills([], ["release-notes"])).toEqual({ skills: [], dropped: [] });
    expect(plannedSkills(["pdf", "release-notes", "pdf"], ["release-notes"])).toEqual({
      skills: ["release-notes"],
      dropped: ["pdf"],
    });
  });

  it("the card's and the drawer's skills: the plan's names that are on, every one when it named none, nothing when none is on", () => {
    expect(taskSkillsNow(["pdf", "release-notes"], ["release-notes"])).toEqual({
      skills: ["release-notes"],
      dropped: ["pdf"],
    });
    expect(taskSkillsNow(null, ["release-notes", "brand-voice"])).toEqual({
      skills: ["brand-voice", "release-notes"],
      dropped: [],
    });
    expect(taskSkillsNow([], ["release-notes"])).toEqual({ skills: [], dropped: [] });
    expect(taskSkillsNow(null, [])).toEqual({ skills: null, dropped: [] });
  });

  it("the sentences, exactly", () => {
    expect(notOnForTaskLine(["pdf"], "writer-marketing")).toBe(
      "pdf is not switched on for the writer in this project, so this task goes without it.",
    );
    expect(notOnForTaskLine(["pdf", "xlsx", "docx"], "coder")).toBe(
      "pdf, xlsx and docx are not switched on for the coder in this project, so this task goes without them.",
    );
    expect(notOnNowLine("pdf", "the writer")).toBe(
      "pdf is not switched on for the writer now, so this run goes without it.",
    );
  });
});

describe("skills-agents, SK-27: a run gets the skills its task names, never one that is off", () => {
  const entries = [
    entry({ name: "release-notes", uses: [{ project: "p1", agents: ["writer-marketing"] }] }),
    entry({ name: "brand-voice", uses: [{ project: "p1", agents: ["writer-marketing"] }] }),
    entry({ name: "pdf", uses: [{ project: "p1", agents: ["coder"] }] }),
    entry({ name: "draft", enabled: false }),
  ];
  const run = (declared: readonly string[] | null | undefined) =>
    resolveRunSkillsFor(entries, {
      projectId: "p1",
      agent: "writer-marketing",
      agentLabel: "the writer",
      planned: null,
      ...(declared !== undefined ? { declared } : {}),
    });

  it("null or absent: every skill on for the specialist; []: none; a list: those names", () => {
    expect(run(undefined).skills.map((s) => s.name)).toEqual(["brand-voice", "release-notes"]);
    expect(run(null).skills.map((s) => s.name)).toEqual(["brand-voice", "release-notes"]);
    expect(run([]).skills).toEqual([]);
    expect(run(["release-notes"]).skills.map((s) => s.name)).toEqual(["release-notes"]);
    expect(run(["release-notes"]).dropped).toEqual([]);
  });

  it("a name switched off since the plan (or never on for the specialist) is left out with a log line", () => {
    const r = run(["release-notes", "pdf", "draft"]);
    expect(r.skills.map((s) => s.name)).toEqual(["release-notes"]);
    expect(r.dropped).toEqual([
      {
        name: "pdf",
        line: "pdf is not switched on for the writer now, so this run goes without it.",
      },
      {
        name: "draft",
        line: "draft is not switched on for the writer now, so this run goes without it.",
      },
    ]);
  });

  it("a task that now goes to another specialist keeps its planned names, within what that one has on", () => {
    const r = resolveRunSkillsFor(entries, {
      projectId: "p1",
      agent: "coder",
      agentLabel: "the coder",
      planned: "writer-marketing",
      declared: ["release-notes"],
    });
    expect(r.skills).toEqual([]);
    expect(r.dropped).toEqual([
      {
        name: "release-notes",
        line: "release-notes is not switched on for the coder, which this task now goes to.",
      },
    ]);
  });

  it("the skills on for a specialist: usable, switched on, Use in covering it, by name", () => {
    expect(skillsOnFor(entries, "p1", "writer-marketing")).toEqual([
      "brand-voice",
      "release-notes",
    ]);
    expect(skillsOnFor(entries, "p1", "coder")).toEqual(["pdf"]);
    expect(skillsOnFor(entries, "p1", "tester")).toEqual([]);
    expect(
      skillsOnFor([...entries, entry({ name: "broken", problem: "unreadable" })], "p1", "tester"),
    ).toEqual([]);
  });
});

describe("F20: a skill on for the task's specialist after its list was named joins its runs", () => {
  const seen = { specialist: "writer-marketing", on: ["brand-voice", "release-notes"] };

  it("what is kept with a list: its specialist's name and what the plan saw and left out, sorted once; nothing without a list", () => {
    expect(skillsSeenFor(null, "writer-marketing", ["release-notes"])).toBeNull();
    expect(skillsSeenFor(undefined, "writer-marketing", ["release-notes"])).toBeNull();
    // F20 fixup: the names the plan gave are not kept as left out (the plan chose them).
    expect(
      skillsSeenFor(["release-notes"], "writer-marketing", [
        "release-notes",
        "brand-voice",
        "release-notes",
        "style-guide",
      ]),
    ).toEqual({ specialist: "writer-marketing", on: ["brand-voice", "style-guide"] });
    expect(skillsSeenFor([], "writer-marketing", ["release-notes", "brand-voice"])).toEqual(seen);
    expect(skillsSeenFor([], "tester", [])).toEqual({ specialist: "tester", on: [] });
  });

  it("F20 fixup: a skill the plan named, switched off before Approve and on again later, joins: the plan chose it", () => {
    // The planner was shown pdf and release-notes and named pdf; pdf was switched off before
    // Approve, so Approve stores an empty list.
    const planned = ["pdf"];
    const stored = plannedSkills(planned, ["release-notes"]).skills;
    expect(stored).toEqual([]);
    const kept = skillsSeenFor(planned, "writer-marketing", ["pdf", "release-notes"]);
    expect(kept).toEqual({ specialist: "writer-marketing", on: ["release-notes"] });
    // pdf on again: it joins; release-notes, seen and left out, stays out.
    expect(namedSkillsNow(stored, kept, "writer-marketing", ["pdf", "release-notes"])).toEqual([
      "pdf",
    ]);
  });

  it("F20 fixup: the plan card keeps what the planner was shown per specialist and reads it back", () => {
    const card = {
      skills_shown: skillsShownCard([
        { specialist: "tester", skills: ["kite-style-notes", "kite-house-style"] },
        { specialist: "coder", skills: [] },
      ]),
    };
    expect(card.skills_shown).toEqual({
      tester: ["kite-house-style", "kite-style-notes"],
      coder: [],
    });
    const shown = skillsShownOf(JSON.parse(JSON.stringify(card)));
    if (!shown) throw new Error("nothing read back");
    expect(shownFor(shown, "tester")).toEqual(["kite-house-style", "kite-style-notes"]);
    expect(shownFor(shown, "coder")).toEqual([]);
    // A specialist the planner had no line for was shown nothing.
    expect(shownFor(shown, "writer-marketing")).toEqual([]);
    // A card filed before it was kept, or one that holds something else: null (what is on now).
    expect(skillsShownOf({})).toBeNull();
    expect(skillsShownOf(null)).toBeNull();
    expect(skillsShownOf({ skills_shown: ["tester"] })).toBeNull();
    expect(skillsShownOf({ skills_shown: { tester: [1] } })).toBeNull();
  });

  it("the list now: the plan's names, then each skill on now that was not on then; one left out stays out", () => {
    const on = ["brand-voice", "release-notes", "style-guide", "pdf"];
    expect(namedSkillsNow(["release-notes"], seen, "writer-marketing", on)).toEqual([
      "release-notes",
      "pdf",
      "style-guide",
    ]);
    // [] named none of what was on; one added since still joins.
    expect(namedSkillsNow([], seen, "writer-marketing", on)).toEqual(["pdf", "style-guide"]);
    // Nothing on since: the list as named (brand-voice, on then and left out, stays out).
    expect(namedSkillsNow(["release-notes"], seen, "writer-marketing", seen.on)).toEqual([
      "release-notes",
    ]);
    // A named skill switched off is kept here: the run leaves it out with its line.
    expect(namedSkillsNow(["release-notes"], seen, "writer-marketing", ["brand-voice"])).toEqual([
      "release-notes",
    ]);
  });

  it("null stays every skill on; a list with nothing kept, or kept for another specialist, is the list alone", () => {
    const on = ["release-notes", "style-guide"];
    expect(namedSkillsNow(null, seen, "writer-marketing", on)).toBeNull();
    expect(namedSkillsNow(undefined, null, "writer-marketing", on)).toBeNull();
    expect(namedSkillsNow(["release-notes"], null, "writer-marketing", on)).toEqual([
      "release-notes",
    ]);
    expect(namedSkillsNow(["release-notes"], seen, "tester", on)).toEqual(["release-notes"]);
  });

  it("a run: the late skill joins, the one left out stays out whatever its version, a named one switched off still says its line", () => {
    const entries = [
      entry({ name: "release-notes", uses: [{ project: "p1", agents: ["writer-marketing"] }] }),
      entry({
        name: "brand-voice",
        version: "def5678",
        uses: [{ project: "p1", agents: ["writer-marketing"] }],
      }),
      entry({ name: "style-guide", uses: [{ project: "p1", agents: ["writer-marketing"] }] }),
    ];
    const run = (list: readonly SkillEntry[]) =>
      resolveRunSkillsFor(list, {
        projectId: "p1",
        agent: "writer-marketing",
        agentLabel: "the writer",
        planned: null,
        declared: ["release-notes"],
        seen,
      });
    const r = run(entries);
    expect(r.skills.map((s) => s.name)).toEqual(["release-notes", "style-guide"]);
    expect(r.dropped).toEqual([]);
    const off = run([
      entry({ name: "release-notes", enabled: false }),
      ...entries.filter((e) => e.name !== "release-notes"),
    ]);
    expect(off.skills.map((s) => s.name)).toEqual(["style-guide"]);
    expect(off.dropped).toEqual([
      {
        name: "release-notes",
        line: "release-notes is not switched on for the writer now, so this run goes without it.",
      },
    ]);
  });
});
