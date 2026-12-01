/**
 * w8-github-feed (W8-feed-1, -4, -5, -6; ADR 0122 amendment of 2026-11-29): the other
 * Forerunner's work on this person's screen, read from GitHub. One source: the status board's
 * reader (`StatusBoard.readBoard`, w8-status-read), whose last good read is kept in
 * status-issue.json, so the 'On GitHub' block reads no GitHub of its own when it is shown.
 *
 * - `view(project)`: the block, in words (names, never ids; titles quoted as data; no spend: the
 *   status comment carries none). Asking for it marks the project as shown, so the poller reads
 *   it within about a minute; a read older than a minute is made again in the background.
 * - the poller (`start`): every minute for a project a screen showed in the last two minutes,
 *   every five minutes otherwise, for every project with a repository whose status issue is on
 *   (w8f-feed-tail, W8f-left-20: before, only one worked on together or whose issue had another
 *   writer, so the first person never heard of the second until a screen showed the project);
 *   its first pass runs at the feed's start; the reads are GitHub's ETag reads (a repeated read
 *   is a 304, outside the rate limit).
 *   A change of what the block shows is one `project` event, the `/events` stream's
 *   `project.changed` frame, so the Overview, its pull request rows and Talk read again without a
 *   reload. Reading GitHub costs no model money and starts nothing.
 * - the Updates lines: one the first time another login's comment that passes the one writer
 *   filter (D-W8-37) appears ('bob's Forerunner works on "Team site" too: its work shows under On
 *   GitHub.', D-W8-14), at most once per login; one per session of the other Forerunner, from its
 *   comment's Last session line, never one per change and never with a spend. What was told is
 *   kept in github-feed.json beside the board's file, so a restart tells nothing again.
 * - `close()` (Quit, the daemon's close): nothing of the poller runs after it.
 *
 * Every piece of GitHub text here was parsed strictly and cleaned by the reader; it is shown as
 * text and never acted on.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { type Clock, join } from "@forerunner/platform";
import type { ProjectRow, StateStore } from "@forerunner/state";
import { type StatusRead, type StoredStatusRead, statusRepoOf } from "../loop/status-board.ts";
import { quotedTitle, statusIssuePolicy } from "../loop/status-board-words.ts";
import {
  type AnnouncedWork,
  ageWords,
  forerunnerOf,
  isFresh,
  notSeenSinceWords,
  parseLastSessionLine,
} from "../loop/status-read.ts";

/** The feed's record beside the status board's (one file per project). */
export const GITHUB_FEED_FILE = "github-feed.json";
/** A project a screen showed lately is read this often. */
export const FEED_SHOWN_POLL_MS = 60_000;
/** Any other project worked on with another Forerunner is read this often. */
export const FEED_IDLE_POLL_MS = 5 * 60_000;
/** A project counts as shown for this long after a screen asked for its block. */
export const FEED_SHOWN_FOR_MS = 2 * 60_000;

/** One line of the block. */
export interface OnGitHubLine {
  kind: "working" | "waiting" | "paused" | "claude" | "last" | "merged";
  text: string;
  /** The pull request's page on GitHub (Open on GitHub), when the line has one. */
  url: string | null;
}

/** One other Forerunner of the project, as the block shows it. */
export interface OnGitHubWriter {
  /** "ada's Forerunner" (its GitHub login is a name). */
  name: string;
  login: string;
  /** "not seen since 3 Nov" once its comment went quiet (D-W8-38); null while it is there. */
  lapsed: string | null;
  lines: OnGitHubLine[];
}

/** The 'On GitHub' block (`GET /projects/:id/github`). */
export interface OnGitHubView {
  writers: OnGitHubWriter[];
  /** "Read from GitHub 2 minutes ago." (null before the first read). */
  readLine: string | null;
}

interface FeedState {
  v: 1;
  /** Logins told once that their Forerunner works on the project (D-W8-14), lower case. */
  firstTold: Record<string, string>;
  /** The Last session stamp told (or first seen) per writer, `login:writerKey`. */
  sessions: Record<string, string | null>;
  /** What the block showed at the last read (a change is one project event). */
  digest: string | null;
  lastPollAt: string | null;
}

