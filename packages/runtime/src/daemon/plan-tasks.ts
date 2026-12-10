import { formatChf, usdToChfMicro } from "@forerunner/billing";
import type { HumanRequestRow, ProjectRow, TaskRow } from "@forerunner/state";
import { specialistsInOrder } from "../helpers/words.ts";
import { canonicalSpecialistName } from "../registry/specialist-names.ts";
import { PERSON_SPECIALIST } from "../session/person-questions.ts";
import { type ShapedPlan, shapeProjectPlan } from "../session/project-plan.ts";
import {
  namedSkillsNow,
  notOnForTaskLine,
  shownFor,
  skillsSeenFor,
  skillsShownOf,
  taskSkillsNow,
} from "../skills/plan.ts";
import { webAccessOf } from "../wiring/web-access.ts";
import type { CredentialRunsOn, HumanRequestView } from "./api-types.ts";
import { oversizedPlanNote, reviewMayWaitUnderRow } from "./oversize-words.ts";

/**
 * An open plan card's tasks as this install would run them now (U-078, the credential chooser;
 * C-68): who does each (the registry's name for the one the plan names, or the name as planned
 * when this install has none of that name, so the card can say the task would wait for the
 * person), and where it runs and why (`RuntimeApp.chooser.forTask`, the same sentence New task
 * and Settings show). Read when the Inbox is shown (design §5 rule 4: true now).
 */
export type PlanTaskView = NonNullable<HumanRequestView["planTasks"]>[number];

