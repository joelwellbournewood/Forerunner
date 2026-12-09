/**
 * The one start check (w8-start-money, L4i-left-1; D-W8-21; ADR 0118, amendment of 2026-11-30).
 *
 * Every start a person asks for passes the same refusals, in the order `POST /sessions` asks
 * them, and is refused in the same sentence wherever they pressed it: the Start dialog and the
 * palette (`POST /sessions`), chat and voice (`session.start` through `CommandPorts`), the
 * phone (`RemoteCommandWatcher.runStart`), the plan card's Approve and start and Continue on a
 * budget card. The order:
 *
 * 1. a limit the person raised wakes its paused tasks first (`wakeLimitWaits`);
 * 2. Continue goes on with the rest of the earlier session's budget, refused when none is left;
 * 3. a removed project starts nothing;
 * 4. a refused Claude credential the work needs ("Nothing can run until you save a new API
 *    key in Settings."), unless the person said yes to the other one in the Start dialog;
 * 5. one wait per project: while the person's session waits to go on (or a Start was kept for
 *    the reset), a start says when it goes on and starts nothing;
 * 6. a session budget above what is left of the month's cap;
 * 7. nothing a session could run (the Start dialog's blocker sentence).
 *
 * Then, for the starts that would only meet a resting credential, `keep` keeps the start for
 * the reset ("A session of X starts at 15:40.", `continuations.keepStart`).
 *
 * The starts nobody pressed at that moment (prepared work and the "Start a session by itself"
 * sweep, a kept start firing, the resume after a credential came back, the plan-approval sync)
 * ask `moneyRefusal` only: a removed project or a budget above what is left of the month's cap
 * starts nothing, writes one log line and leaves the work for the person's next Start. The
 * month's cap at the model calls (`DynamicCaps`) stays the last guard behind both.
 *
 * w8f-start-money (W8e-left-8; the session lead's decision (b) of 2026-11-30, ADR 0118 amended
 * 2026-11-30): a start that names no budget (`POST /sessions` without one, the phone's plain
 * `start` row) is not refused at step 6: it runs with the project's session budget and the
 * month's cap at the model calls pauses its work there. The check SAYS so before the start when
 * that budget is above what is left of the cap (`monthPause`): in `GET /projects/:id/start-check`
 * asked without a budget, in `POST /sessions`' answer and on the phone's row.
 */
import { formatChf, monthWindow, usdToChfMicro } from "@forerunner/billing";
import { monthlyCapAt, removedProjectRefusal } from "@forerunner/commands";
import { type Clock, ForerunnerError } from "@forerunner/platform";
import type { ProjectRow, StateStore } from "@forerunner/state";
import { budgetChfOfUsd } from "@forerunner/state/budget-chf";
import { PR_KEPT_GONE_REASON } from "../session/github-wait.ts";
import type { StartCheck } from "../session/start-check.ts";
import type { StartCheckView } from "./api-types.ts";
import { bookedChfOf, leftMoney, sessionCapChf } from "./left-money.ts";
import { monthRefusalSentence } from "./month-words.ts";
import { busyHere, heldFacts, startBlocked as startBlockedReason } from "./start-blocked.ts";
import { monthKeptAtSentence, monthKeptSentence, monthPauseSentence } from "./start-words.ts";

export { monthPauseSentence } from "./start-words.ts";

/** The details' `reason` of a start refused because nothing would run (the UI reads it). */
export const START_REFUSED = "start_refused";

/** What a start asks for. */
export interface GateRequest {
  agentId: string;
  projectId?: string | undefined;
  /** The session budget asked for; absent: the project's session budget. */
  budgetUsdMicro?: number | undefined;
  /**
   * w8j-start-truth (W8j-chf-queuedstart): the same budget as the person typed it, in micro-CHF
   * (`budgetUsdMicro` is what it allows at the rate of the press). A kept start keeps this figure.
   */
  budgetChfMicro?: number | undefined;
  /** Continue: the earlier session this one goes on with. */
  continues?: string | undefined;
}

