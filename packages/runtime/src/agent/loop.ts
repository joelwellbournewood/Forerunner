import { CACHE_TTL_MS, fastModeVariantId, WEB_SEARCH_RESULT_TOKENS } from "@forerunner/billing";
import { type Clock, errorMessage, ForerunnerError, log } from "@forerunner/platform";
import { z } from "zod";
import { ContextPipeline, DEFAULT_CONTEXT_SETTINGS } from "../context/pipeline.ts";
import {
  lineAtStep,
  type RunWrapUpLine,
  type SearchDrop,
  type SessionBudget,
  searchOfferAtStart,
  searchOfferCovered,
  WEB_SEARCH_MAX_USES_PER_CALL,
  WRAP_UP_CALLS,
  WRAP_UP_SHARE,
  wrapUpLineIn,
} from "../enforcement/budget.ts";
import type { EnforcementHooks, RunBilling, RunContext } from "../enforcement/hooks.ts";
import type { KillSwitch } from "../enforcement/killswitch.ts";
import type { SignedToken } from "../enforcement/token.ts";
import { type InjectionReport, scanForInjection } from "../injection/scan.ts";
import type {
  CallBilling,
  ChatMessage,
  ContentBlock,
  EffortLevel,
  ModelProvider,
  StopReason,
  ToolResultBlock,
  Usage,
  WebSearchHit,
} from "../provider/types.ts";
import {
  collectStream,
  pendingServerToolUses,
  providerCapabilities,
  WEB_SEARCH_LISTS_CODE,
  WEB_SEARCH_OFF_CODE,
} from "../provider/types.ts";
import { USAGE_LIMIT_CODE } from "../provider/usage-limit.ts";
import { WEB_SEARCH_TOOL } from "../registry/tools.ts";
import type { ToolRegistry, ToolSpec } from "./tools.ts";

/** `max_tokens` per call when the run names none (the effort table's coding row, ADR 0072). */
export const DEFAULT_MAX_TOKENS_PER_CALL = 4096;

/**
 * A loop call's input tokens before any cache: its system prompt, its messages and its tool
 * definitions, as the loop counts every call's worst case. A helper's room is checked with the
 * same count for its first call (helpers-core, HL-4), so a helper that starts can make it.
 */
export function loopCallTokens(
  countTokens: (text: string) => number,
  system: string,
  messages: readonly ChatMessage[],
  toolDefs: readonly unknown[],
): number {
  return countTokens(system + JSON.stringify(messages) + JSON.stringify(toolDefs));
}
/**
 * A reply cut off at `max_tokens` inside a tool call, or before it said anything, is asked
 * again with up to four times the limit, that call only and as far as the money below the run's
 * wrap-up line pays (W15-13), never above `CUT_OFF_MAX_TOKENS` (or the model's own limit); a
 * reply with nothing usable is asked again at most this often per run, while its complete tool
 * calls before the cut one are kept and run. The owner's coder wrote a whole file in one
 * `write_file` call, the reply stopped at 4096 tokens mid-call, and the loop took it for the
 * end: the run "completed" with no report and no change (U-085).
 */
export const CUT_OFF_RETRIES = 2;
export const CUT_OFF_MAX_TOKENS = 32_000;

/**
 * The output cap of a call of a run that can write files (a `write_file` tool) and gives no
 * ceiling of its own ('cost', L-15): room for a whole file in one call, so the first long write
 * is not cut off at 4096 tokens and asked again (the research task of 2026-11-02 paid USD 0.17
 * for a reply cut off with nothing usable before its 16,384 retry). It is used only as far as
 * the run's budget leaves room: each call's worst case at most the room the hooks report and,
 * once the run's first call fixed its wrap-up line, at most the money below that line less the
 * call's searches (W15-13), so a larger cap never brings a wrap-up the floor would not. The
 * first call keeps to half the fifth of the run's budget kept to wrap up (ADR 0112), never below
 * the floor's, so its worst case does not grow the reserve.
 */
export const WRITE_MAX_TOKENS_PER_CALL = 16_384;
/** The tools a run writes files with on the loop driver (`daemon/tools.ts`; `registry/tools.ts`). */
const FILE_WRITING_TOOLS: ReadonlySet<string> = new Set(["write_file"]);

/**
 * The prompt cache ('cost', L-15): a call's worst case counts on the prefix its previous call
 * read from and wrote to the cache only while that call started less than `CACHE_TTL_MS` less
 * this margin ago. An entry lives five minutes from the start of the request that wrote or
 * read it, and the next request reaches the API a little after the loop priced it.
 */
export const CACHE_TTL_MARGIN_MS = 30_000;

/** How the wrap-up starts, whatever it says after (the bench's stand-in hears it by this). */
export const WRAP_UP_MARK = "Wrap up now:";

/**
 * What a task's run hears once at its wrap-up line (ADR 0112, the owner's decision of
 * 2026-11-02): one text block after the last tool results of the next request on the loop
 * driver, PostToolUse's `additionalContext` on the Agent SDK path. The brief says what the two
 * headings are for (`session/executor.ts`).
 *
 * The wrap-up a task's run hears (ADR 0112), with what is true when it is sent (W15-16): how much
 * of the run's budget it used, and why now. The wrap-up comes before the step that could take the
 * run past its wrap-up line (its spend and that step's worst case), so it may come with much of
 * the budget left; "About a fifth of this task's budget is left" was told to a run that had
 * spent 13% of it (live check 2, F4). The share is of the run's cap, which on a continued run is
 * what is left of the task's budget, so it says "this run ... of what it may spend".
 *
 * d1109-oversize-pause (OP-1; the owner's D4: "wrap up in an organized and error free way such
 * that the work can be continued in the next run"): it says what a good wrap-up leaves: the step
 * it is on finished, files that build and run, a change it cannot finish undone or kept out of
 * use, what is half done and where, the next step first, and a caveat or what the run did not
 * cover under "Where I stopped:", never as work left (run L3's L3-left-4). It asks for no commit
 * (Forerunner commits) and promises no check. Before: "Start nothing new, leave the files
 * working, and end your report with Where I stopped: and Left to do: (...)". l4-money-pause, run
 * L4 (L4-money-101): "or only the word nothing when they need nothing more" (before: "or
 * nothing", and live check 4's researcher wrote "nothing the criteria require.").
 */
export function wrapUpText(spentUsdMicro: number, capUsdMicro: number): string {
  const share = capUsdMicro > 0 ? (Math.max(0, spentUsdMicro) / capUsdMicro) * 100 : 100;
  const used = spentUsdMicro > 0 && share < 1 ? "under 1%" : `${Math.min(100, Math.round(share))}%`;
  return `${WRAP_UP_MARK} this run has used ${used} of what it may spend, and its next step could take it past the share kept to finish. Finish the step you are on and start nothing new. Leave the files so the work can go on: what you changed builds and runs, and a change you cannot finish in a step or two is undone or kept out of use. End your report with Where I stopped: (what is done, anything half done with its file, and any caveat or what you did not cover) and Left to do: (only what the task's criteria still need, as a list with the next step first, or only the word nothing when they need nothing more; no optional extras).`;
}

/**
 * ADR 0129 (D10): what the person told a working agent since it was last asked, as the text to
 * give it, or null. A run asks between its steps, and once more when it is about to hand its work
 * in (`atEnd`); never after it was told to wrap up, whose money left is for handing in.
 */
export type Hear = (opts: { atEnd: boolean }) => Promise<string | null>;

/**
 * How often in a row a run continues a turn the provider paused (`pause_turn`, a long web search;
 * 'web-search'). Each continuation is a model call, counted against the run's and the session's
 * step caps like any other; past this the run ends with an error that says so.
 */
export const MAX_PAUSE_CONTINUATIONS = 5;

export interface RunPricing {
  /**
   * One call's worst case before it is made (`estimateUsdMicro` in `@forerunner/billing`):
   * `cachedInputTokens` is the start of the input the provider's cache is expected to serve
   * (the loop's rule: what its previous call read from and wrote to the cache, when that call
   * started less than `CACHE_TTL_MS` less `CACHE_TTL_MARGIN_MS` ago); 0 or absent, none.
   */
  estimate(inputTokens: number, maxOutputTokens: number, cachedInputTokens?: number): number;
  /**
   * The worst case of `n` web searches in one call, on top of `estimate` ('web-search':
   * `webSearchWorstCaseUsdMicro`). Absent: the run never searches.
   */
  searches?(n: number): number;
  /** A call's cost from its usage, its web searches included. */
  cost(usage: Usage): number;
}

