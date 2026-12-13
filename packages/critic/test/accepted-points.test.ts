import { describe, expect, it } from "vitest";
import { SUBMIT_REVIEW_TOOL } from "../src/schema.ts";
import type { ReviewInput } from "../src/types.ts";
import { baseEvidence, closingReply, submitReply, world } from "./helpers.ts";

/**
 * F24 (U-104), the real project of 10 Dec 2026: research review 1 sent the work back with a high
 * finding, "There is no Apple source for opening .ics on iPhone". Review 2 accepted it and wrote
 * the same gap down again as a low finding ("No Apple source covers how an iPhone opens an .ics
 * file ... honest but incomplete"), and the accept stored the earlier high finding as resolved:
 * the Reviews tab said "fixed" and a lesson said "Critic finding resolved". An accept that leaves
 * findings of its own now resolves an earlier finding at medium or above only when the critic
 * names it as fixed; one it does not name is closed as accepted as it is, never as fixed.
 */
const taskInput = (taskId: string, runId?: string): ReviewInput => ({
  subject: { kind: "task", taskId },
  tier: 1,
  evidence: baseEvidence(runId ? { runId } : {}),
});

const APPLE_HIGH = "There is no Apple source for opening .ics on iPhone.";
const APPLE_LOW =
  "No Apple source covers how an iPhone opens an .ics file. The Mac page is the only Apple evidence.";

async function sentBackThenAccepted(accept: Parameters<typeof submitReply>[0]) {
  const w = await world({
    replies: [
      submitReply({
        verdict: "revise",
        grade: 62,
        findings: [
          { severity: "major", what: APPLE_HIGH, required_action: "Find an Apple page about it." },
          { severity: "minor", what: "The Swiss DST rule is labelled unverified with no source." },
        ],
      }),
      closingReply(),
      submitReply(accept),
      closingReply(),
    ],
  });
  const first = await w.critic.review(taskInput(w.ids.task), w.ctx());
  const fix = await w.store.run.insert({
    session_id: w.ids.session,
    task_id: w.ids.task,
    specialist: "researcher",
    model: "fake-sonnet",
  });
  const second = await w.critic.review(taskInput(w.ids.task, fix.id), w.ctx());
  const rows = await w.store.finding.forReview(first.reviewId as string);
  const high = rows.find((f) => f.description === APPLE_HIGH);
  const low = rows.find((f) => f.severity === "low");
  return { w, first, second, high, low, fix };
}

describe("F24 (U-104): an accept that restates an earlier finding does not mark it fixed", () => {
  it("the earlier high finding restated as low, not named as fixed: closed as accepted as it is, never resolved, and no lesson-bearing resolved id", async () => {
    const { w, second, high } = await sentBackThenAccepted({
      grade: 80,
      confidence: "medium",
      findings: [{ severity: "minor", what: APPLE_LOW }],
      resolved: [],
    });
    try {
      expect(second.verdict).toBe("accept");
      expect(high).toBeDefined();
      const now = await w.store.finding.mustGet(high?.id as string);
      // Before: "resolved", with the fixing run; the Reviews tab said "fixed".
      expect(now.status).toBe("wontfix");
      expect(now.resolved_by_run).toBeNull();
      // The runner turns each resolved id into a "Critic finding resolved" lesson.
      expect(second.resolvedFindingIds ?? []).not.toContain(high?.id);
      // Nothing stays open: the accept closes the task as before.
      expect(await w.store.finding.openFor(w.ids.task)).toEqual([]);
    } finally {
      await w.close();
    }
  });

  it("an earlier finding the accepting critic names as fixed is resolved, as before", async () => {
    const w = await world({
      replies: [
        submitReply({
          verdict: "revise",
          grade: 62,
          findings: [{ severity: "major", what: APPLE_HIGH }],
        }),
        closingReply(),
      ],
    });
    try {
      const first = await w.critic.review(taskInput(w.ids.task), w.ctx());
      const id = first.findingIds?.[0] as string;
      // The id is known only after the first review: the accept that names it comes now.
      w.provider.pushReplies(
        submitReply({
          grade: 85,
          findings: [{ severity: "minor", what: APPLE_LOW }],
          resolved: [id],
        }),
      );
      const fix = await w.store.run.insert({
        session_id: w.ids.session,
        task_id: w.ids.task,
        specialist: "researcher",
        model: "fake-sonnet",
      });
      const second = await w.critic.review(taskInput(w.ids.task, fix.id), w.ctx());
      expect(second.verdict).toBe("accept");
      expect(second.resolvedFindingIds).toEqual([id]);
      expect(await w.store.finding.mustGet(id)).toMatchObject({
        status: "resolved",
        resolved_by_run: fix.id,
      });
    } finally {
      await w.close();
    }
  });

  it("an earlier low finding not named is resolved by the accept, as before (it never blocked)", async () => {
    const { w, second, low } = await sentBackThenAccepted({
      grade: 82,
      findings: [{ severity: "minor", what: APPLE_LOW }],
      resolved: [],
    });
    try {
      expect(second.verdict).toBe("accept");
      expect(await w.store.finding.mustGet(low?.id as string)).toMatchObject({
        status: "resolved",
      });
    } finally {
      await w.close();
    }
  });

  it("an accept that leaves no finding of its own resolves every earlier finding, as before", async () => {
    const { w, second, high, fix } = await sentBackThenAccepted({ grade: 93, resolved: [] });
    try {
      expect(second.verdict).toBe("accept");
      expect(await w.store.finding.mustGet(high?.id as string)).toMatchObject({
        status: "resolved",
        resolved_by_run: fix.id,
      });
    } finally {
      await w.close();
    }
  });

  it("the tool the critic answers with says a finding it restates is not fixed", async () => {
    const w = await world({ replies: [submitReply(), closingReply()] });
    try {
      await w.critic.review(taskInput(w.ids.task), w.ctx());
      const tool = w.provider.calls[0]?.request.tools?.find((t) => t.name === SUBMIT_REVIEW_TOOL);
      expect(tool?.description).toContain(
        "an earlier finding you write down again is not fixed: leave its id out",
      );
    } finally {
      await w.close();
    }
  });
});

