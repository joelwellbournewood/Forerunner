import { isForerunnerError, join } from "@forerunner/platform";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { ToolSpec } from "../src/agent/tools.ts";
import {
  HELPER_NO_CONTAINER_LINE,
  HELPER_NO_HOST_COMMANDS_LINE,
  HelperBriefInputSchema,
  renderHelperBrief,
  validateHelperBrief,
} from "../src/brief.ts";
import type { RunContext } from "../src/enforcement/hooks.ts";
import { AutoApprove } from "../src/enforcement/ports.ts";
import { HELPER_SHARE, HELPERS_PER_RUN } from "../src/helpers/limits.ts";
import {
  ASK_HELPER_TOOL,
  HELPER_NEVER,
  HELPER_TOOLS,
  heldThrough,
  helperMayCall,
  helperToolsFor,
  neverForHelper,
} from "../src/helpers/tools.ts";
import { MERGE_PR_TOOL } from "../src/loop/merge.ts";
import { ASK_PERSON_TOOL } from "../src/session/person-questions.ts";
import { USE_SKILL_TOOL } from "../src/skills/tool.ts";
import { budget, echoTool, harness, issue, readFileTool, writeTool } from "./helpers.ts";

/**
 * helpers-core (HL-1, HL-3, HL-7; ADR 0125): the helper's token, its closed tool list, the hooks'
 * second check, the helper brief and the budget's link from a helper to its parent run.
 */

function ctx(h: ReturnType<typeof harness>, token = issue(h), over: Partial<RunContext> = {}) {
  return {
    token,
    budget: budget("sess-1", 5_000_000, h.clock),
    signal: new AbortController().signal,
    runDeadlineMs: h.clock.now() + 60_000,
    phase: "work",
    model: "fake-haiku",
    provider: "fake",
    billingSourceId: "bs-1",
    approvals: new Set(),
    ...over,
  } satisfies RunContext;
}

const pushFiles: ToolSpec<{ path: string }> = {
  name: "github__push_files",
  description: "push files through a connector",
  schema: z.object({ path: z.string() }),
  // A bridged verb whose class reads as routine: the class cannot tell it from a draft.
  actionClass: "routine_reversible",
  risk: "low",
  async execute() {
    return { content: "pushed" };
  },
};

const emailDraft: ToolSpec<{ to: string }> = {
  name: "email_draft",
  description: "draft an email",
  schema: z.object({ to: z.string() }),
  actionClass: "read",
  risk: "low",
  async execute() {
    return { content: "drafted" };
  },
};

