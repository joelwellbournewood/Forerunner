import { ForerunnerError } from "@forerunner/platform";

/**
 * `details.source` of a `budget_exceeded` refusal raised by `SessionBudget` itself (its run cap
 * or its session cap), as opposed to an outer cap (project, month: `CapsPort`), whose `level`
 * may also read "run" or "session". The conversation agent tells the two apart by it.
 */
export const LOCAL_BUDGET_SOURCE = "session_budget";

/**
 * In-process accounting for one session: spend per run, steps, wall clock. The ledger is the
 * durable truth; this object makes the per-call decision fast and works offline.
 */
export interface SessionLimits {
  sessionId: string;
  budgetUsdMicro: number;
  stepCap: number;
  /** Absolute epoch ms when the session must stop. */
  deadlineMs: number;
  /** Share of the session budget kept for the critic's reviews (0.15-0.25); work, a fix after a send-back included, stops below it (l4-money-pause, L4-money-109). */
  reserveShare: number;
}

export interface SpendSnapshot {
  sessionSpentUsdMicro: number;
  runSpentUsdMicro: Record<string, number>;
  steps: number;
  noNewWork: boolean;
  warnedAt80: boolean;
}

/**
 * R0-16 (U-116, spec I.5): an outer limit whose 80% line a model call's check or a task
 * boundary's read found passed: this month's cap, the project's budget, or the subscription's
 * share (`level`). The session finishes its current task and starts no new one. `capUsdMicro` and
 * `spentUsdMicro` are USD micro-units for the month and the project; for the plan they are shares
 * (0..1), as the caps checker reports that level.
 */
export interface OuterLine {
  level: "month" | "project" | "plan";
  capUsdMicro: number;
  spentUsdMicro: number;
}

/** The share of a run's cap kept to wrap up (ADR 0112): about a fifth. */
export const WRAP_UP_SHARE = 0.2;
/** ...or the worst case of this many calls, when that is more (ADR 0112). */
export const WRAP_UP_CALLS = 2;

/**
 * A run's wrap-up line (ADR 0112, the owner's decision of 2026-11-02), fixed at its first call.
 * The reserve is the larger of a fifth of the run's cap and the worst case of two calls (the
 * first call's estimate, from the shared estimate function, twice); the line is the cap less
 * the reserve. The call that would take the run past the line brings the wrap-up message, once.
 * `saveOnly`: the line is at or below the first call's worst case (a tiny budget: the reserve
 * is at least the cap, or leaves no room for one call), so no wrap-up is sent and the run
 * pauses at its budget with the code-side save only. `firstCallUsdMicro`: that first call's
 * worst case; above the cap, the run is refused before its first call (a save-only line too).
 */
export interface RunWrapUpLine {
  capUsdMicro: number;
  reserveUsdMicro: number;
  lineUsdMicro: number;
  firstCallUsdMicro: number;
  saveOnly: boolean;
}

/**
 * ADR 0132: the least a run needs so it can work and still be told to wrap up in time: one step
 * and the reserve kept to finish (`WRAP_UP_CALLS`). Below it a run has no warning (`saveOnly`):
 * the Start check's figure for a budget too small, and the least a Continue adds.
 */
export function tidyRoomUsdMicro(stepUsdMicro: number): number {
  // More than the steps themselves: at exactly their price the line is still `saveOnly`.
  return stepUsdMicro > 0 ? (1 + WRAP_UP_CALLS) * stepUsdMicro + 1 : 0;
}

/**
 * What a run keeps of a task's own budget for the review after it: the whole room, or nothing when
 * that is more than half of what is left (`workRunCapOf` says why).
 */
export function reviewRoomKept(leftUsdMicro: number, reviewRoomUsdMicro: number): number {
  const room = Math.max(0, Math.round(reviewRoomUsdMicro));
  return room * 2 <= leftUsdMicro ? room : 0;
}