export interface GitHubFeedDeps {
  store: StateStore;
  clock: Clock;
  /** The status board: its reader and its record (the last good read, this writer's login). */
  board: {
    readBoard(project: ProjectRow): Promise<StatusRead>;
    read(projectId: string): { lastRead: StoredStatusRead | null; login: string | null };
    /**
     * w8f-feed-tail (W8e-left-95): another writer's Last session lines, oldest first, from its
     * comment's edit history (`StatusBoard.sessionLinesOf`); null when it cannot be read.
     * Optional: without it only the comment's current line is told.
     */
    sessionLinesOf?(
      project: ProjectRow,
      w: StoredStatusRead["writers"][number],
    ): Promise<string[] | null>;
  };
  /** `<projectsRoot>/<project id>/` holds the feed's file. */
  projectsRoot: string;
  /** The block changed: the project's screens read again (`events.emit("project", ...)`). */
  changed: (projectId: string) => void;
  /** An Updates line for the person (an info message, no card, no notification). */
  tell: (projectId: string, body: string) => Promise<void>;
  /** The poller's tick (default `FEED_SHOWN_POLL_MS`; `FORERUNNER_GITHUB_POLL_MS`). */
  pollMs?: number;
}

/** The first-writer Updates line (D-W8-14; exact text). */
export function firstWriterLine(login: string, projectName: string): string {
  return `${forerunnerOf(login)} works on ${quotedTitle(projectName)} too: its work shows under On GitHub.`;
}

/**
 * The Updates line of a session of the other Forerunner (W8-feed-5; exact text): 'ada's
 * Forerunner on "Team site": did 2 tasks ("A", "B"). Next: "C".'; 'ada's Forerunner on "Team
 * site": finished no task.'. Never a spend (the comment carries none).
 */
export function otherSessionLine(
  login: string,
  projectName: string,
  s: { doneCount: number; done: string[]; next: string[] },
): string {
  return `${forerunnerOf(login)} on ${quotedTitle(projectName)}: ${sessionWords(s)}`;
}

/** One Last session line, read back (`parseLastSessionLine`). */
type LastSession = NonNullable<ReturnType<typeof parseLastSessionLine>>;

/** What tells two sessions apart: their line, not their minute (fixup-w8-github-feed). */
function sessionKey(s: LastSession): string {
  return `${s.stamp}|${s.doneCount}|${s.done.join("|")}|${s.next.join("|")}`;
}

/** 'did 2 tasks ("A", "B"). Next: "C".' or 'finished no task.' (a session's words, no spend). */
export function sessionWords(s: { doneCount: number; done: string[]; next: string[] }): string {
  if (!s.doneCount) return "finished no task.";
  const named = s.done.map((t) => `"${t}"`);
  const more = s.doneCount - named.length;
  const list = named.length ? ` (${named.join(", ")}${more > 0 ? ` and ${more} more` : ""})` : "";
  const next = s.next.length ? ` Next: ${s.next.map((t) => `"${t}"`).join(", ")}.` : "";
  return `did ${s.doneCount} task${s.doneCount === 1 ? "" : "s"}${list}.${next}`;
}

/** An Updates line the feed wrote (D-W8-39: a chat turn that lists one reads every change back). */
export const GITHUB_FEED_LINE_RE = /^[A-Za-z0-9-]{1,39}'s Forerunner (?:on "|works on ")/;

/** "in 30 min", "in 2 h", "in under a minute" (a time ahead of now). */
export function aheadWords(atIso: string, nowMs: number): string {
  const ahead = Date.parse(atIso) - nowMs;
  if (!Number.isFinite(ahead) || ahead < 60_000) return "in under a minute";
  const min = Math.round(ahead / 60_000);
  if (min < 60) return `in ${min} min`;
  return `in ${Math.round(min / 60)} h`;
}

function filesPart(files: readonly string[]): string {
  return files.length ? ` (${files.slice(0, 5).join(", ")})` : "";
}

/**
 * w8f-feed-tail (W8e-left-60): the name of a writer whose login is this install's own: the
 * person's other computer (one person, two installs of one GitHub login), never "ada's
 * Forerunner" on Ada's own screen (design §5: "you" only for the person looking).
 */
export const YOUR_OTHER_COMPUTER = "Your other computer";

