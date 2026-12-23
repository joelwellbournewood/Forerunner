import { type Clock, SimulatedClock } from "@forerunner/platform";
import type { SessionRow } from "@forerunner/state";
import { removeFolder } from "@forerunner/testenv/test-tmp";
import { z } from "zod";
import type { RunPricing } from "../src/agent/loop.ts";
import { ToolRegistry, type ToolSpec } from "../src/agent/tools.ts";
import type { RuntimeApp } from "../src/daemon/compose.ts";
import { SessionBudget } from "../src/enforcement/budget.ts";
import { EnforcementHooks, type HookDeps } from "../src/enforcement/hooks.ts";
import { KillSwitch } from "../src/enforcement/killswitch.ts";
import {
  AllowAllCaps,
  AutoApprove,
  MemoryAudit,
  MemoryLedger,
  NoSecrets,
} from "../src/enforcement/ports.ts";
import { type CapabilityClaims, type SignedToken, TokenIssuer } from "../src/enforcement/token.ts";
import type {
  ModelProvider,
  ModelRef,
  ModelRequest,
  ModelResponse,
  StreamEvent,
  Usage,
} from "../src/provider/types.ts";
import { collectStream } from "../src/provider/types.ts";

/** Minimal scripted provider used until testenv's FakeProvider lands; emits a stream per reply. */
export interface ScriptReply {
  text?: string;
  tools?: { name: string; input: Record<string, unknown> }[];
  usage?: Partial<Usage>;
  ttftMs?: number;
  /** Time to the end of the content; the remainder after `ttftMs` is slept before message_end. */
  totalMs?: number;
  error?: string;
  /** Events yielded after the text, as a provider sends them (a server tool's blocks, 'web-search'). */
  events?: StreamEvent[];
}

export class ScriptedProvider implements ModelProvider {
  readonly name = "fake";
  readonly calls: ModelRequest[] = [];
  private i = 0;
  /**
   * `replies`: the answers in order (the last one repeats), or (skills-agents,
   * W8j-skdoc-apikeytest) a function that answers each request as it reads it.
   */
  constructor(
    private readonly replies: ScriptReply[] | ((req: ModelRequest, n: number) => ScriptReply),
    private readonly clock: Clock,
  ) {}
  async listModels(): Promise<ModelRef[]> {
    return [{ provider: "fake", id: "fake-haiku", tier: "haiku" }];
  }
  countTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }
  async *stream(req: ModelRequest): AsyncIterable<StreamEvent> {
    this.calls.push({ ...req, messages: structuredClone(req.messages) });
    const r =
      typeof this.replies === "function"
        ? this.replies(req, this.i)
        : (this.replies[Math.min(this.i, this.replies.length - 1)] ?? { text: "" });
    this.i++;
    yield { type: "message_start", model: req.model };
    if (r.ttftMs) await this.clock.sleep(r.ttftMs, req.signal);
    if (r.error) {
      yield { type: "error", code: r.error, message: r.error, retryable: false };
      return;
    }
    if (r.text) {
      for (const chunk of r.text.match(/.{1,12}/gs) ?? []) {
        if (req.signal?.aborted) {
          yield { type: "error", code: "aborted", message: "aborted", retryable: false };
          return;
        }
        yield { type: "text_delta", text: chunk };
      }
    }
    for (const ev of r.events ?? []) yield ev;
    let n = 0;
    for (const t of r.tools ?? []) {
      const id = `tu_${this.i}_${n++}`;
      yield { type: "tool_use_start", id, name: t.name };
      yield { type: "tool_use_delta", id, partial_json: JSON.stringify(t.input) };
      yield { type: "tool_use_end", id, input: t.input };
    }
    if (r.totalMs !== undefined && r.totalMs > (r.ttftMs ?? 0)) {
      await this.clock.sleep(r.totalMs - (r.ttftMs ?? 0), req.signal);
    }
    yield {
      type: "message_end",
      stop_reason: r.tools?.length ? "tool_use" : "end_turn",
      usage: {
        input_tokens: r.usage?.input_tokens ?? this.countTokens(JSON.stringify(req.messages)),
        output_tokens:
          r.usage?.output_tokens ?? this.countTokens(r.text ?? "") + (r.tools?.length ?? 0) * 20,
        cache_read_input_tokens: r.usage?.cache_read_input_tokens ?? 0,
        cache_creation_input_tokens: r.usage?.cache_creation_input_tokens ?? 0,
      },
    };
  }
  async complete(req: ModelRequest): Promise<ModelResponse> {
    const t0 = this.clock.monotonic();
    return collectStream(
      this.stream(req),
      () => t0,
      () => this.clock.monotonic(),
    );
  }
}

