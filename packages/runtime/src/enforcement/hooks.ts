import { createHash } from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import {
  basename,
  type Clock,
  dirname,
  ForerunnerError,
  gitFolderRefusal,
  inGitFolder,
  isInside,
  join,
  log,
  redact,
  resolve as resolvePath,
} from "@forerunner/platform";
import type { ToolSpec } from "../agent/tools.ts";
import { getPath } from "../agent/tools.ts";
import { helperMayCall } from "../helpers/tools.ts";
import { type InjectionReport, wrapUntrusted } from "../injection/scan.ts";
import type { Usage } from "../provider/types.ts";
import { RUN_COMMAND_TOOL } from "../registry/tools.ts";
import { inOtherRunsCopy } from "../skills/copy-path.ts";
import { approvalWords, taskWideStep } from "./approval-words.ts";
import { ALWAYS_HUMAN, type AutonomyDecision, decideAutonomy } from "./autonomy.ts";
import type { RunWrapUpLine, SessionBudget } from "./budget.ts";
import type { KillSwitch } from "./killswitch.ts";
import type {
  ApprovalPort,
  AuditPort,
  BillingKind,
  CapScope,
  CapsBilling,
  CapsPort,
  LedgerPort,
  SecretsPort,
} from "./ports.ts";
import type { CapabilityClaims, SignedToken, TokenIssuer } from "./token.ts";

/**
 * How the run is billed (ADR 0044). Absent: an API-style source ("api" rows, no plan level).
 * For a subscription the executor sets `kind: "subscription"`, the source's `planShareCap`
 * and `planUsageShare`, a closure that reports the plan share as this run's spend moves it;
 * the hooks read it before every model call (the caps' plan level) and after (the ledger row).
 */
export interface RunBilling {
  kind: BillingKind;
  planShareCap?: number;
  planUsageShare?: () => number | null;
}

export interface RunContext {
  token: SignedToken;
  budget: SessionBudget;
  signal: AbortSignal;
  /** Epoch ms deadline for this run (wall-clock timeout). */
  runDeadlineMs: number;
  phase: "work" | "review";
  model: string;
  provider: string;
  billingSourceId: string;
  billing?: RunBilling;
  /**
   * Approvals already granted for this run (`tool:<sha256 of the canonical input>` keys). An
   * approval of an always-human action (`ALWAYS_HUMAN`) admits one call and is taken out as
   * it is used; every other approval holds for the run. The durable port (`StateApprovals`)
   * keeps the same rule across runs: its always-human rows are spent as they are handed out.
   */
  approvals?: Set<string>;
  /** Working directory of the run; relative paths in tool inputs resolve against it. */
  cwd?: string;
  /**
   * The runtime's own step, not a model's request (the merge after an accepting review, ADR
   * 0062): an action the autonomy level does not free is refused as `autonomy_insufficient`
   * with its audit row instead of filing an approval request, since no run waits on the
   * answer; the human does the action themself. An approval already in `approvals` still
   * admits the call.
   */
  unattended?: boolean;
}

export interface HookDeps {
  tokens: TokenIssuer;
  caps: CapsPort;
  secrets: SecretsPort;
  kill: KillSwitch;
  clock: Clock;
  ledger: LedgerPort;
  audit: AuditPort;
  approvals: ApprovalPort;
}

export interface ToolCallDecision {
  allowed: true;
  input: unknown;
  claims: CapabilityClaims;
  /**
   * The key this call's approval is remembered under (`approvalKeyFor` over the parsed input,
   * before secret references are resolved). The executor hands it to the tool as
   * `ToolExecutionContext.approvalKey`, so a tool that asks a human on its own (the Cloudflare
   * deployer) finds the hooks' row for the call even though it sees the resolved input.
   */
  approvalKey: string;
  /**
   * The call's input as the hooks show it on an approval card: parsed, before secret
   * references are resolved (`secret:<name>` stays a reference), long strings cut. The
   * executor hands it to the tool as `ToolExecutionContext.approvalInput`, so a tool that files
   * its own approval card (the Cloudflare deployer) shows this copy instead of `input`, which
   * carries the resolved secret values.
   */
  approvalInput: unknown;
}

export interface ToolCallPending {
  allowed: false;
  pending: true;
  reason: string;
}

export class EnforcementHooks {
  private readonly logger = log("enforcement");

  constructor(private readonly deps: HookDeps) {}

  /** Verify the token and the kill state; shared by every hook. */
  private claims(ctx: RunContext): CapabilityClaims {
    const claims = this.deps.tokens.verify(ctx.token, this.deps.clock.now());
    if (
      ctx.signal.aborted ||
      this.deps.kill.isFrozen({ agentId: claims.agentId, sessionId: claims.sessionId })
    ) {
      throw new ForerunnerError("killed", "run stopped by kill switch", {
        details: { runId: claims.runId },
      });
    }
    return claims;
  }

