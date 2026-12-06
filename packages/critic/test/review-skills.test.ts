import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { expectedOutputDriver, runEvalSet } from "@forerunner/evals";
import { join } from "@forerunner/platform";
import type { ToolSpec } from "@forerunner/runtime";
import { toolReply } from "@forerunner/testenv";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { calibrate } from "../src/calibration.ts";
import type { ReviewSkills } from "../src/critic.ts";
import { baseEvidence, closingReply, submitReply, type World, world } from "./helpers.ts";

/**
 * skills-agents (SK-31; ADR 0124 amendment 2026-12-05): a task review lists the skills on for
 * the critic in its project after the evidence and may read them with use_skill; the critic's
 * own token holds them, only where the session's token holds the name; the review call's price
 * holds the listing; the Run row keeps the skills artifact; and the monthly check loads none.
 * The runtime prepares `ReviewSkills` (loop/critic.ts, one resolver); here a stand-in tool reads
 * a fixed text, so what the critic package does with it is seen alone.
 */
const SECTION = [
  "## Skills you may use",
  "Call use_skill with a skill's name to read its instructions before you follow them; these are the only skills this run has.",
  "- review-style: Check the change against the house style.",
].join("\n");

/** The world's session token, holding these skills (as a session's grant does). */
function withSkills(w: World, allowedSkills: string[]) {
  const { id: _id, issuedAt: _at, ...claims } = w.sessionToken.claims;
  return w.tokens.issue({ ...claims, allowedSkills });
}

function skillsFor(opened: string[], closed: string[]): ReviewSkills {
  const tool: ToolSpec<{ name: string }> = {
    name: "use_skill",
    description: "Read one of the skills listed in your brief under 'Skills you may use'.",
    schema: z.object({ name: z.string() }).strict(),
    actionClass: "read",
    risk: "low",
    async admit(input, claims) {
      const held = (claims.allowedSkills ?? []).some((c) => c.startsWith(`${input.name}@`));
      return held
        ? null
        : { code: "skill_not_allowed", message: `${input.name} is not one of this run's skills` };
    },
    async execute(input, ctx) {
      return {
        content: opened.includes(ctx.runId)
          ? `Skill ${input.name}: every new function has a test.`
          : "not booked",
      };
    },
  };
  return {
    claims: ["review-style@1"],
    section: SECTION,
    tokens: 37,
    tool: tool as unknown as ToolSpec,
    artifact: { skills: { list: [{ name: "review-style", version: "1" }], tokens: 37 } },
    open: (runId) => {
      opened.push(runId);
      return () => closed.push(runId);
    },
  };
}