/** The block's lines of one writer, from a read (exact text, tested). */
export function writerLines(
  read: StoredStatusRead,
  w: StoredStatusRead["writers"][number],
  nowMs: number,
  first: boolean,
  /** W8e-left-60: the writer is the person's other computer (this install's own login). */
  own = false,
): OnGitHubLine[] {
  const mine = (a: AnnouncedWork) =>
    a.login.toLowerCase() === w.login.toLowerCase() &&
    (a.fromPullRequest ? first : (a.writer ?? "") === (w.writer ?? ""));
  const lines: OnGitHubLine[] = [];
  const announced = read.announced.filter(mine);
  for (const a of announced.filter((x) => x.kind === "working"))
    lines.push({
      kind: "working",
      text: isFresh(a, nowMs)
        ? `Works on "${a.title}"${filesPart(a.files)}; its announcement ends ${aheadWords(a.until ?? "", nowMs)}.`
        : `Worked on "${a.title}"${filesPart(a.files)}, ${notSeenSinceWords(a.seenAt, nowMs)}.`,
      url: null,
    });
  for (const a of announced.filter((x) => x.kind === "waiting"))
    lines.push({
      kind: "waiting",
      text: own
        ? `${a.number !== undefined ? `#${a.number} ` : ""}"${a.title}" waits for you to merge it on your other computer.`
        : `${a.number !== undefined ? `#${a.number} ` : ""}"${a.title}" waits for ${w.login} to merge it.`,
      url: a.url ?? null,
    });
  for (const a of announced.filter((x) => x.kind === "paused")) {
    const done = a.done ? ` Done: "${a.done}".` : "";
    const left = a.left?.length ? ` Left: ${a.left.map((l) => `"${l}"`).join(", ")}.` : "";
    lines.push({ kind: "paused", text: `Paused "${a.title}".${done}${left}`, url: null });
  }
  if (w.waitsForClaude)
    lines.push({
      kind: "claude",
      text: `Waiting for Claude: it ${w.waitsForClaude.replace(/^it /, "")}.`,
      url: null,
    });
  if (first)
    for (const m of read.merged
      .filter((x) => (x.login ?? "").toLowerCase() === w.login.toLowerCase())
      .slice(0, 3))
      lines.push({
        kind: "merged",
        text: `Merged #${m.number} "${m.title}" ${ageWords(m.mergedAt, nowMs)}.`,
        url: null,
      });
  const last = parseLastSessionLine(w.lastSession);
  if (last)
    lines.push({
      kind: "last",
      text: `Last session (${last.stamp}): ${sessionWords(last)}`,
      url: null,
    });
  return lines;
}

/**
 * The block from a read (no GitHub call). `me`: this install's GitHub login (the status board's
 * record); a writer with it is the person's other computer (W8e-left-60).
 */
export function onGitHubOf(
  read: StoredStatusRead | null,
  nowMs: number,
  me: string | null = null,
): OnGitHubView {
  if (!read) return { writers: [], readLine: null };
  const seen = new Set<string>();
  const writers: OnGitHubWriter[] = [];
  for (const w of read.writers) {
    const login = w.login.toLowerCase();
    const first = !seen.has(login);
    seen.add(login);
    const fresh = nowMs - Date.parse(w.seenAt) <= 14 * 24 * 60 * 60_000;
    const own = !!me && login === me.toLowerCase();
    writers.push({
      name: own ? YOUR_OTHER_COMPUTER : forerunnerOf(w.login),
      login: w.login,
      lapsed: fresh ? null : notSeenSinceWords(w.seenAt, nowMs),
      lines: writerLines(read, w, nowMs, first, own),
    });
  }
  return { writers, readLine: `Read from GitHub ${ageWords(read.at, nowMs)}.` };
}

/** What the block shows, without its times of day (a change is one project event). */
function digestOf(read: StoredStatusRead): string {
  const facts = {
    w: read.writers.map((w) => [w.login, w.writer, w.lastSession, w.waitsForClaude]),
    a: read.announced.map((a) => [a.login, a.kind, a.title, a.files, a.number, a.until, a.url]),
    m: read.merged.map((m) => m.number),
  };
  return createHash("sha256").update(JSON.stringify(facts)).digest("hex").slice(0, 16);
}

export class GitHubFeed {
  private readonly shown = new Map<string, number>();
  private readonly reading = new Map<string, Promise<void>>();
  private cancel: (() => void) | null = null;
  private closed = false;
  private started = false;
  /** The pass made at the feed's start (W8f-left-20; Quit waits for it). */
  private first: Promise<void> | null = null;

  constructor(private readonly deps: GitHubFeedDeps) {}

