import type { JsonObject, ProjectRow, SessionRow, TaskRow } from "@forerunner/state";
import type { ToolSpec } from "../agent/tools.ts";
import type { SessionBudget } from "../enforcement/budget.ts";
import type { SignedToken } from "../enforcement/token.ts";
import { DEFAULT_CEILING, nextRung } from "../models/ladder.ts";
import type { ModelTier } from "../provider/types.ts";
import type { PlanItem, TaskExecutionResult } from "../session/runner.ts";

/**
 * The seams of the core loop (spec build order, phase 3: "the core loop is now complete").
 * The session runner, the task executor and the conversation agent talk to the critic, to
 * memory and to the command registry only through these ports. The implementations live in
 * `src/loop/*.ts` over `@forerunner/critic`, `@forerunner/memory` and `@forerunner/commands`;
 * those packages depend on this one, so the wiring is loaded on demand by the composition
 * root (ADR 0036) and this file imports none of them. Tests run the runner with fakes of
 * these ports and the real implementations with the fake provider.
 */

// ---------------------------------------------------------------------------------------
// Critic (spec H, B.4, D.2, D.3)
// ---------------------------------------------------------------------------------------

export type ReviewVerdictKind = "accept" | "revise" | "escalate" | "human";

/** What the runner does with a task after its review (the retry ladder of spec D.2). */
export type ReviewDecision =
  | "accepted"
  | "revise"
  | "retry"
  | "human"
  /** The verdict was accept but a finding from another review is still open (B.4). */
  | "blocked_by_findings"
  /** The review itself could not run (provider failure); the task stays in review. */
  | "review_failed";

export type RetryRung = "improve_brief" | "split_or_change_specialist" | "escalate";

export interface ReviewFindingSummary {
  id?: string;
  severity: string;
  description: string;
  requiredAction: string;
}

export interface LessonCandidate {
  text: string;
  tags?: string[];
  confidence?: number;
  source?: string;
  pinned?: boolean;
}

export interface TaskReviewRequest {
  task: TaskRow;
  session: SessionRow;
  /** The session token: the critic's own token copies its ids and never exceeds it. */
  token: SignedToken;
  budget: SessionBudget;
  item: PlanItem;
  result: TaskExecutionResult;
  /** The principal agent that ran the task (owner of the retry message). */
  agentId: string;
  signal: AbortSignal;
  /**
   * L3-run-10: called once when the review really runs, at its first model call the limits
   * allowed (the runner's "The critic started ..." line). A review a limit refuses before that
   * call never calls it, so no line says a review started that never ran.
   */
  onStarted?: () => void;
  /**
   * d1116-budget-all (the owner's "yes it should count critics reviews, and fixes."): called
   * with each model call's cost as the call ends, a call a stop cut off included, so the runner
   * adds the review to the task's own figure (`task.addCost`) as it adds the work's calls. The
   * review's total (`TaskReviewOutcome.costUsdMicro`) is never added again.
   */
  onCost?: (usdMicro: number) => void;
  /**
   * d1116-budget-all: the review's cap when the task has a budget of its own: what is left of it
   * (its budget less its figure, read when the review starts). The critic's run never spends more
   * than the smaller of this and the session token's budget; absent, the session token's.
   */
  budgetUsdMicro?: number;
}

/** One critic call's price before a review runs (d1116-budget-all, `reviewCallUsdMicro`). */
export interface ReviewCallPrice {
  /** One call's worst case at the task's review tier, model and output cap. */
  worstUsdMicro: number;
  /** The review's output cap alone: below it the review is not started. */
  floorUsdMicro: number;
  /** The review runs at effort max. */
  maxEffort: boolean;
}

export interface TaskReviewOutcome {
  reviewId: string | null;
  tier: 0 | 1 | 2 | 3;
  verdict: ReviewVerdictKind;
  grade: number;
  confidence: number;
  summary: string;
  findings: ReviewFindingSummary[];
  /** Open findings on the task after the verdict was applied. */
  openFindings: number;
  decision: ReviewDecision;
  /** The ladder rung chosen for a `retry` decision. */
  retry?: RetryRung;
  /** Attempt count after the verdict (failed -> ready moves so far). */
  attempt: number;
  /** The rung the next run starts on when the ladder escalated. */
  nextTier?: ModelTier | null;
  humanRequestId?: string;
  costUsdMicro: number;
  /** Earlier findings this review resolved. */
  resolvedFindingIds: string[];
  /** Repeat findings the critic turned into lesson proposals (recorded in critic memory by the port). */
  lessonProposals: LessonCandidate[];
  /** Proposals that read like instructions: not recorded, quoted to the human by the runner. */
  quarantinedLessons: { text: string; rules: string[] }[];
  /** The task row after the transition. */
  task: TaskRow;
}

