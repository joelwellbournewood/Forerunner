import {
  DEFAULT_MONTHLY_CAP_USD,
  DEFAULT_SESSION_CAP_USD,
  formatUsd,
  MICRO_PER_CENT,
  roundToCents,
} from "@forerunner/billing";
import {
  FRANC_RECORDS,
  type FrancRecord,
  recordsInFrancs,
  type StateStore,
  storeRecordInDollars,
} from "@forerunner/state";
import { DOLLARS_NOTICE_KEY } from "../daemon/dollars-notice.ts";
import { costSentence } from "../daemon/session-list.ts";
import { BUDGET_STOP_KEY } from "../session/budget-card.ts";

/**
 * What an install in Swiss francs wrote down and a person can still act on, in dollars (ADR 0128,
 * point 4): a change that offers Undo, a task's open budget card, and what each session cost, which
 * screens show beside the dollars of the ledger. Without it, the Undo of a budget set before would
 * be refused or put a franc figure back.
 *
 * Only the app's own amounts are touched: numbers in fields named for francs, and the sentences the
 * app wrote around them, never what stands in quotes. "CHF 49 a month" in a task, an email or a
 * brief is the person's own text and stays. A change read back in francs and not answered yet is
 * taken back: its amounts were a franc figure and a new one, and a Yes to either would be a guess.
 * What is only history (answered cards, changes that can no longer be undone, the log of a session)
 * stays as it was written.
 */

const MICRO = 1_000_000;
/** "Chat asks first above", gone with ADR 0129: what was changed about it still reads in dollars. */
const CHAT_ASK_ABOVE_SETTING = "chat_ask_above";
const CHAT_ASK_ABOVE_DEFAULT_USD = 0.1;
/** "CHF 1,250.00" in a sentence an earlier version wrote. */
const FRANCS_IN_WORDS = /\bCHF (\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/g;
/** The limit a result says a task paused at: "its budget of CHF 0.10", "this month's cap of …". */
const LIMIT_IN_A_RESULT =
  /\b(this month's cap|this session's budget|budget|limit) of CHF [\d,.]*\d/g;
/** The last sentence of a session's result: what it cost. */
const COST_AT_THE_END = /(?:less than )?CHF \d[\d,]*\.\d\d\.$/i;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** A limit set in francs, in dollars to the cent; the figure the app came with keeps its number. */
export function limitInDollars(francMicro: number, rate: number, usualUsd?: number): number {
  if (!(francMicro > 0)) return 0;
  if (usualUsd !== undefined && francMicro === Math.round(usualUsd * MICRO)) return francMicro;
  return Math.max(MICRO_PER_CENT, roundToCents(Math.round(francMicro / rate)));
}

/** The dollar name of a franc field, and how its number counts; null for a field that is neither. */
function dollarField(key: string): { key: string; unit: number } | null {
  if (key.endsWith("_chf_micro")) return { key: key.replace(/_chf_micro$/, "_usd_micro"), unit: 1 };
  if (key.endsWith("ChfMicro")) return { key: key.replace(/ChfMicro$/, "UsdMicro"), unit: 1 };
  if (key.endsWith("_chf")) return { key: key.replace(/_chf$/, "_usd"), unit: MICRO };
  if (key.endsWith("Chf")) return { key: key.replace(/Chf$/, "Usd"), unit: MICRO };
  return null;
}
const RATE_FIELD = /^(?:rate_)?chf_per_usd$|^chfPerUsd$/;
/** What a person set, as against what something cost. */
const LIMIT_FIELD = /cap|budget|amount|limit|plan|monthly/i;

/** The figure the app came with for the limit a record names, when it had one. */
function usualOf(record: Record<string, unknown>): number | undefined {
  if (record.scope === "month") return DEFAULT_MONTHLY_CAP_USD;
  if (record.scope === "session") return DEFAULT_SESSION_CAP_USD;
  return record.key === CHAT_ASK_ABOVE_SETTING ? CHAT_ASK_ABOVE_DEFAULT_USD : undefined;
}

/**
 * `value` with every number in a field named for francs in dollars; every other value as it is.
 * `keepUsual`: a limit at the figure the app came with keeps its number, as the limits themselves do.
 */
function inDollars(value: unknown, rate: number, keepUsual = true): unknown {
  if (Array.isArray(value)) return value.map((v) => inDollars(v, rate, keepUsual));
  if (!isRecord(value)) return value;
  const own = value.rate_chf_per_usd;
  const at = typeof own === "number" && own > 0 ? own : rate;
  const usual = keepUsual ? usualOf(value) : undefined;
  const out: Record<string, unknown> = {};
  const converted: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    if (RATE_FIELD.test(key)) continue;
    const field = dollarField(key);
    if (!field) {
      out[key] =
        key === "summary" && typeof v === "string"
          ? resultInDollars(v, value.outcome, at)
          : key === "limit" && typeof v === "string"
            ? limitsInDollars(v, at)
            : inDollars(v, at, keepUsual);
    } else if (typeof v === "number" && v !== 0) {
      const micro = Math.round(v * field.unit);
      const usd = LIMIT_FIELD.test(key) ? limitInDollars(micro, at, usual) : Math.round(micro / at);
      converted[field.key] = usd / field.unit;
    } else if (!(field.key in value)) converted[field.key] = v;
    // No franc figure beside a dollar one: the dollars were the limit.
  }
  // `settings.set` names the setting beside its value; this one is an amount with no unit in it.
  if (value.key === CHAT_ASK_ABOVE_SETTING && typeof value.value === "number")
    out.value = limitInDollars(Math.round(value.value * MICRO), at, usual) / MICRO;
  // The franc figure was the limit; the dollars beside it, in their old place, were built from it.
  return { ...out, ...converted };
}

