import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import {
  AGENT_TEXT_MARKER,
  type GitHost,
  hasWriteAccess,
  type IssueCommentInfo,
  type IssueInfo,
  issueRefusalOf,
  type RepoRef,
  type RepoRole,
  readForerunnerMarker,
} from "@forerunner/capabilities";
import type { StatusIssueState } from "@forerunner/memory";
import {
  type Clock,
  errorMessage,
  ForerunnerError,
  join,
  log,
  safeSegment,
} from "@forerunner/platform";
import type { ProjectRow, StateStore, TaskRow } from "@forerunner/state";
import {
  type GithubUse,
  githubLimitOf,
  githubLimitWords,
  limitClause,
} from "../github-limit-words.ts";
import { scanForInjection } from "../injection/scan.ts";
import { handoffOf, keptOf } from "../session/budget-pause.ts";
import { clockTime } from "../session/credential-wait.ts";
import { extractPathHints, pathsOverlap } from "../session/peers.ts";
import { repositoryOfLink } from "../sources/locators.ts";
import { INSTALL_MARKER_FILE, parseInstallMarker } from "../sources/marker.ts";
import { markerNameOf } from "../sources/repository-use.ts";
import { isTogether, togetherOf, tookOverOf } from "../sources/repository-words.ts";
import { isClosedRecord } from "./merge-mode.ts";
import { syncedRepositoryOf } from "./project-folder.ts";
import {
  type BodyWriter,
  type ClaudeWaitLine,
  commentChangedUpdate,
  docsStatusNote,
  duplicateIssueLine,
  issueDeletedUpdate,
  type LastSessionLine,
  OLD_STATUS_PR_LINE,
  type ParsedWriterComment,
  type PausedLine,
  parseWriterComment,
  readStatusIssueKey,
  renderIssueBody,
  renderWriterComment,
  STATUS_ISSUE_LABEL,
  type StatusPlace,
  statusIssuePolicy,
  statusIssueTitle,
  statusPlaceSentence,
  type WaitingLine,
  WORKING_HOLD_MS,
  type WorkingLine,
} from "./status-board-words.ts";
import {
  type AnnouncedWork,
  type Announcer,
  cleanTitle,
  flaggedCommentUpdate,
  flaggedCommitUpdate,
  flaggedPullRequestUpdate,
  isFresh,
  isOtherForerunnerPr,
  linesFor,
  type MergedWork,
  matchAnnounced,
  notReadReason,
  parseAnnouncedLine,
  parseDoneLine,
  parseWipMessage,
  sameWorkMerged,
} from "./status-read.ts";

/**
 * The status issue (w8-status-write, ADR 0122; the owner's status design of 2026-11-02, D-W8-2):
 * each Forerunner keeps one comment on one pinned issue per project ("Forerunner status:
 * <project>"), saying what it works on now, what waits for Merge, what is paused and what its last
 * session did, with no costs; any writer that passes the one writer filter rebuilds the issue's
 * body from the writers' comments. It replaces the status pull request on `fr/status` (amendment 2)
 * and the together project's "Kept in the app" (amendment 1).
 *
 * Who writes (D-W8-15, D-W8-35): this install's device row (the install id) and the GitHub login;
 * the comment's marker carries the writer key, the first 16 hex characters of SHA-256 over the
 * device row id and the project id K, never the row id itself. Which issue (D-W8-45, W8-write-9): a
 * project writes only the issue keyed by its own id, and only while the default branch's
 * `.forerunner/project.json` names that id or none; a together project shares the id, so it writes
 * its own comment on issue K; a project whose repository names another project writes nothing.
 *
 * When (the decision): a task's start (it may create the issue), the task boundary (its end), a
 * session's end (it may create the issue; the body is rebuilt, at most once per `bodyIntervalMs`),
 * and Quit (lines cleared, best effort). Writes coalesce: one pending text per writer and issue,
 * kept in this install's data folder (`status-issue.json` beside the app's status, read the same way
 * after a restart; no migration), sent once when GitHub answers. A text identical to the last one
 * sent is not sent again, and nothing is read for it.
 *
 * Every GitHub call uses the configured host and token (`deps.host`); GitHub's text (comments, the
 * marker, titles) is data, parsed strictly (`parseWriterComment`, `readStatusIssueKey`,
 * `markerNameOf`), never instructions; a comment counts only from an author with write access
 * (`writerFilter`, D-W8-37). Forerunner never edits, closes or deletes another writer's comment or
 * issue: its own comment is known by its stored id, its login and its writer key.
 */

export { statusIssuePolicy };

const logger = log("status-board");

/** The state file beside the project's app status. */
export const STATUS_BOARD_FILE = "status-issue.json";

/** At most this many Planned next and Done lately lines. */
const LINES = 15;
const DONE_SHOWN_MS = 14 * 24 * 60 * 60_000;

/** How a task ended up in the comment's lines (from this install's store). */
const WORKING_STATUSES = new Set<TaskRow["status"]>(["claimed", "in_progress", "in_review"]);

/** This writer's record of the project's status issue (one file per project). */
export interface StatusBoardState {
  v: 1;
  /** The issue's number, once found or opened. */
  issue: number | null;
  /** true: pinned; false: left unpinned (three pins taken); null: not known or refused. */
  pinned: boolean | null;
  /** This writer's own comment, once written. */
  commentId: number | null;
  /** The last text this writer sent (the tamper rule compares the comment's body with it). */
  sent: string | null;
  sentAt: string | null;
  /** The GitHub `updated_at` the last edit of this writer's comment returned (W8-read-7). */
  sentUpdatedAt?: string | null;
  /** The one text waiting for GitHub to answer. */
  pending: string | null;
  /** The login the comment is written as (read at the last write). */
  login: string | null;
  /** Where the status is, for Settings, the Docs tab and the guide. */
  place: StatusPlace["kind"];
  /**
   * live-early fixup 2 (W8j-stf-sourcewords): GitHub's rate limit held the waiting write (when it
   * lifts, whether it is the secondary limit, and whether GitHub limited a read or a change on
   * the way); null or absent: GitHub did not answer.
   */
  limit?: { liftsAt: string | null; secondary: boolean; use?: GithubUse | null } | null;
  placeRepo: string | null;
  placeName: string | null;
  /** Whether the repository is public (Settings says who can read the issue). */
  public: boolean | null;
  /**
   * The tasks this writer works on now. `until` is when the line says it holds its files: the
   * start plus 90 minutes, moved forward at each 30-minute refresh while the task runs (W8b-left-4:
   * the reader holds a line only while its "until" has not passed, D-W8-38).
   */
  working: Record<string, { title: string; files: string[]; since: string; until?: string }>;
  lastSession: LastSessionLine | null;
  /** When the person was told, once each (W8-write-8). */
  told: { changed?: string; deleted?: string };
  bodyAt: string | null;
  /** The old status pull request of this project was looked for (W8-write-5). */
  oldPrChecked: boolean;
  /** W8b-left-7: a body rebuild waits on its interval (made at the next start if it stops). */
  bodyWanted?: boolean;
  /** The guide's status fact when this writer last looked (D-W8-44); null before. */
  guide: StatusIssueState | null;
  /**
   * w8-status-read: the last good read of the other writers' comments and of what was merged on
   * GitHub (W8-read-5: a read that fails says how old this one is, and the work still uses it).
   */
  lastRead: StoredStatusRead | null;
  /**
   * W8-read-4: the merged-since mark: the newest merge time the briefs of a finished session were
   * told; a brief names what was merged after it ("since your last session"). Null before any.
   */
  mergedMark: string | null;
  /** GitHub text the person was told reads like an instruction, once each (W8-read-1). */
  flagTold: string[];
  /**
   * W8-read-7: the GitHub time of this writer's own announcement of a task (the `updated_at` its
   * edit returned): compared, right after that edit, with the other writer's.
   */
  announcedAt: Record<string, string>;
  /** ADR 0137: what GitHub shows of each (its comment, title and files) since then. */
  announcedAs?: Record<string, string>;
  /** D-W8-7: a task here that shares some files with another writer's announcement. */
  headsUp: Record<string, { title: string; login: string; files: string[] }>;
  /** W8b-left-3: the session waits for its Claude credential (the Waiting for Claude line). */
  claudeWait: ClaudeWaitLine | null;
  /**
   * w8f-feed-tail (W8g-ghw2-lapsed): when the last read could not reach GitHub (it did not
   * answer, refused the read, or there is no GitHub key here for a project with a repository);
   * null once a read works. While it is set the runner keeps a task's same-work or needs-files
   * wait (`!read.ok`, W8f-left-3), so the screens say that wait too (`heldByOthersWhy`'s
   * `readFailed`), never "Ready". Kept in the file, so a restart keeps it.
   */
  lastReadFailed?: string | null;
  /**
   * fixup-w8h-github-work-rest (W8f-left-2): the tasks of this project the person redid here
   * (Redo of a done task, `markRedone`): they want the work done here, so another Forerunner's
   * merged pull request for the same work never holds them (`sameWorkMerged`), whatever reason
   * follows the Redo (the critic sends it back, Stop now, Try again, an Edit). Kept in the file,
   * so a restart keeps it; the newest 500.
   */
  redone?: string[];
}

/** w8-status-read: one read of the status issue and the merged pull requests, as kept. */
export interface StoredStatusRead {
  at: string;
  issue: number | null;
  /**
   * The other writers that passed the one writer filter (D-W8-37), newest comment each.
   * w8-github-feed: with the writer key, the comment's Last session line and its Waiting for
   * Claude line (GitHub text, cleaned; absent in a read kept before them).
   */
  writers: {
    login: string;
    agentName: string;
    seenAt: string;
    flagged: boolean;
    writer?: string;
    lastSession?: string | null;
    waitsForClaude?: string | null;
    /**
     * w8f-feed-tail (W8e-left-95): the comment's id, so its earlier Last session lines (its edit
     * history) can be read; absent in a read kept before it.
     */
    commentId?: number;
  }[];
  announced: AnnouncedWork[];
  merged: MergedWork[];
}

/** What a read gives (never throws): the read, or why it failed with the last good one. */
export interface StatusRead {
  /** The read reached GitHub now. */
  ok: boolean;
  /** Why it did not (words), when it did not. */
  reason: string | null;
  /** The read used: this one, or the last good one (null: none). */
  read: StoredStatusRead | null;
  /** The project has no repository or no GitHub key here: nothing to read. */
  none?: boolean;
}

function emptyState(): StatusBoardState {
  return {
    v: 1,
    issue: null,
    pinned: null,
    commentId: null,
    sent: null,
    sentAt: null,
    pending: null,
    login: null,
    place: "not_yet",
    placeRepo: null,
    placeName: null,
    public: null,
    working: {},
    lastSession: null,
    told: {},
    bodyAt: null,
    oldPrChecked: false,
    guide: null,
    lastRead: null,
    mergedMark: null,
    flagTold: [],
    announcedAt: {},
    headsUp: {},
    claudeWait: null,
  };
}

/** The writer key: 16 hex characters of SHA-256 over the device row id and K (D-W8-35). */
export function writerKeyOf(deviceId: string, key: string): string {
  return createHash("sha256").update(`${deviceId}\n${key}`).digest("hex").slice(0, 16);
}

/** A comment's body without the agent's mark the port adds, for comparing texts. */
export function withoutAgentMark(body: string): string {
  return body.replace(/\r\n?/g, "\n").split(AGENT_TEXT_MARKER).join("").trimEnd();
}

/**
 * The repository a project writes its status issue on, or null (a folder in any system's form,
 * no repository): the link read by the one rule (`repositoryOfLink`, U-115). A folder kept in step
 * with GitHub (ADR 0135) has it as its second link: two people may work on it as well (ADR 0137).
 */
