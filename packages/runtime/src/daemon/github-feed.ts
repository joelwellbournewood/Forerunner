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
import {
  quotedTitle,
  readFromGitHubLine,
  statusIssuePolicy,
  unreadLineOf,
} from "../loop/status-board-words.ts";
import {
  type AnnouncedWork,
  ageWords,
  forerunnerOf,
  isFresh,
  notSeenSinceWords,
  parseLastSessionLine,
} from "../loop/status-read.ts";
import { titlesWords } from "../session/at-work.ts";
import { clockTime } from "../session/credential-wait.ts";

/** The feed's record beside the status board's (one file per project). */
export const GITHUB_FEED_FILE = "github-feed.json";
/** A project a screen showed lately is read this often. */
export const FEED_SHOWN_POLL_MS = 60_000;
/** Any other project worked on with another Forerunner is read this often. */
export const FEED_IDLE_POLL_MS = 5 * 60_000;
/** A project counts as shown for this long after a screen asked for its block. */
export const FEED_SHOWN_FOR_MS = 2 * 60_000;
/**
 * w8h-github-words (W8h-ghw3-dialogstale): the Start dialog's check reads GitHub again when the
 * last read is older than this, as the session's start would, before it promises a run.
 */
export const FEED_START_FRESH_MS = 10_000;
/** How long the Start dialog's check waits for that read; then it answers from the last one. */
export const FEED_START_WAIT_MS = 5_000;

/** One line of the block. */
export interface OnGitHubLine {
  kind: "working" | "planned" | "waiting" | "paused" | "claude" | "last" | "merged";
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
  /**
   * w8h-github-words (W8g-feed2-cutline): "GitHub cannot be read right now (since 14:05)."
   * while the board's last read could not reach GitHub; left out once a read works.
   */
  unreadLine?: string;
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
    read(projectId: string): {
      lastRead: StoredStatusRead | null;
      login: string | null;
      /** W8g-feed2-cutline: when the reads began to fail (the board's kept mark), else null. */
      lastReadFailed?: string | null;
    };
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
  /**
   * w8f-feed-tail (W8e-left-64): the person's time zone for the block's times (the other
   * writer's Last session and Waiting for Claude times are written in UTC on GitHub): `zone` at
   * the start, `timezone()` read again at each poll and view. Absent: UTC.
   */
  zone?: string;
  timezone?: () => Promise<string | undefined>;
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
 * w8f-feed-tail (W8e-left-64): how long a Working on now line still holds its files, in plain
 * words: "for 28 more min" (up to two hours), "for 3 more hours", "for under a minute more".
 */
export function holdsForWords(untilIso: string, nowMs: number): string {
  const ahead = Date.parse(untilIso) - nowMs;
  if (!Number.isFinite(ahead) || ahead < 60_000) return "for under a minute more";
  // A line holds at most 90 minutes (its 30-minute refresh moves it on): minutes up to two hours,
  // so 89 minutes are never said as "1 more hour".
  const min = Math.round(ahead / 60_000);
  if (min < 120) return `for ${min} more min`;
  return `for ${Math.floor(min / 60)} more hours`;
}

const MONTH_INDEX: Record<string, number> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

/**
 * w8f-feed-tail (W8e-left-64): a Last session stamp as the other writer's comment gives it ("24
 * Nov 21:05 UTC", `utcStamp`), in the person's zone ("22:05" today, else "Tue 24 Nov, 22:05");
 * the year is the one that puts it closest before now. Anything else is kept as written.
 */
export function stampInZone(stamp: string, timezone: string | undefined, nowMs: number): string {
  const t = stampMs(stamp, nowMs);
  if (t === null) return stamp;
  return clockTime(new Date(t).toISOString(), timezone, nowMs);
}

/**
 * A Last session stamp ("24 Nov 21:05 UTC") as an instant, the year the one that puts it closest
 * before now; null for anything else.
 */
export function stampMs(stamp: string, nowMs: number): number | null {
  const m = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{2}):(\d{2}) UTC$/.exec(stamp.trim());
  const month = m ? MONTH_INDEX[m[2] as string] : undefined;
  if (!m || month === undefined) return null;
  const year = new Date(nowMs).getUTCFullYear();
  const at = (y: number) => Date.UTC(y, month, Number(m[1]), Number(m[3]), Number(m[4]), 0, 0);
  // A stamp more than a day ahead of now is last year's (a comment from late December).
  return at(year) > nowMs + 24 * 60 * 60_000 ? at(year - 1) : at(year);
}

