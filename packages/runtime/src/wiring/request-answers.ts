import type { SignoffAnswer } from "@forerunner/critic";
import { ForerunnerError } from "@forerunner/platform";
import type { HumanRequestRow, JsonObject, JsonValue } from "@forerunner/state";
import type { ModelWatchAnswer, ModelWatchDecision } from "../models/watch.ts";
import type { SpecialistAnswer } from "../registry/approval.ts";
import type { BlockedFindingsAnswer } from "../session/findings.ts";
import type { PlanAnswer } from "../session/plan-approval.ts";

/**
 * Answers to Inbox requests as the person gives them. The Inbox shows a request's options as
 * buttons (`optionLabel`) and a click sends that text back as the answer; every reader of an
 * answer (`isYes`, the sign-off and findings readers, the plan, intake and specialist readers)
 * is written against those strings. A path that answers for the person in another way (the
 * phone's Reviews tab) answers with the option it means, so the stored answer is exactly
 * what a click would have stored; and an answer route refuses a typed answer that a card
 * whose answer must be one of its options cannot act on (`acceptsAnswer`), before the request
 * is closed.
 *
 * The readers of the cards with their own words live here (and are re-exported where the
 * cards are filed and applied), so the answer routes, the UI's stand-in daemon and the syncs
 * read an answer with one function. This module imports nothing but types beyond
 * `@forerunner/platform`: the UI's tests load it in a browser environment.
 */

/**
 * What a request's option says on its button, and what a click sends back. Options are strings;
 * rows written before U-021 hold objects (`{ choice: "approve", … }`), which `String` turned into
 * "[object Object]". Such an option shows its `label` or `choice`, capitalised; `isYes` reads
 * "Approve" as yes and "Deny" as no.
 */
export function optionLabel(option: unknown): string {
  if (typeof option === "string") return option;
  if (option && typeof option === "object") {
    const o = option as { label?: unknown; choice?: unknown };
    const text =
      typeof o.label === "string" ? o.label : typeof o.choice === "string" ? o.choice : "";
    if (text) return text.charAt(0).toUpperCase() + text.slice(1);
    return JSON.stringify(option);
  }
  return String(option);
}

/** An answer word the way the readers compare it: trimmed, lower case, one space between words. */
export function normalAnswer(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, " ");
}

// ---------------------------------------------------------------------------------------
// The readers of the cards with their own words

/**
 * Card keys (`change_card.key`) of the cards read below. Each equals the constant its producer
 * files the card with (`SIGNOFF_KEY` in `@forerunner/critic`, `BLOCKED_FINDINGS_KEY`, `REVIEW_FAILED_KEY`,
 * `PLAN_KEY_PREFIX`, `INTAKE_KEY_PREFIX`, `SPECIALIST_KEY_PREFIX`,
 * `MODEL_WATCH_REQUEST_PREFIX`); `request-answers.test.ts` asserts it, so a renamed key fails
 * there instead of letting its answers through unchecked.
 */
