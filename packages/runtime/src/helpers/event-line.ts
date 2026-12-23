import { usdWords } from "@forerunner/billing";
import {
  askerWords,
  helperFinishedLine,
  helperRefusedLine,
  helperStartedLine,
  helperUsedLine,
} from "./lines.ts";
import type { HelperEnded, HelperRefusalCode, HelperStop } from "./run.ts";
import {
  HELPER_FINISHED_EVENT,
  HELPER_REFUSED_EVENT,
  HELPER_STARTED_EVENT,
  HELPER_USED_EVENT,
} from "./tools.ts";
import type { HelperSaid } from "./used.ts";

/**
 * helpers-visible (HL-11, ADR 0125): the line of a helper's event, one sentence (`lines.ts`).
 * Every reader of the log (the desktop's session page and Details, the phone, approvals-web
 * through `describeEvent`, and the UI's stand-in daemon) says how a helper ended and what it
 * cost; before, Details said "Helper finished." for each ending, and a refused ask read "used
 * ask helper (failed)". A leaf (no package that reaches the store): the caller says a figure
 * in its own words, so the stand-in daemon words its lines with it too.
 */

type Payload = Record<string, unknown>;

const str = (p: Payload, k: string): string => (typeof p[k] === "string" ? (p[k] as string) : "");
const num = (p: Payload, k: string): number =>
  typeof p[k] === "number" && Number.isFinite(p[k]) ? (p[k] as number) : 0;

const HELPER_ENDINGS: ReadonlySet<string> = new Set([
  "finished",
  "stopped_at_cap",
  "stopped",
  "timed_out",
  "failed",
]);
const HELPER_SAID: ReadonlySet<string> = new Set(["used", "partly used", "not used", "not said"]);
const HELPER_REFUSALS: ReadonlySet<string> = new Set([
  "brief_incomplete",
  "depth_exceeded",
  "helpers_off",
  "helper_busy",
  "helper_limit",
  "helper_no_room",
]);

/**
 * A01 (helper cap figure): a helper's cap in dollars words, as its spend and limit are said
 * (`moneyWords`): $0.296 reads $0.29 (`formatUsd` cuts to whole cents), and a cap
 * under a cent reads "less than $0.01". Before, the cap went through `formatUsd` alone
 * (half-up): a cap of $0.296 read $0.30, above the cap.
 */
export function capWords(capUsdMicro: number): string {
  return usdWords(Math.max(0, capUsdMicro));
}

/** The cap of the limit that stopped a helper, in words; null without a figure. */
export function limitWordsOf(usdMicro: number): string | null {
  return usdMicro > 0 ? usdWords(usdMicro) : null;
}

/** The line of a helper event (`helper.started`, `.finished`, `.used`, `.refused`); else null. */
export function helperEventLine(type: string, p: Payload): string | null {
  const n = (k: string) => num(p, k);
  const asker = askerWords(str(p, "specialist"));
  switch (type) {
    case HELPER_STARTED_EVENT:
      return helperStartedLine({
        asker,
        model: str(p, "model"),
        goal: str(p, "goal"),
        // A01 (helper cap figure, SK-hv-16's money half): cut to whole cents, and under a
        // cent "less than $0.01", never a figure above the cap.
        cap: capWords(n("capUsdMicro")),
      });
    case HELPER_FINISHED_EVENT: {
      const ended = str(p, "ended");
      const cost = n("costUsdMicro");
      // fixup2 of helpers-visible (item C): the stopping limit's cap, said as its dollar figure.
      const limit = n("stoppedByCapUsdMicro");
      const commands =
        p.commands && typeof p.commands === "object" ? (p.commands as Payload) : null;
      return helperFinishedLine({
        asker,
        ended: (HELPER_ENDINGS.has(ended) ? ended : "failed") as HelperEnded,
        stoppedBy: (str(p, "stoppedBy") || null) as HelperStop | null,
        // A01 (helper cap figure, SK-hv-16's money half): cut to whole cents, and under a
        // cent "less than $0.01", never a figure above the cap.
        cap: capWords(n("capUsdMicro")),
        limit: limitWordsOf(limit),
        durationMs: typeof p.durationMs === "number" ? p.durationMs : null,
        spent: cost > 0 ? usdWords(cost) : null,
        addedLines: n("addedLines"),
        answerLines: n("answerLines"),
        noChecks: str(p, "noChecks") || null,
        commands: commands ? { ran: num(commands, "ran"), failed: num(commands, "failed") } : null,
      });
    }
    case HELPER_USED_EVENT: {
      const said = str(p, "said");
      return helperUsedLine({
        asker,
        ordinal: Math.max(1, n("ordinal")),
        of: Math.max(1, n("of")),
        addedLines: n("addedLines"),
        keptLines: n("keptLines"),
        said: (HELPER_SAID.has(said) ? said : "not said") as HelperSaid,
        reason: str(p, "reason") || null,
      });
    }
    case HELPER_REFUSED_EVENT: {
      const code = str(p, "code");
      return HELPER_REFUSALS.has(code)
        ? helperRefusedLine(code as HelperRefusalCode, asker)
        : `The ${asker} asked for a helper, but none started.`;
    }
    default:
      return null;
  }
}
