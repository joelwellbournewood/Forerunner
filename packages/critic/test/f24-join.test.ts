import type { ToolSpec } from "@forerunner/runtime";
import {
  acceptedPoints,
  drawerPoints,
  NOT_THIS_TASK,
  pointsLine,
} from "@forerunner/runtime/daemon/task-words";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { ReviewSkills } from "../src/critic.ts";
import { NOT_CAUSED_BY_TASK } from "../src/measured.ts";
import type { FolderWrites, ReviewEvidence } from "../src/types.ts";
import {
  baseEvidence,
  closingReply,
  submitReply,
  type World,
  type WorldOptions,
  world,
} from "./helpers.ts";

/**
 * F24 (U-104), the join of parts A, B and C: each part changed how a review's findings are made
 * or closed, and here they meet on the real review path (`CriticService.review`, its verdict and
 * the finding rows it stores).
 * - A: a check whose run wrote into the project's files is a finding the code makes ("wrote",
 *   medium when the task touched a test or a written file, else low "(not caused by this
 *   task)"); the medium one is measured, so only a later run that writes nothing closes it.
 * - B: a skill the work does not follow is a high finding ("Does not follow the <name> skill"),
 *   from the skill's criteria entry.
 * - C: an accept that leaves points of its own keeps an unnamed earlier serious finding
 *   "accepted as it is", unless its own structured answer judges it fixed.
 * ADR 0028, the amendment of 2026-12-13 for part C, says how they combine (its "The parts
 * together" paragraph).
 */

const WROTE = 'The check "node --test" writes into the project\'s files';
const KITE: FolderWrites = {
  changed: ["kite/events.js"],
  sameContent: ["kite/calendar/2027-03-07-lake-day.ics"],
  created: [],
};
const NOTHING: FolderWrites = { changed: [], sameContent: [], created: [] };
const nodeTest = (wrote?: FolderWrites) => ({
  name: "node --test",
  passed: true,
  output: "# pass 2",
  ...(wrote ? { wrote } : {}),
});
const STYLE = "Every page ends with the club footer.";
const CHECKLIST = "Every page links back to the season page.";

/** The world's task reviewed with `evidence` and, from the second review on, a fixing run. */
async function reviewer(replies: WorldOptions["replies"]) {
  const w = await world({ replies });
  let fixes = 0;
  const review = async (
    evidence: Partial<ReviewEvidence>,
    skills?: ReviewSkills,
  ): Promise<Awaited<ReturnType<World["critic"]["review"]>>> => {
    const runId =
      fixes++ === 0
        ? undefined
        : (
            await w.store.run.insert({
              session_id: w.ids.session,
              task_id: w.ids.task,
              specialist: "coder",
              model: "fake-sonnet",
            })
          ).id;
    return w.critic.review(
      {
        subject: { kind: "task", taskId: w.ids.task },
        tier: 1,
        evidence: baseEvidence({ ...evidence, ...(runId ? { runId } : {}) }),
      },
      w.ctx(skills ? { skills } : {}),
    );
  };
  const statusOf = async (reviewId: string): Promise<Record<string, string>> =>
    Object.fromEntries(
      (await w.store.finding.forReview(reviewId)).map((f) => [f.description, f.status]),
    );
  /** The task's reviews and findings as the daemon's `acceptedPointsOf` reads them. */
  const points = async () => {
    const reviews = (await w.store.review.forTask(w.ids.task)).sort(
      (a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id),
    );
    const read: {
      verdict: string;
      findings: Awaited<ReturnType<typeof w.store.finding.forReview>>;
    }[] = [];
    for (const [i, r] of reviews.entries()) {
      if (i > 0 && r.verdict === "accept") break;
      read.push({ verdict: r.verdict, findings: await w.store.finding.forReview(r.id) });
    }
    return acceptedPoints(read);
  };
  return { w, review, statusOf, points };
}

/** The skills a review quotes (`ReviewSkills`), with a stand-in use_skill that reads nothing. */
function skillsOf(texts: { name: string; text: string; use: "work" | "review" }[]): ReviewSkills {
  const tool: ToolSpec<{ name: string }> = {
    name: "use_skill",
    description: "Read one of the skills listed in your brief under 'Skills you may use'.",
    schema: z.object({ name: z.string() }).strict(),
    actionClass: "read",
    risk: "low",
    async execute() {
      return { content: "not read here" };
    },
  };
  return {
    claims: texts.map((t) => `${t.name}@1`),
    texts,
    tokens: 37,
    tool: tool as unknown as ToolSpec,
    artifact: {
      skills: { list: texts.map((t) => ({ name: t.name, version: "1" })), tokens: 37 },
    },
    open: () => () => {},
  };
}

