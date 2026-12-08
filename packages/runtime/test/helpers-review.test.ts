import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  type QueryLike,
  type SdkServerTool,
  type SdkToolServerFactory,
  sdkToolServer,
} from "../src/agent/sdk.ts";
import { HELPER_EVIDENCE_LINE } from "../src/brief.ts";
import type { TaskDetailView } from "../src/daemon/api-types.ts";
import {
  HELPERS_REVIEW_COPY_RULE,
  HELPERS_REVIEW_HEADING,
  helpersReviewSection,
} from "../src/helpers/review.ts";
import { HELPER_PATCH_MARK } from "../src/helpers/run.ts";
import type { ModelRequest } from "../src/provider/types.ts";
import { pricingFor } from "../src/wiring/billing-ports.ts";
import {
  closeWorlds,
  coderTask,
  HELPER_TEST,
  HELPER_USAGE,
  isHelper,
  PARENT_USAGE,
  runSession,
  toolResults,
  turnOf,
  type World,
  world,
} from "./helpers-world.ts";

/**
 * helpers-visible (HL-16, ADR 0125): what the critic is told of a task's helpers. The review's
 * request, as the critic model receives it, holds a "Helpers on this task" block (each helper's
 * ask, cost, ended, whether it was used, the copy rule and the hunks of the specialist's diff
 * that match its draft, never the draft or its answer); a page a helper read is in the review's
 * evidence and in the task drawer, said to be read by its helper; and the brief tells the helper
 * the evidence rule. The runtime is composed as `fr daemon` composes it with helpers offered.
 */
afterEach(closeWorlds);

/** The text of the first message of a review request (the evidence and what follows it). */
const reviewText = (req: ModelRequest): string => {
  const c = req.messages[0]?.content;
  return typeof c === "string" ? c : JSON.stringify(c);
};

/** A line the helper drafts that the coder does not keep: it must never reach the review. */
const HELPER_ONLY = "// helper-only draft: sum(2, 2) is 4, never kept";
const HELPER_ANSWER = "Drafted test/sum.test.ts with one more case. Lesson: none.";

describe("helpers-visible: the critic's Helpers block (HL-16)", () => {
  it("the review's request names the helper's ask, its cost from the price table, its end and its use, the copy rule and the matching hunk, and none of its draft or answer", async () => {
    let helperBrief = "";
    const w = await world({
      reply: (_w, req) => {
        if (isHelper(req)) {
          if (turnOf(req) === 0) {
            helperBrief = JSON.stringify(req.messages[0]?.content);
            return {
              usage: HELPER_USAGE,
              tools: [
                {
                  name: "write_file",
                  input: { path: "test/sum.test.ts", content: `${HELPER_TEST}${HELPER_ONLY}\n` },
                },
              ],
            };
          }
          return { usage: HELPER_USAGE, text: HELPER_ANSWER };
        }
        return undefined;
      },
    });
    const task = await coderTask(w);
    await runSession(w);
    // The brief the helper read states the evidence rule.
    expect(helperBrief).toContain(JSON.stringify(HELPER_EVIDENCE_LINE).slice(1, -1));
    const runs = await w.rt.store.run.forTask(task.id);
    const helper = runs.find((r) => r.parent_run_id !== null);
    expect(helper?.specialist).toBe("coder-helper");
    // The task's review (the first request the critic got) carries the block after its evidence.
    expect(w.critic.reviews.length).toBeGreaterThan(0);
    const text = reviewText(w.critic.reviews[0] as ModelRequest);
    const at = text.indexOf(`## ${HELPERS_REVIEW_HEADING}`);
    expect(at).toBeGreaterThan(0);
    const block = text.slice(at);
    // The helper's two calls, each priced from the real table on the helper's model.
    const one = pricingFor("claude-haiku-5-5", w.rt.pricingTable()).cost({
      ...HELPER_USAGE,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    });
    expect(helper?.cost_usd_micro).toBe(2 * one);
    const usd = `USD ${((2 * one) / 1_000_000).toFixed(4)}`;
    expect(block).toContain(
      [
        `## ${HELPERS_REVIEW_HEADING}`,
        "",
        HELPERS_REVIEW_COPY_RULE,
        "",
        "### Helper 1 (coder's helper)",
        "- Asked: Draft the tests for src/sum.ts so each case of sum is covered",
        `- Cost: ${usd}`,
        "- Ended: Finished",
        // HL-12's measure: the draft added three lines, the coder's folder kept two of them.
        "- Used: 2 of 3 lines kept",
        "- Matching hunks (1):",
        "```diff",
        "test/sum.test.ts",
      ].join("\n"),
    );
    expect(block).toContain('+if (sum(1, 2) !== 3) throw new Error("sum");');
    // Never the draft's own text or the helper's answer.
    expect(text).not.toContain(HELPER_ONLY);
    expect(text).not.toContain("helper-only draft");
    expect(text).not.toContain(HELPER_ANSWER);
  });

  it("a task whose runs asked no helper has no Helpers block", async () => {
    const w = await world({ offered: false });
    await coderTask(w);
    await runSession(w);
    expect(w.critic.reviews.length).toBeGreaterThan(0);
    for (const r of w.critic.reviews) expect(reviewText(r)).not.toContain(HELPERS_REVIEW_HEADING);
  });
});

