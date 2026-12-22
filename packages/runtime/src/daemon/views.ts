import {
  CostLedger,
  credentialPolicyOf,
  DEFAULT_CHF_PER_USD,
  FixedRateSource,
  formatChf,
  rowsTotal,
  usdToChfMicro,
} from "@forerunner/billing";
import type { CommandDef } from "@forerunner/commands";
import { spokenProjectSummary, staticRisk } from "@forerunner/commands";
import { NO_ACTION_GIVEN, saidByName } from "@forerunner/critic";
import { ForerunnerError, isAbsolute } from "@forerunner/platform";
import type {
  AgentRow,
  ChangeLogRow,
  EventRow,
  FindingRow,
  HumanRequestRow,
  LessonRow,
  MessageRow,
  MilestoneRow,
  ProjectRow,
  ReviewRow,
  RunRow,
  SessionRow,
  StateStore,
  TaskRow,
} from "@forerunner/state";
import { ENTITIES, type EntityDef, Repository } from "@forerunner/state";
import { budgetAt } from "@forerunner/state/budget-chf";
import {
  capEffort,
  DEFAULT_LADDER,
  effortForTask,
  INTAKE_RUN_SPECIALIST,
  type LadderRung,
  MODE_DEFAULTS,
  type Mode,
  type ModeDefault,
  modeEffort,
  speedQualityOffsetOf,
  TASK_CHECK_RUN_SPECIALIST,
  tierOfModel,
} from "../models/ladder.ts";
import { type AgentModelConfig, modeOverride, specialistOverride } from "../models/run-settings.ts";
import { chfText } from "../money-words.ts";
import { priorityLevel } from "../priority.ts";
import type { EffortLevel } from "../provider/types.ts";
import type { Registry } from "../registry/types.ts";
import { countsList } from "../session/counts.ts";
import { CREDENTIAL_ASK_KEY } from "../session/credential-ask.ts";
import { CREDENTIAL_REFUSED_KEY, goesOnAtWords } from "../session/credential-wait.ts";
import { runCapOf } from "../session/executor.ts";
import { lastResultBesideNext, PR_KEPT_GONE_REASON } from "../session/github-wait.ts";
import { aboutWords, centShares, moneyWords } from "../session/money-words.ts";
import { TASK_FILES_EVENT } from "../session/peers.ts";
import { recordPlaceOf } from "../session/person-questions.ts";
import { type PreparedContext, undoneDependencies } from "../session/prepared-work.ts";
import { defaultRiskTier } from "../session/project-plan.ts";
import type { RecordPlace } from "../session/record-words.ts";
import {
  INTERRUPTED_STOP_REASON,
  INTERRUPTED_UPDATE_LEAD,
  isIntakeSession,
} from "../session/recovery.ts";
import type { LastSessionOutcome } from "../session/result.ts";
import {
  blockedOfHandoff,
  type EndedWaits,
  endedStatusText,
  endWordsReasonOfHandoff,
  outerLimitPassedOfHandoff,
  planningStatusText,
  reviewWaitIds,
  stopReasonOfHandoff,
} from "../session/stop-words.ts";
import { guideStoppedLine } from "../sources/repository-words.ts";
import { waitingOf } from "../wiring/billing-pick.ts";
import { StateLedgerStore } from "../wiring/billing-ports.ts";
import { ANSWER_CARD_KEYS, isChatOnlyCard, optionLabel } from "../wiring/request-answers.ts";
import { researchReadsLine, webAccessOf } from "../wiring/web-access.ts";
import type {
  AgentView,
  ChangeLogView,
  CommandDefView,
  CostView,
  EventView,
  FindingView,
  HumanRequestView,
  LessonView,
  MessageView,
  MilestoneView,
  Money,
  PerformanceModeView,
  PerformanceSampleView,
  PerformanceView,
  ProjectCard,
  ProjectSummary,
  ReviewsView,
  ReviewView,
  RunView,
  SessionView,
  TaskCheck,
  TaskDisplay,
  TaskView,
} from "./api-types.ts";
import { PERFORMANCE_DEFAULT_DAYS, PERFORMANCE_MAX_DAYS } from "./api-types.ts";
import { costByCredentialWords } from "./credential-policy-view.ts";
import {
  costQuoteOf,
  detailCostUsdMicro,
  LEFT_TO_OTHERS_REASONS,
  lineCostUsdMicro,
  reviewIdOf,
} from "./event-audience.ts";
import {
  autonomyWords,
  chfOf,
  cutAtWord,
  decisionWords,
  eventAudience,
  fallbackLine,
  moreEventLines,
  personLine,
  plainLine,
  retryWords,
  reviewLevel,
  sessionReviewWords,
  skipReason,
  startedCapChf,
  verdictWords,
} from "./event-lines.ts";
import type { HeldByOther } from "./held-by-others.ts";
import {
  includesWorkSentence,
  joinedFromOf,
  joinedIntoOf,
  joinedIntoSentence,
  spentBeforeJoinSentence,
} from "./join-words.ts";
import { sessionLeftOf } from "./left-money.ts";
import { projectHealth } from "./project-health.ts";
import {
  blockedTaskIds,
  overviewNext,
  type PlanState,
  progressOf,
  projectStatusLine,
  type StartsWait,
  sinceLines,
  workingOn,
} from "./project-status.ts";
import { type RequestWordsContext, requestWords } from "./request-words.ts";
import { resultAfterWait } from "./run-indicator.ts";
import { startOfferOf } from "./run-words.ts";
import {
  outcomeOfHandoff,
  type PlanningFacts,
  planningGist,
  resultTextNow,
  type SessionSpend,
  sessionSpends,
  spentOf,
} from "./session-list.ts";
import { mergedSinceWords, type SinceMergeRecord } from "./since-words.ts";
import { loadTaskDisplayContext, runOrder, taskDisplay, taskHeldWork } from "./task-display.ts";
import {
  agentChangeLine,
  isPausedByPerson,
  plainPlurals,
  reviewFindingWords,
  type TaskDisplayContext,
  withoutIds,
} from "./task-words.ts";

/** An agent as `GET /agents` lists it and `POST /agents/:id/rename` answers it. */
export function agentView(a: AgentRow): AgentView {
  return {
    id: a.id,
    name: a.name,
    ownerHumanId: a.owner_human_id,
    kind: a.kind,
    status: a.status,
  };
}

export function money(usdMicro: number, chfPerUsd: number): Money {
  return { usdMicro, chfMicro: Math.round(usdMicro * chfPerUsd) };
}

/**
 * sk-carried-nc (W8j-mg4-loglines; ADR 0008 point 2): what was spent, as booked. Each ledger
 * entry keeps its CHF at the rate of its own day (`chf_micro`, `rate_chf_per_usd`), and a figure
 * of spent money is their sum, so it never moves when the rate does. A sum with no entry (an
 * earlier version's counter) reads at `chfPerUsd`, as before.
 */
export function bookedMoney(
  sum: { usd_micro: number; chf_micro: number; entries: number },
  chfPerUsd: number,
): Money {
  return sum.entries > 0 && (sum.chf_micro > 0 || sum.usd_micro === 0)
    ? { usdMicro: sum.usd_micro, chfMicro: sum.chf_micro }
    : money(sum.usd_micro, chfPerUsd);
}

/**
 * sk-carried-nc (W8j-mg4-loglines): the rate a session's money was booked at, for the USD its
 * log lines carry (a session's end, a review's cost, an estimate): its ledger's CHF over its USD,
 * so each line reads as the meter beside it, at every later rate. A session with nothing booked
 * yet reads at `chfPerUsd` (today's, the rate it books at).
 */
export function bookedRate(
  sum: { usd_micro: number; chf_micro: number; entries: number },
  chfPerUsd: number,
): number {
  return sum.entries > 0 && sum.usd_micro > 0 && sum.chf_micro > 0
    ? sum.chf_micro / sum.usd_micro
    : chfPerUsd;
}

/**
 * sk-carried-nc (W8j-mg4-loglines): the booked rate of each of these sessions (`bookedRate` of
 * its ledger's sum), in one query per 500 sessions, for the USD a run row carries (the task
 * drawer's runs, a project's runs): a run reads at the rate its session's money was booked at.
 */
export async function bookedRates(
  store: Pick<StateStore, "costLedger">,
  sessionIds: Iterable<string | null | undefined>,
  chfPerUsd: number,
): Promise<(sessionId: string | null | undefined) => number> {
  const ids = [...new Set([...sessionIds].filter((id): id is string => !!id))];
  const sums = new Map<string, { usd_micro: number; chf_micro: number; entries: number }>();
  for (const s of ids.length
    ? await store.costLedger.sumsBySessionAndSource(ids).catch(() => [])
    : []) {
    const cur = sums.get(s.sessionId) ?? { usd_micro: 0, chf_micro: 0, entries: 0 };
    cur.usd_micro += s.usd_micro;
    cur.chf_micro += s.chf_micro;
    cur.entries += s.entries;
    sums.set(s.sessionId, cur);
  }
  return (id) => {
    const sum = id ? sums.get(id) : undefined;
    return sum ? bookedRate(sum, chfPerUsd) : chfPerUsd;
  };
}

/**
 * A session's budget as money: the CHF the person set (`budget_cap_chf_micro`, migration 0013)
 * and its USD at the day's rate, as the store reads it. w8j-start-truth (W8j-rvchf-sessioncap):
 * the CHF is the stored figure, never the USD turned back at the day's rate (a 1-micro drift).
 * A row an earlier version wrote without CHF reads as before.
 */
export function sessionCapMoney(
  s: Pick<SessionRow, "budget_cap_usd_micro" | "budget_cap_chf_micro">,
  chfPerUsd: number,
): Money {
  const chf = s.budget_cap_chf_micro ?? 0;
  return chf > 0
    ? { usdMicro: s.budget_cap_usd_micro, chfMicro: chf }
    : money(s.budget_cap_usd_micro, chfPerUsd);
}

/**
 * The open milestone of a project: the first `planned` or `active` row by order, the one the
 * plan writer joins in small-project mode. `done` and `cancelled` rows are closed, so a
 * milestone cancelled before the mode never shows as the card's next milestone.
 */
export function openMilestone<M extends Pick<MilestoneRow, "status">>(
  rows: readonly M[],
): M | undefined {
  return rows.find((m) => m.status === "planned" || m.status === "active");
}

/**
 * What the project card's status sentence needs beyond the store (design §2): whether the
 * Docker sandbox is ready, the plan from the brief, and where the project's files are.
 */
export interface ProjectCardFacts {
  sandboxReady: boolean | null;
  plan?: (projectId: string) => Promise<{
    state: PlanState;
    error: string | null;
    /** `waiting` (U-078): the status sentence's words and where a refused key is replaced. */
    wait?: { short: string; save: { label: string; to: string } | null } | null;
  }>;
  folder?: (project: ProjectRow) => string | null;
  /** The repository the project is linked to, with its page (`projectRepository`). */
  repository?: (project: ProjectRow) => { fullName: string; url: string } | null;
  /** Whether a Claude credential is in force (a failed plan's button: Try again or Connect). */
  hasModel?: boolean | null;
  /** Stop all is on: a ready project offers no Continue the Start dialog would refuse. */
  stopped?: boolean | null;
  /**
   * R0-16 (U-116): this month's cap or the project's budget whose 80% line the spend has reached
   * now (the Tasks route's `moneyLineOf`): its ready tasks wait, and the status line and Next say
   * so. Absent or null: none.
   */
  moneyLine?: (projectId: string) => Promise<TaskDisplayContext["moneyLine"]>;
  /**
   * W15-67: why no ready task of the project can run now, when its credential rests or was
   * refused (`RuntimeApp.billing.waits.now`, read only; the Start check's words), recorded or
   * not; null when one would run. Asked only while a task is ready.
   */
  credentialWaitNow?: (projectId: string) => Promise<{
    text: string;
    save: { label: string; to: string } | null;
    startable?: boolean;
    /** S-10: a Start the person pressed is kept for the reset ("Starts at 15:40 (...)"). */
    startsAt?: string;
    /** l4-cred-screens (L4-creds-26): under "ask", the stop in a few words; Start asks first. */
    askFirst?: string;
  } | null>;
  /** W8a-left-8: the docs pull requests the last listing offered with Merge (no GitHub call). */
  docsWaiting?: (projectId: string) => number;
  /**
   * fixup-w8-feed-tail (W8d-left-9): the ready tasks another Forerunner's fresh line holds, task
   * id to its login, from the status board's last read (`heldByOthers`; no GitHub call).
   */
  heldByOthers?: (projectId: string, tasks: readonly TaskRow[]) => ReadonlyMap<string, string>;
  /**
   * w8f-feed-nc (W8e-left-6, -43): why each of them is held (`heldByOthersWhy`): a task held for
   * another Forerunner's pull request names it in Next and the Ready line.
   */
  heldWhy?: (projectId: string, tasks: readonly TaskRow[]) => ReadonlyMap<string, HeldByOther>;
  /** OR-07: the Overview's line about the repository (`RepositoryUse.overviewOf`). */
  repositoryElsewhere?: (project: ProjectRow) => Promise<ProjectCard["repositoryElsewhere"]>;
  /** OJ-01 (d1109-onerepo-join): the projects here on the same link (`sharesRepositoryWith`). */
  sharesRepositoryWith?: (project: ProjectRow) => Promise<ProjectCard["sharesRepositoryWith"]>;
  /**
   * d1109-run-visible (V-3): what waits to start for the project (the person's session going on,
   * a kept Start, a held hands-off start, a person start behind another session); its status
   * sentence says it.
   */
  startsWait?: (projectId: string) => Promise<StartsWait | null>;
  /**
   * l4-starts-sessions (L4-money-208): what a working session does now in the run indicator's
   * words (its entry's `what`), for the status sentence; null when the bar has no entry for it.
   */
  workingWhat?: (sessionId: string) => Promise<string | null>;
  /**
   * w8h-own-devices-rest: whether the working session runs on another of the person's devices
   * (the run indicator's `elsewhere`), so the card never offers "Open running session" for a
   * session whose computer is gone; null for this computer's.
   */
  workingElsewhere?: (sessionId: string) => Promise<"running" | "gone" | null>;
}

