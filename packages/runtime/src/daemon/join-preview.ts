import { DEFAULT_SESSION_CAP_CHF, formatChf } from "@forerunner/billing";
import type { ProjectRow, StateStore, TaskRow } from "@forerunner/state";
import { budgetAt } from "@forerunner/state/budget-chf";
import { isClosedRecord, MERGE_MODE_WORDS, mergeModeOf } from "../loop/merge-mode.ts";
import { type StatusPlace, statusIssuePolicy } from "../loop/status-board-words.ts";
import { moneyWords } from "../session/money-words.ts";
import { startPendingOf } from "../session/prepared-work.ts";
import {
  isLinkRefusal,
  type LinkIdentity,
  linkWords,
  type RepositoryIndex,
  type TogetherJoinFacts,
} from "../sources/repository-use.ts";
import { isTogether, TOGETHER_UNREADABLE, togetherOf } from "../sources/repository-words.ts";
import { researchReadsLine, webAccessOf } from "../wiring/web-access.ts";
import type { JoinPreviewView } from "./api-types.ts";
import {
  JOIN_REFUSED_CHOOSE,
  JOIN_REFUSED_NOT_YOURS,
  joinedIntoOf,
  joinMovesLine,
  joinRefusedDrafting,
  joinRefusedGone,
  joinRefusedHeldStart,
  joinRefusedMerging,
  joinRefusedNoLink,
  joinRefusedPlan,
  joinRefusedRunning,
  joinRefusedWaiting,
  joinStaysLine,
  keptTogetherLine,
  settingAppliesLine,
  sharedLinkSentence,
  togetherAlreadySentence,
  togetherGithubLine,
  togetherJoinSentence,
  togetherNameFor,
} from "./join-words.ts";

/**
 * Make one project (d1109-onerepo-join, D1, ADR 0117 amended 2026-11-16): which projects on this
 * computer share a repository or folder (made before one repository was one project), what the
 * dialog shows of each, and why a join cannot be made now. Everything here only reads; the moves
 * are `project.join`'s (`@forerunner/commands`), in one store transaction, after this module's
 * `joinRefusal` said nothing holds them.
 */

/** What the join's checks read beyond the store. */
export interface JoinDeps {
  store: StateStore;
  humanId: string;
  agentId: string | null;
  /** The index over this computer's projects (`RepositoryUse.index`), read now. */
  index(): Promise<RepositoryIndex>;
  /** The identities of a project's links (`RepositoryUse.identities`); a bad link is none. */
  identities(repos: readonly string[]): LinkIdentity[];
  /**
   * d1109-starts-engine (read only): when a session of the project kept to go on after its
   * Claude credential, or a Start kept for the reset, goes on ("at 15:40", or null when the time
   * is not known); undefined when none waits (`keptContinuationOf`, `keptStartOf`).
   */
  keptWaitWhen(projectId: string): Promise<string | null | undefined>;
  /** CHF per USD at the day's rate. */
  chfPerUsd(): number;
  /**
   * w8-together (OJ-11): the repository's own project for Work together, read from GitHub now
   * (`RepositoryUse.togetherJoinFacts`); throws a refusal in words. Absent: refused as GitHub
   * not answering.
   */
  togetherFacts?(projectId: string): Promise<TogetherJoinFacts>;
  /**
   * W8-join-2: the project's own old status pull request the press would close
   * (`StatusBoard.findOwnStatusPullRequest`), its number or null; throws what GitHub throws.
   */
  oldStatusPr?(project: ProjectRow): Promise<number | null>;
  /**
   * w8-shared-repo (W8b-left-25): where the project's status is now, as the status board says
   * (`StatusBoard.place`), for the dialog's Status line. Absent: no Status line.
   */
  statusPlace?(project: ProjectRow): StatusPlace;
}

/**
 * w8-shared-repo (W8b-left-25): the dialog's line of where a project's status is, from the
 * board's place: "Status: issue #12 on GitHub", "Status: the status issue on GitHub" (not written
 * yet, or GitHub did not answer), "Status: in the app"; none for a project whose repository's
 * marker names another project (it writes no status issue, D-W8-45). Before, "Status issue: On"
 * named the switch, which said Site had a status issue it does not have.
 */
export function statusFactLine(place: StatusPlace): string | null {
  switch (place.kind) {
    case "on":
      return `Status: issue #${place.issue} on GitHub`;
    case "not_yet":
    case "waiting":
      return "Status: the status issue on GitHub";
    case "other_project":
      return null;
    default:
      return "Status: in the app";
  }
}

