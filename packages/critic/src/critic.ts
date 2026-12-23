import type { BillingSourceKind, PricingTable } from "@forerunner/billing";
import { BUILTIN_PRICING } from "@forerunner/billing";
import {
  type Clock,
  type ErrorCode,
  errorMessage,
  ForerunnerError,
  log,
  newId,
  stripAnsi,
} from "@forerunner/platform";
import {
  type ContextPipeline,
  CREDENTIAL_REFUSAL_CODES,
  decideFastMode,
  type EffortLevel,
  FAST_MODE_AUDIT_TOOL,
  type FastModeDecision,
  fastModeAuditLine,
  fastModeOf,
  type LadderRung,
  type LoopAgentDriver,
  type Mode,
  type ModeDefault,
  type ModelTier,
  type ProviderRegistry,
  REVIEW_REFUSED,
  RUN_PERSIST_FAILED_AUDIT_TOOL,
  type RunEvent,
  type RunPricing,
  type RunResult,
  type SessionBudget,
  type SignedToken,
  type TokenIssuer,
  ToolRegistry,
  type ToolSpec,
  wholeMs,
} from "@forerunner/runtime";
import type {
  FindingRow,
  FindingStatus,
  JsonObject,
  JsonValue,
  RiskLevel,
  StateStore,
} from "@forerunner/state";
import { failedBeforeToo } from "./before-task.ts";
import { checkWritesFindings, wroteAny } from "./check-writes.ts";
import { cachesFinding, cachesInChange } from "./command-caches.ts";
import { docDriftFor } from "./docs-drift.ts";
import { type RenderOptions, renderEvidence, subjectLabel } from "./evidence.ts";
import { fingerprintOf } from "./fingerprint.ts";
import {
  ownWords,
  quotedWords,
  SIGNOFF_OPTIONS,
  signoffCard,
  signoffCardWords,
} from "./followup.ts";
import {
  measuredFindingOf,
  NOT_CAUSED_BY_TASK,
  resolvedByRerun,
  triedAction,
  triedProblems,
} from "./measured.ts";
import {
  type CriticModelPick,
  type CriticSettings,
  criticSettingsOf,
  pickCriticModel,
  stricterCeiling,
} from "./model.ts";
import { patternsFor } from "./patterns.ts";
import {
  ASKS_PERSON_RULE,
  applyVerdictRules,
  BLOCKING_SEVERITIES,
  type EscalationGrounds,
  maxSeverity,
  type RuledVerdict,
  severityIndex,
} from "./rules.ts";
import {
  confidenceOf,
  missingSkillsRefusal,
  missingSkillVerdicts,
  parseReviewFromText,
  SUBMIT_REVIEW_DESCRIPTION,
  SUBMIT_REVIEW_TOOL,
  type SubmitReview,
  type SubmitReviewInput,
  SubmitReviewSchema,
  severityOf,
} from "./schema.ts";
import {
  fileSessionReviewRequest,
  loadSessionReviewData,
  reviewSession,
  type SessionChecks,
  type SessionReviewData,
  sessionChecks,
} from "./session-review.ts";
import {
  type CheckCommand,
  type CheckRunner,
  findingForFailedCheck,
  findingForUnsteadyCheck,
  ranCheckLine,
  reviewTier0,
  runChecks,
} from "./tier0.ts";
import type {
  ReviewEvidence,
  ReviewFinding,
  ReviewInput,
  ReviewOutcome,
  ReviewOutput,
  ReviewSkillText,
  ReviewTier,
  RuleAdjustment,
  Verdict,
  VerificationRecord,
} from "./types.ts";

/**
 * The critic service (spec H, ADR 0028). One entry point, `review(input, ctx)`:
 *
 * - tier 0 runs the automated checks and no model (for a session subject: the deterministic
 *   session checks);
 * - tiers 1 to 3 pick the model from the spec table (capped by the project ceiling, read from
 *   the project row when the caller gives no settings), issue a capability token for the critic
 *   agent that allows exactly one tool (`submit_review`), and run the registry critic prompt
 *   over a clean context: system = the registry prompt, user = the rendered evidence and
 *   nothing else; tiers 2 and 3 first run the task's check commands (H.2 "tests run") and put
 *   the results in that evidence;
 * - the verdict comes back through the tool (or, as a fallback, as the JSON object the prompt
 *   describes), the code rules in rules.ts decide what it may be, failed required checks and
 *   unmet criteria become findings, doc drift is checked at tier 2+, and everything is
 *   persisted: a Run row for the critic call, the Review row, Finding rows with fingerprints,
 *   the sign-off request for tier 3 or a human verdict, the resolution of earlier findings, and
 *   lesson proposals for findings repeated across sessions.
 *
 * Every limit (budget, steps, wall clock, tools) is enforced by the runtime hooks the driver
 * calls; the critic adds nothing a prompt could loosen.
 */

/** Output tokens per critic call at every effort but `max` (`CriticDeps.maxTokensPerCall` overrides). */
export const REVIEW_TOKENS_PER_CALL = 8192;

/**
 * l4-selftasks-101 (live check 4, LC-C30; the owner's answer of 2026-11-16: a task's budget
 * counts "critics reviews, and fixes"; the session lead's D-L4-8): a review capped by its task's
 * budget sizes each call's `max_tokens` to the room left, from `REVIEW_TOKENS_PER_CALL` down to
 * this minimum (`RunRequest.maxTokensCeiling` with this as the floor). Before, every call asked
 * for 8,192 tokens out (USD 0.082 on Sonnet), so a task with less than that left after its work
 * could never be reviewed although light reviews cost USD 0.03 live. The hooks' precheck stays
 * the backstop: no call passes the task's budget.
 */
export const REVIEW_MIN_TOKENS_PER_CALL = 2048;

/**
 * At effort `max` the first call's `max_tokens` grows from `REVIEW_TOKENS_PER_CALL` up to this
 * ceiling, as far as the room left for the review pays for it at the loop's full-cap price
 * (`RunRequest.maxTokensCeiling`: run, session below its 80% line, human and project caps,
 * clamped to the model's output limit), and the verdict ends the run (`ToolResult.endRun`): no closing
 * call is priced after it. The live D.15 run of 2026-10-25 ended both tier 3 reviews (Opus 5.5,
 * effort max) at 8192 with no verdict. ADR 0028, amendment of 2026-10-26.
 */
export const MAX_EFFORT_TOKENS_CEILING = 24_000;

/**
 * d1116-budget-all: the input a review's call is priced with beside the critic's system prompt
 * when a work run keeps room in its task's budget for the review that follows it
 * (`CriticService.reviewCallUsdMicro`): the evidence of a typical task (its diff, the changed
 * files, the checks' output, the criteria). Live check 4 (LC-C32) re-checks it from the real
 * critic's first call.
 */
export const REVIEW_EVIDENCE_ALLOWANCE_TOKENS = 8_000;

/** One critic call's price before the review runs (`CriticService.reviewCallUsdMicro`). */
export interface ReviewCallPrice {
  /**
   * One call's worst case at the review's tier, with the model and the output cap the review
   * will use, on the system prompt plus `REVIEW_EVIDENCE_ALLOWANCE_TOKENS` of input: what the
   * hooks' precheck admits a call on, so room this size lets a call of a typical review pass.
   */
  worstUsdMicro: number;
  /**
   * The first call's whole price at the smallest output a review sized to its room asks for
   * (l4-selftasks-101): the system prompt plus `REVIEW_EVIDENCE_ALLOWANCE_TOKENS` of input and
   * `REVIEW_MIN_TOKENS_PER_CALL` out (the call's fixed cap when `maxTokensPerCall` is set; at
   * effort max the output cap, `REVIEW_TOKENS_PER_CALL`, as such a review is never sized down).
   * Below it the review is not started, and none of its checks runs (L4-money-303: before, the
   * floor was the output cap alone, so the checks ran and the first call was then refused).
   */
  floorUsdMicro: number;
  /** The review runs at effort max (its first call's cap grows to `MAX_EFFORT_TOKENS_CEILING`). */
  maxEffort: boolean;
}

/**
 * Run outcomes that only refuse further calls. After `submit_review` captured a verdict, the
 * call they refused was not needed, so the review is completed (the Run row keeps the run's
 * own outcome). A timeout, a kill or an error still name the review.
 */
const REFUSALS_AFTER_VERDICT: ReadonlySet<RunResult["outcome"]> = new Set([
  "budget_exceeded",
  "step_cap_exceeded",
  "max_turns",
]);

/**
 * A task review whose run a limit or a credential refused before the critic gave a verdict
 * (ADR 0112 point 5, ADR 0100 point 9; leftovers of wave 7): no review of the work happened, so
 * there is nothing to judge it by. Before, it became an "escalate" verdict with the finding
 * "Critic review did not complete (budget_exceeded)": the retry ladder counted it as a failed
 * try of the work, ran the specialist again up to four times and filed '"X" failed 4 times'
 * (a refused credential the same, beside the credential's own card). Now the review throws this
 * error (its Run row is kept, no Review or finding is written) and the session pauses the task
 * at that limit or lets it wait for the credential (`reviewRefusalOf` in the runtime). A
 * credential's refusal reaches here only when the routed provider found no other credential for
 * the call. Null for any other run.
 */