export interface PlanTasksDeps {
  /** Whether this install has a runnable specialist of that (canonical) name. */
  has(name: string): boolean;
  forTask(input: {
    specialist: string;
    projectId: string | null;
    task: { title: string; outcome: string; acceptance_criteria: readonly string[] };
  }): Promise<CredentialRunsOn | null>;
  /**
   * W15B-07: whether the specialist reads web pages (its registry entry names the page reader).
   * Absent: no task's note says it reads no website.
   */
  readsWeb?(name: string): boolean;
  /**
   * D4 (d1109-oversize-start): what a session of the project may spend on its tasks (its session
   * cap less the fifth kept for reviews, as the Start dialog's default) and the day's rate: a task
   * whose figure alone is more gets the note that it pauses with its work kept and asks to
   * continue. `usdMicro` is read only for an open plan card (the Inbox's other cards ask
   * nothing). Absent: no task gets it.
   */
  workBudget?: { usdMicro(): Promise<number>; chfPerUsd: number };
  /**
   * w8g-start-tail (W8g-sm2-rate): the daemon's rate (`RuntimeApp.chfPerUsd`, the one the start
   * line says the plan's figure at): each task's figure is sent as Money at it, so the card's CHF
   * and the start line's are one. Absent: no `estimate` (the card converts at the default rate).
   */
  chfPerUsd?: number;
  /**
   * skills-agents (SK-26, SK-32): the names of the skills on now for a specialist in the project
   * (`RuntimeApp.skills.onFor`). A task's `skills` is what its run would get of these: the names
   * the plan gave it that are on (`skillsNote` says which are not), or every one when the plan
   * named none. Absent: no task says skills.
   */
  skillsOn?(projectId: string, specialist: string): readonly string[];
  /**
   * What a task of the plan is estimated to cost now, as the Start dialog prices the task the
   * plan writes (`planEstimateUsdMicro` over the learned estimates; the leftovers of wave 7:
   * the card showed the plan's bounded guess while the Start dialog showed that figure times
   * the learned ratio). `project` shapes the plan as the apply does (its tier and budget per
   * task). Absent: the plan's own figure.
   */
  estimate?: {
    /** W15B-07: its `settings` (when given) hold the site rule the notes read. */
    project: Pick<ProjectRow, "name" | "small_project_mode"> &
      Partial<Pick<ProjectRow, "settings">>;
    of(
      task: Pick<
        TaskRow,
        | "specialist"
        | "risk_tier"
        | "est_cost_usd_micro"
        | "budget_usd_micro"
        | "actual_cost_usd_micro"
      > &
        Partial<
          Pick<TaskRow, "outcome" | "acceptance_criteria" | "skills" | "skills_seen" | "project_id">
        >,
    ): number;
  };
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
/** SK-26: the skills a plan task names, as the plan reads them (one name alone is a list). */
const plannedNames = (v: unknown): string[] | null =>
  typeof v === "string" ? [v.trim()] : Array.isArray(v) ? strings(v).map((s) => s.trim()) : null;

/** The plan's tasks in the order the card lists them: each milestone's, then the loose ones. */
function planTasksOfCard(card: unknown): Record<string, unknown>[] | null {
  if (!isRecord(card) || !str(card.key)?.startsWith("intake:")) return null;
  const proposal = card.proposal;
  if (!isRecord(proposal) || !isRecord(proposal.plan)) return null;
  const plan = proposal.plan;
  const milestones = (Array.isArray(plan.milestones) ? plan.milestones : []).filter(isRecord);
  return [
    ...milestones.flatMap((m) => (Array.isArray(m.tasks) ? m.tasks : []).filter(isRecord)),
    ...(Array.isArray(plan.tasks) ? plan.tasks : []).filter(isRecord),
  ];
}

/** The first session's figure per plan task key (the plan's bounded guess, what the task stores). */
function firstSessionFigures(card: unknown): Map<string, number> {
  const out = new Map<string, number>();
  if (!isRecord(card) || !isRecord(card.proposal)) return out;
  const first = card.proposal.firstSession;
  if (!isRecord(first) || !Array.isArray(first.items)) return out;
  for (const i of first.items.filter(isRecord)) {
    const key = str(i.key);
    const n = typeof i.estimateUsdMicro === "number" ? i.estimateUsdMicro : null;
    if (key && n !== null && Number.isFinite(n)) out.set(key, Math.max(0, Math.round(n)));
  }
  return out;
}

/** The plan as the apply writes it, by task key; null when it does not shape. */
function shapedByKey(
  card: unknown,
  project: Pick<ProjectRow, "name" | "small_project_mode">,
): Map<string, ShapedPlan["unassigned"][number]> | null {
  if (!isRecord(card) || !isRecord(card.proposal) || !isRecord(card.proposal.plan)) return null;
  let shaped: ShapedPlan;
  try {
    shaped = shapeProjectPlan(card.proposal.plan as never, project);
  } catch {
    return null;
  }
  const out = new Map<string, ShapedPlan["unassigned"][number]>();
  for (const t of [...shaped.milestones.flatMap((m) => m.tasks), ...shaped.unassigned])
    if (t.key) out.set(t.key, t);
  return out;
}

/**
 * W15B-07 (W15-33's plan-card line): a task whose specialist reads web pages, in a project whose
 * "Web pages research may read" is "Only these websites" with no website on the list, reads
 * nothing (the rule fails closed, R-failopen); the card says so under the task.
 */
export const READS_NO_WEBSITE_NOTE =
  'Reads no website: this project\'s "only these websites" list is empty. Add websites in Settings, or Change the plan.';

/** The note under a plan task of `specialist` (a specialist of this install), or null. */
function planTaskNote(specialist: string | null, deps: PlanTasksDeps): string | null {
  if (!specialist || !deps.readsWeb?.(specialist)) return null;
  const settings = deps.estimate?.project.settings;
  if (!settings) return null;
  const rule = webAccessOf(settings);
  return rule.mode === "only" && rule.only.length === 0 ? READS_NO_WEBSITE_NOTE : null;
}

/** `planTasks` of an open plan card; null for any other card, or one that is answered. */
export async function planTaskViews(
  row: Pick<HumanRequestRow, "change_card" | "project_id" | "status">,
  deps: PlanTasksDeps,
): Promise<PlanTaskView[] | null> {
  if (row.status !== "open") return null;
  const tasks = planTasksOfCard(row.change_card);
  if (!tasks) return null;
  const figures = firstSessionFigures(row.change_card);
  const shaped = deps.estimate ? shapedByKey(row.change_card, deps.estimate.project) : null;
  // F20 fixup (ADR 0124's amendment of 2026-12-10): what the planner was shown of each
  // specialist's skills, as the card kept it. A task's list is read as the approval will store
  // it: a skill on now for its specialist that the planner was not shown joins it here too. A
  // card filed before it was kept reads the plan's names alone.
  const shown = skillsShownOf(row.change_card);
  const seenOf = (names: readonly string[] | null | undefined, specialist: string) =>
    shown ? skillsSeenFor(names, specialist, shownFor(shown, specialist)) : null;
  const estimateOf = (key: string | null, person: boolean): number | null => {
    const figure = key !== null ? figures.get(key) : undefined;
    if (figure === undefined) return null;
    // The person's questions cost nothing (no specialist runs), whatever the reply guessed.
    if (person) return 0;
    const t = key !== null ? shaped?.get(key) : undefined;
    if (!deps.estimate || !t) return figure;
    return deps.estimate.of({
      specialist: t.specialist,
      risk_tier: t.riskTier,
      est_cost_usd_micro: figure,
      budget_usd_micro: t.budgetUsdMicro,
      actual_cost_usd_micro: 0,
      // d1116-budget-all: the review part grows with the task's size, as the Start dialog prices
      // the row the plan writes (its outcome and criteria), so the two say one figure.
      outcome: t.outcome,
      acceptance_criteria: t.acceptanceCriteria,
      // SK-26, SK-27: the listing of the skills the plan names for it (every one on when none),
      // read from the card's project (without it the listing priced nothing: skills-agents).
      skills: t.skills,
      // F20 fixup: with a skill on since that the planner was not shown, as the run gets it.
      skills_seen: seenOf(t.skills, t.specialist ?? "coder"),
      ...(row.project_id ? { project_id: row.project_id } : {}),
    });
  };
  // D4: the note under a task larger than the project's session work budget (once per card).
  const workUsd = deps.workBudget ? await deps.workBudget.usdMicro().catch(() => null) : null;
  const workChf =
    workUsd !== null && deps.workBudget
      ? usdToChfMicro(Math.max(0, Math.round(workUsd)), deps.workBudget.chfPerUsd)
      : 0;
  const oversizedNote = (figure: number | null): string | null =>
    workUsd !== null && figure !== null && figure > workUsd
      ? oversizedPlanNote({ chfMicro: workChf, text: formatChf(workChf) })
      : null;
  // l4-selftasks-101 (live check 4, LC-C30; the owner's answer 8: "it should get a warning, but
  // it should get done anyway"): a task whose own budget the plan sets below its estimate with
  // its review (the figure before the budget caps it) gets the Start dialog's line on the card.
  // W8f-left-34: under the task's own row, so the row's title is not said again.
  const reviewMayWaitOf = (key: string | null): string | null => {
    const t = key !== null ? shaped?.get(key) : undefined;
    const figure = key !== null ? figures.get(key) : undefined;
    if (!t || !deps.estimate || !deps.workBudget || !(t.budgetUsdMicro > 0)) return null;
    const whole = deps.estimate.of({
      specialist: t.specialist,
      risk_tier: t.riskTier,
      est_cost_usd_micro: figure ?? 0,
      budget_usd_micro: 0,
      actual_cost_usd_micro: 0,
      outcome: t.outcome,
      acceptance_criteria: t.acceptanceCriteria,
      skills: t.skills,
      skills_seen: seenOf(t.skills, t.specialist ?? "coder"),
      ...(row.project_id ? { project_id: row.project_id } : {}),
    });
    if (whole < t.budgetUsdMicro) return null;
    const chfMicro = usdToChfMicro(t.budgetUsdMicro, deps.workBudget.chfPerUsd);
    return reviewMayWaitUnderRow({ chfMicro, text: formatChf(chfMicro) });
  };
  const out: PlanTaskView[] = [];
  for (const t of tasks) {
    const title = str(t.title);
    if (!title) continue;
    const named = str(t.specialist);
    const canonical = named ? canonicalSpecialistName(named) : null;
    const person = canonical === PERSON_SPECIALIST;
    const known = canonical && !person && deps.has(canonical) ? canonical : null;
    const estimateUsdMicro = estimateOf(str(t.key), person);
    // D4: said only when the task is larger than a session (absent otherwise, as from an
    // older service).
    const oversized = oversizedNote(estimateUsdMicro);
    // SK-26, SK-32: the skills its run would get now (a task with no specialist named is the
    // coder's, as the executor runs it); none said for the person's questions or a specialist
    // this install does not have.
    const runsAs = person ? null : (known ?? (named ? null : "coder"));
    const on =
      runsAs && row.project_id && deps.skillsOn ? deps.skillsOn(row.project_id, runsAs) : null;
    // F20 fixup: with each skill on for it now that the planner was not shown.
    const skillsNow =
      runsAs && on
        ? taskSkillsNow(
            namedSkillsNow(
              plannedNames(t.skills),
              seenOf(plannedNames(t.skills), runsAs),
              runsAs,
              on,
            ),
            on,
          )
        : null;
    out.push({
      key: str(t.key),
      title,
      specialist: known,
      unknown: named && !person && !known ? named : null,
      estimateUsdMicro,
      ...(deps.chfPerUsd !== undefined
        ? {
            estimate:
              estimateUsdMicro === null
                ? null
                : {
                    usdMicro: estimateUsdMicro,
                    chfMicro: usdToChfMicro(Math.max(0, estimateUsdMicro), deps.chfPerUsd),
                  },
          }
        : {}),
      runsOn: known
        ? await deps
            .forTask({
              specialist: known,
              projectId: row.project_id,
              task: {
                title,
                outcome: str(t.outcome) ?? "",
                acceptance_criteria: strings(t.acceptanceCriteria),
              },
            })
            .catch(() => null)
        : null,
      note:
        [planTaskNote(known, deps), person ? null : reviewMayWaitOf(str(t.key))]
          .filter((n): n is string => !!n)
          .join(" ") || null,
      ...(oversized ? { oversized } : {}),
      // SK-26, SK-32: said only when there is something to say (absent otherwise, as from an
      // older service): the skills its run would get, and the names the plan gave it that are
      // not on for its specialist.
      ...(skillsNow?.skills ? { skills: skillsNow.skills } : {}),
      ...(skillsNow && runsAs && skillsNow.dropped.length > 0
        ? { skillsNote: notOnForTaskLine(skillsNow.dropped, runsAs) }
        : {}),
    });
  }
  return onceForThePlan(out);
}

/**
 * helpers-core (HL-8, ADR 0125): an open plan card's sentence for each specialist its tasks run
 * as (each once, in plan order; a task naming none is the coder's, as the executor runs it; the
 * person's questions and specialists this install does not have say none) that may use helpers
 * here (`helpersLine`: `RuntimeApp.helpers.lineFor`). Empty for any other card. fixup2 of
 * helpers-visible (item G): each specialist's tasks go with it (their risk tier and the budget
 * the plan gives each, as the apply writes them when the card's project shapes them), so a
 * specialist none of whose tasks has room for a helper gets no sentence.
 */
export async function planHelperLines(
  row: Pick<HumanRequestRow, "change_card" | "status"> &
    Partial<Pick<HumanRequestRow, "project_id">>,
  deps: Pick<PlanTasksDeps, "has"> & {
    helpersLine(specialist: string, tasks: readonly PlanHelperTask[]): Promise<string | null>;
    /** The card's project, to shape the plan as the apply does (each task's tier and budget). */
    project?: Pick<ProjectRow, "name" | "small_project_mode">;
  },
): Promise<string[]> {
  if (row.status !== "open") return [];
  const tasks = planTasksOfCard(row.change_card);
  if (!tasks) return [];
  const shaped = deps.project ? shapedByKey(row.change_card, deps.project) : null;
  const runsAs = tasks.map((t) => {
    if (!str(t.title)) return null;
    const named = str(t.specialist);
    const canonical = named ? canonicalSpecialistName(named) : null;
    if (canonical === PERSON_SPECIALIST) return null;
    if (!named) return "coder";
    return canonical && deps.has(canonical) ? canonical : null;
  });
  const tasksOf = new Map<string, PlanHelperTask[]>();
  tasks.forEach((t, i) => {
    const specialist = runsAs[i];
    if (!specialist) return;
    const key = str(t.key);
    const s = key ? shaped?.get(key) : undefined;
    const budget = s
      ? s.budgetUsdMicro
      : typeof t.budgetUsdMicro === "number" && Number.isFinite(t.budgetUsdMicro)
        ? Math.max(0, Math.round(t.budgetUsdMicro))
        : 0;
    const risk = s ? s.riskTier : typeof t.riskTier === "number" ? t.riskTier : 1;
    tasksOf.set(specialist, [
      ...(tasksOf.get(specialist) ?? []),
      {
        risk_tier: risk,
        attempt: 0,
        budget_usd_micro: budget,
        actual_cost_usd_micro: 0,
        ...(s
          ? { title: s.title, outcome: s.outcome, acceptance_criteria: s.acceptanceCriteria }
          : {}),
        ...(row.project_id ? { project_id: row.project_id } : {}),
      },
    ]);
  });
  const out: string[] = [];
  for (const specialist of specialistsInOrder(runsAs)) {
    const line = await deps
      .helpersLine(specialist, tasksOf.get(specialist) ?? [])
      .catch(() => null);
    if (line) out.push(line);
  }
  return out;
}

/** fixup2 of helpers-visible (item G): a plan task as `planHelperLines` hands it to `helpersLine`. */
export type PlanHelperTask = Pick<
  TaskRow,
  "risk_tier" | "attempt" | "budget_usd_micro" | "actual_cost_usd_micro"
> &
  Partial<Pick<TaskRow, "project_id" | "title" | "outcome" | "acceptance_criteria">>;

/**
 * sk-carried-nc (W8j-pm5-phoneplan): the figure of each plan task as the daemon priced it when
 * it filed the card (`change_card.plan_figures`, task key to micro-USD: `planTaskViews` over the
 * learned estimates, what the desktop's card showed then). A reader with no registry and no
 * learned estimates (the state service, for the phone) shows these, never the plan's own bounded
 * guess (d1116-budget-all BA-6: a third figure beside the card's and the Start dialog's). Null
 * when the card holds none (filed before, or the pricing failed).
 */
export function storedPlanFigures(card: unknown): Map<string, number> | null {
  if (!isRecord(card) || !isRecord(card.plan_figures)) return null;
  const out = new Map<string, number>();
  for (const [key, n] of Object.entries(card.plan_figures))
    if (typeof n === "number" && Number.isFinite(n)) out.set(key, Math.max(0, Math.round(n)));
  return out.size > 0 ? out : null;
}

/**
 * The figures `planTaskViews` gives an open plan card, by task key, to keep on the card
 * (`plan_figures`, read back by `storedPlanFigures`); the person's own tasks cost nothing and are
 * left out, as is a task with no figure.
 */
export function planFiguresOf(views: readonly PlanTaskView[] | null): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of views ?? [])
    if (v.key !== null && typeof v.estimateUsdMicro === "number") out[v.key] = v.estimateUsdMicro;
  return out;
}

