/**
 * Who a session log line is for (core-experience design §3.7), with no store and nothing that
 * needs Node: the daemon's `eventView`, the shared state service's and the UI's stand-in daemon
 * (`apps/ui/test/fake-daemon.ts`) split the log the same way.
 *
 * `person`: what a person follows a session by (a task started, what it changed, how it ended,
 * what the critic said, what needs them), at most about eight lines per task, shown by default.
 * `detail`: the internals (the brief, memory, peers, the queue, each tool step, the review's
 * measurements, notifications), shown under Details. Before, every event was one line of the
 * same weight: about 80 lines for a session of three tasks, with event type names, markdown cut
 * mid-word and the notification channels that were not set up.
 */
export type EventAudience = "person" | "detail";

/**
 * W15B-14: the review-only pass (W15-27) goes on in this session ("The critic reviews "X": its
 * work was done in an earlier session."). Its own type, never a `task.started`: no run follows
 * and no `task.finished` ends it, and the readers of the task in flight (the session view, the
 * project's header, the chat's "# Working now", the UI's `currentFromLog`) take the last
 * `task.started` for one.
 */
export const REVIEW_RESUMED_EVENT = "critic.review_resumed";

/**
 * D4 (d1109-oversize-start): the session took the task larger than its work budget after the
 * work that fits, with what was left ('Took "Build the shop", larger than this session's work
 * budget, with about CHF 2.80 left.'). Once, when taken.
 */
export const TOOK_LARGER_EVENT = "session.took_larger";

/**
 * d1109-oversize-pause (OP-5): a task paused at its specialist's limit per run goes on in the
 * same session from where it stopped ('The coder goes on with "Build the shop" from where it
 * stopped.'). Once per run again.
 */
export const TASK_CONTINUES_EVENT = "session.task_continues";

/**
 * d1109-starts-engine (S-7, S-10; ADR 0118): work made ready while the session ran joined it
 * ('Took "Fix the footer", made ready while it ran (about CHF 0.30).'); work that asked and did
 * not fit, at the end ('Left for your next Start: "D" (about CHF 0.50).'); and a session that
 * goes on with the person's earlier one ('Goes on with your session of 14:05.'). The promise
 * at the start (`session.promised`) is a detail line.
 */
export const JOINED_EVENT_TYPE = "session.joined";
export const LEFT_FOR_NEXT_START_EVENT_TYPE = "session.left_for_next_start";
export const CONTINUES_EVENT_TYPE = "session.continues";
export const PROMISED_EVENT_TYPE = "session.promised";

/**
 * d1109-selftasks-run (ADR 0119): one task check at a boundary ('Checked the task list after
 * "Create the page": no change (CHF 0.01).'). l4-selftasks-108 (ADR 0119 point 9, dated note of
 * 2026-11-22; live check 4: the person-level lines added up to less than the session's spend):
 * a person line with its cost on its row; a check that made no call (`called: false`, every
 * line read like an instruction) stays a detail.
 */
export const TASK_CHECKED_EVENT = "session.task_checked";
/**
 * l4-selftasks-104: what a check left out, in words ('Left out (and 1 more): adding "X":
 * …'), a Details line beside the check's own.
 */
export const TASK_CHECK_LEFT_OUT_EVENT = "session.task_check_left_out";

/**
 * skills-run (SK-9, ADR 0124): a run with skills says which when it starts ('Skills for this run,
 * from this project's repository at 1a2b3c4: release-notes.'), and each skill it read with use_skill
 * ('Read the release-notes skill.'). Both are the person's lines; the run's Run row keeps the
 * same list (`SKILLS_ARTIFACT_KEY`).
 */
export const RUN_SKILLS_EVENT = "task.skills";
export const SKILL_READ_EVENT = "task.skill_read";
/**
 * skills-run fixup (SK-2, SK-3; ADR 0124 items 7 and 11): a skill a run could not use, said to the
 * person: a read the hooks refused ('release-notes was switched off while this task ran, so it
 * could not be read.'), and a skill the run left out ('release-notes was switched on after this
 * session started; it is used from the next session.'). Before, both were Details lines, and a
 * refused read said "was not allowed to use use skill".
 */
export const SKILL_NOTE_EVENT = "task.skill_note";
/**
 * helpers-core (HL-4, R-lateusage): what a stopped run (a task's run or its helper) reported
 * after it returned, booked to the ledger, its Run row and its task, said on its own line with
 * that cost, so the person's lines and Details add up to the session's spend. Before, that late
 * cost reached the ledger but no line, and the session row only when it landed before the end.
 */
export const LATE_COST_EVENT = "task.late_cost";

