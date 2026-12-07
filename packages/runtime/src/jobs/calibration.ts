/**
 * The monthly critic calibration (spec H.7: "the critic grades the golden eval set monthly so
 * drift is visible"; ADR 0060). Once a month (`Schedule` kind "monthly", on by default, day
 * and time from `human.notify_prefs.calibration`) the job runs `calibrate()` from the critic
 * package over the registry's eval sets (every runnable specialist with tasks, or the ones the
 * settings name) through the composed critic service at the configured tier, under a budget
 * the hooks enforce (a session row and a token carry it: a run cannot spend past it), writes
 * the report as `<data dir>/critic/calibration-<date>.json`, reads the previous report back
 * for the drift (catch rate and pass rate in points), raises a `critic_calibration`
 * notification naming the rates, the gate and the drift, and writes a `critic.calibration`
 * audit row. A report started in the same local month (the human's zone, as the schedule)
 * is the dedupe across restarts; `force` runs again. A run
 * the hooks refuse (budget, provider) is reported as failed with the reason, never hidden.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import {
  type CalibrationReport,
  type CriticService,
  calibrate,
  calibrationFileName,
  type EvalsPort,
  formatCalibrationReport,
  loadEvalsPort,
  type ReviewTier,
} from "@forerunner/critic";
import { type Clock, errorMessage, ForerunnerError, join, log } from "@forerunner/platform";
import type { JsonObject, StateStore } from "@forerunner/state";
import { BUDGET_FILL_CHF_PER_USD, budgetUsdOfChf } from "@forerunner/state/budget-chf";
import { SessionBudget } from "../enforcement/budget.ts";
import type { TokenIssuer } from "../enforcement/token.ts";
import { HELPER_EVAL_TAG } from "../helpers/words.ts";
import type { NotifierLike } from "../notifications/producers.ts";
import { calibrationDriftLine, criticCalibration } from "../notifications/producers.ts";
import type { Registry } from "../registry/types.ts";
import {
  localParts,
  type Schedule,
  type Scheduler,
  type StartRequest,
} from "../session/triggers.ts";

/** The scheduler entry's sentinel agent id, like the model watch's. */
export const CALIBRATION_AGENT_ID = "critic-calibration";
export const CALIBRATION_SCHEDULE_ID = "critic:calibration";
export const CALIBRATION_SETTINGS_KEY = "calibration";
export const CALIBRATION_AUDIT_TOOL = "critic.calibration";
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** The eval runs' and reviews' wall-clock bound: the token and the budget expire after it. */
const CALIBRATION_TIMEOUT_MS = 4 * 3_600_000;

export interface CalibrationSettings {
  enabled: boolean;
  day: number;
  time: string;
  budgetUsdMicro: number;
  tier: Exclude<ReviewTier, 0>;
  /** Specialists whose eval sets run; null means every runnable one with tasks. */
  specialists: string[] | null;
}

/**
 * w8j-carried-rest (W8j-chf-jobdefaults; ADR 0008 point 2, as the session default CHF 5.00): the
 * calibration run's cap when the person set none is CHF 8.00, its USD built at the day's rate
 * (`jobDefaultUsdMicro`). Before, a USD 10 constant, so the CHF Settings named moved with the
 * rate (CHF 12.50 at 1.25, CHF 7.00 at 0.70).
 */
export const DEFAULT_CALIBRATION_RUN_CHF = 8;

/**
 * w8j-carried-rest (W8j-chf-jobdefaults): a monthly job's default run cap, `chf` francs, in USD
 * micro-units at `chfPerUsd`, the day's rate; at the fill rate (0.80) for a caller with no rate
 * (one that only schedules).
 */
export function jobDefaultUsdMicro(chf: number, chfPerUsd: number | undefined): number {
  const rate =
    typeof chfPerUsd === "number" && Number.isFinite(chfPerUsd) && chfPerUsd > 0
      ? chfPerUsd
      : BUDGET_FILL_CHF_PER_USD;
  return budgetUsdOfChf(Math.round(chf * 1_000_000), rate);
}