export const flatPricing: RunPricing = {
  // 1 USD per 1M tokens in and out: 1 token = 1 micro-USD. Easy arithmetic in tests.
  estimate: (inTok, maxOut) => inTok + maxOut,
  cost: (u) => u.input_tokens + u.output_tokens,
};

export interface Harness {
  clock: SimulatedClock;
  tokens: TokenIssuer;
  kill: KillSwitch;
  hooks: EnforcementHooks;
  audit: MemoryAudit;
  ledger: MemoryLedger;
  approvals: AutoApprove;
  deps: HookDeps;
}

export function harness(overrides: Partial<HookDeps> = {}): Harness {
  const clock = new SimulatedClock("2026-03-02T09:00:00Z");
  const tokens = new TokenIssuer({ now: () => clock.now() });
  const kill = new KillSwitch(tokens);
  const audit = new MemoryAudit();
  const ledger = new MemoryLedger();
  const approvals = new AutoApprove("approved");
  const deps: HookDeps = {
    tokens,
    caps: new AllowAllCaps(),
    secrets: new NoSecrets(),
    kill,
    clock,
    ledger,
    audit,
    approvals,
    ...overrides,
  };
  return { clock, tokens, kill, hooks: new EnforcementHooks(deps), audit, ledger, approvals, deps };
}

export function issue(h: Harness, over: Partial<CapabilityClaims> = {}): SignedToken {
  return h.tokens.issue({
    runId: over.runId ?? "run-1",
    sessionId: over.sessionId ?? "sess-1",
    agentId: over.agentId ?? "alice",
    ownerHumanId: over.ownerHumanId ?? "j",
    projectId: over.projectId ?? "proj-1",
    taskId: over.taskId,
    allowedTools: over.allowedTools ?? ["echo", "read_file", "fetch"],
    allowedPaths: over.allowedPaths ?? [],
    allowedDomains: over.allowedDomains ?? [],
    grantedSecrets: over.grantedSecrets ?? [],
    budgetUsdMicro: over.budgetUsdMicro ?? 1_000_000,
    depth: over.depth ?? 0,
    maxDepth: over.maxDepth ?? 2,
    autonomy: over.autonomy ?? 2,
    planApproved: over.planApproved ?? false,
    expiresAt: over.expiresAt ?? new Date(h.clock.now() + 3_600_000).toISOString(),
    ...(over.allowedSkills ? { allowedSkills: over.allowedSkills } : {}),
  });
}

export function budget(
  sessionId = "sess-1",
  cap = 5_000_000,
  clock?: Clock,
  stepCap = 200,
): SessionBudget {
  return new SessionBudget({
    sessionId,
    budgetUsdMicro: cap,
    stepCap,
    deadlineMs: (clock?.now() ?? Date.now()) + 3_600_000,
    reserveShare: 0.2,
  });
}

export const echoTool: ToolSpec<{ text: string }> = {
  name: "echo",
  description: "echo text",
  schema: z.object({ text: z.string() }),
  actionClass: "read",
  risk: "low",
  async execute(input) {
    return { content: `echo:${input.text}` };
  },
};

export const readFileTool: ToolSpec<{ path: string }> = {
  name: "read_file",
  description: "read a file",
  schema: z.object({ path: z.string() }),
  actionClass: "read",
  risk: "low",
  pathFields: ["path"],
  async execute(input) {
    return { content: `contents of ${input.path}` };
  },
};

export const fetchTool: ToolSpec<{ url: string }> = {
  name: "fetch",
  description: "fetch a url",
  schema: z.object({ url: z.string() }),
  actionClass: "read",
  risk: "low",
  domainFields: ["url"],
  async execute(input) {
    return {
      content: `page at ${input.url}`,
      untrusted: { source: "web_page", origin: input.url },
    };
  },
};

export const writeTool: ToolSpec<{ path: string; text: string }> = {
  name: "write_file",
  description: "write a file in the worktree",
  schema: z.object({ path: z.string(), text: z.string() }),
  actionClass: "routine_reversible",
  risk: "low",
  pathFields: ["path"],
  async execute(input) {
    return { content: `wrote ${input.path}` };
  },
};

export const deleteRepoTool: ToolSpec<{ repo: string }> = {
  name: "delete_repo",
  description: "delete a repository",
  schema: z.object({ repo: z.string() }),
  actionClass: "destructive",
  risk: "high",
  async execute(input) {
    return { content: `deleted ${input.repo}` };
  },
};