describe("F24 join (i): part A's told finding is not a point of part C", () => {
  it("the two words are the same: the daemon's copy and the critic's", () => {
    // task-words.ts cannot import the critic package (the UI's tests read it, and the critic
    // brings the state store); this pins the two equal.
    expect(NOT_THIS_TASK).toBe(NOT_CAUSED_BY_TASK);
  });

  it("an accept whose only finding is the code's low '(not caused by this task)' resolves an earlier high it does not name, and the row and the drawer show no point", async () => {
    const { w, review, statusOf, points } = await reviewer([
      submitReply({
        verdict: "revise",
        grade: 60,
        findings: [{ severity: "major", what: "The page has no footer." }],
      }),
      closingReply(),
      submitReply({ grade: 88, resolved: [] }),
      closingReply(),
    ]);
    try {
      const first = await review({ checkResults: [nodeTest()] });
      // The project's own test writes into kite/, and this task touched neither a test nor kite/.
      const second = await review({
        checkResults: [nodeTest(KITE)],
        changedFiles: ["src/math.ts"],
      });
      expect(second.verdict).toBe("accept");
      expect(second.findings.map((f) => [f.severity, f.description])).toEqual([
        ["low", `${WROTE}${NOT_CAUSED_BY_TASK}`],
      ]);
      // Before: the told finding counted as a point, so the accept kept the high "accepted as
      // it is" and the drawer listed it as a point from an earlier review.
      expect(await statusOf(first.reviewId as string)).toEqual({
        "The page has no footer.": "resolved",
      });
      const got = await points();
      expect(got).toEqual({ points: [], notes: 1 });
      expect(drawerPoints(got)).toEqual({});
    } finally {
      await w.close();
    }
  });

  it("beside a point of the critic's own, the told finding is counted in 'and N more', never listed or on the row", async () => {
    const own = "No test checks clamp with lo above hi.";
    const { w, review, points } = await reviewer([
      submitReply({ grade: 86, findings: [{ severity: "minor", what: own }] }),
      closingReply(),
    ]);
    try {
      const out = await review({ checkResults: [nodeTest(KITE)], changedFiles: ["src/math.ts"] });
      expect(out.verdict).toBe("accept");
      const got = await points();
      expect(got).toEqual({ points: [own], notes: 1 });
      expect(pointsLine(got?.points.length ?? 0)).toBe("Accepted, with 1 point from the critic");
      expect(drawerPoints(got)).toEqual({ points: [own], pointsMore: "and 1 more in the review" });
    } finally {
      await w.close();
    }
  });
});