/** A request that passed the check: the project and the budget the start runs with. */
export interface GatePassed {
  agentId: string;
  projectId?: string | undefined;
  budgetUsdMicro?: number | undefined;
  /** w8j-start-truth (W8j-chf-queuedstart): that budget in micro-CHF, as typed (or left). */
  budgetChfMicro?: number | undefined;
  continues?: string | undefined;
  /** The start check read for the refusals (null without a project). */
  check: StartCheck | null;
  /**
   * w8f-start-money (W8e-left-8): a start that names no budget whose project's session budget is
   * above what is left of the month's cap: the sentence that says the cap pauses its work there
   * (`monthPauseSentence`). Null for a start that names a budget (step 6 refuses it instead).
   */
  monthPause: string | null;
  /**
   * fixup-w8f-start-money: the same start when it is kept for a credential's reset (`keep`):
   * measured then at its budget, so it starts only if the cap covers it (`monthKeptSentence`).
   * Null whenever `monthPause` is.
   */
  monthKept?: string | null;
}

export interface StartGateDeps {
  store: Pick<StateStore, "session" | "project" | "costLedger" | "human" | "task" | "humanRequest">;
  clock: Pick<Clock, "now">;
  humanId: string;
  /** This install's agent (Stop all is read for it). */
  agentId: string;
  chfPerUsd: () => number;
  /** Tasks paused at a limit the person raised are made ready before anything is read. */
  wakeLimitWaits: () => Promise<unknown>;
  /**
   * The composed start check (the Start dialog's figures). sk-carried-nc (W8j-rvpw-floorpaths):
   * with the CHF set beside its USD, so the check's CHF figures are built from that CHF.
   */
  startCheck: (
    projectId: string,
    budgetUsdMicro?: number,
    budgetChfMicro?: number,
  ) => Promise<StartCheck>;
  /** The project's session budget, when the start names none. */
  sessionCapOf: (project: ProjectRow) => number;
  /** The refused credential's sentence for a start of the project, or null. */
  refusedCredential: (
    projectId: string,
    opts?: { evenStopped?: boolean },
  ) => Promise<string | null>;
  continuations: {
    waiting(projectId: string): Promise<string | null>;
    keepStart(
      projectId: string,
      agentId: string,
      opts: { budgetChfMicro?: number; continues?: string; note?: string; id?: string },
    ): Promise<string | null>;
  };
  /** The credential waits' wake: a stop that has ended lets a waiting session go on now. */
  wakeCredentialWaits: () => Promise<unknown>;
  frozen: () => boolean;
  hasModel: () => boolean;
  activeStart: (agentId: string) => { req: { projectId?: string | undefined } } | undefined;
  intakeStatus: (projectId: string) => Promise<{
    state: string;
    wait?: { text: string; save: { label: string; to: string } | null } | null;
  } | null>;
  credentialWaitNow: (projectId: string) => Promise<StartBlockedCredential | null>;
  log: { info(msg: string, data?: Record<string, unknown>): void };
  /**
   * w8f-own-devices (W8e-left-33): lapsed claims back to ready (`lapseClaims` in
   * session/recovery.ts: a claim nobody renews any more, an in_review one too), read before the
   * ready count; before, only a session's start released them, so a lapsed claim could block
   * Start. Absent: nothing is read.
   */
  lapseClaims?: () => Promise<unknown>;
}

/** The credential wait `startBlocked` reads (`billing.waits.now`). */
export type StartBlockedCredential = NonNullable<
  Parameters<typeof startBlockedReason>[1]["credentialWait"]
>;

/** The session a session goes on with (S-10, `plan.startedBy.continues`), or null. */
function continuesOf(s: { plan: unknown }): string | null {
  const continues = (s.plan as { startedBy?: { continues?: unknown } } | null)?.startedBy
    ?.continues;
  return typeof continues === "string" ? continues : null;
}

