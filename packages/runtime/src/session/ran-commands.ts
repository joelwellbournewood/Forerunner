import type { RanEvidence } from "@forerunner/critic";
import type { AuditLogRow, StateStore } from "@forerunner/state";

/**
 * The commands a task's runs ran, from the audit row each one left as it ended (its input and the
 * start of its output, scrubbed of secrets when they were written): the record of what happened,
 * whatever a report says of it.
 *
 * Live (2026-12-23, the shared-files trial): a task's first run ran the project's link checker,
 * said so with its output, and paused. The next run and the review were given neither, so both
 * said the output "is lost"; the review sent the work back three times for it, until the task's
 * budget was used up, while each run had run the checker again and the record showed it.
 */

/** Commands a review or a brief names; the ones that ended last are kept. */
export const MAX_RAN = 12;
/** Characters of a command, and of what it printed, that are quoted. */
const COMMAND_CHARS = 200;
const OUTPUT_CHARS = 800;

const COMMAND_TOOLS = /(?:^|__|:)(?:run_command|Bash)$/;

/** Reads a file or a folder and proves nothing by itself: left out where only results count. */
const LOOKUP =
  /^(?:ls|cat|head|tail|find|grep|rg|sed -n|wc|pwd|tree|stat|git (?:status|log|diff|show|branch|rev-parse|ls-files))\b/;

const cut = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** `["python3","a b.py"]` as a person would type it. */
function typed(argv: readonly unknown[]): string {
  return argv
    .map((a) => {
      const s = String(a);
      return /^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
    })
    .join(" ");
}

function commandOf(input: string): string {
  try {
    const o = JSON.parse(input) as { argv?: unknown; command?: unknown };
    if (Array.isArray(o.argv)) return typed(o.argv);
    if (typeof o.command === "string") return o.command;
  } catch {
    // Cut where the row's text ended: said as far as it goes.
  }
  const m = /^\{"(?:argv":\[|command":")([\s\S]*)$/.exec(input);
  return (m?.[1] ?? input).replace(/","/g, " ").replace(/^"/, "");
}

/** How a command ended and what it printed, from the row's text of its result. */
function resultOf(text: string): { ended: string; output: string } {
  const own = /^(exit -?\w+(?: \(timeout\))?)\n--- stdout ---\n([\s\S]*)$/.exec(text);
  if (own)
    return {
      ended: own[1] as string,
      output: (own[2] as string).replace(/\n?--- stderr ---\n/, "\n").trim(),
    };
  // Claude Code's own Bash: a JSON answer when it succeeded; a failure is recorded as above.
  const parts = ["stdout", "stderr"].flatMap((k) => {
    const m = new RegExp(`"${k}":"((?:[^"\\\\]|\\\\.)*)`).exec(text);
    if (!m?.[1]) return [];
    try {
      return [JSON.parse(`"${m[1]}"`) as string];
    } catch {
      return [m[1]];
    }
  });
  if (/^\{"stdout":/.test(text)) return { ended: "exit 0", output: parts.join("\n").trim() };
  return { ended: "", output: text.trim() };
}

export interface RanOptions {
  /** The run under way or under review: the others' commands are marked as an earlier run's. */
  current?: string | null;
  /** Leave out plain lookups (`ls`, `cat`, `git status`): for a run that goes on from others. */
  resultsOnly?: boolean;
}

/**
 * What the runs ran, a command once: how often, how it ended first and last when that differs, and
 * whether only an earlier run ran it. In the order each last ended, the last `MAX_RAN`.
 */
export async function ranCommands(
  store: StateStore,
  /** Oldest first. */
  runIds: readonly string[],
  o: RanOptions = {},
): Promise<RanEvidence[]> {
  const rows: AuditLogRow[] = [];
  for (const runId of runIds)
    rows.push(...(await store.auditLog.list({ runId, allowed: true }, { limit: 2_000 })));
  const by = new Map<string, RanEvidence>();
  for (const row of rows) {
    if (!COMMAND_TOOLS.test(row.tool)) continue;
    const command = commandOf(row.input_summary).replace(/\s+/g, " ").trim();
    if (!command || (o.resultsOnly && LOOKUP.test(command))) continue;
    const { ended, output } = resultOf(row.result_summary);
    const now = { ended, output: cut(output, OUTPUT_CHARS) };
    const was = by.get(command);
    const first = was ? (was.first ?? { ended: was.ended, output: was.output }) : now;
    const changed = first.ended !== now.ended || first.output !== now.output;
    // Last ended last.
    by.delete(command);
    by.set(command, {
      command: cut(command, COMMAND_CHARS),
      ...now,
      times: (was?.times ?? 0) + 1,
      ...(changed ? { first } : {}),
      ...(o.current && row.run_id !== o.current ? { earlier: true } : {}),
    });
  }
  return [...by.values()].slice(-MAX_RAN);
}