describe("helpers-core: the closed tool list (HL-1, HL-7)", () => {
  it("names the shared tools by their own constants", () => {
    expect(USE_SKILL_TOOL).toBe("use_skill");
    expect(ASK_PERSON_TOOL).toBe("ask_person");
    expect(MERGE_PR_TOOL).toBe("merge_pr");
    expect(HELPER_TOOLS.has(USE_SKILL_TOOL)).toBe(true);
    expect(HELPER_NEVER.has(ASK_PERSON_TOOL)).toBe(true);
    expect(HELPER_NEVER.has(MERGE_PR_TOOL)).toBe(true);
    expect(HELPER_NEVER.has(ASK_HELPER_TOOL)).toBe(true);
    for (const t of HELPER_NEVER) expect(HELPER_TOOLS.has(t)).toBe(false);
    expect(HELPER_SHARE).toBe(0.25);
    expect(HELPERS_PER_RUN).toBe(4);
  });

  it("never gives a helper a GitHub write, the browser, email, the person, a helper or Claude Code's shell", () => {
    for (const name of [
      "push_files",
      "github__push_files",
      "mcp_github_create_pull_request",
      "create_or_update_file",
      "browser_click",
      "browser_type",
      "email_send",
      "email_draft",
      "ask_person",
      "ask_helper",
      "merge_pr",
      "cc:Bash",
      "cc:Task",
      "cc:Agent",
      "cc:WebFetch",
      "cc:Skill",
    ])
      expect(neverForHelper(name), name).toBe(true);
    for (const name of ["read_file", "write_file", "run_command", "cc:Read", "web_fetch"])
      expect(neverForHelper(name), name).toBe(false);
  });

  it("finds a tool in its parent's form, through the Claude Code equivalents", () => {
    expect(heldThrough("read_file", ["cc:Read", "cc:Bash"])).toEqual(["cc:Read"]);
    expect(heldThrough("cc:Read", ["read_file"])).toEqual(["read_file"]);
    expect(heldThrough("run_command", ["cc:Bash"])).toEqual(["run_command"]);
    expect(heldThrough("cc:Bash", ["run_command"])).toEqual(["run_command"]);
    expect(heldThrough("web_fetch", ["cc:WebFetch"])).toEqual([]);
    expect(heldThrough("web_fetch", ["web_fetch"])).toEqual(["web_fetch"]);
    expect(heldThrough("write_file", ["read_file"])).toEqual([]);
  });

  it("cuts a brief's tools to the closed list and the parent's, saying each one it drops", () => {
    const parentTools = [
      "read_file",
      "write_file",
      "run_command",
      "web_fetch",
      "github__push_files",
      "browser_click",
      "email_draft",
      "merge_pr",
      "github__list_issues",
    ];
    const classOf = (n: string) => (n === "github__list_issues" ? "read" : "routine_reversible");
    const r = helperToolsFor({
      requested: [
        "read_file",
        "write_file",
        "run_command",
        "github__push_files",
        "browser_click",
        "email_draft",
        "merge_pr",
        "github__list_issues",
        "web_search",
      ],
      parentTools,
      drafts: true,
      commands: false,
      classOf,
    });
    expect(r.tools).toEqual(["github__list_issues", "read_file", "write_file"]);
    expect(r.dropped).toEqual([
      { name: "run_command", why: "no_commands" },
      { name: "github__push_files", why: "never" },
      { name: "browser_click", why: "never" },
      { name: "email_draft", why: "never" },
      { name: "merge_pr", why: "never" },
      { name: "web_search", why: "not_held" },
    ]);
    // The reviewer writes no file: no drafting, said once.
    const reviewer = helperToolsFor({
      requested: ["read_file", "write_file"],
      parentTools,
      drafts: false,
      commands: true,
      classOf,
    });
    expect(reviewer.tools).toEqual(["read_file"]);
    expect(reviewer.dropped).toEqual([{ name: "write_file", why: "no_drafts" }]);
    // No tools named: the read tools the parent holds, nothing said.
    const plain = helperToolsFor({
      requested: undefined,
      parentTools: ["cc:Read", "cc:Grep", "cc:Write", "cc:Bash", "web_fetch"],
      drafts: true,
      commands: true,
      classOf,
    });
    expect(plain.tools).toEqual(["cc:Grep", "cc:Read", "web_fetch"]);
    expect(plain.dropped).toEqual([]);
  });
});