  /**
   * Before every model call: kill state, wall clock, steps, run/session/task/project/month caps.
   * `wrap_up` (once per work run, ADR 0112): this call takes the run past its wrap-up line, so
   * the driver tells the agent to wrap up; it outranks `finish_current`, whose no-new-work state
   * the session's budget keeps anyway. `line`: the run's wrap-up line, on its first call.
   * `lineEstimateUsdMicro`: the call's worst case without its web searches ('web-search'), which
   * fixes the run's line and decides the wrap-up (`SessionBudget.precheck`); every cap gets
   * `estimateUsdMicro`, the searches included. Absent: the whole estimate.
   * `stepEstimateUsdMicro` (F7): the next step at today's size, which the reserve kept to finish
   * follows (two of them at least); absent: the line estimate. `applied`: with `wrap_up`, the
   * line that applied.
   */
  async beforeModelCall(
    ctx: RunContext,
    estimateUsdMicro: number,
    lineEstimateUsdMicro?: number,
    stepEstimateUsdMicro?: number,
  ): Promise<{
    decision: "allow" | "finish_current" | "wrap_up";
    line?: RunWrapUpLine;
    applied?: RunWrapUpLine;
  }> {
    const claims = this.claims(ctx);
    const now = this.deps.clock.now();
    ctx.budget.checkWallClock(now);
    if (now >= ctx.runDeadlineMs) {
      throw new ForerunnerError("timeout", "run wall-clock timeout reached", {
        details: { runId: claims.runId },
      });
    }
    ctx.budget.step();
    const local = ctx.budget.precheck(
      claims.runId,
      claims.budgetUsdMicro,
      estimateUsdMicro,
      ctx.phase,
      lineEstimateUsdMicro,
      stepEstimateUsdMicro,
    );
    const outer = await this.deps.caps.check(this.capScope(claims), estimateUsdMicro, {
      phase: ctx.phase,
      ...this.capsBilling(ctx),
    });
    if (outer.decision === "stop") {
      throw new ForerunnerError(
        "budget_exceeded",
        outer.message ?? `${outer.level ?? "a"} cap reached`,
        {
          details: {
            level: outer.level,
            spentUsdMicro: outer.spentUsdMicro,
            capUsdMicro: outer.capUsdMicro,
            runId: claims.runId,
            // The run's line, when this was its first call: the drivers still say it.
            ...(local.line ? { line: local.line } : {}),
          },
        },
      );
    }
    // R0-16 (U-116, spec I.5): past 80% of this month's cap, the project's budget or the
    // subscription's share the session finishes this task and starts no new one; the runner reads
    // the note at its next task boundary. Before, the decision only reached the loop's warning.
    if (
      outer.decision === "finish_current" &&
      (outer.level === "month" || outer.level === "project" || outer.level === "plan")
    )
      ctx.budget.noteOuterLine({
        level: outer.level,
        capUsdMicro: outer.capUsdMicro ?? 0,
        spentUsdMicro: outer.spentUsdMicro ?? 0,
      });
    return {
      decision:
        local.decision === "wrap_up"
          ? "wrap_up"
          : outer.decision === "finish_current" || local.decision === "finish_current"
            ? "finish_current"
            : "allow",
      ...(local.line ? { line: local.line } : {}),
      ...(local.decision === "wrap_up" && local.applied ? { applied: local.applied } : {}),
    };
  }

  /**
   * The largest estimate the next model call may have without being refused or changing the
   * session's state (ADR 0028, amendment of 2026-10-26): the run cap less the run's spend, the
   * session's quiet room (`SessionBudget.quietRoomUsdMicro`: its cap, and the 80% no-new-work
   * line while it still takes new work), and the outer caps' room (`CapsPort.roomUsdMicro`:
   * below their 80% lines, or their stop lines once past). Never negative. The loop sizes a
   * call's output cap with it; `beforeModelCall` still decides.
   */
  async callRoomUsdMicro(ctx: RunContext): Promise<number> {
    const claims = this.claims(ctx);
    let room = ctx.budget.quietRoomUsdMicro(claims.runId, claims.budgetUsdMicro, ctx.phase);
    const outer = await this.deps.caps.roomUsdMicro?.(this.capScope(claims), {
      phase: ctx.phase,
      ...this.capsBilling(ctx),
    });
    if (typeof outer === "number" && Number.isFinite(outer)) room = Math.min(room, outer);
    return Math.max(0, room);
  }