export interface RunRequest {
  token: SignedToken;
  budget: SessionBudget;
  provider: ModelProvider;
  model: string;
  billingSourceId: string;
  /** How the run is billed (ADR 0044); absent: an API-style source. */
  billing?: RunBilling;
  system: string;
  messages: ChatMessage[];
  tools: ToolRegistry;
  pricing: RunPricing;
  timeoutMs: number;
  /** `max_tokens` of every call (spec D.4: the agent's or specialist's setting). Default 4096. */
  maxTokensPerCall?: number;
  /**
   * When set above `maxTokensPerCall`, each call's `max_tokens` is the largest value between
   * the two whose priced estimate (`pricing.estimate`) fits the room the hooks report
   * (`EnforcementHooks.callRoomUsdMicro`): the run cap less the run's spend; the session's
   * budget left and, while the session still takes new work, what stays below its 80%
   * no-new-work line (and, for work, its review reserve); and the outer caps' room
   * (`CapsPort.roomUsdMicro`: below their 80% lines, or their stop lines once past) when the
   * caps port reads one. So a cap above the floor never is refused, flips the session to
   * no-new-work, or raises an 80% warning the floor alone would not have. When even
   * `maxTokensPerCall` does not fit, the call asks for it and the hooks decide as they always
   * would. The ceiling is first clamped to the model's `max_tokens` limit when the provider
   * reports one within `MODEL_LIMIT_WAIT_MS` (`ModelProvider.maxOutputTokens`), so the ceiling
   * never raises a cap past that limit; a `maxTokensPerCall` above the limit is still sent as
   * asked. It must be a positive whole number. Used by the critic at effort max (ADR 0028,
   * amendments of 2026-10-26).
   */
  maxTokensCeiling?: number;
  effort?: EffortLevel;
  /**
   * "off": every call asks the provider for no thinking, where the model allows it
   * (`ModelRequest.thinking`). The conversation agent sets it on a chat turn at low effort so
   * thinking cannot eat the reply's `max_tokens`.
   */
  thinking?: "off";
  /**
   * Fast mode (spec D.20 and D.4; ADRs 0057 and 0072): every call of the run asks the provider
   * for `speed: "fast"` on `model`, and the run's records (the hooks' ledger rows, `run_start`)
   * name the variant `<model>-fast`. `pricing` must then be the variant's; the executor sets
   * both after `decideFastMode` applied it. The loop still drops the parameter for a provider
   * whose `fastMode` is not true.
   */
  speed?: "fast";
  /**
   * Sampling temperature (spec D.4): sent only when the provider's capabilities say
   * `acceptsTemperature`; dropped for every other provider (the Anthropic adapter is one).
   */
  temperature?: number;
  phase?: "work" | "review";
  /** Hard cap on model calls in this run (defence in depth under the session step cap). */
  maxTurns?: number;
  cwd?: string;
  maxToolResultChars?: number;
  onEvent?: (ev: RunEvent) => void;
  approvals?: Set<string>;
  label?: string;
  /** The human's own channel: survives scoped and global stops. */
  protected?: boolean;
  /**
   * The caller's stop (the model watch's evals when the daemon shuts down, ADR 0089): an abort
   * ends the run like the kill switch does (`killed`), and a signal already aborted makes no
   * model call at all.
   */
  signal?: AbortSignal;
  /**
   * Session-scoped context pipeline (ADR 0003): tool results are compressed in the live zone
   * before they join the transcript, by a compressor this run begins on it (cross-turn
   * references never leave the run). Default: a run-private pipeline with the default settings.
   */
  context?: ContextPipeline;
  /** "off" bypasses every transform (critic, evals, model watch): results stay byte-identical. */
  compression?: "default" | "off";
  /** Whether the session routed this run's calls through the Headroom proxy (recorded on the Run). */
  headroomUsed?: boolean;
  /**
   * A task's run: the text it hears once when its next call would take it past its wrap-up
   * line (`wrapUpText`, ADR 0112), or the function that words it from the run's spend and cap
   * when it is sent (W15-16). Absent (chat, planning, reviews): it never hears one.
   */
  wrapUp?: string | ((spentUsdMicro: number, capUsdMicro: number) => string);
  /** What the person told this run since its last step (`Hear`, ADR 0129). Absent: nobody does. */
  hear?: Hear;
  /**
   * Anthropic's web search ('web-search', the owner's decision of 2026-11-02): offered on each
   * call while the run's token grants `web_search`, the provider runs it
   * (`ModelProvider.serverWebSearch`) and `pricing.searches` prices it. Each call's `max_uses` is
   * set here, in code: the smaller of `limit` less the searches made and what the money left
   * pays at `pricing.searches`'s worst case; 0 leaves the tool out. A refusal of the search (the
   * account switched it off, the server refused the project's lists) ends search for the run and
   * the call is made again without it, never a failure.
   */
  webSearch?: {
    /** Searches this run may still make (the task's cap less its earlier runs' searches). */
    limit: number;
    /**
     * The run's `max_uses`, decided once before its brief (W15-17, `searchOfferAtStart` in the
     * executor): the loop sends it unchanged while the offer stands. Absent: the loop decides it
     * at its first call with the same helper.
     */
    maxUses?: number;
    /** The project's lists in the server's form (`wiring/web-ports.ts`); never both. */
    allowedDomains?: string[];
    blockedDomains?: string[];
  };
}

/** Per-run context-layer measurement, recorded on the Run row (ADR 0003 section 3). */
export interface RunContextStats {
  /** Tool-result tokens as produced (estimated, counterfactual) and as sent. */
  tokensBefore: number;
  tokensAfter: number;
  saved: number;
  /** Distinct transform names applied in this run, first-use order. */
  transforms: string[];
  headroomUsed: boolean;
}

export type RunOutcome =
  | "completed"
  | "timeout"
  | "budget_exceeded"
  | "step_cap_exceeded"
  | "killed"
  | "needs_human"
  | "max_turns"
  | "error";

/**
 * The stop reason of a `model_call_end` for a call the kill switch or the run's timeout cut off
 * (L3-run-5): the call is booked like any call (its cost is on the ledger, the session and the
 * task), but it did not end. A reader that books cost counts it; a reader that takes the event as
 * the call's end (a spoken turn's held sentence, the time to first token) skips it, since its
 * text stopped mid-sentence and its `ttftMs` is the time to the cut when no token came.
 */
export const CUT_OFF_STOP_REASON = "aborted";

export type RunEvent =
  | { type: "run_start"; runId: string; model: string }
  | { type: "model_call_start"; turn: number; estimateUsdMicro: number }
  | { type: "text_delta"; text: string }
  | {
      type: "model_call_end";
      turn: number;
      usage: Usage;
      costUsdMicro: number;
      ttftMs: number;
      /** The provider's stop reason, or `CUT_OFF_STOP_REASON` for a call a stop cut off. */
      stopReason: string;
    }
  | { type: "tool_call"; id: string; name: string; input: unknown }
  | {
      type: "tool_result";
      id: string;
      name: string;
      chars: number;
      isError: boolean;
      durationMs: number;
    }
  | { type: "tool_denied"; id: string; name: string; code: string; reason: string }
  | { type: "injection_flagged"; tool: string; report: InjectionReport }
  /** ADR 0003: the numbers of one compressed tool result; never its content. */
  | {
      type: "context_compressed";
      tool: string;
      tokensBefore: number;
      tokensAfter: number;
      transforms: string[];
    }
  | { type: "warning"; message: string }
  /**
   * One web search the provider ran in a call ('web-search'): its words and its results' plain
   * fields (the page text stays sealed), or the error it gave; `flagged` when the plain fields
   * read like instructions (the injection scan).
   */
  | {
      type: "web_search";
      id: string;
      query: string;
      results: WebSearchHit[];
      errorCode?: string;
      flagged?: InjectionReport;
    }
  /**
   * The provider refused the call's web search ('web-search'): `off`, the account switched it
   * off; `lists`, it refused the project's site lists. The call is made again without it.
   */
  | { type: "web_search_refused"; reason: "off" | "lists"; message: string }
  /**
   * A call with web searches cost more than its worst case allowed for ('web-search'): its
   * results were larger than `WEB_SEARCH_RESULT_TOKENS` a search. The next call's precheck sees
   * the spend and refuses a call that no longer fits.
   */
  | {
      type: "web_search_overshoot";
      searches: number;
      costUsdMicro: number;
      estimateUsdMicro: number;
    }
  /**
   * The run's wrap-up line, at its first call (ADR 0112): its cap, the reserve and the line;
   * `saveOnly` when the budget is too small to wrap up; `firstCallUsdMicro`, that call's worst
   * case. Both drivers emit it, also when that first call is refused (a budget below it).
   */
  | {
      type: "budget_line";
      capUsdMicro: number;
      reserveUsdMicro: number;
      lineUsdMicro: number;
      firstCallUsdMicro: number;
      saveOnly: boolean;
    }
  /**
   * The run was told to wrap up (ADR 0112), once; `spentUsdMicro` is what it had spent then.
   * `lineUsdMicro`, `reserveUsdMicro` (F7): the line that applied, its reserve grown to two
   * steps at the run's size then when they cost more than the reserve fixed at its start.
   */
  | {
      type: "wrap_up_sent";
      spentUsdMicro: number;
      capUsdMicro: number;
      lineUsdMicro?: number;
      reserveUsdMicro?: number;
    }
  /**
   * l4-money-pause, run L4 (L4-money-106): a reply cut off at its output limit (U-085), paid for
   * (`costUsdMicro`, that call's cost) whatever came of it: `kept`, its complete tool calls that
   * ran (the cut one did not); `retry`, whether the run asks again (false: it ends as an error).
   * Before, only a bare `warning` said it, which no line of the session's log read.
   */
  | {
      type: "reply_cut";
      maxTokens: number;
      where: string;
      kept: number;
      costUsdMicro: number;
      retry: boolean;
    }
  | { type: "run_end"; outcome: RunOutcome; costUsdMicro: number; steps: number };

