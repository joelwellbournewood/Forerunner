import { formatChf } from "@forerunner/billing";
import { moneyWords } from "../session/money-words.ts";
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
 * ask helper (failed)". A leaf (no package that reaches the store): the caller says a USD figure
 * in CHF at its session's rate, so the stand-in daemon words its lines with it too.
 */

type Payload = Record<string, unknown>;

const str = (p: Payload, k: string): string => (typeof p[k] === "string" ? (p[k] as string) : "");
const num = (p: Payload, k: string): number =>
  typeof p[k] === "number" && Number.isFinite(p[k]) ? (p[k] as number) : 0;

/** A USD figure (micro) in CHF words at the session's rate ("CHF 0.07"). */
export type ChfOf = (usdMicro: number) => string;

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
 * A01 (helper cap figure): a helper's cap in CHF words, as its spend and limit are said
 * (`moneyWords`): CHF 0.296 reads CHF 0.29 (`formatChf` cuts to whole centimes), and a cap
 * under a centime reads "less than CHF 0.01". Before, the cap went through `formatChf` alone
 * (half-up): a cap of CHF 0.296 read CHF 0.30, above the cap.
 */
export function capWords(capUsdMicro: number, chfOf: ChfOf): string {
  const cap = Math.max(0, capUsdMicro);
  return moneyWords(chfOf(cap), cap);
}

/**
 * The cap of the limit that stopped a helper, in CHF words: the CHF it kept at the day's rate
 * when it stopped (U-104's suite run: the USD read back at the session's booked rate, a hair
 * under the day's, cut the person's CHF 0.01 to "less than CHF 0.01"); an event or row written
 * before it kept one reads its USD as before; null without a figure.
 */
export function limitWordsOf(usdMicro: number, chfMicro: number, chfOf: ChfOf): string | null {
  if (chfMicro > 0) return moneyWords(formatChf(chfMicro), chfMicro);
  return usdMicro > 0 ? moneyWords(chfOf(usdMicro), usdMicro) : null;
}

/** The line of a helper event (`helper.started`, `.finished`, `.used`, `.refused`); else null. */
export function helperEventLine(type: string, p: Payload, chfOf: ChfOf): string | null {
  const n = (k: string) => num(p, k);
  const asker = askerWords(str(p, "specialist"));
  switch (type) {
    case HELPER_STARTED_EVENT:
      return helperStartedLine({
        asker,
        model: str(p, "model"),
        goal: str(p, "goal"),
        // A01 (helper cap figure, SK-hv-16's money half): cut to whole centimes, and under a
        // centime "less than CHF 0.01", never a figure above the cap.
        cap: capWords(n("capUsdMicro"), chfOf),
      });
    case HELPER_FINISHED_EVENT: {
      const ended = str(p, "ended");
      const cost = n("costUsdMicro");
      // fixup2 of helpers-visible (item C): the stopping limit's cap, said as its CHF figure.
      const limit = n("stoppedByCapUsdMicro");
      const limitChf = n("stoppedByCapChfMicro");
      const commands =
        p.commands && typeof p.commands === "object" ? (p.commands as Payload) : null;
      return helperFinishedLine({
        asker,
        ended: (HELPER_ENDINGS.has(ended) ? ended : "failed") as HelperEnded,
        stoppedBy: (str(p, "stoppedBy") || null) as HelperStop | null,
        // A01 (helper cap figure, SK-hv-16's money half): cut to whole centimes, and under a
        // centime "less than CHF 0.01", never a figure above the cap.
        cap: capWords(n("capUsdMicro"), chfOf),
        limit: limitWordsOf(limit, limitChf, chfOf),
        durationMs: typeof p.durationMs === "number" ? p.durationMs : null,
        spent: cost > 0 ? moneyWords(chfOf(cost), cost) : null,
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
