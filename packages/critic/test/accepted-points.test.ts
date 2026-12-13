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