export function refusedReviewError(result: RunResult): ForerunnerError | null {
  const budget = result.outcome === "budget_exceeded";
  const code = result.error?.code;
  const credential = result.outcome === "error" && !!code && CREDENTIAL_REFUSAL_CODES.has(code);
  if (!budget && !credential) return null;
  const e = result.error;
  return new ForerunnerError(
    budget ? "budget_exceeded" : (code as ErrorCode),
    e?.message ?? "the review's call was refused",
    {
      details: {
        review: REVIEW_REFUSED,
        runId: result.runId,
        spentUsdMicro: result.costUsdMicro,
        ...(e?.level ? { level: e.level } : {}),
        ...(e?.source ? { source: e.source } : {}),
        ...(typeof e?.capUsdMicro === "number" ? { capUsdMicro: e.capUsdMicro } : {}),
        // d1116-budget-all: the refused call's worst case, so the card can say what it needs.
        ...(typeof e?.estimateUsdMicro === "number"
          ? { estimateUsdMicro: e.estimateUsdMicro }
          : {}),
        ...(e?.resetAt ? { resetAt: e.resetAt } : {}),
        ...(e?.sourceId ? { sourceId: e.sourceId } : {}),
      },
    },
  );
}

/**
 * The Run row's outcome of a run a limit or a credential refused: a budget's stays
 * `budget_exceeded`; a credential's is `usage_limit` (its limit, or none that may serve) or
 * `credential_refused` (Anthropic refused it), never the driver's `error`, which reads "Failed".
 */
export function credentialRunOutcome(result: Pick<RunResult, "outcome" | "error">): string {
  if (result.outcome !== "error") return result.outcome;
  if (result.error?.code === "provider_auth") return "credential_refused";
  return result.error && CREDENTIAL_REFUSAL_CODES.has(result.error.code) ? "usage_limit" : "error";
}

export interface CriticPromptSource {
  /** The markdown role prompt (registry critic/critic.md body). */
  prompt: string;
  /** `<name>@<semver>+<sha8>`; every Run row stores it (spec D). */
  promptVersion: string;
  max_effort?: EffortLevel;
}

export interface CriticDeps {
  store: StateStore;
  clock: Clock;
  tokens: TokenIssuer;
  driver: LoopAgentDriver;
  providers: ProviderRegistry;
  /** Provider the critic runs on; "anthropic" in production, "fake" in tests. */
  providerName: string;
  prompt: CriticPromptSource;
  pricing: (modelId: string) => RunPricing;
  billingSourceId: string;
  /** The critic AgentRow id: author of every row the critic writes and sender of its messages. */
  criticAgentId: string;
  ladder?: LadderRung[];
  modeDefaults?: Record<Mode, ModeDefault>;
  /** When given, evidence passes through it with bypass "off" so the records show no compression. */
  context?: ContextPipeline;
  checkRunner?: CheckRunner;
  render?: RenderOptions;
  /** Model calls allowed per review. Default 3: the review call, the tool result, a closing turn. */
  maxTurns?: number;
  maxTokensPerCall?: number;
  /**
   * Opus fast mode (spec D.20, ADR 0057): the billing facts the per-review decision needs
   * besides the project's `fast_mode` flag, read at every review: the kind of the source the
   * critic is billed to (`billingSourceId`; null for an API-style source the composition
   * does not name) and the price table in force (the variant needs its own row). Absent: an
   * API-style source and the built-in table, as for the executor without a billing port.
   */
  fastMode?: () => Promise<CriticFastModeFacts> | CriticFastModeFacts;
}

/** What the critic's fast-mode decision reads from the composition (ADR 0057). */
export interface CriticFastModeFacts {
  sourceKind: BillingSourceKind | null;
  pricing: PricingTable;
}

export interface ReviewContext {
  /** The session's token: the critic token copies its ids and never exceeds its budget or expiry. */
  sessionToken: SignedToken;
  budget: SessionBudget;
  /**
   * The project's settings object. Undefined: the service reads the project row named by the
   * token. Null: no settings (the ladder defaults apply).
   */
  projectSettings?: JsonObject | null;
  /** A ceiling for this review; the stricter of it and the project's `critic_ceiling` applies (D.3). */
  ceiling?: ModelTier;
  effortOffset?: -1 | 0 | 1;
  /** Cap for this review run; the session token's budget is the hard upper bound. */
  budgetUsdMicro?: number;
  /** Overrides the tier's default timeout (tier 1 keeps its 30 s target unless set). */
  timeoutMs?: number;
  signal?: AbortSignal;
  /** False skips every write (calibration). Default true. */
  persist?: boolean;
  /**
   * The task's check commands, run in `cwd` through the check runner at tiers 0, 2 and 3
   * before the review; their results join `evidence.checkResults`. Tier 1 is a light read
   * under 30 s and does not run commands: it records that in the evidence instead.
   */
  checks?: CheckCommand[];
  cwd?: string;
  /**
   * Read access to the task's folder (ADR 0104): read-only tools (the runtime's `read_file` and
   * `list_dir`) the critic may call besides `submit_review`, confined to `root` by its token's
   * paths and the hooks. Without it the critic reads only the rendered evidence.
   */
  project?: { root: string; tools: readonly ToolSpec[] };
  /**
   * skills-agents (SK-31; ADR 0124 amendments 2026-12-05 and 2026-12-13, F24 part B): the
   * skills the task's work run had and those on for the critic in the task's project, whose
   * texts a task review quotes after the criteria and may read with use_skill. Each of the work
   * run's needs one verdict; the critic's own that the run did not have are guidance on how to
   * review (fixup item 3). A session review and the monthly check (`calibrate`) carry none.
   */
  skills?: ReviewSkills;
  /**
   * helpers-visible (HL-16, ADR 0125): what the task's specialist asked its helpers, read after
   * the evidence (before the skills listing): per helper its ask, cost, whether it was used and
   * the hunks of the diff that match its draft, never the draft. A session review and the
   * monthly check carry none.
   */
  helpers?: ReviewHelpers;
  /** Human to address a sign-off request to. Default: the session token's owner. */
  humanId?: string | null;
  /**
   * The runtime files the person's questions card for this task when the verdict is not an
   * accept (U-022: the worker's report asks the person): a task's `human` verdict then files no
   * sign-off, so the person hears once, of the card that asks them (W15-28, design §4.3).
   */
  questionsCardInstead?: boolean;
  onEvent?: (ev: RunEvent) => void;
}

/** helpers-visible (HL-16): the "Helpers on this task" block of a task review. */
export interface ReviewHelpers {
  /** The block, exactly as the model reads it. */
  section: string;
  /** Its input tokens, priced into the review's calls as the skills listing's are. */
  tokens: number;
}

/**
 * skills-agents (SK-31) and F24 part B: a task review's skills, prepared by the runtime's
 * resolver: the skills the task's work run had (its Run row's record, each still on in the
 * project) and those on for the critic now. The critic token's `allowedSkills` are these claims.
 * They are not narrowed to the session's token (ADR 0124 amendment 2026-12-13,
 * W8j-lce-critic-skillread): the work run's skills were the session's when it ran, and a skill
 * switched on for the critic after the session started is the person's choice for this review;
 * use_skill still refuses one switched off since.
 */
export interface ReviewSkills {
  /** `name@version` of each skill in `texts`. */
  claims: readonly string[];
  /**
   * Each skill's text as the review quotes it, in order: the work run's (`use` "work", a verdict
   * each), then the critic's own that the run did not have (`use` "review", guidance).
   */
  texts: readonly ReviewSkillText[];
  /** The section's input tokens (`renderReviewSkills`), priced into the review call. */
  tokens: number;
  /** `use_skill`, registered beside `submit_review`. */
  tool: ToolSpec;
  /** The Run row's skills artifact (its names, versions and the section's tokens). */
  artifact: JsonObject;
  /** Books the skills for the review's run id before its first call; returns the clear. */
  open(runId: string): () => void;
}

/** Model calls a review that may read the project's files gets (it reads, then submits). */
export const READING_REVIEW_TURNS = 12;
/**
 * Wall clock for a light review that reads files (ADR 0104): the 30 s target stays the target
 * (the review's evidence says when it was missed), but a run that reads a few files is not cut
 * at it. Tiers 2 and 3 keep their own timeout.
 */
export const READING_REVIEW_TIMEOUT_MS = 180_000;

/**
 * F24 part B: submit_review refuses a review that leaves out a skill's verdict, so the critic is
 * told to call it again then (before: "exactly once").
 */
export const SYSTEM_SUFFIX =
  "\n\n## Returning the review\n\nCall the `submit_review` tool once with the complete review; " +
  "if it refuses the review, fix what it names and call it again. Text outside the tool is kept " +
  "only as a rationale.";

/**
 * Audit row written when the rules changed what the model returned (ADR 0042): the review,
 * the task, the tier and every adjustment (rule, from, to, reason); never the evidence.
 */
export const VERDICT_ADJUSTED_AUDIT_TOOL = "critic.verdict_adjusted";

const RISK_OF_SEVERITY: Record<string, RiskLevel> = {
  critical: "high",
  high: "high",
  medium: "medium",
  low: "low",
  info: "low",
};

/**
 * F24 (U-104): an earlier finding of these severities stays unfixed when an accept that writes
 * points of its own down does not name it resolved (it is accepted as it is instead).
 */
const CARRIED_SEVERITIES: ReadonlySet<string> = new Set(["medium", "high", "critical"]);

/** How the code words a criterion the critic marked unmet (a high finding). */
export const CRITERION_NOT_MET = "Acceptance criterion not met: ";
/**
 * How the code words a skill's entry the critic marked unmet (F24 part B, a high finding): a
 * skill of the work's run, and one of the critic's own that it chose to give an entry.
 */
const SKILL_NOT_MET = [
  /^Does not follow the (.+?) skill: /,
  /^Does not meet what the (.+?) skill asks: /,
];
/** How the code words a doc drift: the model's `doc_drift`, or its own check (tier 2+). */
export const DOC_DRIFT = "Doc drift: ";
/** What follows the module in the code's own doc drift finding. */
const CODE_DRIFT_MARK = " changed without its maintainer doc (";