export async function projectCard(
  store: StateStore,
  projectId: string,
  chfPerUsd: number,
  humanId: string,
  facts?: ProjectCardFacts,
): Promise<ProjectCard> {
  const p = await store.project.mustGet(projectId);
  const spend = await store.costLedger.sum({ projectId: p.id });
  const milestones = await store.milestone.forProject(p.id, { limit: 50 });
  const next = openMilestone(milestones);
  const tasks = await store.task.list({ project_id: p.id } as never, { limit: 1000 });
  const reviews = await store.review.list({} as never, {
    orderBy: [{ column: "created_at", direction: "desc" }],
    limit: 50,
  });
  const taskIds = new Set(tasks.map((t) => t.id));
  const latest = reviews.find((r) => r.task_id && taskIds.has(r.task_id));
  const failed = tasks.filter((t) => t.status === "failed").length;
  const { health, needsYou } = await projectHealth(store, p.id, humanId, tasks, failed);
  const last = (p.summary_cache as { last_session?: { ended_at?: string } }).last_session;
  // The status sentence (design §2), from the tasks, cards, plan and session as they are now.
  const ctx = {
    ...(await loadTaskDisplayContext(store, tasks, facts?.sandboxReady ?? null)),
    // R0-16 (U-116): ready tasks past an 80% line wait, as their rows say.
    moneyLine: (await facts?.moneyLine?.(p.id).catch(() => null)) ?? null,
  };
  const displays = new Map(tasks.map((t) => [t.id, taskDisplay(t, ctx)]));
  // The open cards as the Inbox shows them: the chat's read-back of an answer to a card is the
  // conversation's, never a second card (phase E, `isChatOnlyCard`), so the status sentence,
  // `waitingOnYou` and the Inbox's count say the same (design §5.4).
  const cards = (
    await store.humanRequest.list(
      { status: "open", project_id: p.id, human_id: humanId } as never,
      { orderBy: [{ column: "created_at" }, { column: "id" }], limit: 1000 },
    )
  ).filter((r) => !isChatOnlyCard(r));
  const waiting = cards.length;
  const plan = facts?.plan ? await facts.plan(p.id) : { state: null, error: null };
  // A repository project's work is on the repository and in its pull requests (ADR 0106): this
  // install's docs clone holds the default branch only, so it is not "your files".
  const repository = facts?.repository ? facts.repository(p) : null;
  // L4-github-115: a project closed into another has no folder of its own any more (Make one
  // project cleared its link): never the docs clone under Forerunner's own folders, with its id
  // in the path; its files are the kept project's ('Its files are in "Site".' on its page).
  const folder = !repository && facts?.folder && !joinedIntoOf(p) ? facts.folder(p) : null;
  const workingHere = await workingOn(store, p.id);
  const elsewhere =
    workingHere && facts?.workingElsewhere
      ? await facts.workingElsewhere(workingHere.sessionId).catch(() => null)
      : null;
  const working = workingHere && elsewhere ? { ...workingHere, elsewhere } : workingHere;
  // OJ-06 (d1109-onerepo-join): a project closed into another says where its work went, and the
  // kept one which projects' work it includes, both read from the rows now.
  const joined = await joinedIntoView(store, p, humanId);
  const includes = await includesWorkView(store, p);
  // W15-67: the wait now, whether a Start kept it or not, only while a task is ready.
  const waitNow =
    facts?.credentialWaitNow && tasks.some((t) => displays.get(t.id)?.key === "ready")
      ? await facts.credentialWaitNow(p.id).catch(() => null)
      : null;
  const startsWait =
    !working && facts?.startsWait ? await facts.startsWait(p.id).catch(() => null) : null;
  const statusLine = projectStatusLine({
    projectId: p.id,
    tasks,
    displays,
    cards,
    plan: plan.state,
    planError: plan.error,
    planWait: "wait" in plan ? (plan.wait ?? null) : null,
    credentialWait: ctx.credentialWait ?? null,
    credentialWaitNow: waitNow,
    docsWaiting: facts?.docsWaiting?.(p.id) ?? 0,
    heldByOthers: facts?.heldByOthers?.(p.id, tasks as TaskRow[]) ?? new Map(),
    heldWhy: facts?.heldWhy?.(p.id, tasks as TaskRow[]) ?? new Map(),
    hasModel: facts?.hasModel ?? null,
    stopped: facts?.stopped ?? null,
    working,
    workingWhat:
      working && facts?.workingWhat
        ? await facts.workingWhat(working.sessionId).catch(() => null)
        : null,
    folder,
    joinedInto: joined ? { text: joined.text, projectId: joined.projectId } : null,
    startsWait,
  });
  return {
    id: p.id,
    name: p.name,
    goal: p.goal,
    stage: p.stage,
    status: p.status,
    autonomyLevel: p.autonomy_level as 0 | 1 | 2 | 3 | 4,
    nextMilestone: next
      ? {
          id: next.id,
          name: next.name,
          targetDate: (next as { target_date?: string | null }).target_date ?? null,
        }
      : null,
    health,
    needsYou,
    // sk-carried-nc (W8j-mg4-loglines): the CHF booked, never the USD at today's rate.
    spend: bookedMoney(spend, chfPerUsd),
    // w8j-chf-budgets: the CHF set, and the USD it allows at the day's rate.
    budget: budgetAt(p, chfPerUsd),
    waitingOnYou: waiting,
    latestCriticGrade: latest?.grade ?? null,
    lastSessionAt: last?.ended_at ?? null,
    active: p.active,
    smallProjectMode: p.small_project_mode,
    defaultRiskTier: defaultRiskTier(p),
    repos: p.repos,
    statusLine,
    // L4-money-209: the project whose session this project's start waits behind.
    startsAfter: startsWait?.kind === "queued" ? startsWait.behind : null,
    // L4g-left-4: the project's own start waits (its session goes on, or a kept Start).
    startWait:
      startsWait?.kind === "continuation"
        ? "goes_on"
        : startsWait?.kind === "kept_start"
          ? "kept"
          : null,
    progress: progressOf(tasks),
    working,
    folder,
    repository,
    // 'sites': "Research reads: any public website" (the Overview's line).
    researchReads: researchReadsLine(webAccessOf(p.settings)),
    // W8a-left-22: the guide could not go out (every scaffold branch is someone else's).
    guideStopped: guideStoppedLine(p),
    // OR-07: the repository is also a Forerunner project that is not on this computer.
    ...(facts?.repositoryElsewhere
      ? { repositoryElsewhere: await facts.repositoryElsewhere(p).catch(() => null) }
      : {}),
    // OJ-01: other projects here on the same repository or folder (made before the rule).
    ...(facts?.sharesRepositoryWith
      ? { sharesRepositoryWith: await facts.sharesRepositoryWith(p).catch(() => null) }
      : {}),
    joinedInto: joined,
    includesWorkOf: includes,
    // W8h-st2-typedbudget: the daemon's rate, for a CHF amount typed for one of its tasks.
    rate: money(1_000_000, chfPerUsd),
  };
}

/**
 * OJ-06: where a project closed into another went ('Joined into "Site" on 9 Nov.'), the kept
 * project's name as it is now and the day in the person's time zone; null for any other project.
 */
async function joinedIntoView(
  store: StateStore,
  p: ProjectRow,
  humanId: string,
): Promise<ProjectCard["joinedInto"]> {
  const into = joinedIntoOf(p);
  if (!into) return null;
  const kept = await store.project.get(into.project).catch(() => undefined);
  const zone = (await store.human.get(humanId).catch(() => undefined))?.timezone ?? null;
  const name = kept?.name ?? into.name;
  return {
    projectId: into.project,
    name,
    at: into.at,
    text: joinedIntoSentence({ ...into, name }, zone),
  };
}

/** OJ-06: the kept project's 'Includes the work of "Kite club".', each closed project by name. */
async function includesWorkView(
  store: StateStore,
  p: ProjectRow,
): Promise<ProjectCard["includesWorkOf"]> {
  if (p.status === "archived") return null;
  const projects: { id: string; name: string }[] = [];
  for (const id of joinedFromOf(p)) {
    const row = await store.project.get(id).catch(() => undefined);
    if (row && joinedIntoOf(row)?.project === p.id) projects.push({ id: row.id, name: row.name });
  }
  if (!projects.length) return null;
  return { text: includesWorkSentence(projects.map((x) => x.name)), projects };
}

export function milestoneView(m: MilestoneRow): MilestoneView {
  return {
    id: m.id,
    projectId: m.project_id,
    name: m.name,
    successCriteria: m.success_criteria,
    targetDate: m.target_date,
    status: m.status,
    orderIndex: m.order_index,
    reason: m.reason,
    authorAgent: m.author_agent,
    authorHuman: m.author_human,
    createdAt: m.created_at,
    updatedAt: m.updated_at,
    version: m.version,
  };
}

/** `mergedSinceWords` over the store's merge records of the session's handoff. */
async function mergedSinceLine(store: StateStore, handoff: unknown): Promise<string[]> {
  const merges = (handoff as { merges?: unknown } | null)?.merges;
  if (!Array.isArray(merges)) return [];
  const records = new Map<string, SinceMergeRecord>();
  for (const m of merges as { task_id?: unknown; status?: unknown }[]) {
    if (typeof m?.task_id !== "string" || m.status === "merged") continue;
    const record = await store.mergeRecord.forTask(m.task_id).catch(() => undefined);
    if (record) records.set(m.task_id, record);
  }
  return mergedSinceWords(handoff, (id) => records.get(id));
}

/** L4-github-125: the Last result's line of a project closed into another. */
export function tasksWentOnLine(kept: string): string {
  return `Its tasks went on in "${kept.replace(/\s+/g, " ").trim()}".`;
}

/**
 * L4-github-125: a stored result without its "… is ready to continue." sentence (its tasks moved
 * to the kept project): written at the session's end, untrue once Make one project moved them.
 * U-111: nor its "… keeps its work …; your next Start reviews it …" sentence.
 * L4e-left-8 (l4-github-carried): nor its "Left 5 reviewed pull requests for you to merge." or
 * "... merge by themselves once their checks pass.": the join moved those pull requests too (they
 * wait on the kept project's Overview), and "Its tasks went on in ..." says where.
 */
export function withoutReadyClause(text: string): string {
  return text
    .split("\n")
    .map((line) =>
      line
        .replace(/(?:^|\s)[^.]*\b(?:is|are) ready to continue\.(?=\s|$)/g, "")
        // U-111 (W8j-lce-stopkept-words): nor its "... keeps its work ...; your next Start
        // reviews it without running it again." (`keptHereSentence`): the next Start is the kept
        // project's now.
        .replace(
          /(?:^|\s)[^.]*\b(?:keeps its|keep their) work [^;.]*; your next Start reviews (?:it|them) without running (?:it|them) again\.(?=\s|$)/g,
          "",
        )
        // w8i-redo-minor-a (W8h-wr7-gistscope): "This session left ..." since; "Left ..." before.
        .replace(
          /(?:^|\s)(?:This session left|Left) \d+ reviewed pull requests? for you to merge\.(?=\s|$)/g,
          "",
        )
        .replace(
          /(?:^|\s)\d+ reviewed pull requests? merges? by (?:itself|themselves) once (?:its|their) checks pass\.(?=\s|$)/g,
          "",
        )
        .replace(/\s{2,}/g, " ")
        .trim(),
    )
    .filter((line) => line.length > 0)
    .join("\n");
}

export async function projectSummary(
  store: StateStore,
  projectId: string,
  chfPerUsd: number,
  facts?: Pick<ProjectCardFacts, "sandboxReady" | "heldByOthers" | "heldWhy" | "moneyLine"> & {
    /**
     * w8f-start-money (W8e-left-9), fixup: a kept start the month's cap refused at its time, in
     * words computed when shown (server.ts `missedWordsOf`); said first in Next.
     */
    startMissedNext?: string | null;
    /**
     * fixup-w8g-start-tail (review blocking 1): this install's device, so Next and the Last
     * result say a pull request the person's other computer kept opens at a Start there.
     */
    here?: { deviceId: string | null } | undefined;
  },
): Promise<ProjectSummary> {
  const p = await store.project.mustGet(projectId);
  const s = p.summary_cache as {
    last_session?: {
      id: string;
      ended_at: string | null;
      summary: string;
      stop_reason: string;
      outcome?: LastSessionOutcome;
    };
    next_steps?: string[];
    open_questions?: number;
  };
  const spend = await store.costLedger.sum({ projectId: p.id });
  const next = s.next_steps ?? [];
  // C3-left-8: the last result's "then your session goes on" follows what is kept now (after
  // Cancel: "then it runs at your next Start."), here and in Read aloud, as on its session page.
  const lastSummary = s.last_session
    ? await resultAfterWait(
        store,
        p.id,
        s.last_session.ended_at ?? null,
        s.last_session.summary,
        facts?.here,
      ).catch(() => s.last_session?.summary ?? "")
    : "";
  const shownCache =
    s.last_session && lastSummary !== s.last_session.summary
      ? { ...s, last_session: { ...s.last_session, summary: lastSummary } }
      : s;
  // One text for the screen's "Read aloud" and for the `summary.speak` command (spec A.6).
  const spoken = spokenProjectSummary(
    { ...p, summary_cache: shownCache as typeof p.summary_cache },
    spend.usd_micro,
    // SK-hv-17: the CHF booked, as the header says it (before: the USD at today's rate).
    bookedRate(spend, chfPerUsd),
  );
  // Design §3.4 "Next", computed when shown (§5 rule 4): the open tasks in run order, each
  // with its status in words, at most three, then "and N more".
  const tasks = await store.task.list({ project_id: p.id } as never, { limit: 2000 });
  const ctx = {
    ...(await loadTaskDisplayContext(store, tasks, facts?.sandboxReady ?? null, facts?.here)),
    // R0-16 (U-116): ready tasks past an 80% line wait, as their rows say.
    moneyLine: (await facts?.moneyLine?.(p.id).catch(() => null)) ?? null,
  };
  const held = facts?.heldByOthers?.(p.id, tasks) ?? new Map<string, string>();
  const heldWhy = facts?.heldWhy?.(p.id, tasks) ?? new Map<string, HeldByOther>();
  const nextLines = overviewNext(
    runOrder(tasks).map((task) => ({
      task,
      display: taskDisplay(task, ctx),
      heldBy: held.get(task.id) ?? null,
      heldWhy: heldWhy.get(task.id) ?? null,
    })),
  );
  // Design §3.4 "Your files": the files the last session changed. w8i-redo-words (W8h-st2-polish):
  // not a task's whose work kept here for GitHub is gone (that change is nowhere any more; its
  // row says so and Redo does it again). Before, "Changed by the last session: offline.md".
  const changedFiles: string[] = [];
  const keptGone = new Set(tasks.filter((t) => t.reason === PR_KEPT_GONE_REASON).map((t) => t.id));
  if (s.last_session?.id) {
    for (const e of await store.event.list(s.last_session.id, 0, 10_000)) {
      if (e.type !== TASK_FILES_EVENT) continue;
      const of = (e.payload as { taskId?: unknown }).taskId;
      if (typeof of === "string" && keptGone.has(of)) continue;
      const files = (e.payload as { files?: unknown }).files;
      if (Array.isArray(files))
        for (const f of files)
          if (typeof f === "string" && !changedFiles.includes(f)) changedFiles.push(f);
    }
  }
  // What became of the tasks the session left waiting for the person (C-54, design §5 rule 4):
  // the summary is the record of the end ("… needs your decision (Inbox)"); once such a task
  // moved on (its card answered, Mark done anyway, a cancel), one line says what it is now.
  const lastRow = s.last_session?.id ? await store.session.get(s.last_session.id) : undefined;
  // L4-github-125: a project closed into another: its tasks went on there, so its last result
  // offers none of them as ready here (design section 5 rule 4).
  const joinedTo = joinedIntoOf(p);
  const keptName = joinedTo
    ? ((await store.project.get(joinedTo.project))?.name ?? joinedTo.name ?? "")
    : "";
  // L4-money-214: a task the person paused while it ran is said by the result ('You paused "X";
  // nothing else ran.'); while it is still theirs no "Since then" line says it again.
  const pausedByYou = new Set(
    (outcomeOfHandoff(lastRow?.handoff)?.pausedByYou ?? []).map((t) => t.id),
  );
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const movedOn = blockedTaskIds(lastRow?.handoff).filter((id) => {
    const t = byId.get(id);
    return !(pausedByYou.has(id) && t && isPausedByPerson(t, false));
  });
  const since = lastRow
    ? [
        ...sinceLines(movedOn, byId, (t) => taskDisplay(t, ctx)),
        // merge-in-app: the pull requests the session left open that are merged now (by the
        // person's Merge, the retry, or on GitHub); the result still says it left them.
        ...(await mergedSinceLine(store, lastRow.handoff)),
      ]
    : [];
  // One figure per session (d1109-sessions, ADR 0116): the result's cost sentence reads the
  // ledger's sum for the session when shown, as the session page and the Sessions list do; the
  // stored text is never rewritten.
  const lastSpend = lastRow
    ? (await sessionSpends(store, [lastRow.id])).get(lastRow.id)
    : undefined;
  const lastTextNow = s.last_session
    ? resultTextNow(
        lastSummary,
        s.last_session.outcome ?? outcomeOfHandoff(lastRow?.handoff),
        lastRow ? spentOf(lastSpend, lastRow, chfPerUsd).chfMicro : 0,
      )
    : "";
  const lastText = joinedTo ? withoutReadyClause(lastTextNow) : lastTextNow;
  if (joinedTo && keptName && s.last_session) since.unshift(tasksWentOnLine(keptName));
  // w8i-carried-minor (W8i-wnc-waitfield): the wait sentence the shown result holds while the
  // session waits to go on (the outcome's own text), for the Overview to point at Working now.
  const shownLast = lastRow ? lastText : lastSummary;
  const waitText = (
    s.last_session?.outcome ?? outcomeOfHandoff(lastRow?.handoff)
  )?.credentialWait?.trim();
  const waitsToGoOn =
    waitText?.endsWith("; then your session goes on.") && shownLast.includes(waitText)
      ? waitText
      : null;
  const shownNext = facts?.startMissedNext ? [facts.startMissedNext, ...nextLines] : nextLines;
  return {
    goal: p.goal,
    stage: p.stage,
    lastSession: s.last_session
      ? {
          id: s.last_session.id,
          endedAt: s.last_session.ended_at,
          // w8i-redo-words (W8h-wr7-oneplace): a waiting pull request is said once, in Next.
          summary: lastResultBesideNext(shownLast, shownNext),
          stopReason: s.last_session.stop_reason,
          changedFiles,
          ...(since.length ? { since } : {}),
          ...(waitsToGoOn ? { waitsToGoOn } : {}),
        }
      : null,
    nextSteps: joinedTo ? [] : next,
    // w8f-start-money (W8e-left-9): a kept start the month's cap refused at its time, first.
    next: shownNext,
    openQuestions: s.open_questions ?? 0,
    // sk-carried-nc (W8j-mg4-loglines): the CHF booked, never the USD at today's rate.
    spend: bookedMoney(spend, chfPerUsd),
    spoken,
    // The Overview's "All 3 sessions" (d1109-sessions): the Sessions list's own count.
    sessionCount: await store.session.listedCountForProject(p.id),
  };
}