export const ANSWER_CARD_KEYS = {
  signoff: "critic:signoff",
  blockedFindings: "findings:blocked",
  /** A critic review that failed (U-045): rework, accept or cancel, read as the findings card. */
  reviewFailed: "critic:review_failed",
  /**
   * A task stopped at its own budget (live walk 2, B2; `session/budget-card.ts`): Raise the
   * budget or Cancel task.
   */
  budgetStop: "task:budget_stop",
  /**
   * A task a run left waiting without asking anything (live walk 4; `session/cannot-run-card.ts`):
   * Try again or Cancel task.
   */
  cannotRun: "task:cannot_run",
  /**
   * A reviewed pull request the merge step left to the person (U-028, ADR 0111,
   * `MERGE_LEFT_OPEN_KEY` in `loop/merge.ts`): the merge record's sentence is its body.
   */
  mergeLeftOpen: "merge:left_open",
  planPrefix: "plan:",
  intakePrefix: "intake:",
  specialistPrefix: "specialist:",
  modelWatchPrefix: "model_watch:",
  /** The agent's proposal of a repository for a project without one (U-037, `loop/repo-create.ts`). */
  repoCreatePrefix: "repo:create:",
  /**
   * Questions only the person can answer (U-022, `PERSON_QUESTIONS_KEY_PREFIX`,
   * `session/person-questions.ts`): a `decision` whose answer is the person's own words, one
   * per question or one text for all, or its one option, "Cancel the task".
   */
  personQuestionsPrefix: "person_questions:",
  /**
   * Cards whose readers act only on their options and live outside this module: the rebase
   * conflict (`REBASE_CONFLICT_KEY`, `@forerunner/capabilities`) and the merge left open
   * (`MERGE_LEFT_OPEN_KEY`, `loop/merge.ts`), both `decision` cards read in
   * `session/pr-answers.ts` (U-028), and the session review (`SESSION_REVIEW_KEY`,
   * `@forerunner/critic`, U-033). They take one of their options and nothing else, not even
   * the yes / no words of two-option approvals, which their readers do not read.
   */
  optionOnly: [
    "githost:rebase_conflict",
    "merge:left_open",
    "critic:session_review",
    // d1109-selftasks-run: the agent's suggested task changes (Make these changes, Keep the tasks).
    "task_proposal",
    // ADR 0135: a project's folder and its GitHub repository (`loop/in-step-words.ts`).
    "in_step:conflict",
    "in_step:first",
    "in_step:many_gone",
  ],
} as const;

/**
 * Whether a request is the chat's read-back of an answer to another card (`change_card.chat_only`,
 * the commands executor's pending `request.answer` from chat or voice; design §3.8, §3.9): the
 * conversation shows it with Yes and No, and the card it answers stays the one card in the
 * Inbox. The Inbox, its counts and the chat's list of open cards leave it out (phase E: before,
 * a medium-risk card answered in chat got a second yes/no card about it).
 */
export function isChatOnlyCard(row: { change_card: unknown }): boolean {
  const card = row.change_card;
  return (
    !!card &&
    typeof card === "object" &&
    !Array.isArray(card) &&
    (card as { chat_only?: unknown }).chat_only === true
  );
}

/**
 * Whether a request is a change waiting for its yes (the executor's pending card, filed with
 * its command, decision and email token): never what an answer by reference means. Request ids
 * are time-ordered, so the read-back of an answer filed a moment after the card it answers
 * shares its first characters; before, the yes to "answer 01a19caa" then found both and was
 * refused with "several open requests start with 01a19caa" (phase E bench walk).
 */
export function isPendingChange(row: { change_card: unknown }): boolean {
  const card = row.change_card as Record<string, unknown> | null;
  return (
    !!card &&
    typeof card === "object" &&
    typeof card.command === "string" &&
    (card.decision === "needs_yes" || card.decision === "needs_device")
  );
}

/** The word of an inbox answer: the string itself, or the `choice` / `answer` of an object. */
export function answerWord(answer: JsonValue | null): string | null {
  const raw =
    typeof answer === "string"
      ? answer
      : answer && typeof answer === "object" && !Array.isArray(answer)
        ? ((answer as JsonObject).choice ?? (answer as JsonObject).answer)
        : null;
  if (typeof raw !== "string") return null;
  return normalAnswer(raw);
}

/** The answer of a critic sign-off request (`session/findings.ts`) as one of its options, or null. */
export function signoffAnswer(answer: JsonValue | null): SignoffAnswer | null {
  const v = answerWord(answer);
  if (v === null) return null;
  // The options in words (design §3.8: "Accept the work", "Mark done anyway"; "Send it back",
  // "Try again"; "Cancel task"), and the words of cards filed before them.
  if (
    /^(accept|accepted|accept the work|mark done anyway|mark done|approve|approved|sign off|signed off|signoff)$/.test(
      v,
    )
  )
    return "accept";
  if (/^(revise|revised|rework|retry|redo|changes|try again|send it back|send back)$/.test(v))
    return "revise";
  if (/^(cancel|cancelled|canceled|drop|cancel task|cancel the task)$/.test(v)) return "cancel";
  return null;
}