/**
 * ADR 0132: what a task's own budget still has to hold for it to be finished and reviewed: its
 * estimate left, at least a run that can be told to wrap up in time beside the room that run keeps
 * for its review (`workRunCapOf`: the estimate's review part and one critic call's worst case).
 */
export function ownBudgetNeedUsdMicro(of: {
  leftUsdMicro: number;
  stepUsdMicro: number;
  reviewPartUsdMicro: number;
  reviewCallUsdMicro: number;
}): number {
  const least = tidyRoomUsdMicro(of.stepUsdMicro) + of.reviewPartUsdMicro;
  return Math.max(of.leftUsdMicro, least) + of.reviewCallUsdMicro;
}

/** The wrap-up line of a run with this cap whose first call's worst case is `firstCallUsdMicro`. */
export function wrapUpLineOf(capUsdMicro: number, firstCallUsdMicro: number): RunWrapUpLine {
  const first = Math.max(0, firstCallUsdMicro);
  const reserve = Math.max(Math.ceil(capUsdMicro * WRAP_UP_SHARE), WRAP_UP_CALLS * first);
  const line = Math.max(0, capUsdMicro - reserve);
  return {
    capUsdMicro,
    reserveUsdMicro: reserve,
    lineUsdMicro: line,
    firstCallUsdMicro: first,
    saveOnly: line <= first,
  };
}

/**
 * The run's wrap-up line at a step of this worst case (ADR 0112, amended 2026-12-13 for F7): the
 * reserve kept to finish follows the run's context. It is the larger of the reserve fixed at the
 * first call (`wrapUpLineOf`) and the worst case of `WRAP_UP_CALLS` steps at today's size, so a
 * research run whose context grew to 77,000 tokens still has the money for its wrap-up and its
 * write (task Q of the real project: a reserve of two first calls, $0.08, met a wrap-up step
 * of USD 0.20). `stepUsdMicro`: the next call at its usual output cap, priced as the cache stands
 * for the steps after it. The cap, the first call and save-only stay as fixed; the line never
 * goes below 0. The start line names the fixed reserve as the least ("keeping at least ...").
 */
export function lineAtStep(line: RunWrapUpLine, stepUsdMicro: number): RunWrapUpLine {
  const reserve = Math.max(line.reserveUsdMicro, WRAP_UP_CALLS * Math.max(0, stepUsdMicro));
  return {
    ...line,
    reserveUsdMicro: reserve,
    lineUsdMicro: Math.max(0, line.capUsdMicro - reserve),
  };
}

/**
 * At most this many web searches in one call (W15-15). The offer is fixed for a whole run, so its
 * definition never changes and never rewrites the cached conversation; every call that offers it
 * counts the whole `max_uses` in its worst case, and the tool is dropped once fewer searches are
 * left than this. A small number keeps that worst case small, so the offer stands for most of a
 * run instead of only its first call; the model searches again in a later call when it needs to.
 */
export const WEB_SEARCH_MAX_USES_PER_CALL = 2;

/**
 * The call that would drop a run's search offer (F7, review of 2026-12-13), at the size it will
 * have: `usdMicro`, its worst case with nothing cached (dropping the tool rewrites the cached
 * conversation), and `stepUsdMicro`, a step at that size that reads what the call before it
 * cached, which sets the line at that call (`lineAtStep`).
 */
export interface SearchDrop {
  usdMicro: number;
  stepUsdMicro: number;
}

/**
 * The run's web search offer, decided once at its start (W15-15, W15-17): the smaller of the
 * searches left, `WEB_SEARCH_MAX_USES_PER_CALL`, and what the money below the run's wrap-up line
 * pays after the first call's own worst case (and the room the hooks report, when given). 0: no
 * search on this run. One helper for the loop's first call and the executor's brief, so the brief
 * never promises a search the run is not offered.
 * `dropAt` (F7): the call that would drop an offer of that many searches (`SearchDrop`); with the
 * first call and its searches it stays below the line at that call (`searchOfferCovered`), so the
 * offer is never one the run must drop on its wrap-up. Absent: a drop the size of the first call.
 */