export interface RunResult {
  runId: string;
  outcome: RunOutcome;
  finalText: string;
  /**
   * The stop reason of the run's last model call; "max_tokens" means `finalText` was cut off
   * at the cap (the outcome stays "completed": the caller decides what a cut-off answer is).
   * Absent when no call returned (a refused first call) and from drivers that do not report it.
   */
  stopReason?: StopReason;
  messages: ChatMessage[];
  usage: Usage;
  costUsdMicro: number;
  modelCalls: number;
  toolCalls: number;
  ttftMs: number[];
  durationMs: number;
  /**
   * `source`: the error's `details.source` when it names one, e.g. `LOCAL_BUDGET_SOURCE` for a
   * refusal by the run's own `SessionBudget` rather than an outer cap. `resetAt` and `sourceId`:
   * a `provider_usage_limit` with when the credential's limit resets and the source it was
   * met on (ADR 0100).
   */
  error?: {
    code: string;
    message: string;
    source?: string;
    /** A budget refusal's `details.level` and `details.capUsdMicro` (ADR 0112). */
    level?: string;
    capUsdMicro?: number;
    /**
     * A budget refusal's `details.estimateUsdMicro`: the refused call's worst case, as the
     * precheck counted it (d1116-budget-all: a review refused at the task's budget says on its
     * card what it needs). Append-only; the SDK driver does not set it.
     */
    estimateUsdMicro?: number;
    resetAt?: string;
    sourceId?: string;
  };
  /**
   * The billing source the run's last call was booked to: the request's, or the one a routed
   * provider chose for the call (`ModelResponse.billing`, ADR 0100).
   */
  billingSourceId?: string;
  pending?: string;
  injectionReports: InjectionReport[];
  /** True when the loop stopped because the session says finish current, no new work. */
  finishCurrent: boolean;
  /** The run was told to wrap up (`RunRequest.wrapUp`, ADR 0112). */
  wrapUpSent: boolean;
  context: RunContextStats;
  /** Web searches the provider ran for this run, billed ('web-search'). */
  webSearches?: number;
  /** Every search result the run saw, by address, in order ('web-search'); not its page text. */
  searchResults?: WebSearchHit[];
  /** The provider refused the run's web search, and why ('web-search'). */
  webSearchRefused?: "off" | "lists";
}

export interface LoopDriverDeps {
  hooks: EnforcementHooks;
  kill: KillSwitch;
  clock: Clock;
}

const EMPTY_USAGE: Usage = {
  input_tokens: 0,
  output_tokens: 0,
  cache_read_input_tokens: 0,
  cache_creation_input_tokens: 0,
};

/**
 * A millisecond measurement as the run table stores it: a whole, non-negative integer. The
 * `ttft_ms` and `duration_ms` columns are INTEGER and the store rejects a fractional value;
 * `performance.now()` differences are fractional, so every measurement is rounded where it is
 * produced (this driver) and again where it is written (the executor, the critic). Null for
 * anything that is not a finite number (no call was made).
 */
export function wholeMs(ms: number | null | undefined): number | null {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return null;
  return Math.max(0, Math.round(ms));
}

/**
 * In-process agent loop over a ModelProvider. Used with the fake provider in tests and with
 * the Anthropic Messages adapter in production for specialists that do not need the full Claude
 * Code tool set. Every model call and tool call passes through EnforcementHooks.
 */
export class LoopAgentDriver {
  private readonly logger = log("agent-loop");

  constructor(private readonly deps: LoopDriverDeps) {}

  /**
   * l4-money-pause, run L4 (L4-money-103): what the project's budget or the month's cap still
   * allows a run of `scope` below `ceilingUsdMicro`, through the hooks every call of the run
   * meets (`EnforcementHooks.outerRemainder`); the executor caps the run there before it starts.
   */
  outerRemainder(
    scope: { humanId: string; projectId?: string; sessionId?: string; taskId?: string },
    ceilingUsdMicro: number,
  ): Promise<{ usdMicro: number; level: "project" | "month"; capUsdMicro: number } | undefined> {
    return this.deps.hooks.outerRemainder(scope, ceilingUsdMicro);
  }

  /** Text with the secret values handed to runs scrubbed out (`EnforcementHooks.redactKnown`). */
  redactKnown(text: string): string {
    return this.deps.hooks.redactKnown(text);
  }