/**
 * The answer of a budget card (`session/budget-card.ts`) as one of its options, or null:
 * "Continue ($0.40 more)" (or "continue", "go on", and the words of the cards filed before
 * budget-resume: "Raise the budget", "Raise its budget", "Raise session budget", "try again")
 * gives it that much more and starts the session that continues it; "Cancel task" cancels it.
 */
export function budgetStopAnswer(answer: JsonValue | null): "continue" | "cancel" | null {
  const v = answerWord(answer);
  if (v === null) return null;
  if (/^(continue|go on|keep going|carry on)\b/.test(v)) return "continue";
  if (
    /^(raise the budget|raise budget|raise its budget|raise (?:the )?session(?:'s)? budget|raise|raise the budget and try again|try again)$/.test(
      v,
    )
  )
    return "continue";
  if (/^(cancel|cancelled|canceled|drop|cancel task|cancel the task)$/.test(v)) return "cancel";
  return null;
}

/**
 * The answer of a could-not-run card (`session/cannot-run-card.ts`) as one of its options, or
 * null: "Try again" puts the task back to ready and a session tries again; "Cancel task"
 * cancels it.
 */
export function cannotRunAnswer(answer: JsonValue | null): "retry" | "cancel" | null {
  const v = answerWord(answer);
  if (v === null) return null;
  if (/^(try again|retry|again|resume)$/.test(v)) return "retry";
  if (/^(cancel|cancelled|canceled|drop|cancel task|cancel the task)$/.test(v)) return "cancel";
  return null;
}

/**
 * The person's note sent with a card's option (`{ choice: "Try again", note: "…" }`): what to
 * change on the next attempt. Null when there is none.
 */
export function answerNote(answer: JsonValue | null): string | null {
  if (!answer || typeof answer !== "object" || Array.isArray(answer)) return null;
  const note = (answer as JsonObject).note;
  return typeof note === "string" && note.trim() ? note.trim().slice(0, 2000) : null;
}

/** The answer of a blocked-findings request (`session/findings.ts`) as one of its options, or null. */
export function blockedFindingsAnswer(answer: JsonValue | null): BlockedFindingsAnswer | null {
  const v = answerWord(answer);
  if (v === null) return null;
  if (/^(rework|revise|retry|redo|try again|send it back)$/.test(v)) return "rework";
  if (/^(accept|accepted|resolve|resolved|close|mark done anyway|mark done)$/.test(v))
    return "accept";
  if (/^(cancel|cancelled|canceled|drop|cancel task|cancel the task)$/.test(v)) return "cancel";
  return null;
}

/**
 * The answer of an intake request (`session/intake.ts`) as one of its options, or null. Design
 * §3.3: "Approve and start", "Change the plan" (with the person's words: `{ choice, text }`),
 * "Reject"; the words of cards filed before ("approve", "reject") read the same.
 */
export function intakeAnswer(answer: JsonValue | null): "approve" | "reject" | "change" | null {
  const v = answerWord(answer);
  if (v === null) return null;
  if (/^(approve|approved|approve and start|accept|accepted|yes|ok|apply|go)$/.test(v))
    return "approve";
  if (/^(reject|rejected|no|decline|declined|deny|denied|drop|cancel)$/.test(v)) return "reject";
  if (/^(change the plan|change|change it)$/.test(v))
    return intakeChangeText(answer) ? "change" : null;
  return null;
}

/** What the person asked to change in the plan (`{ choice: "Change the plan", text }`), or null. */
export function intakeChangeText(answer: JsonValue | null): string | null {
  if (!answer || typeof answer !== "object" || Array.isArray(answer)) return null;
  const o = answer as JsonObject;
  const text = o.text ?? o.note;
  return typeof text === "string" && text.trim() ? text.trim().slice(0, 4000) : null;
}

/** The one option of a person's questions card (U-022): the task is not needed after all. */
export const CANCEL_TASK_OPTION = "Cancel the task";

/** One answer of the person to one question; `question` null when one text answers them all. */
export interface PersonAnswerItem {
  question: string | null;
  answer: string;
}

/**
 * The questions card's "Go ahead without" (design §3.8): the specialist decides and says what
 * it assumed.
 */
export const GO_AHEAD_WITHOUT_OPTION = "Go ahead without";

/**
 * Whether a person's questions card offers "Go ahead without" (design §3.8: "the specialist
 * decides and says what it assumed"): the questions of a specialist at work (`ask_person`) or
 * of a run the critic stopped do. A task planned for the person (`source` "planned", or a card
 * from before the field) has no specialist to decide in the person's place: its card offers
 * the form and Cancel task only, so "go ahead" is no answer to it (phase E: before, a typed
 * "go ahead" from the phone, the web approvals or the chat closed the task with no answers,
 * and what waited on it started on nothing).
 */
export function offersGoAheadWithout(card: unknown): boolean {
  const source =
    card && typeof card === "object" && !Array.isArray(card)
      ? (card as { source?: unknown }).source
      : undefined;
  return source === "specialist" || source === "critic";
}

/** The refusal of "go ahead" on a card that offers no Go ahead without (`offersGoAheadWithout`). */
export const NEEDS_YOUR_ANSWERS = "This card needs your answers: type them, or Cancel task.";

/** What a person's questions card (U-022) was answered with. */
export type PersonQuestionsAnswer =
  | { kind: "cancel" }
  | { kind: "without" }
  | { kind: "answers"; answers: PersonAnswerItem[] };

/** The most characters of one answer that are kept (the decision doc, the next run's brief). */
export const MAX_PERSON_ANSWER_CHARS = 4000;

/**
 * The answer of a person's questions card (`session/person-questions.ts`), or null when it
 * says nothing. The Inbox's form sends `{ answers: [{ question, answer }] }`, one per
 * question; any other place (the phone, the web approvals, a typed answer) sends one text,
 * which answers every question at once. "Cancel the task", the card's one option, cancels the
 * task. Blank answers are dropped; an answer with none left is unreadable, so the route
 * refuses it and the card stays open.
 */
export function personQuestionsAnswer(answer: JsonValue | null): PersonQuestionsAnswer | null {
  if (typeof answer === "string") {
    const text = answer.trim();
    if (!text) return null;
    if (
      /^(cancel|cancel the task|cancel task|cancelled|canceled|drop|drop the task)$/.test(
        normalAnswer(text),
      )
    )
      return { kind: "cancel" };
    if (/^(go ahead without|go ahead without answering|go ahead)$/.test(normalAnswer(text)))
      return { kind: "without" };
    return {
      kind: "answers",
      answers: [{ question: null, answer: text.slice(0, MAX_PERSON_ANSWER_CHARS) }],
    };
  }
  if (answer && typeof answer === "object" && !Array.isArray(answer)) {
    const o = answer as JsonObject;
    if (Array.isArray(o.answers)) {
      const answers: PersonAnswerItem[] = [];
      for (const item of o.answers) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const a = (item as JsonObject).answer;
        const q = (item as JsonObject).question;
        if (typeof a !== "string" || !a.trim()) continue;
        answers.push({
          question: typeof q === "string" && q.trim() ? q.trim() : null,
          answer: a.trim().slice(0, MAX_PERSON_ANSWER_CHARS),
        });
      }
      return answers.length ? { kind: "answers", answers } : null;
    }
    const word = o.choice ?? o.option ?? o.answer;
    return typeof word === "string" ? personQuestionsAnswer(word) : null;
  }
  return null;
}

