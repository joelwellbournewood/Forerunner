import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import {
  ForerunnerError,
  isGitFolderName,
  writableTreePath,
  writeFileInFolder,
} from "@forerunner/platform";
import { dirname, join, relative, resolve } from "@forerunner/platform/paths";
import { FolderWork } from "./folder-work.ts";
import type { FileBytes, StoredFile } from "./git.ts";
import { NEVER_PUSHED } from "./local-only.ts";

/**
 * The copy of a project that goes to the cloud, and the changes that come back (ADR 0138).
 *
 * Out: one git bundle with one commit, the project's files as they are, without its history.
 * Back: one small bundle per finished task. Both live in a private repository under Forerunner's
 * own data, never in the project's folder. What came back is not trusted: it is read as data,
 * never checked out, and gets into the project through `put` only, file by file.
 */

/** The most a copy may hold, before packing. */
export const CLOUD_COPY_MAX_BYTES = 300 * 1024 * 1024;
/** The name of the copy as it was sent, in the bundles. */
export const CLOUD_START = "start";
/** The branch the cloud works on, in the bundles that come back. */
export const CLOUD_BRANCH = "work";

/** Bytes stay bytes: no line ends changed, no filter run, whatever the project's own rules say. */
const AS_THEY_ARE = "* -text !eol -ident -filter -working-tree-encoding -diff -merge\n";

export interface CloudCopySource {
  /** The git folder that holds the files. */
  gitDir: string;
  /** The commit or tree to copy. */
  rev: string;
}

export interface CloudCopyMade {
  bundle: string;
  files: number;
  bytes: number;
  /** Files that stay here because their name says they hold a key or a password. */
  keptBack: string[];
}

/** One file a finished task changed; null: it was not there, or it is gone. */
export interface CloudFileChange {
  path: string;
  from: FileBytes | null;
  to: FileBytes | null;
}

const lf = (b: Buffer) => Buffer.from(b.toString("latin1").replaceAll("\r\n", "\n"), "latin1");
const crlf = (b: Buffer) => Buffer.from(b.toString("latin1").replaceAll("\n", "\r\n"), "latin1");
const same = (a: Buffer | null, b: Buffer | null) => (a && b ? a.equals(b) : a === b);
const top = (path: string) => (path.split("/")[0] as string).toLowerCase();
const STAYS = new Set(NEVER_PUSHED.map((n) => n.toLowerCase()));

/** What git says when this computer, not the bundle, is at fault. */
const HERE_FAULT = /no space|unable to (?:create|write|open)|permission denied|could not lock/i;

/** Why the cloud may not change this path, or null. */
function refused(path: string, isKeyFile: (path: string) => boolean): string | null {
  if (STAYS.has(top(path)) || isKeyFile(path)) return "it stays on this computer";
  if (path.split("/").some(isGitFolderName)) return "it belongs to git";
  return null;
}

export class CloudCopy extends FolderWork {
  /** `dir`: a folder of Forerunner's own, for this piece of cloud work only. */
  constructor(
    private readonly home: string,
    private readonly isKeyFile: (path: string) => boolean,
  ) {
    super({
      cwd: join(home, "copy"),
      identity: { name: "Forerunner", email: "forerunner@localhost" },
      untranslated: true,
    });
  }

