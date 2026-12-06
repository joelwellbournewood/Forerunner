import { createHash, randomUUID } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { ForerunnerError } from "@forerunner/platform";
import { basename, dirname, isInside, join } from "@forerunner/platform/paths";
import { namedProblem, nameTakenLine, sourceLabel, sourceStatusLine } from "./find-words.ts";
import { isSkillName } from "./name.ts";
import { matchesQuery, SkillIndex } from "./search-index.ts";
import { readSkill } from "./skill.ts";
import { type SourceReader, type SourceSnapshot, sourceProblemLine } from "./source-git.ts";
import type { SkillSourceRecord, SkillSources, SourceLocator } from "./sources.ts";
import { rowUses, type SkillUse } from "./uses.ts";

/**
 * skills-find (SK-18, SK-19, SK-21, SK-22, SK-23; ADR 0124 amendment 2026-12-05): the person's
 * library of fetched skills over the trusted sources. Search reads each source's index (never a
 * model); Fetch checks the folder at the source's commit with skills-run's reader (caps, the name
 * rule, Windows names, the secret scan: a skill with a file that looks like it holds a key is not
 * fetched at all, so no key-shaped file is ever stored or given to a model), copies the files the
 * reader kept (never a link) into the install's store as a version that never changes
 * (`skills/<name>/<commit>/`), and writes an extension row of kind skill, installed and on, with
 * the uses chosen: no Inbox card, a skill grants nothing. The row's config carries the source's
 * locator, the folder in it and the commit, so another install can make the same files.
 */

/** What a fetched skill's extension row keeps in its config (beside skills-run's `uses`). */
export interface FetchedSkillConfig {
  description: string;
  license: string | null;
  /** The stored version's folder (skills-run's reader reads it; never changes). */
  folder: string;
  /** The first 7 characters of the commit: the row's version and the run's claim. */
  version: string;
  commit: string;
  source: SourceLocator;
  sourceId: string;
  sourceFolder: string;
  sourceLabel: string;
  uses: SkillUse[];
  /** SK-14: files left out at Fetch because Windows could not hold them (never stored). */
  leftOut: string[];
}

export interface FetchedRow {
  id: string;
  name: string;
  enabled: boolean;
  config: Record<string, unknown>;
}

export interface SkillLibraryDeps {
  sources: SkillSources;
  reader: SourceReader;
  /** `<data>/skills`: one folder per fetched skill, one folder per version under it. */
  storeRoot: string;
  rows: {
    list(): Promise<FetchedRow[]>;
    /** A new row, installed and on (no approval). */
    install(input: {
      name: string;
      version: string;
      description: string;
      sourceUrl: string;
      config: Record<string, unknown>;
    }): Promise<{ id: string }>;
    /** The row's version, source and config replaced (its uses kept by the caller). */
    replace(
      id: string,
      input: {
        version: string;
        description: string;
        sourceUrl: string;
        config: Record<string, unknown>;
      },
    ): Promise<void>;
    remove(id: string): Promise<void>;
  };
  /** The person's time zone, for "read 5 December 14:02". */
  timeZone?: () => Promise<string | undefined> | string | undefined;
}

export interface SourceView {
  id: string;
  label: string;
  locator: SourceLocator;
  folder: string | null;
  /** On another computer this source cannot be read (a folder or repository on this one). */
  local: boolean;
  readAt: string | null;
  /** "Read 5 December 14:02." / the sentence saying when it was read and why not now. */
  status: string;
  /** How many skills its last read holds, or null before one. */
  skills: number | null;
}

export interface SearchResult {
  sourceId: string;
  source: string;
  name: string;
  description: string;
  license: string | null;
  folder: string;
  /** This source's skill is fetched already (its row's key), or null. */
  fetchedKey: string | null;
  /** Another fetched skill holds the name: where it is from, for "Replace the one from …". */
  takenFrom: string | null;
}

export interface SkillUpdate {
  key: string;
  name: string;
  source: string;
  installed: string;
  available: string;
  /** The files that changed, added or went (posix paths), at most 20. */
  changed: string[];
}

/** One hour: Find skills reads a source again when its copy is older. */
export const SOURCE_MAX_AGE_MS = 60 * 60 * 1000;

