import {
  DEFAULT_TASK_PRIORITY,
  readPriority,
  type TaskPriority,
} from "@forerunner/runtime/priority";
import type { HumanRequestView } from "../api/client.ts";
import { aboutChf, chfWords, floorToCents, usdMicroToChfMicro } from "./money.ts";
import { decisionLine, planTotalWords } from "./plan-card.ts";

/*
 * The plan card's reading (design §3.3): the plan from a request's change card, each task's
 * figure and the total line, and the decision line. One helper for the desktop's Inbox
 * (`pages/InboxPage.tsx`, its IntakeCard) and the phone's (`mobile/screens/InboxScreen.tsx`,
 * sk-carried-nc W8j-pm5-phoneplan), so both say the same tasks, figures and decision.
 */

/** A plan task as the intake card shows it. */
export interface IntakeCardTask {
  key: string | null;
  title: string;
  riskTier: number | null;
  /** Low, medium or high (U-041); a card filed before holds the model's number, read as its level. */
  priority: TaskPriority;
  dependsOn: string[];
  specialist: string | null;
}

/**
 * The intake proposal (spec A.2, ADR 0055) read off a request's change card: the daemon's
 * `change_card.key` is `intake:<project>` and `proposal` carries the plan, the docs and the
 * first-session plan in the shape the runtime validated. Read defensively: a card that does
 * not fit is shown as the raw JSON instead.
 */
