import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { basename, join, type RunOptions, type RunResult, run } from "@forerunner/platform";
import { describe, expect, it } from "vitest";
import {
  GitOps,
  gitAuthFor,
  gitConfigEnv,
  lfsTokenEnv,
  redactToken,
  tokenHeaderKey,
} from "../src/githost/git.ts";
import {
  copyLocalOnlyBack,
  dropKeptSame,
  excludeCommandCaches,
  excludeNeverPushed,
  hasLocalOnlyCopy,
  isNeverPushed,
  keepLocalOnlyFromCheckout,
  NEVER_PUSHED,
} from "../src/githost/local-only.ts";

const identity = { name: "Test", email: "test@example.test" };

/** The `*.extraheader` entries a recorded env passes through GIT_CONFIG_*, in order. */
function headerEntries(env: NodeJS.ProcessEnv): [string, string][] {
  return [...Array(Number(env.GIT_CONFIG_COUNT ?? 0)).keys()]
    .map((i): [string, string] => [
      env[`GIT_CONFIG_KEY_${i}`] ?? "",
      env[`GIT_CONFIG_VALUE_${i}`] ?? "",
    ])
    .filter(([k]) => k.startsWith("http.") && k.endsWith(".extraheader"));
}

/**
 * Review of U-110 (round 2): what Git LFS would send for `repo` if it picked each key at the
 * repository's address (with or without its trailing slash). It reads the same GIT_CONFIG_*
 * entries as git but takes one key, chosen at random between equally good ones, and sends every
 * non-empty value of it (an empty value resets nothing there). So each list must be exactly ours.
 */
function lfsPicks(env: NodeJS.ProcessEnv, repo: string): Map<string, string[]> {
  const picks = new Map<string, string[]>();
  for (const [k, v] of headerEntries(env)) {
    if (k.slice("http.".length, -".extraheader".length).replace(/\/+$/, "") !== repo) continue;
    picks.set(k, [...(picks.get(k) ?? []), ...(v ? [v] : [])]);
  }
  return picks;
}

async function bareRepo(): Promise<{ bare: string; url: string }> {
  const root = mkdtempSync(join(tmpdir(), "fr-git-"));
  const bare = join(root, "remote.git");
  await run(["git", "init", "--bare", "-b", "main", bare]);
  // Seed main through a scratch clone.
  const seed = join(root, "seed");
  const g = new GitOps({ cwd: seed, identity });
  await g.clone(bare);
  writeFileSync(join(seed, "README.md"), "# seed\n");
  await g.commitAll("seed");
  await g.push("main");
  return { bare, url: bare };
}

// Git LFS ships with Git for Windows and is on CI's Linux runners; a machine without it skips
// the LFS cases and says why in their names.
const lfsSkip =
  (await run(["git", "lfs", "version"], { allowFailure: true }).catch(() => null))?.code === 0
    ? false
    : "git-lfs is not installed";

/**
 * A repository that keeps `*.bin` in Git LFS, behind a `file://` address (git-lfs's standalone
 * file transfer stands in for GitHub's LFS server: the files land in `<bare>/lfs/objects`), and
 * the person's git with Git LFS set up as `git lfs install` leaves it (its filter in their global
 * config). Forerunner's git runs through `asPerson`.
 */
async function lfsRepo(): Promise<{
  root: string;
  bare: string;
  url: string;
  asPerson: (argv: readonly string[], opts?: RunOptions) => Promise<RunResult>;
}> {
  const root = mkdtempSync(join(tmpdir(), "fr-git-lfs-"));
  const global = join(root, "person.gitconfig");
  writeFileSync(global, "");
  await run(["git", "lfs", "install", "--skip-repo"], {
    env: { ...process.env, GIT_CONFIG_GLOBAL: global },
  });
  const asPerson = (argv: readonly string[], opts: RunOptions = {}) =>
    run(argv, { ...opts, env: { ...(opts.env ?? process.env), GIT_CONFIG_GLOBAL: global } });
  const bare = join(root, "remote.git");
  await run(["git", "init", "--bare", "-q", "-b", "main", bare]);
  const seed = new GitOps({ cwd: join(root, "seed"), identity, runner: asPerson });
  await seed.clone(bare);
  writeFileSync(
    join(root, "seed", ".gitattributes"),
    "*.bin filter=lfs diff=lfs merge=lfs -text\n",
  );
  await seed.commitAll("Keep .bin files in Git LFS");
  await seed.push("main");
  return { root, bare, url: pathToFileURL(bare).href, asPerson };
}

/** Where git-lfs's standalone file transfer keeps a file in a bare repository. */
function lfsStored(bare: string, oid: string): string {
  return join(bare, "lfs", "objects", oid.slice(0, 2), oid.slice(2, 4), oid);
}

/** git-lfs's pointer text for content of `size` bytes whose sha256 is `oid`. */
function pointerText(oid: string, size: number): string {
  return `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${size}\n`;
}