/** The app's own words with their amounts in dollars; what stands in quotes is somebody's text. */
function wordsInDollars(text: string, rate: number, usualUsd?: number): string {
  return text
    .split('"')
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(FRANCS_IN_WORDS, (_all, n: string) => {
            const micro = Math.round(Number(n.replaceAll(",", "")) * MICRO);
            return formatUsd(limitInDollars(micro, rate, usualUsd));
          }),
    )
    .join('"');
}

/** The limits a result names, as the limits themselves were converted. */
function limitsInDollars(text: string, rate: number): string {
  return text
    .split('"')
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(LIMIT_IN_A_RESULT, (words, which: string) =>
            wordsInDollars(
              words,
              rate,
              which === "this month's cap"
                ? DEFAULT_MONTHLY_CAP_USD
                : which === "this session's budget"
                  ? DEFAULT_SESSION_CAP_USD
                  : undefined,
            ),
          ),
    )
    .join('"');
}

/** A session's result: the limits it names, and its cost as the outcome beside it has it. */
function resultInDollars(text: string, outcome: unknown, rate: number): string {
  const said = limitsInDollars(text, rate);
  const spent = isRecord(outcome) ? outcome.spentChfMicro : undefined;
  if (typeof spent !== "number") return said;
  return said.replace(COST_AT_THE_END, () => costSentence(Math.round(spent / rate)));
}

/** Whether a value names an amount above zero in francs, in a field of the app's own. */
function hasFrancs(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasFrancs);
  if (!isRecord(value)) return false;
  if (value.key === CHAT_ASK_ABOVE_SETTING && typeof value.value === "number") return true;
  return Object.entries(value).some(([key, v]) =>
    dollarField(key) ? typeof v === "number" && v !== 0 : hasFrancs(v),
  );
}

/** The commands whose sentences say an amount of the app's own. */
const MONEY_COMMANDS = ["budget.set", "settings.set", "session.start"];
const namesMoney = (calls: unknown): boolean =>
  Array.isArray(calls) && calls.some((c) => isRecord(c) && MONEY_COMMANDS.includes(String(c.name)));

