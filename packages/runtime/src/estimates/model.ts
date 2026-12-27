/**
 * Estimate-versus-actual learning for the planner (spec I: "estimate before every run; actual
 * recorded after; estimate error tracked per specialist and task type"; build order phase 7:
 * "estimate-vs-actual learning feeding the planner").
 *
 * The model learns, per (specialist, task kind), the ratio of actual to estimated cost and
 * wall time as an exponentially weighted mean in log space, with a sample count and a
 * confidence that grows with samples and shrinks with dispersion. Cold start uses the registry
 * defaults of the specialist (max_budget_usd, timeout_minutes) scaled by a documented share.
 * ADR 0019 records the constants.
 *
 * d1116-budget-all (the owner's answer of 2026-11-16: "yes it should count critics reviews, and
 * fixes."): an estimate is what the task should cost in all: its work (the fixes after a review
 * are work runs, so the learned work ratio holds them) plus its review (`reviewUsdMicro`: the
 * review tier's starting figure times the task's size, times a learned review ratio). The stored
 * `est_cost_usd_micro` stays the work part.
 *
 * Persistence: the samples are the finished `task` rows with their `run` rows and the
 * `cost_ledger`; the model is a deterministic fold over them, rebuilt with fromStore() at start
 * and extended with refresh() or, live, with observeTaskRuns() from the runner's hook at a task's
 * close. Both feeds derive the sample the same way (sampleForTask, a pure function of the task's
 * final rows) and leave out the same tasks, read from their Run rows (tallyRun, isNoSample), so
 * the state after a restart agrees with the state learned live. There is no separate table: a
 * rebuild from the store always reproduces the same state, and toJSON()/fromJSON() exist for
 * callers that want to cache it.
 *
 * One sample per task (d1116-budget-all, BA-7): the model keeps its samples by task id. A task
 * that closes again on the same row (done, Redo, done; failed, Try again, done; Reopen), or that
 * a refresh reads again after a later patch moved its `updated_at`, replaces its sample, and its
 * key is rebuilt by replaying its samples in time order (then task id), as the fold after a
 * restart replays them. refresh() asks the store only for finished tasks updated at or after
 * `cursor - foldOverlapMs`, so the query stays bounded; the samples kept grow by one small record
 * per finished task (ADR 0019, amendment of 2026-11-16).
 */
import { isFastModeVariant } from "@forerunner/billing";
import { ForerunnerError } from "@forerunner/platform";
import type { RunRow, StateStore, TaskRow, TaskStatus } from "@forerunner/state";
// The statuses only, from the module with no store in it: the UI's bundle imports this file.
import { TASK_STATUSES } from "@forerunner/state/types";
import { reviewTierOf } from "../loop/verification.ts";

export interface EstimateInput {
  specialist: string | null;
  risk_tier: number;
  /** The planner's or the task author's estimate; 0 or absent means none. */
  est_cost_usd_micro?: number;
  budget_usd_micro?: number;
  /** Explicit kind label; defaults to the risk tier (see kindOf). */
  kind?: string;
  /**
   * What the task is to deliver and its checks (W15-18): the size factor a task with no estimate
   * of its own is priced with (`taskSizeFactor`). Absent: size 1, the figure of a typical task.
   */
  outcome?: string | null;
  acceptance_criteria?: readonly string[] | null;
  /**
   * w8-start-money (W8c-left-1): the tokens of the brief's GitHub sections the task's run would be
   * given now ('## Merged on GitHub since your last session', '## Announced on GitHub by another
   * Forerunner', `briefGitHubSections` over the project's last good status read), priced as input
   * tokens of the task (`githubSectionsUsdMicro`) on top of its work and review parts. Absent: 0.
   */
  githubTokens?: number;
  /**
   * skills-run (SK-10, ADR 0124): the tokens of the brief's '## Skills you may use' listing the
   * task's run would be given now (its project's skills on for its specialist, `listingTokens`),
   * priced as input tokens of the task like the GitHub sections (`skillListingUsdMicro`). Absent
   * or 0: a run with no skill, whose 'none' every sample already paid for.
   */
  skillTokens?: number;
}

/**
 * w8-start-money (W8c-left-1): what one input token of a specialist's brief costs, in micro-USD:
 * the work model's list price (Sonnet, USD 3 per million input tokens). The brief's GitHub
 * sections are priced with it, once per task.
 */
export const GITHUB_SECTION_USD_MICRO_PER_TOKEN = 3;

/** The price of `tokens` of the brief's GitHub sections (0 for none). */
export function githubSectionsUsdMicro(tokens: number | undefined): number {
  return tokens && tokens > 0 ? Math.round(tokens * GITHUB_SECTION_USD_MICRO_PER_TOKEN) : 0;
}

/** The tokens of a brief's GitHub sections' text (about four characters a token). */
export function githubSectionsTokens(text: string): number {
  return text ? Math.ceil(text.length / 4) : 0;
}

/**
 * The Run row artifact a work run keeps of the GitHub sections its brief carried (`{ tokens }`),
 * so a sample's fold takes their price out of what the work cost (`RunTally.github`): a learned
 * ratio, whose samples paid for the sections, does not count them twice.
 */
export const GITHUB_BRIEF_ARTIFACT_KEY = "github_brief";

/** The tokens a Run row's brief carried in its GitHub sections (0 for none). */
export function githubTokensOfRun(run: { artifacts?: readonly unknown[] | null }): number {
  for (const a of run.artifacts ?? []) {
    if (!a || typeof a !== "object" || Array.isArray(a)) continue;
    const g = (a as Record<string, unknown>)[GITHUB_BRIEF_ARTIFACT_KEY];
    const tokens = (g as { tokens?: unknown } | null | undefined)?.tokens;
    if (typeof tokens === "number" && tokens > 0) return tokens;
  }
  return 0;
}

/**
 * skills-run (SK-10, ADR 0124): the price of `tokens` of the brief's skill listing (0 for none),
 * at the GitHub sections' price per input token.
 */
export function skillListingUsdMicro(tokens: number | undefined): number {
  return githubSectionsUsdMicro(tokens);
}

/**
 * skills-run (SK-9, SK-10): the Run row artifact a work run with skills keeps: each skill's name,
 * version and where it came from, and the tokens of the listing its brief carried, so a sample's
 * fold takes the listing's price out of what the work cost (`RunTally.skills`).
 */
export const SKILLS_ARTIFACT_KEY = "skills";

/** The tokens of a Run row's skill listing (0 for a run with no skill). */
export function skillTokensOfRun(run: { artifacts?: readonly unknown[] | null }): number {
  for (const a of run.artifacts ?? []) {
    if (!a || typeof a !== "object" || Array.isArray(a)) continue;
    const g = (a as Record<string, unknown>)[SKILLS_ARTIFACT_KEY];
    const tokens = (g as { tokens?: unknown } | null | undefined)?.tokens;
    if (typeof tokens === "number" && tokens > 0) return tokens;
  }
  return 0;
}

export type EstimateBasis =
  | "learned"
  | "task_estimate"
  | "calibrated"
  | "registry_default"
  | "fallback";

export interface EstimateResult {
  usdMicro: number;
  wallMs: number;
  /** 0 (no data) to 1 (many consistent samples). */
  confidence: number;
  basis: EstimateBasis;
  samples: number;
  specialist: string;
  kind: string;
  /** Multipliers applied to the base figures (1 without data). */
  costRatio: number;
  wallRatio: number;
  /**
   * d1116-budget-all: the review part of `usdMicro` (its review tier's starting figure times the
   * task's size, times the learned review ratio); 0 without review starts. `usdMicro` less it is
   * the work part. Optional for ports written before; the model always sets it.
   */
  reviewUsdMicro?: number;
  /** The learned review ratio (1 without review samples). */
  reviewRatio?: number;
  /** w8-start-money (W8c-left-1): the brief's GitHub sections' part of `usdMicro`; 0 without. */
  githubUsdMicro?: number;
  /** skills-run (SK-10): the brief's skill listing's part of `usdMicro`; 0 without. */
  skillsUsdMicro?: number;
}

/** What the planner consumes; the orchestrator wires it into StaticPlanner and cutPlanToBudget. */
export interface EstimatePort {
  estimate(task: EstimateInput): EstimateResult;
  /**
   * d1116-budget-all (BA-7): fold tasks closed since the last read (a task closed outside a
   * session: the Inbox, chat, the merge watcher), before a Start dialog or a plan card prices.
   * Optional; returns how many samples it added or changed.
   */
  refresh?(store: StateStore): Promise<number>;
}

/** Registry frontmatter the cold start uses (SpecialistDef.max_budget_usd, timeout_minutes). */
export interface SpecialistDefaults {
  maxBudgetUsd: number;
  timeoutMinutes: number;
}