/**
 * helpers-visible (HL-11, ADR 0125): a helper's events (the names `helpers/tools.ts` exports; this
 * file imports nothing). Its start, its end with what it cost, and what its asker kept of it are
 * the person's lines; a refused ask is, only when the person can act on it (`HELPER_PERSON_REFUSALS`).
 */
export const HELPER_EVENT_TYPES = [
  "helper.started",
  "helper.finished",
  "helper.used",
  "helper.refused",
] as const;

/**
 * The refusals the person's log tells: their switch, turned off while the run ran, and a budget
 * with no room for a helper. The rest (`HELPER_DETAIL_REFUSALS`: a busy helper, the limit per run,
 * an incomplete brief, a helper asking for one) are the run's own matters, under Details. The
 * codes are a closed set (`HelperRefusalCode`); the rule names the Details ones, so an unmarked
 * line of a person type stays a person line, as for every other type.
 */
export const HELPER_PERSON_REFUSALS: ReadonlySet<string> = new Set([
  "helpers_off",
  "helper_no_room",
]);
export const HELPER_DETAIL_REFUSALS: ReadonlySet<string> = new Set([
  "helper_busy",
  "helper_limit",
  "brief_incomplete",
  "depth_exceeded",
]);

/** The types a person reads by default; every other type is a detail. */
export const PERSON_EVENT_TYPES: ReadonlySet<string> = new Set([
  "session.started",
  "session.paused",
  "session.plan_filed",
  "session.plan_approved",
  "session.stopped",
  // R0-16 (U-116): the tasks an outer 80% line kept from starting.
  "session.budget_line",
  "session.error",
  "session.ended",
  "session.sandbox_waiting",
  TOOK_LARGER_EVENT,
  TASK_CONTINUES_EVENT,
  JOINED_EVENT_TYPE,
  LEFT_FOR_NEXT_START_EVENT_TYPE,
  CONTINUES_EVENT_TYPE,
  TASK_CHECKED_EVENT,
  "task.started",
  RUN_SKILLS_EVENT,
  SKILL_READ_EVENT,
  SKILL_NOTE_EVENT,
  LATE_COST_EVENT,
  ...HELPER_EVENT_TYPES,
  "task.files",
  "task.finished",
  "task.retrying",
  "task.sandbox_waiting",
  "task.moved_while_running",
  "task.blocked_by_findings",
  REVIEW_RESUMED_EVENT,
  "critic.verdict",
  "critic.review_failed",
  "critic.review_paused",
  "pr.merged",
  "pr.left_open",
  "pr.merge_failed",
  "budget.warning",
  "billing.fallback",
  "billing.switch",
  "billing.back",
  "peer.overlap",
  // w8-status-read: GitHub's status not read (the work goes on), a heads-up, flagged GitHub text.
  "github.status_unread",
  "github.heads_up",
  "github.flagged",
  // w8g-github-work (W8f-left-1): a task that waits for GitHub, kept work, its pull request opened.
  "github.waits",
  "change",
  "chat.human",
  "chat.reply",
]);

/**
 * The skips of a task left to another Forerunner's work (W8-read-2, -7), and, w8f-feed-nc
 * (W8e-left-6, -43), of one that waits for another Forerunner's pull request: each carries its
 * own line, said to the person.
 */
export const LEFT_TO_OTHERS_REASONS: ReadonlySet<string> = new Set([
  "announced_on_github",
  "announced_first",
  "same_work_waiting",
  "waits_for_pull_request",
  // w8h-github-work-rest (W8f-left-2): the same work merged by another Forerunner.
  "same_work_merged",
]);

/**
 * Who the line of an event is for (the session page shows `person` lines, Details the rest).
 * The runner marks what a line depends on in the payload, so the live stream and a reload split
 * the log the same way: `again` (the task already started in this session), `handedFrom` (the
 * specialist before, when another one takes over), `review` (the critic reviews the run next)
 * and `couldNot` (the run said it could not do the work; the critic's line quotes it).
 */
