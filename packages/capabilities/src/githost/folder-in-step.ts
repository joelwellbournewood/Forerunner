import { existsSync } from "node:fs";
import {
  ForerunnerError,
  gitFolderOf,
  join,
  pathsThisComputerCannotHold,
  redact,
  run,
} from "@forerunner/platform";
import { type FileChange, FolderWork, NotWritten, versionName } from "./folder-work.ts";
import { HISTORY_MAX_FILE_BYTES, type StoredFile } from "./git.ts";
import { NEVER_PUSHED, underNeverPushed } from "./local-only.ts";
import { acceptedRef, didRefs, outRef } from "./task-refs.ts";

/**
 * A project's folder and its GitHub repository kept in step (ADR 0135). Every file has three
 * versions: as both sides last agreed, the folder's now, GitHub's now. What only one side changed
 * goes to the other; what both changed on different lines is put together; what both changed on the
 * same lines stays as it is on both sides until the person says which counts.
 *
 * "As both sides agreed" is two trees, the folder's and GitHub's: they may differ and still agree
 * (Windows line ends; a file that is not brought to this computer).
 */

export const IN_STEP_FOLDER = "refs/forerunner/in-step/folder";
export const IN_STEP_GITHUB = "refs/forerunner/in-step/github";
/** GitHub's default branch as last fetched. */
export const IN_STEP_REMOTE = "refs/forerunner/in-step/remote";
/** The branch of the one pull request, where the default branch takes no direct commit. */
export const IN_STEP_BRANCH = "forerunner/folder-changes";
const IN_STEP_PULL = "refs/forerunner/in-step/pull";
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/** The person's answer to a file both sides changed. */
export type InStepChoice = "folder" | "github" | "both";
export interface InStepConflict {
  file: string;
  /** The versions it is about (a stored name each; null: removed on that side). */
  folder: string | null;
  github: string | null;
}
export interface InStepAnswer extends InStepConflict {
  choice: InStepChoice;
}

/** Many files are gone from `side`: remove them on the other one too, or bring them back here. */
export interface InStepGoneAnswer {
  side: "folder" | "github";
  choice: "remove" | "put_back";
}

/** Why a file of the folder does not go to GitHub, or one of GitHub's does not come here. */
export type InStepStays = "keys" | "local_only" | "link" | "repository" | "big" | "name" | "clash";
export interface InStepStay {
  file: string;
  side: "folder" | "github";
  why: InStepStays;
}

export interface InStepRequest {
  /** The repository's clone URL and its default branch. */
  url: string;
  branch: string;
  /** The default branch takes no direct commit: the changes go to `IN_STEP_BRANCH`. */
  viaPullRequest?: boolean;
  /** Tasks whose work in the folder nobody accepted yet: it stays out. */
  notAccepted?: readonly string[];
  /** Files that hold passwords or keys, by name. */
  holdsKeys?: (path: string) => boolean;
  answers?: readonly InStepAnswer[];
  /** The person's answer to `many_gone`: remove the files on the other side too, or put them back. */
  manyGone?: InStepGoneAnswer;
  /** What the commit on GitHub says. */
  message: (files: readonly string[]) => string;
  /** Only say what it would do. */
  dry?: boolean;
}

export type InStepRound =
  | {
      result: "done";
      up: string[];
      down: string[];
      /** Of these: the ones that are removed there, or here. */
      removed: string[];
      conflicts: InStepConflict[];
      stays: InStepStay[];
      /** Files that wait for a task's review. */
      waiting: string[];
      /** GitHub's default branch now; null for a repository without a commit. */
      head: string | null;
      /** The commit on GitHub with what went up, and whether it waits in a pull request. */
      commit: string | null;
      pull: boolean;
      /** Nothing was remembered yet, and whether the two sides have something in common. */
      first: boolean;
      common: boolean;
    }
  | { result: "many_gone"; side: "folder" | "github"; gone: number; of: number }
  /** A file could not be written (open in another program): nothing of the round came down. */
  | { result: "stuck"; file: string }
  | { result: "lfs" }
  /** The branch GitHub had is not there any more. */
  | { result: "branch_gone" };

type Tree = Map<string, StoredFile>;
const same = (a: StoredFile | null | undefined, b: StoredFile | null | undefined): boolean =>
  a && b ? a.sha === b.sha && a.mode === b.mode : !a && !b;
const isText = (f: StoredFile): boolean => f.mode.startsWith("100");

