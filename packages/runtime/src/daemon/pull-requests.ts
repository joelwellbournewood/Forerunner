import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import type { GitHost, PullRequestInfo, RepoRef } from "@forerunner/capabilities";
import { ACCEPTED_WITHOUT_REVIEW } from "@forerunner/critic";
import { errorMessage, ForerunnerError, log, redact } from "@forerunner/platform";
import { dirname, join } from "@forerunner/platform/paths";
import {
  buildsOn,
  type MergeRecordRow,
  type ProjectRow,
  type StateStore,
  type TaskRow,
} from "@forerunner/state";
import { githubLimitSentence, githubLimitWords } from "../github-limit-words.ts";
import {
  docsPrListing,
  isDocsBranch,
  isScaffoldBranch,
  joinedDocsProjectId,
  ownsUnmarkedDocs,
  parseRepoRef,
} from "../loop/docs.ts";
import { buildsOnSentence, parsePullUrl, type ReviewedPrMerge, rulesBlock } from "../loop/merge.ts";
import {
  MERGE_MODE_WORDS,
  type MergeMode,
  mergeModeOf,
  mergesAfterSentence,
  owedMergeWait,
} from "../loop/merge-mode.ts";
import { cachedRoles, isOtherForerunnerPr } from "../loop/status-read.ts";
import type { TaskTakeOut } from "../loop/take-out.ts";
import type { DocsRebuildDone } from "../loop/task-docs.ts";
import { ACCEPTED_AT_SIGNOFF } from "../session/findings.ts";
import { repositoryOfLink } from "../sources/locators.ts";
import { shownNameOf } from "../sources/repository-words.ts";
import type {
  ProjectPullRequestsView,
  ProjectPullRequestView,
  ProjectRepositoryView,
  PullRequestCloseAnswer,
  PullRequestMergeAnswer,
  PullRequestPreviewAnswer,
} from "./api-types.ts";
import {
  docsChecksRunningSentence,
  docsClashSentence,
  docsEmptyClosedSentence,
  docsRebuiltSentence,
} from "./docs-rebuild-words.ts";
import {
  closeFailedSentence,
  closeLimitedSentence,
  closeNotCancelledSentence,
  closeNotOpenSentence,
  pullRequestClosedSentence,
} from "./pull-request-close-words.ts";
import { putBackTitle, takeOutTitle } from "./take-out-words.ts";

/**
 * Where a repository project's work is, for the person (core-experience design §3.4 "Your
 * files", §3.10): the linked repository with its link, and the pull requests that wait for the
 * person to merge them. Before (GitHub walk, 2026-11-02) the session result said "5 reviewed
 * pull requests wait for you to merge" and nothing on the Overview, the session page or the
 * Inbox linked one; the repository was shown nowhere on the project page, and "Your files"
 * named this install's docs clone, which held none of the unmerged work. Each PR says who
 * checked it (`review`): the review (2026-11-02) found Forerunner's own docs PRs listed under
 * "Reviewed by the critic".
 */

/**
 * The repository's page from the GitHub API base the install talks to: `api.github.com` is
 * github.com; GitHub Enterprise and the fake git host serve their pages at the API's origin.
 */
export function repoWebUrl(apiBase: string | undefined, ref: RepoRef): string {
  let base: URL;
  try {
    base = new URL(apiBase || "https://api.github.com");
  } catch {
    base = new URL("https://api.github.com");
  }
  const origin = base.hostname === "api.github.com" ? "https://github.com" : base.origin;
  return `${origin}/${ref.owner}/${ref.name}`;
}

/**
 * The repository a project is linked to; null without one or for a local folder (spec A.4), in
 * any system's form (`repositoryOfLink`, U-115).
 */
export function projectRepository(
  project: Pick<ProjectRow, "repos">,
  apiBase?: string,
): ProjectRepositoryView | null {
  const ref = repositoryOfLink(project.repos[0]);
  if (!ref) return null;
  return { fullName: `${ref.owner}/${ref.name}`, url: repoWebUrl(apiBase, ref) };
}

/**
 * What a docs pull request holds, in the person's words. A scaffold may open on
 * `fr/docs-scaffold-<name>` (L4-github-102), and that is the standard set too, not a plan's.
 */
function docsTitle(branch: string): string {
  if (isScaffoldBranch(branch)) return "The project's standard docs";
  return "The project's docs from the plan";
}

/**
 * Who checked a done task's work, for the words its PR is listed under: the person's own
 * acceptance at sign-off, a close without the critic's review (Mark done anyway, checks only),
 * or the critic's accepting review. The critic's is read from its last review of the task, not
 * the reason: at level 2 the merge writes "PR left open for you: ..." over the critic's words.
 */
async function reviewOf(
  store: StateStore,
  task: TaskRow,
): Promise<NonNullable<ProjectPullRequestView["review"]>> {
  if (task.reason.startsWith(ACCEPTED_WITHOUT_REVIEW)) return "none";
  if (task.reason.startsWith(ACCEPTED_AT_SIGNOFF)) return "you";
  const review = await store.review.latestForTask(task.id);
  return review?.verdict === "accept" ? "critic" : "none";
}

/** The words of the merge step this view needs (merge-in-app), as `ReviewedPrMerge` has them. */
export type InAppMergePort = Pick<
  ReviewedPrMerge,
  "approveInOrder" | "mergeApproved" | "mergeAsIs"
> &
  Partial<
    Pick<ReviewedPrMerge, "worktreeOf" | "folderWaitNow" | "checkBranchNow" | "headMovedNow">
  >;

export interface ProjectPullRequestsDeps {
  store: StateStore;
  host: GitHost;
  apiBase?: string;
  /**
   * Whether a GitHub token is saved (C-56): without one GitHub is never asked, and the view says
   * so with Connect GitHub. Absent: the host is asked.
   */
  hasToken?: () => Promise<boolean>;
  /** The merge step (merge-in-app): the person's Merge goes through it. Absent: no Merge. */
  merge?: InAppMergePort;
  /**
   * w8j-carried-rest (W8j-rvquit-heldwrites): a Merge's calls in the background, counted for Quit
   * (`Finishing.around`): `merge` for a task's pull request (its approval is on its record: the
   * next start finishes it), `merge_again` for one merged as it is (nothing records it). Absent:
   * not counted.
   */
  whileMerging?: <T>(kind: "merge" | "merge_again", work: () => Promise<T>) => Promise<T>;
  /**
   * U-112 fixup (W8j-mgsk-mergehang): whether Quit began (`Finishing.closing`). A Merge press
   * that ends without its approval written while Quit waits for it is answered to a window Quit
   * hid, so its row keeps a line that says so after the restart (`MERGE_PRESS_LOST_FILE`).
   * Absent: never closing.
   */
  closing?: () => boolean;
  /** The install's agent: a docs pull request merged as it is is its. */
  agentId?: string;
  /** A merge in the background ended (merged or not): the project's screens read again. */
  changed?: (projectId: string) => void;
  /**
   * The listing's count of docs pull requests that wait for Merge changed: the project's screens
   * read again (the header counts them, `docsWaiting`). Absent: nothing is told.
   */
  docsCounted?: (projectId: string) => void;
  /**
   * The project's pull request preview beside its copy (merged-actions: `ProjectDocs`'s
   * `previewPullRequest`, `previewOf`, `dropPreview`). Absent: no "Open this version".
   */
  previews?: PullRequestPreviewPort;
  /**
   * "Take this work out" (merged-actions, `TaskTakeOut`): the open take-out pull requests are
   * listed as `take_out` rows with Merge (as they are, on the click), and one no longer open is
   * settled as merged or closed. Absent: none is listed.
   */
  takeOuts?: Pick<TaskTakeOut, "openOf" | "settle" | "merged">;
  /**
   * w8f-feed-tail (W8e-left-60): this install's GitHub login (the status board's record); an
   * other Forerunner's pull request with it is the person's own, from their other computer.
   * Absent or null: not known (every such row is another person's).
   */
  ownLogin?: (projectId: string) => string | null;
  /**
   * d1109-onerepo-link (W15-01 through the index): the install marker this computer's copy of
   * the project's repository holds (`ProjectDocs.copyMarker`); an unmarked docs pull request is
   * never the project's while it names another project. Absent: not read.
   */
  copyMarker?: (projectId: string) => string | null;
  /**
   * fixup-w8-feed-tail (W8d-left-8): `<projectsRoot>/<project id>/` keeps the docs count of the
   * last listing (`DOCS_WAITING_FILE`), so the header says the same after a restart before the
   * Overview lists again. Absent: the count lives in memory only.
   */
  projectsRoot?: string;
  /**
   * L4-github-124 (a) (fixup-l4-github-merge): a pull request the pressed chain builds on that
   * the press read closed on GitHub (`DependentBranches.closedAtPress`): its record, row and
   * merge cards are settled at once, as the watcher's report settles them. Absent: left to the
   * watcher's next poll.
   */
  closedAtPress?: (task: TaskRow, info: PullRequestInfo) => Promise<void>;
  /**
   * live-early fixup (W8j-stf-sourcewords): the person's time zone, for when GitHub's rate limit
   * lifts in the list's sentence ("... until 5 March 14:05, so the pull requests are not listed.").
   */
  timeZone?: () => Promise<string | undefined>;
  /** U-105 (F15): now, for when a pull request merged as it is was merged. Absent: the system clock. */
  now?: () => string;
  /**
   * F18 (U-107, round 3): one of Forerunner's own docs pull requests that GitHub reports as
   * conflicting is rebuilt on the default branch by the person's Merge, then merged
   * (`DocsRepair`); its row says so beforehand. Only while its head is Forerunner's own last push
   * (`own`). Absent: such a row reads and merges as before.
   */
  docsRepair?: {
    own(project: ProjectRow, pr: PullRequestInfo): boolean;
    /** Round 4: before the press merges: rebuilt when it clashes or adds a started task's doc. */
    beforeMerge(project: ProjectRow, pr: PullRequestInfo): Promise<DocsRebuildDone>;
    /** Round 4: once, after GitHub refused the merge as conflicting after all. */
    rebuild(project: ProjectRow, pr: PullRequestInfo): Promise<DocsRebuildDone>;
  };
}