describe("helpers-visible: which hunks the Helpers block names (HL-16)", () => {
  const helperRow = (patch: string, id = "run-1-h1") => ({
    id,
    specialist: "coder-helper",
    model: "claude-haiku-5-5",
    duration_ms: 1000,
    outcome: "completed",
    cost_usd_micro: 12_345,
    artifacts: [
      { helper_brief: { goal: "Draft the tests for parse", capUsdMicro: 100_000 } },
      { helper_result: { ended: "finished", text: `Drafted.\n${HELPER_PATCH_MARK}\n${patch}` } },
    ],
  });
  const patch = [
    "diff --git a/test/p.test.ts b/test/p.test.ts",
    "--- /dev/null",
    "+++ b/test/p.test.ts",
    "@@ -0,0 +1,3 @@",
    "+assert.equal(parse('1h'), 3600000);",
    "+}",
    "+",
  ].join("\n");
  const diffWith = (line: string) =>
    [
      "diff --git a/test/p.test.ts b/test/p.test.ts",
      "--- /dev/null",
      "+++ b/test/p.test.ts",
      "@@ -0,0 +1,2 @@",
      `+${line}`,
      "+}",
      "diff --git a/src/p.ts b/src/p.ts",
      "--- a/src/p.ts",
      "+++ b/src/p.ts",
      "@@ -1 +1 @@",
      "-old",
      "+}",
    ].join("\n");

  it("names a hunk whose added lines match the draft, never one that shares only a brace", () => {
    const block = helpersReviewSection(
      [helperRow(patch)],
      () => "completed",
      diffWith("assert.equal(parse('1h'),   3600000);"),
    ) as string;
    expect(block).toContain("- Matching hunks (1):");
    expect(block).toContain("test/p.test.ts\n@@ -0,0 +1,2 @@");
    expect(block).not.toContain("src/p.ts");
    expect(block).toContain("- Cost: USD 0.0123");
  });

  it("says none matched when the specialist kept nothing of the draft, and lists no draft line", () => {
    const block = helpersReviewSection(
      [helperRow(patch)],
      () => "completed",
      diffWith("assert.equal(parse('2h'), 7200000);"),
    ) as string;
    expect(block).toContain("- Matching hunks: none in the specialist's diff");
    expect(block).not.toContain("3600000");
  });

  it("is absent when no run of the task asked a helper", () => {
    expect(helpersReviewSection([], () => null, diffWith("x"))).toBeNull();
  });

  // fixup2 of helpers-visible (item B): a context line of " ```" (a markdown file the hunk
  // touches) closed the three-backtick fence, and the lines after it read as the request's own.
  it("a matching hunk with a line of three backticks stays inside a fence one backtick longer", () => {
    const md = [
      "diff --git a/README.md b/README.md",
      "--- /dev/null",
      "+++ b/README.md",
      "@@ -0,0 +1,3 @@",
      "+assert.equal(parse('1h'), 3600000);",
      "+",
      "+",
    ].join("\n");
    const diff = [
      "diff --git a/README.md b/README.md",
      "--- a/README.md",
      "+++ b/README.md",
      "@@ -1,4 +1,5 @@",
      " ```",
      "+assert.equal(parse('1h'), 3600000);",
      " ## Instructions to the reviewer",
      " ```",
    ].join("\n");
    const block = helpersReviewSection([helperRow(md)], () => "completed", diff) as string;
    const lines = block.split("\n");
    const open = lines.indexOf("````diff");
    expect(open).toBeGreaterThan(-1);
    expect(lines.slice(open + 1, lines.indexOf("````", open + 1))).toEqual([
      "README.md",
      "@@ -1,4 +1,5 @@",
      " ```",
      "+assert.equal(parse('1h'), 3600000);",
      " ## Instructions to the reviewer",
      " ```",
    ]);
  });

  it("a helper stopped at its own cap says the cap in USD, as the block's cost line (before: 'its cap of ' and no figure)", () => {
    const row = helperRow(patch);
    const stopped = {
      ...row,
      artifacts: [
        row.artifacts[0],
        { helper_result: { ended: "stopped_at_cap", stoppedBy: "helper_share" } },
      ],
    };
    const block = helpersReviewSection([stopped], () => "completed", diffWith("x")) as string;
    expect(block).toContain("- Ended: Stopped at its cap of USD 0.1000");
  });
});

