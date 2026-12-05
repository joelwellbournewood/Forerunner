import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { pathToFileURL } from "node:url";
import {
  GitOps,
  type GitTokenSource,
  gitAuthFor,
  resolveGitToken,
} from "@forerunner/capabilities/githost/git";
import { errorMessage } from "@forerunner/platform";
import { join } from "@forerunner/platform/paths";
import { sourceLabel } from "./find-words.ts";
import type { SkillSourceRecord } from "./sources.ts";

/**
 * skills-find (SK-17): the daemon's reader of a trusted source, on its own git (argv arrays,
 * never a shell): a shallow copy (`--depth 1`) of the source at its default branch's head, kept
 * under the install's cache as one folder per commit that never changes; read again when the
 * person presses Check for updates or opens Find skills with a copy older than an hour. The
 * person's GitHub token goes only to GitHub (the address's origin is the GitHub base, as the
 * data import does); another host gets git's own credentials and nothing of ours. A time limit
 * and a size cap; a source out of reach keeps its last read, and says why it cannot be read now.
 * A folder on this computer that is not a repository is read in place, its "commit" a hash of
 * its files. These reads are not an agent's web reads, and nothing read here reaches a model.
 */

/**
 * The origin the person's GitHub token belongs to: the git remote base when one is configured,
 * else the GitHub API base's origin without "api." (api.github.com is github.com; GitHub
 * Enterprise's https://ghe/api/v3 is https://ghe; a stand-in's is its own); null when neither
 * parses.
 */
export function githubTokenHome(opts: {
  githubApiBase?: string | undefined;
  gitRemoteBase?: string | undefined;
}): string | null {
  try {
    if (opts.gitRemoteBase) return new URL(opts.gitRemoteBase).origin;
    const api = new URL(opts.githubApiBase ?? "https://api.github.com");
    return `${api.protocol}//${api.host.replace(/^api\./i, "")}`;
  } catch {
    return null;
  }
}

export interface SourceSnapshot {
  sourceId: string;
  /** The commit (or a plain folder's hash) of the last read that worked, or null. */
  commit: string | null;
  /** When that read was made, or null. */
  readAt: string | null;
  /** Why the last read did not work, in words ("it was not found at that address"), or null. */
  problem: string | null;
  /** The folder the skills are read under at that commit (the source's own folder inside). */
  root: string | null;
}

export interface SourceReaderDeps {
  /** `<cache>/skills/sources`. */
  cacheRoot: string;
  /** Where `owner/name` resolves to. */
  githubBase?: string;
  /**
   * The origin the person's GitHub token belongs to (`githubTokenHome`): the only origin it goes
   * to. Absent: the GitHub base; null: no source gets it.
   */
  tokenHome?: string | null;
  /** The person's GitHub token, read when a read runs. */
  token?: GitTokenSource;
  now: () => string;
  /** Per git command. Default 2 minutes. */
  timeoutMs?: number;
  /** The checked-out files at most this many bytes. Default 200 MB. */
  maxBytes?: number;
}

const DEFAULT_MAX_BYTES = 200 * 1024 * 1024;

interface StateFile {
  commit: string | null;
  readAt: string | null;
  problem: string | null;
}

/** Why a git read failed, as the clause after "it cannot be read now:". */
export function sourceProblemOf(message: string): string {
  if (/timed? ?out|timeout/i.test(message)) return "it did not answer in time";
  if (
    /could not read Username|Authentication failed|terminal prompts disabled|\b40[13]\b/i.test(
      message,
    )
  )
    return "it needs a sign-in this computer does not have";
  if (/not found|does not exist|\b404\b|does not appear to be a git repository/i.test(message))
    return "it was not found at that address";
  if (/Could not resolve host|unable to access|Failed to connect|Connection refused/i.test(message))
    return "it could not be reached";
  return "git could not read it";
}

export class SourceReader {
  private readonly inFlight = new Map<string, Promise<SourceSnapshot>>();

  constructor(private readonly deps: SourceReaderDeps) {}