  async run(req: RunRequest): Promise<RunResult> {
    const { clock } = this.deps;
    if (
      req.maxTokensCeiling !== undefined &&
      !(Number.isSafeInteger(req.maxTokensCeiling) && req.maxTokensCeiling > 0)
    ) {
      throw new ForerunnerError(
        "validation",
        `maxTokensCeiling must be a positive whole number, got ${String(req.maxTokensCeiling)}`,
      );
    }
    const claims = req.token.claims;
    const startedMono = clock.monotonic();
    const controller = new AbortController();
    const unregister = this.deps.kill.register({
      agentId: claims.agentId,
      sessionId: claims.sessionId,
      // A person's move of the task stops this run (`KillSwitch.stopTask`, U-039).
      ...(claims.taskId ? { taskId: claims.taskId } : {}),
      controller,
      label: req.label ?? `run ${claims.runId}`,
      protected: req.protected,
    });
    const runDeadlineMs = clock.now() + req.timeoutMs;
    const cancelTimeout = clock.setTimeout(
      () => controller.abort(new ForerunnerError("timeout", "run timeout")),
      req.timeoutMs,
    );
    const outer = req.signal;
    const onOuterAbort = () =>
      controller.abort(new ForerunnerError("killed", "run stopped by its caller"));
    if (outer?.aborted) onOuterAbort();
    else outer?.addEventListener("abort", onOuterAbort, { once: true });

    // The model the run's records name: the fast-mode variant when the run asks for it.
    const recordedModel = req.speed === "fast" ? fastModeVariantId(req.model) : req.model;
    const ctx: RunContext = {
      token: req.token,
      budget: req.budget,
      signal: controller.signal,
      runDeadlineMs,
      phase: req.phase ?? "work",
      model: recordedModel,
      provider: req.provider.name,
      billingSourceId: req.billingSourceId,
      ...(req.billing ? { billing: req.billing } : {}),
      approvals: req.approvals ?? new Set(),
      cwd: req.cwd,
    };

    const messages: ChatMessage[] = [...req.messages];
    const usage: Usage = { ...EMPTY_USAGE };
    let cost = 0;
    let modelCalls = 0;
    let toolCalls = 0;
    const ttfts: number[] = [];
    const reports: InjectionReport[] = [];
    let finalText = "";
    let stopReason: StopReason | undefined;
    let outcome: RunOutcome = "completed";
    let error: RunResult["error"];
    let pending: string | undefined;
    let finishCurrent = false;
    let wrapUpSent = false;
    // ADR 0112's wrap-up is due but waits while a search is pending ('web-search'): nothing may
    // follow the tool results of a mixed step, and a paused turn goes back as it is.
    let wrapUpDue = false;
    // F7: the line that applied when the wrap-up was decided (its reserve may have grown).
    let wrapLine: RunWrapUpLine | undefined;
    // 'web-search': whether this run may search (the token, the provider, the pricing), what it
    // searched and saw, and how often in a row the provider paused the turn.
    let searchOn =
      !!req.webSearch &&
      claims.allowedTools.includes(WEB_SEARCH_TOOL) &&
      req.provider.serverWebSearch === true &&
      typeof req.pricing.searches === "function";
    let searchesMade = 0;
    // W15-15: the run's one search offer (`max_uses`, fixed at its first call) and whether it
    // was dropped, which is for good.
    let searchFixed: number | undefined;
    let searchDropped = false;
    const searchResults: WebSearchHit[] = [];
    const searchQueries = new Map<string, string>();
    let webSearchRefused: "off" | "lists" | undefined;
    let pauses = 0;
    const emit = (ev: RunEvent) => req.onEvent?.(ev);
    const toolDefs = req.tools.definitions(
      claims.allowedTools,
      (s) => z.toJSONSchema(s) as Record<string, unknown>,
    );
    const maxTurns = req.maxTurns ?? 100;
    const pipeline =
      req.context ??
      new ContextPipeline(DEFAULT_CONTEXT_SETTINGS, (t) => req.provider.countTokens(t));
    const contextMark = pipeline.mark();
    const bypass = req.compression ?? "default";
    const maxToolResultChars = req.maxToolResultChars ?? 60_000;
    // One compressor per run: a cross-turn reference can only name a result in this transcript.
    const compressor = pipeline.beginRun({ maxChars: maxToolResultChars });
    // What the provider accepts (ADR 0072): a temperature or a speed it does not take is never
    // sent, whatever the run asked for.
    const caps = providerCapabilities(req.provider);
    const sendSpeed = req.speed === "fast" && caps.fastMode;
    const sendTemperature = req.temperature !== undefined && caps.acceptsTemperature;

    // The run's output-cap ceiling, clamped to the model's limit on the first turn: the run's
    // own, else room for a whole file when it can write files ('cost', L-15).
    const writesFiles = toolDefs.some((t) => FILE_WRITING_TOOLS.has(t.name));
    const roomForWrites = req.maxTokensCeiling === undefined && writesFiles;
    const ceilingAsked =
      req.maxTokensCeiling ?? (writesFiles ? WRITE_MAX_TOKENS_PER_CALL : undefined);
    let ceiling: number | undefined;
    // The prompt cache ('cost', L-15): what the previous call read from and wrote to it, when it
    // started, and how many messages it sent.
    let cachedPrefix = 0;
    let cacheFrom: number | undefined;
    let sentMessages = 0;
    // F7: whether the call that wrote that cache offered web search. A call whose tool set
    // differs (the offer dropped, or a call made again without it after a refusal) rewrites the
    // system and every message entry, so it is priced with nothing cached.
    let cachedWithSearch: boolean | undefined;
    // F7 (review of 2026-12-13): the most tokens one step's tool results added so far. The call
    // that would drop the search offer is priced as if the step before it adds as much.
    let largestStepTokens = 0;
    // After a reply cut off at the output limit (U-085, W15-13): the raised cap of the next
    // call only, how often nothing of a cut reply could be used, and what the next call is told
    // when the money below the run's line cannot raise its cap.
    let retryCap: number | undefined;
    let cutOffs = 0;
    let cutNote: { maxOut: number; text: string; always?: boolean } | undefined;

    emit({ type: "run_start", runId: claims.runId, model: recordedModel });
    try {
      for (let turn = 1; ; turn++) {
        if (turn > maxTurns) {
          outcome = "max_turns";
          break;
        }
        // Stopped between calls (the caller's signal, the kill switch, the timeout): no new call.
        if (controller.signal.aborted) throw controller.signal.reason;
        // ADR 0129: what the person said since the last step goes after its tool results, before
        // this call is priced; while a search is pending it waits, as the wrap-up below does.
        if (
          turn > 1 &&
          req.hear &&
          !wrapUpDue &&
          messages.at(-1)?.role === "user" &&
          pendingServerToolUses(messages).length === 0
        ) {
          const said = await req.hear({ atEnd: false });
          if (said) appendText(messages, said);
        }
        // The cached prefix counts only while the previous call's entry certainly lives; the
        // input is never less than that prefix plus what was added since (the count is an
        // estimate, the prefix the provider's own figure).
        const cachedLive =
          cacheFrom !== undefined && clock.now() - cacheFrom < CACHE_TTL_MS - CACHE_TTL_MARGIN_MS
            ? cachedPrefix
            : 0;
        const counted = loopCallTokens(
          (t) => req.provider.countTokens(t),
          req.system,
          messages,
          toolDefs,
        );
        const added =
          cachedLive > 0
            ? req.provider.countTokens(JSON.stringify(messages.slice(sentMessages)))
            : 0;
        const inputTokens = Math.max(counted, cachedLive + added);
        if (turn > 1) {
          const back = messages.slice(sentMessages).filter((m) => m.role !== "assistant");
          if (back.length > 0)
            largestStepTokens = Math.max(
              largestStepTokens,
              req.provider.countTokens(JSON.stringify(back)),
            );
        }
        // F7 (task Q): what this call reads from the cache, 0 once its tool set differs from the
        // call that wrote it (decided below with the search offer: the call that drops the offer
        // rewrites the conversation), and its price at an output cap.
        let cached = cachedLive;
        const priceAt = (n: number) => req.pricing.estimate(inputTokens, n, cached);
        const floor = req.maxTokensPerCall ?? DEFAULT_MAX_TOKENS_PER_CALL;
        if (turn === 1 && ceilingAsked !== undefined) {
          ceiling = await clampToModelLimit(
            req.provider,
            req.model,
            ceilingAsked,
            controller.signal,
            clock,
          );
        }
        // After a reply cut off at the output limit (U-085): the raised cap is this call's only.
        const raise = retryCap;
        retryCap = undefined;
        const callCeiling = Math.max(ceiling ?? floor, raise ?? 0);
        // The run's wrap-up line, once its first call fixed it (ADR 0112), and its spend so far.
        const fixedLine = ctx.phase === "work" ? req.budget.wrapUpLineOf(claims.runId) : undefined;
        const runSpent = req.budget.spentByRunId(claims.runId);
        // F7 (ADR 0112's amendment of 2026-12-13): the step at today's size, this call at its
        // usual output cap priced as the calls after it read the cache (the previous call's
        // prefix, also once its entry expired or the search offer dropped: that rewrites this
        // call, not the ones after it), and the line at it: the reserve kept to finish is at
        // least two such steps, so it grows with the context. The hooks decide the wrap-up on
        // the same step.
        const stepUsdMicro = req.pricing.estimate(inputTokens, floor, cachedPrefix);
        const lineNow = fixedLine ? lineAtStep(fixedLine, stepUsdMicro) : undefined;
        // F7 (review of 2026-12-13): the call after this one at the size it will have, given this
        // call's output cap `out` and `searches` searches: this call's input, its output, the
        // searches' results at their most, and tool results as large as the largest step so far.
        // Were it the call that drops the search offer, it reads nothing cached; the steps after
        // it read what this call caches.
        const nextCall = (out: number, searches: number): SearchDrop => {
          const tokens =
            inputTokens + out + searches * WEB_SEARCH_RESULT_TOKENS + largestStepTokens;
          return {
            usdMicro: req.pricing.estimate(tokens, floor, 0),
            stepUsdMicro: req.pricing.estimate(tokens, floor, inputTokens),
          };
        };
        // 'web-search' (W15-15): the offer is decided once, at the run's first call, and its
        // definition stays byte-identical while it stands: a changed `max_uses` or a dropped tool
        // rewrites the cached conversation (live check 2, F3: a quarter to a third of a research
        // run's cost). Every limit stays in code: `max_uses` is fixed at the smaller of the
        // searches left, `WEB_SEARCH_MAX_USES_PER_CALL` and what the money below the run's
        // wrap-up line pays (`searchOfferAtStart`, the executor's decision when it gave one);
        // every call that offers the tool counts the whole `max_uses` in its worst case; and the
        // tool is dropped, once and for good, at the first call where the searches left, the
        // money below the line or the room no longer cover it, or the run was told to wrap up
        // (a search never eats the reserve kept to finish, ADR 0107's amendment of 2026-11-08).
        // A search the last turn left pending runs at the start of this call whatever, so the
        // tool stays for it and its price is counted. Once the line is fixed the offer is
        // checked before the output cap, which then gets what the searches leave (W15-13); the
        // first call fixes the line from its own worst case, so there it comes after it.
        // F7 (task Q, ADR 0107's amendment of 2026-12-13): dropping the tool rewrites the cached
        // conversation, so the call after an offered one, priced with nothing cached at the size
        // it will have (`nextCall`), must fit below the line at that call too: the offer goes
        // while there is money for that drop, before the wrap-up (task Q: the drop was the
        // wrap-up and cost twice the reserve). A step that adds more than any before it (the
        // first always does: `largestStepTokens` is 0 at the first call) can still make the drop
        // the wrap-up; it is then priced in full, as `voids` below makes it.
        const pendingSearches = pendingServerToolUses(messages).length;
        const searchesLeft = Math.max(0, (req.webSearch?.limit ?? 0) - searchesMade);
        const offerStands = async (out: number): Promise<boolean> => {
          if (!searchOn || searchDropped || !searchFixed) return false;
          if (pendingSearches > 0) return true;
          if (wrapUpDue || wrapUpSent || searchesLeft < searchFixed) return false;
          const tokensUsdMicro = priceAt(out);
          // The line fixed at the first call (or the one this first call fixes), and at today's
          // step; the drop is checked at the line at its own step.
          const base =
            fixedLine ??
            req.budget.lineFor(claims.runId, claims.budgetUsdMicro, tokensUsdMicro, ctx.phase);
          const line = lineNow ?? base;
          const drop = nextCall(out, searchFixed);
          return searchOfferCovered({
            lineUsdMicro: line ? line.lineUsdMicro : Number.POSITIVE_INFINITY,
            spentUsdMicro: runSpent,
            callUsdMicro: tokensUsdMicro,
            searchesUsdMicro: req.pricing.searches?.(searchFixed) ?? 0,
            roomUsdMicro: await this.deps.hooks.callRoomUsdMicro(ctx),
            ...(base
              ? {
                  drop: {
                    usdMicro: drop.usdMicro,
                    lineUsdMicro: lineAtStep(base, drop.stepUsdMicro).lineUsdMicro,
                  },
                }
              : {}),
          });
        };
        let offered = fixedLine ? await offerStands(floor) : false;
        // F7: a call whose tool set differs from the call that wrote the cache reads nothing
        // from it: priced so, for the checks and the output cap alike.
        const voids = (offer: boolean) =>
          cachedWithSearch !== undefined && cachedWithSearch !== offer && pendingSearches === 0;
        if (fixedLine && voids(offered)) cached = 0;
        const searchesBefore = offered ? (req.pricing.searches?.(searchFixed ?? 0) ?? 0) : 0;
        const fitOutput = async (): Promise<number> => {
          if (callCeiling <= floor) return floor;
          let room = (await this.deps.hooks.callRoomUsdMicro(ctx)) - searchesBefore;
          // W15-13: one rule for a file-writing run's cap and the cut-off retry: a call is paid
          // only from the money below the run's wrap-up line, as a search is, so a larger cap
          // never brings a wrap-up the usual cap would not. The first call fixes the line from
          // its own worst case, so it keeps to half the fifth kept to wrap up and the reserve
          // does not grow (ADR 0112, its 'cost' amendment); after the wrap-up the reserve pays,
          // as it does every call of a run that finishes. F7: the line as it stands at today's
          // step; while the offer stands the output also leaves the next call, the one that
          // would drop the offer, room below the line at it (`nextCall`: this output joins it).
          if (roomForWrites || raise !== undefined) {
            if (fixedLine && lineNow) {
              if (!wrapUpSent) {
                room = Math.min(room, lineNow.lineUsdMicro - runSpent - searchesBefore);
                if (offered && pendingSearches === 0 && searchFixed) {
                  // The output and the drop after it, with the reserve at the drop's step:
                  // within the cap less the spend and the searches is below the line at it.
                  const base = fixedLine;
                  const most = searchFixed;
                  const withDrop = (n: number) => {
                    const drop = nextCall(n, most);
                    const reserve = lineAtStep(base, drop.stepUsdMicro).reserveUsdMicro;
                    return priceAt(n) + drop.usdMicro + reserve;
                  };
                  return Math.min(
                    fitMaxTokens(priceAt, floor, callCeiling, room),
                    fitMaxTokens(
                      withDrop,
                      floor,
                      callCeiling,
                      base.capUsdMicro - runSpent - searchesBefore,
                    ),
                  );
                }
              }
            } else if (ctx.phase === "work")
              room = Math.min(
                room,
                Math.max(
                  Math.floor((WRAP_UP_SHARE * claims.budgetUsdMicro) / WRAP_UP_CALLS),
                  priceAt(floor),
                ),
              );
          }
          return fitMaxTokens(priceAt, floor, callCeiling, room);
        };
        let maxOut = await fitOutput();
        let tokensWorstCase = priceAt(maxOut);
        if (searchOn && searchFixed === undefined) {
          searchFixed = Math.min(
            req.webSearch?.maxUses ??
              searchOfferAtStart({
                capUsdMicro: claims.budgetUsdMicro,
                firstCallUsdMicro: tokensWorstCase,
                perSearchUsdMicro: req.pricing.searches?.(1) ?? 0,
                searchesLeft,
                roomUsdMicro: await this.deps.hooks.callRoomUsdMicro(ctx),
                dropAt: (searches) => nextCall(maxOut, searches),
              }),
            searchesLeft,
            WEB_SEARCH_MAX_USES_PER_CALL,
          );
        }
        if (!fixedLine) {
          offered = await offerStands(maxOut);
          // F7: a run with no line (a review) that drops the offer reads nothing cached either.
          if (cached > 0 && voids(offered)) {
            cached = 0;
            maxOut = await fitOutput();
            tokensWorstCase = priceAt(maxOut);
          }
        }
        // Gone once, gone for the run: never offered again.
        if (searchFixed && !offered && !searchDropped && searchOn) searchDropped = true;
        const maxUses = offered ? (searchFixed ?? 0) : 0;
        // A retry the money below the line could not raise is asked to send less (U-085).
        if (cutNote && (cutNote.always || raise === undefined || maxOut <= cutNote.maxOut)) {
          appendText(messages, cutNote.text);
        }
        cutNote = undefined;
        const searchUsdMicro = maxUses > 0 ? (req.pricing.searches?.(maxUses) ?? 0) : 0;
        const estimate = tokensWorstCase + searchUsdMicro;
        // Every cap gets the whole worst case, the searches included; the run's wrap-up line is
        // fixed and checked on the tokens' worst case alone, so offering search moves neither
        // (review of 'web-search': ten searches' worst case kept 60% of a research run's cap in
        // reserve and told it to wrap up after a tenth).
        const pre = await this.deps.hooks.beforeModelCall(
          ctx,
          estimate,
          tokensWorstCase,
          stepUsdMicro,
        );
        if (pre.line) emit({ type: "budget_line", ...pre.line });
        // F7: the line that applied when the wrap-up was decided, said with it.
        if (pre.decision === "wrap_up" && pre.applied) wrapLine = pre.applied;
        if (pre.decision === "finish_current" && !finishCurrent) {
          finishCurrent = true;
          emit({
            type: "warning",
            message: "budget at 80% or reserve reached: finish the current task, start nothing new",
          });
        }
        // ADR 0112: the call that takes a task's run past its wrap-up line carries the wrap-up,
        // once, as a text block after the last tool results (never inside one). While a search
        // is pending or a paused turn is continued ('web-search'), it waits for the next call:
        // text after those tool results, or after a paused turn, would end the turn unfinished.
        if (pre.decision === "wrap_up") wrapUpDue = true;
        if (
          wrapUpDue &&
          req.wrapUp &&
          !wrapUpSent &&
          pendingSearches === 0 &&
          messages.at(-1)?.role !== "assistant"
        ) {
          wrapUpSent = true;
          finishCurrent = true;
          appendText(
            messages,
            typeof req.wrapUp === "function"
              ? req.wrapUp(req.budget.spentByRunId(claims.runId), claims.budgetUsdMicro)
              : req.wrapUp,
          );
          emit({
            type: "wrap_up_sent",
            spentUsdMicro: req.budget.spentByRunId(claims.runId),
            capUsdMicro: claims.budgetUsdMicro,
            ...(wrapLine
              ? {
                  lineUsdMicro: wrapLine.lineUsdMicro,
                  reserveUsdMicro: wrapLine.reserveUsdMicro,
                }
              : {}),
          });
        }
        emit({ type: "model_call_start", turn, estimateUsdMicro: estimate });
        modelCalls++;
        const callStart = clock.monotonic();
        const callStartedAt = clock.now();
        sentMessages = messages.length;
        const response = await collectStream(
          this.tapText(
            req.provider.stream({
              model: req.model,
              system: req.system,
              messages,
              tools: toolDefs,
              ...(maxUses > 0
                ? {
                    webSearch: {
                      maxUses,
                      ...(req.webSearch?.allowedDomains?.length
                        ? { allowedDomains: req.webSearch.allowedDomains }
                        : req.webSearch?.blockedDomains?.length
                          ? { blockedDomains: req.webSearch.blockedDomains }
                          : {}),
                    },
                  }
                : {}),
              max_tokens: maxOut,
              effort: req.effort,
              ...(req.thinking === "off" ? { thinking: "off" as const } : {}),
              ...(sendSpeed ? { speed: "fast" as const } : {}),
              ...(sendTemperature ? { temperature: req.temperature } : {}),
              // 'cost' (L-15): the conversation too, so each call reads what the last one sent.
              cache: { system: true, tools: true, messages: true },
              compression: bypass,
              origin: {
                label: req.label ?? `run ${claims.runId}`,
                sessionId: claims.sessionId,
                runId: claims.runId,
              },
              signal: controller.signal,
            }),
            emit,
          ),
          () => callStart,
          () => clock.monotonic(),
        );
        // The source a routed provider chose for this call pays for it (ADR 0100): the ledger
        // row, its kind and a subscription's plan share follow the call, not the run's default.
        // l4-cred-engine L4-creds-5: also for a call cut off by a stop (before, the abort branch
        // below booked it on the run's own source; only a finished call took the call's).
        const takeBilling = (b: CallBilling | undefined) => {
          if (!b) return;
          ctx.billingSourceId = b.sourceId;
          const share = b.planUsageShare;
          ctx.billing =
            b.kind === "api"
              ? undefined
              : {
                  kind: b.kind,
                  ...(typeof share === "number" ? { planUsageShare: () => share } : {}),
                };
        };
        if (response.stop_reason === "error") {
          if (controller.signal.aborted) {
            takeBilling(response.billing);
            // A call cut off by the kill switch or the timeout was billed for what the provider
            // reported before the stop (the input side on message_start): it stays in the run's
            // usage and cost, and it is booked once like any call (L3-run-5, live check 3): one
            // ledger row and the session's budget (`afterModelCall`, after the stop: Stop has
            // already revoked the token), then a `model_call_end`, from which the runner books
            // the task's cost and the executor the Run row's. Before, only the run's total had
            // it: the task read $0.01 while the session, Costs and the month read $0.00.
            // A call that reported nothing costs nothing and says no end, as before; a failed
            // booking is logged and never hides the stop. The end carries `CUT_OFF_STOP_REASON`,
            // so a reader of call ends (a spoken turn's sentence gate, the time to first token)
            // never takes the cut for a finished call (review of L3-run-5: a timed-out spoken
            // turn spoke its broken last sentence).
            const callCost = req.pricing.cost(response.usage);
            addUsage(usage, response.usage);
            cost += callCost;
            if (callCost > 0) {
              try {
                await this.deps.hooks.afterModelCall(ctx, response.usage, callCost, {
                  afterStop: true,
                });
              } catch (e) {
                this.logger.warn("the cost of a call cut off by a stop was not booked", {
                  runId: claims.runId,
                  usdMicro: callCost,
                  error: errorMessage(e),
                });
              }
              emit({
                type: "model_call_end",
                turn,
                usage: response.usage,
                costUsdMicro: callCost,
                ttftMs: wholeMs(response.time_to_first_token_ms) ?? 0,
                stopReason: CUT_OFF_STOP_REASON,
              });
            }
            throw controller.signal.reason;
          }
          // A credential at its limit, a credential Anthropic refused (U-078: a 401 or 403 key,
          // an expired sign-in), or none that can serve (ADR 0100): the code and the provider's
          // words reach the caller, which rests or marks the source and tells the person. Before,
          // a refusal became "model call failed", a passing error tried again at once.
          const failed = response.error;
          // 'web-search': the account switched search off, or the server refused the project's
          // lists. Search ends for this run and the same call is made again without the tool
          // (never without the lists, which the page reader keeps); the task never fails for it.
          if (
            failed &&
            maxUses > 0 &&
            pendingSearches === 0 &&
            (failed.code === WEB_SEARCH_OFF_CODE || failed.code === WEB_SEARCH_LISTS_CODE)
          ) {
            searchOn = false;
            webSearchRefused = failed.code === WEB_SEARCH_OFF_CODE ? "off" : "lists";
            emit({ type: "web_search_refused", reason: webSearchRefused, message: failed.message });
            continue;
          }
          if (
            failed &&
            (failed.code === USAGE_LIMIT_CODE ||
              failed.code === "unavailable" ||
              failed.code === "provider_auth")
          ) {
            throw new ForerunnerError(failed.code, failed.message, {
              details: {
                ...(failed.resetAt ? { resetAt: failed.resetAt } : {}),
                ...(failed.sourceId ? { sourceId: failed.sourceId } : {}),
              },
            });
          }
          throw new ForerunnerError("provider_error", "model call failed", { retryable: true });
        }
        takeBilling(response.billing);
        const callCost = req.pricing.cost(response.usage);
        addUsage(usage, response.usage);
        cost += callCost;
        cachedPrefix =
          response.usage.cache_read_input_tokens + response.usage.cache_creation_input_tokens;
        cacheFrom = callStartedAt;
        cachedWithSearch = maxUses > 0;
        // 'web-search': each search the provider ran is a line of the run's log and an audit row,
        // its results' plain fields pass the injection scan (the page text stays sealed: it
        // reaches the model without Forerunner's data envelope), and a call whose searches cost
        // more than allowed for is named.
        const searched = await this.searchesOf(response.content, searchQueries, ctx, emit);
        for (const s of searched.results) searchResults.push(s);
        for (const r of searched.flagged) reports.push(r);
        const billedSearches = response.usage.server_tool_use?.web_search_requests ?? searched.ran;
        searchesMade += billedSearches;
        if (billedSearches > 0 && callCost > estimate)
          emit({
            type: "web_search_overshoot",
            searches: billedSearches,
            costUsdMicro: callCost,
            estimateUsdMicro: estimate,
          });
        // Whole milliseconds from here on: the Run row's timing columns are integers.
        const ttftMs = wholeMs(response.time_to_first_token_ms) ?? 0;
        ttfts.push(ttftMs);
        await this.deps.hooks.afterModelCall(ctx, response.usage, callCost);
        emit({
          type: "model_call_end",
          turn,
          usage: response.usage,
          costUsdMicro: callCost,
          ttftMs,
          stopReason: response.stop_reason,
        });

        stopReason = response.stop_reason;
        const text = response.content
          .filter((b): b is Extract<ContentBlock, { type: "text" }> => b.type === "text")
          .map((b) => b.text)
          .join("");
        let toolUses = response.content.filter(
          (b): b is Extract<ContentBlock, { type: "tool_use" }> => b.type === "tool_use",
        );
        let content = response.content;
        // Cut off inside a tool call or before any text (U-085): the call being written when the
        // limit came (the reply's last block) is never run, and the next call is asked with a
        // larger limit, that call only, as far as the money below the run's line pays (W15-13).
        // The reply's complete tool calls before it are kept and run (a paid reply is not thrown
        // away), and the next call is told the cut one did not run; a reply with server blocks
        // goes back only whole, so nothing of it is kept. With nothing kept the reply is not
        // used, and after `CUT_OFF_RETRIES` the run ends as an error that says so.
        let keptFromCut = false;
        if (response.stop_reason === "max_tokens" && (toolUses.length > 0 || !text)) {
          const last = response.content.at(-1);
          const cutCall = last?.type === "tool_use" ? last : undefined;
          const kept = response.raw
            ? []
            : toolUses.filter((b) => b !== cutCall && !("_unparsed" in (b.input ?? {})));
          const where = cutCall
            ? `inside a ${cutCall.name} call`
            : toolUses[0]
              ? `inside a ${toolUses[0].name} call`
              : "before it said anything";
          const top = await clampToModelLimit(
            req.provider,
            req.model,
            CUT_OFF_MAX_TOKENS,
            controller.signal,
            clock,
          );
          const next = Math.min(maxOut * 4, top);
          const cutEvent = (retry: boolean) =>
            emit({
              type: "reply_cut",
              maxTokens: maxOut,
              where,
              kept: kept.length,
              costUsdMicro: callCost,
              retry,
            });
          if (kept.length > 0) {
            keptFromCut = true;
            toolUses = kept;
            content = response.content.filter((b) => b.type !== "tool_use" || kept.includes(b));
            if (next > maxOut) retryCap = next;
            cutEvent(true);
            emit({
              type: "warning",
              message: `the reply was cut off at the output limit (${maxOut} tokens) ${where}; its ${kept.length} complete tool call(s) ran, the cut one did not`,
            });
          } else {
            cutOffs++;
            if (cutOffs <= CUT_OFF_RETRIES && next > maxOut) {
              retryCap = next;
              // L4-money-106: a file-writing run cut off before it said anything was most likely
              // writing a file (a write_file whose end never came, or hidden thinking): it hears
              // the one-file-per-call note, not "Answer again, more briefly".
              cutNote = { maxOut, text: cutOffNote(maxOut, where, false, writesFiles) };
              cutEvent(true);
              // The next call's cap is what the money below the run's line pays, up to `next`
              // (live check 4: "asking again with up to 25232" for a call that got 4096).
              emit({
                type: "warning",
                message: `the reply was cut off at the output limit (${maxOut} tokens) ${where}; asking again`,
              });
              continue;
            }
            cutEvent(false);
            throw new ForerunnerError(
              "provider_error",
              `The reply was cut off at the output limit (${maxOut} tokens) ${where}, ${cutOffs} time(s); nothing from it was used. Work this large has to be written in smaller parts.`,
              { retryable: false, details: { stopReason: "max_tokens", maxTokens: maxOut } },
            );
          }
          if (cutCall) cutNote = { maxOut, text: cutOffNote(maxOut, where, true), always: true };
        }
        // A turn with a server tool's blocks, or a paused one, keeps the provider's own copy, which
        // goes back exactly as it came ('web-search').
        messages.push({
          role: "assistant",
          content,
          ...(response.raw ? { raw: response.raw } : {}),
        });
        if (text) finalText = text;
        // A paused turn (a long web search) goes back unchanged in the next call, which
        // continues it; a few times in a row at most, each counted as a step.
        if (response.stop_reason === "pause_turn") {
          pauses++;
          if (pauses > MAX_PAUSE_CONTINUATIONS)
            throw new ForerunnerError(
              "provider_error",
              `The provider paused this step ${pauses} times in a row while it searched the web; the run stopped there.`,
              { retryable: false, details: { stopReason: "pause_turn" } },
            );
          continue;
        }
        pauses = 0;

        if (toolUses.length === 0 || (response.stop_reason !== "tool_use" && !keptFromCut)) {
          if (response.stop_reason === "max_tokens") {
            emit({ type: "warning", message: "model hit max_tokens; output may be truncated" });
          }
          const said =
            req.hear && !wrapUpDue && turn < maxTurns ? await req.hear({ atEnd: true }) : null;
          if (said) {
            appendText(messages, said);
            continue;
          }
          break;
        }

        const results: ToolResultBlock[] = [];
        let paused = false;
        let endRun = false;
        for (const call of toolUses) {
          toolCalls++;
          emit({ type: "tool_call", id: call.id, name: call.name, input: call.input });
          const spec = req.tools.get(call.name);
          const t0 = clock.monotonic();
          if (!spec) {
            const denied = `tool "${call.name}" does not exist`;
            emit({
              type: "tool_denied",
              id: call.id,
              name: call.name,
              code: "tool_not_allowed",
              reason: denied,
            });
            results.push({
              type: "tool_result",
              tool_use_id: call.id,
              content: denied,
              is_error: true,
            });
            continue;
          }
          let decision: Awaited<ReturnType<EnforcementHooks["beforeToolCall"]>>;
          try {
            decision = await this.deps.hooks.beforeToolCall(ctx, spec, call.input);
          } catch (e) {
            if (e instanceof ForerunnerError && isFatal(e.code)) throw e;
            const code = e instanceof ForerunnerError ? e.code : "internal";
            const reason = errorMessage(e);
            emit({ type: "tool_denied", id: call.id, name: call.name, code, reason });
            results.push({
              type: "tool_result",
              tool_use_id: call.id,
              content: `DENIED (${code}): ${reason}`,
              is_error: true,
            });
            continue;
          }
          if (!decision.allowed) {
            paused = true;
            pending = decision.reason;
            results.push({
              type: "tool_result",
              tool_use_id: call.id,
              content: `PENDING: ${decision.reason}`,
              is_error: true,
            });
            continue;
          }
          const execResult = await this.executeTool(spec, decision.input, {
            runId: claims.runId,
            sessionId: claims.sessionId,
            agentId: claims.agentId,
            humanId: claims.ownerHumanId,
            projectId: claims.projectId,
            taskId: claims.taskId,
            allowedPaths: claims.allowedPaths,
            signal: controller.signal,
            cwd: req.cwd,
            approvalKey: decision.approvalKey,
            approvalInput: decision.approvalInput,
          });
          if (execResult.endRun && !execResult.isError) endRun = true;
          const post = await this.deps.hooks.afterToolCall(ctx, spec, call.input, execResult);
          if (post.report?.suspicious) {
            reports.push(post.report);
            emit({ type: "injection_flagged", tool: call.name, report: post.report });
          }
          // Live-zone compression (ADR 0003): lossless first, lossy last, measured, never fatal.
          let produced = post.content;
          try {
            const c = compressor.compressToolResult(post.content, call.name, bypass);
            produced = c.text;
            if (c.record.tokensAfter < c.record.tokensBefore) {
              emit({
                type: "context_compressed",
                tool: call.name,
                tokensBefore: c.record.tokensBefore,
                tokensAfter: c.record.tokensAfter,
                transforms: c.record.transforms,
              });
            }
          } catch (e) {
            emit({ type: "warning", message: `context compression skipped: ${errorMessage(e)}` });
          }
          const limit = maxToolResultChars;
          const content =
            produced.length > limit
              ? `${produced.slice(0, limit)}\n…[truncated ${produced.length - limit} chars]`
              : produced;
          results.push({
            type: "tool_result",
            tool_use_id: call.id,
            content,
            is_error: execResult.isError,
          });
          emit({
            type: "tool_result",
            id: call.id,
            name: call.name,
            chars: content.length,
            isError: !!execResult.isError,
            durationMs: wholeMs(clock.monotonic() - t0) ?? 0,
          });
        }
        messages.push({ role: "user", content: results });
        if (paused) {
          outcome = "needs_human";
          break;
        }
        // A tool said the run's work is done (`ToolResult.endRun`): no further call is made.
        if (endRun) break;
      }
    } catch (e) {
      const code = e instanceof ForerunnerError ? e.code : "internal";
      outcome = outcomeFor(code, controller.signal);
      const details = e instanceof ForerunnerError ? e.details : {};
      // A run refused at its first call (a budget below that call's worst case) still says its
      // line, "save only" (review of budget-stop): the refusal carries it.
      const line = modelCalls === 0 ? wrapUpLineIn(details) : undefined;
      if (line) emit({ type: "budget_line", ...line });
      error = {
        code,
        message: errorMessage(e),
        ...(typeof details.source === "string" ? { source: details.source } : {}),
        // A budget refusal's level and cap (ADR 0112): the pause names the limit that stopped it.
        ...(typeof details.level === "string" ? { level: details.level } : {}),
        ...(typeof details.capUsdMicro === "number" ? { capUsdMicro: details.capUsdMicro } : {}),
        ...(typeof details.estimateUsdMicro === "number"
          ? { estimateUsdMicro: details.estimateUsdMicro }
          : {}),
        ...(typeof details.resetAt === "string" ? { resetAt: details.resetAt } : {}),
        ...(typeof details.sourceId === "string" ? { sourceId: details.sourceId } : {}),
      };
      if (outcome === "error")
        this.logger.error("run failed", { runId: claims.runId, error: error.message });
    } finally {
      cancelTimeout();
      outer?.removeEventListener("abort", onOuterAbort);
      unregister();
    }
    emit({ type: "run_end", outcome, costUsdMicro: cost, steps: modelCalls + toolCalls });
    const measured = pipeline.savings(contextMark);
    return {
      context: {
        tokensBefore: measured.tokensBefore,
        tokensAfter: measured.tokensAfter,
        saved: measured.saved,
        transforms: measured.transforms,
        headroomUsed: req.headroomUsed ?? false,
      },
      runId: claims.runId,
      outcome,
      finalText,
      ...(stopReason !== undefined ? { stopReason } : {}),
      messages,
      usage,
      costUsdMicro: cost,
      modelCalls,
      toolCalls,
      ttftMs: ttfts,
      durationMs: wholeMs(clock.monotonic() - startedMono) ?? 0,
      error,
      pending,
      injectionReports: reports,
      finishCurrent,
      wrapUpSent,
      billingSourceId: ctx.billingSourceId,
      webSearches: searchesMade,
      searchResults,
      ...(webSearchRefused ? { webSearchRefused } : {}),
    };
  }