export interface EstimateSample {
  specialist: string;
  kind: string;
  estimateUsdMicro: number;
  actualUsdMicro: number;
  estimateWallMs: number;
  actualWallMs: number;
  /** ISO timestamp of the observation. */
  at: string;
  taskId?: string;
  /**
   * d1116-budget-all: the review part. Its estimate is the review tier's starting figure times the
   * task's size; its actual the task's critic Run rows' cost. Absent (or 0): no review sample (no
   * review, or one ran in fast mode, stopped at a budget or was killed).
   */
  reviewEstimateUsdMicro?: number;
  reviewActualUsdMicro?: number;
  /**
   * helpers-core (HL-8, ADR 0125): what the task's helpers cost, inside `actualUsdMicro` (they
   * were spent on the task, so the learned figure holds them). Absent (or 0): no helper ran. The
   * specialist's helper share (`helperShare`) is read from it.
   */
  helperUsdMicro?: number;
}

export interface EstimateKeyStats {
  specialist: string;
  kind: string;
  samples: number;
  costRatio: number;
  wallRatio: number;
  /** Exponentially weighted mean of |actual / estimate - 1| in percent. */
  meanAbsErrorPct: number;
  confidence: number;
  lastSampleAt: string | null;
}

export interface EstimateModelOptions {
  /** Weight of the newest sample in the exponentially weighted means. Default 0.3. */
  alpha?: number;
  /** Pseudo-count that holds the ratio near 1 and the confidence near 0 with few samples. Default 1. */
  shrinkage?: number;
  /**
   * What one task of a specialist's kind costs to start with, in micro-USD ('cost', L-22): the
   * calibrated table by default (`STARTING_ESTIMATES_USD_MICRO`), with
   * `DEFAULT_STARTING_ESTIMATE_USD_MICRO` for a specialist it does not name. `null`: the older
   * cold start, a share of the registry's per-run cap, else the fallback.
   */
  startingEstimates?: Readonly<Record<string, number>> | null;
  /** Registry lookup for cold-start defaults; undefined when the specialist is unknown. */
  defaults?: (specialist: string) => SpecialistDefaults | undefined;
  /** Used when neither the task nor the registry gives a figure. Default 0.5 USD, 20 minutes. */
  fallbackUsdMicro?: number;
  fallbackWallMs?: number;
  /** Share of the specialist's max budget a cold-start estimate assumes. Default 0.5. */
  coldStartBudgetShare?: number;
  /** Share of the specialist's timeout a cold-start estimate assumes. Default 0.5. */
  coldStartTimeoutShare?: number;
  /** Task kind label. Default: `tier<risk_tier>` (size and risk travel together in the spec). */
  kindOf?: (task: EstimateInput) => string;
  /** Specialist used when a task names none. Default "coder" (what StaticPlanner assumes). */
  defaultSpecialist?: string;
  /** Recent samples kept for the accuracy view. Default 200. */
  recentLimit?: number;
  /**
   * Overlap window behind the cursor that refresh() re-reads (clock skew between writers of a
   * shared store, and a task row finished in the store a little after its live observation).
   * Default 15 minutes.
   */
  foldOverlapMs?: number;
  /**
   * d1116-budget-all: what one task's review costs to start with, by review tier
   * (`REVIEW_STARTING_ESTIMATES_USD_MICRO` by default; with `startingEstimates: null` and none
   * given, no review part). `null`: no review part.
   */
  reviewStartingEstimates?: Readonly<Record<number, number>> | null;
  /**
   * The registry's `risk_tier_floor` of a specialist (ADR 0104): a task's review is never below
   * it, so its review part is priced at that tier (`reviewTierOf`).
   */
  reviewFloor?: (specialist: string) => number | undefined;
}

export const DEFAULT_ALPHA = 0.3;
/**
 * One pseudo-sample ('cost', L-22: it was 5, and with the multiplier clamped to x0.25 a ten-times
 * over-estimate was never corrected below x2.5). With 1 a consistent error is within x2 after 3
 * tasks of the kind and within x1.25 after 10.
 */
export const DEFAULT_SHRINKAGE = 1;

/**
 * What one task's work costs, per specialist, in micro-USD: the starting estimate of a task
 * with no estimate of its own, the band a plan's guess is kept in (`boundedPlanEstimate`) and
 * the figure the learner corrects ('cost', L-22). Calibrated on the real model's runs of
 * 2026-11-01 and 2026-11-02 (Sonnet 5.5 for every specialist; live walks 3 and 4 and the
 * phase C checks: coder runs USD 0.014 to 0.090, median about 0.03; tester 0.03 to 0.10;
 * writer, designer, data analyst, migration, reviewer and ops about 0.03 to 0.06 of work; one
 * research task USD 1.13 of work before the conversation was cached, about half that with the
 * cache). It is the work's cost (what the task's budget caps); the critic's review is paid from
 * the session's review reserve. The model watch re-checks it with the prices.
 */
export const STARTING_ESTIMATES_USD_MICRO: Readonly<Record<string, number>> = Object.freeze({
  coder: 40_000,
  tester: 60_000,
  reviewer: 30_000,
  "writer-marketing": 40_000,
  designer: 60_000,
  "data-analyst": 50_000,
  "migration-specialist": 40_000,
  "ops-deploy": 40_000,
  researcher: 500_000,
  "science-evaluator": 300_000,
});
/**
 * d1116-budget-all (the owner's "yes it should count critics reviews, and fixes."): what one task's
 * review costs to start with, by review tier, in micro-USD; the learner corrects it per
 * (specialist, kind) as it corrects the work. From the real critic's runs: 80 tier 1 reviews cost
 * USD 2.01 (docs/status/COST.md), live check 3's tier 1 reviews USD 0.011 to 0.048, and the
 * tier 2 and tier 3 runs of gates D.12 and D.15. Live check 4 (LC-C32) re-checks the tier 1 one.
 */
export const REVIEW_STARTING_ESTIMATES_USD_MICRO: Readonly<Record<number, number>> = Object.freeze({
  1: 30_000,
  2: 90_000,
  3: 300_000,
});
/** A task planned for the person: no specialist runs, so no critic reviews it. */
const PERSON_TASK_SPECIALIST = "person";
/** The starting estimate of a specialist the table does not name: a typical task's work. */
export const DEFAULT_STARTING_ESTIMATE_USD_MICRO = 60_000;
/**
 * A plan's guessed estimate is kept within this factor of its kind's starting estimate
 * (`boundedPlanEstimate`): the planning model guessed USD 0.15 for a page that cost USD 0.01 to
 * 0.03 (L-22), while its guess still tells a larger task from a smaller one.
 */
export const PLAN_ESTIMATE_BOUND = 1.5;

/**
 * W15-18 (live check 2, RUN-16): the starting estimates are one typical task's work, so a coder
 * task writing four files and their tests ("Write the Swiss pairing tool with tests", USD 0.21
 * of work) and a one-line footer (USD 0.03) were both "about $0.03". `taskSizeFactor` reads
 * the task's outcome and criteria, deterministically and without a model call, and scales the
 * starting figure (and the band a plan's guess is kept in) by it: each file the task names
 * beyond the first, tests to write (not for the tester, whose starting figure is test work),
 * "at least N cases" beyond three, and each criterion beyond three; without tests to write, files
 * and criteria count a quarter (`SIZE_WITHOUT_TESTS`). It stays between 1 and
 * `SIZE_FACTOR_MAX`; the learner then learns its ratio per unit of size (`sampleForTask`), so
 * a large task's sample does not lift the figure of a small one.
 */
export const SIZE_FACTOR_MAX = 4;
const SIZE_PER_FILE = 0.4;
const SIZE_FOR_TESTS = 0.4;
const SIZE_PER_CASE = 0.05;
const SIZE_CASES_MAX = 1;
const SIZE_PER_CRITERION = 0.1;
const SIZE_FREE_CRITERIA = 3;
/**
 * W7: what files and criteria count for when the task writes no tests. On 33 real finished tasks
 * a page that names eight files (the pages it links to) cost what a one-line page cost, so a new
 * project's first plan read 3.9 times too high; with a quarter it reads 1.7.
 */