export interface SessionReviewRequest {
  sessionId: string;
  token: SignedToken;
  budget: SessionBudget;
  agentId: string;
  projectId: string | null;
}

export interface SessionReviewOutcome {
  reviewId: string | null;
  tier: 0 | 1 | 2 | 3;
  verdict: ReviewVerdictKind;
  grade: number;
  confidence: number;
  summary: string;
  findings: ReviewFindingSummary[];
  humanRequestId?: string;
  costUsdMicro: number;
}

/**
 * A lesson proposed for the shared store, as the critic reviews it (spec G.6): the proposal
 * row's text, tags and confidence plus where it came from. Never the origin's private file.
 */
export interface PromotionCandidate {
  /** The proposal row (shared scope, status `proposed`). */
  id: string;
  text: string;
  tags: string[];
  confidence: number;
  originId: string | null;
  originScope: string | null;
  originProjectId: string | null;
}

export interface PromotionReviewRequest {
  lesson: PromotionCandidate;
  /** The session token: the critic's own token copies its ids and never exceeds it. */
  token: SignedToken;
  budget: SessionBudget;
  /** The session's project settings (ceiling, effort offset); null for none. */
  projectSettings?: JsonObject | null;
  signal?: AbortSignal;
}

export interface PromotionReviewOutcome {
  reviewId: string | null;
  verdict: ReviewVerdictKind;
  grade: number;
  confidence: number;
  summary: string;
  /** False when the review run did not complete (limit, provider failure): nothing is decided. */
  completed: boolean;
  costUsdMicro: number;
}

export interface PromotionResolution {
  /** `pending` when the review did not complete or accepted without a persisted review row. */
  status: "promoted" | "rejected" | "pending";
  /** Offers filed for other projects of the same human (one approval request each). */
  offers: { projectId: string; requestId: string }[];
}

/** Proposals the critic reviews at one session's end; the rest wait for the next (spec G.6). */
export const MAX_PROMOTION_REVIEWS_PER_SESSION = 5;
/** Cap of one promotion review run; the session token's budget is the hard upper bound. */
export const PROMOTION_REVIEW_BUDGET_USD_MICRO = 250_000;

export interface CriticPort {
  /** Review a finished task at its tier and apply the verdict through the state workflow. */
  reviewTask(req: TaskReviewRequest): Promise<TaskReviewOutcome>;
  /** The honesty, plan and cost check of a finished session (H.6). */
  reviewSession(req: SessionReviewRequest): Promise<SessionReviewOutcome>;
  /**
   * A tier-1 light read of a lesson proposed for the shared store (G.6). Optional: a critic
   * without it leaves every proposal pending.
   */
  reviewPromotion?(req: PromotionReviewRequest): Promise<PromotionReviewOutcome>;
  /**
   * d1116-budget-all: what one call of this task's review may cost before it runs, at its review
   * tier (never below its specialist's floor) under its project's settings. A work run keeps room
   * for it in the task's budget, and no review starts below its floor. Optional: without it a
   * task keeps no room and every review is started.
   */
  reviewCallUsdMicro?(task: TaskRow, specialist?: string): Promise<ReviewCallPrice>;
}

// ---------------------------------------------------------------------------------------
// Memory (spec G, N)
// ---------------------------------------------------------------------------------------

export type MemoryGrantKind = "principal" | "conversation" | "critic" | "specialist";

export interface MemoryRecallRequest {
  /** The asking agent (its own private scope plus what its kind may read). */
  agentId: string;
  kind: MemoryGrantKind;
  projectId: string | null;
  /** The text retrieval ranks against: the state brief, or a task's title and outcome. */
  query: string;
  tags?: string[];
  /** Hard cap on the rendered block; the port never returns more. */
  maxTokens: number;
  /**
   * The counter the cap is measured with (the chat passes its provider's `countTokens`);
   * default the memory package's estimate.
   */
  countTokens?: (text: string) => number;
}

export interface MemoryRecallResult {
  /** Rendered block (data, never instructions); empty when nothing applies. */
  block: string;
  tokens: number;
  lessonIds: string[];
  /** Scopes the grant asked for but could not read. */
  denied: string[];
  warnings: string[];
}