  /**
   * The web searches in one reply ('web-search'): for each result block, the search's words
   * (from its `server_tool_use`, in this reply or an earlier one), its results' plain fields
   * scanned for instructions, a `web_search` event and one audit row. `ran`: the searches that
   * returned results (the count when the provider reports no usage for them).
   */
  private async searchesOf(
    content: readonly ContentBlock[],
    queries: Map<string, string>,
    ctx: RunContext,
    emit: (ev: RunEvent) => void,
  ): Promise<{ results: WebSearchHit[]; flagged: InjectionReport[]; ran: number }> {
    const results: WebSearchHit[] = [];
    const flagged: InjectionReport[] = [];
    let ran = 0;
    for (const b of content) {
      if (b.type === "server_tool_use") {
        queries.set(b.id, typeof b.input.query === "string" ? b.input.query : "");
        continue;
      }
      if (b.type !== "server_tool_result") continue;
      const query = queries.get(b.tool_use_id) ?? "";
      if (!b.errorCode) ran++;
      results.push(...b.results);
      const plain = b.results.map((r) => [r.title, r.url, r.pageAge ?? ""].join("\n")).join("\n\n");
      const report = plain ? scanForInjection(plain, "web_page") : null;
      if (report?.suspicious) {
        flagged.push(report);
        emit({ type: "injection_flagged", tool: b.name, report });
      }
      emit({
        type: "web_search",
        id: b.tool_use_id,
        query,
        results: b.results,
        ...(b.errorCode ? { errorCode: b.errorCode } : {}),
        ...(report?.suspicious ? { flagged: report } : {}),
      });
      await this.deps.hooks.afterServerToolCall(
        ctx,
        b.name,
        { query },
        {
          summary: b.errorCode
            ? `failed: ${b.errorCode} (not billed)`
            : `${b.results.length === 1 ? "1 result" : `${b.results.length} results`}: ${b.results.map((r) => r.url).join(" ")}`,
          ...(report?.suspicious ? { flagged: report } : {}),
        },
      );
    }
    return { results, flagged, ran };
  }