/**
 * U-105 (F15): a docs pull request the last listing offered with Merge, as the header counts it
 * (`docsWaiting`).
 */
export interface DocsPullRequestFact {
  number: number;
  url: string;
  title: string;
}

/** The pull requests no task's merge record speaks for: Merge merges them as they are. */
const AS_IS = ["docs", "take_out", "put_back"] as const;

type OpenTakeOuts = Awaited<ReturnType<TaskTakeOut["openOf"]>>;

/**
 * U-105 (F15): a pull request merged as it is with the app's Merge (Forerunner's docs, or a
 * take-out): no merge record keeps it (ADR 0111), so this does, with when it merged.
 */
export interface MergedAsIsFact extends DocsPullRequestFact {
  kind: "docs" | "take_out" | "put_back";
  at: string;
}

/** U-105 (F15): what the chat is told of the pull requests no merge record speaks for. */
export interface DocsFacts {
  waiting: DocsPullRequestFact[];
  merged: MergedAsIsFact[];
}

/** The merges as it is kept per project, the newest last: the chat names at most these. */
const MERGED_AS_IS_KEPT = 20;

/** "Open this version" of a waiting pull request (merged-actions), as `ProjectDocs` has it. */
export interface PullRequestPreviewPort {
  previewPullRequest(
    project: ProjectRow,
    pr: { number: number; headRef: string; headSha: string },
  ): Promise<{ folder: string; number: number; combined: boolean; base: string }>;
  previewOf(
    projectId: string,
  ): { number: number; folder: string; combined: boolean; base: string } | null;
  dropPreview(projectId: string, number?: number): Promise<boolean>;
}

/**
 * Why "Open this version" could not put a pull request's version on this computer (design §5.8:
 * what went wrong and what to do). P7-24 (polish-words): a file of the old version open in another
 * program (Windows' EBUSY or EPERM) is the one cause the person can fix here, so it is said.
 */
export function previewFailedSentence(number: number, e: unknown): string {
  const code = (e as { code?: unknown } | null)?.code;
  const busy =
    code === "EBUSY" ||
    code === "EPERM" ||
    /\b(EBUSY|EPERM)\b|resource busy|being used by another process/i.test(errorMessage(e));
  return busy
    ? `#${number}'s version could not be put on this computer: a file of it is open in another program. Close it and try again.`
    : `#${number}'s version could not be put on this computer. Try again, or open it on GitHub.`;
}

/** What a preview's row says with its folder (design §5: what it is, and that nothing is kept). */
export function previewSentence(number: number, combined: boolean, base: string): string {
  return combined
    ? `#${number} as it would be merged. Changes here are not kept.`
    : `#${number} as its branch has it: it does not merge cleanly with ${base} yet. Changes here are not kept.`;
}

/** The record outcomes a click cannot get past: the person acts on GitHub (or Redo). */
const NO_CLICK: ReadonlySet<string> = new Set([
  "checks_failed",
  "conflict",
  "head_moved",
  "blocked_by_rules",
  "merge_commits_off",
  "rebuild_conflict",
  "closed",
]);

/** "#4" for a pull request in a sentence. */
const prName = (n: number) => `#${n}`;

/**
 * w8-github-feed (W8-feed-2): another Forerunner's pull request of the project is the reader's
 * one rule (W8d-left-2, `loop/status-read.ts`): its marks name this project and a task, and its
 * author has write access by `getRepoPermission`; called only for a pull request no task row of
 * this install matched.
 */
export { isOtherForerunnerPr };

/**
 * The row's line (exact text): "ada's Forerunner opened #3; ada merges it." w8f-feed-tail
 * (W8e-left-60): one the person's other computer opened (this install's own GitHub login):
 * "Your other computer opened #3; merge it there." (its task is that computer's).
 */
export function otherForerunnerSentence(by: string | null, n: number, yours = false): string {
  if (yours) return `Your other computer opened ${prName(n)}; merge it there.`;
  return by
    ? `${by}'s Forerunner opened ${prName(n)}; ${by} merges it.`
    : `Another Forerunner opened ${prName(n)}; its person merges it.`;
}

/**
 * L3-github-10: a cancelled task's pull request that is still open on GitHub, as its row says
 * it (the cancel's read-back and Yes line name it the same way, `cancel-words.ts`).
 */
export function cancelledOpenSentence(n: number): string {
  return `Its task was cancelled; ${prName(n)} stays open on GitHub: close it there, or reopen the task.`;
}

/**
 * L4i-left-2 (wave 8): a docs pull request that names no project, listed on the one project here
 * linked to the repository as information only: it may be another Forerunner's or a person's,
 * so it has no Merge, and Forerunner never writes to it.
 */
export function unmarkedDocsSentence(n: number): string {
  return `${prName(n)} names no project, so it is only listed here: open it on GitHub to see whose it is.`;
}

/**
 * w8i-carried-minor (W8e-left-69): a docs pull request of a project joined into this together
 * project, listed as information only (`kind: "listed"`, Open on GitHub, no Merge): it is the old
 * project's, and Forerunner never writes to it.
 */
export function joinedDocsSentence(n: number, name: string | null): string {
  return name
    ? `${prName(n)} is the docs pull request of "${name}", which was joined into this project: it is only listed here.`
    : `${prName(n)} is the docs pull request of a project joined into this one: it is only listed here.`;
}

/**
 * fixup-w8-repo-guide (review of L4i-left-2): the title of such a row (`kind: "listed"`): it
 * says what it is and nothing about whose it is or what it holds. Before, it was titled "The
 * project's standard docs" and listed under "Waiting for you to merge" > "Forerunner's docs,
 * merge them when you like", three untrue claims about another person's pull request.
 */
export function listedDocsTitle(n: number): string {
  return `Docs pull request ${prName(n)}`;
}

/**
 * L3-github-1: the press whose check of the branch could not run now (its folder busy, GitHub
 * silent): nothing merges, the check is owed and the watcher runs it within a minute.
 */
export function notCheckedSentence(n: number): string {
  return `${prName(n)} is not merged yet: Forerunner first checks what it holds of the work it builds on. Press Merge again in a minute.`;
}

