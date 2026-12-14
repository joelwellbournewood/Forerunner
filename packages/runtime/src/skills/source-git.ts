import { execFile, spawn } from "node:child_process";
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
import { promisify } from "node:util";
import {
  GitOps,
  type GitTokenSource,
  gitAuthFor,
  resolveGitToken,
} from "@forerunner/capabilities/githost/git";
import { errorMessage } from "@forerunner/platform";
import { dirname, join } from "@forerunner/platform/paths";
import { sourceLabel, sourceProblemOf } from "./find-words.ts";
import { type LeftOutWhy, walkOrder, windowsUnsafePaths } from "./skill.ts";
import type { SkillSourceRecord } from "./sources.ts";

const run = promisify(execFile);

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
 *
 * W8j-win-skfindred (SK-14): git never checks the source out. A checkout on Windows refuses a
 * name like `what?.md` (Git for Windows' NTFS check) and fails the whole read, so one such file
 * anywhere in a skills repository made the source unreadable there. The clone has no checkout
 * (`--no-checkout`); the reader lists the commit's tree (`git ls-tree`) and writes each regular
 * file's blob as stored (`git cat-file --batch`), on every computer, and only those Windows can
 * hold: a name Windows refuses or one differing from an earlier one only in capitals is not
 * written, a link or a submodule never is. What was not written is kept beside the commit's
 * folder (`left/<commit>.json`), and Fetch names it with the files its reader leaves out.
 */

/**
 * The origin the person's GitHub token belongs to: the GitHub API base's origin without "api."
 * (GitHub Enterprise's https://ghe/api/v3 is https://ghe; a stand-in's is its own). For GitHub
 * itself (no API base, or api.github.com) it is github.com, or the git remote base that stands
 * for github.com in tests. Null when neither parses.
 *
 * U-108 (W8j-skfind-importtoken): the API base decides first. Before, a git remote base won over
 * it, and the data import never read the API base at all, so on a company server's install an
 * `owner/name` import sent that server's token to github.com.
 */
export function githubTokenHome(opts: {
  githubApiBase?: string | undefined;
  gitRemoteBase?: string | undefined;
}): string | null {
  try {
    const api = new URL(opts.githubApiBase ?? "https://api.github.com");
    const host = api.host.replace(/^api\./i, "");
    if (host.toLowerCase() === "github.com")
      return new URL(opts.gitRemoteBase ?? "https://github.com").origin;
    return `${api.protocol}//${host}`;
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
/** git's words for a redirect it did not follow (`http.followRedirects=false`, U-108). */
const MOVED_RE = /returned error: 30[12378]\b/;

interface StateFile {
  commit: string | null;
  readAt: string | null;
  problem: string | null;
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

  /**
   * W8j-win-skfindred: the files under `folder` (inside the source's own folder) the read of
   * `commit` did not write, paths inside `folder`, in walk order; empty for a plain folder and
   * for a copy an older reader wrote (its files are all on disk).
   */
  leftOutAt(
    source: SkillSourceRecord,
    commit: string,
    folder: string,
  ): { path: string; why: LeftOutWhy }[] {
    let all: { path: string; why: LeftOutWhy }[] = [];
    try {
      all = JSON.parse(readFileSync(join(this.base(source.id), "left", `${commit}.json`), "utf8"));
    } catch {
      return [];
    }
    const prefix = [source.folder, folder].filter(Boolean).join("/");
    const under = prefix ? `${prefix}/` : "";
    return all
      .filter((l) => typeof l?.path === "string" && l.path.startsWith(under))
      .map((l) => ({ path: l.path.slice(under.length), why: l.why }));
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
    const tag = randomUUID().slice(0, 8);
    const clone = join(dir, `tmp-${tag}`);
    const tree = join(dir, `tmp-${tag}-files`);
    const timeoutMs = this.deps.timeoutMs ?? 120_000;
    try {
      const auth = gitAuthFor(token, url);
      const git = new GitOps({
        cwd: clone,
        // U-108 (W8j-skfind-httptokentest): with the token, git follows no redirect, which
        // would carry the token to the address the redirect names.
        auth: auth ? { ...auth, noRedirects: true } : undefined,
        untranslated: true,
        timeoutMs,
      });
      try {
        // W8j-win-skfindred: no checkout (Git for Windows refuses a name like `what?.md` there).
        await git.clone(url, { depth: 1, noCheckout: true });
      } catch (e) {
        // A source that moved (its server answered with a redirect) is read again without the
        // token, following the move as git does for any other address.
        if (!auth || !MOVED_RE.test(errorMessage(e))) throw e;
        rmSync(clone, { recursive: true, force: true });
        await new GitOps({ cwd: clone, untranslated: true, timeoutMs })
          .clone(url, { depth: 1, noCheckout: true })
          .catch(() => {
            throw new SourceProblem("it moved to another address");
          });
      }
      const commit = await git.headSha();
      const at = join(dir, "at", commit);
      if (!existsSync(at)) {
        const entries = await listTree(clone, commit);
        const bytes = entries.reduce((n, e) => n + (isRegular(e.mode) ? e.size : 0), 0);
        if (bytes > (this.deps.maxBytes ?? DEFAULT_MAX_BYTES))
          throw new SourceProblem("it is larger than 200 MB");
        const { write, left } = filesToWrite(entries);
        mkdirSync(tree, { recursive: true });
        await writeBlobs(
          clone,
          write.map((e) => ({ oid: e.oid, to: join(tree, ...e.path.split("/")) })),
          timeoutMs,
        );
        mkdirSync(join(dir, "left"), { recursive: true });
        writeFileSync(join(dir, "left", `${commit}.json`), JSON.stringify(left));
        renameSync(tree, at);
      }
      return commit;
    } finally {
      rmSync(clone, { recursive: true, force: true });
      rmSync(tree, { recursive: true, force: true });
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

  /** Keep the commit read now and the one before (and what each left out); older copies go. */
  private prune(source: SkillSourceRecord, commit: string, previous: string | null): void {
    const keep = new Set([commit, `${commit}.json`, previous, `${previous}.json`]);
    for (const folder of ["at", "left"]) {
      const under = join(this.base(source.id), folder);
      let names: string[] = [];
      try {
        names = readdirSync(under);
      } catch {
        continue;
      }
      for (const n of names)
        if (!keep.has(n)) rmSync(join(under, n), { recursive: true, force: true });
    }
  }
}

class SourceProblem extends Error {}

interface TreeEntry {
  mode: string;
  oid: string;
  size: number;
  /** Posix, from the repository's top. */
  path: string;
}

const isRegular = (mode: string) => mode === "100644" || mode === "100755";

/** Every file of `rev`'s tree (`git ls-tree -r -z -l`, read raw), in walk order. */
async function listTree(cwd: string, rev: string): Promise<TreeEntry[]> {
  const r = await run("git", ["-c", "core.autocrlf=false", "ls-tree", "-r", "-z", "-l", rev], {
    cwd,
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  const out: TreeEntry[] = [];
  for (const raw of String(r.stdout).split("\0")) {
    if (!raw) continue;
    const tab = raw.indexOf("\t");
    const [mode = "", , oid = "", size = "0"] = raw.slice(0, tab).split(/\s+/);
    out.push({ mode, oid, size: Number(size) || 0, path: raw.slice(tab + 1) });
  }
  return out.sort((a, b) => walkOrder(a.path, b.path));
}

/**
 * W8j-win-skfindred (SK-14): the regular files written, and what is not: a name Windows cannot
 * hold (no length cap here: a skill's own reader caps its paths), a link, a submodule. The same
 * on every computer, so a source reads the same on Linux, macOS and Windows.
 */
function filesToWrite(entries: readonly TreeEntry[]): {
  write: TreeEntry[];
  left: { path: string; why: LeftOutWhy }[];
} {
  const regular = entries.filter((e) => isRegular(e.mode));
  const unsafe = windowsUnsafePaths(
    regular.map((e) => e.path),
    { maxChars: Number.POSITIVE_INFINITY },
  );
  const left: { path: string; why: LeftOutWhy }[] = [];
  const write: TreeEntry[] = [];
  for (const e of entries) {
    if (!isRegular(e.mode))
      left.push({ path: e.path, why: e.mode === "120000" ? "link" : "other" });
    else if (unsafe.has(e.path)) left.push({ path: e.path, why: "windows" });
    else write.push(e);
  }
  return { write, left };
}

/**
 * Write each blob, as stored, to its file: one `git cat-file --batch` for all of them (one git
 * process, not one per file). Rejects when git stops early, answers with something not a blob, or
 * runs past `timeoutMs`.
 */
function writeBlobs(
  cwd: string,
  files: readonly { oid: string; to: string }[],
  timeoutMs: number,
): Promise<void> {
  if (files.length === 0) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const child = spawn("git", ["cat-file", "--batch"], { cwd, windowsHide: true });
    let done = 0;
    let need: number | null = null;
    let chunks: Buffer[] = [];
    let have = 0;
    let stderr = "";
    let failed = false;
    const fail = (e: Error) => {
      if (failed) return;
      failed = true;
      clearTimeout(timer);
      child.kill();
      reject(e);
    };
    const timer = setTimeout(() => fail(new Error("git cat-file timed out")), timeoutMs);
    const joined = (): Buffer => {
      const b = chunks.length === 1 ? (chunks[0] as Buffer) : Buffer.concat(chunks, have);
      chunks = [b];
      return b;
    };
    const keep = (b: Buffer) => {
      chunks = [b];
      have = b.length;
    };
    const pump = () => {
      while (!failed && done < files.length) {
        if (need === null) {
          const b = joined();
          const nl = b.indexOf(10);
          if (nl < 0) return;
          const header = b.subarray(0, nl).toString("utf8");
          keep(b.subarray(nl + 1));
          const m = /^[0-9a-f]+ blob (\d+)$/.exec(header);
          if (!m) return fail(new Error(`git cat-file answered: ${header}`));
          need = Number(m[1]);
        }
        if (have < need + 1) return;
        const b = joined();
        const file = files[done] as { oid: string; to: string };
        mkdirSync(dirname(file.to), { recursive: true });
        writeFileSync(file.to, b.subarray(0, need));
        keep(b.subarray(need + 1));
        need = null;
        done += 1;
      }
    };
    child.stdout.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      have += chunk.length;
      try {
        pump();
      } catch (e) {
        fail(e instanceof Error ? e : new Error(String(e)));
      }
    });
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString("utf8");
    });
    child.on("error", (e) => fail(e));
    child.on("close", () => {
      clearTimeout(timer);
      if (failed) return;
      if (done === files.length) resolve();
      else fail(new Error(`git cat-file stopped: ${stderr.trim()}`));
    });
    child.stdin.on("error", () => undefined);
    child.stdin.end(files.map((f) => `${f.oid}\n`).join(""));
  });
}

/** "anthropics/skills cannot be read now: it was not found at that address." */
export function sourceProblemLine(source: SkillSourceRecord, problem: string): string {
  return `${sourceLabel(source.locator, source.folder)} cannot be read now: ${problem}.`;
}
