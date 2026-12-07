import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, normalize, sep } from "@forerunner/platform";

/**
 * helpers-visible (HL-12, ADR 0125): how much of a helper's draft its parent kept, measured from
 * files, never from what a model says. A helper's draft is a patch against its copy, taken from
 * the parent's folder; its added lines, whitespace-normalised, are matched against the lines the
 * parent's own work added to the same files (its final file less the file as it was when the
 * helper ended, as multisets). Its share is kept lines over added lines. The parent's own word on
 * it ("Helper result: used | partly used | not used: <reason>" in its report) is kept beside it,
 * and is "not said" when its report has none.
 */

/** A line as the measure compares it: its whitespace collapsed and trimmed; blank lines drop. */
export function normalizeLine(line: string): string {
  return line.replace(/\s+/g, " ").trim();
}

/** The most of a file the measure reads (a larger file counts as empty). */
export const USED_FILE_MAX_BYTES = 2 * 1024 * 1024;

/**
 * Each file's added lines in a unified diff (git's `diff` output), normalised, blank ones left
 * out. A deleted file adds nothing; a path git quotes (an unusual name) is passed over.
 */
export function addedLinesOf(patch: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let file: string | null = null;
  for (const raw of patch.split(/\r?\n/)) {
    if (raw.startsWith("diff --git ")) {
      file = null;
      continue;
    }
    if (raw.startsWith("+++ ")) {
      const name = raw.slice(4).trim();
      file =
        name === "/dev/null" || name.startsWith('"')
          ? null
          : name.startsWith("b/")
            ? name.slice(2)
            : name;
      if (file && !out.has(file)) out.set(file, []);
      continue;
    }
    if (raw.startsWith("--- ")) continue;
    if (!file || !raw.startsWith("+")) continue;
    const line = normalizeLine(raw.slice(1));
    if (line) out.get(file)?.push(line);
  }
  for (const [f, lines] of out) if (lines.length === 0) out.delete(f);
  return out;
}

/**
 * A file of `root` by its path in a patch, as normalised lines; null when the path leaves the
 * folder (`..`, an absolute path, a link that points out), is no plain file, or is larger than
 * `USED_FILE_MAX_BYTES`. A file that does not exist reads as no lines.
 */
export function linesInside(root: string, rel: string): string[] | null {
  if (!rel || isAbsolute(rel) || normalize(rel).split(/[\\/]/).includes("..")) return null;
  const path = join(root, rel);
  let real: string;
  let top: string;
  try {
    top = realpathSync(root);
  } catch {
    return null;
  }
  try {
    real = realpathSync(path);
  } catch {
    return [];
  }
  if (real !== top && !real.startsWith(top + sep)) return null;
  try {
    const st = lstatSync(real);
    if (!st.isFile() || st.size > USED_FILE_MAX_BYTES) return null;
    return readFileSync(real, "utf8")
      .split(/\r?\n/)
      .map(normalizeLine)
      .filter((l) => l);
  } catch {
    return null;
  }
}

function counts(lines: readonly string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of lines) m.set(l, (m.get(l) ?? 0) + 1);
  return m;
}

/**
 * How many of a draft's added lines the parent's work added too: per file, the lines of its
 * final file less those of the file when the helper ended (`base`), matched as multisets against
 * the draft's. A file the measure cannot read keeps none of its lines.
 */
export function keptLinesOf(
  added: ReadonlyMap<string, readonly string[]>,
  base: ReadonlyMap<string, readonly string[] | null>,
  finalOf: (file: string) => string[] | null,
): { addedLines: number; keptLines: number } {
  let addedLines = 0;
  let keptLines = 0;
  for (const [file, lines] of added) {
    addedLines += lines.length;
    const before = base.get(file);
    const after = finalOf(file);
    if (before === null || before === undefined || after === null) continue;
    const parentAdded = counts(after);
    for (const [l, c] of counts(before)) parentAdded.set(l, (parentAdded.get(l) ?? 0) - c);
    for (const [l, c] of counts(lines))
      keptLines += Math.max(0, Math.min(c, parentAdded.get(l) ?? 0));
  }
  return { addedLines, keptLines };
}

/** What a parent said of its helper's result. */
export type HelperSaid = "used" | "partly used" | "not used" | "not said";

/**
 * The parent's "Helper result:" lines, in order (one per helper it asked), each its word and its
 * reason, read strictly: anything else on such a line reads as "not said".
 */
export function helperResultsOf(report: string): { said: HelperSaid; reason: string | null }[] {
  const out: { said: HelperSaid; reason: string | null }[] = [];
  for (const raw of report.split(/\r?\n/)) {
    const m =
      /^[\s*_>-]*helper result\s*[*_]*\s*:\s*[*_]*\s*(partly used|not used|used)\b[*_]*\s*(?::\s*(.*))?$/i.exec(
        raw,
      );
    if (!/^[\s*_>-]*helper result\b/i.test(raw)) continue;
    if (!m) {
      out.push({ said: "not said", reason: null });
      continue;
    }
    const said = (m[1] ?? "").toLowerCase() as HelperSaid;
    const reason = (m[2] ?? "").replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();
    out.push({ said, reason: reason || null });
  }
  return out;
}

/** Kept over added, two decimals; null when the draft added nothing (an answer). */
export function shareOf(addedLines: number, keptLines: number): number | null {
  if (addedLines <= 0) return null;
  return Math.round((keptLines / addedLines) * 100) / 100;
}