function andList(items: readonly string[]): string {
  return items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** The sentence a record says on the Overview: none where the row's own Merge says it. */
function rowSentence(record: MergeRecordRow): string | null {
  const s = record.sentence.trim();
  if (!s || /press Merge on the Overview\.?$/.test(s)) return null;
  return s;
}

/**
 * TM-4 (leftovers7-tailmerge): a merge that waits for the changes left in its task's folder (the
 * rebuild its branch owes cannot run until they are put away, `owedMergeWait`) is said on its row
 * with the way out, and offers no click: before, it read "Merging…" with no reason. It reads as
 * a wait that ends without a click (`waiting_checks`), so the Overview reads the list again when
 * the project changes (the merge, once the folder is clean).
 */
function owedWaitOf(
  record: MergeRecordRow,
): Omit<NonNullable<ProjectPullRequestView["merge"]>, "first"> | null {
  const sentence = owedMergeWait(record);
  return sentence ? { state: "waiting_checks", canMerge: false, sentence } : null;
}

/** What Merge does for a task's pull request, from its merge record (ADR 0111). */
function mergeOfRecord(
  record: MergeRecordRow | undefined,
  pr: number,
  mode: MergeMode,
): NonNullable<ProjectPullRequestView["merge"]> {
  const none = { first: [] as number[] };
  if (!record) return { state: "ready", canMerge: true, sentence: null, ...none };
  const waits = owedWaitOf(record);
  if (waits) return { ...waits, ...none };
  switch (record.state) {
    case "queued":
      // The person's Merge, waiting its turn; or an accept whose merge has not run yet, which
      // the automatic mode merges by itself and "You press Merge" leaves for the click.
      if (record.approval === "person")
        return { state: "queued", canMerge: false, sentence: null, ...none };
      // W4 (review of 2026-12-23): one that waits for the work it builds on says so; it read
      // "Merging…" for as long as that work waited for the person.
      if (mode === "after_review" && record.sentence.trim())
        return {
          state: "waiting_checks",
          canMerge: false,
          sentence: record.sentence.trim(),
          ...none,
        };
      return mode === "after_review"
        ? { state: "merging", canMerge: false, sentence: null, ...none }
        : { state: "ready", canMerge: true, sentence: null, ...none };
    case "merging":
    case "merged":
      // Merged on the record while the host still lists it open: it is a moment away.
      return { state: "merging", canMerge: false, sentence: null, ...none };
    case "waiting_checks":
      return {
        state: "waiting_checks",
        canMerge: false,
        sentence: record.sentence.trim() || `${prName(pr)} merges once GitHub's checks pass.`,
        ...none,
      };
    default:
      return NO_CLICK.has(record.last_outcome ?? "")
        ? { state: "blocked", canMerge: false, sentence: rowSentence(record), ...none }
        : { state: "left_to_you", canMerge: true, sentence: rowSentence(record), ...none };
  }
}

/** fixup-w8-feed-tail (W8d-left-8): the last listing's docs count, beside the project's files. */
export const DOCS_WAITING_FILE = "docs-waiting.json";

/**
 * U-112 fixup (W8j-mgsk-mergehang): the Merge presses that ended without going through while
 * Quit waited for them (GitHub gave up on the listing, say), by pull request number, beside the
 * project's files, so the row says so after the restart.
 */
export const MERGE_PRESS_LOST_FILE = "merge-press-lost.json";

/** The listing's words when GitHub did not answer (C-56). */
const NOT_LISTED_UNANSWERED =
  "GitHub did not answer, so the pull requests are not listed. Try again later.";

/**
 * U-112 fixup: the row's line after a restart for a Merge pressed before Quit that did not go
 * through (its answer went to the window Quit hid); `unanswered`: GitHub did not answer it.
 */
export function mergePressLostSentence(unanswered: boolean): string {
  return unanswered
    ? "The Merge you pressed before quitting did not go through: GitHub did not answer. Press Merge again."
    : "The Merge you pressed before quitting did not go through. Press Merge again.";
}

/** U-112 fixup: one press Quit cut (`MERGE_PRESS_LOST_FILE`); its words are made when shown. */
interface MergePressLost {
  number: number;
  unanswered: boolean;
}

/**
 * A repository project's pull requests that wait for the person, and the person's Merge in the
 * app (merge-in-app, the owner's decision of 2026-11-02: "you press Merge" with a one-click Merge
 * on the Overview, in dependency order, merge commits only, the safe merge step).
 *
 * `view`: the open pull requests that wait for the person (each done task's, with who checked it,
 * `reviewOf`; Forerunner's docs pull requests, the scaffold, the intake's set and the status),
 * read from the host when shown, so a pull request merged on GitHub is gone at once. Each row
 * says what Merge does (`merge`, from the task's merge record): offered, under way, merging when
 * its checks pass, or why not (a rule Forerunner cannot meet and merge commits off are read once
 * per view from the repository, so a row never offers a Merge that cannot happen; what it builds
 * on is not accepted yet). A row that builds on other open pull requests names them (`first`):
 * Merge merges those first. A task still running or in review is not waiting for a merge; a
 * pull request of someone else's is not listed. GitHub's own refusals are said in words (C-56):
 * no token (GitHub never asked), a refused token, GitHub not answering (the error to the log).
 *
 * `merge`: the person pressed Merge. The answer comes at once: the records of the chain (what it
 * builds on first) are approved by the person and queued, persisted, and the merges then run in
 * the background through the merge step (`ReviewedPrMerge.approveInOrder`, `mergeApproved`), each
 * with a merge commit; one that waits for its checks is finished by the watcher's retry pass,
 * after a restart too. A docs pull request merges as it is on GitHub now (`mergeAsIs`), never
 * unattended in either mode.
 */
export class ProjectPullRequests {
  private readonly logger = log("pull-requests");
  private readonly running = new Set<Promise<unknown>>();
  /** W8a-left-8: the docs pull requests the last listing offered with Merge, by project. */
  private readonly docsOffered = new Map<string, number>();
  /**
   * U-105 (F15): those docs pull requests by name, and the merges as it is done with the app's
   * Merge, by project (kept beside the count, `DOCS_WAITING_FILE`).
   */
  private readonly docsKept = new Map<string, DocsFacts>();
  /** A docs pull request's Merge (it has no record): its outcome until the row is gone. */
  private readonly docs = new Map<
    string,
    { state: "merging" | "left_to_you"; sentence: string | null }
  >();
  /**
   * F18 (U-107, round 5): the docs pull requests a Merge's background closed (nothing left to
   * add), by project, with what the press says about each, so the Overview says closed, not
   * merged, once the row is gone. One listed open again is dropped.
   */
  private readonly docsClosed = new Map<string, { number: number; sentence: string }[]>();
  /** U-112 fixup: the Merge presses Quit cut, by project (`MERGE_PRESS_LOST_FILE`). */
  private readonly pressesLost = new Map<string, MergePressLost[]>();

  constructor(private readonly deps: ProjectPullRequestsDeps) {}

  /**
   * The project's repository with its page on the configured host (w8i-carried-minor: also the
   * Docs tab's link to the status issue, W8e-left-78 b); null without one.
   */
  repositoryOf(project: Pick<ProjectRow, "repos">): ProjectRepositoryView | null {
    return projectRepository(project, this.deps.apiBase);
  }

  async view(project: ProjectRow): Promise<ProjectPullRequestsView> {
    return (await this.read(project)).view;
  }

  /**
   * W8a-left-8: how many of the project's docs pull requests the last listing offered with Merge
   * (the Overview's "Waiting for you to merge" rows the header counts with the tasks'); from that
   * listing, never a GitHub read of its own. 0 before any listing.
   */
  docsWaiting(projectId: string): number {
    const known = this.docsOffered.get(projectId);
    if (known !== undefined) return known;
    // fixup-w8-feed-tail (W8d-left-8): after a restart, the last listing's count as kept (before:
    // 0 until the Overview listed again, so the header said 5 where 6 waited).
    const kept = this.readDocsWaiting(projectId);
    this.docsOffered.set(projectId, kept);
    return kept;
  }

  /**
   * U-105 (F15): the docs pull requests the header counts (the last listing's, by name) and the
   * pull requests merged as they are with the app's Merge (docs and take-outs, which no merge
   * record keeps), as the chat's facts name them; from what is kept, never a GitHub read. Live
   * (10 Dec 2026) the docs pull request #65 was merged with Merge and two minutes later the chat
   * said "Nothing has been merged yet today": its facts read only the tasks' merge records.
   */
  docsFacts(projectId: string): DocsFacts {
    const known = this.docsKept.get(projectId);
    if (known) return known;
    const kept = this.readDocsFacts(projectId);
    this.docsKept.set(projectId, kept);
    return kept;
  }

  private docsWaitingFile(projectId: string): string | null {
    const root = this.deps.projectsRoot;
    return root ? join(root, projectId, DOCS_WAITING_FILE) : null;
  }

  private readDocsWaiting(projectId: string): number {
    const f = this.docsWaitingFile(projectId);
    if (!f || !existsSync(f)) return 0;
    try {
      const n = (JSON.parse(readFileSync(f, "utf8")) as { docsWaiting?: unknown }).docsWaiting;
      return typeof n === "number" && Number.isInteger(n) && n >= 0 ? n : 0;
    } catch {
      return 0;
    }
  }

  /** U-105 (F15): the kept docs pull requests and merges as it is; none in a file of before. */
  private readDocsFacts(projectId: string): DocsFacts {
    const f = this.docsWaitingFile(projectId);
    const none: DocsFacts = { waiting: [], merged: [] };
    if (!f || !existsSync(f)) return none;
    try {
      const raw = JSON.parse(readFileSync(f, "utf8")) as { docs?: unknown; merged?: unknown };
      const fact = (x: unknown): DocsPullRequestFact | null => {
        const o = x as Partial<MergedAsIsFact> | null;
        return o &&
          typeof o.number === "number" &&
          typeof o.url === "string" &&
          typeof o.title === "string"
          ? { number: o.number, url: o.url, title: o.title }
          : null;
      };
      const waiting = (Array.isArray(raw.docs) ? raw.docs : [])
        .map(fact)
        .filter((x): x is DocsPullRequestFact => !!x);
      const merged: MergedAsIsFact[] = [];
      for (const x of Array.isArray(raw.merged) ? raw.merged : []) {
        const base = fact(x);
        const o = x as Partial<MergedAsIsFact>;
        const kind = AS_IS.find((k) => k === o.kind);
        if (base && kind && typeof o.at === "string") merged.push({ ...base, kind, at: o.at });
      }
      return { waiting, merged };
    } catch {
      return none;
    }
  }

  /**
   * The listing's docs count, kept on disk when it changed (one small write, no GitHub read).
   * w8i-redo-minor-a (W8h-wr7-doneline, W8d-left-8): a changed count tells the project's screens
   * (`docsCounted`), so the header reads it again with this listing's count; before, the header
   * kept the count of the listing before until something else made it read again.
   */
  private keepDocsWaiting(
    projectId: string,
    waiting: readonly DocsPullRequestFact[],
    merged: readonly MergedAsIsFact[] = this.docsFacts(projectId).merged,
  ): void {
    const n = waiting.length;
    const was = this.docsFacts(projectId);
    const counted = this.docsWaiting(projectId) !== n;
    // U-105 (F15): the docs pull requests by name too, and the merges as it is.
    const named =
      JSON.stringify(was.waiting) !== JSON.stringify(waiting) ||
      JSON.stringify(was.merged) !== JSON.stringify(merged);
    if (!counted && !named) return;
    this.docsOffered.set(projectId, n);
    this.docsKept.set(projectId, { waiting: [...waiting], merged: [...merged] });
    if (counted) this.deps.docsCounted?.(projectId);
    const f = this.docsWaitingFile(projectId);
    if (!f) return;
    try {
      mkdirSync(dirname(f), { recursive: true });
      const tmp = `${f}.tmp`;
      writeFileSync(tmp, `${JSON.stringify({ v: 1, docsWaiting: n, docs: waiting, merged })}\n`);
      renameSync(tmp, f);
    } catch (e) {
      this.logger.warn("docs count not kept", { projectId, error: errorMessage(e) });
    }
  }

  /**
   * U-105 with U-107 (the join's review, 2026-12-14): a docs pull request Forerunner closed
   * itself (the approved plan's "Replaced by #N", a rebuild left with nothing to add) no longer
   * counts as waiting, at once. Before, the header counted it and the chat named it, with its
   * closed address, "Waiting for your Merge (the project's docs, no task): ... press Merge on the
   * Overview" until the Overview listed again. No GitHub read: a pull request it opened is named
   * from the next listing, as before.
   */
  docsClosedHere(projectId: string, url: string): void {
    const was = this.docsFacts(projectId);
    if (!was.waiting.some((w) => w.url === url)) return;
    this.keepDocsWaiting(
      projectId,
      was.waiting.filter((w) => w.url !== url),
    );
  }

  /**
   * U-105 (F15): a pull request merged as it is with the app's Merge is kept with when it merged
   * (no merge record keeps it), and a docs one no longer counts as waiting at once, so the header
   * and the chat say it is merged before the Overview lists again.
   */
  private keepMergedAsIs(projectId: string, row: ProjectPullRequestView): void {
    const kind = AS_IS.find((k) => k === row.kind);
    if (!kind) return;
    const was = this.docsFacts(projectId);
    const at = this.deps.now?.() ?? new Date().toISOString();
    const merged = [
      ...was.merged.filter((m) => m.url !== row.url),
      { number: row.number, url: row.url, title: row.title, kind, at },
    ].slice(-MERGED_AS_IS_KEPT);
    this.keepDocsWaiting(
      projectId,
      was.waiting.filter((w) => w.url !== row.url),
      merged,
    );
  }

  /**
   * The view and the open pull requests it was read from (`merge` compares each one's head with
   * the reviewed commit, L3-github-3: the read had it and threw it away).
   */
  private async read(
    project: ProjectRow,
  ): Promise<{ view: ProjectPullRequestsView; prs: readonly PullRequestInfo[] }> {
    const listed: { prs: readonly PullRequestInfo[] } = { prs: [] };
    const view = await this.readView(project, listed);
    return { view, prs: listed.prs };
  }

  private async readView(
    project: ProjectRow,
    listed: { prs: readonly PullRequestInfo[] },
  ): Promise<ProjectPullRequestsView> {
    const { store, host } = this.deps;
    const mode = mergeModeOf(project.settings);
    const modeView = { key: mode, label: MERGE_MODE_WORDS[mode] };
    const repository = this.repositoryOf(project);
    const ref = repository ? parseRepoRef(repository.fullName) : null;
    if (!repository || !ref)
      return { repository: null, waiting: [], error: null, errorKind: null, mode: modeView };
    if (this.deps.hasToken && !(await this.deps.hasToken().catch(() => false)))
      return {
        repository,
        waiting: [],
        error: "Add a GitHub token in Settings to see the pull requests.",
        errorKind: "no_token",
        mode: modeView,
      };
    let prs: PullRequestInfo[];
    try {
      prs = await host.listPullRequests(ref, { state: "open" });
    } catch (e) {
      // The words for the person, the error for the log (C-56: the raw error was on the screen).
      this.logger.warn("pull requests not listed", {
        projectId: project.id,
        error: redact(errorMessage(e)).slice(0, 300),
      });
      const code = e instanceof ForerunnerError ? e.code : "";
      if (code === "provider_auth")
        return {
          repository,
          waiting: [],
          error:
            "GitHub refused the saved token, so the pull requests are not listed: save a new one in Settings.",
          errorKind: "refused",
          mode: modeView,
        };
      if (code === "tool_not_allowed" || code === "not_found")
        return {
          repository,
          waiting: [],
          error: `The saved GitHub token cannot read ${repository.fullName}: give it access to the repository, or save another one in Settings.`,
          errorKind: "refused",
          mode: modeView,
        };
      // live-early fixup (W8j-stf-sourcewords): GitHub's rate limit (the primary one, or the
      // secondary one GitHub answers with a 403 or 429) says so and when it lifts: it lifts by
      // itself, so no Connect GitHub. Before, the secondary limit read as a token that cannot read
      // the repository, and the primary one as GitHub not answering.
      const zone = await this.deps.timeZone?.().catch(() => undefined);
      const limit = githubLimitWords(e, zone);
      if (limit)
        return {
          repository,
          waiting: [],
          error: `${limit}, so the pull requests are not listed.`,
          errorKind: "unreachable",
          mode: modeView,
        };
      return {
        repository,
        waiting: [],
        error: NOT_LISTED_UNANSWERED,
        errorKind: "unreachable",
        mode: modeView,
      };
    }
    listed.prs = prs;
    const blockedBy = await this.rulesOf(ref, prs);
    // W15-01: an unmarked docs PR (an earlier version's) is a project's only while it is the one
    // project on this install linked to the repository; asked only when a docs PR is open.
    const soleLinked = prs.some((p) => isDocsBranch(p.head.ref))
      ? await ownsUnmarkedDocs(store, project, ref, this.deps.copyMarker?.(project.id) ?? null)
      : false;
    const tasks = await store.task.list({ project_id: project.id } as never, { limit: 2000 });
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const rows: ProjectPullRequestView[] = [];
    // W8d-left-2: whose pull request it is, read once per login per listing (fails closed).
    const roleOf = cachedRoles((login) => host.getRepoPermission(ref, login));
    const taskOfRow = new Map<number, TaskRow>();
    // merged-actions: the take-outs that wait, by their pull request's number; one no longer
    // open on the host is settled (merged or closed) first.
    const takeOuts = this.deps.takeOuts;
    if (takeOuts)
      await takeOuts.settle(project.id, prs).catch((e: unknown) => {
        this.logger.warn("take-outs not settled", {
          projectId: project.id,
          error: errorMessage(e),
        });
      });
    const takingOut = takeOuts
      ? await takeOuts.openOf(project.id).catch((): OpenTakeOuts => new Map())
      : (new Map() as OpenTakeOuts);
    for (const pr of [...prs].sort((a, b) => a.number - b.number)) {
      const rule = blockedBy.get(pr.base.ref) ?? null;
      const ruleSentence = rule ? rule(pr.number) : null;
      const takeOut = takingOut.get(pr.number);
      if (takeOut) {
        // It has no record of its own: Merge merges it as it is, on the click.
        const of = byId.get(takeOut.task_id);
        const clicked = this.docs.get(pr.htmlUrl);
        rows.push({
          kind: takeOut.back ? "put_back" : "take_out",
          taskId: takeOut.task_id,
          title: of ? (takeOut.back ? putBackTitle : takeOutTitle)(of.title) : pr.title,
          number: pr.number,
          url: pr.htmlUrl,
          branch: pr.head.ref,
          review: null,
          merge: ruleSentence
            ? { state: "blocked", canMerge: false, sentence: ruleSentence, first: [] }
            : clicked?.state === "merging"
              ? { state: "merging", canMerge: false, sentence: null, first: [] }
              : {
                  state: clicked ? "left_to_you" : "ready",
                  canMerge: true,
                  sentence: clicked?.sentence ?? null,
                  first: [],
                },
        });
        continue;
      }
      const task = tasks.find((t) => t.branch === pr.head.ref || t.pr_url === pr.htmlUrl);
      if (task) {
        // L3-github-10 (ADR 0105 amended 2026-11-15): a cancelled task's pull request that is
        // still open on GitHub stays named here, under its own heading, with Open and no Merge
        // (dropped work is never merged, and Forerunner never closes it by itself); it leaves the
        // list once GitHub says it is closed. Before (live check 3, G5) no list named it.
        if (task.status === "cancelled") {
          rows.push({
            kind: "cancelled",
            taskId: task.id,
            title: task.title,
            number: pr.number,
            url: pr.htmlUrl,
            branch: pr.head.ref,
            review: null,
            merge: {
              state: "blocked",
              canMerge: false,
              sentence: cancelledOpenSentence(pr.number),
              first: [],
            },
          });
          continue;
        }
        if (task.status !== "done") continue;
        const record = await store.mergeRecord.forTask(task.id);
        const ofThisPr = record?.pr_number === pr.number ? record : undefined;
        const own = mergeOfRecord(ofThisPr, pr.number, mode);
        // W15-05: the folder the merge waits on, with Open folder on the row.
        const folder =
          ofThisPr && owedMergeWait(ofThisPr)
            ? (this.deps.merge?.worktreeOf?.(task) ?? null)
            : null;
        taskOfRow.set(pr.number, task);
        rows.push({
          kind: "task",
          taskId: task.id,
          title: task.title,
          number: pr.number,
          url: pr.htmlUrl,
          branch: pr.head.ref,
          review: await reviewOf(store, task),
          merge: ruleSentence
            ? { state: "blocked", canMerge: false, sentence: ruleSentence, first: [] }
            : own,
          ...(folder ? { folder } : {}),
          // L4-github-124 (c): rebuilt without a pull request it built on that was closed; its
          // review read work that is gone, so it is not listed as reviewed by the critic.
          ...(ofThisPr?.last_outcome === "rebuilt_without" ? { rebuilt: true } : {}),
        });
      } else if (await isOtherForerunnerPr(project, pr, ref, roleOf)) {
        // w8-github-feed (W8-feed-2, D-W8-12; the brief's 'Never'): another Forerunner's pull
        // request of this project (its marks name the project and a task this install does not
        // own): listed as information with Open on GitHub only. No Merge, no Open this version,
        // no Close; the merge, the take-out, the conflict notices and the watcher act only
        // through this install's task rows, so nothing here ever writes to it.
        const by = pr.authorLogin ?? null;
        const me = this.deps.ownLogin?.(project.id) ?? null;
        const yours = !!by && !!me && by.toLowerCase() === me.toLowerCase();
        rows.push({
          kind: "other",
          by,
          ...(yours ? { yours: true } : {}),
          taskId: null,
          title: pr.title.replace(/\s+/g, " ").trim().slice(0, 200) || `Pull request #${pr.number}`,
          number: pr.number,
          url: pr.htmlUrl,
          branch: pr.head.ref,
          review: null,
          merge: {
            state: "blocked",
            canMerge: false,
            sentence: otherForerunnerSentence(by, pr.number, yours),
            first: [],
          },
        });
      } else if (isDocsBranch(pr.head.ref)) {
        // Only this project's docs PRs (L-16, W15-01): live, another project's stale scaffold PR
        // on the same repository was listed as "The project's standard docs", and another
        // project's open status PR as this one's, with Merge (live check 2). L4i-left-2: one that
        // names no project while this is the one project here linked to the repository is
        // listed as information only, never with Merge (it may be another Forerunner's).
        // w8-status-write: a status pull request (`fr/status`) is no docs branch any more; one of
        // a project joined into this one is not listed either (the status board closes this
        // install's own, `closeOwnStatusPullRequest`).
        const listing = docsPrListing(project, pr, { soleLinked });
        if (!listing) continue;
        if (listing === "joined") {
          // w8i-carried-minor (W8e-left-69, W8-join-3): the old project's own docs pull request,
          // listed as information under "Also open on GitHub" with Open on GitHub only.
          const oldId = joinedDocsProjectId(project, pr);
          const old = oldId ? await store.project.get(oldId).catch(() => undefined) : undefined;
          rows.push({
            kind: "listed",
            taskId: null,
            title: listedDocsTitle(pr.number),
            number: pr.number,
            url: pr.htmlUrl,
            branch: pr.head.ref,
            review: null,
            merge: {
              state: "blocked",
              canMerge: false,
              sentence: joinedDocsSentence(pr.number, old ? shownNameOf(old) : null),
              first: [],
            },
          });
          continue;
        }
        if (listing === "listed") {
          // Its own kind, which the Overview lists apart under "Also open on GitHub" (never under
          // "Waiting for you to merge" or "Forerunner's docs"), with a title that claims nothing.
          rows.push({
            kind: "listed",
            taskId: null,
            title: listedDocsTitle(pr.number),
            number: pr.number,
            url: pr.htmlUrl,
            branch: pr.head.ref,
            review: null,
            merge: {
              state: "blocked",
              canMerge: false,
              sentence: unmarkedDocsSentence(pr.number),
              first: [],
            },
          });
          continue;
        }
        const clicked = this.docs.get(pr.htmlUrl);
        // F18 (U-107, round 3): Forerunner's own docs pull request that conflicts with main says
        // what Merge does about it (rebuilt on main, then merged); read only for its own (its
        // head Forerunner's last push), whose merge state the listing does not carry. Round 4:
        // also a row a press left (its checks were running, say): main may have moved since, and
        // the clash is what the next press acts on.
        // Round 5: confirmed on GitHub's head of the branch (one read, only on a clash): a push
        // reaches the pull request a moment late, and the rebuild leaves someone's commit alone.
        const clash =
          !ruleSentence && clicked?.state !== "merging" && this.deps.docsRepair?.own(project, pr)
            ? (await host.getPullRequest(ref, pr.number).catch(() => null))?.mergeable === false &&
              (await host.getBranchHead(ref, pr.head.ref).catch(() => null)) === pr.head.sha
            : false;
        rows.push({
          kind: "docs",
          taskId: null,
          title: docsTitle(pr.head.ref),
          number: pr.number,
          url: pr.htmlUrl,
          branch: pr.head.ref,
          review: null,
          merge: ruleSentence
            ? { state: "blocked", canMerge: false, sentence: ruleSentence, first: [] }
            : clicked?.state === "merging"
              ? { state: "merging", canMerge: false, sentence: null, first: [] }
              : {
                  state: clicked && !clash ? "left_to_you" : "ready",
                  canMerge: true,
                  sentence: clash
                    ? docsClashSentence(pr.number, pr.base.ref)
                    : (clicked?.sentence ?? null),
                  first: [],
                },
        });
      }
    }
    // Dependency order: what each task's pull request builds on merges first.
    const rowOfTask = new Map<string, ProjectPullRequestView>();
    for (const row of rows) if (row.taskId && row.kind === "task") rowOfTask.set(row.taskId, row);
    // Each row's own state, before a row that waits behind another is said as waiting (below).
    const ownState = new Map(rows.map((r) => [r.number, r.merge?.state]));
    for (const row of rows) {
      const task = row.taskId && row.kind === "task" ? byId.get(row.taskId) : undefined;
      if (!task || !row.merge) continue;
      const chain = this.chainOf(task, byId, rowOfTask);
      row.merge.first = chain.first;
      // The person's Merge, queued behind pull requests whose checks still run: it waits its
      // turn and says so; nothing about it is in flight until those merge (review, 2026-11-08:
      // it said "Merging…" for as long as the checks ran, and the Overview read the list every
      // 1.5 s all that time). The merge of the one before it is a project event: the Overview
      // reads the list again then.
      const waitingOn = chain.first.filter((n) => ownState.get(n) === "waiting_checks");
      if (row.merge.state === "queued" && waitingOn.length) {
        row.merge = {
          state: "waiting_checks",
          canMerge: false,
          sentence: mergesAfterSentence(row.number, chain.first, waitingOn),
          first: chain.first,
        };
        continue;
      }
      if (row.merge.state === "blocked" || !row.merge.canMerge) continue;
      if (chain.notAccepted) {
        row.merge = {
          ...row.merge,
          state: "blocked",
          canMerge: false,
          sentence: `${prName(row.number)} builds on "${chain.notAccepted}", which is not accepted yet: it can merge once that one is.`,
        };
        continue;
      }
      const stuck = chain.first
        .map((n) => rows.find((r) => r.number === n))
        .find((r) => r?.merge && r.merge.state === "blocked");
      if (stuck)
        row.merge = {
          ...row.merge,
          state: "blocked",
          canMerge: false,
          sentence: buildsOnSentence(row.number, stuck.number),
        };
    }
    for (const [url] of this.docs) if (!prs.some((p) => p.htmlUrl === url)) this.docs.delete(url);
    this.sayPressesLost(project.id, prs, rows);
    await this.attachPreview(project.id, prs, rows);
    this.keepDocsWaiting(
      project.id,
      rows
        .filter((r) => r.kind === "docs" && r.merge?.canMerge !== false)
        .map((r) => ({ number: r.number, url: r.url, title: r.title })),
    );
    const closed = (this.docsClosed.get(project.id) ?? []).filter(
      (c) => !prs.some((p) => p.number === c.number),
    );
    if (closed.length) this.docsClosed.set(project.id, closed);
    else this.docsClosed.delete(project.id);
    return {
      repository,
      waiting: rows,
      error: null,
      errorKind: null,
      mode: modeView,
      ...(closed.length ? { closed } : {}),
    };
  }

  /**
   * The project's preview on its pull request's row (merged-actions); a preview whose pull
   * request is no longer open (merged or closed on GitHub, and the watcher has not said so yet)
   * is removed now.
   */
  private async attachPreview(
    projectId: string,
    open: readonly PullRequestInfo[],
    rows: ProjectPullRequestView[],
  ): Promise<void> {
    const previews = this.deps.previews;
    if (!previews) return;
    const now = previews.previewOf(projectId);
    if (!now) return;
    if (!open.some((p) => p.number === now.number)) {
      await previews.dropPreview(projectId, now.number).catch((e: unknown) => {
        this.logger.warn("pull request preview not removed", { projectId, error: errorMessage(e) });
      });
      return;
    }
    const row = rows.find((r) => r.number === now.number);
    if (row)
      row.preview = {
        folder: now.folder,
        sentence: previewSentence(now.number, now.combined, now.base),
      };
  }

  /**
   * "Open this version" (merged-actions): the waiting pull request `number`'s files on this
   * computer, beside the project's copy and under its lock (`ProjectDocs.previewPullRequest`),
   * replacing the project's earlier preview. Only a pull request the Overview lists as waiting.
   */
  async preview(project: ProjectRow, number: number): Promise<PullRequestPreviewAnswer> {
    const refused = (sentence: string): PullRequestPreviewAnswer => ({
      state: "refused",
      sentence,
      folder: null,
      number,
    });
    const previews = this.deps.previews;
    if (!previews) return refused("Opening a pull request's version is not available here.");
    const repository = this.repositoryOf(project);
    const ref = repository ? parseRepoRef(repository.fullName) : null;
    if (!ref) return refused("This project has no repository.");
    const view = await this.view(project);
    if (view.error) return refused(view.error);
    // A cancelled task's open pull request (L3-github-10) does not wait to be merged either, nor
    // does a docs pull request that names no project (`listed`, L4i-left-2).
    if (
      !view.waiting.some(
        (r) =>
          r.number === number &&
          r.kind !== "cancelled" &&
          r.kind !== "listed" &&
          // w8-github-feed: another Forerunner's pull request is information only.
          r.kind !== "other",
      )
    )
      return refused(
        `${prName(number)} does not wait to be merged: it may be merged or closed already.`,
      );
    let pr: PullRequestInfo;
    try {
      pr = await this.deps.host.getPullRequest(ref, number);
    } catch (e) {
      this.logger.warn("pull request not read for its preview", {
        projectId: project.id,
        error: redact(errorMessage(e)).slice(0, 300),
      });
      // live-early fixup 2 (W8j-stf-sourcewords): GitHub's rate limit says so and when it lifts.
      const limited = githubLimitSentence(e, "its version was not opened", {
        ...(await this.zone()),
        use: "reads",
      });
      return refused(
        limited ?? "GitHub did not answer, so its version was not opened. Try again later.",
      );
    }
    try {
      const out = await previews.previewPullRequest(project, {
        number,
        headRef: pr.head.ref,
        headSha: pr.head.sha,
      });
      return {
        state: "ready",
        sentence: previewSentence(number, out.combined, out.base),
        folder: out.folder,
        number,
      };
    } catch (e) {
      this.logger.warn("pull request preview failed", {
        projectId: project.id,
        pr: number,
        error: redact(errorMessage(e)).slice(0, 300),
      });
      return refused(
        e instanceof ForerunnerError && e.code === "not_found"
          ? e.message
          : previewFailedSentence(number, e),
      );
    }
  }

  /**
   * The person pressed Merge on pull request `number` of `project`: answered at once (above).
   * `humanId` is the person; their click is the approval of each merge in the chain.
   * U-112 (W8j-mgsk-mergehang): the press counts for Quit from the press on (`merge_again`: until
   * its approval is written nothing records it, so quitting at once means pressing Merge again),
   * through its read of the pull requests on GitHub. Before, only the merge in the background
   * counted, so a Quit while GitHub was slow to list them ended at once and the Merge was lost
   * with no word.
   */
  async merge(
    project: ProjectRow,
    number: number,
    humanId: string,
  ): Promise<PullRequestMergeAnswer> {
    // U-112 fixup: pressed again, so the line of a press Quit cut goes (this one is answered).
    this.keepPressLost(project.id, { number, unanswered: false }, false);
    const counted = this.deps.whileMerging;
    const said = { unanswered: false };
    const press = async (): Promise<PullRequestMergeAnswer> => {
      // U-112 fixup (W8j-mgsk-mergehang): a press that ends without its approval while Quit waits
      // for it is answered to the window Quit hid: its row says so after the restart. Kept here,
      // inside the counted work, so before the process ends.
      try {
        const answer = await this.mergePressed(project, number, humanId, said);
        if (answer.state === "refused" && this.deps.closing?.())
          this.keepPressLost(project.id, { number, unanswered: said.unanswered });
        return answer;
      } catch (e) {
        if (this.deps.closing?.()) this.keepPressLost(project.id, { number, unanswered: false });
        throw e;
      }
    };
    return counted ? counted("merge_again", press) : press();
  }

  private async mergePressed(
    project: ProjectRow,
    number: number,
    humanId: string,
    said: { unanswered: boolean },
  ): Promise<PullRequestMergeAnswer> {
    const { merge, store } = this.deps;
    const refused = (sentence: string): PullRequestMergeAnswer => ({
      state: "refused",
      sentence,
      order: [],
    });
    if (!merge) return refused("Merging in the app is not available here: merge it on GitHub.");
    const { view, prs: listed } = await this.read(project);
    if (view.error) {
      said.unanswered = view.error === NOT_LISTED_UNANSWERED;
      return refused(view.error);
    }
    const row = view.waiting.find((r) => r.number === number);
    if (!row)
      return refused(
        `${prName(number)} does not wait to be merged: it may be merged or closed already.`,
      );
    // W15-05: a merge that waits for what is left in its task's folder takes the press (the
    // approval is kept and the merge goes on once the folder is clean) and answers with why it
    // waits; before, the row offered a bare Merge and the press answered "Merging #23." while
    // nothing could merge (live check 2, F4).
    // A row the branch's rules block is refused with the rule's words, folder or not (the review
    // of the fix: the folder's wait let the press past the rule, and kept its approval).
    const folderWait =
      row.kind === "task" && row.merge?.state !== "blocked"
        ? await this.folderWaitOf(row.taskId)
        : null;
    if (!row.merge?.canMerge && !folderWait)
      return refused(
        row.merge?.sentence ??
          (row.merge?.state === "waiting_checks" ||
          row.merge?.state === "merging" ||
          row.merge?.state === "queued"
            ? `${prName(number)} is being merged.`
            : `${prName(number)} cannot be merged here: merge it on GitHub.`),
      );
    if (AS_IS.some((k) => k === row.kind)) {
      // F18 (U-107, rounds 3 and 4): Forerunner's own docs pull request that clashes with the
      // default branch (GitHub's answer waited for while it is still "unknown"), or that adds a
      // doc a started task writes, is rebuilt on the default branch first (its head is
      // Forerunner's own last push: nobody's commit is dropped), then merged as below; one left
      // with nothing to add is closed, and the press says so.
      let rebuilt: string | null = null;
      const repair = row.kind === "docs" ? this.deps.docsRepair : undefined;
      const listedPr = listed.find((p) => p.number === number);
      const notRebuilt = (e: unknown): DocsRebuildDone => {
        this.logger.warn("docs pull request not rebuilt", {
          projectId: project.id,
          number,
          error: redact(errorMessage(e)).slice(0, 300),
        });
        return { outcome: "stopped", left: [] };
      };
      if (repair && listedPr && repair.own(project, listedPr)) {
        const done = await repair.beforeMerge(project, listedPr).catch(notRebuilt);
        if (done.outcome === "closed") {
          this.docs.delete(row.url);
          this.deps.changed?.(project.id);
          return {
            state: "closed",
            sentence: docsEmptyClosedSentence(number, listedPr.base.ref, done.left),
            order: [],
          };
        }
        if (done.outcome === "rebuilt") rebuilt = docsRebuiltSentence(number, listedPr.base.ref);
      }
      this.docs.set(row.url, { state: "merging", sentence: null });
      this.background(project.id, "merge_again", async () => {
        const input = {
          prUrl: row.url,
          projectId: project.id,
          agentId: this.deps.agentId ?? "",
          humanId,
        };
        let out = await merge.mergeAsIs(input);
        // F18 round 4: GitHub said the clash only at the merge itself (its reads still answered
        // "unknown"): Forerunner's own docs pull request is rebuilt once and merged again; only a
        // pull request it may not rebuild keeps the conflict's words.
        const pullRef = parsePullUrl(row.url);
        if (out.status === "conflict" && repair && pullRef) {
          const [fresh, now] = await Promise.all([
            this.deps.store.project.get(project.id),
            this.deps.host.getPullRequest(pullRef.repo, number).catch(() => null),
          ]);
          if (fresh && now?.state === "open" && repair.own(fresh, now)) {
            const done = await repair.rebuild(fresh, now).catch(notRebuilt);
            if (done.outcome === "closed") {
              this.docs.delete(row.url);
              this.closedByPress(project.id, {
                number,
                sentence: docsEmptyClosedSentence(number, now.base.ref, done.left),
              });
              return;
            }
            if (done.outcome === "rebuilt") out = await merge.mergeAsIs(input);
          }
        }
        if (out.status === "merged") {
          this.docs.delete(row.url);
          this.keepMergedAsIs(project.id, row);
          // merged-actions: the task's row reads "Taken out in #9", or its work is back.
          if (row.kind !== "docs") await this.deps.takeOuts?.merged(project.id, row.number);
        } else
          this.docs.set(row.url, {
            state: "left_to_you",
            // F18 round 5: nothing merges it once GitHub's checks pass (it has no task to retry).
            // Round 6: kept until the next press, so its words stay true once the checks end.
            sentence:
              out.status === "checks_pending" ? docsChecksRunningSentence(number) : out.sentence,
          });
      });
      return {
        state: "queued",
        sentence: rebuilt ?? `Merging ${prName(number)} as it is on GitHub now.`,
        order: [number],
      };
    }
    const order = [...(row.merge?.first ?? []), number];
    const chain: TaskRow[] = [];
    let asItIs = false;
    // W15-05: the first in the order whose merge waits for its task's folder says why.
    let waits: string | null = null;
    for (const n of order) {
      const r = view.waiting.find((w) => w.number === n);
      const task = r?.taskId ? await store.task.get(r.taskId) : undefined;
      if (!task) continue;
      const record = await store.mergeRecord.forTask(task.id);
      if (!record?.reviewed_head_sha) asItIs = true;
      // The folder looked at now, so a wait no poll has seen yet is said too.
      waits ??= (await merge.folderWaitNow?.(task)) ?? (record ? owedMergeWait(record) : null);
      chain.push(task);
    }
    // L3-github-1 (R-lock, ADR 0111 amended 2026-11-15): a task of the chain that builds on a
    // pull request no longer listed open and not merged on its record (closed on GitHub a moment
    // ago, or its task redone or cancelled) is checked now, as the session's merge checks its
    // branch: work that went away is taken out first, and a review that read it is void, so the
    // press answers with the record's sentence (one card says it too) and merges nothing. Before
    // (live check 3, G7) the press answered "Merging #48." and merged #46's closed work into main.
    // A check that rebuilt the branch (a dependency squash- or rebase-merged on GitHub a moment
    // ago: only what main has was dropped) pushed a new head and moved the record onto it; the
    // listing the head check below reads is from before that push, so that task is skipped there
    // (the check's own `settleRecord` judged the branch as GitHub had it: a commit the review did
    // not read leaves the record head_moved, refused here). Before (review of fix/l3-merge), the
    // head check took the check's own push for a commit pushed after the review and refused the
    // press with "changed after the review", the row lost its Merge, and B was never merged.
    const rebuiltNow = new Set<string>();
    // L4-github-124 (a): the pull requests the chain builds on that are no longer listed open.
    const gone = new Map<string, TaskRow>();
    let checkRefused: string | null = null;
    if (!waits && merge.checkBranchNow) {
      const open = new Set(
        view.waiting.flatMap((r) => (r.kind === "task" && r.taskId ? [r.taskId] : [])),
      );
      for (const task of chain) {
        const away = await this.goneUnder(task, open);
        if (!away.length) continue;
        for (const dep of away) gone.set(dep.id, dep);
        const before = (await store.mergeRecord.forTask(task.id))?.reviewed_head_sha ?? null;
        // The person's press is the attempt: a head moved since the review files its card.
        const checked = await merge.checkBranchNow(task, { pressed: true });
        if (checked.left) {
          checkRefused = checked.left.sentence;
          break;
        }
        const after = (await store.mergeRecord.forTask(task.id))?.reviewed_head_sha ?? null;
        if (after && after !== before) rebuiltNow.add(task.id);
        if (checked.owed) {
          const wait = await merge.folderWaitNow?.(task);
          if (wait) {
            waits = wait;
            continue;
          }
          checkRefused = notCheckedSentence(row.number);
          break;
        }
      }
    }
    // L4-github-124 (a) (fixup-l4-github-merge): each of them is read once now, after the
    // chain's own branch check (which rebuilt what the press merges), and one closed on GitHub
    // is settled as the watcher's report settles it: its Tasks row reads closed (or merged
    // through) right after the press, also when the press is refused. Before, it read "waiting
    // for you to merge" until the watcher's next poll. Read-only on GitHub.
    await this.settleClosedAtPress(project.id, [...gone.values()]);
    if (checkRefused) return refused(checkRefused);
    // L3-github-3: a head that moved on GitHub since the review (the Overview's read lists it)
    // is said at once, in the merge step's words, and nothing of the chain merges; one that keeps
    // the reviewed change (main merged in) is followed by the merge step as before. Before (live
    // check 3, G4) the press answered "Merging #40." and the refusal came about 4 s later.
    // L4-github-118 with L4-creds-22: each pull request of the chain is read once now, its
    // branch head included (GitHub updates the listing's head a moment after a push), and a
    // head that moved, a conflict or a check that failed since Forerunner's last look is refused
    // at once in the merge step's words (its record, row and one card settled); before, the
    // press answered "Merging #N." and the refusal came seconds later (live check 4, L4-l3-11).
    if (!waits && merge.headMovedNow)
      for (const task of chain) {
        if (rebuiltNow.has(task.id)) continue;
        const record = await store.mergeRecord.forTask(task.id);
        if (!record?.reviewed_head_sha) continue;
        const head = listed.find((p) => p.number === record.pr_number)?.head.sha ?? "";
        const moved = await merge.headMovedNow(task, head);
        if (moved) return refused(moved);
      }
    // The person's approval is on the records before the answer: a restart finishes them.
    const records = await merge.approveInOrder(chain, humanId);
    this.background(project.id, "merge", () => merge.mergeApproved(records, humanId));
    const names = andList(order.map(prName));
    return {
      state: "queued",
      sentence:
        waits ??
        (order.length > 1
          ? `Merging ${names} in order.`
          : asItIs
            ? `Merging ${names} as it is on GitHub now.`
            : `Merging ${names}.`),
      order,
    };
  }

  /**
   * L3-github-1: the tasks `task` builds on (directly or through others) whose pull request is
   * not listed open (`open`: the task rows of the view) and whose merge record does not say
   * merged: closed on GitHub, merged there and not read yet, or its task redone or cancelled.
   * Empty when it builds on none (L4-github-124 (a): the press reads each of them once).
   */
  private async goneUnder(task: TaskRow, open: ReadonlySet<string>): Promise<TaskRow[]> {
    const { store } = this.deps;
    const out: TaskRow[] = [];
    const seen = new Set<string>([task.id]);
    const stack = buildsOn(task);
    while (stack.length) {
      const id = stack.pop() as string;
      if (seen.has(id)) continue;
      seen.add(id);
      const dep = await store.task.get(id);
      if (!dep) continue;
      if (dep.pr_url && !open.has(dep.id)) {
        const record = await store.mergeRecord.forTask(dep.id);
        if (record?.state !== "merged" || record.pr_url !== dep.pr_url) out.push(dep);
        continue;
      }
      stack.push(...buildsOn(dep));
    }
    return out;
  }

  /**
   * L4-github-124 (a) (fixup-l4-github-merge): each task the pressed chain builds on whose pull
   * request is no longer listed open is read on GitHub once; one closed there without a merge
   * is settled now (`closedAtPress`: its record, row and merge cards, as the watcher's report
   * settles them). One still open (its task redone or cancelled) or merged on GitHub is left as
   * it is (the watcher's next poll reads a merge and tells its listeners once). Nothing is
   * written to GitHub; a read that fails leaves it to that poll.
   */
  private async settleClosedAtPress(projectId: string, deps: readonly TaskRow[]): Promise<void> {
    const settle = this.deps.closedAtPress;
    if (!settle) return;
    for (const dep of deps) {
      const parsed = dep.pr_url ? parsePullUrl(dep.pr_url) : null;
      if (!parsed) continue;
      try {
        const info = await this.deps.host.getPullRequest(parsed.repo, parsed.number);
        if (info.state === "open" || info.merged) continue;
        await settle(dep, info);
      } catch (e) {
        this.logger.warn("closed pull request not settled at the press", {
          projectId,
          pr: parsed.number,
          error: redact(errorMessage(e)).slice(0, 300),
        });
      }
    }
  }

  /** The person's time zone now, for a sentence that names when a GitHub limit lifts. */
  private async zone(): Promise<{ timeZone?: string }> {
    const zone = await this.deps.timeZone?.().catch(() => undefined);
    return zone ? { timeZone: zone } : {};
  }

  /** L4-github-130: the pull requests a Close runs for now, by `<project>#<number>`. */
  private readonly closing = new Set<string>();

  /**
   * L4-github-130 (the owner's decision of 2026-11-18, ADR 0105 point 4 amended 2026-11-24):
   * the person pressed Close on the Overview's "Cancelled, still open on GitHub" row. Only a row
   * the view lists now as a cancelled task's open pull request is closed: one PATCH with the
   * project's saved token (the host this view reads with) sets it closed on GitHub, which can
   * reopen it; its branch is never deleted and nothing else is written. Once GitHub answers,
   * the task's merge record says closed (`closedAtPress`, as the watcher's report settles a
   * close), so chat's facts and the Tasks row read it closed, and the row is gone from the view
   * (GitHub lists it closed). A refusal or a GitHub failure changes nothing and says so in one
   * sentence; the row stays. Forerunner still never closes a pull request by itself.
   */
  async close(project: ProjectRow, number: number): Promise<PullRequestCloseAnswer> {
    const refused = (sentence: string): PullRequestCloseAnswer => ({
      state: "refused",
      sentence,
      number,
    });
    const repository = this.repositoryOf(project);
    const ref = repository ? parseRepoRef(repository.fullName) : null;
    if (!ref) return refused("This project has no repository.");
    const key = `${project.id}#${number}`;
    if (this.closing.has(key))
      return refused(`#${number} is being closed now: the answer comes in a moment.`);
    this.closing.add(key);
    try {
      const view = await this.view(project);
      if (view.error) return refused(view.error);
      const row = view.waiting.find((r) => r.number === number);
      if (!row) return refused(closeNotOpenSentence(number));
      if (row.kind !== "cancelled" || !row.taskId)
        return refused(closeNotCancelledSentence(number));
      const task = await this.deps.store.task.get(row.taskId);
      if (task?.status !== "cancelled") return refused(closeNotCancelledSentence(number));
      let info: PullRequestInfo;
      try {
        info = await this.deps.host.updatePullRequest(ref, number, { state: "closed" });
      } catch (e) {
        this.logger.warn("pull request not closed", {
          projectId: project.id,
          pr: number,
          error: redact(errorMessage(e)).slice(0, 300),
        });
        // live-early fixup 2 (W8j-stf-sourcewords): GitHub's rate limit is its limit on
        // changes and when it lifts, never "GitHub did not answer".
        const limited = closeLimitedSentence(
          number,
          e,
          await this.deps.timeZone?.().catch(() => undefined),
        );
        if (limited) return refused(limited);
        const code = e instanceof ForerunnerError ? e.code : "";
        return refused(
          closeFailedSentence(
            number,
            code === "provider_auth"
              ? "refused_token"
              : code === "tool_not_allowed" || code === "not_found"
                ? "no_access"
                : "unreachable",
          ),
        );
      }
      this.logger.info("pull request closed on the person's press", {
        projectId: project.id,
        taskId: task.id,
        pr: number,
      });
      // Its record, row and cards as the watcher's report settles a close (no rebuild: what
      // built on the cancelled task was rebuilt when it was cancelled). A failure here is
      // logged: GitHub closed it, and the watcher's next poll records the close again.
      await this.deps
        .closedAtPress?.(task, info.state === "closed" ? info : { ...info, state: "closed" })
        .catch((e: unknown) => {
          this.logger.warn("closed pull request not recorded", {
            projectId: project.id,
            pr: number,
            error: errorMessage(e),
          });
        });
      return { state: "closed", sentence: pullRequestClosedSentence(number), number };
    } finally {
      this.closing.delete(key);
    }
  }

  /** W15-05: the sentence of a task's merge that waits for what is left in its folder, or null. */
  private async folderWaitOf(taskId: string | null): Promise<string | null> {
    if (!taskId) return null;
    const record = await this.deps.store.mergeRecord.forTask(taskId);
    return record ? owedMergeWait(record) : null;
  }

  /** U-112 fixup: the kept presses Quit cut, of a project (from disk after a restart). */
  private pressesLostOf(projectId: string): MergePressLost[] {
    const known = this.pressesLost.get(projectId);
    if (known) return known;
    const root = this.deps.projectsRoot;
    let kept: MergePressLost[] = [];
    const f = root ? join(root, projectId, MERGE_PRESS_LOST_FILE) : null;
    if (f && existsSync(f)) {
      try {
        const raw = JSON.parse(readFileSync(f, "utf8")) as { presses?: unknown };
        kept = (Array.isArray(raw.presses) ? raw.presses : []).flatMap((x: unknown) => {
          const o = x as Partial<MergePressLost> | null;
          return o && typeof o.number === "number"
            ? [{ number: o.number, unanswered: o.unanswered === true }]
            : [];
        });
      } catch {
        kept = [];
      }
    }
    this.pressesLost.set(projectId, kept);
    return kept;
  }

  /**
   * U-112 fixup: keeps (`keep`, the default) or drops the line of pull request `press.number`'s
   * press Quit cut; one small write, only when it changes.
   */
  private keepPressLost(projectId: string, press: MergePressLost, keep = true): void {
    const was = this.pressesLostOf(projectId);
    const rest = was.filter((p) => p.number !== press.number);
    if (!keep && rest.length === was.length) return;
    this.writePressesLost(projectId, keep ? [...rest, press] : rest);
  }

  private writePressesLost(projectId: string, presses: MergePressLost[]): void {
    this.pressesLost.set(projectId, presses);
    const root = this.deps.projectsRoot;
    if (!root) return;
    const f = join(root, projectId, MERGE_PRESS_LOST_FILE);
    try {
      if (!presses.length) {
        if (existsSync(f)) rmSync(f, { force: true });
        return;
      }
      mkdirSync(dirname(f), { recursive: true });
      const tmp = `${f}.tmp`;
      writeFileSync(tmp, `${JSON.stringify({ v: 1, presses })}\n`);
      renameSync(tmp, f);
    } catch (e) {
      this.logger.warn("a Merge Quit cut was not kept", { projectId, error: errorMessage(e) });
    }
  }

  /**
   * U-112 fixup: the line of a press Quit cut on its row while the row offers Merge (before any
   * sentence the row had); one no longer listed open (merged or closed) is dropped.
   */
  private sayPressesLost(
    projectId: string,
    open: readonly PullRequestInfo[],
    rows: ProjectPullRequestView[],
  ): void {
    const was = this.pressesLostOf(projectId);
    if (!was.length) return;
    const kept = was.filter((p) => open.some((pr) => pr.number === p.number));
    if (kept.length !== was.length) this.writePressesLost(projectId, kept);
    for (const row of rows) {
      const lost = kept.find((p) => p.number === row.number);
      if (!lost || !row.merge?.canMerge) continue;
      const line = mergePressLostSentence(lost.unanswered);
      row.merge = {
        ...row.merge,
        state: "left_to_you",
        sentence: row.merge.sentence ? `${line} ${row.merge.sentence}` : line,
      };
    }
  }

  /** F18 round 5: a docs pull request a Merge's background closed (`docsClosed`, the last 20). */
  private closedByPress(projectId: string, c: { number: number; sentence: string }): void {
    const kept = (this.docsClosed.get(projectId) ?? []).filter((x) => x.number !== c.number);
    this.docsClosed.set(projectId, [...kept, c].slice(-20));
  }

  /** Every merge started here has ended (tests, the daemon's close). */
  async idle(): Promise<void> {
    while (this.running.size) await Promise.allSettled([...this.running]);
  }

  private background(
    projectId: string,
    kind: "merge" | "merge_again",
    fn: () => Promise<unknown>,
  ): void {
    const counted = this.deps.whileMerging;
    const p: Promise<unknown> = (counted ? counted(kind, fn) : fn())
      .catch((e: unknown) => {
        this.logger.warn("merge in the app failed", { projectId, error: errorMessage(e) });
      })
      .finally(() => {
        this.running.delete(p);
        this.deps.changed?.(projectId);
      });
    this.running.add(p);
  }

  /**
   * The pull requests a task's builds on that are open and wait for a merge, in the order they
   * merge (theirs first), and the first dependency that is not accepted yet.
   */
  private chainOf(
    task: TaskRow,
    byId: ReadonlyMap<string, TaskRow>,
    rowOfTask: ReadonlyMap<string, ProjectPullRequestView>,
    seen = new Set<string>(),
  ): { first: number[]; notAccepted: string | null } {
    const first: number[] = [];
    let notAccepted: string | null = null;
    for (const id of buildsOn(task)) {
      if (seen.has(id)) continue;
      seen.add(id);
      const dep = byId.get(id);
      if (!dep) continue;
      if (dep.status !== "done" && dep.status !== "cancelled") {
        notAccepted ??= dep.title;
        continue;
      }
      const depRow = rowOfTask.get(dep.id);
      if (!depRow) continue;
      const inner = this.chainOf(dep, byId, rowOfTask, seen);
      notAccepted ??= inner.notAccepted;
      for (const n of [...inner.first, depRow.number]) if (!first.includes(n)) first.push(n);
    }
    return { first, notAccepted };
  }

  /**
   * What the repository's settings and each base branch's rules let Forerunner merge, read once
   * per view (ADR 0111 points 5 and 6): a sentence per pull request where they let it merge
   * nothing; nothing when they could not be read (the merge step reads them again).
   */
  private async rulesOf(
    ref: RepoRef,
    prs: readonly PullRequestInfo[],
  ): Promise<Map<string, (n: number) => string>> {
    const out = new Map<string, (n: number) => string>();
    if (!prs.length) return out;
    try {
      const repo = await this.deps.host.getRepo(ref);
      for (const base of new Set(prs.map((p) => p.base.ref))) {
        if (repo.allowMergeCommit === false) {
          out.set(
            base,
            (n) =>
              `This repository does not allow merge commits, and Forerunner merges only with one: merge ${prName(n)} on GitHub, or allow merge commits in its settings.`,
          );
          continue;
        }
        const rules = await this.deps.host.getBranchRules(ref, base);
        if (rulesBlock(rules, 0, base))
          out.set(base, (n) => rulesBlock(rules, n, base)?.sentence ?? "");
      }
    } catch (e) {
      this.logger.warn("branch rules not read", { error: errorMessage(e) });
    }
    return out;
  }
}

/** The view alone (`ProjectPullRequests.view`), for a caller without the merge. */
export async function projectPullRequests(
  deps: ProjectPullRequestsDeps,
  project: ProjectRow,
): Promise<ProjectPullRequestsView> {
  return new ProjectPullRequests(deps).view(project);
}