export function searchOfferAtStart(o: {
  capUsdMicro: number;
  firstCallUsdMicro: number;
  perSearchUsdMicro: number;
  searchesLeft: number;
  roomUsdMicro?: number;
  dropAt?: (searches: number) => SearchDrop;
}): number {
  const most = Math.max(0, Math.min(o.searchesLeft, WEB_SEARCH_MAX_USES_PER_CALL));
  if (most === 0) return 0;
  const line = wrapUpLineOf(o.capUsdMicro, o.firstCallUsdMicro);
  if (line.saveOnly) return 0;
  for (let k = most; k > 0; k--) {
    const drop = o.dropAt?.(k) ?? { usdMicro: o.firstCallUsdMicro, stepUsdMicro: 0 };
    const covered = searchOfferCovered({
      lineUsdMicro: line.lineUsdMicro,
      spentUsdMicro: 0,
      callUsdMicro: o.firstCallUsdMicro,
      searchesUsdMicro: k * Math.max(0, o.perSearchUsdMicro),
      roomUsdMicro: o.roomUsdMicro ?? Number.POSITIVE_INFINITY,
      drop: {
        usdMicro: drop.usdMicro,
        lineUsdMicro: lineAtStep(line, drop.stepUsdMicro).lineUsdMicro,
      },
    });
    if (covered) return k;
  }
  return 0;
}

/**
 * Whether a run's fixed search offer still stands on a call (W15-15): its spend, the call's
 * tokens' worst case and the whole `max_uses` worst case stay at or below the run's wrap-up line,
 * and within the room the hooks report. A search is never paid from the reserve kept to finish.
 * `drop` (F7, task Q): the call after it, which would drop the offer and so rewrite the cached
 * conversation, priced with nothing cached at the size it will have (`SearchDrop`), and the line
 * at that call; it must fit below that line too, so the drop comes while there is money for it
 * and does not fall on the wrap-up (task Q: the drop was the wrap-up, and cost twice the reserve).
 */
export function searchOfferCovered(o: {
  lineUsdMicro: number;
  spentUsdMicro: number;
  callUsdMicro: number;
  searchesUsdMicro: number;
  roomUsdMicro: number;
  drop?: { usdMicro: number; lineUsdMicro: number };
}): boolean {
  const after = o.spentUsdMicro + o.callUsdMicro + o.searchesUsdMicro;
  return (
    after <= o.lineUsdMicro &&
    o.callUsdMicro + o.searchesUsdMicro <= o.roomUsdMicro &&
    (!o.drop || after + o.drop.usdMicro <= o.drop.lineUsdMicro)
  );
}

/**
 * The run's line a refusal of its first call carries (`details.line`, review of budget-stop):
 * a budget below that call's worst case is refused before the call, and the drivers still say
 * the line ("save only") from it. Undefined when the details hold none.
 */
export function wrapUpLineIn(
  details: Record<string, unknown> | undefined,
): RunWrapUpLine | undefined {
  const l = details?.line;
  if (!l || typeof l !== "object" || Array.isArray(l)) return undefined;
  const o = l as Record<string, unknown>;
  const n = (k: string) =>
    typeof o[k] === "number" && Number.isFinite(o[k]) ? (o[k] as number) : null;
  const cap = n("capUsdMicro");
  const reserve = n("reserveUsdMicro");
  const line = n("lineUsdMicro");
  const first = n("firstCallUsdMicro");
  if (cap === null || reserve === null || line === null || first === null) return undefined;
  return {
    capUsdMicro: cap,
    reserveUsdMicro: reserve,
    lineUsdMicro: line,
    firstCallUsdMicro: first,
    saveOnly: o.saveOnly === true,
  };
}

/**
 * What `precheck` decided for one call. `line`: the run's wrap-up line, on its first call only.
 * `applied` (F7): with `wrap_up`, the line that applied, its reserve grown to two steps at
 * today's size when they cost more than the reserve fixed at the start (`lineAtStep`).
 */