describe("helpers-core: the helper's token (HL-1)", () => {
  it("a token issued without a role is a task's; the role is signed", () => {
    const h = harness();
    const t = issue(h);
    expect(t.claims.role).toBe("task");
    const child = h.tokens.derive(t, {
      runId: "helper-1",
      role: "helper",
      allowedTools: ["read_file"],
    });
    expect(child.claims.role).toBe("helper");
    const forged = { ...child, claims: { ...child.claims, role: "task" as const } };
    expect(() => h.tokens.verify(forged, h.clock.now())).toThrow(/signature invalid/);
  });

  it("a helper never inherits its parent's tools, folders or secrets", () => {
    const h = harness();
    const root = join(process.cwd(), "wt");
    const parent = issue(h, {
      runId: "run-1",
      taskId: "task-1",
      depth: 1,
      allowedTools: ["read_file", "write_file", "github__push_files", "merge_pr", "ask_helper"],
      allowedPaths: [root, join(process.cwd(), "helpers", "run-1")],
      grantedSecrets: ["github_token"],
    });
    expect(() => h.tokens.derive(parent, { runId: "helper-1", role: "helper" })).toThrow(
      /names its tools/,
    );
    const child = h.tokens.derive(parent, {
      runId: "helper-1",
      role: "helper",
      allowedTools: ["read_file", "write_file", "github__push_files", "merge_pr", "ask_helper"],
    });
    expect(child.claims.allowedTools).toEqual(["read_file", "write_file"]);
    expect(child.claims.allowedPaths).toEqual([]);
    expect(child.claims.grantedSecrets).toEqual([]);
    expect(child.claims.allowedSkills).toEqual([]);
    expect(child.claims.taskId).toBe("task-1");
    expect(child.claims.depth).toBe(2);
    // Its copy only, inside the parent's helpers folder; the parent's own folder is dropped
    // when asked, and a path outside every parent root never kept.
    const copy = join(process.cwd(), "helpers", "run-1", "helper-1");
    const scoped = h.tokens.derive(parent, {
      runId: "helper-1",
      role: "helper",
      allowedTools: ["read_file"],
      allowedPaths: [copy, join(process.cwd(), "elsewhere")],
    });
    expect(scoped.claims.allowedPaths).toEqual([copy]);
  });

  it("keeps a bridged tool only when the runtime decided its class is read, and never a write", () => {
    const h = harness();
    const parent = issue(h, {
      depth: 1,
      allowedTools: ["github__list_issues", "github__create_pull_request", "browser_click"],
    });
    const child = h.tokens.derive(parent, {
      runId: "helper-1",
      role: "helper",
      allowedTools: ["github__list_issues", "github__create_pull_request", "browser_click"],
      readTools: ["github__list_issues", "github__create_pull_request", "browser_click"],
    });
    expect(child.claims.allowedTools).toEqual(["github__list_issues"]);
    const without = h.tokens.derive(parent, {
      runId: "helper-2",
      role: "helper",
      allowedTools: ["github__list_issues"],
    });
    expect(without.claims.allowedTools).toEqual([]);
  });

  it("holds a subscription parent's read tool in the parent's form only", () => {
    const h = harness();
    const parent = issue(h, { depth: 1, allowedTools: ["cc:Read", "cc:Bash", "cc:WebFetch"] });
    const child = h.tokens.derive(parent, {
      runId: "helper-1",
      role: "helper",
      allowedTools: ["cc:Read", "read_file", "cc:Bash", "cc:WebFetch", "web_fetch", "run_command"],
    });
    // run_command is held through cc:Bash (served on the helper's own lease); never cc:Bash or
    // Claude Code's page reader; read_file is not the parent's form.
    expect(child.claims.allowedTools).toEqual(["cc:Read", "run_command"]);
  });

  it("keeps a named skill only when the parent holds it", () => {
    const h = harness();
    const parent = issue(h, {
      depth: 1,
      allowedTools: ["use_skill"],
      allowedSkills: ["tests@1a2b3c4", "docs@1a2b3c4"],
    });
    const child = h.tokens.derive(parent, {
      runId: "helper-1",
      role: "helper",
      allowedTools: ["use_skill"],
      allowedSkills: ["tests@5e6f7a8", "other@1a2b3c4"],
    });
    expect(child.claims.allowedSkills).toEqual(["tests@5e6f7a8"]);
  });

  it("a helper cannot start a helper: depth never passes the maximum", () => {
    const h = harness();
    const session = issue(h, { depth: 0, maxDepth: 2, allowedTools: ["read_file", "ask_helper"] });
    const run = h.tokens.derive(session, { runId: "run-1" });
    expect(run.claims.depth).toBe(1);
    const helper = h.tokens.derive(run, {
      runId: "helper-1",
      role: "helper",
      allowedTools: ["read_file", "ask_helper"],
    });
    expect(helper.claims.depth).toBe(2);
    expect(helper.claims.allowedTools).toEqual(["read_file"]);
    try {
      h.tokens.derive(helper, { runId: "helper-2", allowedTools: ["read_file"] });
      throw new Error("should have thrown");
    } catch (e) {
      expect(isForerunnerError(e, "depth_exceeded")).toBe(true);
    }
  });
});