  /**
   * The block for a screen, answered from the last read (the answer waits for no GitHub call);
   * marks the project as shown, so the poller reads it every minute. w8f-feed-tail
   * (W8e-left-58): a read older than a minute (or none) is made again in the background, only
   * where the poller would read: a project with a repository whose status issue is on. Before,
   * a project with the switch off was read at every view.
   */
  view(project: ProjectRow): OnGitHubView {
    const now = this.deps.clock.now();
    this.shown.set(project.id, now);
    const board = this.deps.board.read(project.id);
    const last = board.lastRead;
    if (
      !this.closed &&
      this.reads(project) &&
      (!last || now - Date.parse(last.at) > FEED_SHOWN_POLL_MS)
    )
      void this.poll(project);
    return onGitHubOf(last, now, board.login);
  }

  /**
   * Starts the poller (the daemon's start); a second call does nothing. w8f-feed-tail
   * (W8f-left-20): its first pass runs now, so a project with a repository that was never read
   * is read at the feed's start, not a minute later.
   */
  start(): void {
    if (this.started || this.closed) return;
    this.started = true;
    const every = Math.max(1000, this.deps.pollMs ?? FEED_SHOWN_POLL_MS);
    const next = () => {
      this.cancel = this.deps.clock.setTimeout(() => {
        if (this.closed) return;
        void this.tick().finally(() => {
          if (!this.closed) next();
        });
      }, every);
    };
    this.first = this.tick().finally(() => {
      if (!this.closed) next();
    });
  }

  /**
   * One pass of the poller over the projects that are due (tests call it directly): every
   * project with a repository whose status issue is on, every minute while a screen shows it and
   * every five minutes otherwise; one never read is due at once.
   *
   * w8f-feed-tail (W8f-left-20, never cut: a false sentence the person reads): before, a project
   * that was never shown, had no other writer in its last read and was not worked on together
   * was never read, so the first person's Overview said '"X": Ready' and 'Ready: 1 task waits for
   * your Start' while the other's pull request already held the work (a Start then did nothing).
   * The idle reads are GitHub's conditional reads (a 304 when nothing changed).
   */
  async tick(): Promise<void> {
    if (this.closed) return;
    const projects = await this.deps.store.project.active({ limit: 500 }).catch(() => []);
    const now = this.deps.clock.now();
    for (const p of projects) {
      if (this.closed) return;
      if (!this.reads(p)) continue;
      const shownAt = this.shown.get(p.id);
      const shownNow = shownAt !== undefined && now - shownAt <= FEED_SHOWN_FOR_MS;
      const st = this.state(p.id);
      const due = shownNow ? FEED_SHOWN_POLL_MS : FEED_IDLE_POLL_MS;
      if (st.lastPollAt && now - Date.parse(st.lastPollAt) < due - 1000) continue;
      await this.poll(p);
    }
  }

  /** Whether the feed reads this project at all: a repository and its status issue on. */
  private reads(p: ProjectRow): boolean {
    return !!statusRepoOf(p) && statusIssuePolicy(p).on;
  }

  /** Reads the project's status from GitHub now (once at a time), then says what changed. */
  async poll(project: ProjectRow): Promise<void> {
    if (this.closed) return;
    const running = this.reading.get(project.id);
    if (running) return running;
    const p = (async () => {
      const read = await this.deps.board.readBoard(project);
      this.save(project.id, (s) => {
        s.lastPollAt = this.deps.clock.nowIso();
      });
      if (this.closed || !read.ok || !read.read) return;
      const digest = digestOf(read.read);
      if (digest !== this.state(project.id).digest) {
        this.save(project.id, (s) => {
          s.digest = digest;
        });
        this.deps.changed(project.id);
      }
      await this.tellNew(project, read.read);
    })().catch(() => undefined);
    this.reading.set(project.id, p);
    try {
      await p;
    } finally {
      this.reading.delete(project.id);
    }
  }

  /**
   * w8f-feed-tail (W8e-left-58, -63): every read under way (a view's, the start's pass), ended;
   * tests wait for it instead of for time.
   */
  async settled(): Promise<void> {
    await Promise.allSettled([...this.reading.values(), ...(this.first ? [this.first] : [])]);
  }

  /** Quit and the daemon's close: nothing of the poller runs after it. */
  async close(): Promise<void> {
    this.closed = true;
    this.cancel?.();
    this.cancel = null;
    await Promise.allSettled([...this.reading.values(), ...(this.first ? [this.first] : [])]);
  }

