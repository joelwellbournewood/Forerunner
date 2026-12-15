import { currentPlatform, type Platform } from "./os.ts";

/**
 * The names Windows cannot hold as files (skills-find SK-14, moved here for U-110 so the git
 * copies use the same rules). No file, network or process here.
 */

/** Names Windows keeps for devices, with or without an extension. */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
const WINDOWS_BAD_CHARS = new Set(["<", ">", ":", '"', "|", "?", "*", "\\"]);

/** True when Windows cannot hold a file or folder with this one name. */
export function windowsCannotName(segment: string): boolean {
  if (WINDOWS_RESERVED.test(segment) || /[. ]$/.test(segment)) return true;
  for (const ch of segment) if (WINDOWS_BAD_CHARS.has(ch) || ch.charCodeAt(0) < 32) return true;
  return false;
}

/**
 * The paths (posix) a Windows folder could not hold: a name with a character Windows refuses, a
 * device name, a name ending in a dot or a space, a path longer than `maxChars` (none by
 * default), or a path that differs from an earlier one only in capitals, as a file or as a folder
 * of one (the first in order is kept, the same on every computer).
 */
export function windowsUnsafePaths(
  paths: readonly string[],
  opts: { maxChars?: number } = {},
): Set<string> {
  const max = opts.maxChars ?? Number.POSITIVE_INFINITY;
  const out = new Set<string>();
  const files = new Set<string>();
  const folders = new Set<string>();
  for (const p of paths) {
    if (p.length > max || p.split("/").some(windowsCannotName)) {
      out.add(p);
      continue;
    }
    const parts = p.toLowerCase().split("/");
    const above = parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
    const folded = parts.join("/");
    if (files.has(folded) || folders.has(folded) || above.some((f) => files.has(f))) {
      out.add(p);
      continue;
    }
    files.add(folded);
    for (const f of above) folders.add(f);
  }
  return out;
}

/** The platform whose rules `pathsThisComputerCannotHold` applies; null: this computer's. */
let rulesOf: Platform | null = null;

/**
 * For tests: apply `platform`'s rules on any computer (Windows' on Linux, so a case walks the
 * refusal Windows meets there), null for this computer's again. Windows always has its own.
 */
export function useNameRulesOf(platform: Platform | null): void {
  rulesOf = platform;
}

/** A path with a "." or ".." name: git refuses it in any checkout, on every computer. */
function gitRefusesEverywhere(path: string): boolean {
  return path.split("/").some((p) => p === "." || p === "..");
}

/**
 * U-110 (W8j-wf-wincopy): the paths of a repository's tree this computer cannot hold as files,
 * in the order given: Windows' rules on Windows (Git for Windows refuses such a checkout with
 * "invalid path", and two names in other capitals overwrite each other), none elsewhere. A path
 * with a "." or ".." name is left out: git refuses it on every computer, so its own refusal is
 * the one a copy ends with everywhere ("..", a name ending in a dot, read "Windows cannot hold"
 * on Windows only, CI on 4775831f). `windowsUnsafePaths` still flags it, for the writers that
 * join a tree's path onto a folder.
 */
export function pathsThisComputerCannotHold(
  paths: readonly string[],
  platform: Platform = rulesOf ?? currentPlatform(),
): string[] {
  if (platform !== "windows") return [];
  const checked = paths.filter((p) => !gitRefusesEverywhere(p));
  const unsafe = windowsUnsafePaths(checked);
  return checked.filter((p) => unsafe.has(p));
}

/** The `details.reason` of the refusal a copy of such a repository ends with. */
export const CANNOT_HOLD_REASON = "names_this_computer_cannot_hold";

/** "a.md, b.md and 2 more" for the names of a sentence. */
function namesList(paths: readonly string[]): string {
  const shown = paths.slice(0, 3);
  const more = paths.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  return shown.length <= 1
    ? (shown[0] ?? "")
    : `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}

/**
 * U-110: why Windows refuses such names, in one sentence that holds no "? " (a card and the
 * session log cut a reason into sentences at ". ", "! " and "? ").
 */
export const WINDOWS_REFUSES_SENTENCE =
  "Windows refuses a name it keeps, such as CON, a name with a character such as : or ?, and two names that differ only in capitals.";

/**
 * U-110: the words that refuse a copy: the files and what to do in the first sentence (the one
 * the session log says), then why. "Windows cannot hold a:b.txt and what?.md from alice/site, so
 * this computer makes no copy of it: rename them in the repository, then try again. Windows
 * refuses ..."
 */
export function cannotHoldSentence(paths: readonly string[], repo?: string): string {
  const one = paths.length === 1;
  return `Windows cannot hold ${namesList(paths)} from ${repo ?? "the repository"}, so this computer makes no copy of it: rename ${one ? "it" : "them"} in the repository, then try again. ${WINDOWS_REFUSES_SENTENCE}`;
}

/** The names a thrown copy refusal carries (`CANNOT_HOLD_REASON`), or null for any other error. */
export function cannotHoldOf(e: unknown): string[] | null {
  if (!e || typeof e !== "object") return null;
  const details = ((e as { details?: unknown }).details ?? {}) as Record<string, unknown>;
  if (details.reason !== CANNOT_HOLD_REASON || !Array.isArray(details.paths)) return null;
  return details.paths.filter((p): p is string => typeof p === "string");
}
