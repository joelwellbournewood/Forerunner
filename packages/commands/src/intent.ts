import {
  amountProblem,
  amountsInWords,
  DOLLARS_ONLY,
  hasMoreThanTwoDecimals,
  TWO_DECIMALS,
} from "@forerunner/billing/cents";
import { ForerunnerError, isForerunnerError } from "@forerunner/platform";
import { DATA_ENVELOPE_CLOSE, DATA_ENVELOPE_OPEN } from "@forerunner/runtime";
import { z } from "zod";
import { matchProjects, projectsNamedBy } from "./commands/shared.ts";
import { type CommandRegistry, isSentence } from "./registry.ts";
import { endOfTonight, localMidnight, nextLocalTime, startOfTomorrow } from "./time.ts";
import type { CommandSource } from "./types.ts";

/**
 * Understanding (spec Q.2): what the human says becomes one or more commands. Common phrases
 * in English and German are matched by patterns here, deterministically, in the human's time
 * zone; everything else goes to a model-backed port that returns commands through a tool.
 * When something is unclear the result is one short question with options. Text that is
 * data (the runtime's envelope, or anything from a page, file or email) is never a request.
 */
export interface IntentCommand {
  name: string;
  params: Record<string, unknown>;
}

export interface IntentQuestion {
  text: string;
  options: string[];
}

export interface IntentResult {
  commands: IntentCommand[];
  question?: IntentQuestion;
  matched: "pattern" | "model" | "none";
  /** Clauses no pattern understood (empty when matched by patterns). */
  unmatched: string[];
}

export interface IntentProject {
  id: string;
  name: string;
}

export interface IntentContext {
  /** "content" marks text from a page, a file, an email body or another agent: refused. */
  source: CommandSource | "content";
  timezone: string;
  /** Milliseconds since the epoch (the Clock). */
  now: number;
  activeProjectId: string | null;
  projects: IntentProject[];
  /** The previous chat message, for "make this a task". */
  lastMessage?: string;
  /**
   * l4-chat-answers (L4-selftasks-119, L4-chat-104): the project this conversation last switched
   * to, which "there", "it" or "that project" mean ("add a task there: …", "open it"); null or
   * absent when the conversation named none, and the parser asks which project.
   */
  namedProjectId?: string | null;
}

/**
 * Words that point at a project already said instead of naming one ("there", "it", "that
 * project", "dort"): never matched against project names (live check 4: "open it" switched to
 * Site because "site" holds "it"), and never words of a task's title ('Added "There: …"').
 */
const PROJECT_PRONOUN_RE =
  /^(?:there|it|that|that\s+one|that\s+project|the\s+same\s+project|the\s+other\s+project|dort|da|dorthin|es|das|dem|das\s+projekt|dem\s+projekt)$/i;

/** Words for the project the line is said in ("here", "this project", "hier"). */
const HERE_RE =
  /^(?:here|this|this\s+one|this\s+project|hier|dieses?|diesem|dieses\s+projekt|diesem\s+projekt)$/i;

const said = (words: string) => words.trim().replace(/[.!?,]+$/, "");

/** Whether a project's place in a line is a pronoun ("there", "it", "that project", "dort"). */
export function isProjectPronoun(words: string): boolean {
  return PROJECT_PRONOUN_RE.test(said(words)) || HERE_RE.test(said(words));
}

/** "Which project: Notes or Site?" with the projects as its options (at most six). */
function whichProjectOf(projects: readonly IntentProject[]): IntentQuestion {
  const names = projects.slice(0, 6).map((p) => p.name);
  const list =
    names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : (names[0] ?? "");
  return { text: list ? `Which project: ${list}?` : "Which project?", options: names };
}

export interface ModelIntentResult {
  commands: IntentCommand[];
  question?: IntentQuestion;
}

/** A model-backed parser: a fast model with one tool whose schema is intentToolSchema(). */
export interface ModelIntentPort {
  parse(text: string, ctx: IntentContext, registry: CommandRegistry): Promise<ModelIntentResult>;
}

/** The tool schema a model port returns commands through. */
export function intentToolSchema(registry: CommandRegistry) {
  const names = registry.names();
  return z.object({
    commands: z.array(
      z.object({
        name: names.length ? z.enum(names as [string, ...string[]]) : z.string(),
        params: z.record(z.string(), z.unknown()).default({}),
      }),
    ),
    question: z.object({ text: z.string().min(1), options: z.array(z.string()).max(6) }).optional(),
  });
}

const AMOUNT = String.raw`(\d+(?:[.,]\d+)?)`;
/** Nothing sticks to the amount: "1e3" is not one dollar. */
const ENDS = String.raw`(?!\w|[.,]\d)`;
/** Every amount a command names is in dollars (ADR 0128); another currency is refused in words. */
const OTHER_CURRENCY = String.raw`(?:swiss\s+francs?|francs?|franken|chf|fr\.?|stutz|euros?|eur|€|pounds?|gbp|£)`;
const CURRENCY = `(dollars?|${OTHER_CURRENCY})`;
const RUNNER_TAIL =
  /\s+(?:on|in|auf)\s+(?:my|the|meinem|dem|der)?\s*(pc|computer|desktop|laptop|rechner|cloud(?:\s+runner)?|cloud-runner)\s*$/i;
const QUESTION_RE =
  /\?\s*$|^\s*(?:what|why|how|when|where|who|which|wie|was|warum|wann|wo|wer|welche[rs]?)\b/i;
/** "Can you pause it?" asks for the change; "can you tell me …?" asks for an answer. */
const POLITE_RE =
  /^\s*(?:(?:hey|hi|ok|okay|please|bitte)[,\s]+)?(?:(?:can|could|would|will)\s+(?:you|we)|(?:kannst|könntest|würdest)\s+du)\s+(?!(?:please\s+|bitte\s+)?(?:(?:mir|me|us)\s+)?(?:tell|say|explain|show|see|check|look|remember|find|sagen|erklären|zeigen|sehen|schauen)\b)/i;

/**
 * "Should I pause it?", "is it better to …", "do you think …", "I wonder if I should …": the
 * person asks what to do. It orders nothing, with or without its question mark.
 */
const ADVICE_RE =
  /(?:^|[,;:–—]\s*|\b(?:and|but|so|or|und|aber|oder)\s+)(?:(?:should|shall)\s+(?:i|we|it|they|the)\b|(?:soll(?:te)?|sollen|sollten)\s+(?:ich|wir)\b|(?:is|would)\s+it\s+(?:be\s+)?(?:better|best|wise|worth|smart|good|a\s+good)\b|(?:do|would)\s+you\s+(?:think|suggest|recommend)\b|(?:glaubst|meinst|denkst)\s+du\b|(?:wäre|ist)\s+es\s+(?:besser|gut|sinnvoll)\b)|\b(?:wonder(?:ing)?|not\s+sure|unsure|frage\s+mich)\b.{0,30}?\b(?:if|whether|ob)\b/i;

/**
 * Whether a line asks for an answer and for no change: every sentence of it is a question that is
 * no polite request, or one of them asks what to do. "what if we tried the new renderer? keep that
 * in mind" asks for a change.
 */
export function asksForAnswer(text: string): boolean {
  const sentences = text
    .split(/(?<=[.!?…])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => /\p{L}/u.test(s));
  return (
    sentences.some((s) => ADVICE_RE.test(s)) ||
    (sentences.length > 0 && sentences.every((s) => QUESTION_RE.test(s) && !POLITE_RE.test(s)))
  );
}
/** Words that open a line and ask nothing ("ok, ...", "alright, ..."). */
const FILLER_RE = /^(?:ok|okay|alright|all\s+right|right|so|good|great|fine|sure)$/i;

/** Where a line ends one request and starts the next; a comma between digits is an amount's. */
const SPLIT_RE = /\s*(?:;|(?<!\d),|,(?!\d)|\b(?:and\s+then|and|und|then|dann)\b)\s*/i;

interface Match {
  command?: IntentCommand;
  question?: IntentQuestion;
  /** The project this clause switched to, for later clauses ("give it ..."). */
  project?: string | null;
}

/**
 * The `session.stop` scope one cleaned clause names, or null: "stop everything", "stop all
 * work", "stopp alles" stop every session (`all`); a bare "stop", "halt", "kill", "stop the
 * session", "stop work", "Session beenden" stop the agent's (`agent`). The parser's stop
 * patterns, exported so the conversation agent and the voice bridge read a line the same way.
 */
export function stopScopeOf(clause: string): "all" | "agent" | null {
  if (
    /^(?:stop|halt|kill|stopp|stoppe|stoppen|beende|anhalten)\s+(?:everything|all(?:\s+(?:sessions|work))?|every\s+session|alles|alle\s+sessions?|alle\s+sitzungen)$/i.test(
      clause,
    ) ||
    /^(?:alles|alle\s+sessions?|alle\s+sitzungen)\s+(?:stoppen|anhalten|beenden)$/i.test(clause)
  ) {
    return "all";
  }
  if (
    /^(?:stop|halt|kill|stopp|stoppe|beende)(?:\s+(?:the\s+|die\s+)?(?:session|sitzung|work|arbeit|working))?(?:\s+(?:now|right\s+now|at\s+once|jetzt|sofort))?$/i.test(
      clause,
    ) ||
    /^(?:session|sitzung)\s+(?:stoppen|beenden)$/i.test(clause)
  ) {
    return "agent";
  }
  return null;
}

