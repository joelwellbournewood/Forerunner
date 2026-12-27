import type { ProjectTimelineView } from "../api/client.ts";
import { formatDayMonth, formatTime, personTimeZone } from "./time.ts";

/**
 * Where things stand on the Timeline tab's map (ADR 0129, W3b). The past is a row of days, one
 * equal column for each day something happened: an hour of work stays visible in a project of
 * months. Now is a line; right of it is the planned work in its order, never with a date.
 */

export type TimelineTaskView = ProjectTimelineView["tasks"][number];
export type TimelineStageView = ProjectTimelineView["stages"][number];
export type TimelineEntryView = ProjectTimelineView["entries"][number];
export type TimelineZoom = "all" | "week" | "day";
export type TimelineFilter = "all" | "decisions" | "problems" | "money";

const DAY_MS = 86_400_000;
const QUARTER_MS = 15 * 60_000;
/** The past's share of the width: beside planned work, and with none. */
const PAST_WITH_PLAN = 64;
const PAST_ALONE = 96;
/** With nothing done yet, the plan gets the room. */
const PAST_EMPTY = 5;
/** Days named above the map at most; the others keep their column. */
const LABELS = 7;
/** The room a day's name needs at a phone's width, in percent of the map. */
const NAME_ROOM = 14;

const formatters = new Map<string, Intl.DateTimeFormat>();
/** The calendar day of a moment in the person's zone ("2026-12-23"). */
export function dayOf(at: string | number, zone = personTimeZone()): string {
  const key = zone ?? "";
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      ...(zone ? { timeZone: zone } : {}),
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    formatters.set(key, f);
  }
  return f.format(typeof at === "number" ? at : Date.parse(at));
}

export interface MapDay {
  day: string;
  /** "7 Dec"; null where there is no room to name each. */
  label: string | null;
  /** Whether its name has room at a phone's width too, beside the others and Now. */
  narrow: boolean;
  left: number;
  width: number;
}

export interface MapBar {
  /** Percent of the map's width. */
  left: number;
  width: number;
  look: TimelineTaskView["look"] | "planned";
  /** A planned task's place in the order. */
  order: number | null;
}

export interface TimelineMapLayout {
  days: MapDay[];
  /** Where Now stands, in percent; planned work is right of it. */
  now: number;
  planned: number;
  /** Whether days without work are left out between the ones shown. */
  gaps: boolean;
  bars: (task: TimelineTaskView) => MapBar[];
  /** Where an entry stands; a record that names only a day in the middle of it. Null before the days shown. */
  at: (e: Pick<TimelineEntryView, "at" | "dayOnly">) => number | null;
}

export function mapLayout(view: ProjectTimelineView, zoom: TimelineZoom): TimelineMapLayout {
  const nowMs = Date.parse(view.now);
  const today = dayOf(nowMs);
  const first = zoom === "day" ? today : zoom === "week" ? dayOf(nowMs - 6 * DAY_MS) : /* all */ "";
  const seen = new Map<string, { from: number; to: number }>();
  const point = (ms: number) => {
    const day = dayOf(ms);
    if (day < first) return;
    const d = seen.get(day);
    if (!d) seen.set(day, { from: ms, to: ms });
    else {
      d.from = Math.min(d.from, ms);
      d.to = Math.max(d.to, ms);
    }
  };
  for (const t of view.tasks)
    for (const s of t.spans) {
      point(Date.parse(s.from));
      point(s.to ? Date.parse(s.to) : nowMs);
    }
  for (const e of view.entries) if (onMap(e) && !e.dayOnly) point(Date.parse(e.at));
  // A record of a day has its day on the map and takes none of the room of that day's work.
  for (const e of view.entries) if (onMap(e) && !seen.has(dayOf(e.at))) point(Date.parse(e.at));
  const days = [...seen.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, d]) => {
      // Room around a day's work; a day on which something still goes on ends at Now.
      const pad = Math.max(QUARTER_MS, (d.to - d.from) * 0.06);
      return {
        day,
        seen: d,
        from: d.from - pad,
        to: day === today && d.to >= nowMs ? d.to : d.to + pad,
      };
    });
  const planned = Math.max(0, ...view.tasks.map((t) => t.order ?? 0));
  const now = !days.length ? PAST_EMPTY : planned ? PAST_WITH_PLAN : PAST_ALONE;
  const column = days.length ? now / days.length : 0;
  const index = new Map(days.map((d, i) => [d.day, i]));
  const pos = (ms: number): number => {
    const day = dayOf(ms);
    const i = index.get(day);
    const d = i === undefined ? undefined : days[i];
    if (i === undefined || !d) {
      const next = days.findIndex((x) => x.day > day);
      return next < 0 ? now : next * column;
    }
    return (i + Math.min(1, Math.max(0, (ms - d.from) / (d.to - d.from)))) * column;
  };
  // One day alone says its hours, else its map has no measure at all (W7).
  const alone = days.length === 1 ? days[0] : undefined;
  const at = (ms: number) => formatTime(new Date(ms).toISOString());
  const hours =
    alone && at(alone.seen.from) !== at(alone.seen.to)
      ? `, ${at(alone.seen.from)} to ${at(alone.seen.to)}`
      : "";
  const step = Math.ceil(days.length / LABELS);
  const cell = planned ? (100 - now - 2) / planned : 0;
  const named = (i: number) => (days.length - 1 - i) % step === 0;
  // At a phone's width a name takes about a seventh of the map: kept from Now leftwards.
  const narrow = new Set<number>();
  for (let i = days.length - 1, right = now; i >= 0; i--) {
    const at = (i + 0.5) * column;
    if (!named(i) || at > right - NAME_ROOM) continue;
    narrow.add(i);
    right = at;
  }
  return {
    days: days.map((d, i) => ({
      day: d.day,
      narrow: narrow.has(i),
      label: named(i)
        ? `${d.day === today ? "Today" : formatDayMonth(`${d.day}T12:00:00.000Z`, "UTC")}${hours}`
        : null,
      left: i * column,
      width: column,
    })),
    now,
    planned,
    gaps: days.some((d, i) => {
      const next = days[i + 1];
      return next !== undefined && Date.parse(next.day) - Date.parse(d.day) > DAY_MS;
    }),
    at: (e) => {
      const day = dayOf(e.at);
      if (day < first) return null;
      const i = index.get(day);
      return e.dayOnly && i !== undefined ? (i + 0.5) * column : pos(Date.parse(e.at));
    },
    bars: (task) => {
      const past = task.spans.flatMap((s): MapBar[] => {
        const to = s.to ? Date.parse(s.to) : nowMs;
        if (dayOf(to) < first) return [];
        const from = Date.parse(s.from);
        const left = dayOf(from) < first ? 0 : pos(from);
        return [{ left, width: Math.max(0, pos(to) - left), look: s.look, order: null }];
      });
      // Work that was tried and is taken again has both: what happened, and its place in the order.
      return task.order === null
        ? past
        : [
            ...past,
            {
              left: now + 1 + (task.order - 1) * cell,
              width: cell * 0.92,
              look: "planned",
              order: task.order,
            },
          ];
    },
  };
}

