import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { promisify } from "node:util";
import { safeSegment, systemClock } from "@forerunner/platform";
import { dirname, isAbsolute, join } from "@forerunner/platform/paths";
import { sourceProblemOf, sourceProblemOfError } from "./find-words.ts";
import { isSkillName } from "./name.ts";
import {
  type LeftOutWhy,
  readSkill,
  SKILL_CAPS,
  SKILL_FILE,
  type SkillRead,
  walkOrder,
  windowsUnsafePaths,
} from "./skill.ts";

const run = promisify(execFile);

/**
 * skills-run (SK-4, ADR 0124): a project's own skills, `.claude/skills/<name>/SKILL.md` on its
 * default branch. A repository project's skills are read from this computer's copy of the
 * repository at the default branch's head (`origin/<default>` after one fetch), never from a
 * task branch, a fork's pull request or unmerged work; each head's files are written once under
 * the cache (`<cacheRoot>/<project>/<commit>/<name>`), so a run reads the version it started
 * with. A project linked to a folder on this computer reads the folder's own `.claude/skills`.
 */
export const REPO_SKILLS_DIR = ".claude/skills";

export interface RepoSkill {
  name: string;
  description: string;
  /** The default branch's head commit (a repository) or the folder's content hash. */
  version: string;
  origin: "repository" | "folder";
  /** Where use_skill reads its files. */
  folder: string;
  skill: SkillRead;
}

export interface RepoSkillsView {
  origin: "repository" | "folder" | null;
  /** The head commit the skills were read at (a repository), else null. */
  commit: string | null;
  skills: RepoSkill[];
  /** Folders under .claude/skills that are not a usable skill, each with one sentence. */
  problems: { name: string; problem: string }[];
  /** Files left out of usable skills, by skill (SK-11's secret sentence reads these). */
  leftOut: Record<string, { path: string; why: LeftOutWhy }[]>;
  /**
   * skills-find (W8j-skrv-restartnone, W8j-skrv-panelcommit): when the repository's list was
   * last read from GitHub (ISO-8601 UTC), kept on disk across a restart; null for a folder.
   */
  readAt?: string | null;
  /**
   * skills-find (W8j-skrv-restartnone): true when this read could not reach the repository and
   * the list is the last one read (its files as this computer kept them).
   */
  unreachable?: boolean;
  /**
   * skills-find (W8j-skrv-restartnone): skills of the last list read whose files this computer
   * does not keep: named, never loaded.
   */
  missing?: string[];
  /**
   * sk-carried-rest (W8j-wf-firstfail): this read failed and nothing of an earlier read is kept
   * (no list on disk, no copy to read): why, as the clause after "cannot be read now:" in Find
   * skills' words ("it could not be reached", "it needs a sign-in this computer does not have",
   * "this computer could not make a copy of it"). Absent when the read worked, when the project
   * has no repository, and when a kept list is shown instead (`unreachable`).
   */
  cannotRead?: string;
}

export interface RepoSkillsProject {
  id: string;
  repos: string[];
}

export interface RepoCopyPorts {
  /**
   * The project's copy on this computer, its default branch and its clone URL, made when
   * missing; null when the project has no repository on the git host. `remembered` is what the
   * last read found (kept on disk), for when the git host cannot be asked now.
   */
  copy(
    project: RepoSkillsProject,
    remembered: { base: string; clone: string | null } | null,
  ): Promise<{ dir: string; base: string; clone?: string | null } | null>;
  /**
   * One fetch of the default branch into the copy; a failure leaves the copy as it was.
   * skills-find (W8j-skrv-repoauth): `clone` is this project's own clone URL (null when not
   * known), the only one a credential for this fetch may be scoped to; never another project's.
   */
  fetch(dir: string, base: string, clone: string | null): Promise<void>;
  /** The copy to itself (the docs' lock, so git never runs twice at once in it). */
  withCopy<T>(projectId: string, fn: (dir: string) => Promise<T>): Promise<T>;
}

/** skills-find (W8j-skrv-restartnone): what the last read of a project's repository found. */
interface LastRead {
  commit: string;
  readAt: string;
  base: string;
  clone: string | null;
  names: string[];
}

const LAST_FILE = ".last.json";

/**
 * sk-carried-rest (W8j-wf-firstfail): why a repository's skills cannot be read when this
 * computer's copy of it cannot be made (the clause after "cannot be read now:").
 */