/**
 * F24 fixup (U-104): what a review answered for itself in its structured fields. The carry rule
 * keeps an earlier serious finding the accept did not name, since the accept may have written it
 * down again lower. A finding the code made from an earlier structured answer needs no name: the
 * accept answers the same question again. In the real project, 3 of the 5 earlier serious
 * findings on the two tasks sent back once were "Acceptance criterion not met", and each accept
 * marked every criterion met in other words; carried, the drawer would say a criterion was not
 * met under a review that said it was.
 */
export interface AcceptJudged {
  /** The criteria it marks met, as `criterionKey` reads them (a skill's entry is no criterion). */
  met: readonly string[];
  /**
   * It lists at least as many criteria as the task has, and marks every one met. A skill's
   * entries are not counted: they answer for the skill, not for one of the task's criteria.
   */
  allMet: boolean;
  /** The skills (lower case) it gives entries for, every one of them met. */
  skillsMet: readonly string[];
  /** Its `doc_drift` says there is none. */
  noDrift: boolean;
  /** The code's own doc drift check ran on it (tier 2 and above) and wrote nothing down. */
  driftChecked: boolean;
}

/** A criterion's words without case, punctuation or extra spaces ("Tests pass." = "tests pass"). */
export function criterionKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** What a review's structured answer says (`AcceptJudged`); undefined without an answer. */
export function acceptJudged(
  submitted: SubmitReview | null,
  evidence: Pick<ReviewEvidence, "acceptanceCriteria">,
  tier: ReviewTier,
  findings: readonly Pick<ReviewFinding, "description">[],
): AcceptJudged | undefined {
  if (!submitted) return undefined;
  // F24 join (U-104): part B's entries for skills sit in the same list as the task's criteria;
  // counted as criteria, one criterion and one skill's entry read as "two of two criteria met".
  const criteria = submitted.criteria.filter((c) => !c.skill?.trim());
  const bySkill = new Map<string, boolean>();
  for (const c of submitted.criteria) {
    const skill = c.skill?.trim().toLowerCase();
    if (skill) bySkill.set(skill, (bySkill.get(skill) ?? true) && c.met);
  }
  const drift = findings.some((f) => f.description.startsWith(DOC_DRIFT));
  return {
    met: criteria.filter((c) => c.met).map((c) => criterionKey(c.text)),
    allMet:
      criteria.length > 0 &&
      criteria.length >= evidence.acceptanceCriteria.length &&
      criteria.every((c) => c.met),
    skillsMet: [...bySkill].filter(([, met]) => met).map(([skill]) => skill),
    noDrift: !drift && submitted.doc_drift !== undefined && noDocDrift(submitted.doc_drift),
    driftChecked: !drift && tier >= 2,
  };
}

/**
 * Whether an accept's own answer says an earlier finding the code made from an earlier answer is
 * fixed: an unmet criterion it marks met (the same words, or every criterion met), a skill the
 * work did not follow whose entry it now marks met (by the skill's name: a skill is judged
 * whole, and the critic rewords its entry), a doc drift it says is gone (the model's own in
 * `doc_drift`, the code's by its check running clean). Any other finding is the model's own
 * words, which this cannot match. A finding the runtime measured never reaches this: only a new
 * measurement closes it (`resolvedByRerun`, ADR 0104).
 */
export function judgedFixed(description: string, judged: AcceptJudged | undefined): boolean {
  if (!judged) return false;
  for (const re of SKILL_NOT_MET) {
    const skill = re.exec(description)?.[1];
    if (skill) return judged.skillsMet.includes(skill.trim().toLowerCase());
  }
  if (description.startsWith(CRITERION_NOT_MET))
    return (
      judged.allMet ||
      judged.met.includes(criterionKey(description.slice(CRITERION_NOT_MET.length)))
    );
  if (description.startsWith(DOC_DRIFT))
    return description.includes(CODE_DRIFT_MARK) ? judged.driftChecked : judged.noDrift;
  return false;
}

export class CriticService {
  private readonly logger = log("critic");

  constructor(private readonly deps: CriticDeps) {}

  async review(input: ReviewInput, ctx: ReviewContext): Promise<ReviewOutput> {
    validateInput(input);
    // Stopped before it began (the person cancelled the task while its page was being opened,
    // L-8): nothing is run, read or recorded, as for a review stopped before it finished.
    if (ctx.signal?.aborted)
      throw new ForerunnerError("killed", "the review was stopped before it began");
    const persist = ctx.persist !== false;
    if (input.tier === 0) {
      if (input.subject.kind === "session") {
        return reviewSession({
          store: this.deps.store,
          sessionId: input.subject.sessionId,
          criticAgentId: this.deps.criticAgentId,
          clock: this.deps.clock,
          tier: 0,
          persist,
          humanId: ctx.humanId ?? ctx.sessionToken.claims.ownerHumanId,
        });
      }
      const out = await reviewTier0({
        evidence: input.evidence,
        checks: ctx.checks,
        cwd: ctx.cwd,
        runner: this.deps.checkRunner,
        clock: this.deps.clock,
        signal: ctx.signal,
      });
      return persist ? this.persist(input, ctx, out, { openFindings: [], resolved: [] }) : out;
    }
    return this.modelReview(input, ctx, persist);
  }

  /**
   * The settings a review runs under: the context's `projectSettings` when given (null means
   * none), else the project row of the token's project; the context's own ceiling and offset
   * are folded in, and of two ceilings the stricter one wins (D.3). Read from the store so a
   * caller that forgets the settings cannot raise the critic above the project's ceiling.
   */
  async settingsFor(
    ctx: Pick<ReviewContext, "sessionToken" | "projectSettings" | "ceiling" | "effortOffset">,
  ): Promise<CriticSettings> {
    return mergeSettings({ ...ctx, projectSettings: await this.projectSettingsOf(ctx) });
  }

  /** The project's settings object a review runs under (see `settingsFor`). */
  private async projectSettingsOf(
    ctx: Pick<ReviewContext, "sessionToken" | "projectSettings">,
  ): Promise<JsonObject | null> {
    if (ctx.projectSettings !== undefined) return ctx.projectSettings;
    const projectId = ctx.sessionToken.claims.projectId;
    return projectId ? ((await this.deps.store.project.get(projectId))?.settings ?? null) : null;
  }

  /**
   * Opus fast mode for this review (spec D.20, ADR 0057): the project's flag on an Opus pick
   * goes fast on an API-style source and a provider that offers it; the same rules as a
   * specialist run (`decideFastMode`), on the loop driver the critic always uses.
   */
  private async fastModeFor(
    pick: CriticModelPick,
    projectSettings: JsonObject | null,
    provider: { name: string; fastMode?: boolean },
  ): Promise<{ decision: FastModeDecision; sourceKind: BillingSourceKind | null }> {
    const enabled = fastModeOf(projectSettings);
    if (!enabled || pick.tier !== "opus") return { decision: { kind: "off" }, sourceKind: null };
    const facts = (await this.deps.fastMode?.()) ?? {
      sourceKind: null,
      pricing: BUILTIN_PRICING,
    };
    const decision = decideFastMode({
      enabled,
      tier: pick.tier,
      model: pick.model,
      driver: "loop",
      sourceKind: facts.sourceKind,
      provider,
      pricing: facts.pricing,
    });
    return { decision, sourceKind: facts.sourceKind };
  }

  /**
   * The model that would review at this tier for this context (for plans and the UI), from the
   * settings in the context alone; `settingsFor` adds the project row.
   */
  modelFor(
    tier: Exclude<ReviewTier, 0>,
    ctx: Pick<ReviewContext, "projectSettings" | "ceiling" | "effortOffset" | "timeoutMs">,
  ): CriticModelPick {
    return this.pickFor(tier, mergeSettings(ctx), ctx.timeoutMs);
  }

  /**
   * d1116-budget-all (the owner's "yes it should count critics reviews, and fixes."): what one
   * call of a review at `tier` may cost before it runs, under the project's settings: its model
   * (`pickFor`), its output cap (`maxTokensPerCall`, else `REVIEW_TOKENS_PER_CALL`; at effort max
   * `MAX_EFFORT_TOKENS_CEILING`) and its system prompt plus `REVIEW_EVIDENCE_ALLOWANCE_TOKENS`,
   * priced as the loop prices a call (`RunPricing.estimate`). A work run keeps room for its review
   * with it, and the runner starts no review below `floorUsdMicro`. Reads no store and makes no
   * call; fast mode is not priced (it is a choice made at the review).
   */
  reviewCallUsdMicro(
    tier: Exclude<ReviewTier, 0>,
    projectSettings: JsonObject | null,
    /**
     * skills-agents (SK-31), F24 part B: the tokens of the review's skills section (the texts of
     * the task's skills and the critic's, `renderReviewSkills`; 0: none), input of every call of
     * the review like its system prompt.
     */
    skillTokens = 0,
  ): ReviewCallPrice {
    const pick = this.pickFor(tier, mergeSettings({ projectSettings }));
    const pricing = this.deps.pricing(pick.model);
    const provider = this.deps.providers.get(this.deps.providerName);
    const system =
      provider.countTokens(`${this.deps.prompt.prompt}${SYSTEM_SUFFIX}`) + Math.max(0, skillTokens);
    const out = this.deps.maxTokensPerCall ?? REVIEW_TOKENS_PER_CALL;
    const maxEffort = pick.effort === "max";
    const cap = maxEffort ? Math.max(out, MAX_EFFORT_TOKENS_CEILING) : out;
    // The least a first call asks for: a review at effort max is never sized down (its calls ask
    // for `out`, growing to the ceiling as the room pays), so its floor is priced at `out`; every
    // other review its task's budget caps may go down to REVIEW_MIN_TOKENS_PER_CALL.
    const least = maxEffort ? out : (this.deps.maxTokensPerCall ?? REVIEW_MIN_TOKENS_PER_CALL);
    return {
      worstUsdMicro: pricing.estimate(system + REVIEW_EVIDENCE_ALLOWANCE_TOKENS, cap),
      floorUsdMicro: pricing.estimate(system + REVIEW_EVIDENCE_ALLOWANCE_TOKENS, least),
      maxEffort,
    };
  }