/**
 * `personQuestionsAnswer` read against the card it answers: "go ahead" (Go ahead without) is
 * an answer only where the card offers it (`offersGoAheadWithout`); on the person's own card
 * it reads as nothing, so the answer routes refuse it and the sync never acts on it.
 */
export function personQuestionsAnswerFor(
  card: unknown,
  answer: JsonValue | null,
): PersonQuestionsAnswer | null {
  const read = personQuestionsAnswer(answer);
  if (read?.kind === "without" && !offersGoAheadWithout(card)) return null;
  return read;
}

/** The `option`, `choice` or `answer` of an answer, trimmed and lower case. */
function optionWord(answer: JsonValue | null): string | null {
  const raw =
    typeof answer === "string"
      ? answer
      : answer && typeof answer === "object" && !Array.isArray(answer)
        ? ((answer as JsonObject).option ??
          (answer as JsonObject).choice ??
          (answer as JsonObject).answer)
        : null;
  return typeof raw === "string" ? raw.trim().toLowerCase() : null;
}

/** The answer of a session plan request (`session/plan-approval.ts`) as one of its options, or null. */
export function planAnswer(answer: JsonValue | null): PlanAnswer | null {
  const v = optionWord(answer);
  if (v === null) return null;
  if (/^(approve|approved|yes|run|go|ok)$/.test(v)) return "approve";
  if (/^(reject|rejected|no|deny|denied|cancel|drop)$/.test(v)) return "reject";
  return null;
}

