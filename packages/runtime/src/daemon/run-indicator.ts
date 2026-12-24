import { saidByName } from "@forerunner/critic";
import type { SessionRow, StateStore, TaskRow } from "@forerunner/state";
import { askAnswerOf, CREDENTIAL_ASK_KEY } from "../session/credential-ask.ts";
import {
  type CredentialWait,
  otherCredentialOf,
  waitSentence,
} from "../session/credential-wait.ts";
import {
  limitResultNow,
  PR_KEPT_GONE_DETAIL,
  PR_KEPT_GONE_GROUPED_DETAIL,
  PR_KEPT_GONE_REASON,
  PR_WAITS_GROUPED_TAIL,
  PR_WAITS_THERE_GROUPED_TAIL,
  prKeptGoneLine,
  prKeptGoneResultLine,
  prWaitsNext,
  prWaitsThereNext,
  quotedWaitTitle,
} from "../session/github-wait.ts";
import {
  type ElsewhereSeen,
  elsewhereOf,
  goneComputerWhat,
  runsElsewhereSentence,
} from "../session/recovery.ts";
import { INTERRUPTED_UPDATE_LEAD, READY_AGAIN_PART } from "../session/recovery-words.ts";
import { keptThereOf } from "../session/review-pending.ts";
import { keptContinuationOf, keptStartOf } from "../wiring/billing-pick.ts";
import type { RunningHealth, RunningView } from "./api-types.ts";
import { isIntakeSession } from "./project-status.ts";
import {
  CALIBRATION_NAME,
  calibrationExplain,
  emptyRunFold,
  foldRunEvents,
  othersAtWork,
  type RunFold,
  type RunState,
  type RunWait,
  type RunWords,
  runFit,
  stopChoices,
  summaryAfterWait,
  runText as wordsText,
} from "./run-words.ts";
import { shortTitle } from "./task-words.ts";

export * from "./run-words.ts";

// --- A stored result's promise, as it holds now (C3-left-8) ---------------------------------------

/** The clause a stored result ends with while the person's session waits to go on. */
const GOES_ON_CLAUSE = "; then your session goes on.";

/** Whether a session row is the continuation of the person's waiting session (S-10). */
function startedByContinuation(row: Pick<SessionRow, "plan">): boolean {
  const by = (row.plan as { startedBy?: { by?: unknown } } | null)?.startedBy?.by;
  return by === "continuation";
}

/** The start time ("10:00") of the session a continuation goes on with, as written at its start. */
function continuesAtOf(row: Pick<SessionRow, "plan">): string | null {
  const at = (row.plan as { startedBy?: { continuesAt?: unknown } } | null)?.startedBy?.continuesAt;
  return typeof at === "string" && at.trim() ? at : null;
}

/**
 * C3-left-8 (and the review of d1109-run-visible, blocking 3): whether "...; then your session
 * goes on." in a result written at `since` for a project is still true. It is while the
 * continuation (or a Start kept for the reset) is kept and no session of the project began since,
 * and once a continuation began after it (it went on by itself). After Cancel, Stop all, or a
 * session the person started instead, it is not: nothing went on by itself.
 */
export async function waitPromiseHolds(
  store: StateStore,
  projectId: string,
  since: string,
): Promise<boolean> {
  const later = (await store.session.forProject(projectId, { limit: 20 })).filter(
    (r) => r.created_at > since && !isIntakeSession(r),
  );
  if (later.some(startedByContinuation)) return true;
  if (later.length) return false;
  return !!(await keptContinuationOf(store, projectId)) || !!(await keptStartOf(store, projectId));
}

/**
 * A stored result as it reads now: unchanged unless it promises that the person's session goes
 * on and that no longer holds (`waitPromiseHolds`), then "...; then it runs at your next
 * Start." (`summaryAfterWait`). Every place that shows a session's stored result reads it so: the
 * session page, the Overview's Last result and its Read aloud, and the Inbox's Update line.
 */
