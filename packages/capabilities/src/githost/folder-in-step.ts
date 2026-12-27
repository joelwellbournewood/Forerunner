import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  type Stats,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import {
  dirname,
  ForerunnerError,
  gitFolderOf,
  join,
  pathsThisComputerCannotHold,
  redact,
  run,
} from "@forerunner/platform";
import { type FileChange, FolderWork, NotWritten, versionName } from "./folder-work.ts";
import { HISTORY_MAX_FILE_BYTES, type StoredFile, shownDifference } from "./git.ts";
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
/** GitHub's default branch as just read, before it is known to follow on what was there. */
const READ_NOW = "refs/forerunner/in-step/read-now";
/** What the folder last sent to the pull request: its own files, and the whole tree it wanted. */
const SENT_FOLDER = "refs/forerunner/in-step/sent-folder";
const SENT_GITHUB = "refs/forerunner/in-step/sent-github";
/** Written before a push: the commit, and what both sides agree on once GitHub has it. */
const PUSHING = "refs/forerunner/in-step/pushing";
const PUSHED_FOLDER = "refs/forerunner/in-step/pushed-folder";
const PUSHED_GITHUB = "refs/forerunner/in-step/pushed-github";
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
  /** The files it is about: one that is gone since is a new question. */
  files: readonly string[];
}

/** Why a file of the folder does not go to GitHub, or one of GitHub's does not come here. */
export type InStepStays =
  | "keys"
  | "local_only"
  | "link"
  | "repository"
  | "big"
  | "name"
  | "clash"
  /** Only said of `owner`'s file: ".gitignore" names it, so the others cannot find the project. */
  | "ignored";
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
  /**
   * The file that says whose project this is (ADR 0137). One of another project, left in the folder
   * from before, never goes up; where both sides have one, GitHub's counts, and nobody is asked.
   */
  owner?: {
    file: string;
    ours: (text: string) => boolean;
    /** GitHub's is one this project took over from: the folder's replaces it. */
    replaces: (text: string) => boolean;
  };
  /** Files the person did not make: not among the ones `many_gone` counts. */
  notCounted?: readonly string[];
  /** What the commit on GitHub says. */
  message: (files: readonly string[]) => string;
  /** Only say what it would do. */
  dry?: boolean;
  /** Asked before anything is written on either side: still wanted? */
  goOn?: () => Promise<boolean>;
  /** Whether the pull request of `IN_STEP_BRANCH` is open, was closed unmerged, or is over. */
  pull?: () => Promise<"open" | "closed" | "none">;
}

export type InStepRound =
  | {
      result: "done";
      /** `owner`'s file in the folder names another project, and GitHub has none: it stayed. */
      strayOwner?: true;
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
      /** The commit was made now; false: GitHub had all of it already. */
      pushed: boolean;
      /** The pull request holds somebody else's changes too. */
      others: boolean;
      /** Nothing was remembered yet, and whether the two sides have something in common. */
      first: boolean;
      common: boolean;
    }
  | { result: "many_gone"; side: "folder" | "github"; files: string[]; of: number }
  /** A file could not be written (open in another program): nothing of the round came down. */
  | { result: "stuck"; file: string }
  | { result: "lfs" }
  /** The branch GitHub had is not there any more. */
  | { result: "branch_gone" }
  /** The repository was made anew: nothing of what was agreed holds, and nothing was copied. */
  | { result: "new_history" }
  /** `goOn` said no. */
  | { result: "held" };

type Tree = Map<string, StoredFile>;
const same = (a: StoredFile | null | undefined, b: StoredFile | null | undefined): boolean =>
  a && b ? a.sha === b.sha && a.mode === b.mode : !a && !b;
const isText = (f: StoredFile): boolean => f.mode.startsWith("100");

/** The line ends of a text: Windows', the others, or some of each (null). */
function endsOf(b: Buffer): "crlf" | "lf" | null {
  const text = b.toString("latin1");
  const all = text.split("\n").length;
  const windows = text.split("\r\n").length;
  return windows === 1 ? "lf" : windows === all ? "crlf" : null;
}
const withLf = (b: Buffer): Buffer =>
  b.includes(0) || !b.includes("\r\n")
    ? b
    : Buffer.from(b.toString("latin1").replaceAll("\r\n", "\n"), "latin1");