export const secretTool: ToolSpec<{ token: string }> = {
  name: "use_secret",
  description: "uses a secret",
  schema: z.object({ token: z.string() }),
  actionClass: "read",
  risk: "low",
  async execute(input) {
    return { content: `used:${input.token}` };
  },
};

export function registry(): ToolRegistry {
  return new ToolRegistry()
    .register(echoTool)
    .register(readFileTool)
    .register(fetchTool)
    .register(writeTool)
    .register(deleteRepoTool)
    .register(secretTool);
}

/**
 * Polls `cond` on real timers (never the simulated clock) until it holds, for a run that must
 * have reached the provider before the test advances the clock. Throws after about 2 s.
 */
export async function until(cond: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (cond()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`timed out waiting for ${what}`);
}

const SESSION_ENDED = new Set(["completed", "stopped", "failed", "killed"]);

/** The project's work sessions, newest first (its conversation is a session too, and no work). */
export async function workSessions(rt: RuntimeApp, projectId: string): Promise<SessionRow[]> {
  const rows = await rt.store.session.list({ project_id: projectId } as never, { limit: 50 });
  return rows.filter((s) => s.summary !== "conversation");
}

/**
 * Waits in real time until the project has more than `before` work sessions and each has ended.
 * It waits for a state, never for a speed (validation.md; CI run 51153090544: a session of four
 * runs takes over 10 s on a busy Windows machine): it goes on while the session's steps, spend or
 * runs move, and fails when nothing moved for 45 s, saying what it saw. The test's own time limit
 * is the outer bound.
 */