describe("helpers-core: the hooks' second check (HL-1, HL-7)", () => {
  it("refuses a helper a tool outside the closed list even when its token names it, with no approval request", async () => {
    const h = harness();
    // A token minted by hand (never by derive) that names a push: the hooks still refuse it.
    const token = h.tokens.issue({
      ...issue(h).claims,
      runId: "helper-1",
      role: "helper",
      depth: 2,
      allowedTools: ["github__push_files", "email_draft", "read_file"],
    });
    const c = ctx(h, token);
    await expect(h.hooks.beforeToolCall(c, pushFiles, { path: "a" })).rejects.toMatchObject({
      code: "helper_not_allowed",
    });
    await expect(h.hooks.beforeToolCall(c, emailDraft, { to: "a" })).rejects.toMatchObject({
      code: "helper_not_allowed",
    });
    expect(h.approvals.requests).toHaveLength(0);
    expect(h.audit.entries.at(-1)?.deniedReason).toContain("helper_not_allowed");
    // A task's run with the same token shape is not refused by this check.
    const task = issue(h, { allowedTools: ["github__push_files"] });
    expect((await h.hooks.beforeToolCall(ctx(h, task), pushFiles, { path: "a" })).allowed).toBe(
      true,
    );
  });

  it("a helper never asks for approval: Advisor's draft is refused helper_cannot_ask", async () => {
    const h = harness({ approvals: new AutoApprove("approved") });
    const root = join(process.cwd(), "helpers", "run-1", "helper-1");
    const token = h.tokens.issue({
      ...issue(h).claims,
      runId: "helper-1",
      role: "helper",
      depth: 2,
      autonomy: 0,
      allowedTools: ["write_file", "read_file", "echo"],
      allowedPaths: [root],
    });
    const c = ctx(h, token);
    await expect(
      h.hooks.beforeToolCall(c, writeTool, { path: join(root, "a.py"), text: "x" }),
    ).rejects.toMatchObject({ code: "helper_cannot_ask" });
    expect(h.approvals.requests).toHaveLength(0);
    // Reads still run at Advisor.
    expect(
      (await h.hooks.beforeToolCall(c, readFileTool, { path: join(root, "a.py") })).allowed,
    ).toBe(true);
    expect((await h.hooks.beforeToolCall(c, echoTool, { text: "x" })).allowed).toBe(true);
  });

  it("ask_helper is a read: it runs at every autonomy level with no approval request", async () => {
    const askHelper: ToolSpec<{ goal?: string }> = {
      name: ASK_HELPER_TOOL,
      description: "ask a helper",
      schema: z.object({ goal: z.string().optional() }),
      actionClass: "read",
      risk: "low",
      async execute() {
        return { content: "ok" };
      },
    };
    for (const autonomy of [0, 1, 2, 3, 4] as const) {
      const h = harness();
      const c = ctx(h, issue(h, { allowedTools: [ASK_HELPER_TOOL], autonomy }));
      expect((await h.hooks.beforeToolCall(c, askHelper, {})).allowed).toBe(true);
      expect(h.approvals.requests).toHaveLength(0);
    }
  });

  it("helperMayCall: the closed list, or a read outside it that is never a write", () => {
    expect(helperMayCall({ name: "read_file", actionClass: "read" })).toBe(true);
    expect(helperMayCall({ name: "write_file", actionClass: "routine_reversible" })).toBe(true);
    expect(helperMayCall({ name: "github__list_issues", actionClass: "read" })).toBe(true);
    expect(helperMayCall({ name: "github__list_issues", actionClass: "routine_reversible" })).toBe(
      false,
    );
    expect(helperMayCall({ name: "email_draft", actionClass: "read" })).toBe(false);
    expect(helperMayCall({ name: "ask_helper", actionClass: "read" })).toBe(false);
  });
});