/** The repository or folder two or more projects here share, with them oldest first. */
export interface SharedLink {
  link: { kind: "repo" | "folder"; locator: string };
  /** Every project here on the link, this one among them, oldest first. */
  projects: ProjectRow[];
}

const byAge = (a: ProjectRow, b: ProjectRow) =>
  a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);

/**
 * OJ-01: the projects on this computer that work in the same repository or folder as `project`
 * (the one index of d1109-onerepo-link: every spelling of a link is one), or null when it is the
 * only one. A removed or joined project uses nothing.
 */
export async function sharedLinkOf(
  deps: Pick<JoinDeps, "index" | "identities">,
  project: ProjectRow,
  index?: RepositoryIndex,
): Promise<SharedLink | null> {
  if (project.status === "archived") return null;
  const links = deps.identities(project.repos ?? []);
  if (!links.length) return null;
  const ix = index ?? (await deps.index());
  for (const link of links) {
    const others = ix.projectsUsing(link, project.id);
    if (!others.length) continue;
    const uses = [{ project, identity: link }, ...others].sort((a, b) =>
      byAge(a.project, b.project),
    );
    // Spelled as the oldest project has it, so every Overview of the set says the same.
    const first = uses[0]?.identity ?? link;
    return {
      link: { kind: link.kind, locator: linkWords(first, first) },
      projects: uses.map((u) => u.project),
    };
  }
  return null;
}

/** The card's field (`ProjectCard.sharesRepositoryWith`): the line and the others' names. */
export async function sharesRepositoryWith(
  deps: Pick<JoinDeps, "index" | "identities">,
  project: ProjectRow,
): Promise<JoinPreviewView["shared"] | null> {
  const shared = await sharedLinkOf(deps, project);
  if (!shared) return null;
  return {
    text: sharedLinkSentence(
      shared.projects.map((p) => p.name),
      shared.link,
    ),
    projects: shared.projects
      .filter((p) => p.id !== project.id)
      .map((p) => ({ id: p.id, name: p.name })),
  };
}

/**
 * Whether the project is this person's own (its members name their agent, they made it, or
 * nothing records an owner): a project only shared with them is another person's, and nothing
 * of another person is moved (the area's security line).
 */
export function ownsOwnProject(
  project: Pick<ProjectRow, "settings" | "author_human">,
  who: { humanId: string; agentId: string | null },
): boolean {
  const settings = (project.settings ?? {}) as { members?: unknown; shared_with?: unknown };
  const ids = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  const members = ids(settings.members);
  if (who.agentId !== null && members.includes(who.agentId)) return true;
  if (project.author_human && project.author_human === who.humanId) return true;
  // Shared with them by its owner: another person's project.
  if (ids(settings.shared_with).includes(who.humanId)) return false;
  return members.length === 0 && !project.author_human;
}

/** A session of the project that works now (never the chat's own row or a planning call). */
async function workingSession(
  store: StateStore,
  projectId: string,
): Promise<"work" | "planning" | null> {
  const rows = await store.session.list({
    project_id: projectId,
    status: ["running", "paused", "planned"],
  } as never);
  let planning = false;
  for (const s of rows) {
    if (s.summary === "conversation") continue;
    const plan = s.plan as { intake?: unknown } | null;
    if (plan && typeof plan === "object" && !Array.isArray(plan) && plan.intake) {
      planning = true;
      continue;
    }
    return "work";
  }
  return planning ? "planning" : null;
}

/** The project's plan card waits for the person (the intake's open card). */
async function planCardOpen(store: StateStore, projectId: string): Promise<boolean> {
  const open = await store.humanRequest.list({ project_id: projectId, status: "open" } as never, {
    limit: 1000,
  });
  return open.some((r) => {
    const key = (r.change_card as { key?: unknown } | null)?.key;
    return typeof key === "string" && key.startsWith("intake:");
  });
}

/** A merge of one of the project's pull requests is under way now (ADR 0111's `merging`). */
async function mergeInFlight(store: StateStore, projectId: string): Promise<boolean> {
  const rows = await store.mergeRecord.list({ project_id: projectId, state: "merging" } as never, {
    limit: 1,
  });
  return rows.length > 0;
}

/** What a join of these projects is asked as (ids or names already resolved to rows). */
export interface JoinRequest {
  keep: ProjectRow;
  close: ProjectRow[];
}