function joinWords(items: readonly string[]): string {
  return items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

function fetchedConfig(row: FetchedRow): Partial<FetchedSkillConfig> {
  return row.config as Partial<FetchedSkillConfig>;
}

export class SkillLibrary {
  private readonly index = new SkillIndex();

  constructor(private readonly deps: SkillLibraryDeps) {}

  private async zone(): Promise<string | undefined> {
    try {
      return (await this.deps.timeZone?.()) ?? undefined;
    } catch {
      return undefined;
    }
  }

  private statusOf(source: SkillSourceRecord, snap: SourceSnapshot, zone?: string): string {
    return sourceStatusLine(
      sourceLabel(source.locator, source.folder),
      snap.readAt,
      snap.problem,
      zone,
    );
  }

  private viewOf(source: SkillSourceRecord, snap: SourceSnapshot, zone?: string): SourceView {
    const skills =
      snap.commit && snap.root ? this.index.at(source.id, snap.commit, snap.root).length : null;
    return {
      id: source.id,
      label: sourceLabel(source.locator, source.folder),
      locator: source.locator,
      folder: source.folder,
      local: source.locator.kind === "local",
      readAt: snap.readAt,
      status: this.statusOf(source, snap, zone),
      skills,
    };
  }

  /** The list with each source's last read (no read now). */
  async sources(): Promise<SourceView[]> {
    const zone = await this.zone();
    return this.deps.sources.list().map((s) => this.viewOf(s, this.deps.reader.last(s), zone));
  }

  /** Read every source now (Check for updates), or those older than `maxAgeMs`. */
  async refresh(opts: { maxAgeMs?: number } = {}): Promise<SourceView[]> {
    const list = this.deps.sources.list();
    const snaps = await Promise.all(list.map((s) => this.deps.reader.read(s, opts)));
    const zone = await this.zone();
    return list.map((s, i) => this.viewOf(s, snaps[i] as SourceSnapshot, zone));
  }

  async addSource(text: string, folder?: string | null): Promise<SourceView> {
    const record = this.deps.sources.add(text, folder);
    const snap = await this.deps.reader.read(record);
    return this.viewOf(record, snap, await this.zone());
  }

  removeSource(id: string): SkillSourceRecord {
    const gone = this.deps.sources.remove(id);
    this.index.forget(id);
    return gone;
  }

  /**
   * Every source's skills matching `q` (every word in the name or the description), read again
   * first where the copy is older than an hour. Shown to the person only.
   */
  async search(q: string): Promise<{ results: SearchResult[]; sources: SourceView[] }> {
    const sources = await this.refresh({ maxAgeMs: SOURCE_MAX_AGE_MS });
    const rows = await this.deps.rows.list();
    const results: SearchResult[] = [];
    for (const source of this.deps.sources.list()) {
      const snap = this.deps.reader.last(source);
      if (!snap.commit || !snap.root) continue;
      const label = sourceLabel(source.locator, source.folder);
      for (const e of this.index.at(source.id, snap.commit, snap.root)) {
        if (!matchesQuery(e, q)) continue;
        const same = rows.filter((r) => r.name === e.name);
        const mine = same.find((r) => {
          const c = fetchedConfig(r);
          return c.sourceId === source.id && c.sourceFolder === e.folder;
        });
        const other = same.find((r) => r !== mine);
        results.push({
          sourceId: source.id,
          source: label,
          name: e.name,
          description: e.description,
          license: e.license,
          folder: e.folder,
          fetchedKey: mine?.id ?? null,
          takenFrom: other ? (fetchedConfig(other).sourceLabel ?? "another source") : null,
        });
      }
    }
    results.sort((a, b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source));
    return { results, sources };
  }

  /** The source's folder at its last read, read now when there is none yet. */
  private async snapshotOf(source: SkillSourceRecord): Promise<SourceSnapshot> {
    let snap = this.deps.reader.last(source);
    if (!snap.root || !snap.commit) snap = await this.deps.reader.read(source);
    if (!snap.root || !snap.commit)
      throw new ForerunnerError(
        "validation",
        sourceProblemLine(source, snap.problem ?? "it has not been read yet"),
      );
    return snap;
  }

  /**
   * Check a skill folder at a source's commit and store its kept files as a version that never
   * changes. Refused in one sentence: not a skill, over a cap, a file that looks like it holds a
   * key, a bad name.
   */
  private stage(
    source: SkillSourceRecord,
    snap: SourceSnapshot,
    folder: string,
  ): {
    name: string;
    description: string;
    license: string | null;
    dest: string;
    files: string[];
    windowsLeftOut: string[];
  } {
    const root = snap.root as string;
    const path = join(root, ...folder.split("/"));
    if (!isInside(root, path) || !existsSync(path))
      throw new ForerunnerError(
        "not_found",
        `${sourceLabel(source.locator, source.folder)} has no skill in ${folder} now.`,
      );
    const name = basename(path);
    if (!isSkillName(name))
      throw new ForerunnerError(
        "validation",
        `${name} is not a skill name (lowercase letters, digits and hyphens), so it was not fetched.`,
      );
    // W8j-win-skfindred: the files the source's reader did not write (a name Windows cannot
    // hold) are named with the ones this reader leaves out.
    const read = readSkill(path, name, {
      absent: this.deps.reader.leftOutAt(source, snap.commit as string, folder),
    });
    if (!read.ok) throw new ForerunnerError("validation", namedProblem(name, read.problem));
    const keyed = read.skill.leftOut.filter((l) => l.why === "secret").map((l) => l.path);
    if (keyed.length)
      throw new ForerunnerError(
        "validation",
        `${joinWords(keyed)} ${keyed.length === 1 ? "looks" : "look"} like ${keyed.length === 1 ? "it holds" : "they hold"} a key, so ${name} was not fetched.`,
      );
    const commit = snap.commit as string;
    const dest = join(this.deps.storeRoot, name, commit);
    if (!existsSync(join(dest, "SKILL.md"))) {
      const tmp = join(this.deps.storeRoot, name, `tmp-${randomUUID().slice(0, 8)}`);
      try {
        for (const f of read.skill.files) {
          const to = join(tmp, ...f.split("/"));
          mkdirSync(dirname(to), { recursive: true });
          // A copy, never a link (a standard user on Windows cannot make one; SK-14).
          copyFileSync(join(path, ...f.split("/")), to);
        }
        rmSync(dest, { recursive: true, force: true });
        renameSync(tmp, dest);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    }
    return {
      name,
      description: read.skill.description,
      license: read.skill.license,
      dest,
      files: read.skill.files,
      // SK-14: the files Windows could not hold are not stored; the row says which.
      windowsLeftOut: read.skill.leftOut.filter((l) => l.why === "windows").map((l) => l.path),
    };
  }

  private configOf(
    source: SkillSourceRecord,
    snap: SourceSnapshot,
    folder: string,
    staged: {
      description: string;
      license: string | null;
      dest: string;
      windowsLeftOut: string[];
    },
    uses: SkillUse[],
  ): FetchedSkillConfig {
    const commit = snap.commit as string;
    return {
      description: staged.description,
      license: staged.license,
      folder: staged.dest,
      version: commit.slice(0, 7),
      commit,
      source: source.locator,
      sourceId: source.id,
      sourceFolder: folder,
      sourceLabel: sourceLabel(source.locator, source.folder),
      uses,
      leftOut: staged.windowsLeftOut,
    };
  }

  /**
   * SK-19: fetch one skill with one press. A name fetched already is refused with where it is
   * from (`details.takenFrom`), unless `replace`: then that row gets this version and keeps its
   * uses (SK-21).
   */
  async fetch(input: {
    sourceId: string;
    folder: string;
    uses: SkillUse[];
    replace?: boolean;
  }): Promise<{ key: string; name: string; replaced: boolean }> {
    const source = this.deps.sources.get(input.sourceId);
    if (!source) throw new ForerunnerError("not_found", "That source is not in the list any more.");
    const snap = await this.snapshotOf(source);
    const name = basename(input.folder.replace(/\\/g, "/").replace(/\/+$/, ""));
    const rows = await this.deps.rows.list();
    const taken = rows.find((r) => r.name === name);
    if (taken && !input.replace) {
      const from = fetchedConfig(taken).sourceLabel ?? "another source";
      throw new ForerunnerError("version_conflict", nameTakenLine(name, from), {
        details: { takenFrom: from, key: taken.id },
      });
    }
    const staged = this.stage(source, snap, input.folder);
    if (taken) {
      const config = this.configOf(source, snap, input.folder, staged, rowUses(taken.config));
      await this.deps.rows.replace(taken.id, {
        version: config.version,
        description: staged.description,
        sourceUrl: config.sourceLabel,
        config: { ...taken.config, ...config },
      });
      return { key: taken.id, name: staged.name, replaced: true };
    }
    const config = this.configOf(source, snap, input.folder, staged, input.uses);
    const row = await this.deps.rows.install({
      name: staged.name,
      version: config.version,
      description: staged.description,
      sourceUrl: config.sourceLabel,
      config: { ...config },
    });
    return { key: row.id, name: staged.name, replaced: false };
  }

  /** SK-22: the fetched skills whose folder changed at their source's last read. */
  async updates(): Promise<SkillUpdate[]> {
    const out: SkillUpdate[] = [];
    const list = this.deps.sources.list();
    for (const row of await this.deps.rows.list()) {
      const c = fetchedConfig(row);
      const source = list.find((s) => s.id === c.sourceId);
      if (!source || !c.commit || !c.sourceFolder || !c.folder) continue;
      const snap = this.deps.reader.last(source);
      if (!snap.commit || !snap.root || snap.commit === c.commit) continue;
      const now = join(snap.root, ...c.sourceFolder.split("/"));
      if (!existsSync(join(now, "SKILL.md"))) continue;
      const changed = changedFiles(c.folder, now);
      if (changed.length === 0) continue;
      out.push({
        key: row.id,
        name: row.name,
        source: c.sourceLabel ?? sourceLabel(source.locator, source.folder),
        installed: c.version ?? c.commit.slice(0, 7),
        available: snap.commit.slice(0, 7),
        changed: changed.slice(0, 20),
      });
    }
    return out;
  }

  /** SK-22: the row gets the source's version now; its uses are kept. */
  async update(key: string): Promise<{ key: string; name: string; version: string }> {
    const row = (await this.deps.rows.list()).find((r) => r.id === key);
    if (!row) throw new ForerunnerError("not_found", "That skill is not here any more.");
    const c = fetchedConfig(row);
    const source = c.sourceId ? this.deps.sources.get(c.sourceId) : null;
    if (!source || !c.sourceFolder)
      throw new ForerunnerError(
        "validation",
        `${row.name}'s source is not in the list any more, so it cannot be updated.`,
      );
    const snap = await this.snapshotOf(source);
    if (snap.commit === c.commit)
      throw new ForerunnerError("validation", `${row.name} is already the newest version.`);
    const staged = this.stage(source, snap, c.sourceFolder);
    const config = this.configOf(source, snap, c.sourceFolder, staged, rowUses(row.config));
    await this.deps.rows.replace(row.id, {
      version: config.version,
      description: staged.description,
      sourceUrl: config.sourceLabel,
      config: { ...row.config, ...config },
    });
    return { key: row.id, name: row.name, version: config.version };
  }

  /** SK-23: the row goes; its stored versions go at the next start (`pruneStore`). */
  async remove(key: string): Promise<{ name: string }> {
    const row = (await this.deps.rows.list()).find((r) => r.id === key);
    if (!row) throw new ForerunnerError("not_found", "That skill is not here any more.");
    await this.deps.rows.remove(row.id);
    return { name: row.name };
  }

  /**
   * At start (no run holds a version then): every stored version no row names goes. A file a
   * program still holds open (Windows) is left and tried again at a later start.
   */
  async pruneStore(): Promise<string[]> {
    const keep = new Set(
      (await this.deps.rows.list())
        .map((r) => fetchedConfig(r).folder)
        .filter((f): f is string => typeof f === "string"),
    );
    const gone: string[] = [];
    let names: string[] = [];
    try {
      names = readdirSync(this.deps.storeRoot);
    } catch {
      return gone;
    }
    for (const name of names) {
      const dir = join(this.deps.storeRoot, name);
      let versions: string[] = [];
      try {
        versions = readdirSync(dir);
      } catch {
        continue;
      }
      for (const v of versions) {
        const path = join(dir, v);
        if (keep.has(path)) continue;
        try {
          rmSync(path, { recursive: true, force: true });
          gone.push(path);
        } catch {
          // Held open: left for a later start.
        }
      }
      try {
        if (readdirSync(dir).length === 0) rmSync(dir, { recursive: true, force: true });
      } catch {
        // Left for a later start.
      }
    }
    return gone;
  }
}

/** The files that differ between two skill folders (added, gone or changed), sorted. */
export function changedFiles(before: string, after: string): string[] {
  const list = (root: string): Map<string, string> => {
    const out = new Map<string, string>();
    const walk = (dir: string, rel: string) => {
      let names: string[];
      try {
        names = readdirSync(dir, { withFileTypes: true }).map((d) => d.name);
      } catch {
        return;
      }
      for (const n of names) {
        const abs = join(dir, n);
        const path = rel ? `${rel}/${n}` : n;
        try {
          const data = readFileSync(abs);
          out.set(path, createHash("sha256").update(data).digest("hex"));
        } catch {
          walk(abs, path);
        }
      }
    };
    walk(root, "");
    return out;
  };
  const a = list(before);
  const b = list(after);
  const changed = new Set<string>();
  for (const [p, h] of a) if (b.get(p) !== h) changed.add(p);
  for (const p of b.keys()) if (!a.has(p)) changed.add(p);
  return [...changed].sort();
}