/**
 * A task as the UI shows it. `cap` is what a run of the task stops at (U-042): what is left of
 * the task's own budget, else the per-run limit of its specialist (`specialistLimit`: the
 * registry's `max_budget_usd` in micro-USD; the planner's default "coder" when the task names
 * none). Without a budget and without a known specialist, `capSource` is "unknown".
 */
export function taskView(
  t: TaskRow,
  chfPerUsd: number,
  specialistLimit?: (name: string) => number | undefined,
  /**
   * The status in words (`taskDisplay`) and the place in the run order, when known; `spentUsdMicro`:
   * what the cost ledger holds for the task, reviews included (W15-20), else its `actual`.
   */
  extra: {
    display?: TaskDisplay;
    runOrder?: number;
    check?: TaskCheck | null;
    spentUsdMicro?: number;
    /** sk-carried-nc (W8j-mg4-loglines): the CHF the ledger booked for it (each entry's own). */
    spentChfMicro?: number;
    /** W8b-left-14: what a task made ready meets now (`preparedExplain`). */
    readyClause?: string;
  } = {},
): TaskView {
  const limit = specialistLimit?.(t.specialist ?? "coder");
  const cap = t.budget_usd_micro > 0 || limit !== undefined ? runCapOf(t, limit ?? 0) : null;
  // d1109-selftasks-chat (SC-8): what the agent did to the task, for the drawer.
  const agentChange = agentChangeLine(t.reason);
  return {
    id: t.id,
    projectId: t.project_id,
    milestoneId: t.milestone_id,
    title: t.title,
    outcome: t.outcome,
    acceptanceCriteria: t.acceptance_criteria,
    riskTier: t.risk_tier as 0 | 1 | 2 | 3,
    status: t.status,
    // The level, never the stored number (U-041); old rows read as theirs.
    priority: priorityLevel(t.priority),
    claimedBy: t.claimed_by,
    claimExpires: t.claim_expires,
    dependsOn: t.depends_on,
    // w8j-chf-budgets (W8j-chf-task): the CHF set, and the USD it allows at the day's rate.
    budget: budgetAt(t, chfPerUsd),
    estimate: money(t.est_cost_usd_micro, chfPerUsd),
    actual: money(t.actual_cost_usd_micro, chfPerUsd),
    spent:
      extra.spentUsdMicro !== undefined && extra.spentChfMicro !== undefined
        ? { usdMicro: extra.spentUsdMicro, chfMicro: extra.spentChfMicro }
        : money(extra.spentUsdMicro ?? t.actual_cost_usd_micro, chfPerUsd),
    cap: money(cap?.usdMicro ?? 0, chfPerUsd),
    capSource: cap?.source ?? "unknown",
    specialist: t.specialist,
    attempt: t.attempt,
    prUrl: t.pr_url,
    branch: t.branch,
    reason: t.reason,
    updatedAt: t.updated_at,
    version: t.version,
    ...(extra.display ? { display: extra.display } : {}),
    ...(extra.runOrder !== undefined ? { runOrder: extra.runOrder } : {}),
    ...(extra.check !== undefined ? { check: extra.check } : {}),
    ...(agentChange ? { agentChange } : {}),
    ...(extra.readyClause ? { readyClause: extra.readyClause } : {}),
  };
}

export function runView(
  r: RunRow,
  chfPerUsd: number,
  task?: TaskRow,
  verdict?: { id: string; verdict: string } | null,
): RunView {
  return {
    id: r.id,
    taskId: r.task_id,
    taskTitle: task?.title ?? null,
    sessionId: r.session_id,
    specialist: r.specialist,
    model: r.model,
    provider: r.provider,
    effort: r.effort,
    promptVersion: r.prompt_version,
    billingSourceId: r.billing_source_id,
    tokensIn: r.tokens_in,
    tokensOut: r.tokens_out,
    cost: money(r.cost_usd_micro, chfPerUsd),
    ttftMs: r.ttft_ms,
    durationMs: r.duration_ms,
    outcome: r.outcome,
    verdict: verdict?.verdict ?? null,
    reviewId: verdict?.id ?? null,
    prUrl: task?.pr_url ?? null,
    createdAt: r.created_at,
  };
}

/**
 * How many of the tasks a session left waiting for the person (`handoff.blocked`) still wait
 * now (L-21): a task the person answered, retried or merged since does not ("Ended: 1 task
 * needs you" stayed on the page after the retry and the merge).
 */
export async function stillBlocked(store: StateStore, handoff: unknown): Promise<EndedWaits> {
  const ids = blockedTaskIds(handoff);
  // W15B-10: a task the session left paused at a budget is said as paused (the log's end line
  // "Session over: 2 paused."), not as needing the person, while it still waits on its card.
  const pausedIds = new Set(
    Array.isArray((handoff as { paused?: unknown } | null)?.paused)
      ? ((handoff as { paused: unknown[] }).paused.filter((x) => typeof x === "string") as string[])
      : [],
  );
  // L4-money-214: a task the person paused while it ran waits on nobody while it is still theirs.
  const pausedByYou = new Set((outcomeOfHandoff(handoff)?.pausedByYou ?? []).map((t) => t.id));
  // fixup-w8-l4-leftovers (L4i-left-31): of the paused ones, a done task whose review waits for
  // room is said as its row says it ("1 review waits for room"), never "paused" (before: the
  // session page's badge read "Ended: 1 paused" beside the row's "Done; its review waits ...").
  const reviewIds = reviewWaitIds(handoff);
  const out: EndedWaits = { needYou: 0, paused: 0 };
  let reviewWaits = 0;
  for (const id of new Set(ids)) {
    const t = await store.task.get(id);
    if (!t || (t.status !== "needs_human" && t.status !== "failed")) continue;
    if (pausedByYou.has(id) && isPausedByPerson(t, false)) continue;
    if (pausedIds.has(id) && t.status === "needs_human") {
      if (reviewIds.has(id)) reviewWaits += 1;
      else out.paused += 1;
    } else out.needYou += 1;
  }
  return reviewWaits ? { ...out, reviewWaits } : out;
}

export function sessionView(
  s: SessionRow,
  agentName: string,
  chfPerUsd: number,
  current: SessionView["currentTask"] = null,
  /** The tasks it left waiting that still wait now (`stillBlocked`); absent: as it left them. */
  blockedNow?: number | EndedWaits,
  /**
   * d1109-sessions (ADR 0116): the ledger's sum for the session (`sessionSpends`), its one
   * figure, read when shown; and, for a planning call, what became of its plan
   * (`planningFactsOf`). Absent: the row's own counter, and the planning words from its status.
   */
  extra: { spend?: SessionSpend; planning?: PlanningFacts } = {},
): SessionView {
  const spent = spentOf(extra.spend, s, chfPerUsd);
  const planning = isIntakeSession(s);
  const planningFacts: PlanningFacts =
    extra.planning ??
    (["planned", "running", "paused"].includes(s.status)
      ? { state: "drafting" }
      : s.status === "completed"
        ? { state: "drafted" }
        : { state: "failed" });
  return {
    id: s.id,
    agentId: s.agent_id,
    agentName,
    projectId: s.project_id,
    trigger: s.trigger,
    status: s.status,
    startedAt: s.started_at,
    endedAt: s.ended_at,
    budgetCap: sessionCapMoney(s, chfPerUsd),
    spent,
    stepCap: s.step_cap,
    steps: s.steps,
    currentTask: current,
    // A planning call's row says what became of its plan, never "intake: Quote page
    // (completed)"; a session's result reads its cost sentence from the ledger's sum now.
    // w8i-redo-minor-a (W8i-fd-requestid): a summary stored with an id in it (the session
    // review's correction wrote "(request <id>)" before) reads without it (design section 5).
    summary: planning
      ? planningGist(planningFacts)
      : withoutIds(resultTextNow(s.summary, outcomeOfHandoff(s.handoff), spent.chfMicro)),
    handoff: s.handoff,
    runner: s.runner,
    // How it ended, in words (session-engine, design §3.7).
    stopReason: stopReasonOfHandoff(s.handoff),
    // "Ended: 1 task needs you" when it finished with tasks waiting for the person.
    statusText: planning
      ? planningStatusText(s.status)
      : endedStatusText(
          s.status,
          // w8h-words-redo (W8g-sm2-badge): a Start that only waited for GitHub reads "Ended".
          endWordsReasonOfHandoff(s.handoff),
          blockedNow ?? blockedOfHandoff(s.handoff),
          // fixup-w8-l4-leftovers (L4i-left-28): "Stopped at" only when it spent all of it.
          outerLimitPassedOfHandoff(s.handoff),
        ),
    ...(planning ? { planning: true } : {}),
  };
}

/**
 * The views of a session's events, in order. A line about a task names it (design §5 rule 3):
 * events written before they carried the task's title and specialist (`task.finished`,
 * `critic.verdict` from before the core-experience round) take them from the task's
 * `task.started` line in the same log.
 */
export function eventViews(
  rows: readonly EventRow[],
  chfPerUsd: number,
  reviewed: ReadonlyMap<string, number> = reviewCostsOf(rows),
): EventView[] {
  const named = new Map<string, { title: string; specialist: string }>();
  return rows.map((e) => {
    const p = (e.payload ?? {}) as Record<string, unknown>;
    const taskId = typeof p.taskId === "string" ? p.taskId : null;
    if (e.type === "task.started" && taskId && typeof p.title === "string")
      named.set(taskId, {
        title: p.title,
        specialist: typeof p.specialist === "string" ? p.specialist : "",
      });
    const known = taskId ? named.get(taskId) : undefined;
    if (!known || (typeof p.title === "string" && (p.specialist || e.type !== "task.finished")))
      return eventView(e, chfPerUsd, reviewed);
    const filled = {
      ...p,
      title: typeof p.title === "string" ? p.title : known.title,
      ...(e.type === "task.finished" && !p.specialist && known.specialist
        ? { specialist: known.specialist }
        : {}),
    };
    const text = describeEvent(e.type, filled, chfPerUsd);
    const {
      costQuote: _own,
      costQuoteAt: _at,
      costQuoteMost: _most,
      ...view
    } = eventView(e, chfPerUsd, reviewed);
    const quote = costQuoteOf(
      e.type,
      filled,
      e.cost_usd_micro,
      chfOf(e.cost_usd_micro, chfPerUsd),
      text,
    );
    return { ...view, text, ...(quote ?? {}) };
  });
}

/**
 * w8j-plain-words (W8j-mg3-startedline): a `session.started` event an earlier version wrote
 * carries only the USD of the session's budget, so its line turned that USD into CHF at the day's
 * rate ("CHF 10.94" at 1.25 for a CHF 7.00 session started at 0.80) while the meter beside it read
 * the row's CHF. Its session's row holds the CHF set (migration 0013 fills it, and a session's cap
 * never changes after its start), so such an event reads that CHF. An event that names its CHF,
 * and a row without one, read as before.
 */
export function withStartedChf(
  rows: readonly EventRow[],
  capChfMicro: number | null | undefined,
): EventRow[] {
  if (!(typeof capChfMicro === "number" && capChfMicro > 0)) return [...rows];
  return rows.map((e) => {
    if (e.type !== "session.started") return e;
    const p = (e.payload ?? {}) as Record<string, unknown>;
    if (typeof p.budgetCapChfMicro === "number" && p.budgetCapChfMicro > 0) return e;
    return { ...e, payload: { ...p, budgetCapChfMicro: capChfMicro } as EventRow["payload"] };
  });
}

/**
 * fixup live-early (B2): what each review of the session cost, by review id, from its own line
 * (`critic.review`, "Critic review of the work … CHF x."). A line that names the same review
 * shows under Details only what is beyond it (`detailCostUsdMicro`).
 */
export function reviewCostsOf(rows: readonly EventRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of rows) {
    const id = e.type === "critic.review" ? reviewIdOf(e.payload) : null;
    if (id) out.set(id, e.cost_usd_micro);
  }
  return out;
}

/**
 * Whether a line of `rows` names a review whose own line is not in `known` (a page of the log
 * read after that line, or a stream that began after it): the reader then reads the session's
 * review lines (`critic.review`) before it builds the views.
 */
export function namesUnreadReview(
  rows: readonly EventRow[],
  known: ReadonlyMap<string, number>,
): boolean {
  return rows.some((e) => {
    if (e.type === "critic.review" || !(e.cost_usd_micro > 0)) return false;
    const id = reviewIdOf(e.payload);
    return id !== null && !known.has(id);
  });
}

/**
 * One line of a session's log. `reviewed` (the session's review costs by review id,
 * `reviewCostsOf`) gives a line that names a review its Details figure (`detailCost`).
 */
