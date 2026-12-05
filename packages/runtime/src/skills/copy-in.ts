import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { excludeNeverPushed } from "@forerunner/capabilities";
import { basename, dirname, isInside, join } from "@forerunner/platform/paths";

/**
 * skills-find (SK-8; ADR 0124 amendment 2026-12-05): a run's skills copied into its working
 * folder, so their scripts can run where the run may run commands: in the sandbox on an API key
 * (the sandbox mounts only the worktree), and on this computer through Claude Code's Bash on a
 * subscription only while `sdk.hostCommands` is on. The folder is `.forerunner-skills` in the
 * worktree or the run's own folder, one folder per skill; every file is a copy, never a link,
 * and only the files the skill's reader kept (a file that looks like it holds a key is never
 * copied). Git never sees it (`.git/info/exclude`) and no push carries it (`NEVER_PUSHED`). It
 * is removed when the run ends, and after a crash at the daemon's next start (the record below).
 *
 * The API (`SkillCopies.copyIn`, `.remove`, `.sweep`; `skillScriptsLine`) is also used by
 * helpers-core's helpers/run.ts: change it only with a note there.
 */
// The same name as `SKILLS_DIR` in capabilities (`NEVER_PUSHED`; a test holds them equal), written
// here because capabilities imports the runtime: its constant is not set yet when this loads.
export const SKILLS_COPY_DIR = ".forerunner-skills";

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
  /** `<workDir>/.forerunner-skills`. */
  root: string;
  /** Each skill's folder relative to the working folder (`.forerunner-skills/pdf`), by name. */
  rel: Record<string, string>;
}

/**
 * The copies in place now, recorded in the data folder before any file is copied, so a crash
 * between the copy and its removal is cleaned up at the next start (`sweep`).
 */
export class SkillCopies {
  /**
   * The runs holding each copy now. Two runs of one project without a repository share its
   * workspace folder: the copy goes when the last of them ends.
   */
  private readonly held = new Map<string, number>();

  constructor(private readonly deps: { recordFile: string }) {}

  /**
   * Copy `skills` into `<workDir>/.forerunner-skills`; the first run there starts from an empty
   * folder (a copy a crash left behind goes first).
   */
  copyIn(workDir: string, skills: readonly SkillToCopy[]): CopiedSkills {
    const root = join(workDir, SKILLS_COPY_DIR);
    const holders = this.held.get(root) ?? 0;
    if (holders === 0) {
      this.record(root, true);
      rmSync(root, { recursive: true, force: true });
    }
    this.held.set(root, holders + 1);
    try {
      return { root, rel: this.copyEach(workDir, root, skills) };
    } catch (e) {
      this.remove({ root, rel: {} });
      throw e;
    }
  }

  private copyEach(
    workDir: string,
    root: string,
    skills: readonly SkillToCopy[],
  ): Record<string, string> {
    excludeNeverPushed(workDir, [SKILLS_COPY_DIR]);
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
      rel[s.name] = `${SKILLS_COPY_DIR}/${s.name}`;
    }
    return rel;
  }

  /** A run's copy is done with; the folder goes with the last run holding it. */
  remove(copied: CopiedSkills | null): void {
    if (!copied) return;
    const left = (this.held.get(copied.root) ?? 1) - 1;
    if (left > 0) {
      this.held.set(copied.root, left);
      return;
    }
    this.held.delete(copied.root);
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

/** Removes only a folder named `.forerunner-skills` (never another path a record names). */
function removeCopy(root: string): boolean {
  if (basename(root) !== SKILLS_COPY_DIR || !existsSync(root)) return false;
  try {
    rmSync(root, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}