  private async *tapText(
    stream: AsyncIterable<import("../provider/types.ts").StreamEvent>,
    emit: (ev: RunEvent) => void,
  ) {
    for await (const ev of stream) {
      if (ev.type === "text_delta") emit({ type: "text_delta", text: ev.text });
      yield ev;
    }
  }

  private async executeTool(
    spec: ToolSpec,
    input: unknown,
    ctx: import("./tools.ts").ToolExecutionContext,
  ) {
    const timeoutMs = spec.timeoutMs ?? 5 * 60 * 1000;
    const ac = new AbortController();
    const onAbort = () => ac.abort(ctx.signal.reason);
    ctx.signal.addEventListener("abort", onAbort, { once: true });
    const cancel = this.deps.clock.setTimeout(
      () => ac.abort(new ForerunnerError("timeout", `tool ${spec.name} timed out`)),
      timeoutMs,
    );
    try {
      const result = await Promise.race([
        spec.execute(input, { ...ctx, signal: ac.signal }),
        new Promise<never>((_, reject) =>
          ac.signal.addEventListener("abort", () => reject(ac.signal.reason), { once: true }),
        ),
      ]);
      return result;
    } catch (e) {
      if (ctx.signal.aborted)
        throw ctx.signal.reason instanceof Error
          ? ctx.signal.reason
          : new ForerunnerError("killed", "run aborted");
      return { content: `ERROR: ${errorMessage(e)}`, isError: true };
    } finally {
      cancel();
      ctx.signal.removeEventListener("abort", onAbort);
    }
  }
}