describe("skills-agents, SK-31: the critic's own skills in a task review", () => {
  it("lists them after the evidence, offers use_skill, reads one from the review's own run, and keeps the artifact on the Run row", async () => {
    const w = await world({
      replies: [
        toolReply("use_skill", { name: "review-style" }, "Reading the house style."),
        submitReply(),
        closingReply(),
      ],
    });
    try {
      const opened: string[] = [];
      const closed: string[] = [];
      const sessionToken = withSkills(w, ["review-style@1", "pdf@2"]);
      const out = await w.critic.review(
        { subject: { kind: "task", taskId: w.ids.task }, tier: 1, evidence: baseEvidence() },
        w.ctx({ sessionToken, skills: skillsFor(opened, closed) }),
      );
      expect(out.verdict).toBe("accept");
      const first = w.provider.calls[0]?.request;
      const message = String(first?.messages[0]?.content ?? "");
      expect(message.endsWith(`\n\n${SECTION}`)).toBe(true);
      expect((first?.tools ?? []).map((t) => t.name).sort()).toEqual([
        "submit_review",
        "use_skill",
      ]);
      // The read went through the hooks with the critic's token and found the review's booking.
      expect(JSON.stringify(w.provider.calls[1]?.request.messages)).toContain(
        "Skill review-style: every new function has a test.",
      );
      expect(opened).toEqual([out.runId]);
      expect(closed).toEqual([out.runId]);
      const row = await w.store.run.get(out.runId as string);
      expect(row?.artifacts).toEqual([
        { skills: { list: [{ name: "review-style", version: "1" }], tokens: 37 } },
      ]);
    } finally {
      await w.close();
    }
  });

  it("a skill the session's token does not hold is not given: no listing, no use_skill, nothing booked", async () => {
    const w = await world({ replies: [submitReply(), closingReply()] });
    try {
      const opened: string[] = [];
      const out = await w.critic.review(
        { subject: { kind: "task", taskId: w.ids.task }, tier: 1, evidence: baseEvidence() },
        w.ctx({ skills: skillsFor(opened, []) }),
      );
      expect(out.verdict).toBe("accept");
      const first = w.provider.calls[0]?.request;
      expect(String(first?.messages[0]?.content ?? "")).not.toContain("## Skills you may use");
      expect((first?.tools ?? []).map((t) => t.name)).toEqual(["submit_review"]);
      expect(opened).toEqual([]);
      expect((await w.store.run.get(out.runId as string))?.artifacts ?? []).toEqual([]);
    } finally {
      await w.close();
    }
  });

  it("the review call's price holds the listing: its tokens are input of the worst case and the floor", async () => {
    const w = await world();
    try {
      const plain = w.critic.reviewCallUsdMicro(1, null);
      const withSkills = w.critic.reviewCallUsdMicro(1, null, 37);
      // flatPricing prices one input token at 1.
      expect(withSkills.worstUsdMicro - plain.worstUsdMicro).toBe(37);
      expect(withSkills.floorUsdMicro - plain.floorUsdMicro).toBe(37);
    } finally {
      await w.close();
    }
  });

  it("the monthly check loads no skill, whatever its context carries", async () => {
    const w = await world({
      replies: [
        submitReply(
          { grade: 90 },
          { when: { lastUserIncludes: "# Review request" }, times: Number.POSITIVE_INFINITY },
        ),
        closingReply(),
      ],
    });
    try {
      const opened: string[] = [];
      const sessionToken = withSkills(w, ["review-style@1"]);
      const { EvalTaskSchema } = await import("@forerunner/evals");
      const task = EvalTaskSchema.parse({
        id: "coder-001",
        specialist: "coder",
        title: "Task 1: write done",
        brief: {
          goal: "Write out.txt containing the word done",
          contextLinks: ["in.txt"],
          constraints: ["none stated"],
          acceptanceCriteria: ["out.txt contains done"],
          budgetUsdMicro: 1000,
          riskTier: 1,
        },
        setup: { files: { "in.txt": "input\n" } },
        checks: [{ kind: "file_contains", path: "out.txt", text: "done" }],
        expected_files: { "out.txt": "done\n" },
        expected_final_text: "Wrote out.txt with done.",
      });
      await calibrate({
        evalSet: [task],
        tier: 1,
        critic: w.critic,
        ctx: w.ctx({ sessionToken, skills: skillsFor(opened, []) }),
        evals: { runEvalSet, expectedOutputDriver },
        clock: w.clock,
        outDir: mkdtempSync(join(tmpdir(), "fr-critic-skills-cal-")),
      });
      expect(w.provider.calls.length).toBeGreaterThan(0);
      for (const c of w.provider.calls) {
        // The worker's brief, quoted as evidence, says 'none' under its own heading; the
        // critic's listing (its intro line and the skill) is never added.
        expect(JSON.stringify(c.request.messages)).not.toContain("Call use_skill");
        expect(JSON.stringify(c.request.messages)).not.toContain("review-style");
        expect((c.request.tools ?? []).map((t) => t.name)).not.toContain("use_skill");
      }
      expect(opened).toEqual([]);
    } finally {
      await w.close();
    }
  });
});