/**
 * F24 fixup (U-104): the carry rule above is for a finding the accept may have written down
 * again. A finding the code made from the critic's own structured answer is a different thing:
 * "Acceptance criterion not met: X" is fixed when the accept marks X met, and a doc drift is
 * fixed when the accept says there is none. Before, an accept that left only a note carried
 * them all: the row said "Accepted, with 2 points" and the drawer listed "Acceptance criterion
 * not met: tests pass (from an earlier review)" under an accept that marked "tests pass" met. In
 * the real project, 3 of the 5 earlier serious findings on the two tasks sent back once were
 * such criterion findings, and the accepts marked every criterion met in other words.
 */
describe("F24 fixup (U-104): what the accept judged fixed is resolved; a note alone carries nothing", () => {
  const FOOTER = "The page has no footer.";
  const CRITERION = (text: string) => `Acceptance criterion not met: ${text}`;

  async function twoReviews(
    revise: Parameters<typeof submitReply>[0],
    accept: Parameters<typeof submitReply>[0],
    evidence: Parameters<typeof baseEvidence>[0] = {},
    tier: 1 | 2 = 1,
  ) {
    const w = await world({
      replies: [
        submitReply({ verdict: "revise", grade: 62, ...revise }),
        closingReply(),
        submitReply({ grade: 86, resolved: [], ...accept }),
        closingReply(),
      ],
    });
    const input = (runId?: string, over: Parameters<typeof baseEvidence>[0] = {}) => ({
      subject: { kind: "task" as const, taskId: w.ids.task },
      tier,
      evidence: baseEvidence({ ...evidence, ...over, ...(runId ? { runId } : {}) }),
    });
    const first = await w.critic.review(input(), w.ctx());
    const fix = await w.store.run.insert({
      session_id: w.ids.session,
      task_id: w.ids.task,
      specialist: "coder",
      model: "fake-sonnet",
    });
    return { w, first, input, fix };
  }
  const statusOf = async (
    w: Awaited<ReturnType<typeof world>>,
    reviewId: string,
  ): Promise<Record<string, string>> =>
    Object.fromEntries(
      (await w.store.finding.forReview(reviewId)).map((f) => [f.description, f.status]),
    );

  it("an accept that marks the unmet criterion met and leaves only a note: the criterion finding and the rest are fixed, so the row stays quiet", async () => {
    const { w, first, input, fix } = await twoReviews(
      {
        findings: [{ severity: "major", what: FOOTER }],
        criteria: [{ text: "tests pass", met: false }],
      },
      {
        findings: [{ severity: "note", what: "The report says 13 lines; there are 14." }],
        criteria: [{ text: "tests pass", met: true }],
      },
    );
    try {
      const second = await w.critic.review(input(fix.id), w.ctx());
      expect(second.verdict).toBe("accept");
      // Before: both "wontfix", and the drawer listed them as points from an earlier review.
      expect(await statusOf(w, first.reviewId as string)).toEqual({
        [FOOTER]: "resolved",
        [CRITERION("tests pass")]: "resolved",
      });
      expect([...(second.resolvedFindingIds ?? [])].sort()).toEqual(
        [...(first.findingIds ?? [])].sort(),
      );
    } finally {
      await w.close();
    }
  });

  it("an accept with a point of its own that marks every criterion met in other words: the criterion finding is fixed, the earlier high it may restate is not", async () => {
    // The real research task: review 1 "[unmet] Primary source with URL and date for RFC 5545,
    // Google help, Apple docs"; review 2 "[met] Primary source with full URL and date for RFC
    // 5545, Google help, Apple", every criterion met, and the Apple gap written down as low.
    const { w, first, input, fix } = await twoReviews(
      {
        findings: [{ severity: "major", what: APPLE_HIGH }],
        criteria: [
          {
            text: "Primary source with URL and date for RFC 5545, Google help, Apple docs",
            met: false,
          },
          { text: "tests pass", met: true },
        ],
      },
      {
        findings: [{ severity: "minor", what: APPLE_LOW }],
        criteria: [
          {
            text: "Primary source with full URL and date for RFC 5545, Google help, Apple",
            met: true,
          },
          { text: "Tests pass", met: true },
        ],
      },
      {
        acceptanceCriteria: [
          "The doc names a primary source for RFC 5545, Google and Apple, each with a full URL and the date it was read",
          "tests pass",
        ],
      },
    );
    try {
      const second = await w.critic.review(input(fix.id), w.ctx());
      expect(second.verdict).toBe("accept");
      const criterion = CRITERION(
        "Primary source with URL and date for RFC 5545, Google help, Apple docs",
      );
      expect(await statusOf(w, first.reviewId as string)).toEqual({
        [APPLE_HIGH]: "wontfix",
        [criterion]: "resolved",
      });
      const ids = await w.store.finding.forReview(first.reviewId as string);
      expect(second.resolvedFindingIds).toEqual([ids.find((f) => f.description === criterion)?.id]);
    } finally {
      await w.close();
    }
  });

  it("an accept that names one criterion met and leaves another out: only the one it named is fixed", async () => {
    const { w, first, input, fix } = await twoReviews(
      {
        criteria: [
          { text: "src/math.ts exports clamp", met: false },
          { text: "tests pass", met: false },
        ],
      },
      {
        findings: [{ severity: "minor", what: "No test covers a reversed range." }],
        // The same words, other case and a full stop; the export criterion is not answered.
        criteria: [{ text: "Tests pass.", met: true }],
      },
    );
    try {
      const second = await w.critic.review(input(fix.id), w.ctx());
      expect(second.verdict).toBe("accept");
      expect(await statusOf(w, first.reviewId as string)).toEqual({
        [CRITERION("src/math.ts exports clamp")]: "wontfix",
        [CRITERION("tests pass")]: "resolved",
      });
    } finally {
      await w.close();
    }
  });

  it("an earlier criterion the accept still marks unmet stays a point, whatever the other criteria say", async () => {
    const { w, first, input, fix } = await twoReviews(
      { criteria: [{ text: "tests pass", met: false }] },
      {
        // Unmet, but its own low finding names it, so no high is added and the accept stands.
        findings: [{ severity: "minor", what: "tests pass only on the second run" }],
        criteria: [
          { text: "src/math.ts exports clamp", met: true },
          { text: "tests pass", met: false },
        ],
      },
    );
    try {
      const second = await w.critic.review(input(fix.id), w.ctx());
      expect(second.verdict).toBe("accept");
      expect(await statusOf(w, first.reviewId as string)).toEqual({
        [CRITERION("tests pass")]: "wontfix",
      });
    } finally {
      await w.close();
    }
  });

  it("an earlier doc drift is fixed when the accept says there is none, and stays a point when the accept says nothing about it", async () => {
    const drift = "docs/math.md does not mention clamp";
    const said = await twoReviews(
      { doc_drift: drift },
      {
        findings: [{ severity: "minor", what: "No test covers a reversed range." }],
        doc_drift: "none",
      },
    );
    try {
      const second = await said.w.critic.review(said.input(said.fix.id), said.w.ctx());
      expect(second.verdict).toBe("accept");
      expect(await statusOf(said.w, said.first.reviewId as string)).toEqual({
        [`Doc drift: ${drift}`]: "resolved",
      });
    } finally {
      await said.w.close();
    }
    const silent = await twoReviews(
      { doc_drift: drift },
      { findings: [{ severity: "minor", what: "No test covers a reversed range." }] },
    );
    try {
      const second = await silent.w.critic.review(silent.input(silent.fix.id), silent.w.ctx());
      expect(second.verdict).toBe("accept");
      expect(await statusOf(silent.w, silent.first.reviewId as string)).toEqual({
        [`Doc drift: ${drift}`]: "wontfix",
      });
    } finally {
      await silent.w.close();
    }
  });

  it("at tier 2, the code's own doc drift finding is fixed by an accept whose change now carries the doc", async () => {
    const drifting = {
      changedFiles: ["packages/critic/src/rules.ts"],
      moduleFilesTouched: ["packages/critic/src/rules.ts"],
      docsTouched: [] as string[],
    };
    const { w, first, input, fix } = await twoReviews(
      {},
      { findings: [{ severity: "minor", what: "No test covers a reversed range." }] },
      drifting,
      2,
    );
    try {
      const second = await w.critic.review(
        input(fix.id, { docsTouched: ["docs/maintainers/critic.md"] }),
        w.ctx(),
      );
      expect(second.verdict).toBe("accept");
      expect(second.evidence).toContain("docs: no drift");
      const rows = await statusOf(w, first.reviewId as string);
      expect(Object.keys(rows)).toEqual([
        "Doc drift: packages/critic changed without its maintainer doc (docs/maintainers/critic.md)",
      ]);
      expect(Object.values(rows)).toEqual(["resolved"]);
    } finally {
      await w.close();
    }
  });
});