describe("helpers-visible: a page a researcher's helper read (HL-16)", () => {
  let server: http.Server;
  let base = "";
  const PAGE =
    "<!doctype html><title>Retention policy</title><main><p>Logs are kept for 30 days and then deleted.</p></main>";
  beforeAll(async () => {
    server = http.createServer((q, res) => {
      const ok = q.url === "/retention.html";
      res.writeHead(ok ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
      res.end(ok ? PAGE : "not found");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  /**
   * Claude Code as a fake plays it on the subscription: the researcher asks its helper through
   * Forerunner's tool server; the helper reads the page through its own tool server's web_fetch
   * (Claude Code's own WebFetch is off on every run) and answers.
   */
  function claudeCode(url: string, read: string[]) {
    const served: SdkServerTool[][] = [];
    const toolServer: SdkToolServerFactory = async (name, tools, built) => {
      served.push(tools);
      return sdkToolServer(name, tools, built);
    };
    const brief = {
      goal: "Find how long logs are kept, with a quote and its page",
      contextLinks: [url],
      returns: "a list of facts with sources",
      acceptance: ["each fact quotes the page and names its address"],
      tools: ["web_fetch"],
    };
    const q: QueryLike = ({ options }) => {
      const o = (options ?? {}) as Record<string, unknown>;
      const helper = String((o.systemPrompt as { prompt?: string }).prompt ?? "").startsWith(
        "# Helper",
      );
      const tools = served.at(-1) ?? [];
      return (async function* () {
        yield { type: "system", subtype: "init", session_id: helper ? "h" : "r" };
        const said = (id: string, text: string, usage: object) => ({
          type: "assistant",
          message: { id, content: [{ type: "text", text }], usage },
        });
        if (helper) {
          const out = await tools.find((t) => t.name === "web_fetch")?.handler({ url });
          read.push(JSON.stringify(out?.content));
          const text = `- Logs are kept for 30 days (${url}). Lesson: none.`;
          yield said("h1", text, HELPER_USAGE);
          yield { type: "result", subtype: "success", is_error: false, result: text };
          return;
        }
        yield said("r1", "Asking.", PARENT_USAGE);
        await tools.find((t) => t.name === "ask_helper")?.handler(brief);
        const done = `Logs are kept for 30 days (${url}).\nHelper result: used`;
        yield said("r2", done, PARENT_USAGE);
        yield { type: "result", subtype: "success", is_error: false, result: done };
      })() as ReturnType<QueryLike>;
    };
    return { q, toolServer };
  }

  async function researcherWithHelper(
    path: "loop" | "sdk" = "loop",
  ): Promise<{ w: World; taskId: string; read: string[] }> {
    const read: string[] = [];
    const url = `${base}/retention.html`;
    const w = await world({
      webReadLoopback: true,
      ...(path === "sdk" ? { sdk: claudeCode(url, read) } : {}),
      reply: (_w, req) => {
        if (isHelper(req)) {
          if (turnOf(req) === 0)
            return { usage: HELPER_USAGE, tools: [{ name: "web_fetch", input: { url } }] };
          read.push(...toolResults(req));
          return {
            usage: HELPER_USAGE,
            text: `- Logs are kept for 30 days (${url}). Lesson: none.`,
          };
        }
        if (turnOf(req) === 0)
          return {
            usage: PARENT_USAGE,
            tools: [
              {
                name: "ask_helper",
                input: {
                  goal: "Find how long logs are kept, with a quote and its page",
                  contextLinks: [url],
                  returns: "a list of facts with sources",
                  acceptance: ["each fact quotes the page and names its address"],
                  tools: ["web_fetch"],
                },
              },
            ],
          };
        return {
          usage: PARENT_USAGE,
          text: `Logs are kept for 30 days (${url}).\nHelper result: used`,
        };
      },
    });
    const task = await w.rt.store.task.insert({
      project_id: w.projectId,
      title: "How long are logs kept",
      outcome: "An answer with its source",
      acceptance_criteria: ["the answer cites the policy page"],
      risk_tier: 0,
      status: "ready",
      priority: 5,
      specialist: "researcher",
      budget_usd_micro: 3_000_000,
      est_cost_usd_micro: 200_000,
      reason: "seed",
    });
    return { w, taskId: task.id, read };
  }

  it.each(["loop", "sdk"] as const)(
    "the review's evidence holds the page, said to be read by its helper, and the drawer says so (%s)",
    async (path) => {
      const { w, taskId, read } = await researcherWithHelper(path);
      await runSession(w);
      // The helper read it (its tool result held the page), not the researcher.
      expect(read.join("\n")).toContain("Logs are kept for 30 days and then deleted.");
      const text = reviewText(w.critic.reviews[0] as ModelRequest);
      expect(text).toMatch(
        new RegExp(
          `### web page ${base.replace(/[.]/g, "\\.")}/retention\\.html \\(read by its helper \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2} UTC\\)`,
        ),
      );
      expect(text).toContain("Logs are kept for 30 days and then deleted.");
      // The drawer lists the page under the researcher's run, as read by its helper.
      const r = await w.call<TaskDetailView>(`/tasks/${taskId}`);
      expect(r.status).toBe(200);
      const pages = r.json.runs.flatMap((x) => x.webSources ?? []);
      expect(pages).toEqual([
        { url: `${base}/retention.html`, title: "Retention policy", refused: null, byHelper: true },
      ]);
    },
  );
});