describe("F24 join (ii): the measured 'wrote' finding is closed by a run that writes nothing, and by nothing the critic says", () => {
  /** Review 1: the task added a test whose run rewrote kite/ (part A's medium). */
  const wroteFirst = {
    checkResults: [nodeTest(KITE)],
    changedFiles: ["kite/events-js.test.mjs"],
  };

  it("an accept that names it resolved, marks every criterion met and leaves a point, with no run of the check: it stays open", async () => {
    const { w, review } = await reviewer([
      submitReply({ verdict: "revise", grade: 60 }),
      closingReply(),
    ]);
    try {
      const first = await review(wroteFirst);
      expect(first.findings.map((f) => [f.severity, f.description])).toEqual([["medium", WROTE]]);
      const id = first.findingIds?.[0] as string;
      w.provider.pushReplies(
        submitReply({
          grade: 90,
          findings: [{ severity: "minor", what: "The report names one test file twice." }],
          criteria: [
            { text: "src/math.ts exports clamp", met: true },
            { text: "tests pass", met: true },
          ],
          resolved: [id],
        }),
        closingReply(),
      );
      // A retry that changed no file runs no check.
      const second = await review({ checkResults: [], changedFiles: [] });
      expect(second.verdict).toBe("accept");
      expect(second.resolvedFindingIds ?? []).not.toContain(id);
      expect((await w.store.finding.mustGet(id)).status).toBe("open");
    } finally {
      await w.close();
    }
  });

  it("the model writes the code's finding down in its own words at the same severity: the code's words are stored, so an accept with no run of the check leaves it open", async () => {
    const { w, review } = await reviewer([
      submitReply({
        verdict: "revise",
        grade: 60,
        findings: [
          {
            severity: "medium",
            what: "The check node --test writes into the project's files.",
            required_action: "Stop the test writing.",
          },
        ],
      }),
      closingReply(),
      submitReply({ grade: 92, resolved: [] }),
      closingReply(),
    ]);
    try {
      const first = await review(wroteFirst);
      // Before: the model's words won the tie, which no measurement reads, and the accept
      // below resolved the finding although the test was never run again.
      expect(first.findings.map((f) => [f.severity, f.description])).toEqual([["medium", WROTE]]);
      const id = first.findingIds?.[0] as string;
      const second = await review({ checkResults: [], changedFiles: [] });
      expect(second.verdict).toBe("accept");
      expect((await w.store.finding.mustGet(id)).status).toBe("open");
    } finally {
      await w.close();
    }
  });

  it("the model writes it down more severely: its severity stays, with the code's words, and only a run that writes nothing resolves it", async () => {
    const { w, review } = await reviewer([
      submitReply({
        verdict: "revise",
        grade: 50,
        findings: [
          { severity: "major", what: "the check NODE --TEST writes into the project's files" },
        ],
      }),
      closingReply(),
      submitReply({ grade: 92, resolved: [] }),
      closingReply(),
      submitReply({ grade: 93, resolved: [] }),
      closingReply(),
    ]);
    try {
      const first = await review(wroteFirst);
      expect(first.findings.map((f) => [f.severity, f.description])).toEqual([["high", WROTE]]);
      const id = first.findingIds?.[0] as string;
      await review({ checkResults: [], changedFiles: [] });
      expect((await w.store.finding.mustGet(id)).status).toBe("open");
      const third = await review({
        checkResults: [nodeTest(NOTHING)],
        changedFiles: ["kite/events-js.test.mjs"],
      });
      expect(third.verdict).toBe("accept");
      expect(third.resolvedFindingIds).toContain(id);
    } finally {
      await w.close();
    }
  });
});

describe("F24 join (ii): part B's skill finding is judged by the accept's entry for that skill", () => {
  const work = skillsOf([{ name: "kite-house-style", text: STYLE, use: "work" }]);
  const FOLLOW = `Does not follow the kite-house-style skill: ${STYLE}`;

  it("an accept with a point that gives the skill met: the earlier 'Does not follow' finding is fixed, and the drawer does not list it", async () => {
    const point = "No test checks the two links.";
    const { w, review, statusOf, points } = await reviewer([
      submitReply({
        verdict: "revise",
        grade: 60,
        criteria: [{ text: STYLE, met: false, skill: "kite-house-style", evidence: "old footer" }],
      }),
      closingReply(),
      submitReply({
        grade: 86,
        findings: [{ severity: "minor", what: point }],
        criteria: [
          { text: "Pages end with the club footer", met: true, skill: "kite-house-style" },
        ],
        resolved: [],
      }),
      closingReply(),
    ]);
    try {
      const first = await review({}, work);
      expect(first.findings.map((f) => [f.severity, f.description])).toEqual([["high", FOLLOW]]);
      const second = await review({}, work);
      expect(second.verdict).toBe("accept");
      // Before: "wontfix", and the drawer said "Does not follow ... (from an earlier review)"
      // under a review that marked the skill followed.
      expect(await statusOf(first.reviewId as string)).toEqual({ [FOLLOW]: "resolved" });
      expect(await points()).toEqual({ points: [point], notes: 0 });
    } finally {
      await w.close();
    }
  });

  it("the critic's own skill: 'Does not meet what the review-checklist skill asks' is fixed the same way", async () => {
    const both = skillsOf([
      { name: "kite-house-style", text: STYLE, use: "work" },
      { name: "review-checklist", text: CHECKLIST, use: "review" },
    ]);
    const asks = `Does not meet what the review-checklist skill asks: ${CHECKLIST}`;
    const { w, review, statusOf } = await reviewer([
      submitReply({
        verdict: "revise",
        grade: 60,
        criteria: [
          { text: STYLE, met: true, skill: "kite-house-style" },
          { text: CHECKLIST, met: false, skill: "review-checklist" },
        ],
      }),
      closingReply(),
      submitReply({
        grade: 86,
        findings: [{ severity: "minor", what: "No test checks the two links." }],
        criteria: [
          { text: STYLE, met: true, skill: "kite-house-style" },
          { text: CHECKLIST, met: true, skill: "review-checklist" },
        ],
        resolved: [],
      }),
      closingReply(),
    ]);
    try {
      const first = await review({}, both);
      expect(first.findings.map((f) => f.description)).toEqual([asks]);
      await review({}, both);
      expect(await statusOf(first.reviewId as string)).toEqual({ [asks]: "resolved" });
    } finally {
      await w.close();
    }
  });

  it("an accept with a point that gives no entry for that skill (the skill is off now): the earlier finding is accepted as it is, a point from an earlier review", async () => {
    const point = "No test checks the two links.";
    const { w, review, statusOf, points } = await reviewer([
      submitReply({
        verdict: "revise",
        grade: 60,
        criteria: [{ text: STYLE, met: false, skill: "kite-house-style" }],
      }),
      closingReply(),
      submitReply({ grade: 86, findings: [{ severity: "minor", what: point }], resolved: [] }),
      closingReply(),
    ]);
    try {
      const first = await review({}, work);
      await review({});
      expect(await statusOf(first.reviewId as string)).toEqual({ [FOLLOW]: "wontfix" });
      expect((await points())?.points).toEqual([`${FOLLOW} (from an earlier review)`, point]);
    } finally {
      await w.close();
    }
  });
});

