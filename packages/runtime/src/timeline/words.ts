import { localDate } from "../conversation/recall.ts";
import { dayWords } from "../conversation/recall-steps.ts";
import { usdWords } from "../session/money-words.ts";
import type { TimelineEntry } from "./timeline.ts";

/**
 * The timeline as text, for Chat and the agents (ADR 0129): one line per entry, oldest first,
 * under its day in the person's time zone, so a reader sees a period whole and in order.
 */

const clockOf = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));

const weekday = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat("en-GB", { timeZone, weekday: "short" }).format(new Date(iso));

/** One entry in one line: its time (none for a record of a day), what happened, who, and what this step cost. */
export function entryLine(e: TimelineEntry, timeZone: string): string {
  const tail = [
    e.who && !e.text.toLowerCase().startsWith(e.who.toLowerCase()) ? `by ${e.who}` : "",
    e.costUsdMicro > 0
      ? `${usdWords(e.costUsdMicro)}${e.kind === "sessions" ? " in all" : ""}`
      : "",
  ].filter(Boolean);
  return `- ${e.dayOnly ? "" : `${clockOf(e.at, timeZone)} `}${e.text}${tail.length ? ` (${tail.join(", ")})` : ""}`;
}

/**
 * The entries as text, at most `maxTokens`: the newest kept, and one line that says how many
 * older ones were left out and how to read them, so a cut list is never taken for a whole one.
 */
export function timelineText(
  entries: readonly TimelineEntry[],
  o: { timeZone: string; nowMs: number; maxTokens: number; countTokens: (text: string) => number },
): string {
  const today = localDate(o.nowMs, o.timeZone);
  const newest = [...entries].sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
  const days = new Map<string, string[]>();
  let tokens = 0;
  let kept = 0;
  for (const e of newest) {
    const day = localDate(Date.parse(e.at), o.timeZone);
    const line = entryLine(e, o.timeZone);
    const cost = o.countTokens(line) + (days.has(day) ? 1 : 8);
    if (tokens + cost > o.maxTokens) break;
    tokens += cost;
    kept++;
    days.set(day, [line, ...(days.get(day) ?? [])]);
  }
  const left = newest.length - kept;
  const first = newest[kept - 1];
  const out = left
    ? [
        `(${left} older ${left === 1 ? "entry is" : "entries are"} not shown${first ? `: ask again with to ${localDate(Date.parse(first.at), o.timeZone)}` : ""})`,
      ]
    : [];
  for (const [day, lines] of [...days.entries()].reverse())
    out.push(`${weekday(`${day}T12:00:00.000Z`, "UTC")} ${dayWords(day, today)}`, ...lines);
  return out.join("\n");
}