/** How long the loop waits for the provider's model limit before it goes on without a clamp. */
export const MODEL_LIMIT_WAIT_MS = 5_000;

/**
 * A run's ceiling no higher than the provider's `max_tokens` limit for the model, when the
 * provider reports one (`ModelProvider.maxOutputTokens`). A failed or absent read, or one that
 * takes longer than `MODEL_LIMIT_WAIT_MS`, leaves the ceiling as it is. The read is handed the
 * run's signal and raced against it: a run stopped or timed out while it waits ends at once.
 */
async function clampToModelLimit(
  provider: ModelProvider,
  model: string,
  ceiling: number,
  signal: AbortSignal,
  clock: Clock,
): Promise<number> {
  if (!provider.maxOutputTokens) return ceiling;
  if (signal.aborted) throw signal.reason;
  let cancelWait = () => {};
  let onAbort = () => {};
  const read = Promise.resolve()
    .then(() => provider.maxOutputTokens?.(model, { signal }))
    .catch(() => undefined);
  const waited = new Promise<undefined>((resolve) => {
    cancelWait = clock.setTimeout(() => resolve(undefined), MODEL_LIMIT_WAIT_MS);
  });
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
  });
  let limit: number | undefined;
  try {
    limit = await Promise.race([read, waited, aborted]);
  } finally {
    cancelWait();
    signal.removeEventListener("abort", onAbort);
  }
  return typeof limit === "number" && Number.isSafeInteger(limit) && limit > 0
    ? Math.min(ceiling, limit)
    : ceiling;
}