export function statusRepoOf(project: Pick<ProjectRow, "repos">): RepoRef | null {
  return repositoryOfLink(project.repos[0]) ?? syncedRepositoryOf(project);
}

/**
 * The one writer filter (D-W8-37): a status comment counts as a writer's only when it carries a
 * valid marker for `key`, its header names the login that wrote it, and that login has write
 * access to the repository (write, maintain or admin; a refused read counts as none). The body
 * rebuild uses it here; w8-status-read's reader and w8-github-feed's block use the same function.
 */
export async function writerFilter(
  comment: Pick<IssueCommentInfo, "body" | "author">,
  key: string,
  roleOf: (login: string) => Promise<RepoRole>,
): Promise<ParsedWriterComment | null> {
  const parsed = parseWriterComment(comment.body);
  if (!parsed || parsed.key !== key) return null;
  if (parsed.login.toLowerCase() !== comment.author.toLowerCase()) return null;
  let role: RepoRole = "none";
  try {
    role = await roleOf(comment.author);
  } catch {
    role = "none";
  }
  return hasWriteAccess(role) ? parsed : null;
}

/** What the session runner tells the status board (event hooks only; nothing is awaited). */
export interface StatusBoardPort {
  taskStarted(
    projectId: string,
    task: Pick<TaskRow, "id" | "title" | "outcome" | "acceptance_criteria">,
  ): void;
  taskBoundary(projectId: string): void;
  sessionEnded(
    projectId: string,
    last: LastSessionLine,
    opts?: { claudeWait?: ClaudeWaitLine | null },
  ): void;
  /**
   * W8b-left-3 (W8-write-4): the session meets a Claude credential wait by the person's policy
   * (`wait` with the reset time, or `ask`), or the wait ended (null).
   */
  claudeWaiting?(projectId: string, wait: ClaudeWaitLine | null): void;
}

export interface StatusBoardDeps {
  store: StateStore;
  clock: Clock;
  /** The configured GitHub host, or null when no token is saved (nothing is written then). */
  host: () => Promise<GitHost | null>;
  /** This runtime's device row id (the install id), or null when it has none. */
  writerId: () => string | null;
  /** The person's agent's name, as the comment's header names it. */
  agentName: () => Promise<string>;
  /**
   * ADR 0137: whether a finished task's work, in a folder kept in step, is on GitHub's default
   * branch (`FolderGitHub.has`): a pull request or a question can still hold it back.
   */
  onGitHub?: (project: ProjectRow, taskId: string, files: readonly string[]) => boolean;
  /** `<projectsRoot>/<project id>/` holds the state file. */
  projectsRoot: string;
  /** Tell the person once (an Update): the agent and the person the line goes to. */
  tell?: (projectId: string, body: string) => Promise<void>;
  /** The status issue's state changed (the guide refreshes, D-W8-44). */
  onStateChange?: (projectId: string) => void;
  /** The body is rebuilt at most once per this many milliseconds (default 30 s). */
  bodyIntervalMs?: number;
  /** A write GitHub did not take is tried again after this many milliseconds (default 60 s). */
  retryMs?: number;
  /**
   * live-early fixup 2 (W8j-stf-sourcewords): the person's time zone now, for when GitHub's rate
   * limit lifts in the session log's "GitHub status not read" line.
   */
  timeZone?: () => Promise<string | undefined>;
  /** While a task runs, its lines are written again this often (default 30 minutes). */
  refreshMs?: number;
  /**
   * w8-status-read (W8-read-6): the head commit messages of the repository's `fr/` branches whose
   * subject is a work-in-progress commit's (another Forerunner's paused task pushed with "Push
   * unfinished work to GitHub"), read from this computer's copy after a fetch; read only, never
   * built on. Absent: a paused line's handoff is the comment's own.
   */
  wipNotes?: (project: ProjectRow) => Promise<{ branch: string; message: string }[]>;
  /**
   * fixup-w8-status-read (W8-read-7): how long the lower of two writers whose edits GitHub
   * stamped in the same second waits before it reads again (default 5 s,
   * `FORERUNNER_STATUS_SETTLE_MS`): long enough for the other writer to have read and withdrawn.
   */
  announceSettleMs?: number;
  /**
   * w8-github-feed (W8c-left-25): holds in `announceFirst`, tests only (absent in the app):
   * phase "edit" before this writer's Working on now edit, phase "read" before its read of the
   * other writers' lines (its own edit landed). The composed same-files race holds both homes
   * there, so both pass their pre-claim reads before either edit lands and GitHub's stamps
   * decide it, never the timing. `holdClaimReads` sets it on a running board.
   */
  claimReadHold?: (projectId: string, taskId: string, phase: "edit" | "read") => Promise<void>;
}

/** W8-read-7: the default wait of the lower writer in a same-second tie (see announceFirst). */
export const ANNOUNCE_SETTLE_MS = 5_000;

interface Wanted {
  /** The issue may be opened now (a task's start or a session's end). */
  create: boolean;
  /** The body is rebuilt. */
  body: boolean;
  /** Write even when the text did not change (the 30-minute refresh, a retry). */
  force: boolean;
  /** This write follows one a deleted comment or issue answered 404 (W8a-left-3): once only. */
  again?: boolean;
  /** W8b-left-7: the body is rebuilt now, whatever its interval (the daemon's start). */
  now?: boolean;
}

interface Slot {
  running: Promise<void> | null;
  wanted: Wanted | null;
}

export class StatusBoard implements StatusBoardPort {
  private readonly slots = new Map<string, Slot>();
  private readonly timers = new Map<string, () => void>();
  private closed = false;
  /** ADR 0137: the looks at what is planned that go on, and what the last one found. */
  private readonly looks = new Map<string, { again: boolean; done: Promise<void> }>();
  private readonly plansSaid = new Map<string, string>();
  /** Quit's close is under way: a body rebuild is made at once, not after its interval. */
  private closing = false;
  private loginCache: { login: string; at: number } | null = null;
  /**
   * w8f-feed-tail (W8e-left-95, W8f-left-22): a comment's revisions, read once per version of the
   * comment (its GitHub `updated_at`): the announcement time (`stampedFirst`, twice per
   * `announceFirst`) and the feed's session lines share one edits read.
   */
  private readonly revisionReads = new Map<
    string,
    { updatedAt: string; revisions: Promise<{ at: string; body: string }[] | null> }
  >();
  /** W8f-left-22: each comment's node id, from the last list read (`owner/name#id`). */
  private readonly commentNodes = new Map<string, string>();

  constructor(private readonly deps: StatusBoardDeps) {}

  /** W8c-left-25 (tests only): set or clear `claimReadHold` on this running board. */
  private claimReadHold: StatusBoardDeps["claimReadHold"] | null = null;
  holdClaimReads(hold: StatusBoardDeps["claimReadHold"] | null): void {
    this.claimReadHold = hold ?? null;
  }

  // ---------------------------------------------------------------------------------------
  // The runner's events
  // ---------------------------------------------------------------------------------------

  /** A task started (the runner's `task.started`): its Working on now line; may open the issue. */
  taskStarted(
    projectId: string,
    task: Pick<TaskRow, "id" | "title" | "outcome" | "acceptance_criteria">,
  ): void {
    if (this.closed) return;
    this.update(projectId, (s) => {
      const since = this.deps.clock.nowIso();
      s.working[task.id] = {
        title: task.title,
        files: filesOf(task),
        since: s.working[task.id]?.since ?? since,
        until:
          s.working[task.id]?.until ?? new Date(Date.parse(since) + WORKING_HOLD_MS).toISOString(),
      };
      // W8b-left-3: work goes on, so a wait for Claude is over.
      s.claudeWait = null;
    });
    this.schedule(projectId, { create: true, body: true, force: false });
  }

  /**
   * The task boundary (between tasks): a task that ended leaves Working on now. W8b-left-7: the
   * body (which lists every writer's Working on now line) is rebuilt too, within its interval.
   */
  taskBoundary(projectId: string): void {
    if (this.closed) return;
    this.schedule(projectId, { create: false, body: true, force: false });
  }

  /**
   * ADR 0137: tasks were planned, changed or cancelled: the other Forerunner is told what this
   * one means to do before it starts. The first task with a file opens the issue.
   */
  tasksChanged(projectId: string): void {
    const now = this.looks.get(projectId);
    if (now) now.again = true;
    if (now || this.closed) return;
    const look = { again: false, done: Promise.resolve() };
    this.looks.set(projectId, look);
    look.done = (async () => {
      do {
        look.again = false;
        await this.lookAtPlans(projectId);
      } while (look.again && !this.closed);
    })()
      .catch((e: unknown) =>
        logger.warn("planned tasks not read", { projectId, error: errorMessage(e) }),
      )
      .finally(() => this.looks.delete(projectId));
  }

  private async lookAtPlans(projectId: string): Promise<void> {
    const project = await this.deps.store.project.get(projectId);
    if (!project || project.status === "archived") return;
    if (!statusRepoOf(project) || !statusIssuePolicy(project).on) return;
    const { planned, done } = await this.facts(project, this.read(projectId));
    const said = JSON.stringify([planned, done]);
    const before = this.plansSaid.get(projectId);
    // After a restart nothing is known of what was said: a line that is not true any more goes.
    const never = this.read(projectId).sent === null;
    if (before === said || (before === undefined && !planned.length && never)) return;
    this.plansSaid.set(projectId, said);
    this.schedule(projectId, { create: planned.length > 0, body: true, force: false });
  }

  /**
   * ADR 0137: a folder kept in step with GitHub that nobody else works on, as far as is known:
   * its person asked for their files there, not for an issue about their tasks.
   */
  private alone(project: ProjectRow): boolean {
    return !!syncedRepositoryOf(project) && !isTogether(project);
  }

  /** ADR 0137: this install as the announcer of a task, for `linesFor`. */
  announcerOf(projectId: string, taskId: string): Announcer {
    return announcerIn(this.read(projectId), this.ownKey(projectId), taskId);
  }

  private ownKey(projectId: string): string {
    const device = this.deps.writerId();
    return device ? writerKeyOf(device, projectId) : "";
  }

  /**
   * A session ended: its Last session line, Working on now cleared; the body is rebuilt.
   * w8-github-feed (W8c-left-4): the Waiting for Claude line stays only when the session ended
   * waiting for its credential (`opts.claudeWait`); before, a wait that ended or was cancelled
   * kept 'waits until 22:40 UTC, then it goes on' on GitHub.
   */
  sessionEnded(
    projectId: string,
    last: LastSessionLine,
    opts: { claudeWait?: ClaudeWaitLine | null } = {},
  ): void {
    if (this.closed) return;
    this.update(projectId, (s) => {
      s.working = {};
      s.headsUp = {};
      s.claudeWait = opts.claudeWait ?? null;
      s.lastSession = {
        endedAt: last.endedAt,
        done: [...last.done],
        next: [...last.next],
      };
    });
    this.schedule(projectId, { create: true, body: true, force: false });
  }

  /**
   * W8d-left-13 (w8-feed-tail): a merge recorded outside a session (the person's Merge on the
   * Overview, its retry, the resume at the daemon's start, a merge seen on GitHub; all heard
   * through `merge.onMerged`): one comment write through the pending-write path, whose facts
   * (the merge record) drop its Waiting for Merge line, and the body after it. Before, the
   * comment said the pull request waits for Merge until the next session. Nothing is written
   * when the project's status issue is off (`write` reads the switch).
   */
  merged(projectId: string): void {
    if (this.closed) return;
    this.schedule(projectId, { create: false, body: true, force: false });
  }

