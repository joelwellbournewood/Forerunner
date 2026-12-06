import { describe, expect, it } from "vitest";
import type { ReviewInput } from "../src/types.ts";
import { baseEvidence, closingReply, submitReply, world } from "./helpers.ts";

/**
 * live-early (W8j-lce-pycache-repo): both pull requests of a live plan carried
 * tests/__pycache__/*.pyc and the critic accepted them ("Critic review ...: accepted, grade 86"):
 * no rule looked for caches. A change that holds one goes back at every tier, whatever the
 * model said; a change that deletes one is good work and is accepted.
 */
const taskInput = (taskId: string, tier: 1 | 2, changed: string[], diff?: string): ReviewInput => ({
  subject: { kind: "task", taskId },
  tier,
  evidence: baseEvidence({ changedFiles: changed, ...(diff ? { diff } : {}) }),
});

describe("CriticService: a change that holds caches a command left goes back (W8j-lce-pycache-repo)", () => {
  it("tier 1 and tier 2: an accept with tests/__pycache__/*.pyc and .pytest_cache in the change becomes revise with the finding's words", async () => {
    const w = await world({
      replies: [submitReply(), closingReply(), submitReply(), closingReply()],
    });
    try {
      const changed = [
        "src/cli.py",
        "tests/__pycache__/__init__.cpython-313.pyc",
        "tests/__pycache__/test_edge_cases.cpython-313.pyc",
        ".pytest_cache/v/cache/nodeids",
      ];
      for (const tier of [1, 2] as const) {
        const out = await w.critic.review(taskInput(w.ids.task, tier, changed), w.ctx());
        expect(out.verdict, `tier ${tier}`).toBe("revise");
        const finding = out.findings.find((f) => f.description.startsWith("The change holds"));
        expect(finding).toMatchObject({
          severity: "medium",
          description:
            "The change holds files a command left behind (caches): tests/__pycache__/__init__.cpython-313.pyc and 2 more",
          requiredAction:
            "Take these files out of the change: a test or another command made them, they are not part of the work",
          where:
            "tests/__pycache__/__init__.cpython-313.pyc, tests/__pycache__/test_edge_cases.cpython-313.pyc, .pytest_cache/v/cache/nodeids",
        });
      }
    } finally {
      await w.close();
    }
  });

  it("a change that deletes a tracked cache, or holds only the work, is accepted with no cache finding", async () => {
    const w = await world({
      replies: [submitReply(), closingReply(), submitReply(), closingReply()],
    });
    try {
      const diff = [
        "diff --git a/tests/__pycache__/x.cpython-313.pyc b/tests/__pycache__/x.cpython-313.pyc",
        "deleted file mode 100644",
        "index 1111111..0000000",
        "Binary files a/tests/__pycache__/x.cpython-313.pyc and /dev/null differ",
        "diff --git a/.gitignore b/.gitignore",
        "new file mode 100644",
        "--- /dev/null",
        "+++ b/.gitignore",
        "@@ -0,0 +1 @@",
        "+__pycache__/",
        "",
      ].join("\n");
      const removed = await w.critic.review(
        taskInput(w.ids.task, 1, [".gitignore", "tests/__pycache__/x.cpython-313.pyc"], diff),
        w.ctx(),
      );
      expect(removed.verdict).toBe("accept");
      expect(removed.findings.filter((f) => f.description.includes("caches"))).toEqual([]);
      // A source file whose name only looks like one (a module called pycache_tools.py) is work.
      const work = await w.critic.review(
        taskInput(w.ids.task, 1, ["src/pycache_tools.py", "docs/testing.md"]),
        w.ctx(),
      );
      expect(work.verdict).toBe("accept");
    } finally {
      await w.close();
    }
  });
});