  /**
   * Makes the copy of `source`, and the bundle to send. Links, repositories inside the project,
   * "Local only" and files that hold keys stay here.
   */
  async make(source: CloudCopySource): Promise<CloudCopyMade> {
    const cwd = this.opts.cwd;
    rmSync(cwd, { recursive: true, force: true });
    mkdirSync(cwd, { recursive: true });
    this.must(await this.git(["init", "-q", "-b", "main", cwd]), "init");
    mkdirSync(join(cwd, ".git", "info"), { recursive: true });
    writeFileSync(join(cwd, ".git", "info", "attributes"), AS_THEY_ARE);
    // The project's files are read from its own store while the copy is made; the line goes
    // again below, so the copy never needs that store later.
    const borrowed = join(cwd, ".git", "objects", "info", "alternates");
    mkdirSync(dirname(borrowed), { recursive: true });
    writeFileSync(borrowed, `${resolve(source.gitDir, "objects").replaceAll("\\", "/")}\n`);
    const big = { maxOutputBytes: 256 * 1024 * 1024 };
    const rev = this.must(
      await this.git([
        `--git-dir=${source.gitDir}`,
        "rev-parse",
        "--verify",
        `${source.rev}^{tree}`,
      ]),
      "rev-parse",
    ).stdout.trim();
    const listed = this.must(
      await this.git(["ls-tree", "-r", "-z", "-l", "--full-tree", rev], big),
      "ls-tree",
    );
    const keptBack: string[] = [];
    const goes = new Map<string, StoredFile>();
    let bytes = 0;
    for (const record of listed.stdout.split("\0").filter(Boolean)) {
      const tab = record.indexOf("\t");
      const path = record.slice(tab + 1);
      const [mode = "", type, sha = "", size] = record.slice(0, tab).split(/ +/);
      if (type !== "blob" || !mode.startsWith("100") || STAYS.has(top(path))) continue;
      if (this.isKeyFile(path)) keptBack.push(path);
      else {
        goes.set(path, { mode, sha });
        bytes += Number(size) || 0;
      }
    }
    if (!goes.size)
      throw new ForerunnerError(
        "validation",
        "The project has no files yet that can go to the cloud.",
      );
    const mb = (n: number) => Math.ceil(n / 1024 / 1024);
    if (bytes > CLOUD_COPY_MAX_BYTES)
      throw new ForerunnerError(
        "validation",
        `The project's files are ${mb(bytes)} MB together, and the cloud takes at most ${mb(CLOUD_COPY_MAX_BYTES)} MB.`,
      );
    const tree = await this.withIndex(async (env) => {
      await this.setEntries(goes, env);
      return this.must(await this.git(["write-tree"], { env }), "write-tree").stdout.trim();
    });
    const commit = await this.commitOf(tree, null, "The project as it was sent");
    for (const ref of ["refs/heads/main", `refs/tags/${CLOUD_START}`])
      this.must(await this.git(["update-ref", ref, commit]), "update-ref");
    const bundle = join(this.home, "project.bundle");
    this.must(
      await this.git([
        "bundle",
        "create",
        "-q",
        bundle,
        "HEAD",
        "refs/heads/main",
        `refs/tags/${CLOUD_START}`,
      ]),
      "bundle create",
    );
    rmSync(borrowed, { force: true });
    this.must(await this.git(["bundle", "unbundle", bundle]), "bundle unbundle");
    return { bundle, files: goes.size, bytes, keptBack: keptBack.sort() };
  }

  /**
   * Takes in the bundle of finished task number `n` (1, 2, ...) as commit `sha`, or refuses it:
   * it must hold that commit, made on top of the task taken in before it (or of the start).
   */
  async take(n: number, bundle: string, sha: string): Promise<void> {
    if (!/^[0-9a-f]{40}$/.test(sha))
      throw new ForerunnerError("validation", "the cloud named no commit");
    const from = resolve(bundle);
    const got = await this.git(["-c", "transfer.fsckObjects=true", "bundle", "unbundle", from]);
    // A fault of this computer says nothing of the bundle: it is tried again.
    if (got.code !== 0 && !HERE_FAULT.test(got.stderr))
      throw new ForerunnerError("validation", "the cloud's work cannot be read");
    this.must(got, "bundle unbundle");
    const before = await this.before(n);
    if (!(await this.hasRef(sha)) || !(await this.isAncestor(before, sha)))
      throw new ForerunnerError(
        "validation",
        "the cloud's work does not follow from what was sent",
      );
    this.must(await this.git(["update-ref", `refs/done/${n}`, sha]), "update-ref");
  }

  private async before(n: number): Promise<string> {
    for (let i = n - 1; i > 0; i--)
      if (await this.hasRef(`refs/done/${i}`)) return `refs/done/${i}`;
    return `refs/tags/${CLOUD_START}`;
  }