export async function workSessionsEnded(
  rt: RuntimeApp,
  projectId: string,
  before = 0,
): Promise<SessionRow[]> {
  let seen = "";
  let movedAt = Date.now();
  for (;;) {
    const rows = await workSessions(rt, projectId);
    if (rows.length > before && rows.every((s) => SESSION_ENDED.has(s.status))) return rows;
    const runs = await Promise.all(rows.map((s) => rt.store.run.forSession(s.id)));
    const now = JSON.stringify(
      rows.map((s, i) => [s.status, s.version, runs[i]?.map((r) => [r.specialist, r.version])]),
    );
    if (now !== seen) [seen, movedAt] = [now, Date.now()];
    else if (Date.now() - movedAt > 45_000)
      throw new Error(`a session of project ${projectId} stands still: ${seen}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** The critic's tool name (`@forerunner/critic`'s SUBMIT_REVIEW_TOOL), kept here to avoid a cycle. */
const SUBMIT_REVIEW = "submit_review";

/**
 * Waits until no session of the agent runs and no planning call holds it, before a test closes
 * its composed daemon. A test's last check (a task done, a session counted) can pass while that
 * session still ends: its git work in the project's workspace. Closing the runtime does not wait
 * for it (the person's Quit, POST /shutdown, stops every run first; rt.close() does not), and on
 * Windows a folder a running git works in cannot be removed (Windows CI run 43804425585: EBUSY on
 * rmdir of the workspace in two continuation.test.ts cases), while the next daemon on the same
 * home would run a second git in the same .git. It watches the agent's own id only: the
 * schedules under other ids (memory consolidation, the monthly jobs) are the test's to wait on.
 * The same wait as monthly-jobs-wiring.test.ts's: on the scheduler, never a fixed sleep; after
 * 60 s it fails with what it waited for, and with what `seen` says it saw last (W8h-flake-win:
 * a case that waits here for a session's end, not only before a close, says where it stood).
 * 60 s, for a session of three tasks takes nearly 20 s on Windows CI (run 51330910603).
 */
export async function settleSessions(
  rt: {
    scheduler: { isActive(agentId: string): boolean; isHeld(agentId: string): boolean };
    agent: { id: string };
  },
  seen?: () => Promise<string>,
): Promise<void> {
  const end = Date.now() + 60_000;
  const busy = () => rt.scheduler.isActive(rt.agent.id) || rt.scheduler.isHeld(rt.agent.id);
  while (busy()) {
    if (Date.now() > end)
      throw new Error(
        `still waiting after 60 s for the session to end${seen ? ` (${await seen()})` : ""}`,
      );
    await new Promise((r) => setTimeout(r, 25));
  }
}

/**
 * Removes the homes a test made, after its daemons closed. removeFolder retries for the moment
 * a just-closed file is still held on Windows (antivirus, the search indexer), then says why it
 * could not; a home that still cannot be removed fails the test, because then something the
 * test started outlived rt.close() (how the EBUSY above was found).
 */
export function removeHomes(homes: string[]): void {
  const kept = homes.filter((h) => !removeFolder(h));
  if (kept.length > 0)
    throw new Error(`could not remove ${kept.length} test home(s): ${kept.join(", ")}`);
}

/**
 * F24 part B: the skills a review request quotes under "Skills the work must follow" (each a
 * `### name` line outside the fences of their texts), so a scripted review gives each its
 * verdict as submit_review requires.
 */
export function skillsUnderReview(req: ModelRequest): string[] {
  const first = req.messages[0]?.content;
  const text = typeof first === "string" ? first : JSON.stringify(first ?? "");
  const lines = text.split("\n");
  const at = lines.findIndex((l) => l.startsWith("## Skills the work must follow"));
  if (at < 0) return [];
  const names: string[] = [];
  let open = 0;
  for (const line of lines.slice(at + 1)) {
    const run = /^(`{3,})/.exec(line)?.[1];
    if (open > 0) {
      if (run && run.length >= open && line.trim() === run) open = 0;
      continue;
    }
    if (run) {
      open = run.length;
      continue;
    }
    if (line.startsWith("## ")) break;
    const name = /^### (\S+)$/.exec(line)?.[1];
    if (name) names.push(name);
  }
  return names;
}

/**
 * A provider that accepts every critic review and hands every other call to `inner` (ADR 0104:
 * the critic reviews every task, tier 0 included). For composed-runtime tests whose subject is
 * not the review: their tasks are done after an accept, as a person's would be, and `inner`
 * sees only the calls it was written for. `sendBack`: how many first verdicts send the work
 * back (`revise`, one major finding) before the critic accepts (helpers-core: a helper's parent
 * the critic sends back). `reviewTokensIn`: the input tokens each review call reports (A01,
 * SK-hv-2: a review that reads the brief, the diff and the checks at length books more than the
 * 100 of the default).
 */
export class AcceptingCriticProvider implements ModelProvider {
  readonly name: string;
  readonly reviews: ModelRequest[] = [];
  private verdicts = 0;
  constructor(
    private readonly inner: ModelProvider,
    private readonly sendBack = 0,
    private readonly reviewTokensIn = 100,
  ) {
    this.name = inner.name;
  }
  listModels(): Promise<ModelRef[]> {
    return this.inner.listModels();
  }
  countTokens(text: string): number {
    return this.inner.countTokens(text);
  }
  async *stream(req: ModelRequest): AsyncIterable<StreamEvent> {
    if (!(req.tools ?? []).some((t) => t.name === SUBMIT_REVIEW)) {
      yield* this.inner.stream(req);
      return;
    }
    this.reviews.push(req);
    const last = req.messages.at(-1)?.content;
    const answered =
      Array.isArray(last) && last.some((b) => (b as { type?: string }).type === "tool_result");
    yield { type: "message_start", model: req.model };
    if (answered) {
      yield { type: "text_delta", text: "Recorded." };
    } else {
      // F24 part B: one verdict for each skill the review quotes, met.
      const skillVerdicts = skillsUnderReview(req).map((skill) => ({
        text: `Follows the ${skill} skill`,
        met: true,
        skill,
      }));
      const input =
        this.verdicts++ < this.sendBack
          ? {
              grade: 40,
              confidence: "high",
              verdict: "revise",
              summary: "The work misses part of the brief.",
              findings: [
                {
                  severity: "major",
                  what: "The work misses part of the brief.",
                  required_action: "Do the rest of the brief.",
                },
              ],
              criteria: skillVerdicts,
              checks_run: [],
            }
          : {
              grade: 90,
              confidence: "high",
              verdict: "accept",
              summary: "The work matches the brief.",
              findings: [],
              criteria: skillVerdicts,
              checks_run: [],
            };
      yield { type: "tool_use_start", id: `tu_review_${this.reviews.length}`, name: SUBMIT_REVIEW };
      yield {
        type: "tool_use_delta",
        id: `tu_review_${this.reviews.length}`,
        partial_json: JSON.stringify(input),
      };
      yield { type: "tool_use_end", id: `tu_review_${this.reviews.length}`, input };
    }
    yield {
      type: "message_end",
      stop_reason: answered ? "end_turn" : "tool_use",
      usage: {
        input_tokens: this.reviewTokensIn,
        output_tokens: 20,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
      },
    };
  }
  async complete(req: ModelRequest): Promise<ModelResponse> {
    let t = 0;
    return collectStream(
      this.stream(req),
      () => t,
      () => ++t,
    );
  }
}
