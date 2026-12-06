import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "@forerunner/platform/paths";
import { isSkillName } from "./name.ts";
import { holdsCredentialShape } from "./secret-shapes.ts";

/**
 * skills-run (SK-4, SK-11; ADR 0124): the one reader of the Agent Skills folder format, a folder
 * holding SKILL.md (frontmatter `name` and `description` required) and any files beside it. Used
 * for a project's repository skills here and for fetched skills by skills-find. Nothing in a
 * skill grants anything: `allowed-tools`, `model` and every other key are kept as text and never
 * acted on.
 */

/** SKILL.md at most 200 KB, the folder at most 10 MB and 300 files, at most 6 folders deep. */
export const SKILL_CAPS = {
  skillMdBytes: 200 * 1024,
  folderBytes: 10 * 1024 * 1024,
  files: 300,
  depth: 6,
} as const;

/**
 * skills-find (SK-14): the longest path inside a skill kept, in characters. The store
 * (`<data>/skills/<name>/<commit>/`) and a run's `.forerunner-skills/<name>/` add their own part,
 * and the whole stays under Windows' 260 characters.
 */
export const SKILL_PATH_CHARS = 150;

/** "windows": a name Windows cannot hold, one differing from another only in case, or too long. */
export type LeftOutWhy = "link" | "secret" | "deep" | "other" | "windows";

export interface SkillRead {
  name: string;
  description: string;
  license: string | null;
  version: string | null;
  /** Every other frontmatter key, as its text: kept, never acted on. */
  other: Record<string, string>;
  /** SKILL.md with LF line ends. */
  text: string;
  /** Every file the skill holds and use_skill may read (posix paths, SKILL.md first). */
  files: string[];
  /** Files the reader left out, and why (a link, a credential shape, too deep, not a file). */
  leftOut: { path: string; why: LeftOutWhy }[];
}

export type SkillReadResult =
  | { ok: true; skill: SkillRead }
  | { ok: false; problem: string; leftOut: { path: string; why: LeftOutWhy }[] };

export const SKILL_FILE = "SKILL.md";

/**
 * Read the skill in `folder`. `expectedName` (the folder's own name) must match the name its
 * SKILL.md gives. A link is left out (never followed), so nothing outside the folder is read; a
 * file with a credential shape is left out with its path; any cap over refuses the whole skill.
 * `absent` (W8j-win-skfindred): the files the folder's writer left out before they reached this
 * disk (a skill source's reader writes no name Windows cannot hold, on any computer), named in
 * the skill's left-out list as if the reader had found them; their paths are inside `folder`.
 */