export async function resultAfterWait(
  store: StateStore,
  projectId: string | null | undefined,
  since: string | null | undefined,
  text: string,
  /**
   * fixup-w8g-start-tail (review blocking 1): this install's device: a promise of a pull request
   * whose work the person's other computer kept reads "at a Start on your other computer"
   * (`prWaitsThereNext`). Absent: not rewritten so.
   */
  here?: { deviceId: string | null },
): Promise<string> {
  if (!projectId || !since) return text;
  if (text.startsWith(INTERRUPTED_UPDATE_LEAD))
    return interruptedNow(store, projectId, text).catch(() => text);
  const asked = await askFormAfterAnswer(store, projectId, since, text).catch(() => text);
  const now = await keptWorkGoneNow(store, projectId, asked, here).catch(() => asked);
  if (!now.includes(GOES_ON_CLAUSE)) return now;
  return (await waitPromiseHolds(store, projectId, since)) ? now : summaryAfterWait(now);
}

/**
 * A restart's Update once the tasks it named are done (the walk of 2026-12-23): "X" is done now.
 * Before, it went on saying that they are ready again.
 */
async function interruptedNow(store: StateStore, projectId: string, text: string): Promise<string> {
  if (!READY_AGAIN_PART.test(text)) return text;
  const named = (await store.task.forProject(projectId, {}, { limit: 10_000 })).filter((t) =>
    text.includes(`"${t.title}"`),
  );
  if (!named.length || named.some((t) => t.status !== "done")) return text;
  return text.replace(READY_AGAIN_PART, "$1 done now.");
}

/**
 * w8g-start-tail (W8g-sm2-holdgone): a stored result that said an accepted task's pull request
 * opens at the next Start once GitHub answers (`prWaitsNext`) reads, once that task's kept work is
 * gone from this computer (`PR_KEPT_GONE_REASON`), as the log and the row say it
 * (`prKeptGoneLine`). w8i-words-nc (W8h-st2-grouped, never cut): a sentence that names several
 * tasks (`prWaitsResultLine`) is read the same way, by its names: the tasks still waiting keep
 * the promise, the gone ones and the ones kept on the other computer get their own sentence
 * (before, it was left as written, so it promised a pull request for work that was gone).
 * live-early fixup 4 (W8j-stf-sourcewords): GitHub's limit sentences the same way
 * (`limitResultNow`); before, they kept promising a pull request for work that was gone.
 */
async function keptWorkGoneNow(
  store: StateStore,
  projectId: string,
  text: string,
  here?: { deviceId: string | null },
): Promise<string> {
  const one = text.includes("opens at your next Start once GitHub answers");
  const grouped = text.includes(PR_WAITS_GROUPED_TAIL);
  // live-early fixup 4, the sweep (W8j-stf-sourcewords): the limit's sentences too.
  const limited = text.includes("at your next Start once the limit lifts.");
  if (!one && !grouped && !limited) return text;
  const done = await store.task.forProject(projectId, { status: "done" }, { limit: 10_000 });
  const gone = new Set(done.filter((t) => t.reason === PR_KEPT_GONE_REASON).map((t) => t.id));
  // fixup-w8g-start-tail (review blocking 1): on the computer that did not keep the work, the
  // promise names the computer whose Start opens it, as the row and Next do there.
  const there = here ? await keptThereOf(store, done, here.deviceId) : new Set<string>();
  const byName = new Map(done.map((t) => [quotedWaitTitle(t.title), t] as const));
  const out = waitsNow(text, done, gone, there, byName, grouped);
  return limited
    ? limitResultNow(out, (name) => {
        const t = byName.get(name);
        if (!t) return null;
        return { title: t.title, at: gone.has(t.id) ? "gone" : there.has(t.id) ? "there" : "here" };
      })
    : out;
}

