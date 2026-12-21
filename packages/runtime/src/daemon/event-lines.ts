/**
 * Plain sentences for the session log (U-074). The live view printed the event type and its raw
 * JSON for every type `describeEvent` had no line for (`peers.feed`, `queue.consumed`,
 * `docs.status_written`, `critic.review`, `memory.*`, `notification` and others), and spoke of
 * tiers, verdicts and USD. Every type a session writes has a sentence here or in
 * `describeEvent` (`views.ts`); an unknown one gets its type in words and its warning, never
 * JSON. Money is CHF at the day's rate.
 */
import { formatChf, rowsTotal, usdToChfMicro } from "@forerunner/billing";
import { branchWords } from "@forerunner/capabilities";
import { quotedWords, saidByName } from "@forerunner/critic";
import { AUTONOMY_NAMES } from "../enforcement/autonomy.ts";
import { helperEventLine } from "../helpers/event-line.ts";
import {
  HELPER_FINISHED_EVENT,
  HELPER_REFUSED_EVENT,
  HELPER_STARTED_EVENT,
  HELPER_USED_EVENT,
} from "../helpers/tools.ts";
import { hostUpdatingWords } from "../loop/merge-mode.ts";
import { CREDENTIAL_WAIT_STOP, HANDOVER_CLAUDE_STOP } from "../session/credential-wait.ts";
import { aboutWords, moneyWords, moneyWordsFirst } from "../session/money-words.ts";
import { SKILLS_READ_EVENT, SKILLS_READING_EVENT } from "../session/preparing-events.ts";
import {
  endWordsReason,
  KEPT_PR_STILL_WAITS_END,
  NOTHING_LEFT_END,
  reviewWaitsWords,
  sessionStatusText,
} from "../session/stop-words.ts";
import {
  CONTINUES_EVENT_TYPE,
  JOINED_EVENT_TYPE,
  LATE_COST_EVENT,
  LEFT_FOR_NEXT_START_EVENT_TYPE,
  PROMISED_EVENT_TYPE,
  REVIEW_RESUMED_EVENT,
  RUN_SKILLS_EVENT,
  SKILL_NOTE_EVENT,
  SKILL_READ_EVENT,
  TASK_CONTINUES_EVENT,
  TOOK_LARGER_EVENT,
} from "./event-audience.ts";
import { continuesLine, takenLine } from "./oversize-words.ts";
import { balancedCut } from "./quoted-title.ts";
import { startedByOfValue, startedLine } from "./started-by-words.ts";

type Payload = Record<string, unknown>;

const str = (p: Payload, k: string): string => (typeof p[k] === "string" ? (p[k] as string) : "");
const num = (p: Payload, k: string): number =>
  typeof p[k] === "number" && Number.isFinite(p[k]) ? (p[k] as number) : 0;
const list = (p: Payload, k: string): unknown[] => (Array.isArray(p[k]) ? (p[k] as unknown[]) : []);
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------------------------------
// Person-level lines (core-experience design §3.7, §5)

export { helperEventLine } from "../helpers/event-line.ts";
export { type EventAudience, eventAudience } from "./event-audience.ts";