/** The defaults with no rate: the run cap is CHF 8.00 at the fill rate (USD 10.00). */
export const DEFAULT_CALIBRATION_SETTINGS: Readonly<CalibrationSettings> = Object.freeze({
  enabled: true,
  day: 1,
  time: "06:00",
  budgetUsdMicro: jobDefaultUsdMicro(DEFAULT_CALIBRATION_RUN_CHF, undefined),
  tier: 1 as const,
  specialists: null,
});

/**
 * w8j-chf-budgets (ADR 0008's amendment of 2026-12-03): a monthly job's run cap as the CHF the
 * person set, or null when the value holds no positive amount. The CHF typed in Settings
 * (`budget_chf`) as set. A value without it holds the USD only (`budget_usd`: what an earlier
 * version's Settings stored, the CHF typed at 0.80): its CHF at 0.80, the rate migration 0012
 * reads a budget without a CHF figure at, so an old store shows the CHF it showed (the old-store
 * check of 2026-12-04: CHF 6.00 set at 0.80 read CHF 9.38 at 1.25). `settings.set` stores
 * `budget_chf` beside a `budget_usd` given alone, so only an old store reads this way.
 */
export function jobRunChf(s: Record<string, unknown>): number | null {
  const chf = s.budget_chf;
  if (typeof chf === "number" && Number.isFinite(chf) && chf > 0) return chf;
  const usd = s.budget_usd;
  return typeof usd === "number" && Number.isFinite(usd) && usd > 0
    ? Math.round(usd * BUDGET_FILL_CHF_PER_USD * 100) / 100
    : null;
}

/**
 * w8j-chf-budgets: a monthly job's run cap in usd_micro, the CHF set (`jobRunChf`) at
 * `chfPerUsd`, the day's rate. Without a rate (a caller that only schedules) the stored
 * `budget_usd`; null when the value holds no positive amount.
 */
export function jobBudgetUsdMicro(
  s: Record<string, unknown>,
  chfPerUsd: number | undefined,
): number | null {
  const chf = jobRunChf(s);
  if (chf !== null && typeof chfPerUsd === "number" && chfPerUsd > 0)
    return budgetUsdOfChf(Math.round(chf * 1_000_000), chfPerUsd);
  const usd = s.budget_usd;
  return typeof usd === "number" && Number.isFinite(usd) && usd > 0
    ? Math.round(usd * 1_000_000)
    : null;
}

/**
 * `human.notify_prefs.calibration`; every field has a default and a malformed one falls back. The
 * run cap is the CHF set at `chfPerUsd`, else CHF 8.00 at that rate (W8j-chf-jobdefaults).
 */