/** Decisions and open questions have a mark of their own on the map. */
export function onMap(e: TimelineEntryView): boolean {
  return e.kind === "decisions" || (e.kind === "questions" && e.look === "waiting");
}

/** When a stage was worked on, in words; the date set for it first. */
export function stageWhen(
  stage: TimelineStageView,
  tasks: readonly TimelineTaskView[],
  now: string,
): string {
  if (stage.targetDate) {
    const other = stage.targetDate.slice(0, 4) !== dayOf(now).slice(0, 4);
    const day = formatDayMonth(`${stage.targetDate}T12:00:00.000Z`, "UTC");
    return `by ${day}${other ? ` ${stage.targetDate.slice(0, 4)}` : ""}`;
  }
  const over = stage.closed || (stage.total > 0 && stage.done === stage.total);
  const spans = tasks.flatMap((t) => t.spans);
  if (!spans.length) return over ? "done" : stage.done ? "under way" : "not started";
  const from = spans.reduce((m, s) => (s.from < m ? s.from : m), spans[0]?.from ?? now);
  const open = spans.some((s) => s.to === null) || !over;
  if (open) return `since ${formatDayMonth(from)}`;
  const to = spans.reduce((m, s) => ((s.to ?? now) > m ? (s.to ?? now) : m), from);
  return dayOf(from) === dayOf(to)
    ? formatDayMonth(from)
    : `${formatDayMonth(from)} to ${formatDayMonth(to)}`;
}

/**
 * The entries of the story below the map: of one task or one stage when chosen, and of one kind.
 * Money is what was paid: each session whole for the project, each try for a task or a stage, so
 * no amount is there twice.
 */
export function storyOf(
  view: ProjectTimelineView,
  o: { filter: TimelineFilter; taskId?: string | null; stage?: { id: string | null } | null },
): TimelineEntryView[] {
  const chosen = o.taskId
    ? new Set([o.taskId])
    : o.stage
      ? new Set(view.tasks.filter((t) => t.stageId === o.stage?.id).map((t) => t.id))
      : null;
  return view.entries.filter((e) => {
    const its = e.taskId ? chosen?.has(e.taskId) : !!e.stageId && e.stageId === o.stage?.id;
    if (chosen && !its) return false;
    if (o.filter === "decisions") return onMap(e);
    if (o.filter === "problems") return e.look === "bad";
    if (o.filter === "money")
      return e.costUsdMicro > 0 && (chosen ? e.kind === "work" : e.kind === "sessions");
    return true;
  });
}

/** "6 of 12 tasks done": what the page says first, with what goes on and what waits. */
export function nowWords(view: ProjectTimelineView): {
  running: string | null;
  waits: string | null;
} {
  const running = view.tasks.filter((t) => t.look === "running").map((t) => t.title);
  const questions = view.entries.filter(
    (e) => e.kind === "questions" && e.look === "waiting",
  ).length;
  return {
    running: !running.length
      ? null
      : running.length === 1
        ? `"${running[0]}" is being worked on.`
        : `${running.length} tasks are being worked on.`,
    waits: questions
      ? `${questions} question${questions === 1 ? " waits" : "s wait"} for you.`
      : null,
  };
}