const crlf = (b: Buffer): boolean => b.includes("\r\n");
const withLf = (b: Buffer): Buffer =>
  b.includes(0) || !crlf(b)
    ? b
    : Buffer.from(b.toString("latin1").replaceAll("\r\n", "\n"), "latin1");
/** `b` with the line ends of `like`. */
function endsLike(b: Buffer, like: Buffer): Buffer {
  if (b.includes(0) || like.includes(0) || !like.includes("\n")) return b;
  const lf = withLf(b);
  return crlf(like) ? Buffer.from(lf.toString("latin1").replaceAll("\n", "\r\n"), "latin1") : lf;
}

/** Of `files`, those whose name is a folder of another one: no computer can hold both. */
function clashes(files: Iterable<string>): Set<string> {
  const all = new Set(files);
  const out = new Set<string>();
  for (const f of all)
    for (let i = f.indexOf("/"); i > 0; i = f.indexOf("/", i + 1))
      if (all.has(f.slice(0, i))) out.add(f.slice(0, i));
  return out;
}

export class FolderInStep extends FolderWork {
  /** Every file of a tree. */
  private async all(tree: string): Promise<Tree> {
    const r = this.must(
      await this.git(["ls-tree", "-r", "-z", "--full-tree", tree], {
        maxOutputBytes: 512 * 1024 * 1024,
      }),
      "ls-tree",
    );
    const out: Tree = new Map();
    for (const rec of r.stdout.split("\0")) {
      const tab = rec.indexOf("\t");
      const [mode, , sha] = rec.slice(0, tab).split(" ");
      if (tab > 0 && mode && sha) out.set(rec.slice(tab + 1), { mode, sha });
    }
    return out;
  }

  private async bytes(path: string, f: StoredFile): Promise<Buffer> {
    return (await this.contents(new Map([[path, f]]))).get(path)?.bytes as Buffer;
  }

  /** The commit `ref` of the repository names now; null: no such branch. */
  private async there(url: string, ref: string): Promise<string | null> {
    const r = this.must(await this.git(["ls-remote", url, ref], {}, url), "ls-remote");
    return /^([0-9a-f]{40,64})\t/m.exec(r.stdout)?.[1] ?? null;
  }

  private async bring(url: string, from: string, to: string): Promise<string | null> {
    const sha = await this.there(url, from);
    if (!sha) return null;
    if ((await this.resolveRef(to)) !== sha)
      this.must(await this.git(["fetch", "--no-tags", url, `+${from}:${to}`], {}, url), "fetch");
    return this.resolveRef(to);
  }

  /** GitHub's default branch has moved since the last round (one short question to GitHub). */
  async movedThere(url: string, branch: string): Promise<boolean> {
    return (
      (await this.there(url, `refs/heads/${branch}`)) !== (await this.resolveRef(IN_STEP_REMOTE))
    );
  }

  /** The lines in which the two versions of a file differ, for the question about it. */
  async difference(c: InStepConflict, max = 40): Promise<string[]> {
    if (!c.folder || !c.github) return [];
    const r = await this.git(["diff", "--no-color", "--unified=1", c.folder, c.github], {
      maxOutputBytes: 256 * 1024,
    });
    if (r.code !== 0 || /^Binary files /m.test(r.stdout)) return [];
    const lines = r.stdout
      .split("\n")
      .filter((l) => /^[-+ ]/.test(l) && !/^(?:---|\+\+\+) /.test(l));
    const shown = lines
      .slice(0, max)
      .map((l) => redact(l.replace(/\r$/, "")))
      .map((l) => (l.length > 160 ? `${l.slice(0, 159)}…` : l));
    return lines.length > max ? [...shown, `… and ${lines.length - max} more lines`] : shown;
  }

  /** Whether both sides ever agreed. */
  async wasInStep(): Promise<boolean> {
    return this.hasRef(IN_STEP_FOLDER);
  }

  /** Forgets what was agreed: another repository is linked, or none. */
  async forgetInStep(): Promise<void> {
    await this.setRefs(
      [IN_STEP_FOLDER, IN_STEP_GITHUB, IN_STEP_REMOTE, IN_STEP_PULL].map((r) => [r, null] as const),
    );
  }