  private pickFor(
    tier: Exclude<ReviewTier, 0>,
    settings: CriticSettings,
    timeoutMs?: number,
  ): CriticModelPick {
    return pickCriticModel(tier, {
      provider: this.deps.providerName,
      ceiling: settings.ceiling,
      effortOffset: settings.effortOffset,
      maxEffort: this.deps.prompt.max_effort,
      ladder: this.deps.ladder,
      modeDefaults: this.deps.modeDefaults,
      timeoutMs,
    });
  }

  private async modelReview(
    input: ReviewInput,
    ctx: ReviewContext,
    persist: boolean,
  ): Promise<ReviewOutput> {
    const { clock, store } = this.deps;
    const tier = input.tier as Exclude<ReviewTier, 0>;
    const t0 = clock.monotonic();
    const projectSettings = await this.projectSettingsOf(ctx);
    const pick = this.pickFor(tier, mergeSettings({ ...ctx, projectSettings }), ctx.timeoutMs);
    if (ctx.timeoutMs !== undefined) pick.timeoutMs = ctx.timeoutMs;
    const provider = this.deps.providers.get(this.deps.providerName);
    // Fast mode (spec D.20, ADR 0057): the run's records and price name the variant.
    const { decision: fast, sourceKind } = await this.fastModeFor(pick, projectSettings, provider);
    const runModel = fast.kind === "applied" ? fast.variant : pick.model;
    const parent = this.deps.tokens.verify(ctx.sessionToken, clock.now());
    const runId = newId(clock.now());
    const taskId = input.subject.kind === "task" ? input.subject.taskId : undefined;

    // Earlier open findings on the task: shown to the critic, resolved by its verdict.
    const openFindings: FindingRow[] = persist && taskId ? await store.finding.openFor(taskId) : [];
    // Session subject: the deterministic checks (plan, cost, honesty) join the model's findings,
    // and the facts they checked (plan, summary, spend) are what the model reads.
    const sessionData =
      input.subject.kind === "session"
        ? await loadSessionReviewData(store, input.subject.sessionId)
        : null;
    const sessionCode: SessionChecks | null = sessionData ? sessionChecks(sessionData) : null;
    let effective = sessionData ? withSessionEvidence(input, sessionData) : input;

    // The task's checks run before the model reads, at every tier (ADR 0104: the project's
    // build, lint and tests always run for a code task and are never a level): the results
    // join the evidence, so a failed check is a finding and the model sees the output.
    const preEvidence: string[] = [];
    const checks = ctx.checks ?? [];
    if (checks.length > 0) {
      const ran = await runChecks(checks, {
        cwd: ctx.cwd,
        runner: this.deps.checkRunner,
        signal: ctx.signal,
      });
      effective = {
        ...effective,
        evidence: {
          ...effective.evidence,
          checkResults: [...(effective.evidence.checkResults ?? []), ...ran],
        },
      };
      preEvidence.push(...ran.map(ranCheckLine));
    }

    // F24 part B: the skills' texts go under their own section of the evidence.
    if (input.subject.kind === "task" && ctx.skills?.claims.length && ctx.skills.texts.length)
      effective = { ...effective, evidence: { ...effective.evidence, skills: ctx.skills.texts } };
    const rendered = renderEvidence(
      effective,
      { openFindings },
      { ...this.deps.render, pipeline: this.deps.render?.pipeline ?? this.deps.context },
    );
    // Read access to the task's folder (ADR 0104): read-only tools besides submit_review.
    const readTools = input.subject.kind === "task" && ctx.project ? [...ctx.project.tools] : [];
    const readRoot = readTools.length ? ctx.project?.root : undefined;
    if (readTools.length && ctx.timeoutMs === undefined)
      pick.timeoutMs = Math.max(pick.timeoutMs, READING_REVIEW_TIMEOUT_MS);
    // skills-agents (SK-31), F24 part B: a task review's skills, as the runtime chose them (the
    // work run's and the critic's own); not narrowed to the session's token (W8j).
    const skills = input.subject.kind === "task" && ctx.skills?.claims.length ? ctx.skills : null;
    const skillClaims = skills ? [...skills.claims] : [];
    // F24 part B fixup (item 3): only the work run's skills need a verdict; the critic's own
    // are guidance on how to review.
    const skillNames = skills
      ? skills.texts.filter((t) => t.use === "work").map((t) => t.name)
      : [];
    // The critic's own token: the session's ids and budget, the submit tool and the read tools
    // when it may read the task's folder (only that folder), nothing else (H.1).
    const token = this.deps.tokens.issue({
      runId,
      sessionId: parent.sessionId,
      agentId: this.deps.criticAgentId,
      ownerHumanId: parent.ownerHumanId,
      projectId: parent.projectId,
      taskId: taskId ?? parent.taskId,
      allowedTools: [
        SUBMIT_REVIEW_TOOL,
        ...readTools.map((t) => t.name),
        ...(skills ? [skills.tool.name] : []),
      ],
      allowedPaths: readRoot ? [readRoot] : [],
      allowedDomains: [],
      grantedSecrets: [],
      ...(skills ? { allowedSkills: skillClaims } : {}),
      budgetUsdMicro: Math.min(ctx.budgetUsdMicro ?? parent.budgetUsdMicro, parent.budgetUsdMicro),
      depth: Math.min(parent.depth + 1, parent.maxDepth),
      maxDepth: parent.maxDepth,
      autonomy: parent.autonomy,
      planApproved: parent.planApproved,
      expiresAt: new Date(
        Math.min(new Date(parent.expiresAt).getTime(), clock.now() + pick.timeoutMs),
      ).toISOString(),
    });

    let captured: SubmitReview | null = null;
    // Effort max (tier 3 on Opus, or tier 2 raised by the slider): the verdict ends the run and
    // the first call's cap is sized from the review's budget. Every other effort is unchanged.
    const maxEffort = pick.effort === "max";
    // l4-selftasks-101: a task's own budget caps this review (`ReviewContext.budgetUsdMicro`) below
    // one call's worst case at the usual cap: its calls are sized to the room. A review its task's
    // budget does not hold back asks for the usual cap as before (a session's or a project's
    // budget then refuses it as it always did).
    const sizedToRoom =
      !maxEffort &&
      this.deps.maxTokensPerCall === undefined &&
      ctx.budgetUsdMicro !== undefined &&
      ctx.budgetUsdMicro < parent.budgetUsdMicro &&
      ctx.budgetUsdMicro <
        this.deps
          .pricing(runModel)
          .estimate(
            provider.countTokens(`${this.deps.prompt.prompt}${SYSTEM_SUFFIX}`) +
              REVIEW_EVIDENCE_ALLOWANCE_TOKENS +
              (skills?.tokens ?? 0) +
              (ctx.helpers?.tokens ?? 0),
            REVIEW_TOKENS_PER_CALL,
          );
    const tools = new ToolRegistry().register(
      submitReviewTool(
        (r) => {
          if (!captured) captured = r;
        },
        { endRun: maxEffort, requiredSkills: skillNames },
      ),
    );
    for (const t of readTools) tools.register(t);
    if (skills) tools.register(skills.tool);
    const label = subjectLabel(input.subject);
    if (fast.kind !== "off") {
      if (persist)
        await this.auditFastMode(fast, { runId, taskId, tier, pick, parent, sourceKind });
      if (fast.kind === "ignored")
        ctx.onEvent?.({
          type: "warning",
          message: `fast mode is on for this project but this review stays at the standard speed: ${fast.reason}`,
        });
    }

    let result: RunResult;
    // skills-agents (SK-31): use_skill reads the versions booked for this review's run.
    const closeSkills = skills ? skills.open(runId) : () => undefined;
    try {
      result = await this.deps.driver.run({
        token,
        budget: ctx.budget,
        provider,
        model: pick.model,
        billingSourceId: this.deps.billingSourceId,
        system: `${this.deps.prompt.prompt}${SYSTEM_SUFFIX}`,
        messages: [
          {
            role: "user",
            content: [rendered.text, ctx.helpers?.section]
              .filter((s): s is string => !!s)
              .join("\n\n"),
          },
        ],
        tools,
        pricing: this.deps.pricing(runModel),
        ...(fast.kind === "applied" ? { speed: "fast" as const } : {}),
        timeoutMs: pick.timeoutMs,
        maxTurns: this.deps.maxTurns ?? (readTools.length || skills ? READING_REVIEW_TURNS : 3),
        ...(readRoot ? { cwd: readRoot } : {}),
        // l4-selftasks-101: a review its task's budget caps sizes each call to the room, between
        // the minimum and the usual cap; every other review asks for the usual cap.
        maxTokensPerCall:
          this.deps.maxTokensPerCall ??
          (sizedToRoom ? REVIEW_MIN_TOKENS_PER_CALL : REVIEW_TOKENS_PER_CALL),
        ...(maxEffort
          ? { maxTokensCeiling: MAX_EFFORT_TOKENS_CEILING }
          : sizedToRoom
            ? { maxTokensCeiling: REVIEW_TOKENS_PER_CALL }
            : {}),
        effort: pick.effort,
        phase: "review",
        label: `critic tier ${tier} on ${label}`,
        // The review's stop ends the critic's own run, also one that starts after the stop (L-8,
        // live check of phase C: a Cancel in the first moment of "Being reviewed" stopped the
        // review, but the critic's run began after it, under the task's claim on no signal, and
        // its calls ran on to an accept). A signal already aborted makes no call.
        ...(ctx.signal ? { signal: ctx.signal } : {}),
        onEvent: ctx.onEvent,
        // ADR 0003: every critic call bypasses the context layer's compression, on the session
        // pipeline when one is wired so its records show the bypass.
        context: this.deps.context,
        compression: "off",
      });
    } catch (e) {
      // The driver reports limits as outcomes; anything that still throws is an internal error.
      this.logger.error("critic run threw", { error: errorMessage(e), runId });
      result = failedRun(runId, errorMessage(e));
    } finally {
      closeSkills();
    }

    const verdictCaptured = (captured as SubmitReview | null) !== null;
    // F24 part B: a verdict in text that leaves out a skill's verdict is no verdict, as
    // submit_review refuses it.
    const fromText = captured ? null : parseReviewFromText(result.finalText);
    const submitted: SubmitReview | null =
      captured ??
      (fromText && missingSkillVerdicts(fromText, skillNames).length === 0 ? fromText : null);
    // A task review a limit or a credential refused before any verdict is no review (see
    // `refusedReviewError`): its Run row is written below, then the refusal goes to the caller.
    const refused =
      persist && taskId && !submitted && !ctx.signal?.aborted ? refusedReviewError(result) : null;
    // A limit that refused a call after the verdict was captured refused a call the review did
    // not need: the review completed with that verdict.
    const refusedAfterVerdict = verdictCaptured && REFUSALS_AFTER_VERDICT.has(result.outcome);
    const outcome: ReviewOutcome =
      result.outcome === "completed" || refusedAfterVerdict
        ? submitted
          ? "completed"
          : "no_verdict"
        : runOutcomeOf(result.outcome);

    const built = this.buildVerdict(effective, submitted, outcome, result, sessionCode, {
      unavailable: rendered.unavailable,
      limits: effective.evidence.limits ?? [],
      outcome,
    });
    const output: ReviewOutput = {
      ...built,
      model: runModel,
      tier,
      durationMs: Math.max(0, Math.round(clock.monotonic() - t0)),
      costUsdMicro: result.costUsdMicro,
      outcome,
      ...(outcome !== "completed" && result.error
        ? { runError: { code: result.error.code, message: result.error.message } }
        : {}),
      patterns: [],
      lessonProposals: [],
      promptVersion: this.deps.prompt.promptVersion,
      runId,
      ...(input.subject.kind === "task"
        ? { verification: verificationOf(effective.evidence) }
        : {}),
    };
    output.evidence.push(
      ...preEvidence,
      `prompt:${this.deps.prompt.promptVersion}`,
      `run:${runId}`,
    );
    if (refusedAfterVerdict) {
      output.evidence.push(
        `run: ${result.outcome} after the verdict was recorded (a call after submit_review was refused)`,
      );
    }
    if (rendered.compression.length) {
      output.evidence.push(
        `context: ${rendered.compression.length} evidence block(s) sent uncompressed (bypass)`,
      );
    }
    if (tier === 1 && output.durationMs > pick.targetMs) {
      output.evidence.push(`timing: ${output.durationMs} ms, over the ${pick.targetMs} ms target`);
    }
    if (!persist) return output;

    // A Run row for the critic call (spec D: every run stores model, settings, prompt version).
    try {
      await store.run.insert({
        id: runId,
        task_id: taskId ?? null,
        session_id: parent.sessionId,
        specialist: "critic",
        model: runModel,
        provider: provider.name,
        effort: pick.effort,
        prompt_version: this.deps.prompt.promptVersion,
        // The source that paid the review (a routed provider chooses it per call, ADR 0100).
        billing_source_id: result.billingSourceId ?? this.deps.billingSourceId,
        tokens_in: result.usage.input_tokens,
        tokens_out: result.usage.output_tokens,
        cache_read_tokens: result.usage.cache_read_input_tokens,
        cache_write_tokens: result.usage.cache_creation_input_tokens,
        cost_usd_micro: result.costUsdMicro,
        // Integers only: the timing columns are INTEGER and the store rejects a fraction.
        ttft_ms: wholeMs(result.ttftMs[0]),
        duration_ms: wholeMs(result.durationMs),
        // A credential that could not serve the review is no failure of it (ADR 0100).
        outcome: refused ? credentialRunOutcome(result) : result.outcome,
        depth: token.claims.depth,
        timed_out: result.outcome === "timeout",
        tokens_before_compression: rendered.compression.reduce((s, r) => s + r.tokensBefore, 0),
        tokens_after_compression: rendered.compression.reduce((s, r) => s + r.tokensAfter, 0),
        // skills-agents (SK-31): the review's skills and its section's tokens, so the review
        // samples' fold takes the section's price out of what a review costs.
        ...(skills ? { artifacts: [skills.artifact] } : {}),
        author_agent: this.deps.criticAgentId,
      });
    } catch (e) {
      // The review is not lost because its Run row was refused (the first live run lost every
      // critic Run row to a fractional `ttft_ms`, silently): the Review and Finding rows are
      // still written below, and the failure is logged and audited with the run id and the
      // store's message. The prompt and the evidence never enter either.
      const error = errorMessage(e);
      this.logger.error("critic run row not persisted", { runId, error });
      try {
        await store.auditLog.append({
          session_id: parent.sessionId,
          run_id: runId,
          agent_id: this.deps.criticAgentId,
          human_id: parent.ownerHumanId,
          tool: RUN_PERSIST_FAILED_AUDIT_TOOL,
          input_summary: JSON.stringify({ runId, specialist: "critic", tier }),
          result_summary: error,
          allowed: false,
          denied_reason: error,
          cost_usd_micro: 0,
          occurred_at: clock.nowIso(),
        });
      } catch (auditError) {
        this.logger.error("critic run persist failure not audited", {
          runId,
          error: errorMessage(auditError),
        });
      }
    }
    // A review stopped from outside (the person cancelled the task while it was reviewed, or
    // stopped the session) is no review: its Run row says what it spent, and no Review or
    // finding is recorded (phase C, live walk 2 C1: a cancelled task read "Cancelled ·
    // accepted"; a stopped one would have read as escalated with an open finding).
    if (ctx.signal?.aborted)
      throw new ForerunnerError("killed", "the review was stopped before it finished");
    // A review a limit or a credential refused before its verdict records no Review and no
    // finding: the caller pauses the task at that limit or lets it wait for the credential.
    if (refused) throw refused;
    return this.persist(input, ctx, output, {
      openFindings,
      resolved: submitted?.resolved ?? [],
      judged: acceptJudged(submitted, effective.evidence, tier, output.findings),
    });
  }