export const REPO_COPY_NOT_MADE = "this computer could not make a copy of it";

/**
 * ci-win-skillsauth: why a repository's skills are not read once the runtime is closing (Quit),
 * when no read of them ended since it started (the clause after "cannot be read now:").
 */
export const REPO_READ_CLOSING = "Forerunner is closing";

const EMPTY: RepoSkillsView = { origin: null, commit: null, skills: [], problems: [], leftOut: {} };

export class RepoSkills {
  private readonly lastRead = new Map<string, RepoSkillsView>();
  /** skills-find (W8j-skrv-repoauth): one entry per project, its last head's view. */
  private readonly memo = new Map<string, { head: string; view: RepoSkillsView }>();
  /** skills-find (W8j-skrv-repoauth): a read going on per project; a second asker shares it. */
  private readonly inFlight = new Map<string, Promise<RepoSkillsView>>();
  /** ci-win-skillsauth: set by `close`; no read starts after it. */
  private closed = false;

  constructor(
    private readonly deps: {
      cacheRoot: string;
      ports: RepoCopyPorts;
      warn?: (message: string, context: Record<string, unknown>) => void;
      /** Now, ISO-8601 UTC (the composition's clock); the system clock when absent. */
      now?: () => string;
      /**
       * live-early (W8j-stf-sourcewords): the person's time zone, for when GitHub's rate limit
       * lifts in the words of a repository that cannot be read ("... until 5 March 14:05").
       */
      timeZone?: () => Promise<string | undefined>;
    },
  ) {}

  /**
   * The skills the project's default branch holds now (one fetch first, where it has one). A
   * read already going on for the project is shared, so git never reads one copy twice at once.
   */
  read(project: RepoSkillsProject): Promise<RepoSkillsView> {
    const going = this.inFlight.get(project.id);
    if (going) return going;
    // ci-win-skillsauth: closing, no new read runs git in the copy. The last read stands;
    // with none, the view says why it was not read, never that the project has no skills.
    if (this.closed) {
      return Promise.resolve(
        this.lastRead.get(project.id) ?? this.lastKept(project.id, REPO_READ_CLOSING),
      );
    }
    const p = this.readNow(project).finally(() => {
      if (this.inFlight.get(project.id) === p) this.inFlight.delete(project.id);
    });
    this.inFlight.set(project.id, p);
    return p;
  }

  /**
   * ci-win-skillsauth: the runtime's close (Quit). No read starts after it, and it ends once
   * every read going on has ended (a list stops waiting for a read after LIST_WAIT_MS, and the
   * read goes on), so no git of a skills read runs in the app's folder after the daemon closed.
   * Before, a read the list left going on kept running git in the project's copy, and on Windows
   * the folder could not be removed (CI job 151631306331). It does not stop a read (a git
   * killed mid-fetch can leave the copy locked): each read ends within its git's own time
   * limits, and the daemon's whole stop within `EXIT_DEADLINE_MS`, after which it exits.
   */
  async close(): Promise<void> {
    this.closed = true;
    while (this.inFlight.size > 0) await Promise.allSettled([...this.inFlight.values()]);
  }

  private async readNow(project: RepoSkillsProject): Promise<RepoSkillsView> {
    const linked = project.repos[0]?.trim() ?? "";
    let view: RepoSkillsView;
    if (linked && isAbsolute(linked)) {
      view = existsSync(linked) ? readFolderSkills(linked) : EMPTY;
    } else {
      view = await this.readRepository(project).catch(async (e: unknown) => {
        const error = e instanceof Error ? e.message : String(e);
        this.deps.warn?.("repository skills not read", { projectId: project.id, error });
        const zone = await this.deps.timeZone?.().catch(() => undefined);
        return this.lastKept(project.id, sourceProblemOfError(e, zone));
      });
    }
    this.lastRead.set(project.id, view);
    return view;
  }

  /** What the last `read` found for the project, without reading again (a price port). */
  last(projectId: string): RepoSkillsView | null {
    return this.lastRead.get(projectId) ?? null;
  }

  /**
   * skills-find (W8j-skrv-repoauth): drop what is kept in memory for projects that are gone, so
   * the maps hold one entry per project that is still here.
   */
  forget(keep: ReadonlySet<string>): void {
    for (const map of [this.lastRead, this.memo]) {
      for (const id of [...map.keys()]) if (!keep.has(id)) map.delete(id);
    }
  }