/** `keptWorkGoneNow` for the "once GitHub answers" sentences. */
function waitsNow(
  text: string,
  done: readonly TaskRow[],
  gone: ReadonlySet<string>,
  there: ReadonlySet<string>,
  byName: ReadonlyMap<string, TaskRow>,
  grouped: boolean,
): string {
  let out = text;
  for (const t of done) {
    if (gone.has(t.id)) {
      // w8i-redo-words (W8h-st2-polish): right after "Did 1 task: "X"." the line names it once
      // (the row's detail); before, 'Did 1 task: "X". "X": the work kept here for GitHub ...'.
      const did = `Did 1 task: "${t.title}". `;
      out = out
        .split(`${did}${prWaitsNext(t.title)}`)
        .join(`${did}${PR_KEPT_GONE_DETAIL}`)
        .split(prWaitsNext(t.title))
        .join(prKeptGoneLine(t.title));
    } else if (there.has(t.id))
      out = out.split(prWaitsNext(t.title)).join(prWaitsThereNext(t.title));
  }
  if (!grouped) return out;
  const name = quotedNamePattern([...byName.keys()].filter((n) => out.includes(n)));
  return out.replace(groupedPrWaits(name), (sentence, list: string, at: number) => {
    const names = list.match(new RegExp(name, "g")) ?? [];
    const more = Number(/ and (\d+) more$/.exec(list)?.[1] ?? 0);
    const waits: string[] = [];
    const goneTitles: string[] = [];
    const thereNames: string[] = [];
    for (const name of names) {
      const t = byName.get(name);
      if (t && gone.has(t.id)) goneTitles.push(t.title);
      else if (t && there.has(t.id)) thereNames.push(name);
      else waits.push(name);
    }
    if (!goneTitles.length && !thereNames.length) return sentence;
    // The tasks not named ("and N more") were kept by the same session, so on the same computer
    // as the named ones and in the same state: gone when every named one is gone; else they wait
    // with the named ones that wait, on the other computer when any named one waits there.
    // live-early fixup 5, the sweep (W8j-stf-sourcewords): before, with every named one gone,
    // they still read "One other task: its pull request opens at your next Start once GitHub
    // answers." beside the gone sentence. So every part names at least one task.
    const moreGone = goneTitles.length === names.length ? more : 0;
    const moreThere = !moreGone && thereNames.length ? more : 0;
    const moreHere = more - moreGone - moreThere;
    const group = (list: string[], extra: number, one: (title: string) => string, tail: string) => {
      const only = list.length === 1 && !extra ? byName.get(list[0] ?? "") : undefined;
      return only ? one(only.title) : `${namesList(list, extra)}${tail}`;
    };
    const parts: string[] = [];
    if (waits.length) parts.push(group(waits, moreHere, prWaitsNext, PR_WAITS_GROUPED_TAIL));
    if (thereNames.length)
      parts.push(group(thereNames, moreThere, prWaitsThereNext, PR_WAITS_THERE_GROUPED_TAIL));
    // w8i-redo-minor-a (W8i-rw-gonenames): all gone and exactly the tasks the "Did N tasks" line
    // right before lists: named once, there.
    const didAll =
      !parts.length && goneTitles.length + moreGone > 1
        ? didListOf(out.slice(0, at), name)
        : undefined;
    const sameTasks =
      didAll?.names.length === goneTitles.length &&
      didAll.more === moreGone &&
      goneTitles.every(
        (t) => didAll.names.includes(quotedWaitTitle(t)) || didAll.names.includes(`"${t}"`),
      );
    if (goneTitles.length)
      parts.push(
        sameTasks ? PR_KEPT_GONE_GROUPED_DETAIL : prKeptGoneResultLine(goneTitles, moreGone),
      );
    return parts.join(" ");
  });
}

/**
 * The quoted names of the "Did N tasks: ..." line that `before` ends with (the result's done
 * line, then one space), with the count of the ones it does not name ("and 1 more", live-early
 * fixup 5), or undefined when it ends otherwise or that line counts other than N.
 */
function didListOf(before: string, name: string): { names: string[]; more: number } | undefined {
  const m = new RegExp(
    `Did (\\d+) tasks: ((?:${name})(?:(?:, | and )${name})*)(?: and (\\d+) more)?\\. $`,
  ).exec(before);
  if (!m) return undefined;
  const names = m[2]?.match(new RegExp(name, "g")) ?? [];
  const more = Number(m[3] ?? 0);
  return names.length + more === Number(m[1]) ? { names, more } : undefined;
}

/**
 * `prWaitsResultLine`'s grouped sentence: up to three quoted names, then "and N more" (the names
 * are task titles as `quotedWaitTitle` writes them; read back only to find their tasks).
 */