  /**
   * The folder is a clone with a history of the person's own: the newest commit of theirs that
   * GitHub has too. Their git is only read, for the names of its commits.
   */
  private async clonedAt(): Promise<string | null> {
    const own = join(this.opts.cwd, ".git");
    if (gitFolderOf(this.opts.cwd) === own || !existsSync(own)) return null;
    const env = { ...process.env, GIT_DIR: own, GIT_WORK_TREE: undefined };
    const listed = await run(["git", "rev-list", "--max-count=1000", "HEAD"], {
      ...{ cwd: this.opts.cwd, allowFailure: true, timeoutMs: 60_000, env },
    }).catch(() => null);
    const theirs = listed?.code === 0 ? listed.stdout.split(/\s+/).filter(Boolean) : [];
    if (!theirs.length) return null;
    const known = this.must(
      await this.git(["cat-file", "--batch-check=%(objectname) %(objecttype)"], {
        input: `${theirs.join("\n")}\n`,
      }),
      "cat-file --batch-check",
    );
    for (const line of known.stdout.split("\n")) {
      const sha = /^([0-9a-f]{40,64}) commit$/.exec(line)?.[1];
      if (sha && (await this.isAncestor(sha, IN_STEP_REMOTE))) return sha;
    }
    return null;
  }

  /** The folder without the work nobody accepted, and the files where that cannot be told apart. */
  private async acceptedOnly(
    now: string,
    tasks: readonly string[],
  ): Promise<{ tree: string; mixed: Set<string> }> {
    let tree = now;
    const mixed = new Set<string>();
    for (const task of tasks) {
      // Work the person took out is not in the folder.
      if (await this.hasRef(outRef(task))) continue;
      const accepted = await this.resolveRef(acceptedRef(task));
      for (const r of await this.runsOf(didRefs(task))) {
        if (r.sha === accepted) break;
        const without = await this.without(tree, r.sha);
        if (without) tree = without;
        else for (const c of await this.changeOf(r.sha)) mixed.add(c.path);
      }
    }
    return { tree, mixed };
  }

  /** Whether the repository keeps files with Git LFS (a clone here would hold only pointers). */
  private async usesLfs(github: Tree): Promise<boolean> {
    const files = new Map(
      [...github].filter(([p, f]) => /(^|\/)\.gitattributes$/.test(p) && isText(f)),
    );
    for (const f of (await this.contents(files)).values())
      if (/\bfilter=lfs\b/.test(f.bytes.toString("utf8"))) return true;
    return false;
  }

  private async sizes(files: Iterable<StoredFile>): Promise<Map<string, number>> {
    const names = [...new Set([...files].map((f) => f.sha))];
    if (!names.length) return new Map();
    const r = this.must(
      await this.git(["cat-file", "--batch-check=%(objectname) %(objectsize)"], {
        input: `${names.join("\n")}\n`,
        maxOutputBytes: 256 * 1024 * 1024,
      }),
      "cat-file --batch-check",
    );
    return new Map(
      r.stdout
        .split("\n")
        .map((l) => l.split(" "))
        .map(([sha = "", n]) => [sha, Number(n)]),
    );
  }

  /**
   * One round (see the module comment). The caller holds the folder (`inWorktree`), has ended what
   * a killed process left there (`settle`), and no task works in it.
   */
  async round(req: InStepRequest): Promise<InStepRound> {
    for (let tries = 0; ; tries++) {
      const r = await this.oneRound(req);
      if (r !== "moved") return r;
      if (tries === 4)
        throw new ForerunnerError("provider_error", "GitHub kept changing during the round");
    }
  }