/**
 * sk-carried-nc (W8j-pm5-phoneplan): `planTasks` of an open plan card for a reader with no
 * registry, credentials or learned estimates (the state service, so the phone's plan card lists
 * each task with its figure and the total as the desktop's does): each task's figure kept on the
 * card (`storedPlanFigures`; 0 for the person's questions) with its CHF at `chfPerUsd`, who the
 * plan names (its registry spelling; null for the person and for "the agent chooses"), and
 * nothing of where it runs or of its notes (the credential chooser and the project's limits are
 * the daemon's, true when it shows them). Null for any other card, an answered one, or one that
 * holds no figures (the phone then shows the plan's own, as the desktop does from an older
 * service).
 */
export function storedPlanTaskViews(
  row: Pick<HumanRequestRow, "change_card" | "status">,
  chfPerUsd: number,
): PlanTaskView[] | null {
  if (row.status !== "open") return null;
  const tasks = planTasksOfCard(row.change_card);
  const figures = storedPlanFigures(row.change_card);
  if (!tasks || !figures) return null;
  const out: PlanTaskView[] = [];
  for (const t of tasks) {
    const title = str(t.title);
    if (!title) continue;
    const key = str(t.key);
    const named = str(t.specialist);
    const canonical = named ? canonicalSpecialistName(named) : null;
    const person = canonical === PERSON_SPECIALIST;
    const figure = person ? 0 : key !== null ? (figures.get(key) ?? null) : null;
    out.push({
      key,
      title,
      specialist: person ? null : canonical,
      unknown: null,
      runsOn: null,
      estimateUsdMicro: figure,
      estimate:
        figure === null ? null : { usdMicro: figure, chfMicro: usdToChfMicro(figure, chfPerUsd) },
      note: null,
    });
  }
  return out;
}

