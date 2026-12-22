import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { excludeNeverPushed } from "@forerunner/capabilities";
import { ForerunnerError, hideFromPersonsGit, linkOnTheWay } from "@forerunner/platform";
import { basename, dirname, isInside, join } from "@forerunner/platform/paths";
import { runCopyKey, SKILLS_COPY_DIR } from "./copy-path.ts";

/**
 * skills-find (SK-8; ADR 0124 amendment 2026-12-05): a run's skills copied into its working
 * folder, so their scripts can run where the run may run commands: in the sandbox on an API key
 * (the sandbox mounts only the worktree), and on this computer through Claude Code's Bash on a
 * subscription only while `sdk.hostCommands` is on. Every file is a copy, never a link, and only
 * the files the skill's reader kept (a file that looks like it holds a key is never copied). Git
 * never sees it (`.git/info/exclude`, also through a linked worktree's `.git` file) and no push
 * carries it (`NEVER_PUSHED`). It is removed when the run ends, and after a crash at the daemon's
 * next start (the record below).
 *
 * skills-agents (W8j-skfind-copyshared): each run has its own folder,
 * `.forerunner-skills/<run key>/<skill>/` (`copy-path.ts`). Two runs of one project without a
 * repository share its workspace folder; a writer running beside a coder has none of the coder's
 * files in its copy, and the hooks refuse its path into the coder's.
 *
 * The API (`SkillCopies.copyIn(workDir, skills, runId)`, `.remove`, `.sweep`; `skillScriptsLine`)
 * is also used by helpers-core's helpers/run.ts: change it only with a note there. A helper
 * passes its own run id, so its copy is its own too.
 */
export { SKILLS_COPY_DIR } from "./copy-path.ts";

/** The default on a subscription (commands are not offered to Claude Code here). */
export const NO_SKILL_COMMANDS_LINE =
  "This run cannot run the skill's scripts here: commands are not offered to Claude Code on this computer; you can still read its text and files.";

/** A run on an API key with no working folder: its commands have nowhere to run. */
export const NO_SKILL_FOLDER_LINE =
  "This run cannot run the skill's scripts here: it has no working folder to run commands in; you can still read its text and files.";

/** use_skill's answer when the skill's files are in the run's folder and commands can run. */
export function skillScriptsLine(rel: string): string {
  return `Its files are also in ${rel} in your working folder, where you can run its scripts.`;
}

export interface SkillToCopy {
  name: string;
  /** The skill's folder (the stored version or the repository cache). */
  folder: string;
  /** The files its reader kept (posix paths). */
  files: readonly string[];
}

export interface CopiedSkills {
  /** `<workDir>/.forerunner-skills/<run key>`: this run's own folder. */
  root: string;
  /** Each skill's folder relative to the working folder (`.forerunner-skills/<run key>/pdf`). */
  rel: Record<string, string>;
}

/**
 * The copies in place now, recorded in the data folder before any file is copied, so a crash
 * between the copy and its removal is cleaned up at the next start (`sweep`).
 */
export class SkillCopies {
  constructor(private readonly deps: { recordFile: string }) {}

  /**
   * Copy `skills` into this run's own `<workDir>/.forerunner-skills/<run key>`, from an empty
   * folder (a copy a crash left under the same key goes first). Another run's copy in the same
   * working folder is never touched. A `.forerunner-skills` that is a link (a repository's tree
   * can track one) is refused with the reason (`path_not_allowed`): nothing goes through it.
   */
  copyIn(workDir: string, skills: readonly SkillToCopy[], runId: string): CopiedSkills {
    const key = runCopyKey(runId);
    const root = join(workDir, SKILLS_COPY_DIR, key);
    // Review of c0f4b8ab: a repository's tree (or an earlier run) can make the folder a link;
    // nothing is removed or copied through it.
    if (linkOnTheWay(workDir, join(workDir, SKILLS_COPY_DIR)) !== null)
      throw new ForerunnerError(
        "path_not_allowed",
        `\`${SKILLS_COPY_DIR}\` in the working folder is a link, and Forerunner copies nothing through a link`,
      );
    this.record(root, true);
    rmSync(root, { recursive: true, force: true });
    try {
      return { root, rel: this.copyEach(workDir, root, key, skills) };
    } catch (e) {
      this.remove({ root, rel: {} });
      throw e;
    }
  }

  private copyEach(
    workDir: string,
    root: string,
    key: string,
    skills: readonly SkillToCopy[],
  ): Record<string, string> {
    // A person's own linked worktree (`.git` file) keeps its line where git reads it; a `.git`
    // link is refused (U-114).
    excludeNeverPushed(workDir, [SKILLS_COPY_DIR], { linkedWorktree: true });
    hideFromPersonsGit(workDir, SKILLS_COPY_DIR);
    const rel: Record<string, string> = {};
    for (const s of skills) {
      const into = join(root, s.name);
      for (const f of s.files) {
        const from = join(s.folder, ...f.split("/"));
        const to = join(into, ...f.split("/"));
        // Only a regular file inside the skill's folder; a link is never followed or made.
        if (!isInside(s.folder, from) || !isInside(into, to)) continue;
        let st: ReturnType<typeof lstatSync>;
        try {
          st = lstatSync(from);
        } catch {
          continue;
        }
        if (!st.isFile()) continue;
        mkdirSync(dirname(to), { recursive: true });
        copyFileSync(from, to);
      }
      rel[s.name] = `${SKILLS_COPY_DIR}/${key}/${s.name}`;
    }
    return rel;
  }

  /** A run's copy is done with: its folder goes, and `.forerunner-skills` once it is empty. */
  remove(copied: CopiedSkills | null): void {
    if (!copied) return;
    removeCopy(copied.root);
    this.record(copied.root, false);
  }

  /** At start: every copy a crash left behind goes. Returns the folders removed. */
  sweep(): string[] {
    const gone: string[] = [];
    for (const root of this.recorded()) {
      if (removeCopy(root)) gone.push(root);
    }
    this.write([]);
    return gone;
  }

  private recorded(): string[] {
    try {
      const parsed = JSON.parse(readFileSync(this.deps.recordFile, "utf8")) as unknown;
      return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === "string") : [];
    } catch {
      return [];
    }
  }

  private record(root: string, held: boolean): void {
    const now = this.recorded().filter((r) => r !== root);
    this.write(held ? [...now, root] : now);
  }

  private write(roots: readonly string[]): void {
    mkdirSync(dirname(this.deps.recordFile), { recursive: true });
    const tmp = `${this.deps.recordFile}.tmp`;
    writeFileSync(tmp, JSON.stringify(roots));
    renameSync(tmp, this.deps.recordFile);
  }
}

/**
 * Removes only a run's folder directly under a `.forerunner-skills` folder (never another path a
 * record names), then that `.forerunner-skills` folder when no other run's copy is left in it.
 * A record from before per-run folders (the `.forerunner-skills` folder itself) goes whole.
 * Review of c0f4b8ab: a `.forerunner-skills` that became a link after the copy (a run in the
 * sandbox can make one) is never removed through; the run's folder is then left as it is.
 */
function removeCopy(root: string): boolean {
  const parent = dirname(root);
  const perRun = basename(parent) === SKILLS_COPY_DIR;
  if ((!perRun && basename(root) !== SKILLS_COPY_DIR) || !existsSync(root)) return false;
  if (perRun && linkOnTheWay(dirname(parent), parent) !== null) return false;
  try {
    rmSync(root, { recursive: true, force: true });
    if (perRun && readdirSync(parent).every((f) => f === ".gitignore"))
      rmSync(parent, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}