/**
 * The answer of a repository proposal (`loop/repo-create.ts`, U-037): "Create the repository"
 * creates it, "Not now" declines; null when it is neither.
 */
export function repoProposalAnswer(answer: JsonValue | null): "create" | "decline" | null {
  const v = optionWord(answer);
  if (v === null) return null;
  const w = v.replace(/\s+/g, " ");
  if (/^(create the repository|create it|create|yes|approve|approved|ok)$/.test(w)) return "create";
  if (/^(not now|later|no|reject|rejected|decline|declined|deny|denied)$/.test(w)) return "decline";
  return null;
}

/** The answer of a specialist proposal (`registry/approval.ts`) as one of the options, or null. */
export function specialistAnswer(answer: JsonValue | null): SpecialistAnswer | null {
  const v = optionWord(answer);
  if (v === null) return null;
  if (/^(approve|approved|yes|activate|ok)$/.test(v)) return "approve";
  if (/^(reject|rejected|no|deny|denied|withdraw|drop)$/.test(v)) return "reject";
  return null;
}

/**
 * The decision of a model watch answer (`models/watch.ts`, `answerFromHumanRequest`): a word
 * the decision starts with, or an object's `decision` / `choice` / `answer` with the
 * recommendations to adopt; null when it is not readable.
 */
export function modelWatchAnswerOf(raw: JsonValue | null): Omit<ModelWatchAnswer, "by"> | null {
  const decisionOf = (s: string): ModelWatchDecision | null => {
    const t = s.trim().toLowerCase();
    if (/^(adopt|yes|approve|approved|ok)\b/.test(t)) return "adopt";
    if (/^(evaluate|run (the )?eval(uation)?s?)\b/.test(t)) return "evaluate";
    if (/^(ignore|no|reject|dismiss)\b/.test(t)) return "ignore";
    if (/^(remind|later|next week|snooze)\b/.test(t)) return "remind";
    return null;
  };
  if (typeof raw === "string") {
    const decision = decisionOf(raw);
    return decision ? { decision } : null;
  }
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const o = raw as { decision?: unknown; choice?: unknown; answer?: unknown; adopt?: unknown };
    const chosen = o.decision ?? o.choice ?? o.answer;
    if (typeof chosen !== "string") return null;
    const decision = decisionOf(chosen);
    if (!decision) return null;
    const adopt = Array.isArray(o.adopt)
      ? o.adopt.filter((x): x is string => typeof x === "string")
      : undefined;
    return { decision, ...(adopt ? { adopt } : {}) };
  }
  return null;
}

// ---------------------------------------------------------------------------------------
// A review verdict from the phone (U-027)

/** Options that approve what a review approves: the task's work stands. */
const APPROVING =
  /^(approve|approved|accept|accepted|accept the work|mark done anyway|yes|ok|confirm|confirmed|apply|sign off)$/;

/**
 * Options that reject what a review rejects, best first. Sending the work back (the sign-off's
 * "revise", the findings card's "rework": the findings become the next brief's constraints) is
 * what a rejected review means; "cancel" ends the task and is never a review's reject.
 */