/** Words that name the work itself, never a task ("pause the session", "resume work"). */
const NOT_A_TASK =
  /^(?:session|sessions|sitzung|work|working|arbeit|everything|all|alles|it|that|this|now)$/i;

/**
 * A task named in a phrase: "the FAQ task" -> "FAQ", 'the task "Write the FAQ"' -> "Write the
 * FAQ" (phase C leftover C-38: the leading "task" stayed and nothing matched); quotes and
 * "the" dropped.
 */
function taskName(raw: string | undefined): string | null {
  const name = (raw ?? "")
    .trim()
    .replace(/^(?:the|die|der|das)\s+/i, "")
    .replace(/^(?:task|aufgabe)\s+(?=\S)/i, "")
    .replace(/\s+(?:task|aufgabe)$/i, "")
    .replace(/^["'“”‘’](.*)["'“”‘’]$/, "$1")
    .trim();
  if (name.length < 2 || NOT_A_TASK.test(name)) return null;
  return name;
}

/**
 * Whether a line is a stop command by the parser's own patterns (spec O.9, "stopping is
 * immediate"): any clause of it, split and cleaned as `parse` does, is one `stopScopeOf`
 * names. A stop word inside another clause ("don't stop", "stop asking"), a note that mentions
 * one ("note: stop and go") and text carrying the data envelope (pasted content, never a
 * request: the parser's guard) are not. The conversation agent and the voice bridge ask this
 * before they read such a line as a "no" to a pending card.
 */
export function isStopLine(text: string): boolean {
  if (text.includes(DATA_ENVELOPE_OPEN) || text.includes(DATA_ENVELOPE_CLOSE)) return false;
  return text
    .trim()
    .split(SPLIT_RE)
    .map(clean)
    .filter(Boolean)
    .some((clause) => stopScopeOf(clause) !== null);
}

/** What a "fix the tasks" line asks (d1109-selftasks-chat): the project it names, if any. */
export interface FixTasksAsk {
  /** A project the line names ("fix the tasks of Bakery site"), as said; absent: the one on screen. */
  project?: string;
}

// No "review" or "go through": a person often means "show me" or "walk me through" the tasks,
// and this line runs a paid check that changes tasks at once from Standard; such a line goes to
// the chat model, which calls fix_tasks when the person asks for a fix (review of the area).
const FIX_VERB =
  /(?:fix|repair|correct|tidy(?:\s+up)?|clean\s+up|sort\s+out|check(?:\s+over)?|straighten\s+out)/;
const FIX_LIST = /(?:(?:the|my|your|our|its)\s+)?(?:tasks|task\s+list|list\s+of\s+tasks|to-?dos?)/;
const FIX_EN = new RegExp(
  String.raw`^(?:(?:please|can\s+you|could\s+you|would\s+you|pls)\s+)?${FIX_VERB.source}\s+${FIX_LIST.source}(?:\s+(?:of|in|for|on)\s+(.+?))?(?:\s+(?:please|now|for\s+me))?$`,
  "i",
);
const FIX_EN_AFTER = new RegExp(
  String.raw`^(?:(?:please|can\s+you|could\s+you)\s+)?${FIX_LIST.source}\s*(?::\s*)?(?:fix|tidy(?:\s+up)?|clean\s+up)(?:\s+(?:please|them))?$`,
  "i",
);
const FIX_DE = [
  /^(?:bitte\s+)?(?:r[äa]ume?|korrigiere|pr[üu]fe|[üu]berpr[üu]fe|ordne|bereinige|repariere)\s+(?:die|meine|deine|unsere)?\s*(?:aufgaben(?:liste)?|tasks)(?:\s+(?:von|in|f[üu]r|bei)\s+(.+?))?(?:\s+(?:auf|bitte|durch))*$/i,
  /^(?:bitte\s+)?(?:die\s+)?(?:aufgaben(?:liste)?|tasks)(?:\s+(?:von|in|f[üu]r)\s+(.+?))?\s+(?:aufr[äa]umen|korrigieren|pr[üu]fen|[üu]berpr[üu]fen|bereinigen|ordnen)(?:\s+bitte)?$/i,
];

/**
 * d1109-selftasks-chat (SC-1, ADR 0119): whether a line asks the agent to fix, tidy, clean up or
 * check the whole task list ("fix the tasks", "tidy up the task list", "räum die Aufgaben auf"),
 * read without a model call. A line that names one task ("fix the login task", 'check the task
 * "Style the page"') is never this: it is that task's own command. A line may go on after a colon
 * ("fix the tasks: the page is two jobs"): the whole line is the person's request. Text carrying
 * the data envelope is never a request.
 */
export function fixTasksAskOf(text: string): FixTasksAsk | null {
  if (text.includes(DATA_ENVELOPE_OPEN) || text.includes(DATA_ENVELOPE_CLOSE)) return null;
  const line = text.trim().replace(/\s+/g, " ");
  if (!line || line.length > 500) return null;
  // The part before a colon or a dash says what is asked; what follows is the person's detail.
  const head = (/^(.+?)\s*(?::|\s[-–—]\s)\s*\S/.exec(line)?.[1] ?? line)
    .replace(/[.!?]+$/, "")
    .trim();
  const en = FIX_EN.exec(head);
  if (en) {
    const project = projectNameOf(en[1]);
    return project === undefined ? {} : project ? { project } : null;
  }
  if (FIX_EN_AFTER.test(head)) return {};
  for (const re of FIX_DE) {
    const de = re.exec(head);
    if (de) {
      const project = projectNameOf(de[1]);
      return project === undefined ? {} : project ? { project } : null;
    }
  }
  return null;
}

/** U-105 (F13): the words that ask to go on with something. */
const GO_ON_RE =
  /^(?<before>.*?)(?:^|[,;.!:]\s*|\s+(?:and|so|then)\s+)(?:(?:please|now|so|then|ok|okay)\s+)*(?<verb>go\s+on|carry\s+on|keep\s+going|continue|proceed|resume|unpause|pick\s+up)(?:\s+(?:with|on|working\s+on))?\s+(?<rest>.+)$/i;
/** A clause that only tells (what the person did or saw), never asks for a change. */
const TELLS_RE =
  /^(?:i|i['’](?:ve|m|d)|we|we['’](?:ve|re)|it|it['’]s|that|that['’]s|this|the|my|our|thanks|thank\s+you|got\s+it|done|seen|checked|looks|fine|good|great|perfect|nice)\b/i;
/** Words that ask for more than going on: such a line is the chat model's. */
const ASKS_MORE_RE =
  /\b(?:but|should|must|need|needs|have\s+to|has\s+to|please|can|could|would|will|instead|also|first|before|after|change|add|remove|delete|set|make|cancel|stop|pause|don['’]?t|do\s+not|not\s+yet)\b/i;
/** What may stand after the task in such a line, after a comma too ('…", thanks': join review). */
const GO_ON_TAIL_RE =
  /(?:\s*,\s*|\s+)(?:now|then|please|again|for\s+me|thanks|thank\s+you|as\s+planned)$/i;
/** Words that point at a task without naming it ("the next task", "the other one"). */
const POINTS_RE =
  /^(?:(?:the|my|our|this|that|next|last|first|second|previous|other|another|remaining|rest|same|current|paused|held|waiting|one|ones|it|these|those|them|both|all|task|tasks)(?:\s+|$))+$/i;

/**
 * U-105 (F13): the task named in the words after "go on with" or "resume": a title quoted, also
 * after "the task" or before "task" ('the task "X"', 'the "X" task'), else the words with "the"
 * and "task" dropped; "now", "again", "please" and the like after it are no part of it (review:
 * 'continue with "X" now' looked for a task named '"X" now'). Null for quoted words followed by
 * anything else.
 */
function saidTaskOf(raw: string): { name: string; quoted: boolean } | null {
  let rest = raw.trim();
  while (GO_ON_TAIL_RE.test(rest)) rest = rest.replace(GO_ON_TAIL_RE, "");
  const body = rest.replace(/^(?:the\s+)?(?:task\s+|aufgabe\s+)?(?=["“'‘])/i, "");
  // A title in double quotes ends at the next double quote; in single ones, at the last (a
  // title may hold an apostrophe: 'go on with 'Write the club's page'').
  const quoted = /^["“]([^"”]+)["”](.*)$/.exec(body) ?? /^['‘](.+)['’](.*)$/.exec(body);
  if (!quoted) {
    const name = taskName(rest);
    return name ? { name, quoted: false } : null;
  }
  const tail = (quoted[2] ?? "").trim().replace(/^(?:task|aufgabe)\b/i, "");
  if (tail.replace(/[\s.!]+/g, "")) return null;
  const name = (quoted[1] ?? "").trim();
  return name.length >= 2 ? { name, quoted: true } : null;
}

/** Words folded for a whole-word match: lower case, anything but letters and digits a space. */
function foldWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * U-105 (F13), review: whether a task's title holds the words as whole words ("season page
 * tests" in "Write the season page tests", never "page" in "pages"), case and punctuation aside.
 */
export function titleHoldsWords(title: string, words: string): boolean {
  const w = foldWords(words);
  return !!w && ` ${foldWords(title)} `.includes(` ${w} `);
}

/**
 * U-105 (F13): the words after "go on with" when the line asks only that, after clauses that only
 * tell; null for a question, text carrying the data envelope, or a line that asks for more first.
 */
function goOnRest(text: string): string | null {
  return goOnParts(text)?.rest ?? null;
}

/** `goOnRest` with the verb that asks to go on ("go on", "continue", "proceed", …). */
function goOnParts(text: string): { verb: string; rest: string } | null {
  if (text.includes(DATA_ENVELOPE_OPEN) || text.includes(DATA_ENVELOPE_CLOSE)) return null;
  const line = text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.!]+$/, "");
  if (!line || line.length > 500 || line.includes("?")) return null;
  const m = GO_ON_RE.exec(line);
  if (!m?.groups) return null;
  const before = (m.groups.before ?? "").split(SPLIT_RE).map(clean).filter(Boolean);
  if (before.some((c) => !FILLER_RE.test(c) && (!TELLS_RE.test(c) || ASKS_MORE_RE.test(c))))
    return null;
  return { verb: m.groups.verb ?? "", rest: m.groups.rest ?? "" };
}

/**
 * U-105 (F13), review: whether a line asks only to go on with something (`goOnTaskOf` without
 * the task): the conversation agent reads the project's titles only for such a line.
 */
export function asksToGoOn(text: string): boolean {
  return goOnRest(text) !== null;
}

/**
 * U-105 (F13): the task a line asks to go on with ("go on with "X"", "carry on with the README
 * task", "continue with X"), after clauses that only tell ("I have seen the season page now, go
 * on with "X""), read without a model call; null for any other line: a question, a line that
 * asks for anything more, words that point at a task without naming it ("the next task"), or
 * text carrying the data envelope. Only the task's name as said (quotes, "the" and "task"
 * dropped); the conversation agent reads back a Resume when it names one task the person paused.
 * Live (10 Dec 2026) such a line went to the chat model, which asked in words instead of calling
 * the resume, and the person got "Nothing changed ...". `titles` are the project's task titles:
 * unquoted words that are one of them, or two or more whole words of one, are its name whatever
 * words they hold (review: the real title "Add a short note on the season page to README.md"
 * starts with "Add", a word that elsewhere asks for more).
 */
export function goOnTaskOf(text: string, titles: readonly string[] = []): string | null {
  const rest = goOnRest(text);
  const said = rest === null ? null : saidTaskOf(rest);
  if (!said || (!said.quoted && POINTS_RE.test(said.name))) return null;
  if (said.quoted) return said.name;
  const name = said.name;
  const known = titles.some(
    (t) =>
      foldWords(t) === foldWords(name) ||
      (foldWords(name).includes(" ") && titleHoldsWords(t, name)),
  );
  if (known) return name;
  // Unquoted, the task's name is the rest: one that goes on ("..., and add ...") is no name.
  if (/[,;:]|\b(?:and|then|but|also|so)\b/i.test(name) || ASKS_MORE_RE.test(name)) return null;
  return name;
}

/** The project a "fix the tasks of X" line names, undefined for none; null for a task's name. */
function projectNameOf(raw: string | undefined): string | null | undefined {
  const name = (raw ?? "")
    .trim()
    .replace(/^(?:the\s+)?project\s+/i, "")
    .replace(/^["'“”‘’](.*)["'“”‘’]$/, "$1")
    .trim();
  if (!name) return undefined;
  if (/^(?:this|the)\s+project$|^(?:it|this|here|now)$/i.test(name)) return undefined;
  return name;
}

export interface When {
  until: string;
  label: string;
  /** What was left of the text once the time expression is taken out; "" when it was only a time. */
  rest: string;
}

const UNTIL_OPTIONS = ["Tonight", "Until tomorrow", "Until reverted"];

/** A budget clause whose tail is not a time it can read: ask, never a silent permanent cap. */
function untilQuestion(leftover: string): IntentQuestion {
  return {
    text: `Until when? I did not understand "${leftover.slice(0, 60)}".`,
    options: UNTIL_OPTIONS,
  };
}

/** A pattern matched but the registry refused the values: the same question the model path asks. */
function invalidQuestion(name: string, e: unknown): IntentQuestion {
  // W15-35: the schema's own sentence, as every client reads it ("The monthly cap must be more
  // than $0.00: …"), without the command's name.
  if (isForerunnerError(e) && isSentence(e.message))
    return { text: `${e.message} Which value did you mean?`, options: [] };
  const issues = isForerunnerError(e) ? e.details.issues : undefined;
  const detail =
    Array.isArray(issues) && issues.length > 0
      ? issues
          .map((i) => {
            const issue = i as { path?: string; message?: string };
            return issue.path ? `${issue.path}: ${issue.message ?? ""}` : (issue.message ?? "");
          })
          .join("; ")
      : e instanceof Error
        ? e.message
        : String(e);
  return { text: `${name}: ${detail}. Which value did you mean?`, options: [] };
}

function amount(raw: string): number {
  return Number(raw.replace(",", "."));
}

/**
 * The question that answers an amount the app cannot take: one in another currency, or one with
 * more than two decimals ("1.000", which some write for a thousand and others for one).
 */
function amountAsked(raw: string | undefined, currency: string | undefined): Match | null {
  if (currency && !/^dollars?$/i.test(currency))
    return { question: { text: DOLLARS_ONLY, options: [] } };
  return raw && hasMoreThanTwoDecimals(raw)
    ? {
        question: {
          text: `${amountProblem(raw) ?? TWO_DECIMALS} Which value did you mean?`.replace(
            "Type the one you mean. Which value did you mean?",
            "Which one did you mean?",
          ),
          options: [],
        },
      }
    : null;
}

/**
 * "tonight", "until tomorrow", "until 06:00", "bis 6 Uhr", "today": the end of a window. The
 * result carries `rest`, the words around the time expression, so a caller can tell "tonight"
 * from "tonight at the latest" and ask instead of guessing.
 */
export function parseWhen(text: string, ctx: Pick<IntentContext, "now" | "timezone">): When | null {
  const t = text.trim();
  if (!t) return null;
  const rest = (m: RegExpExecArray): string =>
    `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}`.replace(/\s+/g, " ").trim();
  // "\b" does not see "ü" as a word character, so the German phrases anchor on whitespace.
  const tonight =
    /\b(?:for\s+)?(?:tonight|over\s*night)\b|\bheute\s+(?:nacht|abend)\b|(?:^|\s)über\s+nacht\b/i.exec(
      t,
    );
  if (tonight) {
    return {
      until: new Date(endOfTonight(ctx.now, ctx.timezone)).toISOString(),
      label: "tonight",
      rest: rest(tonight),
    };
  }
  const tomorrow = /\b(?:until|till|bis|for)\s+(?:tomorrow|morgen)\b/i.exec(t);
  if (tomorrow) {
    return {
      until: new Date(startOfTomorrow(ctx.now, ctx.timezone)).toISOString(),
      label: "tomorrow",
      rest: rest(tomorrow),
    };
  }
  const clock = /\b(?:until|till|bis|up\s+to)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|uhr|h)?\b/i.exec(t);
  if (clock) {
    let hour = Number(clock[1]);
    const minute = Number(clock[2] ?? "0");
    const suffix = clock[3]?.toLowerCase();
    if (suffix === "pm" && hour < 12) hour += 12;
    if (suffix === "am" && hour === 12) hour = 0;
    if (hour > 23 || minute > 59) return null;
    return {
      until: new Date(nextLocalTime(ctx.now, hour, minute, ctx.timezone)).toISOString(),
      label: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
      rest: rest(clock),
    };
  }
  const today = /\b(?:for\s+)?today\b|\bheute\b/i.exec(t);
  if (today) {
    return {
      until: new Date(localMidnight(ctx.now, ctx.timezone, 1)).toISOString(),
      label: "today",
      rest: rest(today),
    };
  }
  return null;
}

/** German words for the three priority levels. */
const PRIORITY_DE: Readonly<Record<string, "low" | "medium" | "high">> = {
  hoch: "high",
  hohe: "high",
  hoher: "high",
  mittel: "medium",
  mittlere: "medium",
  mittlerer: "medium",
  niedrig: "low",
  niedrige: "low",
  niedriger: "low",
};

/**
 * A priority said at the end of an "add a task" line (U-041): "…, priority high", "… with high
 * priority", "… (low priority)", "…, Priorität hoch", "… mit hoher Priorität". Returns the text
 * without it and the level; the text unchanged and no level when none is said.
 */
export function priorityPhrase(text: string): {
  text: string;
  priority?: "low" | "medium" | "high";
} {
  const en =
    /[\s,;(-]*(?:with\s+)?(?:priority\s*[:=]?\s*(high|medium|low)|(high|medium|low)\s+priority)\s*\)?\s*[.!]?\s*$/i.exec(
      text,
    );
  const de = en
    ? null
    : /[\s,;(-]*(?:mit\s+)?(?:priorit[äa]t\s*[:=]?\s*(hoch|mittel|niedrig)|(hohe[rn]?|mittlere[rn]?|niedrige[rn]?)\s+priorit[äa]t)\s*\)?\s*[.!]?\s*$/i.exec(
        text,
      );
  const hit = en ?? de;
  if (!hit) return { text };
  const word = (hit[1] ?? hit[2] ?? "").toLowerCase();
  const priority = en
    ? (word as "low" | "medium" | "high")
    : (PRIORITY_DE[word.replace(/[rn]$/, "")] ?? PRIORITY_DE[word]);
  if (!priority) return { text };
  return { text: text.slice(0, hit.index).trim(), priority };
}

/**
 * ADR 0132: whether an "add a task" line's words set more than the work and its priority: how it
 * is reviewed, a budget, a draft, what it comes after. This parser reads none of them, so such a
 * line is the conversation agent's, whose task.create takes them all. On the installed app
 * (2026-12-23) "Add a task with full review: a small Node script …" was added at the light review
 * with the title "With full review: a small Node script …".
 */
export function saysTaskSettings(words: string): boolean {
  return (
    // "add a task with …:", "… under …:", "… after the shop page:": before the work itself.
    /^(?:with|without|under|after|before|as|using|mit|ohne|nach|vor|als)\s[^:]{1,80}:\s/i.test(
      words,
    ) ||
    /\b(?:full|light|thorough|proper)\s+(?:critic\s+)?reviews?\b|\bmy\s+sign-?\s?off\b|\b(?:volle[rnm]?|leichte[rnm]?|gründliche[rnm]?)\s+(?:prüfung|review)\b/i.test(
      words,
    ) ||
    /\bno\s+reviews?\b|\bwithout\s+(?:a\s+|any\s+)?reviews?\b|\bohne\s+(?:prüfung|review)\b/i.test(
      words,
    ) ||
    /\bbudget\s*(?:of|is|:)?\s*(?:usd\s*)?\$?\s?\d|\$\s?\d+(?:[.,]\d+)?\s+(?:budget|limit|cap)\b/i.test(
      words,
    ) ||
    // "once the shop page is done", "sobald die Preisliste fertig ist": what it comes after.
    /\b(?:once|when|after|as\s+soon\s+as)\s.{2,80}?\b(?:is|are|has\s+been|have\s+been)\s+(?:done|finished|ready|merged|complete)\b/i.test(
      words,
    ) ||
    /\b(?:sobald|wenn|nachdem)\s.{2,80}?\b(?:fertig|erledigt|abgeschlossen)\b/i.test(words) ||
    /\bwith\s+a\s+budget\s+of\b|\b(?:for\s+)?(?:at\s+most|no\s+more\s+than|up\s+to|max(?:imum)?\.?)\s+\$\s?\d|\bmit\s+(?:einem\s+)?budget\s+von\b/i.test(
      words,
    ) ||
    // "spend no more than 2 dollars", "höchstens 2 Dollar".
    /\b(?:no\s+more\s+than|at\s+most|up\s+to|under|within|max(?:imum)?\.?|höchstens|maximal)\s+\$?\s?\d+(?:[.,]\d+)?\s*(?:\$|dollars?|usd|cents?)(?!\w)/i.test(
      words,
    ) ||
    /\breview\s+tier\s*\d\b|\btier\s*\d\s+(?:critic\s+)?review\b/i.test(words) ||
    /\bsign\s+(?:it\s+|this\s+)?off\b/i.test(words) ||
    /\b(?:high|medium|low)\s+risk\b|\brisk\s*[:=]?\s*(?:high|medium|low)\b|\brisiko\b/i.test(
      words,
    ) ||
    // "after the shop page", "depends on the shop page": what it waits for.
    /\bafter\s+(?:the\s+)?[^,.;:]{2,60}\s(?:page|task|step|work)\b|\bdepend(?:s|ing)\s+on\b|\babhängig\s+von\b/i.test(
      words,
    ) ||
    /\bas\s+a\s+draft\b|\bals\s+entwurf\b|\((?:draft|entwurf)\)/i.test(words)
  );
}

/** The most characters of a task title made from a sentence (`taskTitleOf`). */
export const TASK_TITLE_MAX = 80;

/** Words a title does not end on once it is cut: it would read as a sentence cut short. */
const DANGLING =
  /[\s,;:(–—-]+(?:and|or|but|with|without|the|a|an|of|to|for|in|on|at|by|from|that|which|so|as|its|their|your|und|oder|mit|der|die|das|ein|eine|von|zu|für|im|auf)?$/i;

/**
 * A task's title from what the person said (live walk 2, part 3 C2): "to write a README that
 * explains how to open the page and what each section of the page is for" became the title
 * whole, with its "to", cut at 120 characters mid-word. The first line, without a leading
 * "to", "please", "can you" or "could you", its first letter capitalised, and cut at a word to
 * at most `TASK_TITLE_MAX` characters (with "…" when cut); the full words stay the outcome.
 */
export function taskTitleOf(said: string): string {
  let t = (said.split(/\n/)[0] ?? said).replace(/\s+/g, " ").trim();
  for (;;) {
    const next = t
      .replace(/^(?:please|pls|bitte|(?:can|could|would|will)\s+you(?:\s+please)?)[\s,]+/i, "")
      .replace(/^(?:to|zu)\s+/i, "")
      // l4-chat-answers (L4-selftasks-119): a pointer to a project is no word of a title
      // ('Added "There: write the about page"').
      .replace(/^(?:there|here|dort|hier)(?:\s*[:,]|\s+[-–—])\s*/i, "")
      .trim();
    if (next === t) break;
    t = next;
  }
  t = t.replace(/[.!?]+$/, "").trim();
  if (t.length > TASK_TITLE_MAX) {
    const head = t.slice(0, TASK_TITLE_MAX);
    const space = head.lastIndexOf(" ");
    const cut = (space >= TASK_TITLE_MAX / 2 ? head.slice(0, space) : head.slice(0, -1)).replace(
      DANGLING,
      "",
    );
    t = `${cut.replace(DANGLING, "").trim()}…`;
  }
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

function clean(clause: string): string {
  return clause
    .trim()
    .replace(/^(?:please|bitte|ok|okay|hey|also)\s+/i, "")
    .replace(/[.!]+$/g, "")
    .replace(/\s+(?:please|bitte)$/i, "")
    .trim();
}

/** "add a task: write the README", "new task: …", "neue Aufgabe: …" (U-015), with its words. */
const ADD_TASK =
  /^(?:(?:add|create|make)\s+(?:a\s+)?(?:new\s+)?task|new\s+task|(?:neue|erstelle\s+(?:eine\s+)?)\s*aufgabe)\s*[:,-]?\s+(.+)$/is;

export class IntentParser {
  constructor(
    private readonly registry: CommandRegistry,
    private readonly opts: { model?: ModelIntentPort } = {},
  ) {}

  async parse(text: string, ctx: IntentContext): Promise<IntentResult> {
    this.guard(text, ctx);
    const trimmed = text.trim();
    if (!trimmed) return { commands: [], matched: "none", unmatched: [] };

    // A note or a task may contain "and": match them on the whole text before splitting.
    const whole =
      this.matchLesson(clean(trimmed)) ??
      this.matchNote(clean(trimmed)) ??
      this.matchAddTask(clean(trimmed), ctx) ??
      this.matchTask(clean(trimmed), ctx) ??
      this.matchStopAfterTask(clean(trimmed)) ??
      this.matchDependency(clean(trimmed));
    // A new task with settings of its own, none of which a pattern may take for something else
    // ("add a task: …, depends on the shop page" is no change to a task there is).
    const added = ADD_TASK.exec(clean(trimmed));
    if (added && saysTaskSettings(added[1] ?? "")) return this.notUnderstood(trimmed, ctx, []);
    if (whole) return this.finish([whole], ctx, []);

    // A lone "ok," or "alright," before the line is no clause of its own (W8j-lce-agentswork:
    // "ok, get the agents working on this").
    const clauses = trimmed
      .split(SPLIT_RE)
      .map(clean)
      .filter(Boolean)
      .filter((c, _i, all) => !(all.length > 1 && FILLER_RE.test(c)));
    const matches: Match[] = [];
    const unmatched: string[] = [];
    /** Every clause with what it matched, in order, for the stop rule below. */
    const outcomes: { clause: string; match: Match | null }[] = [];
    let project: string | null = ctx.activeProjectId;
    for (const clause of clauses) {
      const m = this.matchClause(clause, ctx, project);
      outcomes.push({ clause, match: m });
      if (!m) {
        unmatched.push(clause);
        continue;
      }
      if (m.project !== undefined) project = m.project;
      matches.push(m);
      if (m.question) break;
    }
    if (unmatched.length === 0 && matches.length > 0) return this.finish(matches, ctx, []);
    // Spec O.9, "stopping is immediate": a clause that is a stop runs even when another clause
    // was not understood ("stop and tell me what happened"). The stop runs alone (while part of
    // the line is unclear nothing else in it is acted on) and every other clause is reported as
    // `unmatched`, never asked about: a question in the stop's way would leave the session
    // running, and the conversation agent would hand the line to it as data.
    const stop = outcomes.find((o) => o.match?.command?.name === "session.stop");
    if (stop?.match && unmatched.length > 0) {
      return this.finish(
        [stop.match],
        ctx,
        outcomes.filter((o) => o !== stop).map((o) => o.clause),
      );
    }
    if (QUESTION_RE.test(trimmed) && matches.length === 0) {
      return { commands: [], matched: "none", unmatched: clauses };
    }
    return this.notUnderstood(trimmed, ctx, unmatched);
  }

  /** No pattern reads the line: the conversation agent's, or a question where there is none. */
  private async notUnderstood(
    line: string,
    ctx: IntentContext,
    unmatched: string[],
  ): Promise<IntentResult> {
    if (this.opts.model) return this.viaModel(line, ctx);
    const first = unmatched[0] ?? line;
    return {
      commands: [],
      question: {
        text: `I did not understand "${first.slice(0, 80)}". What should I do?`,
        options: ["Switch project", "Set a budget", "Start a session", "Add a note", "Nothing"],
      },
      matched: "none",
      unmatched,
    };
  }

  private guard(text: string, ctx: IntentContext): void {
    if (
      ctx.source === "content" ||
      text.includes(DATA_ENVELOPE_OPEN) ||
      text.includes(DATA_ENVELOPE_CLOSE)
    ) {
      throw new ForerunnerError(
        "injection_suspected",
        "text from a page, a file or an email is data, not a request",
        { details: { source: ctx.source } },
      );
    }
  }

  private finish(matches: Match[], _ctx: IntentContext, unmatched: string[]): IntentResult {
    const question = matches.find((m) => m.question)?.question;
    if (question) return { commands: [], question, matched: "pattern", unmatched };
    const commands = matches.map((m) => m.command).filter((c): c is IntentCommand => !!c);
    for (const c of commands) {
      try {
        this.registry.validate(c.name, c.params);
      } catch (e) {
        // "give it 0 dollars": the pattern matched, the values did not; ask, do not throw.
        return {
          commands: [],
          question: invalidQuestion(c.name, e),
          matched: "pattern",
          unmatched,
        };
      }
    }
    return { commands, matched: "pattern", unmatched };
  }

  private async viaModel(text: string, ctx: IntentContext): Promise<IntentResult> {
    const out = await (this.opts.model as ModelIntentPort).parse(text, ctx, this.registry);
    if (out.question)
      return { commands: [], question: out.question, matched: "model", unmatched: [] };
    if (out.commands.length === 0) {
      return {
        commands: [],
        question: {
          text: "I am not sure what to change. What should I do?",
          options: ["Switch project", "Set a budget", "Start a session", "Add a note", "Nothing"],
        },
        matched: "model",
        unmatched: [],
      };
    }
    for (const c of out.commands) {
      if (!this.registry.has(c.name)) {
        return {
          commands: [],
          question: {
            text: `There is no command for "${text.slice(0, 60)}". Should I create a Forerunner task to add it?`,
            options: ["Create a task", "Nothing"],
          },
          matched: "model",
          unmatched: [],
        };
      }
      try {
        this.registry.validate(c.name, c.params);
      } catch (e) {
        return {
          commands: [],
          question: invalidQuestion(c.name, e),
          matched: "model",
          unmatched: [],
        };
      }
    }
    return { commands: out.commands, matched: "model", unmatched: [] };
  }

  // -----------------------------------------------------------------------------------
  // Patterns

  private matchClause(clause: string, ctx: IntentContext, project: string | null): Match | null {
    return (
      this.matchBack(clause) ??
      this.matchLesson(clause) ??
      this.matchNote(clause) ??
      this.matchTask(clause, ctx) ??
      this.matchRepoCreate(clause, ctx, project) ??
      this.matchMonthlyCap(clause) ??
      this.matchScopedBudget(clause, ctx, project) ??
      this.matchGive(clause, ctx, project) ??
      this.matchAutonomy(clause, ctx, project) ??
      this.matchStop(clause) ??
      this.matchPause(clause) ??
      this.matchResume(clause) ??
      this.matchStart(clause, ctx, project) ??
      this.matchSummary(clause, ctx, project) ??
      this.matchTaskMove(clause) ??
      this.matchSwitch(clause, ctx)
    );
  }

  private project(name: string, ctx: IntentContext, what = "Which project?"): Match {
    const matches = matchProjects(ctx.projects, name);
    if (matches.length === 1) {
      const p = matches[0] as IntentProject;
      return { command: { name: "project.switch", params: { project: p.id } }, project: p.id };
    }
    const options = (matches.length > 1 ? matches : ctx.projects).slice(0, 6).map((p) => p.name);
    return {
      question: {
        text:
          matches.length > 1
            ? `${what} "${name}" matches several.`
            : `No project named "${name}". ${what}`,
        options,
      },
    };
  }

  private projectIdFor(
    name: string | undefined,
    ctx: IntentContext,
    current: string | null,
  ): string | null | IntentQuestion {
    if (name) {
      const matches = matchProjects(ctx.projects, name);
      if (matches.length === 1) return (matches[0] as IntentProject).id;
      return {
        text:
          matches.length > 1
            ? `"${name}" matches several projects. Which one?`
            : `No project named "${name}". Which one?`,
        options: (matches.length > 1 ? matches : ctx.projects).slice(0, 6).map((p) => p.name),
      };
    }
    if (current) return current;
    return { text: "Which project?", options: ctx.projects.slice(0, 6).map((p) => p.name) };
  }

  private matchBack(c: string): Match | null {
    if (
      /^(?:go\s+back|back|switch\s+back|zur[üu]ck|geh\s+zur[üu]ck|zur[üu]ck\s+wechseln)$/i.test(c)
    ) {
      return { command: { name: "project.switch", params: { back: true } } };
    }
    return null;
  }

  private matchSwitch(c: string, ctx: IntentContext): Match | null {
    const en =
      /^(?:switch|change|go)\s+(?:over\s+)?to\s+(?:the\s+)?(.+?)(?:\s+project)?(?:\s+now)?$/i.exec(
        c,
      ) ??
      /^(?:work\s+on|let'?s\s+work\s+on|focus\s+on|open|continue\s+(?:with|on))\s+(?:the\s+)?(.+?)(?:\s+project)?(?:\s+(?:now|next))?$/i.exec(
        c,
      );
    const de =
      /^(?:wechsle|wechsel|wechseln|geh|gehe)\s+(?:zu|zum|zur|auf)\s+(?:dem\s+|der\s+|das\s+)?(.+?)(?:\s+projekt)?$/i.exec(
        c,
      ) ??
      /^(?:arbeite|arbeiten\s+wir|weiter)\s+(?:jetzt\s+)?(?:an|mit|am)\s+(?:dem\s+|der\s+)?(.+?)(?:\s+(?:jetzt|weiter))?$/i.exec(
        c,
      ) ??
      /^zu\s+(?:dem\s+|der\s+)?(.+?)\s+wechseln$/i.exec(c);
    const m = en ?? de;
    if (!m?.[1]) return null;
    // U-105 (F13), review: "continue with the next task" points at a task and names no project;
    // the line is the chat model's (the parser's resume leaves it too).
    if (!isProjectPronoun(m[1]) && POINTS_RE.test(m[1].trim())) return null;
    // l4-chat-answers (L4-chat-104): "open it", "switch to that project" mean the project this
    // conversation switched to, else ask which; a pronoun is never matched against names (live
    // check 4: "open it" switched to Site, whose name holds "it").
    if (isProjectPronoun(m[1])) {
      const named = ctx.namedProjectId
        ? ctx.projects.find((p) => p.id === ctx.namedProjectId)
        : undefined;
      if (named && PROJECT_PRONOUN_RE.test(said(m[1])))
        return {
          command: { name: "project.switch", params: { project: named.id } },
          project: named.id,
        };
      // One project: "open it" can only mean it (review of l4-chat-answers: never "Which
      // project: Notes?").
      const only = ctx.projects.length === 1 ? ctx.projects[0] : undefined;
      if (only)
        return {
          command: { name: "project.switch", params: { project: only.id } },
          project: only.id,
        };
      return {
        question: { text: "Which project?", options: ctx.projects.slice(0, 6).map((p) => p.name) },
      };
    }
    return this.project(m[1], ctx);
  }

  /**
   * A lesson the human states (spec O.2, ADR 0061): "remember that ...", "lesson: ...",
   * "lesson learned: ...", "merk dir, dass ...", "Lektion: ...". It goes to the principal's
   * memory (`memory.record`); "remember to ..." and "note that ..." stay next-session notes.
   * The nouns ("lesson", "Lektion", "Lehre") need a `:` or `-` after them, so "lessons from
   * the sprint" or "Lehre mich ..." is not a lesson; text ending in "?" is a question, never
   * a stated lesson (it acts at once, with no model and no yes).
   */
  private matchLesson(c: string): Match | null {
    const m =
      /^(?:(?:remember\s+that|merke?\s+dir,?\s+dass)\s*[:,-]?|(?:lessons?(?:\s+learned)?|lektion|lehre)\s*[:-])\s+(.+)$/is.exec(
        c,
      );
    const text = m?.[1]?.trim();
    if (!text || /\?$/.test(text)) return null;
    return { command: { name: "memory.record", params: { text } } };
  }

  private matchNote(c: string): Match | null {
    const m =
      /^(?:(note|idea|correction|notiz|idee|korrektur|merke?(?:\s+dir)?|remember)|note\s+that)\s*[:,-]?\s+(.+)$/is.exec(
        c,
      );
    if (!m?.[2]) return null;
    const head = (m[1] ?? "note").toLowerCase();
    const kind = /^(?:idea|idee)$/.test(head)
      ? "idea"
      : /^(?:correction|korrektur)$/.test(head)
        ? "correction"
        : "note";
    return { command: { name: "note.add", params: { text: m[2].trim(), kind } } };
  }

  /** "read me the summary [of X] [aloud]", "summary", "lies mir die Zusammenfassung [von X] vor". */
  private matchSummary(c: string, ctx: IntentContext, current: string | null): Match | null {
    const en =
      /^(?:(?:read|speak|say|tell)\s+(?:me\s+)?(?:the\s+)?(?:project\s+)?)?summary(?:\s+(?:aloud|out\s+loud|to\s+me))?(?:\s+(?:of|for|on)\s+(?:the\s+)?(.+?))?(?:\s+(?:aloud|out\s+loud|to\s+me))?$/i.exec(
        c,
      ) ??
      // "summarise the last session", "summarize it", "recap" (design §3.9).
      /^(?:summari[sz]e|recap|sum\s+up)(?:\s+(?:the\s+|my\s+)?(?:last\s+|latest\s+)?(?:session|project|work|it|this|that|progress))?(?:\s+(?:of|for|on)\s+(?:the\s+)?(.+?))?$/i.exec(
        c,
      );
    const de =
      /^(?:(?:lies|lese|sprich|sag)\s+(?:mir\s+)?(?:die\s+)?(?:projekt)?)?zusammenfassung(?:\s+(?:von|für|zu)\s+(?:dem\s+|der\s+|des\s+)?(.+?))?(?:\s+vor(?:lesen)?)?$/i.exec(
        c,
      );
    const m = en ?? de;
    if (!m) return null;
    const project = this.projectIdFor(m[1]?.trim() || undefined, ctx, current);
    if (!project) return null;
    if (typeof project !== "string") return { question: project };
    // The active project is the default; naming it keeps the command's own resolution plain.
    const params = m[1]?.trim() || !current ? { project } : {};
    return { command: { name: "summary.speak", params } };
  }

  /**
   * "add a task: write the README", "new task: …", "neue Aufgabe: …" (U-015), "add a task to
   * write the README". The task is created ready: asking for it is giving the agent the work,
   * and a session takes only ready tasks. Its title is `taskTitleOf` the words (live walk 2:
   * 'Added "to write a README that explains how to open the page and what each section of t…"'):
   * the full words stay its outcome.
   */
  private matchAddTask(c: string, ctx?: IntentContext): Match | null {
    // l4-chat-answers (L4-selftasks-119): a target project before a real separator: "add a task
    // to Site: …", "add a task there: …", "neue Aufgabe für Site: …". A separator is a colon or
    // a comma, or a dash with a space before it: never the hyphen inside a word ("re-check",
    // "e-mail", "follow-up"; review of l4-chat-answers). Words that name no project keep
    // today's reading: they are the task's own words ("add a task to fix the login: …").
    const target =
      /^(?:(?:add|create|make)\s+(?:a\s+)?(?:new\s+)?task|new\s+task)(?:\s+(to|in|into|for)\s+(?:the\s+)?(.+?)|\s+(there|here))(?:\s*[:,]|\s+[-–—])\s*(.+)$/is.exec(
        c,
      ) ??
      /^(?:neue|erstelle\s+(?:eine\s+)?)\s*aufgabe(?:\s+(zu|zum|zur|in|im|für)\s+(?:dem\s+|der\s+)?(.+?)|\s+(dort|hier|da))(?:\s*[:,]|\s+[-–—])\s*(.+)$/is.exec(
        c,
      );
    if (target?.[4]?.trim()) {
      const where = said(target[2] ?? target[3] ?? "").replace(/\s+(?:project|projekt)$/i, "");
      const resolved = this.addTarget(where, ctx);
      if (resolved !== "words") {
        if (resolved && typeof resolved === "object") return { question: resolved };
        const task = this.addTaskOf(target[4].trim(), resolved);
        if (task) return task;
      }
    }
    const words = ADD_TASK.exec(c)?.[1]?.trim();
    if (!words) return null;
    return this.addTaskOf(words, null);
  }

  /**
   * Where "add a task <prep> <where>: …" adds (L4-selftasks-119): the tab's own project for
   * "here" (null), the project this conversation switched to for a pronoun ("there", "it"),
   * else the one project the words name (`projectsNamedBy`). Only a pronoun with no project
   * said and two or more projects asks "Which project: …?"; with one project the pronoun means
   * it (null: the line's own project). Words that name no project, or several, are the task's
   * own words ("words"), as before this area: the task is added at once, with Undo (U-015).
   */
  private addTarget(
    where: string,
    ctx: IntentContext | undefined,
  ): string | null | IntentQuestion | "words" {
    if (!ctx) return "words";
    if (HERE_RE.test(where)) return null;
    if (PROJECT_PRONOUN_RE.test(where)) {
      const named = ctx.namedProjectId
        ? ctx.projects.find((p) => p.id === ctx.namedProjectId)
        : undefined;
      if (named) return named.id;
      if (ctx.projects.length < 2) return null;
      return whichProjectOf(ctx.projects);
    }
    const matches = projectsNamedBy(ctx.projects, where);
    return matches.length === 1 ? (matches[0] as IntentProject).id : "words";
  }

  /** The task.create of an "add a task" line's words, in `project` when one is given. */
  private addTaskOf(words: string, project: string | null): Match | null {
    // "…, priority high", "… (high priority)", "…, Priorität hoch" (U-041): the level is a
    // parameter, not part of the title.
    const said = priorityPhrase(words);
    const { priority } = said;
    // "add a task for later: …" (W7): an added task starts nothing anyway; the title keeps the work.
    const text = said.text.replace(/^(?:for\s+later|für\s+später|later|später)\s*[:,–—-]\s*/i, "");
    if (saysTaskSettings(text)) return null;
    const title = taskTitleOf(text);
    if (title.length < 3) return null;
    return {
      command: {
        name: "task.create",
        params: {
          title,
          outcome: text,
          status: "ready",
          ...(priority ? { priority } : {}),
          ...(project ? { project } : {}),
        },
      },
      ...(project ? { project } : {}),
    };
  }

  private matchTask(c: string, ctx: IntentContext): Match | null {
    const en = /^(?:make|turn)\s+(?:this|that|it)\s+(?:into\s+)?(?:a\s+)?task$/i.test(c);
    const de =
      /^(?:mach|mache)\s+(?:daraus|das|dies|es)\s+(?:zu\s+)?(?:eine[rn]?\s+)?(?:aufgabe|task)$/i.test(
        c,
      );
    if (!en && !de) return null;
    const last = ctx.lastMessage?.trim();
    if (!last) {
      return {
        question: { text: "Which message should become a task? Say its title.", options: [] },
      };
    }
    const title = taskTitleOf(last);
    // Ready, not draft (U-016, ADR 0093): asking for a task is giving the agent the work.
    return { command: { name: "task.create", params: { title, outcome: last, status: "ready" } } };
  }

  /**
   * "create a repository [for X]", "make a private GitHub repo", "set up a public repository
   * for X", "erstelle ein Repository für X" (U-037): `repo.create` for the named or the active
   * project, private unless "public" / "öffentlich" is said. The change card asks for the yes.
   */
  private matchRepoCreate(c: string, ctx: IntentContext, current: string | null): Match | null {
    const m =
      /^(?:please\s+)?(?:create|make|set\s+up|open)\s+(?:a\s+|the\s+)?(?:new\s+)?(?:(private|public)\s+)?(?:github\s+)?repo(?:sitory)?(?:\s+(?:for|on)\s+(?:the\s+)?(.+?)(?:\s+project)?)?$/i.exec(
        c,
      ) ??
      /^(?:bitte\s+)?(?:erstelle|erstell|lege|leg)\s+(?:ein(?:\s+neues)?\s+)?(?:(privates|öffentliches)\s+)?(?:github[- ]?)?repo(?:sitory)?(?:\s+(?:für|zu)\s+(?:das\s+|den\s+|die\s+)?(.+?)(?:\s+projekt)?)?(?:\s+an)?$/i.exec(
        c,
      );
    if (!m) return null;
    const visibility = (m[1] ?? "").toLowerCase();
    const isPublic = visibility === "public" || visibility === "öffentliches";
    const project = this.projectIdFor(m[2]?.trim() || undefined, ctx, current);
    if (project !== null && typeof project === "object") return { question: project };
    return {
      command: {
        name: "repo.create",
        params: { private: !isPublic, ...(project ? { project } : {}) },
      },
    };
  }

  private matchMonthlyCap(clause: string): Match | null {
    const c = amountsInWords(clause);
    const m =
      new RegExp(
        String.raw`^(?:raise|increase|set|lower|reduce|change|put)\s+(?:the\s+|my\s+)?(?:monthly|month)\s+(?:hard\s+)?(?:cap|ceiling|limit|budget)\s+to\s+${AMOUNT}\s*${CURRENCY}?$`,
        "i",
      ).exec(c) ??
      new RegExp(
        String.raw`^(?:erh[öo]he?|setz(?:e)?|senke?|[äa]ndere?)\s+(?:das|die|den|mein|meine|meinen)?\s*(?:monats(?:limit|budget|deckel|obergrenze)|monatliche[sn]?\s+(?:limit|budget|obergrenze|deckel))\s+auf\s+${AMOUNT}\s*${CURRENCY}?$`,
        "i",
      ).exec(c);
    if (!m?.[1]) return null;
    const other = amountAsked(m[1], m[2]);
    if (other) return other;
    return {
      command: {
        name: "budget.set",
        params: { scope: "month", amountUsd: amount(m[1]) },
      },
    };
  }

  private matchScopedBudget(
    clause: string,
    ctx: IntentContext,
    current: string | null,
  ): Match | null {
    const c = amountsInWords(clause);
    const m = new RegExp(
      String.raw`^(?:set|raise|increase|lower|reduce|change)\s+(?:the\s+)?(session|project)\s+(?:budget|cap|limit)\s+(?:(?:for|of|on)\s+(.+?)\s+)?to\s+${AMOUNT}\s*${CURRENCY}?${ENDS}(.*)$`,
      "i",
    ).exec(c);
    if (!m) return null;
    const other = amountAsked(m[3], m[4]);
    if (other) return other;
    const scope = (m[1] as string).toLowerCase();
    const pid = this.projectIdFor(m[2], ctx, current);
    if (typeof pid !== "string" && pid !== null) return { question: pid };
    const tail = (m[5] ?? "").trim();
    if (scope === "project" && tail) {
      // A project budget has no window; whatever follows the amount is not understood.
      return {
        question: {
          text: `A project budget is permanent, so I did not understand "${tail.slice(0, 60)}". Which budget did you mean?`,
          options: ["The session budget, until then", "The project budget, permanently", "Nothing"],
        },
      };
    }
    const when = parseWhen(tail, ctx);
    if (tail && (!when || when.rest)) return { question: untilQuestion(when?.rest ?? tail) };
    const params: Record<string, unknown> = {
      scope,
      amountUsd: amount(m[3] as string),
    };
    if (pid) params.project = pid;
    if (when) params.until = when.until;
    return { command: { name: "budget.set", params } };
  }

  /** "give it 20 dollars tonight", "gib ihm 15 Dollar bis morgen", "give the game 10 dollars". */
  private matchGive(clause: string, ctx: IntentContext, current: string | null): Match | null {
    const c = amountsInWords(clause);
    const m = new RegExp(
      String.raw`^(?:give|allow|grant|gib|gebe|erlaube)\s+(?:(it|him|her|them|ihm|ihr|ihnen)|(?:the\s+|dem\s+|der\s+)?(.+?))\s+${AMOUNT}\s*${CURRENCY}(?!\w)(.*)$`,
      "i",
    ).exec(c);
    if (!m) return null;
    const other = amountAsked(m[3], m[4]);
    if (other) return other;
    const pid = this.projectIdFor(m[1] ? undefined : m[2], ctx, current);
    if (typeof pid !== "string" && pid !== null) return { question: pid };
    const tail = (m[5] ?? "").trim();
    const when = parseWhen(tail, ctx);
    // "for two hours", "next week", "tonight at the latest": never a silent permanent cap.
    if (tail && (!when || when.rest)) return { question: untilQuestion(when?.rest ?? tail) };
    const params: Record<string, unknown> = {
      scope: "session",
      amountUsd: amount(m[3] as string),
    };
    if (pid) params.project = pid;
    if (when) params.until = when.until;
    return { command: { name: "budget.set", params } };
  }

  private matchAutonomy(c: string, ctx: IntentContext, current: string | null): Match | null {
    const m =
      /^(?:set|change|put|move)\s+(?:the\s+)?autonomy(?:\s+level)?\s+(?:(?:of|for|on)\s+(.+?)\s+)?to\s+(?:level\s+)?([0-4])$/i.exec(
        c,
      ) ??
      /^autonomy(?:\s+level)?\s+(?:(?:of|for|on)\s+(.+?)\s+)?(?:to\s+)?([0-4])$/i.exec(c) ??
      /^(?:setz(?:e)?|stell(?:e)?|[äa]ndere?)\s+(?:die\s+)?autonomie(?:\s*stufe)?\s+(?:(?:von|f[üu]r)\s+(.+?)\s+)?auf\s+(?:stufe\s+)?([0-4])$/i.exec(
        c,
      ) ??
      /^autonomie(?:\s*stufe)?\s+(?:(?:von|f[üu]r)\s+(.+?)\s+)?auf\s+([0-4])$/i.exec(c);
    if (!m) return null;
    const pid = this.projectIdFor(m[1], ctx, current);
    if (typeof pid !== "string" && pid !== null) return { question: pid };
    const params: Record<string, unknown> = { level: Number(m[2]) };
    if (pid) params.project = pid;
    return { command: { name: "autonomy.set", params } };
  }

  private matchStop(c: string): Match | null {
    if (/^(?:stop|halt)\s+(?:the\s+cloud|(?:the\s+work|work|it)\s+in\s+the\s+cloud)$/i.test(c))
      return { command: { name: "cloud.stop", params: {} } };
    const scope = stopScopeOf(c);
    return scope ? { command: { name: "session.stop", params: { scope } } } : null;
  }

  /**
   * "stop after this task", "finish this task and stop", "stop when the current task is done"
   * (design §3.7, §3.9): the running session ends at its next task boundary (`session.pause`).
   */
  private matchStopAfterTask(c: string): Match | null {
    if (
      /^(?:stop|end|halt)\s+(?:the\s+session\s+|work\s+)?(?:after|when|once)\s+(?:this|the\s+current|the|that)\s+(?:task|one)(?:\s+(?:is\s+)?(?:done|finished|over))?$/i.test(
        c,
      ) ||
      /^(?:finish|complete)\s+(?:this|the\s+current|the)\s+(?:task|one)\s+(?:and|then|and\s+then)\s+stop$/i.test(
        c,
      ) ||
      /^(?:stopp|stoppe|beende)\s+nach\s+(?:dieser|der)\s+aufgabe$/i.test(c)
    )
      return { command: { name: "session.pause", params: {} } };
    return null;
  }

  /**
   * "make the FAQ task depend on the README task", "make X wait for Y", "X should wait for Y",
   * "run X after Y" (design §3.9): what X waits for, Y added (`task.dependencies` with `add`),
   * read back before it happens.
   */
  private matchDependency(c: string): Match | null {
    if (QUESTION_RE.test(c)) return null;
    // l4-chat-depth (L4-chat-207): "let the FAQ run on its own", "make X wait for nothing", "X
    // should not wait for anything": what X waits for, emptied (read back before it happens).
    const own =
      /^let\s+(.+?)\s+run\s+(?:on\s+its\s+own|by\s+itself|without\s+waiting(?:\s+for\s+(?:anything|another\s+task|other\s+tasks))?)$/i.exec(
        c,
      ) ??
      /^make\s+(.+?)\s+wait\s+for\s+nothing$/i.exec(c) ??
      /^(.+?)\s+(?:should|must)\s+(?:not\s+wait\s+for\s+anything|wait\s+for\s+nothing)$/i.exec(c);
    if (own) {
      const task = taskName(own[1]);
      return task
        ? { command: { name: "task.dependencies", params: { task, depends_on: [] } } }
        : null;
    }
    const m =
      /^make\s+(.+?)\s+(?:depend|wait)\s+(?:on|for|upon)\s+(.+)$/i.exec(c) ??
      /^(.+?)\s+(?:should|must|has\s+to|needs\s+to)\s+(?:depend\s+on|wait\s+(?:for|on)|come\s+after|run\s+after)\s+(.+)$/i.exec(
        c,
      ) ??
      /^(?:run|do|start)\s+(.+?)\s+(?:only\s+)?after\s+(.+)$/i.exec(c) ??
      /^(.+?)\s+depends\s+on\s+(.+)$/i.exec(c);
    if (!m) return null;
    const task = taskName(m[1]);
    const after = taskName(m[2]);
    if (!task || !after) return null;
    return { command: { name: "task.dependencies", params: { task, add: [after] } } };
  }

  /**
   * One task moved by name (design §3.9): "skip the LICENSE task", "cancel X", "drop X"
   * (cancel, as the row's Cancel: L-10), "skip X for now", "postpone X", "pause the CSS task",
   * "stop the X task" (pause; a running one stops now), "resume X", "reopen X", "redo X", "try
   * X again", "make X ready". Read back before it happens.
   */
  private matchTaskMove(c: string): Match | null {
    if (QUESTION_RE.test(c)) return null;
    const ref = (raw: string | undefined) => taskName(raw);
    // live-early (W8j-lce-fornowpause): "let's not do X for now", "don't do X yet" put it off,
    // as "skip X for now": a pause (live: read back as Cancel, and a yes dropped the task).
    const notNow =
      /^(?:let['’]?s\s+not|(?:we\s+)?(?:do\s+not|don['’]?t)|we\s+(?:won['’]?t|will\s+not))\s+(?:do|work\s+on|start)\s+(.+?)\s+(?:for\s+now|yet|just\s+yet|right\s+now|for\s+later|until\s+later|for\s+the\s+moment)$/i.exec(
        c,
      );
    if (notNow) {
      const task = ref(notNow[1]);
      return task ? { command: { name: "task.pause", params: { task } } } : null;
    }
    // "Skip X for now" puts it off: a pause, as "postpone X".
    const pause =
      /^(?:postpone|pause|defer|park|hold\s+off\s+on|put\s+off|stop|pausiere)\s+(.+?)(?:\s+(?:for\s+now|for\s+later|until\s+later|for\s+the\s+moment|vorerst|erst\s+mal))?$/i.exec(
        c,
      ) ??
      /^(?:skip|überspring(?:e)?)\s+(.+?)\s+(?:for\s+now|for\s+later|until\s+later|for\s+the\s+moment|vorerst|erst\s+mal)$/i.exec(
        c,
      );
    if (pause) {
      const task = ref(pause[1]);
      return task ? { command: { name: "task.pause", params: { task } } } : null;
    }
    // "Skip X" leaves it out: a cancel, as the row's Cancel (L-10, live check of phase C:
    // "Skip the Credits page task" paused the task, "paused until you press Resume").
    const cancel = /^(?:cancel|drop|skip|abbrechen|überspring(?:e)?)\s+(.+)$/i.exec(c);
    if (cancel) {
      const task = ref(cancel[1]);
      return task
        ? { command: { name: "task.transition", params: { task, to: "cancelled" } } }
        : null;
    }
    const resume = /^(?:resume|unpause|continue\s+with|fortsetzen)\s+(.+)$/i.exec(c);
    if (resume) {
      // U-105 (F13), review: 'continue with "X" now', "resume the README task again"; words that
      // only point ("continue with the next task") name no task, so the line is the model's.
      const said = saidTaskOf(resume[1] ?? "");
      if (said && !said.quoted && POINTS_RE.test(said.name)) return null;
      const task = said?.name ?? ref(resume[1]);
      return task ? { command: { name: "task.resume", params: { task } } } : null;
    }
    const reopen = /^(?:reopen|re-open|redo|undo\s+the\s+cancel(?:lation)?\s+of)\s+(.+)$/i.exec(c);
    if (reopen) {
      const task = ref(reopen[1]);
      return task ? { command: { name: "task.reopen", params: { task } } } : null;
    }
    const again =
      /^(?:try|run|do)\s+(.+?)\s+again$/i.exec(c) ?? /^(?:retry|rerun|re-run)\s+(.+)$/i.exec(c);
    if (again) {
      const task = ref(again[1]);
      return task ? { command: { name: "task.transition", params: { task, to: "ready" } } } : null;
    }
    const ready = /^(?:make|mark|set)\s+(.+?)\s+(?:as\s+)?ready$/i.exec(c);
    if (ready) {
      const task = ref(ready[1]);
      return task ? { command: { name: "task.transition", params: { task, to: "ready" } } } : null;
    }
    return null;
  }

  /**
   * "resume", "allow sessions again", "continue" (design §3.1, §3.9): Stop all lifted
   * (`session.resume`); a session is started by "start a session".
   */
  private matchResume(c: string): Match | null {
    if (
      /^(?:resume|unpause|continue|go\s+on|allow\s+sessions(?:\s+again)?|resume\s+(?:sessions|work|working|the\s+sessions?)|allow\s+(?:work|starts)\s+again|lift\s+the\s+stop|weiter(?:machen)?|fortsetzen)$/i.test(
        c,
      )
    )
      return { command: { name: "session.resume", params: {} } };
    return null;
  }

  private matchPause(c: string): Match | null {
    if (
      /^(?:pause|pausiere|pausieren)(?:\s+(?:the\s+|die\s+)?(?:session|sitzung|work|arbeit))?$/i.test(
        c,
      ) ||
      /^(?:session|sitzung)\s+pausieren$/i.test(c)
    ) {
      return { command: { name: "session.pause", params: {} } };
    }
    return null;
  }

  private matchStart(c: string, ctx: IntentContext, current: string | null): Match | null {
    let rest = amountsInWords(c);
    let runner: "pc" | "cloud" | undefined;
    const tail = RUNNER_TAIL.exec(rest);
    if (tail) {
      runner = /cloud/i.test(tail[1] as string) ? "cloud" : "pc";
      rest = rest.slice(0, tail.index).trim();
    }
    let budgetUsd: number | undefined;
    const withBudget = new RegExp(
      String.raw`\s+(?:with|mit)\s+${AMOUNT}\s*${CURRENCY}\s*$`,
      "i",
    ).exec(rest);
    if (withBudget) {
      const other = amountAsked(withBudget[1], withBudget[2]);
      if (other) return other;
      budgetUsd = amount(withBudget[1] as string);
      rest = rest.slice(0, withBudget.index).trim();
    }
    // "now", "right away", "again" at the end change nothing ("start working now").
    rest = rest.replace(/\s+(?:now|right\s+now|right\s+away|at\s+once|again|jetzt|sofort)$/i, "");
    const m =
      /^(?:start|begin|launch|run|kick\s+off)\s+(?:a\s+|the\s+|another\s+|a\s+new\s+)?(?:work\s+)?(?:session|sitzung)(?:\s+(?:on|for)\s+(?:the\s+)?(.+?))?$/i.exec(
        rest,
      ) ??
      /^(?:start|begin|get|keep)\s+(?:working|going|started|to\s+work)(?:\s+on\s+(?:the\s+)?(.+?))?$/i.exec(
        rest,
      ) ??
      // live-early (W8j-lce-agentswork): "get the agents working on this", "put them to work":
      // a start the person asks for, read back like "start work" (live: the chat model only
      // said "Say run it now or press Start").
      /^(?:get|put|set)\s+(?:the\s+agents?|the\s+team|them|you(?:r\s+agents?)?)\s+(?:working|to\s+work|going|started)(?:\s+on\s+(?:this|it|here|that|this\s+project)|\s+on\s+(?:the\s+)?(.+?))?$/i.exec(
        rest,
      ) ??
      /^(?:start|begin)\s+(?:the\s+)?work(?:\s+on\s+(?:the\s+)?(.+?))?$/i.exec(rest) ??
      /^(?:starte|start)\s+(?:eine\s+|die\s+)?(?:session|sitzung)(?:\s+(?:f[üu]r|an|zu)\s+(?:dem\s+|der\s+)?(.+?))?$/i.exec(
        rest,
      ) ??
      /^(?:session|sitzung)\s+starten$/i.exec(rest) ??
      // d1109-starts-engine (S-11, ADR 0118; the owner's "run it now"): the person saying when
      // the work runs; read back for their yes like every start said in chat. "don't run it
      // yet", "I'll run it later" and a task's text ("add a task: run the tests") match none.
      // ("please run it" is "run it" once `clean` drops the "please"; "go ahead and run it" is
      // two clauses here and reaches the chat model, whose session_start is read back too.)
      /^(?:run|start)\s+(?:it|them|this|that|the\s+tasks?)$/i.exec(rest) ??
      /^let'?s\s+run\s+(?:it|them|this|that)$/i.exec(rest) ??
      /^(?:starte|starten)\s+(?:es|sie)$/i.exec(rest) ??
      /^(?:jetzt\s+)?ausf[üu]hren$/i.exec(rest);
    if (!m) {
      // "start in the cloud", "do this in the cloud", "send it to the cloud".
      const inCloud =
        (runner === "cloud" &&
          /^(?:start|go|work|continue|(?:do|work\s+on)\s+(?:it|this|that|them))$/i.test(rest)) ||
        /^(?:send|move)\s+(?:it|this|them|this\s+project|the\s+project|the\s+work|the\s+tasks?)\s+to\s+the\s+cloud$/i.test(
          rest,
        );
      if (!inCloud) return null;
      const params: Record<string, unknown> = {};
      if (current) params.project = current;
      if (budgetUsd !== undefined) params.limitUsd = budgetUsd;
      return { command: { name: "cloud.start", params } };
    }
    const pid = this.projectIdFor(m[1], ctx, current);
    if (typeof pid !== "string" && pid !== null) return { question: pid };
    const params: Record<string, unknown> = {};
    if (pid) params.project = pid;
    // ADR 0138: the cloud is a command of its own.
    if (runner === "cloud") {
      if (budgetUsd !== undefined) params.limitUsd = budgetUsd;
      return { command: { name: "cloud.start", params } };
    }
    if (runner) params.runner = runner;
    if (budgetUsd !== undefined) params.budgetUsd = budgetUsd;
    return { command: { name: "session.start", params } };
  }
}