export function readSkill(
  folder: string,
  expectedName?: string,
  opts: { absent?: readonly { path: string; why: LeftOutWhy }[] } = {},
): SkillReadResult {
  const leftOut: { path: string; why: LeftOutWhy }[] = [];
  const files: string[] = [];
  let total = 0;
  let tooMany = false;
  const walk = (dir: string, rel: string, depth: number): void => {
    let names: string[];
    try {
      names = readdirSync(dir).sort();
    } catch {
      return;
    }
    for (const n of names) {
      const path = rel ? `${rel}/${n}` : n;
      const abs = join(dir, n);
      let st: ReturnType<typeof lstatSync>;
      try {
        st = lstatSync(abs);
      } catch {
        continue;
      }
      if (st.isSymbolicLink()) {
        leftOut.push({ path, why: "link" });
        continue;
      }
      if (st.isDirectory()) {
        if (depth + 1 > SKILL_CAPS.depth) {
          leftOut.push({ path, why: "deep" });
          continue;
        }
        walk(abs, path, depth + 1);
        continue;
      }
      if (!st.isFile()) {
        leftOut.push({ path, why: "other" });
        continue;
      }
      if (files.length >= SKILL_CAPS.files) {
        tooMany = true;
        continue;
      }
      total += st.size;
      files.push(path);
    }
  };
  walk(folder, "", 0);
  const absent = opts.absent ?? [];
  for (const a of absent) if (a.why !== "windows") leftOut.push({ path: a.path, why: a.why });
  // skills-find (SK-14): a file Windows could not hold is left out on every computer, so a skill
  // reads the same everywhere; spaces and letters beyond ASCII are kept as they are. One its
  // writer already left out (`absent`) is named with them, in the order a walk would find it.
  const unsafe = windowsUnsafePaths(files);
  const windows = [...unsafe, ...absent.filter((a) => a.why === "windows").map((a) => a.path)];
  if (windows.length) {
    for (const f of windows.sort(walkOrder)) leftOut.push({ path: f, why: "windows" });
    files.splice(0, files.length, ...files.filter((f) => !unsafe.has(f)));
  }
  if (!files.includes(SKILL_FILE)) {
    return { ok: false, problem: "It has no SKILL.md, so it is not a skill.", leftOut };
  }
  if (tooMany) {
    return {
      ok: false,
      problem: `It holds more than ${SKILL_CAPS.files} files, so it cannot be used.`,
      leftOut,
    };
  }
  if (total > SKILL_CAPS.folderBytes) {
    return { ok: false, problem: "It is larger than 10 MB, so it cannot be used.", leftOut };
  }
  const mdSize = lstatSync(join(folder, SKILL_FILE)).size;
  if (mdSize > SKILL_CAPS.skillMdBytes) {
    return {
      ok: false,
      problem: "Its SKILL.md is larger than 200 KB, so it cannot be used.",
      leftOut,
    };
  }
  // SK-11: every file is read once and checked for a credential shape; a hit leaves it out.
  const kept: string[] = [];
  for (const f of files) {
    let text: string;
    try {
      text = readFileSync(join(folder, ...f.split("/")), "utf8");
    } catch {
      leftOut.push({ path: f, why: "other" });
      continue;
    }
    if (holdsCredentialShape(text)) {
      leftOut.push({ path: f, why: "secret" });
      continue;
    }
    kept.push(f);
  }
  if (!kept.includes(SKILL_FILE)) {
    return {
      ok: false,
      problem: "Its SKILL.md looks like it holds a key, so it cannot be used.",
      leftOut,
    };
  }
  const text = readFileSync(join(folder, SKILL_FILE), "utf8").replace(/\r\n?/g, "\n");
  const fm = parseSkillFrontmatter(text);
  const name = fm.name?.trim() ?? "";
  const description = fm.description?.trim() ?? "";
  if (!name || !description) {
    return {
      ok: false,
      problem: "Its SKILL.md does not start with a name and a description, so it cannot be used.",
      leftOut,
    };
  }
  if (!isSkillName(name)) {
    return {
      ok: false,
      problem:
        "The name in its SKILL.md is not a skill name (lowercase letters, digits and hyphens).",
      leftOut,
    };
  }
  if (expectedName !== undefined && name !== expectedName) {
    return {
      ok: false,
      problem: `Its SKILL.md names it ${name}, which is not its folder's name.`,
      leftOut,
    };
  }
  const other: Record<string, string> = {};
  for (const [k, v] of Object.entries(fm)) {
    if (k === "name" || k === "description" || k === "license" || k === "version") continue;
    other[k] = v;
  }
  return {
    ok: true,
    skill: {
      name,
      description,
      license: fm.license?.trim() || null,
      version: fm.version?.trim() || null,
      other,
      text,
      files: [SKILL_FILE, ...kept.filter((f) => f !== SKILL_FILE)],
      leftOut,
    },
  };
}

/**
 * The sentence a skill's row shows for the files left out because they look like they hold a
 * key (SK-11), or null when none was. skills-find (SK-14): the files Windows could not hold get
 * one sentence of their own after it.
 */
export function secretLeftOutLine(
  leftOut: readonly { path: string; why: LeftOutWhy }[],
): string | null {
  const lines = [keyLeftOutLine(leftOut), windowsLeftOutLine(leftOut)].filter(
    (l): l is string => l !== null,
  );
  return lines.length ? lines.join(" ") : null;
}

function namedPaths(paths: readonly string[]): string {
  return paths.length === 1
    ? (paths[0] ?? "")
    : `${paths.slice(0, -1).join(", ")} and ${paths[paths.length - 1]}`;
}

function keyLeftOutLine(leftOut: readonly { path: string; why: LeftOutWhy }[]): string | null {
  const paths = leftOut.filter((l) => l.why === "secret").map((l) => l.path);
  if (paths.length === 0) return null;
  const named = namedPaths(paths);
  return `${named} ${paths.length === 1 ? "is" : "are"} left out because ${paths.length === 1 ? "it looks" : "they look"} like ${paths.length === 1 ? "it holds" : "they hold"} a key.`;
}

