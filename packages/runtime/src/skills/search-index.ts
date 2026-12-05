import { existsSync, lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "@forerunner/platform/paths";
import { isSkillName } from "./name.ts";
import { parseSkillFrontmatter, SKILL_CAPS, SKILL_FILE } from "./skill.ts";

/**
 * skills-find (SK-18, never cut): the index of every SKILL.md in a source at one commit (its
 * name, description, license and folder), and the search over every source's index. Search is
 * in the app and shown to the person only: nothing of it reaches a model, and it costs no model
 * money (no provider is called anywhere here). The index is read from the files at that commit
 * once and kept in memory by commit.
 */

export interface IndexEntry {
  name: string;
  description: string;
  /** The license its SKILL.md names, or null. */
  license: string | null;
  /** Its folder from the source's root (posix). */
  folder: string;
}

/** A skill folder at most this deep under a source's root; at most this many skills. */
const MAX_DEPTH = 5;
const MAX_SKILLS = 2000;

/** Every skill folder under `root` (a folder holding SKILL.md; never descended into further). */
export function indexSkills(root: string): IndexEntry[] {
  const out: IndexEntry[] = [];
  const walk = (dir: string, rel: string, depth: number): void => {
    if (out.length >= MAX_SKILLS || depth > MAX_DEPTH) return;
    let names: string[];
    try {
      names = readdirSync(dir).sort();
    } catch {
      return;
    }
    if (names.includes(SKILL_FILE) && rel) {
      const entry = readEntry(join(dir, SKILL_FILE), rel);
      if (entry) out.push(entry);
      return;
    }
    for (const n of names) {
      if (n.startsWith(".") || n === "node_modules") continue;
      const abs = join(dir, n);
      let st: ReturnType<typeof lstatSync>;
      try {
        st = lstatSync(abs);
      } catch {
        continue;
      }
      if (st.isDirectory()) walk(abs, rel ? `${rel}/${n}` : n, depth + 1);
    }
  };
  if (existsSync(root)) walk(root, "", 0);
  return out;
}

function readEntry(file: string, folder: string): IndexEntry | null {
  try {
    if (statSync(file).size > SKILL_CAPS.skillMdBytes) return null;
    const fm = parseSkillFrontmatter(readFileSync(file, "utf8"));
    const name = fm.name?.trim() ?? "";
    const description = fm.description?.trim() ?? "";
    if (!isSkillName(name) || !description) return null;
    return {
      name,
      description: description.length > 600 ? `${description.slice(0, 597)}...` : description,
      license: fm.license?.trim() || null,
      folder,
    };
  } catch {
    return null;
  }
}

/** The index of one source at one commit, read once. */
export class SkillIndex {
  private readonly byCommit = new Map<string, IndexEntry[]>();

  at(sourceId: string, commit: string, root: string): IndexEntry[] {
    const key = `${sourceId}@${commit}`;
    const hit = this.byCommit.get(key);
    if (hit) return hit;
    const entries = indexSkills(root);
    // One commit per source kept: the read before is dropped.
    for (const k of [...this.byCommit.keys()])
      if (k.startsWith(`${sourceId}@`)) this.byCommit.delete(k);
    this.byCommit.set(key, entries);
    return entries;
  }

  forget(sourceId: string): void {
    for (const k of [...this.byCommit.keys()])
      if (k.startsWith(`${sourceId}@`)) this.byCommit.delete(k);
  }
}

/** True when every word of the query is in the skill's name or description. */
export function matchesQuery(entry: Pick<IndexEntry, "name" | "description">, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = `${entry.name} ${entry.description}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}