export interface StartGate {
  /** What is left of the month's cap, or null without a cap. */
  monthLeftUsdMicro(): Promise<number | null>;
  /**
   * sk-carried-nc (W8j-mg4-loglines; ADR 0008 point 2): the same as money: the CHF set less the
   * CHF booked this month (each entry's own), never the spend at today's rate; null without a cap.
   */
  monthLeftMoney?(): Promise<{ usdMicro: number; chfMicro: number } | null>;
  /** The month's cap sentence for a budget above what is left, or null. */
  monthRefusal(budgetUsdMicro: number | undefined): Promise<string | null>;
  /**
   * w8f-start-money (W8e-left-8): for a start that names no budget, the sentence that says the
   * month's cap pauses its work (its project's session budget is above what is left), or null.
   * Null for a start that names a budget: step 6 refuses that one instead.
   */
  monthPause(req: GateRequest): Promise<string | null>;
  /**
   * w8g-start-money (W8f-left-25): for a start that names no budget and would be kept for a
   * credential's reset (`startLabel`, the Start button's "Start at 09:30"), the stopped bar's
   * sentence before Continue where it stopped (`monthKeptAtSentence`), or null when the project's
   * session budget fits what is left of the month's cap (or no cap, or no time in the label).
   */
  monthKeptAt(req: GateRequest, startLabel: string): Promise<string | null>;
  /**
   * Why a Start now would do nothing (design §3.6): the Start dialog's blocker, read the same way
   * for the dialog, `POST /sessions`, chat and the phone.
   */
  blocked(
    check: StartCheck,
    projectId: string,
    agentId: string,
    opts?: {
      credentialWait?: boolean | "refused";
      held?: Awaited<ReturnType<typeof heldFacts>> | null;
      /** The phone's start lifts Stop all: its check reads as if sessions were allowed. */
      evenStopped?: boolean;
    },
  ): Promise<StartCheckView["blocked"]>;
  /** Steps 1 to 3: the limit wake, Continue's rest, the removed project. Throws its refusal. */
  prelude(req: GateRequest): Promise<GateRequest>;
  /** Steps 4 to 7. Throws its refusal. */
  refusals(
    req: GateRequest,
    opts?: { yesForOther?: boolean; evenStopped?: boolean },
  ): Promise<GatePassed>;
  /** The whole check for a start the person pressed. Throws its refusal in words. */
  check(req: GateRequest, opts?: { evenStopped?: boolean }): Promise<GatePassed>;
  /** The refusal's sentence, or null when the start may go ahead (never throws a refusal). */
  refusalOf(req: GateRequest, opts?: { evenStopped?: boolean }): Promise<string | null>;
  /**
   * "Start at 15:40": the Claude credential the work needs rests and nothing is kept for the
   * project, so the person's start is kept for the reset. Its sentence, or null (start now).
   */
  keep(passed: GatePassed, opts?: { note?: string; id?: string }): Promise<string | null>;
  /**
   * A start nobody pressed (prepared work, the hands-off sweep, a kept start firing, the resume
   * after a credential came back, the plan-approval sync): the money refusals only, silently.
   * The reason (for the one log line), or null when it may start.
   */
  moneyRefusal(req: GateRequest, caller: string): Promise<string | null>;
  /**
   * w8f-own-devices (W8e-left-33): lapsed claims back to ready now (the refusals read it first;
   * the Start dialog's check reads it before its count). A failure is logged, never a refusal.
   */
  lapseClaims(): Promise<void>;
}