  /**
   * The fast-mode decision as an audit row on the review's run (ADR 0057), as the executor
   * writes one for a specialist run: applied, or ignored with the reason ("API only" for a
   * subscription or plan credits). A failed append is logged, never fatal to the review.
   */
  private async auditFastMode(
    fast: Exclude<FastModeDecision, { kind: "off" }>,
    at: {
      runId: string;
      taskId: string | undefined;
      tier: ReviewTier;
      pick: CriticModelPick;
      parent: { sessionId: string; ownerHumanId: string; projectId?: string };
      sourceKind: BillingSourceKind | null;
    },
  ): Promise<void> {
    try {
      await this.deps.store.auditLog.append({
        session_id: at.parent.sessionId,
        run_id: at.runId,
        agent_id: this.deps.criticAgentId,
        human_id: at.parent.ownerHumanId,
        tool: FAST_MODE_AUDIT_TOOL,
        input_summary: JSON.stringify({
          specialist: "critic",
          taskId: at.taskId ?? null,
          projectId: at.parent.projectId ?? null,
          runId: at.runId,
          reviewTier: at.tier,
          tier: at.pick.tier,
          model: fast.model,
          ...(fast.kind === "applied" ? { variant: fast.variant } : {}),
          sourceId: this.deps.billingSourceId,
          kind: at.sourceKind,
          driver: "loop",
        }),
        result_summary: fastModeAuditLine(fast),
        allowed: true,
        denied_reason: null,
        cost_usd_micro: 0,
        occurred_at: this.deps.clock.nowIso(),
      });
    } catch (e) {
      this.logger.error("critic fast-mode decision not audited", {
        runId: at.runId,
        error: errorMessage(e),
      });
    }
  }