  private async oneRound(req: InStepRequest): Promise<InStepRound | "moved"> {
    const head = await this.bring(req.url, `refs/heads/${req.branch}`, IN_STEP_REMOTE);
    const had = await this.refsNamed([IN_STEP_FOLDER, IN_STEP_GITHUB]);
    let agreedF = had.get(IN_STEP_FOLDER) ?? null;
    let agreedG = had.get(IN_STEP_GITHUB) ?? null;
    const first = !agreedF || !agreedG;
    if (!head && !first && (await this.all(agreedG as string)).size)
      return { result: "branch_gone" };
    if (first) agreedF = agreedG = head ? await this.clonedAt() : null;
    const cloned = first && agreedG !== null;
    const [baseF, baseG] = [agreedF ?? EMPTY_TREE, agreedG ?? EMPTY_TREE];

    const now = await this.tree();
    const { tree: accepted, mixed } = await this.acceptedOnly(now, req.notAccepted ?? []);
    const live = await this.all(now);
    const f = accepted === now ? live : await this.all(accepted);
    const g: Tree = head ? await this.all(head) : new Map();
    const bf = await this.all(baseF);
    const bg = baseG === baseF ? new Map(bf) : await this.all(baseG);
    if (await this.usesLfs(g)) return { result: "lfs" };

    const names = [
      ...new Set([...live.keys(), ...f.keys(), ...g.keys(), ...bf.keys(), ...bg.keys()]),
    ].sort();
    // A clone whose files have Windows line ends: they agree with GitHub's as they are.
    const pairs = first
      ? names.filter((p) => {
          const [a, b] = [f.get(p), g.get(p)];
          return a && b && isText(a) && isText(b) && a.sha !== b.sha;
        })
      : [];
    if (pairs.length) {
      const of = (t: Tree) => new Map(pairs.map((p) => [p, t.get(p) as StoredFile]));
      const [mine, theirs] = [await this.contents(of(f)), await this.contents(of(g))];
      const common = cloned
        ? await this.contents(new Map([...bg].filter(([p]) => mine.has(p))))
        : null;
      for (const p of pairs) {
        const [a, b] = [mine.get(p)?.bytes, theirs.get(p)?.bytes] as [Buffer, Buffer];
        const c = common?.get(p)?.bytes;
        if (withLf(a).equals(withLf(b))) {
          bf.set(p, f.get(p) as StoredFile);
          bg.set(p, g.get(p) as StoredFile);
        } else if (c && withLf(a).equals(withLf(c))) bf.set(p, f.get(p) as StoredFile);
      }
    }

    const cannotHold = new Set(
      pathsThisComputerCannotHold([...new Set([...f.keys(), ...g.keys()])]),
    );
    const ours = new Set(underNeverPushed(names, NEVER_PUSHED));
    const size = await this.sizes(
      [...g].filter(([p]) => !same(g.get(p), bg.get(p))).map(([, x]) => x),
    );
    const answers = new Map((req.answers ?? []).map((a) => [a.file, a]));

    // What both sides agree on after this round, and what is written on each.
    const settledF = new Map<string, StoredFile | null>();
    const settledG = new Map<string, StoredFile | null>();
    const up = new Map<string, StoredFile | null>();
    const down = new Map<string, StoredFile | null>();
    const conflicts: InStepConflict[] = [];
    const stays: InStepStay[] = [];
    const waiting = new Set<string>();
    const agree = (p: string, onF: StoredFile | null, onG: StoredFile | null) => {
      settledF.set(p, onF);
      settledG.set(p, onG);
      if (!same(onF, f.get(p))) down.set(p, onF);
      if (!same(onG, g.get(p))) up.set(p, onG);
    };
    /** A version of one side as the other side writes it: its line ends and its mode. */
    const across = async (
      p: string,
      x: StoredFile,
      wasHere: StoredFile | undefined,
      wasThere: StoredFile | undefined,
    ): Promise<StoredFile> => {
      if (!wasHere || !wasThere || !isText(x) || !isText(wasHere) || !isText(wasThere)) return x;
      const mode = x.mode === wasHere.mode ? wasThere.mode : x.mode;
      if (wasHere.sha === wasThere.sha) return { mode, sha: x.sha };
      const bytes = endsLike(await this.bytes(p, x), await this.bytes(p, wasThere));
      return { mode, sha: await this.store(p, bytes) };
    };

    for (const p of names) {
      const [mine, theirs] = [f.get(p) ?? null, g.get(p) ?? null];
      const [wasF, wasG] = [bf.get(p), bg.get(p)];
      const [byF, byG] = [!same(mine, wasF), !same(theirs, wasG)];
      if (ours.has(p)) {
        if (mine) stays.push({ file: p, side: "folder", why: "local_only" });
        continue;
      }
      if (mixed.has(p) || !same(live.get(p), f.get(p))) waiting.add(p);
      // Not carried to this side or the other, whoever changed it.
      const odd = (x: StoredFile | null): InStepStays | null =>
        !x || isText(x) ? null : x.mode === "120000" ? "link" : "repository";
      const stayG =
        theirs &&
        (odd(theirs) ??
          (cannotHold.has(p) && !mine ? "name" : null) ??
          ((size.get(theirs.sha) ?? 0) > HISTORY_MAX_FILE_BYTES ? "big" : null));
      if (stayG && theirs) {
        // It stays on GitHub alone; what the folder holds under that name is left as it is.
        if (byG || !mine) stays.push({ file: p, side: "github", why: stayG });
        settledG.set(p, theirs);
        settledF.set(p, mine);
        continue;
      }
      if (!byF && !byG) continue;
      const keys = mine !== null && req.holdsKeys?.(p) === true;
      const stayF = odd(mine) ?? (keys ? "keys" : null);
      if (byF && stayF) {
        if (!byG) {
          stays.push({ file: p, side: "folder", why: stayF });
          continue;
        }
        if (!theirs || !same(mine, theirs)) {
          stays.push({ file: p, side: "folder", why: stayF });
          continue;
        }
      }
      if (mixed.has(p)) continue;
      if (same(mine, theirs) || (mine && theirs && mine.sha === theirs.sha)) {
        settledF.set(p, mine);
        settledG.set(p, theirs);
        continue;
      }
      const back = req.manyGone?.choice === "put_back" ? req.manyGone.side : null;
      if (back === "folder" && !mine && !byG && theirs && !waiting.has(p)) {
        agree(p, await across(p, theirs, wasG, wasF), theirs);
        continue;
      }
      if (back === "github" && !theirs && !byF && mine) {
        agree(p, mine, await across(p, mine, wasF, wasG));
        continue;
      }
      if (!byG) {
        agree(p, mine, mine && (await across(p, mine, wasF, wasG)));
        continue;
      }
      // From here on something would be written in the folder: not over a task's open work.
      if (waiting.has(p)) continue;
      if (!byF) {
        agree(p, theirs && (await across(p, theirs, wasG, wasF)), theirs);
        continue;
      }
      if (mine && theirs && isText(mine) && isText(theirs)) {
        const [a, b] = [await this.bytes(p, mine), await this.bytes(p, theirs)];
        const c = wasG && isText(wasG) ? await this.bytes(p, wasG) : null;
        const both = withLf(a).equals(withLf(b))
          ? b
          : c && (await this.merged(withLf(c), withLf(a), withLf(b)));
        if (both) {
          const mode = (x: StoredFile, was: StoredFile | undefined, y: StoredFile) =>
            was && x.mode !== was.mode ? x.mode : y.mode;
          agree(
            p,
            { mode: mode(theirs, wasG, mine), sha: await this.store(p, endsLike(both, a)) },
            { mode: mode(mine, wasF, theirs), sha: await this.store(p, endsLike(both, b)) },
          );
          continue;
        }
      }
      const asked = { file: p, folder: mine?.sha ?? null, github: theirs?.sha ?? null };
      const said = answers.get(p);
      if (!said || said.folder !== asked.folder || said.github !== asked.github) {
        conflicts.push(asked);
        continue;
      }
      if (said.choice === "github") agree(p, theirs, theirs);
      else agree(p, mine, mine);
      if (said.choice === "both" && theirs) {
        if (!mine) agree(p, theirs, theirs);
        else {
          let n = 1;
          let name = versionName(p, "from GitHub", n);
          while (f.has(name) || g.has(name) || live.has(name))
            name = versionName(p, "from GitHub", ++n);
          agree(name, theirs, theirs);
        }
      }
    }

    // A name that is a file on one side and a folder on the other is carried nowhere.
    const drop = (p: string, side: "folder" | "github") => {
      for (const m of [settledF, settledG, up, down]) m.delete(p);
      stays.push({ file: p, side, why: "clash" });
    };
    const after = (t: Tree, by: ReadonlyMap<string, StoredFile | null>) =>
      [...t.keys(), ...by.keys()].filter((p) => by.get(p) !== null);
    for (const [t, by, side] of [
      [g, up, "folder"],
      [live, down, "github"],
    ] as const) {
      const both = clashes(after(t, by));
      for (const p of [...by.keys()])
        if (by.get(p) && (both.has(p) || [...both].some((c) => p.startsWith(`${c}/`))))
          drop(p, side);
    }

    for (const [by, was, side] of [
      [up, bg, "folder"],
      [down, bf, "github"],
    ] as const) {
      const gone = [...by.values()].filter((v) => v === null).length;
      if (req.manyGone?.side !== side && gone > 10 && gone * 2 > was.size)
        return { result: "many_gone", side, gone, of: was.size };
    }

    const done = {
      result: "done" as const,
      up: [...up.keys()].sort(),
      down: [...down.keys()].sort(),
      removed: [...up, ...down].filter(([, v]) => v === null).map(([p]) => p),
      ...{ conflicts, stays, waiting: [...waiting].sort(), head, first },
      common:
        cloned || !f.size || !g.size || [...settledF.keys()].some((p) => f.has(p) && g.has(p)),
    };
    const pull = req.viaPullRequest === true && head !== null && up.size > 0;
    if (req.dry) return { ...done, commit: null, pull };

    let commit: string | null = null;
    if (up.size) {
      const tree = await this.treeWith(
        head ? await this.treeOf(head) : EMPTY_TREE,
        removedFirst(up),
      );
      commit = await this.send(req, tree, head, done.up);
      if (commit === "moved") return "moved";
      // What waits in a pull request is agreed only once GitHub's default branch has it.
      if (pull) for (const p of up.keys()) for (const m of [settledF, settledG]) m.delete(p);
    }
    const refs = async (skip: ReadonlySet<string>): Promise<[string, string][]> => {
      const kept = (m: Map<string, StoredFile | null>) =>
        removedFirst(new Map([...m].filter(([p]) => !skip.has(p))));
      const whole = async (base: string, was: Tree, m: Map<string, StoredFile | null>) => {
        // `pairs` changed the common version of some files (line ends).
        const all = first
          ? new Map([...pairs.map((p) => [p, was.get(p) ?? null] as const), ...m])
          : m;
        const tree = await this.treeWith(
          base === EMPTY_TREE ? base : await this.treeOf(base),
          kept(all),
        );
        return this.commitOf(tree, null, "In step");
      };
      return [
        [IN_STEP_FOLDER, await whole(baseF, bf, settledF)],
        [IN_STEP_GITHUB, await whole(baseG, bg, settledG)],
        ...(commit && !pull ? [[IN_STEP_REMOTE, commit] as [string, string]] : []),
      ];
    };
    if (!down.size) {
      await this.setRefs(await refs(new Set()));
      return { ...done, commit, pull };
    }
    const changes: FileChange[] = [...down].map(([path, to]) => ({
      ...{ path, from: live.get(path) ?? null, to },
    }));
    // A removed file first: its name may be a folder of the next one.
    changes.sort((a, b) => Number(a.to !== null) - Number(b.to !== null));
    let kept: string[];
    try {
      kept = (await this.move(changes, null)).kept.map((k) => k.file);
    } catch (e) {
      if (!(e instanceof NotWritten)) throw e;
      this.undoMove();
      await this.setRefs(await refs(new Set(down.keys())));
      return { result: "stuck", file: e.file };
    }
    const skip = new Set(kept);
    const written = new Map([...down].filter(([p]) => !skip.has(p)));
    // Known to the history from now on, also a file `.gitignore` names (GitHub has it all the same).
    await this.setEntries(removedFirst(written), {
      GIT_INDEX_FILE: join(gitFolderOf(this.opts.cwd), "index"),
    });
    await this.record(await refs(skip));
    return { ...done, down: [...written.keys()].sort(), commit, pull };
  }