/** An undoable change: its figures, and the sentence that says them. */
function changeInDollars(row: FrancRecord, rate: number, keepUsual = true): FrancRecord {
  const next: FrancRecord = { ...row };
  for (const c of ["commands", "before", "after"]) next[c] = inDollars(row[c], rate, keepUsual);
  const says =
    namesMoney(row.commands) || [row.commands, row.before, row.after].some((v) => hasFrancs(v));
  if (says && typeof row.sentence === "string")
    next.sentence = wordsInDollars(
      row.sentence,
      rate,
      keepUsual && isRecord(row.after) ? usualOf(row.after) : undefined,
    );
  // From CHF 150.00, the usual figure, to CHF 120.00, which is $150.00 too: say what each allowed.
  if (keepUsual && /\bfrom (\$\S+) to \1(?=[\s,.])/.test(String(next.sentence)))
    return changeInDollars(row, rate, false);
  return next;
}

/** An open card: one the app filed about a budget keeps the rate its amounts were written at. */
function cardInDollars(row: FrancRecord, rate: number): FrancRecord {
  const card = isRecord(row.change_card) ? row.change_card : {};
  const next: FrancRecord = { ...row, change_card: inDollars(row.change_card, rate) };
  const own = card.chf_per_usd;
  if (typeof own !== "number" || !(own > 0)) return next;
  const say = (v: unknown) => (typeof v === "string" ? wordsInDollars(v, own) : v);
  next.why = say(row.why);
  if (Array.isArray(row.options)) next.options = row.options.map(say);
  const said = { ...(next.change_card as Record<string, unknown>) };
  if ("title" in card) said.title = say(card.title);
  // The button's figure is whole cents, and what it adds is that figure.
  if (card.key === BUDGET_STOP_KEY)
    for (const k of ["cap_usd_micro", "continue_usd_micro"])
      if (typeof said[k] === "number" && said[k] > 0) said[k] = limitInDollars(said[k], 1);
  next.change_card = said;
  return next;
}

/** A read-back that still waits for its yes and names an amount in francs. */
function asksInFrancs(row: FrancRecord): boolean {
  const card = row.change_card;
  if (!isRecord(card) || typeof card.email_token !== "string") return false;
  if (hasFrancs(card)) return true;
  // The Undo of a change of a limit: its amounts are in its words alone.
  return "undo_of" in card && /\bCHF \d/.test(`${card.oldValue} ${card.newValue} ${card.ask}`);
}

/**
 * Puts every record that names the app's own amounts in francs in dollars; returns the questions
 * waiting for a yes that were taken back.
 */
export async function convertRecords(tx: StateStore, rate: number): Promise<string[]> {
  const takenBack: string[] = [];
  for (const kind of FRANC_RECORDS)
    for (const row of await recordsInFrancs(tx.db, kind)) {
      if (kind.table === "human_request") {
        // The notice of this conversion names what each limit was.
        if (isRecord(row.change_card) && row.change_card.key === DOLLARS_NOTICE_KEY) continue;
        if (asksInFrancs(row)) {
          const card = await tx.humanRequest.mustGet(row.id);
          await tx.humanRequest.withdraw(card.id, card.version);
          const asked = isRecord(row.change_card) ? row.change_card.ask : null;
          takenBack.push(typeof asked === "string" && asked ? asked : card.why);
          continue;
        }
      }
      let next: FrancRecord;
      if (kind.table === "change_log") next = changeInDollars(row, rate);
      else if (kind.table === "human_request") next = cardInDollars(row, rate);
      else {
        next = { ...row };
        for (const c of kind.json) next[c] = inDollars(row[c], rate);
        if (typeof row.summary === "string")
          next.summary = resultInDollars(
            row.summary,
            isRecord(row.handoff) ? row.handoff.outcome : undefined,
            rate,
          );
      }
      await storeRecordInDollars(tx.db, kind, next);
    }
  return takenBack;
}