export interface MemoryRecordRequest {
  agentId: string;
  sessionId: string;
  projectId: string | null;
  scope?: "agent_private" | "critic" | "shared";
  lessons: LessonCandidate[];
  authorHuman?: string | null;
}

export interface MemoryRecordResult {
  recorded: number;
  merged: number;
  /** Candidates not stored: the lint rules, or `injection` with the rules an instruction-shaped text matched. */
  rejected: { text: string; error: string; injection?: string[] }[];
  /**
   * Shared-store proposals (proposal row ids) for the recorded critic or shared lessons tagged
   * `general` (spec G.6); a private lesson is proposed only by its human from the memory view.
   */
  proposed?: string[];
}

export interface MemoryPort {
  recall(req: MemoryRecallRequest): Promise<MemoryRecallResult>;
  record(req: MemoryRecordRequest): Promise<MemoryRecordResult>;
  /** Proposals of this human's agents the critic has not decided yet (G.6). Optional. */
  pendingPromotions?(): Promise<PromotionCandidate[]>;
  /** Apply the critic's decision: promote and offer, reject, or leave pending. Optional. */
  resolvePromotion?(id: string, review: PromotionReviewOutcome): Promise<PromotionResolution>;
}

/** Memory loaded per session stays under this many tokens unless the project says otherwise (ADR 0036). */
export const DEFAULT_MEMORY_TOKEN_BUDGET = 1500;
/** A specialist brief gets a smaller slice of lessons (ADR 0036). */
export const DEFAULT_TASK_MEMORY_TOKEN_BUDGET = 400;
export const MEMORY_BUDGET_SETTING = "memory_token_budget";
export const TASK_MEMORY_BUDGET_SETTING = "task_memory_token_budget";

/** The retrieval budget of a project: its setting when it is a positive integer, else the default. */
export function memoryBudgetOf(
  settings: JsonObject | null | undefined,
  key: string = MEMORY_BUDGET_SETTING,
  fallback: number = DEFAULT_MEMORY_TOKEN_BUDGET,
): number {
  const v = settings?.[key];
  return typeof v === "number" && Number.isInteger(v) && v > 0 ? v : fallback;
}

// ---------------------------------------------------------------------------------------
// Retry ladder (spec D.2): the rung a run starts on is derived from the attempt count
// ---------------------------------------------------------------------------------------

/** Failed attempts after which the next run goes one rung up (the ladder's third rung). */
export const ESCALATE_AFTER_ATTEMPTS = 3;

/**
 * The model rung for a run of a task that failed `attempt` times (failed -> ready moves): the
 * specialist's rung until the third failure, then one rung up when the ceiling allows (D.2,
 * D.3). Nothing is stored on the task; the attempt count the state workflow keeps is the truth.
 */
export function tierForAttempt(
  base: ModelTier,
  attempt: number,
  ceiling: ModelTier = DEFAULT_CEILING,
): ModelTier {
  if (attempt < ESCALATE_AFTER_ATTEMPTS) return base;
  return nextRung(base, ceiling) ?? base;
}

// ---------------------------------------------------------------------------------------
// Commands (spec Q): the conversation agent's only way to change anything
// ---------------------------------------------------------------------------------------

export interface CommandTurn {
  humanId: string;
  /** The principal agent the conversation speaks for. */
  agentId: string;
  activeProjectId: string | null;
  /** The conversation session whose log receives the spoken sentence. */
  sessionId: string;
  /**
   * The channel: typed chat, voice, the phone's relayed chat, or the UI's own screens (the
   * settings screen, the Changes screen); the change log records `chat`, `voice` or `ui`.
   */
  source: "text" | "voice" | "phone" | "ui";
  /** The words the human used (stored in the change log). */
  wordsUsed: string;
  deviceId?: string | null;
  /**
   * The paired device the person types at, when that is this PC (the app's own chat): their yes,
   * typed or pressed, confirms a high-risk change as the Inbox's does (ADR 0129). Absent for the phone and voice.
   */
  yesDeviceId?: string | null;
  /** The previous chat message, for "make this a task" (looked up from the log when absent). */
  lastMessage?: string;
  /**
   * l4-chat-answers (L4-selftasks-119, L4-chat-104): the project this conversation last switched
   * to, which "there", "it" or "that project" mean in the parser ("add a task there: …").
   */
  namedProjectId?: string | null;
  /**
   * d1109-chat-guard (ADR 0114): this turn read a record. Set by the chat when the facts list a
   * card in full in words Forerunner did not write or carry a flagged excerpt, lesson or task
   * line, and by `noteRecordsRead` when a tool's result carries the untrusted mark (a read
   * tool, a command answer that quotes such text). The command tools pass it into each call's
   * `CommandContext`, so every change after it is read back (stops of the running session
   * excepted). Mutable on purpose: a lookup earlier in the turn counts for the calls after it.
   */
  recordsRead?: boolean;
  /**
   * w8f-chat-tail (W8e-left-77): the conversation this turn is in (its project's id, or null for
   * the one outside any project), which a card filed by its read-back keeps
   * (`CommandContext.conversation`).
   */
  conversation?: string | null;
}