/** '"A", "B" and "C"', or '"A", "B", "C" and 2 more' (design §5 rule 5), titles cut at a word. */
function namedTasks(titles: readonly string[]): string {
  const q = (t: string) => {
    const s = t.replace(/\s+/g, " ").trim();
    if (s.length <= 40) return `"${s}"`;
    const cut = s.slice(0, 39);
    const space = cut.lastIndexOf(" ");
    return `"${(space > 20 ? cut.slice(0, space) : cut).trimEnd()}…"`;
  };
  const shown = titles.slice(0, 3).map(q);
  if (titles.length > 3) return `${shown.join(", ")} and ${titles.length - 3} more`;
  return shown.length <= 1
    ? (shown[0] ?? "")
    : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
}

/**
 * A runs-on line the same for several tasks ("On your subscription this task's tests will not
 * run: commands cannot run there.") is said once, under the first of them, for all of them, and
 * names them (W15-86: up to three titles, then "and N more"; before, "the tests of 2 tasks"
 * named none). P7-14: the plan card repeated it under every code task.
 */
function onceForThePlan(tasks: PlanTaskView[]): PlanTaskView[] {
  const count = new Map<string, number>();
  const titles = new Map<string, string[]>();
  for (const t of tasks)
    if (t.runsOn?.line) {
      count.set(t.runsOn.line, (count.get(t.runsOn.line) ?? 0) + 1);
      titles.set(t.runsOn.line, [...(titles.get(t.runsOn.line) ?? []), t.title]);
    }
  const said = new Set<string>();
  return tasks.map((t) => {
    const line = t.runsOn?.line;
    const n = line ? (count.get(line) ?? 0) : 0;
    if (!line || n < 2 || !t.runsOn) return t;
    if (said.has(line)) return { ...t, runsOn: { ...t.runsOn, line: null } };
    said.add(line);
    return {
      ...t,
      runsOn: {
        ...t.runsOn,
        // "this task" is one: with several the line names them (W15-86).
        line: line.replace(
          /\bthis task's tests will not run\b/,
          `the tests of ${namedTasks(titles.get(line) ?? [])} will not run`,
        ),
      },
    };
  });
}
