import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import {
  basename,
  type Clock,
  cannotHoldOf,
  cannotHoldSentence,
  errorMessage,
  ForerunnerError,
  gitFolderOf,
  hasGitFolder,
  historyOutside,
  join,
  keepHistoryOutside,
  linkOnTheWay,
  log,
  safeSegment,
} from "@forerunner/platform";
import type { TaskExecutionResult, TaskExecutor, WaitingPullRequest } from "@forerunner/runtime";
import { type GithubLimit, githubLimitOf } from "@forerunner/runtime/github-limit-words";
import { repositoryOfLink } from "@forerunner/runtime/sources/locators";
import {
  buildsOn,
  type HumanRequestRow,
  type JsonObject,
  type JsonValue,
  type StateStore,
  type TaskRow,
} from "@forerunner/state";
import { ensureBaseBranch } from "./base-branch.ts";
// branch-rules.ts reads DEPS_BASE_REF from this module; both are used only inside functions.
import { holdsMergedWork, ownChangeId } from "./branch-rules.ts";
import {
  bringOutside,
  type CopyMarks,
  changedOutside,
  changedThere,
  copyFits,
  copyFolder,
} from "./folder-copy.ts";
import { FolderInStep } from "./folder-in-step.ts";
import {
  type ChangedByOthers,
  type FolderSteps,
  FolderWork,
  type FolderWorkMoved,
  type FolderWorkState,
  type RunChanges,
  type StayedFile,
} from "./folder-work.ts";
import {
  GitOps,
  type GitTokenSource,
  gitAuthFor,
  HISTORY_MAX_FILE_BYTES,
  resolveGitToken,
} from "./git.ts";
import { GITHUB_DID_NOT_ANSWER } from "./github.ts";
import {
  copyLocalOnlyBack,
  copyLocalOnlyIn,
  excludeCommandCaches,
  excludeNeverPushed,
  FORERUNNER_OWN_DIRS,
  hasLocalOnlyCopy,
  isNeverPushed,
  keptBesideSentence,
  LOCAL_ONLY_DIR,
  NEVER_PUSHED,
  recoverLocalOnlyCopies,
  refuseForeignGit,
  underNeverPushed,
} from "./local-only.ts";
import { pushFailedWords, pushFailure } from "./push-words.ts";
import {
  runningFromBaseRef,
  runningRef,
  setAsideRef,
  setAsideWipRef,
  wipRef,
} from "./task-refs.ts";
import type { GitHost, MergeMethod, PullRequestInfo, RepoRef } from "./types.ts";
// A worktree a step works in now: a rebuild never touches one that a run, a resolved conflict,
// another rebuild or the merge step is using (`inWorktree` waits for it, `tryWorktree` skips).
import { inWorktree, tryWorktree } from "./worktree-lock.ts";

/**
 * Branch-and-PR flow around a task executor (spec F: code changes only via branches and PRs,
 * rebase before PR, conflicts the agent cannot resolve become a human request).
 *
 * 1. Clone the project repository into a per-task worktree (or reuse it).
 * 2. Create the task branch, run the inner executor with `worktree` pointing at it.
 * 3. Commit everything, fetch, rebase onto the base branch; on conflict the branch is pushed
 *    as it is (so the person can resolve it) and a blocking request asks the person (U-028).
 * 4. Push and open (or update) a pull request; record its URL on the task.
 *
 * The conflict request's options each lead somewhere (the runtime's `syncPrAnswers` applies
 * the answer, the next run of the task reads it from the request's card):
 *
 *   "I put them together" -> the task goes back to `ready`; its next run takes the branch the person
 *       pushed (else the worktree's), checks it against the base (rebasing when the base is not
 *       in it yet; a conflict that is still there files a new request), pushes it and opens the
 *       pull request. The inner executor is not run again: the work is done.
 *   "Do the task again" -> the task goes back to `ready`; its next run
 *       starts the branch again from the current base, runs the inner executor and replaces
 *       the old branch on the host.
 *   "Cancel the task" -> the task is cancelled.
 */
export const REBASE_CONFLICT_KEY = "githost:rebase_conflict";
export const REBASE_CONFLICT_OPTIONS = [
  "Do the task again",
  "I put them together",
  "Cancel the task",
] as const;
/** The words a card filed before ADR 0137 offers; its answers mean the same. */
const EARLIER_CONFLICT_OPTIONS = [
  "I resolved it",
  "Drop the branch and retry from scratch",
  "Cancel the task",
];
export type RebaseConflictAnswer = "resolved" | "drop" | "cancel";
/** The card's `outcome` once the runtime applied the answer; the next run reads the first two. */
export type RebaseConflictOutcome = "resolved" | "dropped" | "cancelled";

/**
 * The conflict card's steps (exact text): with the branch on GitHub, fetch it, bring the base in,
 * push and answer; with the work only on this computer (its push refused, or a commit pushed to
 * the branch on GitHub meanwhile conflicts with it), where the folder is and what to bring in.
 */
export function conflictCardSteps(c: {
  pushed: boolean;
  pushedMeanwhile: boolean;
  branch: string;
  repo: string;
  base: string;
  files: string;
  dir: string;
  after: string;
}): string[] {
  const answer = `Answer "I put them together": ${c.after}`;
  if (c.pushed)
    return [
      `Fetch ${c.branch} from ${c.repo} and bring ${c.base} into it (rebase onto ${c.base} or merge ${c.base}), resolving ${c.files}`,
      `Push ${c.branch} to ${c.repo}`,
      answer,
    ];
  // w8h-words-redo (W8h-ghw3-jargon): what to bring in, in the person's words; before, git's
  // remote-tracking names ("merge origin/fr/… into it", "rebase onto origin/main").
  if (c.pushedMeanwhile)
    return [
      `The work is only on this computer, in ${c.dir}: merge what was pushed to ${c.branch} on GitHub into it there, resolving ${c.files}, and commit`,
      `Push ${c.branch} to ${c.repo}`,
      answer,
    ];
  return [
    `The branch ${c.branch} is only on this computer, in ${c.dir}: bring in the latest ${c.base} from GitHub there (rebase onto it or merge it), resolving ${c.files}, and commit`,
    `Push ${c.branch} to ${c.repo} if you can`,
    answer,
  ];
}

/**
 * A change-card field the runtime sets on a task's answered card when the answer redoes the task
 * from the base (a rebuild card's Redo, `syncPrAnswers`; the fix-up of R-rebuildcard): the
 * task's next run starts its branch again from the base, as "Drop the branch and retry from
 * scratch" does, and the open pull request gets the new work. Before, the redo resumed the open
 * pull request's branch, rebuilt it again and stopped at the same conflict. Used once, as a
 * conflict answer is (`consumed_at`, once a run reached review or filed a new conflict card).
 */
export const REDO_FROM_BASE_FIELD = "redo_from_base";

/** The answer of a rebase conflict request as one of its options, or null. */
export function rebaseConflictAnswer(answer: JsonValue | null): RebaseConflictAnswer | null {
  const v = answerText(answer);
  if (v === null) return null;
  const [drop, resolved, cancel] = REBASE_CONFLICT_OPTIONS.map((o) => o.toLowerCase());
  if (v === resolved || /^(resolved|i resolved( it)?|fixed|i fixed it)$/.test(v)) return "resolved";
  if (
    v === drop ||
    /^(drop|drop the branch|retry|retry from scratch|drop the branch and retry from scratch)$/.test(
      v,
    )
  )
    return "drop";
  if (v === cancel || /^(cancel|cancelled|canceled)$/.test(v)) return "cancel";
  return null;
}

/** Whether a request is a rebase conflict request (its card key, or the options of one filed before the key). */
export function isRebaseConflictRequest(
  row: Pick<HumanRequestRow, "kind" | "task_id" | "options" | "change_card">,
): boolean {
  if (row.kind !== "decision" || !row.task_id) return false;
  const key = (row.change_card as JsonObject | null)?.key;
  if (typeof key === "string") return key === REBASE_CONFLICT_KEY;
  return (
    row.options.length === EARLIER_CONFLICT_OPTIONS.length &&
    EARLIER_CONFLICT_OPTIONS.every((o, i) => row.options[i] === o)
  );
}

/** The string of an inbox answer (the text itself, or an object's `choice` / `answer`), normalised. */
function answerText(answer: JsonValue | null): string | null {
  const raw =
    typeof answer === "string"
      ? answer
      : answer && typeof answer === "object" && !Array.isArray(answer)
        ? ((answer as JsonObject).choice ?? (answer as JsonObject).answer)
        : null;
  if (typeof raw !== "string") return null;
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

export interface PrTaskExecutorDeps {
  store: StateStore;
  clock: Clock;
  host: GitHost;
  /** Inner executor that does the work inside the worktree. */
  inner: TaskExecutor & { withWorktree?: (dir: string) => TaskExecutor };
  /** Resolves a project's repository: clone URL, owner/name, base branch. */
  repoFor: (task: TaskRow) => Promise<{ clone: string; repo: RepoRef; base: string } | null>;
  /**
   * The folder a task of a project without a repository works in (U-037): the project's
   * workspace, `<data>/projects/<id>/workspace`, where the intake writes its docs. Null (or
   * absent) runs the inner executor with no folder, as before.
   */
  workspaceFor?: (task: TaskRow) => Promise<string | null>;
  /**
   * W1 (ADR 0127): why the person's own folder cannot be worked in now (it is gone, or on a drive
   * that is not connected), in one sentence, or null. With a sentence the task waits on it
   * (`needs_human`) and nothing is run or spent; the folder is never made anew.
   */
  workspaceHold?: (task: TaskRow) => Promise<string | null>;
  /**
   * ADR 0135: before a task works in the folder of a project that is on GitHub too, what is new
   * there is brought into the folder. A failure is logged and the task works on what is here.
   */
  beforeFolderRun?: (task: TaskRow) => Promise<unknown>;
  /**
   * W1 (ADR 0127): who changes what in the project's folder while a run works in it
   * (`FolderWriters`, runtime): the run's steps, or the person. Absent: every change is the run's.
   */
  folderSteps?: FolderSteps;
  /** The wait before a file in the folder that could not be written is tried again (tests). */
  waitForFile?: (tries: number) => Promise<void>;
  /**
   * W1 (ADR 0127): whether a task's work is in the project's folder has changed (`task.folder_work`,
   * what its row and its drawer offer): a run left some, the person took it out or put it back, a
   * cancel set it aside.
   */
  folderWorkIs?: (
    taskId: string,
    state: FolderWorkState | null,
    /** Of a work that is out: the files that still hold some of it. */
    left: readonly string[],
  ) => Promise<void>;
  worktreeRoot: string;
  /** The person's token, or a function that reads it for each task (U-082). */
  token?: GitTokenSource;
  identity?: { name: string; email: string };
  /**
   * w8-shared-repo (W8-repo-1, D-W8-10): before a task's clone and again when GitHub refuses its
   * push, the one sentence of what this install's GitHub account must ask for on the task's
   * repository (it can only read it, or cannot see it), or null. With a sentence the task waits
   * on it (`needs_human`, its card's Try again once access is given) instead of failing; before a
   * clone nothing runs, so nothing is spent.
   */
  accessHold?: (task: TaskRow) => Promise<string | null>;
  /** Branch naming; default fr/<task-id-prefix>-<slug>. */
  branchFor?: (task: TaskRow) => string;
  /**
   * The project's Local only folder on this computer (merged-copy, ADR 0113: `ProjectDocs
   * .localOnlyFolder`, in the project's copy): copied into the task's worktree before each run
   * and back after it (`local-only.ts`), so the agent (and the Docker sandbox, which mounts only
   * the worktree) can use it. Null (or absent): the project has none.
   */
  localOnlyFor?: (task: TaskRow) => Promise<string | null>;
  /**
   * The project's setting "Push unfinished work to GitHub" (budget-resume, default off): a
   * paused task's work in progress is pushed to its branch on the host too. Off, it stays on
   * this computer (a push starts the repository's automatic checks and co-workers see it).
   */
  pushUnfinishedFor?: (task: TaskRow) => Promise<boolean>;
  /**
   * w8j-quit-wait (W8i-cm-quitwait): counts a push to GitHub while it runs (a run's push and its
   * pull request, kept work pushed at a Start), so Quit waits for it and says so ("Finishing a
   * push to GitHub"); the daemon's `Finishing`. Absent, nothing is counted.
   */
  whilePushing?: <T>(work: () => Promise<T>) => Promise<T>;
  /**
   * F18 (U-107, round 3): runs before a task's branch is made (not when a run takes its branch
   * up again): the runtime's `DocsRepair.beforeTaskBranch`, which rebuilds one of Forerunner's
   * own open docs pull requests that adds or changes a standard doc this task writes, so the two
   * never change the same file. A failure is logged and the task runs as before. Absent: nothing.
   */
  beforeBranch?: (task: TaskRow) => Promise<void>;
}

type ExecuteCtx = Parameters<TaskExecutor["execute"]>[0];
type Target = { clone: string; repo: RepoRef; base: string };

/** The person's answer to the task's last rebase conflict, not yet used by a run. */
interface ConflictAnswer {
  row: HumanRequestRow;
  outcome: "resolved" | "dropped";
}

/**
 * The commit a task's own work starts from when it builds on unmerged work (C-49, ADR 0106):
 * the default branch with the branches of the done tasks it waits for whose pull requests are
 * not merged yet. Kept in the task's worktree; the critic's diff and the task's changed files
 * are measured from it, so the dependencies' work is never taken for the task's. Absent when
 * the task builds on the default branch alone (the diff is then the branch's own).
 */
export const DEPS_BASE_REF = "refs/forerunner/deps-base";

/** A done task this task waits for whose pull request is still open on the host. */
export interface UnmergedDependency {
  taskId: string;
  title: string;
  branch: string;
  number: number;
  url: string;
}

/** '#1 ("A") and #2 ("B")': the pull requests a task's own builds on, for its PR's words. */
export function pullRequestsText(deps: readonly UnmergedDependency[]): string {
  const each = deps.map((d) => `#${d.number} ("${d.title.replace(/\s+/g, " ").trim()}")`);
  return each.length <= 1
    ? (each[0] ?? "")
    : `${each.slice(0, -1).join(", ")} and ${each[each.length - 1]}`;
}

/** "a", "a and b", "a, b and c". */
function andList(items: readonly string[]): string {
  return items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * What a pull request that carries unmerged work says about it (C-49, ADR 0111): which pull
 * requests it builds on, that it includes their changes, and how to merge it so nothing is
 * copied or conflicts: those first (GitHub's Squash on either one first conflicts when this one
 * changed their files), or Merge in Forerunner, which merges them in order with merge commits.
 * Never "Merge in any order": that held only for GitHub's "Create a merge commit".
 */
export function buildsOnText(deps: readonly Pick<UnmergedDependency, "number">[]): string {
  if (!deps.length) return "";
  const numbers = andList(deps.map((d) => `#${d.number}`));
  return `Builds on ${numbers} (not merged yet): this pull request includes ${deps.length === 1 ? "its" : "their"} changes. Merge ${numbers} first, or use Merge in Forerunner, which merges them in order.`;
}

/**
 * A pull request body with its "Builds on" paragraph replaced by `line` (removed when `line` is
 * empty, added after the first paragraph when it has none): what a dependent pull request says
 * once what it builds on changed (merged, closed, redone; ADR 0111).
 */
export function withBuildsOn(body: string, line: string): string {
  const paras = body.split(/\n{2,}/);
  const at = paras.findIndex((p) => /^Builds on #\d/.test(p.trim()));
  if (at >= 0) {
    if (line) paras[at] = line;
    else paras.splice(at, 1);
  } else if (line) paras.splice(Math.min(1, paras.length), 0, line);
  return paras.join("\n\n");
}

/**
 * Where a dependent branch's worktree records each dependency its marker (`DEPS_BASE_REF`)
 * holds: one ref per dependency task, naming the commit of that task's branch merged in. A
 * rebuild reads them when a dependency's pull request is merged, closed or redone.
 */
export const DEPS_HELD_PREFIX = "refs/forerunner/deps/";
export function depsHeldRef(taskId: string): string {
  return `${DEPS_HELD_PREFIX}${safeSegment(taskId)}`;
}

/**
 * W15-02: a rebuild made in a task's folder whose push has not gone through yet names its head
 * here, and keeps what to put back under `REBUILD_BEFORE_PREFIX` (the marker and the held refs
 * as they were). Cleared once the push went through or the rebuild was put back; one left by a
 * stop of the app is undone at the next rebuild of the folder (`undoUnpushedRebuild`).
 */
export const REBUILD_PENDING_REF = "refs/forerunner/rebuild-pending";
export const REBUILD_BEFORE_PREFIX = "refs/forerunner/rebuild-before/";

async function markUnpushedRebuild(
  git: GitOps,
  after: string,
  marker: string | null,
  heldRefs: readonly { ref: string; sha: string }[],
): Promise<void> {
  await clearUnpushedRebuild(git);
  if (marker) await git.setRef(`${REBUILD_BEFORE_PREFIX}deps-base`, marker);
  for (const h of heldRefs)
    await git.setRef(`${REBUILD_BEFORE_PREFIX}${h.ref.slice("refs/forerunner/".length)}`, h.sha);
  await git.setRef(REBUILD_PENDING_REF, after);
}

async function clearUnpushedRebuild(git: GitOps): Promise<void> {
  for (const r of await git.refsUnder(REBUILD_BEFORE_PREFIX)) await git.setRef(r.ref, null);
  await git.setRef(REBUILD_PENDING_REF, null);
}

/**
 * W15-02: what holds a done task's folder from a rebuild, which starts the branch again from
 * GitHub's: `changes`, files nobody committed; `commits`, a commit on the task's branch (or the
 * folder's HEAD) that GitHub's branch does not have and that is not Forerunner's own unpushed
 * step. Forerunner's own: a merge of the base onto GitHub's head (the merge step's update cut
 * short before its push, `merge.ts` `unpushedBaseMerge`) and work-in-progress commits
 * (`WIP_SUBJECT`, kept under `wipRef` too); its own rebuild cut short is put back before this
 * is asked (`REBUILD_PENDING_REF`). Anything else is the person's and is never reset away; a
 * commit nobody can tell is held, not dropped (fails closed). Null: nothing holds it.
 */
export async function folderHold(
  git: GitOps,
  branch: string,
  base: string,
): Promise<"changes" | "commits" | null> {
  if ((await git.status()).dirty) return "changes";
  const host = `origin/${branch}`;
  const hostHead = await git.resolveRef(host);
  if (!hostHead) return null;
  const tips = new Set<string>();
  for (const ref of [`refs/heads/${branch}`, "HEAD"]) {
    const sha = await git.resolveRef(ref);
    if (sha) tips.add(sha);
  }
  for (const tip of tips) {
    if (await git.isAncestor(tip, hostHead)) continue;
    const parents = await git.parentsOf(tip);
    if (
      parents.length === 2 &&
      parents[0] === hostHead &&
      (await git.isAncestor(parents[1] as string, `origin/${base}`))
    )
      continue;
    const subjects = await git.subjectsBetween(hostHead, tip);
    if (subjects.length && subjects.every((s) => s.startsWith(WIP_SUBJECT))) continue;
    return "commits";
  }
  return null;
}

/**
 * W15B-01: Forerunner's own task commit whose push has not gone through yet (a refused push, the
 * app stopped between the commit and the push) names its head here; cleared once the push went
 * through. A reset of the branch at the task's next run drops that commit as it always did: the
 * run makes it again. It is never the person's (`personsCommitAtRisk`).
 */
export const RUN_UNPUSHED_REF = "refs/forerunner/run-unpushed";

/**
 * W8d-left-4 (w8-feed-tail): the finished work of a run whose push GitHub refused because the
 * account may not push there (any more): its branch, the commit, the run's report and its files,
 * kept in the task folder's git directory. The task's next run, once the access is back, pushes
 * that branch and opens its pull request with no model call, so the person never pays twice for
 * work already done; when the branch no longer holds that commit the work runs again.
 */
export const PUSH_HELD_FILE = "forerunner-push-held.json";

interface PushHeld {
  taskId: string;
  branch: string;
  sha: string;
  summary: string;
  changedFiles: string[];
  /**
   * W8e-left-4: whether the run's own push was a forced one (an open pull request, a branch
   * the person dropped, work in progress pushed earlier), so the kept push is forced exactly
   * there. Absent from a record kept before.
   */
  force?: boolean;
  /**
   * w8g-github-work (W8f-left-1): kept because GitHub did not answer at the run's push or its
   * pull request (not refused for the account's access): the pull request opens with no model
   * call once GitHub answers (`openWaitingPullRequest`), and a later run of the task (a send-back,
   * a Redo) goes on from this commit as its work in progress.
   */
  waitsForGitHub?: boolean;
  /** The session whose run did the work: its pull request says "Opened by Forerunner in" it. */
  sessionId?: string;
  startedAt?: string | null;
  /**
   * w8h-github-work-rest (W8g-ghw-push): the head of the task's branch on GitHub as this computer
   * knew it when the work was kept (null: GitHub had no such branch then). A commit on the branch
   * that is not this one, pushed there meanwhile, is brought in by a merge before the kept push,
   * never forced over (`bringInPushedMeanwhile`). Absent from a record kept before it.
   */
  hostSha?: string | null;
  /**
   * w8j-quit-wait (W8i-ma-quitpush): kept ahead of the run's own push (`keepAhead`), from the
   * fetch before it to its pull request, and still here: that push did not finish (Quit or an end
   * of the process cut it short), although GitHub may well have answered. Kept and opened as work
   * that waits for GitHub is (`waitsForGitHub` is set with it); the line that says its pull
   * request opened never says "GitHub answered" (`WaitingPullRequest.cutShort`).
   */
  cutShort?: boolean;
}

/**
 * w8g-github-work (W8f-left-1): each project's repository address (its clone URL, the repository
 * and its default branch) as GitHub last gave it, in the task folders' root, so a task goes on
 * from it when GitHub does not answer. Only what GitHub answers to anyone with the repository's
 * read access; no token, no person's data.
 */
export const KNOWN_REPOSITORIES_FILE = "forerunner-repositories.json";

/**
 * w8g-github-work (W8f-left-1): whether `e` says GitHub did not answer (a refused connection,
 * DNS, a timeout, an answer cut short), never an answer that refused: the API client's own
 * error (`GITHUB_DID_NOT_ANSWER`, or its words from a client that does not mark it), and git's
 * network failures (a fetch, a clone or a push that never reached GitHub, or a GitHub 5xx).
 */
export function githubDidNotAnswer(e: unknown): boolean {
  if (e instanceof ForerunnerError) {
    if (e.details.reason === GITHUB_DID_NOT_ANSWER) return true;
    if (
      e.code === "provider_error" &&
      /^GitHub API (?:unreachable at |at \S+ did not answer in time)/.test(e.message)
    )
      return true;
    if (e.code === "timeout" && /^git (?:clone|fetch|push|ls-remote)\b/.test(e.message))
      return true;
  }
  const said = errorMessage(e);
  if (!/^git (?:clone|fetch|push|ls-remote)\b[^:\r\n]*? failed:/i.test(said)) return false;
  const status = /returned error: (\d{3})/i.exec(said)?.[1];
  if (status) return status.startsWith("5");
  return pushFailure(e).kind === "unreachable";
}

/**
 * w8j-carried-rest (W8j-rvquit-failedpush): the push ended before GitHub answered it: git was
 * ended by a signal (its process killed), or the connection to GitHub was cut while it pushed
 * ("the remote end hung up unexpectedly"). GitHub's own answer (a refusal, a rejected update, a
 * declined hook, no access) is never a cut, whatever stopped the session meanwhile.
 */
export function pushCutShort(e: unknown): boolean {
  if (e instanceof ForerunnerError && typeof e.details.signal === "string") return true;
  const said = errorMessage(e);
  if (!/^git push\b[^:\r\n]*? failed:/i.test(said)) return false;
  if (/\[(?:remote )?rejected\]|\bdenied\b|\bdeclined\b|non-fast-forward|stale info/i.test(said))
    return false;
  return /the remote end hung up unexpectedly|unexpected disconnect|early EOF/i.test(said);
}

/**
 * W8f-left-1: a task that cannot begin without GitHub (no copy of the repository here and git
 * cannot reach GitHub, or its address is not known here yet): no model call, no cost; the runner
 * says it in words (`githubWait`).
 */
function githubWaitResult(): TaskExecutionResult {
  return {
    outcome: "needs_human",
    summary: "GitHub did not answer, so the task could not begin.",
    costUsdMicro: 0,
    githubWait: true,
  };
}

/**
 * W15B-01: the run's summary when a resume (the task's branch as GitHub has it) would drop a
 * commit of the person's in the task's folder. The runner turns it into the task's reason and
 * the cannot-run card ('"X" could not run. <this>', Try again / Cancel task).
 */
export const HELD_FOR_COMMIT_RESUME =
  "Its task folder has a commit that is not on GitHub: push it or undo it, then press Try again.";

/** W15B-01: the same for a redo from the base (the branch keeps its name while its PR is open). */
export function heldForCommitRedo(base: string): string {
  return `Its task folder has a commit that is not on GitHub, and doing the task again from ${base} would drop it: undo it or keep it on another branch, then press Try again.`;
}

/**
 * Forerunner's own merge subjects (`mergeMessage`, `dependencyBase`, a resume's "Bring in", the
 * merge step's base merge): what `personsCommitAtRisk` reads a merge by when this git cannot
 * tell whether the merge holds anything of its own (before 2.38).
 */
const OWN_MERGE_SUBJECT = /^(?:Bring in |Build on "|Merge \S+ into \S+$)/;

/**
 * W15B-01 (the sibling of W15-02 at a run's start): whether resetting the task's branch with
 * `checkout -B` would drop a commit of the person's. Every reset of `executeIn` asks it: the
 * resume from GitHub's branch, the redo from the base while the pull request keeps the branch's
 * name, and the start from the base of a task whose earlier run opened no pull request (it
 * failed, timed out, changed nothing or its push was refused: the branch keeps its name, and
 * GitHub may have no branch of it at all). The commits at risk are those of the task's local
 * branch, and of the folder's HEAD while it is on that branch or on no branch (a HEAD on
 * another branch keeps its commits), that the reset would leave on no branch. Not at risk is what
 * something else still holds: any branch on GitHub as this folder fetched it, or as it was before
 * a later push replaced it (the remote-tracking reflog of the task's branch: the person rewrote
 * it there), the folder's other branches (the person kept the commit there), and Forerunner's
 * own unpushed states: its task commit whose push did not go through (`RUN_UNPUSHED_REF`), its
 * rebuild (`REBUILD_PENDING_REF`) and the base its work builds on (`DEPS_BASE_REF`, the held
 * dependencies). Of the commits left, Forerunner's work in progress (`WIP_SUBJECT`) and a merge
 * that holds nothing of its own (its tree is the clean merge of its parents: a base or
 * dependency merge) are not the person's either. Anything else holds the task, never reset away
 * (fails closed), and so does a list too long to read. Changes nobody committed are not read
 * here: a run cut short sets them aside first (kept under `failedRef`, as before).
 */
export async function personsCommitAtRisk(git: GitOps, branch: string): Promise<boolean> {
  const tips = new Set<string>();
  const local = await git.resolveRef(`refs/heads/${branch}`);
  if (local) tips.add(local);
  const on = await git.currentBranch().catch(() => null);
  if (on === "HEAD" || on === branch) {
    const head = await git.resolveRef("HEAD");
    if (head) tips.add(head);
  }
  if (tips.size === 0) return false;
  const kept: string[] = [];
  for (const ref of [RUN_UNPUSHED_REF, REBUILD_PENDING_REF, DEPS_BASE_REF])
    if (await git.hasRef(ref)) kept.push(ref);
  for (const r of await git.refsUnder(DEPS_HELD_PREFIX)) kept.push(r.sha);
  kept.push(...(await git.formerTips(`refs/remotes/origin/${branch}`)));
  // `--exclude` applies to the `--branches` after it only: every branch on GitHub, and every
  // local branch but the task's own.
  kept.push("--remotes", `--exclude=${branch}`, "--branches");
  for (const tip of tips) {
    const only = await git.commitsOnlyIn(tip, kept);
    if (!only) return true;
    for (const c of only) {
      if (c.parents.length === 1 && c.subject.startsWith(WIP_SUBJECT)) continue;
      if (c.parents.length === 2) {
        const nothing = await git.mergeAddsNothing(c.sha);
        if (nothing === true) continue;
        if (nothing === null && OWN_MERGE_SUBJECT.test(c.subject)) continue;
      }
      return true;
    }
  }
  return false;
}

/** What became of a dependency a dependent branch holds (ADR 0111). */
export type HeldState =
  /** Its pull request is open and still carries the work held: it stays in the base. */
  | "open"
  /** Merged with a merge commit: its commits are in the default branch as they are. */
  | "in_main"
  /** Merged by squash or rebase: its changes are in the default branch as other commits. */
  | "copied"
  /** Its pull request was closed without merging. */
  | "closed"
  /** Its task is being done again (W4): what builds on it stays as it is until that is accepted. */
  | "redoing"
  /** Its task was cancelled. */
  | "cancelled";

export interface HeldDependency {
  taskId: string;
  title: string;
  /** The commit of its branch the marker holds. */
  sha: string;
  /** Its pull request's number, when one is known. */
  number: number | null;
  branch: string | null;
  state: HeldState;
  /**
   * R-chain (leftovers7-merge2): open, but its branch carries the work held only as a rebuild of
   * it (the same change on a new head), or its task was done again and accepted with
   * another change (W4). The dependent still builds on the old head, so it is brought onto the
   * new one.
   */
  rebuilt?: boolean;
}

/** Dropped from the base without being in the default branch: the review read work that is gone. */
export const VOIDING_STATES: ReadonlySet<HeldState> = new Set(["closed", "cancelled"]);

/** What stays in a dependent's branch: open work, also while its task is being done again (W4). */
const KEPT_STATES: ReadonlySet<HeldState> = new Set(["open", "redoing"]);

/**
 * A dependent branch checked against what it builds on (ADR 0111): what it holds, what a
 * rebuild dropped and kept, its head and own change before and after. `rebuilt` false: nothing
 * it holds went away (the branch is as it was). `after` null: the rebuild conflicted in
 * `conflicts` and was aborted (the branch is as it was).
 */
export interface DependentRebuild {
  taskId: string;
  branch: string;
  held: HeldDependency[];
  dropped: HeldDependency[];
  kept: HeldDependency[];
  rebuilt: boolean;
  before: string;
  after: string | null;
  conflicts: string[];
  /** `ownChangeId` before and after; null when it could not be told. */
  ownBefore: string | null;
  ownAfter: string | null;
  /** A dependency was dropped whose work is not in the default branch (closed, cancelled). */
  voids: boolean;
  /** W4: nothing was done, because a task it builds on is being done again. */
  waits?: boolean;
}

/** What `rebuildDependents` did for one dependent task. */
export interface DependentOutcome {
  taskId: string;
  /** Its pull request (open), when it has one. */
  prNumber: number | null;
  prUrl: string | null;
  /**
   * `waits` (W15-03): not looked at, because a task it builds on could not be rebuilt cleanly
   * in the same pass (`STUCK_REBUILDS`), or because one is being done again (W4); it still
   * holds that one's old head and stays owed.
   */
  result: "unchanged" | "rebuilt" | "conflict" | "held" | "busy" | "failed" | "waits";
  rebuild?: DependentRebuild;
  error?: string;
  /**
   * `busy` because of what the person left in the task's folder (W15-02, W15-05, `folderHold`):
   * changes nobody committed, or a commit GitHub does not have. The rebuild waits for them.
   */
  held?: "changes" | "commits";
}

/** The rebuild outcomes after which a task still holds the work that went away (W15-03). */
export const STUCK_REBUILDS: ReadonlySet<DependentOutcome["result"]> = new Set([
  "busy",
  "held",
  "failed",
  "conflict",
  "waits",
]);

/** What the caller of `rebuildDependents` decides between the rebuild and its push. */
export interface RebuildHooks {
  /**
   * Called once a dependent branch was rebuilt (or its rebuild conflicted), before anything is
   * pushed: the runtime voids or moves the task's merge record here, so no merge can follow the
   * new head first. False holds the push (a merge of that pull request is under way): the
   * rebuild is tried again later.
   */
  beforePush?: (r: DependentRebuild, pr: { number: number; url: string }) => Promise<boolean>;
}

/** "#4, which was closed" for the words of a rebuild (ADR 0111). */
export function droppedWords(d: Pick<HeldDependency, "number" | "title" | "state">): string {
  const name = d.number ? `#${d.number}` : `"${d.title.replace(/\s+/g, " ").trim()}"`;
  switch (d.state) {
    case "closed":
      return `${name}, which was closed`;
    case "cancelled":
      return `${name}, whose task was cancelled`;
    case "copied":
      return `${name}, which was merged`;
    default:
      return name;
  }
}

/**
 * One part of a branch name made from a person's words (a task's title, a project's name):
 * lower case, `safeSegment`'s characters, dots turned into dashes, at most `max` characters, no
 * dash or underscore at its end; `fallback` when nothing is left. L4e-left-2: git refuses ".."
 * and a component ending ".lock", which "Wait... what" and "Update yarn.lock" gave a task's
 * branch, so its push failed. The task's branch (`taskBranchName`), the plan's docs branch
 * (`intakeDocsBranch`) and the scaffold's (`scaffoldBranchesOf`) all use this one rule.
 */
export function branchSegment(text: string, fallback: string, max = 40): string {
  return (
    safeSegment(text.toLowerCase(), fallback)
      .replace(/\.+/g, "-")
      .slice(0, max)
      .replace(/[-_]+$/, "") || fallback
  );
}

/**
 * A task's branch name: `fr/<8 characters of its id>-<its title>` (R-branch, leftovers7-merge).
 * The 8 characters are the id's random end, never its start: a UUIDv7 starts with its creation
 * time, which is the same for 65 s, so two tasks titled alike created within a minute got one
 * branch and the second pushed its work onto the first's pull request. An id that is not a UUID
 * (tests, imports) gives its own first characters.
 */
export function taskBranchName(task: Pick<TaskRow, "id" | "title">): string {
  const hex = task.id.toLowerCase().replace(/[^0-9a-f]/g, "");
  const own =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(task.id) &&
    hex.length === 32
      ? hex.slice(-8)
      : safeSegment(task.id.toLowerCase(), "task").slice(0, 8);
  return `fr/${own}-${branchSegment(task.title, "task")}`;
}

/**
 * What Forerunner's hidden mark in a pull request body names (W15-01, W15-08): the project whose
 * pull request it is, and for a task's the task and the session that opened it. Code reads it;
 * the person never sees it (design §5 rule 3: no ids in what a person reads).
 */
export interface ForerunnerMark {
  project?: string;
  task?: string;
  session?: string;
}

const MARK_START = "<!-- forerunner:pr ";
const MARK_KEYS = ["project", "task", "session"] as const;

/**
 * The hidden mark of a pull request Forerunner opens (an HTML comment, as `AGENT_TEXT_MARKER`:
 * GitHub does not render it): `<!-- forerunner:pr project=<id> task=<id> session=<id> -->`.
 * Values are URI-encoded, so no id can end the comment early.
 */
export function forerunnerMarker(mark: ForerunnerMark): string {
  const fields = MARK_KEYS.flatMap((k) => {
    const v = mark[k]?.trim();
    return v ? [`${k}=${encodeURIComponent(v)}`] : [];
  });
  return `${MARK_START}${fields.join(" ")} -->`;
}

/** The mark a body carries (the first), or null when it has none. */
export function readForerunnerMarker(body: string | null | undefined): ForerunnerMark | null {
  const text = body ?? "";
  const at = text.indexOf(MARK_START);
  if (at < 0) return null;
  const end = text.indexOf("-->", at);
  if (end < 0) return null;
  const out: ForerunnerMark = {};
  for (const part of text
    .slice(at + MARK_START.length, end)
    .trim()
    .split(/\s+/)) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq) as (typeof MARK_KEYS)[number];
    if (!MARK_KEYS.includes(key)) continue;
    try {
      const value = decodeURIComponent(part.slice(eq + 1));
      if (value) out[key] = value;
    } catch {
      // A value that is not URI text names nothing.
    }
  }
  return out;
}

/**
 * When a session started, as the text Forerunner writes on GitHub names it (W15-08: a session is
 * named by its start time, never its id): "2026-11-09 04:12 UTC". Null when it is not known.
 */
export function sessionWhen(startedAt: string | null | undefined): string | null {
  if (!startedAt) return null;
  const t = Date.parse(startedAt);
  if (!Number.isFinite(t)) return null;
  const iso = new Date(t).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

/** "the session started 2026-11-09 04:12 UTC", or "a session" when its start is not known. */
export function sessionWords(startedAt: string | null | undefined): string {
  const when = sessionWhen(startedAt);
  return when ? `the session started ${when}` : "a session";
}

/**
 * Whether a pull request Forerunner opened names another task than `taskId`: its hidden mark
 * (W15-08), or the visible line earlier versions ended its body with ("Task <id>, session <id>.
 * Opened by Forerunner."). That pull request is never this task's.
 */
export function openedForAnotherTask(pr: Pick<PullRequestInfo, "body">, taskId: string): boolean {
  const named =
    readForerunnerMarker(pr.body)?.task ??
    /\bTask ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}), session /i.exec(
      pr.body ?? "",
    )?.[1];
  return !!named && named.toLowerCase() !== taskId.toLowerCase();
}

/**
 * A run that changed no file (L-18, polish-words): "The run changed no file." first, then the
 * first sentence of its own report, plain (no markdown), cut at a word past 160 characters: two
 * sentences in all (W15-52: the failed-task card's body was the whole report, six sentences).
 */
export function emptyChangeSummary(report: string): string {
  const said = plainReport(report).replace(/\s+/g, " ").trim();
  if (!said) return "The run changed no file.";
  // A sentence ends at ".", "!" or "?" (a closing quote or parenthesis kept with it) before white
  // space and a capital, a quote or a parenthesis: "README.md" is a word. w8i-tests-carried
  // (W8e-left-66 b, L4-money-113): a full stop before a closing quote ends one too ('... one line,
  // "The kite club meets on Sundays." (the git status ...') ; before, the first sentence ran on
  // into the parenthesis and was cut inside it.
  const first = said.split(/(?<=[.!?]["')\]]?)\s+(?=["'(\p{Lu}])/u)[0] ?? said;
  let line = first;
  if (first.length > 160) line = `${cutOutsideParentheses(first, 160)}…`;
  return `The run changed no file. It reported: ${line}`;
}

/**
 * w8i-tests-carried (W8e-left-66 b, L4-money-113; a helper local to this file, D-L4-30): the
 * start of a sentence too long for the card, cut at a word before `max`, and never inside a
 * parenthesis: one the cut would leave open is dropped from where it opens.
 */
function cutOutsideParentheses(sentence: string, max: number): string {
  const cut = sentence.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  let line = (space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:]+$/, "");
  let open = -1;
  let depth = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "(") {
      if (depth === 0) open = i;
      depth += 1;
    } else if (line[i] === ")" && depth > 0) depth -= 1;
  }
  if (depth > 0 && open > 0) line = line.slice(0, open).replace(/[\s,;:]+$/, "");
  return line;
}

/** A model's report as plain text for a commit message: no markdown marks, no lesson lines. */
export function plainReport(text: string): string {
  return withoutLessons(text)
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/^\s{0,3}#{1,6}\s+/, "")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/__([^_]+)__/g, "$1")
        .replace(/`([^`]+)`/g, "$1")
        .replace(/\*\*/g, ""),
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * A report without the specialist's "Lesson: ..." lines: they are notes for Forerunner's memory
 * (recorded at session end), not part of what a pull request or a commit says (L-19).
 */
export function withoutLessons(text: string): string {
  return text
    .split(/\r?\n/)
    .filter((l) => !/^\s*(?:[-*]\s+)?(?:\*\*)?lessons?:/i.test(l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** The message of the merge that brings what moved into a branch that builds on unmerged work. */
function mergeMessage(unmerged: readonly UnmergedDependency[], base: string): string {
  return unmerged.length
    ? `Bring in ${base} and the work it builds on (${unmerged.map((d) => `#${d.number}`).join(", ")})`
    : `Bring in ${base}`;
}

/** Up to three file names, then "and N more" (design §5 rule 5). */
function filesText(files: readonly string[]): string {
  if (!files.length) return "the same files";
  const shown = files.slice(0, 3);
  const more = files.length - shown.length;
  const list =
    shown.length === 1
      ? (shown[0] ?? "")
      : `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
  return more > 0 ? `${list} and ${more} more` : list;
}