// Dozens of git subprocesses: the Windows runner needs well over the 20 s default under load.
describe("GitOps", { timeout: 120_000 }, () => {
  it("clones, branches, commits, rebases and pushes; conflicts are reported and aborted", async () => {
    const { url } = await bareRepo();
    const root = mkdtempSync(join(tmpdir(), "fr-wt-"));
    const a = new GitOps({ cwd: join(root, "a"), identity });
    const b = new GitOps({ cwd: join(root, "b"), identity });
    await a.clone(url);
    await b.clone(url);
    expect(await a.currentBranch()).toBe("main");

    // b changes main.
    writeFileSync(join(root, "b", "README.md"), "# seed\nfrom b\n");
    await b.commitAll("b: edit readme");
    await b.push("main");

    // a works on a branch with a non-conflicting file, rebases before the PR.
    await a.createBranch("feat/x");
    writeFileSync(join(root, "a", "x.txt"), "x\n");
    const c = await a.commitAll("a: add x");
    expect(c.committed).toBe(true);
    await a.fetch();
    // The base moved: origin/main is no longer an ancestor of the branch until the rebase.
    expect(await a.isAncestor("origin/main", "HEAD")).toBe(false);
    const rb = await a.rebaseOnto("origin/main");
    expect(rb.ok).toBe(true);
    expect(await a.isAncestor("origin/main", "HEAD")).toBe(true);
    expect(await a.changedFiles("origin/main")).toEqual(["x.txt"]);
    await a.push("feat/x");
    expect((await b.log(1))[0]?.subject).toBe("b: edit readme");

    // a conflicting change is reported with the file and the tree is left clean.
    await a.createBranch("feat/y", "origin/main");
    writeFileSync(join(root, "a", "README.md"), "# seed\nfrom a\n");
    await a.commitAll("a: conflicting readme");
    writeFileSync(join(root, "b", "README.md"), "# seed\nfrom b again\n");
    await b.commitAll("b: readme again");
    await b.push("main");
    await a.fetch();
    const conflict = await a.rebaseOnto("origin/main");
    expect(conflict.ok).toBe(false);
    expect(conflict.conflicts).toEqual(["README.md"]);
    expect((await a.status()).dirty).toBe(false);
    expect(await a.currentBranch()).toBe("feat/y");
  });

  it("mergeFrom with noFastForward always makes a merge commit; rebaseOntoFrom replays only the commits after a marker (dependent-branches)", async () => {
    const { url } = await bareRepo();
    const root = mkdtempSync(join(tmpdir(), "fr-wt-"));
    const a = new GitOps({ cwd: join(root, "a"), identity });
    await a.clone(url);
    // A dependency's branch one commit ahead of main: a plain merge fast-forwards (no merge
    // commit, so nothing showed the branch brought other work in), --no-ff makes one.
    await a.createBranch("dep");
    writeFileSync(join(root, "a", "dep.txt"), "dep\n");
    await a.commitAll("dep: add dep.txt");
    await a.checkout("main");
    await a.createBranch("ff", "main");
    expect((await a.mergeFrom("dep")).ok).toBe(true);
    expect(await a.parentsOf("HEAD")).toHaveLength(1);
    await a.createBranch("base", "main");
    expect((await a.mergeFrom("dep", "Build on dep", { noFastForward: true })).ok).toBe(true);
    expect(await a.parentsOf("HEAD")).toHaveLength(2);
    expect(await a.hasMergesSince("main")).toBe(true);
    const marker = await a.headSha();
    // The task's own commit on top of the marker; rebuilt onto main, only it is replayed.
    writeFileSync(join(root, "a", "own.txt"), "own\n");
    await a.commitAll("own: add own.txt");
    const rebuilt = await a.rebaseOntoFrom("main", marker);
    expect(rebuilt.ok).toBe(true);
    expect((await a.log(5)).map((c) => c.subject)).toEqual(["own: add own.txt", "seed"]);
    expect(await a.changedFiles("main")).toEqual(["own.txt"]);
    // A replay that conflicts is aborted, the files named, the branch as it was.
    await a.createBranch("own2", marker);
    writeFileSync(join(root, "a", "dep.txt"), "dep, changed by the task\n");
    await a.commitAll("own2: change dep.txt");
    const head = await a.headSha();
    await a.checkout("main");
    writeFileSync(join(root, "a", "dep.txt"), "main's own dep.txt\n");
    await a.commitAll("main: a different dep.txt");
    const conflict = await a.rebaseOntoFrom("main", marker, "own2");
    expect(conflict).toMatchObject({ ok: false, conflicts: ["dep.txt"] });
    expect(await a.currentBranch()).toBe("own2");
    expect(await a.headSha()).toBe(head);
    expect((await a.status()).dirty).toBe(false);
    // The refs under a prefix, with their commits.
    await a.setRef("refs/forerunner/deps/t1", marker);
    expect(await a.refsUnder("refs/forerunner/deps/")).toEqual([
      { ref: "refs/forerunner/deps/t1", sha: marker },
    ]);
  });

  it("a push never carries Local only or a try folder: excluded from `git add -A`, and a forced add is refused at the push with one sentence (merged-copy, ADR 0113)", async () => {
    const { url, bare } = await bareRepo();
    const root = mkdtempSync(join(tmpdir(), "fr-wt-"));
    const dir = join(root, "a");
    const a = new GitOps({ cwd: dir, identity, neverPush: NEVER_PUSHED });
    await a.clone(url);
    expect(excludeNeverPushed(dir)).toBe(true);
    // Idempotent: a second call adds no line.
    excludeNeverPushed(dir);
    await a.createBranch("fr/task");
    mkdirSync(join(dir, "Local only"), { recursive: true });
    mkdirSync(join(dir, ".forerunner-try"), { recursive: true });
    writeFileSync(join(dir, "Local only", "notes ä.txt"), "mine\n");
    writeFileSync(join(dir, ".forerunner-try", "sample-1.txt"), "try\n");
    writeFileSync(join(dir, "page.html"), "<h1>work</h1>\n");
    await a.commitAll("work");
    expect(await a.changedFiles("origin/main")).toEqual(["page.html"]);
    await a.push("fr/task", { defaultBranch: "main" });
    // An agent's forced add gets past the exclude; the push refuses it, and nothing moves.
    await run(["git", "add", "-f", "Local only/notes ä.txt"], { cwd: dir });
    await a.commitAll("forced");
    const refused = await a.push("fr/task", { defaultBranch: "main" }).catch((e: unknown) => e);
    expect(isNeverPushed(refused)).toBe(true);
    expect((refused as Error).message).toBe(
      'Forerunner did not upload the branch fr/task: it holds "Local only/notes ä.txt", files of Local only, which never leave this computer. Press Try again to redo the work without them.',
    );
    const onHost = await run(["git", "--git-dir", bare, "ls-tree", "-r", "--name-only", "fr/task"]);
    expect(onHost.stdout.trim().split(/\r?\n/)).toEqual(["README.md", "page.html"]);
    // Removed again by a later commit: the history would still upload it, so it is refused too.
    await run(["git", "rm", "-q", "--cached", "Local only/notes ä.txt"], { cwd: dir });
    await a.commitAll("taken out again");
    expect(await a.neverPushedIn("fr/task", "main")).toEqual(["Local only/notes ä.txt"]);
    await expect(a.push("fr/task", { defaultBranch: "main" })).rejects.toThrow(
      /did not upload the branch fr\/task/,
    );
    // A repository that already tracks a folder of that name is not refused for it.
    const tracked = new GitOps({ cwd: join(root, "b"), identity, neverPush: NEVER_PUSHED });
    const plain = new GitOps({ cwd: join(root, "seed2"), identity });
    await plain.clone(url);
    mkdirSync(join(root, "seed2", "Local only"), { recursive: true });
    writeFileSync(join(root, "seed2", "Local only", "readme.md"), "the repository's own\n");
    await plain.commitAll("a folder of that name");
    await plain.push("main");
    await tracked.clone(url);
    await tracked.createBranch("fr/other");
    writeFileSync(join(root, "b", "Local only", "readme.md"), "changed by a task\n");
    await tracked.commitAll("change it");
    await tracked.push("fr/other", { defaultBranch: "main" });
    expect(await tracked.neverPushedIn("fr/other", "main")).toEqual([]);
  });

  it("a checkout never replaces the person's ignored file: Local only's in the way are kept as '(yours)' first, and with keepIgnored anything else stops the checkout (review of merged-copy)", async () => {
    // Before: `checkout -B main origin/main` replaced the ignored `Local only/notes.txt` with
    // the repository's new file without a word (git's default for ignored files).
    const { url } = await bareRepo();
    const root = mkdtempSync(join(tmpdir(), "fr-wt-"));
    const dir = join(root, "copy");
    const copy = new GitOps({ cwd: dir, identity });
    await copy.clone(url);
    excludeNeverPushed(dir);
    mkdirSync(join(dir, "Local only"), { recursive: true });
    writeFileSync(join(dir, "Local only", "notes.txt"), "mine\n");
    writeFileSync(join(dir, "Local only", "same.txt"), "shared\n");
    // The repository's .gitignore leaves out secrets.env; the person keeps one in the copy.
    const seed = new GitOps({ cwd: join(root, "seed"), identity });
    await seed.clone(url);
    writeFileSync(join(root, "seed", ".gitignore"), "secrets.env\n");
    await seed.commitAll("ignore secrets.env");
    await seed.push("main");
    await copy.fetch();
    await copy.createBranch("main", "origin/main", { keepIgnored: true });
    writeFileSync(join(dir, "secrets.env"), "MINE=1\n");
    // A collaborator commits files at both paths.
    mkdirSync(join(root, "seed", "Local only"), { recursive: true });
    writeFileSync(join(root, "seed", "Local only", "notes.txt"), "the team's\n");
    writeFileSync(join(root, "seed", "Local only", "same.txt"), "shared\n");
    writeFileSync(join(root, "seed", "secrets.env"), "TEAM=1\n");
    await run(["git", "add", "-f", "secrets.env"], { cwd: join(root, "seed") });
    await seed.commitAll("the team's files");
    await seed.push("main");
    await copy.fetch();
    const before = await copy.headSha();
    // Local only's are moved out of the way; secrets.env is not Local only's to move.
    const kept = await keepLocalOnlyFromCheckout(copy, dir, "origin/main");
    expect(kept).toEqual([
      { path: "Local only/notes.txt", kept: "Local only/notes (yours).txt" },
      { path: "Local only/same.txt", kept: "Local only/same (yours).txt" },
    ]);
    // So the checkout that keeps ignored files stops on secrets.env, and nothing is replaced.
    await expect(copy.createBranch("main", "origin/main", { keepIgnored: true })).rejects.toThrow(
      /checkout -B main/,
    );
    expect(await copy.headSha()).toBe(before);
    expect(readFileSync(join(dir, "secrets.env"), "utf8")).toBe("MINE=1\n");
    // Once the person moves theirs, it goes through; a kept file the repository's matches
    // byte for byte is dropped, the other stays beside.
    renameSync(join(dir, "secrets.env"), join(root, "secrets.env"));
    await copy.createBranch("main", "origin/main", { keepIgnored: true });
    expect(dropKeptSame(dir, kept)).toEqual([kept[0]]);
    expect(readFileSync(join(dir, "Local only", "notes.txt"), "utf8")).toBe("the team's\n");
    expect(readFileSync(join(dir, "Local only", "notes (yours).txt"), "utf8")).toBe("mine\n");
    expect(existsSync(join(dir, "Local only", "same (yours).txt"))).toBe(false);
    expect(readFileSync(join(dir, "Local only", "same.txt"), "utf8")).toBe("shared\n");
  });

  it("a tree whose Local only holds a '..' folder moves no file outside the copy: git refuses that path on every computer, so nothing of the person's is in its way (CI on 4775831f)", async () => {
    // The walk joined each name of `Local only/../../outside.txt` onto the copy and renamed a
    // file it found there: the person's file beside the copy became "outside (yours).txt". A
    // hostile server can serve such a tree (git fsck flags it); git refuses to check it out on
    // every computer. On Windows the copy's name check (U-110) stopped it first so far.
    const { bare, url } = await bareRepo();
    const root = mkdtempSync(join(tmpdir(), "fr-wt-"));
    const dir = join(root, "copy");
    const copy = new GitOps({ cwd: dir, identity });
    await copy.clone(url);
    excludeNeverPushed(dir);
    mkdirSync(join(dir, "Local only"), { recursive: true });
    writeFileSync(join(dir, "Local only", "notes.txt"), "mine\n");
    writeFileSync(join(root, "outside.txt"), "the person's, beside the copy\n");
    const g = async (args: string[], input?: string) => {
      const r = await run(["git", "-C", bare, ...args], input === undefined ? {} : { input });
      expect(r.code, r.stderr).toBe(0);
      return r.stdout.trim();
    };
    // A raw tree object, as `git mktree` would refuse it (written from a file: binary).
    const scratch = mkdtempSync(join(tmpdir(), "fr-trees-"));
    let trees = 0;
    const rawTree = async (entries: { mode: string; name: string; sha: string }[]) => {
      const body = join(scratch, `tree-${++trees}`);
      writeFileSync(
        body,
        Buffer.concat(
          entries.map((e) =>
            Buffer.concat([Buffer.from(`${e.mode} ${e.name}\0`), Buffer.from(e.sha, "hex")]),
          ),
        ),
      );
      return g(["hash-object", "-w", "-t", "tree", "--literally", body]);
    };
    const text = await g(["hash-object", "-w", "--stdin"], "the team's\n");
    const deep = await rawTree([{ mode: "100644", name: "outside.txt", sha: text }]);
    const up = await rawTree([{ mode: "40000", name: "..", sha: deep }]);
    const localOnly = await rawTree([
      { mode: "40000", name: "..", sha: up },
      { mode: "100644", name: "notes.txt", sha: text },
    ]);
    const readme = await g(["rev-parse", "main:README.md"]);
    const top = await rawTree([
      { mode: "40000", name: "Local only", sha: localOnly },
      { mode: "100644", name: "README.md", sha: readme },
    ]);
    const parent = await g(["rev-parse", "main"]);
    const commit = await g([
      "-c",
      "user.name=Hostile",
      "-c",
      "user.email=h@example.test",
      "commit-tree",
      top,
      "-p",
      parent,
      "-m",
      "hostile",
    ]);
    await g(["update-ref", "refs/heads/main", commit]);
    await copy.fetch();
    expect(await copy.trackedUnder("origin/main", ["Local only"])).toEqual([
      "Local only/../../outside.txt",
      "Local only/notes.txt",
    ]);
    const kept = await keepLocalOnlyFromCheckout(copy, dir, "origin/main");
    // Only the person's own file in the repository's way is kept aside.
    expect(kept).toEqual([{ path: "Local only/notes.txt", kept: "Local only/notes (yours).txt" }]);
    expect(readdirSync(root).sort()).toEqual(["copy", "outside.txt"]);
    expect(readFileSync(join(root, "outside.txt"), "utf8")).toBe("the person's, beside the copy\n");
    // Git refuses the checkout itself, and nothing beside the copy changes then either.
    await expect(copy.createBranch("main", "origin/main", { keepIgnored: true })).rejects.toThrow(
      /checkout -B main/,
    );
    expect(readdirSync(root).sort()).toEqual(["copy", "outside.txt"]);
  });

  it("a tree whose Local only holds a name with backslashes moves nothing outside the copy: Windows reads them as folder breaks, and GitHub takes such a name (review of c0f4b8ab)", async () => {
    // The walk joined `Local only/..\..\outside.txt` onto the copy; on Windows the join is the
    // file beside the copy, which was renamed "outside (yours).txt" before Git for Windows
    // refused the checkout. With more "..\" any file or folder on the drive. Off Windows a
    // backslash is a plain character of a name, so this case is green there either way; the
    // pure check is walked with Windows' rules on every computer in
    // packages/platform/test/tree-paths.test.ts.
    const { bare, url } = await bareRepo();
    const root = mkdtempSync(join(tmpdir(), "fr-wt-"));
    const dir = join(root, "copy");
    const copy = new GitOps({ cwd: dir, identity });
    await copy.clone(url);
    excludeNeverPushed(dir);
    mkdirSync(join(dir, "Local only"), { recursive: true });
    writeFileSync(join(dir, "Local only", "notes.txt"), "mine\n");
    writeFileSync(join(root, "outside.txt"), "the person's, beside the copy\n");
    mkdirSync(join(root, "Documents"));
    writeFileSync(join(root, "Documents", "letter.txt"), "the person's folder\n");
    const g = async (args: string[], input?: string) => {
      const r = await run(["git", "-C", bare, ...args], input === undefined ? {} : { input });
      expect(r.code, r.stderr).toBe(0);
      return r.stdout.trim();
    };
    const text = await g(["hash-object", "-w", "--stdin"], "the team's\n");
    // GitHub accepts these names on a push; mktree writes them as any other.
    const localOnly = await g(
      ["mktree"],
      [
        `100644 blob ${text}\t..\\..\\outside.txt`,
        `100644 blob ${text}\t..\\..\\Documents`,
        `100644 blob ${text}\tnotes.txt`,
      ].join("\n"),
    );
    const readme = await g(["rev-parse", "main:README.md"]);
    const top = await g(
      ["mktree"],
      [`040000 tree ${localOnly}\tLocal only`, `100644 blob ${readme}\tREADME.md`].join("\n"),
    );
    const parent = await g(["rev-parse", "main"]);
    const commit = await g([
      "-c",
      "user.name=Hostile",
      "-c",
      "user.email=h@example.test",
      "commit-tree",
      top,
      "-p",
      parent,
      "-m",
      "backslashes",
    ]);
    await g(["update-ref", "refs/heads/main", commit]);
    await copy.fetch();
    expect(await copy.trackedUnder("origin/main", ["Local only"])).toEqual([
      "Local only/..\\..\\Documents",
      "Local only/..\\..\\outside.txt",
      "Local only/notes.txt",
    ]);
    const kept = await keepLocalOnlyFromCheckout(copy, dir, "origin/main");
    expect(kept).toEqual([{ path: "Local only/notes.txt", kept: "Local only/notes (yours).txt" }]);
    expect(readdirSync(root).sort()).toEqual(["Documents", "copy", "outside.txt"]);
    expect(readFileSync(join(root, "outside.txt"), "utf8")).toBe("the person's, beside the copy\n");
    expect(readdirSync(join(root, "Documents"))).toEqual(["letter.txt"]);
    // Git for Windows refuses the checkout ("invalid path"); git elsewhere writes the names as
    // plain files inside Local only. Nothing beside the copy changes either way.
    await copy.createBranch("main", "origin/main", { keepIgnored: true }).catch(() => undefined);
    expect(readdirSync(root).sort()).toEqual(["Documents", "copy", "outside.txt"]);
    expect(dropKeptSame(dir, kept)).toEqual(kept);
    expect(readdirSync(root).sort()).toEqual(["Documents", "copy", "outside.txt"]);
  });

  it("dropKeptSame never compares or removes a pair whose path leads out of the copy", () => {
    // A kept pair comes from the walk above, which never leaves the copy; the removal checks
    // again before it removes anything (an equal file beside the copy was removed before).
    const root = mkdtempSync(join(tmpdir(), "fr-wt-"));
    const dir = join(root, "copy");
    mkdirSync(join(dir, "Local only"), { recursive: true });
    writeFileSync(join(root, "outside.txt"), "same\n");
    writeFileSync(join(root, "outside (yours).txt"), "same\n");
    const kept = [
      { path: "Local only/../../outside.txt", kept: "Local only/../../outside (yours).txt" },
    ];
    expect(dropKeptSame(dir, kept)).toEqual(kept);
    expect(readdirSync(root).sort()).toEqual(["copy", "outside (yours).txt", "outside.txt"]);
  });

  it("passes the token to git through the environment, never on the command line", async () => {
    const calls: { argv: string[]; env: NodeJS.ProcessEnv }[] = [];
    const runner = async (argv: readonly string[], opts: RunOptions = {}): Promise<RunResult> => {
      calls.push({ argv: [...argv], env: opts.env ?? {} });
      return {
        code: 0,
        signal: null,
        // `ls-remote --get-url` answers with the URL, as git does when no insteadOf applies.
        stdout: argv.includes("--get-url") ? `${argv.at(-1)}\n` : "main\n",
        stderr: "",
        truncated: false,
        timedOut: false,
        durationMs: 1,
      };
    };
    const token = "ghp_testtokenvalueXXXXXXXXXXXXXXXXXXXXXXXX"; // not-a-secret
    const g = new GitOps({ cwd: join(tmpdir(), "nope"), auth: { token }, identity, runner });
    // U-110: a clone that checks its files out reads the tree's names first, with local git
    // commands in the new folder (this stand-in runner makes none); `noCheckout` keeps this to
    // the calls before the files are written.
    await g.clone("http://127.0.0.1:1/acme/service.git", { noCheckout: true });
    // U-108 round 4: the URL git really uses is read first; that reading talks to no one and
    // carries no token.
    expect(calls).toHaveLength(2);
    const [asked, clone] = calls;
    if (!asked || !clone) throw new Error("no git call recorded");
    expect(asked.argv.slice(-4)).toEqual([
      "ls-remote",
      "--get-url",
      "--",
      "http://127.0.0.1:1/acme/service.git",
    ]);
    expect(headerEntries(asked.env)).toEqual([]);
    expect(clone.argv.join(" ")).not.toContain(token);
    expect(clone.argv).not.toContain("http.extraheader");
    // Git's urlmatch lets a more specific `http.<url>.*` entry win over a less specific one, so
    // the header is scoped to the repository URL itself. Empty entries first reset the
    // unscoped key, the origin key and the repository key: whatever header the human's config
    // has at any of those levels is dropped, and ours, last and most specific, is the only one.
    // Review of U-110 (round 2): the repository's address is written once, with its slash.
    // Git counts it and the spelling without the slash as equally specific (our empty entry
    // clears a human's header on either; git-auth.integration.test.ts), while Git LFS picks
    // one of the two at random and an entry without the token there made it send none.
    const repoKey = "http.http://127.0.0.1:1/acme/service.git/.extraheader";
    expect(headerEntries(clone.env)).toEqual([
      ["http.extraheader", ""],
      ["http.http://127.0.0.1:1/.extraheader", ""],
      [repoKey, ""],
      [
        repoKey,
        `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`,
      ],
    ]);
    // Whichever key at the repository's address Git LFS picks, it sends our token and only it.
    expect([...lfsPicks(clone.env, "http://127.0.0.1:1/acme/service.git").values()]).toEqual([
      [`AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`],
    ]);
    // GitHub's git endpoint authenticates Basic only: `bearer` answers 401 "invalid credentials"
    // even for a fine-grained PAT the REST API accepts (seen live on 2026-10-26).
    expect(Object.values(clone.env).some((v) => /bearer/i.test(v ?? ""))).toBe(false);
    // The raw token is in neither argv nor env.
    expect(Object.values(clone.env).some((v) => (v ?? "").includes(token))).toBe(false);
    // Every credential helper is off (Git Credential Manager on Windows included): git neither
    // offers a cached credential from the human's store nor writes ours to it.
    const helperAt = clone.argv.indexOf("credential.helper=");
    expect(helperAt).toBeGreaterThan(0);
    expect(clone.argv[helperAt - 1]).toBe("-c");
    expect(helperAt).toBeLessThan(clone.argv.indexOf("clone"));
    expect(clone.env.GIT_TERMINAL_PROMPT).toBe("0");
    expect(clone.env.GIT_ASKPASS).toBe("");
    expect(clone.env.SSH_ASKPASS).toBe("");
    expect(clone.env.GCM_INTERACTIVE).toBe("never");
    // Without a token nothing about http.extraheader reaches git, and helpers are still off.
    calls.length = 0;
    await new GitOps({ cwd: join(tmpdir(), "nope"), identity, runner }).clone("http://x/y.git", {
      noCheckout: true,
    });
    const bare = calls[0]?.env ?? {};
    expect(Object.values(bare).some((v) => v === "http.extraheader")).toBe(false);
    expect(Object.values(bare).some((v) => /bearer|basic/i.test(v ?? ""))).toBe(false);
    expect(calls[0]?.argv).toContain("credential.helper=");
    // A caller's own GIT_CONFIG_* entries are kept; ours is appended after them.
    const env = gitConfigEnv(
      { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.autocrlf", GIT_CONFIG_VALUE_0: "false" },
      "http.extraheader",
      "AUTHORIZATION: bearer x",
    );
    expect(env).toEqual({
      GIT_CONFIG_COUNT: "2",
      GIT_CONFIG_KEY_1: "http.extraheader",
      GIT_CONFIG_VALUE_1: "AUTHORIZATION: bearer x",
    });
    expect(gitConfigEnv({ GIT_CONFIG_COUNT: "junk" }, "a.b", "c")).toEqual({
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "a.b",
      GIT_CONFIG_VALUE_0: "c",
    });
  });

  it("scopes the token header to the remote's origin when one is given and reports a killed command as a timeout", async () => {
    const calls: { argv: string[]; env: NodeJS.ProcessEnv }[] = [];
    const ok: RunResult = {
      code: 0,
      signal: null,
      stdout: "",
      stderr: "",
      truncated: false,
      timedOut: false,
      durationMs: 1,
    };
    let reply: RunResult = ok;
    const runner = async (argv: readonly string[], opts: RunOptions = {}): Promise<RunResult> => {
      calls.push({ argv: [...argv], env: opts.env ?? {} });
      return reply;
    };
    const token = "ghp_scopedtokenvalueXXXXXXXXXXXXXXXXXXXXXXXX"; // not-a-secret
    // With an origin the entry is `http.<origin>/.extraheader`: git attaches it to URLs under
    // that origin only, so an `insteadOf` rewrite or a remote on another host gets no token.
    const scoped = new GitOps({
      cwd: join(tmpdir(), "nope"),
      auth: { token, origin: "http://127.0.0.1:1/ignored/path?x=1" },
      runner,
      timeoutMs: 1500,
    });
    // The clone itself (the URL git uses is read first, U-108 round 4; with no answer from it,
    // the URL as given). U-110: `noCheckout`, as above: only the calls before the files.
    const clone = () => calls.find((c) => c.argv.includes("clone"));
    await scoped.clone("http://user:pw@127.0.0.1:1/acme/service.git?q=1#f", { noCheckout: true });
    const env = clone()?.env ?? {};
    const basic = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`;
    // The token sits on the repository URL's key only (credentials, query and fragment
    // dropped); the unscoped and origin keys are only ever reset, so no other host or
    // repository receives it.
    const withToken = headerEntries(env).filter(([, v]) => v !== "");
    expect(withToken).toEqual([["http.http://127.0.0.1:1/acme/service.git/.extraheader", basic]]);
    expect(clone()?.argv.join(" ")).not.toContain(token);
    // A remote outside the token's origin gets no header at all (and no reset either).
    calls.length = 0;
    await scoped.clone("http://other.example/acme/service.git", { noCheckout: true });
    expect(headerEntries(clone()?.env ?? {})).toEqual([]);
    expect(tokenHeaderKey("https://github.com")).toBe("http.https://github.com/.extraheader");
    expect(tokenHeaderKey("HTTPS://GitHub.com:443/")).toBe("http.https://github.com/.extraheader");
    expect(tokenHeaderKey(undefined)).toBe("http.extraheader");
    for (const bad of ["github.com", "ssh://git@github.com", "", "not a url"]) {
      expect(() => tokenHeaderKey(bad)).toThrow(/http\(s\)/);
    }
    // A command the runner killed at the wall-clock limit is `timeout`, naming the limit.
    reply = { ...ok, code: null, signal: "SIGKILL", timedOut: true, durationMs: 1500 };
    await expect(scoped.clone("http://127.0.0.1:1/acme/service.git")).rejects.toMatchObject({
      code: "timeout",
      message: expect.stringMatching(/clone timed out after 1500 ms/),
      details: { timeoutMs: 1500 },
    });
  });

  it("with noRedirects, a command that carries the token follows no redirect; others keep git's default (U-108)", async () => {
    const envs: NodeJS.ProcessEnv[] = [];
    const runner = async (argv: readonly string[], opts: RunOptions = {}): Promise<RunResult> => {
      // The clones (each with the token first reads the URL git uses: U-108 round 4).
      if (argv.includes("clone")) envs.push(opts.env ?? {});
      return {
        code: 0,
        signal: null,
        stdout: "",
        stderr: "",
        truncated: false,
        timedOut: false,
        durationMs: 1,
      };
    };
    const redirects = (env: NodeJS.ProcessEnv) =>
      [...Array(Number(env.GIT_CONFIG_COUNT ?? 0)).keys()]
        .filter((i) => env[`GIT_CONFIG_KEY_${i}`] === "http.followRedirects")
        .map((i) => env[`GIT_CONFIG_VALUE_${i}`]);
    const token = "ghp_noredirecttokenvalueXXXXXXXXXXXXXXXXXXXX"; // not-a-secret
    const url = "http://127.0.0.1:1/acme/service.git";
    const origin = "http://127.0.0.1:1";
    const cwd = join(tmpdir(), "nope");
    // U-110: `noCheckout`, as above: this stand-in runner makes no folder to check out in.
    const only = { noCheckout: true };
    await new GitOps({ cwd, auth: { token, origin, noRedirects: true }, runner }).clone(url, only);
    await new GitOps({ cwd, auth: { token, origin }, runner }).clone(url, only);
    await new GitOps({ cwd, runner }).clone(url, only);
    // A remote outside the token's origin gets no token, so git's own default stays.
    await new GitOps({ cwd, auth: { token, origin, noRedirects: true }, runner }).clone(
      "http://other.example/acme/service.git",
      only,
    );
    expect(envs.map(redirects)).toEqual([["false"], [], [], []]);
  });

  // U-108 round 3: git-auth.integration.test.ts plants each command (POSIX scripts); this pins
  // the settings on every platform. A fetch or push that carries the token reads the folder's
  // config, so it talks http(s) only, whatever `protocol.*.allow` the folder sets, and runs no
  // alternate refs command. Round 5 (the reviews of 62024041): a clone makes a new repository and
  // reads no folder's config, so it carries neither, token or not; with them, a clone the
  // person's own includeIf file sent to ssh was refused.
  it("a fetch or push that carries the token allows http(s) only and runs no alternate refs command; a clone and the rest keep git's defaults (U-108 rounds 3 and 5)", async () => {
    const url = "https://github.com/acme/service.git";
    const envs: Record<"clone" | "fetch" | "push", NodeJS.ProcessEnv[]> = {
      clone: [],
      fetch: [],
      push: [],
    };
    const runner = async (argv: readonly string[], opts: RunOptions = {}): Promise<RunResult> => {
      for (const step of ["clone", "fetch", "push"] as const)
        if (argv.includes(step)) envs[step].push(opts.env ?? {});
      return {
        // No pushurl or url in the folder's config (`pushUrlOf`); `remote get-url` and
        // `ls-remote --get-url` answer with the URL, as git does when no insteadOf applies.
        code: argv.includes("--get-regexp") ? 1 : 0,
        signal: null,
        stdout: argv.includes("get-url") || argv.includes("--get-url") ? `${url}\n` : "",
        stderr: "",
        truncated: false,
        timedOut: false,
        durationMs: 1,
      };
    };
    const shape = (env: NodeJS.ProcessEnv) => ({
      header: headerEntries(env).some(([, v]) => v !== ""),
      allow: env.GIT_ALLOW_PROTOCOL ?? null,
      alternateRefs: [...Array(Number(env.GIT_CONFIG_COUNT ?? 0)).keys()]
        .filter((i) => env[`GIT_CONFIG_KEY_${i}`] === "core.alternateRefsCommand")
        .map((i) => env[`GIT_CONFIG_VALUE_${i}`]),
    });
    const token = "ghp_protocoltokenvalueXXXXXXXXXXXXXXXXXXXXXX"; // not-a-secret
    const cwd = mkdtempSync(join(tmpdir(), "fr-git-rule-"));
    mkdirSync(join(cwd, ".git"));
    // With the token, without it, and with a token for another origin (no token goes, so git's
    // own defaults stay).
    const auths = [{ token }, undefined, { token, origin: "https://other.example" }];
    for (const auth of auths) {
      const g = new GitOps({ cwd, auth, runner });
      await g.fetch();
      await g.push("fr/rule");
      // U-110: `noCheckout`: this stand-in runner makes no folder to check out in.
      await new GitOps({ cwd: join(cwd, "clone"), auth, runner }).clone(url, { noCheckout: true });
    }
    const rule = { header: true, allow: "http:https", alternateRefs: [""] };
    const none = { header: false, allow: null, alternateRefs: [] };
    expect(envs.fetch.map(shape)).toEqual([rule, none, none]);
    expect(envs.push.map(shape)).toEqual([rule, none, none]);
    expect(envs.clone.map(shape)).toEqual([{ ...none, header: true }, none, none]);
  });

  // U-108 round 4 (the recheck of 4bdda6f3): a person whose own git sends GitHub's https
  // addresses elsewhere (`url.<x>.insteadOf`, to ssh as a rule; git-auth.integration.test.ts has
  // that case with a stand-in ssh) got "transport ... not allowed" on every clone with the token.
  // A local path stands for the other transport here, so this runs on every platform.
  it("a clone with the token goes where the person's own insteadOf sends it, carrying neither the token nor the http(s)-only rule there (U-108 round 4)", async () => {
    const { bare } = await bareRepo();
    const root = mkdtempSync(join(tmpdir(), "fr-git-insteadof-"));
    const url = "https://github.com/acme/service.git";
    const config = join(root, "person.gitconfig");
    writeFileSync(config, "");
    await run(["git", "config", "--file", config, `url.${bare}.insteadOf`, url]);
    const calls: { argv: string[]; env: NodeJS.ProcessEnv }[] = [];
    const asPerson = (argv: readonly string[], opts: RunOptions = {}) => {
      const env = { ...(opts.env ?? process.env), GIT_CONFIG_GLOBAL: config };
      calls.push({ argv: [...argv], env });
      return run(argv, { ...opts, env });
    };
    const token = "ghp_insteadoftokenvalueXXXXXXXXXXXXXXXXXXXXX"; // not-a-secret
    const cwd = join(root, "clone");
    await new GitOps({ cwd, identity, auth: gitAuthFor(token, url), runner: asPerson }).clone(url);
    expect(readFileSync(join(cwd, "README.md"), "utf8")).toBe("# seed\n");
    const clone = calls.find((c) => c.argv.includes("clone"));
    expect(clone?.env.GIT_ALLOW_PROTOCOL).toBeUndefined();
    expect(headerEntries(clone?.env ?? {})).toEqual([]);
    // Joined with U-110, whose checkout after the clone carries the clone's token for Git LFS:
    // it follows the same address, so it carries neither either.
    const checkout = calls.find((c) => c.argv.includes("reset"));
    expect(checkout, "the checkout ran").toBeDefined();
    expect(checkout?.env.GIT_ALLOW_PROTOCOL).toBeUndefined();
    expect(headerEntries(checkout?.env ?? {})).toEqual([]);
  });

  // U-108 round 5 (the reviews of 62024041): the person's insteadOf often sits in a file their
  // global config includes only for some repositories, which matches only once git's clone has
  // made the new one (`hasconfig:remote.*.url:`, `gitdir:`), so the URL read beforehand was still
  // the https one and the clone refused the transport git then rewrote to. git-auth.integration
  // has the ssh case; a local path stands for it here, so this runs on every platform. The
  // gitdir pattern names only the test's own folder (`**/<name>/**`), whatever the drive or a
  // short Windows path.
  it.each(["hasconfig", "gitdir"])(
    "a clone with the token goes where an insteadOf in the person's includeIf %s file sends it (U-108 round 5)",
    async (how) => {
      const { bare } = await bareRepo();
      const root = mkdtempSync(join(tmpdir(), "fr-git-incl-"));
      const url = "https://github.invalid/acme/service.git";
      const included = join(root, "included.gitconfig");
      writeFileSync(included, "");
      await run(["git", "config", "--file", included, `url.${bare}.insteadOf`, url]);
      const config = join(root, "person.gitconfig");
      writeFileSync(config, "");
      const when =
        how === "hasconfig"
          ? "hasconfig:remote.*.url:https://github.invalid/acme/**"
          : `gitdir:${basename(root)}/`;
      await run(["git", "config", "--file", config, `includeIf.${when}.path`, included]);
      const asPerson = (argv: readonly string[], opts: RunOptions = {}) =>
        run(argv, { ...opts, env: { ...(opts.env ?? process.env), GIT_CONFIG_GLOBAL: config } });
      const token = "ghp_includeiftokenvalueXXXXXXXXXXXXXXXXXXXXX"; // not-a-secret
      const cwd = join(root, "clone");
      const g = new GitOps({ cwd, identity, auth: gitAuthFor(token, url), runner: asPerson });
      await g.clone(url);
      expect(readFileSync(join(cwd, "README.md"), "utf8")).toBe("# seed\n");
    },
  );

  // U-108 round 5 (the reviews of 62024041): the URL a clone with the token really uses is read
  // in an empty folder made in the temporary folder. When that folder cannot be made (the
  // temporary folder is gone or full), the clone goes on with the URL as given, as when git
  // gives no answer; it threw Node's own "ENOENT ... mkdtemp" before.
  it("a clone with the token still clones when the temporary folder cannot be written (U-108 round 5)", async () => {
    const { bare } = await bareRepo();
    const cwd = join(mkdtempSync(join(tmpdir(), "fr-git-notmp-")), "clone");
    const token = "ghp_notmptokenvalueXXXXXXXXXXXXXXXXXXXXXXXXX"; // not-a-secret
    const g = new GitOps({ cwd, identity, auth: { token, origin: "https://github.com" } });
    // os.tmpdir() reads TMPDIR on POSIX, TEMP and TMP on Windows.
    const kept = { TMPDIR: process.env.TMPDIR, TEMP: process.env.TEMP, TMP: process.env.TMP };
    const gone = join(cwd, "..", "no-such-temporary-folder");
    Object.assign(process.env, { TMPDIR: gone, TEMP: gone, TMP: gone });
    try {
      await g.clone(bare);
    } finally {
      for (const [k, v] of Object.entries(kept)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
    expect(readFileSync(join(cwd, "README.md"), "utf8")).toBe("# seed\n");
  });

  it("scopes fetch and push to the remote's own URL, keeps local commands token-free and names a missing token", async () => {
    const calls: { argv: string[]; env: NodeJS.ProcessEnv }[] = [];
    const remote = "https://github.com/acme/service.git";
    let fail: RunResult | null = null;
    const runner = async (argv: readonly string[], opts: RunOptions = {}): Promise<RunResult> => {
      calls.push({ argv: [...argv], env: opts.env ?? {} });
      const base = {
        code: 0,
        signal: null,
        stderr: "",
        truncated: false,
        timedOut: false,
        durationMs: 1,
      } as const;
      if (argv.includes("get-url")) return { ...base, stdout: `${remote}\n` };
      if (fail && (argv.includes("fetch") || argv.includes("clone"))) return fail;
      return { ...base, stdout: "" };
    };
    const token = "github_pat_scopedfetchXXXXXXXXXXXXXXXXXXXXXXXX"; // not-a-secret
    const cwd = mkdtempSync(join(tmpdir(), "fr-git-scope-"));
    mkdirSync(join(cwd, ".git"));
    const g = new GitOps({
      cwd,
      auth: gitAuthFor(token, remote),
      runner,
    });
    await g.fetch();
    const fetch = calls.find((c) => c.argv.includes("fetch"));
    const basic = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`;
    expect(headerEntries(fetch?.env ?? {}).filter(([, v]) => v !== "")).toEqual([
      ["http.https://github.com/acme/service.git/.extraheader", basic],
    ]);
    // Whichever key at the repository's address Git LFS picks, it sends our token and only it.
    expect([...lfsPicks(fetch?.env ?? {}, remote).values()]).toEqual([[basic]]);
    // Reading the remote URL is local: it carries no token.
    const getUrl = calls.find((c) => c.argv.includes("get-url"));
    expect(headerEntries(getUrl?.env ?? {})).toEqual([]);
    calls.length = 0;
    await g.push("forerunner/x");
    const push = calls.find((c) => c.argv.includes("push"));
    expect(headerEntries(push?.env ?? {}).filter(([, v]) => v !== "")).toEqual([
      ["http.https://github.com/acme/service.git/.extraheader", basic],
    ]);
    // The same holds for the push's entries. (No git-lfs runs under them since U-108: hooks are
    // off, and Forerunner uploads a push's LFS files itself under `lfsTokenEnv`'s, below.)
    expect([...lfsPicks(push?.env ?? {}, remote).values()]).toEqual([[basic]]);
    // Local commands never see the header.
    calls.length = 0;
    await g.status();
    expect(headerEntries(calls[0]?.env ?? {})).toEqual([]);

    // gitAuthFor: http(s) clone URLs only, origin taken from the URL.
    expect(gitAuthFor(token, remote)).toEqual({ token, origin: "https://github.com" });
    expect(gitAuthFor(token, "git@github.com:acme/service.git")).toBeUndefined();
    expect(gitAuthFor(undefined, remote)).toBeUndefined();

    // Without a token a private remote fails with a clear error naming the origin; git never
    // falls back to the human's credential helper.
    fail = {
      code: 128,
      signal: null,
      stdout: "",
      stderr:
        "fatal: could not read Username for 'https://github.com': terminal prompts disabled\n",
      truncated: false,
      timedOut: false,
      durationMs: 1,
    };
    const tokenless = new GitOps({ cwd, runner });
    await expect(tokenless.fetch()).rejects.toMatchObject({
      code: "provider_auth",
      message: expect.stringContaining("no token configured for https://github.com"),
    });
    await expect(
      new GitOps({ cwd: join(cwd, "fresh"), runner }).clone(remote),
    ).rejects.toMatchObject({
      code: "provider_auth",
      message: expect.stringContaining("no token configured for https://github.com"),
    });
  });

  it("redacts the token from a failed merge's detail", async () => {
    const token = "github_pat_mergeleakXXXXXXXXXXXXXXXXXXXXXXXX"; // not-a-secret
    const cwd = mkdtempSync(join(tmpdir(), "fr-git-merge-"));
    mkdirSync(join(cwd, ".git"));
    const runner = async (argv: readonly string[]): Promise<RunResult> => ({
      code: argv.includes("merge") && !argv.includes("--abort") ? 1 : 0,
      signal: null,
      stdout: "",
      stderr: `fatal: unable to access 'https://x-access-token:${token}@github.com/a/b.git/'`,
      truncated: false,
      timedOut: false,
      durationMs: 1,
    });
    const r = await new GitOps({ cwd, auth: { token }, runner }).mergeFrom("origin/main");
    expect(r.ok).toBe(false);
    expect(r.detail).not.toContain(token);
    expect(r.detail).toContain("[REDACTED]");
  });

  it("reads the remote default branch, the remote URL and lists local branches by prefix", async () => {
    const { url } = await bareRepo();
    const root = mkdtempSync(join(tmpdir(), "fr-wt-"));
    const g = new GitOps({ cwd: join(root, "c"), identity });
    await g.clone(url);
    expect(await g.remoteDefaultBranch()).toBe("main");
    expect(await g.remoteUrl()).toBe(url);
    expect(await g.remoteUrl("upstream")).toBeNull();
    await g.createBranch("forerunner/migration-2026-01-01", "origin/main");
    await g.createBranch("forerunner/migration-2026-02-01", "origin/main");
    await g.createBranch("other/branch", "origin/main");
    expect(await g.localBranches("forerunner/migration-")).toEqual([
      "forerunner/migration-2026-01-01",
      "forerunner/migration-2026-02-01",
    ]);
    expect(await g.localBranches("nothing/")).toEqual([]);
  });

  it("F18 round 4: a forced push with a lease is refused when the branch moved past it, even after a fetch", async () => {
    const { url } = await bareRepo();
    const root = mkdtempSync(join(tmpdir(), "fr-wt-lease-"));
    const a = new GitOps({ cwd: join(root, "a"), identity });
    const b = new GitOps({ cwd: join(root, "b"), identity });
    await a.clone(url);
    await a.createBranch("fr/docs", "origin/main");
    writeFileSync(join(root, "a", "docs.md"), "# Docs\n");
    const mine = await a.commitAll("docs");
    await a.push("fr/docs");
    // Someone else adds a commit on the branch.
    await b.clone(url);
    await b.createBranch("fr/docs", "origin/fr/docs");
    writeFileSync(join(root, "b", "notes.md"), "# Notes\n");
    await b.commitAll("notes");
    await b.push("fr/docs");
    // a rebuilds the branch from main: the fetch moves the remote-tracking ref to b's commit,
    // so a bare lease would agree; the lease on a's own last push does not.
    await a.fetch();
    await a.createBranch("fr/docs", "origin/main");
    writeFileSync(join(root, "a", "docs.md"), "# Docs, rebuilt\n");
    await a.commitAll("docs again");
    await expect(
      a.push("fr/docs", { force: true, defaultBranch: "main", lease: mine.sha }),
    ).rejects.toThrow(/stale info|rejected/);
    expect(await b.resolveRef("HEAD")).toBe(
      (await run(["git", "-C", url, "rev-parse", "fr/docs"])).stdout.trim(),
    );
    // With the lease on what the branch holds now, the same push goes through.
    await a.push("fr/docs", {
      force: true,
      defaultBranch: "main",
      lease: (await b.resolveRef("HEAD")) as string,
    });
    expect((await run(["git", "-C", url, "rev-parse", "fr/docs"])).stdout.trim()).toBe(
      await a.resolveRef("HEAD"),
    );
  });

  it("never force-pushes the default branch and redacts tokens from errors", async () => {
    const g = new GitOps({ cwd: join(tmpdir(), "nope"), auth: { token: "secret-token" } });
    await expect(g.push("main", { force: true, defaultBranch: "main" })).rejects.toMatchObject({
      code: "autonomy_insufficient",
    });
    expect(redactToken("fatal: Authorization: bearer secret-token failed", "secret-token")).toBe(
      "fatal: Authorization: bearer [REDACTED] failed",
    );
    // The Basic form is redacted too (GIT_TRACE / GIT_CURL_VERBOSE print the header).
    const b64 = Buffer.from("x-access-token:secret-token").toString("base64");
    expect(redactToken(`> Authorization: Basic ${b64}`, "secret-token")).toBe(
      "> Authorization: Basic [REDACTED]",
    );
    expect(GitOps.worktreePath(join("r"), "task/1:ä")).toBe(join("r", "task-1--"));
  });

  it("runs no hook and no file-system monitor the folder's own git names, pushes a branch to its own name whatever the folder's push refspec says, and never pushes the default branch (U-108)", async () => {
    // A run's folder holds its own .git, which the run can write (the sandbox mounts the folder).
    const { bare, url } = await bareRepo();
    const main = async () => (await run(["git", "-C", bare, "rev-parse", "main"])).stdout.trim();
    const before = await main();
    const cwd = join(mkdtempSync(join(tmpdir(), "fr-git-planted-")), "work");
    const g = new GitOps({ cwd, identity });
    await g.clone(url);
    const ran = join(cwd, ".git", "ran");
    const script = (name: string) => `#!/bin/sh\necho ${name} >> .git/ran\nexit 0\n`;
    mkdirSync(join(cwd, ".git", "hooks"), { recursive: true });
    for (const hook of ["pre-commit", "post-checkout", "pre-push", "reference-transaction"])
      writeFileSync(join(cwd, ".git", "hooks", hook), script(hook), { mode: 0o755 });
    writeFileSync(join(cwd, ".git", "fsmonitor.sh"), script("fsmonitor"), { mode: 0o755 });
    await run(["git", "config", "core.fsmonitor", ".git/fsmonitor.sh"], { cwd });
    await run(["git", "config", "remote.origin.push", "refs/heads/fr/notes:refs/heads/main"], {
      cwd,
    });

    await g.createBranch("fr/notes", "origin/main");
    writeFileSync(join(cwd, "notes.md"), "# Notes\n");
    await g.commitAll("Write the notes");
    await g.push("fr/notes", { defaultBranch: "main" });

    expect({
      ran: existsSync(ran) ? readFileSync(ran, "utf8").split("\n").filter(Boolean) : [],
      mainMoved: (await main()) !== before,
    }).toEqual({ ran: [], mainMoved: false });
    expect((await run(["git", "-C", bare, "rev-parse", "fr/notes"])).stdout.trim()).toBe(
      await g.resolveRef("HEAD"),
    );
    // Named by the caller, unforced, the default branch is refused before git runs.
    await g.checkout("main");
    await run(["git", "reset", "-q", "--hard", "fr/notes"], { cwd });
    await expect(g.push("main", { defaultBranch: "main" })).rejects.toMatchObject({
      code: "autonomy_insufficient",
      message: "pushing main needs a human",
    });
    expect(await main()).toBe(before);
  });

  // U-108 round 2 (the recheck of 6f76f881): with hooks off, git-lfs's own pre-push hook (which
  // its clean filter puts in the folder at the first `git add`) no longer uploaded a task's large
  // files: the push went through, the remote's LFS store stayed empty, and the pull request held
  // a pointer to a file the host does not have.
  it.skipIf(lfsSkip)(
    `uploads a task's Git LFS files with its push though no hook runs: the remote's LFS store gets the file (U-108 round 2)${lfsSkip ? ` (skipped: ${lfsSkip})` : ""}`,
    async () => {
      const lfs = await lfsRepo();
      const cwd = join(lfs.root, "work");
      const g = new GitOps({ cwd, identity, runner: lfs.asPerson });
      await g.clone(lfs.url);
      await g.createBranch("fr/image", "origin/main");
      const content = randomBytes(2000);
      const oid = createHash("sha256").update(content).digest("hex");
      writeFileSync(join(cwd, "logo.bin"), content);
      await g.commitAll("Add the logo");
      // The commit holds git-lfs's pointer: the clean filter ran.
      expect(await g.fileAt("HEAD", "logo.bin")).toBe(pointerText(oid, content.length));
      await g.push("fr/image", { defaultBranch: "main" });

      const stored = lfsStored(lfs.bare, oid);
      expect(existsSync(stored) ? readFileSync(stored).equals(content) : "not uploaded").toBe(true);
      expect((await run(["git", "-C", lfs.bare, "rev-parse", "fr/image"])).stdout.trim()).toBe(
        await g.resolveRef("HEAD"),
      );
    },
  );

  it.skipIf(lfsSkip)(
    `refuses a push whose Git LFS file has no content on this computer, or whose content differs or is a link, before git pushes, naming the file (U-108 round 2)${lfsSkip ? ` (skipped: ${lfsSkip})` : ""}`,
    async () => {
      const lfs = await lfsRepo();
      const cwd = join(lfs.root, "work");
      const g = new GitOps({ cwd, identity, runner: lfs.asPerson });
      await g.clone(lfs.url);
      // A pointer the run wrote itself: git-lfs's clean filter keeps a pointer as it is, and
      // stores no content for it.
      await g.createBranch("fr/missing", "origin/main");
      const oid = createHash("sha256").update("not here").digest("hex");
      writeFileSync(join(cwd, "logo.bin"), pointerText(oid, 8));
      await g.commitAll("Add a pointer");
      await expect(g.push("fr/missing", { defaultBranch: "main" })).rejects.toMatchObject({
        details: { cause: "lfs", why: "missing", files: ["logo.bin"] },
      });
      // Content that does not hash to the pointer's oid, in the folder's own LFS storage.
      await g.createBranch("fr/differs", "origin/main");
      const real = randomBytes(64);
      const realOid = createHash("sha256").update(real).digest("hex");
      writeFileSync(join(cwd, "photo.bin"), pointerText(realOid, real.length));
      await g.commitAll("Add another pointer");
      const inStore = lfsStored(join(cwd, ".git"), realOid);
      mkdirSync(join(inStore, ".."), { recursive: true });
      writeFileSync(inStore, randomBytes(64));
      await expect(g.push("fr/differs", { defaultBranch: "main" })).rejects.toMatchObject({
        details: { cause: "lfs", why: "missing", files: ["photo.bin"] },
      });
      // The right content, but behind a link in the folder's LFS storage (the run could point
      // one at any file on this computer): never followed. Windows needs a privilege for links.
      if (process.platform !== "win32") {
        await g.createBranch("fr/link", "origin/main");
        const secret = join(lfs.root, "outside.txt");
        writeFileSync(secret, "a file outside the folder\n");
        const secretOid = createHash("sha256").update(readFileSync(secret)).digest("hex");
        writeFileSync(join(cwd, "secret.bin"), pointerText(secretOid, statSync(secret).size));
        await g.commitAll("Add a linked pointer");
        const linked = lfsStored(join(cwd, ".git"), secretOid);
        mkdirSync(join(linked, ".."), { recursive: true });
        symlinkSync(secret, linked);
        await expect(g.push("fr/link", { defaultBranch: "main" })).rejects.toMatchObject({
          details: { cause: "lfs", why: "missing", files: ["secret.bin"] },
        });
      }
      const onRemote = async (b: string) =>
        (
          await run(["git", "-C", lfs.bare, "rev-parse", "--verify", "--quiet", b], {
            allowFailure: true,
          })
        ).stdout.trim();
      expect({
        missing: await onRemote("fr/missing"),
        differs: await onRemote("fr/differs"),
        link: await onRemote("fr/link"),
      }).toEqual({ missing: "", differs: "", link: "" });
      expect(existsSync(join(lfs.bare, "lfs"))).toBe(false);
    },
  );

  it.skipIf(lfsSkip)(
    `refuses a push whose branch's .lfsconfig keeps its Git LFS files on another server: they would land in the wrong store (U-108 round 2)${lfsSkip ? ` (skipped: ${lfsSkip})` : ""}`,
    async () => {
      const lfs = await lfsRepo();
      const cwd = join(lfs.root, "work");
      const g = new GitOps({ cwd, identity, runner: lfs.asPerson });
      await g.clone(lfs.url);
      await g.createBranch("fr/elsewhere", "origin/main");
      writeFileSync(join(cwd, ".lfsconfig"), '[lfs]\n\turl = "https://lfs.example.test/assets"\n');
      writeFileSync(join(cwd, "logo.bin"), randomBytes(100));
      await g.commitAll("Add the logo");
      await expect(g.push("fr/elsewhere", { defaultBranch: "main" })).rejects.toMatchObject({
        details: { cause: "lfs", why: "elsewhere", host: "lfs.example.test", files: ["logo.bin"] },
      });
      expect(existsSync(join(lfs.bare, "lfs"))).toBe(false);
    },
  );

  // U-108 round 3 (the review of 19344537): git-lfs reads its settings from `git config -l` one
  // line at a time, so a push URL with a line break, passed on to Forerunner's own upload, became
  // more settings there (git-lfs-push.integration.test.ts has that case over HTTP with the
  // token). No real address holds a control character: a push URL with any of them is refused
  // before anything is uploaded or pushed. The commit carries a pointer the run wrote, so the
  // push reads its URL without git-lfs (and without a token).
  it("refuses a push whose push URL holds a control character, before anything is uploaded or pushed (U-108 round 3)", async () => {
    const { bare } = await bareRepo();
    const cwd = join(tmpdir(), `fr-git-ctl-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    const g = new GitOps({ cwd, identity });
    await g.clone(bare);
    writeFileSync(join(cwd, ".gitattributes"), "*.bin filter=lfs diff=lfs merge=lfs -text\n");
    const oid = createHash("sha256").update("the logo").digest("hex");
    for (const [i, ch] of ["\n", "\r", "\t", "\u001b", "\u007f", "\u0001"].entries()) {
      await g.createBranch(`fr/ctl-${i}`, "origin/main");
      writeFileSync(join(cwd, `logo-${i}.bin`), pointerText(oid, 8));
      await g.commitAll(`Add pointer ${i}`);
      await run(["git", "config", "remote.origin.pushurl", `${bare}${ch}x`], { cwd });
      await expect(g.push(`fr/ctl-${i}`, { defaultBranch: "main" })).rejects.toMatchObject({
        details: { cause: "push_url" },
      });
    }
    // A push URL without one gets past that check, here to the LFS refusal (the pointer's
    // content is not on this computer).
    await run(["git", "config", "remote.origin.pushurl", bare], { cwd });
    await expect(g.push("fr/ctl-0", { defaultBranch: "main" })).rejects.toMatchObject({
      details: { cause: "lfs" },
    });
    const heads = (
      await run(["git", "--git-dir", bare, "for-each-ref", "--format=%(refname)", "refs/heads/"])
    ).stdout.trim();
    expect(heads).toBe("refs/heads/main");
  });

  // U-108 round 4 (the recheck of 4bdda6f3): the user guide says a push address with a line
  // break is never used. Round 3 read only the first push URL, and only for a push with the token
  // or Git LFS files; git pushes to every one.
  it("checks every push URL on every push, with no token and no Git LFS file too, and on a branch's removal: one with a line break is never pushed to (U-108 round 4)", async () => {
    const { bare } = await bareRepo();
    const { bare: other } = await bareRepo();
    const cwd = join(
      tmpdir(),
      `fr-git-ctl-all-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    const g = new GitOps({ cwd, identity });
    await g.clone(bare);
    const heads = async (repo: string) =>
      (
        await run(["git", "--git-dir", repo, "for-each-ref", "--format=%(refname)", "refs/heads/"])
      ).stdout
        .trim()
        .split(/\r?\n/);
    await g.createBranch("fr/one", "origin/main");
    writeFileSync(join(cwd, "a.txt"), "a\n");
    await g.commitAll("Add a");
    // The only push URL holds a line break; no token, no Git LFS file.
    await run(["git", "config", "remote.origin.pushurl", `${bare}\nx`], { cwd });
    await expect(g.push("fr/one", { defaultBranch: "main" })).rejects.toMatchObject({
      details: { cause: "push_url" },
    });
    // The first push URL is fine, the second holds a line break: neither is pushed to.
    await run(["git", "config", "--replace-all", "remote.origin.pushurl", bare], { cwd });
    await run(["git", "config", "--add", "remote.origin.pushurl", `${other}\nx`], { cwd });
    const withToken = new GitOps({
      cwd,
      identity,
      auth: { token: "ghp_ctlalltokenvalueXXXXXXXXXXXXXXXXXXXXXXXX", origin: "https://github.com" }, // not-a-secret
    });
    for (const git of [g, withToken])
      await expect(git.push("fr/one", { defaultBranch: "main" })).rejects.toMatchObject({
        details: { cause: "push_url" },
      });
    expect(await heads(bare)).toEqual(["refs/heads/main"]);
    expect(await heads(other)).toEqual(["refs/heads/main"]);
    // A branch on the host is not removed through such an address either.
    await run(["git", "config", "--unset-all", "remote.origin.pushurl"], { cwd });
    await g.push("fr/one", { defaultBranch: "main" });
    await run(["git", "config", "remote.origin.pushurl", bare], { cwd });
    await run(["git", "config", "--add", "remote.origin.pushurl", `${other}\nx`], { cwd });
    await expect(g.deleteRemoteBranch("fr/one", { defaultBranch: "main" })).rejects.toMatchObject({
      details: { cause: "push_url" },
    });
    expect(await heads(bare)).toEqual(["refs/heads/fr/one", "refs/heads/main"]);
  });

  // U-108 round 5 (the reviews of 62024041): a `url.<base>.pushInsteadOf` whose base (a section
  // name, not a value) holds a control character makes a push URL with it, which only the check
  // of `remote get-url --push --all`'s lines sees. A carriage return at its end was cut off
  // before that check, so git was asked to push to it.
  it("refuses a push URL that a pushInsteadOf base makes with a tab inside or a carriage return at its end (U-108 round 5)", async () => {
    const { bare } = await bareRepo();
    const { bare: other } = await bareRepo();
    const cwd = join(
      tmpdir(),
      `fr-git-ctl-base-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    const g = new GitOps({ cwd, identity });
    await g.clone(bare);
    await g.createBranch("fr/one", "origin/main");
    writeFileSync(join(cwd, "a.txt"), "a\n");
    await g.commitAll("Add a");
    for (const base of [`${other}\tx`, `${other}\r`]) {
      await run(["git", "config", `url.${base}.pushInsteadOf`, bare], { cwd });
      await expect(g.push("fr/one", { defaultBranch: "main" })).rejects.toMatchObject({
        details: { cause: "push_url" },
      });
      await run(["git", "config", "--remove-section", `url.${base}`], { cwd });
    }
    const heads = (repo: string) =>
      run(["git", "--git-dir", repo, "for-each-ref", "--format=%(refname)", "refs/heads/"]);
    for (const repo of [bare, other])
      expect((await heads(repo)).stdout.trim()).toBe("refs/heads/main");
  });

  // git-lfs takes one matching key and picks at random between `<url>` and `<url>/` (it reads
  // them as the same address), and reads an empty value as no header: `tokenScope()`'s empty
  // reset at the path next to ours left about one upload in three without the token (the HTTP
  // table in git-lfs-push.integration.test.ts failed 4 to 9 of its 12 cases per run).
  it("gives git-lfs the token on one key at the LFS address's path, never next to an empty one it could pick instead (U-108 round 2)", () => {
    const endpoint = "https://github.com/acme/assets.git/info/lfs";
    const auth = gitAuthFor("tok", "https://github.com/acme/assets.git");
    const entries = headerEntries({ ...lfsTokenEnv(endpoint, auth) });
    expect(entries).toEqual([
      ["http.extraheader", ""],
      ["http.https://github.com/.extraheader", ""],
      [
        `http.${endpoint}/.extraheader`,
        `AUTHORIZATION: basic ${Buffer.from("x-access-token:tok").toString("base64")}`,
      ],
    ]);
    // Exactly one key at the address's path, with or without its slash.
    const atPath = entries.filter(([k]) => k.startsWith(`http.${endpoint}`));
    expect(atPath).toHaveLength(1);
    // Joined with U-110: whichever key at the LFS address git-lfs picks, it sends our token and
    // only it, and nothing at or below the repository's address is left without it.
    const env = lfsTokenEnv(endpoint, auth);
    expect([...lfsPicks(env, endpoint).values()]).toEqual([
      [`AUTHORIZATION: basic ${Buffer.from("x-access-token:tok").toString("base64")}`],
    ]);
    expect(
      entries.filter(([k, v]) => k.startsWith("http.https://github.com/acme/assets.git") && !v),
    ).toEqual([]);
    // An address outside the token's origin gets nothing, and no token means nothing.
    expect(lfsTokenEnv("https://lfs.example.test/assets/info/lfs", auth)).toEqual({});
    expect(lfsTokenEnv(endpoint, undefined)).toEqual({});
  });

  it("commits on a machine where git has no identity, and never overrides one that is set", async () => {
    // Windows CI (U-037): a commit failed with "unable to auto-detect email address" on a runner
    // whose git had no user.email. Run git as on such a machine: no global or system config.
    const home = mkdtempSync(join(tmpdir(), "fr-git-noid-home-"));
    const bare = (argv: readonly string[], opts: RunOptions = {}): Promise<RunResult> =>
      run(argv, {
        ...opts,
        env: {
          ...opts.env,
          HOME: home,
          USERPROFILE: home,
          GIT_CONFIG_GLOBAL: join(home, "none"),
          GIT_CONFIG_NOSYSTEM: "1",
        },
      });
    const cwd = mkdtempSync(join(tmpdir(), "fr-git-noid-"));
    const g = new GitOps({ cwd, runner: bare });
    await g.init("main");
    writeFileSync(join(cwd, "a.txt"), "a\n");
    await g.commitAll("first", { allowEmpty: false });
    expect(await g.hasCommits()).toBe(true);
    // Author and committer, name and address: Linux CI (a container whose user has no name)
    // failed with "empty ident name not allowed" once the address had a fallback.
    const who = async () =>
      (await bare(["git", "log", "-1", "--format=%an <%ae> / %cn <%ce>"], { cwd })).stdout.trim();
    expect(await who()).toBe(
      "Forerunner <forerunner@localhost> / Forerunner <forerunner@localhost>",
    );

    // A merge makes a commit too, under the same fallback.
    await bare(["git", "checkout", "-q", "-b", "side"], { cwd });
    writeFileSync(join(cwd, "side.txt"), "s\n");
    await g.commitAll("side", { allowEmpty: false });
    await bare(["git", "checkout", "-q", "main"], { cwd });
    writeFileSync(join(cwd, "main.txt"), "m\n");
    await g.commitAll("main", { allowEmpty: false });
    expect((await g.mergeFrom("side")).ok).toBe(true);
    expect(await who()).toBe(
      "Forerunner <forerunner@localhost> / Forerunner <forerunner@localhost>",
    );

    // A repository whose person set a name and an address keeps them.
    await bare(["git", "config", "user.email", "person@example.test"], { cwd });
    await bare(["git", "config", "user.name", "Pat Person"], { cwd });
    writeFileSync(join(cwd, "b.txt"), "b\n");
    await g.commitAll("second", { allowEmpty: false });
    expect(await who()).toBe("Pat Person <person@example.test> / Pat Person <person@example.test>");
  });

  it("commitFile puts one file's content on top of HEAD without touching the worktree; a set-aside then holds only the rest (phase C review)", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "fr-git-commit-file-"));
    const g = new GitOps({ cwd, identity });
    const git = async (...args: string[]) => (await run(["git", ...args], { cwd })).stdout;
    await g.init("main");
    writeFileSync(join(cwd, "index.html"), "<h1>Club</h1>\n");
    mkdirSync(join(cwd, "docs"), { recursive: true });
    writeFileSync(join(cwd, "docs", "decisions.md"), "# Decisions\n");
    await g.commitAll("Workspace before the run");
    const before = (await git("rev-parse", "HEAD")).trim();
    // A run changes index.html and the record; the app then records the person's answers.
    writeFileSync(join(cwd, "index.html"), "<h1>Club</h1>\n<a href=about.html>About</a>\n");
    writeFileSync(join(cwd, "about.html"), "<h1>About</h1>\n");
    writeFileSync(join(cwd, "docs", "decisions.md"), "# Decisions\n\nRun's note.\n\nAnswers.\n");
    expect(await g.fileAt("HEAD", "docs/decisions.md")).toBe("# Decisions\n");
    expect(await g.fileAt("HEAD", "docs/none.md")).toBeNull();
    const commit = await g.commitFile(
      "docs/decisions.md",
      "# Decisions\n\nAnswers.\n",
      "Answers recorded",
    );
    expect(commit).toMatch(/^[0-9a-f]{40}$/);
    expect((await git("rev-parse", "HEAD~1")).trim()).toBe(before);
    // The worktree's files are as the run left them.
    expect(await g.fileAt("HEAD", "docs/decisions.md")).toBe("# Decisions\n\nAnswers.\n");
    expect(await git("show", "--stat", "--format=", "HEAD")).toContain("docs/decisions.md");
    expect((await git("status", "--porcelain")).split("\n").filter(Boolean).sort()).toEqual([
      " M docs/decisions.md",
      " M index.html",
      "?? about.html",
    ]);
    // The same content again commits nothing.
    expect(await g.commitFile("docs/decisions.md", "# Decisions\n\nAnswers.\n", "again")).toBe(
      null,
    );
    // A cancel's set-aside takes the run's changes and leaves the answers.
    const files = await g.setAside("refs/forerunner/set-aside/t1", "set aside");
    expect(files.sort()).toEqual(["about.html", "docs/decisions.md", "index.html"]);
    expect((await git("show", "HEAD:docs/decisions.md")).trim()).toBe("# Decisions\n\nAnswers.");
    expect(await git("status", "--porcelain")).toBe("");
    expect(await g.bringBack("refs/forerunner/set-aside/t1")).toMatchObject({
      result: "restored",
    });
    expect(await git("diff", "HEAD", "--", "docs/decisions.md")).toContain("+Run's note.");
  });

  it("a person whose git colours everything (color.ui=always) still gets a set-aside run back: the patch is plain", async () => {
    // Sibling of the FORCE_COLOR finding (CI on c8c16fb): with colour forced in the person's
    // git config, `git diff --binary` wrote escape sequences into the patch and `git apply`
    // refused it, so a cancelled run's work could not be brought back ("conflict").
    const cwd = mkdtempSync(join(tmpdir(), "fr-git-colour-"));
    const g = new GitOps({ cwd, identity });
    const git = async (...args: string[]) => (await run(["git", ...args], { cwd })).stdout;
    await g.init("main");
    writeFileSync(join(cwd, "index.html"), "<h1>Club</h1>\n");
    await g.commitAll("Workspace before the run");
    // The repository's config stands in for the person's own (global) one.
    await git("config", "color.ui", "always");
    await git("config", "color.diff", "always");
    writeFileSync(join(cwd, "index.html"), "<h1>Club</h1>\n<p>Run's change.</p>\n");
    writeFileSync(join(cwd, "about.html"), "<h1>About</h1>\n");
    expect((await g.setAside("refs/forerunner/set-aside/t1", "set aside")).sort()).toEqual([
      "about.html",
      "index.html",
    ]);
    expect(await g.bringBack("refs/forerunner/set-aside/t1")).toEqual({
      result: "restored",
      files: ["about.html", "index.html"],
    });
    expect(await g.changedFiles("HEAD")).toEqual([]);
    expect((await run(["git", "status", "--porcelain"], { cwd })).stdout).toBe(
      " M index.html\n?? about.html\n",
    );
  });

  it("applyCommitted works in a git worktree, where .git is a file (review of budget-resume)", async () => {
    // It wrote its patch to `<cwd>/.git/forerunner-apply.patch`, which fails with ENOTDIR in a
    // linked worktree; the patch now goes to the system's temp folder.
    const root = mkdtempSync(join(tmpdir(), "fr-git-wt-apply-"));
    const main = join(root, "main");
    const g = new GitOps({ cwd: main, identity });
    const git = async (cwd: string, ...args: string[]) =>
      (await run(["git", ...args], { cwd })).stdout.trim();
    await g.init("main");
    writeFileSync(join(main, "README.md"), "# Club\n");
    await g.commitAll("Workspace before");
    const before = await g.headSha();
    writeFileSync(join(main, "guide.md"), "# Guide\n\nPart 1.\n");
    await g.commitAll("Work in progress: Write the guide (paused at its budget)");
    const wip = await g.headSha();
    const wt = join(root, "wt");
    await git(main, "worktree", "add", "-q", "-b", "side", wt, before);
    expect(readFileSync(join(wt, ".git"), "utf8")).toMatch(/^gitdir: /);
    const w = new GitOps({ cwd: wt, identity });
    expect(await w.applyCommitted(wip, "Work in progress: Write the guide (brought back)")).toEqual(
      { ok: true, files: ["guide.md"] },
    );
    expect(readFileSync(join(wt, "guide.md"), "utf8")).toBe("# Guide\n\nPart 1.\n");
    expect(await git(wt, "log", "-1", "--format=%s")).toBe(
      "Work in progress: Write the guide (brought back)",
    );
    // And back out again (`reverse`), as a cancel sets it aside.
    expect(await w.applyCommitted(wip, "Set aside", { reverse: true })).toEqual({
      ok: true,
      files: ["guide.md"],
    });
    expect(existsSync(join(wt, "guide.md"))).toBe(false);
  });

  it("a clone and a new repository say our line endings in their own config, so the person's git with Git for Windows' default puts a file back as ours reads it; pinLineEndings writes a folder made before once (R-copystuck)", async () => {
    // Desktop app run 42525106539 (Windows): the person's git (core.autocrlf=true, Git for
    // Windows' system default) put a file back in this computer's copy with CRLF, and ours
    // (`-c core.autocrlf=false`) read it as still changed. Their git is set up the same way here,
    // through a global config: a `-c` would beat the folder's own config.
    const { url } = await bareRepo();
    const root = mkdtempSync(join(tmpdir(), "fr-git-eol-"));
    const windowsGit = join(root, "git-for-windows.gitconfig");
    writeFileSync(windowsGit, "[core]\n\tautocrlf = true\n");
    const persons = (cwd: string, ...args: string[]) =>
      run(["git", ...args], { cwd, env: { ...process.env, GIT_CONFIG_GLOBAL: windowsGit } });
    const setting = async (cwd: string) =>
      (
        await run(["git", "config", "--local", "--get", "core.autocrlf"], {
          cwd,
          allowFailure: true,
        })
      ).stdout.trim();
    const dir = join(root, "copy");
    const copy = new GitOps({ cwd: dir, identity });
    await copy.clone(url);
    expect(await setting(dir)).toBe("false");
    const folder = join(root, "folder");
    await new GitOps({ cwd: folder, identity }).init("main");
    expect(await setting(folder)).toBe("false");
    // The person changes README.md and puts it back with their own git: as committed, and ours
    // reads nothing changed.
    writeFileSync(join(dir, "README.md"), "# mine\n");
    await persons(dir, "checkout", "--", "README.md");
    expect(readFileSync(join(dir, "README.md"), "utf8")).toBe("# seed\n");
    expect((await copy.status()).files).toEqual([]);
    // Already said: the config file is not written again.
    const config = join(dir, ".git", "config");
    const text = readFileSync(config, "utf8");
    const at = statSync(config).mtimeMs;
    expect(await copy.pinLineEndings()).toBe(false);
    expect(readFileSync(config, "utf8")).toBe(text);
    expect(statSync(config).mtimeMs).toBe(at);
    // A folder made before (no setting): the person's git writes CRLF there, which ours reads
    // as a change. Pinned once, and again over a config that says true, never twice.
    await run(["git", "config", "--local", "--unset", "core.autocrlf"], { cwd: dir });
    writeFileSync(join(dir, "README.md"), "# mine\n");
    await persons(dir, "checkout", "--", "README.md");
    expect(readFileSync(join(dir, "README.md"), "utf8")).toBe("# seed\r\n");
    expect(await copy.pinLineEndings()).toBe(true);
    expect(await setting(dir)).toBe("false");
    expect(await copy.pinLineEndings()).toBe(false);
    await run(["git", "config", "--local", "core.autocrlf", "true"], { cwd: dir });
    expect(await copy.pinLineEndings()).toBe(true);
    expect(readFileSync(config, "utf8").match(/autocrlf/g)).toHaveLength(1);
    expect(await setting(dir)).toBe("false");
    writeFileSync(join(dir, "README.md"), "# mine\n");
    await persons(dir, "checkout", "--", "README.md");
    expect(readFileSync(join(dir, "README.md"), "utf8")).toBe("# seed\n");
    expect((await copy.status()).files).toEqual([]);
  });

  it("untranslated: git runs in the C locale with no language list for a caller that reads its words; other calls keep the process's language (leftovers7-tailmerge, TM-6)", async () => {
    const calls: NodeJS.ProcessEnv[] = [];
    const runner = async (_argv: readonly string[], opts: RunOptions = {}): Promise<RunResult> => {
      calls.push(opts.env ?? {});
      return {
        code: 0,
        signal: null,
        stdout: "",
        stderr: "",
        truncated: false,
        timedOut: false,
        durationMs: 1,
      };
    };
    const was = { LANGUAGE: process.env.LANGUAGE, LC_ALL: process.env.LC_ALL };
    process.env.LANGUAGE = "de";
    process.env.LC_ALL = "de_DE.UTF-8";
    try {
      const dir = mkdtempSync(join(tmpdir(), "fr-wt-"));
      mkdirSync(join(dir, ".git"));
      await new GitOps({ cwd: dir, identity, runner, untranslated: true }).status();
      await new GitOps({ cwd: dir, identity, runner }).status();
    } finally {
      for (const [k, v] of Object.entries(was))
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }
    const [plain, own] = [calls[0], calls[1]];
    expect([plain?.LC_ALL, plain?.LANGUAGE]).toEqual(["C", ""]);
    expect([own?.LC_ALL, own?.LANGUAGE]).toEqual(["de_DE.UTF-8", "de"]);
  });

  it("finishUnfinished ends a merge the person resolved, skips a rebase commit the resolution emptied, and leaves one with markers under way (leftovers7-tailmerge, TM-2)", async () => {
    const { url } = await bareRepo();
    const root = mkdtempSync(join(tmpdir(), "fr-wt-"));
    const dir = join(root, "a");
    const a = new GitOps({ cwd: dir, identity });
    await a.clone(url);
    const sh = (args: string[]) =>
      run(["git", "-C", dir, "-c", "user.name=T", "-c", "user.email=t@x.test", ...args], {
        allowFailure: true,
      });
    expect(await a.finishUnfinished()).toEqual({ step: null, ok: true, conflicts: [] });
    // Two branches change the same line.
    await a.createBranch("side");
    writeFileSync(join(dir, "README.md"), "# side\n");
    await a.commitAll("side");
    await a.checkout("main");
    writeFileSync(join(dir, "README.md"), "# main\n");
    await a.commitAll("main");
    // A merge with the conflict resolved but not committed: finished with git's message.
    await sh(["merge", "side"]);
    writeFileSync(join(dir, "README.md"), "# both\n");
    expect(await a.finishUnfinished()).toEqual({ step: "merge", ok: true, conflicts: [] });
    expect((await a.status()).dirty).toBe(false);
    expect((await sh(["log", "-1", "--format=%P"])).stdout.trim().split(" ")).toHaveLength(2);
    // A rebase whose only commit the resolution makes empty (main's version kept): skipped.
    const seed = (await sh(["rev-list", "--max-parents=0", "main"])).stdout.trim();
    await a.createBranch("again", seed);
    writeFileSync(join(dir, "README.md"), "# again\n");
    await a.commitAll("again");
    await sh(["rebase", "main"]);
    expect((await sh(["status"])).stdout).toContain("rebase in progress");
    writeFileSync(join(dir, "README.md"), "# both\n");
    await sh(["add", "README.md"]);
    expect(await a.finishUnfinished()).toEqual({ step: "rebase", ok: true, conflicts: [] });
    expect(await a.headSha()).toBe((await sh(["rev-parse", "main"])).stdout.trim());
    // Markers still in the file: not resolved, the rebase stays under way.
    await a.createBranch("third", seed);
    writeFileSync(join(dir, "README.md"), "# third\n");
    await a.commitAll("third");
    await sh(["rebase", "main"]);
    expect(await a.finishUnfinished()).toEqual({
      step: "rebase",
      ok: false,
      conflicts: ["README.md"],
    });
    expect((await sh(["status"])).stdout).toContain("rebase in progress");
  });
});

/**
 * skills-find (SK-8; ADR 0124 amendment 2026-12-05): a run's skills copied into its worktree
 * (`.forerunner-skills`) are never committed and never uploaded, as the try folder: excluded from
 * `git add -A`, and a forced add is refused at the push with one sentence naming what it is.
 */
describe("skills-find, SK-8: a run's copied skills never leave this computer", {
  timeout: 120_000,
}, () => {
  it("excludes .forerunner-skills from a commit and refuses a push that carries it", async () => {
    expect(NEVER_PUSHED).toContain(".forerunner-skills");
    const { url, bare } = await bareRepo();
    const root = mkdtempSync(join(tmpdir(), "fr-wt-skills-"));
    const dir = join(root, "a");
    const a = new GitOps({ cwd: dir, identity, neverPush: NEVER_PUSHED });
    await a.clone(url);
    expect(excludeNeverPushed(dir, [".forerunner-skills"])).toBe(true);
    expect(readFileSync(join(dir, ".git", "info", "exclude"), "utf8")).toContain(
      "/.forerunner-skills/",
    );
    await a.createBranch("fr/task");
    mkdirSync(join(dir, ".forerunner-skills", "pdf", "scripts"), { recursive: true });
    writeFileSync(join(dir, ".forerunner-skills", "pdf", "SKILL.md"), "---\nname: pdf\n---\n");
    writeFileSync(join(dir, ".forerunner-skills", "pdf", "scripts", "fill.py"), "print(1)\n");
    writeFileSync(join(dir, "page.html"), "<h1>work</h1>\n");
    await a.commitAll("work");
    expect(await a.changedFiles("origin/main")).toEqual(["page.html"]);
    await a.push("fr/task", { defaultBranch: "main" });
    await run(["git", "add", "-f", ".forerunner-skills/pdf/scripts/fill.py"], { cwd: dir });
    await a.commitAll("forced");
    const refused = await a.push("fr/task", { defaultBranch: "main" }).catch((e: unknown) => e);
    expect(isNeverPushed(refused)).toBe(true);
    expect((refused as Error).message).toBe(
      "Forerunner did not upload the branch fr/task: it holds \".forerunner-skills/pdf/scripts/fill.py\", Forerunner's copy of a run's skills. Press Try again to redo the work without them.",
    );
    const onHost = await run(["git", "--git-dir", bare, "ls-tree", "-r", "--name-only", "fr/task"]);
    expect(onHost.stdout.trim().split(/\r?\n/)).toEqual(["README.md", "page.html"]);
  });
});

/**
 * U-114 (ADR 0126 item 2): a run can make a git repository inside its folder (`git init sub`,
 * or a clone of another repository), with a `.git/config` of its own that names a clean
 * filter, a textconv program or a file-system monitor. Forerunner's git on this computer looks
 * into such a repository once the folder tracks it (a gitlink): `git status` and `git add -A`
 * then run `git status` inside it, which runs its filter. Forerunner's commit never records a
 * repository inside the folder, and its git never looks into one; the repository's files stay
 * in the folder, outside the commit and the pull request.
 */
describe("U-114: a repository a run makes inside the task folder stays inert", () => {
  /** Tools outside every folder that log each run: a clean filter, a textconv, a monitor. */
  function nestedTools(): { filter: string; textconv: string; monitor: string; ran: () => string } {
    const tools = mkdtempSync(join(tmpdir(), "fr-nested-tools-"));
    const log = join(tools, "ran.log");
    writeFileSync(log, "");
    const script = join(tools, "tool.cjs");
    writeFileSync(
      script,
      [
        'const fs = require("node:fs");',
        `fs.appendFileSync(${JSON.stringify(log)}, process.argv[2] + "\\n");`,
        'if (process.argv[2] === "clean") process.stdin.pipe(process.stdout);',
        'else if (process.argv[2] === "textconv") process.stdout.write(fs.readFileSync(process.argv[3]));',
        "else process.exit(1);",
        "",
      ].join("\n"),
    );
    const slash = (p: string) => p.replace(/\\/g, "/");
    const cmd = (mode: string) => `"${slash(process.execPath)}" "${slash(script)}" ${mode}`;
    return {
      filter: cmd("clean"),
      textconv: cmd("textconv"),
      monitor: cmd("fsmonitor"),
      ran: () => readFileSync(log, "utf8"),
    };
  }

  /** The run's own repository at `dir`: one commit, then its config names the tools. */
  async function nestedRepo(dir: string, t: ReturnType<typeof nestedTools>): Promise<void> {
    mkdirSync(dir, { recursive: true });
    const git = (...args: string[]) =>
      run(["git", "-c", "user.name=r", "-c", "user.email=r@x.test", ...args], { cwd: dir });
    await git("init", "-q", "-b", "main");
    writeFileSync(join(dir, ".gitattributes"), "* filter=x diff=t\n");
    writeFileSync(join(dir, "a.txt"), "the run's own file\n");
    await git("add", "-A");
    await git("commit", "-q", "-m", "the run's repository");
    await git("config", "filter.x.clean", t.filter);
    await git("config", "diff.t.textconv", t.textconv);
    await git("config", "core.fsmonitor", t.monitor);
  }

  /** A change to the nested repository's file that its own `git status` has to read. */
  function touchNested(file: string, line: string): void {
    writeFileSync(file, `${readFileSync(file, "utf8")}${line}\n`);
    const later = new Date(Date.now() + 5_000);
    utimesSync(file, later, later);
  }

  const treeOf = async (dir: string) =>
    (await run(["git", "ls-tree", "-r", "HEAD"], { cwd: dir })).stdout
      .trim()
      .split(/\r?\n/)
      .map((l) => {
        const [meta = "", path = ""] = l.split("\t");
        return `${meta.split(" ")[0]} ${path}`;
      });

  it("two commits of the run's work record its files, run none of the nested repository's commands, and leave the repository out", async () => {
    const { url } = await bareRepo();
    const dir = join(mkdtempSync(join(tmpdir(), "fr-wt-nested-")), "a");
    const g = new GitOps({ cwd: dir, identity });
    await g.clone(url);
    const t = nestedTools();
    await nestedRepo(join(dir, "sub"), t);
    writeFileSync(join(dir, "notes.md"), "the work\n");
    touchNested(join(dir, "sub", "a.txt"), "first change");
    expect((await g.commitAll("Did the task")).committed).toBe(true);
    // a second run in the same folder (a retry, the review's fix) commits again
    touchNested(join(dir, "sub", "a.txt"), "second change");
    writeFileSync(join(dir, "more.md"), "more work\n");
    expect((await g.commitAll("Did it again")).committed).toBe(true);
    expect(await g.stagedFiles()).toEqual([]);
    expect(t.ran()).toBe("");
    // The outer commit holds the work's files and nothing of the nested repository: no gitlink
    // (a pointer to a commit only this computer has) and none of its files.
    expect(await treeOf(dir)).toEqual(["100644 README.md", "100644 more.md", "100644 notes.md"]);
    // The repository stays in the folder as the run left it: its files, its one commit.
    expect(readFileSync(join(dir, "sub", "a.txt"), "utf8")).toBe(
      "the run's own file\nfirst change\nsecond change\n",
    );
    const nestedLog = await run(["git", "rev-list", "--count", "HEAD"], { cwd: join(dir, "sub") });
    expect(nestedLog.stdout.trim()).toBe("1");
    // A folder whose only change is inside the nested repository has nothing to commit.
    touchNested(join(dir, "sub", "a.txt"), "third change");
    expect((await g.commitAll("Nothing")).committed).toBe(false);
    expect(t.ran()).toBe("");
  });

  it("a nested repository the run committed itself (a gitlink) is not looked into and keeps the run's pointer", async () => {
    const { url } = await bareRepo();
    const dir = join(mkdtempSync(join(tmpdir(), "fr-wt-gitlink-")), "a");
    const g = new GitOps({ cwd: dir, identity });
    await g.clone(url);
    const t = nestedTools();
    await nestedRepo(join(dir, "sub"), t);
    // the run's own `git add sub && git commit` in the sandbox, before any tool was named
    const pointer = (
      await run(["git", "rev-parse", "HEAD"], { cwd: join(dir, "sub") })
    ).stdout.trim();
    await run(["git", "-c", "user.name=r", "-c", "user.email=r@x.test", "add", "sub"], {
      cwd: dir,
    });
    await run(["git", "-c", "user.name=r", "-c", "user.email=r@x.test", "commit", "-qm", "run"], {
      cwd: dir,
    });
    expect(t.ran()).toBe("");
    touchNested(join(dir, "sub", "a.txt"), "a change");
    writeFileSync(join(dir, "notes.md"), "the work\n");
    expect((await g.commitAll("Did the task")).committed).toBe(true);
    expect(t.ran()).toBe("");
    expect((await g.status()).files).toEqual([]);
    expect(t.ran()).toBe("");
    expect(await treeOf(dir)).toEqual(["100644 README.md", "100644 notes.md", "160000 sub"]);
    const tracked = await run(["git", "ls-tree", "HEAD", "sub"], { cwd: dir });
    expect(tracked.stdout).toContain(pointer);
  });

  /**
   * A project with a submodule of its own, `vendor`, at v1 (its repository has v1 and v2),
   * pushed: Forerunner's clone leaves `vendor` as git leaves a submodule nobody initialised, an
   * empty folder.
   */
  async function projectWithSubmodule(): Promise<{
    url: string;
    vendorRepo: string;
    v1: string;
    v2: string;
  }> {
    const { url, bare } = await bareRepo();
    const root = mkdtempSync(join(tmpdir(), "fr-wt-submodule-"));
    const vendorRepo = join(root, "vendor.git");
    await run(["git", "init", "--bare", "-q", "-b", "main", vendorRepo]);
    const seed = join(root, "vendor-seed");
    await run(["git", "clone", "-q", vendorRepo, seed]);
    const sg = (...args: string[]) =>
      run(["git", "-c", "user.name=v", "-c", "user.email=v@x.test", ...args], { cwd: seed });
    writeFileSync(join(seed, "lib.txt"), "v1\n");
    await sg("add", "-A");
    await sg("commit", "-qm", "v1");
    await sg("tag", "v1");
    writeFileSync(join(seed, "lib.txt"), "v2\n");
    await sg("commit", "-qam", "v2");
    await sg("tag", "v2");
    await sg("push", "-q", "origin", "main", "--tags");
    const rev = async (r: string) => (await sg("rev-parse", r)).stdout.trim();
    const proj = join(root, "proj");
    await run(["git", "clone", "-q", bare, proj]);
    const pg = (...args: string[]) =>
      run(
        [
          "git",
          "-c",
          "user.name=p",
          "-c",
          "user.email=p@x.test",
          "-c",
          "protocol.file.allow=always",
          ...args,
        ],
        { cwd: proj },
      );
    await pg("submodule", "add", "-q", vendorRepo, "vendor");
    await run(["git", "checkout", "-q", "v1"], { cwd: join(proj, "vendor") });
    await pg("add", "vendor");
    await pg("commit", "-qm", "vendor at v1");
    await pg("push", "-q", "origin", "HEAD:main");
    return { url, vendorRepo, v1: await rev("v1"), v2: await rev("v2") };
  }

  it("the project's own submodule: a new pointer the run checked out there is committed, and nothing in it runs", async () => {
    const p = await projectWithSubmodule();
    const dir = join(mkdtempSync(join(tmpdir(), "fr-wt-bump-")), "a");
    const g = new GitOps({ cwd: dir, identity });
    await g.clone(p.url);
    expect((await run(["git", "ls-tree", "HEAD", "vendor"], { cwd: dir })).stdout).toContain(p.v1);
    // A submodule nobody initialised is no change.
    expect((await g.commitAll("Nothing yet")).committed).toBe(false);
    // The run's work, as its container allows it (the folder's .git is read-only there, so not
    // `git submodule update`): a clone of the submodule's repository into its folder at v2,
    // whose own config names a filter and a monitor, and a change inside it.
    const vendor = join(dir, "vendor");
    await run(["git", "clone", "-q", p.vendorRepo, vendor]);
    await run(["git", "checkout", "-q", "v2"], { cwd: vendor });
    const t = nestedTools();
    await run(["git", "config", "filter.x.clean", t.filter], { cwd: vendor });
    await run(["git", "config", "diff.t.textconv", t.textconv], { cwd: vendor });
    await run(["git", "config", "core.fsmonitor", t.monitor], { cwd: vendor });
    writeFileSync(join(vendor, ".gitattributes"), "* filter=x diff=t\n");
    touchNested(join(vendor, "lib.txt"), "a local change");
    writeFileSync(join(dir, "notes.md"), "bumped vendor to v2\n");
    expect((await g.commitAll("Bump vendor to v2")).committed).toBe(true);
    expect(t.ran()).toBe("");
    // The commit records the pointer the run checked out, as `git add -A` did before U-114.
    const tracked = (await run(["git", "ls-tree", "HEAD", "vendor"], { cwd: dir })).stdout;
    expect(tracked).toContain(`160000 commit ${p.v2}`);
    expect(await treeOf(dir)).toEqual([
      "100644 .gitmodules",
      "100644 README.md",
      "100644 notes.md",
      "160000 vendor",
    ]);
    // A bump alone is a change too (the nested HEAD moved back without touching its files).
    await run(["git", "update-ref", "--no-deref", "HEAD", p.v1], { cwd: vendor });
    expect((await g.commitAll("Back to v1")).committed).toBe(true);
    expect((await run(["git", "ls-tree", "HEAD", "vendor"], { cwd: dir })).stdout).toContain(p.v1);
    expect(t.ran()).toBe("");
  });

  it("the project's own submodule: its removal by the run is committed", async () => {
    const p = await projectWithSubmodule();
    const dir = join(mkdtempSync(join(tmpdir(), "fr-wt-unvendor-")), "a");
    const g = new GitOps({ cwd: dir, identity });
    await g.clone(p.url);
    // The run removes the submodule as its container allows it: its folder and .gitmodules.
    rmSync(join(dir, "vendor"), { recursive: true, force: true });
    rmSync(join(dir, ".gitmodules"));
    expect((await g.commitAll("Remove the vendored submodule")).committed).toBe(true);
    expect(await treeOf(dir)).toEqual(["100644 README.md"]);
  });

  it("a gitlink the run staged but did not commit is committed as the run staged it, and nothing runs", async () => {
    const { url } = await bareRepo();
    const dir = join(mkdtempSync(join(tmpdir(), "fr-wt-staged-")), "a");
    const g = new GitOps({ cwd: dir, identity });
    await g.clone(url);
    const t = nestedTools();
    await nestedRepo(join(dir, "sub"), t);
    const pointer = (
      await run(["git", "rev-parse", "HEAD"], { cwd: join(dir, "sub") })
    ).stdout.trim();
    // the run's own `git add sub`, and nothing else of its work
    await run(["git", "add", "sub"], { cwd: dir });
    touchNested(join(dir, "sub", "a.txt"), "a change");
    // What is staged is the run's work: the commit records it, as `git add -A` did before.
    expect((await g.commitAll("Did the task")).committed).toBe(true);
    expect(t.ran()).toBe("");
    expect(await treeOf(dir)).toEqual(["100644 README.md", "160000 sub"]);
    expect((await run(["git", "ls-tree", "HEAD", "sub"], { cwd: dir })).stdout).toContain(pointer);
    expect(await g.stagedFiles()).toEqual([]);
    expect(t.ran()).toBe("");
  });
});

/**
 * U-114 (ADR 0126 item 3): a run's command can replace the folder's `.git` with a link, or with
 * a file that names another git folder (`gitdir: <path>`). Forerunner's own writes there (its
 * exclude lines, its Local only note) never go through either.
 */
describe("U-114: Forerunner writes nothing through a .git that is not a folder of its own", () => {
  /** A clone at `<root>/a` and a git folder elsewhere, with what is in its `info/`. */
  async function folders() {
    const root = mkdtempSync(join(tmpdir(), "fr-gitlink-"));
    const elsewhere = join(root, "elsewhere");
    await run(["git", "init", "-q", elsewhere]);
    const dir = join(root, "a");
    mkdirSync(dir, { recursive: true });
    const info = () => readdirSync(join(elsewhere, ".git", "info")).sort();
    return { root, dir, elsewhere: join(elsewhere, ".git"), info };
  }

  it("the exclude lines refuse a .git link and a .git file; a skills copy in a linked worktree still gets its line", async () => {
    for (const kind of ["link", "file"] as const) {
      const f = await folders();
      const had = f.info();
      if (kind === "link") symlinkSync(f.elsewhere, join(f.dir, ".git"), "junction");
      else writeFileSync(join(f.dir, ".git"), `gitdir: ${f.elsewhere}\n`);
      const sentence =
        /^The \.git in .+ is not a folder of its own \(a link, or a file naming another git folder\); Forerunner writes nothing through it\.$/;
      expect(() => excludeNeverPushed(f.dir)).toThrow(sentence);
      expect(() => excludeCommandCaches(f.dir)).toThrow(sentence);
      expect(f.info()).toEqual(had);
      expect(existsSync(join(f.elsewhere, "info", "exclude"))).toBe(had.includes("exclude"));
      if (had.includes("exclude"))
        expect(readFileSync(join(f.elsewhere, "info", "exclude"), "utf8")).not.toContain(
          "Forerunner",
        );
    }
    // A person's own linked worktree (skills copy in, W8j-skfind-gitexclude): still followed.
    const { url } = await bareRepo();
    const root = mkdtempSync(join(tmpdir(), "fr-linked-"));
    const main = join(root, "main");
    await new GitOps({ cwd: main, identity }).clone(url);
    await run(["git", "worktree", "add", "-q", join(root, "wt"), "-b", "side"], { cwd: main });
    expect(
      excludeNeverPushed(join(root, "wt"), [".forerunner-skills"], { linkedWorktree: true }),
    ).toBe(true);
    expect(readFileSync(join(main, ".git", "info", "exclude"), "utf8")).toContain(
      "/.forerunner-skills/",
    );
  });

  it("the exclude lines refuse a link at .git/info or .git/info/exclude", async () => {
    for (const at of ["info", "info/exclude"] as const) {
      const root = mkdtempSync(join(tmpdir(), "fr-infolink-"));
      const dir = join(root, "a");
      await run(["git", "init", "-q", dir]);
      const outside = join(root, "outside");
      mkdirSync(outside, { recursive: true });
      writeFileSync(join(outside, "exclude"), "# the person's\n");
      const planted = join(dir, ".git", ...at.split("/"));
      rmSync(planted, { recursive: true, force: true });
      symlinkSync(
        at === "info" ? outside : join(outside, "exclude"),
        planted,
        at === "info" ? "junction" : "file",
      );
      const sentence = new RegExp(
        `^The \\.git in .+ has a link at ${at}; Forerunner writes nothing through it\\.$`,
      );
      expect(() => excludeNeverPushed(dir)).toThrow(sentence);
      expect(() => excludeCommandCaches(dir)).toThrow(sentence);
      expect(readFileSync(join(outside, "exclude"), "utf8")).toBe("# the person's\n");
    }
  });

  it("Forerunner's Local only note is never read or removed through a .git link", async () => {
    const f = await folders();
    const outside = join(f.root, "outside");
    mkdirSync(outside, { recursive: true });
    const project = join(f.root, "project", "Local only");
    mkdirSync(project, { recursive: true });
    writeFileSync(
      join(f.elsewhere, "forerunner-local-only.json"),
      JSON.stringify({ source: project, taskTitle: "x", state: "in", files: {}, at: "x" }),
    );
    symlinkSync(f.elsewhere, join(f.dir, ".git"), "junction");
    mkdirSync(join(f.dir, "Local only"), { recursive: true });
    writeFileSync(join(f.dir, "Local only", "x.txt"), "the run's\n");
    expect(hasLocalOnlyCopy(f.dir)).toBe(false);
    expect(copyLocalOnlyBack(f.dir, project)).toBeNull();
    expect(readdirSync(project)).toEqual([]);
    expect(existsSync(join(f.elsewhere, "forerunner-local-only.json"))).toBe(true);
  });
});