/**
 * Why the join cannot be made now, in one sentence; null when nothing holds it (OJ-02). The
 * shape first (a project gone, not the person's own, sharing no link), then what runs or waits
 * on either project (a session working, one waiting to go on, a held hands-off start), then the
 * closing projects' own holds (their plan waiting for an answer, a merge under way). Nothing
 * moves under a running worker, and nothing the person was told will go on is dropped.
 */
export async function joinRefusal(deps: JoinDeps, req: JoinRequest): Promise<string | null> {
  const { keep, close } = req;
  if (!close.length || close.some((c) => c.id === keep.id)) return JOIN_REFUSED_CHOOSE;
  const all = [keep, ...close];
  for (const p of all) {
    if (p.status === "archived" || joinedIntoOf(p)) return joinRefusedGone(p.name);
  }
  const who = { humanId: deps.humanId, agentId: deps.agentId };
  if (all.some((p) => !ownsOwnProject(p, who))) return JOIN_REFUSED_NOT_YOURS;
  const index = await deps.index();
  const shared = await sharedLinkOf(deps, keep, index);
  for (const c of close) {
    if (!shared?.projects.some((p) => p.id === c.id)) return joinRefusedNoLink([keep.name, c.name]);
  }
  // OJ-11: a pair of which one is worked on together keeps that one (the project GitHub knows).
  const together = close.find((c) => isTogether(c));
  if (together && !isTogether(keep)) return keptTogetherLine(together.name);
  return holdsOf(deps, all, close);
}

/**
 * What runs or waits on the projects (a session working, being drafted, waiting to go on, a held
 * hands-off start), then the closing projects' own holds (a plan waiting for its answer, a merge
 * under way): one sentence, or null. Make one project and Work together share it.
 */
async function holdsOf(
  deps: JoinDeps,
  all: readonly ProjectRow[],
  close: readonly ProjectRow[],
): Promise<string | null> {
  for (const p of all) {
    const working = await workingSession(deps.store, p.id);
    if (working === "work") return joinRefusedRunning(p.name);
    if (working === "planning") return joinRefusedDrafting(p.name);
  }
  for (const p of all) {
    const when = await deps.keptWaitWhen(p.id);
    if (when !== undefined) return joinRefusedWaiting(p.name, when);
    if (startPendingOf(p)) return joinRefusedHeldStart(p.name);
  }
  for (const c of close) {
    if (await planCardOpen(deps.store, c.id)) return joinRefusedPlan(c.name);
    if (await mergeInFlight(deps.store, c.id)) return joinRefusedMerging(c.name);
  }
  return null;
}

/**
 * w8-together (OJ-11, W8-join-1): why Work together for a project already here cannot be made
 * now, in one sentence; null when nothing holds it. The project's own shape first (gone, joined,
 * not the person's own, worked on together already), then what runs or waits on it, as Make one
 * project says it. GitHub's answer (the repository's project, read at the press) is the
 * command's, through `RepositoryUse.togetherJoinFacts`.
 */