  /** How many projects' views are kept in memory (one each at most; a test reads it). */
  memoSize(): number {
    return this.memo.size;
  }

  /**
   * skills-find (W8j-skrv-repoauth): what is known of the project's list without reading it
   * now: the last read in memory, else the last list kept on disk (after a restart), else null.
   */
  known(projectId: string): RepoSkillsView | null {
    const inMemory = this.lastRead.get(projectId);
    if (inMemory) return inMemory;
    return this.remembered(projectId) ? this.lastKept(projectId, null) : null;
  }

  private projectRoot(projectId: string): string {
    return join(this.deps.cacheRoot, safeSegment(projectId, "project"));
  }

  private remembered(projectId: string): LastRead | null {
    try {
      const raw = JSON.parse(readFileSync(join(this.projectRoot(projectId), LAST_FILE), "utf8"));
      if (
        raw &&
        typeof raw.commit === "string" &&
        /^[0-9a-f]{40,64}$/.test(raw.commit) &&
        typeof raw.readAt === "string" &&
        typeof raw.base === "string" &&
        raw.base &&
        Array.isArray(raw.names)
      )
        return {
          commit: raw.commit,
          readAt: raw.readAt,
          base: raw.base,
          clone: typeof raw.clone === "string" ? raw.clone : null,
          names: raw.names.filter((n: unknown): n is string => typeof n === "string"),
        };
    } catch {
      // never read, or a cut file: nothing remembered
    }
    return null;
  }