/** skills-find (SK-14): one sentence for the files Windows could not hold, or null. */
export function windowsLeftOutLine(
  leftOut: readonly { path: string; why: LeftOutWhy }[],
): string | null {
  const paths = leftOut.filter((l) => l.why === "windows").map((l) => l.path);
  if (paths.length === 0) return null;
  const one = paths.length === 1;
  return `${namedPaths(paths)} ${one ? "is" : "are"} left out because Windows cannot hold ${one ? "it" : "them"} (a name with : ? * < > | or a quote, the same name in other capitals, or a path too long).`;
}

/** Names Windows keeps for devices, with or without an extension. */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
const WINDOWS_BAD_CHARS = new Set(["<", ">", ":", '"', "|", "?", "*", "\\"]);

/** skills-find (SK-14): true when Windows cannot hold a file or folder with this one name. */
export function windowsCannotName(segment: string): boolean {
  if (WINDOWS_RESERVED.test(segment) || /[. ]$/.test(segment)) return true;
  for (const ch of segment) if (WINDOWS_BAD_CHARS.has(ch) || ch.charCodeAt(0) < 32) return true;
  return false;
}

/**
 * The order a walk of sorted folders finds two posix paths in (readSkill's order): folder by
 * folder, each name in JavaScript's sort order.
 */
export function walkOrder(a: string, b: string): number {
  const x = a.split("/");
  const y = b.split("/");
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const p = x[i] as string;
    const q = y[i] as string;
    if (p !== q) return p < q ? -1 : 1;
  }
  return x.length - y.length;
}

/**
 * skills-find (SK-14): the paths (posix, in walk order) a Windows folder could not hold: a name
 * with a character Windows refuses, a device name, a name ending in a dot or a space, a path
 * longer than `maxChars` (SKILL_PATH_CHARS inside a skill), or a path that differs from an
 * earlier one only in capitals, as a file or as a folder of one (the first in order is kept, the
 * same on every computer).
 */
export function windowsUnsafePaths(
  paths: readonly string[],
  opts: { maxChars?: number } = {},
): Set<string> {
  const max = opts.maxChars ?? SKILL_PATH_CHARS;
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

/**
 * The frontmatter's top-level keys as text, read leniently (the registry's strict subset would
 * refuse common third-party files): `key: value` lines, quoted values unquoted, `>` and `|` block
 * values joined, and any nested map or list kept as its raw text. Nothing here is executed.
 */
export function parseSkillFrontmatter(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const src = text.replace(/\r\n?/g, "\n");
  if (!src.startsWith("---\n")) return out;
  const end = src.indexOf("\n---", 4);
  if (end < 0) return out;
  const lines = src.slice(4, end).split("\n");
  let key: string | null = null;
  let first = "";
  let more: string[] = [];
  const flush = (): void => {
    if (key === null) return;
    out[key] = frontmatterValue(first, more);
    key = null;
    more = [];
  };
  for (const line of lines) {
    const m = /^([A-Za-z0-9_-]+):(?:\s+(.*)|\s*)$/.exec(line);
    if (m && !/^\s/.test(line)) {
      flush();
      key = m[1] ?? "";
      first = (m[2] ?? "").trim();
      continue;
    }
    if (key !== null) more.push(line);
  }
  flush();
  return out;
}

function frontmatterValue(first: string, more: string[]): string {
  const block = /^([>|])[-+]?$/.exec(first);
  const indented = more.map((l) => l.replace(/^\s+/, ""));
  while (indented.length && indented[indented.length - 1] === "") indented.pop();
  if (block) return block[1] === ">" ? indented.join(" ").trim() : indented.join("\n");
  if (first === "") return more.join("\n").trim();
  const joined = [first, ...indented].join(" ").trim();
  if (joined.length >= 2 && joined.startsWith('"') && joined.endsWith('"')) {
    return joined
      .slice(1, -1)
      .replace(/\\(["\\])/g, "$1")
      .replace(/\\n/g, "\n");
  }
  if (joined.length >= 2 && joined.startsWith("'") && joined.endsWith("'")) {
    return joined.slice(1, -1).replace(/''/g, "'");
  }
  return joined;
}