export function calibrationSettingsOf(
  prefs: JsonObject | null | undefined,
  chfPerUsd?: number,
): CalibrationSettings {
  const d = {
    ...DEFAULT_CALIBRATION_SETTINGS,
    budgetUsdMicro: jobDefaultUsdMicro(DEFAULT_CALIBRATION_RUN_CHF, chfPerUsd),
  };
  const raw = prefs?.[CALIBRATION_SETTINGS_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return d;
  const s = raw as Record<string, unknown>;
  const tier = s.tier === 1 || s.tier === 2 || s.tier === 3 ? s.tier : d.tier;
  return {
    enabled: typeof s.enabled === "boolean" ? s.enabled : d.enabled,
    day:
      typeof s.day === "number" && Number.isFinite(s.day)
        ? Math.min(31, Math.max(1, Math.trunc(s.day)))
        : d.day,
    time: typeof s.time === "string" && HHMM.test(s.time) ? s.time : d.time,
    budgetUsdMicro: jobBudgetUsdMicro(s, chfPerUsd) ?? d.budgetUsdMicro,
    tier,
    specialists:
      Array.isArray(s.specialists) && s.specialists.every((x) => typeof x === "string")
        ? [...(s.specialists as string[])]
        : d.specialists,
  };
}

/**
 * w8j-carried-rest (W8j-chf-jobdefaults): the calibration run's cap as the CHF the person set,
 * else CHF 8.00, in CHF micro-units: the figure the run's screens name, read as set (never the
 * USD at the rate turned back, which can be a micro off).
 */
export function calibrationRunChfMicro(prefs: JsonObject | null | undefined): number {
  const raw = prefs?.[CALIBRATION_SETTINGS_KEY];
  const set =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? jobRunChf(raw as Record<string, unknown>)
      : null;
  return Math.round((set ?? DEFAULT_CALIBRATION_RUN_CHF) * 1_000_000);
}

export function scheduleCalibration(
  scheduler: Scheduler,
  opts: { timezone: string; day?: number; time?: string; enabled?: boolean },
): Schedule {
  const schedule: Schedule = {
    id: CALIBRATION_SCHEDULE_ID,
    agentId: CALIBRATION_AGENT_ID,
    kind: "monthly",
    dayOfMonth: opts.day ?? DEFAULT_CALIBRATION_SETTINGS.day,
    time: opts.time ?? DEFAULT_CALIBRATION_SETTINGS.time,
    timezone: opts.timezone,
    enabled: opts.enabled ?? DEFAULT_CALIBRATION_SETTINGS.enabled,
  };
  scheduler.add(schedule);
  return schedule;
}

export function isCalibrationRequest(req: StartRequest): boolean {
  return req.agentId === CALIBRATION_AGENT_ID;
}

/** The eval functions the job needs: `calibrate`'s port plus the set loader. */
export interface CalibrationEvalsPort extends EvalsPort {
  loadEvalSet: NonNullable<EvalsPort["loadEvalSet"]>;
}

export interface CalibrationReportSummary {
  date: string;
  startedAt: string;
  file: string;
  tier: ReviewTier;
  model: string;
  catchRate: number;
  passRate: number;
  gateOk: boolean;
  costUsdMicro: number;
}

export interface CalibrationDrift {
  /** The previous report's date; null when this run is the baseline. */
  since: string | null;
  /** Percentage points against the previous report (positive: better). */
  catchRatePoints: number | null;
  passRatePoints: number | null;
}

/**
 * w8-own-devices (W8b-left-31): the summary of a monthly check the person stopped (the run bar's
 * Stop); its row ends `stopped` with `stop_reason` "you", so the Sessions list says "Stopped by
 * you", never "failed".
 */
export const CALIBRATION_STOPPED_SUMMARY = "Stopped by you during the critic's monthly check.";

export interface CalibrationRunResult {
  /** `stopped`: the person stopped the check (W8b-left-31); nothing was written, the next one runs. */
  status: "ran" | "skipped" | "failed" | "stopped";
  reason?: string;
  monthKey: string;
  report: CalibrationReport | null;
  previous: CalibrationReportSummary | null;
  drift: CalibrationDrift | null;
  sessionId: string | null;
  notificationId: string | null;
}

export interface CalibrationJobDeps {
  store: StateStore;
  clock: Clock;
  tokens: TokenIssuer;
  /** The composed critic service (the same prompt, tiers, rules and ladder a task review gets). */
  critic: CriticService;
  registry: Registry;
  /** `<data dir>/critic`. */
  outDir: string;
  notifier?: NotifierLike;
  humanId: string;
  /**
   * The person's principal agent. Never the agent the calibration runs as (design §4.11, ADR
   * 0102): a running calibration row of the principal held its one-session rule, so every Start
   * on the 1st of the month answered "already has an active session".
   */
  agentId: string;
  /** The critic agent: the session row and token the reviews run under, the audit row's author. */
  criticAgentId: string;
  /**
   * Whether a model can run the reviews now (the daemon: a provider is configured). False skips
   * the month's run before anything is written (`skipped`, reason `no_model`): before, an
   * install with no key ran it and failed. Default: available.
   */
  modelAvailable?: () => boolean;
  /** Default: the dynamic import of @forerunner/evals (tests inject the port). */
  evals?: CalibrationEvalsPort;
  /** Budget, tier and specialists at run time; default: the built-in defaults. */
  settings?: () => Promise<CalibrationSettings>;
  /**
   * The human's time zone, read at every run: the once-a-month check is the local month of
   * the run against the local month the previous report started in, the same key the
   * scheduler's monthly kind fires on. Default UTC.
   */
  timezone?: () => Promise<string> | string;
  /**
   * Called when the run's session row is made and when it is ended (d1109-run-visible: the run
   * indicator's `run.changed` frame shows the monthly check while it runs and takes it away when
   * it ends; the job emits on no bus of its own). Default: nothing.
   */
  onRowChanged?: (sessionId: string) => void;
  /**
   * w8g-own-devices (W8f-left-11): this runtime's device row, read when the run's session row is
   * made, which the row names as every session row compose starts does. Before, the row had no
   * device, the crash recovery reads such a row as a desktop's from before, and another desktop
   * of the same person on one store ended this computer's live check as interrupted at its start.
   * Absent or null: a runtime with no device row of its own (the row names none, as before).
   */
  deviceId?: () => string | null;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const points = (x: number) => Math.round(x * 100);

export class CalibrationJob {
  private readonly logger = log("calibration-job");

  constructor(private readonly deps: CalibrationJobDeps) {}

  /**
   * The reports on disk, newest first by when the run started (`startedAt`; a same-day
   * second run's file name sorts BEFORE the first's, so the name is only the tie-break).
   */
  reports(): CalibrationReportSummary[] {
    if (!existsSync(this.deps.outDir)) return [];
    const out: CalibrationReportSummary[] = [];
    for (const f of readdirSync(this.deps.outDir).filter(
      (f) => f.startsWith("calibration-") && f.endsWith(".json"),
    )) {
      const file = join(this.deps.outDir, f);
      try {
        const r = JSON.parse(readFileSync(file, "utf8")) as CalibrationReport;
        out.push({
          date: r.date,
          startedAt: r.startedAt,
          file,
          tier: r.tier,
          model: r.model,
          catchRate: r.catchRate,
          passRate: r.passRate,
          gateOk: r.gate.ok,
          costUsdMicro: r.cost.usdMicro,
        });
      } catch (e) {
        this.logger.warn("unreadable calibration report", { file: f, error: errorMessage(e) });
      }
    }
    return out.sort((a, b) =>
      a.startedAt === b.startedAt
        ? b.file.localeCompare(a.file)
        : b.startedAt.localeCompare(a.startedAt),
    );
  }

  private latest(): CalibrationReportSummary | null {
    return this.reports()[0] ?? null;
  }

  async run(opts: { force?: boolean; signal?: AbortSignal } = {}): Promise<CalibrationRunResult> {
    const { store, clock, tokens } = this.deps;
    const now = clock.nowIso();
    const timezone = (await this.deps.timezone?.()) ?? "UTC";
    const monthKey = localParts(clock.now(), timezone).monthKey;
    const previous = this.latest();
    if (
      !opts.force &&
      previous &&
      localParts(Date.parse(previous.startedAt), timezone).monthKey === monthKey
    ) {
      this.logger.info("calibration skipped: already ran this month", { previous: previous.file });
      return {
        status: "skipped",
        reason: "already_ran",
        monthKey,
        report: null,
        previous,
        drift: null,
        sessionId: null,
        notificationId: null,
      };
    }
    if (this.deps.modelAvailable && !this.deps.modelAvailable()) {
      this.logger.info("calibration skipped: no model is configured");
      return {
        status: "skipped",
        reason: "no_model",
        monthKey,
        report: null,
        previous,
        drift: null,
        sessionId: null,
        notificationId: null,
      };
    }
    const settings = (await this.deps.settings?.()) ?? { ...DEFAULT_CALIBRATION_SETTINGS };
    const evals = this.deps.evals ?? (await loadCalibrationEvals());
    const specialists = this.deps.registry
      .runnableSpecialists()
      .filter((d) => (settings.specialists ? settings.specialists.includes(d.name) : true))
      .filter((d) => settings.specialists !== null || d.evalTaskCount > 0);
    // helpers-visible (HL-15): a 'helper' case grades a decision to delegate (its tool_call
    // checks), not a result the critic could review; calibration leaves those cases out.
    const evalSet = specialists
      .flatMap((d) => evals.loadEvalSet(d.evalSetDir))
      .filter((t) => !t.tags.includes(HELPER_EVAL_TAG));
    if (evalSet.length === 0)
      throw new ForerunnerError("not_found", "no eval tasks to calibrate on", {
        details: { specialists: specialists.map((d) => d.name) },
      });

    // The run's session row and token: the budget the hooks enforce before every review. The
    // row is created with its plan, so it carries the reason and the author (spec B.5).
    // l4-cred-screens (L4-creds-29): the plural as the number says (before: "eval task(s)").
    const planSummary = `critic calibration over ${evalSet.length} eval ${evalSet.length === 1 ? "task" : "tasks"}`;
    const runAs = this.deps.criticAgentId;
    const deviceId = this.deps.deviceId?.() ?? null;
    const session = await store.session.insert({
      agent_id: runAs,
      project_id: null,
      trigger: "schedule",
      plan: { items: [], estimateUsdMicro: 0, summary: planSummary },
      reason: planSummary,
      budget_cap_usd_micro: settings.budgetUsdMicro,
      step_cap: 100_000,
      spent_usd_micro: 0,
      steps: 0,
      started_at: now,
      status: "running",
      summary: "",
      handoff: {},
      runner: "pc",
      // W8f-left-11: the device that runs it, so another desktop's recovery leaves it alone.
      ...(deviceId ? { device_id: deviceId } : {}),
      author_agent: runAs,
    });
    this.rowChanged(session.id);
    const sessionToken = tokens.issue({
      runId: `calibration-${session.id}`,
      sessionId: session.id,
      agentId: runAs,
      ownerHumanId: this.deps.humanId,
      allowedTools: [],
      allowedPaths: [],
      allowedDomains: [],
      grantedSecrets: [],
      budgetUsdMicro: settings.budgetUsdMicro,
      depth: 0,
      maxDepth: 1,
      autonomy: 4,
      planApproved: true,
      expiresAt: new Date(clock.now() + CALIBRATION_TIMEOUT_MS).toISOString(),
    });
    const budget = new SessionBudget({
      sessionId: session.id,
      budgetUsdMicro: settings.budgetUsdMicro,
      stepCap: 100_000,
      deadlineMs: clock.now() + CALIBRATION_TIMEOUT_MS,
      reserveShare: 0,
    });
    const names = specialists.map((d) => d.name);
    const input = JSON.stringify({
      specialists: names,
      tasks: evalSet.length,
      tier: settings.tier,
      budgetUsdMicro: settings.budgetUsdMicro,
    });
    const failed = async (reason: string): Promise<CalibrationRunResult> => {
      // W8b-left-31: a run the person stopped (the abort reached the reviews, which ended as
      // not completed) is recorded and worded as stopped by them, never as a failure, and no
      // failure notice is sent; nothing is written, so the next check runs as planned.
      if (opts.signal?.aborted) {
        const spent = budget.snapshot().sessionSpentUsdMicro;
        this.logger.info("calibration stopped by the person", { sessionId: session.id });
        await this.close(session.id, "stopped", CALIBRATION_STOPPED_SUMMARY, spent, "you");
        await store.auditLog.append({
          session_id: session.id,
          run_id: null,
          agent_id: this.deps.criticAgentId,
          human_id: this.deps.humanId,
          tool: CALIBRATION_AUDIT_TOOL,
          input_summary: input,
          result_summary: "",
          allowed: false,
          denied_reason: "stopped by you",
          cost_usd_micro: spent,
          occurred_at: clock.nowIso(),
          token_id: sessionToken.claims.id,
          author_agent: this.deps.criticAgentId,
        });
        return {
          status: "stopped",
          reason: "stopped by you",
          monthKey,
          report: null,
          previous,
          drift: null,
          sessionId: session.id,
          notificationId: null,
        };
      }
      this.logger.error("calibration failed", { sessionId: session.id, error: reason });
      await this.close(session.id, "failed", reason, budget.snapshot().sessionSpentUsdMicro);
      await store.auditLog.append({
        session_id: session.id,
        run_id: null,
        agent_id: this.deps.criticAgentId,
        human_id: this.deps.humanId,
        tool: CALIBRATION_AUDIT_TOOL,
        input_summary: input,
        result_summary: "",
        allowed: false,
        denied_reason: reason,
        cost_usd_micro: budget.snapshot().sessionSpentUsdMicro,
        occurred_at: clock.nowIso(),
        token_id: sessionToken.claims.id,
        author_agent: this.deps.criticAgentId,
      });
      const notificationId = await this.notify(
        criticCalibration(this.deps.humanId, {
          date: now.slice(0, 10),
          sessionId: session.id,
          error: reason,
        }),
      );
      return {
        status: "failed",
        reason,
        monthKey,
        report: null,
        previous,
        drift: null,
        sessionId: session.id,
        notificationId,
      };
    };
    // The report is written here, on success only, so a failed month leaves no file behind
    // and the next run (or `force`) is not deduped away by a report that never counted.
    let report: CalibrationReport;
    try {
      report = await calibrate({
        evalSet,
        tier: settings.tier,
        critic: this.deps.critic,
        ctx: { sessionToken, budget, projectSettings: null, persist: false },
        evals,
        clock,
        write: false,
        signal: opts.signal,
      });
    } catch (e) {
      // w8j-plain-words (W8i-mb-calibcode): the code and an internal message go to the log; the
      // notice and the session's summary say it in words. Before: "internal: <message>".
      const code = e instanceof ForerunnerError ? e.code : "internal";
      this.logger.warn("calibration stopped with an error", { code, error: errorMessage(e) });
      return failed(thrownCalibrationReason(e));
    }
    // A review that did not complete (the budget or the provider refused, a timeout) got a
    // conservative verdict, which would count as a catch or a miss: the month is reported as
    // failed with the outcomes, never as a rate.
    const outcomes = report.tasks
      .flatMap((t) => [t.clean.outcome, t.seeded?.outcome ?? "completed"])
      .filter((o) => o !== "completed");
    if (outcomes.length > 0) {
      // w8i-redo-minor-b (W8i-tc-heldreason): reviews the credential router held (its rule
      // waits for a stopped credential, or the credential met its usage limit) say the hold and
      // when the check runs again; before, "(error)", as if the check had failed.
      const held = heldReviewsReason(report, outcomes.length);
      if (held) return failed(held);
      // w8j-plain-words (W8i-mb-calibcode, design section 5: no raw codes): the other stops
      // say why in words and when the check runs again, as the held reviews do; before,
      // "review_errors: 2 of 2 reviews did not complete (budget_exceeded)".
      return failed(stoppedReviewsReason(outcomes, report.cost.reviews));
    }
    report.file = this.write(report);
    const drift: CalibrationDrift = previous
      ? {
          since: previous.date,
          catchRatePoints: points(report.catchRate) - points(previous.catchRate),
          passRatePoints: points(report.passRate) - points(previous.passRate),
        }
      : { since: null, catchRatePoints: null, passRatePoints: null };
    const summary = formatCalibrationReport(report).split("\n")[0] ?? "";
    await this.close(session.id, "completed", summary, report.cost.usdMicro);
    await store.auditLog.append({
      session_id: session.id,
      run_id: null,
      agent_id: this.deps.criticAgentId,
      human_id: this.deps.humanId,
      tool: CALIBRATION_AUDIT_TOOL,
      input_summary: input,
      result_summary: JSON.stringify({
        ...report.counts,
        catchRate: report.catchRate,
        passRate: report.passRate,
        gateOk: report.gate.ok,
        file: report.file,
        drift,
      }),
      allowed: true,
      denied_reason: null,
      cost_usd_micro: report.cost.usdMicro,
      occurred_at: clock.nowIso(),
      token_id: sessionToken.claims.id,
      author_agent: this.deps.criticAgentId,
    });
    const notificationId = await this.notify(
      criticCalibration(this.deps.humanId, {
        date: report.date,
        sessionId: session.id,
        catchRate: report.catchRate,
        passRate: report.passRate,
        counts: report.counts,
        gateOk: report.gate.ok,
        thresholds: report.thresholds,
        drift,
        model: report.model,
        tier: report.tier,
        reviews: report.cost.reviews,
        costUsdMicro: report.cost.usdMicro,
        file: report.file,
      }),
    );
    this.logger.info("calibration finished", {
      sessionId: session.id,
      catchRate: pct(report.catchRate),
      passRate: pct(report.passRate),
      ok: report.gate.ok,
      drift: calibrationDriftLine(drift),
      file: report.file,
    });
    return {
      status: "ran",
      monthKey,
      report,
      previous,
      drift,
      sessionId: session.id,
      notificationId,
    };
  }

  private write(report: CalibrationReport): string | null {
    try {
      mkdirSync(this.deps.outDir, { recursive: true });
      let file = join(this.deps.outDir, calibrationFileName(report.date));
      if (existsSync(file)) {
        file = join(
          this.deps.outDir,
          calibrationFileName(report.date, report.startedAt.slice(11, 19).replace(/:/g, "")),
        );
      }
      writeFileSync(file, `${JSON.stringify({ ...report, file }, null, 2)}\n`, "utf8");
      return file;
    } catch (e) {
      this.logger.warn("could not write the calibration report", { error: errorMessage(e) });
      return null;
    }
  }

  private async close(
    sessionId: string,
    status: "completed" | "failed" | "stopped",
    summary: string,
    spentUsdMicro: number,
    /** W8b-left-31: the handoff's stop reason ("you" for the person's Stop). */
    stopReason?: string,
  ): Promise<void> {
    try {
      const row = await this.deps.store.session.mustGet(sessionId);
      await this.deps.store.session.update(sessionId, row.version, {
        status,
        summary,
        spent_usd_micro: spentUsdMicro,
        ended_at: this.deps.clock.nowIso(),
        ...(stopReason
          ? {
              handoff: {
                ...((row.handoff && typeof row.handoff === "object" && !Array.isArray(row.handoff)
                  ? row.handoff
                  : {}) as Record<string, never>),
                stop_reason: stopReason,
              },
            }
          : {}),
      });
    } catch (e) {
      this.logger.warn("could not close the calibration session", {
        sessionId,
        error: errorMessage(e),
      });
    }
    this.rowChanged(sessionId);
  }

  /** `onRowChanged`, never failing the run (it only asks the indicator to read again). */
  private rowChanged(sessionId: string): void {
    try {
      this.deps.onRowChanged?.(sessionId);
    } catch (e) {
      this.logger.warn("the run indicator was not told", { error: errorMessage(e) });
    }
  }

  private async notify(n: ReturnType<typeof criticCalibration>): Promise<string | null> {
    if (!this.deps.notifier) return null;
    try {
      return (await this.deps.notifier.notify(n)).id;
    } catch (e) {
      this.logger.warn("calibration notification failed", { error: errorMessage(e) });
      return null;
    }
  }
}

/**
 * w8i-redo-minor-b (W8i-tc-heldreason): the reason of a month whose reviews that did not complete
 * were all held for a Claude credential: `unavailable` is the credential router's hold (its own
 * words: "the credential that can do this batch work cannot serve now; waiting for it", or "No
 * Claude credential can be used now (...)"), `provider_usage_limit` the credential's usage limit
 * (its reset). Null when any review ended otherwise (a budget, a timeout, an error of its own):
 * that reason stays as it was. The calibration runs on its day each month (`scheduleCalibration`)
 * and writes nothing for a held month, so the next one runs.
 */
export function heldReviewsReason(report: CalibrationReport, notDone: number): string | null {
  const variants = report.tasks.flatMap((t) => [t.clean, ...(t.seeded ? [t.seeded] : [])]);
  const stopped = variants.filter((v) => v.outcome !== "completed");
  if (stopped.length === 0) return null;
  const words: string[] = [];
  for (const v of stopped) {
    const code = v.runError?.code;
    const said =
      code === "unavailable"
        ? (v.runError?.message ?? "").trim().replace(/[.\s]+$/, "")
        : code === "provider_usage_limit"
          ? "your Claude credential reached its usage limit and waits for its reset"
          : "";
    if (!said) return null;
    if (!words.includes(said)) words.push(said);
  }
  return `${notDone} of ${report.cost.reviews} reviews were held (${words.join("; ")}). The calibration runs again next month.`;
}

/**
 * w8j-plain-words (W8i-mb-calibcode): a calibration run that threw, as the reason the notice
 * and the session's summary say. A `ForerunnerError` other than `internal` carries a message
 * written for the person; anything else is said in words, its message left to the log. Before:
 * "<code>: <message>" ("internal: Cannot read ...").
 */
export function thrownCalibrationReason(e: unknown): string {
  const next = "The calibration runs again next month.";
  if (e instanceof ForerunnerError && e.code !== "internal") {
    const said = e.message.trim().replace(/[.\s]+$/, "");
    if (said) return `${said}. ${next}`;
  }
  return `It stopped with an error; the log has the details. ${next}`;
}

/** Why a review stopped before its verdict, in words (the critic's `ReviewOutcome`). */
const STOPPED_REVIEW_WORDS: Readonly<Record<string, string>> = {
  budget_exceeded: "the calibration's budget ran out",
  timeout: "a review ran out of time",
  step_cap_exceeded: "a review reached its step limit",
  no_verdict: "the critic gave no verdict",
  killed: "a review was stopped",
  error: "the critic's call failed",
};

/**
 * w8j-plain-words (W8i-mb-calibcode, design section 5: no raw codes): reviews that stopped
 * before a verdict, not held by the credential router, as the reason the notice and the
 * session's summary say: how many, why in words, and when the check runs again (a failed
 * month leaves no report, so the next monthly run is not skipped). Before: "review_errors: 2 of
 * 2 reviews did not complete (budget_exceeded)".
 */
export function stoppedReviewsReason(outcomes: readonly string[], reviews: number): string {
  const words: string[] = [];
  for (const o of [...new Set(outcomes)].sort()) {
    const said = STOPPED_REVIEW_WORDS[o] ?? "a review stopped early";
    if (!words.includes(said)) words.push(said);
  }
  return `${outcomes.length} of ${reviews} reviews stopped before their verdict (${words.join("; ")}). The calibration runs again next month.`;
}

/** The evals port through the critic package's dynamic import (it has the dev dependency). */
export async function loadCalibrationEvals(): Promise<CalibrationEvalsPort> {
  const port = await loadEvalsPort();
  if (!port.loadEvalSet)
    throw new ForerunnerError("not_supported", "the evals port has no eval set loader");
  return { ...port, loadEvalSet: port.loadEvalSet };
}