  private remember(projectId: string, last: LastRead): void {
    const root = this.projectRoot(projectId);
    try {
      mkdirSync(root, { recursive: true });
      const tmp = join(root, `${LAST_FILE}.tmp`);
      writeFileSync(tmp, JSON.stringify(last));
      renameSync(tmp, join(root, LAST_FILE));
    } catch (e) {
      this.deps.warn?.("repository skills' last list not kept", {
        projectId,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  /**
   * skills-find (W8j-skrv-restartnone): the repository cannot be read at all now (no copy, the
   * git host out of reach): the last list read, at the commit it was read at, from the files
   * this computer kept; a skill whose files are not kept is named in `missing`.
   * sk-carried-rest (W8j-wf-firstfail): with nothing kept (no list read since this start, none
   * on disk), the view says why it cannot be read (`cannotRead`, from `why`) instead of being
   * empty, which the panel read as "No skills yet"; `why` null (the copy was read and its
   * default branch has no commit yet) keeps the empty view.
   */
  private lastKept(projectId: string, why: string | null): RepoSkillsView {
    const known = this.lastRead.get(projectId);
    if (known?.origin === "folder") return known;
    const last = this.remembered(projectId);
    if (!last) {
      if (known?.origin === "repository") return { ...known, unreachable: true };
      return why ? { ...EMPTY, cannotRead: why } : EMPTY;
    }
    const root = join(this.projectRoot(projectId), last.commit);
    const view: RepoSkillsView = existsSync(join(root, ".done"))
      ? readCached(root, last.commit)
      : { origin: "repository", commit: last.commit, skills: [], problems: [], leftOut: {} };
    const have = new Set([...view.skills.map((s) => s.name), ...view.problems.map((p) => p.name)]);
    return {
      ...view,
      readAt: last.readAt,
      unreachable: true,
      missing: last.names.filter((n) => !have.has(n)),
    };
  }

  private async readRepository(project: RepoSkillsProject): Promise<RepoSkillsView> {
    const last = this.remembered(project.id);
    const copy = await this.deps.ports.copy(
      project,
      last ? { base: last.base, clone: last.clone } : null,
    );
    if (!copy) return EMPTY;
    const clone = copy.clone ?? last?.clone ?? null;
    return this.deps.ports.withCopy(project.id, async (dir) => {
      if (!existsSync(join(dir, ".git"))) return this.lastKept(project.id, REPO_COPY_NOT_MADE);
      // GitHub out of reach: the copy's last fetch of the default branch is read as it is.
      let reached = true;
      let fetchError = "";
      await this.deps.ports.fetch(dir, copy.base, clone).catch((e: unknown) => {
        reached = false;
        fetchError = e instanceof Error ? e.message : String(e);
        this.deps.warn?.("repository skills read from the copy's last fetch", {
          projectId: project.id,
          error: fetchError,
        });
      });
      const head = await git(dir, [
        "rev-parse",
        "--verify",
        `refs/remotes/origin/${copy.base}^{commit}`,
      ])
        .then((s) => s.trim())
        .catch(() => "");
      // No default branch in the copy: after a fetch that failed, the repository cannot be read
      // (why, from the fetch's words); after one that worked, the branch has no commit yet.
      if (!/^[0-9a-f]{40,64}$/.test(head))
        return this.lastKept(project.id, reached ? null : sourceProblemOf(fetchError));
      const known = this.memo.get(project.id);
      let view: RepoSkillsView;
      if (known?.head === head) view = known.view;
      else {
        const root = join(this.projectRoot(project.id), head);
        if (!existsSync(join(root, ".done"))) await materialize(dir, head, root);
        view = readCached(root, head);
        this.memo.set(project.id, { head, view });
        prune(this.projectRoot(project.id), head);
      }
      if (!reached)
        return { ...view, readAt: last?.readAt ?? null, unreachable: true, missing: [] };
      const readAt = (this.deps.now ?? (() => systemClock.nowIso()))();
      this.remember(project.id, {
        commit: head,
        readAt,
        base: copy.base,
        clone,
        names: [...view.skills.map((s) => s.name), ...view.problems.map((p) => p.name)],
      });
      return { ...view, readAt, unreachable: false, missing: [] };
    });
  }
}

async function git(cwd: string, args: string[]): Promise<string> {
  const r = await run("git", ["-c", "core.autocrlf=false", ...args], {
    cwd,
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  return String(r.stdout);
}

async function blob(cwd: string, oid: string): Promise<Buffer> {
  const r = await run("git", ["cat-file", "blob", oid], {
    cwd,
    windowsHide: true,
    encoding: "buffer",
    maxBuffer: SKILL_CAPS.folderBytes + 1024,
  });
  return r.stdout as Buffer;
}

interface TreeRecord {
  problems: { name: string; problem: string }[];
  leftOut: Record<string, { path: string; why: LeftOutWhy }[]>;
}

/**
 * Write the regular files under `.claude/skills/` at `head` into `root` (a link or a submodule is
 * left out, never followed; a skill over a cap is not written and gets its sentence).
 */
async function materialize(dir: string, head: string, root: string): Promise<void> {
  const listing = await git(dir, ["ls-tree", "-r", "-z", "-l", head, "--", `${REPO_SKILLS_DIR}/`]);
  type Entry = { mode: string; oid: string; size: number; rel: string };
  const bySkill = new Map<string, Entry[]>();
  const record: TreeRecord = { problems: [], leftOut: {} };
  for (const raw of listing.split("\0")) {
    if (!raw) continue;
    const tab = raw.indexOf("\t");
    const [mode = "", , oid = "", size = "0"] = raw.slice(0, tab).split(/\s+/);
    const path = raw.slice(tab + 1);
    const under = path.slice(REPO_SKILLS_DIR.length + 1);
    const slash = under.indexOf("/");
    if (slash <= 0) continue;
    const name = under.slice(0, slash);
    const rel = under.slice(slash + 1);
    const list = bySkill.get(name) ?? [];
    list.push({ mode, oid, size: Number(size) || 0, rel });
    bySkill.set(name, list);
  }
  mkdirSync(root, { recursive: true });
  for (const [name, entries] of [...bySkill.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const leftOut: { path: string; why: LeftOutWhy }[] = [];
    if (!isSkillName(name)) {
      record.problems.push({
        name,
        problem: "Its folder's name is not a skill name (lowercase letters, digits and hyphens).",
      });
      continue;
    }
    // skills-find (SK-14): a name Windows could not hold is never written here (on Windows a
    // "name:x" would be written as a hidden stream); readSkill says it was left out.
    entries.sort((a, b) => walkOrder(a.rel, b.rel));
    const unsafe = windowsUnsafePaths(entries.map((e) => e.rel));
    const files = entries.filter((e) => {
      if (unsafe.has(e.rel)) leftOut.push({ path: e.rel, why: "windows" });
      else if (e.mode === "120000") leftOut.push({ path: e.rel, why: "link" });
      else if (e.mode !== "100644" && e.mode !== "100755")
        leftOut.push({ path: e.rel, why: "other" });
      else if (e.rel.split("/").length - 1 > SKILL_CAPS.depth)
        leftOut.push({ path: e.rel, why: "deep" });
      else return true;
      return false;
    });
    const md = files.find((f) => f.rel === SKILL_FILE);
    const total = files.reduce((n, f) => n + f.size, 0);
    const problem = !md
      ? "It has no SKILL.md, so it is not a skill."
      : files.length > SKILL_CAPS.files
        ? `It holds more than ${SKILL_CAPS.files} files, so it cannot be used.`
        : total > SKILL_CAPS.folderBytes
          ? "It is larger than 10 MB, so it cannot be used."
          : md.size > SKILL_CAPS.skillMdBytes
            ? "Its SKILL.md is larger than 200 KB, so it cannot be used."
            : null;
    if (problem) {
      record.problems.push({ name, problem });
      continue;
    }
    for (const f of files) {
      const target = join(root, name, ...f.rel.split("/"));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, await blob(dir, f.oid));
    }
    if (leftOut.length) record.leftOut[name] = leftOut;
  }
  writeFileSync(join(root, ".tree.json"), JSON.stringify(record));
  writeFileSync(join(root, ".done"), head);
}

function readCached(root: string, head: string): RepoSkillsView {
  let record: TreeRecord = { problems: [], leftOut: {} };
  try {
    record = JSON.parse(readFileSync(join(root, ".tree.json"), "utf8")) as TreeRecord;
  } catch {
    // an older or cut cache: read what the folders hold
  }
  const view: RepoSkillsView = {
    origin: "repository",
    commit: head,
    skills: [],
    problems: [...record.problems],
    leftOut: {},
  };
  for (const name of safeList(root)) {
    if (name.startsWith(".")) continue;
    const folder = join(root, name);
    const read = readSkill(folder, name);
    const leftOut = [
      ...(record.leftOut[name] ?? []),
      ...(read.ok ? read.skill.leftOut : read.leftOut),
    ];
    if (!read.ok) {
      view.problems.push({ name, problem: read.problem });
      continue;
    }
    if (leftOut.length) view.leftOut[name] = leftOut;
    view.skills.push({
      name,
      description: read.skill.description,
      version: head,
      origin: "repository",
      folder,
      skill: { ...read.skill, leftOut },
    });
  }
  view.problems.sort((a, b) => a.name.localeCompare(b.name));
  return view;
}

/** A folder project's `.claude/skills`, read in place (links left out by the reader). */
export function readFolderSkills(projectFolder: string): RepoSkillsView {
  const root = join(projectFolder, ...REPO_SKILLS_DIR.split("/"));
  const view: RepoSkillsView = {
    origin: "folder",
    commit: null,
    skills: [],
    problems: [],
    leftOut: {},
  };
  for (const name of safeList(root)) {
    const folder = join(root, name);
    try {
      if (!statSync(folder).isDirectory()) continue;
    } catch {
      continue;
    }
    if (!isSkillName(name)) {
      view.problems.push({
        name,
        problem: "Its folder's name is not a skill name (lowercase letters, digits and hyphens).",
      });
      continue;
    }
    const read = readSkill(folder, name);
    if (!read.ok) {
      view.problems.push({ name, problem: read.problem });
      continue;
    }
    if (read.skill.leftOut.length) view.leftOut[name] = read.skill.leftOut;
    const hash = createHash("sha256");
    for (const f of read.skill.files) {
      hash.update(f);
      hash.update(readFileSync(join(folder, ...f.split("/"))));
    }
    view.skills.push({
      name,
      description: read.skill.description,
      version: hash.digest("hex").slice(0, 12),
      origin: "folder",
      folder,
      skill: read.skill,
    });
  }
  return view;
}

function safeList(dir: string): string[] {
  try {
    return readdirSync(dir).sort();
  } catch {
    return [];
  }
}

/** Keep the newest three heads' files per project (a running task may read an older one). */
function prune(projectRoot: string, keep: string): void {
  const heads = safeList(projectRoot)
    .filter((h) => !h.startsWith("."))
    .map((h) => {
      try {
        return { h, at: statSync(join(projectRoot, h)).mtimeMs };
      } catch {
        return { h, at: 0 };
      }
    })
    .sort((a, b) => b.at - a.at);
  for (const { h } of heads.slice(3)) {
    if (h === keep) continue;
    rmSync(join(projectRoot, h), { recursive: true, force: true });
  }
}