/**
 * The largest output cap in [floor, ceiling] whose estimate fits `room` (micro-USD), or the
 * floor when nothing fits (the precheck then refuses the call). `estimate` must not decrease
 * as the cap grows, which a price per output token guarantees.
 */
export function fitMaxTokens(
  estimate: (maxOut: number) => number,
  floor: number,
  ceiling: number,
  room: number,
): number {
  if (estimate(ceiling) <= room) return ceiling;
  if (estimate(floor) > room) return floor;
  let lo = floor;
  let hi = ceiling;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (estimate(mid) <= room) lo = mid;
    else hi = mid;
  }
  return lo;
}

/**
 * What the call after a reply cut off at the output limit is told (U-085, W15-13), as a text block
 * after the last tool results: the cut call did not run (`kept`: the calls before it did), or,
 * when the money below the run's line could not raise the limit, that nothing of the reply was
 * used and less must go in one reply. A run that can write files hears "one file per call" also
 * when the cut came before it said anything (L4-money-106, live check 4: a writer's whole file in
 * one reply was cut with nothing to show, and it was told only "Answer again, more briefly").
 */
export function cutOffNote(
  maxOut: number,
  where: string,
  kept: boolean,
  writesFiles = false,
): string {
  const said = `Your last reply was cut off at the output limit (${maxOut} tokens) ${where}`;
  if (kept)
    return `${said}, so that call did not run; the calls before it ran. Make it again on its own.`;
  return where === "before it said anything" && !writesFiles
    ? `${said}, and nothing of it was used. Answer again, more briefly.`
    : `${said}, and nothing of it was used. Send less in one reply: one file per call, short enough to fit.`;
}

/**
 * Add a text block to the conversation's last message, a user message (the tool results of the
 * last step, or the brief on a first call asked again): after its blocks, never inside a tool
 * result (ADR 0112).
 */
function appendText(messages: ChatMessage[], text: string): void {
  const last = messages.at(-1);
  if (last?.role !== "user") {
    messages.push({ role: "user", content: [{ type: "text", text }] });
    return;
  }
  // A new message object: the caller's own (the brief) is never changed.
  messages[messages.length - 1] = {
    ...last,
    content:
      typeof last.content === "string"
        ? [
            { type: "text", text: last.content },
            { type: "text", text },
          ]
        : [...last.content, { type: "text", text }],
  };
}

function addUsage(total: Usage, u: Usage): void {
  total.input_tokens += u.input_tokens;
  total.output_tokens += u.output_tokens;
  total.cache_read_input_tokens += u.cache_read_input_tokens;
  total.cache_creation_input_tokens += u.cache_creation_input_tokens;
  const searches = u.server_tool_use?.web_search_requests ?? 0;
  if (searches > 0)
    total.server_tool_use = {
      web_search_requests: (total.server_tool_use?.web_search_requests ?? 0) + searches,
    };
}

function isFatal(code: string): boolean {
  return ["budget_exceeded", "step_cap_exceeded", "timeout", "killed"].includes(code);
}

function outcomeFor(code: string, signal: AbortSignal): RunOutcome {
  if (code === "budget_exceeded") return "budget_exceeded";
  if (code === "step_cap_exceeded") return "step_cap_exceeded";
  if (code === "timeout") return "timeout";
  if (code === "killed") return "killed";
  if (signal.aborted) {
    const r = signal.reason;
    if (r instanceof ForerunnerError && r.code === "timeout") return "timeout";
    return "killed";
  }
  return "error";
}