  /** Turn what the model returned into findings and a ruled verdict; conservative when it returned nothing. */
  private buildVerdict(
    input: ReviewInput,
    submitted: SubmitReview | null,
    outcome: ReviewOutcome,
    result: RunResult,
    sessionCode: SessionChecks | null,
    grounds: EscalationGrounds,
  ): Pick<
    ReviewOutput,
    "grade" | "confidence" | "verdict" | "findings" | "evidence" | "summary" | "adjustments"
  > {
    const e = input.evidence;
    const findings: ReviewFinding[] = [];
    const evidence: string[] = [];
    // One finding per fingerprint, and the more severe one stays (U-104): the model's findings
    // come first, and a model that writes the code's own finding down lower ("minor" for a check
    // that failed or a test run that wrote into the project) never downgrades it. F24 join: the
    // words of a finding the runtime measured stay too, at the more severe of the two
    // severities: a model that wrote it down in its own words, at the same severity or higher,
    // made it one no measurement reads, and an accept that ran no check resolved it.
    const add = (f: Omit<ReviewFinding, "fingerprint">) => {
      const fp = fingerprintOf(f.description);
      const at = fp ? findings.findIndex((x) => x.fingerprint === fp) : -1;
      if (at < 0) {
        findings.push({ ...f, fingerprint: fp });
        return;
      }
      const kept = findings[at] as ReviewFinding;
      const severer = severityIndex(f.severity) > severityIndex(kept.severity);
      const measuredKept = measuredFindingOf(kept.description) !== null;
      const measuredNew = measuredFindingOf(f.description) !== null;
      const words = measuredKept !== measuredNew ? (measuredNew ? f : kept) : severer ? f : kept;
      findings[at] = {
        ...words,
        severity: severer ? f.severity : kept.severity,
        fingerprint: fp,
      };
    };

    let grade = 0;
    let confidence = 0;
    let verdict: Verdict = "escalate";
    let summary: string;
    if (!submitted) {
      const why =
        outcome === "no_verdict"
          ? "the critic returned no structured verdict"
          : `the critic run ended with ${outcome}${result.error ? `: ${result.error.message}` : ""}`;
      summary = `No review: ${why}.`;
      add({
        severity: "high",
        description: `Critic review did not complete (${outcome})`,
        requiredAction: "Re-run the review; escalate if it fails again",
      });
    } else {
      grade = submitted.grade;
      confidence = confidenceOf(submitted.confidence);
      verdict = submitted.verdict;
      summary = submitted.summary;
      for (const f of submitted.findings) {
        add({
          severity: severityOf(f.severity),
          description: f.what,
          // Live (2026-11-02, B3): "Fix: <the finding>" made the retry brief read "X -> Fix: X".
          requiredAction: f.required_action?.trim() || NO_ACTION_GIVEN,
          where: f.where ?? f.how_to_see,
        });
      }
      // F119 (U-118): a run that did not do its work changed no file a skill could apply to. The
      // criteria say so; each skill said it again as a finding of its own.
      const nothingDone =
        !e.changedFiles?.length && submitted.criteria.some((c) => !c.met && !c.skill?.trim());
      for (const c of submitted.criteria) {
        evidence.push(
          `[${c.met ? "met" : "unmet"}] ${c.text}${c.evidence ? ` — ${c.evidence}` : ""}`,
        );
        const skill = c.skill?.trim();
        if (skill) {
          // F24 part B: a skill the work does not follow is an unmet criterion of the person's:
          // a high finding, unless the critic already wrote a blocking one for it. Fixup item
          // 3: an entry the critic chose to give one of its own skills (guidance, not a rule of
          // the work's run) is worded as what that skill asks.
          const own = e.skills?.some(
            (t) => t.use === "review" && t.name.toLowerCase() === skill.toLowerCase(),
          );
          if (
            !c.met &&
            !nothingDone &&
            !findings.some(
              (f) => f.description.includes(c.text) && BLOCKING_SEVERITIES.has(f.severity),
            )
          )
            add({
              severity: "high",
              description: own
                ? `Does not meet what the ${skill} skill asks: ${c.text}`
                : `Does not follow the ${skill} skill: ${c.text}`,
              requiredAction: own
                ? `Meet what the ${skill} skill asks: ${c.text}`
                : `Make every file the task changed follow the ${skill} skill: ${c.text}`,
              where: c.evidence,
            });
          continue;
        }
        if (!c.met && !findings.some((f) => f.description.includes(c.text))) {
          add({
            severity: "high",
            description: `${CRITERION_NOT_MET}${c.text}`,
            requiredAction: `Meet the criterion and show the evidence: ${c.text}`,
            where: c.evidence,
          });
        }
      }
      evidence.push(...submitted.evidence, ...submitted.checks_run.map((c) => `ran: ${c}`));
      if (submitted.doc_drift && !noDocDrift(submitted.doc_drift)) {
        // ADR 0132: told, and nothing goes back for it, when the critic accepts the work and says
        // itself that what is out of date is older than the task.
        const older = submitted.verdict === "accept" && olderDrift(submitted.doc_drift);
        add({
          severity: older ? "low" : "medium",
          description: `${DOC_DRIFT}${submitted.doc_drift}`,
          requiredAction: older
            ? "Not this task's to fix: it was out of date before this task began"
            : "Bring the maintainer doc back in line with the change",
        });
      }
    }

    // A failed required check blocks accept at every tier (B.4), whatever the model said.
    for (const r of e.checkResults ?? []) {
      const told = findingForUnsteadyCheck(r);
      if (told) add(told);
      if (!r.passed) add(findingForFailedCheck(r));
    }
    // U-104 (F24): so does a test run that writes into the project's files, when this task's
    // change adds or edits a test or one of the files written (medium); otherwise it is told
    // (low). The runtime measured the files and put the work back; the model is not asked.
    for (const f of checkWritesFindings(e)) add(f);
    // So does a try that a person would be stopped by at once (ADR 0104): the page did not open
    // or threw an error. A smaller problem (a linked file that did not load) is a low finding
    // the critic weighs against the brief.
    // A problem the task's own files cannot have caused (`causedByTask: false`: the page runs
    // none of them) is told, not blamed: a low finding that names it so.
    for (const t of e.tried ?? []) {
      if (t.ok) continue;
      const first = triedProblems(t.output)[0] ?? "it did not work";
      add({
        severity: t.blocking && t.causedByTask !== false ? "high" : "low",
        description: `Tried ${t.target}: ${first}${t.causedByTask === false ? NOT_CAUSED_BY_TASK : ""}`,
        requiredAction: triedAction(t),
        where: t.target,
      });
    }

    // W8j-lce-pycache-repo: at every tier, a change that holds caches a command left goes back
    // (live, a plan's two pull requests carried tests/__pycache__/*.pyc and were accepted).
    const caches = cachesInChange(e);
    if (caches.length) add(cachesFinding(caches));

    if (input.tier >= 2) {
      const mods = e.moduleFilesTouched ?? e.changedFiles ?? [];
      const docs = e.docsTouched ?? (e.changedFiles ?? []).filter((f) => f.startsWith("docs/"));
      const drift = docDriftFor(mods, docs, e.docsWaiver);
      for (const m of drift.waived ? [] : drift.missing) {
        add({
          severity: "medium",
          description: `${DOC_DRIFT}${m.module}${CODE_DRIFT_MARK}${m.docs.join(" or ")})`,
          requiredAction: `Update ${m.docs.length === 1 ? m.docs[0] : `one of ${m.docs.join(", ")}`} in the same change, or write "docs: none needed: <reason>" in the PR body`,
          where: m.files.join(", "),
        });
      }
      evidence.push(
        drift.waived
          ? "docs: waived by the PR body"
          : `docs: ${drift.missing.length === 0 ? "no drift" : `${drift.missing.length} module(s) without their doc`}`,
      );
    }

    if (sessionCode) {
      for (const f of sessionCode.findings) add(f);
      evidence.push(...sessionCode.evidence);
      // The deterministic checks bound the grade; a model cannot grade a dishonest summary up.
      grade = Math.min(grade, sessionCode.grade);
      if (sessionCode.verdict === "human") verdict = "human";
    }

    const ruled = applyVerdictRules(
      {
        grade,
        confidence,
        verdict,
        findings,
        escalation: submitted?.escalation ?? null,
        grounds,
        asksPerson: e.questionsForPerson?.length ?? 0,
        ...(e.signoffRequired ? { signoffRequired: e.signoffRequired } : {}),
      },
      input.tier,
    );
    if (ruled.escalation) {
      evidence.push(
        ruled.escalation.qualifies
          ? `escalate: ${ruled.escalation.ground}`
          : `escalate not qualified: ${ruled.escalation.why}`,
      );
    }
    // A revise or escalate that names no finding would leave the retry nothing to act on, so
    // the summary becomes one. Only when the model asked for changes or a rule found the work
    // short (grade below the accept line): a clean result that a rule sends on anyway (tier 3
    // sign-off, low confidence) has nothing wrong with it, and an invented finding would block
    // the close after the human accepts (B.4).
    if (findings.length === 0 && needsFallbackFinding(ruled)) {
      add({
        severity: "medium",
        description: summary || "The critic asked for changes without naming a finding",
        requiredAction: "Address the critic's summary and resubmit",
      });
    }
    // C-19 (polish-words): a code rule that changed the model's verdict says why first; the
    // model's own words follow without the verdict they no longer carry. Before: "Accepted: 1
    // changed file matches the brief." under a review that sent the work back.
    // W15-51: a rule's 'human' too (the report asks the person, a sign-off the tier needs): the
    // Reviews tab showed "needs you" above "Accepted: the changed file matches the brief.". The
    // sign-off card says itself that it waits, and quotes the model's own words (`ownWords`).
    if (submitted && ruled.verdict !== verdict)
      summary = ruledSummary(ruled.verdict, ruled.adjustments.at(-1)?.rule, findings, summary);
    return {
      grade: ruled.grade,
      confidence: ruled.confidence,
      verdict: ruled.verdict,
      findings,
      evidence,
      summary,
      adjustments: ruled.adjustments,
    };
  }