export interface PrecheckDecision {
  decision: "allow" | "finish_current" | "wrap_up";
  line?: RunWrapUpLine;
  applied?: RunWrapUpLine;
}

export class SessionBudget {
  private spentBySession = 0;
  private spentByRun = new Map<string, number>();
  private stepCount = 0;
  private _noNewWork = false;
  private _warned80 = false;
  /** R0-16 (U-116): the outer limit whose 80% line was passed, if any (`noteOuterLine`). */
  private _outerLine: OuterLine | null = null;
  /**
   * Each work run's wrap-up line, whether its wrap-up was given (ADR 0112), and the step its last
   * call was checked at (F7: the reserve follows it, `lineAtStep`).
   */
  private readonly runLines = new Map<
    string,
    RunWrapUpLine & { wrapped: boolean; stepUsdMicro: number }
  >();
  /** Runs whose next call carries the wrap-up whatever they spent (`wrapUpNow`). */
  private readonly wrapNow = new Set<string>();
  /** Why each run's wrap-up came (l4-chat-depth, L4-chat-206): its line, or Answer now. */
  private readonly wrapReasons = new Map<string, "line" | "now">();
  /** helpers-core (HL-4): each helper's parent run, whose spend includes the helper's. */
  private readonly helperParents = new Map<string, string>();

  /**
   * ADR 0136: what each run's call under way may cost at most. Of two runs side by side the next
   * call starts only when both fit the session's cap; before, each was checked alone and the two
   * together could pass it.
   */
  private readonly reserved = new Map<string, number>();
  /** How many tasks are at work now, and whether ever more than one was. */
  private lanes = 1;
  private everShared = false;

  constructor(readonly limits: SessionLimits) {
    // Negated comparisons so NaN fails each check instead of slipping through every one.
    if (!(limits.budgetUsdMicro >= 0))
      throw new ForerunnerError("validation", "session budget must be >= 0");
    if (!(limits.stepCap > 0)) throw new ForerunnerError("validation", "step cap must be > 0");
    if (!(limits.reserveShare >= 0 && limits.reserveShare <= 0.5)) {
      throw new ForerunnerError("validation", "reserve share must be between 0 and 0.5");
    }
    if (Number.isNaN(limits.deadlineMs))
      throw new ForerunnerError("validation", "session deadline must be a time");
  }

  get noNewWork(): boolean {
    return this._noNewWork;
  }

  /**
   * R0-16 (U-116): the outer limit whose 80% line was passed, or null. Apart from `noNewWork`
   * (the session's own line and reserve, which nothing lifts within the session): the month's
   * and the project's lines are read again at each task boundary (`refreshOuterLine`), so a cap
   * the person raised meanwhile lets the next task start.
   */
  get outerLine(): OuterLine | null {
    return this._outerLine;
  }

  /** A model call's caps check found an outer limit past its 80% line; the first is kept. */
  noteOuterLine(line: OuterLine): void {
    if (!this._outerLine) this._outerLine = line;
  }

  /**
   * A task boundary read the month and the project again: that read replaces what a call found
   * of them (null: both are under their lines now). The subscription's share is reported only
   * with a run's calls, so a line passed there stays for the session.
   */
  refreshOuterLine(fresh: OuterLine | null): void {
    if (this._outerLine?.level === "plan") return;
    this._outerLine = fresh;
  }

  snapshot(): SpendSnapshot {
    return {
      sessionSpentUsdMicro: this.spentBySession,
      runSpentUsdMicro: Object.fromEntries(this.spentByRun),
      steps: this.stepCount,
      noNewWork: this._noNewWork,
      warnedAt80: this._warned80,
    };
  }

  spentByRunId(runId: string): number {
    return this.spentByRun.get(runId) ?? 0;
  }