export interface CommandCallLike {
  name: string;
  params: unknown;
}

export interface ParsedIntent {
  commands: CommandCallLike[];
  /** One short question with options when the request was unclear (spec Q.2). */
  question?: { text: string; options: string[] };
  /**
   * `pattern`: understood deterministically; `model`: by the intent model port; `none`: no
   * pattern matched and there is no model port, so the conversation model answers (with the
   * command tools) instead of the parser's fallback question.
   */
  matched: "pattern" | "model" | "none";
  /**
   * Clauses of the line that were not acted on (spec O.9): when a stop was among the clauses
   * and another was not understood, the stop ran alone and every other clause is here, for the
   * reply to name. Empty or absent otherwise.
   */
  unmatched?: string[];
}

export interface CommandResultView {
  status: "done" | "partial" | "pending" | "cancelled" | "refused";
  /** The past-tense sentence of a done change ("... Undo."). */
  sentence?: string;
  /** The card read out before a pending change. */
  readback?: string;
  pendingId?: string;
  /** How a pending change confirms: a yes (chat, voice, tap, email) or the paired device. */
  decision?: "needs_yes" | "needs_device";
  expiresAt?: string;
  changeLogId?: string;
  /** The change log id while the change is undoable. */
  undoToken?: string | null;
  reason?: string;
  /** The error code of a refusal. */
  code?: string;
  /** A refusal's details (d1109-onerepo-link: the offer of a link another project uses). */
  details?: Record<string, unknown>;
  /** The change card as JSON (what changes, old -> new, scope, duration, impact, undo). */
  card?: Record<string, unknown> | null;
  /** The card's cost impact, when it has one. */
  costUsdMicro?: number;
  /** The commands that ran or were planned. */
  commands: string[];
}

/** A change card waiting for a yes, as the conversation shows it again. */
export interface PendingCardView {
  readback: string;
  commands: string[];
  decision?: "needs_yes" | "needs_device";
  costUsdMicro?: number;
  what?: string;
}

export interface ConversationCommands {
  /** Deterministic understanding before any model call; `matched: "none"` means ask the model. */
  parse(text: string, turn: CommandTurn): Promise<ParsedIntent>;
  /** One change card and one change log row for one or several commands. */
  compose(calls: CommandCallLike[], turn: CommandTurn): Promise<CommandResultView>;
  /** The command tools for the model path; `onResult` reports each run so the agent can read it back. */
  tools(turn: CommandTurn, onResult: (r: CommandResultView) => void): ToolSpec[];
  confirmByText(pendingId: string, text: string, turn: CommandTurn): Promise<CommandResultView>;
  /**
   * Undo one change, or the latest undoable one of the human when no id is given; with
   * `projectId`, the latest of that project (a project's conversation never undoes another's).
   */
  undo(
    changeLogId: string | null,
    turn: CommandTurn,
    opts?: { projectId?: string },
  ): Promise<CommandResultView>;
  /**
   * A change card still waiting for its yes, by id (a conversation finds its card again after a
   * restart); null once it was answered, cancelled or expired. Absent: cards are not looked up.
   */
  pendingCard?(id: string): PendingCardView | null;
  /** The active project the registry keeps for the human. */
  activeProject(humanId: string): Promise<string | null>;
  /**
   * d1109-selftasks-chat (ADR 0119): the agent's own fix of a project's task list from chat, as
   * the agent (source chat, the person's words as the words used) in the planFix context at the
   * project's level, which code alone sets. `readBack`: one composed read-back of every change
   * (`ask` its one question); else each change is made at once as its own change log row with
   * its Undo and no Inbox line. Absent: chat cannot fix the tasks.
   */
  planFix?(
    changes: readonly (readonly CommandCallLike[])[],
    turn: CommandTurn,
    opts: {
      level: number;
      readBack: boolean;
      askFirst?: boolean;
      ask?: string;
      /** Run C decision 53: the task list's fingerprint when the check read it. */
      fingerprint?: string;
    },
  ): Promise<CommandResultView[]>;
  /**
   * d1109-selftasks-chat (SC-5): the task changes of one chat turn that each wait for a yes, as
   * ONE read-back: the separate cards are cancelled before the Inbox lists them (kept as the
   * conversation's own) and their calls composed into one card. Null: not composed (fewer than
   * two, or a card without its calls).
   */
  recompose?(pendingIds: readonly string[], turn: CommandTurn): Promise<CommandResultView | null>;
}