  /**
   * l4-money-pause, run L4 (L4-money-103; ADR 0112 amended 2026-11-22): what the outer money caps
   * (the human's month, the project's budget) still allow `scope` at their stop lines, below
   * `ceilingUsdMicro` (the run's own cap), with the level that binds and its cap; undefined when
   * none binds below it. Read through the port's own `check`, the decision a run's call gets:
   * the largest estimate it does not refuse is what is left less one micro-unit, and a second
   * look at that figure finds a smaller level (at most one per level). Never the 80% room
   * (`roomUsdMicro`), the session's level (in-process) or the plan share (a credential's stop,
   * read by the caps check on each call). The executor caps the run there, so its wrap-up line
   * and its start line follow the limit that would stop it; `check` stays the backstop.
   */
  async outerRemainder(
    scope: Pick<CapScope, "humanId" | "projectId" | "sessionId" | "taskId">,
    ceilingUsdMicro: number,
  ): Promise<{ usdMicro: number; level: "project" | "month"; capUsdMicro: number } | undefined> {
    let probe = Math.max(0, Math.floor(ceilingUsdMicro));
    let found: { usdMicro: number; level: "project" | "month"; capUsdMicro: number } | undefined;
    for (let looks = 0; looks < 4 && probe > 0; looks++) {
      const d = await this.deps.caps.check(scope, probe, { phase: "work" });
      if (d.decision !== "stop" || (d.level !== "project" && d.level !== "month")) break;
      const left = Math.max(0, Math.floor(d.remainingUsdMicro ?? 0) - 1);
      if (left >= probe) break;
      found = { usdMicro: left, level: d.level, capUsdMicro: d.capUsdMicro ?? 0 };
      probe = left;
    }
    return found;
  }

  private capScope(claims: CapabilityClaims): CapScope {
    return {
      humanId: claims.ownerHumanId,
      ...(claims.pastProjectBudget ? {} : { projectId: claims.projectId }),
      sessionId: claims.sessionId,
      taskId: claims.taskId,
      runId: claims.runId,
    };
  }

  private capsBilling(ctx: RunContext): { billing?: CapsBilling } {
    if (!ctx.billing) return {};
    const share = ctx.billing.planUsageShare?.();
    return {
      billing: {
        sourceId: ctx.billingSourceId,
        kind: ctx.billing.kind,
        ...(typeof share === "number" ? { planUsageShare: share } : {}),
        ...(ctx.billing.planShareCap !== undefined
          ? { planShareCap: ctx.billing.planShareCap }
          : {}),
      },
    };
  }

  /**
   * helpers-visible (review of helpers-core): `text` with every secret value this process handed
   * a run scrubbed out (the secrets port's known values, as tool output is scrubbed), for text a
   * run produced that is kept outside a tool result: a helper's answer and its draft.
   */
  redactKnown(text: string): string {
    return this.deps.secrets.redact(text);
  }

  /**
   * The run is over (budget-stop, ADR 0112): its driver returned, and on the Agent SDK path its
   * Claude Code process has exited or was ended. Its token is revoked, so every hook refuses a
   * call that still arrives for it (`claims` throws "capability token revoked"): before, the
   * hooks allowed tools after `run()` had returned. Idempotent.
   */
  endRun(ctx: Pick<RunContext, "token">): void {
    this.deps.tokens.revoke(ctx.token.claims.id);
  }

  /**
   * After a model call: account the real cost. What was spent is booked whatever the token's
   * state (R-lateusage: a call that answered after Stop all revoked the run's token, or after
   * the token expired, was lost from the ledger); the token's signature is still checked. Then,
   * unless `afterStop` says the run is already stopping (its late messages, which only book and
   * never start a call), a stopped or expired token throws as before, so the run learns it is
   * stopped. `model`: the model the call ran on, when it is not the run's (a subagent's,
   * R-modelusage).
   */
  async afterModelCall(
    ctx: RunContext,
    usage: Usage,
    usdMicro: number,
    opts: { afterStop?: boolean; model?: string } = {},
  ): Promise<void> {
    const claims = this.deps.tokens.authentic(ctx.token);
    ctx.budget.record(claims.runId, usdMicro);
    await this.deps.ledger.record({
      humanId: claims.ownerHumanId,
      agentId: claims.agentId,
      projectId: claims.projectId,
      sessionId: claims.sessionId,
      taskId: claims.taskId,
      runId: claims.runId,
      model: opts.model ?? ctx.model,
      provider: ctx.provider,
      billingSourceId: ctx.billingSourceId,
      kind: ctx.billing?.kind ?? "api",
      planUsageShare: ctx.billing?.planUsageShare?.() ?? null,
      usdMicro,
      tokensIn: usage.input_tokens,
      tokensOut: usage.output_tokens,
      cacheReadTokens: usage.cache_read_input_tokens,
      cacheWriteTokens: usage.cache_creation_input_tokens,
      occurredAt: this.deps.clock.nowIso(),
    });
    if (!opts.afterStop) this.deps.tokens.verify(ctx.token, this.deps.clock.now());
  }