/** One line of text: no markdown, no stand-in tag, whitespace folded. */
export function plainLine(text: string): string {
  return text
    .replace(/\[stand-in model\]\s*/gi, "")
    .replace(/\*\*|__|`|^#+\s*/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** A text cut at a word with "…" when longer than `max` (never mid-word). */
export function cutAtWord(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}…`;
}

/** '"Create the page skeleton in index.html"' with a long title cut at a word. */
function quoted(title: string, max = 60): string {
  // L3-github-9's sibling: cut where no quote of the title's own is left open, then its quotes
  // as single ones (before: 'as 'Our…' with the single quote left open).
  return `"${balancedCut(title, max, cutAtWord).replace(/"/g, "'")}"`;
}

/** The task an event names, in quotes, or "the task" for an event from before titles. */
function taskName(p: Payload): string {
  const t = str(p, "title");
  return t ? quoted(t) : "the task";
}

/** "the coder", "the writer" ("writer-marketing"), or "the specialist". */
function specialistWho(p: Payload): string {
  const who = saidByName(str(p, "specialist"));
  return who ? `the ${who}` : "the specialist";
}

const capital = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/**
 * The executor's sentence for a run that asked the person (`summary` of an asked run, "The coder
 * asked you 2 questions; ..."). Read from the summary alone: `real-daemon-core.test.ts` 'w15-words,
 * wave 15 run B' runs a specialist that asks and reads the log's line, so a change to the
 * executor's sentence fails there.
 */
const ASKED_YOU = /\basked you (?:a question|\d+ questions)\b/;

/** The executor's summary of a task only the person can do (U-022): no specialist ran. */
const PERSON_TASK_WAITS = /^Waiting for your answers in the Inbox\b/;

/** The first sentence of a text (a dot inside a file name ends none, as in `couldNotWords`). */
function firstSentence(text: string): string {
  const t = text.trim();
  const m = /^(?:[^.!?]|[.!?](?=\S))+[.!?]*/.exec(t);
  return (m?.[0] ?? t).trim();
}

/** "The work ..." -> "the work ..." after a colon; a name or a quote keeps its case. */
function lowerArticle(s: string): string {
  return /^(?:The|A|An|It|Its|This|That|There|No|Nothing)\b/.test(s)
    ? s.charAt(0).toLowerCase() + s.slice(1)
    : s;
}

/** W15B-14: the review-only pass's line (W15-27, `REVIEW_RESUMED_EVENT`), before its verdict. */
export function reviewResumedLine(p: Payload): string {
  return `The critic reviews ${taskName(p)}: its work was done in an earlier session.`;
}

/** "index.html", "a.js and b.js", "a.js, b.js, c.js and 4 more" (design §5 rule 5). */
export function namedList(items: readonly string[], max = 3): string {
  const shown = items.slice(0, max);
  const more = items.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  if (shown.length <= 1) return shown[0] ?? "";
  return `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
}

/**
 * A report says the work was not done: "I could not complete this task", "I was unable to",
 * "I cannot". The run itself ended without an error, so its outcome reads "done"; the line must
 * not (design §5, "Log line" before and after). Only the report's first sentence is read: "I
 * wrote index.html. I could not open it in a browser." did the work.
 */
const COULD_NOT =
  /\b(could not|couldn't|cannot|can't|was unable to|am unable to|unable to|did not (?:do|complete|finish))\b/i;

/** The report's own words for the line: one or two sentences, plain, at most `max`. */
function reportWords(summary: string, max = 120): string | null {
  const w = quotedWords(summary, max);
  if (!w) return null;
  // The heading words a report starts with ("Summary", "Files changed") are not what it said.
  return w.replace(/^(summary|report)\s*[:-]?\s*/i, "").trim() || null;
}

/**
 * When a run's report says it could not do the work: the sentence that says what stood in the
 * way, as the log quotes it ("The work needs X", "" when the report gives no reason); null when
 * the report does not say so. The runner writes it on the run's `task.finished` and on the
 * critic's verdict about that run (`couldNot`), so the critic's line can say it (design §5,
 * "Log line": 'The designer could not style the page: "…". Trying again.').
 */
export function couldNotWords(summary: string): string | null {
  const words = reportWords(summary, 200);
  if (!words) return null;
  // C-50: a dot inside a file name ("index.html", "data/members.csv") ends no sentence, as in
  // `quotedWords`; before, the reason was cut at it ("html cannot be created from it").
  const sentences = words.match(
    /(?:[^.!?]|[.!?](?=\S))+[.!?]+(?=\s|$)|(?:[^.!?]|[.!?](?=\S))+$/g,
  ) ?? [words];
  const first = sentences[0]?.trim() ?? "";
  if (!COULD_NOT.test(first)) return null;
  // "I could not complete this task. The work needs X." -> "The work needs X."
  const reason = sentences.length > 1 ? sentences[1]?.trim() : first;
  return reason
    ? cutAtWord(reason, 100)
        .replace(/"/g, "'")
        .replace(/[.\s]+$/, "")
    : "";
}

/** '<Who> could not do "<task>": "<what stood in the way>".' */
function couldNotLine(p: Payload, said: string): string {
  return `${capital(specialistWho(p))} could not do ${taskName(p)}${said ? `: "${said}"` : ""}.`;
}

/** The session's counts that happened, short: "2 done, 1 needs you" (no zero counts). */
function endedCounts(p: Payload): string {
  const parts: string[] = [];
  const add = (k: string, words: (n: number) => string) => {
    const n = num(p, k);
    if (n > 0) parts.push(words(n));
  };
  add("completed", (n) => `${n} done`);
  // w8g-start-money (W8g-ghw-B3): kept work whose pull request the start opened.
  add("pullRequestsOpened", (n) => `${n} pull request${n === 1 ? "" : "s"} opened`);
  add("failed", (n) => `${n} failed`);
  add("needsHuman", (n) => `${n} need${n === 1 ? "s" : ""} you`);
  // W15-69: a task paused at a budget is paused, not one that needs you.
  add("paused", (n) => `${n} paused`);
  // fixup-w8-l4-leftovers (L4i-left-31): a done task whose review waits, as its row says it.
  add("reviewWaits", reviewWaitsWords);
  add("retried", (n) => `${n} sent back`);
  add("inReview", (n) => `${n} in review`);
  add("skipped", (n) => `${n} not started`);
  return parts.join(", ");
}

/** What a move the person made while a task ran did, in words. */
function movedWords(status: string): string {
  switch (status) {
    case "cancelled":
      return "cancelled it";
    case "needs_human":
      return "paused it";
    case "failed":
      return "marked it failed";
    case "done":
      return "marked it done";
    case "in_review":
      return "sent it to review";
    case "ready":
      return "put it back to ready";
    default:
      return "moved it";
  }
}

/**
 * The person-level line of an event (design §3.7, §5): one line, names not ids, no markdown,
 * cut at a word, "could not" for a run that reported it could not do the work. Null for a type
 * that has no person line of its own (its detail line is used).
 */
export function personLine(type: string, p: Payload, chfPerUsd: number): string | null {
  const s = (k: string) => str(p, k);
  const n = (k: string) => num(p, k);
  const chf = (k: string) => chfOf(n(k), chfPerUsd);
  // W14-6: a spend under a centime reads "less than CHF 0.01", never "CHF 0.00".
  const spent = (k: string) => moneyWords(chf(k), n(k));
  switch (type) {
    case "session.started":
      // L4-money-206: who started it, from the event's `by` (one map with the Sessions row).
      // w8j-start-truth (W8j-rvchf-sessioncap): the CHF the person set, when the event carries
      // it, never the USD turned back at a later day's rate.
      return startedLine(startedByOfValue(p.by), s("trigger") || null, startedCapChf(p, chfPerUsd));
    // W15B-14: the review-only pass (W15-27) says it goes on before its verdict.
    case REVIEW_RESUMED_EVENT:
      return reviewResumedLine(p);
    case "task.started":
      // Another specialist takes over (the ladder's "split, or with another specialist"), in
      // this session or a later one (U-044: the runner names the specialist that runs).
      if (s("handedFrom") && s("handedFrom") !== s("specialist"))
        return `${capital(specialistWho(p))} takes over ${taskName(p)} from ${specialistWho({
          specialist: s("handedFrom"),
        })}.`;
      return `${capital(specialistWho(p))} started ${taskName(p)}${
        n("estimateUsdMicro") > 0
          ? ` (${aboutWords(chf("estimateUsdMicro"), n("estimateUsdMicro"))})`
          : ""
      }.`;
    case "task.files": {
      const files = list(p, "files").map(String);
      const pr = prNumberWords(s("prUrl"));
      return files.length
        ? `Changed ${namedList(files)}${pr ? `, in ${pr}` : ""}.`
        : "Changed no file.";
    }
    case HELPER_STARTED_EVENT:
    case HELPER_FINISHED_EVENT:
    case HELPER_USED_EVENT:
    case HELPER_REFUSED_EVENT:
      return helperEventLine(type, p, (u) => chfOf(u, chfPerUsd));
    // helpers-core (HL-4, R-lateusage): a stopped run's last report, after the stop.
    case LATE_COST_EVENT:
      return `${taskName(p)} spent ${spent("costUsdMicro")} more while it stopped.`;
    case "task.finished": {
      const outcome = s("outcome");
      const summary = s("summary");
      const who = specialistWho(p);
      const cost = n("costUsdMicro") >= 5_000 ? ` (${spent("costUsdMicro")})` : "";
      if (outcome === "failed") {
        const why = reportWords(summary, 100);
        return `${taskName(p)} failed${why ? `: ${why.replace(/[.\s]+$/, "")}` : ""}.`;
      }
      if (outcome === "timeout") return `${taskName(p)} ran out of time.`;
      if (outcome === "budget_exceeded") return `${taskName(p)} stopped: the budget is used.`;
      // ADR 0112: the run's own sentence names the limit ("The run paused before its budget of
      // CHF 0.40 ran out: ..."), said of the task.
      if (outcome === "paused")
        return /^The run /.test(summary)
          ? `${capital(taskName(p))} ${summary.replace(/^The run /, "")}`
          : `${capital(taskName(p))} paused at a budget.`;
      if (outcome === "killed") return `${capital(taskName(p))} was stopped.`;
      // U-078: under Details; the person's line is the credential's own sentence.
      if (outcome === "usage_limit")
        return `${capital(taskName(p))} stopped: a Claude credential could not serve it.`;
      // W15B-79: "has questions for you" only when the run asked (its summary is the executor's
      // asked-you sentence); a run that ended waiting without asking anything (a dependency base
      // that could not be built, a folder that holds a commit) says its own first sentence, as
      // its card says it could not run. Before, every needs_human run "had questions".
      if (outcome === "needs_human") {
        if (ASKED_YOU.test(summary))
          return `${capital(who)} has questions for you about ${taskName(p)} (Inbox).`;
        // A task only the person can do (U-022): its questions went to the Inbox and no
        // specialist ran (before: 'could not run: Waiting for your answers ...').
        if (PERSON_TASK_WAITS.test(summary))
          return `${capital(taskName(p))} waits for your answers (Inbox).`;
        // The run's own words, plain (a "#2" stays: it names a pull request).
        const why = cutAtWord(firstSentence(summary.replace(/\s+/g, " ")), 200);
        return why
          ? `${capital(taskName(p))} could not run: ${lowerArticle(why.replace(/[.\s]+$/, ""))} (Inbox).`
          : `${capital(taskName(p))} could not run; its card is in the Inbox.`;
      }
      const said = couldNotWords(summary);
      if (said !== null) return couldNotLine(p, said);
      // live-early (W8j-lce-retrylogcost): a retry the critic sent back keeps its own line with
      // its CHF; the critic's line before it said "Trying again." and the one after it says what
      // came of it.
      if (p.again === true && p.review === true && p.continued !== true)
        return `${capital(who)} tried ${taskName(p)} again${cost}.`;
      return `${capital(who)} finished ${taskName(p)}${cost}.`;
    }
    case "critic.verdict": {
      const decision = s("decision");
      const sentBack = decision === "revise" || decision === "retry" || s("verdict") === "revise";
      // The run said it could not do the work: what it said and what the critic did with it
      // are one line (design §5, "Log line"); the critic's "the worker reports it could not
      // do the work" would only say it again.
      if (typeof p.couldNot === "string") {
        const head = couldNotLine(p, p.couldNot);
        if (decision === "accepted") return `${head} The critic accepted it anyway.`;
        // W15B-14: the card it filed, named as its card names it.
        if (decision === "human")
          return s("card") === "questions"
            ? `${head} The specialist asks you (Inbox).`
            : s("card") === "signoff"
              ? `${head} It needs your sign-off (Inbox).`
              : `${head} It needs your decision (Inbox).`;
        if (decision === "blocked_by_findings")
          return `${head} It stays in review: an earlier finding is still open.`;
        if (sentBack) return `${head} Trying again.`;
        return `${head} The critic reviewed it.`;
      }
      // W15-58: why it went back is the review's blocking finding, once (the runner carries
      // it); the model's summary starts with what passed. An event written before says the
      // summary, without its own "Sent back:".
      const blocking = s("blocking");
      const why = (
        blocking
          ? cutAtWord(plainLine(blocking), 140)
          : reportWords(s("summary"), 100)?.replace(
              /^(sent back(?: for (?:rework|changes))?|accepted)\s*:\s*/i,
              "",
            )
      )?.replace(/[.\s]+$/, "");
      if (decision === "accepted") return `The critic accepted ${taskName(p)}.`;
      // W15B-14: a questions card reads as its card does ('"X": the specialist asks you'), a
      // sign-off as one; "needs your decision" only for a decision card (before: for all three).
      if (decision === "human")
        return s("card") === "questions"
          ? `${capital(taskName(p))}: the specialist asks you (Inbox).`
          : s("card") === "signoff"
            ? `${capital(taskName(p))} needs your sign-off (Inbox).`
            : `${capital(taskName(p))} needs your decision (Inbox).`;
      if (decision === "blocked_by_findings")
        return `${capital(taskName(p))} stays in review: an earlier finding is still open.`;
      if (sentBack)
        return `The critic sent ${taskName(p)} back${why ? `: ${why}` : ""}. Trying again.`;
      return `The critic reviewed ${taskName(p)}.`;
    }
    case "critic.review_failed":
      if (typeof p.couldNot === "string")
        return `${couldNotLine(p, p.couldNot)} Its review did not run; it waits in the Inbox.`;
      return `The review of ${taskName(p)} did not run; it waits in the Inbox.`;
    // A limit refused the review before its verdict (ADR 0112): the runner's line names it.
    case "critic.review_paused":
    case "task.retrying":
    case "session.stopped":
      return s("text") ? cutAtWord(plainLine(s("text")), 200) : null;
    // R0-16 (U-116): the tasks an outer 80% line kept from starting, the limit and the way out
    // (up to three titles are named, so the way out is never cut off).
    case "session.budget_line":
      return s("text") ? cutAtWord(plainLine(s("text")), 500) : null;
    case "session.sandbox_waiting":
    case "task.sandbox_waiting": {
      const titles = list(p, "tasks")
        .map((t) => (t && typeof t === "object" ? str(t as Payload, "title") : ""))
        .filter(Boolean);
      if (s("title")) titles.push(s("title"));
      return titles.length
        ? `Waiting for Docker: ${namedList(titles.map((t) => quoted(t, 50)))} ${titles.length === 1 ? "needs" : "need"} a full review.`
        : "Waiting for Docker: a full review needs it.";
    }
    case "task.moved_while_running":
      return p.byPerson === false
        ? `Another agent moved ${taskName(p)} while it ran; the session goes on.`
        : n("setAside") > 0
          ? // Phase C: a cancelled run's changes are taken out of the folder, kept for Undo.
            `You ${movedWords(s("status"))} while ${taskName(p)} ran; what it changed is removed and the session goes on.`
          : `You ${movedWords(s("status"))} while ${taskName(p)} ran; the session goes on.`;
    case "task.blocked_by_findings":
      return `${capital(taskName(p))} stays in review: an earlier finding is still open.`;
    case "session.error": {
      const msg = plainLine(s("message"));
      return `The session stopped on an error${msg ? `: ${cutAtWord(msg, 100).replace(/[.\s]+$/, "")}` : ""}.`;
    }
    case "session.ended": {
      const counts = endedCounts(p);
      // fixup-w8-carried-tail (W8d-left-20's sibling, design section 5 rule 5): a session that
      // spent nothing names no money, whatever it ended on (before, "Session over: 1 needs you.
      // CHF 0.00." under a summary that named none); an amount above zero keeps its figure.
      const money =
        n("spentUsdMicro") > 0
          ? ` ${moneyWordsFirst(chf("spentUsdMicro"), n("spentUsdMicro"))}.`
          : "";
      // The person's stop has its own line just before (`session.stopped`): this one says only
      // what it adds, the counts that happened and the money (phase E, C-42: "Stopped by you
      // during …" was followed by "Stopped by you: nothing done. CHF 0.00.").
      if (p.stopSaid === true)
        return counts ? `Session over: ${counts}.${money}` : `Session over.${money}`;
      // w8h-words-redo (W8g-sm2-badge): a Start that only tried to open kept work's pull
      // requests while GitHub still did not answer: the line just before says so once.
      const reason = endWordsReason(
        s("stopReason"),
        n("pullRequestsWaiting"),
        p.nothingLeft === true,
      );
      if (reason === KEPT_PR_STILL_WAITS_END) return `Session over.${money}`;
      // fixup-w8-l4-leftovers (L4i-left-28): "Stopped at" only when it spent all of the limit.
      const status = sessionStatusText(s("status"), reason, p.limitPassed === true);
      // w8j-plain-words (W8j-rvst-nothingran): every task was done; nothing else to count.
      if (reason === NOTHING_LEFT_END) return `${status}.${money}`;
      const head = status === "Done" ? "Session over" : status;
      // U-078: the tasks that wait for a credential are said by the wait's line, not again as
      // "not started" (the handover test's stop too: its seed's line says what comes of it).
      const said = [CREDENTIAL_WAIT_STOP, HANDOVER_CLAUDE_STOP].includes(s("stopReason"))
        ? endedCounts({ ...p, skipped: 0 })
        : counts;
      return `${head}: ${said || "nothing done"}.${money}`;
    }
    case "session.plan_filed":
      return `The plan waits for your approval in the Inbox${p.changed ? "; it changed since you approved it, so nothing ran" : ""}.`;
    case "session.plan_approved":
      return `Running the plan you approved (${plural(n("items"), "task")}).`;
    case "session.paused":
      return `Paused${s("reason") ? `: ${plainLine(s("reason"))}` : ""}.`;
    default:
      return null;
  }
}

/**
 * The budget a `session.started` event names, in CHF words. w8j-start-truth
 * (W8j-rvchf-sessioncap): `budgetCapChfMicro` is the CHF the person set (migration 0013); an
 * event an earlier version wrote carries only the USD, read at the day's rate as before.
 */
export function startedCapChf(p: Payload, chfPerUsd: number): string {
  const chf = num(p, "budgetCapChfMicro");
  return chf > 0 ? formatChf(Math.round(chf)) : chfOf(num(p, "budgetCapUsdMicro"), chfPerUsd);
}

/** A USD micro amount as the person reads it: "CHF 1.20". */
export function chfOf(usdMicro: number, chfPerUsd: number): string {
  const usd = Math.max(0, Math.round(Number.isFinite(usdMicro) ? usdMicro : 0));
  return formatChf(usdToChfMicro(usd, chfPerUsd));
}

/**
 * What a review tier means (the critic's depth for a task), in plain words. Tier 0 is reviewed
 * as the light review (ADR 0104: no task closes on automatic checks alone).
 */
export function reviewLevel(tier: number): string {
  switch (tier) {
    case 0:
    case 1:
      return "a light review";
    case 2:
      return "a full review";
    case 3:
      return "a full review and your sign-off";
    default:
      return `review level ${tier}`;
  }
}

/**
 * l4-money-pause, run L4 (L4-money-112, live check 4; C6L-19's L3-left-16): a session review sends
 * nothing back, so it never reads "sent back for changes": accepted; needs you; the person's own
 * wait (L3-run-8); or what it noted ("Session review: planned tasks cost CHF 0.11, over their
 * estimate of CHF 0.07 by 51% (grade 85, 1 finding)."), "noted" when the event names nothing.
 */
export function sessionReviewWords(
  verdict: string,
  waitsFor?: string | null,
  noted?: string | null,
): string {
  if (waitsFor === "answers") return "the work waits for your answers";
  if (waitsFor === "decision") return "the work waits for your decision";
  switch (verdict) {
    case "accept":
      return "accepted";
    case "human":
      return "needs you";
    default: {
      const what = (noted ?? "")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/[.\s]+$/, "");
      return what ? what.charAt(0).toLowerCase() + what.slice(1) : "noted";
    }
  }
}

/** The critic's verdict as a person reads it. */
export function verdictWords(verdict: string): string {
  switch (verdict) {
    case "accept":
      return "accepted";
    case "revise":
      return "sent back for changes";
    case "escalate":
      return "sent back for another try";
    case "human":
      return "needs you";
    default:
      return verdict || "no answer";
  }
}

/** What the verdict did to the task. */
export function decisionWords(decision: string): string {
  switch (decision) {
    case "accepted":
      return "the task is done";
    case "revise":
    case "retry":
      return "the task goes back for another attempt";
    case "human":
      return "the task waits for you";
    case "blocked_by_findings":
      return "open findings keep the task in review";
    default:
      return decision ? `the task is ${decision.replace(/_/g, " ")}` : "nothing changed";
  }
}

/** The next step of the retry ladder, in words (U-074: "improve_brief", "ladder"). */
export function retryWords(retry: string): string {
  switch (retry) {
    case "improve_brief":
      return "again with a clearer brief";
    case "split_or_change_specialist":
      return "split, or with another specialist";
    case "escalate":
      return "on a stronger model";
    case "human":
      return "you decide";
    default:
      return retry.replace(/_/g, " ");
  }
}

/** "Standard (level 2)". */
export function autonomyWords(level: number): string {
  const name = AUTONOMY_NAMES[level as keyof typeof AUTONOMY_NAMES];
  return name ? `${name} (level ${level})` : `level ${level}`;
}

const SKIP_REASONS: Record<string, string> = {
  peer_in_flight: "another agent is working on the same task or files",
  held_by: "another agent holds it",
  not_ready: "it is not ready",
  not_found: "it no longer exists",
};

/** Why a planned task was skipped, in words. */
export function skipReason(reason: string): string {
  return SKIP_REASONS[reason] ?? (reason ? reason.replace(/_/g, " ") : "no reason given");
}

function overlapWords(p: Payload): string {
  const who = str(p, "peerName") || "another agent";
  switch (str(p, "kind")) {
    case "task_claimed":
      return `${who} holds the claim on a task this session planned`;
    case "task_pr_open":
      return `${who} has a pull request open for a task this session planned`;
    case "task_in_flight":
      return `${who} lists a task this session planned as in flight`;
    case "files":
      return `${who} has files in flight that a planned task touches (${list(p, "files").join(", ")})`;
    default:
      return `${who} works near a planned task`;
  }
}

/** "peers.feed" -> "Peers feed": an unknown type in words. */
function typeWords(type: string): string {
  const words = type.replace(/[._]+/g, " ").trim();
  return words ? words[0]?.toUpperCase() + words.slice(1) : "Event";
}

/**
 * Why a reviewed pull request was left open, after "waits for you to merge it", for an event
 * without the merge step's status (an older one): the merge mode's refusal (and the old level's,
 * "autonomy level 2 does not merge", no longer true since merge-in-app) as what to do, another
 * reason as it is with the merge step's prefix and any URL taken out.
 */
export function leftOpenWords(reason: string): string {
  const r = reason.replace(/^PR left open for you:\s*/i, "").trim();
  if (!r) return "";
  if (/^autonomy (level )?\d+ does not merge/i.test(r) || /merge mode is/i.test(r))
    return ": press Merge on the Overview";
  return `: ${r.replace(/https?:\/\/\S+/g, "it").replace(/[.\s]+$/, "")}`;
}

/**
 * The session line of a reviewed pull request the merge step did not merge (merge-in-app),
 * worded from the step's status (the event carries no sentence, and its reason has commit ids):
 * what happens next, and where the person acts when they must (a card in the Inbox, or Merge on
 * the Overview). Before, "Pull request #3 waits for you to merge it: a check is still running:
 * ci/test." stayed on the session page after the retry merged it by itself. `sentence`: the merge
 * record's own sentence, which the event carries (F19 fixup), said as it is where the line must
 * agree with the row (`host_updating`).
 */
export function leftOpenLine(
  prWords: string,
  status: string,
  reason: string,
  sentence = "",
): string {
  const pr = prWords || "the pull request";
  const PR = capital(pr);
  switch (status) {
    case "checks_pending":
      return `${PR} merges when its checks pass.`;
    case "unreachable":
      return `GitHub did not answer about ${pr}: Forerunner tries the merge again.`;
    // live-early fixup 2 (W8j-stf-sourcewords): GitHub's rate limit, never "did not answer".
    case "rate_limited":
      return `GitHub's limit on changes held up ${pr}: Forerunner tries the merge again.`;
    case "not_allowed":
      return /main changed since the review/i.test(reason)
        ? `${PR} waits for you: main changed since the review, and nothing tests the two together. Press Merge on the Overview if it should go in.`
        : /builds on #\d+/i.test(reason)
          ? `${PR} waits for you: what it builds on was not merged.`
          : `${PR} waits for you to merge it: press Merge on the Overview.`;
    case "head_moved":
      return `${PR} changed after the review, so it waits for you (Inbox).`;
    // F19: GitHub kept refusing the merge while the pull request was still the reviewed one.
    // F19 fixup: the row's own words (`hostUpdatingWords`, which the record's sentence comes
    // from too); an event without them gets the same words from GitHub's refusal in its reason.
    case "host_updating":
      return (
        sentence.trim() ||
        hostUpdatingWords(pr, /base branch was modified/i.test(reason) ? "its base" : null)
      );
    case "conflict":
      return `${PR} conflicts with main, so it waits for you (Inbox).`;
    case "checks_failed":
      return `A check failed on ${pr}, so it waits for you (Inbox).`;
    case "blocked_by_rules":
      return `${PR} waits for you: its branch's rules need what Forerunner cannot give (Inbox).`;
    case "merge_commits_off":
      return `${PR} waits for you: the repository allows no merge commits (Inbox).`;
    case "closed":
      return `${PR} was closed without merging.`;
    case "unverified":
      return `${PR} waits for you to merge it: Forerunner does not know which version the review read.`;
    case "failed":
      return `The merge of ${pr} failed, so it waits for you (Inbox).`;
    default:
      return `${PR} waits for you to merge it${leftOpenWords(reason)}.`;
  }
}