const SIZE_WITHOUT_TESTS = 0.25;
/** A file name or path: `src/elo.js`, `README.md`, `data/sales.csv`. */
const FILE_NAME =
  /(?:^|[\s"'`([,;:])((?:[\w.-]+\/)*[\w-]+(?:\.[\w-]+)*\.(?:js|mjs|cjs|jsx|ts|tsx|py|rb|go|rs|java|kt|swift|c|h|cpp|cs|php|html?|css|scss|md|txt|json|ya?ml|toml|csv|sql|sh|svg|xml))(?=$|[\s"'`)\],;:!?]|\.(?:\s|$))/gi;
/** Names that end like a file but are a product: "a Node.js tool". */
const NOT_A_FILE =
  /^(?:node|vue|next|nuxt|express|react|three|d3|chart|ember|backbone|angular|deno|socket\.io)\.js$/i;
/** Tests the task writes ("with tests", "test/elo.test.js", "node --test"), not "runs the tests". */
const TESTS_TO_WRITE =
  /\b(?:with|write|writes|add|adds|plus|and) (?:unit |e2e |end-to-end )?tests\b|\btests? for\b|node:test|\.(?:test|spec)\.|--test\b/i;
const NUMBER_WORDS: Readonly<Record<string, number>> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  fifteen: 15,
  twenty: 20,
};
const AT_LEAST_CASES =
  /\bat least (\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty) (?:[a-z-]+ )?(?:cases|tests|test cases|examples)\b/gi;

/** The task's size, 1 for a typical task (W15-18; see `SIZE_FACTOR_MAX`). */
export function taskSizeFactor(task: {
  outcome?: string | null;
  acceptance_criteria?: readonly string[] | null;
  specialist?: string | null;
}): number {
  const criteria = (task.acceptance_criteria ?? []).filter((c) => c.trim() !== "");
  const text = [task.outcome ?? "", ...criteria].join("\n");
  if (text.trim() === "") return 1;
  const files = new Set<string>();
  for (const m of text.matchAll(FILE_NAME)) {
    const name = (m[1] ?? "").toLowerCase();
    if (name && !NOT_A_FILE.test(name)) files.add(name);
  }
  let cases = 0;
  for (const m of text.matchAll(AT_LEAST_CASES)) {
    const word = (m[1] ?? "").toLowerCase();
    const n = /^\d+$/.test(word) ? Number(word) : (NUMBER_WORDS[word] ?? 0);
    cases += Math.max(0, n - 3) * SIZE_PER_CASE;
  }
  const tests = task.specialist !== "tester" && TESTS_TO_WRITE.test(text);
  const parts =
    SIZE_PER_FILE * Math.max(0, files.size - 1) +
    SIZE_PER_CRITERION * Math.max(0, criteria.length - SIZE_FREE_CRITERIA);
  const size = tests
    ? 1 + parts + SIZE_FOR_TESTS + Math.min(SIZE_CASES_MAX, cases)
    : 1 + parts * SIZE_WITHOUT_TESTS;
  return Math.round(clamp(size, 1, SIZE_FACTOR_MAX) * 100) / 100;
}

/**
 * d1116-budget-all: the review part of a task's estimate before any learning: its review tier's
 * starting figure (`reviewTierOf(risk_tier, floor)`, the critic's own rule: never below the light
 * review nor the specialist's registry floor) times the task's size. Pure: the fake daemon prices
 * with it as the model does with no review samples. A task for the person has none.
 */
export function reviewPartUsdMicro(
  task: Pick<EstimateInput, "specialist" | "risk_tier" | "outcome" | "acceptance_criteria">,
  floor = 0,
  starts: Readonly<Record<number, number>> = REVIEW_STARTING_ESTIMATES_USD_MICRO,
): number {
  const specialist = task.specialist ?? "coder";
  if (specialist.trim().toLowerCase() === PERSON_TASK_SPECIALIST) return 0;
  const start = starts[reviewTierOf(task.risk_tier, floor)] ?? 0;
  if (!(start > 0)) return 0;
  return Math.round(start * taskSizeFactor({ ...task, specialist }));
}

/** The calibrated starting estimate of one task of `specialist`'s kind (coder when none). */
export function startingEstimateUsdMicro(
  specialist: string | null | undefined,
  table: Readonly<Record<string, number>> = STARTING_ESTIMATES_USD_MICRO,
): number {
  const own = table[specialist ?? "coder"];
  return typeof own === "number" && own > 0 ? own : DEFAULT_STARTING_ESTIMATE_USD_MICRO;
}

/**
 * The plan model's guess for one task, kept within `PLAN_ESTIMATE_BOUND` of its kind's starting
 * estimate times the task's size (`taskSizeFactor`, W15-18; the intake stores this as the
 * task's estimate, the plan card shows it); no guess, that sized starting estimate. The
 * learner corrects it from there.
 */
export function boundedPlanEstimate(
  guessUsdMicro: number,
  specialist: string | null | undefined,
  size = 1,
): number {
  const base = Math.round(startingEstimateUsdMicro(specialist) * Math.max(1, size));
  if (!(guessUsdMicro > 0)) return base;
  return clamp(
    Math.round(guessUsdMicro),
    Math.round(base / PLAN_ESTIMATE_BOUND),
    Math.round(base * PLAN_ESTIMATE_BOUND),
  );
}
export const DEFAULT_COLD_START_BUDGET_SHARE = 0.5;
export const DEFAULT_COLD_START_TIMEOUT_SHARE = 0.5;
export const DEFAULT_FALLBACK_USD_MICRO = 500_000;
export const DEFAULT_FALLBACK_WALL_MS = 20 * 60_000;
export const DEFAULT_FOLD_OVERLAP_MS = 15 * 60_000;
/** Task statuses the fold treats as finished. */
export const FINISHED_TASK_STATUSES: readonly TaskStatus[] = ["done", "failed", "cancelled"];
/**
 * Run outcomes that make a task no sample of what its work costs ('cost', ADR 0112): a run that
 * paused at a budget (gracefully, `paused`, or at the hard stop, `budget_exceeded`) stopped short
 * of the work, so what the task spent is a lower bound, not its cost.
 */
export const BUDGET_STOP_RUN_OUTCOMES: readonly string[] = ["paused", "budget_exceeded"];
/**
 * Executor call outcomes the live feed takes no sample from (`observeTaskRuns`): a budget stop,
 * a call a credential stopped or kept from starting (`usage_limit`, U-078: the task runs again,
 * and what this call spent is no part of a finished task's cost on its own), and a call the
 * person stopped (`killed`, W15-19: Stop now puts the task back to Ready; its partial cost taught
 * the live learner, the plan card and the Start dialog then disagreed, and a restart, whose fold
 * takes finished tasks only, moved the figure back).
 */
export const NO_SAMPLE_CALL_OUTCOMES: readonly string[] = [
  ...BUDGET_STOP_RUN_OUTCOMES,
  "usage_limit",
  "killed",
];
/** The Run row outcome of a run the person, Stop now or the kill switch stopped. */
const KILLED_RUN_OUTCOME = "killed";
/** The specialist name a review's Run row carries: its cost is no part of the work's. */
const CRITIC_RUN_SPECIALIST = "critic";
/** Ids per IN (...) clause when the fold lists runs (SQLite's parameter limit is far above this). */
const RUN_LIST_CHUNK = 500;
/** Per-sample ratio clamp: one runaway or aborted run cannot dominate. */
export const SAMPLE_RATIO_MIN = 0.1;
export const SAMPLE_RATIO_MAX = 10;
/**
 * Clamp on the multiplier the planner sees: as wide as one sample's ('cost', L-22: it was x0.25
 * to x4, so a ten-times over-estimate stayed two and a half times too high for good).
 */
export const RATIO_MIN = 0.1;
export const RATIO_MAX = 10;

/** helpers-core (HL-8): the newest samples of a specialist its helper share is read over. */
export const HELPER_SHARE_SAMPLES = 20;

export function kindOfTask(task: Pick<EstimateInput, "risk_tier" | "kind">): string {
  if (task.kind) return task.kind;
  const tier = Number.isInteger(task.risk_tier) ? Math.min(3, Math.max(0, task.risk_tier)) : 0;
  return `tier${tier}`;
}

interface KeyState {
  specialist: string;
  kind: string;
  n: number;
  /** Exponentially weighted mean of ln(actual / estimate) for cost. */
  costLog: number;
  wallLog: number;
  /** Exponentially weighted mean of |actual / estimate - 1| for cost. */
  absErr: number;
  /** Exponentially weighted mean of |ln ratio - prediction| (dispersion around the learned ratio). */
  resid: number;
  lastAt: string | null;
  /** d1116-budget-all: review samples, and their exponentially weighted mean of ln ratio. */
  reviewN: number;
  reviewLog: number;
}

export interface EstimateModelSnapshot {
  /** 3 (d1116-budget-all): the samples themselves, one per task; the keys are replayed from them. */
  version: 3;
  samples: EstimateSample[];
  /** Newest finish time seen, from the store or live. */
  cursor: string | null;
}

/** The actual figures of a finished task, as the runner's task.finished hook knows them. */
export interface TaskActuals {
  usdMicro: number;
  wallMs: number;
  /** When the task finished (ISO); the sample time and the fold's bookkeeping key. */
  at: string;
  /** d1116-budget-all: what its reviews cost, when they are a sample (`reviewSampleOf`). */
  reviewUsdMicro?: number;
  /** helpers-core (HL-8): what its helpers cost, inside `usdMicro` (`RunTally.helpers`). */
  helperUsdMicro?: number;
}

/** The task columns a sample needs; a TaskRow satisfies it (outcome and criteria: its size). */
export type EstimateTaskInput = Pick<
  TaskRow,
  "id" | "specialist" | "risk_tier" | "est_cost_usd_micro" | "budget_usd_micro"
> &
  Partial<Pick<TaskRow, "outcome" | "acceptance_criteria">>;

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** `iso` minus `ms`, as ISO; an unparsable timestamp comes back unchanged. */
function isoMinus(iso: string, ms: number): string {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(Math.max(0, t - ms)).toISOString() : iso;
}

/** The Run row columns the sample rule reads. */
export type SampleRunInput = Pick<
  RunRow,
  "specialist" | "model" | "outcome" | "cost_usd_micro" | "duration_ms" | "updated_at"
> &
  Partial<Pick<RunRow, "artifacts" | "parent_run_id">>;

/**
 * What a task's Run rows say about it as a sample. Both feeds build it with `tallyRun` and ask
 * `isNoSample`, so the live learner and the fold after a restart leave out the same tasks.
 */
export interface RunTally {
  /** The work runs' cost (the critic's reviews left out), their helpers' included. */
  cost: number;
  /**
   * helpers-core (HL-8, ADR 0125): what the work runs' helpers cost (Run rows with a parent run).
   * Also in `cost`: it was spent on the task, inside its budget. A helper's wall time overlaps its
   * parent's and its own cap stop is how it normally ends, so it counts no wall time, no finished
   * or completed run, and its budget stop or kill never makes the task no sample.
   */
  helpers: number;
  /**
   * w8-start-money (W8c-left-1): the price of the GitHub sections the work runs' briefs carried
   * (`GITHUB_BRIEF_ARTIFACT_KEY`), taken out of the work's cost as a sample.
   */
  github: number;
  /**
   * skills-run (SK-10, ADR 0124): the price of the skill listings the work runs' briefs carried
   * (`SKILLS_ARTIFACT_KEY`), taken out of the work's cost as a sample like `github`.
   */
  skills: number;
  /**
   * The critic's reviews' cost (d1116-budget-all: in the task's figure and its budget; kept apart
   * here because the estimate has a review part of its own).
   */
  reviews: number;
  /**
   * skills-agents (SK-31): the price of the skill listings the critic's reviews carried
   * (`SKILLS_ARTIFACT_KEY` on its Run rows), taken out of the review part's sample (it is priced
   * on its own in the task's figure); still in `reviews`, so the work's cost is unchanged.
   */
  reviewSkills: number;
  /** The critic's finished Run rows, and whether one ran in fast mode, stopped at a budget or was killed. */
  reviewRuns: number;
  reviewFast: boolean;
  reviewBudgetStop: boolean;
  reviewKilled: boolean;
  wall: number;
  /** Finished work runs. */
  finished: number;
  /** A work run on a fast-mode variant (ADR 0057): the surcharge is no part of the work's cost. */
  fast: boolean;
  /** A work run that stopped at a budget (`BUDGET_STOP_RUN_OUTCOMES`, ADR 0112). */
  budgetStop: boolean;
  /** A work run that was stopped (`killed`), and the work runs that completed (W15-19). */
  killed: boolean;
  completed: number;
  /**
   * When the last finished run ended, its review's included (its row's last update, written at its
   * end), "" with none: the sample's time in both feeds, so a restart does not move it.
   */
  endedAt: string;
}

export function emptyRunTally(): RunTally {
  return {
    cost: 0,
    helpers: 0,
    github: 0,
    skills: 0,
    reviews: 0,
    reviewSkills: 0,
    reviewRuns: 0,
    reviewFast: false,
    reviewBudgetStop: false,
    reviewKilled: false,
    wall: 0,
    finished: 0,
    fast: false,
    budgetStop: false,
    killed: false,
    completed: 0,
    endedAt: "",
  };
}

/** Add one Run row to a task's tally; a run still running (or never started) is left out. */
export function tallyRun(acc: RunTally, r: SampleRunInput): RunTally {
  if (r.outcome === "running" || r.outcome === "") return acc;
  // A review: its cost is the review part's sample (d1116-budget-all), never the work's.
  if (r.specialist === CRITIC_RUN_SPECIALIST) {
    acc.reviews += r.cost_usd_micro;
    acc.reviewSkills += skillListingUsdMicro(skillTokensOfRun(r));
    acc.reviewRuns += 1;
    if (isFastModeVariant(r.model)) acc.reviewFast = true;
    if (BUDGET_STOP_RUN_OUTCOMES.includes(r.outcome)) acc.reviewBudgetStop = true;
    if (r.outcome === KILLED_RUN_OUTCOME) acc.reviewKilled = true;
    if (r.updated_at > acc.endedAt) acc.endedAt = r.updated_at;
    return acc;
  }
  // A fast-mode run (its Run row names the `<id>-fast` variant, spec D.20, ADR 0057) costs the
  // fast-mode surcharge: the task is no sample of what the work costs.
  if (isFastModeVariant(r.model)) acc.fast = true;
  // helpers-core (HL-8): a helper's run is part of the work's cost and nothing else (see
  // `RunTally.helpers`); its own GitHub sections and skill listing are its own spend, so none is
  // taken out of the work's cost.
  if (r.parent_run_id) {
    acc.helpers += r.cost_usd_micro;
    acc.cost += r.cost_usd_micro;
    if (r.updated_at > acc.endedAt) acc.endedAt = r.updated_at;
    return acc;
  }
  if (BUDGET_STOP_RUN_OUTCOMES.includes(r.outcome)) acc.budgetStop = true;
  if (r.outcome === KILLED_RUN_OUTCOME) acc.killed = true;
  if (r.outcome === "completed") acc.completed += 1;
  acc.cost += r.cost_usd_micro;
  acc.github += githubSectionsUsdMicro(githubTokensOfRun(r));
  acc.skills += skillListingUsdMicro(skillTokensOfRun(r));
  acc.wall += r.duration_ms ?? 0;
  acc.finished += 1;
  if (r.updated_at > acc.endedAt) acc.endedAt = r.updated_at;
  return acc;
}

/**
 * Whether a task is no sample of what its work costs: no finished work run, a fast-mode run, a
 * run that stopped at a budget, however the task went on afterwards (raised, continued, done
 * or cancelled: what it spent is a lower bound, 'cost', ADR 0112), or a stopped run with no run
 * that completed the work (W15-19: cancelled after Stop now; once a later run completes it, the
 * stopped run's cost counts in the task's).
 */
export function isNoSample(t: RunTally): boolean {
  return t.finished === 0 || t.fast || t.budgetStop || (t.killed && t.completed === 0);
}

/**
 * d1116-budget-all: what a task's reviews cost as a sample of the review part, or undefined: no
 * review ran, or one of them ran in fast mode, stopped at a budget or was killed (what it spent
 * says nothing of what a review costs).
 */
export function reviewSampleOf(t: RunTally): number | undefined {
  if (t.reviewRuns === 0 || t.reviewFast || t.reviewBudgetStop || t.reviewKilled) return undefined;
  const review = t.reviews - (t.reviewSkills ?? 0);
  return review > 0 ? review : undefined;
}

/**
 * What a task's work cost: the cost ledger's rows for the task (the truth for caps) less its
 * reviews, or, without ledger rows (a subscription's runs), its work runs' cost.
 */
export function workCostOf(t: RunTally, bookedUsdMicro: number | undefined): number {
  const work = bookedUsdMicro === undefined ? t.cost : Math.max(0, bookedUsdMicro - t.reviews);
  // W8c-left-1: the GitHub sections the briefs carried are priced on their own in the estimate;
  // skills-run (SK-10): so is the skill listing.
  return Math.max(0, work - (t.github ?? 0) - (t.skills ?? 0));
}

/** A sample's place in its key's replay: its time, then its task id (d1116-budget-all, BA-7). */
function orderOf(s: EstimateSample, seq: number): string {
  return `${s.at}\u0000${s.taskId ?? ""}\u0000${String(seq).padStart(12, "0")}`;
}

/** Whether two samples of one task say the same (a re-read that changed nothing). */
function sameSample(a: EstimateSample, b: EstimateSample): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Whether a sample can teach the model anything (see `observe`). */
function usableSample(sample: EstimateSample): boolean {
  if (!sample.specialist || !sample.kind) return false;
  if (!(sample.estimateUsdMicro > 0) || !(sample.estimateWallMs > 0)) return false;
  return sample.actualUsdMicro > 0 || sample.actualWallMs > 0;
}

export class EstimateModel implements EstimatePort {
  private readonly keys = new Map<string, KeyState>();
  /**
   * d1116-budget-all (BA-7): every sample learned from, by task id (a sample with no task id under
   * an id of its own), each with its place in its key's replay. A task's new sample replaces its
   * old one and its key is rebuilt by replaying its samples in time order, so a task that closes
   * twice, or that a refresh reads again, counts once, with its final rows.
   */
  private readonly samples = new Map<string, { sample: EstimateSample; order: string }>();
  /** Sample ids by key, for the replay. */
  private readonly byKey = new Map<string, Set<string>>();
  /** The last sample replayed into each key (its order), to tell an in-order sample. */
  private readonly lastOrder = new Map<string, string>();
  private seq = 0;
  private recentCache: EstimateSample[] | null = [];
  private cursor: string | null = null;
  /**
   * w8i-tests-carried (W8h-st5-ba7): the newest `updated_at` refresh() read of a task that is not
   * finished, from where it looks for a task that left its finished status (Redo, Try again,
   * Reopen) and takes its sample out, as the fold after a restart has none for it. Its own
   * cursor: the finish cursor moves with every later close, which can pass a Redo by more than
   * the overlap window before anything reads it.
   */
  private openCursor: string | null = null;
  private readonly foldOverlapMs: number;
  private readonly alpha: number;
  private readonly shrinkage: number;
  private readonly opts: Required<
    Pick<
      EstimateModelOptions,
      | "fallbackUsdMicro"
      | "fallbackWallMs"
      | "coldStartBudgetShare"
      | "coldStartTimeoutShare"
      | "defaultSpecialist"
      | "recentLimit"
    >
  > &
    Pick<EstimateModelOptions, "defaults" | "kindOf">;
  private readonly startingEstimates: Readonly<Record<string, number>> | null;
  private readonly reviewStarts: Readonly<Record<number, number>> | null;
  private readonly reviewFloor: ((specialist: string) => number | undefined) | undefined;

  constructor(options: EstimateModelOptions = {}) {
    this.alpha = options.alpha ?? DEFAULT_ALPHA;
    this.shrinkage = options.shrinkage ?? DEFAULT_SHRINKAGE;
    if (!(this.alpha > 0 && this.alpha <= 1)) {
      throw new ForerunnerError("validation", "estimate model alpha must be in (0, 1]");
    }
    if (!(this.shrinkage >= 0)) {
      throw new ForerunnerError("validation", "estimate model shrinkage must be >= 0");
    }
    this.foldOverlapMs = options.foldOverlapMs ?? DEFAULT_FOLD_OVERLAP_MS;
    if (!(this.foldOverlapMs >= 0)) {
      throw new ForerunnerError("validation", "estimate model foldOverlapMs must be >= 0");
    }
    this.opts = {
      fallbackUsdMicro: options.fallbackUsdMicro ?? DEFAULT_FALLBACK_USD_MICRO,
      fallbackWallMs: options.fallbackWallMs ?? DEFAULT_FALLBACK_WALL_MS,
      coldStartBudgetShare: options.coldStartBudgetShare ?? DEFAULT_COLD_START_BUDGET_SHARE,
      coldStartTimeoutShare: options.coldStartTimeoutShare ?? DEFAULT_COLD_START_TIMEOUT_SHARE,
      defaultSpecialist: options.defaultSpecialist ?? "coder",
      recentLimit: options.recentLimit ?? 200,
      defaults: options.defaults,
      kindOf: options.kindOf,
    };
    this.startingEstimates =
      options.startingEstimates === undefined
        ? STARTING_ESTIMATES_USD_MICRO
        : options.startingEstimates;
    // d1116-budget-all: the review part's starting figures; the older cold start (no calibrated
    // table) has none unless they are given.
    this.reviewStarts =
      options.reviewStartingEstimates !== undefined
        ? options.reviewStartingEstimates
        : this.startingEstimates === null
          ? null
          : REVIEW_STARTING_ESTIMATES_USD_MICRO;
    this.reviewFloor = options.reviewFloor;
  }

  private keyOf(specialist: string, kind: string): string {
    return `${specialist}\u0000${kind}`;
  }

  /**
   * Cold-start figures for a specialist: the cost from the calibrated table ('cost', L-22), the
   * wall time from the registry's timeout scaled; without the table, the registry's per-run cap
   * scaled too, else the fallback.
   */
  coldStart(specialist: string): {
    usdMicro: number;
    wallMs: number;
    fromRegistry: boolean;
    calibrated: boolean;
  } {
    const d = this.opts.defaults?.(specialist);
    const fromRegistry = !!(d && d.maxBudgetUsd > 0 && d.timeoutMinutes > 0);
    const wallMs =
      d && fromRegistry
        ? Math.round(d.timeoutMinutes * 60_000 * this.opts.coldStartTimeoutShare)
        : this.opts.fallbackWallMs;
    if (this.startingEstimates) {
      return {
        usdMicro: startingEstimateUsdMicro(specialist, this.startingEstimates),
        wallMs,
        fromRegistry,
        calibrated: true,
      };
    }
    return {
      usdMicro:
        d && fromRegistry
          ? Math.round(d.maxBudgetUsd * 1_000_000 * this.opts.coldStartBudgetShare)
          : this.opts.fallbackUsdMicro,
      wallMs,
      fromRegistry,
      calibrated: false,
    };
  }

  /**
   * d1116-budget-all: the review part a task's estimate starts from (its review tier's figure
   * times its size, `reviewPartUsdMicro`), before the learned review ratio; 0 without review
   * starts.
   */
  reviewStartOf(task: EstimateInput, specialist: string): number {
    if (!this.reviewStarts) return 0;
    return reviewPartUsdMicro(
      { ...task, specialist },
      this.reviewFloor?.(specialist) ?? 0,
      this.reviewStarts,
    );
  }

  /** One sample into its key's running means (the replay's step). */
  private apply(key: string, sample: EstimateSample): void {
    const s = this.keys.get(key) ?? {
      specialist: sample.specialist,
      kind: sample.kind,
      n: 0,
      costLog: 0,
      wallLog: 0,
      absErr: 0,
      resid: 0,
      lastAt: null,
      reviewN: 0,
      reviewLog: 0,
    };
    const costRatio = clamp(
      Math.max(sample.actualUsdMicro, 1) / sample.estimateUsdMicro,
      SAMPLE_RATIO_MIN,
      SAMPLE_RATIO_MAX,
    );
    const wallRatio = clamp(
      Math.max(sample.actualWallMs, 1) / sample.estimateWallMs,
      SAMPLE_RATIO_MIN,
      SAMPLE_RATIO_MAX,
    );
    const lc = Math.log(costRatio);
    const lw = Math.log(wallRatio);
    const absErr = Math.abs(costRatio - 1);
    if (s.n === 0) {
      s.costLog = lc;
      s.wallLog = lw;
      s.absErr = absErr;
      s.resid = 0;
    } else {
      s.resid += this.alpha * (Math.abs(lc - s.costLog) - s.resid);
      s.costLog += this.alpha * (lc - s.costLog);
      s.wallLog += this.alpha * (lw - s.wallLog);
      s.absErr += this.alpha * (absErr - s.absErr);
    }
    s.n += 1;
    s.lastAt = sample.at;
    // d1116-budget-all: the review part, learned as the work is, when the sample has one.
    const reviewEst = sample.reviewEstimateUsdMicro ?? 0;
    const reviewAct = sample.reviewActualUsdMicro ?? 0;
    if (reviewEst > 0 && reviewAct > 0) {
      const lr = Math.log(clamp(reviewAct / reviewEst, SAMPLE_RATIO_MIN, SAMPLE_RATIO_MAX));
      s.reviewLog = s.reviewN === 0 ? lr : s.reviewLog + this.alpha * (lr - s.reviewLog);
      s.reviewN += 1;
    }
    this.keys.set(key, s);
  }

  /** Replay a key's samples in time order (then task id) from nothing. */
  private rebuild(key: string): void {
    this.keys.delete(key);
    this.lastOrder.delete(key);
    const ids = this.byKey.get(key);
    if (!ids || ids.size === 0) {
      this.byKey.delete(key);
      return;
    }
    const kept = [...ids]
      .map((id) => this.samples.get(id))
      .filter((x): x is { sample: EstimateSample; order: string } => !!x)
      .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
    for (const k of kept) this.apply(key, k.sample);
    const last = kept.at(-1);
    if (last) this.lastOrder.set(key, last.order);
  }

  /** Take a task's sample out (its final rows are no sample any more) and replay its key. */
  private forget(taskId: string): boolean {
    const old = this.samples.get(taskId);
    if (!old) return false;
    this.samples.delete(taskId);
    const key = this.keyOf(old.sample.specialist, old.sample.kind);
    this.byKey.get(key)?.delete(taskId);
    this.rebuild(key);
    this.recentCache = null;
    return true;
  }

  /**
   * Feed one finished task. Samples with a non-positive estimate or no actual are ignored (a
   * task's earlier sample is then taken out: its final rows are what it teaches). A sample of a
   * task seen before replaces that task's sample (d1116-budget-all, BA-7).
   */
  observe(sample: EstimateSample): boolean {
    if (!usableSample(sample)) {
      if (sample.taskId) this.forget(sample.taskId);
      return false;
    }
    const id = sample.taskId ?? `\u0000sample-${this.seq + 1}`;
    const old = this.samples.get(id);
    this.seq += 1;
    const entry = { sample: { ...sample }, order: orderOf(sample, this.seq) };
    const key = this.keyOf(sample.specialist, sample.kind);
    if (old) {
      const oldKey = this.keyOf(old.sample.specialist, old.sample.kind);
      this.byKey.get(oldKey)?.delete(id);
      if (oldKey !== key) {
        this.samples.delete(id);
        this.rebuild(oldKey);
      }
    }
    this.samples.set(id, entry);
    let ids = this.byKey.get(key);
    if (!ids) {
      ids = new Set();
      this.byKey.set(key, ids);
    }
    ids.add(id);
    const last = this.lastOrder.get(key);
    if (!old && (last === undefined || entry.order >= last)) {
      this.apply(key, entry.sample);
      this.lastOrder.set(key, entry.order);
    } else {
      this.rebuild(key);
    }
    this.recentCache = null;
    return true;
  }

  private ratios(s: KeyState | undefined): {
    cost: number;
    wall: number;
    confidence: number;
    review: number;
  } {
    if (!s || s.n === 0) return { cost: 1, wall: 1, confidence: 0, review: 1 };
    const weight = s.n / (s.n + this.shrinkage);
    const reviewWeight = s.reviewN / (s.reviewN + this.shrinkage);
    return {
      cost: clamp(Math.exp(s.costLog * weight), RATIO_MIN, RATIO_MAX),
      wall: clamp(Math.exp(s.wallLog * weight), RATIO_MIN, RATIO_MAX),
      confidence: Math.min(1, weight * Math.exp(-s.resid)),
      review: s.reviewN > 0 ? clamp(Math.exp(s.reviewLog * reviewWeight), RATIO_MIN, RATIO_MAX) : 1,
    };
  }

  estimate(task: EstimateInput): EstimateResult {
    const specialist = task.specialist ?? this.opts.defaultSpecialist;
    const kind = this.opts.kindOf ? this.opts.kindOf(task) : kindOfTask(task);
    const cold = this.coldStart(specialist);
    const taskEstimate = task.est_cost_usd_micro ?? 0;
    // A task with no estimate of its own: the starting figure times its size (W15-18). A task's
    // own estimate (the plan's, bounded with the same size) already holds it.
    const baseCost =
      taskEstimate > 0
        ? Math.round(taskEstimate)
        : Math.round(cold.usdMicro * taskSizeFactor({ ...task, specialist }));
    const baseWall = cold.wallMs;
    const s = this.keys.get(this.keyOf(specialist, kind));
    const raw = this.ratios(s);
    const r = {
      cost: round4(raw.cost),
      wall: round4(raw.wall),
      confidence: raw.confidence,
      review: round4(raw.review),
    };
    const samples = s?.n ?? 0;
    const basis: EstimateBasis =
      samples > 0
        ? "learned"
        : taskEstimate > 0
          ? "task_estimate"
          : cold.calibrated
            ? "calibrated"
            : cold.fromRegistry
              ? "registry_default"
              : "fallback";
    // d1116-budget-all: the work part as before, plus the review part.
    const work = Math.max(1, Math.round(baseCost * r.cost));
    const reviewBase = this.reviewStartOf(task, specialist);
    const review = reviewBase > 0 ? Math.max(1, Math.round(reviewBase * r.review)) : 0;
    // W8c-left-1: the brief's GitHub sections, as input tokens of the task, unscaled by the
    // learned ratio (a sample's fold takes them out of what the work cost).
    const github = githubSectionsUsdMicro(task.githubTokens);
    // skills-run (SK-10): the skill listing the same way, as input tokens of the task.
    const skills = skillListingUsdMicro(task.skillTokens);
    return {
      usdMicro: work + review + github + skills,
      wallMs: Math.max(1, Math.round(baseWall * r.wall)),
      confidence: round4(r.confidence),
      basis,
      samples,
      specialist,
      kind,
      costRatio: r.cost,
      wallRatio: r.wall,
      reviewUsdMicro: review,
      reviewRatio: r.review,
      githubUsdMicro: github,
      skillsUsdMicro: skills,
    };
  }

  stats(): EstimateKeyStats[] {
    return [...this.keys.values()]
      .map((s) => {
        const r = this.ratios(s);
        return {
          specialist: s.specialist,
          kind: s.kind,
          samples: s.n,
          costRatio: round4(r.cost),
          wallRatio: round4(r.wall),
          meanAbsErrorPct: round2(s.absErr * 100),
          confidence: round4(r.confidence),
          lastSampleAt: s.lastAt,
        };
      })
      .sort((a, b) => a.specialist.localeCompare(b.specialist) || a.kind.localeCompare(b.kind));
  }

  /** The newest samples (at most `recentLimit`), oldest first, for the accuracy view. */
  recentSamples(): EstimateSample[] {
    if (this.recentCache === null) {
      this.recentCache = [...this.samples.values()]
        .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0))
        .slice(-this.opts.recentLimit)
        .map((x) => x.sample);
    }
    return this.recentCache.map((s) => ({ ...s }));
  }

  /**
   * helpers-core (HL-8, ADR 0125): the share of a specialist's work its helpers cost, over its
   * newest samples (at most `HELPER_SHARE_SAMPLES`, every kind): their helpers' cost over their
   * work's cost, 0 to 1. Kept beside the learned ratio, which already holds what helpers cost (a
   * helper is paid from its task's budget). Null before the specialist has a sample.
   */
  helperShare(specialist: string): number | null {
    let work = 0;
    let helpers = 0;
    let n = 0;
    const all = [...this.samples.values()].sort((a, b) =>
      a.order < b.order ? 1 : a.order > b.order ? -1 : 0,
    );
    for (const { sample } of all) {
      if (sample.specialist !== specialist) continue;
      work += sample.actualUsdMicro;
      helpers += sample.helperUsdMicro ?? 0;
      n += 1;
      if (n >= HELPER_SHARE_SAMPLES) break;
    }
    if (n === 0 || !(work > 0)) return null;
    return clamp(helpers / work, 0, 1);
  }

  /** Newest finish time seen (task `updated_at` from the store, or `at` of a live observation). */
  get storeCursor(): string | null {
    return this.cursor;
  }

  toJSON(): EstimateModelSnapshot {
    return {
      version: 3,
      samples: [...this.samples.values()]
        .sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0))
        .map((x) => ({ ...x.sample })),
      cursor: this.cursor,
    };
  }

  static fromJSON(
    snapshot: EstimateModelSnapshot,
    options: EstimateModelOptions = {},
  ): EstimateModel {
    if (snapshot.version !== 3) {
      throw new ForerunnerError("validation", "unknown estimate model snapshot version", {
        details: { version: String(snapshot.version) },
      });
    }
    const m = new EstimateModel(options);
    for (const s of snapshot.samples) m.observe(s);
    m.cursor = snapshot.cursor;
    return m;
  }

  private moveCursor(at: string): void {
    if (this.cursor === null || at > this.cursor) this.cursor = at;
  }

  /**
   * Fold every finished task (done, failed, cancelled) with at least one finished work run:
   * actual cost from the cost ledger (the truth for caps) less its reviews (the critic's Run
   * rows: the review part has a sample of its own, `reviewSampleOf`) or, without ledger rows,
   * from the work runs; actual wall time from the work runs' durations; the estimate from the
   * task row or the cold start. A task with a run that stopped at a budget (`paused`,
   * `budget_exceeded`) is no sample ('cost', ADR 0112), nor is one whose work spent nothing (no
   * model call ran: a refused sandbox lease, an error on the first request).
   */
  static async fromStore(
    store: StateStore,
    options: EstimateModelOptions = {},
  ): Promise<EstimateModel> {
    const m = new EstimateModel(options);
    await m.refresh(store);
    return m;
  }

  /**
   * Fold tasks finished since the last read. The store returns only finished tasks updated at or
   * after `cursor - foldOverlapMs`; each one's sample is built from its final rows and replaces
   * any sample the task had (d1116-budget-all, BA-7), so a task read again (a refresh inside the
   * window, a later patch, a task closed again) counts once, and a task opened again since
   * (`forgetReopened`) has its sample taken out. Returns how many samples it added, changed or
   * took out.
   */
  async refresh(store: StateStore): Promise<number> {
    const since = this.cursor === null ? null : isoMinus(this.cursor, this.foldOverlapMs);
    const w = store.task.where({ status: [...FINISHED_TASK_STATUSES] });
    const tasks = await store.task.rows(
      `SELECT * FROM ${store.task.qt}${w.sql}${since === null ? "" : ' AND "updated_at" >= ?'} ORDER BY "updated_at" ASC, "id" ASC`,
      since === null ? w.params : [...w.params, since],
    );
    if (tasks.length === 0) return this.forgetReopened(store);
    const byTask = new Map<string, RunTally>();
    for (let i = 0; i < tasks.length; i += RUN_LIST_CHUNK) {
      const ids = tasks.slice(i, i + RUN_LIST_CHUNK).map((t) => t.id);
      for (const r of await store.run.list({ task_id: ids })) {
        if (!r.task_id) continue;
        byTask.set(r.task_id, tallyRun(byTask.get(r.task_id) ?? emptyRunTally(), r));
      }
    }
    // A task's ledger rows are recorded after the task exists, so the oldest task's creation
    // (less the window, for skew) bounds the breakdown instead of the whole ledger.
    let oldest = tasks[0]?.created_at ?? "";
    for (const t of tasks) if (t.created_at < oldest) oldest = t.created_at;
    const ledger = new Map<string, number>();
    for (const b of await store.costLedger.breakdown("task_id", {
      from: isoMinus(oldest, this.foldOverlapMs),
    })) {
      if (b.key && b.entries > 0) ledger.set(b.key, b.usd_micro);
    }
    let changed = 0;
    for (const t of tasks) {
      this.moveCursor(t.updated_at);
      const sample = this.sampleOfRows(t, byTask.get(t.id), ledger.get(t.id));
      const before = this.samples.get(t.id)?.sample;
      if (!sample) {
        if (this.forget(t.id)) changed += 1;
        continue;
      }
      if (before && sameSample(before, sample)) continue;
      if (this.observe(sample)) changed += 1;
    }
    return changed + (await this.forgetReopened(store));
  }

  /**
   * w8i-tests-carried (W8h-st5-ba7): a task with a sample that is no longer finished (Redo, Try
   * again, Reopen put it back to ready) teaches nothing until it closes again: the fold after a
   * restart reads finished tasks only, so the sample is taken out here too. Before, the live model
   * kept it, and the Start dialog and the plan card read one figure before a restart and another
   * after it until the task closed again. Reads the tasks not finished that changed since the
   * last look (its own cursor, less the overlap window); the first look with samples reads them
   * all once. Returns how many samples it took out.
   */
  private async forgetReopened(store: StateStore): Promise<number> {
    if (this.samples.size === 0) return 0;
    const since = this.openCursor === null ? null : isoMinus(this.openCursor, this.foldOverlapMs);
    const w = store.task.where({
      status: TASK_STATUSES.filter((s) => !FINISHED_TASK_STATUSES.includes(s)),
    });
    const open = await store.task.rows(
      `SELECT * FROM ${store.task.qt}${w.sql}${since === null ? "" : ' AND "updated_at" >= ?'} ORDER BY "updated_at" ASC, "id" ASC`,
      since === null ? w.params : [...w.params, since],
    );
    let forgotten = 0;
    for (const t of open) {
      if (this.openCursor === null || t.updated_at > this.openCursor)
        this.openCursor = t.updated_at;
      if (this.forget(t.id)) forgotten += 1;
    }
    return forgotten;
  }

  /** A finished task's sample from its Run rows and its ledger sum, or null (`isNoSample`). */
  private sampleOfRows(
    task: EstimateTaskInput & Pick<TaskRow, "updated_at">,
    runs: RunTally | undefined,
    bookedUsdMicro: number | undefined,
  ): EstimateSample | null {
    if (!runs || isNoSample(runs)) return null;
    const usdMicro = workCostOf(runs, bookedUsdMicro);
    // Nothing spent: no model call ran, so it says nothing of what the work costs.
    if (!(usdMicro > 0)) return null;
    const reviews = reviewSampleOf(runs);
    // HL-8: the helpers' part of the work's cost (never more than it: the ledger is the truth).
    const helpers = Math.min(runs.helpers ?? 0, usdMicro);
    return this.sampleForTask(task, {
      usdMicro,
      wallMs: runs.wall,
      at: runs.endedAt || task.updated_at,
      ...(reviews !== undefined ? { reviewUsdMicro: reviews } : {}),
      ...(helpers > 0 ? { helperUsdMicro: helpers } : {}),
    });
  }

  /**
   * The sample for a finished task: the estimate is the task's own `est_cost_usd_micro` when
   * > 0, else the cold start times the task's size (W15-18: `estimate` prices it so, and the
   * learner learns per unit of size); the wall estimate is always the cold start. Never the
   * figure the planner already corrected: measuring against that feeds the correction back
   * into itself. d1116-budget-all: its review part's estimate is its review tier's starting figure
   * times its size, and its actual what its reviews cost (when they are a sample).
   */
  sampleForTask(task: EstimateTaskInput, actual: TaskActuals): EstimateSample {
    const specialist = task.specialist ?? this.opts.defaultSpecialist;
    const input: EstimateInput = {
      specialist,
      risk_tier: task.risk_tier,
      est_cost_usd_micro: task.est_cost_usd_micro,
      budget_usd_micro: task.budget_usd_micro,
    };
    const kind = this.opts.kindOf ? this.opts.kindOf(input) : kindOfTask(input);
    const cold = this.coldStart(specialist);
    const reviewEstimate = this.reviewStartOf(
      {
        specialist,
        risk_tier: task.risk_tier,
        outcome: task.outcome ?? null,
        acceptance_criteria: task.acceptance_criteria ?? null,
      },
      specialist,
    );
    const reviewActual = actual.reviewUsdMicro ?? 0;
    return {
      specialist,
      kind,
      estimateUsdMicro:
        task.est_cost_usd_micro > 0
          ? task.est_cost_usd_micro
          : Math.round(cold.usdMicro * taskSizeFactor({ ...task, specialist })),
      actualUsdMicro: actual.usdMicro,
      estimateWallMs: cold.wallMs,
      actualWallMs: actual.wallMs,
      at: actual.at,
      taskId: task.id,
      ...(reviewEstimate > 0 && reviewActual > 0
        ? { reviewEstimateUsdMicro: reviewEstimate, reviewActualUsdMicro: reviewActual }
        : {}),
      ...((actual.helperUsdMicro ?? 0) > 0 ? { helperUsdMicro: actual.helperUsdMicro } : {}),
    };
  }

  /**
   * Live feed for the runner's hook at a task's close: the same sample the store fold would
   * build, so the state learned live agrees with the state after a restart. A task seen before
   * has its sample replaced (BA-7). Returns whether the sample was usable (see observe).
   */
  observeTask(task: EstimateTaskInput, actual: TaskActuals): boolean {
    const ok = this.observe(this.sampleForTask(task, actual));
    this.moveCursor(actual.at);
    return ok;
  }

  /**
   * The runner's hook at a task's close (d1116-budget-all, BA-7: once, when the task is done,
   * failed after its tries or cancelled, after the verdict that closes it; before, at every
   * task.finished, before its review and once per try), built as the fold builds it (review of
   * 'cost'): the task's Run rows and cost-ledger rows are read, and
   * - a task the fold leaves out gives no sample live either (`isNoSample`): a work run that
   *   stopped at a budget, also one before the budget was raised or the task continued; a
   *   fast-mode run; no finished work run (a call that met a resting credential); or work that
   *   spent nothing (no model call ran; it read as a tenth of the estimate);
   * - the actual is the fold's: the work's cost (`workCostOf`), its runs' wall time and its
   *   reviews' cost (`reviewSampleOf`), not the executor call's figures; and its time is when its
   *   last run ended (`at` only when no row says), not the hook's moment.
   * `callOutcome` is the executor call's outcome: a budget stop is no sample whatever its Run row
   * says, nor is a call a credential stopped (`usage_limit`: the task goes back to ready and
   * runs again).
   */
  async observeTaskRuns(
    store: StateStore,
    task: EstimateTaskInput,
    at: string,
    callOutcome?: string,
  ): Promise<boolean> {
    if (callOutcome !== undefined && NO_SAMPLE_CALL_OUTCOMES.includes(callOutcome)) return false;
    const tally = emptyRunTally();
    for (const r of await store.run.forTask(task.id)) tallyRun(tally, r);
    const booked = await store.costLedger.sum({ taskId: task.id });
    const sample = this.sampleOfRows(
      { ...task, updated_at: at },
      tally,
      booked.entries > 0 ? booked.usd_micro : undefined,
    );
    this.moveCursor(sample?.at ?? at);
    if (!sample) {
      this.forget(task.id);
      return false;
    }
    return this.observe(sample);
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

/**
 * Convenience for the planner: the learned estimate for a task row, in micro-USD, its review
 * included (d1116-budget-all: the plan line, the Start dialog, the plan card, the planner and the
 * pause card show this one figure). A task that resumes from the work its paused runs kept
 * (`kept`, `keptWorkFor`) is priced at what is left of its estimate (`estimateLeftUsdMicro`, D4);
 * its own budget still caps it.
 */
export function planEstimateUsdMicro(
  port: EstimatePort,
  task: TaskRow,
  kept?: KeptWork | null,
  /** W8c-left-1: the tokens of the brief's GitHub sections the task would be given now. */
  githubTokens?: number,
  /** skills-run (SK-10): the tokens of the skill listing the task's run would be given now. */
  skillTokens?: number,
): number {
  const estimate = port.estimate({
    specialist: task.specialist,
    risk_tier: task.risk_tier,
    est_cost_usd_micro: task.est_cost_usd_micro,
    budget_usd_micro: task.budget_usd_micro,
    outcome: task.outcome,
    acceptance_criteria: task.acceptance_criteria,
    ...(githubTokens ? { githubTokens } : {}),
    ...(skillTokens ? { skillTokens } : {}),
  });
  return leftToPayUsdMicro(estimate.usdMicro, kept, task, estimate.reviewUsdMicro);
}

/**
 * The work a task's paused runs kept (d1109-oversize-start, the owner's D4 of 2026-11-09): what
 * the consecutive runs ending with its latest work run cost, each of which paused at a budget
 * with its work kept (ADR 0112 amended: a commit of its own, `refs/forerunner/wip/<task>` or the
 * folder's work-in-progress commit). The same condition under which the task's next brief starts
 * with "## Where the last run stopped" (`taskContextBlock`). Null when the latest work run did not
 * pause: a task redone from main, one a review sent back or a failed one tried again starts over,
 * so nothing it spent before is work it goes on from.
 */
export interface KeptWork {
  /** What those runs cost, in micro-USD. */
  usdMicro: number;
}

/** Run outcomes of a run that paused at a budget with its work kept (ADR 0112). */
export const KEPT_WORK_OUTCOMES: readonly string[] = ["paused", "budget_exceeded"];

/**
 * The kept-work fact over a task's Run rows (any order; the critic's runs are not work).
 * helpers-core (HL-8, HL-9): a helper's Run row (one with a parent run) is no work run of its
 * own: it never decides whether the latest work run paused (a helper stopped at its cap is how
 * helpers end, and one created after its parent sorted first), and what the helpers of a paused
 * run cost is work that run kept (spent on the task, in what it goes on from).
 */
export function keptWorkOf(
  runs: readonly (Pick<RunRow, "id" | "specialist" | "outcome" | "cost_usd_micro" | "created_at"> &
    Partial<Pick<RunRow, "parent_run_id">>)[],
): KeptWork | null {
  const work = runs
    .filter((r) => r.specialist !== "critic" && !r.parent_run_id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  const helpersOf = new Map<string, number>();
  for (const r of runs)
    if (r.parent_run_id)
      helpersOf.set(
        r.parent_run_id,
        (helpersOf.get(r.parent_run_id) ?? 0) + Math.max(0, Math.round(r.cost_usd_micro || 0)),
      );
  let usdMicro = 0;
  let paused = 0;
  for (const r of work) {
    if (!KEPT_WORK_OUTCOMES.includes(r.outcome)) break;
    usdMicro += Math.max(0, Math.round(r.cost_usd_micro || 0)) + (helpersOf.get(r.id) ?? 0);
    paused += 1;
  }
  return paused > 0 ? { usdMicro } : null;
}

/** `keptWorkOf` over the store's Run rows of the task; a task that spent nothing kept nothing. */
export async function keptWorkFor(
  store: Pick<StateStore, "run">,
  task: Pick<TaskRow, "id" | "actual_cost_usd_micro">,
): Promise<KeptWork | null> {
  if (!((task.actual_cost_usd_micro ?? 0) > 0)) return null;
  return keptWorkOf(await store.run.forTask(task.id));
}

/**
 * What is left of a task's estimate once its kept work is counted (D4): the estimate less the cost
 * of that work. Once that cost reached the estimate, the estimate was too low and what is left is
 * not known: a fifth of the estimate (`ESTIMATE_PASSED_SHARE`), with `estimatePassed`. Without
 * kept work, the estimate itself. One function for the planner, the Start check, the plan card and
 * the chat (through `planEstimateUsdMicro`).
 *
 * `reviewUsdMicro` (ADR 0132): the part of the estimate that is its review. Kept work is work of
 * the specialist only, so the whole review is still to come: the work left is counted against the
 * work's part and the review added to it. Before (the installed app, 2026-12-23) a page estimated
 * at $0.06 that had taken $0.08 so far was promised "about $0.01"; its review alone cost $0.04.
 */
export function estimateLeftUsdMicro(
  estimateUsdMicro: number,
  kept: KeptWork | null | undefined,
  reviewUsdMicro = 0,
): { usdMicro: number; estimatePassed: boolean } {
  if (!kept || !(kept.usdMicro > 0)) return { usdMicro: estimateUsdMicro, estimatePassed: false };
  const review = Math.min(Math.max(0, Math.round(reviewUsdMicro)), estimateUsdMicro);
  const work = estimateUsdMicro - review;
  const estimatePassed = kept.usdMicro >= estimateUsdMicro;
  const least = Math.max(1, Math.round(work * ESTIMATE_PASSED_SHARE));
  const workLeft =
    kept.usdMicro >= work
      ? least
      : review > 0
        ? Math.max(least, work - kept.usdMicro)
        : work - kept.usdMicro;
  return { usdMicro: workLeft + review, estimatePassed };
}

/**
 * The price a task that goes on is planned, promised and reviewed at: what is left of its estimate,
 * within what is left of its own budget. When its kept work passed the estimate and the person gave
 * it a budget, as much again as it took so far (ADR 0131, F124: a task that had cost $0.06 of its
 * $0.05 was promised "about $0.01" right after the person had added $0.30, and then cost $0.16).
 */
export function leftToPayUsdMicro(
  estimateUsdMicro: number,
  kept: KeptWork | null | undefined,
  task: Pick<TaskRow, "budget_usd_micro" | "actual_cost_usd_micro">,
  reviewUsdMicro?: number,
): number {
  const left = estimateLeftUsdMicro(estimateUsdMicro, kept, reviewUsdMicro);
  return withinTaskBudget(
    left.estimatePassed && kept && task.budget_usd_micro > 0
      ? Math.max(left.usdMicro, kept.usdMicro)
      : left.usdMicro,
    task,
  );
}

/** The share of its estimate a task whose kept work passed the estimate is planned at (D4). */
export const ESTIMATE_PASSED_SHARE = 0.2;

/**
 * w8-start-money (W8b-left-2, L4-money-105): the one price of a pass that only reviews a kept
 * result (`reviewWaitsFor`): the task's review part (its review tier's figure times its size and
 * the learned review ratio, `EstimateResult.reviewUsdMicro`) within what is left of its budget.
 * Null when the port gives no review part: then the task is priced as before.
 */
export function reviewOnlyPriceUsdMicro(
  reviewUsdMicro: number | undefined,
  task: Pick<TaskRow, "budget_usd_micro" | "actual_cost_usd_micro">,
): number | null {
  if (!(reviewUsdMicro && reviewUsdMicro > 0)) return null;
  return withinTaskBudget(reviewUsdMicro, task);
}

/**
 * An estimate no larger than what is left of the task's own budget (U-042: the budget caps its
 * runs, so a run never spends more). Live walk 2 (phase C): a task with a budget of $0.80
 * was estimated at about $1.00, and the Start dialog and the plan counted the larger figure.
 * A task without a budget keeps the estimate.
 */
export function withinTaskBudget(
  estimateUsdMicro: number,
  task: Pick<TaskRow, "budget_usd_micro" | "actual_cost_usd_micro">,
): number {
  if (!(task.budget_usd_micro > 0)) return estimateUsdMicro;
  const left = Math.max(0, task.budget_usd_micro - (task.actual_cost_usd_micro ?? 0));
  return Math.min(estimateUsdMicro, left);
}