  /**
   * Before every tool call: token, kill state, step, tool allowlist, path containment, domain
   * allowlist, autonomy decision (may request approval), secret injection. Returns the input to
   * execute with (secrets resolved) or a pending marker when a human must answer first.
   */
  async beforeToolCall(
    ctx: RunContext,
    tool: ToolSpec,
    rawInput: unknown,
  ): Promise<ToolCallDecision | ToolCallPending> {
    let claims: CapabilityClaims;
    try {
      claims = this.claims(ctx);
    } catch (e) {
      // Spec S.9, every tool call: a call on a revoked, expired or forged token, or after a
      // stop, leaves a row too. The claims are unverified here, so the row carries what the
      // token says it is (its id and run), which is what the human needs to find the attempt.
      if (e instanceof ForerunnerError) await this.auditUnverified(ctx, tool, rawInput, e);
      throw e;
    }
    const deny = async (
      code: ConstructorParameters<typeof ForerunnerError>[0],
      message: string,
      details: Record<string, unknown> = {},
    ) => {
      await this.deps.audit.append({
        sessionId: claims.sessionId,
        runId: claims.runId,
        agentId: claims.agentId,
        humanId: claims.ownerHumanId,
        tool: tool.name,
        inputSummary: this.summary(rawInput),
        resultSummary: "",
        allowed: false,
        deniedReason: `${code}: ${message}`,
        costUsdMicro: 0,
        occurredAt: this.deps.clock.nowIso(),
        tokenId: claims.id,
      });
      return new ForerunnerError(code, message, {
        details: { tool: tool.name, runId: claims.runId, ...details },
      });
    };

    ctx.budget.checkWallClock(this.deps.clock.now());
    ctx.budget.step();

    if (!claims.allowedTools.includes(tool.name)) {
      throw await deny("tool_not_allowed", `tool "${tool.name}" is not in this run's allowlist`);
    }
    // helpers-core (HL-1, ADR 0125): a helper's token holds only the closed list (derive cut it
    // there); this is the second check, by the tool's identity and its class at the call, so a
    // token that holds more (a tampered grant, a later change of derive) still calls nothing else.
    if (claims.role === "helper" && !helperMayCall(tool)) {
      throw await deny(
        "helper_not_allowed",
        `a helper may not use ${tool.name}: it reads, researches, checks and drafts in its own copy only`,
      );
    }

    const parsed = tool.schema.safeParse(rawInput);
    if (!parsed.success) {
      throw await deny(
        "validation",
        `invalid input for ${tool.name}: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      );
    }
    const input = parsed.data;

    for (const field of tool.pathFields ?? []) {
      const value = getPath(input, field);
      const values = Array.isArray(value) ? value : value === undefined ? [] : [value];
      for (const v of values) {
        if (typeof v !== "string") continue;
        const abs = ctx.cwd ? resolvePath(ctx.cwd, v) : resolvePath(v);
        if (!claims.allowedPaths.some((root) => pathInsideRoot(root, abs))) {
          throw await deny("path_not_allowed", `path outside the run's allowed roots: ${v}`, {
            field,
          });
        }
        // U-114 (ADR 0126): a run's folder's git is read-only for every tool that is not a
        // read (write_file; Claude Code's Write, Edit, MultiEdit and NotebookEdit; an
        // extension's writer). Git reads it on this computer at Forerunner's next command
        // there, outside every sandbox: a filter, an fsmonitor or a hook written into it would
        // run as the person. In any spelling git reads as its folder, ".." resolved, through a
        // link. The words tell the model to write the work's own files instead.
        if (
          tool.actionClass !== "read" &&
          claims.allowedPaths.some((root) => isInside(root, abs) && inGitFolder(root, abs))
        ) {
          throw await deny("path_not_allowed", gitFolderRefusal(v), { field });
        }
        // skills-agents (W8j-skfind-copyshared): another run's skills copy in a shared working
        // folder is not this run's: each agent reads only the skills it was given.
        if (inOtherRunsCopy(abs, claims.runId)) {
          throw await deny("path_not_allowed", `path in another run's skills copy: ${v}`, {
            field,
          });
        }
      }
    }

    for (const field of tool.domainFields ?? []) {
      const value = getPath(input, field);
      const values = Array.isArray(value) ? value : value === undefined ? [] : [value];
      for (const v of values) {
        if (typeof v !== "string") continue;
        const host = hostnameOf(v);
        if (
          !host ||
          !(
            domainAllowed(host, claims.allowedDomains) ||
            domainAllowed(host, [...(tool.grantedDomains ?? [])])
          )
        ) {
          throw await deny(
            "domain_not_allowed",
            `domain not in the run's allowlist: ${host ?? v}`,
            { field },
          );
        }
      }
    }

    // skills-run (SK-2): the tool's own check against the claims (use_skill: the skill is in
    // the token's allowedSkills and still switched on), refused like every check above.
    if (tool.admit) {
      const refusal = await tool.admit(input, claims);
      if (refusal) throw await deny(refusal.code, refusal.message);
    }

    // A command tool of the registry is confirmed by the registry's own policy (the change
    // card: a yes for medium risk, the paired device for high, ADR 0030); a hold here would
    // make one change need two answers. Everything above and below still applies to it.
    // The key is the raw input's (canonical JSON, SHA-256), computed before the display copy
    // below cuts long strings: the row and the run remember the exact call, never its card.
    // U-133: a yes to a task's reversible work is for the task (its file changes, its commands),
    // as the card says: the exact text of a file is never written twice alike, so a yes to one
    // text held for nothing and the next run asked again.
    const wide = claims.taskId ? taskWideStep(tool.name, tool.actionClass) : null;
    const askedTool = wide === "files" ? "cc:Write" : wide ? "cc:Bash" : tool.name;
    const approvalKey = wide
      ? approvalKeyFor(askedTool, { task: claims.taskId, allows: wide })
      : approvalKeyFor(tool.name, input);
    // An approval of an always-human action (delete, purchase, send) admits one call: the key
    // is taken out as it is used, so the resume path re-makes the paused call once and every
    // further identical call asks again. Other approvals hold for the rest of the run.
    const alwaysHuman = ALWAYS_HUMAN.has(tool.actionClass);
    const actionApproved = ctx.approvals?.has(approvalKey) ?? false;
    if (actionApproved && alwaysHuman) ctx.approvals?.delete(approvalKey);
    const decision: AutonomyDecision =
      tool.gate === "registry"
        ? "allow"
        : decideAutonomy(tool.actionClass, {
            level: claims.autonomy,
            planApproved: claims.planApproved,
            actionApproved,
          });
    if (decision === "forbidden") {
      throw await deny(
        "autonomy_insufficient",
        `action class ${tool.actionClass} is never allowed`,
      );
    }
    // helpers-core (HL-1): no person waits on a helper, so a call that would need an approval is
    // refused, never filed (at Advisor, and at Assisted before the plan is approved, a helper
    // only reads).
    if (decision === "approval_required" && claims.role === "helper") {
      throw await deny(
        "helper_cannot_ask",
        `a helper cannot ask for approval of ${tool.actionClass}; autonomy level ${claims.autonomy} needs one for ${tool.name}`,
        { actionClass: tool.actionClass, autonomy: claims.autonomy },
      );
    }
    if (decision === "approval_required" && ctx.unattended) {
      throw await deny(
        "autonomy_insufficient",
        `autonomy level ${claims.autonomy} does not free ${tool.actionClass} for an unattended step; a human does it`,
        { actionClass: tool.actionClass, autonomy: claims.autonomy },
      );
    }
    if (decision === "approval_required") {
      const shown = redactForDisplay(input);
      const said = approvalWords({ tool: tool.name, actionClass: tool.actionClass, input: shown });
      const outcome = await this.deps.approvals.request({
        sessionId: claims.sessionId,
        runId: claims.runId,
        agentId: claims.agentId,
        humanId: claims.ownerHumanId,
        projectId: claims.projectId,
        taskId: claims.taskId,
        tool: askedTool,
        actionClass: tool.actionClass,
        risk: tool.risk,
        why: redact(`${said.title} ${said.body}`),
        input: shown,
        key: approvalKey,
      });
      if (outcome === "denied") {
        throw await deny("approval_required", `human denied ${tool.name}`);
      }
      if (outcome === "pending") {
        await this.deps.audit.append({
          sessionId: claims.sessionId,
          runId: claims.runId,
          agentId: claims.agentId,
          humanId: claims.ownerHumanId,
          tool: tool.name,
          inputSummary: this.summary(input),
          resultSummary: "pending human approval",
          allowed: false,
          deniedReason: "approval_required: pending",
          costUsdMicro: 0,
          occurredAt: this.deps.clock.nowIso(),
          tokenId: claims.id,
        });
        return { allowed: false, pending: true, reason: `Waits for your answer: ${said.line}` };
      }
      if (!alwaysHuman) ctx.approvals?.add(approvalKey);
    }

    let resolved: unknown;
    try {
      resolved = await this.deps.secrets.resolve(input, new Set(claims.grantedSecrets));
    } catch (e) {
      if (e instanceof ForerunnerError) throw await deny(e.code, e.message, e.details);
      throw e;
    }
    return {
      allowed: true,
      input: resolved,
      claims,
      approvalKey,
      approvalInput: redactForDisplay(input),
    };
  }

  /**
   * A tool call `beforeToolCall` allowed ended with no result (W1): the tool failed, or the driver
   * did not run it. The daemon's hooks end the step here. A command that ran and failed is
   * recorded as a passed one is (W7): the review reads what the commands said, and saw only the
   * check that had passed before, never the one that failed after it. `error` is Claude Code's
   * text, "Exit code 1" and what the command printed.
   */
  async toolCallFailed(
    ctx: RunContext,
    tool: ToolSpec,
    input: unknown,
    error?: string,
  ): Promise<void> {
    if (!error || !COMMAND_TOOLS.has(tool.name)) return;
    const claims = this.deps.tokens.authentic(ctx.token);
    const exit = /^(?:Error: )?Exit code (\d+)\n?/.exec(error);
    const said = exit ? `exit ${exit[1]}\n--- stdout ---\n${error.slice(exit[0].length)}` : error;
    await this.deps.audit.append({
      sessionId: claims.sessionId,
      runId: claims.runId,
      agentId: claims.agentId,
      humanId: claims.ownerHumanId,
      tool: tool.name,
      inputSummary: this.summary(redactForDisplay(input)),
      resultSummary: bothEnds(
        scrubSummary(this.deps.secrets, this.deps.secrets.redact(said)),
        200,
        600,
      ),
      allowed: true,
      costUsdMicro: 0,
      occurredAt: this.deps.clock.nowIso(),
      tokenId: claims.id,
    });
  }

  /**
   * After a tool call: redact secrets, wrap untrusted output, audit.
   *
   * `opts.answered` (sk-carried-nc, W8j-rvcr-mergequit): the call's effect is already outside
   * and its caller records it from the answer (a merge GitHub made). Its audit row is booked
   * whatever the token's state, as a model call that answered after a stop is booked
   * (R-lateusage); the token's signature is still checked. Without it a stopped or expired token
   * throws as before, so a run learns it is stopped. Before, Quit's stop revoked a merge's token
   * while GitHub merged, this threw "capability token revoked", and the merge's record said
   * "#N merges once GitHub's checks pass." of a pull request GitHub had merged.
   */
  async afterToolCall(
    ctx: RunContext,
    tool: ToolSpec,
    input: unknown,
    result: {
      content: string;
      isError?: boolean;
      untrusted?: { source: import("../injection/scan.ts").ContentSource; origin?: string };
      costUsdMicro?: number;
    },
    opts: { answered?: boolean } = {},
  ): Promise<{ content: string; report: InjectionReport | null }> {
    const claims = opts.answered
      ? this.deps.tokens.authentic(ctx.token)
      : this.deps.tokens.verify(ctx.token, this.deps.clock.now());
    let content = this.deps.secrets.redact(result.content);
    // What a command printed is recorded as it printed it, its start and its end (a test run says
    // how it went last): the review and the task's next run read it (`session/ran-commands.ts`).
    const recorded = COMMAND_TOOLS.has(tool.name)
      ? bothEnds(scrubSummary(this.deps.secrets, content), 200, 600)
      : null;
    let report: InjectionReport | null = null;
    if (result.untrusted) {
      const wrapped = wrapUntrusted(content, result.untrusted.source, result.untrusted.origin);
      content = wrapped.content;
      report = wrapped.report;
      if (report.suspicious) {
        this.logger.warn("instruction-like content in tool output", {
          tool: tool.name,
          source: result.untrusted.source,
          origin: result.untrusted.origin,
          rules: report.matches.map((m) => m.rule),
        });
      }
    }
    if (result.costUsdMicro) ctx.budget.record(claims.runId, result.costUsdMicro);
    await this.deps.audit.append({
      sessionId: claims.sessionId,
      runId: claims.runId,
      agentId: claims.agentId,
      humanId: claims.ownerHumanId,
      tool: tool.name,
      inputSummary: this.summary(redactForDisplay(input)),
      resultSummary: recorded ?? this.summary(content),
      allowed: true,
      costUsdMicro: result.costUsdMicro ?? 0,
      occurredAt: this.deps.clock.nowIso(),
      tokenId: claims.id,
    });
    return { content, report };
  }

  /**
   * A tool's own output with every resolved secret value scrubbed out of its strings, the shape
   * kept: the same keys, arrays and numbers, each string redacted with its lines kept where they
   * were (`keepLines`), so Claude Code's numbered view of a file shows every other line under
   * the number it had. `changed` says whether any string held a value (leftovers7-tailrun TR-1:
   * the Agent SDK path hands this back for Claude Code's built-in tools, whose output it cannot
   * replace with a bare string). The output came over JSON, so it holds no cycle. `keyHeld`: a
   * key (never changed here, so the shape stays) holds a value; the caller refuses such an
   * output (W15-12), since its replacement would still carry the value.
   */
  redactToolOutput(value: unknown): { value: unknown; changed: boolean; keyHeld: boolean } {
    let changed = false;
    let keyHeld = false;
    const walk = (v: unknown): unknown => {
      if (typeof v === "string") {
        const out = this.deps.secrets.redact(v, { keepLines: true });
        if (out !== v) changed = true;
        return out;
      }
      if (!v || typeof v !== "object") return v;
      if (Array.isArray(v)) return v.map(walk);
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (this.deps.secrets.redact(k) !== k) keyHeld = changed = true;
        out[k] = walk(x);
      }
      return out;
    };
    const out = walk(value);
    return { value: changed ? out : value, changed, keyHeld };
  }

  /**
   * A built-in tool's output refused after it ran (W15-12): it holds a resolved secret and the
   * scrubbed replacement's shape cannot be confirmed, so Claude Code might keep the original.
   * One audit row says so, with the reason; it never carries the output.
   */
  async refuseToolOutput(
    ctx: RunContext,
    tool: ToolSpec,
    input: unknown,
    reason: string,
  ): Promise<void> {
    const claims = this.deps.tokens.verify(ctx.token, this.deps.clock.now());
    await this.deps.audit.append({
      sessionId: claims.sessionId,
      runId: claims.runId,
      agentId: claims.agentId,
      humanId: claims.ownerHumanId,
      tool: tool.name,
      inputSummary: this.summary(redactForDisplay(input)),
      resultSummary: "",
      allowed: false,
      deniedReason: `tool_not_allowed: ${reason}`,
      costUsdMicro: 0,
      occurredAt: this.deps.clock.nowIso(),
      tokenId: claims.id,
    });
  }

  /**
   * After a tool the provider ran inside a model call ('web-search': one web search): one audit
   * row, as for the runtime's own tools. The provider ran it, so no hook could refuse it before:
   * the run's token decided whether the tool was offered at all (the loop checks the grant), and
   * the call's `max_uses` was set by code. Its price is in the model call's ledger row, so the
   * row's cost is 0; `flagged` names an injection finding in the result's plain fields.
   */
  async afterServerToolCall(
    ctx: RunContext,
    tool: string,
    input: unknown,
    result: { summary: string; flagged?: InjectionReport },
  ): Promise<void> {
    const claims = this.deps.tokens.verify(ctx.token, this.deps.clock.now());
    const flagged = result.flagged?.suspicious
      ? ` (flagged: ${result.flagged.matches.map((m) => m.rule).join(", ")})`
      : "";
    await this.deps.audit.append({
      sessionId: claims.sessionId,
      runId: claims.runId,
      agentId: claims.agentId,
      humanId: claims.ownerHumanId,
      tool,
      inputSummary: this.summary(redactForDisplay(input)),
      resultSummary: this.summary(`${result.summary}${flagged}`),
      allowed: true,
      costUsdMicro: 0,
      occurredAt: this.deps.clock.nowIso(),
      tokenId: claims.id,
    });
  }

  /** An audit summary: stringified, scrubbed of secret values and credential shapes, truncated. */
  private summary(v: unknown): string {
    return summarize(scrubSummary(this.deps.secrets, stringify(v)));
  }

  /** The audit row of a call refused before the token verified (revoked, expired, forged, stopped). */
  private async auditUnverified(
    ctx: RunContext,
    tool: ToolSpec,
    rawInput: unknown,
    e: ForerunnerError,
  ): Promise<void> {
    const c = (ctx.token?.claims ?? {}) as Partial<CapabilityClaims>;
    try {
      await this.deps.audit.append({
        sessionId: String(c.sessionId ?? ""),
        runId: String(c.runId ?? ""),
        agentId: String(c.agentId ?? ""),
        humanId: String(c.ownerHumanId ?? ""),
        tool: tool.name,
        inputSummary: this.summary(rawInput),
        resultSummary: "",
        allowed: false,
        deniedReason: `${e.code}: ${e.message}`,
        costUsdMicro: 0,
        occurredAt: this.deps.clock.nowIso(),
        tokenId: String(c.id ?? ""),
      });
    } catch (auditError) {
      // The refusal stands whatever happened to the row; the failure is logged, not hidden.
      this.logger.error("audit row for a refused call failed", {
        tool: tool.name,
        error: String(auditError),
      });
    }
  }
}