  /** Count one step (a model call or a tool call). Throws at the cap. */
  step(): number {
    if (this.stepCount >= this.limits.stepCap) {
      throw new ForerunnerError(
        "step_cap_exceeded",
        `session step cap ${this.limits.stepCap} reached`,
        {
          details: {
            sessionId: this.limits.sessionId,
            steps: this.stepCount,
            cap: this.limits.stepCap,
          },
        },
      );
    }
    this.stepCount++;
    return this.stepCount;
  }

  checkWallClock(nowMs: number): void {
    if (nowMs >= this.limits.deadlineMs) {
      throw new ForerunnerError("timeout", "session wall-clock cap reached", {
        details: {
          sessionId: this.limits.sessionId,
          deadline: new Date(this.limits.deadlineMs).toISOString(),
        },
      });
    }
  }

  /**
   * Decide whether a call with the given estimate may start. Order: run cap, then session cap.
   * At 80% of the session cap: finish current task, no new work. At 100%: stop. For a work run,
   * the call that would take it past its wrap-up line (`RunWrapUpLine`, set at its first call)
   * answers `wrap_up`, once; a save-only line never does. The run's first call carries its line,
   * and so does a refusal of that call (`details.line`): a budget below one call's worst case is
   * refused before the call, and its line ("save only") is still said.
   * `lineEstimateUsdMicro`: the call's worst case without its web searches ('web-search', the
   * loop's token estimate; default the whole estimate). It fixes the run's line and decides the
   * wrap-up, so offering search moves neither; the caps get the whole estimate. The loop pays a
   * call's searches only from the money below the line (`lineFor`), so before the wrap-up the
   * whole estimate stays below the line too.
   * `stepEstimateUsdMicro` (F7, ADR 0112's amendment of 2026-12-13): the next step at today's
   * size (the loop's call at its usual output cap, as the cache stands; default the line
   * estimate). The reserve is the larger of the one fixed at the first call and two such steps
   * (`lineAtStep`), so the wrap-up comes while the run can still pay for its wrap-up and its
   * write as its context grows; the line that applied comes back with `wrap_up` (`applied`).
   */
  precheck(
    runId: string,
    runCapUsdMicro: number,
    estimateUsdMicro: number,
    phase: "work" | "review",
    lineEstimateUsdMicro: number = estimateUsdMicro,
    stepEstimateUsdMicro: number = lineEstimateUsdMicro,
  ): PrecheckDecision {
    checkAmount(estimateUsdMicro, "budget estimate");
    checkAmount(lineEstimateUsdMicro, "budget estimate");
    checkAmount(stepEstimateUsdMicro, "budget estimate");
    const runSpent = this.spentByRunId(runId);
    let first: RunWrapUpLine | undefined;
    let line = phase === "work" ? this.runLines.get(runId) : undefined;
    // The line is fixed at the run's first call, from that call's estimate, before the caps are
    // checked (review of budget-stop: a first call refused at the run's cap said no line). A run
    // first seen with spend already booked (never in the drivers, which check before every
    // call) has none.
    if (phase === "work" && !line && runSpent === 0) {
      first = wrapUpLineOf(runCapUsdMicro, lineEstimateUsdMicro);
      line = { ...first, wrapped: false, stepUsdMicro: 0 };
      this.runLines.set(runId, line);
    }
    let local: { decision: "allow" | "finish_current" };
    try {
      const cap = this.capNow(runId, runCapUsdMicro, phase);
      local = this.precheckCaps(runId, cap, estimateUsdMicro, phase);
    } catch (e) {
      if (first && e instanceof ForerunnerError) e.details.line = first;
      throw e;
    }
    if (phase !== "work") return local;
    // F7: the line at this step, its reserve at least two steps of today's size.
    if (line) line.stepUsdMicro = stepEstimateUsdMicro;
    const cap = line ? this.capNow(runId, line.capUsdMicro, phase) : 0;
    const now = line ? lineAtStep({ ...line, capUsdMicro: cap }, stepEstimateUsdMicro) : undefined;
    const pastLine = !!now && runSpent + lineEstimateUsdMicro > now.lineUsdMicro;
    const wrap = !!line && !line.saveOnly && !line.wrapped && (pastLine || this.wrapNow.has(runId));
    if (wrap && line) {
      line.wrapped = true;
      // l4-chat-depth (L4-chat-206): why the wrap-up came, its line or Answer now.
      this.wrapReasons.set(runId, pastLine ? "line" : "now");
    }
    return {
      decision: wrap ? "wrap_up" : local.decision,
      ...(first ? { line: first } : {}),
      ...(wrap && now ? { applied: withoutRunState(now) } : {}),
    };
  }