export function eventAudience(type: string, p: Record<string, unknown> = {}): EventAudience {
  // w8-status-read (W8-read-2, -7): a task left to another Forerunner, or given up because its
  // announcement was second, is said to the person; any other skip stays a detail.
  // w8i-redo-words (W8h-ghw3-repeat): a hold an earlier Start already said (`repeat`) is a detail.
  if (type === "task.skipped")
    return LEFT_TO_OTHERS_REASONS.has(String(p.reason ?? "")) && p.repeat !== true
      ? "person"
      : "detail";
  if (!PERSON_EVENT_TYPES.has(type)) return "detail";
  // A run the person's own stop ended is told once, by the stop's line ("Stopped by you
  // during ..."), not again as a finished task.
  if (type === "task.finished" && p.outcome === "killed") return "detail";
  // A credential stopped the run (U-078): its `billing.fallback` line says what happened and
  // what comes next ("... waits until 15:40 ... and starts by itself."), once.
  if (type === "task.finished" && p.outcome === "usage_limit") return "detail";
  // A second task waiting for the same credential (the leftovers of wave 7): the first one's
  // line and the session's end say the wait; the rest are details.
  if (type === "billing.fallback" && p.repeat === true) return "detail";
  // C5-left-1 (CE-11): a stop's switch is told once per session; a later task's is a detail.
  if (type === "billing.switch" && p.repeat === true) return "detail";
  if (type === "helper.refused" && HELPER_DETAIL_REFUSALS.has(String(p.code ?? "")))
    return "detail";
  // l4-selftasks-108: a task check that made no call (nothing to pay, nothing changed).
  if (type === TASK_CHECKED_EVENT && p.called === false) return "detail";
  // A retry in the same session is told by what came of it (design §3.7: about eight lines per
  // task; the walk's failing task had twelve): the same specialist starting again is a detail,
  // another one taking over is not.
  if (type === "task.started" && p.again === true && typeof p.handedFrom !== "string")
    return "detail";
  // The critic's line says how a reviewed run that could not do the work ended: the design's one
  // line ('The designer could not …: "…". Trying again.'), which also shows the run's CHF
  // (`lineCostUsdMicro`). The run's own line is then a detail.
  // live-early (W8j-lce-retrylogcost; L4-money-110 back): every other run keeps its own line
  // with its CHF, a retry the critic sent back included ('The coder tried "X" again (CHF 0.02).'),
  // so the person's lines add up to the session's spend. Before, a retry's line was a detail and
  // the critic's line after it showed only the review's figure.
  if (type === "task.finished" && p.review === true && typeof p.couldNot === "string")
    return "detail";
  return "person";
}

/**
 * live-early (W8j-lce-retrylogcost): the CHF a person line shows, in USD micro. A critic's line
 * that tells a run that could not do the work (`couldNot`; that run's own line is a detail) also
 * shows the run's spend, which the runner writes as `runCostUsdMicro`. Details shows that run's
 * figure on the run's own line and the review's on its `critic.review` line, so it shows the
 * critic's line without either (`detailCostUsdMicro`).
 */
export function lineCostUsdMicro(
  type: string,
  p: Record<string, unknown>,
  ownUsdMicro: number,
): number {
  const run = p.runCostUsdMicro;
  const told =
    // helpers-core (HL-4): a person's stop tells the runs it ended ("Stopped by you during …";
    // their own lines are details), so its line shows what they spent (a helper's on its own line).
    type === "session.stopped" ||
    ((type === "critic.verdict" ||
      type === "critic.review_failed" ||
      type === "critic.review_paused") &&
      typeof p.couldNot === "string");
  return told && typeof run === "number" && Number.isFinite(run) && run > 0
    ? ownUsdMicro + Math.round(run)
    : ownUsdMicro;
}

/** The review a log line names (`reviewId`), if any. */
export function reviewIdOf(p: unknown): string | null {
  const id =
    p && typeof p === "object" && !Array.isArray(p)
      ? (p as Record<string, unknown>).reviewId
      : undefined;
  return typeof id === "string" && id ? id : null;
}

/**
 * fixup live-early (B2): the CHF a line shows under Details, in USD micro. Every review has its
 * own line, "Critic review of the work … CHF x." (`critic.review`, a detail), which carries what
 * the review cost. A line that names the same review (the critic's verdict, the session review's
 * line) carries that figure too, for the person's lines, where the review's own line is not
 * shown; under Details it shows only what is beyond the review's own line (`reviewed`, the
 * session's review costs by review id), so each figure is on one line in each view and both
 * views add up to the session's spend. Before, the review's CHF showed twice under Details (spent
 * 155722, Details 256529 on the reviewer's run).
 */
export function detailCostUsdMicro(
  type: string,
  p: Record<string, unknown>,
  ownUsdMicro: number,
  reviewed?: ReadonlyMap<string, number>,
): number {
  if (type === "critic.review" || !reviewed) return ownUsdMicro;
  const id = reviewIdOf(p);
  const told = id ? reviewed.get(id) : undefined;
  return told === undefined ? ownUsdMicro : Math.max(0, ownUsdMicro - told);
}