/**
 * Containment with symlinks resolved: `abs` must lie inside `root` as written and once the
 * links in its existing part are followed. A repository cloned into the worktree can carry a
 * committed `link -> ~/.ssh/id_ed25519` or a linked directory; the lexical check alone would
 * let a read-class tool read it and a routine write land outside the worktree. A link that
 * cannot be resolved (dangling, a loop) is outside: a write through it would land wherever
 * it points once the target exists.
 */
export function pathInsideRoot(root: string, abs: string): boolean {
  if (!isInside(root, abs)) return false;
  const real = realPathOf(abs);
  if (real === null) return false;
  return isInside(realPathOf(root) ?? root, real);
}

/** `abs` with the symlinks of its existing part resolved; null when a link cannot be resolved. */
export function realPathOf(abs: string): string | null {
  const tail: string[] = [];
  let head = abs;
  for (;;) {
    try {
      const real = realpathSync(head);
      return tail.length ? join(real, ...tail.reverse()) : real;
    } catch {
      let link = false;
      try {
        link = lstatSync(head).isSymbolicLink();
      } catch {
        // Does not exist yet: resolve the parent and keep this segment as written.
      }
      if (link) return null;
      const parent = dirname(head);
      if (parent === head) return null;
      tail.push(basename(head));
      head = parent;
    }
  }
}