  /**
   * What finished task number `n` changed. Refused as a whole when it changed something it may
   * not (a link, a repository, a file that stays here): half a task is worse than none.
   */
  async changesOf(n: number): Promise<CloudFileChange[]> {
    const changes = await this.changes(await this.before(n), `refs/done/${n}`, true);
    for (const c of changes) {
      const why = refused(c.path, this.isKeyFile);
      if (why) throw new ForerunnerError("validation", `the cloud changed ${c.path}, but ${why}`);
      if (c.to?.mode === "160000")
        throw new ForerunnerError(
          "validation",
          `the cloud made a repository of its own in ${c.path}, and its files did not come along`,
        );
      if (c.to && !c.to.mode.startsWith("100"))
        throw new ForerunnerError("validation", `the cloud made a link of ${c.path}`);
    }
    const side = (of: "from" | "to") =>
      new Map(changes.flatMap((c) => (c[of] ? [[c.path, c[of]] as const] : [])));
    const [was, is] = [await this.contents(side("from")), await this.contents(side("to"))];
    return changes.map((c) => ({
      path: c.path,
      from: was.get(c.path) ?? null,
      to: is.get(c.path) ?? null,
    }));
  }

  /**
   * Makes these changes in the folder `dir`, on top of what is there now: a file changed
   * meanwhile gets both changes, with the line ends it has. All or nothing: where the same lines
   * changed, or a file cannot be written, `dir` stays as it was and the paths come back.
   */
  async put(
    dir: string,
    changes: readonly CloudFileChange[],
  ): Promise<{ ok: true; files: string[] } | { ok: false; clash: string[] }> {
    const clash: string[] = [];
    const writes: { path: string; abs: string; was: Buffer | null; to: Buffer | null }[] = [];
    for (const c of changes) {
      const abs = writableTreePath(dir, c.path);
      const here = abs ? readHere(abs) : undefined;
      if (!abs || here === undefined) {
        clash.push(c.path);
        continue;
      }
      const to = await this.newBytes(c, here);
      const mode = !!to && process.platform !== "win32" && c.from?.mode !== c.to?.mode;
      if (to === undefined) clash.push(c.path);
      else if (mode || !same(to, here)) writes.push({ path: c.path, abs, was: here, to });
    }
    if (clash.length) return { ok: false, clash };
    const done: typeof writes = [];
    for (const w of writes) {
      try {
        done.push(w);
        write(dir, w.abs, w.to);
        const mode = changes.find((c) => c.path === w.path)?.to?.mode;
        if (w.to && process.platform !== "win32" && mode)
          chmodSync(w.abs, mode === "100755" ? 0o755 : 0o644);
      } catch {
        for (const d of done.reverse()) write(dir, d.abs, d.was);
        return { ok: false, clash: [w.path] };
      }
    }
    return { ok: true, files: writes.map((w) => w.path).sort() };
  }

  /** What the file here becomes; undefined: the two do not go together. */
  private async newBytes(
    c: CloudFileChange,
    here: Buffer | null,
  ): Promise<Buffer | null | undefined> {
    const [from, to] = [c.from?.bytes ?? null, c.to?.bytes ?? null];
    if (same(here, to)) return here;
    if (same(here, from)) return to;
    if (!here || !from) return undefined;
    const ends = here.includes("\r\n") && !from.includes("\r\n");
    const plain = ends ? lf(here) : here;
    if (!to) return same(plain, from) ? null : undefined;
    const out = await this.merged(from, to, plain);
    return out ? (ends ? crlf(out) : out) : undefined;
  }
}

/** The bytes at `abs`; null: nothing is there; undefined: something that is no plain file. */
function readHere(abs: string): Buffer | null | undefined {
  try {
    if (!lstatSync(abs).isFile()) return undefined;
    return readFileSync(abs);
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "ENOENT" ? null : undefined;
  }
}

function write(dir: string, abs: string, bytes: Buffer | null): void {
  if (bytes) {
    writeFileInFolder(dir, abs, bytes);
    return;
  }
  rmSync(abs, { force: true });
  // git keeps no empty folder, so one that is empty now goes with its last file.
  for (let at = dirname(abs); relative(dir, at) && at.startsWith(dir); at = dirname(at)) {
    try {
      rmdirSync(at);
    } catch {
      return;
    }
  }
}