export function createStartGate(deps: StartGateDeps): StartGate {
  const chf = () => deps.chfPerUsd();
  const lapseClaims = async (): Promise<void> => {
    try {
      await deps.lapseClaims?.();
    } catch (e) {
      deps.log.info("lapsed claims not read", {
        error: e instanceof Error ? e.message : String(e),
      });
    }
  };
  /**
   * What is left of the month's cap. W8i-chf-anchor: the cap is the CHF figure the person set.
   * sk-carried-nc (W8j-mg4-loglines): the CHF left is that figure less the CHF booked with each
   * ledger entry (ADR 0008 point 2: a spent amount keeps the CHF of its day), and the USD left
   * is that CHF at today's rate, so a budget is refused exactly where "Left this month" says.
   * Before, the USD left was the cap's USD at today's rate less the USD spent: after a move from
   * 0.80 to 1.25 the check showed CHF 70.00 left but refused only above CHF 53.13.
   */
  const monthLeftMoney = async () => {
    const human = await deps.store.human.get(deps.humanId).catch(() => undefined);
    const rate = chf();
    const cap = human ? monthlyCapAt(human, rate) : null;
    if (!cap || !(cap.usdMicro > 0)) return null;
    const spent = await deps.store.costLedger.sum({
      humanId: deps.humanId,
      ...monthWindow(deps.clock.now()),
    });
    // A01 (W8j-mgsk-leftcent): cut to whole centimes toward zero, the figure "Left this month"
    // shows and the words name; before, 4,986,712 micro-CHF was left and allowed.
    return leftMoney(cap.chfMicro, bookedChfOf(spent, spent.usd_micro, rate), rate);
  };
  const monthLeftUsdMicro = async () => (await monthLeftMoney())?.usdMicro ?? null;
  /**
   * sk-carried-nc (W8j-mg4-loglines): what is left of the month in the words, its CHF as
   * `monthLeftMoney` reads it (the CHF set less the CHF booked), never the USD left at today's
   * rate: the sentence says the figure the start check's "Left this month" shows.
   */
  const leftWords = async (leftUsd: number) =>
    formatChf(
      (await monthLeftMoney().catch(() => null))?.chfMicro ?? usdToChfMicro(leftUsd, chf()),
    );
  const monthRefusal = async (budgetUsdMicro: number | undefined) => {
    if (budgetUsdMicro === undefined) return null;
    const left = await monthLeftUsdMicro();
    if (left === null || budgetUsdMicro <= left) return null;
    return monthRefusalSentence(await leftWords(left));
  };
  const monthPause = async (req: GateRequest) => {
    if (req.budgetUsdMicro !== undefined || !req.projectId) return null;
    const left = await monthLeftUsdMicro();
    if (left === null) return null;
    const budget = await budgetOf(req);
    if (budget === undefined || budget <= left) return null;
    return monthPauseSentence(await leftWords(left));
  };
  /** fixup-w8f-start-money: `monthPause`'s words for a start kept for a reset, or null. */
  const monthKept = async (req: GateRequest) => {
    if (req.budgetUsdMicro !== undefined || !req.projectId) return null;
    const left = await monthLeftUsdMicro();
    const budget = await budgetOf(req);
    if (left === null || budget === undefined || budget <= left) return null;
    return monthKeptSentence(formatChf(usdToChfMicro(budget, chf())), await leftWords(left));
  };
  /** W8f-left-25: `monthKept`'s words for the stopped bar, before Continue (see the interface). */
  const monthKeptAt = async (req: GateRequest, startLabel: string) => {
    if (req.budgetUsdMicro !== undefined || !req.projectId) return null;
    const when = startLabel.replace(/^Start /, "");
    if (!/^(at|on) \S/.test(when)) return null;
    const left = await monthLeftUsdMicro();
    const budget = await budgetOf(req);
    if (left === null || budget === undefined || budget <= left) return null;
    const project = await deps.store.project.get(req.projectId).catch(() => undefined);
    if (!project) return null;
    return monthKeptAtSentence(
      project.name,
      when,
      formatChf(usdToChfMicro(budget, chf())),
      await leftWords(left),
    );
  };
  /** The budget the session would run with: the one asked for, else the project's. */
  const budgetOf = async (req: GateRequest) => {
    if (req.budgetUsdMicro !== undefined) return req.budgetUsdMicro;
    if (!req.projectId) return undefined;
    const project = await deps.store.project.get(req.projectId).catch(() => undefined);
    return project ? deps.sessionCapOf(project) : undefined;
  };
  const blocked: StartGate["blocked"] = async (check, projectId, agentId, opts = {}) => {
    // No task yet because the plan from the brief waits for approval (or is being drafted):
    // the button is the plan card, not the Tasks tab (design §3.3, §3.6).
    const intake = check.ready === 0 ? await deps.intakeStatus(projectId).catch(() => null) : null;
    // C2-left-2, L4g-left-1: what holds the project's tasks that wait on the person (an open
    // card, a limit only Settings changes, their own pause), read only when nothing would run.
    const held =
      opts.held !== undefined
        ? opts.held
        : check.ready === 0 || check.waiting.length > 0
          ? await heldFacts(deps.store, projectId).catch(() => null)
          : null;
    // R-startcred: only asked while tasks would run (the pick is read-only); a task larger than
    // the work budget runs too (D4). "refused": only a refused credential is a refusal (chat).
    const credentialWait =
      opts.credentialWait && (check.runnable.length > 0 || check.oversized)
        ? await deps
            .credentialWaitNow(projectId)
            .then((w) =>
              opts.credentialWait === "refused" ? (w?.save && !w.startable ? w : null) : w,
            )
            .catch(() => null)
        : null;
    const plan = intake?.state;
    // w8i-redo-words (W8h-st2-polish): with nothing ready, the accepted tasks whose kept work is
    // gone (the blocker says Redo them, not "add a task").
    const keptGone =
      check.ready === 0
        ? await deps.store.task
            .forProject(projectId, { status: "done" }, { limit: 10_000 })
            .then((done) =>
              done.filter((t) => t.reason === PR_KEPT_GONE_REASON).map((t) => t.title),
            )
            .catch(() => [])
        : [];
    // w8i-redo-minor-b (W8i-rw-blockerlength): beside Redo, the drafts Make ready gives work.
    const drafts =
      keptGone.length > 0
        ? await deps.store.task
            .forProject(projectId, { status: "draft" }, { limit: 10_000 })
            .then((rows) => rows.length)
            .catch(() => 0)
        : 0;
    return startBlockedReason(check, {
      stopped: !opts.evenStopped && deps.frozen(),
      hasModel: deps.hasModel(),
      busy: busyHere(deps.activeStart(agentId), projectId),
      projectId,
      chfPerUsd: chf(),
      plan: plan === "pending" || plan === "drafting" || plan === "waiting" ? plan : null,
      planWait: intake?.wait ?? null,
      needsYou: check.ready === 0 ? (held?.needsYou ?? null) : null,
      held: held?.held ?? null,
      credentialWait,
      keptGone,
      drafts,
    });
  };
  const prelude: StartGate["prelude"] = async (input) => {
    const req = { ...input };
    // L4-money-204: a raised limit's paused tasks are ready before the start is checked.
    await deps.wakeLimitWaits();
    // S-10: a session's Continue goes on with the ended session: the rest of its promise and of
    // its budget (its cap less its booked spend), never more; refused when nothing is left.
    if (req.continues) {
      const earlier = await deps.store.session.mustGet(req.continues);
      const rate = chf();
      const booked = async (s: { id: string; spent_usd_micro: number }) =>
        bookedChfOf(
          await deps.store.costLedger.sum({ sessionId: s.id }).catch(() => null),
          s.spent_usd_micro,
          rate,
        );
      // l4-starts-sessions: a session that already went on with this one took its rest (its
      // cap was that rest), so a second Continue of the same session never takes all of it again.
      let taken = 0;
      for (const s of earlier.project_id
        ? (await deps.store.session.forProject(earlier.project_id)).filter(
            (s) => s.id !== earlier.id && continuesOf(s) === earlier.id,
          )
        : [])
        taken += s.ended_at ? await booked(s) : sessionCapChf(s, rate);
      // A01 (W8j-mgsk-leftcent): the CHF set less the CHF booked, cut to whole centimes, as the
      // Update and the session page's Continue name it; its USD at the day's rate. Before, the
      // USD left turned back into CHF at the day's rate: CHF 5.61 at 0.70 where the Update said
      // CHF 4.99 for a spend booked at 0.80.
      const left = leftMoney(sessionCapChf(earlier, rate), (await booked(earlier)) + taken, rate);
      if (left.chfMicro <= 0)
        throw new ForerunnerError(
          "validation",
          "That session used its whole budget: start a new one to go on.",
          { details: { cause: "nothing_left", sessionId: earlier.id } },
        );
      req.projectId ??= earlier.project_id ?? undefined;
      req.budgetUsdMicro = left.usdMicro;
      // w8j-start-truth (W8j-chf-queuedstart): the rest as CHF, kept as such if the start is kept.
      req.budgetChfMicro = left.chfMicro;
    }
    // W15B-02: a removed project (its creation undone) starts nothing, before any yes is written.
    if (req.projectId) {
      const project = await deps.store.project.get(req.projectId);
      const removed = project ? removedProjectRefusal(project) : null;
      if (removed)
        throw new ForerunnerError("validation", removed, {
          details: { cause: "project_removed", projectId: req.projectId },
        });
    }
    return req;
  };
  const refusals: StartGate["refusals"] = async (req, opts = {}) => {
    // w8f-own-devices (W8e-left-33): lapsed claims first, so the ready count sees their tasks.
    await lapseClaims();
    // l4-cred-screens (L4a-left-1), l4-starts-carried (L4d-left-2): a refused credential the
    // work needs is said first, also while the person's session is kept to go on.
    if (req.projectId && !opts.yesForOther) {
      const refused = await deps.refusedCredential(req.projectId, {
        ...(opts.evenStopped ? { evenStopped: true } : {}),
      });
      if (refused)
        throw new ForerunnerError("validation", refused, {
          details: { cause: "credential_refused", reason: START_REFUSED },
        });
    }
    // S-10: one wait per project. The wake runs first, so a stop that has ended goes on now.
    if (req.projectId) {
      if (await deps.continuations.waiting(req.projectId)) await deps.wakeCredentialWaits();
      const waits = await deps.continuations.waiting(req.projectId);
      if (waits)
        throw new ForerunnerError("claim_conflict", waits, {
          details: { cause: "continuation_waits", projectId: req.projectId },
        });
    }
    // A budget above what is left this month is refused in words (design §3.6). A person's
    // start that names no budget runs with the project's, and the month's cap at the model calls
    // pauses its work there (ADR 0112); a start nobody pressed is measured at that budget
    // (`moneyRefusal`). W8e-left-8: such a start is told so before it starts (`monthPause`).
    const pause = await monthPause(req);
    const keptPause = pause ? await monthKept(req) : null;
    const left = await monthRefusal(req.budgetUsdMicro);
    if (left) {
      const leftUsd = (await monthLeftUsdMicro()) ?? 0;
      throw new ForerunnerError("validation", left, {
        details: { cause: "budget_over_month", leftUsdMicro: leftUsd },
      });
    }
    // Nothing a session could run (design §3.6, §4.8: nothing runnable means no session).
    let check: StartCheck | null = null;
    if (req.projectId) {
      check = await deps.startCheck(req.projectId, req.budgetUsdMicro, req.budgetChfMicro);
      const found = await blocked(check, req.projectId, req.agentId, {
        ...(opts.evenStopped ? { evenStopped: true } : {}),
      });
      if (found?.kind === "nothing_runnable")
        throw new ForerunnerError("validation", found.sentence, {
          details: { blocked: found, reason: START_REFUSED },
        });
    }
    return {
      agentId: req.agentId,
      ...(req.projectId ? { projectId: req.projectId } : {}),
      ...(req.budgetUsdMicro !== undefined ? { budgetUsdMicro: req.budgetUsdMicro } : {}),
      ...(req.budgetChfMicro !== undefined ? { budgetChfMicro: req.budgetChfMicro } : {}),
      ...(req.continues ? { continues: req.continues } : {}),
      check,
      monthPause: pause,
      monthKept: keptPause,
    };
  };
  const check: StartGate["check"] = async (req, opts = {}) =>
    refusals(await prelude(req), opts.evenStopped ? { evenStopped: true } : {});
  return {
    lapseClaims,
    monthLeftUsdMicro,
    monthLeftMoney,
    monthRefusal,
    monthPause,
    monthKeptAt,
    blocked,
    prelude,
    refusals,
    check,
    refusalOf: async (req, opts = {}) => {
      try {
        await check(req, opts);
        return null;
      } catch (e) {
        if (
          e instanceof ForerunnerError &&
          (e.code === "validation" || e.code === "claim_conflict")
        )
          return e.message;
        throw e;
      }
    },
    keep: async (passed, opts = {}) => {
      if (!passed.projectId || !passed.check) return null;
      // Only while the work would run and sessions are allowed: Stop all keeps its own answer.
      if (!(passed.check.runnable.length > 0 || passed.check.oversized) || deps.frozen())
        return null;
      return deps.continuations.keepStart(passed.projectId, passed.agentId, {
        // w8j-start-truth (W8j-chf-queuedstart): kept as the CHF typed (or left), so it runs at
        // the reset on that CHF at the rate of then; a USD-only start keeps its CHF at now's rate.
        ...(passed.budgetChfMicro
          ? { budgetChfMicro: passed.budgetChfMicro }
          : passed.budgetUsdMicro
            ? { budgetChfMicro: budgetChfOfUsd(passed.budgetUsdMicro, chf()) }
            : {}),
        ...(passed.continues ? { continues: passed.continues } : {}),
        ...(opts.note?.trim() ? { note: opts.note.trim() } : {}),
        ...(opts.id ? { id: opts.id } : {}),
      });
    },
    moneyRefusal: async (req, caller) => {
      if (!req.projectId) return null;
      const project = await deps.store.project.get(req.projectId).catch(() => undefined);
      const removed = project ? removedProjectRefusal(project) : null;
      const why = removed ?? (await monthRefusal(await budgetOf(req)));
      if (why)
        deps.log.info("a start nobody pressed did not start", {
          caller,
          projectId: req.projectId,
          why,
        });
      return why;
    },
  };
}