  /** Send what waits for GitHub (after a restart, or when a screen asks where the status is). */
  resume(projectId: string): void {
    if (this.closed) return;
    const s = this.read(projectId);
    if (s.pending === null) return;
    const slot = this.slots.get(projectId);
    if (slot?.running) return;
    this.schedule(projectId, { create: false, body: true, force: true });
  }

  /**
   * Every project with a pending write: the daemon calls it once at its start (compose, the
   * install's one live process: `statusDaemon`), so a text Quit or a lost connection left waiting
   * goes out without a screen asking; GitHub still out, the retry timer sends it later.
   */
  async resumeAll(): Promise<void> {
    if (this.closed) return;
    const projects = await this.deps.store.project.list({}, { limit: 1000 }).catch(() => []);
    for (const p of projects) {
      this.resume(p.id);
      // W8b-left-7: a body rebuild that waited on its interval when the daemon stopped is made
      // now, with no screen open (the comments may say what the body does not).
      const s = this.read(p.id);
      if (s.bodyWanted && s.pending === null && !this.slots.get(p.id)?.running)
        this.schedule(p.id, { create: false, body: true, force: false, now: true });
    }
  }

  /** Waits until nothing is being written (tests, the daemon's close). */
  async settled(): Promise<void> {
    for (let i = 0; i < 20; i++) {
      await Promise.all([...this.looks.values()].map((l) => l.done));
      const running = [...this.slots.values()].map((s) => s.running).filter(Boolean);
      if (!running.length) return;
      await Promise.allSettled(running);
    }
  }

  /**
   * Quit (POST /shutdown) and the daemon's close: a project whose comment still says this install
   * works on something has those lines cleared, best effort, within `withinMs`; then nothing of the
   * writer runs (validation rule 4). A clear GitHub does not take waits as the pending text, which
   * the next start sends (`resumeAll`). `clearWorking: false` is a one-shot's close (an `fr`
   * command composed beside a running daemon): the daemon's lines are live, so they are left as
   * they are, in the record and on GitHub.
   */
  async close(opts: { withinMs?: number; clearWorking?: boolean } = {}): Promise<void> {
    if (this.closed) return;
    const withinMs = opts.withinMs ?? 5000;
    const projects =
      opts.clearWorking === false
        ? []
        : await this.deps.store.project.list({}, { limit: 1000 }).catch(() => []);
    for (const p of projects) {
      const s = this.read(p.id);
      // W8b-left-7: a body rebuild that waits on its interval (the session's end asked for one a
      // moment ago) is made now, within the close's window.
      if (Object.keys(s.working).length === 0) {
        if (s.bodyWanted)
          this.schedule(p.id, { create: false, body: true, force: false, now: true });
        continue;
      }
      this.update(p.id, (st) => {
        // A task only planned keeps since when it is announced: this app will go on with it.
        for (const id of Object.keys(st.working)) delete st.announcedAt[id];
        st.working = {};
        st.headsUp = {};
      });
      // W8b-left-7: the body is rebuilt with the cleared lines, within the close's window (its
      // 30-second interval does not hold while closing), so it no longer says this Forerunner
      // works on something it does not.
      this.schedule(p.id, { create: false, body: true, force: false, now: true });
    }
    this.closing = true;
    this.closed = true;
    for (const cancel of this.timers.values()) cancel();
    this.timers.clear();
    let timer: (() => void) | null = null;
    await Promise.race([
      this.settled(),
      new Promise<void>((resolve) => {
        timer = this.deps.clock.setTimeout(resolve, withinMs);
      }),
    ]);
    (timer as (() => void) | null)?.();
  }

  // ---------------------------------------------------------------------------------------
  // What the screens and the guide read
  // ---------------------------------------------------------------------------------------

  /** Where the project's status is now, from this install's record (no GitHub call). */
  place(project: ProjectRow): StatusPlace {
    const repo = statusRepoOf(project);
    if (!repo) return { kind: "none" };
    if (!statusIssuePolicy(project).on) return { kind: "switched_off", projectName: project.name };
    const s = this.read(project.id);
    const repoName = `${repo.owner}/${repo.name}`;
    switch (s.place) {
      case "issues_off":
        return { kind: "issues_off", repo: s.placeRepo ?? repoName };
      case "no_permission":
        return { kind: "no_permission", repo: s.placeRepo ?? repoName };
      case "other_project":
        return {
          kind: "other_project",
          repo: s.placeRepo ?? repoName,
          projectName: s.placeName,
          // W8b-left-8: a project that took the repository over waits for its own marker.
          ...(tookOverOf(project) ? { tookOver: true } : {}),
        };
      case "closed":
        return s.issue ? { kind: "closed", issue: s.issue } : { kind: "not_yet" };
      case "waiting":
        return { kind: "waiting", lastAt: s.sentAt, ...(s.limit ? { limit: s.limit } : {}) };
      case "on":
        return s.issue
          ? { kind: "on", issue: s.issue, pinned: s.pinned, lastAt: s.sentAt }
          : { kind: "not_yet" };
      default:
        if (this.alone(project)) return { kind: "not_yet", alone: true };
        return s.pending !== null ? { kind: "waiting", lastAt: s.sentAt } : { kind: "not_yet" };
    }
  }

  /**
   * The words the screens show for the project (W8-write-7): Settings' sentence under the
   * switch, the Docs tab's Status note, and whether the repository is public. Times in the
   * person's zone. Asking also sends a write that waits for GitHub (`resume`).
   */
  words(
    project: ProjectRow,
    timezone: string | undefined,
  ): {
    sentence: string | null;
    docsNote: string | null;
    public: boolean | null;
    /** W8e-left-78 (b): the status issue's number while it is the project's place, else null. */
    issue: number | null;
  } {
    const place = this.place(project);
    if (place.kind === "none") return { sentence: null, docsNote: null, public: null, issue: null };
    this.resume(project.id);
    const last =
      (place.kind === "waiting" || place.kind === "on") && place.lastAt
        ? clockTime(place.lastAt, timezone, this.deps.clock.now())
        : null;
    // live-early fixup 2 (W8j-stf-sourcewords): a write GitHub's rate limit held says so and
    // when the limit lifts, in the person's zone; a status write is a change on GitHub.
    const limit =
      place.kind === "waiting" && place.limit
        ? limitClause({ ...place.limit, use: place.limit.use ?? null }, "changes", timezone)
        : null;
    return {
      sentence: statusPlaceSentence(place, last, limit),
      docsNote: docsStatusNote(place, last, limit),
      public: this.isPublic(project.id),
      issue: place.kind === "on" ? place.issue : null,
    };
  }

  /** The person's time zone now (live-early fixup 2), or undefined (the computer's own zone). */
  private async zoneNow(): Promise<string | undefined> {
    return (await this.deps.timeZone?.().catch(() => undefined)) ?? undefined;
  }

  /** Whether the repository is public (null: not known yet). */
  isPublic(projectId: string): boolean | null {
    return this.read(projectId).public;
  }

  /**
   * The guide's fact (D-W8-44; w8-repo-guide's `guideStatusIssueState`): on, switched off in
   * Settings, or issues turned off on the repository. Never the issue's number.
   */
  guideState(project: Pick<ProjectRow, "id" | "settings">): StatusIssueState {
    if (!statusIssuePolicy(project).on) return "switched_off";
    return this.read(project.id).place === "issues_off" ? "issues_off" : "on";
  }

  // ---------------------------------------------------------------------------------------
  // The reader (w8-status-read, W8-read-1): what another Forerunner announces, what was merged
  // ---------------------------------------------------------------------------------------

  /**
   * Reads the project's open status issue and its merged pull requests (W8-read-1, -4): every
   * comment that passes the one writer filter (D-W8-37) but this writer's own (its writer key and
   * login) gives its announced lines, parsed strictly, each with its comment's GitHub
   * `updated_at` (D-W8-38: GitHub's time, never the writer's text); every pull request of the
   * project another Forerunner opened and merged gives its title and the files its title, outcome
   * and criteria name. Only the open issue is read (a closed duplicate is left out). Reads only,
   * with the configured host and token: nothing is written, no model is called. A read that
   * fails never throws: it says why, with the last good read (kept in the record, also across a
   * restart). GitHub text that reads like an instruction is said to the person once, as data.
   */
  async readBoard(project: ProjectRow, opts: { wip?: boolean } = {}): Promise<StatusRead> {
    const repo = statusRepoOf(project);
    const host = repo ? await this.deps.host().catch(() => null) : null;
    const last = this.read(project.id).lastRead;
    if (!repo || !host) {
      // W8g-ghw2-lapsed: a repository and no GitHub key here is a read that cannot be made: the
      // runner keeps its waits then too (`read.ok` is false).
      if (repo) this.markReadFailed(project.id, true);
      return { ok: false, reason: null, read: last, none: true };
    }
    try {
      const login = await this.login(host);
      const deviceId = this.deps.writerId();
      const own = deviceId ? writerKeyOf(deviceId, project.id) : null;
      // w8f-feed-tail (W8e-left-62): one role reader for the whole read (the issue's lookup, the
      // writer filter and the open pull requests' lines): one permission read per login. Before,
      // each built its own, and every writer's permission was read up to three times per read.
      const role = this.roles(host, repo, login);
      // fixup-w8f-feed-tail (W8e-left-60's sibling): a line of this install's own login is the
      // person's other computer's work (D-W8-15: two installs of one login are two writers);
      // marked here, from GitHub's author field and the token's own login (never from GitHub
      // text), so every screen of this install says "your other computer", never "ada's".
      const yours = (author: string) => author.toLowerCase() === login.toLowerCase();
      const issue = await this.findIssue(project, repo, host, login, role);
      const writers: StoredStatusRead["writers"] = [];
      const announced: AnnouncedWork[] = [];
      const flags: { key: string; body: string }[] = [];
      const done: MergedWork[] = [];
      if (issue) {
        const read = await host.listIssueComments(repo, issue.number);
        for (const c of read.comments)
          if (c.nodeId) this.commentNodes.set(`${repo.owner}/${repo.name}#${c.id}`, c.nodeId);
        const seen = new Set<string>();
        // Newest first: one comment per writer (its login and writer key), the newest.
        for (const c of [...read.comments].sort((a, b) => b.id - a.id)) {
          const parsed = await writerFilter(c, project.id, role);
          if (!parsed) continue;
          if (own && parsed.writer === own && c.author.toLowerCase() === login.toLowerCase())
            continue;
          const k = `${c.author.toLowerCase()}:${parsed.writer}`;
          if (seen.has(k)) continue;
          seen.add(k);
          const text = withoutAgentMark(c.body);
          const flagged = scanForInjection(text, "issue_comment").suspicious;
          writers.push({
            login: c.author,
            agentName: cleanTitle(parsed.agentName, 60),
            seenAt: c.updatedAt,
            flagged,
            writer: parsed.writer,
            lastSession: parsed.lastSession ? parsed.lastSession.slice(0, 400) : null,
            waitsForClaude: parsed.claude[0] ? cleanTitle(parsed.claude[0], 120) : null,
            commentId: c.id,
          });
          for (const kind of ["working", "planned", "waiting", "paused"] as const)
            for (const l of parsed[kind]) {
              const line = parseAnnouncedLine(kind, l, c.author, c.updatedAt);
              if (line)
                announced.push({
                  ...line,
                  writer: parsed.writer,
                  flagged: line.flagged,
                  commentId: c.id,
                  ...(yours(c.author) ? { yours: true } : {}),
                });
            }
          for (const l of parsed.done) {
            const line = parseDoneLine(l, c.author, c.updatedAt);
            if (line) done.push(line);
          }
          if (flagged)
            flags.push({
              key: `comment:${c.id}@${c.updatedAt}`,
              body: flaggedCommentUpdate(c.author, issue.number, yours(c.author)),
            });
        }
      }
      const plans = announced.filter((l) => l.kind === "planned");
      for (const [i, l] of (await this.stampedFirst(project, plans)).entries())
        (plans[i] as AnnouncedWork).firstAt = l.seenAt;
      // W8-read-6: a paused line's handoff from its work-in-progress commit on GitHub, when its
      // writer pushed it (read at the session's start and before a plan; reused before a task).
      await this.withWipHandoffs(project, announced, last, flags, opts.wip === true);
      // w8-github-feed (W8-feed-3): the other writers' open pull requests of the project feed the
      // overlap check and the 'On GitHub' block as Waiting for Merge lines (a heads-up only).
      const open: AnnouncedWork[] = [];
      // w8h-github-work-rest (W8f-left-2): a merged pull request of this install's own login is
      // the person's other computer's (its author field and the token's login, as above).
      const pulls = await this.readMerged(project, repo, host, {
        logins: new Set(writers.map((w) => w.login.toLowerCase())),
        lines: open,
        roleOf: role,
        ownLogin: login,
      });
      const merged = [...pulls, ...done]
        .map((m) => (m.login && yours(m.login) ? { ...m, yours: true } : m))
        .sort((a, b) => b.mergedAt.localeCompare(a.mergedAt));
      for (const line of open) {
        const known = announced.find((a) => a.kind === "waiting" && a.number === line.number);
        if (known) known.url = line.url;
        else announced.push(yours(line.login) ? { ...line, yours: true } : line);
      }
      // A Waiting for Merge line whose pull request GitHub already merged is merged work, said
      // once (the other writer's comment catches up at its next write).
      const mergedNumbers = new Set(merged.map((m) => m.number));
      for (let i = announced.length - 1; i >= 0; i--) {
        const l = announced[i];
        if (l?.kind === "waiting" && l.number !== undefined && mergedNumbers.has(l.number))
          announced.splice(i, 1);
      }
      for (const m of merged)
        if (m.flagged && m.number)
          flags.push({ key: `pr:${m.number}`, body: flaggedPullRequestUpdate(m.number) });
      const stored: StoredStatusRead = {
        at: this.deps.clock.nowIso(),
        issue: issue?.number ?? null,
        writers,
        announced,
        merged,
      };
      this.update(project.id, (s) => {
        s.lastRead = stored;
        s.lastReadFailed = null;
        // w8f-feed-tail (W8e-left-60): this install's login, known from its first read (before,
        // from its first write only): the feed and the pull request rows tell the person's
        // other computer (the same login) from another person's Forerunner.
        if (!s.login) s.login = login;
      });
      await this.tellFlagged(project.id, flags);
      // ADR 0137: the one who joined opens the issue; the other one's comment joins it here.
      const meets = syncedRepositoryOf(project) && (isTogether(project) || writers.length > 0);
      if (meets && this.read(project.id).place === "not_yet")
        this.schedule(project.id, { create: true, body: true, force: false });
      return { ok: true, reason: null, read: stored };
    } catch (e) {
      logger.info("status issue not read", { projectId: project.id, error: errorMessage(e) });
      this.markReadFailed(project.id, true);
      // live-early fixup 2 (W8j-stf-sourcewords): GitHub's rate limit says when it lifts.
      const limit = githubLimitWords(e, await this.zoneNow(), "reads");
      return { ok: false, reason: limit ?? notReadReason(issueRefusalOf(e)), read: last };
    }
  }