export interface IntakeCardView {
  milestones: { name: string; targetDate: string | null; tasks: IntakeCardTask[] }[];
  looseTasks: IntakeCardTask[];
  /** The drafted docs, the first decision (`docs/decisions/0001-…`) first (U-073). */
  docs: { path: string; text: string }[];
  firstSession: {
    summary: string;
    /** `key` is the plan task's key (unique in a proposal the runtime accepted). */
    items: { key: string; title: string; estimateUsdMicro: number }[];
  };
  docsTarget: "repository" | "workspace" | null;
  /**
   * d1109-onerepo-link (OR-08): the plan-only form (a new brief for a project with work, every
   * plan of a project worked on together): its approval writes tasks and no document, so the
   * card says nothing about where documents go (design section 5 rule 9).
   */
  planOnly: boolean;
  costUsdMicro: number | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" ? v : null);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

function taskOf(v: unknown): IntakeCardTask | null {
  if (!isRecord(v)) return null;
  const title = str(v.title);
  if (title === null) return null;
  return {
    key: str(v.key),
    title,
    riskTier: num(v.riskTier),
    priority: readPriority(v.priority) ?? DEFAULT_TASK_PRIORITY,
    dependsOn: strings(v.dependsOn),
    specialist: str(v.specialist),
  };
}

/** A decision doc the intake drafts (`docs/decisions/0001-<slug>.md`). */
export const isDecisionDoc = (path: string): boolean =>
  /^docs\/decisions\/\d{4}-.+\.md$/.test(path);

export function intakeCardOf(card: unknown): IntakeCardView | null {
  if (!isRecord(card) || !str(card.key)?.startsWith("intake:")) return null;
  const proposal = card.proposal;
  if (!isRecord(proposal) || !isRecord(proposal.plan) || !isRecord(proposal.firstSession))
    return null;
  const plan = proposal.plan;
  const milestones = (Array.isArray(plan.milestones) ? plan.milestones : [])
    .filter(isRecord)
    .map((m) => ({
      name: str(m.name) ?? "(unnamed)",
      targetDate: str(m.targetDate),
      tasks: (Array.isArray(m.tasks) ? m.tasks : [])
        .map(taskOf)
        .filter((t): t is IntakeCardTask => t !== null),
    }));
  const looseTasks = (Array.isArray(plan.tasks) ? plan.tasks : [])
    .map(taskOf)
    .filter((t): t is IntakeCardTask => t !== null);
  const titles = new Map<string, string>();
  for (const t of [...milestones.flatMap((m) => m.tasks), ...looseTasks])
    if (t.key !== null) titles.set(t.key, t.title);
  const first = proposal.firstSession;
  const items = (Array.isArray(first.items) ? first.items : []).filter(isRecord).map((i) => {
    const key = str(i.key) ?? "";
    return { key, title: titles.get(key) ?? key, estimateUsdMicro: num(i.estimateUsdMicro) ?? 0 };
  });
  const target = str(card.docs_target);
  return {
    milestones,
    looseTasks,
    docs: isRecord(proposal.docs)
      ? Object.entries(proposal.docs)
          .map(([path, text]) => ({ path, text: str(text) ?? "" }))
          .sort((a, b) => Number(isDecisionDoc(b.path)) - Number(isDecisionDoc(a.path)))
      : [],
    firstSession: { summary: str(first.summary) ?? "", items },
    docsTarget: target === "repository" || target === "workspace" ? target : null,
    planOnly: card.plan_only === true,
    costUsdMicro: num(card.cost_usd_micro),
  };
}

/**
 * The plan card's total line (design §3.3): what the plan costs, and, for a first plan to a
 * repository, that its docs go there as a pull request. A plan-only card (d1109-onerepo-link,
 * OR-08) writes no document, so it says nothing about documents (design section 5 rule 9; the
 * review of the fix saw "the docs go to the project's repository as a pull request" on Add to
 * it's card and on every plan of a project worked on together). The real-daemon test reads the
 * daemon's own card through this.
 */
export function intakeTotalLine(card: IntakeCardView, totalWords: string): string {
  return card.docsTarget === "repository" && !card.planOnly
    ? `${totalWords.replace(/\.$/, "")}; the docs go to the project's repository as a pull request.`
    : totalWords;
}

/**
 * The plan card's decision line (design §3.3): "Decision: " and the decision the drafted record
 * makes in one or two sentences, or null when the card has no decision record (a plan-only card)
 * or the record says no decision. The real-daemon test reads the daemon's own card through this
 * (L4-github-104: a first plan whose reply left the record out is asked for it once).
 */
export function intakeDecisionLine(card: IntakeCardView): string | null {
  const decision = card.docs.find((d) => isDecisionDoc(d.path));
  const decided = decision ? decisionLine(decision.text) : null;
  return decided ? `Decision: ${decided}` : null;
}

/** The daemon's view of one plan task (U-078, C-68), by key, else by title. */
export function planTaskOf(planTasks: HumanRequestView["planTasks"], t: IntakeCardTask) {
  return planTasks?.find((p) => (t.key !== null ? p.key === t.key : p.title === t.title)) ?? null;
}

/**
 * The plan card's money as the person reads it: each task's figure (the daemon's, as the Start
 * dialog will price the task once written: the learned estimate; else the plan's own) and the
 * total line ("About CHF 1.04 for the 3 tasks."). W15-72: the total is the sum of the figures
 * the rows show (each rounded to the centime), so they add up as read; under a centime in all it
 * reads "less than CHF 0.01". Exported so the real-daemon case reads the card's figure as shown
 * (w8g-start-money, W8f-left-24: Approve and start's start line says the same figure).
 *
 * w8g-start-tail (W8g-sm2-rate): each figure is in CHF at the daemon's rate, the one the start
 * line says the plan's figure at: the daemon's Money per plan task (`planTasks[].estimate`), and
 * a figure the daemon sent in USD only (the plan's own, from an older service) at the rate those
 * Money pairs carry. Before, the card converted at the UI's default (0.80) whatever the daemon's
 * rate was (FORERUNNER_CHF_PER_USD), so the card and the start line said two figures.
 */
export function intakeCardTotal(
  card: IntakeCardView,
  planTasks: HumanRequestView["planTasks"],
): {
  costOf: (t: IntakeCardTask) => number | undefined;
  /** The task's figure in CHF micro-units at the daemon's rate; undefined when not known. */
  chfOf: (t: IntakeCardTask) => number | undefined;
  /** The row's figure as the card shows it ("about CHF 0.20"); null when not known. */
  rowWords: (t: IntakeCardTask) => string | null;
  /** The tasks a specialist does (the person's left out). */
  agentTasks: number;
  /** The total as the card shows it, in CHF micro-units (the rows' rounded figures). */
  shownChfMicro: number;
  totalWords: string;
} {
  const tasks = [...card.milestones.flatMap((m) => m.tasks), ...card.looseTasks];
  const isPerson = (t: IntakeCardTask) => t.specialist === "person";
  const estimate = new Map(card.firstSession.items.map((i) => [i.key, i.estimateUsdMicro]));
  // The daemon's rate, as its Money pairs carry it (the largest figure, so rounding is least).
  const rate =
    (planTasks ?? [])
      .map((p) => p.estimate)
      .filter((m): m is NonNullable<typeof m> => !!m && m.usdMicro > 0 && m.chfMicro > 0)
      .sort((a, b) => b.usdMicro - a.usdMicro)[0] ?? undefined;
  const costOf = (t: IntakeCardTask) => {
    const now = planTaskOf(planTasks, t)?.estimateUsdMicro;
    if (typeof now === "number") return now;
    return t.key !== null ? estimate.get(t.key) : undefined;
  };
  const chfOf = (t: IntakeCardTask) => {
    const money = planTaskOf(planTasks, t)?.estimate;
    if (money) return money.chfMicro;
    const usd = costOf(t);
    return usd === undefined ? undefined : usdMicroToChfMicro(usd, rate);
  };
  const agentTasks = tasks.filter((t) => !isPerson(t));
  const estimated = agentTasks.filter((t) => chfOf(t) !== undefined);
  // A01 (ADR 0008): each row says its figure in whole centimes toward zero, so the total adds
  // the same cut figures (before: half-up, as the rows said them then).
  const shownChf = (chf: number) => floorToCents(Math.round(chf));
  const exactChf = estimated.reduce((s, t) => s + (chfOf(t) ?? 0), 0);
  const shownTotal = estimated.reduce((s, t) => s + shownChf(chfOf(t) ?? 0), 0);
  const shownChfMicro = shownTotal > 0 ? shownTotal : exactChf;
  return {
    costOf,
    chfOf,
    rowWords: (t) => {
      const chf = chfOf(t);
      return chf === undefined ? null : aboutChf(chf);
    },
    agentTasks: agentTasks.length,
    shownChfMicro,
    totalWords: planTotalWords({
      agentTasks: agentTasks.length,
      estimated: estimated.length,
      total: chfWords(shownChfMicro),
      personTasks: agentTasks.length < tasks.length,
    }),
  };
}
