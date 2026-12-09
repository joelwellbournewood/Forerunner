import { specialistLabel } from "../skills/uses.ts";
import { HELPERS_PER_RUN } from "./limits.ts";
import type { HelperEnded, HelperRefusalCode, HelperStop } from "./run.ts";
import type { HelperSaid } from "./used.ts";

/**
 * helpers-visible (HL-11, ADR 0125): the person's lines for a helper, one sentence each (design
 * §5: CHF only, names not ids, no raw states, no markdown, one line). The runner writes them on
 * the helper's events (`helper.started`, `helper.finished`, `helper.used`, `helper.refused`);
 * the session log, the phone and the fake daemon read them through `personLine`.
 */

/**
 * A helper's asker in words, from its specialist or its helper's (`coder-helper`): "coder",
 * "writer" for "writer-marketing" (the session log's names, `specialistLabel`).
 */
export function askerWords(specialist: string): string {
  const id = specialist.trim().replace(/-helper$/i, "");
  return id ? specialistLabel(id).replace(/^the /, "") : "specialist";
}

/** "Haiku", "Sonnet", "Opus" from a model id; null for a model of another name. */
export function modelName(model: string): string | null {
  const m = /(haiku|sonnet|opus)/i.exec(model);
  const name = m?.[1];
  return name ? name.charAt(0).toUpperCase() + name.slice(1).toLowerCase() : null;
}

/** "less than a minute", "1 min", "12 min". */
export function minutesWords(ms: number | null): string {
  if (ms === null || !(ms >= 60_000)) return "less than a minute";
  return `${Math.round(ms / 60_000)} min`;
}

const lines = (n: number) => `${n} ${n === 1 ? "line" : "lines"}`;

/** A model's words as one plain clause: no markdown, folded, cut at a word, no end stop. */
export function clauseOf(text: string, max: number): string {
  const t = text
    .replace(/\[stand-in model\]\s*/gi, "")
    .replace(/\*\*|__|`|^#+\s*/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  const first = /^(.+?[.!?])(\s|$)/.exec(t)?.[1] ?? t;
  let out = first;
  if (out.length > max) {
    const cut = out.slice(0, max - 1);
    const space = cut.lastIndexOf(" ");
    out = `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}…`;
  }
  return out.replace(/[.!?\s]+$/, "");
}

/** A brief's goal as "to <goal>": its first word lower-cased unless it is a name or acronym. */
function goalClause(goal: string): string {
  let g = clauseOf(goal, 110).replace(/^to\s+/i, "");
  if (/^[A-Z][a-z]/.test(g)) g = g.charAt(0).toLowerCase() + g.slice(1);
  return g ? `to ${g}` : "for help";
}

export interface HelperStartedWords {
  /** The asker in words: "coder", "writer". */
  asker: string;
  model: string;
  goal: string;
  /** The helper's cap, in CHF words ("CHF 0.30"). */
  cap: string;
}

/**
 * 'The coder asked a helper (Haiku) to draft unit tests for parseDate in src/date.ts; it may
 * spend up to CHF 0.30 of this task's budget.'
 */
export function helperStartedLine(w: HelperStartedWords): string {
  const name = modelName(w.model);
  // A01 (helper cap figure): a cap under a centime is "less than CHF 0.01", said without "up to".
  const upTo = w.cap.startsWith("less than") ? w.cap : `up to ${w.cap}`;
  return `The ${w.asker} asked a helper${name ? ` (${name})` : ""} ${goalClause(w.goal)}; it may spend ${upTo} of this task's budget.`;
}

export interface HelperFinishedWords {
  asker: string;
  ended: HelperEnded;
  stoppedBy: HelperStop | null;
  /** Its cap in CHF words. */
  cap: string;
  /**
   * fixup2 of helpers-visible (item C): the cap of the limit that stopped it, in CHF words, when
   * its refusal named it (this month's, the project's, the session's, the task's); else absent.
   */
  limit?: string | null;
  durationMs: number | null;
  /** What it spent in CHF words ("CHF 0.07", "less than CHF 0.01"); null when nothing. */
  spent: string | null;
  /** The lines its draft added (0: no draft). */
  addedLines: number;
  /** The lines of its answer, when it drafted nothing. */
  answerLines: number;
  /** Why no check could run here (HL-5, HL-7), or null. */
  noChecks: string | null;
  /** The commands it ran in its own copy, and how many failed; null when it ran none. */
  commands: { ran: number; failed: number } | null;
}

/** Where a helper's cap came from, as HL-4 says it. */
export function helperCapWords(
  stoppedBy: HelperStop | null,
  cap: string,
  /**
   * fixup2 of helpers-visible (item C): the stopping limit's own cap in CHF words, when its
   * refusal named it ("this month's cap of CHF 0.01", as the session's end says it); else the
   * limit alone.
   */
  limit: string | null = null,
): string {
  const of = limit ? ` of ${limit}` : "";
  switch (stoppedBy) {
    case "task_budget":
      return `the task's budget${of}`;
    case "session":
      return `this session's budget${of}`;
    case "project":
      return `the project's budget${of}`;
    case "month":
      return `this month's cap${of}`;
    case "plan":
      return "the subscription's share for Forerunner";
    default:
      return `its cap of ${cap}`;
  }
}

