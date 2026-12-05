import type { z } from "zod";
import type { ActionClass } from "../enforcement/autonomy.ts";
import type { ContentSource } from "../injection/scan.ts";
import type { ToolDefinition } from "../provider/types.ts";

/**
 * A tool as the runtime sees it: typed input, an action class for autonomy decisions, which
 * input fields are paths or URLs (checked against the token), and whether its output is
 * untrusted (wrapped as data and scanned for injection).
 */
export interface ToolExecutionContext {
  runId: string;
  sessionId: string;
  agentId: string;
  humanId: string;
  projectId?: string;
  taskId?: string;
  /** Roots the token allows; tools must stay inside. */
  allowedPaths: readonly string[];
  signal: AbortSignal;
  /** Working directory for this run (the task worktree), if any. */
  cwd?: string;
  /**
   * The hooks' approval key for this call (`ToolCallDecision.approvalKey`: the SHA-256 of the
   * parsed input before secret references were resolved). A tool that asks a human itself
   * passes it on, so it matches the hooks' row instead of hashing the resolved input.
   */
  approvalKey?: string;
  /**
   * The hooks' display copy of this call's input (`ToolCallDecision.approvalInput`: secret
   * references unresolved). A tool that files an approval card itself shows this, never the
   * input it executes with, which carries resolved secret values.
   */
  approvalInput?: unknown;
}

export interface ToolResult {
  content: string;
  isError?: boolean;
  /** Set when the content came from outside (web, mail, files by others). */
  untrusted?: { source: ContentSource; origin?: string };
  costUsdMicro?: number;
  artifacts?: Record<string, unknown>;
  /**
   * The run's work is done: the loop makes no further model call after this turn's tool
   * results and the run completes. Ignored on an error result. Set by the critic's
   * `submit_review` at effort max (ADR 0028 amendment of 2026-10-26), so no closing call priced
   * at a full output cap follows the verdict.
   */
  endRun?: boolean;
}

export interface ToolSpec<I = unknown> {
  name: string;
  description: string;
  schema: z.ZodType<I>;
  actionClass: ActionClass;
  /** Risk shown on approval cards. */
  risk: "low" | "medium" | "high";
  /** Dotted input field names that hold filesystem paths; each must be inside allowedPaths. */
  pathFields?: string[];
  /** Dotted input field names that hold URLs or hostnames; each must match allowedDomains. */
  domainFields?: string[];
  /** Per-call wall-clock limit. */
  timeoutMs?: number;
  /**
   * Who confirms this tool with the human. `hooks` (the default): the autonomy table decides
   * per call and the hooks file the approval request. `registry`: the tool is a command of
   * the command registry, whose executor confirms by risk itself (the change card is the
   * approval: a yes for medium risk, the paired device for high, ADR 0030), so the hooks run
   * every other check (token, kill state, allowlist, schema, paths, domains, secrets) but
   * file no second request. Set by `CommandLoop.tools` on the conversation agent's model
   * path; a tool that is not a registry command keeps the hooks' always-human rule.
   */
  gate?: "hooks" | "registry";
  /**
   * skills-run (SK-2, ADR 0124): the tool's own check against the run's verified claims, run
   * by the hooks after the allowlist, schema, path and domain checks and before autonomy; a
   * refusal is a denial like theirs (an audit row, a `tool_denied` event with the code). It
   * can only refuse: it never widens what the checks above decided.
   */
  admit?(
    input: I,
    claims: import("../enforcement/token.ts").CapabilityClaims,
  ): Promise<{ code: import("@forerunner/platform").ErrorCode; message: string } | null>;
  execute(input: I, ctx: ToolExecutionContext): Promise<ToolResult>;
}

export class ToolRegistry {
  private tools = new Map<string, ToolSpec>();

  register<I>(spec: ToolSpec<I>): this {
    if (this.tools.has(spec.name)) throw new Error(`tool already registered: ${spec.name}`);
    this.tools.set(spec.name, spec as ToolSpec);
    return this;
  }

  get(name: string): ToolSpec | undefined {
    return this.tools.get(name);
  }

  names(): string[] {
    return [...this.tools.keys()].sort();
  }

  /** Provider-facing definitions for the subset a token allows. */
  definitions(
    allowed: readonly string[],
    toJsonSchema: (schema: z.ZodType) => Record<string, unknown>,
  ): ToolDefinition[] {
    const defs: ToolDefinition[] = [];
    for (const name of allowed) {
      const t = this.tools.get(name);
      if (!t) continue;
      defs.push({ name: t.name, description: t.description, input_schema: toJsonSchema(t.schema) });
    }
    return defs;
  }
}

export function getPath(obj: unknown, dotted: string): unknown {
  let cur: unknown = obj;
  for (const part of dotted.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}