export async function togetherJoinRefusal(
  deps: JoinDeps,
  project: ProjectRow,
): Promise<string | null> {
  if (project.status === "archived" || joinedIntoOf(project)) return joinRefusedGone(project.name);
  if (!ownsOwnProject(project, { humanId: deps.humanId, agentId: deps.agentId }))
    return JOIN_REFUSED_NOT_YOURS;
  if (isTogether(project)) return togetherAlreadySentence(project.name);
  return holdsOf(deps, [project], [project]);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "CHF 3.20", never "CHF 0.00" for an amount above zero. */
function chfWords(chfMicro: number): string {
  return moneyWords(formatChf(chfMicro), chfMicro);
}

/** A project's budget per session as Settings names it (CHF 5.00 unless set). */
export function sessionBudgetWords(p: Pick<ProjectRow, "settings">, chfPerUsd: number): string {
  const s = p.settings as { session_cap_usd_micro?: unknown; session_cap_chf_micro?: unknown };
  if (typeof s.session_cap_usd_micro === "number" && s.session_cap_usd_micro > 0) {
    const chf =
      typeof s.session_cap_chf_micro === "number"
        ? s.session_cap_chf_micro
        : Math.round(s.session_cap_usd_micro * chfPerUsd);
    return chfWords(chf);
  }
  return chfWords(DEFAULT_SESSION_CAP_CHF * 1_000_000);
}

/**
 * A project's budget in all ("no project budget" for 0: only the monthly cap limits it).
 * w8j-chf-budgets (W8j-chf-project): the CHF set, as set (`budgetAt`), at any rate.
 */
export function projectBudgetWords(
  p: Pick<ProjectRow, "budget_usd_micro" | "budget_chf_micro">,
  chfPerUsd: number,
): string {
  const at = budgetAt(p, chfPerUsd);
  return at.usdMicro > 0 ? chfWords(at.chfMicro) : "no project budget";
}

/** Whether the project's link is a repository on the host (who merges applies only there). */
function onRepository(deps: Pick<JoinDeps, "identities">, p: ProjectRow): boolean {
  return deps.identities(p.repos ?? []).some((l) => l.kind === "repo");
}

/**
 * The pull requests of the tasks that are open on GitHub as the store knows it (L4-github-114):
 * a task's pull request that is neither merged (its own, or merged through another) nor closed
 * there (`isClosedRecord`: the watcher read the close), and a take-out pull request that waits.
 * Before, a pull request closed on GitHub counted as open, beside its row's "Accepted · pull
 * request closed".
 */
async function openPullRequests(store: StateStore, tasks: readonly TaskRow[]): Promise<number> {
  let n = 0;
  for (const t of tasks) {
    if (!t.pr_url || t.status === "cancelled") continue;
    const record = await store.mergeRecord.forTask(t.id);
    const ofThis = record?.pr_url === t.pr_url ? record : undefined;
    if (ofThis?.take_out_state === "open") n += 1;
    if (ofThis?.state === "merged" || (ofThis && isClosedRecord(ofThis))) continue;
    n += 1;
  }
  return n;
}

/** The status issue switch's name among the settings the dialog compares. */
const STATUS_ISSUE_LABEL = "Status issue";

/** One project's lines in the dialog, and its settings as the dialog compares them. */
async function projectFacts(
  deps: JoinDeps,
  p: ProjectRow,
  rate: number,
): Promise<{
  view: JoinPreviewView["projects"][number];
  own: { label: string; value: string }[];
}> {
  const tasks = await deps.store.task.list({ project_id: p.id } as never, { limit: 5000 });
  const done = tasks.filter((t) => t.status === "done").length;
  const open = tasks.filter((t) => t.status !== "done" && t.status !== "cancelled").length;
  const prs = await openPullRequests(deps.store, tasks);
  const spent = await deps.store.costLedger.sum({ projectId: p.id });
  const own: { label: string; value: string }[] = [
    { label: "Budget per session", value: sessionBudgetWords(p, rate) },
    { label: "Project budget", value: projectBudgetWords(p, rate) },
    ...(onRepository(deps, p)
      ? [{ label: "Who merges", value: MERGE_MODE_WORDS[mergeModeOf(p.settings)] }]
      : []),
    // w8-status-write: the status issue's switch (the status pull request went; amendment 2).
    ...(onRepository(deps, p)
      ? [{ label: STATUS_ISSUE_LABEL, value: statusIssuePolicy(p).on ? "On" : "Off" }]
      : []),
    {
      label: "Research reads",
      value: researchReadsLine(webAccessOf(p.settings)).replace(/^Research reads: /, ""),
    },
  ];
  const taskWords =
    open && done
      ? `${plural(open, "open task")}, ${done} done`
      : open
        ? plural(open, "open task")
        : done
          ? `${plural(done, "task")} done`
          : "No tasks yet";
  // W8b-left-25: the Status line says where the status is (the board's place), not the switch;
  // a project that writes none has none. The switch stays in `own` for the settings it compares.
  const status =
    onRepository(deps, p) && deps.statusPlace ? statusFactLine(deps.statusPlace(p)) : null;
  return {
    own,
    view: {
      id: p.id,
      name: p.name,
      together: isTogether(p),
      lines: [
        taskWords,
        ...(prs ? [plural(prs, "open pull request")] : []),
        // W8b-left-25 (design section 5 rule 5): no zero figure.
        ...(spent.chf_micro > 0 ? [`Spent so far: ${chfWords(spent.chf_micro)}`] : []),
        ...own.flatMap((s) =>
          s.label === STATUS_ISSUE_LABEL && deps.statusPlace
            ? status
              ? [status]
              : []
            : [`${s.label}: ${s.value}`],
        ),
      ],
    },
  };
}

/**
 * w8-together (OJ-11, W8-join-1, -2): the together form of the dialog
 * (`GET /projects/:id/join-preview?together=1`): the project here with its facts, the repository's
 * project read from GitHub now (its name, never from the page or the model), the one sentence of
 * what the press does, the one line of what it writes on GitHub (only the project's own old
 * status pull request is closed, if an earlier version of this install opened one), what stays,
 * and what holds it now (GitHub not answering among them: nothing moves then).
 */
export async function togetherPreview(
  deps: JoinDeps,
  project: ProjectRow,
): Promise<JoinPreviewView> {
  let refusal = await togetherJoinRefusal(deps, project);
  let name: string | null = null;
  let id: string | null = null;
  let oldPr: number | null = null;
  let theirs = false;
  if (!refusal) {
    try {
      const read = await (deps.togetherFacts?.(project.id) ??
        Promise.reject(new Error("no GitHub")));
      name = await togetherNameFor(deps.store, read.name, project, read.revive);
      id = read.id;
      theirs = read.markerIsTheirs === true;
      oldPr = (await deps.oldStatusPr?.(project)) ?? null;
    } catch (e) {
      // A refusal in words (the repository's answer); anything else is GitHub not answering.
      refusal = isLinkRefusal(e) ? e.message : TOGETHER_UNREADABLE;
    }
  }
  // W8b-left-25: a project whose repository's marker names the other Forerunner's project writes
  // no status issue (D-W8-45), whatever the board saw so far: its facts name none.
  const facts = await projectFacts(
    theirs && deps.statusPlace
      ? { ...deps, statusPlace: () => ({ kind: "other_project", repo: "", projectName: name }) }
      : deps,
    project,
    deps.chfPerUsd(),
  );
  return {
    projectId: project.id,
    shared: null,
    projects: [facts.view],
    ifKept: {},
    keepOnly: null,
    keepOnlyLine: null,
    together: {
      projectId: id,
      name,
      sentence: name ? togetherJoinSentence(project.name, name) : null,
      github: name ? togetherGithubLine(project.name, oldPr) : null,
      stays: joinStaysLine([project.name]),
      refusal,
    },
  };
}

/**
 * OJ-05: the dialog's facts (GET /projects/:id/join-preview): each project with its open and done
 * tasks, open pull requests, what it spent so far in CHF, its budget per session, project budget,
 * who merges and what research reads; and, for each project as the kept one, what moves, what
 * stays, each setting of the kept project that differs and what holds the join now.
 */
export async function joinPreview(
  deps: JoinDeps,
  project: ProjectRow,
  withIds: readonly string[],
): Promise<JoinPreviewView> {
  const shared = await sharedLinkOf(deps, project);
  const rows = shared
    ? shared.projects.filter(
        (p) => p.id === project.id || !withIds.length || withIds.includes(p.id),
      )
    : [project];
  const rate = deps.chfPerUsd();
  const projects: JoinPreviewView["projects"] = [];
  const settings = new Map<string, { label: string; value: string }[]>();
  for (const p of rows) {
    const facts = await projectFacts(deps, p, rate);
    settings.set(p.id, facts.own);
    projects.push(facts.view);
  }
  const ifKept: JoinPreviewView["ifKept"] = {};
  for (const keep of rows) {
    const close = rows.filter((p) => p.id !== keep.id);
    const names = close.map((p) => p.name);
    const mine = settings.get(keep.id) ?? [];
    const differs: string[] = [];
    for (const s of mine) {
      if (
        close.some(
          (c) => (settings.get(c.id) ?? []).find((x) => x.label === s.label)?.value !== s.value,
        )
      )
        // Inside the sentence a value reads in lower case ("you press Merge"), an amount as it is.
        differs.push(
          settingAppliesLine(
            s.label,
            keep.name,
            /^CHF /.test(s.value) ? s.value : s.value.charAt(0).toLowerCase() + s.value.slice(1),
          ),
        );
    }
    ifKept[keep.id] = {
      moves: close.length ? joinMovesLine(keep.name, names) : "",
      stays: close.length ? joinStaysLine(names) : "",
      settings: differs,
      refusal: await joinRefusal(deps, { keep, close }),
    };
  }
  const together = rows.find((p) => isTogether(p));
  return {
    projectId: project.id,
    shared: shared
      ? {
          text: sharedLinkSentence(
            shared.projects.map((p) => p.name),
            shared.link,
          ),
          projects: shared.projects
            .filter((p) => p.id !== project.id)
            .map((p) => ({ id: p.id, name: p.name })),
        }
      : null,
    projects,
    ifKept,
    keepOnly: together ? together.id : null,
    keepOnlyLine: together ? keptTogetherLine(togetherOf(together)?.name || together.name) : null,
    together: null,
  };
}