describe("helpers-core: the helper brief (HL-3)", () => {
  const good = {
    goal: "Draft pytest tests for slugify() covering empty and unicode input",
    contextLinks: ["src/slug.py", "slugify"],
    returns: "a patch adding tests/test_slug.py",
    acceptance: ["pytest tests/test_slug.py passes"],
  };

  it("refuses a brief missing a field, naming each one", () => {
    for (const [drop, field] of [
      ["returns", "returns"],
      ["contextLinks", "contextLinks"],
      ["acceptance", "acceptance"],
      ["goal", "goal"],
    ] as const) {
      const b: Record<string, unknown> = { ...good };
      delete b[drop];
      try {
        validateHelperBrief(b);
        throw new Error("should have thrown");
      } catch (e) {
        expect(isForerunnerError(e, "brief_incomplete"), drop).toBe(true);
        expect((e as { details: { fields: string[] } }).details.fields).toEqual([field]);
      }
    }
    try {
      validateHelperBrief({ ...good, tier: "same" });
      throw new Error("should have thrown");
    } catch (e) {
      expect(isForerunnerError(e, "brief_incomplete")).toBe(true);
      expect((e as { details: { fields: string[] } }).details.fields).toEqual(["why"]);
    }
    expect(() => validateHelperBrief({ ...good, budgetShare: 0.5 })).toThrow(/at most 0.25/);
    expect(validateHelperBrief(good).tier).toBe("cheaper");
    expect(validateHelperBrief({ ...good, tier: "same", why: "the parser is subtle" }).tier).toBe(
      "same",
    );
  });

  it("the tool's input schema says each field to the model in these words", () => {
    const shape = HelperBriefInputSchema.shape;
    expect(Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, v.description]))).toEqual({
      goal: "What done looks like, in at least 20 characters.",
      contextLinks: "At least one file path, symbol or URL the helper starts from.",
      returns:
        "What to hand back, in at least 10 characters: 'a patch of <files>', 'a list of facts with sources', 'test output of <command>' or 'a section of text'.",
      acceptance: "At least one check the result must pass.",
      tools: "Tools the helper needs (default: read tools only); only some of yours are allowed.",
      skills: "Skills the helper may use (default: none); only some of yours are allowed.",
      tier: "'cheaper' (default): a cheaper model; 'same': your model, with a why.",
      why: "Why the helper needs your model (tier 'same' only).",
      budgetShare: "Share of what your run has left that the helper may spend, at most 0.25.",
    });
  });

  it("renders the brief the helper reads, with its copy's time and what it may do", () => {
    const b = validateHelperBrief(good);
    expect(
      renderHelperBrief(b, {
        snapshotAt: "2026-12-07T10:00:00.000Z",
        noCommands: HELPER_NO_CONTAINER_LINE,
        skills: [],
        drafts: true,
      }),
    ).toBe(
      [
        "# Helper brief",
        "## Goal",
        "Draft pytest tests for slugify() covering empty and unicode input",
        "## Context",
        "- src/slug.py",
        "- slugify",
        "## Return",
        "a patch adding tests/test_slug.py",
        "## Acceptance checks",
        "1. pytest tests/test_slug.py passes",
        "## Your copy",
        "- Your working folder is your own copy of the project, taken at 2026-12-07T10:00:00.000Z; nothing you change there reaches the project. Your parent decides what to use.",
        "- You may draft files in your copy; your changes are handed back as a patch.",
        "- You cannot run commands here: this computer has no container sandbox. Read, research and draft only.",
        "## Evidence",
        "- Give each fact you return its source: the file's path in your copy (with the line when it matters) or the web page's address. Your parent's work is reviewed against the files and pages that were read; a fact without its source counts as unsourced.",
        "## Skills you may use",
        "none",
      ].join("\n"),
    );
    const reviewer = renderHelperBrief(b, {
      snapshotAt: "2026-12-07T10:00:00.000Z",
      noCommands: HELPER_NO_HOST_COMMANDS_LINE,
      skills: [],
      drafts: false,
    });
    expect(reviewer).toContain("- You write no file: hand back what you found as text.");
    expect(reviewer).toContain(
      "- You cannot run commands here: Claude Code may not run commands on this computer. Read, research and draft only.",
    );
  });
});

describe("helpers-core: a helper's spend counts toward its parent run (HL-4)", () => {
  it("links a helper to its parent: the parent run's spend includes the helper's", () => {
    const b = budget("sess-1", 5_000_000);
    b.record("run-1", 1000);
    b.linkHelper("helper-1", "run-1");
    expect(b.helperParentOf("helper-1")).toBe("run-1");
    b.record("helper-1", 300);
    expect(b.spentByRunId("helper-1")).toBe(300);
    expect(b.spentByRunId("run-1")).toBe(1300);
    expect(b.snapshot().sessionSpentUsdMicro).toBe(1300);
    expect(() => b.linkHelper("run-1", "run-1")).toThrow();
  });
});