  private base(id: string): string {
    return join(this.deps.cacheRoot, id);
  }

  private stateOf(id: string): StateFile {
    try {
      const raw = JSON.parse(readFileSync(join(this.base(id), "state.json"), "utf8"));
      return {
        commit: typeof raw.commit === "string" ? raw.commit : null,
        readAt: typeof raw.readAt === "string" ? raw.readAt : null,
        problem: typeof raw.problem === "string" ? raw.problem : null,
      };
    } catch {
      return { commit: null, readAt: null, problem: null };
    }
  }

  private writeState(id: string, state: StateFile): void {
    const dir = this.base(id);
    mkdirSync(dir, { recursive: true });
    const tmp = join(dir, `state.${process.pid}.tmp`);
    writeFileSync(tmp, JSON.stringify(state));
    renameSync(tmp, join(dir, "state.json"));
  }

  /** A plain folder on this computer (not a repository) is read in place. */
  private plainFolder(source: SkillSourceRecord): string | null {
    if (source.locator.kind !== "local") return null;
    const p = source.locator.path;
    if (existsSync(join(p, ".git")) || existsSync(join(p, "HEAD"))) return null;
    return p;
  }

  /** The folder a commit's files are under (the source's own folder inside, when it names one). */
  rootAt(source: SkillSourceRecord, commit: string): string {
    // A repository's commit is a copy in the cache (kept when the source moves away); a plain
    // folder's is the folder itself.
    const cached = join(this.base(source.id), "at", commit);
    const top =
      existsSync(cached) || source.locator.kind !== "local" ? cached : source.locator.path;
    return source.folder ? join(top, ...source.folder.split("/")) : top;
  }

  /** The last read, without reading. */
  last(source: SkillSourceRecord): SourceSnapshot {
    const s = this.stateOf(source.id);
    const root = s.commit ? this.rootAt(source, s.commit) : null;
    return {
      sourceId: source.id,
      commit: s.commit,
      readAt: s.readAt,
      problem: s.problem,
      root: root && existsSync(root) ? root : null,
    };
  }

  /**
   * Read the source now, or keep the last read when it is younger than `maxAgeMs`. Reads of one
   * source at once share one.
   */
  async read(source: SkillSourceRecord, opts: { maxAgeMs?: number } = {}): Promise<SourceSnapshot> {
    const last = this.last(source);
    if (
      opts.maxAgeMs !== undefined &&
      last.readAt &&
      last.root &&
      Date.parse(this.deps.now()) - Date.parse(last.readAt) < opts.maxAgeMs
    )
      return last;
    const going = this.inFlight.get(source.id);
    if (going) return going;
    const p = this.readNow(source).finally(() => this.inFlight.delete(source.id));
    this.inFlight.set(source.id, p);
    return p;
  }

  private async readNow(source: SkillSourceRecord): Promise<SourceSnapshot> {
    const before = this.stateOf(source.id);
    try {
      const commit = this.plainFolder(source)
        ? this.hashFolder(source)
        : await this.cloneAt(source);
      const state = { commit, readAt: this.deps.now(), problem: null };
      this.writeState(source.id, state);
      this.prune(source, commit, before.commit);
      return { sourceId: source.id, ...state, root: this.rootAt(source, commit) };
    } catch (e) {
      const problem = e instanceof SourceProblem ? e.message : sourceProblemOf(errorMessage(e));
      this.writeState(source.id, { ...before, problem });
      return { ...this.last(source), problem };
    }
  }