const REJECTING: readonly RegExp[] = [
  /^(revise|rework|redo|retry|send it back|try again)$/,
  /^(reject|rejected)$/,
  /^(deny|denied|no|decline|declined)$/,
];

/**
 * The option a review verdict from the phone's Reviews tab answers the task's open approval
 * request with (U-027): Approve is the option that accepts the work (`accept`, `yes`,
 * `approve`), Reject the one that sends it back (`revise`, `rework`, else `reject`, `deny`,
 * `no`). The answer is the option's text as the Inbox shows it, so every reader reads it as
 * the click on that button. A request without options takes the verdict's own word ("approve"
 * reads as yes, "reject" as no). Null: no option means the verdict, so the request is left
 * open for the Inbox.
 */
export function reviewVerdictOption(
  request: Pick<HumanRequestRow, "options">,
  verdict: "approve" | "reject",
): string | null {
  const labels = request.options.map(optionLabel);
  if (labels.length === 0) return verdict;
  if (verdict === "approve") return labels.find((l) => APPROVING.test(normalAnswer(l))) ?? null;
  for (const re of REJECTING) {
    const hit = labels.find((l) => re.test(normalAnswer(l)));
    if (hit !== undefined) return hit;
  }
  return null;
}

// ---------------------------------------------------------------------------------------
// Which answers a request can act on (U-034)

/** The parts of a request (a row, or the Inbox's view of one) that say what it can act on. */
export interface AnswerTarget {
  kind: string;
  options: readonly unknown[];
  /** The request's `change_card` (an object whose `key` names the card), or anything else. */
  change_card: unknown;
}

/**
 * A card with its own reader: the reader decides, so the route accepts exactly what the sync
 * that applies the answer will act on (a case, spaces, the reader's own words: "approved",
 * "redo", "withdraw").
 */
const READERS: ReadonlyArray<{
  matches: (key: string) => boolean;
  /** `card`: the request's `change_card`, for a reader whose words depend on the card. */
  read: (answer: JsonValue, card: unknown) => unknown;
  /** The refusal's words when the generic "Choose one of" would not say what to do. */
  refusal?: (answer: JsonValue, card: unknown) => string | null;
}> = [
  { matches: (k) => k === ANSWER_CARD_KEYS.signoff, read: signoffAnswer },
  { matches: (k) => k === ANSWER_CARD_KEYS.blockedFindings, read: blockedFindingsAnswer },
  { matches: (k) => k === ANSWER_CARD_KEYS.reviewFailed, read: blockedFindingsAnswer },
  { matches: (k) => k === ANSWER_CARD_KEYS.budgetStop, read: budgetStopAnswer },
  { matches: (k) => k === ANSWER_CARD_KEYS.cannotRun, read: cannotRunAnswer },
  { matches: (k) => k.startsWith(ANSWER_CARD_KEYS.planPrefix), read: planAnswer },
  { matches: (k) => k.startsWith(ANSWER_CARD_KEYS.intakePrefix), read: intakeAnswer },
  { matches: (k) => k.startsWith(ANSWER_CARD_KEYS.specialistPrefix), read: specialistAnswer },
  { matches: (k) => k.startsWith(ANSWER_CARD_KEYS.modelWatchPrefix), read: modelWatchAnswerOf },
  { matches: (k) => k.startsWith(ANSWER_CARD_KEYS.repoCreatePrefix), read: repoProposalAnswer },
  {
    matches: (k) => k.startsWith(ANSWER_CARD_KEYS.personQuestionsPrefix),
    read: (answer, card) => personQuestionsAnswerFor(card, answer),
    refusal: (answer, card) =>
      personQuestionsAnswer(answer)?.kind === "without" && !offersGoAheadWithout(card)
        ? NEEDS_YOUR_ANSWERS
        : null,
  },
];

/**
 * The words every reader of a two-option approval (`isYes` for the hooks, extensions, shared
 * secrets and updates; the mirror's and the remote commands' readers) reads the same way: a yes
 * for the first option, a no for the second. Words only some of them take ("ok", "y") are left
 * out, so an accepted word never means one thing to one card and another to the next.
 */