export function hostnameOf(value: string): string | null {
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) return new URL(value).hostname.toLowerCase();
    if (/^[a-z0-9.-]+(:\d+)?$/i.test(value)) return value.split(":")[0]?.toLowerCase() ?? null;
    return null;
  } catch {
    return null;
  }
}

export function domainAllowed(host: string, patterns: readonly string[]): boolean {
  for (const p of patterns) {
    if (p === host) return true;
    if (p.startsWith("*.")) {
      const base = p.slice(2);
      if (host === base || host.endsWith(`.${base}`)) return true;
    }
  }
  return false;
}

function stringify(v: unknown): string {
  try {
    return (typeof v === "string" ? v : JSON.stringify(v)) ?? "";
  } catch {
    return String(v);
  }
}

function summarize(s: string, max = 300): string {
  return s.length > max ? `${s.slice(0, max)}…(${s.length} chars)` : s;
}

/** The tools of both drivers that run a command. */
const COMMAND_TOOLS = new Set([RUN_COMMAND_TOOL, "Bash", "cc:Bash"]);

/** A long text's first `head` and last `tail` characters. */
function bothEnds(s: string, head: number, tail: number): string {
  return s.length > head + tail ? `${s.slice(0, head)}\n…\n${s.slice(-tail)}` : s;
}