export function eventView(
  e: EventRow,
  chfPerUsd: number,
  reviewed?: ReadonlyMap<string, number>,
): EventView {
  const payload = (e.payload ?? {}) as Record<string, unknown>;
  const lineUsdMicro = lineCostUsdMicro(e.type, payload, e.cost_usd_micro);
  const detailUsdMicro = detailCostUsdMicro(e.type, payload, e.cost_usd_micro, reviewed);
  const text = describeEvent(e.type, payload, chfPerUsd);
  // fixup2 live-early (N5): the words the text says the line's own cost in, which the session
  // page says its part of the spend in, and where it starts (`costQuoteOf`).
  const quote = costQuoteOf(
    e.type,
    payload,
    e.cost_usd_micro,
    chfOf(e.cost_usd_micro, chfPerUsd),
    text,
  );
  const level: EventView["level"] = /error|failed/.test(e.type)
    ? "error"
    : /escalat/.test(e.type) || payload.escalation
      ? "escalation"
      : /warning|skipped|paused|killed|budget|plan_filed|fallback/.test(e.type) ||
          typeof payload.warning === "string"
        ? "warning"
        : "info";
  return {
    id: e.id,
    sessionId: e.session_id,
    seq: e.seq,
    type: e.type,
    text,
    payload: e.payload,
    cost: money(e.cost_usd_micro, chfPerUsd),
    ...(quote ?? {}),
    ...(lineUsdMicro !== e.cost_usd_micro ? { lineCost: money(lineUsdMicro, chfPerUsd) } : {}),
    ...(detailUsdMicro !== e.cost_usd_micro
      ? { detailCost: money(detailUsdMicro, chfPerUsd) }
      : {}),
    // w8f-own-devices (W8e-left-34): a session's end the restart wrote reads when it ended (the
    // last moment it worked), not when the restart wrote the line.
    at:
      e.type === "session.ended" && typeof payload.endedAt === "string"
        ? payload.endedAt
        : e.created_at,
    level,
    audience: eventAudience(e.type, payload),
  };
}

/**
 * The session log's sentence for an event (spec K.3; design §3.7, §5): plain words, money in
 * CHF at `chfPerUsd` (U-074). A person-level event (`eventAudience`) reads the way a person
 * follows a session (`personLine`); the rest are worded here or by `moreEventLines`
 * (`event-lines.ts`) for Details, and an unknown type by `fallbackLine`: never raw JSON, never
 * "(s)", never a notification channel that was not set up.
 */
export function describeEvent(
  type: string,
  p: Record<string, unknown>,
  chfPerUsd: number = DEFAULT_CHF_PER_USD,
): string {
  // Whatever a line quotes (a warning, a reason the runner wrote) is read without ids and
  // with plurals as the number says.
  return plainPlurals(withoutIds(lineOf(type, p, chfPerUsd)));
}

/** A clause as a sentence of its own: a capital first, a full stop last (W15-60). */
function sentenceOf(text: string): string {
  const t = text.trim().replace(/[.\s]+$/, "");
  return t ? `${t.charAt(0).toUpperCase()}${t.slice(1)}.` : "";
}

function lineOf(type: string, p: Record<string, unknown>, chfPerUsd: number): string {
  if (eventAudience(type, p) === "person") {
    const line = personLine(type, p, chfPerUsd);
    if (line) return line;
  }
  const s = (k: string) => (typeof p[k] === "string" ? (p[k] as string) : "");
  const n = (k: string) => (typeof p[k] === "number" ? (p[k] as number) : 0);
  const chf = (k: string) => chfOf(n(k), chfPerUsd);
  const count = (k: string, one: string, many = `${one}s`) => `${n(k)} ${n(k) === 1 ? one : many}`;
  switch (type) {
    case "session.started":
      return `Session started (${s("trigger")}), budget ${startedCapChf(p, chfPerUsd)}, ${n("stepCap")} steps, autonomy ${autonomyWords(n("autonomy"))}.`;
    case "session.brief":
      return `State brief ready: ${n("unread")} unread, ${count("ready", "ready task")}${Array.isArray(p.warnings) && p.warnings.length ? `, warnings: ${(p.warnings as string[]).join("; ")}` : ""}.`;
    case "session.planned": {
      // W15-60: the plan's summary is a sentence of its own, with a capital (before: "Plan: 1
      // task, about CHF 0.02. the first session you approved...").
      const summary = s("summary") ? ` ${sentenceOf(cutAtWord(plainLine(s("summary")), 120))}` : "";
      // D4 (d1109-oversize-start): the task larger than the work budget the session takes after
      // the work that fits, with what is left (or, alone, until that budget is used).
      const big = (p.oversized ?? null) as Record<string, unknown> | null;
      if (big && typeof big.title === "string") {
        const est = typeof big.estimateUsdMicro === "number" ? big.estimateUsdMicro : 0;
        const larger = `"${big.title}" (${aboutWords(chfOf(est, chfPerUsd), est)}), larger than this session's work budget`;
        if (n("items") === 0)
          return `Plan: ${larger}: it works until that budget is used.${summary}`;
        return `Plan: ${count("items", "task")}, ${aboutWords(chf("estimateUsdMicro"), n("estimateUsdMicro"))}, then ${larger}, with what is left.${summary}`;
      }
      // l4-money-pause, run L4 (L4-github-110): with the promise's line after it, the session's
      // size is said there, once; this line says how the tasks were chosen.
      const how = sentenceOf(cutAtWord(plainLine(s("summary")), 120));
      if (n("promised") > 0 && how) return `Plan: ${how.charAt(0).toLowerCase()}${how.slice(1)}`;
      return `Plan: ${count("items", "task")}, ${aboutWords(chf("estimateUsdMicro"), n("estimateUsdMicro"))}.${summary}`;
    }
    case "session.paused":
      return `Paused: ${s("reason")}.`;
    case "session.plan_filed":
      return `Plan filed for your approval in the Inbox (${count("items", "task")})${p.changed ? "; it changed since the plan you approved, nothing ran" : ""}.`;
    case "session.plan_approved":
      return `Running the plan you approved (${count("items", "task")}).`;
    case "task.started":
      // W15-60: a retry's start (a detail) reads as a first attempt's does: "The coder started
      // "X" (about CHF 0.02)." (before: 'Started "X" with coder (about ...)', the registry key).
      return (
        personLine(type, { ...p, again: false }, chfPerUsd) ??
        `Started "${s("title")}" (${aboutWords(chf("estimateUsdMicro"), n("estimateUsdMicro"))}).`
      );
    case "task.finished":
      // W15-60: a run the person's stop ended (a detail: their stop's own line says it) reads
      // "Stopped by you during ...", never "killed ... run stopped by its caller"; every other
      // outcome as the person's line, never the report's text ("Summary: ...").
      if (s("outcome") === "killed")
        return `Stopped by you during "${s("title") || "the task"}"${n("costUsdMicro") > 0 ? ` (${moneyWords(chf("costUsdMicro"), n("costUsdMicro"))})` : ""}.`;
      return (
        personLine(type, p, chfPerUsd) ??
        `Finished "${s("title") || "the task"}" (${moneyWords(chf("costUsdMicro"), n("costUsdMicro"))}).`
      );
    case "task.claims_released":
      return `Put ${count("count", "task")} back to ready: their claim had lapsed or no agent held it.`;
    // w8-own-devices (W8-own-4): another of the person's runtimes took the task over.
    case "task.claim_lost":
      return (
        s("line") ||
        "Stopped a task another of your devices took over. Nothing was moved or pushed."
      );
    case "task.skipped":
      // w8-status-read (W8-read-2, -7): a task left to another Forerunner carries its own line
      // (built from the parsed announcement: titles quoted, a login as the name).
      // w8f-feed-nc (W8e-left-6, -43): a task that waits for another Forerunner's pull request.
      if (LEFT_TO_OTHERS_REASONS.has(s("reason")) && s("line")) return s("line");
      return `Skipped a task: ${skipReason(s("reason"))}.`;
    // w8-status-read (W8-read-5, D-W8-7): GitHub's status read, not read, a heads-up, flagged text.
    case "github.status_read":
    case "github.status_unread":
    case "github.heads_up":
    case "github.flagged":
      return s("line") || "Read the status issue on GitHub.";
    // w8g-github-work (W8f-left-1): its own line, built from the task's title.
    case "github.waits":
      return s("line") || "A task waits for GitHub to answer.";
    // L4-github-110: the notes are given now, in the session that uses them (before: "Gave 1 note
    // for the next session to ..." at the start of the very session that ran the task).
    case "task.notes":
      return `Gave ${count("count", "note")} to "${s("title")}".`;
    case "inbox.message":
      // A name, never an id (U-074): the runner adds `fromName`; older rows say "another agent".
      return `Read a ${s("type") || "new"} message from ${s("fromName") || "another agent"}.`;
    case "session.error":
      return `Error: ${s("code")} ${s("message")}`;
    case "session.ended":
      // The summary's six categories (U-072); `needsHuman` is absent on events before it.
      return `Session ended: ${s("status")} (${s("stopReason").replace(/_/g, " ")}), spent ${moneyWords(chf("spentUsdMicro"), n("spentUsdMicro"))}: ${countsList(
        {
          done: n("completed"),
          failed: n("failed"),
          needsYou: n("needsHuman"),
          sentBack: n("retried"),
          inReview: n("inReview"),
          notStarted: n("skipped"),
        },
      )}.`;
    case "chat.human":
      return `You: ${s("text")}`;
    case "chat.reply":
      return `Agent: ${s("text")}`;
    case "chat.confirmed":
      return `Confirmed "${s("words")}": ${Array.isArray(p.commands) ? (p.commands as string[]).join(", ") : ""} (${s("status")}).`;
    case "chat.cancelled":
      return `Cancelled "${s("words")}".`;
    case "change":
      return s("sentence");
    case "critic.review_started":
      return `The critic started ${reviewLevel(n("tier"))} (attempt ${n("attempt") + 1}).`;
    case "critic.verdict":
      return `Critic: ${verdictWords(s("verdict"))} (grade ${n("grade")}, ${count("findings", "finding")}, ${n("openFindings")} open): ${criticNext(s("decision"), s("retry"), s("nextTier"))}. ${cutAtWord(plainLine(s("summary")), 200)}`;
    case "critic.review_failed":
      return `Critic review failed: ${s("warning")}`;
    case "critic.session_review_metrics": {
      const m = (p.metrics ?? {}) as Record<string, unknown>;
      const k = (key: string) => (typeof m[key] === "number" ? (m[key] as number) : 0);
      // l4-chat-carried (SC-13): plan tasks split or dropped as a duplicate while the session ran
      // are out of the count and said apart; when they were all the plan, only that is said
      // (before: "0 of 0 planned tasks done"). A review written before the count reads as before.
      const replaced = k("replacedTasks");
      const done =
        replaced > 0 && k("plannedTasks") === 0
          ? `${replaced} planned ${replaced === 1 ? "task" : "tasks"} replaced`
          : `${k("plannedDoneTasks")} of ${k("plannedTasks")} planned ${k("plannedTasks") === 1 ? "task" : "tasks"} done${replaced > 0 ? `, ${replaced} replaced` : ""}`;
      const money = (key: string) => moneyWords(chfOf(k(key), chfPerUsd), k(key));
      // A01 with W8f-left-24: the estimate as the start line says it, its tasks' figures cut to
      // whole centimes and added up (`rowsTotal`); metrics written before read their sum cut.
      const rows = Array.isArray(m.estimateRowsUsdMicro)
        ? (m.estimateRowsUsdMicro as unknown[]).filter(
            (x): x is number => typeof x === "number" && Number.isFinite(x),
          )
        : null;
      const estimateWords = rows
        ? moneyWords(
            formatChf(
              rowsTotal(rows.map((u) => usdToChfMicro(Math.max(0, Math.round(u)), chfPerUsd))),
            ),
            k("estimateUsdMicro"),
          )
        : money("estimateUsdMicro");
      // A01 (W8j-lce-reviewround): the parts of what the session spent are shares of one total,
      // cut as the log's shares are (`centShares`), so they add up to the header's figure; before,
      // each was rounded on its own and the line could say a centime more than the session spent.
      const parts = (keys: readonly string[]) => {
        const shares = centShares(keys.map((key) => Math.round(k(key) * chfPerUsd)));
        return keys.map((key, i) => moneyWords(formatChf(shares[i] ?? 0), k(key)));
      };
      // W15B-19: the work against the estimate, the reviews named apart (the estimate is the
      // work's: W15-18). Before: "CHF 0.10 spent of a CHF 0.23 estimate", reviews included.
      // d1116-budget-all (BA-8): a plan whose estimates hold the reviews: one figure, the
      // planned tasks' whole cost, against it; the session's own checks named apart. Metrics
      // written before read as written.
      if (m.counts === "all" && typeof m.tasksUsdMicro === "number") {
        const [tasks, other] = parts(["tasksUsdMicro", "otherUsdMicro"]);
        return `Session review measured: ${done}; the planned tasks cost ${tasks} against an estimate of ${estimateWords}${k("otherUsdMicro") > 0 ? `, and the session's own checks ${other}` : ""}.`;
      }
      if (typeof m.workUsdMicro === "number") {
        const [work, reviews] = parts(["workUsdMicro", "reviewsUsdMicro"]);
        return `Session review measured: ${done}; the work cost ${work} against an estimate of ${estimateWords}${k("reviewsUsdMicro") > 0 ? `, and the reviews ${reviews}` : ""}.`;
      }
      return `Session review measured: ${done}, ${money("actualUsdMicro")} spent of a ${estimateWords} estimate.`;
    }
    case "critic.session_review": {
      // L3-run-8 (live check 3): a session whose work waits only for the person says what they
      // can do; nothing was sent back (before: "sent back for changes (grade 70, 2 findings)").
      // L4-money-112 (live check 4): a session review sends nothing back in any case: it says
      // what it noted (before: "Session review: sent back for changes (grade 85, 1 finding).").
      return `Session review: ${sessionReviewWords(s("verdict"), s("waitsFor"), s("noted"))} (grade ${n("grade")}, ${count("findings", "finding")}).`;
    }
    case "task.blocked_by_findings":
      return `Cannot close the task: ${s("warning")}`;
    case "memory.loaded":
      return `Memory: ${count("lessons", "lesson")}, ${n("tokens")} of ${n("budget")} tokens.`;
    case "memory.over_budget":
    case "memory.load_failed":
    case "memory.record_failed":
      return `Memory: ${s("warning")}`;
    case "memory.recorded":
      return `Memory: recorded ${count("recorded", "lesson")} (${n("merged")} merged, ${n("rejected")} rejected).`;
    default:
      return moreEventLines(type, p, chfPerUsd) ?? fallbackLine(type, p);
  }
}

/** What happens after a verdict: the decision and, for a retry, how (U-074: no ladder words). */
function criticNext(decision: string, retry: string, nextTier: string): string {
  const how = retry && retry !== "human" ? `, ${retryWords(retry)}` : "";
  return `${decisionWords(decision)}${how}${nextTier ? ` (${nextTier})` : ""}`;
}

export function messageView(m: MessageRow, fromName: string): MessageView {
  return {
    id: m.id,
    fromAgentId: m.from_agent_id,
    fromAgentName: fromName,
    toAgentId: m.to_agent_id,
    toHumanId: m.to_human_id,
    projectId: m.project_id,
    taskId: m.task_id,
    type: m.type,
    body: m.body,
    requiresAck: m.requires_ack,
    deliveredAt: m.delivered_at,
    readAt: m.read_at,
    actedAt: m.acted_at,
    createdAt: m.created_at,
  };
}

/**
 * l4-starts-sessions (L4-money-207): the Continue a restart's Update offers (design §5: 'Your last
 * session was interrupted when Forerunner closed. "Create the page skeleton" is ready again.
 * [Continue]'). Derived from the rows, no column of its own: the Update names its project, and
 * the interrupted session is that project's newest one the restart ended (stop reason
 * `interrupted`) by the Update's time. Offered only while it can do something: a task it released
 * is still ready, its budget has something left, no session of the project works now and none
 * began since it ended (that one went on with the work, whatever it did with it). The
 * press is the person's Start that goes on with it (POST /sessions with `continues`, ADR 0118),
 * through the Start dialog.
 */