const TWO_OPTION_WORDS = /^(yes|approve|approved|no|deny|denied|reject|rejected)$/;

/** The word an answer carries: the string, or an object's `choice` / `option` / `answer`. */
function answerText(answer: unknown): string | null {
  if (typeof answer === "string") return answer;
  if (answer && typeof answer === "object" && !Array.isArray(answer)) {
    const o = answer as Record<string, unknown>;
    const word = o.choice ?? o.option ?? o.answer;
    return typeof word === "string" ? word : null;
  }
  return null;
}

/**
 * Whether a request can act on this answer, and if not the options to choose from (U-034).
 * Before this a typed answer that matched no option closed the card, and the sync then recorded
 * `unrecognized_answer`: the task sat in review or `needs_human` with no card left to answer.
 *
 * - A card with its own reader (sign-off, blocked findings, session plan, intake, specialist
 *   proposal, model watch, a person's questions: `READERS`) takes what that reader takes.
 * - A card of `ANSWER_CARD_KEYS.optionOnly` (the U-028 pull-request cards, the U-033 session
 *   review) takes one of its options.
 * - Any other approval with options takes one of its options (case, surrounding spaces and
 *   `_`/`-` do not matter), and a two-option approval also the words of `TWO_OPTION_WORDS`.
 * - Everything else takes free text: a request without options, a decision (a question whose
 *   answer may be the person's own words; the decision log records it), info, a credential
 *   (the unlock card's answer is the wrapped key).
 */
export function acceptsAnswer(
  request: AnswerTarget,
  answer: unknown,
): { ok: true } | { ok: false; options: string[]; message: string } {
  const labels = request.options.map(optionLabel);
  const refuse = () => {
    const given = answerText(answer)?.trim() ?? "";
    const quoted = given
      ? `"${given.slice(0, 80)}" is not an answer this request can act on. `
      : "";
    return {
      ok: false as const,
      options: labels,
      message: `${quoted}Choose one of: ${labels.join(", ")}.`,
    };
  };
  if (labels.length === 0) return { ok: true };
  const card = request.change_card;
  const key =
    card && typeof card === "object" && !Array.isArray(card)
      ? (card as { key?: unknown }).key
      : undefined;
  const reader = typeof key === "string" ? READERS.find((r) => r.matches(key)) : undefined;
  if (reader) {
    const read = answer === undefined ? null : reader.read(answer as JsonValue, card);
    if (read !== null && read !== undefined) return { ok: true };
    const words = answer === undefined ? null : reader.refusal?.(answer as JsonValue, card);
    return words ? { ok: false, options: labels, message: words } : refuse();
  }
  // An approval asks for one of its options, and so does a decision whose reader reads only
  // its options; any other decision, info or credential takes the answer as given.
  const optionOnly =
    typeof key === "string" && (ANSWER_CARD_KEYS.optionOnly as readonly string[]).includes(key);
  if (request.kind !== "approval" && !optionOnly) return { ok: true };
  const text = answerText(answer);
  if (text === null) return refuse();
  const word = normalAnswer(text);
  if (labels.some((l) => normalAnswer(l) === word)) return { ok: true };
  // The shared yes / no words are for approvals; an option-only decision's reader does not
  // read them.
  if (!optionOnly && labels.length === 2 && TWO_OPTION_WORDS.test(word)) return { ok: true };
  return refuse();
}

/** `details.reason` of the refusal; the daemon answers it 400, as the state service does. */
export const NOT_AN_OPTION = "not_an_option";

/** `acceptsAnswer` as a refusal: a `validation` error naming the options; the request stays open. */
export function assertAnswerAccepted(
  request: AnswerTarget & { id?: string },
  answer: unknown,
): void {
  const check = acceptsAnswer(request, answer);
  if (check.ok) return;
  throw new ForerunnerError("validation", check.message, {
    details: {
      reason: NOT_AN_OPTION,
      options: check.options,
      ...(request.id ? { requestId: request.id } : {}),
    },
  });
}