const SECRET_REF = /secret:[A-Za-z0-9_][A-Za-z0-9_.-]*/g;

/**
 * Scrub a summary bound for the audit log: every value the run's resolver handed out (in its
 * encodings), then the platform's credential shapes as a last line, for a value the model
 * obtained elsewhere (the subprocess environment, a page) and pasted into a later input.
 * `secret:<name>` references are what the audit is meant to carry, so they are kept out of
 * the shape pass, which would otherwise take a long name for a value.
 */
function scrubSummary(secrets: SecretsPort, s: string): string {
  const refs: string[] = [];
  const held = secrets.redact(s).replace(SECRET_REF, (m) => {
    refs.push(m);
    return `\uE000${refs.length - 1}\uE001`;
  });
  return redact(held).replace(/\uE000(\d+)\uE001/g, (_m, i: string) => refs[Number(i)] ?? "");
}

/** Hide secret refs' values (they are refs here, so safe) and long blobs in approval cards. */
function redactForDisplay(v: unknown): unknown {
  if (typeof v === "string") return v.length > 2000 ? `${v.slice(0, 2000)}…` : v;
  if (Array.isArray(v)) return v.map(redactForDisplay);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>))
      out[k] = redactForDisplay(val);
    return out;
  }
  return v;
}

/**
 * The key under which an approval of `tool` with `input` is remembered, in the run and in the
 * state store (`StateApprovals`): SHA-256 of the canonical JSON, so two inputs never share a
 * key (a 32-bit string hash let `{repo: "Aa"}` and `{repo: "BB"}` collide).
 */
export function approvalKeyFor(tool: string, input: unknown): string {
  return `${tool}:${createHash("sha256").update(canonicalJson(input)).digest("hex")}`;
}

/** JSON with object keys sorted at every level; the same value always gives the same text. */
export function canonicalJson(v: unknown): string {
  return (
    JSON.stringify(v, (_k, val) =>
      val && typeof val === "object" && !Array.isArray(val)
        ? Object.fromEntries(
            Object.entries(val as Record<string, unknown>).sort(([a], [b]) =>
              a < b ? -1 : a > b ? 1 : 0,
            ),
          )
        : val,
    ) ?? ""
  );
}
