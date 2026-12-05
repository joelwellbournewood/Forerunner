import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { promisify } from "node:util";
import { safeSegment } from "@forerunner/platform";
import { dirname, isAbsolute, join } from "@forerunner/platform/paths";
import { isSkillName } from "./name.ts";
import { type LeftOutWhy, readSkill, SKILL_CAPS, SKILL_FILE, type SkillRead } from "./skill.ts";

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
}

export interface RepoSkillsProject {
  id: string;
  repos: string[];
}

export interface RepoCopyPorts {
  /**
   * The project's copy on this computer and its default branch, made when missing; null when
   * the project has no repository on the git host.
   */
  copy(project: RepoSkillsProject): Promise<{ dir: string; base: string } | null>;
  /** One fetch of the default branch into the copy; a failure leaves the copy as it was. */
  fetch(dir: string, base: string): Promise<void>;
  /** The copy to itself (the docs' lock, so git never runs twice at once in it). */
  withCopy<T>(projectId: string, fn: (dir: string) => Promise<T>): Promise<T>;
}

const EMPTY: RepoSkillsView = { origin: null, commit: null, skills: [], problems: [], leftOut: {} };

export class RepoSkills {
  private readonly lastRead = new Map<string, RepoSkillsView>();
  private readonly memo = new Map<string, RepoSkillsView>();

  constructor(
    private readonly deps: {
      cacheRoot: string;
      ports: RepoCopyPorts;
      warn?: (message: string, context: Record<string, unknown>) => void;
    },
  ) {}

  /** The skills the project's default branch holds now (one fetch first, where it has one). */
  async read(project: RepoSkillsProject): Promise<RepoSkillsView> {
    const linked = project.repos[0]?.trim() ?? "";
    let view: RepoSkillsView;
    if (linked && isAbsolute(linked)) {
      view = existsSync(linked) ? readFolderSkills(linked) : EMPTY;
    } else {
      view = await this.readRepository(project).catch((e: unknown) => {
        this.deps.warn?.("repository skills not read", {
          projectId: project.id,
          error: e instanceof Error ? e.message : String(e),
        });
        return this.lastRead.get(project.id) ?? EMPTY;
      });
    }
    this.lastRead.set(project.id, view);
    return view;
  }

  /** What the last `read` found for the project, without reading again (a price port). */
  last(projectId: string): RepoSkillsView | null {
    return this.lastRead.get(projectId) ?? null;
  }

  private async readRepository(project: RepoSkillsProject): Promise<RepoSkillsView> {
    const copy = await this.deps.ports.copy(project);
    if (!copy) return EMPTY;
    return this.deps.ports.withCopy(project.id, async (dir) => {
      if (!existsSync(join(dir, ".git"))) return EMPTY;
      // GitHub out of reach: the copy's last fetch of the default branch is read as it is.
      await this.deps.ports.fetch(dir, copy.base).catch((e: unknown) => {
        this.deps.warn?.("repository skills read from the copy's last fetch", {
          projectId: project.id,
          error: e instanceof Error ? e.message : String(e),
        });
      });
      const head = await git(dir, [
        "rev-parse",
        "--verify",
        `refs/remotes/origin/${copy.base}^{commit}`,
      ])
        .then((s) => s.trim())
        .catch(() => "");
      if (!/^[0-9a-f]{40,64}$/.test(head)) return EMPTY;
      const key = `${project.id}@${head}`;
      const known = this.memo.get(key);
      if (known) return known;
      const root = join(this.deps.cacheRoot, safeSegment(project.id, "project"), head);
      if (!existsSync(join(root, ".done"))) await materialize(dir, head, root);
      const view = readCached(root, head);
      this.memo.set(key, view);
      prune(join(this.deps.cacheRoot, safeSegment(project.id, "project")), head);
      return view;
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
    const files = entries.filter((e) => {
      if (e.mode === "120000") leftOut.push({ path: e.rel, why: "link" });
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