  /**
   * w8f-feed-tail (W8g-ghw2-lapsed): whether the last read of the project's status could not
   * reach GitHub (kept in the file until a read works).
   */
  lastReadFailed(projectId: string): boolean {
    return !!this.read(projectId).lastReadFailed;
  }

  private markReadFailed(projectId: string, failed: boolean): void {
    const now = this.read(projectId).lastReadFailed ?? null;
    if (failed ? now !== null : now === null) return;
    this.update(projectId, (s) => {
      s.lastReadFailed = failed ? this.deps.clock.nowIso() : null;
    });
  }

  /**
   * W8-read-6 (amendments 4 and 10): another Forerunner's paused task pushed with its work in
   * progress has its handoff in the commit's message ("Where I stopped:", "Left to do:",
   * `workInProgressMessage`): quoted for its Paused line, as data (the scan flags what reads like
   * an instruction, and the person is told once). This install's own branches are left out.
   */
  private async withWipHandoffs(
    project: ProjectRow,
    announced: AnnouncedWork[],
    last: StoredStatusRead | null,
    flags: { key: string; body: string }[],
    readNow: boolean,
  ): Promise<void> {
    const paused = announced.filter((l) => l.kind === "paused");
    if (!paused.length) return;
    let notes: { title: string; done: string | null; left: string[]; flagged: boolean }[] = [];
    if (readNow && this.deps.wipNotes) {
      const tasks = await this.deps.store.task.list({ project_id: project.id }, { limit: 2000 });
      const own = new Set(tasks.map((t) => t.branch).filter(Boolean));
      const raw = await this.deps.wipNotes(project).catch(() => []);
      notes = raw
        .filter((n) => !own.has(n.branch.replace(/^origin\//, "")))
        .map((n) => parseWipMessage(n.message))
        .filter((n): n is NonNullable<typeof n> => n !== null);
    } else {
      notes = (last?.announced ?? [])
        .filter((l) => l.kind === "paused" && l.fromCommit)
        .map((l) => ({
          title: l.title,
          done: l.done ?? null,
          left: l.left ?? [],
          flagged: l.flagged,
        }));
    }
    for (const line of paused) {
      const note = notes.find((n) => n.title.toLowerCase() === line.title.toLowerCase());
      if (!note) continue;
      line.done = note.done;
      line.left = note.left;
      line.fromCommit = true;
      if (note.flagged) {
        line.flagged = true;
        flags.push({
          key: `wip:${line.login}:${line.title}`,
          body: flaggedCommitUpdate(line.login, line.yours === true),
        });
      }
    }
  }

  /** The project's open status issue, read only (never opened here): null when there is none. */
  private async findIssue(
    project: ProjectRow,
    repo: RepoRef,
    host: GitHost,
    login: string,
    role: (login: string) => Promise<RepoRole> = this.roles(host, repo, login),
  ): Promise<IssueInfo | null> {
    const stored = this.read(project.id).issue;
    if (stored) {
      const known = await host.getIssue(repo, stored).catch((e: unknown) => {
        if (issueRefusalOf(e) === "missing") return null;
        throw e;
      });
      if (
        known &&
        !known.isPullRequest &&
        known.state === "open" &&
        readStatusIssueKey(known.body) === project.id
      )
        return known;
    }
    return this.lowestIssue(project, repo, host, role);
  }

  /**
   * The project's pull requests another Forerunner opened and merged (W8-read-4; D-W8-27: only
   * pull requests carrying the project's task mark; a push straight to the default branch is not
   * seen): newest first, this install's own task rows' left out (they are its own tasks).
   *
   * fixup-w8h-github-work-rest (W8f-left-2): a task's own earlier pull request is left out too:
   * one whose mark names a task of this install and whose author is this install's own login
   * (GitHub's author field and the token's login, never the mark alone, so a copied mark never
   * hides another person's merge). Before, only each task's current branch and pull request were
   * left out, and a Redo moves both to a fresh branch: the task's own merged pull request then
   * read as "your other computer's", which held the redo as done.
   */
  private async readMerged(
    project: ProjectRow,
    repo: RepoRef,
    host: GitHost,
    open?: {
      logins: Set<string>;
      lines: AnnouncedWork[];
      roleOf: (login: string) => Promise<RepoRole>;
      /** This install's own GitHub login (the token's). */
      ownLogin?: string;
    },
  ): Promise<MergedWork[]> {
    const prs = await host.listPullRequests(repo, { state: "all", sort: "updated" });
    const tasks = await this.deps.store.task.list({ project_id: project.id }, { limit: 2000 });
    const branches = new Set(tasks.map((t) => t.branch).filter(Boolean));
    const urls = new Set(tasks.map((t) => t.pr_url).filter(Boolean));
    const ids = new Set(tasks.map((t) => t.id.toLowerCase()));
    const own = open?.ownLogin?.toLowerCase() || null;
    const out: MergedWork[] = [];
    for (const pr of prs) {
      const mark = readForerunnerMarker(pr.body ?? "");
      if (mark?.project?.toLowerCase() !== project.id.toLowerCase() || !mark.task) continue;
      if (branches.has(pr.head.ref) || urls.has(pr.htmlUrl)) continue;
      if (own && (pr.authorLogin ?? "").toLowerCase() === own && ids.has(mark.task.toLowerCase()))
        continue;
      if (!pr.merged) {
        // w8-github-feed (W8-feed-3): an open one of a writer of the issue (D-W8-37) waits for
        // its person's Merge; its files are what its title and first paragraph name. W8d-left-2:
        // only by the one rule the Overview's listing uses (its author has write access by
        // getRepoPermission; a fork or a NONE author is dropped first, and nothing grants).
        const author = (pr.authorLogin ?? "").toLowerCase();
        if (
          open &&
          pr.state === "open" &&
          author &&
          open.logins.has(author) &&
          (await isOtherForerunnerPr(project, pr, repo, open.roleOf))
        ) {
          const first = (pr.body ?? "").replace(/\r\n?/g, "\n").split("\n\n")[0] ?? "";
          open.lines.push({
            login: pr.authorLogin as string,
            kind: "waiting",
            title: cleanTitle(pr.title) || "a pull request",
            files: filesOf({
              title: `${pr.title}\n${first}`,
              outcome: "",
              acceptance_criteria: [],
            }),
            seenAt: pr.updatedAt ?? this.deps.clock.nowIso(),
            until: null,
            number: pr.number,
            flagged: scanForInjection(pr.title, "issue_comment").suspicious,
            fromPullRequest: true,
            url: pr.htmlUrl,
          });
        }
        continue;
      }
      // The files the task named (its title, outcome and criteria: the pull request's title, its
      // first paragraph and its criteria), as its Working on now line named them; never the report.
      const blocks = (pr.body ?? "").replace(/\r\n?/g, "\n").split("\n\n");
      const named = [
        pr.title,
        blocks[0] ?? "",
        ...blocks.filter((b) => b.startsWith("Acceptance criteria:")),
      ];
      out.push({
        number: pr.number,
        title: cleanTitle(pr.title) || "a pull request",
        files: filesOf({ title: named.join("\n"), outcome: "", acceptance_criteria: [] }),
        mergedAt: pr.mergedAt ?? pr.updatedAt ?? this.deps.clock.nowIso(),
        login: pr.authorLogin ?? null,
        flagged: scanForInjection(pr.title, "issue_comment").suspicious,
      });
    }
    return out.sort((a, b) => b.mergedAt.localeCompare(a.mergedAt));
  }

  /** The person is told once about each piece of GitHub text that reads like an instruction. */
  private async tellFlagged(projectId: string, flags: { key: string; body: string }[]) {
    const told = new Set(this.read(projectId).flagTold);
    for (const f of flags) {
      if (told.has(f.key)) continue;
      told.add(f.key);
      this.update(projectId, (s) => {
        s.flagTold = [...s.flagTold, f.key].slice(-200);
      });
      await this.deps.tell?.(projectId, f.body).catch(() => undefined);
    }
  }

  /**
   * W8-read-4: what was merged on GitHub after the merged-since mark (what this install's last
   * finished session was told), from a read.
   */
  mergedSince(projectId: string, read: StoredStatusRead | null): MergedWork[] {
    const mark = this.read(projectId).mergedMark;
    return (read?.merged ?? []).filter((m) => !mark || m.mergedAt > mark);
  }

  /**
   * W8-read-4: a session ended that told its briefs what was merged up to `upTo`: the mark moves
   * there (never back), so the next session names only what was merged after it.
   */
  markMergedSeen(projectId: string, upTo: string | null): void {
    if (!upTo) return;
    this.update(projectId, (s) => {
      if (!s.mergedMark || upTo > s.mergedMark) s.mergedMark = upTo;
    });
  }

  /**
   * W8-read-7 (brief question 4's default, D-W8-8): this writer announces a task it claimed (its
   * Working on now line, written now and waited for) and compares the GitHub time its own edit
   * returned with the other writers' fresh lines on every file of the task: the announcement
   * GitHub stamped earlier keeps the work, never the comment's created time. Returns the other
   * writer's line when that writer keeps it (this writer's line is then taken back, and nothing
   * was done), else null. Any failure (GitHub out, the switch off, no comment written) returns
   * null: it never blocks.
   *
   * fixup-w8-status-read: GitHub stamps an edit to the second, so two edits can carry the same
   * time, and the home that read first may not have seen the other's edit and kept the work. With
   * the one call each home makes per claim, exactly one keeps it: the higher writer (login, then
   * writer key) that sees the other's line with its own time stops at once; the lower one waits a
   * few seconds (`announceSettleMs`) and reads again: the other's line still there means the other
   * read first and kept it, so this one stops; gone means the other stopped, so this one keeps it.
   */
  async announceFirst(
    project: ProjectRow,
    task: Pick<TaskRow, "id" | "title" | "outcome" | "acceptance_criteria">,
  ): Promise<AnnouncedWork | null> {
    if (this.closed || !statusRepoOf(project) || !statusIssuePolicy(project).on) return null;
    await (this.claimReadHold ?? this.deps.claimReadHold)?.(project.id, task.id, "edit");
    if (this.closed) return null;
    this.update(project.id, (s) => {
      const since = this.deps.clock.nowIso();
      s.working[task.id] = {
        title: task.title,
        files: filesOf(task),
        since: s.working[task.id]?.since ?? since,
        until:
          s.working[task.id]?.until ??
          new Date(this.deps.clock.now() + WORKING_HOLD_MS).toISOString(),
      };
    });
    this.schedule(project.id, { create: true, body: true, force: false });
    await this.slots.get(project.id)?.running;
    const s = this.read(project.id);
    if (s.place !== "on" || !s.sentUpdatedAt) return null;
    const mine = s.announcedAt[task.id] ?? s.sentUpdatedAt;
    this.update(project.id, (st) => {
      st.announcedAt[task.id] = mine;
    });
    const files = filesOf(task);
    if (!files.length) return null;
    const me = (s.login ?? "").toLowerCase();
    const writer = this.deps.writerId();
    const myKey = writer ? writerKeyOf(writer, project.id) : "";
    const sameWriter = (a: AnnouncedWork, b: AnnouncedWork) =>
      a.login.toLowerCase() === b.login.toLowerCase() && (a.writer ?? "") === (b.writer ?? "");
    const covering = (read: StatusRead): AnnouncedWork[] => {
      const now = this.deps.clock.now();
      return (read.read?.announced ?? []).filter(
        (line) =>
          (line.kind === "working" || line.kind === "planned") &&
          isFresh(line, now) &&
          !(line.login.toLowerCase() === me && (line.writer ?? "") === myKey) &&
          files.every((f) => line.files.some((g) => pathsOverlap(f, g))),
      );
    };
    const giveUp = async (line: AnnouncedWork) => {
      this.withdraw(project.id, task.id);
      await this.slots.get(project.id)?.running;
      return line;
    };
    // W8c-left-25: the composed same-files race holds this read until both homes' edits landed.
    await (this.claimReadHold ?? this.deps.claimReadHold)?.(project.id, task.id, "read");
    if (this.closed) return null;
    const read = await this.readBoard(project);
    if (!read.ok) return null;
    const lines = await this.stampedFirst(project, covering(read));
    const earlier = lines.find((line) => line.seenAt < mine);
    if (earlier) return giveUp(earlier);
    // A plan of the same second stops nobody who comes first: its own announcer gives way.
    const ties = lines.filter((line) => line.seenAt === mine);
    const lower = ties.find(
      (line) =>
        line.login.toLowerCase() < me ||
        (line.login.toLowerCase() === me && (line.writer ?? "") < myKey),
    );
    if (lower) return giveUp(lower);
    if (ties.every((line) => line.kind === "planned")) return null;
    // This writer is the lower of a same-second tie: the other stops when it saw this line; when
    // it read before this edit landed, it kept the work, and its line is still there.
    await this.deps.clock.sleep(this.deps.announceSettleMs ?? ANNOUNCE_SETTLE_MS);
    if (this.closed) return null;
    const again = await this.readBoard(project);
    if (!again.ok) return null;
    const after = await this.stampedFirst(project, covering(again));
    const kept =
      after.find((line) => ties.some((t) => sameWriter(t, line))) ??
      after.find((line) => line.seenAt < mine);
    return kept ? giveUp(kept) : null;
  }

  /**
   * w8f-feed-nc (W8e-left-5, D-W8-8, D-W8-38): the other writers' covering Working on now lines,
   * each dated by the time GitHub stamped the first revision of its comment that carried it in
   * the latest unbroken run of revisions carrying it (the comment's edit history; a line taken
   * back and announced again dates from its new run), never by the comment's last edit (another of that writer's tasks
   * starting moves it) nor by any time the writer wrote. Before, Ada's line read at her
   * comment's later edit lost to Bob's later announcement, while Ada kept the work by her own
   * stamp: both worked on the same file. A host without the history, or a failed read, keeps
   * the comment's time (as before).
   */
  private async stampedFirst(
    project: ProjectRow,
    lines: AnnouncedWork[],
  ): Promise<AnnouncedWork[]> {
    const repo = statusRepoOf(project);
    if (!lines.length || !repo) return lines;
    const host = await this.deps.host().catch(() => null);
    if (!host?.listIssueCommentEdits) return lines;
    return Promise.all(
      lines.map(async (line) => {
        if (line.commentId === undefined) return line;
        // W8f-left-22: one edits read per version of the comment (kept by its updated_at).
        const revisions = this.revisionsOf(host, repo, line.commentId, line.seenAt);
        const carries = (r: { at: string; body: string }) => {
          const parsed = parseWriterComment(r.body);
          if (!parsed || (parsed.writer ?? "") !== (line.writer ?? "")) return false;
          // Planned, then started: one announcement (ADR 0137).
          return [...parsed.planned, ...parsed.working].some((text) => {
            const l = parseAnnouncedLine("working", text, line.login, r.at);
            return (
              !!l &&
              l.title.trim().toLowerCase() === line.title.trim().toLowerCase() &&
              l.files.length === line.files.length &&
              l.files.every((f) => line.files.includes(f))
            );
          });
        };
        // fixup-w8f-feed-nc (blocking 4): the first revision of the latest unbroken run that
        // carries the line, walked from the newest revision this read saw (at or before the
        // comment's time) back to the first one without it. Before, the oldest revision that
        // ever carried it: a line taken back and announced again was dated by its old run, so
        // a re-announce a moment after another writer's made both homes give up. The port gives
        // the revisions oldest first (a stable sort keeps a same-second order as given).
        const ordered = [...((await revisions) ?? [])]
          .filter((r) => r.at <= line.seenAt)
          .sort((a, b) => a.at.localeCompare(b.at));
        let first: string | null = null;
        for (let i = ordered.length - 1; i >= 0; i--) {
          const r = ordered[i];
          if (!r || !carries(r)) break;
          first = r.at;
        }
        return first && first < line.seenAt ? { ...line, seenAt: first } : line;
      }),
    );
  }

  /**
   * w8f-feed-tail (W8e-left-95, W8f-left-22): a comment's revisions (oldest first), read once per
   * version of the comment (`updatedAt`, its GitHub `updated_at` as the list read gave it); null
   * when the host has no edit history or the read failed (the failure is not kept).
   */
  private revisionsOf(
    host: GitHost,
    repo: RepoRef,
    commentId: number,
    updatedAt: string,
  ): Promise<{ at: string; body: string }[] | null> {
    const key = `${repo.owner}/${repo.name}#${commentId}`;
    const kept = this.revisionReads.get(key);
    if (kept && kept.updatedAt === updatedAt) return kept.revisions;
    const edits = host.listIssueCommentEdits?.bind(host);
    if (!edits) return Promise.resolve(null);
    const nodeId = this.commentNodes.get(key);
    const revisions = edits(repo, commentId, nodeId ? { nodeId } : {}).catch(() => {
      if (this.revisionReads.get(key)?.revisions === revisions) this.revisionReads.delete(key);
      return null;
    });
    this.revisionReads.set(key, { updatedAt, revisions });
    return revisions;
  }

  /**
   * w8f-feed-tail (W8e-left-95, never cut): another writer's Last session lines, oldest first,
   * one per session, from its comment's edit history (the revisions GitHub keeps; each carries
   * the Last session line of its time), so the feed tells one Updates line per session of the
   * other Forerunner even when several ended between two of its reads. Each revision is parsed
   * strictly as the comment is (`parseWriterComment`), only revisions with this writer's own
   * marker count, and the text is data. Reads only (one edits read per version of the comment,
   * no model call); null when the host has no edit history or GitHub did not answer.
   */
  async sessionLinesOf(
    project: ProjectRow,
    w: Pick<StoredStatusRead["writers"][number], "commentId" | "seenAt" | "writer">,
  ): Promise<string[] | null> {
    const repo = statusRepoOf(project);
    if (this.closed || !repo || w.commentId === undefined) return null;
    const host = await this.deps.host().catch(() => null);
    if (!host?.listIssueCommentEdits) return null;
    const revisions = await this.revisionsOf(host, repo, w.commentId, w.seenAt);
    if (!revisions) return null;
    const lines: string[] = [];
    for (const r of [...revisions].sort((a, b) => a.at.localeCompare(b.at))) {
      const parsed = parseWriterComment(withoutAgentMark(r.body));
      if (!parsed || (parsed.writer ?? "") !== (w.writer ?? "")) continue;
      const line = parsed.lastSession?.slice(0, 400) ?? null;
      if (line && line !== lines[lines.length - 1]) lines.push(line);
    }
    return lines;
  }

  /**
   * fixup-w8f-feed-nc (blocking 2): of `paths`, those GitHub has at any of `refs` (a branch, or
   * null for the repository's default branch), read with this writer's own GitHub client (a read
   * that costs no model money): a file there is not one a failed try was missing. A branch that
   * does not exist has nothing; any other failure gives null (cannot tell).
   */
  async filesOnGitHub(
    project: ProjectRow,
    paths: readonly string[],
    refs: readonly (string | null)[],
  ): Promise<string[] | null> {
    const repo = statusRepoOf(project);
    if (this.closed || !repo) return null;
    const host = await this.deps.host().catch(() => null);
    if (!host) return null;
    const found: string[] = [];
    try {
      for (const path of paths)
        for (const ref of new Set(refs)) {
          const file = await host
            .getFile(repo, path, ref ?? undefined)
            .catch((e: unknown) =>
              e instanceof ForerunnerError && e.code === "not_found" ? null : Promise.reject(e),
            );
          if (file) {
            found.push(path);
            break;
          }
        }
    } catch {
      return null;
    }
    return found;
  }

  /** A task this writer announced and gave up (W8-read-7): its line goes from the comment. */
  withdraw(projectId: string, taskId: string): void {
    if (this.closed) return;
    this.update(projectId, (s) => {
      delete s.working[taskId];
      delete s.announcedAt[taskId];
      delete s.headsUp[taskId];
    });
    this.schedule(projectId, { create: false, body: true, force: false });
  }

  /**
   * D-W8-7: a task here shares some of its files with another writer's announcement: the
   * heads-up goes in this writer's comment (its own section, which no reader takes for an
   * announcement) until the task ends.
   */
  headsUp(
    projectId: string,
    taskId: string,
    info: { title: string; login: string; files: string[] },
  ) {
    if (this.closed) return;
    this.update(projectId, (s) => {
      s.headsUp[taskId] = { title: info.title, login: info.login, files: [...info.files] };
    });
    this.schedule(projectId, { create: false, body: false, force: false });
  }

  /**
   * W8b-left-3 (W8-write-4): the session waits for its Claude credential by the person's policy
   * (`wait`: until the reset, then it goes on by itself; `ask`: the person is asked first), or the
   * wait ended (null). The comment's Waiting for Claude line follows; the policy that goes on with
   * the next credential gives no line (its caller passes null).
   */
  claudeWaiting(projectId: string, wait: ClaudeWaitLine | null): void {
    if (this.closed) return;
    const was = this.read(projectId).claudeWait;
    if (JSON.stringify(was) === JSON.stringify(wait)) return;
    this.update(projectId, (s) => {
      s.claudeWait = wait;
    });
    this.schedule(projectId, { create: false, body: true, force: false });
  }

  // ---------------------------------------------------------------------------------------
  // The status pull request goes (W8-write-5) and the join's one write (w8-together)
  // ---------------------------------------------------------------------------------------

  /**
   * Closes the project's own open status pull request on `fr/status`, if an earlier version of
   * this install opened one (W8-write-5, amendment 2; the one GitHub write w8-together's join may
   * make, D-W8-45): its hidden mark names this project and this install's record names it (a
   * `docs.status_written` event of one of the project's sessions). One line on it, then closed;
   * one of another project, an unmarked one or one this install has no record of is never touched.
   */
  async closeOwnStatusPullRequest(project: ProjectRow): Promise<{ closed: number | null }> {
    const found = await this.findOwnStatusPullRequest(project);
    if (!found) return { closed: null };
    await found.host.commentOnPullRequest(found.repo, found.number, OLD_STATUS_PR_LINE);
    await found.host.updatePullRequest(found.repo, found.number, { state: "closed" });
    logger.info("old status pull request closed", { projectId: project.id, number: found.number });
    return { closed: found.number };
  }

  /**
   * w8-together (W8-join-2): the project's own open status pull request that
   * `closeOwnStatusPullRequest` would close, read only (Work together's dialog names it before
   * the press); null for none, and for a together project. Throws what the host throws.
   */
  async findOwnStatusPullRequest(
    project: ProjectRow,
  ): Promise<{ number: number; repo: RepoRef; host: GitHost } | null> {
    if (isTogether(project)) return null;
    const repo = statusRepoOf(project);
    const host = repo ? await this.deps.host() : null;
    if (!repo || !host) return null;
    const recorded = await this.recordedStatusPrUrls(project.id);
    if (!recorded.size) return null;
    const open = await host.listPullRequests(repo, { state: "open" });
    for (const pr of open) {
      if (pr.head.ref !== "fr/status") continue;
      if (readForerunnerMarker(pr.body ?? "")?.project !== project.id) continue;
      if (!recorded.has(pr.htmlUrl)) continue;
      return { number: pr.number, repo, host };
    }
    return null;
  }

  /**
   * W8-write-5, W8b-left-6: an old status pull request this install opened for the project is
   * closed with one line, once, at its first write whatever the switch and the repository's
   * marker say; a look GitHub did not answer is made again at the next write.
   */
  private async lookOldPullRequest(project: ProjectRow): Promise<void> {
    const looked = await this.closeOwnStatusPullRequest(project).then(
      () => true,
      (e: unknown) => {
        logger.warn("old status pull request not checked", {
          projectId: project.id,
          error: errorMessage(e),
        });
        return false;
      },
    );
    if (looked)
      this.update(project.id, (s) => {
        s.oldPrChecked = true;
      });
  }

  /** The status pull requests this install opened for the project (its sessions' records). */
  private async recordedStatusPrUrls(projectId: string): Promise<Set<string>> {
    const out = new Set<string>();
    const sessions = await this.deps.store.session
      .list({ project_id: projectId }, { limit: 500 })
      .catch(() => []);
    for (const s of sessions) {
      const events = await this.deps.store.event
        .ofTypes(s.id, ["docs.status_written"], { limit: 5 })
        .catch(() => []);
      for (const e of events) {
        const p = (e.payload ?? {}) as { location?: unknown; branch?: unknown; prUrl?: unknown };
        if (p.location === "repo" && p.branch === "fr/status" && typeof p.prUrl === "string")
          out.add(p.prUrl);
      }
    }
    return out;
  }

  // ---------------------------------------------------------------------------------------
  // The writer
  // ---------------------------------------------------------------------------------------

  private schedule(projectId: string, want: Wanted): void {
    const slot = this.slots.get(projectId) ?? { running: null, wanted: null };
    this.slots.set(projectId, slot);
    slot.wanted = slot.wanted
      ? {
          create: slot.wanted.create || want.create,
          body: slot.wanted.body || want.body,
          force: slot.wanted.force || want.force,
          now: slot.wanted.now || want.now,
        }
      : want;
    if (!slot.running)
      slot.running = (async () => {
        try {
          while (slot.wanted) {
            const w = slot.wanted;
            slot.wanted = null;
            await this.flush(projectId, w).catch((e: unknown) =>
              logger.warn("status issue not written", { projectId, error: errorMessage(e) }),
            );
          }
        } finally {
          slot.running = null;
        }
      })();
  }

  private timer(name: string, ms: number, fn: () => void): void {
    if (this.closed) return;
    this.timers.get(name)?.();
    const cancel = this.deps.clock.setTimeout(() => {
      this.timers.delete(name);
      if (!this.closed) fn();
    }, ms);
    this.timers.set(name, cancel);
  }

  private async login(host: GitHost): Promise<string> {
    const now = this.deps.clock.now();
    if (this.loginCache && now - this.loginCache.at < 5 * 60_000) return this.loginCache.login;
    const { login } = await host.whoAmI();
    this.loginCache = { login, at: now };
    return login;
  }

  /** The comment's facts, from this install's store and record only. */
  private async facts(project: ProjectRow, s: StatusBoardState) {
    const { store } = this.deps;
    const tasks = await store.task.list({ project_id: project.id }, { limit: 2000 });
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const records = await store.mergeRecord
      .list({ project_id: project.id }, { limit: 500 })
      .catch(() => []);
    const waiting: WaitingLine[] = [];
    const waitingIds = new Set<string>();
    for (const r of records) {
      const t = byId.get(r.task_id);
      // A pull request closed on GitHub (left to the person, outcome closed) waits for nobody.
      if (!t || r.state === "merged" || isClosedRecord(r) || !r.pr_number) continue;
      if (t.status === "cancelled" || t.status === "failed") continue;
      waiting.push({ number: r.pr_number, title: t.title, files: filesOf(t) });
      waitingIds.add(t.id);
    }
    waiting.sort((a, b) => a.number - b.number);
    const working: WorkingLine[] = [];
    for (const [id, w] of Object.entries(s.working)) {
      const t = byId.get(id);
      if (!t || !WORKING_STATUSES.has(t.status) || waitingIds.has(id)) continue;
      working.push({
        title: t.title,
        files: w.files,
        since: w.since,
        until: w.until ?? new Date(Date.parse(w.since) + WORKING_HOLD_MS).toISOString(),
      });
    }
    const paused: PausedLine[] = [];
    for (const t of tasks.filter((x) => x.status === "needs_human")) {
      const runs = (await store.run.forTask(t.id).catch(() => []))
        .filter((r) => r.specialist !== "critic" && !r.parent_run_id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      const last = runs[0];
      if (!last || (last.outcome !== "paused" && last.outcome !== "budget_exceeded")) continue;
      const handoff = handoffOf(last.artifacts);
      const kept = keptOf(last.artifacts);
      const checks = kept?.checks;
      paused.push({
        title: t.title,
        done: handoff?.stopped || null,
        left: handoff?.leftToDo ?? [],
        checksPass: checks?.length ? checks.every((c) => c.passed) : null,
        noProgress: kept?.noProgress === true || (!handoff?.stopped && !handoff?.leftToDo.length),
      });
    }
    // ADR 0137: what is planned here, less what the other one has announced before it.
    const now = this.deps.clock.now();
    const theirs = s.lastRead?.announced ?? [];
    const own = this.ownKey(project.id);
    const redone = this.redoneTasks(project.id);
    const theirsDone = s.lastRead?.merged ?? [];
    const planned = tasks
      .filter((t) => t.status === "ready" && t.specialist !== "person" && !waitingIds.has(t.id))
      // The other one did it already: it runs here no more, so it keeps nothing from them.
      .filter((t) => !sameWorkMerged(filesOf(t), theirsDone, t.title, t.reason, redone.has(t.id)))
      .map((t) => ({ id: t.id, title: t.title, files: filesOf(t) }))
      .filter((t) => {
        const lines = linesFor(theirs, announcerIn(s, own, t.id));
        return t.files.length && matchAnnounced(t.files, lines, now, t.title)?.kind !== "all";
      })
      .sort((a, b) => a.id.localeCompare(b.id))
      .slice(0, LINES);
    // Work of a folder kept in step goes to GitHub with no pull request that would name it.
    const lately = syncedRepositoryOf(project)
      ? tasks
          .filter((t) => t.status === "done" && t.folder_work === "in" && !t.taken_out_by)
          .filter((t) => now - Date.parse(t.updated_at) < DONE_SHOWN_MS)
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      : [];
    const there = (t: TaskRow) => this.deps.onGitHub?.(project, t.id, filesOf(t)) ?? true;
    const done = lately
      .filter(there)
      .slice(0, LINES)
      .map((t) => ({ title: t.title, files: filesOf(t), at: t.updated_at }));
    // Accepted here and not there yet: it stays this app's, or the other one would do it as well.
    const arriving = lately
      .filter((t) => !there(t) && filesOf(t).length)
      .map((t) => ({ id: t.id, title: t.title, files: filesOf(t) }));
    return {
      ...{ working, waiting, paused, done },
      planned: [...arriving, ...planned].slice(0, LINES),
    };
  }

  /** The comment as this writer would send it now (null: no login known yet). */
  private async render(
    project: ProjectRow,
    s: StatusBoardState,
    login: string | null,
    writer: string,
  ): Promise<string | null> {
    if (!login) return null;
    const f = await this.facts(project, s);
    return renderWriterComment({
      key: project.id,
      writer,
      agentName: await this.deps.agentName(),
      login,
      updatedAt: this.deps.clock.nowIso(),
      working: f.working,
      waiting: f.waiting,
      paused: f.paused,
      planned: f.planned,
      done: f.done,
      claudeWait: s.claudeWait,
      headsUp: Object.entries(s.headsUp)
        .filter(([id]) => s.working[id])
        .map(([, h]) => h),
      lastSession: s.lastSession,
    });
  }

  private async flush(projectId: string, want: Wanted): Promise<void> {
    try {
      await this.write(projectId, want);
    } finally {
      // D-W8-44: the guide's status fact (on, switched off, issues off) changed since this
      // writer last looked: the guide is refreshed (one docs pull request), never for the
      // issue's number. The first look records it only.
      const project = await this.deps.store.project.get(projectId).catch(() => undefined);
      if (project && statusRepoOf(project)) {
        const now = this.guideState(project);
        const was = this.read(projectId).guide;
        if (was !== now) {
          this.update(projectId, (s) => {
            s.guide = now;
          });
          if (was !== null) this.deps.onStateChange?.(projectId);
        }
      }
    }
  }

  private async write(projectId: string, want: Wanted): Promise<void> {
    const project = await this.deps.store.project.get(projectId);
    if (!project || project.status === "archived") return;
    const repo = statusRepoOf(project);
    if (!repo) return;
    const before = this.read(projectId);
    const changeState = (
      place: StatusBoardState["place"],
      extra: Partial<StatusBoardState> = {},
    ) => {
      this.update(projectId, (s) => {
        s.place = place;
        Object.assign(s, extra);
      });
    };
    if (!statusIssuePolicy(project).on) {
      // W8-write-10: switched off, this install writes no issue and no comment for the project.
      this.update(projectId, (s) => {
        s.pending = null;
      });
      // W8b-left-6: the old status pull request this install opened goes whatever the switch.
      const offHost = before.oldPrChecked ? null : await this.deps.host();
      if (offHost) await this.lookOldPullRequest(project);
      return;
    }
    const host = await this.deps.host();
    const deviceId = this.deps.writerId();
    if (!host || !deviceId) return;
    const writer = writerKeyOf(deviceId, project.id);
    // The text as it would go now, with the login last read: the pending one if GitHub is out.
    const draft = await this.render(project, before, before.login, writer);
    if (
      draft &&
      !want.force &&
      before.place === "on" &&
      before.pending === null &&
      before.sent !== null &&
      contentOf(draft) === contentOf(before.sent)
    ) {
      if (want.body) await this.maybeBody(project, repo, host, writer, before, want.now);
      return;
    }
    if (draft)
      this.update(projectId, (s) => {
        s.pending = draft;
      });
    try {
      const info = await host.getRepo(repo);
      const repoName = `${repo.owner}/${repo.name}`;
      this.update(projectId, (s) => {
        s.public = info.private === false;
      });
      if (info.hasIssues === false) {
        changeState("issues_off", { placeRepo: repoName });
        return;
      }
      const login = await this.login(host);
      // W8-write-9 (D-W8-45): only the issue keyed by this project's own id, only while the
      // default branch's marker names this id or none.
      const markerFile = await host.getFile(repo, INSTALL_MARKER_FILE, info.defaultBranch);
      const marker = markerFile ? parseInstallMarker(markerFile.content) : null;
      if (marker && marker.project.toLowerCase() !== project.id.toLowerCase()) {
        // W8b-left-6: the old status pull request this install opened goes here too.
        if (!before.oldPrChecked) await this.lookOldPullRequest(project);
        changeState("other_project", {
          placeRepo: repoName,
          placeName: markerNameOf(marker.name),
          pending: null,
        });
        return;
      }
      if (!before.oldPrChecked) await this.lookOldPullRequest(project);
      const issue = await this.issueOf(
        project,
        repo,
        host,
        login,
        want.create && !this.alone(project),
      );
      if (!issue) {
        changeState("not_yet", { login, ...(this.alone(project) ? { pending: null } : {}) });
        return;
      }
      if (issue.state === "closed") {
        // W8-write-8: a closed issue is not reopened; writes stop while it is closed.
        changeState("closed", { issue: issue.number, pending: null, login });
        return;
      }
      const text = (await this.render(project, this.read(projectId), login, writer)) as string;
      const own = await this.ownComment(project, repo, host, issue.number, login, writer);
      const s = this.read(projectId);
      let comment: IssueCommentInfo;
      if (!own) {
        comment = await host.commentOnIssue(repo, issue.number, text);
      } else {
        if (s.sent !== null && withoutAgentMark(own.body) !== withoutAgentMark(s.sent)) {
          // W8-write-8: changed on GitHub by someone (the REST comment names no editor): found by
          // comparing with the text this writer last sent; the person is told once, and the
          // comment gets this writer's text again.
          if (!s.told.changed) {
            await this.deps
              .tell?.(projectId, commentChangedUpdate(issue.number))
              .catch(() => undefined);
            this.update(projectId, (st) => {
              st.told.changed = this.deps.clock.nowIso();
            });
          }
          logger.info("status comment changed on GitHub; written again", { projectId });
        }
        comment =
          withoutAgentMark(own.body) === withoutAgentMark(text)
            ? own
            : await host.updateIssueComment(repo, own.id, text);
      }
      changeState("on", {
        issue: issue.number,
        commentId: comment.id,
        sent: text,
        sentAt: this.deps.clock.nowIso(),
        sentUpdatedAt: comment.updatedAt ?? null,
        pending: null,
        login,
        placeRepo: repoName,
      });
      await this.stampOwn(project, comment.updatedAt ?? null);
      if (want.body)
        await this.maybeBody(project, repo, host, writer, this.read(projectId), want.now);
      // While a task runs its lines are written again every 30 minutes (the decision's "every
      // 30 minutes while the task runs"). W8b-left-4: a task that ended (no longer claimed, in
      // progress or in review) leaves the record here, so no refresh writes for it.
      const running = await this.pruneWorking(projectId);
      if (!running) {
        this.timers.get(`refresh:${projectId}`)?.();
        this.timers.delete(`refresh:${projectId}`);
      }
      if (running)
        this.timer(`refresh:${projectId}`, this.deps.refreshMs ?? 30 * 60_000, () => {
          // W8b-left-4: the refresh moves each line's "until" forward (now + 90 minutes), so a
          // task that runs longer than its first hold is still announced (D-W8-38).
          const until = new Date(this.deps.clock.now() + WORKING_HOLD_MS).toISOString();
          this.update(projectId, (st) => {
            for (const w of Object.values(st.working)) w.until = until;
          });
          this.schedule(projectId, { create: false, body: false, force: true });
        });
    } catch (e) {
      const refusal = issueRefusalOf(e);
      const repoName = `${repo.owner}/${repo.name}`;
      // W8a-left-3: GitHub answers 404 for a deleted comment or issue and for a repository the
      // token no longer sees (a private one) alike, so the writer reads again before it writes
      // again: refused, the status stays in the app with the no-permission sentence and no timer
      // tries it again (the next task or session does); gone, it is written again once now.
      const missing = refusal === "missing" ? await this.whyMissing(projectId, repo, host) : null;
      if (refusal === "issues_off") changeState("issues_off", { placeRepo: repoName });
      else if (refusal === "no_permission" || refusal === "token_refused" || missing === "refused")
        changeState("no_permission", { placeRepo: repoName });
      else if (missing === "gone" && !want.again) {
        logger.info("status comment or issue gone at the write; written again", { projectId });
        await this.write(projectId, { ...want, force: true, again: true });
        return;
      } else {
        // GitHub did not answer: the text waits; tried again later. live-early fixup 2
        // (W8j-stf-sourcewords): GitHub's rate limit is kept as such, so the sentence says it.
        const limited = refusal === "rate_limited" ? githubLimitOf(e) : null;
        changeState("waiting", {
          limit: limited
            ? { liftsAt: limited.liftsAt, secondary: limited.secondary, use: limited.use }
            : null,
        });
        this.timer(`retry:${projectId}`, this.deps.retryMs ?? 60_000, () => this.resume(projectId));
      }
      logger.info("status issue write waits", {
        projectId,
        reason: missing ? `missing (${missing})` : (refusal ?? "error"),
        error: errorMessage(e),
      });
    }
  }

  /** ADR 0137: since when GitHub shows each task this comment announces now. */
  private async stampOwn(project: ProjectRow, at: string | null): Promise<void> {
    if (!at) return;
    const s = this.read(project.id);
    // The other one knows a task by its title and files, in this very comment: with others, or
    // in a comment written anew, GitHub shows it only since now.
    const as = (t: { title: string; files: readonly string[] }) =>
      JSON.stringify([s.commentId, t.title, t.files]);
    const shown: [string, string][] = [
      ...(await this.facts(project, s)).planned.map((p): [string, string] => [p.id, as(p)]),
      ...Object.entries(s.working).map(([id, w]): [string, string] => [id, as(w)]),
    ];
    this.update(project.id, (st) => {
      const same = ([id, text]: [string, string]) => (st.announcedAs?.[id] ?? text) === text;
      st.announcedAt = Object.fromEntries(
        shown.map((x) => [x[0], (same(x) && st.announcedAt[x[0]]) || at]),
      );
      st.announcedAs = Object.fromEntries(shown);
    });
  }

  /**
   * Why a call answered 404 (W8a-left-3), read again with the same host: the repository not
   * readable any more, or everything readable while the write was refused, is `refused` (the
   * token may not write there); the stored issue or this writer's comment gone is `gone`; a read
   * GitHub did not answer is `unknown` (the text waits).
   */
  private async whyMissing(
    projectId: string,
    repo: RepoRef,
    host: GitHost,
  ): Promise<"refused" | "gone" | "unknown"> {
    const s = this.read(projectId);
    // A comment read answers null for a 404 (the port's `getIssueComment`).
    const reread = async (read: () => Promise<unknown>) => {
      try {
        return (await read()) === null ? ("missing" as const) : ("ok" as const);
      } catch (e) {
        const r = issueRefusalOf(e);
        return r === "missing"
          ? ("missing" as const)
          : r === "no_permission" || r === "token_refused"
            ? ("refused" as const)
            : ("unknown" as const);
      }
    };
    const repoRead = await reread(() => host.getRepo(repo));
    if (repoRead !== "ok") return repoRead === "unknown" ? "unknown" : "refused";
    for (const read of [
      s.issue ? () => host.getIssue(repo, s.issue as number) : null,
      s.commentId ? () => host.getIssueComment(repo, s.commentId as number) : null,
    ]) {
      if (!read) continue;
      const r = await reread(read);
      if (r === "missing") return "gone";
      if (r !== "ok") return r;
    }
    return "refused";
  }

  /** The role of `login` on the repository, read once per call site (fails closed). */
  private roles(host: GitHost, repo: RepoRef, login: string) {
    const seen = new Map<string, Promise<RepoRole>>();
    return (who: string): Promise<RepoRole> => {
      const k = who.toLowerCase();
      if (k === login.toLowerCase()) return Promise.resolve("write");
      let p = seen.get(k);
      if (!p) {
        p = host.getRepoPermission(repo, who).catch(() => "none" as RepoRole);
        seen.set(k, p);
      }
      return p;
    };
  }

  /**
   * The project's status issue: the stored number, then the open issues carrying the marker of K,
   * then the title (each opened by someone with write access); the lowest number wins. None and
   * `create`: this writer opens it (labelled, pinned while fewer than three are pinned), and when
   * another writer opened one at the same time, the lower number stays and this one is closed
   * with one line. A deleted issue gets one new issue and the person is told once.
   */
  private async issueOf(
    project: ProjectRow,
    repo: RepoRef,
    host: GitHost,
    login: string,
    create: boolean,
  ): Promise<IssueInfo | null> {
    const key = project.id;
    const s = this.read(project.id);
    let deleted: number | null = null;
    if (s.issue) {
      try {
        const known = await host.getIssue(repo, s.issue);
        if (!known.isPullRequest && readStatusIssueKey(known.body) === key) return known;
        if (
          !known.isPullRequest &&
          readStatusIssueKey(known.body) === null &&
          known.title === statusIssueTitle(nameOf(project))
        )
          return known;
      } catch (e) {
        if (issueRefusalOf(e) !== "missing") throw e;
        deleted = s.issue;
      }
      this.update(project.id, (st) => {
        st.issue = null;
        st.commentId = null;
        st.pinned = null;
      });
    }
    const role = this.roles(host, repo, login);
    const found = await this.lowestIssue(project, repo, host, role);
    if (found) {
      // Pinned while fewer than three are (GitHub answers "pinned" for one that already is,
      // writing nothing), so Settings can say whether it is.
      const pinned = s.pinned ?? (await this.pin(project, repo, host, found.number));
      this.update(project.id, (st) => {
        st.issue = found.number;
        st.pinned = pinned;
      });
      return found;
    }
    if (!create) return null;
    let made: IssueInfo;
    const opts = { title: statusIssueTitle(nameOf(project)), body: renderIssueBody(key, []) };
    try {
      made = await host.createIssue(repo, { ...opts, labels: [STATUS_ISSUE_LABEL] });
    } catch (e) {
      // A label the token may not add (GitHub drops it, or refuses): the issue without it.
      const r = issueRefusalOf(e);
      if (
        r === "issues_off" ||
        r === "unreachable" ||
        r === "rate_limited" ||
        r === "token_refused"
      )
        throw e;
      made = await host.createIssue(repo, opts);
    }
    // Two Forerunners opening at once: the lowest number wins, the other closes its own.
    const lowest = await this.lowestIssue(project, repo, host, role);
    let issue = made;
    if (lowest && lowest.number < made.number) {
      await host.commentOnIssue(repo, made.number, duplicateIssueLine(lowest.number));
      await host.updateIssue(repo, made.number, { state: "closed" });
      issue = lowest;
    }
    const pinned = await this.pin(project, repo, host, issue.number);
    this.update(project.id, (st) => {
      st.issue = issue.number;
      st.pinned = pinned;
      st.commentId = null;
    });
    if (deleted !== null && !s.told.deleted) {
      await this.deps.tell?.(project.id, issueDeletedUpdate(deleted)).catch(() => undefined);
      this.update(project.id, (st) => {
        st.told.deleted = this.deps.clock.nowIso();
      });
    }
    return issue;
  }

  /** Pins the issue: true pinned, false left unpinned (three taken), null refused or unknown. */
  private async pin(
    project: ProjectRow,
    repo: RepoRef,
    host: GitHost,
    issue: number,
  ): Promise<boolean | null> {
    try {
      const pin = await host.pinIssue(repo, issue);
      return pin === "pinned" ? true : pin === "limit" ? false : null;
    } catch (e) {
      logger.info("status issue not pinned", { projectId: project.id, error: errorMessage(e) });
      return null;
    }
  }

  private async lowestIssue(
    project: ProjectRow,
    repo: RepoRef,
    host: GitHost,
    role: (login: string) => Promise<RepoRole>,
  ): Promise<IssueInfo | null> {
    const open = (await host.listIssues(repo, { state: "open", sort: "created", direction: "asc" }))
      .filter((i) => !i.isPullRequest)
      .sort((a, b) => a.number - b.number);
    const byWriter = async (list: IssueInfo[]) => {
      for (const i of list) if (hasWriteAccess(await role(i.author))) return i;
      return null;
    };
    return (
      (await byWriter(open.filter((i) => readStatusIssueKey(i.body) === project.id))) ??
      // The title alone only for an issue with no marker: one keyed to another project (two
      // projects of one name on one repository) is never this project's (W8-write-9).
      (await byWriter(
        open.filter(
          (i) =>
            i.title === statusIssueTitle(nameOf(project)) && readStatusIssueKey(i.body) === null,
        ),
      ))
    );
  }

  /**
   * This writer's own comment on the issue: by its stored id, else by its login and writer key;
   * a comment by another login carrying this writer key is that login's and never this writer's
   * (W8-write-8). Null when there is none (a deleted one is written again).
   */
  private async ownComment(
    project: ProjectRow,
    repo: RepoRef,
    host: GitHost,
    issue: number,
    login: string,
    writer: string,
  ): Promise<IssueCommentInfo | null> {
    const mine = (c: IssueCommentInfo) => {
      const p = parseWriterComment(c.body);
      return (
        c.issueNumber === issue &&
        c.author.toLowerCase() === login.toLowerCase() &&
        p?.key === project.id &&
        p.writer === writer
      );
    };
    const s = this.read(project.id);
    if (s.commentId) {
      const c = await host.getIssueComment(repo, s.commentId).catch((e: unknown) => {
        if (issueRefusalOf(e) === "missing") return null;
        throw e;
      });
      if (c && c.author.toLowerCase() === login.toLowerCase() && c.issueNumber === issue) {
        // Its marker may have been changed by an edit: still this writer's by its id and login.
        if (mine(c) || readStatusIssueKey(c.body) === null) return c;
      }
    }
    const read = await host.listIssueComments(repo, issue);
    const own = read.comments.filter(mine).sort((a, b) => b.id - a.id);
    return own[0] ?? null;
  }

  /**
   * W8b-left-4: the working tasks of the record whose rows still say they run (claimed, in
   * progress, in review); the others leave the record. True when one runs.
   */
  private async pruneWorking(projectId: string): Promise<boolean> {
    const ids = Object.keys(this.read(projectId).working);
    if (!ids.length) return false;
    const gone: string[] = [];
    for (const id of ids) {
      const t = await this.deps.store.task.get(id).catch(() => undefined);
      if (!t || !WORKING_STATUSES.has(t.status)) gone.push(id);
    }
    if (gone.length)
      this.update(projectId, (s) => {
        for (const id of gone) {
          delete s.working[id];
          delete s.headsUp[id];
        }
      });
    return ids.length > gone.length;
  }

  /** The body rebuilt from the writers' comments, at most once per interval (trailing). */
  private async maybeBody(
    project: ProjectRow,
    repo: RepoRef,
    host: GitHost,
    writer: string,
    s: StatusBoardState,
    now = false,
  ): Promise<void> {
    if (!s.issue) return;
    const interval = this.deps.bodyIntervalMs ?? 30_000;
    const last = s.bodyAt ? Date.parse(s.bodyAt) : 0;
    const wait = last + interval - this.deps.clock.now();
    if (wait > 0 && !this.closing && !now) {
      // W8b-left-7: kept in the record, so a daemon that stops before the timer fires makes the
      // rebuild at its next start (`resumeAll`).
      this.update(project.id, (st) => {
        st.bodyWanted = true;
      });
      this.timer(`body:${project.id}`, wait, () =>
        this.schedule(project.id, { create: false, body: true, force: false }),
      );
      return;
    }
    await this.rebuildBody(project, repo, host, s.issue, writer).catch((e: unknown) =>
      logger.info("status issue body not rebuilt", {
        projectId: project.id,
        error: errorMessage(e),
      }),
    );
  }

  private async rebuildBody(
    project: ProjectRow,
    repo: RepoRef,
    host: GitHost,
    issue: number,
    _writer: string,
  ): Promise<void> {
    const login = await this.login(host);
    const role = this.roles(host, repo, login);
    let etag: string | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      const read = await host.listIssueComments(repo, issue);
      etag = read.etag ?? undefined;
      const writers: BodyWriter[] = [];
      const seen = new Set<string>();
      for (const c of [...read.comments].sort((a, b) => b.id - a.id)) {
        const parsed = await writerFilter(c, project.id, role);
        if (!parsed) continue;
        const k = `${c.author.toLowerCase()}:${parsed.writer}`;
        if (seen.has(k)) continue;
        seen.add(k);
        writers.push({
          login: c.author,
          agentName: parsed.agentName,
          updated: parsed.updated,
          working: parsed.working,
          planned: parsed.planned,
          waiting: parsed.waiting,
          paused: parsed.paused,
          lastSession: parsed.lastSession,
        });
      }
      writers.sort(
        (a, b) => a.login.localeCompare(b.login) || a.agentName.localeCompare(b.agentName),
      );
      const body = renderIssueBody(project.id, writers);
      const current = await host.getIssue(repo, issue);
      if (current.state !== "open") return;
      if (withoutAgentMark(current.body) !== withoutAgentMark(body))
        await host.updateIssue(repo, issue, { body });
      this.update(project.id, (s) => {
        s.bodyAt = this.deps.clock.nowIso();
        s.bodyWanted = false;
      });
      // A comment changed after the snapshot: read and rebuilt once more, at most.
      const again = await host.listIssueComments(repo, issue, etag ? { etag } : {});
      if (again.notModified || !etag) return;
    }
  }

  // ---------------------------------------------------------------------------------------
  // The record
  // ---------------------------------------------------------------------------------------

  private file(projectId: string): string {
    return join(this.deps.projectsRoot, safeSegment(projectId, "project"), STATUS_BOARD_FILE);
  }

  /**
   * fixup-w8h-github-work-rest (W8f-left-2): the person redid a done task of the project here
   * (`task.reopen` from done: the Tasks row's Redo, or chat's): the work is theirs to do here, so
   * no merged pull request for the same work holds it again (`redoneTasks`). Kept in the file.
   */
  markRedone(projectId: string, taskId: string): void {
    this.update(projectId, (s) => {
      s.redone = [...(s.redone ?? []).filter((id) => id !== taskId), taskId].slice(-500);
    });
  }

  /** The tasks of the project the person redid here (`markRedone`), across restarts. */
  redoneTasks(projectId: string): ReadonlySet<string> {
    return new Set(this.read(projectId).redone ?? []);
  }

  /** This writer's record of the project (an empty one when none was written yet). */
  read(projectId: string): StatusBoardState {
    const file = this.file(projectId);
    if (!existsSync(file)) return emptyState();
    try {
      const o = JSON.parse(readFileSync(file, "utf8")) as Partial<StatusBoardState>;
      return {
        ...emptyState(),
        ...o,
        working: { ...(o.working ?? {}) },
        told: { ...(o.told ?? {}) },
        flagTold: [...(o.flagTold ?? [])],
        announcedAt: { ...(o.announcedAt ?? {}) },
        headsUp: { ...(o.headsUp ?? {}) },
        ...(Array.isArray(o.redone)
          ? { redone: o.redone.filter((id): id is string => typeof id === "string") }
          : {}),
      };
    } catch {
      return emptyState();
    }
  }

  private update(projectId: string, fn: (s: StatusBoardState) => void): void {
    const s = this.read(projectId);
    fn(s);
    const file = this.file(projectId);
    try {
      mkdirSync(join(file, ".."), { recursive: true });
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, `${JSON.stringify(s, null, 1)}\n`, "utf8");
      renameSync(tmp, file);
    } catch (e) {
      logger.warn("status issue record not written", { projectId, error: errorMessage(e) });
    }
  }
}

/** The text without its header line (the time in it changes every minute). */
function contentOf(text: string): string {
  return withoutAgentMark(text)
    .split("\n")
    .filter((_l, i) => i !== 1)
    .join("\n");
}

function announcerIn(s: StatusBoardState, writer: string, taskId: string): Announcer {
  return { login: s.login ?? "", writer, at: s.announcedAt[taskId] };
}

/** The files a task names (its title, outcome and criteria), as Working on now lists them. */
function filesOf(task: Pick<TaskRow, "title" | "outcome" | "acceptance_criteria">): string[] {
  return extractPathHints(
    [task.title, task.outcome, ...(task.acceptance_criteria ?? [])].join("\n"),
    5,
  );
}

/**
 * The project's name as the repository knows it: a together project's is the marker's name it
 * was made with (the other Forerunner's project), else the project's own.
 */
function nameOf(project: ProjectRow): string {
  return (isTogether(project) && togetherOf(project)?.name) || project.name;
}
