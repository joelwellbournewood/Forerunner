import { codeFence } from "@forerunner/critic";
import { type HelperRow, helperEntry } from "./entry.ts";
import { HELPER_PATCH_MARK } from "./run.ts";
import { addedLinesOf, normalizeLine } from "./used.ts";

/**
 * helpers-visible (HL-16, ADR 0125): what a task's review is told of the helpers its specialist
 * asked. Per helper: what it was asked, what it cost, whether its draft was used (HL-12's
 * measure, in the task drawer's words), and the hunks of the specialist's own diff whose added
 * lines match the helper's draft, so the critic knows which parts of the work came from a helper.
 * Never the helper's draft or answer: the critic reviews the specialist's work, which is the
 * diff, and checks claims against the files and pages that were read (a page the helper read is
 * among them, marked as its helper's). The block follows the evidence in the review's request.
 */

export const HELPERS_REVIEW_HEADING = "Helpers on this task";

/** The copy rule, as the review reads it. */
export const HELPERS_REVIEW_COPY_RULE =
  "Each helper worked in its own copy of the project and changed nothing in the project: its result was a draft the specialist could use or not, and anything kept is in the specialist's own diff. The hunks listed under a helper are those of the specialist's diff whose added lines match that helper's draft; review them as the specialist's work. The helper's draft itself is not shown.";

/** At most this many characters of matching hunks per helper; the rest are counted. */
export const HELPERS_REVIEW_HUNK_CHARS = 4_000;

/** At most this many helpers are listed (a run asks at most 4; a task may have several runs). */
export const HELPERS_REVIEW_MAX = 8;

/** A line of a draft that says too little to tell where a hunk came from ("}", "end"). */
const SAYS_SOMETHING = /[A-Za-z0-9].{3,}/;

/** The hunks of a unified diff, each with its file and its added lines (normalised). */
function hunksOf(diff: string): { file: string; text: string; added: string[] }[] {
  const out: { file: string; text: string; added: string[] }[] = [];
  let file: string | null = null;
  let cur: { file: string; lines: string[]; added: string[] } | null = null;
  const close = () => {
    if (cur) out.push({ file: cur.file, text: cur.lines.join("\n"), added: cur.added });
    cur = null;
  };
  for (const raw of diff.split(/\r?\n/)) {
    if (raw.startsWith("diff --git ")) {
      close();
      file = null;
      continue;
    }
    if (raw.startsWith("+++ ")) {
      close();
      const name = raw.slice(4).trim();
      file = name === "/dev/null" ? null : name.startsWith("b/") ? name.slice(2) : name;
      continue;
    }
    if (raw.startsWith("--- ")) continue;
    if (raw.startsWith("@@")) {
      close();
      if (file) cur = { file, lines: [raw], added: [] };
      continue;
    }
    if (!cur) continue;
    (cur as { lines: string[] }).lines.push(raw);
    if (raw.startsWith("+")) {
      const l = normalizeLine(raw.slice(1));
      if (l) (cur as { added: string[] }).added.push(l);
    }
  }
  close();
  return out;
}

/** The helper's drafted lines per file, from its result's patch part. */
function draftOf(row: HelperRow): Map<string, Set<string>> {
  for (const a of Array.isArray(row.artifacts) ? row.artifacts : []) {
    const r = a && typeof a === "object" ? (a as Record<string, unknown>).helper_result : null;
    if (!r || typeof r !== "object") continue;
    const text = (r as Record<string, unknown>).text;
    if (typeof text !== "string") continue;
    const at = text.indexOf(HELPER_PATCH_MARK);
    if (at < 0) return new Map();
    const out = new Map<string, Set<string>>();
    for (const [f, lines] of addedLinesOf(text.slice(at + HELPER_PATCH_MARK.length)))
      out.set(f, new Set(lines.filter((l) => SAYS_SOMETHING.test(l))));
    return out;
  }
  return new Map();
}

const usd = (micro: number) => `USD ${(Math.max(0, micro) / 1_000_000).toFixed(4)}`;

/**
 * The block, or null when the task's runs asked no helper. `helpers`: the task's helper Run rows
 * (oldest first); `parentOutcome`: each helper's parent run's outcome, for the used words;
 * `diff`: the specialist's diff the review reads.
 */
export function helpersReviewSection(
  helpers: readonly HelperRow[],
  parentOutcome: (helper: HelperRow) => string | null,
  diff: string,
): string | null {
  if (helpers.length === 0) return null;
  const hunks = hunksOf(diff);
  const lines: string[] = [`## ${HELPERS_REVIEW_HEADING}`, "", HELPERS_REVIEW_COPY_RULE];
  const listed = helpers.slice(0, HELPERS_REVIEW_MAX);
  listed.forEach((h, i) => {
    const entry = helperEntry(
      h,
      parentOutcome(h),
      { usdMicro: h.cost_usd_micro, chfMicro: 0 },
      // The review's money is in USD, as its own cost line: "Stopped at its cap of USD 0.3000"
      // (before, "its cap of " with no figure).
      usd,
    );
    const draft = draftOf(h);
    const matching = hunks.filter((k) => {
      const mine = draft.get(k.file);
      return !!mine && k.added.some((l) => mine.has(l));
    });
    lines.push(
      "",
      `### Helper ${i + 1} (${entry.asker}'s helper)`,
      `- Asked: ${entry.ask}`,
      `- Cost: ${usd(h.cost_usd_micro)}`,
      `- Ended: ${entry.ended}`,
      `- ${entry.used}`,
    );
    if (!matching.length) {
      lines.push("- Matching hunks: none in the specialist's diff");
      return;
    }
    let text = "";
    let left = 0;
    for (const k of matching) {
      const block = `${k.file}\n${k.text}\n`;
      if (text.length + block.length > HELPERS_REVIEW_HUNK_CHARS) left++;
      else text += block;
    }
    lines.push(
      `- Matching hunks (${matching.length}):`,
      // fixup2 of helpers-visible (item B): a fence no hunk line can close (a context line of
      // " ```" from a markdown file ended the old one, and the lines after it read as the
      // request's own text).
      codeFence("diff", text.trimEnd()),
      ...(left
        ? [
            `- ${left} more matching hunk(s) not shown (over ${HELPERS_REVIEW_HUNK_CHARS} characters)`,
          ]
        : []),
    );
  });
  if (helpers.length > listed.length)
    lines.push("", `${helpers.length - listed.length} more helper(s) not listed`);
  return lines.join("\n");
}