  /**
   * Answer now (d1109-chat-depth): the run's next call carries its wrap-up, once, whatever it
   * spent; false when the run has had its wrap-up or has no line (a save-only run never hears
   * one). Append-only: the line, the reserve and the trigger by spend stay as they were.
   */
  wrapUpNow(runId: string): boolean {
    const line = this.runLines.get(runId);
    if (line && (line.wrapped || line.saveOnly)) return false;
    this.wrapNow.add(runId);
    return true;
  }

  /**
   * Why the run's wrap-up came (l4-chat-depth, L4-chat-206; append-only): `line` when its spend
   * reached the wrap-up line, `now` when Answer now asked for it below the line; undefined before
   * a wrap-up. Chat offers the next rung only under a pass its line wrapped up: the person who
   * pressed Answer now asked for the answer, not for a stronger model.
   */
  wrapReasonOf(runId: string): "line" | "now" | undefined {
    return this.wrapReasons.get(runId);
  }

  /** The run's wrap-up line, once its first call set it (ADR 0112): the start line. */
  wrapUpLineOf(runId: string): RunWrapUpLine | undefined {
    const line = this.runLines.get(runId);
    return line ? withoutRunState(line) : undefined;
  }

  /**
   * F7: the run's wrap-up line as it stands now, its reserve grown to two steps at the size its
   * last call was checked at (`lineAtStep`); the start line before its first step. A helper's
   * share stops here, so it never eats the reserve the run now keeps to finish (HL-4).
   */
  wrapUpLineNow(runId: string): RunWrapUpLine | undefined {
    const line = this.runLines.get(runId);
    if (!line) return undefined;
    const cap = this.capNow(runId, line.capUsdMicro, "work");
    return withoutRunState(lineAtStep({ ...line, capUsdMicro: cap }, line.stepUsdMicro));
  }

  /**
   * ADR 0132: what one step of the run may cost as it stood at its last call; its first call's
   * worst case when that call was refused; 0 for a run never seen here.
   */
  stepWorstUsdMicro(runId: string): number {
    const line = this.runLines.get(runId);
    return line ? Math.max(line.stepUsdMicro, line.firstCallUsdMicro) : 0;
  }

  /**
   * The work run's wrap-up line, or, before its first call, the line that call fixes with this
   * worst case (`wrapUpLineOf`); a read only, `precheck` fixes it. Undefined for a review run
   * and a run first seen with spend booked, which have none. The loop pays a call's web searches
   * only from the money below it ('web-search'), so they never eat the reserve kept to finish.
   */
  lineFor(
    runId: string,
    runCapUsdMicro: number,
    firstCallUsdMicro: number,
    phase: "work" | "review",
  ): RunWrapUpLine | undefined {
    if (phase !== "work") return undefined;
    const line = this.wrapUpLineOf(runId);
    if (line) return line;
    return this.spentByRunId(runId) === 0
      ? wrapUpLineOf(runCapUsdMicro, firstCallUsdMicro)
      : undefined;
  }

  /**
   * What is left of the session's work budget: its cap less the review reserve
   * (`reserveShare`), less what was spent. A task's run is capped at it (ADR 0112), so the
   * share kept for reviews stays for reviews. Never negative.
   */
  workRemainingUsdMicro(): number {
    const work = Math.floor(this.limits.budgetUsdMicro * (1 - this.limits.reserveShare));
    return Math.max(0, work - this.spentBySession);
  }

