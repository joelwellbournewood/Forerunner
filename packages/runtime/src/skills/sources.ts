import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { ForerunnerError } from "@forerunner/platform";
import { dirname } from "@forerunner/platform/paths";
import { z } from "zod";
import { OWNER_NAME } from "./find-words.ts";

/**
 * skills-find (SK-16; ADR 0124 amendment 2026-12-05): the person's list of trusted skill
 * sources. A source is a git repository (an https address, `owner/name` on GitHub, or a
 * repository on this computer) or a folder on this computer, each with an optional folder
 * inside. The list is kept in the data folder (`skill-sources.json`, written whole and replaced
 * at once) and starts with Anthropic's public skills (`anthropics/skills`), which the person can
 * remove with one press. Nothing here reads a source: `source-git.ts` does.
 */

export const SourceLocator = z.discriminatedUnion("kind", [
  /** An https address or `owner/name` on GitHub. */
  z.object({ kind: z.literal("git"), url: z.string().min(1).max(500) }),
  /** A repository or a plain folder on this computer. */
  z.object({ kind: z.literal("local"), path: z.string().min(1).max(1000) }),
]);
export type SourceLocator = z.infer<typeof SourceLocator>;

export const SkillSourceRecord = z.object({
  id: z.string(),
  locator: SourceLocator,
  /** A folder inside the source the skills are read under (posix), or null for all of it. */
  folder: z.string().nullable(),
  addedAt: z.string().nullable(),
});
export type SkillSourceRecord = z.infer<typeof SkillSourceRecord>;

const SourcesFile = z.object({ version: z.literal(1), sources: z.array(SkillSourceRecord) });

/** The list a new install starts with (ADR 0124's decision: listed, removable, licenses shown). */
export const DEFAULT_SOURCE_LOCATORS: readonly { locator: SourceLocator; folder: string | null }[] =
  [{ locator: { kind: "git", url: "anthropics/skills" }, folder: null }];

export function sourceId(locator: SourceLocator, folder: string | null): string {
  const value = locator.kind === "git" ? locator.url : locator.path;
  const h = createHash("sha256")
    .update(`${locator.kind}:${value}#${folder ?? ""}`)
    .digest("hex");
  return `src_${h.slice(0, 12)}`;
}

/** A GitHub address of a folder in a repository (`…/tree/<branch>/<path>`), or null. */
export function githubFolderOf(
  address: string,
): { owner: string; name: string; path: string | null } | null {
  let u: URL;
  try {
    u = new URL(address.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.hostname.toLowerCase() !== "github.com") return null;
  const parts = u.pathname.split("/").filter(Boolean);
  const [owner, rawName] = parts;
  if (!owner || !rawName) return null;
  const name = rawName.replace(/\.git$/, "");
  if (!OWNER_NAME.test(`${owner}/${name}`)) return null;
  if (parts[2] === "tree" || parts[2] === "blob") {
    const path = parts.slice(4).join("/");
    return { owner, name, path: path || null };
  }
  return parts.length === 2 ? { owner, name, path: null } : null;
}

/** A folder inside a source: posix, no leading or trailing slash, never above the source. */
export function cleanFolder(folder: string | null | undefined): string | null {
  if (folder === null || folder === undefined) return null;
  const parts = folder
    .replace(/\\/g, "/")
    .split("/")
    .filter((p) => p && p !== ".");
  if (parts.some((p) => p === ".."))
    throw new ForerunnerError("validation", "A folder inside a source cannot go above it.");
  return parts.length ? parts.join("/") : null;
}

const isAbsolutePath = (p: string) =>
  p.startsWith("/") || /^[A-Za-z]:[\\/]/.test(p) || p.startsWith("\\\\");

/** What the person typed in Add, as a source, or why it is not one. */
export function parseSourceInput(
  text: string,
  folder?: string | null,
): { locator: SourceLocator; folder: string | null } {
  const t = text.trim();
  if (!t)
    throw new ForerunnerError(
      "validation",
      "Give a GitHub repository as owner/name, an https address or a folder on this computer.",
    );
  let inner = cleanFolder(folder);
  if (OWNER_NAME.test(t)) return { locator: { kind: "git", url: t }, folder: inner };
  if (/^https?:\/\//i.test(t)) {
    let u: URL;
    try {
      u = new URL(t);
    } catch {
      throw new ForerunnerError("validation", "That address cannot be read as an address.");
    }
    if (u.username || u.password)
      throw new ForerunnerError(
        "validation",
        "A source's address cannot hold a password or a token; Forerunner uses your GitHub token for GitHub.",
      );
    if (u.protocol !== "https:")
      throw new ForerunnerError("validation", "A source's address starts with https://.");
    const gh = githubFolderOf(t);
    if (gh) {
      inner = inner ?? cleanFolder(gh.path);
      return { locator: { kind: "git", url: `${gh.owner}/${gh.name}` }, folder: inner };
    }
    return { locator: { kind: "git", url: t.replace(/\/+$/, "") }, folder: inner };
  }
  if (isAbsolutePath(t)) return { locator: { kind: "local", path: t }, folder: inner };
  throw new ForerunnerError(
    "validation",
    "Give a GitHub repository as owner/name, an https address or a folder on this computer.",
  );
}

export interface SkillSourcesDeps {
  /** `<data>/skill-sources.json`. */
  file: string;
  now: () => string;
}

/** The person's list of trusted sources, kept in one file in the data folder. */
export class SkillSources {
  constructor(private readonly deps: SkillSourcesDeps) {}

  list(): SkillSourceRecord[] {
    if (!existsSync(this.deps.file))
      return DEFAULT_SOURCE_LOCATORS.map((s) => ({
        id: sourceId(s.locator, s.folder),
        locator: s.locator,
        folder: s.folder,
        addedAt: null,
      }));
    try {
      return SourcesFile.parse(JSON.parse(readFileSync(this.deps.file, "utf8"))).sources;
    } catch {
      // A file another program broke: read as the default list, written whole at the next change.
      return DEFAULT_SOURCE_LOCATORS.map((s) => ({
        id: sourceId(s.locator, s.folder),
        locator: s.locator,
        folder: s.folder,
        addedAt: null,
      }));
    }
  }

  get(id: string): SkillSourceRecord | null {
    return this.list().find((s) => s.id === id) ?? null;
  }

  add(text: string, folder?: string | null): SkillSourceRecord {
    const parsed = parseSourceInput(text, folder);
    const id = sourceId(parsed.locator, parsed.folder);
    const list = this.list();
    if (list.some((s) => s.id === id))
      throw new ForerunnerError("validation", "That source is already in the list.");
    const record: SkillSourceRecord = {
      id,
      locator: parsed.locator,
      folder: parsed.folder,
      addedAt: this.deps.now(),
    };
    this.write([...list, record]);
    return record;
  }

  remove(id: string): SkillSourceRecord {
    const list = this.list();
    const gone = list.find((s) => s.id === id);
    if (!gone) throw new ForerunnerError("not_found", "That source is not in the list any more.");
    this.write(list.filter((s) => s.id !== id));
    return gone;
  }

  private write(sources: SkillSourceRecord[]): void {
    mkdirSync(dirname(this.deps.file), { recursive: true });
    const tmp = `${this.deps.file}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify({ version: 1, sources }, null, 2)}\n`);
    renameSync(tmp, this.deps.file);
  }
}
