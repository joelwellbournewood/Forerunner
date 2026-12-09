import type { TaskDetailView } from "../daemon/api-types.ts";
import { moneyWords } from "../session/money-words.ts";
import { type ChfOf, capWords } from "./event-line.ts";
import { askerWords, clauseOf, helperCapWords, modelName } from "./lines.ts";

/**
 * helpers-visible (HL-11, HL-12; ADR 0125): a helper's entry in the task drawer's Helpers section,
 * from its Run row (`helper_brief`, `helper_result`, `helper_used`, written by `run.ts`), in the
 * words of its log lines (`lines.ts`). The daemon's `GET /tasks/:id` and the UI's stand-in daemon
 * build it here, so the two cannot say it differently.
 */

/** The Run row fields an entry reads. */
export interface HelperRow {
  id: string;
  specialist: string;
  model: string | null;
  duration_ms: number | null;
  outcome: string;
  artifacts: unknown;
  cost_usd_micro: number;
}

type HelperEntry = NonNullable<TaskDetailView["helpers"]>[number];

/** One artifact of a Run row by its key (`helper_brief`, `helper_result`, `helper_used`). */
function artifactOf(artifacts: unknown, key: string): Record<string, unknown> | null {
  for (const a of Array.isArray(artifacts) ? artifacts : []) {
    const v = a && typeof a === "object" ? (a as Record<string, unknown>)[key] : undefined;
    if (v && typeof v === "object") return v as Record<string, unknown>;
  }
  return null;
}

const numOf = (o: Record<string, unknown> | null, k: string): number =>
  o && typeof o[k] === "number" && Number.isFinite(o[k]) ? (o[k] as number) : 0;
const strOf = (o: Record<string, unknown> | null, k: string): string =>
  o && typeof o[k] === "string" ? (o[k] as string) : "";
const linesWord = (n: number) => `${n} ${n === 1 ? "line" : "lines"}`;

/**
 * helpers-visible (HL-11, HL-12): a helper's entry in the drawer, from its Run row's brief,
 * result and measure (`helpers/run.ts`), in the words of its log lines (`helpers/lines.ts`).
 */
export function helperEntry(
  r: HelperRow,
  parentOutcome: string | null,
  cost: HelperEntry["cost"],
  chfOf: ChfOf,
): HelperEntry {
  const brief = artifactOf(r.artifacts, "helper_brief");
  const result = artifactOf(r.artifacts, "helper_result");
  const measure = artifactOf(r.artifacts, "helper_used");
  const asker = askerWords(r.specialist);
  const capChf = capWords(numOf(brief, "capUsdMicro"), chfOf);
  // fixup2 of helpers-visible (item C): the stopping limit's cap, as its log line says it.
  const limit = numOf(result, "stoppedByCapUsdMicro");
  const endedRaw = strOf(result, "ended");
  const ended =
    r.outcome === "running" && !result
      ? "Working"
      : endedRaw === "finished"
        ? "Finished"
        : endedRaw === "stopped_at_cap"
          ? `Stopped at ${helperCapWords(
              (strOf(result, "stoppedBy") || null) as Parameters<typeof helperCapWords>[0],
              capChf,
              limit > 0 ? moneyWords(chfOf(limit), limit) : null,
            )}`
          : endedRaw === "stopped"
            ? "Stopped"
            : endedRaw === "timed_out"
              ? "Ran out of time"
              : "Failed";
  const noChecks = strOf(brief, "noChecks");
  const commands =
    result?.commands && typeof result.commands === "object"
      ? (result.commands as Record<string, unknown>)
      : null;
  const ran = numOf(commands, "ran");
  const failed = numOf(commands, "failed");
  const checks = noChecks
    ? `${noChecks.charAt(0).toUpperCase()}${noChecks.slice(1)}`
    : ran > 0
      ? failed === 0
        ? `Ran ${ran === 1 ? "1 command" : `${ran} commands`} in its own copy without error`
        : `${failed} of ${ran} ${ran === 1 ? "command" : "commands"} failed in its own copy`
      : "Ran no checks";
  const added = numOf(result, "addedLines");
  const answer = numOf(result, "answerLines");
  const said = strOf(measure, "said");
  const reason = strOf(measure, "reason");
  const why = reason ? clauseOf(reason, 100) : "";
  const used = measure
    ? numOf(measure, "addedLines") > 0
      ? numOf(measure, "keptLines") > 0
        ? `Used: ${numOf(measure, "keptLines")} of ${linesWord(numOf(measure, "addedLines"))} kept`
        : why && said === "not used"
          ? `Not used: ${why}`
          : `Not used: none of its ${linesWord(numOf(measure, "addedLines"))} kept`
      : said === "used"
        ? `Used, the ${asker} says${why ? `: ${why}` : ""}`
        : said === "partly used"
          ? `Partly used, the ${asker} says${why ? `: ${why}` : ""}`
          : said === "not used"
            ? `Not used${why ? `: ${why}` : ""}`
            : "Not said"
    : result && added === 0 && answer === 0
      ? "Nothing to use: it handed nothing back"
      : parentOutcome === "running" || parentOutcome === null
        ? "Not known yet"
        : "Not known: its asker's run ended before it said";
  const text = strOf(result, "text");
  return {
    runId: r.id,
    asker,
    ask: clauseOf(strOf(brief, "goal"), 200),
    model: modelName(r.model ?? ""),
    cost,
    durationMs: r.duration_ms === null ? null : Math.round(r.duration_ms),
    ended,
    checks,
    used,
    returned: text || null,
  };
}