/**
 * fixup2 live-early (N5, W8j-lce-retrylogcost): the words a log line's text says its own cost in,
 * when it says it at its end: a run's line ('Finished "X" (CHF 0.02).', 'The coder tried "X"
 * again (CHF 0.02).') and a review's ("Critic review of the work …, CHF 0.03."). `figure` is the
 * line's own cost (`costUsdMicro`, the event's cost) as its text words it ("CHF 0.02", from
 * `chfOf`). The session page shows each line's CHF as its part of the session's spend, the
 * rounded running total, so the figures add up to the spend at the centimes shown; where that
 * part reads otherwise than the line's own figure, the page says it in these words' place, so a
 * line never says two figures. None when the text does not end with the line's own figure.
 *
 * fixup3 live-early (R3): a run paused or stopped at a limit says what it spent inside its own
 * sentence ('"X" paused before its budget of CHF 0.04 ran out: it spent CHF 0.03 and listed 2
 * things left to do.', '"X" stopped at its budget of CHF 0.04: it spent CHF 0.03, and its next
 * step would have gone over.', '... after spending CHF 0.04.'), where the budget and the room
 * kept for its review are figures too. Its quote is that "spent" figure, found by its words (the
 * last "it spent", "this run spent" or "after spending"; the run's sentence comes after the
 * task's title), since the sentence was written at the day's rate of the run and need not read
 * as `figure` does today. Before, only lines that end with their figure had one, so the paused
 * line said "it spent CHF 0.03" beside its CHF 0.02 in the column (review2 live-early, R3).
 * `at` is where the quote starts in `text`: the room kept for its review can read the same.
 */
export function costQuoteOf(
  type: string,
  p: Record<string, unknown>,
  ownUsdMicro: number,
  figure: string,
  text: string,
): CostQuote | undefined {
  const cost = p.costUsdMicro;
  if (typeof cost !== "number" || cost !== ownUsdMicro || !(cost > 0)) return undefined;
  if (type === "task.finished" && p.outcome === "paused") {
    // A01 (W8j-lce-quotematch): the run's own sentence, where the line wrote it (after the
    // task's name), never a title or the model's words that read like it.
    const from = runSentenceAt(p, text);
    if (from < 0) return undefined;
    const sentence = text.slice(from);
    const m = RUN_SPENT_WORDS.exec(sentence);
    const quote = m?.[2];
    if (!m || !quote) return undefined;
    const at = m.index + (m[1]?.length ?? 0);
    const most = runQuoteMost(sentence.slice(0, at), sentence.slice(at + quote.length), quote);
    return {
      costQuote: quote,
      costQuoteAt: from + at,
      ...(most === undefined ? {} : { costQuoteMost: most }),
    };
  }
  // As the line says it (`moneyWords`): never "CHF 0.00" for a cost above zero.
  const words = figure === "CHF 0.00" ? "less than CHF 0.01" : figure;
  if (type === "task.finished") {
    // A01 (W8j-lce-quotematch): only a run's "finished" or "tried again" line says its cost, at
    // its end ('The coder finished "X" (CHF 0.02).'); a failed run's line ends with the model's
    // words, which can read "(CHF 0.02).".
    if (typeof p.outcome === "string" && WORDS_OF_THEIR_OWN.has(p.outcome)) return undefined;
    const line = new RegExp(
      `^[^"]+ (?:finished|tried) (?:"[^"]*"|the task)(?: again)? \\(${escaped(words)}\\)\\.$`,
    );
    return line.test(text)
      ? { costQuote: words, costQuoteAt: text.length - words.length - 2 }
      : undefined;
  }
  // helpers-visible (HL-11): a helper's end says its cost inside its sentence ("The coder's
  // helper finished in 2 min for CHF 0.07: ..."), once, after how long it ran (A01,
  // W8j-lce-quotematch: there and nowhere else).
  if (type === "helper.finished") {
    const m = new RegExp(
      `^(The .+?'s helper (?:finished in|stopped at (.+?) after|was stopped with .+? after|ran out of time after|failed after) (?:less than a minute|\\d+ min) for )${escaped(words)}(?![\\d.])`,
    ).exec(text);
    const head = m?.[1];
    if (!m || !head) return undefined;
    // A01: stopped at a cap it did not pass, its part reads no more than that cap.
    const cap = m[2] ? centimesIn(m[2]) : undefined;
    const most = cap !== undefined && centimesOfWords(words) <= cap ? cap : undefined;
    return {
      costQuote: words,
      costQuoteAt: head.length,
      ...(most === undefined ? {} : { costQuoteMost: most }),
    };
  }
  // A01 fix-up 2: the review's line says a cost under a centime as "less than CHF 0.01" too.
  if (type === "critic.review")
    return text.endsWith(`, ${words}.`)
      ? { costQuote: words, costQuoteAt: text.length - words.length - 1 }
      : undefined;
  return undefined;
}