export async function crashContinueOf(
  store: StateStore,
  m: Pick<MessageRow, "type" | "project_id" | "body" | "created_at">,
  opts: { chfPerUsd: number; projectWorks: (projectId: string) => Promise<boolean> },
): Promise<MessageView["action"] | undefined> {
  if (m.type !== "info" || !m.project_id || !m.body.startsWith(INTERRUPTED_UPDATE_LEAD))
    return undefined;
  if (await opts.projectWorks(m.project_id)) return undefined;
  const sessions = await store.session.forProject(m.project_id, { orderBy: "created_at desc" });
  const at = Date.parse(m.created_at);
  const ended = sessions.find((s) => {
    const h = (s.handoff ?? {}) as { stop_reason?: unknown };
    return (
      h.stop_reason === INTERRUPTED_STOP_REASON &&
      !!s.ended_at &&
      Date.parse(s.ended_at) <= at + 60_000
    );
  });
  if (!ended) return undefined;
  // The review of run L4g (bench walk 7): once a later session of the project began (the
  // Continue's own, or a Start), that one went on with the work, so this Update offers nothing
  // more (as the session page's wait block, `waitBlockOf`): before, after Continue and Stop now
  // the same Continue came back with all of the interrupted session's budget again.
  // w8f-own-devices (W8e-left-34): an interrupted session's ended_at is when it last worked,
  // before the restart that ended it wrote this Update; a session that began after that restart
  // (this Update) went on with the work.
  const endedAt = m.created_at;
  if (sessions.some((s) => s.id !== ended.id && s.created_at > endedAt && !isIntakeSession(s)))
    return undefined;
  // A01 (W8j-mgsk-leftcent): what is left is the CHF set less the CHF booked, cut to whole
  // centimes; nothing to continue with under a centime. SK-hv-2: the one figure of the session's
  // wait block and of its continuation (`sessionLeftOf`).
  const budgetLeft = sessionLeftOf(
    ended,
    await store.costLedger.sum({ sessionId: ended.id }).catch(() => null),
    opts.chfPerUsd,
  );
  if (budgetLeft.chfMicro <= 0) return undefined;
  const released = ((ended.handoff ?? {}) as { released?: unknown }).released;
  const ids = Array.isArray(released)
    ? released.filter((x): x is string => typeof x === "string")
    : [];
  let ready = false;
  for (const id of ids) {
    const t = await store.task.get(id).catch(() => undefined);
    if (t?.status === "ready") {
      ready = true;
      break;
    }
  }
  if (!ready) return undefined;
  return {
    kind: "continue",
    label: "Continue",
    explain: `Opens Start with the rest of your last session and the ${formatChf(budgetLeft.chfMicro)} left of its budget.`,
    projectId: m.project_id,
    sessionId: ended.id,
    budgetLeft,
  };
}

/** What a request's option says on its button (`optionLabel`, `wiring/request-answers.ts`). */
export { optionLabel };

export function requestView(
  r: HumanRequestRow,
  projectName: string | null,
  taskTitle: string | null = null,
  ctx: Omit<RequestWordsContext, "projectName" | "taskTitle"> = {},
): HumanRequestView {
  // Design §3.8: the card in the person's words, read when it is shown.
  const words = requestWords(r, { ...ctx, projectName, taskTitle });
  return {
    id: r.id,
    projectId: r.project_id,
    projectName,
    taskId: r.task_id,
    taskTitle,
    sessionId: r.session_id,
    kind: r.kind,
    why: r.why,
    steps: r.steps,
    options: r.options.map(optionLabel),
    blocking: r.blocking,
    risk: r.risk,
    changeCard: r.change_card,
    status: r.status,
    answer: r.answer,
    createdAt: r.created_at,
    version: r.version,
    title: words.title,
    body: words.body,
    choices: words.choices,
    links: words.links,
    reply: words.reply,
    details: words.details,
    ...(words.openDetails ? { openDetails: true } : {}),
    ...(words.lists?.length ? { lists: words.lists } : {}),
    outcome: words.outcome,
    // d1109-run-visible (V-6): the Done line's Start.
    ...(startOfferOf(r.change_card, r.status, r.project_id) ? { startOffer: true } : {}),
    answeredAt: r.answered_at ?? null,
    followUp: words.followUp ?? null,
    // L4-money-202: the questions form's button and its line.
    ...(words.submit ? { submit: words.submit } : {}),
  };
}

/**
 * What an open card's options that prepare work meet now (d1109-starts-engine S-9): the running
 * session, the person's waiting session, the hands-off setting, Stop all and the quiet hours, as
 * `prepareWork` would meet them (the daemon's `preparedContextOf`). Absent: worded as with no
 * session running and the setting off.
 */
export type PreparedContextReader = (projectId: string) => Promise<PreparedContext>;

/**
 * What a card needs beyond its row, read now (design §5 rule 4): its project's and task's
 * names, the task's status, the tasks not done that wait on it, and for an open card what its
 * options that prepare work meet now (`prepared`, S-9).
 */
export async function requestContexts(
  store: StateStore,
  rows: readonly HumanRequestRow[],
  prepared?: PreparedContextReader,
): Promise<
  Map<
    string,
    { projectName: string | null; taskTitle: string | null } & Omit<
      RequestWordsContext,
      "projectName" | "taskTitle"
    >
  >
> {
  const projects = new Map<string, string>();
  const projectTasks = new Map<string, TaskRow[]>();
  const out = new Map<
    string,
    { projectName: string | null; taskTitle: string | null } & Omit<
      RequestWordsContext,
      "projectName" | "taskTitle"
    >
  >();
  // L-20: which projects work on a repository (the plan card's line while Approve and start
  // writes its docs pull request).
  const onRepository = new Map<string, boolean>();
  const ownFolder = new Set<string>();
  // fixup-w8-l4-leftovers-chat (W8a-left-24): what each project is linked to, for the record a
  // person-questions card's body names (kept in the app, not in the repository or the folder).
  const recordPlaces = new Map<string, RecordPlace | null>();
  // S-9: read once per project, for its open cards; l4-starts-sessions (L4-money-205): and for
  // an answered one whose line says what its answer prepared (a join is said only while a
  // session of the project runs).
  const preparedOf = new Map<string, Promise<PreparedContext>>();
  const preparedFor = async (r: HumanRequestRow): Promise<PreparedContext> => {
    const start = (r.change_card as { start?: unknown } | null)?.start;
    if (!prepared || !r.project_id || (r.status !== "open" && start !== "joined")) return {};
    let p = preparedOf.get(r.project_id);
    if (!p) {
      p = prepared(r.project_id).catch(() => ({}));
      preparedOf.set(r.project_id, p);
    }
    return p;
  };
  for (const r of rows) {
    if (r.project_id && !projects.has(r.project_id)) {
      const p = await store.project.get(r.project_id);
      projects.set(r.project_id, p?.name ?? r.project_id);
      const first = p?.repos[0]?.trim() ?? "";
      onRepository.set(r.project_id, !!first && !isAbsolute(first));
      if (first && isAbsolute(first)) ownFolder.add(r.project_id);
      recordPlaces.set(r.project_id, recordPlaceOf(p));
    }
    let tasks: TaskRow[] = [];
    if (r.task_id) {
      const task = await store.task.get(r.task_id);
      if (task && !projectTasks.has(task.project_id))
        projectTasks.set(
          task.project_id,
          await store.task.list({ project_id: task.project_id } as never, { limit: 2000 }),
        );
      tasks = task ? (projectTasks.get(task.project_id) ?? []) : [];
      const waiting = task
        ? tasks
            .filter(
              (t) =>
                t.depends_on.includes(task.id) && t.status !== "done" && t.status !== "cancelled",
            )
            .map((t) => t.title)
        : [];
      // W15-56: an open budget card names a set-aside only when its task's run wrote something.
      const budgetOpen =
        r.status === "open" &&
        (r.change_card as { key?: unknown } | null)?.key === ANSWER_CARD_KEYS.budgetStop;
      out.set(r.id, {
        projectName: r.project_id ? (projects.get(r.project_id) ?? null) : null,
        taskTitle: task?.title ?? null,
        taskStatus: task?.status ?? null,
        waiting,
        movedByYou: !!task?.author_human && !task.author_agent,
        ...(r.project_id && recordPlaces.get(r.project_id)
          ? { recordPlace: recordPlaces.get(r.project_id) ?? null }
          : {}),
        ...(budgetOpen && task ? { heldWork: await taskHeldWork(store, task) } : {}),
        ...(await preparedFor(r)),
        // w8i-words-nc (W8h-ct8-explainwaits): the card's task's own waits, read with it.
        ...(task
          ? { waitsOn: undoneDependencies(task, new Map(tasks.map((t) => [t.id, t] as const))) }
          : {}),
      });
      continue;
    }
    out.set(r.id, {
      ...(await preparedFor(r)),
      projectName: r.project_id ? (projects.get(r.project_id) ?? null) : null,
      taskTitle: null,
      ...(r.project_id && onRepository.get(r.project_id) ? { projectRepository: true } : {}),
      ...(r.project_id && ownFolder.has(r.project_id) ? { ownFolder: true } : {}),
      ...(r.status === "open"
        ? { credentialRefused: await credentialRefusedFor(store, r).catch(() => null) }
        : {}),
      ...((r.change_card as { key?: unknown } | null)?.key === CREDENTIAL_ASK_KEY
        ? { credentialAsk: await credentialAskFor(store, r).catch(() => null) }
        : {}),
    });
  }
  return out;
}

/**
 * CE-7: an ask card's facts read when it is shown: the person's time zone, whether their own
 * session waits for this stop (a continuation kept on a wait of the stopped source: it goes on
 * by itself after a Wait), and when, if their quiet hours end later than the stop.
 */
async function credentialAskFor(
  store: StateStore,
  r: HumanRequestRow,
): Promise<RequestWordsContext["credentialAsk"]> {
  const card = (r.change_card ?? {}) as {
    source_id?: unknown;
    until?: unknown;
    filed_at?: unknown;
  };
  const human = r.human_id ? await store.human.get(r.human_id) : undefined;
  const source =
    typeof card.source_id === "string" ? await store.billingSource.get(card.source_id) : undefined;
  const sessionWaits = waitingOf((source?.limits ?? {}) as Record<string, unknown>).some(
    (w) => w.kept?.by === "continuation" || w.kept?.by === "person",
  );
  const until = typeof card.until === "string" ? card.until : null;
  const filed = typeof card.filed_at === "string" ? Date.parse(card.filed_at) : Number.NaN;
  return {
    ...(human?.timezone ? { timezone: human.timezone } : {}),
    nowMs: Number.isFinite(filed) ? filed : Date.parse(r.created_at),
    sessionWaits,
    ...(sessionWaits ? goesOnAtWords(human, until) : {}),
  };
}

/**
 * A refused credential's card (U-078, d1109-cred-engine CE-8): what it says, read when it is
 * shown: the refusal's category (never the provider's words), the person's rule at a stop (their
 * credential policy, ADR 0120) and the credential that can take the work (an enabled one of the
 * person that is not refused; none under 'wait', where the work waits for a new one).
 */
async function credentialRefusedFor(
  store: StateStore,
  r: HumanRequestRow,
): Promise<RequestWordsContext["credentialRefused"]> {
  const card = r.change_card as { key?: unknown; source_id?: unknown } | null;
  if (card?.key !== CREDENTIAL_REFUSED_KEY || !r.human_id) return null;
  const human = await store.human.get(r.human_id);
  const rule = credentialPolicyOf(human?.notify_prefs as Record<string, unknown> | null | undefined)
    .rule.whenStopped;
  const rows = await store.billingSource.list({ human_id: r.human_id }, { limit: 100 });
  const refused = rows.find((s) => s.id === card.source_id);
  const category = (refused?.limits as { refusedCategory?: unknown } | undefined)?.refusedCategory;
  const other = rows.find(
    (s) =>
      s.enabled &&
      s.kind !== "fake" &&
      s.id !== card.source_id &&
      typeof (s.limits as { refusedAt?: unknown }).refusedAt !== "string",
  );
  const known =
    category === "signed_out" ||
    category === "invalid_key" ||
    category === "not_allowed" ||
    category === "other"
      ? category
      : null;
  // CE-8 under 'ask': the refusal is asked about on its one ask card (Use API key / Wait). While
  // that card is open the refused card names the choice and its figure; after Use API key (the
  // grant stands until a new one is saved) it says the key does the work; after Wait, or with no
  // card (no other credential can serve), that the work waits.
  if (rule === "ask") {
    const limits = (refused?.limits ?? {}) as {
      grant?: { to?: unknown } | undefined;
      asking?: { requestId?: unknown; answer?: unknown } | undefined;
    };
    if (limits.grant?.to === "api_key" && other?.kind === "api_key")
      return { category: known, rule: "next", other: "api_key" };
    const askId = typeof limits.asking?.requestId === "string" ? limits.asking.requestId : null;
    const ask = askId ? await store.humanRequest.get(askId).catch(() => undefined) : undefined;
    const askCard = (ask?.change_card ?? {}) as {
      estimate_usd_micro?: unknown;
      chf_per_usd?: unknown;
    };
    if (ask?.status === "open" && typeof askCard.estimate_usd_micro === "number")
      return {
        category: known,
        rule: "ask",
        other: "api_key",
        // A01 fix-up 2: under a centime "less than CHF 0.01", as the card's own words say it.
        estimateChf: moneyWords(
          chfText(
            askCard.estimate_usd_micro,
            typeof askCard.chf_per_usd === "number" ? askCard.chf_per_usd : undefined,
          ),
          askCard.estimate_usd_micro,
        ),
      };
    return { category: known, rule: "wait", other: null };
  }
  return {
    category: known,
    rule,
    other: rule === "wait" ? null : (other?.kind ?? null),
  };
}

/**
 * `requestView` of each row with what it needs read now (`requestContexts`); `prepared` is the
 * daemon's reader of what prepared work meets now (S-9), passed wherever a person reads a card.
 */
export async function requestViews(
  store: StateStore,
  rows: readonly HumanRequestRow[],
  prepared?: PreparedContextReader,
): Promise<HumanRequestView[]> {
  const ctx = await requestContexts(store, rows, prepared);
  return rows.map((r) => {
    const c = ctx.get(r.id) ?? { projectName: null, taskTitle: null };
    const { projectName, taskTitle, ...rest } = c;
    return requestView(r, projectName, taskTitle, rest);
  });
}