function groupedPrWaits(name: string): RegExp {
  return new RegExp(
    `(${name}(?:(?:, | and )${name})*(?: and \\d+ more)?)${escapeRegExp(PR_WAITS_GROUPED_TAIL)}`,
    "g",
  );
}

/**
 * w8i-redo-minor-a, wave 8 (W8i-wnc-quoteregex): one quoted name in a stored sentence. The
 * project's quoted titles that the sentence holds come first, longest first, so a title with a double quote in it
 * ('"Fix the "Save" button"') is read whole; any other quoted text after them. Before, only
 * `"[^"\n]*"`, so such a title was found mid-name (' button"') and the sentence was left as
 * written or rewritten wrongly.
 */
function quotedNamePattern(names: Iterable<string>): string {
  const known = [...new Set(names)].sort((a, b) => b.length - a.length).map(escapeRegExp);
  return `(?:${[...known, '"[^"\\n]*"'].join("|")})`;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Quoted names as `quotedList` joins them, with "and N more" for the ones not named. */
function namesList(names: readonly string[], more: number): string {
  if (more > 0) return `${names.join(", ")} and ${more} more`;
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * CE-7's ask form in a stored result ('Waits for your answer: use your API key? The card ...',
 * or '"X" waits for ...'), with `names` the quoted titles it may hold. w8i-redo-minor-b
 * (W8i-ma-askquote, W8i-wnc-quoteregex's sibling): a title is matched whole
 * (`quotedNamePattern`); before, only `"[^"\n]*"`, so a title with double quotes of its own was
 * found mid-name and the rewrite cut it ('"Fix the "SaveWent on with your API key.').
 */
function askForm(names: Iterable<string>): RegExp {
  return new RegExp(
    `(Waits|${quotedNamePattern(names)} waits) for your answer: use ([^?\\n]+)\\? The card is in the Inbox\\.`,
  );
}

/** What every ask form holds, read before the project's titles are. */
const ASK_TAIL = " for your answer: use ";

/**
 * l4-cred-engine L4-creds-7 (live check 4, L4-creds-6): the ask form a session stored at its end
 * is true only while the stop's one ask card is open. Once it is answered (or closed), it reads
 * as what is true now: after Wait the plain wait ("Waits until 15:00 (your subscription's limit);
 * then your session goes on.", the goes-on rule then applies), after Use API key "Went on with
 * your API key.". The card is the stop's latest ask card filed before the result was written; a
 * notification already sent is not reworded.
 */
async function askFormAfterAnswer(
  store: StateStore,
  projectId: string,
  since: string,
  text: string,
): Promise<string> {
  if (!text.includes(ASK_TAIL)) return text;
  const titles = (await store.task.forProject(projectId, {}, { limit: 10_000 }))
    .flatMap((t) => [`"${t.title}"`, quotedWaitTitle(t.title)])
    .filter((n) => text.includes(n));
  const m = askForm(titles).exec(text);
  if (!m) return text;
  const sinceMs = Date.parse(since);
  // The ask cards are yes-or-no cards on no project and no task (`ensureAskCard`), read newest
  // first: before, every card oldest first, 500 at most, so on an install with more cards than
  // that the stop's card was never found and the stale form came back (review of L4-creds-7).
  const cards = (
    await store.humanRequest.list({ kind: "approval", project_id: null, task_id: null } as never, {
      limit: 500,
      orderBy: [
        { column: "created_at", direction: "desc" },
        { column: "id", direction: "desc" },
      ],
    })
  )
    .filter((r) => (r.change_card as { key?: unknown } | null)?.key === CREDENTIAL_ASK_KEY)
    .filter((r) => Date.parse(r.created_at) <= sinceMs + 1000)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const card = cards[0];
  if (!card || card.status === "open") return text;
  const facts = (card.change_card ?? {}) as Record<string, unknown>;
  const kind = (
    typeof facts.credential_kind === "string" ? facts.credential_kind : "subscription"
  ) as CredentialWait["kind"];
  const used = facts.outcome === "granted" || askAnswerOf(card.answer) === "use";
  const who = m[1] ?? "Waits";
  if (used) return text.replace(m[0], `Went on with ${otherCredentialOf(kind)}.`);
  const person = card.human_id
    ? await store.human.get(card.human_id).catch(() => undefined)
    : undefined;
  const wait: CredentialWait = {
    reason: (typeof facts.reason === "string" ? facts.reason : "limit") as CredentialWait["reason"],
    sourceId: typeof facts.source_id === "string" ? facts.source_id : "",
    kind,
    until: typeof facts.until === "string" ? facts.until : null,
  };
  const title = who === "Waits" ? undefined : who.slice(1, who.lastIndexOf('"'));
  const plain = waitSentence(wait, {
    nowMs: sinceMs,
    goesOn: await waitPromiseHolds(store, projectId, since),
    ...(person?.timezone ? { timezone: person.timezone } : {}),
    ...(title ? { title } : {}),
  });
  return text.replace(m[0], plain);
}

/** The words with the specialist in a person's words (`saidByName`: writer-marketing is "writer"). */
function said<T extends RunWords>(w: T): T {
  return { ...w, specialist: w.specialist ? (saidByName(w.specialist) ?? w.specialist) : null };
}

/** `run-words.ts`'s sentence with the registry's specialist key said as a person reads it. */
export function runText(
  w: RunWords & { projectName: string; nextProject?: string | null },
): string {
  return wordsText(said(w));
}

const fitted = (w: RunWords & { projectName: string; nextProject?: string | null }) =>
  runFit(said(w));

/**
 * The run indicator (d1109-run-visible, ADR 0118 point 12; D8, the owner, 2026-11-09: "it should
 * at least be very clear to a user when a run is ongoing. That should also be very visually clear
 * no matter where the person is."): one run state in the daemon's words, so the header's bar on
 * every page, Home's and the Overview's Working now, the Talk panel, the Sessions list's working
 * row, the desktop tray and the window title say the same sentence (design §5 rule 10: one place
 * per fact). `GET /running` answers `runViews`; `run.changed` carries it on `GET /events`; and
 * `/health.running` holds its first entry for a shell that reads only health.
 *
 * What it shows: every session that runs now (never the conversation's row, never a plan being
 * drafted), the critic's monthly check on known examples (a session on no project, as the critic
 * agent), a person start of another project that waits behind a running session (' · then Garden
 * site'), and a person's own session that ended to wait for its Claude credential and goes on by
 * itself (the kept continuation, d1109-starts-engine S-10): 'Quote page · waiting until 15:40,
 * then it goes on', with Cancel and no Stop. A Start the person kept for the reset and a held
 * hands-off start are said on their project's status line, not here (nothing runs for them yet).
 *
 * The words never carry an id; task titles are data, quoted and shortened (design §5).
 * d1109-cred-screens (CS-7) adds the share and key-month forms of the waiting state in place of
 * the generic 'waiting for Claude, then it goes on', ' on your API key' after a running task that
 * went on with the credential the person's choice puts second, ' · 1 task waits for your answer'
 * while tasks of the session wait on the ask card, and the entry's `links` (Answer while the ask
 * card is open, Change the allowance for the share).
 */

// --- The views ------------------------------------------------------------------------------------

/** A person's session kept to go on after its credential wait (S-10), as the indicator reads it. */
export interface WaitingContinuation {
  projectId: string;
  /** The session it goes on with, when known. */
  sessionId: string | null;
  /** When it was kept (the wait's start). */
  since: string | null;
  wait: RunWait;
  /** d1109-cred-screens (CS-7): the open ask card of its stop (Answer opens it). */
  answer?: string | null;
  /**
   * l4-cred-screens (L4-creds-16): why it waits for this credential, when only it can do the
   * work here ("Only your API key can read web pages here."): the entry's `explain`.
   */
  why?: string | null;
}

/** A link beside an indicator entry (`RunningView.links`): Answer, Change the allowance. */
type RunLink = { label: string; to: string };

/** CS-7: where the share's allowance is raised (Settings, the subscription's allowance). */
const ALLOWANCE_LINK: RunLink = { label: "Change the allowance", to: "/settings#plan-allowance" };

export interface RunIndicatorDeps {
  store: StateStore;
  /** The critic agent the monthly check runs as (its session has no project). */
  criticAgentId: string | null;
  /** The folds kept between reads, by session id (only the events after each are read). */
  folds: Map<string, RunFold>;
  /** The scheduler's waiting starts the person asked for, in order (the agent and project). */
  pendingPersonStarts(): { agentId: string; projectId: string | null | undefined }[];
  /** The person's sessions waiting to go on after a credential wait (kept continuations). */
  waitingContinuations(): Promise<WaitingContinuation[]>;
  /** The monthly check's budget in dollars and whether its calls run on the Claude plan. */
  calibration(sessionId: string): Promise<{ budgetUsdMicro: number; onPlan: boolean }>;
  /**
   * d1109-cred-screens (CS-7): the project's tasks that wait for the person's answer on the one
   * open ask card, and where the card is (`/inbox#card-<id>`); null when none waits on it.
   */
  askWaiting?(projectId: string): Promise<{ count: number; to: string } | null>;
  /**
   * w8g-own-devices (W8f-left-8): this computer's device row, the person's time zone and now, so
   * another device's session reads where it runs and, when that computer was not seen within the
   * claim's TTL, when it was last seen. Absent: every entry reads as this computer's.
   */
  here?(): Promise<RunHere>;
}

/** w8g-own-devices (W8f-left-8): which device is here, the person's zone and now. */
export interface RunHere {
  deviceId: string | null;
  timezone?: string | undefined;
  nowMs: number;
}

/** The words of another device's session whose computer is gone ('Club site · on your ...'). */
function goneText(
  projectName: string,
  seen: ElsewhereSeen,
  here: RunHere,
): { what: string; text: string } {
  const what = goneComputerWhat(seen, here);
  return { what, text: `${shortTitle(projectName, 40)} · ${what}` };
}

const RUNNING = ["planned", "running", "paused"] as const;

/** Whether a session row is the critic's monthly check (the critic agent, no project). */
export function isCalibrationSession(
  row: Pick<SessionRow, "agent_id" | "project_id" | "plan">,
  criticAgentId: string | null,
): boolean {
  if (row.project_id) return false;
  if (criticAgentId && row.agent_id === criticAgentId) return true;
  const summary = (row.plan as { summary?: unknown } | null)?.summary;
  return typeof summary === "string" && summary.startsWith("critic calibration");
}

/** A session's fold over its whole log, reading only the events after the one kept (`folds`). */
async function foldOf(
  store: StateStore,
  folds: Map<string, RunFold>,
  sessionId: string,
): Promise<RunFold> {
  let fold = folds.get(sessionId) ?? emptyRunFold();
  for (;;) {
    const page = await store.event.list(sessionId, fold.afterSeq, 500);
    fold = foldRunEvents(fold, page);
    if (page.length < 500) break;
  }
  folds.set(sessionId, fold);
  return fold;
}

/** The folds kept for a store, so the bar and the Sessions list read each log once (in order). */
const storeFolds = new WeakMap<StateStore, Map<string, RunFold>>();
/** Kept folds at most: the oldest goes first (`runViews` drops the ended sessions' folds). */
const FOLDS_KEPT = 200;

/**
 * The run folds kept for this store: compose's run indicator (`RunIndicatorDeps.folds`) and the
 * Sessions list's working row (`sessionRunText`) share them, so both fold the same whole log
 * and say the same sentence however many steps a task has taken.
 */
export function runFoldsOf(store: StateStore): Map<string, RunFold> {
  let folds = storeFolds.get(store);
  if (!folds) {
    folds = new Map();
    storeFolds.set(store, folds);
  }
  return folds;
}

/**
 * The run indicator's entries now: the running sessions (the person's agent first, then the
 * critic's monthly check), each with what it does, then the person's sessions waiting to go on
 * whose project has no running session. Empty when nothing runs or waits.
 */
export async function runViews(deps: RunIndicatorDeps): Promise<RunningView[]> {
  const rows = (
    await deps.store.session.list({ status: [...RUNNING] } as never, {
      orderBy: [{ column: "created_at" }, { column: "id" }],
      limit: 50,
    })
  ).filter((r) => r.summary !== "conversation" && !isIntakeSession(r));
  const live = new Set(rows.map((r) => r.id));
  for (const id of [...deps.folds.keys()]) if (!live.has(id)) deps.folds.delete(id);
  const nameOf = async (projectId: string | null | undefined) =>
    projectId
      ? ((await deps.store.project.get(projectId).catch(() => undefined))?.name ?? null)
      : null;
  const pending = deps.pendingPersonStarts();
  const here = deps.here ? await deps.here().catch(() => undefined) : undefined;
  const views: RunningView[] = [];
  const busy = new Set<string>();
  for (const row of rows) {
    if (isCalibrationSession(row, deps.criticAgentId)) {
      const c = await deps.calibration(row.id);
      const f = fitted({ projectName: CALIBRATION_NAME, state: "calibrating" });
      views.push({
        key: row.id,
        sessionId: row.id,
        projectId: null,
        projectName: CALIBRATION_NAME,
        state: "calibrating",
        what: f.what,
        text: f.text,
        since: row.started_at ?? row.created_at,
        stop: stopChoices("calibrating"),
        cancel: false,
        nextProject: null,
        explain: calibrationExplain(c),
      });
      continue;
    }
    const projectName = await nameOf(row.project_id);
    if (!row.project_id || !projectName) continue;
    busy.add(row.project_id);
    const fold = await foldOf(deps.store, deps.folds, row.id);
    const stopping = row.status === "paused";
    const state: RunState = stopping ? "stopping" : fold.phase;
    // A person start of another project waits behind this session: named once, the first.
    const behind = pending.find(
      (p) => p.agentId === row.agent_id && p.projectId && p.projectId !== row.project_id,
    );
    const then = behind ? await nameOf(behind.projectId) : null;
    // CS-7: the question on the ask card that tasks of this session wait for, with Answer.
    const asking = deps.askWaiting ? await deps.askWaiting(row.project_id).catch(() => null) : null;
    const words: RunWords = {
      state,
      taskTitle: state === "between" || state === "planning" ? null : fold.taskTitle,
      others: othersAtWork(fold),
      specialist: fold.specialist,
      // CS-7: the running task went on with the credential the person's choice puts second.
      ...(state === "working" && fold.on ? { on: fold.on } : {}),
      ...(asking && asking.count > 0 ? { asking: asking.count } : {}),
      // w8h-words-redo (W8g-sm2-runbar): a continuation that plans says whose session it goes
      // on with, as its Sessions row does (before: '<project> · plans the session').
      ...(startedByContinuation(row) ? { continues: { at: continuesAtOf(row) } } : {}),
      // sk-stopfix (W8j-sgfu-laterow): '<project> · reads the project's skills' while it does.
      ...(state === "planning" && fold.preparing ? { preparing: fold.preparing } : {}),
    };
    // w8g-own-devices (W8f-left-8): another device's session says where it runs, and when that
    // computer was not seen within the claim's TTL, when it was last seen (never that it works).
    const seen = here ? await elsewhereOf(deps.store, row, here).catch(() => null) : null;
    const f =
      seen?.gone && here
        ? goneText(projectName, seen, here)
        : fitted({ ...words, projectName, nextProject: then });
    views.push({
      key: row.id,
      sessionId: row.id,
      projectId: row.project_id,
      projectName,
      state,
      what: f.what,
      text: f.text,
      since: row.started_at ?? row.created_at,
      // w8h-own-devices-rest (W8g-od2-stopmenu, never cut): this computer cannot stop another
      // device's session (POST /sessions/:id/stop and /pause refuse it), so its entry offers
      // only Stop all, which stops this computer's sessions, and the open menu says the true
      // sentence those routes answer (`runsElsewhereSentence`: where it runs, or when its computer
      // was last seen). Before, Stop after this task and Stop now were offered with their usual
      // lines ("It goes back to Ready; ..."), and only the press refused.
      stop: seen ? ["all"] : stopChoices(state),
      cancel: false,
      nextProject: seen?.gone ? null : then,
      explain: seen && here ? runsElsewhereSentence(row, seen, here) : null,
      ...(asking && asking.count > 0 ? { links: [{ label: "Answer", to: asking.to }] } : {}),
      ...(seen ? { elsewhere: seen.gone ? ("gone" as const) : ("running" as const) } : {}),
    });
  }
  // The person's own sessions that wait to go on, when nothing of their project runs now.
  for (const w of await deps.waitingContinuations()) {
    if (busy.has(w.projectId)) continue;
    const projectName = await nameOf(w.projectId);
    if (!projectName) continue;
    busy.add(w.projectId);
    const f = fitted({ projectName, state: "waiting", wait: w.wait });
    // CS-7: Answer while its ask card is open; Change the allowance for the share.
    const links: RunLink[] = [
      ...(w.answer ? [{ label: "Answer", to: w.answer }] : []),
      ...(w.wait.kind === "share" ? [ALLOWANCE_LINK] : []),
    ];
    views.push({
      key: `wait:${w.projectId}`,
      sessionId: w.sessionId,
      projectId: w.projectId,
      projectName,
      state: "waiting",
      what: f.what,
      text: f.text,
      since: w.since,
      stop: stopChoices("waiting"),
      cancel: true,
      nextProject: null,
      explain: w.why ?? null,
      ...(links.length ? { links } : {}),
    });
  }
  return views;
}

/**
 * `/health.running`: the indicator's first entry for the desktop's tray and window title: a
 * project's running session, else the critic's monthly check (marked `check`: the title names it,
 * not "Forerunner — Forerunner is working"), else a session that only waits to go on.
 */
export function runningHealth(views: readonly RunningView[]): RunningHealth | null {
  // w8g-own-devices (W8f-left-8): a session whose computer is gone is not said to run here.
  const first =
    views.find(
      (v) => v.state !== "waiting" && v.state !== "calibrating" && v.elsewhere !== "gone",
    ) ??
    views.find((v) => v.state === "calibrating") ??
    views[0];
  if (!first) return null;
  return {
    projectName: first.projectName,
    what: first.what,
    text: first.text,
    waiting: first.state === "waiting" || first.elsewhere === "gone",
    ...(first.state === "calibrating" ? { check: true } : {}),
  };
}

/**
 * One working session's words, as the indicator says them (the Sessions list's working row,
 * d1109-sessions' `workingWords`): '<project> · <what>'. It folds the session's whole log, as the
 * bar does, through the store's kept folds (`runFoldsOf`): a window of the newest events lost a
 * long task's task.started among its steps (one task.step per tool call) and said 'plans the
 * session' (the review of d1109-run-visible). The session's own row decides Stop after this task
 * (paused); the critic's monthly check reads its own words.
 */
export async function sessionRunText(
  store: StateStore,
  row: Pick<
    SessionRow,
    "id" | "agent_id" | "project_id" | "plan" | "status" | "runner" | "device_id" | "updated_at"
  >,
  criticAgentId: string | null = null,
  here?: RunHere,
): Promise<string> {
  if (isCalibrationSession(row, criticAgentId))
    return runText({ projectName: CALIBRATION_NAME, state: "calibrating" });
  const projectName = row.project_id
    ? ((await store.project.get(row.project_id).catch(() => undefined))?.name ?? "")
    : "";
  // w8g-own-devices (W8f-left-8): as the bar, another device's session whose computer is gone.
  const seen = here ? await elsewhereOf(store, row, here).catch(() => null) : null;
  if (seen?.gone && here) return goneText(projectName || "Your project", seen, here).text;
  const folds = runFoldsOf(store);
  const fold = await foldOf(store, folds, row.id);
  // The one read now goes last, so the oldest kept is the one dropped.
  folds.delete(row.id);
  folds.set(row.id, fold);
  for (const oldest of folds.keys()) {
    if (folds.size <= FOLDS_KEPT) break;
    folds.delete(oldest);
  }
  const state: RunState = row.status === "paused" ? "stopping" : fold.phase;
  return runText({
    projectName: projectName || "Your project",
    state,
    taskTitle: state === "between" || state === "planning" ? null : fold.taskTitle,
    others: othersAtWork(fold),
    specialist: fold.specialist,
    // sk-stopfix (W8j-sgfu-laterow): as the bar, while it reads the project's skills.
    ...(state === "planning" && fold.preparing ? { preparing: fold.preparing } : {}),
  });
}