  /** `tree` as a commit on GitHub; "moved" when the branch is not where it was read. */
  private async send(
    req: InStepRequest,
    tree: string,
    head: string | null,
    files: readonly string[],
  ): Promise<string> {
    let parents = head ? [head] : [];
    let to = `refs/heads/${req.branch}`;
    if (req.viaPullRequest && head) {
      to = `refs/heads/${IN_STEP_BRANCH}`;
      const tip = await this.bring(req.url, to, IN_STEP_PULL);
      if (tip && (await this.isAncestor(head, tip)) && (await this.treeOf(tip)) === tree)
        return tip;
      // On top of the branch as it is, never forced. One already merged starts again from main.
      if (tip && !(await this.isAncestor(tip, head))) parents = [head, tip];
    }
    const args = parents.flatMap((p) => ["-p", p]);
    const sha = this.must(
      await this.git(["commit-tree", tree, ...args, "-m", req.message(files)]),
      "commit-tree",
    ).stdout.trim();
    const r = await this.git(["push", req.url, `${sha}:${to}`], {}, req.url);
    if (r.code === 0) return sha;
    if (/\b(?:fetch first|non-fast-forward|stale info|cannot lock ref)\b/.test(r.stderr))
      return "moved";
    this.must(r, "push");
    throw new ForerunnerError("provider_error", redact(r.stderr));
  }
}

/** Removals before additions, so a name can go from a file to a folder. */
function removedFirst(
  files: ReadonlyMap<string, StoredFile | null>,
): Map<string, StoredFile | null> {
  return new Map([...files].sort((a, b) => Number(a[1] !== null) - Number(b[1] !== null)));
}