export async function costView(
  store: StateStore,
  filter: { projectId?: string; from?: string; to?: string; humanId?: string },
  chfPerUsd: number,
  ledger?: Pick<CostLedger, "savings">,
): Promise<CostView> {
  const f = {
    projectId: filter.projectId,
    from: filter.from,
    to: filter.to,
    humanId: filter.projectId ? undefined : filter.humanId,
  };
  const totals = await store.costLedger.sum(f);
  const bucket = async (by: "model" | "specialist" | "task_id" | "project_id") => {
    const rows = await store.costLedger.breakdown(by as never, f);
    return rows.map(
      (b: {
        key: string | null;
        usd_micro: number;
        chf_micro?: number;
        entries?: number;
        count?: number;
      }) => ({
        key: b.key ?? "(none)",
        label: b.key ?? "(none)",
        // sk-carried-nc (W8j-mg4-loglines): the CHF booked, never the USD at today's rate.
        cost: bookedMoney(
          { usd_micro: b.usd_micro, chf_micro: b.chf_micro ?? 0, entries: b.entries ?? 0 },
          chfPerUsd,
        ),
        runs: b.entries ?? b.count ?? 0,
        accepted: null as number | null,
        tries: undefined as number | undefined,
        waiting: undefined as number | undefined,
      }),
    );
  };
  const [byModel, ledgerBySpecialist, ledgerByTask, byProject] = await Promise.all([
    bucket("model"),
    bucket("specialist"),
    bucket("task_id"),
    bucket("project_id"),
  ]);
  // d1116-budget-all (BA-9): a project's By task gives each task now in it its whole figure,
  // every ledger row booked to it whatever project the row names (a task Make one project moved
  // keeps its earlier rows on the closed project; the Tasks row reads the same). The project's
  // other rows (no task, or a task now elsewhere) stay as booked here. The totals and the other
  // buckets stay the project's own.
  const byTask = filter.projectId
    ? await (async () => {
        const whole = (
          await store.costLedger.byTaskOf(filter.projectId as string, {
            ...(f.from ? { from: f.from } : {}),
            ...(f.to ? { to: f.to } : {}),
          })
        ).map((b) => ({
          key: b.key ?? "(none)",
          label: b.key ?? "(none)",
          cost: bookedMoney(b, chfPerUsd),
          runs: b.entries,
          accepted: null as number | null,
          tries: undefined as number | undefined,
          waiting: undefined as number | undefined,
        }));
        const here = new Set(whole.map((b) => b.key));
        return [...whole, ...ledgerByTask.filter((b) => !here.has(b.key))].sort(
          (a, b) => b.cost.usdMicro - a.cost.usdMicro || a.key.localeCompare(b.key),
        );
      })()
    : ledgerByTask;
  // Design §5 rule 3 (names, not ids): the tasks by their titles and the work by the
  // specialist that ran it, with the runs the critic accepted. The ledger's entries name a run;
  // the run names its specialist (the ledger's own column is not filled), and a task's accepted
  // run is its last work run before an accepting review.
  // L4-github-116: a task's runs, tries and accepted runs are its own wherever its ledger rows
  // are booked (a task Make one project moved has its runs' rows on the closed project).
  const facts = await costFacts(
    store,
    f,
    byTask.map((b) => b.key).filter((k) => k !== "(none)"),
  );
  // sk-carried-nc (W8j-mg4-loglines): a figure the runs carry in USD only reads at the rate the
  // window's money was booked at, so the rows add up to the total beside them at every rate.
  const windowRate = bookedRate(totals, chfPerUsd);
  const bySpecialist = facts.bySpecialist.length
    ? facts.bySpecialist.map((s) => ({
        key: s.key,
        label: s.label,
        cost: money(s.usdMicro, windowRate),
        runs: s.runs,
        accepted: s.accepted,
        ...(s.accepted === null ? {} : { tries: s.tries, waiting: s.waiting }),
      }))
    : ledgerBySpecialist;
  // "Runs" counts runs, not ledger entries (one per model call): "1 / 3 accepted" compares
  // like with like.
  for (const b of byTask) {
    // BA-9: a task now here whose rows are all on the project it came from has no row in this
    // project's facts: its title is read from it.
    const t =
      facts.tasks.get(b.key) ??
      (filter.projectId && b.key !== "(none)"
        ? ((await store.task.get(b.key)) ?? undefined)
        : undefined);
    if (t) {
      b.label = t.title;
      // L4-github-116: never the ledger-row count as runs for a known task (one per model call:
      // "6 · 0 / 6" for a moved task that ran once and was accepted).
      b.runs = facts.runsByTask.get(b.key) ?? 0;
      b.accepted = facts.acceptedRunsByTask.get(b.key) ?? 0;
      b.tries = facts.triesByTask.get(b.key) ?? b.runs;
      b.waiting = facts.waitingByTask.get(b.key) ?? 0;
    } else if (b.key === "(none)")
      // l4-selftasks-114 (live check 4, L4-l3-17): a project whose only spend outside its tasks
      // is the task check reads it as that, not "Planning and chat".
      b.label =
        facts.taskless.size > 0 && [...facts.taskless].every((k) => k === TASK_CHECK_RUN_SPECIALIST)
          ? "Checking the task list"
          : "Planning and chat";
  }
  // later #91: a model's accepted runs are compared with its work runs (before, the critic's
  // reviews and the planning call counted too: "Accepted 3 / 16"); a model only the critic or
  // the planner used shows its runs and no accepted figure.
  for (const b of byModel) {
    const work = facts.runsByModel.get(b.key);
    if (work) {
      b.runs = work;
      b.accepted = facts.acceptedRunsByModel.get(b.key) ?? 0;
      b.tries = facts.triesByModel.get(b.key) ?? 0;
      b.waiting = facts.waitingByModel.get(b.key) ?? 0;
    } else {
      b.runs = facts.allRunsByModel.get(b.key) ?? b.runs;
      b.accepted = null;
    }
  }
  for (const b of byProject) {
    const name = b.key === "(none)" ? null : (await store.project.get(b.key))?.name;
    if (name) b.label = name;
  }
  // Savings (ADR 0003 section 3): read from the Run rows and priced at read time by the billing
  // ledger; "estimated" for compression, "measured" for cache reads, never netted against spend.
  const savings = await (ledger ?? savingsLedger(store, chfPerUsd)).savings({
    ...(f.projectId ? { projectId: f.projectId } : {}),
    ...(f.humanId ? { humanId: f.humanId } : {}),
    ...(f.from ? { from: f.from } : {}),
    ...(f.to ? { to: f.to } : {}),
  });
  // OJ-07 (d1109-onerepo-join): each project closed into this one keeps its spend booked to it
  // (the ledger is never rewritten); the kept project's Costs names it, as booked, in CHF.
  const joinedSpend: NonNullable<CostView["joinedSpend"]> = [];
  if (filter.projectId) {
    const kept = await store.project.get(filter.projectId);
    for (const id of kept ? joinedFromOf(kept) : []) {
      const row = await store.project.get(id);
      if (!row || joinedIntoOf(row)?.project !== kept?.id) continue;
      const spent = await store.costLedger.sum({ projectId: row.id });
      if (spent.entries === 0) continue;
      joinedSpend.push({
        projectId: row.id,
        name: row.name,
        spent: { usdMicro: spent.usd_micro, chfMicro: spent.chf_micro },
        words: spentBeforeJoinSentence(
          row.name,
          moneyWords(formatChf(spent.chf_micro), spent.chf_micro),
        ),
      });
    }
  }
  // CS-9 (CE-11): the spend by the kind of credential that paid it, at the totals' rate, so the
  // rows add up to the total; a subscription's row is an estimate with its share of the
  // allowance (the highest share the window's rows reached).
  const kinds = new Map(
    (await store.billingSource.list({} as never, { limit: 100 }).catch(() => [])).map((b) => [
      b.id,
      b.kind as string,
    ]),
  );
  const perKind = new Map<
    string,
    { usd: number; chf: number; entries: number; share: number | null }
  >();
  for (const b of await store.costLedger.breakdown("billing_source_id", f)) {
    const kind = (b.key ? kinds.get(b.key) : undefined) ?? "other";
    const cur = perKind.get(kind) ?? { usd: 0, chf: 0, entries: 0, share: null };
    cur.usd += b.usd_micro;
    cur.chf += b.chf_micro;
    cur.entries += b.entries;
    const share = b.plan_usage_share;
    if (typeof share === "number") cur.share = Math.max(cur.share ?? 0, share);
    perKind.set(kind, cur);
  }
  const byCredential = [...perKind.entries()]
    .filter(([, v]) => v.usd > 0)
    .sort((a, b) => b[1].usd - a[1].usd || a[0].localeCompare(b[0]))
    .map(([kind, v]) => {
      const cost = bookedMoney(
        { usd_micro: v.usd, chf_micro: v.chf, entries: v.entries },
        chfPerUsd,
      );
      const share = kind === "subscription" ? v.share : null;
      // l4-cred-screens (L4-creds-25): an amount above zero never reads "CHF 0.00" (design §5
      // rule 7), as the joined spend above: "Your API key: less than CHF 0.01".
      const chf = moneyWords(formatChf(cost.chfMicro), cost.chfMicro);
      return {
        kind,
        cost,
        share,
        words:
          kind === "other"
            ? `Not tied to a credential: ${chf}`
            : costByCredentialWords(kind, chf, share),
      };
    });
  return {
    totals: bookedMoney(totals, chfPerUsd),
    planUsageShare: (totals as { plan_usage_share?: number | null }).plan_usage_share ?? null,
    byCredential,
    byModel,
    bySpecialist,
    byTask,
    byProject,
    savings: {
      compressionTokens: savings.compression.tokensSaved,
      cacheTokens: savings.cache.cacheReadTokens,
      compression: {
        usdMicro: savings.compression.usd_micro,
        chfMicro: savings.compression.chf_micro,
      },
      cache: { usdMicro: savings.cache.usd_micro, chfMicro: savings.cache.chf_micro },
    },
    // The period the figures cover: the filter's, else the first and the last entry's.
    from: filter.from ?? facts.first ?? "",
    to: filter.to ?? facts.last ?? "",
    ...(joinedSpend.length ? { joinedSpend } : {}),
  };
}

/** A helper's specialist key (`<asker>-helper`, helpers-core HL-9). */
const HELPER_KEY = /-helper$/;

/**
 * L4-github-116 with L4-money-301: one task-run helper. For each task, its own work runs in the
 * period (`store.run.forTask` without the critic's, whatever project their ledger rows name),
 * the accepted ones (the last work run before each accepting review) and its tries: a work run
 * that paused (its budget, the session's wrap-up) and that a later work run of the same task
 * continued is one try with that run (ADR 0112 point 5: a paused run is no failed try).
 *
 * W8b-left-23 (the session lead's rule of 2026-11-24, one rule for GET /costs): a run counts in
 * the period its cost falls in (a ledger row of it inside the period, as the specialist's and
 * the model's sums read it; a run with no row by when it started), never by its start alone; and
 * a paused run that no run continued yet (before the period's end) is one try in progress,
 * `waiting` ("1 waiting to go on"), never a try the critic did not accept ("0 / 1 (0%)"). A task
 * that ended (done, cancelled, failed) after its last pause has no try waiting: that paused run
 * is a try of its own.
 */