/**
 * How a helper ended, in one sentence, with what it spent ('The coder's helper finished in 2 min
 * for CHF 0.07: a draft of 41 lines; it could not run checks here: no container sandbox.'). Each
 * ending says what it was: finished, stopped at a cap (which), stopped with its run, out of time,
 * failed. Before (helpers-core), Session Details said "Helper finished." for each of them.
 */
export function helperFinishedLine(w: HelperFinishedWords): string {
  const head = `The ${w.asker}'s helper`;
  const dur = minutesWords(w.durationMs);
  const forCost = w.spent ? ` for ${w.spent}` : "";
  const what =
    w.addedLines > 0
      ? `a draft of ${lines(w.addedLines)}`
      : w.answerLines > 0
        ? `an answer of ${lines(w.answerLines)}`
        : "nothing to hand back";
  const checks = w.noChecks
    ? `; it ${w.noChecks}`
    : w.commands && w.commands.ran > 0
      ? w.commands.failed === 0
        ? `, checked in its own copy: ${w.commands.ran === 1 ? "1 command" : `${w.commands.ran} commands`} ran without error`
        : `, checked in its own copy: ${w.commands.failed} of ${w.commands.ran} ${w.commands.ran === 1 ? "command" : "commands"} failed`
      : "";
  switch (w.ended) {
    case "finished":
      return `${head} finished in ${dur}${forCost}: ${what}${checks}.`;
    case "stopped_at_cap":
      return `${head} stopped at ${helperCapWords(w.stoppedBy, w.cap, w.limit ?? null)} after ${dur}${forCost}; ${
        w.addedLines > 0 || w.answerLines > 0
          ? `its partial ${w.addedLines > 0 ? "draft" : "answer"} went back to the ${w.asker}`
          : "it had nothing to hand back"
      }.`;
    case "stopped":
      return `${head} was stopped with the ${w.asker}'s run after ${dur}${forCost}.`;
    case "timed_out":
      return `${head} ran out of time after ${dur}${forCost}; what it had went back to the ${w.asker}.`;
    default:
      return `${head} failed after ${dur}${forCost}; the ${w.asker} was told and goes on without it.`;
  }
}

export interface HelperUsedWords {
  asker: string;
  /** Which of the run's helpers (1-based) and how many it had. */
  ordinal: number;
  of: number;
  addedLines: number;
  keptLines: number;
  said: HelperSaid;
  reason: string | null;
}

const ORDINALS = ["first", "second", "third", "fourth"];

/** A small count in words ("four"), else its digits. */
function countWords(n: number): string {
  return (
    ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][n - 1] ??
    String(n)
  );
}

/**
 * What the parent did with its helper's result, after its run: measured for a draft ('The coder
 * used the helper's draft (34 of 41 lines kept).'), its own word for an answer.
 */
export function helperUsedLine(w: HelperUsedWords): string {
  const whose =
    w.of > 1 ? `its ${ORDINALS[w.ordinal - 1] ?? `${w.ordinal}th`} helper's` : "the helper's";
  const reason = w.reason ? clauseOf(w.reason, 100) : "";
  if (w.addedLines > 0) {
    if (w.keptLines > 0)
      return `The ${w.asker} used ${whose} draft (${w.keptLines} of ${lines(w.addedLines)} kept).`;
    // The files decide; the asker's reason is said only when it agrees ("not used").
    return reason && w.said === "not used"
      ? `The ${w.asker} did not use ${whose} draft: ${reason}.`
      : `The ${w.asker} did not use ${whose} draft (none of its ${lines(w.addedLines)} kept).`;
  }
  switch (w.said) {
    case "used":
      return `The ${w.asker} says it used ${whose} answer${reason ? `: ${reason}` : ""}.`;
    case "partly used":
      return `The ${w.asker} says it used part of ${whose} answer${reason ? `: ${reason}` : ""}.`;
    case "not used":
      return `The ${w.asker} did not use ${whose} answer${reason ? `: ${reason}` : ""}.`;
    default:
      return `The ${w.asker} did not say whether it used ${whose} answer.`;
  }
}

/**
 * A refused ask, in plain words (the review of helpers-core, item 3: Details said "used ask
 * helper (failed)" with no reason). `helpers_off` (switched off while the run ran) and
 * `helper_no_room` are the person's lines; the rest are Details.
 */
export function helperRefusedLine(code: HelperRefusalCode, asker: string): string {
  switch (code) {
    case "helpers_off":
      return `The ${asker} asked for a helper, but its helpers are switched off now; it goes on without one.`;
    case "helper_no_room":
      return `The ${asker} asked for a helper, but its budget has no room for one; it goes on without one.`;
    case "helper_limit":
      return `The ${asker} asked for another helper, but a run may have at most ${countWords(HELPERS_PER_RUN)} helpers; it goes on without one.`;
    case "helper_busy":
      return `The ${asker} asked for another helper while one still worked; one works at a time.`;
    case "brief_incomplete":
      return `The ${asker} asked for a helper without saying all a helper needs, so none started.`;
    case "depth_exceeded":
      return `A helper asked for a helper of its own; helpers cannot, so none started.`;
  }
}

/** The refusals the person's log tells (the rest are Details): one list, the log's own. */
export { HELPER_PERSON_REFUSALS as PERSON_REFUSALS } from "../daemon/event-audience.ts";