/**
 * Why a task that builds on unmerged work cannot start (C-49), for its card: which pull
 * requests conflict, where, and what the person does. Two sentences (design §5).
 */
export function dependencyConflictWords(
  dep: Pick<UnmergedDependency, "title" | "number">,
  before: readonly Pick<UnmergedDependency, "title" | "number">[],
  conflicts: readonly string[],
  base: string,
): string {
  const name = (d: Pick<UnmergedDependency, "title" | "number">) =>
    `"${d.title.replace(/\s+/g, " ").trim()}" (pull request #${d.number})`;
  if (!before.length)
    return `The work it builds on, ${name(dep)}, conflicts with ${base} in ${filesText(conflicts)}. Resolve that pull request on GitHub, then press Try again.`;
  const names = [dep, ...before.slice(-2)].map(name);
  const who =
    names.length === 2
      ? `${names[0]} and ${names[1]} both change`
      : `${names[0]}, ${names[1]} and ${names[2]} all change`;
  return `The work it builds on conflicts: ${who} ${filesText(conflicts)}. Merge them on GitHub, resolving the conflict, then press Try again.`;
}

/** The identity of a workspace's baseline commits when the executor is given none (U-037). */
export const WORKSPACE_IDENTITY = { name: "Forerunner", email: "forerunner@localhost" } as const;

const titleOf = (task: Pick<TaskRow, "title">) => task.title.replace(/\s+/g, " ").trim();
/** `info/attributes` outranks every `.gitattributes`: the files' bytes, never a conversion. */
const BYTES_AS_THEY_ARE = "* !filter !diff !ident !working-tree-encoding !text !eol\n";

/** W1: the run's report, saying which files the person changed meanwhile, and which with it. */
function withOthersFiles(
  summary: string,
  files: readonly string[],
  shared: readonly string[],
): string {
  const names = (list: readonly string[]) =>
    `${list.slice(0, 3).join(", ")}${list.length > 3 ? ` and ${list.length - 3} more` : ""}`;
  const one = files.length === 1;
  return [
    summary,
    ...(files.length
      ? [
          `Changed in the folder meanwhile, not by this task: ${names(files)}. Forerunner left ${one ? "it" : "them"} as ${one ? "it is" : "they are"} and counts ${one ? "it" : "them"} as yours.`,
        ]
      : []),
    ...(shared.length
      ? [
          `Changed by you too while this task worked on ${shared.length === 1 ? "it" : "them"}: ${names(shared)}. What you wrote there is yours, the rest is this task's.`,
        ]
      : []),
  ].join("\n\n");
}

/**
 * W1: the report's line about folders with a git history of their own inside the project's folder:
 * git does not look into them, so neither the review's diff nor Take this work out covers them.
 */
function withNestedRepositories(summary: string, dirs: readonly string[]): string {
  if (!dirs.length) return summary;
  const shown = dirs.slice(0, 3).map((d) => `"${d}"`);
  const more = dirs.length > 3 ? ` and ${dirs.length - 3} more` : "";
  const one = dirs.length === 1;
  return `${summary}\n\n${shown.join(", ")}${more} ${one ? "has" : "have"} a git history of ${one ? "its" : "their"} own: changes in ${one ? "it" : "them"} are not in the review, and Take this work out leaves them.`;
}

/** W1: the report's line about files the run changed that Forerunner keeps no copy of. */
function withUncovered(summary: string, files: readonly string[]): string {
  if (!files.length) return summary;
  const shown = files.slice(0, 3).map((f) => `"${f}"`);
  const more = files.length > 3 ? ` and ${files.length - 3} more` : "";
  const one = files.length === 1;
  return `${summary}\n\nChanged too, with no copy kept: ${shown.join(", ")}${more}. ${one ? "It is" : "They are"} over ${HISTORY_MAX_FILE_BYTES / 1024 / 1024} MB or named in the folder's .gitignore, so the review does not show ${one ? "it" : "them"} and Take this work out leaves ${one ? "it" : "them"}.`;
}

/** The subject of a task's snapshot commit: its title, never its id (L3-run-11). */
export function snapshotSubject(task: Pick<TaskRow, "title">): string {
  return `Workspace before "${titleOf(task)}"`;
}
/**
 * TM-3 (leftovers7-tailmerge): set beside `wipRef` when the work in progress was made by a run
 * that started from the base after the person dropped the branch ("Drop the branch and retry
 * from scratch", a card's Redo): the next run continues it, never the dropped branch, and its
 * push replaces the host's branch. Removed with `wipRef` once the work goes to review.
 */
export function wipFromBaseRef(taskId: string): string {
  return `refs/forerunner/wip-from-base/${safeSegment(taskId)}`;
}
/** What a failed run left uncommitted in the task's worktree (W6-24), kept but out of the way. */
export function failedRef(taskId: string): string {
  return `refs/forerunner/failed/${safeSegment(taskId)}`;
}

/**
 * Why a task's branch holds no change of its own (TM-1, leftovers7-tailmerge): `redone`, a redo
 * from the base whose run changed nothing; `empty`, a run that changed nothing on a branch that
 * held nothing either; `up_to_date` (the fix-up), a branch that held a change until it was
 * brought up to date with the base, which already has the same change (or the person's
 * resolution kept the base's side only).
 */
export type EmptiedWhy = "redone" | "empty" | "up_to_date";

/**
 * TM-1 (leftovers7-tailmerge): the failed task's one sentence when its branch holds no change of
 * its own and the pull request open on it was closed (`closeEmptied`): after a redo from the
 * base ("The redo from main changed nothing, so #4 was closed."), a pull request that held no
 * change either, or one that no longer changes anything once brought up to date. `prNumber` is
 * null when no pull request was closed: only `up_to_date` has its own words then ("main already
 * has this change."). Polish owns the words.
 */
export function emptiedSentence(prNumber: number | null, why: EmptiedWhy, base = "main"): string {
  if (why === "up_to_date")
    return prNumber === null
      ? `The ${base} branch already has this change.`
      : `#${prNumber} no longer changes anything on ${base}, so it was closed.`;
  return why === "redone"
    ? `The redo from ${base} changed nothing, so #${prNumber} was closed.`
    : `The last run changed nothing and #${prNumber} held no change, so it was closed.`;
}

/** The first words of a work-in-progress commit's subject. */
export const WIP_SUBJECT = "Work in progress: ";

/** The two headings of a work-in-progress commit's message (`workInProgressMessage`). */
export const WIP_STOPPED_HEADING = "Where I stopped:";
export const WIP_LEFT_HEADING = "Left to do:";

/**
 * W8-guide-5 (wave 8, w8-repo-guide): how any person or agent leaves unfinished work, in one
 * place. The repository guide quotes it (`AGENTS.md`, "Leaving work unfinished"), the
 * work-in-progress commit Forerunner makes for a run that stopped (`workInProgressMessage`)
 * keeps its shape, and a run's wrap-up (`wrapUpText`) asks for the same: the step finished, the
 * work left building and running, where it stopped and what is left with the next step first.
 * A change here changes what other people's agents read in every repository's guide.
 */
export const UNFINISHED_WORK_RULES: readonly string[] = [
  "Finish the step you are on and start nothing new.",
  "Leave the build and the tests passing, or name the one that fails.",
  `Commit what is done on the work's own branch, with the subject "${WIP_SUBJECT}<title>" and, in its message, "${WIP_STOPPED_HEADING}" (what is done, and anything half done with its file) and "${WIP_LEFT_HEADING}" (what is left, the next step first).`,
  "Never leave unfinished work on the default branch.",
];

/**
 * W8-guide-6 (wave 8, w8-repo-guide): the line a task's pull request body and its review
 * evidence carry when the work changes the repository guide (`AGENTS.md`, `CLAUDE.md`), which
 * other people's agents follow; null when it changes neither. GitHub text: no id, no cost.
 */