  /** Review row, finding rows, resolutions, sign-off request, patterns and lesson proposals. */
  private async persist(
    input: ReviewInput,
    ctx: ReviewContext,
    out: ReviewOutput,
    extra: { openFindings: FindingRow[]; resolved: string[]; judged?: AcceptJudged },
  ): Promise<ReviewOutput> {
    const { store, clock } = this.deps;
    const claims = ctx.sessionToken.claims;
    const taskId = input.subject.kind === "task" ? input.subject.taskId : null;
    const sessionId = input.subject.kind === "session" ? input.subject.sessionId : claims.sessionId;
    const review = await store.review.insert({
      task_id: taskId,
      session_id: sessionId,
      critic_model: out.model,
      tier: out.tier,
      grade: out.grade,
      confidence: out.confidence,
      verdict: out.verdict,
      evidence: [
        ...(out.evidence as JsonValue[]),
        ...(out.verification
          ? [{ verification: out.verification as unknown as JsonValue } as JsonValue]
          : []),
      ],
      summary: out.summary,
      author_agent: this.deps.criticAgentId,
    });
    // What the code changed about the model's answer is an outward action of its own (ADR
    // 0042): one audit row per review that carries every adjustment, never the evidence.
    if (out.adjustments.length > 0) {
      try {
        await store.auditLog.append({
          session_id: claims.sessionId,
          run_id: out.runId ?? null,
          agent_id: this.deps.criticAgentId,
          human_id: claims.ownerHumanId,
          tool: VERDICT_ADJUSTED_AUDIT_TOOL,
          input_summary: JSON.stringify({
            reviewId: review.id,
            taskId,
            tier: out.tier,
            adjustments: out.adjustments,
          }),
          result_summary: `verdict ${out.verdict} (model said ${out.adjustments[0]?.from ?? out.verdict})`,
          allowed: true,
          denied_reason: null,
          cost_usd_micro: 0,
          occurred_at: clock.nowIso(),
        });
      } catch (e) {
        this.logger.warn("could not audit the verdict adjustment", {
          reviewId: review.id,
          error: errorMessage(e),
        });
      }
    }
    // An accepting review's findings are notes the critic chose not to require action on
    // (the rules keep anything medium or above from accepting); they are stored as wontfix so
    // they never block close yet still count for patterns. Everything else is open until resolved.
    const status: FindingStatus = out.verdict === "accept" ? "wontfix" : "open";
    const findingIds: string[] = [];
    for (const f of out.findings) {
      const row = await store.finding.insert({
        review_id: review.id,
        task_id: taskId,
        severity: f.severity,
        description: f.description,
        required_action: f.requiredAction,
        status,
        fingerprint: f.fingerprint,
        author_agent: this.deps.criticAgentId,
      });
      findingIds.push(row.id);
    }
    // Earlier findings: an accept resolves them all (the critic saw them and accepted the
    // rework); otherwise only the ones the critic listed as resolved. A finding the runtime
    // measured (a failed check, a page that did not work) is resolved by this review's own
    // re-run that passed, and by nothing else: not by the accept, not by the model's list
    // (ADR 0104, the review of 2026-11-02: an accept of a retry that ran no check closed a test
    // that still failed).
    // F24 (U-104): an accept that writes points of its own down (low and above; a note is no
    // point) closes an earlier finding of medium or above as fixed only when it names it
    // resolved. Unnamed, it may be the same miss written again lower (the real project: "no
    // Apple source" high, then low on the accept, stored as fixed, and a lesson said so); it is
    // accepted as it is instead (wontfix), so the task drawer lists it with the accept's points
    // and no lesson says it was fixed. A finding the code made from an earlier structured answer
    // is judged by this accept's own answer instead (`judgedFixed`): an unmet criterion it now
    // marks met, a doc drift it now says is gone, is fixed.
    // F24 join: a finding the code told without blaming the task ("(not caused by this task)",
    // a project test that writes into the project when the task touched none of it, a try's
    // problem the task's files cannot cause) is no point either: it asks nothing of this task
    // and restates nothing the critic wrote before.
    const writesPoints =
      out.verdict === "accept" &&
      out.findings.some(
        (f) => f.severity !== "info" && !f.description.endsWith(NOT_CAUSED_BY_TASK),
      );
    const resolvedIds: string[] = [];
    const toResolve: FindingRow[] = [];
    const toKeep: FindingRow[] = [];
    for (const f of extra.openFindings) {
      const rerun = resolvedByRerun(f.description, out.verification);
      if (rerun !== null) {
        if (rerun) toResolve.push(f);
      } else if (extra.resolved.includes(f.id)) toResolve.push(f);
      else if (out.verdict === "accept") {
        const carried =
          writesPoints &&
          CARRIED_SEVERITIES.has(f.severity) &&
          !judgedFixed(f.description, extra.judged);
        (carried ? toKeep : toResolve).push(f);
      }
    }
    for (const f of toResolve) {
      await store.finding.resolve(f.id, f.version, input.evidence.runId ?? null);
      resolvedIds.push(f.id);
    }
    for (const f of toKeep) await store.finding.wontfix(f.id, f.version);

    // A lesson subject has nothing to sign off, so no blocking request is filed (spec G.6);
    // the runtime retires the proposal on a human verdict as on any other completed
    // non-accepting one and tells the human why (ADR 0059).
    let humanRequestId: string | undefined;
    // A session subject has no task to sign off: its request is the session review's own,
    // whose options each do something (U-033; it had the task sign-off's options and no card).
    const reviewedSession =
      out.verdict === "human" && input.subject.kind === "session"
        ? await store.session.get(input.subject.sessionId)
        : undefined;
    if (reviewedSession) {
      const req = await fileSessionReviewRequest(store, {
        session: reviewedSession,
        humanId: ctx.humanId ?? claims.ownerHumanId,
        criticAgentId: this.deps.criticAgentId,
        reviewId: review.id,
        grade: out.grade,
        summary: out.summary,
        findings: out.findings,
        findingIds,
      });
      humanRequestId = req.id;
    } else if (
      out.verdict === "human" &&
      input.subject.kind !== "lesson" &&
      !(input.subject.kind === "task" && ctx.questionsCardInstead)
    ) {
      const worst = maxSeverity(out.findings);
      // U-073: the card names the task it asks about (the Inbox shows the project beside it).
      const title = taskId ? (await store.task.get(taskId))?.title : undefined;
      // Design §3.8: the title names the task, the body is the critic's own words; no tier,
      // grade or confidence on the card (the Reviews tab has them).
      const words = signoffCardWords({
        title: title ?? "The work",
        summary: ownWords(out.summary),
      });
      const req = await store.humanRequest.insert({
        human_id: ctx.humanId === undefined ? claims.ownerHumanId : ctx.humanId,
        project_id: claims.projectId ?? null,
        task_id: taskId,
        session_id: sessionId,
        kind: "approval",
        why: words.why.slice(0, 4000),
        steps: out.findings.map((f) => `[${f.severity}] ${f.description}: ${f.requiredAction}`),
        options: [...SIGNOFF_OPTIONS],
        blocking: true,
        risk: worst ? RISK_OF_SEVERITY[worst] : "medium",
        // The card the runtime's sign-off sync applies the answer through (a task subject).
        change_card: taskId
          ? signoffCard({
              taskId,
              reviewId: review.id,
              runId: input.evidence.runId ?? null,
              findingIds,
              reason: "verdict",
              title: words.title,
              said: quotedWords(ownWords(out.summary)),
              saidBy: "critic",
            })
          : null,
        author_agent: this.deps.criticAgentId,
      });
      humanRequestId = req.id;
    }

    // Patterns: fingerprints seen in at least two sessions become lesson proposals (H.5).
    const { patterns, lessonProposals } = await patternsFor(store, out.findings);

    // The event lives with the subject: the reviewed session for a session review (as the
    // tier 0 path does), the token's session for a task review.
    try {
      await store.event.append(
        sessionId,
        "critic.review",
        {
          reviewId: review.id,
          subject: input.subject,
          tier: out.tier,
          grade: out.grade,
          confidence: out.confidence,
          verdict: out.verdict,
          findings: out.findings.length,
          adjustments: out.adjustments.map((a) => ({ rule: a.rule, from: a.from, to: a.to })),
          model: out.model,
          costUsdMicro: out.costUsdMicro,
          durationMs: out.durationMs,
          at: clock.nowIso(),
        } as JsonValue,
        out.costUsdMicro,
      );
    } catch (e) {
      this.logger.warn("could not append the review event", { error: errorMessage(e) });
    }

    return {
      ...out,
      reviewId: review.id,
      findingIds,
      resolvedFindingIds: resolvedIds,
      humanRequestId,
      patterns,
      lessonProposals,
    };
  }
}

/**
 * The critic's one tool. With `endRun` the recorded verdict ends the run (`ToolResult.endRun`),
 * so no closing call follows; without it the model gets one more call to stop, as before.
 */
export function submitReviewTool(
  onSubmit: (review: SubmitReview) => void,
  opts: {
    endRun?: boolean;
    /**
     * F24 part B: the skills of the review's skills section. A review that gives one of them
     * no verdict is refused (an error result naming them, nothing recorded), so the critic
     * sends the whole review again in the same run.
     */
    requiredSkills?: readonly string[];
  } = {},
): ToolSpec<SubmitReview> {
  return {
    name: SUBMIT_REVIEW_TOOL,
    description: SUBMIT_REVIEW_DESCRIPTION,
    schema: SubmitReviewSchema as unknown as ToolSpec<SubmitReview>["schema"],
    actionClass: "read",
    risk: "low",
    async execute(input: SubmitReview | SubmitReviewInput) {
      const review = SubmitReviewSchema.parse(input);
      const missing = missingSkillVerdicts(review, opts.requiredSkills ?? []);
      if (missing.length) return { content: missingSkillsRefusal(missing), isError: true };
      onSubmit(review);
      return {
        content: "Review recorded. You may stop now.",
        ...(opts.endRun ? { endRun: true } : {}),
      };
    },
  };
}

/** The context's settings object and its own ceiling and offset, folded into one (stricter ceiling wins). */
function mergeSettings(
  ctx: Pick<ReviewContext, "projectSettings" | "ceiling" | "effortOffset">,
): CriticSettings {
  const project = criticSettingsOf(ctx.projectSettings);
  const out: CriticSettings = {};
  const ceiling = stricterCeiling(ctx.ceiling, project.ceiling);
  if (ceiling !== undefined) out.ceiling = ceiling;
  const effortOffset = ctx.effortOffset ?? project.effortOffset;
  if (effortOffset !== undefined) out.effortOffset = effortOffset;
  return out;
}

/**
 * Whether a verdict with no finding needs one synthesised from the summary: a revise the model
 * chose, or one the grade rule made (the work fell short). Not a verdict a rule produced from a
 * clean accept (low confidence), not an escalate that stands on its ground (a high finding is
 * already a finding; low confidence, missing evidence or a limit say nothing is wrong with the
 * work, and an invented open finding would block the close after the human accepts, B.4), and
 * never a human sign-off.
 */