  /** The Updates lines (W8-feed-5, -6), each told once (kept across a restart). */
  private async tellNew(project: ProjectRow, read: StoredStatusRead): Promise<void> {
    const me = (this.deps.board.read(project.id).login ?? "").toLowerCase();
    for (const w of read.writers) {
      const login = w.login.toLowerCase();
      if (login === me) continue;
      const st = this.state(project.id);
      if (!st.firstTold[login]) {
        this.save(project.id, (s) => {
          s.firstTold[login] = this.deps.clock.nowIso();
        });
        await this.deps.tell(project.id, firstWriterLine(w.login, project.name)).catch(() => {});
      }
      const key = `${login}:${w.writer ?? ""}`;
      const last = parseLastSessionLine(w.lastSession);
      // fixup-w8-github-feed: a session is its line, not its minute: two sessions ended in the
      // same minute (the stamp's precision) are two lines; an edit that keeps the line is none.
      // A record kept as the stamp alone (before this) still counts as told for that line.
      const stamp = last ? sessionKey(last) : null;
      if (last && st.sessions[key] === last.stamp) {
        this.save(project.id, (s) => {
          s.sessions[key] = stamp;
        });
        continue;
      }
      if (!(key in st.sessions)) {
        // First sight of this writer: its last session is what it was; later ones are told.
        this.save(project.id, (s) => {
          s.sessions[key] = stamp;
        });
        continue;
      }
      if (!last || st.sessions[key] === stamp) continue;
      const sessions = await this.sessionsSince(project, w, st.sessions[key] ?? null, last);
      this.save(project.id, (s) => {
        s.sessions[key] = stamp;
      });
      for (const session of sessions)
        await this.deps
          .tell(project.id, otherSessionLine(w.login, project.name, session))
          .catch(() => {});
    }
  }

  /**
   * w8f-feed-tail (W8e-left-95, never cut; the user guide's "after each of its sessions, one
   * Updates line says what it did"): the other writer's sessions since the one told, oldest
   * first, ending with `last`. Several sessions that ended between two reads of this feed each
   * left their Last session line in a revision of the comment (its edit history, read once per
   * version of the comment); before, only the comment's current line was told, so Ada heard of
   * the last of Bob's sessions only. When the history cannot be read, or the told one is not in
   * it (more than GitHub's window of edits ago), only `last` is told, as before.
   */
  private async sessionsSince(
    project: ProjectRow,
    w: StoredStatusRead["writers"][number],
    told: string | null,
    last: LastSession,
  ): Promise<LastSession[]> {
    if (told === null || !this.deps.board.sessionLinesOf) return [last];
    const lines = await this.deps.board.sessionLinesOf(project, w).catch(() => null);
    const history = (lines ?? [])
      .map((l) => parseLastSessionLine(l))
      .filter((l): l is LastSession => l !== null);
    // The told session, the newest of its kind (a record kept as the stamp alone counts too).
    let at = -1;
    for (let i = history.length - 1; i >= 0 && at < 0; i--) {
      const l = history[i] as LastSession;
      if (sessionKey(l) === told || l.stamp === told) at = i;
    }
    if (at < 0) return [last];
    // Each session after it once (the history gives one line per run of revisions), the
    // comment's current line last.
    const since: LastSession[] = [];
    let before = sessionKey(history[at] as LastSession);
    for (const l of [...history.slice(at + 1), last]) {
      const k = sessionKey(l);
      if (k === before || since.some((s) => sessionKey(s) === k)) continue;
      since.push(l);
      before = k;
    }
    return since;
  }

  private file(projectId: string): string {
    return join(this.deps.projectsRoot, projectId, GITHUB_FEED_FILE);
  }

  /** The feed's record of a project (a fresh one when none or unreadable). */
  state(projectId: string): FeedState {
    const empty: FeedState = { v: 1, firstTold: {}, sessions: {}, digest: null, lastPollAt: null };
    try {
      const f = this.file(projectId);
      if (!existsSync(f)) return empty;
      const s = JSON.parse(readFileSync(f, "utf8")) as Partial<FeedState>;
      return {
        v: 1,
        firstTold: s.firstTold ?? {},
        sessions: s.sessions ?? {},
        digest: s.digest ?? null,
        lastPollAt: s.lastPollAt ?? null,
      };
    } catch {
      return empty;
    }
  }

  private save(projectId: string, fn: (s: FeedState) => void): void {
    const s = this.state(projectId);
    fn(s);
    const f = this.file(projectId);
    mkdirSync(join(this.deps.projectsRoot, projectId), { recursive: true });
    const tmp = `${f}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(s, null, 2)}\n`);
    renameSync(tmp, f);
  }
}