  private cloneUrl(source: SkillSourceRecord): string {
    const loc = source.locator;
    if (loc.kind === "local") return pathToFileURL(loc.path).href;
    if (/^https?:\/\//i.test(loc.url)) return loc.url;
    const base = (this.deps.githubBase ?? "https://github.com").replace(/\/+$/, "");
    return `${base}/${loc.url}.git`;
  }

  /**
   * The person's GitHub token for a clone address, only when the address is at the origin the
   * token belongs to (security: GitHub is read only with the configured host and token; a stand-in
   * or GitHub Enterprise token never goes to github.com).
   */
  async tokenFor(url: string): Promise<string | undefined> {
    const home =
      this.deps.tokenHome === undefined
        ? (this.deps.githubBase ?? "https://github.com")
        : this.deps.tokenHome;
    if (!home || !/^https?:\/\//i.test(url)) return undefined;
    try {
      if (new URL(url).origin !== new URL(home).origin) return undefined;
      return await resolveGitToken(this.deps.token);
    } catch {
      return undefined;
    }
  }

  private async cloneAt(source: SkillSourceRecord): Promise<string> {
    const url = this.cloneUrl(source);
    const token = await this.tokenFor(url);
    const dir = this.base(source.id);
    mkdirSync(join(dir, "at"), { recursive: true });
    const tmp = join(dir, `tmp-${randomUUID().slice(0, 8)}`);
    try {
      const git = new GitOps({
        cwd: tmp,
        auth: gitAuthFor(token, url),
        untranslated: true,
        timeoutMs: this.deps.timeoutMs ?? 120_000,
      });
      await git.clone(url, { depth: 1 });
      const commit = await git.headSha();
      rmSync(join(tmp, ".git"), { recursive: true, force: true });
      if (treeBytes(tmp, this.deps.maxBytes ?? DEFAULT_MAX_BYTES) === null)
        throw new SourceProblem("it is larger than 200 MB");
      const at = join(dir, "at", commit);
      if (existsSync(at)) rmSync(tmp, { recursive: true, force: true });
      else renameSync(tmp, at);
      return commit;
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }

  private hashFolder(source: SkillSourceRecord): string {
    const loc = source.locator;
    if (loc.kind !== "local" || !existsSync(loc.path))
      throw new SourceProblem("the folder is not on this computer");
    const top = source.folder ? join(loc.path, ...source.folder.split("/")) : loc.path;
    const h = createHash("sha256");
    let bytes = 0;
    const walk = (dir: string, rel: string, depth: number) => {
      if (depth > 8) return;
      let names: string[];
      try {
        names = readdirSync(dir).sort();
      } catch {
        return;
      }
      for (const n of names) {
        if (n === ".git" || n === "node_modules") continue;
        const abs = join(dir, n);
        const st = lstatSync(abs);
        if (st.isDirectory()) walk(abs, `${rel}${n}/`, depth + 1);
        else if (st.isFile()) {
          bytes += st.size;
          if (bytes > (this.deps.maxBytes ?? DEFAULT_MAX_BYTES))
            throw new SourceProblem("it is larger than 200 MB");
          h.update(`${rel}${n}\0`);
          h.update(readFileSync(abs));
        }
      }
    };
    walk(top, "", 0);
    return h.digest("hex").slice(0, 40);
  }

  /** Keep the commit read now and the one before; older copies go. */
  private prune(source: SkillSourceRecord, commit: string, previous: string | null): void {
    const at = join(this.base(source.id), "at");
    let names: string[] = [];
    try {
      names = readdirSync(at);
    } catch {
      return;
    }
    for (const n of names)
      if (n !== commit && n !== previous) rmSync(join(at, n), { recursive: true, force: true });
  }
}

class SourceProblem extends Error {}

/** The bytes of the files under `dir` (no `.git`), or null once over `max`. */
function treeBytes(dir: string, max: number): number | null {
  let total = 0;
  const walk = (d: string): boolean => {
    let names: string[];
    try {
      names = readdirSync(d);
    } catch {
      return true;
    }
    for (const n of names) {
      if (n === ".git") continue;
      const abs = join(d, n);
      const st = lstatSync(abs);
      if (st.isDirectory()) {
        if (!walk(abs)) return false;
      } else if (st.isFile()) {
        total += st.size;
        if (total > max) return false;
      }
    }
    return true;
  };
  return walk(dir) ? total : null;
}

/** "anthropics/skills cannot be read now: it was not found at that address." */
export function sourceProblemLine(source: SkillSourceRecord, problem: string): string {
  return `${sourceLabel(source.locator, source.folder)} cannot be read now: ${problem}.`;
}