export function guideChangeLine(changedFiles: readonly string[]): string | null {
  const touched = ["AGENTS.md", "CLAUDE.md"].filter((f) =>
    changedFiles.some((c) => c.replace(/\\/g, "/").replace(/^\.\//, "") === f),
  );
  if (!touched.length) return null;
  return `This changes ${touched.join(" and ")}, the guide other people's agents follow in this repository: read ${touched.length > 1 ? "them" : "it"} before merging.`;
}

/** The limit a pause names in its commit ("its budget", "this month's cap"). */
export function pausedAtWords(stop: TaskExecutionResult["budgetStop"]): string {
  switch (stop?.source) {
    case "specialist_limit":
      return `the ${stop.specialist}'s limit per run`;
    case "session":
      return "the session's budget";
    case "project":
      return "the project's budget";
    case "month":
      return "this month's cap";
    case "plan":
      return "the subscription's share";
    default:
      return "its budget";
  }
}

/**
 * The outcomes whose run stopped before its work was done and whose work is kept as work in
 * progress in a repository's worktree: a pause (ADR 0112), a question for the person, a Claude
 * credential's limit, a stop. Before, each left its files uncommitted for the next run's
 * `checkout -B` to carry over or refuse.
 */
const WIP_OUTCOMES: ReadonlySet<TaskExecutionResult["outcome"]> = new Set([
  "paused",
  "needs_human",
  "usage_limit",
  "killed",
]);

/**
 * A work-in-progress commit's message: why it stopped in the subject, then the run's own
 * "Where I stopped:" and "Left to do:" (data, kept plain); no task id (W15B-13: the branch is
 * pushed, and its title is in the subject).
 */
export function workInProgressMessage(
  task: Pick<TaskRow, "id" | "title">,
  result: Pick<TaskExecutionResult, "outcome" | "budgetStop" | "handoff">,
): string {
  const title = task.title.replace(/\s+/g, " ").trim();
  const why =
    result.outcome === "paused"
      ? `paused at ${pausedAtWords(result.budgetStop)}`
      : result.outcome === "needs_human"
        ? "waiting for your answer"
        : result.outcome === "usage_limit"
          ? "stopped at a Claude credential's limit"
          : "stopped";
  const h = result.handoff;
  const plain = (s: string) => s.replace(/\s+/g, " ").trim();
  return [
    `${WIP_SUBJECT}${title} (${why})`,
    ...(h
      ? [
          `${WIP_STOPPED_HEADING} ${plain(h.stopped) || "it wrote no note (it stopped at its budget)."}`,
          h.leftToDo.length
            ? `${WIP_LEFT_HEADING}\n${h.leftToDo.map((t) => `- ${plain(t)}`).join("\n")}`
            : `${WIP_LEFT_HEADING} not listed.`,
        ]
      : []),
  ].join("\n\n");
}

/** What `setAsideWork` did: the files taken out, or why the work stays (`kept`). */
export interface SetAsideResult {
  files: string[];
  /** Why a paused task's work stays in the folder ('"Y" built on it'); null when set aside. */
  kept: string | null;
}

/**
 * What a project's folder never takes into its history: caches and installs a specialist's
 * command leaves behind (live, 2026-11-02: `__pycache__/*.pyc` was staged into the project).
 */
export const WORKSPACE_GITIGNORE = [
  "# Written by Forerunner: files a command leaves behind, kept out of the folder's history.",
  "__pycache__/",
  "*.pyc",
  "node_modules/",
  ".venv/",
  ".pytest_cache/",
  ".DS_Store",
  "Thumbs.db",
  "",
].join("\n");

/**
 * W1 (ADR 0127): the same names kept out of the history of the person's own folder, in that
 * history's own exclude file, so nothing is written in the folder. And its files are kept byte
 * for byte, whatever their `.gitattributes` say (no filter, no line-end or encoding change), so
 * taking work out gives back exactly the file that was there.
 */
export function prepareOutsideHistory(dir: string): void {
  const history = historyOutside(dir);
  if (!history) return;
  const file = join(history, "info", "exclude");
  mkdirSync(join(history, "info"), { recursive: true });
  writeFileSync(join(history, "info", "attributes"), BYTES_AS_THEY_ARE, "utf8");
  const had = existsSync(file) ? readFileSync(file, "utf8") : "";
  const lines = new Set(had.split(/\r?\n/));
  const missing = WORKSPACE_GITIGNORE.split("\n").filter(
    (l) => l && !l.startsWith("#") && !lines.has(l),
  );
  if (missing.length)
    writeFileSync(
      file,
      `${had}${had && !had.endsWith("\n") ? "\n" : ""}${missing.join("\n")}\n`,
      "utf8",
    );
}

/** ADR 0136: under the worktrees, the copies of folders that tasks side by side work in. */
const COPIES_DIR = "beside";
const COPY_OF = "folder.txt";
/** Beside the copy: how each file was when it was made, and (once it is in) the work's files. */
const COPY_MARKS = "marks.json";
const COPY_IN = "in.json";
const waitForFile = (tries: number) => new Promise<void>((r) => setTimeout(r, 1000 * (tries + 1)));

/** What a task changed in its copy that is not in the folder as it left it. */
interface NotBrought {
  /** Changed there meanwhile too: the folder's own version stays. */
  stays: readonly string[];
  notIn: readonly string[];
  leftOut: readonly string[];
}
function withNotBrought(summary: string, n: NotBrought): string {
  const names = (l: readonly string[]) =>
    l
      .slice(0, 3)
      .map((f) => `"${f}"`)
      .join(", ") + (l.length > 3 ? ` and ${l.length - 3} more` : "");
  return [
    summary,
    ...(n.stays.length
      ? [
          `Changed in the folder meanwhile too, and left as it is there: ${names(n.stays)} (named in the folder's .gitignore).`,
        ]
      : []),
    ...(n.notIn.length ? [`Could not be written in the folder: ${names(n.notIn)}.`] : []),
    ...(n.leftOut.length
      ? [
          `Not kept: the Python environment ${names(n.leftOut)}, which works only where it was made. It is made again when needed.`,
        ]
      : []),
  ].join("\n\n");
}

/** Nobody but the task works in its copy: whatever changed there is its work. */
function stepsInCopy(steps: FolderSteps | undefined): FolderSteps | undefined {
  if (!steps) return undefined;
  const own = (by: ChangedByOthers): ChangedByOthers => ({
    files: [],
    shared: [],
    hidden: by.hidden.map((h) => ({ ...h, changes: [] })),
    unseen: by.unseen,
  });
  return {
    begin: (dir, keep, leaveOut) => steps.begin(dir, keep, leaveOut),
    end: async (dir, files) => own(await steps.end(dir, files)),
    recover: async (dir, keep, files) => own(await steps.recover(dir, keep, files)),
  };
}

/**
 * A `.gitignore` in a project's folder when it has none; one it has is never changed. U-113
 * (review of f24dcfac): a link there counts as one it has, a dangling one too (`existsSync`
 * follows it and says no): a run in the sandbox writes the folder and can leave one pointing
 * anywhere, and the write would make that file.
 */
export function ensureWorkspaceGitignore(dir: string): boolean {
  const file = join(dir, ".gitignore");
  if (existsSync(file) || linkOnTheWay(dir, file) !== null) return false;
  writeFileSync(file, WORKSPACE_GITIGNORE, "utf8");
  return true;
}

export class PrTaskExecutor implements TaskExecutor {
  private readonly logger = log("pr-executor");
  /** The sentence a task's run left about Local only (the person's changes kept), by task. */
  private readonly localOnlyWords = new Map<string, string>();
  /** The files `settleFolder` found of runs the app died in, by task, until they are asked for. */
  private readonly cutShortInFolder = new Map<string, string[]>();
  /** The same for work done in a copy that no longer fits the folder (ADR 0136). */
  private readonly clashedAtStart = new Map<string, string[]>();
  /**
   * TM-4: the tasks whose rebuild was last held by changes nobody committed in their folder:
   * the warning is logged once per such state, not at every poll.
   */
  private readonly heldByChanges = new Set<string>();

  constructor(private readonly deps: PrTaskExecutorDeps) {}

  async execute(ctx: ExecuteCtx): Promise<TaskExecutionResult> {
    const { task } = ctx;
    let target: Target | null;
    try {
      target = await this.targetOf(task);
    } catch (e) {
      // W8f-left-1: GitHub does not answer and its address was never known here: the task
      // waits, with no model call.
      if (!githubDidNotAnswer(e)) throw e;
      this.logger.info("GitHub did not answer: the task waits", { taskId: task.id });
      return githubWaitResult();
    }
    if (!target) {
      const gone = (await this.deps.workspaceHold?.(task)) ?? null;
      if (gone) return { outcome: "needs_human", summary: gone, costUsdMicro: 0 };
      const workspace = (await this.deps.workspaceFor?.(task)) ?? null;
      if (workspace) {
        await this.deps.beforeFolderRun?.(task).catch((e: unknown) =>
          this.logger.warn("the folder was not brought in step with GitHub before the run", {
            taskId: task.id,
            error: errorMessage(e),
          }),
        );
        return ctx.beside ? this.inCopy(ctx, workspace) : this.inWorkspace(ctx, workspace);
      }
      // Tasks without a repository or a workspace run the inner executor as is.
      return this.deps.inner.execute(ctx);
    }
    // w8-shared-repo (W8-repo-1): a repository this account cannot push to (or see) is said in one
    // sentence of what to ask for, before anything is cloned or run.
    const hold = await this.accessHoldOf(task);
    if (hold) return { outcome: "needs_human", summary: hold, costUsdMicro: 0 };
    const dir = join(this.deps.worktreeRoot, safeSegment(task.id));
    // A rebuild of this task's branch (a dependency merged, closed or redone) waits for the run.
    return inWorktree(dir, async () => {
      // W8f-left-1: whether the run was paid for; GitHub's no-answer before it is a wait.
      const ran: { paid: boolean; ended?: () => Promise<void> } = { paid: false };
      try {
        const result = await this.executeIn(ctx, target, dir, ran);
        // merged-copy: the person changed a Local only file during the run; the task's result
        // says so first, never the pull request or the commit (they name no Local only file).
        const kept = this.localOnlyWords.get(task.id);
        return kept ? { ...result, summary: `${kept}\n\n${result.summary}` } : result;
      } catch (e) {
        if (ran.paid || !githubDidNotAnswer(e)) throw e;
        this.logger.info("GitHub did not answer before the run began: the task waits", {
          taskId: task.id,
          error: errorMessage(e),
        });
        return githubWaitResult();
      } finally {
        this.localOnlyWords.delete(task.id);
        await ran.ended?.().catch((e: unknown) =>
          this.logger.warn("a run's mark not removed", {
            taskId: task.id,
            error: errorMessage(e),
          }),
        );
      }
    });
  }

  /**
   * W8f-left-1: the task's repository (`repoFor`), remembered on this computer at each answer;
   * when GitHub does not answer, the address remembered last for its project (the same
   * repository). Throws GitHub's no-answer when none is known here.
   */
  private async targetOf(task: TaskRow): Promise<Target | null> {
    try {
      const target = await this.deps.repoFor(task);
      if (target) this.rememberTarget(task.project_id, target);
      return target;
    } catch (e) {
      if (!githubDidNotAnswer(e)) throw e;
      const known = await this.knownTarget(task);
      if (known) {
        this.logger.info("GitHub did not answer: the repository's address known here is used", {
          taskId: task.id,
        });
        return known;
      }
      throw e;
    }
  }

  private knownTargetsPath(): string {
    return join(this.deps.worktreeRoot, KNOWN_REPOSITORIES_FILE);
  }

  private readKnownTargets(): Record<string, Target> {
    try {
      const raw = JSON.parse(readFileSync(this.knownTargetsPath(), "utf8")) as unknown;
      return raw && typeof raw === "object" && !Array.isArray(raw)
        ? (raw as Record<string, Target>)
        : {};
    } catch {
      return {};
    }
  }

  private rememberTarget(projectId: string, target: Target): void {
    const known = this.readKnownTargets();
    const was = known[projectId];
    if (
      was?.clone === target.clone &&
      was.base === target.base &&
      was.repo?.owner === target.repo.owner &&
      was.repo?.name === target.repo.name
    )
      return;
    known[projectId] = { clone: target.clone, repo: target.repo, base: target.base };
    try {
      mkdirSync(this.deps.worktreeRoot, { recursive: true });
      writeFileSync(this.knownTargetsPath(), `${JSON.stringify(known)}\n`, "utf8");
    } catch (e) {
      this.logger.warn("the repository's address not kept for when GitHub does not answer", {
        projectId,
        error: errorMessage(e),
      });
    }
  }

  /** The address kept for the task's project, while the project still names that repository. */
  private async knownTarget(task: TaskRow): Promise<Target | null> {
    const t = this.readKnownTargets()[task.project_id];
    if (
      !t ||
      typeof t.clone !== "string" ||
      typeof t.base !== "string" ||
      typeof t.repo?.owner !== "string" ||
      typeof t.repo?.name !== "string"
    )
      return null;
    const project = await this.deps.store.project.get(task.project_id);
    // The project's link read by the one rule (U-115): a folder names no repository.
    const named = repositoryOfLink(project?.repos[0]);
    const same = (x: string, y: string) => x.toLowerCase() === y.toLowerCase();
    return named && same(named.owner, t.repo.owner) && same(named.name, t.repo.name) ? t : null;
  }

  /** W8d-left-4: where the folder keeps a refused push's finished work. */
  private pushHeldPath(dir: string): string {
    return join(dir, ".git", PUSH_HELD_FILE);
  }

  /**
   * Whether the folder's hold keeps this task's work for GitHub (`waitsForGitHub`), read from the
   * hold file alone, with no git and no GitHub call (`readHeld` also checks the branch's head).
   */
  private keptForGitHub(dir: string, taskId: string): boolean {
    try {
      const held = JSON.parse(readFileSync(this.pushHeldPath(dir), "utf8")) as PushHeld | null;
      return held?.taskId === taskId && held.waitsForGitHub === true;
    } catch {
      return false;
    }
  }

  private async keepPushHeld(git: GitOps, dir: string, held: PushHeld): Promise<void> {
    try {
      writeFileSync(this.pushHeldPath(dir), `${JSON.stringify(held)}\n`, "utf8");
      // Its commit is Forerunner's own unpushed state: never reset away as the person's.
      await git.setRef(RUN_UNPUSHED_REF, held.sha);
    } catch (e) {
      this.logger.warn("the refused push's work not kept for the next run", {
        taskId: held.taskId,
        error: errorMessage(e),
      });
    }
  }

  /**
   * W8d-left-4: the next run of a task whose push was refused for its access. Its finished
   * branch (still at the kept commit) is pushed and its pull request opened, with no model call
   * and no cost of its own: the run's cost stays the first run's. A push refused again keeps the
   * work and waits on the same sentence; a branch that no longer holds the commit runs again.
   *
   * W8e-left-4 (w8f-feed-nc): the kept head is brought up to date first, the way the run's own
   * push brings it (what it builds on rebuilt, the default branch merged in or rebased onto),
   * and pushed with the force the run's own push would have used (an open pull request, a
   * branch the person dropped, work in progress pushed earlier), so a base that moved since the
   * refusal, or a rework that replaces its pull request's branch, is pushed with no model call.
   * Before, it was pushed without force and not brought up to date: git refused it as not a
   * fast-forward, the kept work was dropped and the task ran (and was paid for) again. A
   * conflict files the conflict card (no model call, no cost); a push that fails for another
   * reason keeps the work for the next try, which pushes it again with no model call.
   */
  private async pushHeldWork(
    ctx: ExecuteCtx,
    target: Target,
    git: GitOps,
    dir: string,
  ): Promise<TaskExecutionResult | null> {
    const { task } = ctx;
    const kept = await this.readHeld(git, dir, task.id);
    if (!kept) return null;
    // W8f-left-1: work kept because GitHub did not answer, taken up by a run of the task (the
    // critic sent it back, a Redo, Try again): the run goes on from it as its work in progress,
    // and its own push opens the pull request. Nothing of it is dropped or paid for again.
    if (kept.waitsForGitHub) {
      await git.setRef(wipRef(task.id), kept.sha);
      rmSync(this.pushHeldPath(dir), { force: true });
      return null;
    }
    try {
      return await this.whilePushing(() =>
        this.pushKept(ctx, target, git, dir, kept, { conflictCard: true }),
      );
    } catch (e) {
      // W8f-left-1: GitHub did not answer: the work stays kept (the hold file is still there)
      // and the task waits; the next try once GitHub answers pushes it with no model call.
      if (!githubDidNotAnswer(e)) throw e;
      this.logger.info("kept work not pushed: GitHub did not answer", { taskId: task.id });
      return githubWaitResult();
    }
  }

  /**
   * The kept work of the folder (`PUSH_HELD_FILE`), when it is the task's and its branch still
   * holds that commit; a record that is not (any more) is removed.
   */
  private async readHeld(git: GitOps, dir: string, taskId: string): Promise<PushHeld | null> {
    const file = this.pushHeldPath(dir);
    if (!existsSync(file)) return null;
    let held: PushHeld | null = null;
    try {
      held = JSON.parse(readFileSync(file, "utf8")) as PushHeld;
    } catch {
      held = null;
    }
    const at = held ? await git.resolveRef(`refs/heads/${held.branch}`) : null;
    if (!held || held.taskId !== taskId || !at || at !== held.sha) {
      rmSync(file, { force: true });
      return null;
    }
    return held;
  }

  /**
   * Pushes kept work and opens (or updates) its pull request, with no model call and no cost of
   * its own (W8d-left-4, W8e-left-4; W8f-left-1 for work kept because GitHub did not answer).
   * GitHub's no-answer is thrown, the hold kept. `conflictCard: false` (the pull request of
   * work already reviewed, W8f-left-1): a base that moved and conflicts is no reason to keep
   * the work from GitHub; the commit is pushed as the run left it and its merge says the
   * conflict, as for any pull request whose base moved after it was opened.
   */
  private async pushKept(
    ctx: Pick<ExecuteCtx, "task" | "session" | "token">,
    target: Target,
    git: GitOps,
    dir: string,
    kept: PushHeld,
    opts: { conflictCard: boolean },
  ): Promise<TaskExecutionResult | null> {
    const { task } = ctx;
    const file = this.pushHeldPath(dir);
    await git.checkout(kept.branch);
    let existingPr = (
      await this.deps.host.listPullRequests(target.repo, { state: "open", head: kept.branch })
    )[0];
    // R-branch: a pull request on this branch that another task opened is never this one's.
    let branch = kept.branch;
    if (existingPr && openedForAnotherTask(existingPr, task.id)) {
      branch = await this.unusedBranch(git, target, taskBranchName(task));
      await git.createBranch(branch, kept.sha);
      existingPr = undefined;
    }
    // w8h-github-work-rest (W8g-ghw2-redo-branch, never cut): the run's own push rule (`freshBranch`)
    // for kept work too. A redo of a task whose pull request was merged, run while GitHub did not
    // answer, went on from the merged branch and kept that name; with no pull request open on it,
    // its pull request opened on the merged one's branch. It goes on a fresh branch now.
    let freshFromMerged = false;
    if (!existingPr && branch === kept.branch) {
      const fresh = await this.freshBranch(git, target, task, branch);
      if (fresh !== branch) {
        branch = fresh;
        await git.createBranch(branch, kept.sha);
        freshFromMerged = true;
      }
    }
    // As the run's own push decided it; a record kept before W8e-left-4 has no `force`, and one
    // kept while GitHub did not answer knew no pull request: its pull request decides.
    let force = freshFromMerged ? false : (kept.force ?? !!existingPr);
    // w8h-github-work-rest (W8g-ghw-push, never cut): a commit pushed to the task's branch on
    // GitHub while the work was kept here (the branch moved from the head this computer knew,
    // `hostSha`) is brought in by a merge first, so the push below never forces over it. Before,
    // the fetch ahead of this push made --force-with-lease agree with GitHub and the person's
    // commit was overwritten.
    let baseline = kept.sha;
    let hostNow: string | null | undefined = branch === kept.branch ? kept.hostSha : null;
    if (branch === kept.branch && kept.hostSha !== undefined) {
      const brought = await this.bringInPushedMeanwhile(git, branch, kept.hostSha);
      if (brought.ok) {
        baseline = await git.headSha();
        hostNow = brought.head;
      } else if (opts.conflictCard) {
        // The conflict card holds the work; its branch is pushed only if GitHub takes it
        // without force (never over the commit pushed meanwhile).
        rmSync(file, { force: true });
        return this.conflict(ctx as ExecuteCtx, {
          git,
          dir,
          branch,
          target,
          conflicts: brought.conflicts,
          costUsdMicro: 0,
          force: false,
          superseded: null,
          pushedMeanwhile: true,
        });
      } else {
        // Reviewed work whose pull request only waits for GitHub: it goes on a branch of its own
        // (no force), and the branch with the commit pushed meanwhile is left as it is.
        branch = await this.unusedBranch(git, target, taskBranchName(task));
        await git.createBranch(branch, kept.sha);
        existingPr = undefined;
        force = false;
        hostNow = null;
      }
    }
    let unmerged = await this.unmergedDependencies(task, target);
    const conflict = async (
      conflicts: string[],
      how: { merging?: boolean; rebuild?: DependentRebuild },
    ): Promise<TaskExecutionResult | null> => {
      if (!opts.conflictCard) {
        // The commit as the run left it (with what was pushed meanwhile brought in), pushed
        // below; nothing of a step half done stays.
        await git.abortUnfinished();
        await git.createBranch(branch, baseline);
        return null;
      }
      // The conflict card holds the work now (its branch is pushed for the person to resolve).
      rmSync(file, { force: true });
      return this.conflict(ctx as ExecuteCtx, {
        git,
        dir,
        branch,
        target,
        conflicts,
        costUsdMicro: 0,
        force,
        superseded: null,
        ...how,
      });
    };
    // What it builds on may have gone away since (merged by squash or rebase, closed).
    const rebuilt = await this.rebuildBranch(git, task, target);
    let asRunLeftIt = false;
    if (rebuilt?.rebuilt && !rebuilt.after) {
      const carded = await conflict(rebuilt.conflicts, { merging: true, rebuild: rebuilt });
      if (carded) return carded;
      asRunLeftIt = true;
    }
    if (!asRunLeftIt) {
      if (rebuilt?.rebuilt) unmerged = await this.unmergedDependencies(task, target);
      const merging = await holdsMergedWork(git, `origin/${target.base}`);
      const synced = merging
        ? await this.mergeMoved(git, target, unmerged)
        : await git.rebaseOnto(`origin/${target.base}`);
      if (!synced.ok) {
        const carded = await conflict(synced.conflicts, { merging });
        if (carded) return carded;
        asRunLeftIt = true;
      }
    }
    const excluded = await this.excludedFolders(git, target);
    if (!asRunLeftIt && !(await this.holdsOwnChange(git, target, excluded, true))) {
      rmSync(file, { force: true });
      await git.setRef(RUN_UNPUSHED_REF, null);
      return this.endUpToDate(task, target, existingPr, {
        outcome: "failed",
        summary: kept.summary,
        costUsdMicro: 0,
        branch,
        checksPassed: false,
      });
    }
    // Brought up to date (a rebase gives new commits): still Forerunner's own, and still the
    // kept work, so a refusal now keeps the new head for the next try.
    const head = await git.headSha();
    if (head !== kept.sha || branch !== kept.branch)
      await this.keepPushHeld(git, dir, {
        ...kept,
        branch,
        sha: head,
        ...(hostNow !== undefined ? { hostSha: hostNow } : {}),
      });
    try {
      await git.push(branch, { force, defaultBranch: target.base });
    } catch (e) {
      if (githubDidNotAnswer(e)) throw e;
      const hold =
        !isNeverPushed(e) && pushFailure(e).kind === "refused"
          ? await this.accessHoldOf(task)
          : null;
      if (hold)
        return {
          outcome: "needs_human",
          summary: hold,
          costUsdMicro: 0,
          branch,
          workKept: true,
        };
      // The push guard refused it (a Local only file in it): the task runs again.
      if (isNeverPushed(e)) {
        rmSync(file, { force: true });
        return null;
      }
      // Kept for the next try, which pushes it again with no model call.
      return {
        outcome: "failed",
        summary: pushFailedWords(`${target.repo.owner}/${target.repo.name}`, branch, e),
        costUsdMicro: 0,
        branch,
      };
    }
    await git.setRef(RUN_UNPUSHED_REF, null);
    if (task.branch !== branch) await this.deps.store.task.patch(task.id, { branch });
    // The pull request says the session that did the work (kept with it), not the one that
    // pushed it once GitHub answered.
    const session =
      kept.sessionId && kept.sessionId !== ctx.session.id
        ? {
            ...ctx.session,
            id: kept.sessionId,
            started_at: kept.startedAt ?? null,
            created_at: kept.startedAt ?? ctx.session.created_at,
          }
        : ctx.session;
    const prUrl = await this.openOrUpdatePr(
      { ...(ctx as ExecuteCtx), session },
      target,
      branch,
      existingPr,
      kept.summary,
      unmerged,
      kept.changedFiles,
    );
    rmSync(file, { force: true });
    await git.setRef(wipRef(task.id), null);
    await git.setRef(wipFromBaseRef(task.id), null);
    this.logger.info("kept work pushed", { taskId: task.id, branch, prUrl });
    return {
      outcome: "in_review",
      summary: kept.summary,
      costUsdMicro: 0,
      prUrl,
      branch,
      changedFiles: kept.changedFiles,
    };
  }

  /**
   * w8g-start-tail (W8g-sm2-holdgone): whether the task's folder still keeps work for a pull
   * request (its hold file), read with no git or GitHub call. An accepted task whose work was kept
   * for GitHub and whose hold is gone can never open its pull request (`openWaitingPullRequest`
   * answers `none`): the start check and the Tasks list stop promising it.
   */
  keepsWorkFor(taskId: string): boolean {
    return existsSync(this.pushHeldPath(join(this.deps.worktreeRoot, safeSegment(taskId))));
  }

  /**
   * W8f-left-1: opens the pull request of a run's work kept on this computer because GitHub did
   * not answer (`prWaitsForGitHub`), with no model call and no cost: its branch is brought up to
   * date as the run's own push would have, pushed with the force the run's push would have used,
   * and its pull request opened or updated. GitHub still not answering keeps it (`waits`), and
   * GitHub's rate limit keeps it with the limit (`waits` with `limit`: when it lifts and whether
   * it was a read or a change); nothing kept so is `none` (no GitHub call at all). Never throws
   * for GitHub's sake.
   *
   * live-early fixup 5, the flake (W8j-stf-sourcewords): `heldBy`, GitHub's limit that refused an
   * earlier kept pull request at this Start: work kept for GitHub waits for that limit (`waits`
   * with it) and GitHub is asked nothing for it, so every kept pull request of the Start says the
   * limit's one time.
   */
  async openWaitingPullRequest(ctx: {
    task: TaskRow;
    session: ExecuteCtx["session"];
    token: ExecuteCtx["token"];
    heldBy?: GithubLimit;
  }): Promise<WaitingPullRequest> {
    const { task } = ctx;
    const dir = join(this.deps.worktreeRoot, safeSegment(task.id));
    // Read first, with no GitHub call: most tasks keep nothing.
    if (!existsSync(this.pushHeldPath(dir))) return { status: "none" };
    if (ctx.heldBy && this.keptForGitHub(dir, task.id)) {
      this.logger.info("kept work's pull request waits for GitHub's limit", {
        taskId: task.id,
        liftsAt: ctx.heldBy.liftsAt,
        use: ctx.heldBy.use,
        heldBy: "an earlier pull request of this Start",
      });
      return { status: "waits", limit: ctx.heldBy };
    }
    return inWorktree(dir, async () => {
      try {
        const target = await this.targetOf(task);
        if (!target) return { status: "none" };
        const git = await this.gitFor(target, dir);
        const kept = await this.readHeld(git, dir, task.id);
        if (!kept?.waitsForGitHub) return { status: "none" };
        await git.fetch();
        const done = await this.whilePushing(() =>
          this.pushKept(ctx, target, git, dir, kept, { conflictCard: false }),
        );
        if (done?.outcome === "in_review" && done.prUrl)
          return {
            status: "opened",
            prUrl: done.prUrl,
            branch: done.branch ?? kept.branch,
            ...(kept.cutShort ? { cutShort: true } : {}),
          };
        this.logger.warn("kept work's pull request not opened", {
          taskId: task.id,
          outcome: done?.outcome ?? null,
        });
        return { status: "waits" };
      } catch (e) {
        // live-early fixup 3 (W8j-stf-sourcewords): GitHub's rate limit (at the read before the
        // open, or at the open) is said as the limit and when it lifts, never "did not answer".
        const limit = githubLimitOf(e);
        if (limit) {
          this.logger.info("kept work's pull request waits for GitHub's limit", {
            taskId: task.id,
            liftsAt: limit.liftsAt,
            use: limit.use,
          });
          return { status: "waits", limit };
        }
        if (!githubDidNotAnswer(e))
          this.logger.warn("kept work's pull request not opened", {
            taskId: task.id,
            error: errorMessage(e),
          });
        return { status: "waits" };
      }
    });
  }

  /**
   * W8f-left-1: everything of a paid run from the fetch before its push to its pull request,
   * when GitHub did not answer there: the work is kept on this computer (its branch and the
   * hold file, as an access refusal keeps it) and the task goes to its review here; its pull
   * request opens with no model call once GitHub answers.
   */
  private async keepUntilGitHubAnswers(
    ctx: ExecuteCtx,
    c: {
      git: GitOps;
      dir: string;
      branch: string;
      target: Target;
      result: TaskExecutionResult;
      force: boolean | undefined;
      /** W8g-ghw-push: the branch's head on GitHub as this computer knew it (`PushHeld.hostSha`). */
      hostSha: string | null;
      /** U-110: GitHub's rate limit refused the push's reads or the pull request, not no answer. */
      limit?: GithubLimit | null;
    },
  ): Promise<TaskExecutionResult> {
    const { git, dir, branch, target, result } = c;
    // A step the drop cut short (a rebase, a merge) is ended: the commit stays.
    await git.abortUnfinished().catch(() => [] as string[]);
    if ((await git.currentBranch().catch(() => branch)) !== branch) await git.checkout(branch);
    const changedFiles = await this.ownChangedFiles(git, target);
    const sha = await git.headSha();
    await this.keepPushHeld(git, dir, {
      taskId: ctx.task.id,
      branch,
      sha,
      summary: result.summary,
      changedFiles,
      ...(c.force !== undefined ? { force: c.force } : {}),
      hostSha: c.hostSha,
      waitsForGitHub: true,
      sessionId: ctx.session.id,
      startedAt: ctx.session.started_at ?? ctx.session.created_at ?? null,
    });
    this.logger.info(
      c.limit
        ? "work kept on this computer: GitHub's limit refused its pull request"
        : "work kept on this computer: GitHub did not answer",
      { taskId: ctx.task.id, branch, ...(c.limit ? { liftsAt: c.limit.liftsAt } : {}) },
    );
    return {
      ...result,
      outcome: "in_review",
      branch,
      changedFiles,
      prWaitsForGitHub: true,
      ...(c.limit ? { prLimit: c.limit } : {}),
      worktree: result.worktree ?? dir,
    };
  }

  /**
   * The task's own changed files, from where its work starts (the default branch with the work
   * it builds on), never Local only's or a review's try folder. Informational (the review reads
   * the folder itself): none when git cannot say.
   */
  private async ownChangedFiles(git: GitOps, target: Target): Promise<string[]> {
    try {
      const excluded = await this.excludedFolders(git, target);
      return (
        (await git.hasRef(DEPS_BASE_REF))
          ? await git.filesBetween(DEPS_BASE_REF)
          : await git.changedFiles(`origin/${target.base}`)
      ).filter((f) => underNeverPushed([f], excluded).length === 0);
    } catch {
      return [];
    }
  }

  /** The access sentence of the task's repository, or null (`accessHold`; never throws). */
  private async accessHoldOf(task: TaskRow): Promise<string | null> {
    if (!this.deps.accessHold) return null;
    return this.deps.accessHold(task).catch((e: unknown) => {
      this.logger.warn("access to the task's repository not read", {
        taskId: task.id,
        error: errorMessage(e),
      });
      return null;
    });
  }

  /**
   * At the daemon's start (merged-copy): a run's Local only copy that was never copied back (the
   * app closed or crashed during the run) is copied back now, by the same rules. Returns how many.
   * U-114 (ADR 0126 item 3): only into the project's own Local only folder as `localOnlyFor`
   * finds it now, for the task whose folder it is; a note naming another folder is refused.
   */
  async recoverLocalOnly(): Promise<number> {
    const folderFor = this.deps.localOnlyFor;
    return recoverLocalOnlyCopies(this.deps.worktreeRoot, async (name) => {
      if (!folderFor) return null;
      const task = await this.deps.store.task.get(name);
      return task && safeSegment(task.id) === name ? folderFor(task) : null;
    });
  }

  /**
   * The inner executor with the project's Local only folder in the worktree for its run
   * (merged-copy, ADR 0113): a copy an earlier run left is recovered first, the folder is
   * copied in, and back after the run whatever it returned or threw; the sentence for a file
   * the person changed meanwhile is kept for the task's result. A task branch that tracks a
   * folder named Local only (the repository started tracking one before the copy's next
   * refresh said so) gets none: its folder is the repository's, which the copy in would have
   * replaced and the pull request then deleted (review of merged-copy).
   */
  private withLocalOnly(
    task: TaskRow,
    dir: string,
    inner: TaskExecutor,
    git: GitOps,
  ): TaskExecutor {
    const folderFor = this.deps.localOnlyFor;
    if (!folderFor) return inner;
    // U-114 (ADR 0126 item 3): every copy back goes only into the project's own folder as found
    // here (`source`), never the one the note in the folder's `.git` names; a note naming another
    // is refused and the task's result says so.
    const back = (source: string | null) => {
      try {
        const b = copyLocalOnlyBack(dir, source);
        const words = b?.refused ?? keptBesideSentence(b);
        const had = this.localOnlyWords.get(task.id);
        if (words) this.localOnlyWords.set(task.id, had ? `${had} ${words}` : words);
      } catch (e) {
        // The marker stays: the next run or the next start copies back by the same rules.
        this.logger.warn("Local only not copied back", { taskId: task.id, error: errorMessage(e) });
      }
    };
    return {
      execute: async (c) => {
        const source = await folderFor(task);
        if (hasLocalOnlyCopy(dir)) back(source);
        if (!source) return inner.execute(c);
        if ((await git.trackedUnder("HEAD", [LOCAL_ONLY_DIR]))?.length) {
          const why = "Local only: the task's branch has a folder of that name; none copied in";
          this.logger.info(why, { taskId: task.id });
          return inner.execute(c);
        }
        try {
          copyLocalOnlyIn({
            source,
            worktree: dir,
            taskTitle: task.title,
            now: this.deps.clock.nowIso(),
          });
        } catch (e) {
          // The run goes on without the folder; nothing of the person's was moved.
          this.logger.warn("Local only not copied into the run", {
            taskId: task.id,
            error: errorMessage(e),
          });
          back(source);
          return inner.execute(c);
        }
        try {
          return await inner.execute(c);
        } finally {
          back(source);
        }
      },
    };
  }

  /** The git of a task's worktree, with the person's token scoped to the clone URL's origin. */
  private async gitFor(target: Target, dir: string): Promise<GitOps> {
    const auth = gitAuthFor(await resolveGitToken(this.deps.token), target.clone);
    return new GitOps({
      cwd: dir,
      // Scoped to the clone URL's origin; a local path or SSH remote gets no header.
      auth,
      identity: this.deps.identity,
      // merged-copy: no push of a task branch carries Local only or a review's try folder.
      neverPush: NEVER_PUSHED,
      // TM-6: a refused push is told apart by git's words (`pushFailedWords`), in any language.
      untranslated: true,
    });
  }

  /**
   * U-110 (W8j-wf-wincopy): the repository holds names this computer cannot hold (on Windows:
   * what?.md, a:b.txt, CON.txt, README.md beside readme.md): no copy is made to work in, so the
   * task waits for the person, with the names, and nothing is paid.
   */
  private cannotHoldHere(task: TaskRow, target: Target, names: string[]): TaskExecutionResult {
    this.logger.warn("the repository holds names this computer cannot hold: no run", {
      taskId: task.id,
      names: names.slice(0, 20),
    });
    return {
      outcome: "needs_human",
      summary: cannotHoldSentence(names, `${target.repo.owner}/${target.repo.name}`),
      costUsdMicro: 0,
    };
  }

  private async executeIn(
    ctx: ExecuteCtx,
    target: Target,
    dir: string,
    ran: { paid: boolean; ended?: () => Promise<void> },
  ): Promise<TaskExecutionResult> {
    const { task } = ctx;
    // U-114 (ADR 0126 item 3): a `.git` a run's command replaced with a link or a `gitdir:` file
    // is refused before any git command, so neither git nor Forerunner writes through it.
    refuseForeignGit(dir);
    let branch = task.branch || this.deps.branchFor?.(task) || taskBranchName(task);
    mkdirSync(this.deps.worktreeRoot, { recursive: true });
    const auth = gitAuthFor(await resolveGitToken(this.deps.token), target.clone);
    const git = await this.gitFor(target, dir);
    // The person's answer to the task's last conflict card, read first (TM-2): after "I resolved
    // it", a rebase or merge under way in the folder is the person's resolution, which the run
    // finishes (`continueResolved`), never a crash's leftover to end.
    const answered = await this.conflictAnswer(task);
    if (existsSync(join(dir, ".git"))) {
      // W8f-left-1 (rule (A)): GitHub does not answer: the run goes on from this computer's
      // copy as the last fetch left it; its pull request is read again before its push.
      try {
        await git.fetch();
      } catch (e) {
        if (!githubDidNotAnswer(e)) throw e;
        this.logger.info("GitHub did not answer the fetch: the run goes on from the copy here", {
          taskId: task.id,
        });
      }
      // W8d-left-4: finished work whose push was refused is pushed now, with no model call.
      const pushed = await this.pushHeldWork(ctx, target, git, dir);
      if (pushed) return pushed;
      // W15-11: a task folder made before the clone pinned our line endings (29e0c81) says so
      // too from its next run on.
      await git.pinLineEndings().catch((e: unknown) =>
        this.logger.warn("line endings not pinned in the task folder", {
          taskId: task.id,
          error: errorMessage(e),
        }),
      );
      if (answered?.outcome !== "resolved") await this.cleanAfterCutShortRun(git, dir, task);
    } else {
      try {
        await git.clone(target.clone);
      } catch (e) {
        const names = cannotHoldOf(e);
        if (!names) throw e;
        return this.cannotHoldHere(task, target, names);
      }
    }
    // U-110 (W8j-wf-wincopy): what the run starts from holds no name this computer cannot hold
    // (a name added on GitHub since this folder was made): the task waits for the person with
    // the names, with no model call; the folder stays as it was.
    const cannot = await git.pathsCannotHold(`origin/${target.base}`);
    if (cannot.length) return this.cannotHoldHere(task, target, cannot);
    // merged-copy, W6-26: Local only and a review's try folder are never staged, whatever
    // .gitignore the project has (the push checks it again: a forced add gets past this). A
    // repository that tracks a folder named Local only keeps it as its own: only the try's.
    const excluded = await this.excludedFolders(git, target);
    excludeNeverPushed(dir, excluded, { dropOthers: true });
    // live-early (W8j-lce-pycache-repo): what the run's tests leave (`__pycache__/`, `*.pyc`,
    // `.pytest_cache/`) is never staged either, through the clone's own exclude file: the
    // person's `.gitignore` is never changed for it.
    excludeCommandCaches(dir);
    // An empty repository (just created on GitHub) gets its first commit, a README with the
    // project's name and goal, so the task has a branch to start from (ADR 0106).
    await ensureBaseBranch({
      git,
      cloneUrl: target.clone,
      base: target.base,
      repoName: `${target.repo.owner}/${target.repo.name}`,
      scratchDir: join(this.deps.worktreeRoot, "first-commit", safeSegment(task.id)),
      ...(auth ? { auth } : {}),
      ...(this.deps.identity ? { identity: this.deps.identity } : {}),
      first: async (scratch) => {
        const project = await this.deps.store.project.get(task.project_id);
        writeFileSync(
          join(scratch, "README.md"),
          `# ${project?.name ?? target.repo.name}\n\n${project?.goal ?? ""}\n`,
          "utf8",
        );
        return "Start the repository with a README\n\nThe repository was empty; Forerunner made this first commit so its tasks have a branch to start from.";
      },
    });
    if (answered?.outcome === "resolved") {
      if (!task.branch) await this.deps.store.task.patch(task.id, { branch });
      return this.continueResolved(ctx, { git, dir, branch, target, answered });
    }
    // Somebody pushed to this branch: the redo is done on top of what they pushed, which nobody
    // but them may throw away. The answer is used here; a later run goes on with this one's work.
    const onTheirs =
      answered?.outcome === "dropped" &&
      (answered.row.change_card as JsonObject | null)?.pushed_meanwhile === true &&
      (await git.hasRef(`origin/${branch}`));
    const dropped = answered?.outcome === "dropped" && !onTheirs;
    // W8f-left-1: GitHub does not answer: the open pull request is not known now; the branch as
    // GitHub last had it (in this copy) stands in for it, and it is read again before the push.
    let prUnknown = false;
    let existingPr: PullRequestInfo | undefined;
    try {
      existingPr = (
        await this.deps.host.listPullRequests(target.repo, { state: "open", head: branch })
      )[0];
    } catch (e) {
      if (!githubDidNotAnswer(e)) throw e;
      prUnknown = true;
    }
    // R-branch (leftovers7-merge): a pull request on this branch that another task opened is
    // never this task's to resume or push onto. A name made before branch names were unique
    // per task (two tasks titled alike within 65 s shared one) moves to the task's own name.
    const another = !!existingPr && openedForAnotherTask(existingPr, task.id);
    if (another) {
      branch = await this.unusedBranch(git, target, taskBranchName(task));
      existingPr = undefined;
    }
    // A redo of a task whose pull request was merged or closed starts again on a fresh branch
    // (the old name with a short suffix): a branch GitHub keeps after a merge (delete-on-merge
    // off) never makes its push fail, and the old pull request stays as it was.
    if (task.branch && !existingPr && !another && !prUnknown)
      branch = await this.freshBranch(git, target, task, task.branch);
    if (branch !== task.branch) await this.deps.store.task.patch(task.id, { branch });
    // budget-resume: the task's own work in progress (a pause, a question, a stop) on its local
    // branch: this run continues from it. "Drop the branch and retry from scratch" drops it.
    // TM-3 (leftovers7-tailmerge): after the drop, work in progress a run made from the base
    // (`wipFromBaseRef`, a redo that paused before review) is continued, never dropped again;
    // the host's branch, which holds the work the person dropped, is never brought into it, and
    // the push replaces it. Before, the drop stayed in force until a run reached review, so each
    // run after a pause started from the base again and lost the work since the redo.
    const restarted = dropped ? await this.workInProgressFromBase(git, task, branch) : null;
    const wip = onTheirs
      ? null
      : dropped
        ? restarted
        : await this.workInProgress(git, task, branch);
    if (!wip) await git.setRef(wipRef(task.id), null);
    if (!restarted) await git.setRef(wipFromBaseRef(task.id), null);
    const lastKnownPr =
      prUnknown && !!task.branch && (await git.hasRef(`origin/${branch}`).catch(() => false));
    const resume = onTheirs || ((!!existingPr || lastKnownPr) && !dropped) || !!wip;
    if (!resume && this.deps.beforeBranch)
      await this.deps.beforeBranch(task).catch((e: unknown) =>
        this.logger.warn("the docs pull requests were not checked before the task's branch", {
          taskId: task.id,
          error: errorMessage(e),
        }),
      );
    // C-49 (ADR 0106): the done tasks this one waits for whose pull requests are not merged
    // yet. Their branches are merged into this task's before it runs, so it sees their work;
    // its own pull request still targets the default branch.
    // W4 (ADR 0130): and all other accepted work of the project that is not merged yet, so two
    // tasks never write the same new file apart. A branch that starts again starts from what is
    // accepted now, not from what an earlier one held.
    if (!resume) await this.deps.store.task.setBuildsOn(task.id, []);
    /** The base has the branch's whole change already: this run starts from the base. */
    let inBaseAlready = false;
    let unmerged = await this.unmergedOrKnown(task, target, git);
    const others = await this.otherAccepted(git, task, target, unmerged);
    if (resume) {
      if (wip) {
        // The local branch as the last run left it (never `checkout -B` from the host); what a
        // person pushed to the host's copy meanwhile is brought in by a merge.
        await git.checkout(wip);
        if (
          !restarted &&
          (await git.hasRef(`origin/${branch}`)) &&
          !(await git.isAncestor(`origin/${branch}`))
        ) {
          const merged = await git.mergeFrom(`origin/${branch}`, `Bring in ${branch}`);
          if (!merged.ok)
            return this.conflict(ctx, {
              git,
              dir,
              branch,
              target,
              conflicts: merged.conflicts,
              costUsdMicro: 0,
              force: !!restarted,
              superseded: answered?.row ?? null,
              pushedMeanwhile: true,
            });
        }
      } else {
        // W15B-01: the branch as GitHub has it, unless that drops a commit the person made in
        // the folder (a Tasks-row Redo of a done task, a Try again): then nothing is reset, no
        // model is called and the task waits with one sentence (W15-02's rule, at a run's start).
        const held = await this.holdForPersonsCommit(git, branch, HELD_FOR_COMMIT_RESUME);
        if (held) return held;
        await git.createBranch(branch, `origin/${branch}`);
        if (onTheirs && answered) await this.consume(answered.row);
      }
      await this.dropStaleMarker(git);
      // What it builds on went away since (merged by squash or rebase, closed, redone,
      // cancelled): the branch is rebuilt first, so the run works on a true branch (ADR 0111).
      // W8f-left-1: when GitHub does not answer, before its push.
      const rebuilt = await this.rebuildBranch(git, ctx.task, target).catch((e: unknown) => {
        if (!githubDidNotAnswer(e)) throw e;
        return null;
      });
      if (rebuilt?.rebuilt && !rebuilt.after)
        return this.conflict(ctx, {
          git,
          dir,
          branch,
          target,
          conflicts: rebuilt.conflicts,
          costUsdMicro: 0,
          force: !!restarted,
          superseded: answered?.row ?? null,
          merging: true,
          rebuild: rebuilt,
        });
      // A branch that holds merged-in work (the dependencies' marker, or a merge commit since
      // it left the base) is kept up to date by merging, never rebased (ADR 0111): a rebase
      // would copy that work into the branch as new commits.
      if (
        unmerged.length > 0 ||
        others.length > 0 ||
        (await holdsMergedWork(git, `origin/${target.base}`))
      ) {
        // A later run of the task keeps the base its work started from while nothing under it
        // moved (a new merge commit each run would only add noise to its pull request).
        if (!(await this.baseStillHolds(git, target, [...unmerged, ...others]))) {
          let built = await this.dependencyBase(git, target, unmerged, others);
          await git.checkout(branch);
          if (!built.ok)
            return { outcome: "needs_human", summary: built.words, costUsdMicro: 0, branch };
          let merged = await git.mergeFrom(
            built.sha,
            mergeMessage([...unmerged, ...built.brought], target.base),
          );
          // Work it did not ask for that clashes with what it wrote already stays out.
          if (!merged.ok && built.brought.length) {
            built = await this.dependencyBase(git, target, unmerged);
            await git.checkout(branch);
            if (!built.ok)
              return { outcome: "needs_human", summary: built.words, costUsdMicro: 0, branch };
            merged = await git.mergeFrom(built.sha, mergeMessage(unmerged, target.base));
          }
          if (!merged.ok)
            return this.conflict(ctx, {
              git,
              dir,
              branch,
              target,
              conflicts: merged.conflicts,
              costUsdMicro: 0,
              force: !!restarted,
              superseded: answered?.row ?? null,
              merging: true,
            });
          await this.setDepsBase(git, built.sha, built.held);
          unmerged = [...unmerged, ...built.brought];
          await this.keepBuildsOn(task, unmerged, await this.buildsOnNow(task));
        }
      } else if (!(await git.isAncestor(`origin/${target.base}`))) {
        // budget-resume: work in progress is brought up to date by merging the base in, never
        // rebased (ADR 0111's no-replay rule: it may be on the host already). A conflict goes
        // to the person's conflict card, never a git error.
        // W4 (review of 2026-12-23): a branch of the task's own commits (sent back, redone) moves
        // onto the base as its push would move it, but before the run: other tasks were merged
        // meanwhile, and the run wrote without their work. When the two clash it stays as it was
        // (its brief says whose work is not in it), and the push asks the person, as before.
        const synced = wip
          ? await git.mergeFrom(`origin/${target.base}`, mergeMessage([], target.base))
          : await git.rebaseOnto(`origin/${target.base}`);
        if (!synced.ok && wip)
          return this.conflict(ctx, {
            git,
            dir,
            branch,
            target,
            conflicts: synced.conflicts,
            costUsdMicro: 0,
            force: !!restarted,
            superseded: answered?.row ?? null,
            merging: true,
          });
        if (!synced.ok)
          this.logger.info("a task's branch clashes with the base before its run", {
            taskId: task.id,
            branch,
            conflicts: synced.conflicts,
          });
        inBaseAlready =
          !wip && synced.ok && !(await this.holdsOwnChange(git, target, excluded, true));
      }
    } else {
      // W15B-01: the `checkout -B` below runs over a local branch of the same name whenever the
      // name is kept: a redo from the base while the pull request is open, and a Try again of a
      // task whose earlier run opened no pull request (it failed, timed out, changed nothing or
      // its push was refused; review of fix/w15-tail). A commit the person made there holds the
      // task first, before anything is reset or built (no model call, no spend).
      const hold = await this.holdForPersonsCommit(git, branch, heldForCommitRedo(target.base));
      if (hold) return hold;
      let depsBase: string | null = null;
      let held: { taskId: string; sha: string }[] = [];
      if (unmerged.length + others.length > 0) {
        const built = await this.dependencyBase(git, target, unmerged, others);
        if (!built.ok)
          return { outcome: "needs_human", summary: built.words, costUsdMicro: 0, branch };
        held = built.held;
        if (unmerged.length + built.brought.length > 0) depsBase = built.sha;
        unmerged = [...unmerged, ...built.brought];
        await this.keepBuildsOn(task, unmerged);
      }
      await this.setDepsBase(git, depsBase, held);
      // "Drop the branch and retry from scratch", or a fresh branch: it starts again from the
      // base (with the work it builds on), even when a pull request already carries it (the PR
      // then gets the new work).
      await git.createBranch(branch, depsBase ?? `origin/${target.base}`);
    }

    const inner = this.withLocalOnly(
      task,
      dir,
      this.deps.inner.withWorktree ? this.deps.inner.withWorktree(dir) : this.deps.inner,
      git,
    );
    // W8f-left-1: from here on the run is paid for; GitHub's no-answer keeps its work.
    ran.paid = true;
    await this.markRunning(git, task.id, { fromBase: dropped });
    ran.ended = () => this.markRunning(git, task.id, null);
    const result = await inner.execute({ ...ctx, task: { ...task, branch } });
    // budget-resume: a run that stopped before its work was done keeps it as a commit on the
    // task's own branch (its next run continues from it); a failed run's leftovers are set
    // aside, so the next attempt starts clean (W6-24).
    if (WIP_OUTCOMES.has(result.outcome))
      return this.saveWorkInProgress(ctx, { git, dir, branch, target, result, fromBase: dropped });
    if (result.outcome === "failed" || result.outcome === "timeout") {
      await this.setLeftoversAside(git, task);
      return result;
    }
    if (result.outcome !== "done" && result.outcome !== "in_review") return result;

    // A commit message is plain text: no markdown marks, no lesson lines (L-19).
    const commit = await git.commitAll(
      `${task.title}\n\n${plainReport(result.summary).slice(0, 500)}`,
    );
    // W15B-01: Forerunner's own until its push goes through (a refused push, a stop before it):
    // the task's next run never holds for it as for a commit of the person's.
    if (commit.committed) await this.markOwnUnpushed(git);
    // TM-1 (leftovers7-tailmerge): whether the branch holds any change of the task's own, from
    // where its work starts (the base, with the work it builds on), not whether this run
    // committed: a redo from the base ("Drop the branch and retry from scratch", a card's Redo)
    // that commits nothing holds nothing, although a pull request is open (before, main's head
    // was force-pushed to it and the empty pull request went to review and then to Merge); a run
    // that continues a paused task's work and adds nothing more still holds that work.
    if (
      !(await this.holdsOwnChange(
        git,
        target,
        excluded,
        commit.committed || !!existingPr || lastKnownPr,
      ))
    ) {
      if (inBaseAlready)
        return this.endUpToDate(task, target, existingPr, {
          ...result,
          outcome: "failed",
          checksPassed: false,
        });
      const why = dropped ? "redone" : "empty";
      const closed = existingPr ? await this.closeEmptied(target, existingPr, task, why) : false;
      return {
        ...result,
        outcome: "failed",
        // L-18 (polish-words): what went wrong first, in plain words; the run's own report
        // after it without markdown (it read "failed: **Result: …** `README.md` …").
        summary:
          closed && existingPr
            ? emptiedSentence(existingPr.number, why, target.base)
            : emptyChangeSummary(result.summary),
        checksPassed: false,
      };
    }
    // W8f-left-1 (rule (A)): from the fetch before the push to the pull request, GitHub's
    // no-answer keeps the paid work on this computer (`keepUntilGitHubAnswers`); its pull request
    // opens with no model call once GitHub answers. The force the push would use, when known.
    const forceKnown = prUnknown
      ? undefined
      : !!existingPr || ((dropped || !!wip) && (await git.hasRef(`origin/${branch}`)));
    // w8h-github-work-rest (W8g-ghw-push): the task's branch on GitHub as this computer knows it
    // now (its last fetch, before the one ahead of the push): a commit pushed there after it is
    // someone else's, brought in before the push, never forced over.
    const leasedBranch = branch;
    const leased = await git.resolveRef(`refs/remotes/origin/${branch}`).catch(() => null);
    // w8j-quit-wait (W8i-ma-quitpush, never cut: money): before the work leaves for GitHub it is
    // kept on this computer (`keepAhead`: its hold, and the run's result for the review-only
    // pass), so an end nothing here can catch during the push (Quit that does not wait for it, a
    // power cut, a crash) leaves it: the next Start reviews it with no specialist call and opens
    // its pull request. Before, such an end left nothing kept, and the next session ran the
    // specialist again (paid twice). The push's own end settles it (`settleAhead`).
    // w8j-quit-wait (W8i-cm-quitwait): from here to its pull request the push counts for Quit,
    // which waits for it (`whilePushing`).
    return this.whilePushing(async () => {
      await this.keepAhead(ctx, {
        git,
        dir,
        branch,
        result,
        changedFiles: await this.ownChangedFiles(git, target),
        force: forceKnown,
        hostSha: leased,
      });
      let pushed: TaskExecutionResult;
      try {
        pushed = await this.pushAndOpen(ctx, {
          git,
          dir,
          target,
          result,
          excluded,
          dropped,
          wip,
          answered,
          branch,
          existingPr,
          prUnknown,
          unmerged,
          leased,
          onBranch: (b) => {
            branch = b;
          },
        });
      } catch (e) {
        // U-110 (W8j-lce-paidlimit): GitHub's rate limit at the push's reads or at the pull
        // request keeps the paid work as GitHub's no-answer keeps it (before, the task failed with
        // its work committed here, and running it again paid twice); its pull request opens with
        // no model call at a Start once the limit lifts.
        const limit = githubLimitOf(e);
        if (!limit && !githubDidNotAnswer(e)) {
          await this.settleAhead(ctx, dir, null);
          throw e;
        }
        return this.keepUntilGitHubAnswers(ctx, {
          git,
          dir,
          branch,
          target,
          result,
          force: forceKnown,
          hostSha: branch === leasedBranch ? leased : null,
          limit,
        });
      }
      await this.settleAhead(ctx, dir, pushed);
      return pushed;
    });
  }

  /** w8j-quit-wait (W8i-cm-quitwait): `work` counted as a push for Quit (`deps.whilePushing`). */
  private whilePushing<T>(work: () => Promise<T>): Promise<T> {
    return this.deps.whilePushing ? this.deps.whilePushing(work) : work();
  }

  /**
   * w8j-quit-wait (W8i-ma-quitpush): keeps a paid run's work ahead of its push, as GitHub's
   * no-answer keeps it (`keepUntilGitHubAnswers`): its branch's head in the folder's hold
   * (`waitsForGitHub`, `cutShort`) and the run's result on its Run row for the review-only pass
   * (`keepResult`, with `prWaitsForGitHub`). Called before the fetch and again right before the
   * push (its head after the rebase). A failure to keep it only costs what it cost before.
   */
  private async keepAhead(
    ctx: ExecuteCtx,
    c: {
      git: GitOps;
      dir: string;
      branch: string;
      result: TaskExecutionResult;
      changedFiles: string[];
      force: boolean | undefined;
      hostSha: string | null;
    },
  ): Promise<void> {
    const { git, dir, branch, result } = c;
    try {
      await this.keepPushHeld(git, dir, {
        taskId: ctx.task.id,
        branch,
        sha: await git.headSha(),
        summary: result.summary,
        changedFiles: c.changedFiles,
        ...(c.force !== undefined ? { force: c.force } : {}),
        hostSha: c.hostSha,
        waitsForGitHub: true,
        cutShort: true,
        sessionId: ctx.session.id,
        startedAt: ctx.session.started_at ?? ctx.session.created_at ?? null,
      });
      await ctx.keepResult?.({
        ...result,
        outcome: "in_review",
        branch,
        changedFiles: c.changedFiles,
        prWaitsForGitHub: true,
        worktree: result.worktree ?? dir,
      });
    } catch (e) {
      this.logger.warn("the run's work not kept ahead of its push", {
        taskId: ctx.task.id,
        error: errorMessage(e),
      });
    }
  }

  /**
   * w8j-quit-wait (W8i-ma-quitpush): what `keepAhead` kept, once the push has ended. Its pull
   * request opened: the hold goes and the kept result names the pull request (a stop that comes
   * before the runner's own keep still finds it). A stop cut the push short (`killed`): both
   * stay, for the next Start. Anything else ends in a state of its own (a conflict card, an
   * access hold that keeps the work its own way, a failure, nothing to push): what was kept ahead
   * goes, so nothing reviews or opens it later.
   */
  private async settleAhead(
    ctx: ExecuteCtx,
    dir: string,
    pushed: TaskExecutionResult | null,
  ): Promise<void> {
    if (pushed?.outcome === "killed") return;
    const opened = !!pushed?.prUrl && (pushed.outcome === "done" || pushed.outcome === "in_review");
    try {
      if (!pushed?.workKept) {
        const file = this.pushHeldPath(dir);
        const held = existsSync(file)
          ? (JSON.parse(readFileSync(file, "utf8")) as Partial<PushHeld>)
          : null;
        if (held?.cutShort && held.taskId === ctx.task.id) rmSync(file, { force: true });
      }
      await ctx.keepResult?.(opened && pushed ? pushed : null);
    } catch (e) {
      this.logger.warn("the work kept ahead of its push not settled", {
        taskId: ctx.task.id,
        error: errorMessage(e),
      });
    }
  }

  /**
   * A paid run's work, from the fetch before its push to its pull request: brought up to date
   * (rebuilt, rebased or merged), pushed and its pull request opened or updated. With
   * `prUnknown` (GitHub did not answer at the run's start, W8f-left-1) the open pull request is
   * read again first. GitHub's no-answer is thrown (`executeIn` keeps the work).
   */
  private async pushAndOpen(
    ctx: ExecuteCtx,
    c: {
      git: GitOps;
      dir: string;
      target: Target;
      result: TaskExecutionResult;
      excluded: readonly string[];
      dropped: boolean;
      wip: string | null;
      answered: ConflictAnswer | null;
      branch: string;
      existingPr: PullRequestInfo | undefined;
      prUnknown: boolean;
      unmerged: UnmergedDependency[];
      /** W8g-ghw-push: the branch's head on GitHub as this computer knew it before this fetch. */
      leased: string | null;
      onBranch: (branch: string) => void;
    },
  ): Promise<TaskExecutionResult> {
    const { task } = ctx;
    const { git, dir, target, result, excluded, dropped, wip, answered } = c;
    let { branch, existingPr, unmerged } = c;
    const leasedBranch = branch;
    await git.fetch();
    if (c.prUnknown) {
      // W8f-left-1: read again now that the run is done, as the run's start would have.
      existingPr = (
        await this.deps.host.listPullRequests(target.repo, { state: "open", head: branch })
      )[0];
      let own = branch;
      if (existingPr && openedForAnotherTask(existingPr, task.id)) {
        own = await this.unusedBranch(git, target, taskBranchName(task));
        existingPr = undefined;
      } else if (!existingPr && task.branch)
        own = await this.freshBranch(git, target, task, branch);
      if (own !== branch) {
        await git.createBranch(own, "HEAD");
        branch = own;
        c.onBranch(own);
        await this.deps.store.task.patch(task.id, { branch });
      }
    }
    // A branch the host still has from before the drop is replaced, never built on.
    const replace = dropped && (await git.hasRef(`origin/${branch}`));
    // w8h-github-work-rest (W8g-ghw-push's sibling): a commit pushed to the task's branch on
    // GitHub during the run is brought in by a merge before the push, never forced over (the
    // fetch above made --force-with-lease agree with GitHub). A dropped branch is replaced.
    if (!replace && branch === leasedBranch) {
      const brought = await this.bringInPushedMeanwhile(git, branch, c.leased);
      if (!brought.ok)
        return this.conflict(ctx, {
          git,
          dir,
          branch,
          target,
          conflicts: brought.conflicts,
          costUsdMicro: result.costUsdMicro,
          force: false,
          superseded: answered?.row ?? null,
          pushedMeanwhile: true,
        });
    }
    // What it builds on may have gone away during the run: rebuilt before it is pushed.
    const rebuilt = await this.rebuildBranch(git, ctx.task, target);
    if (rebuilt?.rebuilt && !rebuilt.after)
      return this.conflict(ctx, {
        git,
        dir,
        branch,
        target,
        conflicts: rebuilt.conflicts,
        costUsdMicro: result.costUsdMicro,
        force: replace,
        superseded: answered?.row ?? null,
        merging: true,
        rebuild: rebuilt,
      });
    if (rebuilt?.rebuilt) unmerged = await this.unmergedDependencies(task, target);
    // Brought up to date the way it was built: by merging when it holds merged-in work.
    const merging = await holdsMergedWork(git, `origin/${target.base}`);
    const synced = merging
      ? await this.mergeMoved(git, target, unmerged)
      : await git.rebaseOnto(`origin/${target.base}`);
    if (!synced.ok) {
      return this.conflict(ctx, {
        git,
        dir,
        branch,
        target,
        conflicts: synced.conflicts,
        costUsdMicro: result.costUsdMicro,
        force: replace,
        superseded: answered?.row ?? null,
        merging,
      });
    }
    // TM-1's sibling (leftovers7-tailmerge fix-up): brought up to date, the branch may hold no
    // change of its own any more: the base already has the same change (the rebase drops a
    // commit the base has; merging the base in leaves nothing). Read again before the push.
    // Before, the base's head was force-pushed to the open pull request, which went to review
    // empty and was offered for Merge (a Tasks-tab Redo or a rework of a task whose change had
    // reached main), and a fresh task's push opened an empty pull request.
    if (!(await this.holdsOwnChange(git, target, excluded, true)))
      return this.endUpToDate(task, target, existingPr, {
        ...result,
        outcome: "failed",
        checksPassed: false,
      });
    let changedFiles: string[] = [];
    try {
      // The task's own work: from the base it started on (the default branch with the work it
      // builds on), never the dependencies' files.
      changedFiles = (await git.hasRef(DEPS_BASE_REF))
        ? await git.filesBetween(DEPS_BASE_REF)
        : await git.changedFiles(`origin/${target.base}`);
      // Never the work's: Local only and a review's try folder (merged-copy); a Local only the
      // repository tracks is its own, and a file the task wrote there is its work (R-exclude).
      changedFiles = changedFiles.filter((f) => underNeverPushed([f], excluded).length === 0);
    } catch {
      // the diff is informational (peer overlap detection); never fail the PR for it
    }
    // budget-resume: work in progress pushed earlier ("Push unfinished work to GitHub") is
    // Forerunner's own branch with no pull request yet: a rebase onto the base replaces it.
    const pushedWip = !!wip && !existingPr && (await git.hasRef(`origin/${branch}`));
    const forced = !!existingPr || replace || pushedWip;
    // w8j-quit-wait (W8i-ma-quitpush): kept again as it is pushed (its head after the rebase, the
    // force and GitHub's branch as this fetch read them).
    await this.keepAhead(ctx, {
      git,
      dir,
      branch,
      result,
      changedFiles,
      force: forced,
      hostSha: await git.resolveRef(`refs/remotes/origin/${branch}`).catch(() => null),
    });
    try {
      // W15B-01: brought up to date (a rebase gives new commits), still Forerunner's own.
      await this.markOwnUnpushed(git);
      await git.push(branch, {
        force: forced,
        defaultBranch: target.base,
      });
    } catch (e) {
      // W8f-left-1: the push never reached GitHub: the work is kept (`executeIn`).
      if (githubDidNotAnswer(e)) throw e;
      // w8j-quit-wait (W8i-ma-quitpush): the session was stopped (Quit, Stop all) while its push
      // was under way, and the push did not go through: the run was stopped, never failed. Its
      // work stays kept (`keepAhead`), and the next Start reviews it with no specialist call and
      // opens its pull request. Before, it read '"X" failed: Forerunner could not push ...' and
      // nothing was kept, so the next session ran the specialist again.
      // w8j-carried-rest (W8j-rvquit-failedpush): only a push cut short (`pushCutShort`: git
      // ended by a signal, the connection cut). One GitHub answered with a refusal (no access, a
      // rejected update, a conflict) takes the refused-push paths below whether or not the
      // session was stopped: before, it was kept as cut, the next Start paid for a review and
      // the push failed again.
      if (ctx.signal.aborted && !isNeverPushed(e) && pushCutShort(e)) {
        this.logger.info("push cut short by a stop: the work is kept on this computer", {
          taskId: task.id,
          branch,
        });
        return {
          ...result,
          outcome: "killed",
          branch,
          changedFiles,
          worktree: result.worktree ?? dir,
        };
      }
      // w8-shared-repo (W8-repo-1, D-W8-10): GitHub refused the push because this account may
      // not push there (any more): the task waits on the one sentence of what to ask for, its
      // work kept in its folder, instead of failing with git's words.
      const hold =
        !isNeverPushed(e) && pushFailure(e).kind === "refused"
          ? await this.accessHoldOf(task)
          : null;
      if (hold) {
        // W8d-left-4: the finished work is kept for the next run to push (no second model run).
        await this.keepPushHeld(git, dir, {
          taskId: task.id,
          branch,
          sha: await git.headSha(),
          summary: result.summary,
          changedFiles,
          force: forced,
          // W8g-ghw-push: what GitHub's branch was at this push (its last fetch).
          hostSha: await git.resolveRef(`refs/remotes/origin/${branch}`).catch(() => null),
        });
        return {
          outcome: "needs_human",
          summary: hold,
          costUsdMicro: result.costUsdMicro,
          branch,
          workKept: true,
          // w8j-carried-rest (W8j-rvquit-failedpush): answered, never cut: a stop meanwhile
          // does not change it (the runner takes this path all the same).
          pushRefused: true,
        };
      }
      return {
        outcome: "failed",
        // merged-copy: the push guard's own sentence (a forced add of a Local only file).
        summary: isNeverPushed(e)
          ? errorMessage(e)
          : pushFailedWords(`${target.repo.owner}/${target.repo.name}`, branch, e),
        costUsdMicro: result.costUsdMicro,
        branch,
        pushRefused: true,
      };
    }
    await git.setRef(RUN_UNPUSHED_REF, null);
    const prUrl = await this.openOrUpdatePr(
      ctx,
      target,
      branch,
      existingPr,
      result.summary,
      unmerged,
      changedFiles,
    );
    if (answered) await this.consume(answered.row);
    // The work went to review: nothing of it is in progress any more.
    await git.setRef(wipRef(task.id), null);
    await git.setRef(wipFromBaseRef(task.id), null);
    this.logger.info("pull request ready", {
      taskId: task.id,
      branch,
      prUrl,
      buildsOn: unmerged.map((d) => d.number),
    });
    return { ...result, outcome: "in_review", prUrl, branch, changedFiles };
  }

  /**
   * The task's local branch when it holds the task's work in progress (`wipRef` is in it), else
   * null; a marker the branch no longer holds is stale and removed.
   */
  private async workInProgress(git: GitOps, task: TaskRow, branch: string): Promise<string | null> {
    const marker = await git.resolveRef(wipRef(task.id));
    if (!marker) return null;
    const local = await git.resolveRef(`refs/heads/${branch}`);
    if (local && (await git.isAncestor(marker, local))) return branch;
    await git.setRef(wipRef(task.id), null);
    return null;
  }

  /**
   * TM-3: the task's work in progress when a run made it from the base after the person's drop
   * (`wipFromBaseRef` marks the same commit as `wipRef`, on the task's local branch), else null.
   * Work in progress from before the drop is never this: the first run after the drop removes
   * its marker before anything else.
   */
  private async workInProgressFromBase(
    git: GitOps,
    task: TaskRow,
    branch: string,
  ): Promise<string | null> {
    const fromBase = await git.resolveRef(wipFromBaseRef(task.id));
    if (!fromBase || fromBase !== (await git.resolveRef(wipRef(task.id)))) return null;
    return this.workInProgress(git, task, branch);
  }

  /**
   * The folders a task branch of this repository never stages (merged-copy, W6-26): Local only
   * and a review's try folder, or only the try's when the base tracks a folder named Local only
   * (the repository's own, R-exclude).
   */
  private async excludedFolders(git: GitOps, target: Target): Promise<readonly string[]> {
    const tracked = await git.trackedUnder(`origin/${target.base}`, [LOCAL_ONLY_DIR]);
    // skills-find (SK-8): a run's copied skills are never staged either way.
    return tracked?.length ? FORERUNNER_OWN_DIRS : NEVER_PUSHED;
  }

  /**
   * TM-1: whether the checked-out branch holds a change of the task's own (a file it changes
   * from where its work started: `DEPS_BASE_REF`, else the base), never counting Local only or a
   * review's try folder. A git failure answers `fallback` (the old rule: this run committed, or a
   * pull request is open), so an unreadable diff never fails a run that did work.
   */
  private async holdsOwnChange(
    git: GitOps,
    target: Target,
    excluded: readonly string[],
    fallback: boolean,
  ): Promise<boolean> {
    try {
      const files = (await git.hasRef(DEPS_BASE_REF))
        ? await git.filesBetween(DEPS_BASE_REF)
        : await git.changedFiles(`origin/${target.base}`);
      return files.some((f) => underNeverPushed([f], excluded).length === 0);
    } catch (e) {
      this.logger.warn("the task's own change was not read", { error: errorMessage(e) });
      return fallback;
    }
  }

  /**
   * TM-1 (ADR 0111, leftovers7-tailmerge): a run that left its branch with no change of its own
   * while a pull request is open on it closes that pull request, with one comment saying why,
   * instead of pushing the base's head to it (an empty pull request the app would offer for
   * Merge). Its branch on the host is kept as it was. After a redo from the base, the pull
   * request holds only the work the person dropped; otherwise it holds no change either, or
   * (`up_to_date`) what it changes is in the base already. False when the host refused (the pull
   * request then stays as it was, and so does the branch).
   */
  private async closeEmptied(
    target: Target,
    pr: PullRequestInfo,
    task: TaskRow,
    why: EmptiedWhy,
  ): Promise<boolean> {
    const said =
      why === "redone"
        ? `Forerunner did this task again from ${target.base} and it changed nothing, so this pull request is closed. Its branch is kept.`
        : why === "up_to_date"
          ? `This task's work no longer changes anything on ${target.base}, so this pull request is closed. Its branch is kept.`
          : "Forerunner's last run of this task changed nothing and this pull request holds no change, so it is closed. Its branch is kept.";
    try {
      await this.deps.host.commentOnPullRequest(target.repo, pr.number, said);
    } catch (e) {
      this.logger.warn("emptied pull request not commented", {
        taskId: task.id,
        pr: pr.number,
        error: errorMessage(e),
      });
    }
    try {
      await this.deps.host.updatePullRequest(target.repo, pr.number, { state: "closed" });
      this.logger.info("pull request closed: the run changed nothing", {
        taskId: task.id,
        pr: pr.number,
        why,
      });
      return true;
    } catch (e) {
      this.logger.warn("emptied pull request not closed", {
        taskId: task.id,
        pr: pr.number,
        error: errorMessage(e),
      });
      return false;
    }
  }

  /**
   * TM-1's sibling (leftovers7-tailmerge fix-up): a branch brought up to date with the base that
   * no longer holds any change of its own is not pushed. The pull request open on it is closed
   * (`closeEmptied`, `up_to_date`), its branch on the host kept as it was, and the task fails in
   * one sentence, as a task with no change does ("#4 no longer changes anything on main, so it
   * was closed.", or "The main branch already has this change." when no pull request was closed).
   */
  private async endUpToDate(
    task: TaskRow,
    target: Target,
    pr: PullRequestInfo | undefined,
    result: TaskExecutionResult,
  ): Promise<TaskExecutionResult> {
    const closed = pr ? await this.closeEmptied(target, pr, task, "up_to_date") : false;
    this.logger.info("not pushed: the branch holds no change of its own once up to date", {
      taskId: task.id,
      pr: pr?.number ?? null,
    });
    return {
      ...result,
      summary: emptiedSentence(closed && pr ? pr.number : null, "up_to_date", target.base),
    };
  }

  /** The task's own files on its branch: from the base its work started on, never Local only. */
  private async ownFiles(git: GitOps, target: Target): Promise<string[]> {
    try {
      const files = (await git.hasRef(DEPS_BASE_REF))
        ? await git.filesBetween(DEPS_BASE_REF)
        : await git.changedFiles(`origin/${target.base}`);
      const excluded = await this.excludedFolders(git, target);
      return files.filter((f) => underNeverPushed([f], excluded).length === 0);
    } catch {
      return [];
    }
  }

  /**
   * budget-resume (ADR 0112 amended): a run that stopped before its work was done (a pause, a
   * question for the person, a credential's limit, a stop) leaves it as one commit on the task's
   * own branch, "Work in progress: <title> (paused at its budget)" with its "Where I stopped" and
   * "Left to do", and `wipRef` marks it: the next run continues from it. Pushed to the host only
   * with the project's "Push unfinished work to GitHub" on (through the same guard as every
   * push: no Local only file leaves this computer). A git failure here is logged; the run's
   * result stands, and the files stay where they are.
   */
  private async saveWorkInProgress(
    ctx: ExecuteCtx,
    s: {
      git: GitOps;
      dir: string;
      branch: string;
      target: Target;
      result: TaskExecutionResult;
      /** The run started from the base after a drop (TM-3): its work is marked as such. */
      fromBase?: boolean;
    },
  ): Promise<TaskExecutionResult> {
    const { task } = ctx;
    const { git, dir, branch, target, result } = s;
    let committed = false;
    try {
      committed = (await git.commitAll(workInProgressMessage(task, result))).committed;
      if (committed || (await git.hasRef(wipRef(task.id)))) {
        const head = await git.headSha();
        await git.setRef(wipRef(task.id), head);
        if (s.fromBase) await git.setRef(wipFromBaseRef(task.id), head);
      }
    } catch (e) {
      this.logger.warn("work in progress not committed", {
        taskId: task.id,
        error: errorMessage(e),
      });
      return result;
    }
    const changedFiles = (await git.hasRef(wipRef(task.id)))
      ? await this.ownFiles(git, target)
      : [];
    let summary = result.summary;
    if (committed && (await this.deps.pushUnfinishedFor?.(task))) {
      try {
        await git.push(branch, { force: true, defaultBranch: target.base });
      } catch (e) {
        this.logger.warn("work in progress not pushed", {
          taskId: task.id,
          error: errorMessage(e),
        });
        summary = `${summary} ${
          isNeverPushed(e)
            ? errorMessage(e)
            : `Its work in progress stays on this computer: ${pushFailedWords(`${target.repo.owner}/${target.repo.name}`, branch, e)}`
        }`;
      }
    }
    this.logger.info("work in progress kept", {
      taskId: task.id,
      outcome: result.outcome,
      committed,
      files: changedFiles.length,
    });
    return {
      ...result,
      summary,
      branch,
      worktree: dir,
      ...(changedFiles.length ? { changedFiles } : {}),
    };
  }

  /**
   * W15B-01: the run's result when resetting the task's branch would drop a commit of the
   * person's (`personsCommitAtRisk`), else null. Forerunner's own rebuild that a stop cut short
   * before its push is put back first (W15-02), so it never reads as the person's.
   */
  private async holdForPersonsCommit(
    git: GitOps,
    branch: string,
    summary: string,
  ): Promise<TaskExecutionResult | null> {
    await this.undoUnpushedRebuild(git, branch);
    if (!(await personsCommitAtRisk(git, branch))) return null;
    this.logger.warn("task not run: its folder has a commit GitHub does not have", { branch });
    return { outcome: "needs_human", summary, costUsdMicro: 0, branch };
  }

  /** W15B-01: the branch's head is Forerunner's own until its push goes through. */
  private async markOwnUnpushed(git: GitOps): Promise<void> {
    await git.setRef(RUN_UNPUSHED_REF, await git.headSha());
  }

  /**
   * R-dirtyworktree (W6-24 for a crash): a run the app's close or a crash cut short leaves its
   * files uncommitted in the task's worktree, with no work-in-progress commit (that and the
   * leftovers set aside happen only after the inner executor returns). Before, the next run
   * carried them into its work, or git refused its checkout ("untracked working tree files
   * would be overwritten"). ADR 0131: the work of a run the app died in is kept as work in
   * progress (`keepCutShort`). Anything else left there (a check's output) is set aside under the
   * failed ref, as a failed run's leftovers are, after a step left half done (a rebase, a merge)
   * is ended. A work-in-progress commit is untouched: it is committed, not leftovers.
   */
  private async cleanAfterCutShortRun(git: GitOps, dir: string, task: TaskRow): Promise<void> {
    try {
      await this.keepCutShort(git, dir, task);
      const ended = await git.abortUnfinished();
      if (ended.length)
        this.logger.info("a cut-short run's unfinished git step was ended", {
          taskId: task.id,
          ended,
        });
      if ((await git.status()).dirty) await this.setLeftoversAside(git, task);
    } catch (e) {
      this.logger.warn("a cut-short run's leftovers were not set aside", {
        taskId: task.id,
        error: errorMessage(e),
      });
    }
  }

  /**
   * ADR 0131: at the app's start, for a task a session that died with it was working on: what its
   * run had written is kept as the task's work in progress, which its next run goes on from.
   * Returns the files (of a project's folder: what `settleFolder` found there just before).
   */
  async keepCutShortWork(task: TaskRow): Promise<string[]> {
    const inFolder = this.cutShortInFolder.get(task.id);
    if (inFolder) {
      this.cutShortInFolder.delete(task.id);
      return inFolder;
    }
    const dir = join(this.deps.worktreeRoot, safeSegment(task.id));
    if (!existsSync(join(dir, ".git"))) return [];
    return inWorktree(dir, async () => {
      refuseForeignGit(dir);
      const identity = this.deps.identity ?? WORKSPACE_IDENTITY;
      return this.keepCutShort(new GitOps({ cwd: dir, identity }), dir, task);
    });
  }

  /**
   * The files a run that never ended had written (`runningRef` still marks it), committed on the
   * task's own branch as a paused run's are. Before (the walk of 2026-12-23): they were set aside
   * without a word, and Continue paid for the same work again. Finished work whose push was cut
   * has its own record (`keepAhead`), and is left as it is.
   */
  private async keepCutShort(git: GitOps, dir: string, task: TaskRow): Promise<string[]> {
    const start = await git.resolveRef(runningRef(task.id));
    if (!start) return [];
    let files: string[] = [];
    const unfinished = await git.abortUnfinished();
    if (
      !unfinished.length &&
      task.branch &&
      (await git.currentBranch()) === task.branch &&
      !(await this.readHeld(git, dir, task.id))
    ) {
      const title = task.title.replace(/\s+/g, " ").trim();
      await git.commitAll(`${WIP_SUBJECT}${title} (stopped when Forerunner closed)`);
      const head = await git.headSha();
      files = head === start ? [] : await git.changedFiles(start, head);
      if (files.length) {
        await git.setRef(wipRef(task.id), head);
        if (await git.hasRef(runningFromBaseRef(task.id)))
          await git.setRef(wipFromBaseRef(task.id), head);
        this.logger.info("the work of a run cut short is kept", {
          taskId: task.id,
          files: files.length,
        });
      }
    }
    await this.markRunning(git, task.id, null);
    return files;
  }

  /** The commit a run starts from while it works; `null` once its end is dealt with. */
  private async markRunning(
    git: GitOps,
    taskId: string,
    run: { fromBase: boolean } | null,
  ): Promise<void> {
    const head = run ? await git.headSha() : null;
    await git.setRef(runningFromBaseRef(taskId), run?.fromBase ? head : null);
    await git.setRef(runningRef(taskId), head);
  }

  /**
   * W6-24: what a failed run left uncommitted in the task's worktree goes out of the way (kept
   * under `failedRef`), so the next attempt starts from the branch's last commit: before, the
   * next run's checkout carried the files over, or git refused when main had changed them.
   */
  private async setLeftoversAside(git: GitOps, task: TaskRow): Promise<void> {
    try {
      const files = await git.setAside(
        failedRef(task.id),
        `Left by a failed run of "${task.title.replace(/\s+/g, " ").trim()}"`,
      );
      if (files.length)
        this.logger.info("a failed run's leftovers were set aside", {
          taskId: task.id,
          files: files.slice(0, 20),
        });
    } catch (e) {
      this.logger.warn("a failed run's leftovers were not set aside", {
        taskId: task.id,
        error: errorMessage(e),
      });
    }
  }

  /**
   * W8f-left-1: `unmergedDependencies`, or when GitHub does not answer, read from this copy: a
   * done dependency with a pull request whose branch is here and not in the default branch yet.
   */
  private async unmergedOrKnown(
    task: TaskRow,
    target: Target,
    git: GitOps,
  ): Promise<UnmergedDependency[]> {
    try {
      return await this.unmergedDependencies(task, target);
    } catch (e) {
      if (!githubDidNotAnswer(e)) throw e;
      const out: UnmergedDependency[] = [];
      for (const dep of await this.dependencyTasks(task)) {
        const number = Number(/\/pull\/(\d+)/.exec(dep.pr_url ?? "")?.[1] ?? Number.NaN);
        if (dep.status !== "done" || !dep.branch || !dep.pr_url || !Number.isFinite(number))
          continue;
        const ref = `origin/${dep.branch}`;
        if (!(await git.hasRef(ref)) || (await git.isAncestor(ref, `origin/${target.base}`)))
          continue;
        out.push({ taskId: dep.id, title: dep.title, branch: dep.branch, number, url: dep.pr_url });
      }
      return out;
    }
  }

  /**
   * The done tasks `task` waits for (and those they wait for) whose pull requests are still
   * open on the host, deepest first: the work its branch must hold. A dependency whose pull
   * request was merged is on the default branch already; one closed without a merge was
   * dropped by the person; a task not done (cancelled) is not built on.
   */
  private async unmergedDependencies(task: TaskRow, target: Target): Promise<UnmergedDependency[]> {
    const out: UnmergedDependency[] = [];
    const seen = new Set<string>([task.id]);
    const visit = async (ids: readonly string[]): Promise<void> => {
      for (const id of ids) {
        if (seen.has(id)) continue;
        seen.add(id);
        const dep = await this.deps.store.task.get(id);
        if (!dep || dep.project_id !== task.project_id) continue;
        await visit(buildsOn(dep));
        if (dep.status !== "done" || !dep.branch) continue;
        const pr = (
          await this.deps.host.listPullRequests(target.repo, { state: "open", head: dep.branch })
        )[0];
        if (!pr) continue;
        out.push({
          taskId: dep.id,
          title: dep.title,
          branch: dep.branch,
          number: pr.number,
          url: pr.htmlUrl,
        });
      }
    };
    await visit(await this.buildsOnNow(task));
    return out;
  }

  /** What `task` builds on as it is stored now: its branch's start may be newer than the row. */
  private async buildsOnNow(task: TaskRow): Promise<string[]> {
    return buildsOn((await this.deps.store.task.get(task.id)) ?? task);
  }

  /**
   * W4 (ADR 0130): the project's other accepted work on this repository whose pull request is
   * still open, in the order it was opened: what a task's branch starts from besides what it
   * waits for. Work that builds on `task` itself (it is being done again) is left out. When
   * GitHub does not answer, as this copy knows it.
   */
  private async otherAccepted(
    git: GitOps,
    task: TaskRow,
    target: Target,
    needs: readonly UnmergedDependency[],
  ): Promise<UnmergedDependency[]> {
    const tasks = await this.deps.store.task.list({ project_id: task.project_id } as never, {
      limit: 10_000,
    });
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const onTask = (id: string, seen: Set<string>): boolean => {
      if (id === task.id) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      const t = byId.get(id);
      return !!t && buildsOn(t).some((d) => onTask(d, seen));
    };
    const known = new Set(needs.map((n) => n.taskId));
    const accepted = tasks.filter(
      (t) => t.status === "done" && t.branch && !known.has(t.id) && !onTask(t.id, new Set()),
    );
    if (!accepted.length) return [];
    let open: { branch: string; number: number; url: string }[];
    try {
      open = (await this.deps.host.listPullRequests(target.repo, { state: "open" })).map((p) => ({
        branch: p.head.ref,
        number: p.number,
        url: p.htmlUrl,
      }));
    } catch (e) {
      if (!githubDidNotAnswer(e)) throw e;
      open = [];
      for (const t of accepted) {
        const number = Number(/\/pull\/(\d+)/.exec(t.pr_url ?? "")?.[1] ?? Number.NaN);
        const ref = `origin/${t.branch}`;
        if (!Number.isFinite(number) || !(await git.hasRef(ref))) continue;
        if (!(await git.isAncestor(ref, `origin/${target.base}`)))
          open.push({ branch: t.branch as string, number, url: t.pr_url as string });
      }
    }
    return accepted
      .flatMap((t) => {
        const pr = open.find((p) => p.branch === t.branch);
        return pr
          ? [{ taskId: t.id, title: t.title, branch: pr.branch, number: pr.number, url: pr.url }]
          : [];
      })
      .sort((a, b) => a.number - b.number);
  }

  /**
   * The accepted work the branch holds, kept on the task (`builds_on`, W4), without what it waits
   * for by name. What those tasks build on themselves is in the list too: with the middle one of
   * a chain closed, the last one still waits for the first (review of 2026-12-23).
   */
  private async keepBuildsOn(
    task: TaskRow,
    held: readonly UnmergedDependency[],
    /** What a branch that goes on held already (one of them may be done again right now). */
    before: readonly string[] = [],
  ): Promise<void> {
    const waits = new Set(task.depends_on ?? []);
    await this.deps.store.task.setBuildsOn(
      task.id,
      [...new Set([...held.map((h) => h.taskId), ...before])].filter((id) => !waits.has(id)),
    );
  }

  /**
   * W4: a task done again after its pull request was merged starts on a new branch; what was
   * built on the merged one has that work in the default branch and no longer waits for this
   * task. One whose rebuild after that merge is still owed keeps it until it ran.
   */
  private async nothingBuildsOnItNow(task: TaskRow): Promise<void> {
    const tasks = await this.deps.store.task.list({ project_id: task.project_id } as never, {
      limit: 10_000,
    });
    for (const t of tasks) {
      if (!t.builds_on?.includes(task.id)) continue;
      const record = await this.deps.store.mergeRecord.forTask(t.id);
      if (record?.rebuild_owed_for === task.id) continue;
      await this.deps.store.task.setBuildsOn(
        t.id,
        t.builds_on.filter((id) => id !== task.id),
      );
    }
  }

  /**
   * The default branch with the dependencies' branches merged in, in order, as a commit of its
   * own (detached; `DEPS_BASE_REF` keeps it): what the task's work starts from. Each one is
   * merged with a merge commit, never a fast-forward (ADR 0111), so a branch that brought a
   * dependency in always shows it, and `held` names the commit of each one merged. A
   * dependency whose work conflicts with the base or with another one stops here, in words for
   * the person's card: nothing is dropped silently. `others` (W4) is accepted work the task did
   * not ask for: brought in when it fits, left out when it does not (`brought` names what was).
   */
  private async dependencyBase(
    git: GitOps,
    target: Target,
    unmerged: readonly UnmergedDependency[],
    others: readonly UnmergedDependency[] = [],
  ): Promise<
    | {
        ok: true;
        sha: string;
        held: { taskId: string; sha: string }[];
        brought: UnmergedDependency[];
      }
    | { ok: false; words: string; conflicts: string[] }
  > {
    await git.checkout(`origin/${target.base}`);
    const merged: UnmergedDependency[] = [];
    const held: { taskId: string; sha: string }[] = [];
    for (const dep of unmerged) {
      const ref = `origin/${dep.branch}`;
      const tip = await git.resolveRef(ref);
      if (!tip) {
        this.logger.warn("a dependency's branch is gone from the host", { branch: dep.branch });
        continue;
      }
      const r = await git.mergeFrom(ref, `Build on "${dep.title}" (pull request #${dep.number})`, {
        noFastForward: true,
      });
      // A merge that failed with no conflicting file is no conflict between the pull requests
      // (git refused for another reason): git's words, as any other git failure.
      if (!r.ok && r.conflicts.length === 0)
        throw new ForerunnerError(
          "provider_error",
          `git could not bring in the work of "${dep.title}" (pull request #${dep.number}): ${r.detail.split(/\r?\n/)[0] ?? ""}`,
        );
      if (!r.ok)
        return {
          ok: false,
          words: dependencyConflictWords(dep, merged, r.conflicts, target.base),
          conflicts: r.conflicts,
        };
      merged.push(dep);
      held.push({ taskId: dep.taskId, sha: tip });
    }
    const brought: UnmergedDependency[] = [];
    for (const other of others) {
      const ref = `origin/${other.branch}`;
      const tip = await git.resolveRef(ref);
      if (!tip) continue;
      const r = await git.mergeFrom(
        ref,
        `Build on "${other.title}" (pull request #${other.number})`,
        { noFastForward: true },
      );
      if (!r.ok) {
        this.logger.info("accepted work left out of a task's start: it conflicts", {
          pr: other.number,
          files: r.conflicts.slice(0, 20),
        });
        continue;
      }
      brought.push(other);
      held.push({ taskId: other.taskId, sha: tip });
    }
    return { ok: true, sha: await git.headSha(), held, brought };
  }

  /**
   * The marker of what the branch builds on (`DEPS_BASE_REF`) and the dependencies it holds
   * (`depsHeldRef`); null removes both (a branch on the default branch alone).
   */
  private async setDepsBase(
    git: GitOps,
    sha: string | null,
    held: readonly { taskId: string; sha: string }[],
  ): Promise<void> {
    await git.setRef(DEPS_BASE_REF, sha);
    for (const r of await git.refsUnder(DEPS_HELD_PREFIX)) await git.setRef(r.ref, null);
    if (sha) for (const h of held) await git.setRef(depsHeldRef(h.taskId), h.sha);
  }

  /**
   * A marker the checked-out branch does not hold (left from a branch that was replaced) says
   * nothing about it: removed, with the dependencies it named.
   */
  private async dropStaleMarker(git: GitOps): Promise<void> {
    const marker = await git.resolveRef(DEPS_BASE_REF);
    if (marker && !(await git.isAncestor(marker))) await this.setDepsBase(git, null, []);
  }

  /** Whether the worktree's `DEPS_BASE_REF` already holds the base and every dependency's tip. */
  private async baseStillHolds(
    git: GitOps,
    target: Target,
    unmerged: readonly UnmergedDependency[],
  ): Promise<boolean> {
    if (!(await git.hasRef(DEPS_BASE_REF))) return false;
    for (const ref of [`origin/${target.base}`, ...unmerged.map((d) => `origin/${d.branch}`)])
      if ((await git.hasRef(ref)) && !(await git.isAncestor(ref, DEPS_BASE_REF))) return false;
    return true;
  }

  /**
   * w8h-github-work-rest (W8g-ghw-push, never cut): commits pushed to the task's `branch` on
   * GitHub that this computer did not know (`known`: the branch's head as this computer last
   * knew it, null when GitHub had none) are brought into the checked-out branch by a merge,
   * after a fetch: the push that follows is a fast-forward of what GitHub has, so nothing pushed
   * there meanwhile is forced over (a force-with-lease after the fetch would agree with GitHub).
   * Nothing to bring in when GitHub's head is the known one or already in the branch. `head`:
   * GitHub's head of the branch now. Conflicts are reported (the merge is aborted).
   */
  private async bringInPushedMeanwhile(
    git: GitOps,
    branch: string,
    known: string | null,
  ): Promise<{ ok: true; head: string | null } | { ok: false; conflicts: string[] }> {
    const head = await git.resolveRef(`refs/remotes/origin/${branch}`);
    if (!head || head === known || (await git.isAncestor(head))) return { ok: true, head };
    const merged = await git.mergeFrom(`origin/${branch}`, `Bring in ${branch}`);
    if (merged.ok) {
      this.logger.info("commits pushed to the task's branch meanwhile brought in", { branch });
      return { ok: true, head };
    }
    return { ok: false, conflicts: merged.conflicts };
  }

  /**
   * The name a task's next run pushes to: its branch, unless that branch's pull request was
   * merged or closed and none is open (a redo after the merge, or after the person closed it):
   * then a fresh name, the old one with `-r2`, `-r3`, ..., that neither the host's branches nor
   * any pull request has used.
   */
  private async freshBranch(
    git: GitOps,
    target: Target,
    task: TaskRow,
    current: string,
  ): Promise<string> {
    const prs = await this.deps.host.listPullRequests(target.repo, {
      state: "all",
      head: current,
    });
    if (prs.some((p) => p.state === "open") || !prs.some((p) => p.state === "closed"))
      return current;
    if (prs.some((p) => p.merged)) await this.nothingBuildsOnItNow(task);
    return this.unusedBranch(git, target, current.replace(/-r\d+$/, ""), 2);
  }

  /**
   * `stem` when neither the host nor a pull request has used it, else `<stem>-r<n>` for the
   * first unused n (from `from`).
   */
  private async unusedBranch(git: GitOps, target: Target, stem: string, from = 1): Promise<string> {
    for (let n = from; n < 100; n++) {
      const name = n === 1 ? stem : `${stem}-r${n}`;
      if (await git.hasRef(`origin/${name}`)) continue;
      const used = await this.deps.host.listPullRequests(target.repo, { state: "all", head: name });
      if (used.length === 0) return name;
    }
    return `${stem}-r${this.deps.clock.now().toString(36)}`;
  }

  /**
   * The dependencies the checked-out branch's marker holds, each with what became of it
   * (ADR 0111). A marker made before the held refs existed names none: then the task's
   * dependencies whose branch on the host is in the marker are read as held.
   */
  private async heldDependencies(
    git: GitOps,
    task: TaskRow,
    target: Target,
    marker: string,
  ): Promise<HeldDependency[]> {
    let entries = (await git.refsUnder(DEPS_HELD_PREFIX)).map((r) => ({
      taskId: r.ref.slice(DEPS_HELD_PREFIX.length),
      sha: r.sha,
    }));
    if (!entries.length) {
      for (const dep of await this.dependencyTasks(task)) {
        const tip = dep.branch ? await git.resolveRef(`origin/${dep.branch}`) : null;
        if (tip && (await git.isAncestor(tip, marker))) entries.push({ taskId: dep.id, sha: tip });
      }
    }
    entries = entries.filter((e, i) => entries.findIndex((x) => x.taskId === e.taskId) === i);
    const out: HeldDependency[] = [];
    for (const e of entries) out.push(await this.heldState(git, target, e));
    return out;
  }

  /** What became of one dependency a branch holds: its task, then its pull request, then main. */
  private async heldState(
    git: GitOps,
    target: Target,
    e: { taskId: string; sha: string },
  ): Promise<HeldDependency> {
    const dep = await this.deps.store.task.get(e.taskId);
    const base = {
      taskId: e.taskId,
      title: dep?.title ?? e.taskId,
      sha: e.sha,
      branch: dep?.branch ?? null,
    };
    const numberOf = (url: string | null | undefined) => {
      const m = /\/pull\/(\d+)/.exec(url ?? "");
      return m ? Number(m[1]) : null;
    };
    // Its commits are in the default branch as they are (a merge commit): nothing to rebuild.
    if (await git.isAncestor(e.sha, `origin/${target.base}`))
      return { ...base, number: numberOf(dep?.pr_url), state: "in_main" };
    if (!dep) return { ...base, number: null, state: "open" };
    if (dep.status === "cancelled")
      return { ...base, number: numberOf(dep.pr_url), state: "cancelled" };
    if (dep.status !== "done") return { ...base, number: numberOf(dep.pr_url), state: "redoing" };
    const prs = dep.branch
      ? await this.deps.host.listPullRequests(target.repo, { state: "all", head: dep.branch })
      : [];
    const open = prs.find((p) => p.state === "open");
    if (open) {
      // The open pull request carries the work held as it was (main may have been merged into it
      // since): nothing to do. On a new head, the same change rebuilt (R-chain), or the task done
      // again and accepted (W4): kept, and the dependent is brought onto it.
      const tip = await git.resolveRef(`origin/${dep.branch}`);
      const same = !tip || (await this.sameWork(git, target, e.sha, tip));
      return { ...base, number: open.number, state: "open", ...(same ? {} : { rebuilt: true }) };
    }
    const latest = [...prs].sort((a, b) => b.number - a.number);
    const merged = latest.find((p) => p.merged);
    if (merged) return { ...base, number: merged.number, state: "copied" };
    return { ...base, number: latest[0]?.number ?? numberOf(dep.pr_url), state: "closed" };
  }

  /**
   * Whether `tip`, a task branch's head now, carries what a dependent of it holds (`sha`) as it
   * was: `sha` with nothing but the default branch merged in since. A new head (the branch was
   * rebuilt or started again) or more work of the task (done again, W4) does not.
   */
  private async sameWork(git: GitOps, target: Target, sha: string, tip: string): Promise<boolean> {
    if (sha === tip) return true;
    if (!(await git.isAncestor(sha, tip))) return false;
    const base = `origin/${target.base}`;
    const changeOf = async (head: string) => {
      const from = await git.mergeBase(base, head);
      return from ? git.patchId(from, head) : null;
    };
    const [was, now] = [await changeOf(sha), await changeOf(tip)];
    // Not to be told: as before W4, the branch that carries the held commit carries the work.
    return !was || !now || was === now;
  }

  /** The tasks `task` waits for, and those they wait for, in the same project. */
  private async dependencyTasks(task: TaskRow): Promise<TaskRow[]> {
    const out: TaskRow[] = [];
    const seen = new Set<string>([task.id]);
    const visit = async (ids: readonly string[]): Promise<void> => {
      for (const id of ids) {
        if (seen.has(id)) continue;
        seen.add(id);
        const dep = await this.deps.store.task.get(id);
        if (!dep || dep.project_id !== task.project_id) continue;
        await visit(buildsOn(dep));
        out.push(dep);
      }
    };
    await visit(await this.buildsOnNow(task));
    return out;
  }

  /**
   * The checked-out branch against what it builds on (ADR 0111). Null when it builds on the
   * default branch alone. When a dependency it holds went away (merged by squash or rebase,
   * closed, redone, cancelled) the branch is rebuilt: the base again (the default branch with
   * the dependencies still open, each merged in), then only the task's own commits replayed on
   * it (`git rebase --onto <new base> DEPS_BASE_REF`); the marker then names the new base, or
   * is removed when nothing open is left. A rebuild that conflicts is aborted: the branch is as
   * it was and `after` is null. Nothing is pushed here.
   */
  private async rebuildBranch(
    git: GitOps,
    task: TaskRow,
    target: Target,
  ): Promise<DependentRebuild | null> {
    const marker = await git.resolveRef(DEPS_BASE_REF);
    if (!marker || !(await git.isAncestor(marker))) return null;
    const branch = await git.currentBranch();
    const held = await this.heldDependencies(git, task, target, marker);
    const redoing = held.some((h) => h.state === "redoing");
    const dropped = held.filter((h) => !KEPT_STATES.has(h.state) && h.state !== "in_main");
    const kept = held.filter((h) => KEPT_STATES.has(h.state));
    const before = await git.headSha();
    const base = `origin/${target.base}`;
    const out: DependentRebuild = {
      taskId: task.id,
      branch,
      held,
      dropped,
      kept,
      rebuilt: false,
      before,
      after: before,
      conflicts: [],
      ownBefore: null,
      ownAfter: null,
      voids: dropped.some((d) => VOIDING_STATES.has(d.state)),
    };
    // W4: one it builds on is being done again: the branch stays as it is until that is accepted.
    if (redoing) return { ...out, dropped: [], voids: false, waits: true };
    // R-chain: a dependency kept that was itself rebuilt since is followed onto its new head
    // (in a chain whose middle could not be rebuilt at first, the third still held the old one).
    if (!dropped.length && !kept.some((k) => k.rebuilt)) return out;
    out.rebuilt = true;
    out.ownBefore = await ownChangeId(git, base).catch(() => null);
    let newBase: string | null = null;
    let newHeld: { taskId: string; sha: string }[] = [];
    if (kept.length) {
      const keep: UnmergedDependency[] = kept.map((k) => ({
        taskId: k.taskId,
        title: k.title,
        branch: k.branch ?? "",
        number: k.number ?? 0,
        url: "",
      }));
      const built = await this.dependencyBase(git, target, keep);
      await git.checkout(branch);
      if (!built.ok) return { ...out, after: null, conflicts: built.conflicts };
      newBase = built.sha;
      newHeld = built.held;
    }
    const r = await git.rebaseOntoFrom(newBase ?? base, marker, branch);
    if (!r.ok) return { ...out, after: null, conflicts: r.conflicts };
    await this.setDepsBase(git, newBase, newHeld);
    out.after = await git.headSha();
    out.ownAfter = await ownChangeId(git, base).catch(() => null);
    this.logger.info("dependent branch rebuilt", {
      taskId: task.id,
      branch,
      dropped: dropped.map((d) => `${d.number ?? d.taskId}:${d.state}`),
      kept: kept.map((k) => k.number),
    });
    return out;
  }

  /**
   * After a dependency's pull request was merged (by any method) or closed, or its task was
   * redone or cancelled (ADR 0111): every done task of the project that waits for it (directly
   * or through others) and whose branch holds it is checked, and rebuilt where what it holds
   * went away: force-pushed with a lease (never the default branch), its "Builds on" line
   * updated. `hooks.beforePush` runs before each push (the runtime moves the merge record
   * there). A task whose worktree a run or another rebuild uses now is `busy`: its own run
   * rebuilds it, or the caller tries again.
   */
  async rebuildDependents(
    projectId: string,
    changedDependencyTaskId: string,
    hooks: RebuildHooks = {},
  ): Promise<DependentOutcome[]> {
    const out: DependentOutcome[] = [];
    const done = await this.deps.store.task.list(
      { project_id: projectId, status: "done" } as never,
      {
        limit: 2000,
      },
    );
    // A task before the tasks that build on it: in a chain, each one follows the one before it
    // once that one was rebuilt.
    const todo: { task: TaskRow; depth: number }[] = [];
    for (const t of done) {
      if (t.id === changedDependencyTaskId || !t.branch || !buildsOn(t).length) continue;
      const deps = await this.dependencyTasks(t);
      if (!deps.some((d) => d.id === changedDependencyTaskId)) continue;
      todo.push({ task: t, depth: deps.length });
    }
    todo.sort((a, b) => a.depth - b.depth);
    // R-chain: a task rebuilt here is a change for the tasks after it too (they hold its old
    // head), so a later one is looked at when it holds any of them.
    const changed = [changedDependencyTaskId];
    // W15-03: a task whose own rebuild could not run cleanly in this pass (busy, held, failed,
    // conflicted) still holds the work that went away; a task after it is not rebuilt onto that
    // old head (live check 2: with the middle of a chain busy, the third was rebuilt onto the
    // middle's old head merged into main, which conflicted with the squash of the first, and
    // got a card for a conflict that was not there). It waits as owed (`waits`) until the one
    // before it was rebuilt.
    const stuck = new Set<string>();
    for (const { task } of todo) {
      const before = (await this.dependencyTasks(task)).find((d) => stuck.has(d.id));
      if (before) {
        stuck.add(task.id);
        out.push({ taskId: task.id, prNumber: null, prUrl: null, result: "waits" });
        continue;
      }
      const o = await this.rebuildTask(task, hooks, changed);
      if (o.result === "rebuilt") changed.push(task.id);
      if (STUCK_REBUILDS.has(o.result)) stuck.add(task.id);
      out.push(o);
    }
    return out;
  }

  /**
   * One done task's branch against what it builds on (`rebuildDependents`; the runtime also
   * asks it right before an accepted task's merge). `onlyIfHolding`: skip the task (no host
   * call) when its worktree holds none of those dependencies.
   */
  async rebuildTask(
    task: TaskRow,
    hooks: RebuildHooks = {},
    onlyIfHolding?: string | readonly string[],
  ): Promise<DependentOutcome> {
    const none: DependentOutcome = {
      taskId: task.id,
      prNumber: null,
      prUrl: null,
      result: "unchanged",
    };
    const dir = join(this.deps.worktreeRoot, safeSegment(task.id));
    if (!task.branch || !existsSync(join(dir, ".git"))) return none;
    try {
      const r = await tryWorktree(dir, () => this.rebuildIn(task, dir, hooks, onlyIfHolding));
      return r ?? { ...none, result: "busy" };
    } catch (e) {
      this.logger.warn("dependent branch not rebuilt", { taskId: task.id, error: errorMessage(e) });
      return { ...none, result: "failed", error: errorMessage(e) };
    }
  }

  /**
   * W15-02: a rebuild this folder made whose push never went through (the app stopped between
   * the two) is put back: the branch as GitHub has it, the marker and the held refs as they were.
   * Only while the branch is still exactly that rebuild and nothing is left uncommitted: a commit
   * the person made on top of it stays, and `folderHold` holds the rebuild for it.
   */
  private async undoUnpushedRebuild(git: GitOps, branch: string): Promise<void> {
    const pending = await git.resolveRef(REBUILD_PENDING_REF);
    if (!pending) return;
    if ((await git.resolveRef(`refs/heads/${branch}`)) !== pending) return;
    if (!(await git.hasRef(`origin/${branch}`)) || (await git.status()).dirty) return;
    // W15B-01 (review of fix/w15-tail): a HEAD on no branch past the rebuild holds a commit of
    // its own, which `checkout -B` would leave behind: the rebuild stays, and the caller's hold
    // reads that commit (fails closed).
    if (
      (await git.currentBranch().catch(() => null)) === "HEAD" &&
      (await git.resolveRef("HEAD")) !== pending
    )
      return;
    await git.createBranch(branch, `origin/${branch}`);
    const before = await git.refsUnder(REBUILD_BEFORE_PREFIX);
    const marker = before.find((r) => r.ref === `${REBUILD_BEFORE_PREFIX}deps-base`)?.sha ?? null;
    await git.setRef(DEPS_BASE_REF, marker);
    for (const h of await git.refsUnder(DEPS_HELD_PREFIX)) await git.setRef(h.ref, null);
    for (const r of before)
      if (r.ref !== `${REBUILD_BEFORE_PREFIX}deps-base`)
        await git.setRef(`refs/forerunner/${r.ref.slice(REBUILD_BEFORE_PREFIX.length)}`, r.sha);
    await clearUnpushedRebuild(git);
    this.logger.info("an unpushed rebuild was put back", { branch });
  }

  private async rebuildIn(
    task: TaskRow,
    dir: string,
    hooks: RebuildHooks,
    onlyIfHolding?: string | readonly string[],
  ): Promise<DependentOutcome> {
    const none: DependentOutcome = {
      taskId: task.id,
      prNumber: null,
      prUrl: null,
      result: "unchanged",
    };
    const target = await this.deps.repoFor(task);
    const branch = task.branch;
    if (!target || !branch) return none;
    const git = await this.gitFor(target, dir);
    // W15-02: a rebuild of this folder that never reached GitHub (the app stopped between the
    // rebuild and its push) is put back first, markers included, so it is made again below.
    await this.undoUnpushedRebuild(git, branch);
    // Cheap first: a worktree without the marker, or one whose held refs name none of the
    // dependencies that changed, has nothing to rebuild (a marker made before the held refs is
    // read in full).
    if (!(await git.hasRef(DEPS_BASE_REF))) return none;
    if (onlyIfHolding) {
      const ids = typeof onlyIfHolding === "string" ? [onlyIfHolding] : onlyIfHolding;
      const held = await git.refsUnder(DEPS_HELD_PREFIX);
      const holds = held.some((h) => ids.some((id) => h.ref === depsHeldRef(id)));
      if (held.length && !holds) return none;
    }
    const pr = (
      await this.deps.host.listPullRequests(target.repo, { state: "open", head: branch })
    )[0];
    if (!pr) return none;
    const found = { ...none, prNumber: pr.number, prUrl: pr.htmlUrl };
    await git.fetch();
    const hostHead = await git.resolveRef(`origin/${branch}`);
    if (!hostHead) return found;
    // Read first, without touching the worktree: nothing it holds went away is the usual case
    // (only the "Builds on" line may need to follow a dependency merged with a merge commit).
    const held0 = await git.resolveRef(DEPS_BASE_REF);
    if (held0 && (await git.isAncestor(held0, hostHead))) {
      const held = await this.heldDependencies(git, task, target, held0);
      if (held.some((h) => h.state === "redoing")) return { ...found, result: "waits" };
      if (!held.some((h) => (h.state !== "open" && h.state !== "in_main") || h.rebuilt)) {
        await this.syncBuildsOn(
          target,
          pr.number,
          held.filter((h) => h.state === "open"),
        );
        return found;
      }
    }
    // Work nobody committed (a person's change after the run) is never swept into a rebuild,
    // and a commit of the person's that GitHub does not have is never reset away (W15-02: the
    // rebuild starts from GitHub's branch, so before it ended on no branch, without a word).
    // TM-4: said once while the folder stays so (before, a WARN at every poll); the rows say it
    // (`held`, persisted on the record by the runtime at this poll, W15-05).
    const held = await folderHold(git, branch, target.base);
    if (held) {
      const key = `${task.id}:${held}`;
      if (!this.heldByChanges.has(key)) {
        this.heldByChanges.add(key);
        this.logger.warn(
          held === "changes"
            ? "dependent branch not rebuilt: its worktree has uncommitted changes"
            : "dependent branch not rebuilt: its worktree has a commit GitHub does not have",
          { taskId: task.id },
        );
      }
      return { ...found, result: "busy", held };
    }
    this.heldByChanges.delete(`${task.id}:changes`);
    this.heldByChanges.delete(`${task.id}:commits`);
    // The branch as the host has it (a person may have pushed to it).
    await git.createBranch(branch, `origin/${branch}`);
    await this.dropStaleMarker(git);
    const marker = await git.resolveRef(DEPS_BASE_REF);
    const heldRefs = await git.refsUnder(DEPS_HELD_PREFIX);
    const r = await this.rebuildBranch(git, task, target);
    if (!r) return found;
    if (r.waits) return { ...found, result: "waits", rebuild: r };
    if (!r.rebuilt) {
      // Nothing went away; a dependency merged with a merge commit leaves the line naming the
      // ones still open.
      await this.syncBuildsOn(target, pr.number, r.kept);
      return { ...found, rebuild: r };
    }
    /** The branch and its markers back to what the host has: the next try rebuilds again. */
    const putBack = async () => {
      await git.createBranch(branch, `origin/${branch}`);
      await git.setRef(DEPS_BASE_REF, marker);
      for (const h of await git.refsUnder(DEPS_HELD_PREFIX)) await git.setRef(h.ref, null);
      for (const h of heldRefs) await git.setRef(h.ref, h.sha);
      await clearUnpushedRebuild(git);
    };
    // W15-02: until its push went through, the rebuild is Forerunner's own unpushed state, with
    // what to put back (a stop of the app between the two is undone at the next try).
    if (r.after) await markUnpushedRebuild(git, r.after, marker, heldRefs);
    try {
      const push = (await hooks.beforePush?.(r, { number: pr.number, url: pr.htmlUrl })) ?? true;
      if (!r.after) return { ...found, result: "conflict", rebuild: r };
      if (!push) {
        // Held: the branch and its marker go back to what the host has; the next try rebuilds.
        await putBack();
        return { ...found, result: "held", rebuild: r };
      }
      await git.push(branch, { force: true, defaultBranch: target.base });
    } catch (e) {
      // A push refused or cut short (or the record's step before it): nothing of the rebuild
      // stays in the folder, so the next try rebuilds from GitHub's branch with its markers.
      if (r.after) await putBack().catch(() => undefined);
      throw e;
    }
    await clearUnpushedRebuild(git);
    await this.syncBuildsOn(target, pr.number, r.kept);
    this.logger.info("dependent pull request rebuilt", {
      taskId: task.id,
      pr: pr.number,
      dropped: r.dropped.map((d) => d.number),
    });
    return { ...found, result: "rebuilt", rebuild: r };
  }

  /**
   * R-conflict (leftovers7-merge2): the files the task's branch, as the host has it, conflicts
   * in with the base branch now, read in its worktree (fetched first). Null when the folder is
   * gone or busy, or git could not tell: the caller says it without the files.
   */
  async conflictsWithBase(task: TaskRow): Promise<string[] | null> {
    const dir = join(this.deps.worktreeRoot, safeSegment(task.id));
    const branch = task.branch;
    if (!branch || !existsSync(join(dir, ".git"))) return null;
    try {
      return await tryWorktree(dir, async () => {
        const target = await this.deps.repoFor(task);
        if (!target) return null;
        const git = await this.gitFor(target, dir);
        await git.fetch();
        return git.conflictFiles(`origin/${branch}`, `origin/${target.base}`);
      });
    } catch (e) {
      this.logger.warn("conflicting files not read", { taskId: task.id, error: errorMessage(e) });
      return null;
    }
  }

  /**
   * How a task's pull request was merged on the host, read from git in its worktree (ADR 0111):
   * a merge commit with two parents is "merge"; one parent is "rebase" when the pull request
   * had several commits and the merge commit repeats its last one, else "squash". Null when it
   * cannot be told (no worktree, the commit not fetched).
   */
  async mergeMethodOf(
    task: TaskRow,
    mergeSha: string | null,
    headSha?: string | null,
  ): Promise<MergeMethod | null> {
    if (!mergeSha) return null;
    const dir = join(this.deps.worktreeRoot, safeSegment(task.id));
    const target = existsSync(join(dir, ".git")) ? await this.deps.repoFor(task) : null;
    if (!target) return null;
    try {
      const git = await this.gitFor(target, dir);
      await git.fetch();
      if (!(await git.hasRef(mergeSha))) return null;
      const parents = await git.parentsOf(mergeSha);
      if (parents.length >= 2) return "merge";
      const head =
        (headSha && (await git.hasRef(headSha)) ? headSha : null) ??
        (task.branch ? await git.resolveRef(`origin/${task.branch}`) : null);
      const parent = parents[0];
      if (!head || !parent) return "squash";
      const forked = await git.mergeBase(head, parent);
      const own = forked ? await git.commitCount(forked, head) : 0;
      if (own <= 1) return "squash";
      const last = (await git.parentsOf(head))[0];
      const same =
        last && (await git.patchId(last, head)) === (await git.patchId(parent, mergeSha));
      return same ? "rebase" : "squash";
    } catch (e) {
      this.logger.warn("merge method not read", { taskId: task.id, error: errorMessage(e) });
      return null;
    }
  }

  /**
   * L4-github-112: whether commit `sha` of the task's branch is on the default branch as the
   * host has it now (fetched in the task's worktree, under its lock): a pull request closed
   * without merging whose reviewed change reached main through another's merge. Null when it
   * cannot be told now (no worktree, the folder busy, git failed): the caller reads it again.
   */
  async reachedBase(task: TaskRow, sha: string): Promise<boolean | null> {
    const dir = join(this.deps.worktreeRoot, safeSegment(task.id));
    if (!sha || !existsSync(join(dir, ".git"))) return null;
    try {
      return await tryWorktree(dir, async () => {
        const target = await this.deps.repoFor(task);
        if (!target) return null;
        const git = await this.gitFor(target, dir);
        await git.fetch();
        if (!(await git.hasRef(sha))) return false;
        return git.isAncestor(sha, `origin/${target.base}`);
      });
    } catch (e) {
      this.logger.warn("whether a commit reached main not read", {
        taskId: task.id,
        error: errorMessage(e),
      });
      return null;
    }
  }

  /**
   * "Take this work out" (merged-actions, the owner's decision of 2026-11-02): a branch from the
   * default branch as the host has it, with commits that take the task's merged pull request back
   * by the way it was merged (`takeOutPlan`), pushed under `branch` (forced with a lease, so an
   * earlier take-out branch of the same task is replaced; never the default branch, and through
   * the `neverPush` guard). Works in a clone of its own (`<worktreeRoot>/<task>-take-out`), never
   * the task's worktree, so a Redo is not disturbed. Nothing is pushed when the revert conflicts
   * with later work (the files are named) or when the merge's shape cannot be undone safely.
   */
  async takeOut(req: {
    task: TaskRow;
    number: number;
    /**
     * The merge commit to take back. Null only with `through`: then it is read from the default
     * branch's history (`GitOps.mergeThatBrought`, L4e-left-3), and the pushed result says which.
     */
    mergeSha: string | null;
    headSha: string | null;
    branch: string;
    /**
     * L4-github-112: the task's pull request was closed and its change reached main through
     * another's merge (`mergeSha`, that pull request's merge commit): only the task's own commits
     * that this merge brought in (up to `headSha`, its reviewed head) are taken out.
     */
    through?: boolean;
    /** A redone task: its merges before this one, newest first; their work goes too. */
    earlier?: readonly OwnMerge[];
    /** Only look: whether it comes out by itself, with nothing pushed. */
    dry?: boolean;
  }): Promise<TakeOutGitResult> {
    const target = await this.deps.repoFor(req.task);
    if (!target) return { kind: "no_repository" };
    const dir = join(this.deps.worktreeRoot, `${safeSegment(req.task.id)}-take-out`);
    return inWorktree(dir, () =>
      this.takeOutIn(dir, target, req).finally(() => {
        // The clone is not kept once the branch is pushed or the conflict named (review of
        // merged-actions: a full clone per taken-out task stayed on disk). A failure to remove
        // it is logged; the next take-out of the task fetches into what is left.
        try {
          rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
        } catch (e) {
          this.logger.warn("take-out clone not removed", { dir, error: errorMessage(e) });
        }
      }),
    );
  }

  /** `takeOut`'s git, in its clone `dir` (under `inWorktree`). */
  private async takeOutIn(
    dir: string,
    target: Target,
    req: OwnMerge & {
      task: TaskRow;
      branch: string;
      earlier?: readonly OwnMerge[];
      dry?: boolean;
    },
  ): Promise<TakeOutGitResult> {
    const git = await this.gitFor(target, dir);
    if (existsSync(join(dir, ".git"))) await git.fetch();
    else {
      mkdirSync(this.deps.worktreeRoot, { recursive: true });
      await git.clone(target.clone);
    }
    const base = `origin/${target.base}`;
    const plans: { mergeSha: string; plan: TakeOutPlan }[] = [];
    for (const merge of [req, ...(req.earlier ?? [])]) {
      const found = await this.takeOutPlanOf(git, base, req.task, merge);
      if ("kind" in found)
        return found.kind === "unknown_shape" ? { ...found, number: merge.number } : found;
      plans.push(found);
    }
    const [newest] = plans as [(typeof plans)[number]];
    // ADR 0130 item 6 (F111): what changed the same files after it, so the answer can name it.
    const touched = new Set<string>();
    for (const { plan } of plans)
      for (const c of plan.commits)
        for (const f of await git.filesBetween(`${c}^1`, c)) touched.add(f);
    const own = new Set(plans.map((p) => p.mergeSha));
    const later = (
      await git.commitsChanging(plans.at(-1)?.mergeSha as string, base, [...touched])
    ).filter((c) => !own.has(c));
    await git.createBranch(req.branch, base);
    for (const { mergeSha, plan } of plans) {
      const reverted = await git.revert(plan.commits, plan.mainline ? { mainline: 1 } : {});
      if (reverted.ok) continue;
      await git.resetHard(base);
      // Of those, only what changed the same lines: a changelog every task writes to is no reason.
      const conflicts = reverted.conflicts;
      const inTheWay = await git
        .inTheWayOf(
          mergeSha,
          conflicts,
          (await git.commitsChanging(mergeSha, base, conflicts)).filter((c) => !own.has(c)),
        )
        .catch(() => []);
      return { kind: "conflict", files: conflicts, later: inTheWay };
    }
    if (req.dry) {
      await git.resetHard(base);
      return { kind: "fits", files: [...touched].sort(), later };
    }
    await git.push(req.branch, { force: true, defaultBranch: target.base });
    const commits = plans.flatMap((p) => p.plan.commits);
    this.logger.info("work taken out", {
      taskId: req.task.id,
      how: newest.plan.how,
      commits: commits.length,
    });
    return {
      kind: "pushed",
      branch: req.branch,
      base: target.base,
      repo: target.repo,
      how: newest.plan.how,
      sure: newest.plan.sure,
      commits,
      mergeSha: newest.mergeSha,
      later,
    };
  }

  /** How one merge of the task is taken back (`takeOutPlan`), or why it cannot be. */
  private async takeOutPlanOf(
    git: GitOps,
    base: string,
    task: TaskRow,
    merge: OwnMerge,
  ): Promise<
    | { mergeSha: string; plan: TakeOutPlan }
    | { kind: "unknown_shape" | "not_in_main" | "no_merge_commit" }
  > {
    let head = merge.headSha;
    if (head && !(await git.hasRef(head))) await git.fetchRef(`refs/pull/${merge.number}/head`);
    if (head && !(await git.hasRef(head))) head = null;
    // L4e-left-3: a merged-through record whose merge commit is not known (its change reached
    // main through no pull request Forerunner can name) gets it from main's history now: the
    // merge commit that brought the reviewed head in. None (a push or a fast-forward put it
    // there) is said in its own words; before, the press answered "still reading ... Try again
    // in a minute" for good.
    let mergeSha = merge.mergeSha;
    if (!mergeSha) {
      if (!merge.through) return { kind: "not_in_main" };
      if (!head) return { kind: "unknown_shape" };
      mergeSha = await git.mergeThatBrought(head, base);
      if (!mergeSha) return { kind: "no_merge_commit" };
    }
    if (!(await git.hasRef(mergeSha)) || !(await git.isAncestor(mergeSha, base)))
      return { kind: "not_in_main" };
    const plan = merge.through
      ? await throughPlan(git, mergeSha, head)
      : await takeOutPlan(git, mergeSha, head);
    if (!plan) return { kind: "unknown_shape" };
    // R-takeoutdep (leftovers7-merge): a merge commit whose merged side carries work of a task
    // this one built on (a dependency merged by GitHub through it, out of dependency order) is
    // not reverted whole with -m 1, which took the dependency's work out of main too.
    if (!merge.through && plan.mainline && (await this.carriesDependencyWork(git, task, mergeSha)))
      return { kind: "unknown_shape" };
    return { mergeSha, plan };
  }

  /**
   * Whether the merge commit `mergeSha` brought in, on its merged side, a commit of a task
   * `task` waits for (directly or through others) that main did not have before it: the
   * dependency's branch on the host, or the commit its merge record reviewed.
   */
  private async carriesDependencyWork(
    git: GitOps,
    task: TaskRow,
    mergeSha: string,
  ): Promise<boolean> {
    const [before, merged] = await git.parentsOf(mergeSha);
    if (!before || !merged) return false;
    const seen = new Set<string>([task.id]);
    const queue = await this.buildsOnNow(task);
    while (queue.length) {
      const id = queue.shift() as string;
      if (seen.has(id)) continue;
      seen.add(id);
      const dep = await this.deps.store.task.get(id);
      if (!dep) continue;
      queue.push(...buildsOn(dep));
      const heads = new Set<string>();
      const record = await this.deps.store.mergeRecord.forTask(dep.id).catch(() => undefined);
      if (record?.reviewed_head_sha) heads.add(record.reviewed_head_sha);
      if (dep.branch) {
        const onHost = await git.resolveRef(`origin/${dep.branch}`);
        if (onHost) heads.add(onHost);
      }
      for (const sha of heads) {
        if (!(await git.hasRef(sha))) continue;
        if ((await git.isAncestor(sha, merged)) && !(await git.isAncestor(sha, before)))
          return true;
      }
    }
    return false;
  }

  /** The pull request's "Builds on" line as it is now (`withBuildsOn`); a failure is logged. */
  private async syncBuildsOn(
    target: Target,
    number: number,
    deps: readonly { number: number | null }[],
  ): Promise<void> {
    try {
      const pr = await this.deps.host.getPullRequest(target.repo, number);
      const line = buildsOnText(deps.flatMap((d) => (d.number ? [{ number: d.number }] : [])));
      const body = withBuildsOn(pr.body, line);
      if (body !== pr.body) await this.deps.host.updatePullRequest(target.repo, number, { body });
    } catch (e) {
      this.logger.warn("pull request words not updated", { pr: number, error: errorMessage(e) });
    }
  }

  /**
   * After the run, on a branch that builds on unmerged work: what moved on the host meanwhile
   * (the default branch, a dependency's branch) is merged in, and `DEPS_BASE_REF` moves with
   * it, so the task's changes stay its own. Nothing moved: nothing to do.
   */
  private async mergeMoved(
    git: GitOps,
    target: Target,
    unmerged: readonly UnmergedDependency[],
  ): Promise<{ ok: boolean; conflicts: string[] }> {
    const refs = [`origin/${target.base}`, ...unmerged.map((d) => `origin/${d.branch}`)];
    let moved = false;
    for (const ref of refs)
      if ((await git.hasRef(ref)) && !(await git.isAncestor(ref))) moved = true;
    if (!moved) return { ok: true, conflicts: [] };
    const branch = await git.currentBranch();
    const built = await this.dependencyBase(git, target, unmerged);
    await git.checkout(branch);
    if (!built.ok) return { ok: false, conflicts: built.conflicts };
    const r = await git.mergeFrom(built.sha, mergeMessage(unmerged, target.base));
    if (!r.ok) return r;
    await this.setDepsBase(git, built.sha, built.held);
    return { ok: true, conflicts: [] };
  }

  /**
   * The specialist the next attempt runs with (U-044): the inner executor decides it (the
   * retry ladder's stand-in), so the runner's log names who runs before the run begins.
   */
  async chooseSpecialist(
    ctx: Parameters<NonNullable<TaskExecutor["chooseSpecialist"]>>[0],
  ): Promise<string | null> {
    return (await this.deps.inner.chooseSpecialist?.(ctx)) ?? null;
  }

  /**
   * A task cancelled while it ran or was reviewed (phase C, live walk 2 C1): what its run
   * changed since its baseline ("Workspace before …", or the branch's last commit) is taken out
   * of the folder and kept under `setAsideRef(task)`, so the next task never builds on it and
   * Undo of the cancel brings it back (`bringBack`).
   *
   * budget-resume: a cancelled task's work set aside, Undo bringing it back (`bringBack`). In its
   * own worktree of a repository: its work in progress (`wipRef`) and what a run the cancel
   * stopped changed since; the branch goes back to where its work started, and a branch pushed
   * with "Push unfinished work to GitHub" leaves the host (no pull request is open on it). In a
   * project's folder: `setAsideInFolder`.
   */
  async setAsideWork(task: TaskRow): Promise<SetAsideResult> {
    const workspace = (await this.deps.workspaceFor?.(task)) ?? null;
    if (workspace) return this.setAsideInFolder(task, workspace);
    const dir = join(this.deps.worktreeRoot, safeSegment(task.id));
    if (!existsSync(join(dir, ".git"))) return { files: [], kept: null };
    return inWorktree(dir, () => this.setAsideInWorktree(task, dir));
  }

  private async noteWorkOf(work: FolderWork, taskId: string): Promise<void> {
    await this.noteFolderWork(taskId, await work.workState(taskId), await work.stillIn(taskId));
  }

  /** Never fails what it follows: the row then offers what it did before. */
  private async noteFolderWork(
    taskId: string,
    state: FolderWorkState | null,
    left: readonly string[] = [],
  ): Promise<void> {
    await this.deps.folderWorkIs?.(taskId, state, left).catch((e: unknown) =>
      this.logger.warn("whether the task's work is in the folder was not stored", {
        taskId,
        error: errorMessage(e),
      }),
    );
  }

  /**
   * W1 (ADR 0127): `fn` with the project's folder held and what a killed process left there ended
   * first (`FolderWork.settle`); null when the folder is not there or has no history yet.
   */
  private async inFolder<T>(
    dir: string | null,
    fn: (work: FolderWork) => Promise<T>,
  ): Promise<T | null> {
    if (!dir || !existsSync(dir) || !hasGitFolder(dir)) return null;
    return inWorktree(dir, async () => {
      refuseForeignGit(dir);
      const work = new FolderWork({ cwd: dir, identity: this.deps.identity ?? WORKSPACE_IDENTITY });
      for (const cut of await work.settle(this.deps.folderSteps)) {
        this.cutShortInFolder.set(cut.taskId, cut.files);
        await this.noteFolderWork(cut.taskId, "in");
      }
      return (await work.hasCommits()) ? fn(work) : null;
    });
  }

  /** W1: at the app's start, the folder of a project: see `inFolder`. */
  async settleFolder(dir: string): Promise<void> {
    await this.inFolder(dir, async () => undefined);
    await this.settleCopiesOf(dir);
  }

  /**
   * ADR 0135: `fn` with the project's folder held and ready, for a round that keeps it in step with
   * the repository at `clone`; null when a task works in the folder (asked with it held).
   */
  async withFolderInStep<T>(
    dir: string,
    clone: string,
    busy: () => Promise<boolean>,
    fn: (work: FolderInStep) => Promise<T>,
  ): Promise<T | null> {
    const auth = gitAuthFor(await resolveGitToken(this.deps.token), clone);
    return inWorktree(dir, async () => {
      if (await busy()) return null;
      const work = new FolderInStep({
        cwd: dir,
        identity: this.deps.identity ?? WORKSPACE_IDENTITY,
        ...(auth ? { auth } : {}),
        untranslated: true,
      });
      await this.prepareWorkspace(work, dir);
      for (const cut of await work.settle(this.deps.folderSteps))
        await this.noteFolderWork(cut.taskId, "in");
      return (this.deps.whilePushing ?? ((w) => w()))(() => fn(work));
    });
  }

  /** W1: the person redoes a done task: a cancel of the redo leaves what they had accepted. */
  async acceptWork(task: TaskRow): Promise<void> {
    await this.inFolder((await this.deps.workspaceFor?.(task)) ?? null, (work) =>
      work.acceptWork(task.id),
    );
  }

  /**
   * A cancel in a project's folder: what the task's runs changed and nobody accepted is taken out
   * file by file (`FolderWork.setWorkAside`); what the person did there meanwhile stays.
   */
  private async setAsideInFolder(task: TaskRow, dir: string): Promise<SetAsideResult> {
    const aside = await this.inFolder(dir, async (work) => {
      const r = await work.setWorkAside({ id: task.id, title: titleOf(task) });
      await this.noteWorkOf(work, task.id);
      return r;
    });
    if (!aside) return { files: [], kept: null };
    const other = aside.after ? await this.deps.store.task.get(aside.after) : null;
    const names = aside.kept.map((k) => k.file);
    const kept = aside.after
      ? `"${other ? titleOf(other) : "another task"}" built on it`
      : aside.stuck
        ? `${aside.stuck} may be open in another program`
        : names.length
          ? `${names.slice(0, 3).join(", ")}${names.length > 3 ? ` and ${names.length - 3} more` : ""} changed since`
          : null;
    return { files: aside.files, kept };
  }

  private async setAsideInWorktree(task: TaskRow, dir: string): Promise<SetAsideResult> {
    const target = await this.deps.repoFor(task);
    const git = target
      ? await this.gitFor(target, dir)
      : new GitOps({ cwd: dir, identity: this.deps.identity ?? WORKSPACE_IDENTITY });
    if (!(await git.hasCommits())) return { files: [], kept: null };
    const message = `Set aside: "${task.title}" was cancelled`;
    const files = new Set(await git.setAside(setAsideRef(task.id), message));
    const marker = await git.resolveRef(wipRef(task.id));
    if (marker && target) {
      const start = (await git.hasRef(DEPS_BASE_REF)) ? DEPS_BASE_REF : `origin/${target.base}`;
      for (const f of await this.ownFiles(git, target)) files.add(f);
      await git.setRef(setAsideWipRef(task.id), await git.headSha());
      await git.setRef(wipRef(task.id), null);
      await git.resetHard(start);
      const branch = task.branch;
      if (branch && branch !== target.base && (await git.hasRef(`origin/${branch}`))) {
        const open = await this.deps.host
          .listPullRequests(target.repo, { state: "open", head: branch })
          .catch(() => [{ number: 0 }]);
        if (!open.length) {
          const gone = await git
            .deleteRemoteBranch(branch, { defaultBranch: target.base })
            .catch(() => false);
          if (!gone)
            this.logger.warn("a cancelled task's pushed work stays on the host", {
              taskId: task.id,
              branch,
            });
        }
      }
    }
    return { files: [...files].sort(), kept: null };
  }

  /**
   * Undo of a cancel: what `setAsideWork` took out goes back. In a repository the branch is as it
   * was, and what a stopped run changed comes back uncommitted on top; its next run continues
   * from it. `conflict`: the folder changed since in the same places, and nothing is put back. In
   * a project's folder every file that still fits goes back, and `kept` names the others.
   */
  async bringBack(
    task: TaskRow,
  ): Promise<
    | { result: "restored"; files: string[]; kept?: StayedFile[] }
    | { result: "missing" | "conflict" | "stuck" }
  > {
    const workspace = (await this.deps.workspaceFor?.(task)) ?? null;
    if (workspace) {
      const back = await this.inFolder(workspace, async (work) => {
        const r = await work.bringWorkBack({ id: task.id, title: titleOf(task) });
        await this.noteWorkOf(work, task.id);
        return r;
      });
      if (back?.result === "stuck") return { result: "stuck" };
      if (back?.result !== "moved") return { result: "missing" };
      if (!back.files.length && back.kept.length) return { result: "conflict" };
      return {
        result: "restored",
        files: back.files,
        ...(back.kept.length ? { kept: back.kept } : {}),
      };
    }
    const dir = join(this.deps.worktreeRoot, safeSegment(task.id));
    if (!hasGitFolder(dir)) return { result: "missing" };
    return inWorktree(dir, () => this.bringBackInWorktree(task, dir));
  }

  private async bringBackInWorktree(
    task: TaskRow,
    dir: string,
  ): Promise<{ result: "restored"; files: string[] } | { result: "missing" | "conflict" }> {
    const target = await this.deps.repoFor(task);
    const git = target
      ? await this.gitFor(target, dir)
      : new GitOps({ cwd: dir, identity: this.deps.identity ?? WORKSPACE_IDENTITY });
    if (!(await git.hasCommits())) return { result: "missing" };
    const back = new Set<string>();
    const aside = await git.resolveRef(setAsideWipRef(task.id));
    if (aside) {
      if ((await git.status()).dirty) return { result: "conflict" };
      await git.resetHard(aside);
      for (const f of target ? await this.ownFiles(git, target) : []) back.add(f);
      if (target && task.branch && (await this.deps.pushUnfinishedFor?.(task)))
        await git
          .push(task.branch, { force: true, defaultBranch: target.base })
          .catch((e: unknown) =>
            this.logger.warn("brought-back work in progress not pushed", {
              taskId: task.id,
              error: errorMessage(e),
            }),
          );
      await git.setRef(wipRef(task.id), await git.headSha());
      await git.setRef(setAsideWipRef(task.id), null);
    }
    const loose = await git.bringBack(setAsideRef(task.id));
    if (loose.result === "conflict")
      return back.size ? { result: "restored", files: [...back] } : loose;
    if (loose.result === "restored") for (const f of loose.files) back.add(f);
    return back.size ? { result: "restored", files: [...back].sort() } : { result: "missing" };
  }

  /**
   * "Take this work out" in the project's folder (W1, ADR 0127): `FolderWork.takeOut`. `busy` is
   * asked with the folder held, so a task that starts meanwhile waits for this to end. `dry`: what
   * it would do, for the question before it.
   */
  async takeOutOfFolder(
    task: TaskRow,
    busy: () => Promise<boolean> = async () => false,
    o: { dry?: boolean } = {},
  ): Promise<FolderWorkMoved> {
    return this.moveFolderWork(task, busy, (work, t) => work.takeOut(t, o), o.dry);
  }

  /** "Put it back": the work `takeOutOfFolder` took out, with what was done since kept. */
  async putBackInFolder(
    task: TaskRow,
    busy: () => Promise<boolean> = async () => false,
  ): Promise<FolderWorkMoved> {
    return this.moveFolderWork(task, busy, (work, t) => work.putBack(t));
  }

  private async moveFolderWork(
    task: TaskRow,
    busy: () => Promise<boolean>,
    move: (work: FolderWork, t: { id: string; title: string }) => Promise<FolderWorkMoved>,
    dry = false,
  ): Promise<FolderWorkMoved> {
    const dir = (await this.deps.workspaceFor?.(task)) ?? null;
    const moved = await this.inFolder(dir, async (work): Promise<FolderWorkMoved> => {
      if (await busy()) return { result: "busy" };
      const r = await move(work, { id: task.id, title: titleOf(task) });
      if (r.result === "moved" && !dry) await this.noteWorkOf(work, task.id);
      return r;
    });
    return moved ?? { result: "nothing" };
  }

  /**
   * A task of a project without a repository (U-037): the specialist works in the project's
   * workspace folder, which the run's token allows to read and write. The folder is kept as a
   * local git repository so the critic can review the change set: what was there before the
   * run is committed as the baseline ("Workspace before ..."), and what the run changed is staged
   * afterwards, so the critic's diff (`git diff HEAD` in the worktree it is given) shows exactly
   * this run's change, new files included, and the result names the changed files. Before
   * U-037 such a run had no folder: every read and write was refused on the loop driver, and on
   * the Agent SDK driver it worked in an empty folder of its own that nothing read afterwards.
   */
  private async inWorkspace(ctx: ExecuteCtx, dir: string): Promise<TaskExecutionResult> {
    const { task } = ctx;
    const steps = this.deps.folderSteps;
    // What an earlier run did in a copy and could not bring in: this one goes on from it.
    await this.settleCopy(this.copyPlace(task.id), dir);
    // The workspace's own commits (a baseline per run) never depend on the person's git
    // setup: many machines have no user.name / user.email, and git refuses to commit without
    // them (found by Windows CI).
    const work = new FolderWork({ cwd: dir, identity: this.deps.identity ?? WORKSPACE_IDENTITY });
    // W1: a Take this work out (or Put it back) going on in the folder ends first; one pressed
    // from now on finds this task at work and is refused.
    const started = await inWorktree(dir, async () => {
      await this.prepareWorkspace(work, dir);
      for (const cut of await work.settle(steps)) await this.noteFolderWork(cut.taskId, "in");
      // What a cancel set aside and its Undo could not put back then (a file was open elsewhere).
      if (await work.hasRef(setAsideRef(task.id)))
        await work.bringWorkBack({ id: task.id, title: titleOf(task) });
      return work.startRun({ id: task.id, title: titleOf(task) }, steps);
    });
    const inner = this.deps.inner.withWorktree
      ? this.deps.inner.withWorktree(dir)
      : this.deps.inner;
    let changes: RunChanges = { files: [], others: [], shared: [], uncovered: [], made: [] };
    let nested: string[] = [];
    // W1 (ADR 0127): the run's change as a commit of its own, however the run ended, so a review
    // reads it (not the folder, which the person works in too) and it can be taken out. What the
    // person changed in the folder while the run worked is no work of the task.
    const readChanges = async (reviewed: boolean, message?: string): Promise<void> => {
      try {
        changes = await inWorktree(dir, () =>
          work.endRun(started, steps, { reviewed, ...(message ? { message } : {}) }),
        );
        await this.noteWorkOf(work, task.id);
        nested = await work.nestedRepositories();
      } catch (e) {
        // The change set is evidence for the critic; a git failure here never fails the work.
        this.logger.warn("workspace change set not read", {
          taskId: task.id,
          error: errorMessage(e),
        });
      }
    };
    let result: TaskExecutionResult;
    try {
      result = await inner.execute(ctx);
    } catch (e) {
      await readChanges(false, `Stopped: "${titleOf(task)}"`);
      throw e;
    }
    const reviewed = result.outcome === "done" || result.outcome === "in_review";
    await readChanges(reviewed, reviewed ? undefined : workInProgressMessage(task, result));
    return {
      ...result,
      summary: withUncovered(
        withNestedRepositories(
          withOthersFiles(result.summary, changes.others, changes.shared),
          nested,
        ),
        changes.uncovered,
      ),
      worktree: dir,
      ...(changes.files.length ? { changedFiles: changes.files } : {}),
    };
  }

  // --- side by side (ADR 0136) --------------------------------------------------------------

  /** Where the copies of project folders are: `<beside>/<task>/<the folder's name>`. */
  private get copiesRoot(): string {
    return join(this.deps.worktreeRoot, COPIES_DIR);
  }
  private readonly liveCopies = new Set<string>();

  /**
   * Whether this task may work beside another one now: in a repository each has its own copy
   * anyway; in a folder, when the folder is small enough to copy and no earlier run of the task
   * worked there, or left a copy that is still to come in (its next one goes on from those).
   */
  async canWorkBeside(task: TaskRow): Promise<boolean> {
    const dir = (await this.deps.workspaceFor?.(task)) ?? null;
    if (!dir) return (await this.targetOf(task).catch(() => null)) !== null;
    if (!existsSync(dir) || existsSync(this.copyPlace(task.id))) return false;
    const ran = await this.inFolder(dir, (work) => work.workedHere(task.id));
    return !ran && (await copyFits(dir));
  }

  private copyPlace(taskId: string): string {
    return join(this.copiesRoot, safeSegment(taskId));
  }

  /**
   * A run in a copy of the project's folder. Its work goes into the folder in one step when it is
   * done; `clash`: somebody changed the same lines there meanwhile, so none of it did.
   */
  private async inCopy(ctx: ExecuteCtx, dir: string): Promise<TaskExecutionResult> {
    const { task } = ctx;
    const place = this.copyPlace(task.id);
    if (existsSync(place)) return this.inWorkspace(ctx, dir);
    const copyDir = join(place, basename(dir) || "folder");
    this.liveCopies.add(place);
    // Work that could not be brought in for a fault of the disk or git stays for the next run of
    // the task or the next start (`settleCopy`).
    let keep = false;
    try {
      const copy = this.copyAt(copyDir, place);
      const steps = stepsInCopy(this.deps.folderSteps);
      const started = await inWorktree(dir, async () => {
        const work = this.folderAt(dir);
        await this.prepareWorkspace(work, dir);
        for (const cut of await work.settle(this.deps.folderSteps))
          await this.noteFolderWork(cut.taskId, "in");
        mkdirSync(place, { recursive: true });
        writeFileSync(join(place, COPY_OF), dir, "utf8");
        const marks = await copyFolder(dir, copyDir);
        // The folder grew meanwhile: this one works in it, as a task alone does.
        if (!marks) return null;
        writeFileSync(join(place, COPY_MARKS), JSON.stringify(marks), "utf8");
        await copy.startCopyOf(work);
        return copy.startRun({ id: task.id, title: titleOf(task) }, steps);
      });
      if (!started) {
        rmSync(place, { recursive: true, force: true });
        return await this.inWorkspace(ctx, dir);
      }
      const inner = this.deps.inner.withWorktree?.(copyDir) ?? this.deps.inner;
      let result: TaskExecutionResult | null = null;
      let failed: unknown;
      try {
        result = await inner.execute(ctx);
      } catch (e) {
        failed = e;
      }
      const reviewed = result?.outcome === "done" || result?.outcome === "in_review";
      keep = true;
      const changes = await copy.endRun(started, steps, {
        reviewed,
        ...(reviewed
          ? {}
          : {
              message: result ? workInProgressMessage(task, result) : `Stopped: "${titleOf(task)}"`,
            }),
      });
      const joined = await this.joinCopy(task, dir, place, reviewed);
      keep = false;
      if (!result) throw failed;
      if (joined.result === "clash")
        return {
          outcome: result.outcome,
          summary: result.summary,
          costUsdMicro: result.costUsdMicro,
          ...(result.runId ? { runId: result.runId } : {}),
          ...(result.specialist ? { specialist: result.specialist } : {}),
          clash: joined.files,
        };
      const nested = await this.folderAt(dir)
        .nestedRepositories()
        .catch(() => []);
      const uncovered = changes.uncovered.filter((f) => !joined.notIn.includes(f));
      return {
        ...result,
        summary: withNotBrought(
          withUncovered(
            withNestedRepositories(result.summary.replaceAll(copyDir, dir), nested),
            uncovered,
          ),
          joined,
        ),
        worktree: dir,
        ...(joined.files.length ? { changedFiles: joined.files } : {}),
      };
    } finally {
      this.liveCopies.delete(place);
      if (!keep) rmSync(place, { recursive: true, force: true });
    }
  }

  /** ADR 0138: a project's folder as it is now, as the copy for the cloud is made of it. */
  async folderNow(dir: string): Promise<{ gitDir: string; rev: string }> {
    const work = this.folderAt(dir);
    return inWorktree(dir, async () => {
      await this.prepareWorkspace(work, dir);
      return { gitDir: gitFolderOf(dir), rev: await work.tree() };
    });
  }

  private folderAt(dir: string): FolderWork {
    return new FolderWork({ cwd: dir, identity: this.deps.identity ?? WORKSPACE_IDENTITY });
  }
  private copyAt(copyDir: string, place: string): FolderWork {
    keepHistoryOutside(copyDir, join(place, "history"));
    return this.folderAt(copyDir);
  }

  /**
   * The work in the copy, into the folder. What the history there holds goes in first, all of it
   * or nothing. Then the rest of what the task changed: what `.gitignore` names, files too big for
   * the history, repositories inside the folder. Where somebody changed one of those meanwhile it
   * stays as it is in the folder: a clash for a big file or one of a repository, a line in the
   * task's report for one that `.gitignore` names.
   */
  private async joinCopy(
    task: Pick<TaskRow, "id" | "title">,
    dir: string,
    place: string,
    reviewed: boolean,
  ): Promise<{ result: "in" | "clash"; files: string[] } & NotBrought> {
    const copyDir = join(place, basename(dir) || "folder");
    const copy = this.copyAt(copyDir, place);
    const cameIn = join(place, COPY_IN);
    for (let tries = 0; ; tries++) {
      const joined = await inWorktree(dir, async () => {
        const work = this.folderAt(dir);
        for (const cut of await work.settle(this.deps.folderSteps))
          await this.noteFolderWork(cut.taskId, "in");
        const marksAt = join(place, COPY_MARKS);
        const marks: CopyMarks = existsSync(marksAt)
          ? JSON.parse(readFileSync(marksAt, "utf8"))
          : {};
        const covered = await copy.held();
        for (const f of await copy.lastFiles(task.id)) covered.add(f);
        const big = new Set(await copy.tooBig());
        for (const f of big) covered.delete(f);
        const outside = await changedOutside(copyDir, marks, covered, [
          ".git",
          ...FORERUNNER_OWN_DIRS,
        ]);
        const nested = await copy.nestedRepositories();
        const both = [...outside.written, ...outside.gone];
        const theirs = await changedThere(copyDir, dir, marks, both);
        const clash = theirs.filter((f) => big.has(f) || nested.some((d) => f.startsWith(`${d}/`)));
        const none = { stays: [], notIn: [], leftOut: [] };
        if (clash.length && !existsSync(cameIn))
          return { result: "clash" as const, files: clash, ...none };
        const files: string[] = existsSync(cameIn) ? JSON.parse(readFileSync(cameIn, "utf8")) : [];
        if (!existsSync(cameIn)) {
          const r = await work.bringIn({ id: task.id, title: titleOf(task) }, copy, { reviewed });
          if (r.result === "stuck") return r;
          if (r.result === "clash") return { ...r, result: "clash" as const, ...none };
          files.push(...r.files);
          writeFileSync(cameIn, JSON.stringify(files), "utf8");
          await this.noteWorkOf(work, task.id);
        }
        const stay = new Set(theirs);
        const notIn = await bringOutside(copyDir, dir, {
          written: outside.written.filter((f) => !stay.has(f)),
          gone: outside.gone.filter((f) => !stay.has(f)),
        });
        return { result: "in" as const, files, stays: theirs, notIn, leftOut: outside.leftOut };
      });
      // A file open in another program, often for a moment only.
      const open = joined.result === "stuck" || joined.notIn.length > 0;
      if (open && tries < 4) await (this.deps.waitForFile ?? waitForFile)(tries);
      else if (joined.result !== "stuck") return joined;
      else
        throw new ForerunnerError(
          "unavailable",
          `"${joined.file}" in the project's folder could not be changed: it is open in another program. Close it there. The task's work is kept and goes in when the task runs again.`,
        );
    }
  }

  /** The work a run left in its copy because the app died or the folder could not be changed. */
  private async settleCopy(place: string, dir: string): Promise<void> {
    if (this.liveCopies.has(place)) return;
    const of = join(place, COPY_OF);
    if (!existsSync(of) || readFileSync(of, "utf8") !== dir) return;
    const copyDir = join(place, basename(dir) || "folder");
    const task = await this.deps.store.task.get(basename(place));
    if (task && task.status !== "cancelled" && existsSync(copyDir)) {
      const copy = this.copyAt(copyDir, place);
      if (hasGitFolder(copyDir)) {
        await copy.settle(stepsInCopy(this.deps.folderSteps));
        if (existsSync(join(place, COPY_MARKS))) {
          const joined = await this.joinCopy(task, dir, place, false);
          if (joined.result === "clash") this.clashedAtStart.set(task.id, joined.files);
          else if (joined.files.length) this.cutShortInFolder.set(task.id, joined.files);
        }
      }
    }
    rmSync(place, { recursive: true, force: true });
  }

  /** The copies a daemon that died left: what was done in them goes into the folder, as after a stop. */
  private async settleCopiesOf(dir: string): Promise<void> {
    // One that fails stays, and is tried again before its task's next run.
    for (const name of existsSync(this.copiesRoot) ? readdirSync(this.copiesRoot) : [])
      await this.settleCopy(join(this.copiesRoot, name), dir).catch((e: unknown) =>
        this.logger.warn("work done beside another task is not in the folder yet", {
          taskId: name,
          error: errorMessage(e),
        }),
      );
  }

  /** The files on which work of the task that a crash left no longer fitted: it was not added. */
  clashedWithTheFolder(taskId: string): string[] {
    const files = this.clashedAtStart.get(taskId) ?? [];
    this.clashedAtStart.delete(taskId);
    return files;
  }

  /** The folder a run works in, with its history ready. */
  private async prepareWorkspace(git: FolderWork, dir: string): Promise<void> {
    // W1 (ADR 0127): the person's own folder is never made, and gets no file of Forerunner's.
    const persons = historyOutside(dir) !== null;
    if (!persons) mkdirSync(dir, { recursive: true });
    // U-114: a `.git` that is not a folder of its own (a run's command can leave one) is refused
    // before git or Forerunner writes through it.
    refuseForeignGit(dir);
    if (!hasGitFolder(dir)) await git.init("main");
    git.dropLeftLock();
    if (persons) prepareOutsideHistory(dir);
    else ensureWorkspaceGitignore(dir);
    // W6-26: a review's try folder a daemon that died mid-review left is never committed, nor a
    // run's copied skills (skills-find, SK-8).
    excludeNeverPushed(dir, FORERUNNER_OWN_DIRS);
    // W8j-lce-pycache-repo: nor a command's caches, when the folder has its own .gitignore.
    excludeCommandCaches(dir);
    // R-copystuck: the person's own git in their project's folder (Git for Windows: CRLF) puts a
    // file back as ours reads it; `init` says so in a new folder, this in one made before.
    await git.pinLineEndings().catch((e: unknown) =>
      this.logger.warn("the folder's line endings were not set in its git config", {
        error: errorMessage(e),
      }),
    );
  }

  /**
   * "I resolved it": the branch the person pushed (else the worktree's) is checked against
   * the base and goes on to its pull request, without running the inner executor again. A
   * base that is not in the branch yet is rebased onto; a conflict that is still there files
   * a new request. A branch that is gone everywhere fails the task with what to do.
   */
  private async continueResolved(
    ctx: ExecuteCtx,
    s: { git: GitOps; dir: string; branch: string; target: Target; answered: ConflictAnswer },
  ): Promise<TaskExecutionResult> {
    const { git, dir, branch, target, answered } = s;
    // TM-2: a rebase or merge the person left under way in this folder (the card's steps, the
    // answer given before its last command) is their resolution: finished here, never aborted.
    // A file that still holds conflict markers asks again, with the step left under way.
    const finished = await git.finishUnfinished();
    if (!finished.ok)
      return this.conflict(ctx, {
        git,
        dir,
        branch,
        target,
        conflicts: finished.conflicts,
        costUsdMicro: 0,
        force: false,
        superseded: answered.row,
        again: true,
        merging: finished.step === "merge",
      });
    // Anything else a process left half done (a revert, a cherry-pick) is ended, and changes
    // nobody committed go out of the way, as after a run cut short.
    await this.cleanAfterCutShortRun(git, dir, ctx.task);
    const remote = await git.hasRef(`origin/${branch}`);
    const local = await git.hasRef(`refs/heads/${branch}`);
    // The person's branch: the host's, unless they resolved it here (a step just finished, or
    // the base is in the folder's branch and not in the host's: committed, not pushed). Before,
    // a resolution only in the folder was replaced by the host's branch and conflicted again.
    const here =
      local &&
      (finished.step !== null ||
        (remote &&
          (await git.isAncestor(`origin/${target.base}`, `refs/heads/${branch}`)) &&
          !(await git.isAncestor(`origin/${target.base}`, `origin/${branch}`))));
    if (here) await git.checkout(branch);
    else if (remote) await git.createBranch(branch, `origin/${branch}`);
    else if (local) await git.checkout(branch);
    else {
      await this.consume(answered.row);
      return {
        outcome: "failed",
        summary: `the branch ${branch} you resolved is neither on ${target.repo.owner}/${target.repo.name} nor in the task worktree; push it and set the task back to ready, or let the agent redo the task from ${target.base}`,
        costUsdMicro: 0,
        branch,
      };
    }
    let rebased = false;
    let brought = false;
    await this.dropStaleMarker(git);
    // A branch that builds on unmerged work (C-49), or holds merged-in work (the marker, a
    // merge commit since the base: `holdsMergedWork`), is brought up to date by merging, never
    // rebased (ADR 0111); any other by a rebase onto the base, as before.
    const unmerged = await this.unmergedDependencies(ctx.task, target);
    const merging =
      unmerged.length > 0 || (await holdsMergedWork(git, `origin/${target.base}`, branch));
    if (merging && !(await this.baseStillHolds(git, target, unmerged))) {
      const built = await this.dependencyBase(git, target, unmerged);
      await git.checkout(branch);
      brought = built.ok && !(await git.isAncestor(built.sha));
      const merged = !built.ok
        ? { ok: false, conflicts: built.conflicts }
        : brought
          ? await git.mergeFrom(built.sha, mergeMessage(unmerged, target.base))
          : { ok: true, conflicts: [] };
      if (!merged.ok || !built.ok)
        return this.conflict(ctx, {
          git,
          dir,
          branch,
          target,
          conflicts: merged.conflicts,
          costUsdMicro: 0,
          force: false,
          superseded: answered.row,
          again: true,
          merging: true,
        });
      await this.setDepsBase(git, built.sha, built.held);
    } else if (!merging && !(await git.isAncestor(`origin/${target.base}`))) {
      const rebase = await git.rebaseOnto(`origin/${target.base}`);
      if (!rebase.ok) {
        return this.conflict(ctx, {
          git,
          dir,
          branch,
          target,
          conflicts: rebase.conflicts,
          costUsdMicro: 0,
          force: false,
          superseded: answered.row,
          again: true,
        });
      }
      rebased = true;
    }
    // TM-1's sibling (leftovers7-tailmerge fix-up): a resolution that kept the base's side only
    // leaves the branch with no change of its own: it is not pushed and its pull request does
    // not go to review empty (before, the base's head was force-pushed to it and offered for
    // Merge once accepted). The answer is used.
    if (!(await this.holdsOwnChange(git, target, await this.excludedFolders(git, target), true))) {
      const open = (
        await this.deps.host.listPullRequests(target.repo, { state: "open", head: branch })
      )[0];
      await this.consume(answered.row);
      return this.endUpToDate(ctx.task, target, open, {
        outcome: "failed",
        summary: "",
        costUsdMicro: 0,
        branch,
      });
    }
    let changedFiles: string[] = [];
    try {
      changedFiles = (await git.hasRef(DEPS_BASE_REF))
        ? await git.filesBetween(DEPS_BASE_REF)
        : await git.changedFiles(`origin/${target.base}`);
    } catch {
      // informational, as above
    }
    // A branch resolved here by a rebase replaces the host's (with a lease); one resolved by a
    // merge, or taken from the host, is pushed as it is.
    const replaces = remote && !(await git.isAncestor(`origin/${branch}`));
    if (rebased || brought || !remote || replaces) {
      try {
        await git.push(branch, { force: replaces, defaultBranch: target.base });
      } catch (e) {
        return {
          outcome: "failed",
          // merged-copy: a branch that carries Local only files is refused in its own words.
          summary: isNeverPushed(e)
            ? errorMessage(e)
            : pushFailedWords(`${target.repo.owner}/${target.repo.name}`, branch, e),
          costUsdMicro: 0,
          branch,
        };
      }
    }
    const existingPr = (
      await this.deps.host.listPullRequests(target.repo, { state: "open", head: branch })
    )[0];
    const summary = `You resolved the conflict of ${branch}; the branch was checked against ${target.base}${rebased ? " (rebased onto it)" : brought ? ` (${target.base} brought into it)` : ""} and goes to review.`;
    const prUrl = await this.openOrUpdatePr(
      ctx,
      target,
      branch,
      existingPr,
      summary,
      unmerged,
      changedFiles,
    );
    await this.consume(answered.row);
    this.logger.info("pull request ready after the person resolved the conflict", {
      taskId: ctx.task.id,
      branch,
      prUrl,
    });
    return {
      outcome: "in_review",
      summary,
      costUsdMicro: 0,
      prUrl,
      branch,
      changedFiles,
      worktree: dir,
    };
  }

  /**
   * A conflict the agent cannot resolve: the branch is pushed as it is, so the person can
   * fetch and resolve it (the worktree is named when the push fails), and one blocking request
   * asks them. A request this run answered (an earlier conflict) is marked used.
   */
  private async conflict(
    ctx: ExecuteCtx,
    c: {
      git: GitOps;
      dir: string;
      branch: string;
      target: Target;
      conflicts: string[];
      costUsdMicro: number;
      force: boolean;
      superseded: HumanRequestRow | null;
      again?: boolean;
      /** The branch builds on unmerged work and is brought up to date by a merge (C-49). */
      merging?: boolean;
      /** A rebuild without a dependency that went away conflicted (ADR 0111). */
      rebuild?: DependentRebuild;
      /**
       * w8h-github-work-rest (W8g-ghw-push): commits pushed to the task's branch on GitHub
       * meanwhile conflict with its work (`bringInPushedMeanwhile`); never pushed with force.
       */
      pushedMeanwhile?: boolean;
    },
  ): Promise<TaskExecutionResult> {
    const { task } = ctx;
    const { branch, target, conflicts } = c;
    const repoName = `${target.repo.owner}/${target.repo.name}`;
    // W14-5 (polish-words): the card's first sentence (its title in the Inbox) names the task,
    // never its branch ("Rebase of fr/e34de89b-… onto main conflicts"); the steps below still
    // name the branch, where the person fetches it.
    const named = `"${task.title.replace(/\s+/g, " ").trim()}"`;
    const what = c.pushedMeanwhile
      ? `What was pushed to the branch of ${named} on GitHub conflicts with its work`
      : c.again
        ? `${named} still conflicts with ${target.base}`
        : c.rebuild
          ? `Rebuilding ${named} without ${andList(c.rebuild.dropped.map(droppedWords))} conflicts`
          : c.merging
            ? `Bringing ${target.base} and the work ${named} builds on into it conflicts`
            : `${named} conflicts with ${target.base}`;
    let pushed = true;
    // W15B-01: the branch as the run left it is Forerunner's own until it reaches GitHub.
    await this.markOwnUnpushed(c.git);
    try {
      await c.git.push(branch, { force: c.force, defaultBranch: target.base });
    } catch (e) {
      pushed = false;
      this.logger.warn("conflicting branch not pushed", {
        taskId: task.id,
        error: errorMessage(e),
      });
    }
    if (pushed) await c.git.setRef(RUN_UNPUSHED_REF, null);
    if (c.superseded) await this.consume(c.superseded);
    const files = conflicts.length ? conflicts.join(", ") : "the conflicting files";
    const theirs = `origin/${c.pushedMeanwhile ? branch : target.base}`;
    const lines = await c.git.linesThatDiffer(theirs, branch, conflicts).catch(() => []);
    // W15-06: with a pull request open on the branch, the last step updates it (before, it
    // promised to open one that already existed, live check 2 F6).
    const openPr = (
      await this.deps.host
        .listPullRequests(target.repo, { state: "open", head: branch })
        .catch(() => [] as PullRequestInfo[])
    )[0];
    const after = openPr
      ? `the agent checks the branch against ${target.base} and updates #${openPr.number}`
      : `the agent checks the branch against ${target.base} and opens the pull request`;
    await this.deps.store.humanRequest.insert({
      human_id: ctx.token.claims.ownerHumanId,
      project_id: task.project_id,
      task_id: task.id,
      session_id: ctx.session.id,
      kind: "decision",
      why: `${what} in ${files}; the agent could not resolve it. Let the agent do the task again on top of the newer work, put the two together yourself, or cancel the task.`,
      steps: conflictCardSteps({
        pushed,
        pushedMeanwhile: !!c.pushedMeanwhile,
        branch,
        repo: repoName,
        base: target.base,
        files,
        dir: c.dir,
        after,
      }),
      options: [...REBASE_CONFLICT_OPTIONS],
      blocking: true,
      risk: "medium",
      change_card: {
        key: REBASE_CONFLICT_KEY,
        task_id: task.id,
        branch,
        base: target.base,
        repo: repoName,
        conflicts,
        lines,
        pushed,
        ...(c.pushedMeanwhile ? { pushed_meanwhile: true } : {}),
        ...(c.rebuild ? { rebuild: true } : {}),
        ...(openPr ? { pr_number: openPr.number } : {}),
        task_title: task.title,
        again: !!c.again,
        applied_at: null,
      },
      author_agent: ctx.session.agent_id,
    });
    return {
      outcome: "needs_human",
      summary: `${c.merging ? "merge" : "rebase"} conflict in ${conflicts.join(", ")}`,
      costUsdMicro: c.costUsdMicro,
      branch,
    };
  }

  /**
   * The task's last rebase conflict request, when its answer was applied and no run used it; or
   * a later card answered with a redo from the base (`REDO_FROM_BASE_FIELD`), read as "dropped".
   */
  private async conflictAnswer(task: TaskRow): Promise<ConflictAnswer | null> {
    const rows = await this.deps.store.humanRequest.list({ task_id: task.id } as never, {
      orderBy: [
        { column: "created_at", direction: "desc" },
        { column: "id", direction: "desc" },
      ],
      limit: 50,
    });
    const redoFromBase = (r: HumanRequestRow) =>
      (r.change_card as JsonObject | null)?.[REDO_FROM_BASE_FIELD] === true;
    const last = rows.find((r) => isRebaseConflictRequest(r) || redoFromBase(r));
    const card = (last?.change_card ?? null) as JsonObject | null;
    if (!last || !card || card.consumed_at) return null;
    if (redoFromBase(last)) return { row: last, outcome: "dropped" };
    return card.outcome === "resolved" || card.outcome === "dropped"
      ? { row: last, outcome: card.outcome }
      : null;
  }

  /** Marks the answer used by a run, so the run after it starts normally. */
  private async consume(row: HumanRequestRow): Promise<void> {
    const fresh = (await this.deps.store.humanRequest.get(row.id)) ?? row;
    await this.deps.store.humanRequest.patch(fresh.id, {
      change_card: {
        ...((fresh.change_card ?? {}) as JsonObject),
        consumed_at: this.deps.clock.nowIso(),
      },
    });
  }

  private async openOrUpdatePr(
    ctx: ExecuteCtx,
    target: Target,
    branch: string,
    existingPr: { number: number; htmlUrl: string } | undefined,
    summary: string,
    unmerged: readonly UnmergedDependency[] = [],
    changedFiles: readonly string[] = [],
  ): Promise<string> {
    const { task } = ctx;
    // The report without the specialist's lesson lines (notes for Forerunner's memory), and the
    // pull requests whose unmerged work this one carries (C-49, L-19).
    const report = withoutLessons(summary);
    const buildsOn = buildsOnText(unmerged);
    if (existingPr) {
      await this.deps.host.commentOnPullRequest(
        target.repo,
        existingPr.number,
        // W15-08: the session by when it started, never its id (design §5 rule 3).
        [
          `Updated in ${sessionWords(ctx.session.started_at ?? ctx.session.created_at)}: ${report.slice(0, 500)}`,
          buildsOn,
        ]
          .filter(Boolean)
          .join("\n\n"),
      );
      // Its body says what it builds on now (a dependency merged or dropped since it opened).
      await this.syncBuildsOn(target, existingPr.number, unmerged);
      return existingPr.htmlUrl;
    }
    const criteria = task.acceptance_criteria.filter((c: string) => c.trim());
    const pr = await this.deps.host.createPullRequest(target.repo, {
      title: task.title,
      body: [
        task.outcome.trim(),
        // W8-guide-6: a change to the repository guide is said first, before anything to merge.
        guideChangeLine(changedFiles),
        buildsOn,
        criteria.length
          ? `Acceptance criteria:\n${criteria.map((c: string) => `- ${c}`).join("\n")}`
          : "",
        report.slice(0, 2000),
        // W15-08: what a person reads names the session by its start; the ids code reads (R-branch:
        // `openedForAnotherTask`) are in the hidden mark.
        `Opened by Forerunner in ${sessionWords(ctx.session.started_at ?? ctx.session.created_at)}.`,
        forerunnerMarker({ project: task.project_id, task: task.id, session: ctx.session.id }),
      ]
        .filter(Boolean)
        .join("\n\n"),
      head: branch,
      base: target.base,
    });
    return pr.htmlUrl;
  }

  /**
   * w8g-start-tail (W8h-od3-estimate): `prepareReview`'s own conditions, read only (no checkout,
   * no model call, no git or GitHub call, no write): where the task's kept work would be on this
   * computer, or null. w8i-redo-minor-b (W8h-st2-reviewhere): whether the project is a
   * repository's is read from its own record (`repos`), as `workspaceFor` reads it: a project
   * that names one works in this computer's worktree of the task (on its branch), one that names
   * none in its folder. A project that names a local folder or anything `repoFor` would not
   * resolve has no worktree here either, so the answer is null as `prepareReview`'s. Before, a
   * computer that knew no address for the project read the repository from GitHub (`targetOf`,
   * which also wrote the known-repositories file) at every start check and plan with a review
   * waiting.
   */
  async reviewWorktreeHere(task: TaskRow): Promise<string | null> {
    const project = await this.deps.store.project.get(task.project_id).catch(() => undefined);
    if (!project) return null;
    const workspace = (await this.deps.workspaceFor?.(task)) ?? null;
    if (workspace) return hasGitFolder(workspace) ? workspace : null;
    if (project.repos.length === 0) return null;
    const dir = join(this.deps.worktreeRoot, safeSegment(task.id));
    return task.branch && existsSync(join(dir, ".git")) ? dir : null;
  }

  /**
   * The review-only pass (W15-27, TR-15 of ADR 0112): the task's workspace, ready for a review of
   * the result an earlier session kept, without running the specialist. A repository task's
   * worktree is put back on its branch (the critic's checks and tries run there); a project's
   * folder is in place. Null when it cannot be made ready (no worktree, no branch, a checkout
   * git refuses): the specialist runs again, as before. It writes no commit and pushes nothing.
   */
  async prepareReview(task: TaskRow): Promise<{ worktree?: string } | null> {
    // W8f-left-1 (review B5): when GitHub does not answer, from the address known here (the
    // review reads this computer's folder only); none known: the review waits for the run.
    const target = await this.targetOf(task).catch((e: unknown) => {
      if (githubDidNotAnswer(e)) return undefined;
      throw e;
    });
    if (target === undefined) return null;
    if (!target) {
      const workspace = (await this.deps.workspaceFor?.(task)) ?? null;
      return workspace && hasGitFolder(workspace) ? { worktree: workspace } : null;
    }
    const dir = join(this.deps.worktreeRoot, safeSegment(task.id));
    const branch = task.branch;
    if (!branch || !existsSync(join(dir, ".git"))) return null;
    return inWorktree(dir, async () => {
      try {
        const git = await this.gitFor(target, dir);
        if ((await git.currentBranch()) !== branch) {
          if (!(await git.hasRef(`refs/heads/${branch}`))) return null;
          await git.checkout(branch);
        }
        return { worktree: dir };
      } catch (e) {
        this.logger.warn("the task's worktree was not made ready for its review", {
          taskId: task.id,
          error: errorMessage(e),
        });
        return null;
      }
    });
  }
}

/** One merge of a task's work, as its record keeps it. */
export interface OwnMerge {
  number: number;
  /** Null only with `through`: then it is read from the default branch's history. */
  mergeSha: string | null;
  headSha: string | null;
  through?: boolean;
}

/** The commits that take a merge back, in the order reverted, and how it was merged. */
interface TakeOutPlan {
  how: MergeMethod;
  commits: string[];
  mainline: boolean;
  sure: boolean;
}

/** What `PrTaskExecutor.takeOut` did in git (merged-actions). */
export type TakeOutGitResult =
  | {
      kind: "pushed";
      branch: string;
      base: string;
      repo: RepoRef;
      /** How the pull request had been merged, as read from git. */
      how: MergeMethod;
      /**
       * False when git cannot tell the way apart: a pull request of one commit squash-merged and
       * one rebase-merged leave the same shape (one commit on top of main with its change), so
       * the words say "merged" (review of merged-actions: a rebase read "squash-merged").
       * Absent: true.
       */
      sure?: boolean;
      /** The commits taken back, in the order reverted. */
      commits: string[];
      /**
       * L4e-left-3: the merge commit taken back (the one asked for, or the one read from the
       * default branch's history for a merged-through take-out). Absent from older callers.
       */
      mergeSha?: string;
      /** The commits on the default branch after it that changed the same files, oldest first. */
      later?: string[];
    }
  | { kind: "conflict"; files: string[]; later?: string[] }
  /** Asked with `dry`: it comes out by itself; nothing was pushed. */
  | { kind: "fits"; files: string[]; later: string[] }
  | { kind: "unknown_shape"; number?: number }
  | { kind: "not_in_main" }
  | { kind: "no_repository" }
  /** L4e-left-3: a merged-through change that reached main with no merge commit to take back. */
  | { kind: "no_merge_commit" };

/**
 * How to take a merged pull request back, by the way it was merged (merged-actions), or null
 * when that cannot be done safely:
 * - a merge commit (two parents): `git revert -m 1 <merge>`, everything it brought in against
 *   the default branch as it was;
 * - one parent, and the pull request's own commits (`headSha`'s commits main lacks) were copied
 *   onto the default branch one by one ending at the merge commit (a rebase merge): those copies,
 *   each matched to the pull request's commit by patch id, reverted newest first;
 * - one parent whose change is the pull request's whole change (a squash): `git revert <sha>`;
 * - anything else (no head to compare with, a fast-forward, an octopus, a change that matches
 *   neither): null.
 * A pull request of one commit squash-merged or rebase-merged leaves the same shape: its one
 * commit is taken back either way, with `sure` false (the words say "merged", not which).
 */
export async function takeOutPlan(
  git: GitOps,
  mergeSha: string,
  headSha: string | null,
): Promise<{ how: MergeMethod; commits: string[]; mainline: boolean; sure: boolean } | null> {
  const parents = await git.parentsOf(mergeSha);
  if (parents.length === 2)
    return { how: "merge", commits: [mergeSha], mainline: true, sure: true };
  const parent = parents[0];
  if (parents.length !== 1 || !parent || !headSha) return null;
  const own = await git.commitsNotIn(mergeSha, headSha);
  if (!own.length) return null;
  const patchOf = async (sha: string) => {
    const first = (await git.parentsOf(sha))[0];
    return first ? git.patchId(first, sha) : null;
  };
  // A rebase: main's first-parent chain ending at the merge commit holds a copy of each.
  const chain: string[] = [];
  for (let at: string | undefined = mergeSha; at && chain.length < own.length; ) {
    chain.push(at);
    const ps: string[] = await git.parentsOf(at);
    if (ps.length !== 1) break;
    at = ps[0];
  }
  if (chain.length === own.length) {
    let same = true;
    for (let i = 0; i < own.length && same; i++) {
      const copy = chain[i] as string;
      const original = own[own.length - 1 - i] as string;
      same = (await patchOf(copy)) === (await patchOf(original));
    }
    if (same)
      return own.length > 1
        ? { how: "rebase", commits: chain, mainline: false, sure: true }
        : { how: "squash", commits: chain, mainline: false, sure: false };
  }
  // A squash: one commit whose change is the pull request's own change as a whole.
  const forked = await git.mergeBase(headSha, parent);
  if (forked && (await git.patchId(parent, mergeSha)) === (await git.patchId(forked, headSha)))
    return { how: "squash", commits: [mergeSha], mainline: false, sure: true };
  return null;
}

/**
 * L4-github-112: the take-out of a task whose pull request was closed while its change reached
 * main through another's merge commit `mergeSha`: the task's own commits that merge brought in
 * (`git rev-list --no-merges <head> ^<mergeSha's first parent>`), reverted newest first. Null
 * (nothing is pushed) when the head is unknown or not in that merge, or the range holds a merge
 * commit of its own (its shape cannot be undone safely).
 */
export async function throughPlan(
  git: GitOps,
  mergeSha: string,
  headSha: string | null,
): Promise<{ how: MergeMethod; commits: string[]; mainline: boolean; sure: boolean } | null> {
  if (!headSha) return null;
  const [before] = await git.parentsOf(mergeSha);
  if (!before || !(await git.isAncestor(headSha, mergeSha))) return null;
  const own = await git.commitsNotIn(before, headSha);
  if (!own.length) return null;
  if (await git.hasMergesSince(before, headSha)) return null;
  return { how: "merge", commits: [...own].reverse(), mainline: false, sure: true };
}

export function requireRepo(e: unknown): never {
  throw new ForerunnerError("validation", `project has no repository: ${errorMessage(e)}`);
}