/**
 * w8f-feed-tail (W8e-left-64): "not seen since 14:05" within the day, "not seen since 3 Nov"
 * before, in the person's zone (`notSeenSinceWords` says it in UTC, for the planner's brief).
 */
export function notSeenSinceInZone(
  seenAt: string,
  timezone: string | undefined,
  nowMs: number,
): string {
  const seen = Date.parse(seenAt);
  if (!timezone || !Number.isFinite(seen)) return notSeenSinceWords(seenAt, nowMs);
  if (nowMs - seen < 24 * 60 * 60_000)
    return `not seen since ${clockTime(seenAt, timezone, nowMs)}`;
  let day: string;
  try {
    day = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, day: "numeric", month: "short" })
      .format(new Date(seen))
      .replace(",", "");
  } catch {
    return notSeenSinceWords(seenAt, nowMs);
  }
  return `not seen since ${day}`;
}

/**
 * w8f-feed-tail (W8e-left-64): the Waiting for Claude line's "until 22:40 UTC" in the person's
 * zone (the next such time from about now: a wait ends ahead).
 */
export function untilInZone(line: string, timezone: string | undefined, nowMs: number): string {
  return line.replace(/\buntil (\d{2}):(\d{2}) UTC\b/, (whole, hh: string, mm: string) => {
    const d = new Date(nowMs);
    let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), Number(hh), Number(mm));
    if (t < nowMs - 12 * 60 * 60_000) t += 24 * 60 * 60_000;
    if (!Number.isFinite(t)) return whole;
    return `until ${clockTime(new Date(t).toISOString(), timezone, nowMs)}`;
  });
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
  /** W8e-left-64: the person's time zone for the times the comment writes in UTC. */
  timezone?: string,
): OnGitHubLine[] {
  const mine = (a: AnnouncedWork) =>
    a.login.toLowerCase() === w.login.toLowerCase() &&
    (a.fromPullRequest ? first : (a.writer ?? "") === (w.writer ?? ""));
  const lines: OnGitHubLine[] = [];
  const announced = read.announced.filter(mine);
  for (const a of announced.filter((x) => x.kind === "working"))
    lines.push({
      kind: "working",
      // W8e-left-64: what the line holds and for how long, in plain words (before: '...;
      // its announcement ends in 28 min.', a word the person never sees explained).
      text: isFresh(a, nowMs)
        ? a.files.length
          ? `Works on "${a.title}" and holds ${a.files.slice(0, 5).join(", ")} ${holdsForWords(a.until ?? "", nowMs)}.`
          : `Works on "${a.title}".`
        : `Worked on "${a.title}"${filesPart(a.files)}, ${notSeenSinceInZone(a.seenAt, timezone, nowMs)}.`,
      url: null,
    });
  const plans = announced.filter((x) => x.kind === "planned" && isFresh(x, nowMs));
  if (plans.length)
    lines.push({
      kind: "planned",
      text: `Plans ${titlesWords(plans.map((p) => p.title))}.`,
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
      text: `Waiting for Claude: it ${untilInZone(w.waitsForClaude.replace(/^it /, ""), timezone, nowMs)}.`,
      url: null,
    });
  if (first)
    for (const m of read.merged
      .filter((x) => (x.login ?? "").toLowerCase() === w.login.toLowerCase())
      .slice(0, 3))
      lines.push({
        kind: "merged",
        text: `${m.number ? `Merged #${m.number}` : "Finished"} "${m.title}" ${ageWords(m.mergedAt, nowMs)}.`,
        url: null,
      });
  const last = parseLastSessionLine(w.lastSession);
  if (last)
    lines.push({
      kind: "last",
      text: `Last session (${stampInZone(last.stamp, timezone, nowMs)}): ${sessionWords(last)}`,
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
  timezone?: string,
  failedAt: string | null = null,
): OnGitHubView {
  const failed = unreadLineOf(failedAt, timezone, nowMs);
  // Left out while GitHub can be read (the field is optional for an older service's answer).
  const unread = failed ? { unreadLine: failed } : {};
  if (!read) return { writers: [], readLine: null, ...unread };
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
      lapsed: fresh ? null : notSeenSinceInZone(w.seenAt, timezone, nowMs),
      lines: writerLines(read, w, nowMs, first, own, timezone),
    });
  }
  // w8f-words-fake (W8h-ghwd-cutread): "Last read ..." while the line above says it cannot be read.
  return { writers, readLine: readFromGitHubLine(ageWords(read.at, nowMs), !!failed), ...unread };
}