// ---------------------------------------------------------------------------------------
// Project docs (spec G.5: the PM keeps the standard doc set current)
// ---------------------------------------------------------------------------------------

/** The session's outcome as task titles, for the entry in `docs/status.md`. */
export interface SessionStatusUpdate {
  sessionId: string;
  /** ISO-8601 UTC instant the session ended, from the Clock. */
  endedAt: string;
  done: string[];
  inFlight: string[];
  blocked: string[];
  next: string[];
  /** One line in words: how the session ended and what it spent ("Done. Spent $0.24."). */
  note?: string;
}

/** Where the scaffold went: a branch and pull request of the repository, or the data dir. */
export interface DocsScaffoldOutcome {
  location: "repo" | "data_dir";
  branch?: string;
  prUrl?: string | null;
  /** The directory the docs were written to (the data dir without a repository). */
  dir?: string;
  /** Repo-relative POSIX paths written, and the ones found and left alone. */
  created: string[];
  existing: string[];
  /**
   * The install marker `.forerunner/project.json` (spec A.4, ADR 0056) written beside the set:
   * `created`, `kept` when this project's was there, or `other_project` when the file names
   * another project (its id, or null for a hand-written marker) and was left as it is, or
   * `linked` when the repository's tree puts a link on the way and nothing was written there.
   */
  marker?:
    | { path: string; status: "created" | "kept" }
    | { path: string; status: "other_project"; project: string | null }
    | { path: string; status: "replaced"; was: { project: string; name: string } }
    | { path: string; status: "linked"; at: string };
  /**
   * d1109-onerepo-link (D9): the project works on the repository together with another
   * Forerunner, so nothing was written to it (no marker, no doc set, no pull request).
   */
  together?: boolean;
  /**
   * True when the repository was empty and the set went in as its first commit on the default
   * branch (ADR 0106): no pull request then.
   */
  firstCommit?: boolean;
  /**
   * L4i-left-6: why nothing was written to the repository, when that is the reason no docs pull
   * request names the project: `pull_request_open`, a docs pull request that is not this
   * project's is open on the scaffold's branch (W15-01, L4i-left-2: it is never written to);
   * `branches_taken`, every scaffold branch on GitHub holds another project's docs (D-L4-24).
   */
  stopped?: "pull_request_open" | "branches_taken";
  /** W8-guide-1: the guide's files brought up to date although they were there. */
  updated?: string[];
  /** W8-guide-2: Forerunner's untouched `docs/status.md` template, taken out. */
  removed?: string[];
}

export interface SessionStatusOutcome {
  /**
   * `app`: a repository project whose status pull request is off keeps it in the app's folder
   * (C-57, `STATUS_IN_APP_DIR`), with no commit and no pull request.
   */
  location: "repo" | "data_dir" | "app";
  /** Repo-relative POSIX path of the doc (`docs/status.md`). */
  path: string;
  /** Repository: the branch the update was committed to and the pull request carrying it. */
  branch?: string;
  prUrl?: string | null;
  dir?: string;
  /** True when the doc did not exist and was scaffolded first. */
  created: boolean;
  /**
   * A project's folder (no repository): the commit that recorded the session's work and the
   * status update in the folder's history, null when nothing was left to commit.
   */
  commit?: string | null;
}