export async function taskRunFacts(
  store: Pick<StateStore, "run" | "review" | "costLedger" | "task">,
  taskIds: readonly string[],
  f: { from?: string; to?: string } = {},
): Promise<{
  byTask: Map<string, { runs: number; tries: number; accepted: number; waiting: number }>;
  accepted: Set<string>;
  continued: Set<string>;
  /** W8b-left-23: paused runs no run continued yet, one try in progress each. */
  waiting: Set<string>;
  /** W8b-left-23: the runs whose cost falls in the period. */
  counted: Set<string>;
}> {
  const byTask = new Map<
    string,
    { runs: number; tries: number; accepted: number; waiting: number }
  >();
  const accepted = new Set<string>();
  const continued = new Set<string>();
  const waiting = new Set<string>();
  const counted = new Set<string>();
  const inside = (at: string) => (!f.from || at >= f.from) && (!f.to || at < f.to);
  for (const id of taskIds) {
    // helpers-core (HL-9): a helper's row is no run of the task of its own (its spend is in the
    // ledger's sums): before, it was the "next run" that continued its parent's pause, and the
    // run an accepting review accepted.
    const all = (await store.run.forTask(id))
      .filter((r) => r.specialist !== "critic" && !r.parent_run_id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    // When each run's cost fell: the times of its ledger rows, wherever they are booked.
    const costAt = new Map<string, string[]>();
    if (all.length)
      for (const e of await store.costLedger.list({ task_id: id } as never, { limit: 20_000 }))
        if (e.run_id) costAt.set(e.run_id, [...(costAt.get(e.run_id) ?? []), e.occurred_at]);
    const counts = (r: RunRow) => {
      const at = costAt.get(r.id);
      return at?.length ? at.some(inside) : inside(r.created_at);
    };
    const ended = ["done", "cancelled", "failed"].includes(
      (await store.task.get(id))?.status ?? "",
    );
    all.forEach((r, i) => {
      if (r.outcome !== "paused") return;
      const next = all[i + 1];
      if (next && (!f.to || next.created_at < f.to)) continued.add(r.id);
      // Continued only after the period's end: in the period, the try still waited to go on.
      else if (next || !ended) waiting.add(r.id);
    });
    const reviews = (await store.review.forTask(id, { limit: 200 })).filter(
      (r) => r.verdict === "accept",
    );
    let ok = 0;
    for (const rv of reviews) {
      const before = all.filter((r) => r.created_at <= rv.created_at).at(-1);
      if (before && !accepted.has(before.id)) {
        accepted.add(before.id);
        if (counts(before)) ok += 1;
      }
    }
    const work = all.filter(counts);
    for (const r of work) counted.add(r.id);
    byTask.set(id, {
      runs: work.length,
      tries: work.filter((r) => !continued.has(r.id) && !waiting.has(r.id)).length,
      accepted: ok,
      waiting: work.filter((r) => waiting.has(r.id)).length,
    });
  }
  return { byTask, accepted, continued, waiting, counted };
}

/** What the cost view adds to the ledger's sums: names, specialists, accepted runs, period. */
async function costFacts(
  store: StateStore,
  f: { projectId?: string; from?: string; to?: string; humanId?: string },
  /** L4-github-116: tasks whose own runs are read whatever project their rows name. */
  ownTasks: readonly string[] = [],
): Promise<{
  tasks: Map<string, TaskRow>;
  bySpecialist: {
    key: string;
    label: string;
    usdMicro: number;
    runs: number;
    accepted: number | null;
    tries: number;
    waiting: number;
  }[];
  /** L4-money-301: tries per task and per model (`taskRunFacts`). */
  triesByTask: Map<string, number>;
  triesByModel: Map<string, number>;
  /** W8b-left-23: tries in progress (paused runs no run continued yet), per task and model. */
  waitingByTask: Map<string, number>;
  waitingByModel: Map<string, number>;
  acceptedRunsByTask: Map<string, number>;
  acceptedRunsByModel: Map<string, number>;
  /** The specialists of the spend outside any task (l4-selftasks-114). */
  taskless: Set<string>;
  runsByTask: Map<string, number>;
  /** Work runs per model: not the critic's reviews, not the planning call. */
  runsByModel: Map<string, number>;
  allRunsByModel: Map<string, number>;
  first: string | null;
  last: string | null;
}> {
  const where: Record<string, unknown> = {};
  if (f.projectId) where.project_id = f.projectId;
  if (f.humanId) where.human_id = f.humanId;
  const entries = (await store.costLedger.list(where as never, { limit: 20_000 })).filter(
    (e) => (!f.from || e.occurred_at >= f.from) && (!f.to || e.occurred_at < f.to),
  );
  const runIds = [...new Set(entries.map((e) => e.run_id).filter((x): x is string => !!x))];
  const runs = new Map<string, RunRow>();
  for (const id of runIds) {
    const r = await store.run.get(id);
    if (r) runs.set(id, r);
  }
  const taskIds = [
    ...new Set([...entries.map((e) => e.task_id).filter((x): x is string => !!x), ...ownTasks]),
  ];
  const tasks = new Map<string, TaskRow>();
  for (const id of taskIds) {
    const t = await store.task.get(id);
    if (t) tasks.set(id, t);
  }
  // One task-run helper (L4-github-116, L4-money-301): each task's own work runs in the period,
  // the runs the critic accepted and the runs that are no try of their own.
  const own = await taskRunFacts(store, [...tasks.keys()], f);
  const accepted = own.accepted;
  const continued = own.continued;
  const waiting = own.waiting;
  const waitingByTask = new Map([...own.byTask].map(([id, t]) => [id, t.waiting]));
  const runsByTaskOwn = new Map([...own.byTask].map(([id, t]) => [id, t.runs]));
  const triesByTask = new Map([...own.byTask].map(([id, t]) => [id, t.tries]));
  const acceptedRunsByTask = new Map([...own.byTask].map(([id, t]) => [id, t.accepted]));
  const acceptedRunsByModel = new Map<string, number>();
  for (const id of accepted) {
    // W8b-left-23: an accepted run counts in the period its cost falls in, as its task's does.
    if (!own.counted.has(id)) continue;
    const r = runs.get(id) ?? (await store.run.get(id));
    if (!r) continue;
    acceptedRunsByModel.set(r.model, (acceptedRunsByModel.get(r.model) ?? 0) + 1);
  }
  const specialists = new Map<
    string,
    {
      usdMicro: number;
      runs: Set<string>;
      entries: number;
      accepted: number;
      tries: number;
      waiting: number;
    }
  >();
  for (const e of entries) {
    const run = e.run_id ? runs.get(e.run_id) : undefined;
    const key = e.specialist ?? run?.specialist ?? "(none)";
    const s = specialists.get(key) ?? {
      usdMicro: 0,
      runs: new Set(),
      entries: 0,
      accepted: 0,
      tries: 0,
      waiting: 0,
    };
    s.usdMicro += e.usd_micro;
    s.entries += 1;
    if (e.run_id && !s.runs.has(e.run_id)) {
      s.runs.add(e.run_id);
      if (accepted.has(e.run_id)) s.accepted += 1;
      if (waiting.has(e.run_id)) s.waiting += 1;
      else if (!continued.has(e.run_id)) s.tries += 1;
    }
    specialists.set(key, s);
  }
  // The planning run and the critic's reviews are no work for the critic to accept.
  // d1109-selftasks-run: the task check is planning too (ADR 0119).
  // helpers-visible (review of helpers-core, item 5): a helper's run is its asker's, never a try
  // the critic accepts.
  const notWork = (key: string) =>
    key === "critic" ||
    key === "(none)" ||
    key === INTAKE_RUN_SPECIALIST ||
    key === TASK_CHECK_RUN_SPECIALIST ||
    HELPER_KEY.test(key);
  // A task's runs are its work runs (its own, wherever their rows are booked); the critic's
  // reviews of it are not attempts.
  const runsByTask = runsByTaskOwn;
  const runsByModel = new Map<string, number>();
  const triesByModel = new Map<string, number>();
  const waitingByModel = new Map<string, number>();
  const allRunsByModel = new Map<string, number>();
  for (const r of runs.values()) {
    allRunsByModel.set(r.model, (allRunsByModel.get(r.model) ?? 0) + 1);
    if (!notWork(r.specialist ?? "(none)")) {
      runsByModel.set(r.model, (runsByModel.get(r.model) ?? 0) + 1);
      if (waiting.has(r.id)) waitingByModel.set(r.model, (waitingByModel.get(r.model) ?? 0) + 1);
      else if (!continued.has(r.id))
        triesByModel.set(r.model, (triesByModel.get(r.model) ?? 0) + 1);
    }
  }
  const bySpecialist = [...specialists.entries()]
    .map(([key, s]) => ({
      key,
      // later #91: the specialist as the session log names it ("the writer", not the registry's
      // "writer-marketing").
      label:
        key === "(none)"
          ? "Planning and chat"
          : key === "critic"
            ? "the critic"
            : key === INTAKE_RUN_SPECIALIST
              ? "planning"
              : key === TASK_CHECK_RUN_SPECIALIST
                ? "checking the task list"
                : HELPER_KEY.test(key)
                  ? // helpers-visible (review item 5): "the coder's helpers", never "coder-helper".
                    `the ${saidByName(key.replace(HELPER_KEY, "")) ?? "specialist"}'s helpers`
                  : `the ${saidByName(key) ?? key}`,
      usdMicro: s.usdMicro,
      runs: s.runs.size || s.entries,
      accepted: notWork(key) ? null : s.accepted,
      tries: s.runs.size ? s.tries : s.entries,
      waiting: s.waiting,
    }))
    .sort((a, b) => b.usdMicro - a.usdMicro || a.key.localeCompare(b.key));
  const times = entries.map((e) => e.occurred_at).sort();
  // What the spend outside any task was: the runs' specialists ("(none)" for a run-less row).
  const taskless = new Set(
    entries
      .filter((e) => !e.task_id)
      .map((e) => e.specialist ?? (e.run_id ? runs.get(e.run_id)?.specialist : null) ?? "(none)"),
  );
  return {
    tasks,
    taskless,
    bySpecialist,
    acceptedRunsByTask,
    acceptedRunsByModel,
    runsByTask,
    runsByModel,
    triesByTask,
    triesByModel,
    waitingByTask,
    waitingByModel,
    allRunsByModel,
    first: times[0] ?? null,
    last: times.at(-1) ?? null,
  };
}

/** A savings-only ledger over the store when the daemon did not hand one in (tests, CLI). */
function savingsLedger(store: StateStore, chfPerUsd: number): Pick<CostLedger, "savings"> {
  const ledgerStore = new StateLedgerStore(store);
  return new CostLedger({
    sink: ledgerStore,
    query: ledgerStore,
    runs: ledgerStore,
    sessions: ledgerStore,
    rates: new FixedRateSource(chfPerUsd),
    clock: store.clock,
  });
}

// ---------------------------------------------------------------------------------------
// Reviews tab (spec H, K.2)

export function findingView(f: FindingRow): FindingView {
  return {
    id: f.id,
    reviewId: f.review_id,
    taskId: f.task_id,
    severity: f.severity,
    // Read as the review's summary is: plurals as the number says, no ids (design §5 rule 6;
    // phase E #80: the session check's findings read "1 of the 2 task(s)"). The row keeps the
    // critic's own text, which the fingerprints are computed from.
    // w8j-plain-words (W8i-mb-oldplural): a session check stored before reads its done count as
    // the critic says it now ("1 of the 2 tasks ... is done").
    description: reviewFindingWords(withoutIds(f.description)),
    // L-13e: a finding the critic gave no fix for (filled with NO_ACTION_GIVEN for the retry
    // brief) shows no "To fix" line under it, whatever its severity (l3-small, run L3; live
    // check 3, L3-research-3: a critical finding read "To fix: Resolve it and show the
    // evidence", which tells the person nothing to do).
    requiredAction:
      f.required_action.trim() === NO_ACTION_GIVEN
        ? ""
        : plainPlurals(withoutIds(f.required_action)),
    status: f.status,
    resolvedByRun: f.resolved_by_run,
    fingerprint: f.fingerprint,
    createdAt: f.created_at,
    version: f.version,
  };
}

/**
 * Evidence lines that are records for the critic's own audit, not for a person (design §5 rule
 * 3: no run ids, prompt hashes or internals): the prompt version, the run id, the context
 * compression note, the timing. They stay on the review row; the view leaves them out.
 */
const INTERNAL_EVIDENCE = /^(?:prompt:|run:|context:|timing:)/;

/** A review's evidence as a person reads it under Details: no ids, no "(s)", no internals. */
export function plainEvidence(evidence: readonly unknown[]): string[] {
  return evidence
    .map((e) => (typeof e === "string" ? e : JSON.stringify(e)))
    .filter((e) => !INTERNAL_EVIDENCE.test(e.trim()))
    .map((e) => plainPlurals(withoutIds(e.replace(/\[stand-in model\]\s*/gi, ""))))
    .filter((e) => e.length > 0);
}

/** A task's findings stop being open work when the task is done or cancelled (design §3.5). */
const CLOSED_TASK = new Set(["done", "cancelled"]);

/**
 * The open findings of task reviews counted once per task and finding (design §3.5, "Reviews"):
 * a finding the critic files again on each attempt is one finding, a done or cancelled task has
 * none open, and a session review's findings are the critic's self-check, not work.
 */
export function openFindingKeys(
  findings: readonly Pick<FindingRow, "task_id" | "status" | "fingerprint" | "description">[],
  taskStatus: (taskId: string) => string | null,
): Set<string> {
  const keys = new Set<string>();
  for (const f of findings) {
    if (f.status !== "open" || !f.task_id) continue;
    if (CLOSED_TASK.has(taskStatus(f.task_id) ?? "")) continue;
    keys.add(`${f.task_id}:${f.fingerprint || f.description.trim().toLowerCase()}`);
  }
  return keys;
}

export function reviewView(
  r: ReviewRow,
  findings: FindingRow[],
  taskTitle: string | null,
  taskStatus: string | null = null,
): ReviewView {
  return {
    id: r.id,
    taskId: r.task_id,
    taskTitle,
    taskStatus,
    sessionId: r.session_id,
    criticModel: r.critic_model,
    tier: Math.min(3, Math.max(0, r.tier)) as 0 | 1 | 2 | 3,
    grade: Math.min(100, Math.max(0, Math.round(r.grade))),
    confidence: Math.min(1, Math.max(0, r.confidence)),
    verdict: r.verdict,
    evidence: plainEvidence(r.evidence),
    summary: plainPlurals(withoutIds(r.summary.replace(/\[stand-in model\]\s*/gi, ""))),
    findings: findings.map(findingView),
    openFindings: openFindingKeys(findings, () => taskStatus).size,
    createdAt: r.created_at,
  };
}

/**
 * The Reviews tab data for a project or one task: every review with its findings, the open
 * finding count, the verdict counts and the grade trend (oldest first).
 */
export async function reviewsView(
  store: StateStore,
  filter: { projectId?: string; taskId?: string; limit?: number },
): Promise<ReviewsView> {
  const limit = filter.limit ?? 200;
  let rows: ReviewRow[];
  const titles = new Map<string, string>();
  const statuses = new Map<string, string>();
  if (filter.taskId) {
    rows = await store.review.forTask(filter.taskId, { limit });
    const t = await store.task.get(filter.taskId);
    if (t) {
      titles.set(t.id, t.title);
      statuses.set(t.id, t.status);
    }
  } else if (filter.projectId) {
    const tasks = await store.task.list({ project_id: filter.projectId } as never, { limit: 5000 });
    for (const t of tasks) {
      titles.set(t.id, t.title);
      statuses.set(t.id, t.status);
    }
    const sessions = await store.session.list({ project_id: filter.projectId } as never, {
      limit: 5000,
    });
    const sessionIds = new Set(sessions.map((s) => s.id));
    rows = (
      await store.review.list({} as never, {
        orderBy: [{ column: "created_at", direction: "desc" }],
        limit: 5000,
      })
    )
      .filter(
        (r) =>
          (r.task_id && titles.has(r.task_id)) || (r.session_id && sessionIds.has(r.session_id)),
      )
      .slice(0, limit);
  } else {
    rows = await store.review.list({} as never, {
      orderBy: [{ column: "created_at", direction: "desc" }],
      limit,
    });
    for (const r of rows) {
      if (r.task_id && !titles.has(r.task_id)) {
        const t = await store.task.get(r.task_id);
        if (t) {
          titles.set(t.id, t.title);
          statuses.set(t.id, t.status);
        }
      }
    }
  }
  const reviews: ReviewView[] = [];
  const verdicts: Record<string, number> = {};
  const allFindings: FindingRow[] = [];
  for (const r of rows) {
    const findings = await store.finding.forReview(r.id);
    allFindings.push(...findings);
    const v = reviewView(
      r,
      findings,
      r.task_id ? (titles.get(r.task_id) ?? null) : null,
      r.task_id ? (statuses.get(r.task_id) ?? null) : null,
    );
    reviews.push(v);
    // The verdicts, the trend and the average are the tasks' reviews: the session review is
    // the critic's self-check of the summary, not a grade of the work (design §3.5).
    if (v.taskId) verdicts[v.verdict] = (verdicts[v.verdict] ?? 0) + 1;
  }
  const openFindings = openFindingKeys(allFindings, (id) => statuses.get(id) ?? null).size;
  const trend = reviews
    .filter((r) => r.taskId !== null)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .map((r) => ({
      at: r.createdAt,
      grade: r.grade,
      reviewId: r.id,
      taskId: r.taskId,
      verdict: r.verdict,
    }));
  return {
    projectId: filter.projectId ?? null,
    taskId: filter.taskId ?? null,
    reviews,
    openFindings,
    gradeTrend: trend,
    averageGrade: trend.length
      ? Math.round((trend.reduce((a, p) => a + p.grade, 0) / trend.length) * 10) / 10
      : null,
    verdicts,
  };
}

// ---------------------------------------------------------------------------------------
// Memory views (spec K.5)

export function lessonView(l: LessonRow): LessonView {
  return {
    id: l.id,
    scope: l.scope,
    ownerAgentId: l.owner_agent_id,
    projectId: l.project_id,
    text: l.text,
    source: l.source,
    tags: [...l.tags],
    confidence: l.confidence,
    lastUsed: l.last_used,
    hitCount: l.hit_count,
    supersededBy: l.superseded_by,
    pinned: l.pinned,
    status: l.status,
    filePath: l.file_path,
    createdAt: l.created_at,
    updatedAt: l.updated_at,
    version: l.version,
  };
}

// ---------------------------------------------------------------------------------------
// Commands and the change log (spec Q)

export function changeLogView(row: ChangeLogRow, nowIso: string): ChangeLogView {
  return {
    id: row.id,
    humanId: row.human_id,
    agentId: row.agent_id,
    wordsUsed: row.words_used,
    commands: row.commands,
    before: row.before,
    after: row.after,
    scope: row.scope,
    projectId: row.project_id,
    expiresAt: row.expires_at,
    undoState: row.undo_state,
    undoneAt: row.undone_at,
    source: row.source,
    sentence: row.sentence,
    undoable: row.undo_state === "undoable" && (!row.expires_at || row.expires_at > nowIso),
    createdAt: row.created_at,
    version: row.version,
  };
}

export function commandDefView(def: CommandDef<unknown>, schema: unknown): CommandDefView {
  return {
    name: def.name,
    description: def.description,
    risk: staticRisk(def),
    reversible: def.reversible,
    undoStrategy: def.undoStrategy,
    limit: def.limit === true,
    schema,
  };
}

// ---------------------------------------------------------------------------------------
// Performance (spec D.7, D.19): time to first token and total time per mode against target

/** The labels the Performance page shows, in the spec's table order (D.8 to D.15). */
export const MODE_LABELS: Record<Mode, string> = {
  voice_chat: "Voice chat",
  text_chat: "Text chat",
  chat_thorough: "Chat, thorough answers",
  routing: "Routing, triage, summaries",
  planning: "Session planning",
  coder: "Coding specialist",
  researcher: "Research specialist",
  critic_t1: "Critic, light review",
  critic_t23: "Critic, full review",
};

/**
 * The modes whose runs read the project's speed-versus-quality slider (spec D.16): the
 * executor per run (coder, researcher), the conversation agent per turn (text and voice chat),
 * the intake per planning session and the critic per review (`criticSettingsOf` in
 * `@forerunner/critic`). Routing is left out: nothing runs a routing call yet, so no code
 * applies the offset there, and the view says so rather than showing an effort no run uses.
 */
export const OFFSET_MODES: readonly Mode[] = [
  "voice_chat",
  "text_chat",
  "planning",
  "coder",
  "researcher",
  "critic_t1",
  "critic_t23",
];

/**
 * The registry `max_effort` each mode's consumer holds the shifted effort at (`capEffort`):
 * the executor at the specialist's (the coder row shows the shipped `coder`'s, the research
 * row the `researcher`'s), the conversation agent at `conversation-agent`'s (text and voice),
 * the intake at `project-manager`'s, the critic at its own. A mode without an entry is uncapped.
 */
export type EffortCaps = Partial<Record<Mode, EffortLevel>>;

/** The caps of `EffortCaps` from the registry in force, the way the composition wires them. */
export function effortCapsOf(
  registry: Pick<Registry, "specialists" | "principals" | "critic">,
): EffortCaps {
  const caps: EffortCaps = {};
  const set = (modes: Mode[], cap: EffortLevel | undefined) => {
    if (cap) for (const m of modes) caps[m] = cap;
  };
  set(["coder"], registry.specialists.get("coder")?.max_effort);
  set(["researcher"], registry.specialists.get("researcher")?.max_effort);
  set(
    ["text_chat", "voice_chat", "chat_thorough"],
    registry.principals.get("conversation-agent")?.max_effort,
  );
  set(["planning"], registry.principals.get("project-manager")?.max_effort);
  set(["critic_t1", "critic_t23"], registry.critic.max_effort);
  return caps;
}

/**
 * The principal agent's effort override for a mode (spec D.4, ADR 0072), where a run of the mode
 * reads one: `modes.planning` (the intake), `modes.text_chat` (a typed chat turn; a spoken one
 * keeps the voice mode's table effort), `specialists.coder` and `specialists.researcher` (the
 * executor; the coder row stands for every non-research specialist, as its cap does). The
 * critic, voice and routing modes have no override. Undefined when none is set.
 */
export function agentEffortOverride(
  config: AgentModelConfig | undefined,
  mode: Mode,
): EffortLevel | undefined {
  if (!config) return undefined;
  if (mode === "planning" || mode === "text_chat" || mode === "chat_thorough")
    return modeOverride(config, mode).effort;
  if (mode === "coder" || mode === "researcher") return specialistOverride(config, mode).effort;
  return undefined;
}

/** Newest measurements the view lists under the table. */
export const PERFORMANCE_RECENT_LIMIT = 20;

/**
 * The p-th percentile by nearest rank: the smallest value with at least p% of the values at or
 * under it (`sorted[ceil(p/100 * n) - 1]`). Null for no values.
 */
export function nearestRank(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length)));
  return sorted[rank - 1] ?? null;
}