/** What the block shows, without its times of day (a change is one project event). */
function digestOf(read: StoredStatusRead): string {
  const facts = {
    w: read.writers.map((w) => [w.login, w.writer, w.lastSession, w.waitsForClaude]),
    a: read.announced.map((a) => [a.login, a.kind, a.title, a.files, a.number, a.until, a.url]),
    m: read.merged.map((m) => m.number || m.title),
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
  /** W8e-left-63: the poller's pass under way (`settled()` waits for it). */
  private ticking: Promise<void> | null = null;
  /** W8e-left-64: the person's zone, read again at each poll and view. */
  private zone: string | undefined;
  /**
   * W8h-ghwd-clock: per project, the read a Start check waits for and when that wait ends (one
   * window per read in flight; a later check waits only for what is left of it).
   */
  private readonly freshWindows = new Map<string, { read: Promise<void>; until: number }>();

  constructor(private readonly deps: GitHubFeedDeps) {
    this.zone = deps.zone;
  }

  /**
   * W8e-left-64: reads the person's zone again (in the background; the next answer uses it).
   * The poller's passes use it; a view waits for the zone itself (`zoneNow`).
   */
  private refreshZone(): void {
    void this.zoneNow();
  }

  /**
   * w8i-redo-minor-a (W8g-feed2-zone): the person's zone as stored now (the composed row's at
   * start when it cannot be read). Before, a view right after a zone change in Settings answered
   * in the old zone once, because the zone was read again only in the background.
   */
  private async zoneNow(): Promise<string | undefined> {
    const read = this.deps.timezone;
    if (!read) return this.zone;
    try {
      const z = await read();
      if (z) this.zone = z;
    } catch {
      // The zone kept from the last read stays.
    }
    return this.zone;
  }

  /**
   * The block for a screen, answered from the last read (the answer waits for no GitHub call);
   * marks the project as shown, so the poller reads it every minute. w8f-feed-tail
   * (W8e-left-58): a read older than a minute (or none) is made again in the background, only
   * where the poller would read: a project with a repository whose status issue is on. Before,
   * a project with the switch off was read at every view. w8i-redo-minor-a (W8g-feed2-zone): its
   * times are in the person's zone as stored now, read before the answer (a store read, no
   * GitHub call).
   */
  async view(project: ProjectRow): Promise<OnGitHubView> {
    const zone = await this.zoneNow();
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
    return onGitHubOf(last, now, board.login, zone, board.lastReadFailed ?? null);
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
        this.ticking = this.tick().finally(() => {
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
      // The last read is this feed's poll or any other read of the board (a Start reads it too,
      // and a restart keeps it), whichever is later: a project read a moment ago is not read
      // again at once.
      const lastAt = Math.max(
        st.lastPollAt ? Date.parse(st.lastPollAt) : 0,
        Date.parse(this.deps.board.read(p.id).lastRead?.at ?? "") || 0,
      );
      if (lastAt && now - lastAt < due - 1000) continue;
      await this.poll(p);
    }
  }

  /**
   * w8h-github-words (W8h-ghw3-dialogstale, never cut: a false promise in the Start dialog): the
   * project read from GitHub now, before the Start dialog's check names and prices what a Start
   * runs, when the feed reads it at all and its last read (this feed's poll or any other read of
   * the board) is older than `FEED_START_FRESH_MS`. A read costs no model money. Waited for at
   * most `FEED_START_WAIT_MS`; a GitHub that does not answer leaves the last read (marked failed,
   * so kept waits hold). Before, the check answered from the board's earlier read, so the dialog
   * could say 'This session runs "X"' for a task the session's own fresh read then held.
   *
   * w8i-redo-minor-a (W8h-ghwd-clock): the wait is on the feed's `Clock` (a test's simulated
   * clock moves it; before, a raw `setTimeout` did not), and one read in flight has one window:
   * a check that comes while that read still runs waits only for what is left of the window the
   * first check opened. Before, while GitHub hung (no answer, no refusal), every check, each
   * re-check of the Start dialog as its budget field was typed included, waited the full 5 s
   * again on the same read.
   */
  async fresh(project: ProjectRow): Promise<void> {
    if (this.closed || !this.reads(project)) return;
    const st = this.state(project.id);
    const lastAt = Math.max(
      st.lastPollAt ? Date.parse(st.lastPollAt) : 0,
      Date.parse(this.deps.board.read(project.id).lastRead?.at ?? "") || 0,
    );
    const now = this.deps.clock.now();
    if (lastAt && now - lastAt < FEED_START_FRESH_MS) return;
    const read = this.poll(project);
    const inFlight = this.reading.get(project.id);
    let window = inFlight ? this.freshWindows.get(project.id) : undefined;
    if (!inFlight || !window || window.read !== inFlight) {
      window = { read: inFlight ?? read, until: now + FEED_START_WAIT_MS };
      if (inFlight) this.freshWindows.set(project.id, window);
    }
    const left = window.until - now;
    if (left <= 0) return;
    let cancel: (() => void) | undefined;
    await Promise.race([
      read,
      new Promise<void>((resolve) => {
        cancel = this.deps.clock.setTimeout(resolve, left);
      }),
    ]).finally(() => cancel?.());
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
    this.refreshZone();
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
      if (this.freshWindows.get(project.id)?.read === p) this.freshWindows.delete(project.id);
    }
  }

  /**
   * w8f-feed-tail (W8e-left-58, -63): every read under way (a view's, the start's pass), ended;
   * tests wait for it instead of for time.
   */
  async settled(): Promise<void> {
    await Promise.allSettled([
      ...this.reading.values(),
      ...(this.first ? [this.first] : []),
      ...(this.ticking ? [this.ticking] : []),
    ]);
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
      const sessions = await this.sessionsSince(project, w, st.sessions[key] ?? null, last, {
        firstSeen: st.firstTold[login] ?? null,
      });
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
   *
   * w8h-github-words (W8g-feed2-firstsight, never cut): `told` null is a writer first seen with
   * no Last session line (its first session was running): every session in the history is new
   * then, from the first sight on (a stamp a minute before it or later: the stamp has the minute
   * only), each told once, oldest first, the current line last. Before, only `last` was told, so
   * Ada heard of the last of Bob's sessions only.
   */
  private async sessionsSince(
    project: ProjectRow,
    w: StoredStatusRead["writers"][number],
    told: string | null,
    last: LastSession,
    opts: { firstSeen?: string | null } = {},
  ): Promise<LastSession[]> {
    if (!this.deps.board.sessionLinesOf) return [last];
    const lines = await this.deps.board.sessionLinesOf(project, w).catch(() => null);
    const history = (lines ?? [])
      .map((l) => parseLastSessionLine(l))
      .filter((l): l is LastSession => l !== null);
    if (told === null) {
      const now = this.deps.clock.now();
      const seen = Date.parse(opts.firstSeen ?? "");
      const since: LastSession[] = [];
      for (const l of [...history, last]) {
        const at = stampMs(l.stamp, now);
        if (Number.isFinite(seen) && at !== null && at < seen - 60_000) continue;
        const k = sessionKey(l);
        if (since.some((s) => sessionKey(s) === k)) continue;
        since.push(l);
      }
      return since.length ? since : [last];
    }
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
