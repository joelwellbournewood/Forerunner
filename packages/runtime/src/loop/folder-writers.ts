import { lstatSync, readFileSync } from "node:fs";
import type { ChangedByOthers } from "@forerunner/capabilities";
import { isInside, join, resolve } from "@forerunner/platform";

/**
 * Who changed a file in a folder the person works in too (W1, ADR 0127). A project can be worked
 * on in the person's own folder, so while a task runs the person may save a file of theirs there,
 * or the very page the agent is changing. What they changed is not the task's work: the review
 * must not judge it, and a cancel or Take this work out must not take it away.
 *
 * Every step of a run that can write passes the enforcement hooks on both drivers. A step that
 * writes one file (Write, Edit) names it, so nothing else changed by it, and the file is read
 * before and after it: whatever is different between two such steps is someone else's. A command
 * can write anywhere while it runs: a file last written meanwhile is taken for its work. When in
 * doubt the change is the task's, so a run's own change is never left out of its review: a step
 * that never reported its end counts as still going on, so does a command left running in the
 * background, a file moved in with an older date is the task's when a command ran, and so is
 * everything of a run whose steps were not seen.
 */

/** Clocks and file systems are this far apart at most (FAT keeps times to two seconds). */
const SLACK_MS = 2_000;

/** A file above this size is not read around a step: all of its change is the task's. */
const READ_MAX_BYTES = 5 * 1024 * 1024;

/** A command's time in the folder. */
interface Command {
  from: number;
  /** Null while it goes on. */
  to: number | null;
}

/** A file the run's own steps wrote, as it was around them. */
interface Written {
  /** As the first step found it; undefined: not there, which a command may have done. */
  first: Buffer | null | undefined;
  /** As the latest step left it. */
  last: Buffer | null;
  /** What someone else made of it between two steps. */
  later: { from: Buffer | null; to: Buffer | null }[];
  /** A command may have written it before the first step, or it could not be read. */
  unsure: boolean;
}

interface Seen {
  commands: Command[];
  written: Map<string, Written>;
}

export class FolderWriters {
  private readonly folders = new Map<string, Seen>();

  constructor(private readonly now: () => number = Date.now) {}

  /**
   * A step that can write begins in `cwd`; call the returned function when it has ended. `writes`:
   * the files it writes and nothing else; absent for a command, which can write anywhere.
   */
  begin(cwd: string, writes?: readonly string[], opts: { staysOpen?: boolean } = {}): () => void {
    const key = resolve(cwd);
    const seen: Seen = this.folders.get(key) ?? { commands: [], written: new Map() };
    this.folders.set(key, seen);
    if (!writes) {
      const command: Command = { from: this.now(), to: null };
      seen.commands.push(command);
      return () => {
        if (!opts.staysOpen) command.to = this.now();
      };
    }
    const files = writes.map((p) => resolve(cwd, p));
    for (const abs of files) {
      const found = contentOf(abs);
      const known = seen.written.get(abs);
      const command = this.byCommand(abs, seen.commands);
      if (!known)
        seen.written.set(abs, {
          first: found === null && command ? undefined : (found ?? null),
          last: found ?? null,
          later: [],
          unsure: found === undefined || (found !== null && command),
        });
      else if (found === undefined) known.unsure = true;
      else if (!command && !same(known.last, found))
        known.later.push({ from: known.last, to: found });
    }
    return () => {
      for (const abs of files) {
        const file = seen.written.get(abs);
        const left = contentOf(abs);
        if (left === undefined && file) file.unsure = true;
        else if (file) file.last = left ?? null;
      }
    };
  }

  /**
   * Of `files` (relative to `folder`), what someone else changed since `sinceMs`: whole files, and
   * their part of the files the run wrote too. The steps seen in the folder are done with after
   * this.
   */
  others(folder: string, files: readonly string[], sinceMs: number): ChangedByOthers {
    const key = resolve(folder);
    const commands: Command[] = [];
    const written = new Map<string, Written>();
    for (const [cwd, seen] of this.folders)
      if (cwd === key || isInside(key, cwd)) {
        commands.push(...seen.commands.filter((c) => c.to === null || c.to >= sinceMs));
        for (const [abs, file] of seen.written) written.set(abs, file);
        this.folders.delete(cwd);
      }
    const out: ChangedByOthers = { files: [], shared: [] };
    if (!commands.length && !written.size) return out;
    for (const f of files) {
      const abs = join(key, ...f.split("/"));
      const file = written.get(abs);
      if (!file) {
        if (!commands.length || this.after(abs, sinceMs, commands)) out.files.push(f);
        continue;
      }
      if (file.unsure) continue;
      const now = contentOf(abs);
      if (now !== undefined && !same(file.last, now) && !this.byCommand(abs, commands))
        file.later.push({ from: file.last, to: now });
      out.shared.push({ file: f, first: file.first, later: file.later });
    }
    return out;
  }

  /** Whether the file was last written since `sinceMs`, while no command was going on. */
  private after(abs: string, sinceMs: number, commands: readonly Command[]): boolean {
    const at = writtenAt(abs);
    return (
      at !== null && at >= sinceMs && at <= this.now() + SLACK_MS && !this.byCommand(abs, commands)
    );
  }

  /** Whether a command may have written the file last; a file that is gone may be its doing. */
  private byCommand(abs: string, commands: readonly Command[]): boolean {
    if (!commands.length) return false;
    const at = writtenAt(abs);
    if (at === null) return true;
    return commands.some(
      (c) => at >= c.from - SLACK_MS && (c.to === null || at <= c.to + SLACK_MS),
    );
  }
}

function writtenAt(abs: string): number | null {
  return lstatSync(abs, { throwIfNoEntry: false })?.mtimeMs ?? null;
}

/** The file's bytes; null when it is not there; undefined when it is no file to compare. */
function contentOf(abs: string): Buffer | null | undefined {
  try {
    const st = lstatSync(abs, { throwIfNoEntry: false });
    if (!st) return null;
    return st.isFile() && st.size <= READ_MAX_BYTES ? readFileSync(abs) : undefined;
  } catch {
    return undefined;
  }
}

const same = (a: Buffer | null, b: Buffer | null): boolean => (a && b ? a.equals(b) : a === b);