/**
 * A Run row's mode. The run table has no mode column, so it is derived from who wrote the row:
 * the critic writes `specialist: "critic"` (tier 1 is `critic_t1`, tiers 2 and 3 `critic_t23`;
 * the tier comes from the Review row whose evidence names the run, else from the model's rung:
 * opus and above is a tier 2 or 3 review), the intake call writes `specialist: "intake"`
 * (planning), the executor writes the specialist's name: `researcher` is the research mode and
 * every other specialist runs on the coder row of the effort table, as `effortForTask` does.
 */
export function runMode(
  run: Pick<RunRow, "specialist" | "model">,
  reviewTier?: number | null,
  ladder?: LadderRung[],
): Mode {
  if (run.specialist === "critic") {
    if (typeof reviewTier === "number") return reviewTier >= 2 ? "critic_t23" : "critic_t1";
    const rung = tierOfModel(run.model, ladder);
    return rung === "opus" || rung === "fable" ? "critic_t23" : "critic_t1";
  }
  if (run.specialist === INTAKE_RUN_SPECIALIST || run.specialist === TASK_CHECK_RUN_SPECIALIST)
    return "planning";
  if (run.specialist === "researcher") return "researcher";
  return "coder";
}

interface PerfSample extends PerformanceSampleView {
  mode: Mode;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** A chat or voice turn event as a sample, or null when it carries no measurement. */
export function eventSample(e: EventRow): PerfSample | null {
  const p = obj(e.payload);
  if (e.type === "chat.reply") {
    // Voice turns are measured to first audio by their `voice.turn` row; a reply with neither
    // figure (a yes or no answered without a model call) is not a measurement.
    if (p.source === "voice") return null;
    const ttft = num(p.ttftMs);
    const total = num(p.durationMs);
    // d1109-chat-depth: a longer answer is measured on its total time against the thorough mode's
    // target ("Chat, thorough answers"), never as a slow first token of the quick chat.
    if (p.depth === "longer" || p.depth === "stronger" || p.depth === "best") {
      if (total === null) return null;
      return {
        runId: e.id,
        source: "chat",
        mode: "chat_thorough",
        specialist: "conversation",
        model: str(p.model),
        effort: str(p.effort),
        ttftMs: null,
        durationMs: total,
        at: e.created_at,
      };
    }
    // A turn whose model call never produced a first token is a measurement only when it ran
    // into its timeout; one that failed at once would count a few ms as a fast reply.
    if (ttft === null && (p.outcome !== "timeout" || total === null)) return null;
    return {
      runId: e.id,
      source: "chat",
      mode: "text_chat",
      specialist: "conversation",
      model: str(p.model),
      effort: str(p.effort),
      ttftMs: ttft,
      durationMs: total,
      at: e.created_at,
    };
  }
  if (e.type === "voice.turn") {
    // A text reply played nothing: no first audio to sample (its first token is not a
    // voice_chat figure either; text_chat counts the typed chat's replies).
    if (p.replyMode === "text") return null;
    const firstAudio = num(obj(p.latency).totalToFirstAudioMs);
    if (firstAudio === null) return null;
    return {
      runId: e.id,
      source: "voice",
      mode: "voice_chat",
      specialist: "voice",
      model: "",
      effort: "",
      ttftMs: firstAudio,
      durationMs: null,
      at: e.created_at,
    };
  }
  return null;
}

/**
 * Whether a Run row is a response-time measurement: it reached a model and got a first token,
 * or it ran into its wall-clock timeout (a real, over-target response time). A row closed
 * before any model answered (a refused lease or secret, `endRunWithError`; a budget refusal;
 * an intake call that threw before the driver) carries a duration of a few ms and no first
 * token: counting it would pull the medians down and pass the total-time targets.
 */
export function isMeasurement(r: Pick<RunRow, "ttft_ms" | "duration_ms" | "timed_out">): boolean {
  return r.ttft_ms !== null || (r.timed_out && r.duration_ms !== null);
}

/** The figure a mode's target applies to: first token (or audio), or the whole run. */
function measured(kind: ModeDefault["targetKind"], s: PerfSample): number | null {
  if (kind === "first_token" || kind === "first_audio") return s.ttftMs;
  if (kind === "total") return s.durationMs;
  return null;
}

/** The risk tier from which `effortForTask` raises a mode's effort (coder 2, critic tier 2/3 3). */
const RISK_RAISE_FROM: Partial<Record<Mode, 2 | 3>> = { coder: 2, critic_t23: 3 };

/**
 * The effort a risky task runs the mode at (spec D.7: the effort rule as the code applies it),
 * from the same `effortForTask` the executor uses, held at the mode's registry cap as the
 * executor and the critic hold it; null when it equals the mode's effort.
 */
export function riskEffortOf(
  mode: Mode,
  offset: -1 | 0 | 1,
  defaults: Record<Mode, ModeDefault>,
  effort: string,
  cap?: EffortLevel,
): { effort: EffortLevel; from: 2 | 3 } | null {
  const from = RISK_RAISE_FROM[mode];
  if (from === undefined) return null;
  const raised = capEffort(
    effortForTask(mode, from, offset, { ...MODE_DEFAULTS, ...defaults }),
    cap,
  );
  return raised === effort ? null : { effort: raised, from };
}

export interface PerformanceViewOptions {
  /** The install's human: only the rows of their agents' sessions count. */
  humanId: string;
  projectId?: string | null;
  days?: number;
  nowIso: string;
  /** The ladder and effort table in force (`rt.modelConfig()`); the built-ins by default. */
  modelConfig?: { ladder: LadderRung[]; modeDefaults: Record<Mode, ModeDefault> };
  /** The registry caps per mode (`effortCapsOf(rt.registry)`); none by default. */
  effortCaps?: EffortCaps;
  /**
   * The principal agent's D.4 settings (`parseAgentModelConfig(agent.model_config).config`):
   * an effort override there replaces the mode's base effort, as the runs apply it. None by
   * default.
   */
  agentModelConfig?: AgentModelConfig;
  recentLimit?: number;
}

const IN_CHUNK = 500;
async function inChunks<T>(ids: string[], read: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += IN_CHUNK)
    out.push(...(await read(ids.slice(i, i + IN_CHUNK))));
  return out;
}

/**
 * The Performance view (spec D.7, D.19) from the store: every Run row (executor, critic,
 * intake), `chat.reply` and `voice.turn` event created in the window, on a session of one of
 * the human's agents (and of the project, when one is named), grouped by mode with the median
 * and p90 by nearest rank of time to first token and total time, the target, met or not, and
 * the effort in force from the effort table and the project's offset.
 */
export async function performanceView(
  store: StateStore,
  opts: PerformanceViewOptions,
): Promise<PerformanceView> {
  const days = Math.min(PERFORMANCE_MAX_DAYS, Math.max(1, opts.days ?? PERFORMANCE_DEFAULT_DAYS));
  const nowMs = Date.parse(opts.nowIso);
  const from = new Date(nowMs - days * 86_400_000).toISOString();
  const to = opts.nowIso;
  const config = opts.modelConfig ?? { ladder: DEFAULT_LADDER, modeDefaults: MODE_DEFAULTS };
  const projectId = opts.projectId ?? null;
  let offset: -1 | 0 | 1 = 0;
  if (projectId) {
    const project = await store.project.get(projectId);
    if (!project)
      throw new ForerunnerError("not_found", `project ${projectId} not found`, {
        details: { table: "project", id: projectId },
      });
    offset = speedQualityOffsetOf(project.settings);
  }

  const runs = (
    await store.run.rows(
      `SELECT * FROM ${store.run.qt} WHERE "created_at" >= ? AND "created_at" <= ? ORDER BY "created_at", "id"`,
      [from, to],
    )
  ).filter(isMeasurement);
  const events = await new Repository<EventRow>(
    store.event.db,
    ENTITIES.event as EntityDef,
    store.event.clock,
  ).rows(
    `SELECT * FROM "event" WHERE "type" IN (?, ?) AND "created_at" >= ? AND "created_at" <= ? ORDER BY "created_at", "id"`,
    ["chat.reply", "voice.turn", from, to],
  );

  // Ownership and project: the sessions the rows sit on, kept when their agent is the human's.
  const agents = new Set(
    (await store.agent.list({ owner_human_id: opts.humanId })).map((a) => a.id),
  );
  const sessionIds = [...new Set([...runs, ...events].map((r) => r.session_id))];
  const sessions = (await inChunks(sessionIds, (ids) => store.session.list({ id: ids }))).filter(
    (s) => agents.has(s.agent_id),
  );
  const owned = new Set(sessions.map((s) => s.id));
  const inScope = new Set(
    sessions.filter((s) => !projectId || s.project_id === projectId).map((s) => s.id),
  );
  // A chat turn sits on the agent's one conversation session, whose `project_id` is the project
  // of the session's first turn (or none, when the daemon opened it for voice or speech): the
  // reply row's own `projectId`, the turn's active project, says which project the turn was in.
  const eventInScope = (e: EventRow): boolean => {
    if (!owned.has(e.session_id)) return false;
    if (!projectId) return true;
    const p = obj(e.payload);
    return e.type === "chat.reply" && "projectId" in p
      ? p.projectId === projectId
      : inScope.has(e.session_id);
  };

  // The critic's tier: the Review row whose evidence names the run (`run:<id>`).
  const criticRuns = runs.filter((r) => r.specialist === "critic" && inScope.has(r.session_id));
  const reviewTier = new Map<string, number>();
  if (criticRuns.length) {
    const reviewSessions = [...new Set(criticRuns.map((r) => r.session_id))];
    const reviews = await inChunks(reviewSessions, (ids) => store.review.list({ session_id: ids }));
    for (const rv of reviews)
      for (const ev of rv.evidence)
        if (typeof ev === "string" && ev.startsWith("run:")) reviewTier.set(ev.slice(4), rv.tier);
  }

  const samples: PerfSample[] = [];
  for (const r of runs) {
    if (!inScope.has(r.session_id)) continue;
    samples.push({
      runId: r.id,
      source: "run",
      mode: runMode(r, reviewTier.get(r.id), config.ladder),
      specialist: r.specialist,
      model: r.model,
      effort: r.effort,
      ttftMs: r.ttft_ms,
      durationMs: r.duration_ms,
      at: r.created_at,
    });
  }
  for (const e of events) {
    if (!eventInScope(e)) continue;
    const s = eventSample(e);
    if (s) samples.push(s);
  }

  const modes: PerformanceModeView[] = (Object.keys(MODE_DEFAULTS) as Mode[]).map((mode) => {
    const d = config.modeDefaults[mode] ?? MODE_DEFAULTS[mode];
    const mine = samples.filter((s) => s.mode === mode);
    const ttfts = mine.map((s) => s.ttftMs).filter((v): v is number => v !== null);
    const totals = mine.map((s) => s.durationMs).filter((v): v is number => v !== null);
    const figures = mine
      .map((s) => measured(d.targetKind, s))
      .filter((v): v is number => v !== null);
    const hasTarget = d.targetKind !== "by_task" && d.targetMs > 0 && figures.length > 0;
    const p90 = nearestRank(figures, 90);
    const offsetApplied = OFFSET_MODES.includes(mode);
    const cap = opts.effortCaps?.[mode];
    const modeOffset = offsetApplied ? offset : 0;
    // As the consumers compute it: the table's effort, or the principal's D.4 override of it
    // (the base the slider shifts, as the executor's `withModeEffort` and the intake's and
    // chat's `resolveRunSettings` take it), shifted by the slider, held at the cap.
    const override = agentEffortOverride(opts.agentModelConfig, mode);
    const table: Record<Mode, ModeDefault> = { ...MODE_DEFAULTS, ...config.modeDefaults };
    if (override) table[mode] = { ...table[mode], effort: override };
    const baseEffort = table[mode].effort;
    const effort = capEffort(modeEffort(mode, modeOffset, table), cap);
    const risk = riskEffortOf(mode, modeOffset, table, effort, cap);
    return {
      mode,
      label: MODE_LABELS[mode],
      targetMs: d.targetMs,
      targetKind: d.targetKind,
      tier: d.tier,
      baseEffort,
      effortSource: override ? ("agent" as const) : ("table" as const),
      effort,
      offsetApplied,
      maxEffort: cap ?? null,
      riskEffort: risk?.effort ?? null,
      riskTierFrom: risk?.from ?? null,
      samples: mine.length,
      ttftP50Ms: nearestRank(ttfts, 50),
      ttftP90Ms: nearestRank(ttfts, 90),
      totalP50Ms: nearestRank(totals, 50),
      totalP90Ms: nearestRank(totals, 90),
      withinTargetShare: hasTarget
        ? figures.filter((v) => v <= d.targetMs).length / figures.length
        : null,
      met: hasTarget && p90 !== null ? p90 <= d.targetMs : null,
      lastAt: mine.reduce<string | null>((a, s) => (a === null || s.at > a ? s.at : a), null),
    };
  });

  const recent = [...samples]
    .sort((a, b) => (a.at === b.at ? b.runId.localeCompare(a.runId) : b.at.localeCompare(a.at)))
    .slice(0, opts.recentLimit ?? PERFORMANCE_RECENT_LIMIT);
  return {
    generatedAt: opts.nowIso,
    projectId,
    days,
    from,
    effortOffset: offset,
    modes,
    recent,
  };
}