/** "pull request #2" for a pull request's URL (`…/pull/2`), "" for none. */
export function prNumberWords(url: string): string {
  const n = /\/pulls?\/(\d+)\/?(?:[?#].*)?$/.exec(url.trim())?.[1];
  return n ? `pull request #${n}` : url ? "a pull request" : "";
}

/**
 * The sentence for the event types `describeEvent` leaves to this file; null for a type it
 * does not know, which `fallbackLine` words.
 */
export function moreEventLines(type: string, p: Payload, chfPerUsd: number): string | null {
  const s = (k: string) => str(p, k);
  const n = (k: string) => num(p, k);
  const chf = (k: string) => chfOf(n(k), chfPerUsd);
  switch (type) {
    // helpers-visible (HL-11): a refusal the person's log leaves out reads the same under Details.
    case HELPER_STARTED_EVENT:
    case HELPER_FINISHED_EVENT:
    case HELPER_USED_EVENT:
    case HELPER_REFUSED_EVENT:
      return helperEventLine(type, p, (u) => chfOf(u, chfPerUsd));
    // d1109-selftasks-run (ADR 0119): a task check at a boundary; l4-selftasks-108: a person line
    // with its cost on its row, a detail only when it made no call (`event-audience.ts`).
    case "session.task_checked":
      return s("sentence") || "Checked the task list.";
    // l4-selftasks-104: the changes a check left out, with why, in words.
    case "session.task_check_left_out":
      return s("sentence") || "The task check left out a change.";
    // U-078 (ADR 0100): a credential met its usage limit; the sentence says what took over.
    case "billing.fallback":
      return s("sentence") || "A Claude credential reached its usage limit; the next one is used.";
    // C5-left-1 (CE-11): a run went to another credential, and the first choice served again.
    case "billing.switch":
      return s("sentence") || "The work goes on with another Claude credential.";
    case "billing.back":
      return s("sentence") || "Your first choice can work again; the next tasks use it.";
    case "peers.feed": {
      const peers = list(p, "peers").filter((x): x is Payload => !!x && typeof x === "object");
      if (peers.length === 0) return "No other agent works on this project right now.";
      const online = peers.filter((x) => x.online === true).length;
      return `Other agents on this project: ${peers.map((x) => str(x, "name") || "an agent").join(", ")} (${online} online).`;
    }
    case "queue.consumed": {
      const count = n("count") || list(p, "ids").length;
      const head =
        count > 0
          ? `Took ${plural(count, "item")} from the next-session queue into this session.`
          : "Nothing waited in the next-session queue.";
      return s("warning") ? `${head} ${s("warning")}.` : head;
    }
    case "docs.status_written": {
      const where = s("path") || "docs/status.md";
      const on = s("prUrl")
        ? ` on ${s("prUrl")}`
        : s("branch")
          ? ` on branch ${s("branch")}`
          : s("location") === "app"
            ? ", kept in the app"
            : "";
      return `${p.created === true ? "Created" : "Updated"} the project status in ${where}${on}.`;
    }
    case "docs.status_skipped":
      return `No status update written: ${s("reason") || "nothing changed"}.`;
    case "docs.status_failed":
      return `The status update was not written: ${s("warning")}`;
    // Which channels were not set up is not the session's news (design §5, "Notification"):
    // the line names what was sent, never "telegram skipped (no Telegram chat id)".
    case "notification":
      return `Notified you: "${s("title")}".`;
    // D4 (d1109-oversize-start): the session took the task larger than its work budget, once.
    case TOOK_LARGER_EVENT: {
      const room = Math.max(0, Math.round(n("roomUsdMicro")));
      const chfMicro = usdToChfMicro(room, chfPerUsd);
      return takenLine(s("title") || "the task", { chfMicro, text: formatChf(chfMicro) });
    }
    // d1109-starts-engine (S-6, S-7, S-10): the promise, what joined, what is left for the next
    // Start, and a session that goes on with the person's earlier one.
    case PROMISED_EVENT_TYPE: {
      const count = Array.isArray(p.taskIds) ? p.taskIds.length : 0;
      // A01 with W8f-left-24: the promise's figure is its tasks' figures as each reads, cut to
      // whole centimes and added up (`rowsTotal`), the plan card's total; a promise written
      // before it carried them reads its sum as before.
      const rows = list(p, "estimatesUsdMicro").filter(
        (x): x is number => typeof x === "number" && Number.isFinite(x),
      );
      // A01 fix-up 2: an estimate above zero under a centime is "less than CHF 0.01", as
      // `rowsTotal` says (never "about CHF 0.00", which the floor made of CHF 0.008).
      const figure =
        rows.length > 0
          ? (() => {
              const total = rowsTotal(
                rows.map((u) => usdToChfMicro(Math.max(0, Math.round(u)), chfPerUsd)),
              );
              return aboutWords(formatChf(total), total);
            })()
          : aboutWords(chf("estimateUsdMicro"), n("estimateUsdMicro"));
      return count ? `It promised ${count === 1 ? "1 task" : `${count} tasks`}, ${figure}.` : null;
    }
    case JOINED_EVENT_TYPE:
      return `Took "${s("title") || "a task"}", made ready while it ran (${aboutWords(chf("estimateUsdMicro"), n("estimateUsdMicro"))}).`;
    case LEFT_FOR_NEXT_START_EVENT_TYPE: {
      const tasks = Array.isArray(p.tasks)
        ? (p.tasks as { title?: unknown; estimateUsdMicro?: unknown }[])
        : [];
      if (!tasks.length) return null;
      const named = tasks
        .slice(0, 3)
        .map((t) => {
          const micro = usdToChfMicro(
            Math.max(0, Math.round(Number(t.estimateUsdMicro) || 0)),
            chfPerUsd,
          );
          return `"${String(t.title ?? "a task")}" (${aboutWords(formatChf(micro), micro)})`;
        })
        .join(", ");
      return `Left for your next Start: ${named}${tasks.length > 3 ? ` and ${tasks.length - 3} more` : ""}.`;
    }
    case CONTINUES_EVENT_TYPE:
      return s("at")
        ? `Goes on with your session of ${s("at")}.`
        : "Goes on with your earlier session.";
    // d1109-oversize-pause (OP-5): the run again in the session, from where it stopped.
    case TASK_CONTINUES_EVENT:
      return continuesLine(saidByName(s("specialist")) ?? "specialist", s("title") || "the task");
    // The engine's step and replan lines carry their own words (`text`); so do a run's skills,
    // each skill it read (skills-run, SK-9) and each it could not use (SK-2, SK-3).
    case RUN_SKILLS_EVENT:
    case SKILL_READ_EVENT:
    case SKILL_NOTE_EVENT:
    case "task.step":
    case "session.replanned":
      return s("text") ? cutAtWord(plainLine(s("text")), 200) : null;
    case "critic.review":
      return `Critic review of the ${s("subject") || "work"} (${reviewLevel(n("tier"))}): ${verdictWords(s("verdict"))}, grade ${n("grade")}, ${plural(n("findings"), "finding")}, ${moneyWords(chfOf(n("costUsdMicro"), chfPerUsd), n("costUsdMicro"))}.`;
    case "critic.session_review_failed":
      return `The session review did not run: ${s("warning")}`;
    case "memory.lessons_rejected":
      return `Memory: ${s("warning") || `${plural(n("count"), "proposed lesson")} not stored`}.`;
    case "memory.promotion":
      return `Shared memory: a lesson proposed for every project was reviewed: ${verdictWords(s("verdict"))} (grade ${n("grade")}; it is ${s("status") || "pending"}${n("offers") ? `, offered to ${plural(n("offers"), "project")}` : ""}).${s("warning") ? ` ${s("warning")}.` : ""}`;
    case "memory.promotion_failed":
      return `Shared memory: ${s("warning")}`;
    case "inbox.acted":
      return `Took in a ${s("type") || "message"} from the inbox${p.replied ? " and it has its reply" : ""}.`;
    case "inbox.unacknowledged":
      return `${plural(n("count"), "message")} this agent sent ${n("count") === 1 ? "is" : "are"} not acknowledged yet.`;
    case "inbox.heard":
      return `Took in what you said (${s("source") || "chat"}).`;
    case "inbox.recheck_failed":
    case "inbox.carry_failed":
      return `Inbox: ${s("warning")}`;
    case "inbox.carried_forward":
      return `Passed ${plural(list(p, "ids").length, "message")} read at the last session's end on to the next one.`;
    case "session.end_inbox": {
      const read = list(p, "read").length;
      return `Read ${plural(read, "message")} before writing the session's end${p.stopped === true ? "; a stop or pause in them ended the session" : ""}.`;
    }
    case "peer.overlap":
      return `Overlap: ${overlapWords(p)}.`;
    case "task.heard":
      return `Gave this task ${plural(list(p, "ids").length, "line")} you said.`;
    case "task.files": {
      const files = list(p, "files").map(String);
      const pr = prNumberWords(s("prUrl"));
      const branch = s("branch");
      // C-59: the pull request names it; the branch (with its task-id part) is no word of the
      // person's. Without one, the branch is named without that part.
      const where = pr ? `; ${pr}` : branch ? `; on the branch ${branchWords(branch)}` : "";
      return `Changed ${plural(files.length, "file")}${files.length ? `: ${files.slice(0, 8).join(", ")}${files.length > 8 ? ", …" : ""}` : ""}${where}.`;
    }
    // The PR by its number, never its URL; the level's refusal in the setting's name (design
    // §5: no raw autonomy levels). Before (bench, 2026-11-02): "Left the pull request
    // http://…/pull/3 open for you: PR left open for you: autonomy level 2 does not merge
    // (level 3 Trusted does)."
    case "pr.merged":
      return `Merged ${prNumberWords(s("prUrl")) || "the reviewed pull request"}.`;
    // merge-in-app: worded from the merge step's status (`leftOpenLine`).
    case "pr.left_open":
      return leftOpenLine(prNumberWords(s("prUrl")), s("status"), s("reason"), s("sentence"));
    case "pr.merge_failed":
      return `${s("warning") || "The merge step failed; the pull request stays open."}`;
    case "context.headroom_unavailable":
      return `Context compression: ${s("warning")}`;
    // sk-stopfix (W8j-sgfu-laterow): the skills read that runs once the session is listed. A
    // read that failed never says the project has none: the session has the last list read.
    // U-112 (W8j-sg-skillreadwait): a run's own read (its task named) is said only when GitHub
    // is slow to answer it, before the run's start line.
    case SKILLS_READING_EVENT:
      return s("taskId")
        ? `Waiting for GitHub to read the project's skills before ${taskName(p)} starts.`
        : "Reading the project's skills.";
    case SKILLS_READ_EVENT: {
      const count = n("count");
      const on = `${count} ${count === 1 ? "skill" : "skills"}`;
      if (s("taskId")) {
        if (p.readFailed !== true) return `Read the project's skills for ${taskName(p)}.`;
        return count > 0
          ? `Could not read the project's skills now; ${taskName(p)} starts with the ${on} read before.`
          : `Could not read the project's skills now; ${taskName(p)} starts without them.`;
      }
      if (p.readFailed === true)
        return count > 0
          ? `Could not read the project's skills now; the session has the ${on} read before.`
          : "Could not read the project's skills now; the session goes on without them.";
      return count > 0
        ? `Read the project's skills: ${on} on for this session.`
        : "Read the project's skills: none is on.";
    }
    case "chat.forwarded":
      return "Passed your message to the running session.";
    case "voice.turn": {
      const said = s("said") || s("heard");
      return said ? `Voice: you said "${said}".` : "Voice: a turn ended with nothing heard.";
    }
    case "voice.heard":
      return `Voice: you heard the reply after ${Math.round(n("heardFirstAudioMs"))} ms.`;
    case "voice.approval":
      return "Voice: a change was read back for your yes.";
    case "voice.speak":
      return `Read aloud: ${s("subject") || "a text"} (${s("state") || "done"}).`;
    case "email_blocked":
      return `An email was not sent: ${s("reason")}.`;
    case "email_queued":
      return `An email waits to be sent: "${s("subject")}".`;
    case "email_approval_requested":
      return "An email waits for your approval in the Inbox.";
    case "email_sent":
      return `Sent an email${s("subject") ? `: "${s("subject")}"` : ""}.`;
    case "email_command":
      return `Email command "${s("subject")}": ${s("outcome") || "received"}.`;
    case "mirror.sync":
      return s("error")
        ? `GitHub Projects mirror failed: ${s("error")}`
        : `Updated the GitHub Projects board${s("github_project_url") ? ` ${s("github_project_url")}` : ""}.`;
    case "budget.warning":
      return `Budget: ${s("warning") || s("message") || "the session is near its cap"}.`;
    default:
      return null;
  }
}

/**
 * An event type no sentence knows: its type in words and what it says (a warning, a message,
 * a reason or a summary), never its JSON.
 */
export function fallbackLine(type: string, p: Payload): string {
  const said = ["warning", "message", "reason", "summary", "text"]
    .map((k) => str(p, k))
    .find((v) => v.length > 0);
  return `${typeWords(type)}${said ? `: ${cutAtWord(plainLine(said), 200)}` : "."}`;
}