  /** The run is over, and with it any call under way. */
  releaseReserved(runId: string): void {
    this.reserved.delete(runId);
  }
  /** How many tasks are at work now: with more than one, their calls under way count together. */
  shareCap(atWork: number): void {
    this.lanes = Math.max(1, atWork);
    if (atWork > 1) this.everShared = true;
    if (atWork === 0) this.reserved.clear();
  }
  /**
   * A work run's cap as it stands: what was left for work when it began, less what the tasks beside
   * it spent since, so that together they leave the share kept for reviews.
   */
  private capNow(runId: string, runCapUsdMicro: number, phase: "work" | "review"): number {
    if (phase !== "work" || !this.everShared) return runCapUsdMicro;
    return Math.min(runCapUsdMicro, this.spentByRunId(runId) + this.workRemainingUsdMicro());
  }
  /** Its helpers' and its asker's calls are never under way with its own. */
  private reservedByOthers(runId: string): number {
    let sum = 0;
    for (const [id, amount] of this.reserved) if (id !== runId) sum += amount;
    return sum;
  }

  /** `precheck` without the run's wrap-up line: the run cap, the session cap and its lines. */
  private precheckCaps(
    runId: string,
    runCapUsdMicro: number,
    estimateUsdMicro: number,
    phase: "work" | "review",
  ): { decision: "allow" | "finish_current" } {
    checkAmount(estimateUsdMicro, "budget estimate");
    const runSpent = this.spentByRunId(runId);
    // At or over the cap nothing more runs, whatever the estimate says.
    if (runSpent >= runCapUsdMicro || runSpent + estimateUsdMicro > runCapUsdMicro) {
      throw new ForerunnerError("budget_exceeded", "run budget would be exceeded", {
        details: {
          level: "run",
          source: LOCAL_BUDGET_SOURCE,
          runId,
          spentUsdMicro: runSpent,
          estimateUsdMicro,
          capUsdMicro: runCapUsdMicro,
        },
      });
    }
    const cap = this.limits.budgetUsdMicro;
    const alone = this.spentBySession + estimateUsdMicro;
    const projected = alone + this.reservedByOthers(runId);
    if (this.spentBySession >= cap || projected > cap) {
      // What another run's call may cost is mostly given back in a moment: only what is spent, and
      // this call, close the session to new work for good.
      if (this.spentBySession >= cap || alone > cap) this._noNewWork = true;
      throw new ForerunnerError("budget_exceeded", "session budget would be exceeded", {
        details: {
          level: "session",
          source: LOCAL_BUDGET_SOURCE,
          sessionId: this.limits.sessionId,
          spentUsdMicro: this.spentBySession,
          estimateUsdMicro,
          capUsdMicro: cap,
        },
      });
    }
    if (this.lanes > 1 || this.everShared) this.reserved.set(runId, estimateUsdMicro);
    const workCeiling = cap * (1 - this.limits.reserveShare);
    if (phase === "work" && projected > workCeiling) {
      // Work may not eat into the review reserve; the current call still runs if within cap,
      // but no new tasks start.
      if (alone > workCeiling) this._noNewWork = true;
      return { decision: "finish_current" };
    }
    if (projected >= cap * 0.8) {
      if (alone >= cap * 0.8) {
        this._noNewWork = true;
        this._warned80 = true;
      }
      return { decision: "finish_current" };
    }
    return { decision: "allow" };
  }

  /**
   * helpers-core (HL-4, ADR 0125): a helper's booked spend counts as its parent run's too, so
   * the parent's run cap, its wrap-up line and its quiet room see the parent plus its helpers.
   * The session's spend counts each call once. A helper's own cap and line stay its own.
   */
  linkHelper(helperRunId: string, parentRunId: string): void {
    if (helperRunId === parentRunId)
      throw new ForerunnerError("validation", "a run cannot be its own helper");
    this.helperParents.set(helperRunId, parentRunId);
  }

  /** The parent run a helper's spend also counts for (`linkHelper`), else undefined. */
  helperParentOf(runId: string): string | undefined {
    return this.helperParents.get(runId);
  }

