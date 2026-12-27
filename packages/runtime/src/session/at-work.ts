/**
 * The tasks whose agents work now, from a session's log (ADR 0136: there can be more than one).
 * Imports nothing, so the browser reads it too.
 */
export interface AtWork {
  taskId: string;
  title: string;
  specialist: string | null;
}

/** The lines that end a task's run, besides the session's own end. */
const RUN_ENDS: ReadonlySet<string> = new Set([
  "task.finished",
  "task.clash",
  "task.claim_lost",
  "task.sandbox_waiting",
]);
/** What `foldAtWork` reads. */
export const AT_WORK_EVENTS: readonly string[] = [
  "session.started",
  "task.started",
  ...RUN_ENDS,
  "session.ended",
];
/** More of the newest such lines than a few tasks at work can lie behind. */
const AT_WORK_LINES = 60;

/** The session's tasks at work now; `newest` reads its newest lines of these types, newest first. */
export async function atWorkNow(
  newest: (
    types: readonly string[],
    limit: number,
  ) => Promise<readonly { type: string; payload: unknown }[]>,
): Promise<readonly AtWork[]> {
  const rows = await newest(AT_WORK_EVENTS, AT_WORK_LINES);
  return [...rows].reverse().reduce(foldAtWork, [] as readonly AtWork[]);
}

/** The tasks at work after this line, in the order they began. */
export function foldAtWork(
  now: readonly AtWork[],
  e: { type: string; payload: unknown },
): readonly AtWork[] {
  if (e.type === "session.started" || e.type === "session.ended") return [];
  const p = (e.payload ?? {}) as Record<string, unknown>;
  const taskId = typeof p.taskId === "string" ? p.taskId : "";
  if (e.type === "task.started")
    return [
      ...now.filter((t) => t.taskId !== taskId),
      {
        taskId,
        title: typeof p.title === "string" ? p.title : "a task",
        specialist: typeof p.specialist === "string" ? p.specialist : null,
      },
    ];
  return RUN_ENDS.has(e.type) ? now.filter((t) => t.taskId !== taskId) : now;
}

/** '"A"', '"A" and "B"', '"A", "B" and "C"'. */
export function titlesWords(titles: readonly string[]): string {
  const said = titles.map((t) => `"${t}"`);
  return said.length < 2
    ? (said[0] ?? "")
    : `${said.slice(0, -1).join(", ")} and ${said[said.length - 1]}`;
}