/** A line's own cost as its text says it (`costQuoteOf`). */
export interface CostQuote {
  costQuote: string;
  costQuoteAt: number;
  /**
   * A01 (the sibling of W8j-lce-stopquote): the most the line's part of the session's spend may
   * read in `costQuote`'s place, in whole centimes, for its sentence to stay true: the limit it
   * names less the room it keeps for its review ('paused before its budget of CHF 0.06 ran out:
   * it spent CHF 0.03 ...; CHF 0.03 is kept for its review'), or a helper's cap ('stopped at its
   * cap of CHF 0.29 after 3 min for CHF 0.29'), where the run's own figure is within it. Before,
   * a part a centime over its own figure could read past it. Absent: no bound. (The task's spend
   * in all the sentence names after the run's is the page's to keep apart: `sayPart`.)
   */
  costQuoteMost?: number;
}

/** The outcomes whose line says the model's words, or no cost: never a quote of the run's cost. */
const WORDS_OF_THEIR_OWN = new Set([
  "failed",
  "timeout",
  "budget_exceeded",
  "paused",
  "killed",
  "usage_limit",
  "needs_human",
]);

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Where a paused or stopped run's sentence starts in its line ('"X" paused before ...'): the line
 * is the task's name, then the run's summary without its "The run " (`describeEvent`). A title
 * never holds a double quote (`quoted` makes them single), so a line written without its summary
 * starts its sentence after the name's closing quote. -1: the line says no sentence of the run's.
 */
function runSentenceAt(p: Record<string, unknown>, text: string): number {
  const summary = typeof p.summary === "string" ? p.summary : "";
  if (summary) {
    if (!summary.startsWith("The run ")) return -1;
    const rest = summary.slice("The run ".length);
    return text.endsWith(` ${rest}`) ? text.length - rest.length : -1;
  }
  if (text.startsWith('"')) {
    const close = text.indexOf('"', 1);
    return close > 0 ? close + 1 : -1;
  }
  return text.startsWith("The task ") ? "The task ".length : -1;
}

const CHF_WORDS = "(?:less than )?CHF [\\d',]+\\.\\d\\d";
const ROOM_BEFORE = new RegExp(`, less the (${CHF_WORDS}) kept for its review`);
const ROOM_AFTER = new RegExp(`^[^;]*; (${CHF_WORDS}) is kept for its review`);

/**
 * The most a run's part may read in its sentence (`CostQuote.costQuoteMost`): `before` is the
 * sentence up to the quote ('paused before its budget of CHF 0.06 ran out: it spent '), `after`
 * what follows it. None where the run's own figure is above it (a run that went over its limit
 * says so).
 */
function runQuoteMost(before: string, after: string, quote: string): number | undefined {
  const bounds: number[] = [];
  if (!before.endsWith(", after spending ")) {
    const lessThe = ROOM_BEFORE.exec(before);
    const room = lessThe?.[1] ?? ROOM_AFTER.exec(after)?.[1];
    const limit = centimesIn(lessThe ? before.slice(0, lessThe.index) : before);
    if (limit !== undefined) bounds.push(limit - (room ? centimesOfWords(room) : 0));
  }
  const most = bounds.length > 0 ? Math.min(...bounds) : undefined;
  return most !== undefined && most >= centimesOfWords(quote) ? most : undefined;
}

/** The first CHF figure in `words`, in whole centimes. */
function centimesIn(words: string): number | undefined {
  const m = /CHF ([\d',]+)\.(\d\d)/.exec(words);
  return m?.[1] && m[2] ? Number(m[1].replace(/[',]/g, "")) * 100 + Number(m[2]) : undefined;
}

/** "CHF 0.03" as 3 centimes, "CHF 1'234.50" as 123450; "less than CHF 0.01" as 0. */
export function centimesOfWords(words: string): number {
  return words.startsWith("less than ") ? 0 : (centimesIn(words) ?? 0);
}

/**
 * The words a paused or stopped run's sentence says its own spend in (`pauseSentence`): "it
 * spent CHF 0.03", "this run spent CHF 0.03, CHF 0.05 in all," (the first figure is the run's),
 * "after spending CHF 0.04"; group 2 is the figure, as `moneyWords` words it. A01
 * (W8j-lce-quotematch): read in the run's own sentence only, its first.
 */
const RUN_SPENT_WORDS =
  /(: it spent |: this run spent |, after spending )((?:less than )?CHF [\d',]+\.\d\d)/;