/** `b` with the line ends of `like`; as it is when `like` has some of each, or no line end. */
function endsLike(b: Buffer, like: Buffer): Buffer {
  if (b.includes(0) || like.includes(0) || !like.includes("\n")) return b;
  const ends = endsOf(like);
  if (!ends) return b;
  const lf = withLf(b);
  return ends === "crlf"
    ? Buffer.from(lf.toString("latin1").replaceAll("\n", "\r\n"), "latin1")
    : lf;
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
    return r.code === 0 ? shownDifference(r.stdout, max) : [];
  }

  /** Whether both sides ever agreed. */
  async wasInStep(): Promise<boolean> {
    return this.hasRef(IN_STEP_FOLDER);
  }

  /** Forgets what was agreed: another repository is linked, or none. */
  async forgetInStep(): Promise<void> {
    await this.setRefs(
      [
        ...[IN_STEP_FOLDER, IN_STEP_GITHUB, IN_STEP_REMOTE, IN_STEP_PULL, READ_NOW],
        ...[SENT_FOLDER, SENT_GITHUB, PUSHING, PUSHED_FOLDER, PUSHED_GITHUB],
      ].map((r) => [r, null] as const),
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
   * The folder as it is, with the files GitHub has too although `.gitignore` names them. `left`:
   * files that are here but not in the history (too big, or in a repository of their own), so
   * nobody reads them as removed.
   */
  private async folderNow(
    known: readonly Tree[],
  ): Promise<{ tree: string; files: Tree; left: Map<string, "big" | "repository"> }> {
    let tree = await this.tree();
    let files = await this.all(tree);
    const left = new Map<string, "big" | "repository">();
    for (const p of await this.tooBig()) left.set(p, "big");
    const nested = (await this.nestedRepositories()).filter((p) => !files.has(p));
    for (const p of nested) left.set(p, "repository");
    const add: string[] = [];
    for (const p of new Set(known.flatMap((t) => [...t.keys()]))) {
      if (files.has(p) || left.has(p) || underNeverPushed([p], NEVER_PUSHED).length) continue;
      const st = this.statAt(p);
      if (!st) continue;
      if (nested.some((n) => p.startsWith(`${n}/`))) left.set(p, "repository");
      else if (st.isFile() && st.size > HISTORY_MAX_FILE_BYTES) left.set(p, "big");
      else if (st.isFile()) add.push(p);
    }
    if (add.length) {
      this.must(
        await this.git(["add", "-f", "--pathspec-from-file=-", "--pathspec-file-nul"], {
          input: add.map((p) => `:(literal)${p}\0`).join(""),
        }),
        "add",
      );
      tree = this.must(await this.git(["write-tree"]), "write-tree").stdout.trim();
      files = await this.all(tree);
    }
    return { tree, files, left };
  }

  /** null: nothing is there, or a file stands where its folder would be. */
  private statAt(path: string): Stats | null {
    try {
      return lstatSync(this.abs(path), { throwIfNoEntry: false }) ?? null;
    } catch {
      return null;
    }
  }

  /** Of `files`, those a `.gitignore` names: the folder's, or the ones GitHub has. */
  private async ignored(files: readonly string[], github: Tree): Promise<Set<string>> {
    if (!files.length) return new Set();
    const args = ["check-ignore", "-z", "--no-index", "--stdin"];
    const input = files.map((p) => `${p}\0`).join("");
    const read = (r: { code: number | null; stdout: string }) =>
      r.code === 0 ? r.stdout.split("\0").filter(Boolean) : [];
    const here = await this.git(args, { input, maxOutputBytes: 256 * 1024 * 1024 });
    if (here.code !== 0 && here.code !== 1) this.must(here, "check-ignore");
    const out = new Set(read(here));
    const theirs = new Map(
      [...github].filter(([p, f]) => /(^|\/)\.gitignore$/.test(p) && isText(f)),
    );
    if (!theirs.size) return out;
    const temp = mkdtempSync(join(tmpdir(), "forerunner-ignore-"));
    try {
      const opts = { cwd: temp, allowFailure: true, timeoutMs: 60_000 };
      await run(["git", "init", "-q"], { ...opts, allowFailure: false });
      for (const [p, f] of await this.contents(theirs)) {
        const abs = join(temp, ...p.split("/"));
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, f.bytes);
      }
      const there = await run(["git", ...args], {
        ...{ ...opts, input, maxOutputBytes: 256 * 1024 * 1024 },
      });
      if (there.code !== 0 && there.code !== 1) this.must(there, "check-ignore");
      for (const p of read(there)) out.add(p);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
    return out;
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

  /** What GitHub's default branch holds now; a word when the round cannot go on. */
  private async readGitHub(
    req: InStepRequest,
  ): Promise<{ head: string | null } | "branch_gone" | "new_history"> {
    const agreed = await this.refsNamed([IN_STEP_FOLDER, IN_STEP_GITHUB, IN_STEP_REMOTE, PUSHING]);
    const inStep = agreed.has(IN_STEP_FOLDER) && agreed.has(IN_STEP_GITHUB);
    const head = await this.bring(req.url, `refs/heads/${req.branch}`, READ_NOW);
    const was = agreed.get(IN_STEP_REMOTE);
    if (inStep && !head && (await this.all(agreed.get(IN_STEP_GITHUB) as string)).size) {
      const any = this.must(await this.git(["ls-remote", req.url], {}, req.url), "ls-remote");
      if (any.stdout.trim()) return "branch_gone";
      await this.forgetInStep();
      return "new_history";
    }
    if (inStep && head && was && !(await this.mergeBase(was, head))) {
      await this.forgetInStep();
      return "new_history";
    }
    const refs: [string, string | null][] = [[IN_STEP_REMOTE, head]];
    // The app died, or GitHub's answer got lost, after a push: what it carried is agreed.
    const pushing = agreed.get(PUSHING);
    if (pushing) {
      if (head && (await this.isAncestor(pushing, head)))
        for (const [to, from] of [
          [IN_STEP_FOLDER, PUSHED_FOLDER],
          [IN_STEP_GITHUB, PUSHED_GITHUB],
        ] as const)
          refs.push([to, await this.resolveRef(from)]);
      refs.push([PUSHING, null], [PUSHED_FOLDER, null], [PUSHED_GITHUB, null]);
    }
    await this.setRefs(refs);
    return { head };
  }

  private async oneRound(req: InStepRequest): Promise<InStepRound | "moved"> {
    const there = await this.readGitHub(req);
    if (typeof there === "string") return { result: there };
    const { head } = there;
    const had = await this.refsNamed([IN_STEP_FOLDER, IN_STEP_GITHUB, SENT_FOLDER, SENT_GITHUB]);
    let agreedF = had.get(IN_STEP_FOLDER) ?? null;
    let agreedG = had.get(IN_STEP_GITHUB) ?? null;
    const first = !agreedF || !agreedG;
    if (first) agreedF = agreedG = head ? await this.clonedAt() : null;
    const cloned = first && agreedG !== null;
    const base = { f: agreedF ?? EMPTY_TREE, g: agreedG ?? EMPTY_TREE };
    const g: Tree = head ? await this.all(head) : new Map();
    if (await this.usesLfs(g)) return { result: "lfs" };
    const stored = { f: await this.all(base.f), g: await this.all(base.g) };
    const [bf, bg] = [new Map(stored.f), new Map(stored.g)];

    const now = await this.folderNow([g, bg]);
    const { left, files: live } = now;
    const { tree: accepted, mixed } = await this.acceptedOnly(now.tree, req.notAccepted ?? []);
    const f = accepted === now.tree ? live : await this.all(accepted);

    // What went to the pull request and reached GitHub's branch, as it was sent or with what
    // somebody added on top (the pull request was merged): the folder's version came before it.
    const sent = had.has(SENT_FOLDER) ? await this.all(had.get(SENT_FOLDER) as string) : null;
    const pullHas = had.has(SENT_GITHUB) ? await this.all(had.get(SENT_GITHUB) as string) : null;
    if (head && sent && pullHas) {
      const tip = await this.resolveRef(IN_STEP_PULL);
      const merged = tip !== null && (await this.isAncestor(tip, head));
      for (const [p, x] of sent) {
        const [t, w] = [g.get(p), pullHas.get(p)];
        if (!w || !(merged || (t && same(t, w))) || same(t, bg.get(p))) continue;
        bf.set(p, x);
        bg.set(p, w);
      }
    }

    const names = [
      ...new Set([
        ...[...live.keys(), ...f.keys(), ...g.keys(), ...bf.keys(), ...bg.keys()],
        ...left.keys(),
      ]),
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

    const cannotHold = new Set(pathsThisComputerCannotHold([...g.keys()]));
    const ours = new Set(underNeverPushed(names, NEVER_PUSHED));
    const owner = req.owner?.file;
    const ignored = await this.ignored(
      [...f.keys(), ...(owner ? [owner] : [])].filter((p) => !g.has(p) && !ours.has(p)),
      g,
    );
    const size = await this.sizes(
      [...g].filter(([p]) => !same(g.get(p), bg.get(p))).map(([, x]) => x),
    );
    const answers = new Map((req.answers ?? []).map((a) => [a.file, a]));
    const gone = req.manyGone;
    const goneFiles = new Set(gone?.files);
    const back = (side: "folder" | "github", p: string) =>
      gone?.choice === "put_back" && gone.side === side && goneFiles.has(p);
    const viaPull = req.viaPullRequest === true && head !== null;

    // What both sides agree on after this round, and what is written on each.
    const settledF = new Map<string, StoredFile | null>();
    const settledG = new Map<string, StoredFile | null>();
    const up = new Map<string, StoredFile | null>();
    const down = new Map<string, StoredFile | null>();
    /** The folder's version as GitHub writes it, of a file that both sides get put together. */
    const mineThere = new Map<string, StoredFile>();
    const conflicts: InStepConflict[] = [];
    const stays: InStepStay[] = [];
    const waiting = new Set<string>();
    let stray = false;
    if (owner && ignored.has(owner) && existsSync(join(this.opts.cwd, ...owner.split("/"))))
      stays.push({ file: owner, side: "folder", why: "ignored" });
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
      if (x.sha === wasHere.sha) return { mode, sha: wasThere.sha };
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
      const why = left.get(p);
      if (why) {
        stays.push({ file: p, side: "folder", why });
        continue;
      }
      if (mixed.has(p) || !same(live.get(p), f.get(p))) waiting.add(p);
      // Not carried to this side or the other, whoever changed it, and never taken as agreed:
      // the two are different files under one name.
      const odd = (x: StoredFile | null): InStepStays | null =>
        !x || isText(x) ? null : x.mode === "120000" ? "link" : "repository";
      const stayG =
        theirs &&
        (odd(theirs) ??
          (cannotHold.has(p) && !mine ? "name" : null) ??
          ((size.get(theirs.sha) ?? 0) > HISTORY_MAX_FILE_BYTES ? "big" : null));
      if (stayG) {
        stays.push({ file: p, side: "github", why: stayG });
        continue;
      }
      if (ignored.has(p)) {
        // Not for GitHub. One that was removed there stays here: it is the person's own now.
        if (wasF || wasG) for (const m of [settledF, settledG]) m.set(p, null);
        continue;
      }
      if (!byF && !byG) continue;
      const keys = mine !== null && req.holdsKeys?.(p) === true;
      const stayF = odd(mine) ?? (keys ? "keys" : null);
      if (byF && stayF && !(byG && same(mine, theirs))) {
        stays.push({ file: p, side: "folder", why: stayF });
        continue;
      }
      if (mixed.has(p)) continue;
      if (p === req.owner?.file && mine && isText(mine) && !waiting.has(p)) {
        const text = async (x: StoredFile) => (await this.bytes(p, x)).toString("utf8");
        const ours = req.owner.ours(await text(mine));
        if (!theirs && !ours) {
          stray = true;
          continue;
        }
        if (theirs && isText(theirs) && !same(mine, theirs)) {
          const mineCounts = ours && req.owner.replaces(await text(theirs));
          if (mineCounts) agree(p, mine, mine);
          else agree(p, theirs, theirs);
          continue;
        }
      }
      const oneMode = mine && theirs && mine.sha === theirs.sha && byF === byG;
      if (same(mine, theirs) || oneMode) {
        settledF.set(p, mine);
        settledG.set(p, theirs);
        continue;
      }
      if (back("folder", p) && !mine && !byG && theirs && !waiting.has(p)) {
        agree(p, await across(p, theirs, wasG, wasF), theirs);
        continue;
      }
      if (back("github", p) && !theirs && !byF && mine) {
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
        if (withLf(a).equals(withLf(b))) {
          settledF.set(p, mine);
          settledG.set(p, theirs);
          continue;
        }
        const c = wasG && isText(wasG) ? await this.bytes(p, wasG) : null;
        // A file with both kinds of line ends is put together as it is, or not at all.
        const plain = endsOf(a) !== null && endsOf(b) !== null;
        const as = (x: Buffer) => (plain ? withLf(x) : x);
        const both = c && (await this.merged(as(c), as(a), as(b)));
        if (both) {
          const mode = (x: StoredFile, was: StoredFile | undefined, y: StoredFile) =>
            was && x.mode !== was.mode ? x.mode : y.mode;
          const [onF, onG] = plain ? [endsLike(both, a), endsLike(both, b)] : [both, both];
          mineThere.set(p, {
            mode: mine.mode,
            sha: plain ? await this.store(p, endsLike(a, b)) : mine.sha,
          });
          agree(
            p,
            { mode: mode(theirs, wasG, mine), sha: await this.store(p, onF) },
            { mode: mode(mine, wasF, theirs), sha: await this.store(p, onG) },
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
          while (f.has(name) || g.has(name) || live.has(name) || left.has(name))
            name = versionName(p, "from GitHub", ++n);
          agree(name, theirs, theirs);
        }
      }
    }

    // A name that is a file on one side and a folder on the other is carried nowhere.
    const drop = (p: string, side: "folder" | "github", why: InStepStays) => {
      for (const m of [settledF, settledG, up, down]) m.delete(p);
      stays.push({ file: p, side, why });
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
          drop(p, side, "clash");
    }
    // Two names that differ in capitals only, where this computer reads them as one: the file
    // that stays in the folder is not written over. One that was renamed so on GitHub is.
    const held = [...live.keys(), ...left.keys()].filter((p) => down.get(p) !== null);
    const fresh = [...down].filter(([p, x]) => x && !live.has(p)).map(([p]) => p);
    for (const p of pathsThisComputerCannotHold([...held, ...fresh]))
      if (down.has(p) && !live.has(p)) drop(p, "github", "name");

    for (const [by, was, side] of [
      [up, bg, "folder"],
      [down, bf, "github"],
    ] as const) {
      const files = [...by].filter(([, v]) => v === null).map(([p]) => p);
      const said = (p: string) =>
        gone?.choice === "remove" && gone.side === side && goneFiles.has(p);
      const open = files.filter((p) => !said(p));
      if (open.length > 10 && open.length * 2 > was.size - (files.length - open.length))
        return {
          ...{ result: "many_gone", side, files },
          of: was.size - (req.notCounted ?? []).filter((p) => was.has(p)).length,
        };
    }

    const done = {
      result: "done" as const,
      ...(stray ? { strayOwner: true as const } : {}),
      up: [...up.keys()].sort(),
      down: [...down.keys()].sort(),
      removed: [...up, ...down].filter(([, v]) => v === null).map(([p]) => p),
      ...{ conflicts, stays, waiting: [...waiting].sort(), head, first },
      common:
        cloned || !f.size || !g.size || [...settledF.keys()].some((p) => f.has(p) && g.has(p)),
    };
    const pull = viaPull && up.size > 0;
    if (req.dry) return { ...done, commit: null, pull, pushed: false, others: false };

    /** What both sides agree on, when the files in `skip` could not be written in the folder. */
    const agreed = async (skip: ReadonlySet<string>): Promise<[string, string]> => {
      const [toF, toG] = [new Map(bf), new Map(bg)];
      const put = (p: string, onF: StoredFile | null, onG: StoredFile | null) => {
        for (const [m, x] of [
          [toF, onF],
          [toG, onG],
        ] as const)
          if (x) m.set(p, x);
          else m.delete(p);
      };
      for (const [p, onF] of settledF) {
        const onG = settledG.get(p) ?? null;
        const mine = f.get(p) ?? null;
        if (pull && up.has(p)) {
          // GitHub's branch does not have it yet: what is there now was seen, and the folder's
          // version is newer. So nothing is asked or put together a second time.
          const theirs = g.get(p) ?? null;
          if (skip.has(p) || same(theirs, bg.get(p))) continue;
          put(p, theirs && (await across(p, theirs, bg.get(p), bf.get(p))), theirs);
        } else if (!skip.has(p)) put(p, onF, onG);
        // On GitHub, not in the folder yet: the folder's version is in what GitHub has.
        else if (up.has(p)) put(p, mine, mineThere.get(p) ?? mine);
      }
      const write = async (from: string, was: Tree, to: Tree) => {
        const changed = new Map<string, StoredFile | null>();
        for (const p of new Set([...was.keys(), ...to.keys()]))
          if (!same(was.get(p), to.get(p))) changed.set(p, to.get(p) ?? null);
        const tree = await this.treeWith(
          from === EMPTY_TREE ? from : await this.treeOf(from),
          removedFirst(changed),
        );
        return this.commitOf(tree, null, "In step");
      };
      return [await write(base.f, stored.f, toF), await write(base.g, stored.g, toG)];
    };
    const goOn = async () => (await req.goOn?.()) !== false;

    let went = { commit: null as string | null, pushed: false, others: false };
    if (up.size) {
      if (!(await goOn())) return { result: "held" };
      const tree = await this.treeWith(
        head ? await this.treeOf(head) : EMPTY_TREE,
        removedFirst(up),
      );
      if (pull) {
        const r = await this.sendToPull(req, tree, head as string, up, pullHas);
        if (r === "moved") return "moved";
        went = { commit: r.commit, pushed: r.pushed, others: r.others };
        const mine = new Map<string, StoredFile>();
        for (const p of up.keys()) {
          const x = down.has(p) ? down.get(p) : f.get(p);
          // On the same lines as somebody's: theirs is in the pull request, so once it is merged
          // the person is asked.
          const asks =
            r.clashed.has(p) ||
            (pullHas?.has(p) && !sent?.has(p) && same(pullHas.get(p), up.get(p)));
          if (x && !asks) mine.set(p, x);
        }
        await this.setRefs([
          ...(r.commit ? [[IN_STEP_PULL, r.commit] as const] : []),
          [SENT_GITHUB, await this.commitOf(tree, null, "Sent")],
          [SENT_FOLDER, await this.commitOf(await this.treeWith(EMPTY_TREE, mine), null, "Sent")],
        ]);
      } else {
        const sha = await this.commitOn(tree, head ? [head] : [], req.message(done.up));
        const [onF, onG] = await agreed(new Set(down.keys()));
        // Known before GitHub has it: the app can die between its answer and the next line.
        await this.setRefs([
          [PUSHING, sha],
          [PUSHED_FOLDER, onF],
          [PUSHED_GITHUB, onG],
        ]);
        if (!(await this.pushed(req.url, sha, `refs/heads/${req.branch}`))) return "moved";
        await this.setRefs([
          ...([
            [IN_STEP_FOLDER, onF],
            [IN_STEP_GITHUB, onG],
            [IN_STEP_REMOTE, sha],
          ] as const),
          ...[PUSHING, PUSHED_FOLDER, PUSHED_GITHUB].map((r) => [r, null] as const),
        ]);
        went = { commit: sha, pushed: true, others: false };
      }
    }
    const refs = async (skip: ReadonlySet<string>): Promise<[string, string | null][]> => {
      const [onF, onG] = await agreed(skip);
      return [
        [IN_STEP_FOLDER, onF],
        [IN_STEP_GITHUB, onG],
        // Nothing waits in a pull request: what it held says nothing about later versions.
        ...(up.size ? [] : [SENT_FOLDER, SENT_GITHUB].map((r) => [r, null] as [string, null])),
      ];
    };
    if (!down.size) {
      await this.setRefs(await refs(new Set()));
      return { ...done, ...went, pull };
    }
    if (!(await goOn())) return { result: "held" };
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
    return { ...done, down: [...written.keys()].sort(), ...went, pull };
  }

  private async commitOn(tree: string, parents: string[], message: string): Promise<string> {
    return this.must(
      await this.git(["commit-tree", tree, ...parents.flatMap((p) => ["-p", p]), "-m", message]),
      "commit-tree",
    ).stdout.trim();
  }

  /** Never forced; false: the branch is not where it was read. */
  private async pushed(url: string, sha: string, to: string): Promise<boolean> {
    const r = await this.git(["push", url, `${sha}:${to}`], {}, url);
    if (r.code === 0) return true;
    if (/\b(?:fetch first|non-fast-forward|stale info|cannot lock ref)\b/.test(r.stderr))
      return false;
    this.must(r, "push");
    throw new ForerunnerError("provider_error", redact(r.stderr));
  }

  /**
   * `tree` on the branch of the one pull request. While it is open, what somebody else changed
   * on that branch stays; on the same lines theirs counts there, and the person is asked about
   * it once it is merged. One that was closed gets nothing until the folder has something new.
   */
  private async sendToPull(
    req: InStepRequest,
    tree: string,
    head: string,
    up: ReadonlyMap<string, StoredFile | null>,
    sent: Tree | null,
  ): Promise<Sent | "moved"> {
    const to = `refs/heads/${IN_STEP_BRANCH}`;
    const tip = await this.bring(req.url, to, IN_STEP_PULL);
    const state = (await req.pull?.()) ?? (tip ? "open" : "none");
    if (state === "closed" && sent && [...up].every(([p, x]) => same(sent.get(p), x)))
      return { commit: tip, pushed: false, others: false, clashed: new Set() };
    // One already merged starts again from the default branch.
    const goesOn = tip !== null && !(await this.isAncestor(tip, head));
    let wanted = tree;
    let clashed = new Set<string>();
    if (goesOn && state === "open") {
      const from =
        (await this.resolveRef(SENT_GITHUB)) ?? (await this.mergeBase(head, tip)) ?? EMPTY_TREE;
      ({ tree: wanted, clashed } = await this.withOthers(from, tree, tip));
      if ((await this.treeOf(tip)) === wanted && (await this.isAncestor(head, tip)))
        return { commit: tip, pushed: false, others: wanted !== tree, clashed };
    }
    const sha = await this.commitOn(
      wanted,
      goesOn ? [head, tip] : [head],
      req.message([...up.keys()].sort()),
    );
    if (!(await this.pushed(req.url, sha, to))) return "moved";
    return { commit: sha, pushed: true, others: wanted !== tree, clashed };
  }

  /** `tree` with what somebody else changed between `from` and `to`; `clashed`: on its lines. */
  private async withOthers(
    from: string,
    tree: string,
    to: string,
  ): Promise<{ tree: string; clashed: Set<string> }> {
    const clashed = new Set<string>();
    const mine = await this.all(tree);
    const out = new Map<string, StoredFile | null>();
    for (const c of await this.changes(from, to)) {
      const m = mine.get(c.path) ?? null;
      if (same(m, c.to)) continue;
      let next = c.to;
      if (!same(m, c.from)) {
        let both: Buffer | null = null;
        if (m && c.from && c.to && [m, c.from, c.to].every(isText)) {
          const read = (x: StoredFile) => this.bytes(c.path, x);
          both = await this.merged(await read(c.from), await read(c.to), await read(m));
        }
        if (both && c.to) next = { mode: c.to.mode, sha: await this.store(c.path, both) };
        else clashed.add(c.path);
      }
      out.set(c.path, next);
    }
    return { tree: await this.treeWith(tree, removedFirst(out)), clashed };
  }
}

interface Sent {
  commit: string | null;
  pushed: boolean;
  others: boolean;
  clashed: Set<string>;
}

/** Removals before additions, so a name can go from a file to a folder. */
function removedFirst(
  files: ReadonlyMap<string, StoredFile | null>,
): Map<string, StoredFile | null> {
  return new Map([...files].sort((a, b) => Number(a[1] !== null) - Number(b[1] !== null)));
}