export function needsFallbackFinding(
  ruled: Pick<RuledVerdict, "verdict" | "adjustments" | "escalation">,
): boolean {
  if (ruled.verdict !== "revise" && ruled.verdict !== "escalate") return false;
  if (ruled.escalation?.qualifies) return false;
  return !ruled.adjustments.some((a) => a.rule === "low_confidence");
}

function validateInput(input: ReviewInput): void {
  if (![0, 1, 2, 3].includes(input.tier)) {
    throw new ForerunnerError(
      "validation",
      `review tier must be 0, 1, 2 or 3; got ${String(input.tier)}`,
    );
  }
  const subject = input.subject as { kind?: unknown } | undefined;
  const subjectId =
    subject?.kind === "task"
      ? (subject as { taskId?: unknown }).taskId
      : subject?.kind === "session"
        ? (subject as { sessionId?: unknown }).sessionId
        : subject?.kind === "lesson"
          ? (subject as { lessonId?: unknown }).lessonId
          : undefined;
  if (typeof subjectId !== "string" || subjectId.length === 0) {
    throw new ForerunnerError(
      "validation",
      "review subject must be a task, a session or a lesson with its id",
    );
  }
  if (!Array.isArray(input.evidence?.acceptanceCriteria)) {
    throw new ForerunnerError("validation", "evidence.acceptanceCriteria must be an array");
  }
}

/** A session review reads what the code checked unless the caller supplied its own view. */
function withSessionEvidence(input: ReviewInput, data: SessionReviewData): ReviewInput {
  const e = input.evidence;
  return {
    ...input,
    evidence: {
      ...e,
      sessionPlan: e.sessionPlan ?? data.session.plan,
      sessionSummary: e.sessionSummary ?? data.session.summary,
      sessionCostUsdMicro:
        e.sessionCostUsdMicro ?? data.ledgerUsdMicro ?? data.session.spent_usd_micro,
      sessionEstimateUsdMicro: e.sessionEstimateUsdMicro ?? data.planEstimateUsdMicro,
    },
  };
}

function runOutcomeOf(outcome: RunResult["outcome"]): ReviewOutcome {
  switch (outcome) {
    case "timeout":
    case "budget_exceeded":
    case "step_cap_exceeded":
    case "killed":
      return outcome;
    default:
      return "error";
  }
}

function failedRun(runId: string, message: string): RunResult {
  return {
    runId,
    outcome: "error",
    finalText: "",
    messages: [],
    usage: {
      input_tokens: 0,
      output_tokens: 0,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    },
    costUsdMicro: 0,
    modelCalls: 0,
    toolCalls: 0,
    ttftMs: [],
    durationMs: 0,
    error: { code: "internal", message },
    injectionReports: [],
    finishCurrent: false,
    wrapUpSent: false,
    context: { tokensBefore: 0, tokensAfter: 0, saved: 0, transforms: [], headroomUsed: false },
  };
}

/**
 * What a finding asks for when the model named no action: words that do not repeat the
 * finding (the retry brief reads "<finding> -> <action>").
 */
export const NO_ACTION_GIVEN = "Resolve it and show the evidence";

/**
 * The review's shown summary when a code rule changed the model's verdict (C-19, polish-words):
 * why first, in words ('Sent back: the check "test" failed.'), then the model's own words without
 * a verdict word they no longer carry ("Accepted: 1 changed file matches the brief." read
 * under a review that sent the work back).
 */
export function ruledSummary(
  verdict: Verdict,
  rule: string | undefined,
  findings: readonly { severity: string; description: string }[],
  modelSummary: string,
): string {
  const blocking = findings.find((f) => f.severity === "critical" || f.severity === "high");
  const check = blocking ? /^Check failed: (.+)$/.exec(blocking.description)?.[1] : undefined;
  const lead =
    verdict === "revise"
      ? check
        ? `Sent back: the check "${check.trim()}" failed.`
        : blocking
          ? `Sent back: ${blocking.description.replace(/[.\s]+$/, "")}.`
          : "Sent back: the work fell short of the brief."
      : verdict === "human"
        ? rule === ASKS_PERSON_RULE
          ? "Waits for you: the report asks you something."
          : "Waits for your sign-off."
        : verdict === "escalate"
          ? "Waits for you: the critic was not sure."
          : "Accepted.";
  // A tag before the model's words ("[stand-in model] Accepted: …", the bench's stand-in) stays,
  // and the verdict word after it goes as well: "Waits for you: … Accepted: …" never shows.
  const tagged = /^\s*(\[[^\]\n]{1,40}\]\s+)?([\s\S]*)$/.exec(modelSummary);
  const tag = tagged?.[1] ?? "";
  const said = (tagged?.[2] ?? "")
    .replace(/^\s*(?:accepted|accept|approved|sent back(?: for changes)?|revise)\s*[:.-]\s*/i, "")
    .trim();
  const text = said ? `${tag}${said.charAt(0).toUpperCase()}${said.slice(1)}` : tag.trim();
  return text ? `${lead} ${text}` : lead;
}

/**
 * Whether the model's `doc_drift` says there is none. Live (2026-11-02, B3), "none
 * (docs/testing.md still says ...)" was read as drift and turned an accept into a revise: a
 * text that starts with "none" (or "no drift", "n/a") is no drift, whatever explanation follows.
 */
export function noDocDrift(text: string): boolean {
  return /^\s*(?:none|no(?:\s+doc(?:s|umentation)?)?\s+drift|n\/a|not applicable)\b/i.test(text);
}

const BEFORE_IT = "before (?:this|the) (?:task|change|work)";
const OUT_OF_DATE =
  "out of date|out-of-date|outdated|wrong|stale|incorrect|inaccurate|mismatch(?:es)?|errors?|mistakes?|drift";
/** The model says that it was wrong then: "already out of date before this task". */
const WRONG_BEFORE = new RegExp(
  `\\b(?:already|was|were|been) (?:\\w+ ){0,2}?(?:${OUT_OF_DATE}) (?:even |long |already )?${BEFORE_IT}\\b`,
  "i",
);
/** Only that it is older, and out of date: "one sentence from before this task is still wrong". */
const OLDER = new RegExp(
  `\\bfrom ${BEFORE_IT}\\b|\\bpre-?dat(?:es|ed|ing) (?:this|the) (?:task|change|work)\\b|\\bpre-?existing\\b`,
  "i",
);
const IS_OUT_OF_DATE = new RegExp(`\\b(?:${OUT_OF_DATE})\\b`, "i");
/**
 * Words that say a doc misses or contradicts the task's own change: "still describes the page as
 * it was before this task", "does not mention the new option", "the entry is missing", "the page
 * now shows dollars".
 */
const NEW_DRIFT =
  /\b(?:not|cannot|never|nor|no|none|without|miss(?:es|ing)|lacks?|lacking|omits?|omitted|fails?|needs?|should|must|now)\b|n't\b|\bstill (?!(?:is |are )?(?:out of date|out-of-date|outdated|wrong|stale|incorrect)\b)\w+|\b(?:this|the) (?:task|change|work) (?:\w+ly )?(?!is\b|was\b|began\b|started\b)\w+(?:s|ed)\b|\b(?:because|since|due to)\b/i;
/** In a sentence that only says it is older: what it describes is what the task changed. */
const CHANGED = /\b(?:old|former|previous|renamed|moved|changed|removed|replaced|new)\b/i;

/**
 * Whether the model's `doc_drift` says that what is out of date is older than the task. Live
 * (2026-12-23): work graded 92 and "ready to merge" went back for "One sentence from before this
 * task is still out of date". It has to say that it was wrong before, or that it is older and out
 * of date; any word of a gap the task itself left makes it the task's.
 */
export function olderDrift(text: string): boolean {
  if (NEW_DRIFT.test(text)) return false;
  return text
    .split(/(?<=[.;])\s+/)
    .some(
      (s) => WRONG_BEFORE.test(s) || (OLDER.test(s) && IS_OUT_OF_DATE.test(s) && !CHANGED.test(s)),
    );
}

export type { RuleAdjustment };

/** The characters of an output the person sees in "See what was checked". */
const SHOWN_OUTPUT = 2000;

/**
 * A long output without its middle: its first line says what ran, and its end holds the runner's
 * count and what the runtime found out ("new since before this task: ..."). Cut at its end, that
 * was lost on Windows first, where every test names a longer path (its CI, 2026-12-23).
 */
function cutInside(text: string, max: number): string {
  if (text.length <= max) return text;
  const mark = "\n[... cut ...]\n";
  const head = Math.floor(max * 0.4);
  return `${text.slice(0, head)}${mark}${text.slice(text.length - (max - head - mark.length))}`;
}

/**
 * What the person sees of the check (ADR 0104): the checks the runtime ran (their output cut
 * short, the files their run wrote in the project whole) and what it tried, with the
 * screenshots it stored.
 */
export function verificationOf(e: ReviewEvidence): VerificationRecord {
  return {
    checks: (e.checkResults ?? []).map((c) => ({
      name: c.name,
      passed: c.passed,
      required: c.required !== false,
      output: cutInside(stripAnsi(c.output), SHOWN_OUTPUT),
      // U-104: the files the run wrote, whole (the output above is cut).
      ...(wroteAny(c.wrote) ? { wrote: structuredClone(c.wrote) } : {}),
      ...(failedBeforeToo(c) ? { failedBefore: true as const } : {}),
      ...(c.passed && c.unsteady ? { unsteady: true as const } : {}),
    })),
    tried: (e.tried ?? []).map((t) => ({
      ...t,
      output: stripAnsi(t.output).slice(0, SHOWN_OUTPUT),
    })),
    notChecked: [...(e.notChecked ?? [])],
  };
}