  /** Whether the run has heard its wrap-up (ADR 0112); a helper is refused after it (HL-4). */
  wrappedUp(runId: string): boolean {
    return this.runLines.get(runId)?.wrapped === true;
  }

  record(runId: string, usdMicro: number): void {
    checkAmount(usdMicro, "budget spend");
    this.spentBySession += usdMicro;
    this.reserved.delete(runId);
    this.spentByRun.set(runId, this.spentByRunId(runId) + usdMicro);
    const parent = this.helperParents.get(runId);
    if (parent !== undefined) this.spentByRun.set(parent, this.spentByRunId(parent) + usdMicro);
    if (this.spentBySession >= this.limits.budgetUsdMicro * 0.8) {
      this._noNewWork = true;
      this._warned80 = true;
    }
  }

  remainingUsdMicro(): number {
    return Math.max(0, this.limits.budgetUsdMicro - this.spentBySession);
  }

  /**
   * The largest estimate `precheck` admits for this run without changing the session's state:
   * within the run cap and the session cap and, while the session still takes new work, below
   * the line that would set no-new-work for good (80% of the cap; for the work phase also the
   * review reserve). Once no-new-work is set that line no longer bounds anything, so only the
   * caps do. Never negative. Used to size a call's output cap (`RunRequest.maxTokensCeiling`):
   * a larger cap must not flip the session to no-new-work for a call that costs a fraction of it.
   */
  quietRoomUsdMicro(runId: string, runCapUsdMicro: number, phase: "work" | "review"): number {
    const cap = this.limits.budgetUsdMicro;
    // Side by side each call may take its part of the room, and never what others under way hold.
    const others = this.reservedByOthers(runId);
    const part = (free: number) => Math.min(Math.floor(free / this.lanes), free - others);
    let room = Math.min(
      this.capNow(runId, runCapUsdMicro, phase) - this.spentByRunId(runId),
      part(cap - this.spentBySession),
    );
    if (!this._noNewWork) {
      // precheck flips at projected >= 80% of the cap: the estimate must stay strictly below.
      room = Math.min(room, part(Math.ceil(cap * 0.8 - this.spentBySession) - 1));
      // ...and, for work, at projected > the work ceiling: at most up to it.
      if (phase === "work") {
        room = Math.min(
          room,
          part(Math.floor(cap * (1 - this.limits.reserveShare) - this.spentBySession)),
        );
      }
    }
    return Math.max(0, room);
  }
}

/** A run's line without the state `SessionBudget` keeps beside it. */
function withoutRunState(
  line: RunWrapUpLine & { wrapped?: boolean; stepUsdMicro?: number },
): RunWrapUpLine {
  return {
    capUsdMicro: line.capUsdMicro,
    reserveUsdMicro: line.reserveUsdMicro,
    lineUsdMicro: line.lineUsdMicro,
    firstCallUsdMicro: line.firstCallUsdMicro,
    saveOnly: line.saveOnly,
  };
}

/**
 * An amount is a non-negative integer of USD micro-units. NaN passes every comparison and,
 * once added to the session's spend, makes every later cap check false; one unpriced model
 * id or a provider that reports no usage would otherwise switch the hard cap off for good.
 */
function checkAmount(n: number, what: string): void {
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new ForerunnerError(
      "validation",
      `${what} must be a non-negative integer of USD micro-units, got ${String(n)}`,
      { details: { what, value: String(n) } },
    );
  }
}

/** Conservative pre-call estimate: full input at input price + max_tokens at output price. */
export function estimateCallUsdMicro(
  inputTokens: number,
  maxOutputTokens: number,
  price: { inputPerMtokUsd: number; outputPerMtokUsd: number },
): number {
  const usd =
    (inputTokens / 1_000_000) * price.inputPerMtokUsd +
    (maxOutputTokens / 1_000_000) * price.outputPerMtokUsd;
  return Math.ceil(usd * 1_000_000);
}