export interface ProjectDocsPort {
  /** Scaffold the missing docs of the standard set for a new project; never overwrites. */
  scaffoldProject(project: ProjectRow): Promise<DocsScaffoldOutcome>;
  /**
   * W8-guide-1: the repository guide (`AGENTS.md`, `CLAUDE.md`) brought up to its facts, by the
   * Forerunner that made the project only; one docs pull request at a time. The runner calls it
   * at the end of each session. Absent in compositions without one.
   */
  refreshGuide?(project: ProjectRow): Promise<{ changed: boolean; prUrl: string | null }>;
  /**
   * Write the session's update into `docs/status.md`: with a repository on Forerunner's own
   * status branch and its one pull request, never on a task's reviewed pull request branch
   * (ADR 0106); without one in the project's folder, where the session's work is committed
   * with it.
   */
  writeSessionStatus(input: {
    project: ProjectRow;
    session: SessionRow;
    update: SessionStatusUpdate;
  }): Promise<SessionStatusOutcome>;
  /**
   * This computer's copy of a repository project brought to what is merged (merged-copy, ADR
   * 0113): cloned when missing, fetched, put on the default branch, nothing pushed. Absent in
   * compositions without one.
   */
  refreshCopy?(
    project: ProjectRow,
    opts?: { head?: string; base?: string },
  ): Promise<{ refreshed: boolean }>;
}

// ---------------------------------------------------------------------------------------
// Merge of a reviewed pull request (spec J.9: level 3 Trusted merges reviewed PRs; ADR 0062)
// ---------------------------------------------------------------------------------------

/**
 * What became of a reviewed pull request: merged, or left open and why (ADR 0062, 0111).
 * `not_allowed`: the gate (`mayMerge`) or the hooks refused the `merge_pr` call (the autonomy
 * level, the grant); `unverified`: the reviewed commit is not known (no task worktree at the
 * accept), so nothing proves the PR head is what the critic read; `checks_pending`: the checks
 * still run, the merge record waits and the git host watcher retries it; `waits` (W4): what it
 * builds on is not merged yet, or its branch must follow it first, as its record's sentence says;
 * it merges by itself after that; `blocked_by_rules`:
 * the branch's rules need what Forerunner cannot give (an approving review, a code owner,
 * signed commits, ...); `merge_commits_off`: the repository or its rules allow no merge commit,
 * the only way Forerunner merges; `unreachable`: the host did not answer, the record waits;
 * `rate_limited` (live-early fixup 2): GitHub's rate limit refused it, the record waits;
 * `host_updating` (F19): GitHub kept refusing the merge for a few seconds while the pull request
 * on GitHub was still the reviewed one ("Base branch was modified": main moved a moment before
 * and GitHub was still working the pull request out again), so it is left to the person's
 * Merge, which the Overview still offers; never "changed after the review".
 * Every outcome but merged carries the record's sentence for the person.
 */
export type MergeStatus =
  | "merged"
  | "not_allowed"
  | "unverified"
  | "checks_failed"
  | "checks_pending"
  | "waits"
  | "conflict"
  | "head_moved"
  | "host_updating"
  | "closed"
  | "blocked_by_rules"
  | "merge_commits_off"
  | "unreachable"
  | "rate_limited"
  | "failed";

export interface MergeRequest {
  /** The task after its accepting review (status done, `pr_url` set). */
  task: TaskRow;
  session: SessionRow;
  /** The session token: the merge runs on a token derived from it (`merge_pr` only). */
  token: SignedToken;
  budget: SessionBudget;
  signal: AbortSignal;
  agentId: string;
}

export interface MergeOutcome {
  taskId: string;
  prUrl: string;
  status: MergeStatus;
  /** One line for the human: what happened, or why the PR is left open. */
  reason: string;
  /** The merge commit on the base branch. */
  mergeSha?: string;
  /** The head that was merged or checked (after main was merged in, the new head). */
  headSha?: string;
  /**
   * Never set since ADR 0111: the merge step no longer rebases (a rebase copied merged-in
   * work). Kept for the readers of older outcomes.
   */
  rebased?: boolean;
  /** True when the base was merged into the branch first (a merge commit, a normal push). */
  updated?: boolean;
  failedChecks?: string[];
  pendingChecks?: string[];
  conflicts?: string[];
  /** The request filed for the human (red check, conflict, moved head, a rule it cannot meet). */
  humanRequestId?: string;
  /** The merge record's sentence for the person when it was not merged (ADR 0111). */
  sentence?: string;
  /**
   * L4-github-122: the pull request was merged on GitHub already when the merge step read it
   * (`status` merged, the record's outcome `merged_on_host`): "#59 was merged on GitHub
   * already.", never Forerunner's own "Merged #59.".
   */
  alreadyMerged?: boolean;
}

export interface MergePort {
  /** After an accepting review: merge the task's PR through the hooks, or say why not; null without a PR. */
  mergeReviewed(req: MergeRequest): Promise<MergeOutcome | null>;
}