describe("F24 join (iii): a skill's entry is not one of the task's criteria", () => {
  const work = skillsOf([{ name: "kite-house-style", text: STYLE, use: "work" }]);
  const SKILL_MET = { text: STYLE, met: true, skill: "kite-house-style" };
  const NOT_MET = "Acceptance criterion not met: src/math.ts exports clamp";

  it("an accept with a point that lists one of the task's two criteria and the skill's entry: the other criterion's earlier finding is not judged fixed", async () => {
    const { w, review, statusOf } = await reviewer([
      submitReply({
        verdict: "revise",
        grade: 60,
        criteria: [
          { text: "src/math.ts exports clamp", met: false },
          { text: "tests pass", met: true },
          SKILL_MET,
        ],
      }),
      closingReply(),
      submitReply({
        grade: 86,
        findings: [{ severity: "minor", what: "The report names one test file twice." }],
        criteria: [{ text: "Tests pass", met: true }, SKILL_MET],
        resolved: [],
      }),
      closingReply(),
    ]);
    try {
      const first = await review({}, work);
      expect(first.findings.map((f) => f.description)).toEqual([NOT_MET]);
      await review({}, work);
      // Before: two entries for two criteria read as "every criterion met", and the finding was
      // stored as fixed although the accept never said the clamp export was there.
      expect(await statusOf(first.reviewId as string)).toEqual({ [NOT_MET]: "wontfix" });
    } finally {
      await w.close();
    }
  });

  it("an accept with a point that marks both criteria met in other words, beside the skill's entry: the criterion's earlier finding is fixed", async () => {
    const { w, review, statusOf } = await reviewer([
      submitReply({
        verdict: "revise",
        grade: 60,
        criteria: [
          { text: "src/math.ts exports clamp", met: false },
          { text: "tests pass", met: true },
          SKILL_MET,
        ],
      }),
      closingReply(),
      submitReply({
        grade: 86,
        findings: [{ severity: "minor", what: "The report names one test file twice." }],
        criteria: [
          { text: "clamp is exported from src/math.ts", met: true },
          { text: "The tests pass", met: true },
          SKILL_MET,
        ],
        resolved: [],
      }),
      closingReply(),
    ]);
    try {
      const first = await review({}, work);
      await review({}, work);
      expect(await statusOf(first.reviewId as string)).toEqual({ [NOT_MET]: "resolved" });
    } finally {
      await w.close();
    }
  });

  it("a skill's entry whose words match an earlier criterion does not mark that criterion met", async () => {
    const { w, review, statusOf } = await reviewer([
      submitReply({
        verdict: "revise",
        grade: 60,
        criteria: [
          { text: "src/math.ts exports clamp", met: false },
          { text: "tests pass", met: true },
          SKILL_MET,
        ],
      }),
      closingReply(),
      submitReply({
        grade: 86,
        findings: [{ severity: "minor", what: "The report names one test file twice." }],
        criteria: [
          { text: "tests pass", met: true },
          { text: "src/math.ts exports clamp", met: true, skill: "kite-house-style" },
        ],
        resolved: [],
      }),
      closingReply(),
    ]);
    try {
      const first = await review({}, work);
      await review({}, work);
      expect(await statusOf(first.reviewId as string)).toEqual({ [NOT_MET]: "wontfix" });
    } finally {
      await w.close();
    }
  });
});
