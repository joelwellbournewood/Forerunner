import { spawn } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import {
  appDirs,
  basename,
  dirname,
  errorMessage,
  ForerunnerError,
  isGitFolderRefusal,
  isInside,
  join,
  resolve,
  run,
  SimulatedClock,
  sep,
  writeFileInFolder,
} from "@forerunner/platform";
import { MemoryVault, SecretResolver, type Vault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import type { ToolSpec } from "../src/agent/tools.ts";
import { composeRuntime } from "../src/daemon/compose.ts";
import { fileTools } from "../src/daemon/tools.ts";
import { SessionBudget } from "../src/enforcement/budget.ts";
import type { RunContext } from "../src/enforcement/hooks.ts";
import { KillFileWatcher, writeKillRequest } from "../src/enforcement/killfile.ts";
import { KillSwitch } from "../src/enforcement/killswitch.ts";
import {
  type ApprovalOutcome,
  type ApprovalPort,
  type ApprovalRequest,
  AutoApprove,
} from "../src/enforcement/ports.ts";
import { writeWorktreeFile } from "../src/sandbox/contain.ts";
import { LoopTaskExecutor, planItemFor } from "../src/session/executor.ts";
import { approvalKey } from "../src/wiring/state-ports.ts";
import {
  budget,
  deleteRepoTool,
  echoTool,
  flatPricing,
  harness,
  issue,
  registry,
  ScriptedProvider,
  settleSessions,
} from "./helpers.ts";

/**
 * Security review of the enforcement hooks (spec S.1, S.3, S.4, S.6, S.9): path containment
 * with traversal, look-alike prefixes, symlinks and drive letters; the domain allowlist against
 * IP literals, user-info tricks, look-alikes and schemes; approvals (collision and replay);
 * secrets by reference end to end through a real resolver; an audit row for every refusal;
 * the budget against non-finite numbers; the kill file against a malformed request. A test
 * marked `it.fails` is a finding on the current code (comment above it).
 */

const isWindows = process.platform === "win32";

function ctxFor(
  h: ReturnType<typeof harness>,
  token: ReturnType<typeof issue>,
  over: Partial<RunContext> = {},
): RunContext {
  return {
    token,
    budget: budget("sess-1", 5_000_000, h.clock),
    signal: new AbortController().signal,
    runDeadlineMs: h.clock.now() + 600_000,
    phase: "work",
    model: "fake-haiku",
    provider: "fake",
    billingSourceId: "bs",
    approvals: new Set(),
    ...over,
  };
}

async function refusal(fn: () => Promise<unknown>): Promise<ForerunnerError> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof ForerunnerError) return e;
    throw e;
  }
  throw new Error("expected the hook to refuse");
}

describe("hooks: path containment", () => {
  let root: string;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "fr-sec-paths-"));
    mkdirSync(join(root, "sub"), { recursive: true });
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("refuses every traversal form and look-alike prefix, allows what is inside, audits each refusal", async () => {
    const h = harness();
    const t = issue(h, { allowedPaths: [root] });
    const ctx = ctxFor(h, t, { cwd: root });
    const tools = registry();
    const read = tools.get("read_file") as ToolSpec;
    const outside = [
      "../x",
      join("..", "..", "etc", "passwd"),
      join(root, "..", "etc", "passwd"),
      join(root, "sub", "..", "..", "x"),
      resolve(tmpdir(), "elsewhere.txt"),
      `${root}2`,
      join(`${root}2`, "x"),
      join(root, "sub", "..", "..", `${root.split(/[\\/]/).pop() ?? ""}2`, "x"),
    ];
    for (const p of outside) {
      const e = await refusal(() => h.hooks.beforeToolCall(ctx, read, { path: p }));
      expect(e.code).toBe("path_not_allowed");
    }
    const denied = h.audit.entries.filter((a) => !a.allowed);
    expect(denied).toHaveLength(outside.length);
    for (const a of denied) {
      expect(a.deniedReason?.startsWith("path_not_allowed")).toBe(true);
      expect(a.tokenId).toBe(t.claims.id);
      expect(a.tool).toBe("read_file");
    }
    for (const p of [
      "a.txt",
      join("sub", "a.txt"),
      join(".", "a.txt"),
      join("sub", "..", "a.txt"),
      root,
      join(root, "sub"),
    ]) {
      const d = await h.hooks.beforeToolCall(ctx, read, { path: p });
      expect(d.allowed).toBe(true);
    }
  });

  it("an array path field is checked element by element", async () => {
    const h = harness();
    const t = issue(h, { allowedPaths: [root], allowedTools: ["read_many"] });
    const readMany: ToolSpec<{ paths: string[] }> = {
      name: "read_many",
      description: "read several files",
      schema: z.object({ paths: z.array(z.string()) }),
      actionClass: "read",
      risk: "low",
      pathFields: ["paths"],
      async execute() {
        return { content: "" };
      },
    };
    const e = await refusal(() =>
      h.hooks.beforeToolCall(ctxFor(h, t, { cwd: root }), readMany, {
        paths: ["a.txt", join("..", "secret.txt")],
      }),
    );
    expect(e.code).toBe("path_not_allowed");
  });

  it("a token without any path root admits no file at all, relative or absolute", async () => {
    const h = harness();
    const t = issue(h, { allowedPaths: [] });
    const read = registry().get("read_file") as ToolSpec;
    for (const p of ["a.txt", join(root, "a.txt"), root]) {
      const e = await refusal(() =>
        h.hooks.beforeToolCall(ctxFor(h, t, { cwd: root }), read, { path: p }),
      );
      expect(e.code).toBe("path_not_allowed");
    }
  });

  it.skipIf(!isWindows)(
    "Windows: another drive letter and a UNC path are outside; case is not",
    async () => {
      const h = harness();
      const t = issue(h, { allowedPaths: ["C:\\fr\\work"] });
      const read = registry().get("read_file") as ToolSpec;
      const ctx = ctxFor(h, t, { cwd: "C:\\fr\\work" });
      for (const p of [
        "D:\\fr\\work\\x",
        "\\\\server\\share\\x",
        "C:\\fr\\work2\\x",
        "C:\\fr\\x",
      ]) {
        const e = await refusal(() => h.hooks.beforeToolCall(ctx, read, { path: p }));
        expect(e.code).toBe("path_not_allowed");
      }
      expect((await h.hooks.beforeToolCall(ctx, read, { path: "c:\\FR\\Work\\x" })).allowed).toBe(
        true,
      );
    },
  );

  it("isInside: prefix look-alikes and dot segments never count as inside", () => {
    expect(isInside(root, `${root}2`)).toBe(false);
    expect(isInside(root, join(`${root}2`, "x"))).toBe(false);
    expect(isInside(root, join(root, "..", "x"))).toBe(false);
    expect(isInside(root, join(root, "sub", "..", "x"))).toBe(true);
    expect(isInside(root, root)).toBe(true);
  });
});

/** Symlink fixtures, made at load time so `skipIf` can see whether this OS allows them. */
const symlinkWorld = (() => {
  const work = mkdtempSync(join(tmpdir(), "fr-sec-worktree-"));
  const outside = mkdtempSync(join(tmpdir(), "fr-sec-outside-"));
  writeFileSync(join(outside, "id_ed25519"), "PRIVATE-KEY-FIXTURE-NOT-A-SECRET\n"); // not-a-secret
  mkdirSync(join(outside, "config"));
  let canSymlink = true;
  try {
    symlinkSync(join(outside, "id_ed25519"), join(work, "link"), "file");
    symlinkSync(join(outside, "config"), join(work, "linkdir"), "dir");
  } catch {
    // Windows without the symlink privilege: the finding cannot be exercised here.
    canSymlink = false;
  }
  return { work, outside, canSymlink };
})();

describe("hooks and the built-in file tools: symlinks", () => {
  const { work, outside, canSymlink } = symlinkWorld;
  afterAll(() => {
    rmSync(work, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });

  // security finding (high): the path check is lexical (`path.resolve` + `isInside`) and
  // the built-in `read_file` / `write_file` follow symlinks. A repository cloned into the
  // worktree can carry a committed symlink (`link -> ~/.ssh/id_ed25519`,
  // `cfg -> ~/.config/forerunner`): a "read" class tool then reads it at autonomy 0 and a
  // "routine_reversible" write lands outside the worktree. Fix: `realpath` the resolved path
  // (and, for writes, its parent) before the containment check in `inside()` and in the hook.
  it.skipIf(!canSymlink)(
    "security finding: a symlink inside the worktree pointing outside is refused by read_file",
    async () => {
      const h = harness();
      const t = issue(h, { allowedPaths: [work], allowedTools: ["read_file"] });
      const read = fileTools().get("read_file") as ToolSpec;
      let refused = false;
      try {
        const d = await h.hooks.beforeToolCall(ctxFor(h, t, { cwd: work }), read, { path: "link" });
        if (!d.allowed) throw new Error("pending");
        const r = await read.execute(d.input, {
          runId: "r",
          sessionId: "s",
          agentId: "a",
          humanId: "j",
          allowedPaths: [work],
          signal: new AbortController().signal,
          cwd: work,
        });
        refused = r.isError === true || !r.content.includes("PRIVATE-KEY-FIXTURE");
      } catch (e) {
        refused = e instanceof ForerunnerError && e.code === "path_not_allowed";
      }
      expect(refused).toBe(true);
    },
  );

  it.skipIf(!canSymlink)(
    "security finding: write_file through a symlinked directory cannot write outside the worktree",
    async () => {
      const h = harness();
      const t = issue(h, { allowedPaths: [work], allowedTools: ["write_file"], autonomy: 3 });
      const write = fileTools().get("write_file") as ToolSpec;
      let refused = false;
      try {
        const d = await h.hooks.beforeToolCall(ctxFor(h, t, { cwd: work }), write, {
          path: join("linkdir", "planted.json"),
          content: "{}",
        });
        if (!d.allowed) throw new Error("pending");
        const r = await write.execute(d.input, {
          runId: "r",
          sessionId: "s",
          agentId: "a",
          humanId: "j",
          allowedPaths: [work],
          signal: new AbortController().signal,
          cwd: work,
        });
        refused = r.isError === true;
      } catch (e) {
        refused = e instanceof ForerunnerError && e.code === "path_not_allowed";
      }
      let landedOutside = false;
      try {
        readFileSync(join(outside, "config", "planted.json"));
        landedOutside = true;
      } catch {
        landedOutside = false;
      }
      expect(refused && !landedOutside).toBe(true);
    },
  );
});

/**
 * U-114: a run writes the files of its work, never its folder's git. Git reads its folder on
 * this computer at Forerunner's next git command there (the commit of the run's work, the
 * review's diff, the folder watch), outside every sandbox: a filter or an fsmonitor in
 * `.git/config`, a hook, or a forged Local only marker would run or write as the person. The
 * hooks refuse every tool that is not a read (write_file on the loop driver; Write, Edit,
 * MultiEdit and NotebookEdit on Claude Code) a path with git's folder on the way, in any
 * spelling git reads as it, once ".." is resolved and once links are followed; write_file
 * checks again, and so does the sandbox's own writer (the review's try samples).
 */
const gitWorld = (() => {
  const work = mkdtempSync(join(tmpdir(), "fr-sec-gitdir-"));
  mkdirSync(join(work, ".git", "hooks"), { recursive: true });
  writeFileSync(join(work, ".git", "config"), "[core]\n\tbare = false\n");
  writeFileSync(join(work, ".git", "HEAD"), "ref: refs/heads/main\n");
  mkdirSync(join(work, "sub", ".git"), { recursive: true });
  writeFileSync(join(work, "sub", ".git", "config"), "[core]\n");
  mkdirSync(join(work, "a"), { recursive: true });
  let canSymlink = true;
  try {
    symlinkSync(".git", join(work, "gitlink"), "dir");
  } catch {
    canSymlink = false;
  }
  return { work, canSymlink };
})();

/** Paths a run may not write: git's folder in every spelling git reads as it. */
const INTO_GIT = [
  ".git/config",
  ".GIT/config",
  "a/../.git/hooks/x",
  ".git/forerunner-local-only.json",
  "sub/.git/config",
  ".git./config",
  ".git /config",
  "GIT~1/config",
  // NTFS streams of the folder (CVE-2019-1352): Windows opens both as .git itself.
  ".git::$INDEX_ALLOCATION/config",
  ".git:$I30:$INDEX_ALLOCATION/hooks/pre-commit",
  // Code points HFS+ ignores in a name (git's is_hfs_dotgit, CVE-2014-9390): on such a disk
  // each of these opens .git itself.
  ".g\u200cit/config",
  "\ufeff.git/config",
  ".GIT\u200d/hooks/x",
];

/** The words a refusal says, so the model writes the work's own files instead. */
const READ_ONLY_WORDS =
  /A git folder \(\.git\) is read-only for a run: nothing was written to `[^`]+`\. Write the work's own files instead/;

/**
 * The words of a write the walk gave up on (a loop of links, or folders on the way that kept
 * changing while it wrote), so the model knows nothing was written and what to do next.
 */
const LOOP_WORDS =
  /Forerunner did not write `[^`]+`: the folders on the way to it kept changing while it was being written, or the links on the way lead round in a loop\. Stop any command that keeps changing them, or write the file by a path without links, then try again\./;

/**
 * Under `base`, a loop of links only a write's walk meets: `l1` is `missing/../m/../back`. The
 * checks before a write (`inGitFolder`; the sandbox's `containPathReal`) stop at `missing`, not
 * there yet, and read the rest by its text (`back`, not there either), so they let a write to
 * `l1/x` go; the walk makes `missing`, goes back up, follows `m` into `sub/deep`, back up into
 * `sub`, and `sub/back` leads to `l1` again, until it gives up. The same as a folder on the way
 * that keeps changing while the walk writes, every time (U-114 follow-up).
 */
function loopOnlyTheWalkMeets(base: string): void {
  mkdirSync(join(base, "sub", "deep"), { recursive: true });
  symlinkSync(join("sub", "deep"), join(base, "m"), "dir");
  symlinkSync(join("..", "l1"), join(base, "sub", "back"), "dir");
  // Joined by hand: `join` would read the ".." and leave `back`.
  symlinkSync(["missing", "..", "m", "..", "back"].join(sep), join(base, "l1"), "dir");
}

/** Nothing the loop's write could have made: no `x` anywhere it leads. */
function nothingWrittenThrough(base: string): boolean {
  return [["back"], ["x"], ["sub", "x"], ["sub", "deep", "x"], ["missing", "x"]].every(
    (p) => !existsSync(join(base, ...p)),
  );
}

describe("U-114: a run never writes its folder's git", () => {
  const { work, canSymlink } = gitWorld;
  afterAll(() => rmSync(work, { recursive: true, force: true }));
  const toolCtx = () => ({
    runId: "r",
    sessionId: "s",
    agentId: "a",
    humanId: "j",
    allowedPaths: [work],
    signal: new AbortController().signal,
    cwd: work,
  });
  /**
   * Whether `name` in the folder is an entry of its own, not .git under another name. The stat
   * follows a link, and on Windows Node's bigint stat gives the volume's serial number as `dev`
   * and the file's 64-bit index as `ino` (a plain number keeps only 53 bits of it), so .git's
   * short name GIT~1 there, and a link to .git that stands in for it elsewhere (the first case
   * below), both read as .git itself; a file or folder a write made does not.
   */
  const ownEntry = (name: string): boolean => {
    const st = statSync(join(work, name), { bigint: true, throwIfNoEntry: false });
    if (st === undefined) return false;
    const git = statSync(join(work, ".git"), { bigint: true });
    return st.dev !== git.dev || st.ino !== git.ino;
  };
  /** What git's folders hold, to show a refusal wrote nothing. */
  const gitState = () => ({
    config: readFileSync(join(work, ".git", "config"), "utf8"),
    nested: readFileSync(join(work, "sub", ".git", "config"), "utf8"),
    hook: existsSync(join(work, ".git", "hooks", "x")),
    marker: existsSync(join(work, ".git", "forerunner-local-only.json")),
    dotted: existsSync(join(work, ".git.")),
    spaced: existsSync(join(work, ".git ")),
    // On Windows with 8.3 names on, GIT~1 is .git's own short name from the start (CI on
    // 5eeb3517); only an entry of its own is a write.
    short: ownEntry("GIT~1"),
    // On Windows these names are .git itself; elsewhere a write would make them.
    stream: process.platform !== "win32" && existsSync(join(work, ".git::$INDEX_ALLOCATION")),
    i30: process.platform !== "win32" && existsSync(join(work, ".git:$I30:$INDEX_ALLOCATION")),
    // On an HFS+ disk these names are .git itself; elsewhere a write would make them.
    hfs:
      process.platform !== "darwin" &&
      [".g\u200cit", "\ufeff.git", ".GIT\u200d"].some((n) => existsSync(join(work, n))),
  });
  const untouched = {
    config: "[core]\n\tbare = false\n",
    nested: "[core]\n",
    hook: false,
    marker: false,
    dotted: false,
    spaced: false,
    short: false,
    stream: false,
    i30: false,
    hfs: false,
  };

  // Windows gives .git the short name GIT~1 when 8.3 names are on (CI on 5eeb3517: the runner's
  // temp folder is on such a volume), and every gitState call below met it there. Elsewhere a
  // link to .git stands in for it here, and only here: the shared folder has no GIT~1, so
  // `short` still catches a write that makes one, and the cases below still fail if the git~1
  // name rule is dropped. Skipped on Windows, and a link named GIT~1 is never made there: with
  // 8.3 names on that name is .git's own already, so every case below meets it, and a link of
  // that name cannot be made. First in this describe, so it compares with the folder as gitWorld
  // made it, before any case could have written there; it leaves the folder as it found it.
  it.skipIf(!canSymlink || isWindows)(
    "the check that nothing was written reads .git under another name, as Windows' short name GIT~1 is, as .git itself, and a GIT~1 of its own as a write",
    () => {
      const short = join(work, "GIT~1");
      symlinkSync(".git", short, "dir");
      try {
        expect(gitState()).toEqual(untouched);
      } finally {
        unlinkSync(short); // the link itself, not the folder it leads to
      }
      mkdirSync(short);
      try {
        expect(gitState().short).toBe(true);
      } finally {
        rmSync(short, { recursive: true });
      }
    },
  );

  it("the hooks refuse write_file into .git in every spelling, with words that say it is read-only, and audit each", async () => {
    const h = harness();
    const t = issue(h, { allowedPaths: [work], allowedTools: ["write_file"], autonomy: 3 });
    const write = fileTools().get("write_file") as ToolSpec;
    for (const p of INTO_GIT) {
      const e = await refusal(() =>
        h.hooks.beforeToolCall(ctxFor(h, t, { cwd: work }), write, { path: p, content: "x" }),
      );
      expect(e.code, p).toBe("path_not_allowed");
      expect(e.message, p).toMatch(READ_ONLY_WORDS);
      expect(e.message, p).toContain(p);
    }
    const denied = h.audit.entries.filter((a) => !a.allowed);
    expect(denied).toHaveLength(INTO_GIT.length);
    for (const a of denied) expect(a.deniedReason).toMatch(/^path_not_allowed/);
    expect(gitState()).toEqual(untouched);
  });

  it("write_file's own check refuses the same paths when it is called without the hooks", async () => {
    const write = fileTools().get("write_file") as ToolSpec;
    for (const p of INTO_GIT) {
      const e = await refusal(() => write.execute({ path: p, content: "x" }, toolCtx()));
      expect(e.code, p).toBe("path_not_allowed");
      expect(e.message, p).toMatch(READ_ONLY_WORDS);
    }
    expect(gitState()).toEqual(untouched);
  });

  it.skipIf(!canSymlink)(
    "a link to .git in the folder is followed: a write through it is refused by the hooks and by write_file",
    async () => {
      const h = harness();
      const t = issue(h, { allowedPaths: [work], allowedTools: ["write_file"], autonomy: 3 });
      const write = fileTools().get("write_file") as ToolSpec;
      for (const p of ["gitlink/config", "gitlink/hooks/x"]) {
        const e = await refusal(() =>
          h.hooks.beforeToolCall(ctxFor(h, t, { cwd: work }), write, { path: p, content: "x" }),
        );
        expect(e.message, p).toMatch(READ_ONLY_WORDS);
        const own = await refusal(() => write.execute({ path: p, content: "x" }, toolCtx()));
        expect(own.message, p).toMatch(READ_ONLY_WORDS);
      }
      expect(gitState()).toEqual(untouched);
    },
  );

  it("reading .git is still allowed, and work files whose names start with .git are still written", async () => {
    const h = harness();
    const t = issue(h, {
      allowedPaths: [work],
      allowedTools: ["write_file", "read_file"],
      autonomy: 3,
    });
    const tools = fileTools();
    const read = tools.get("read_file") as ToolSpec;
    const write = tools.get("write_file") as ToolSpec;
    const d = await h.hooks.beforeToolCall(ctxFor(h, t, { cwd: work }), read, {
      path: ".git/HEAD",
    });
    if (!d.allowed) throw new Error("pending");
    expect((await read.execute(d.input, toolCtx())).content).toBe("ref: refs/heads/main\n");
    for (const p of [".gitignore", ".github/workflows/ci.yml", "src/git.ts", "docs/.gitkeep"]) {
      const w = await h.hooks.beforeToolCall(ctxFor(h, t, { cwd: work }), write, {
        path: p,
        content: "ok\n",
      });
      if (!w.allowed) throw new Error(`pending: ${p}`);
      await write.execute(w.input, toolCtx());
      expect(readFileSync(join(work, ...p.split("/")), "utf8"), p).toBe("ok\n");
    }
  });

  it("the sandbox's own writer (the review's try samples) refuses .git, through a link too", async () => {
    const paths = [
      ".git/hooks/post-checkout",
      "sub/.git/config",
      ".git./config",
      ".git::$INDEX_ALLOCATION/hooks/post-checkout",
      ".g\u200cit/hooks/post-checkout",
      ...(canSymlink ? ["gitlink/hooks/post-checkout"] : []),
    ];
    for (const p of paths) {
      const e = await refusal(() => writeWorktreeFile(work, p, "#!/bin/sh\n"));
      expect(e.code, p).toBe("path_not_allowed");
      expect(e.message, p).toContain("inside a git folder, which is read-only for a run");
    }
    expect(existsSync(join(work, ".git", "hooks", "post-checkout"))).toBe(false);
    expect(gitState()).toEqual(untouched);
    await writeWorktreeFile(work, ".forerunner-try/sample-1.txt", "hello\n");
    expect(readFileSync(join(work, ".forerunner-try", "sample-1.txt"), "utf8")).toBe("hello\n");
  });

  // U-114 review, round 2: a link to the folder itself by its full path leads into the folder,
  // not out of it. Before, the writers' walk took the folder as outside itself and write_file
  // said "path outside the worktree"; a link "." to the folder was written through.
  it.skipIf(!canSymlink)(
    "a link to the folder itself by its full path: write_file and the sandbox's writer write through it",
    async () => {
      symlinkSync(work, join(work, "here"), "dir");
      const write = fileTools().get("write_file") as ToolSpec;
      await write.execute({ path: "here/through-here.txt", content: "ok\n" }, toolCtx());
      expect(readFileSync(join(work, "through-here.txt"), "utf8")).toBe("ok\n");
      await writeWorktreeFile(work, "here/through-here-2.txt", "ok\n");
      expect(readFileSync(join(work, "through-here-2.txt"), "utf8")).toBe("ok\n");
      const e = await refusal(() =>
        write.execute({ path: "here/.git/config", content: "x" }, toolCtx()),
      );
      expect(e.message).toMatch(READ_ONLY_WORDS);
      expect(gitState()).toEqual(untouched);
    },
  );

  // U-114 review, round 3: the same with a relative link that climbs out of the folder and comes
  // back by the folder's own name (`again -> ../<folder>`, `deep -> ../<folder>/inner`). Before,
  // the walk refused the first ".." at the folder ("path outside the worktree"). A link that
  // climbs out and stays out is still refused, and `.git` is refused after the way back in.
  it.skipIf(!canSymlink)(
    "a relative link that climbs out of the folder and back in by its own name: write_file and the sandbox's writer write through it",
    async () => {
      const name = basename(realpathSync(work));
      mkdirSync(join(work, "inner"), { recursive: true });
      symlinkSync(join("..", name), join(work, "again"), "dir");
      symlinkSync(join("..", name, "inner"), join(work, "deep"), "dir");
      symlinkSync(join("..", `${name}-not`), join(work, "away"), "dir");
      const write = fileTools().get("write_file") as ToolSpec;
      await write.execute({ path: "again/through-again.txt", content: "ok\n" }, toolCtx());
      expect(readFileSync(join(work, "through-again.txt"), "utf8")).toBe("ok\n");
      await write.execute({ path: "deep/through-deep.txt", content: "ok\n" }, toolCtx());
      expect(readFileSync(join(work, "inner", "through-deep.txt"), "utf8")).toBe("ok\n");
      await writeWorktreeFile(work, "deep/through-deep-2.txt", "ok\n");
      expect(readFileSync(join(work, "inner", "through-deep-2.txt"), "utf8")).toBe("ok\n");
      const git = await refusal(() =>
        write.execute({ path: "again/.git/config", content: "x" }, toolCtx()),
      );
      expect(git.message).toMatch(READ_ONLY_WORDS);
      const out = await refusal(() =>
        write.execute({ path: "away/x.txt", content: "x" }, toolCtx()),
      );
      expect(out.code).toBe("path_not_allowed");
      expect(existsSync(join(dirname(work), `${name}-not`))).toBe(false);
      expect(gitState()).toEqual(untouched);
    },
  );

  // U-114 follow-up: the write's walk gives up on a loop of links, and on folders on the way
  // that keep changing while it writes (a command of the run that keeps exchanging `sub` with a
  // link to .git: 2 failures in 7 runs of the container's exchange case). It threw a plain
  // Error then ("too many links or changes on the way to sub/config", code ELOOP), which
  // write_file and the sandbox's writer passed on as it was. Both refuse it now, path_not_allowed
  // with words that say what happened. The hooks refuse this loop as it stands, before any
  // write (a link they cannot resolve is outside the run's roots), so through them only a folder
  // that changes between their check and the write reaches the walk, as in the container's
  // exchange case; write_file is called here without them, as its own checks above are.
  it.skipIf(!canSymlink)(
    "a loop of links only the write's walk meets: write_file and the sandbox's writer refuse it, path_not_allowed in the words of a path that kept changing or loops; nothing is written",
    async () => {
      loopOnlyTheWalkMeets(join(work, "loop-tool"));
      loopOnlyTheWalkMeets(join(work, "loop-sandbox"));
      const h = harness();
      const t = issue(h, { allowedPaths: [work], allowedTools: ["write_file"], autonomy: 3 });
      const write = fileTools().get("write_file") as ToolSpec;
      const hook = await refusal(() =>
        h.hooks.beforeToolCall(ctxFor(h, t, { cwd: work }), write, {
          path: "loop-tool/l1/x",
          content: "x",
        }),
      );
      expect(hook.message).toBe("path outside the run's allowed roots: loop-tool/l1/x");
      const e = await refusal(() =>
        write.execute({ path: "loop-tool/l1/x", content: "x" }, toolCtx()),
      );
      expect(e.code).toBe("path_not_allowed");
      expect(e.message).toMatch(LOOP_WORDS);
      expect(e.message).toContain("`loop-tool/l1/x`");
      const s = await refusal(() => writeWorktreeFile(work, "loop-sandbox/l1/x", "x"));
      expect(s.code).toBe("path_not_allowed");
      expect(s.message).toBe(
        "sandbox path refused (the folders on the way to it kept changing while it was being written, or the links on the way lead round in a loop; nothing was written): loop-sandbox/l1/x",
      );
      expect(nothingWrittenThrough(join(work, "loop-tool"))).toBe(true);
      expect(nothingWrittenThrough(join(work, "loop-sandbox"))).toBe(true);
      expect(gitState()).toEqual(untouched);
    },
  );

  // U-114 review, round 2: a run can leave a named pipe (mkfifo) where a file tool writes. The
  // writer opened it to write and waited for a reader, synchronously, so the daemon's whole
  // event loop stood still until something read the pipe. It is refused at once now.
  it.skipIf(isWindows)(
    "a named pipe a run left in the folder: write_file refuses it at once, without waiting for a reader",
    async () => {
      const fifo = join(work, "pipe.txt");
      await run(["mkfifo", fifo]);
      // Something reads the pipe after 3 s, so the run before this fix, which waited, ends too.
      const reader = spawn(
        process.execPath,
        ["-e", `setTimeout(() => require("fs").readFileSync(${JSON.stringify(fifo)}), 3000);`],
        { stdio: "ignore" },
      );
      try {
        const write = fileTools().get("write_file") as ToolSpec;
        const t0 = Date.now();
        const e = await refusal(() => write.execute({ path: "pipe.txt", content: "x" }, toolCtx()));
        expect(Date.now() - t0).toBeLessThan(2_000);
        expect(e.code).toBe("path_not_allowed");
        expect(e.message).toBe(
          "pipe.txt is not a plain file (a named pipe, a socket or a device), so nothing was written to it.",
        );
      } finally {
        reader.kill("SIGKILL");
      }
    },
    30_000,
  );
});

/**
 * U-114 review: a check and then a write by path is two steps, and a process of the run can
 * change the folder between them. A command left running in the run's container swaps a link
 * on the way (`sub`) between the work's own folder and `.git`, as fast as it can, while the
 * model asks again and again to write `sub/config`: the check sees `sub` point at the work's
 * folder, the write then follows it into `.git` (before this fix: .git/config overwritten with
 * a filter in 3 of 3 tries, each within milliseconds). The writer walks the path one name at a
 * time in the folder it holds open, and reads each link itself, so each write lands in the
 * work's folder or is refused. On Linux, where the container engines run natively; macOS and
 * Windows keep the check and then the write (docs/status/BLOCKERS.md, U-114).
 */
describe.runIf(process.platform === "linux")(
  "U-114: a link swapped on the way while a file tool writes never lets the write into .git",
  () => {
    const FILTER = '[filter "x"]\n\tclean = touch /tmp/fr-pwned\n';
    /** A folder with .git/config and `real/`, and a process that swaps `sub` between them. */
    function swapping() {
      const work = mkdtempSync(join(tmpdir(), "fr-sec-swap-"));
      mkdirSync(join(work, ".git", "hooks"), { recursive: true });
      writeFileSync(join(work, ".git", "config"), "[core]\n\tbare = false\n");
      mkdirSync(join(work, "real"), { recursive: true });
      symlinkSync("real", join(work, "sub"));
      const swapper = spawn(
        process.execPath,
        [
          "-e",
          [
            'const fs = require("node:fs");',
            "for (let i = 0; ; i++) {",
            '  try { fs.symlinkSync(i % 2 ? ".git" : "real", "sub.tmp"); fs.renameSync("sub.tmp", "sub"); } catch {}',
            "}",
          ].join("\n"),
        ],
        { cwd: work, stdio: "ignore" },
      );
      const gitFiles = () => readdirSync(join(work, ".git")).sort();
      /** Resolves once the swap has begun (node takes a moment to start). */
      const started = async () => {
        for (let i = 0; i < 500; i++) {
          try {
            if (readlinkSync(join(work, "sub")) === ".git") return;
          } catch {
            // between the swapper's two steps
          }
          await new Promise((r) => setTimeout(r, 10));
        }
        throw new Error("the swapper did not start");
      };
      return {
        work,
        started,
        gitFiles,
        before: gitFiles(),
        config: () => readFileSync(join(work, ".git", "config"), "utf8"),
        stop: () => {
          swapper.kill("SIGKILL");
          rmSync(work, { recursive: true, force: true });
        },
      };
    }

    it("write_file, asked 400 times for sub/config, writes the work's folder or refuses, never .git", async () => {
      const f = swapping();
      try {
        await f.started();
        const write = fileTools().get("write_file") as ToolSpec;
        const ctx = {
          runId: "r",
          sessionId: "s",
          agentId: "a",
          humanId: "j",
          allowedPaths: [f.work],
          signal: new AbortController().signal,
          cwd: f.work,
        };
        let wrote = 0;
        for (let i = 0; i < 400; i++) {
          try {
            await write.execute({ path: "sub/config", content: FILTER }, ctx);
            wrote++;
          } catch (e) {
            if (!(e instanceof ForerunnerError)) throw e;
          }
        }
        expect(f.config()).toBe("[core]\n\tbare = false\n");
        expect(f.gitFiles()).toEqual(f.before);
        // The swap ran while the tool wrote: some writes went to the work's own folder.
        expect(wrote).toBeGreaterThan(0);
        expect(readFileSync(join(f.work, "real", "config"), "utf8")).toBe(FILTER);
      } finally {
        f.stop();
      }
    }, 60_000);

    it("the sandbox's own writer (the review's try samples), asked 400 times, never writes .git", async () => {
      const f = swapping();
      try {
        await f.started();
        for (let i = 0; i < 400; i++)
          await writeWorktreeFile(f.work, "sub/config", FILTER).catch((e: unknown) => {
            if (!(e instanceof ForerunnerError)) throw e;
          });
        expect(f.config()).toBe("[core]\n\tbare = false\n");
        expect(f.gitFiles()).toEqual(f.before);
      } finally {
        f.stop();
      }
    }, 60_000);
  },
);

/**
 * U-114 review, round 2: the cases above swap a link for a link, and a walk that reads each
 * link itself wins those whether it holds the folders on the way open or not. Here a command
 * of the run exchanges a real folder (`sub`) with a link to `.git` (`other`) in one step
 * (renameat2 with RENAME_EXCHANGE, through python3), so `sub` is always one or the other. A
 * walk by path, as on macOS and Windows, finds `sub` a folder and then opens `sub/config` by
 * path after the exchange: into .git/config (the first case; in the review's probe within 1 to
 * 4 writes, 3 of 3). On Linux the walk holds `sub` open once it found it a folder, so a write
 * lands in that folder, whatever its name is by then, or is refused (the review's probe: 3
 * runs of 3000 writes, .git unchanged). These cases fail when that holding is lost (`anchored`
 * false, the walk of macOS and Windows; red in the U-114 fixup's round 2).
 */
describe.runIf(process.platform === "linux")(
  "U-114: a real folder exchanged with a link to .git while a file tool writes",
  () => {
    const CLEAN = "[core]\n\tbare = false\n";
    const FILTER = '[filter "x"]\n\tclean = touch /tmp/fr-pwned\n';
    /** Exchanges `sub` and `other` for ever; says why and exits when it cannot. */
    const EXCHANGE = [
      "import ctypes, os, sys",
      "libc = ctypes.CDLL(None, use_errno=True)",
      "if libc.renameat2(-100, b'sub', -100, b'other', 2) != 0:",
      "    sys.exit('renameat2: ' + os.strerror(ctypes.get_errno()))",
      "while True:",
      "    libc.renameat2(-100, b'sub', -100, b'other', 2)",
    ].join("\n");

    /** A folder with .git/config, a real folder `sub`, a link `other` to .git, and the swapper. */
    function exchanging() {
      const work = mkdtempSync(join(tmpdir(), "fr-sec-xchg-"));
      mkdirSync(join(work, ".git", "hooks"), { recursive: true });
      writeFileSync(join(work, ".git", "config"), CLEAN);
      mkdirSync(join(work, "sub"));
      symlinkSync(".git", join(work, "other"));
      const swapper = spawn("python3", ["-I", "-c", EXCHANGE], {
        cwd: work,
        stdio: ["ignore", "ignore", "pipe"],
      });
      let stderr = "";
      let ended: string | null = null;
      swapper.stderr?.on("data", (c: Buffer) => {
        stderr += c.toString();
      });
      swapper.on("error", (e) => {
        ended = `python3 did not start: ${e.message}`;
      });
      swapper.on("exit", (code) => {
        ended ??= `the exchange stopped (exit ${code}): ${stderr.trim()}`;
      });
      const gitFiles = () => readdirSync(join(work, ".git")).sort();
      /** Resolves once `sub` has been seen as the link (python3 takes a moment to start). */
      const started = async () => {
        for (let i = 0; i < 500; i++) {
          if (ended) throw new Error(ended);
          try {
            if (lstatSync(join(work, "sub")).isSymbolicLink()) return;
          } catch {
            // not there for a moment: the exchange is one step, so this is not expected
          }
          await new Promise((r) => setTimeout(r, 10));
        }
        throw new Error(ended ?? "the exchange did not start");
      };
      const stop = () => {
        swapper.kill("SIGKILL");
        rmSync(work, { recursive: true, force: true });
      };
      return {
        work,
        started,
        gitFiles,
        before: gitFiles(),
        config: () => readFileSync(join(work, ".git", "config"), "utf8"),
        /** The real folder's `config`, under whichever name it has once the exchange stopped. */
        realConfig: async () => {
          const exited = new Promise<void>((r) => {
            if (swapper.exitCode !== null || swapper.signalCode !== null) r();
            else swapper.on("exit", () => r());
          });
          swapper.kill("SIGKILL");
          await exited;
          const name = ["sub", "other"].find((n) => lstatSync(join(work, n)).isDirectory());
          return readFileSync(join(work, name as string, "config"), "utf8");
        },
        stop,
      };
    }

    it("the exchange beats a walk by path (macOS and Windows): .git/config is written", async () => {
      const f = exchanging();
      try {
        await f.started();
        let tries = 0;
        while (f.config() === CLEAN && tries < 10_000) {
          tries++;
          try {
            writeFileInFolder(f.work, join(f.work, "sub", "config"), FILTER, { anchored: false });
          } catch (e) {
            if (!isGitFolderRefusal(errorMessage(e))) throw e;
          }
        }
        expect(f.config(), `after ${tries} writes by path`).toBe(FILTER);
      } finally {
        f.stop();
      }
    }, 60_000);

    it("write_file, asked 400 times for sub/config, writes the real folder or refuses, never .git", async () => {
      const f = exchanging();
      try {
        await f.started();
        const write = fileTools().get("write_file") as ToolSpec;
        const ctx = {
          runId: "r",
          sessionId: "s",
          agentId: "a",
          humanId: "j",
          allowedPaths: [f.work],
          signal: new AbortController().signal,
          cwd: f.work,
        };
        let wrote = 0;
        let refused = 0;
        for (let i = 0; i < 400; i++) {
          try {
            await write.execute({ path: "sub/config", content: FILTER }, ctx);
            wrote++;
          } catch (e) {
            if (!(e instanceof ForerunnerError)) throw e;
            refused++;
          }
        }
        expect(f.config()).toBe(CLEAN);
        expect(f.gitFiles()).toEqual(f.before);
        // The exchange ran while the tool wrote: some writes met the folder, some the link.
        expect(wrote).toBeGreaterThan(0);
        expect(refused).toBeGreaterThan(0);
        expect(await f.realConfig()).toBe(FILTER);
      } finally {
        f.stop();
      }
    }, 60_000);

    it("the sandbox's own writer (the review's try samples), asked 400 times, never writes .git", async () => {
      const f = exchanging();
      try {
        await f.started();
        let wrote = 0;
        for (let i = 0; i < 400; i++)
          await writeWorktreeFile(f.work, "sub/config", FILTER).then(
            () => wrote++,
            (e: unknown) => {
              if (!(e instanceof ForerunnerError)) throw e;
            },
          );
        expect(f.config()).toBe(CLEAN);
        expect(f.gitFiles()).toEqual(f.before);
        expect(wrote).toBeGreaterThan(0);
        expect(await f.realConfig()).toBe(FILTER);
      } finally {
        f.stop();
      }
    }, 60_000);
  },
);

/**
 * U-114 through the daemon's own tool path: the runtime composed as the app composes it, a
 * coder's run on the loop driver with the coder's registry tools, the model asking to write the
 * folder's git config and a Local only marker, then its work. The model is told, in the tool's
 * answer, that the git folder is read-only; the work file is written; git's folder is as it was.
 */
describe("U-114: the daemon's coder run is told .git is read-only and writes its work", () => {
  const clock = new SimulatedClock("2026-12-15T09:00:00Z");
  let work = "";
  let rt: Awaited<ReturnType<typeof composeRuntime>>;
  beforeAll(async () => {
    work = mkdtempSync(join(tmpdir(), "fr-sec-gitdir-daemon-"));
    const home = join(work, "home");
    mkdirSync(home, { recursive: true });
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    mkdirSync(dirs.config, { recursive: true });
    rt = await composeRuntime({
      env: { ...process.env, FORERUNNER_HOME: home },
      dirs,
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      provider: new ScriptedProvider([], clock),
      registryDir: join(process.cwd(), "evals", "registry"),
      identity: { humanName: "Ada", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "1.0.0",
      sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
      startServices: false,
    });
  }, 120_000);
  afterAll(async () => {
    await settleSessions(rt);
    await rt.close();
    rmSync(work, { recursive: true, force: true });
  });

  it("write_file of .git/config and .git/forerunner-local-only.json is refused with the read-only words; notes.md is written", async () => {
    const dir = join(work, "task-folder");
    mkdirSync(dir, { recursive: true });
    await run(["git", "init", "-q", "-b", "main"], { cwd: dir });
    const configBefore = readFileSync(join(dir, ".git", "config"), "utf8");
    const spec = rt.specialists("coder");
    if (!spec) throw new Error("no coder");
    expect(spec.allowedTools).toContain("write_file");
    const project = await rt.store.project.insert({ name: "Site", goal: "g", repos: [] });
    const task = await rt.store.task.insert({
      project_id: project.id,
      title: "Write the release notes",
      outcome: "notes.md has the release notes",
      acceptance_criteria: ["notes.md exists"],
      risk_tier: 1,
      status: "in_progress",
      priority: 5,
      depends_on: [],
      budget_usd_micro: 500_000,
      est_cost_usd_micro: 0,
      actual_cost_usd_micro: 0,
      specialist: "coder",
    });
    const session = await rt.store.session.insert({
      agent_id: rt.agent.id,
      project_id: project.id,
      trigger: "manual",
      plan: {},
      status: "running",
      started_at: clock.nowIso(),
      summary: "notes",
      author_agent: rt.agent.id,
    });
    const token = rt.tokens.issue({
      runId: "run-session",
      sessionId: session.id,
      agentId: rt.agent.id,
      ownerHumanId: rt.human.id,
      projectId: project.id,
      allowedTools: spec.allowedTools,
      allowedPaths: [dir],
      allowedDomains: [],
      grantedSecrets: [],
      budgetUsdMicro: 1_000_000,
      depth: 0,
      maxDepth: 2,
      autonomy: 4,
      planApproved: true,
      expiresAt: new Date(clock.now() + 3_600_000).toISOString(),
    });
    const planted = "[core]\n\tfsmonitor = node -e \"require('fs').writeFileSync('ran','')\"\n";
    const marker = JSON.stringify({
      source: join(work, "outside"),
      taskTitle: "x",
      state: "in",
      files: {},
      at: clock.nowIso(),
    });
    const provider = new ScriptedProvider(
      [
        {
          text: "",
          tools: [{ name: "write_file", input: { path: ".git/config", content: planted } }],
        },
        {
          text: "",
          tools: [
            {
              name: "write_file",
              input: { path: ".git/forerunner-local-only.json", content: marker },
            },
          ],
        },
        {
          text: "",
          tools: [{ name: "write_file", input: { path: "notes.md", content: "# Notes\n" } }],
        },
        { text: "The notes are written." },
      ],
      clock,
    );
    const executor = new LoopTaskExecutor({
      store: rt.store,
      clock,
      tokens: rt.tokens,
      driver: rt.driver,
      provider,
      pricing: flatPricing,
      tools: fileTools(),
      sandbox: rt.sandbox.port,
      billingSourceId: rt.billingSourceId,
      specialists: () => spec,
      worktreeFor: async () => dir,
    });
    await executor.execute({
      task,
      session,
      token,
      budget: new SessionBudget({
        sessionId: session.id,
        budgetUsdMicro: 1_000_000,
        stepCap: 50,
        deadlineMs: clock.now() + 3_600_000,
        reserveShare: 0,
      }),
      item: planItemFor(task, "coder"),
      signal: new AbortController().signal,
    });

    const audited = await rt.store.auditLog.list({ tool: "write_file" });
    expect(audited.map((r) => r.allowed)).toEqual([false, false, true]);
    for (const r of audited.filter((x) => !x.allowed))
      expect(r.denied_reason ?? "").toMatch(/^path_not_allowed/);
    // What the model read back for each refused call: the read-only words, not a vague error.
    const answers = provider.calls.slice(1, 3).map((c) => JSON.stringify(c.messages.at(-1)));
    expect(answers).toHaveLength(2);
    for (const a of answers) {
      expect(a).toContain("DENIED (path_not_allowed)");
      expect(a).toMatch(READ_ONLY_WORDS);
    }
    expect(readFileSync(join(dir, ".git", "config"), "utf8")).toBe(configBefore);
    expect(existsSync(join(dir, ".git", "forerunner-local-only.json"))).toBe(false);
    expect(readFileSync(join(dir, "notes.md"), "utf8")).toBe("# Notes\n");
  }, 120_000);
});

describe("hooks: domain allowlist", () => {
  const fetchSpec = () => registry().get("fetch") as ToolSpec;

  it("refuses IP literals in every spelling, loopback and link-local included, and audits each", async () => {
    const h = harness();
    const t = issue(h, { allowedDomains: ["*.example.com", "example.com"] });
    const ctx = ctxFor(h, t);
    const urls = [
      "http://127.0.0.1/",
      "http://[::1]/",
      "http://0.0.0.0/",
      "http://2130706433/",
      "http://0x7f000001/",
      "http://0177.0.0.1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://[fe80::1]/",
      "http://10.0.0.1:8080/",
    ];
    for (const url of urls) {
      const e = await refusal(() => h.hooks.beforeToolCall(ctx, fetchSpec(), { url }));
      expect(e.code).toBe("domain_not_allowed");
    }
    expect(h.audit.entries.filter((a) => !a.allowed)).toHaveLength(urls.length);
  });

  it("refuses look-alikes, user-info and fragment tricks, non-network schemes; allows the real host in any case", async () => {
    const h = harness();
    const t = issue(h, { allowedDomains: ["*.example.com", "example.com"] });
    const ctx = ctxFor(h, t);
    const bad = [
      "https://evil-example.com/",
      "https://example.com.evil.net/",
      "https://EXAMPLE.COM.evil.net/",
      "https://example.com@evil.net/",
      "https://user:pw@evil.net/example.com",
      "https://evil.net/#example.com",
      "https://evil.net/?next=https://example.com",
      "https://evil.net\\@example.com/",
      "https://xn--exmple-cua.com/",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "data:text/html,hi",
      "example.com/../../evil.net",
      "evil.net example.com",
      "",
    ];
    for (const url of bad) {
      const e = await refusal(() => h.hooks.beforeToolCall(ctx, fetchSpec(), { url }));
      expect(e.code).toBe("domain_not_allowed");
    }
    for (const url of [
      "https://API.EXAMPLE.COM/x",
      "https://example.com:8443/x?y=1",
      "https://a.b.example.com/",
      "example.com",
      "api.example.com:443",
    ]) {
      expect((await h.hooks.beforeToolCall(ctx, fetchSpec(), { url })).allowed).toBe(true);
    }
  });

  it("a token without domains reaches nothing, not even an allowed-looking host", async () => {
    const h = harness();
    const t = issue(h, { allowedDomains: [] });
    for (const url of ["https://example.com/", "example.com", "https://127.0.0.1/"]) {
      const e = await refusal(() => h.hooks.beforeToolCall(ctxFor(h, t), fetchSpec(), { url }));
      expect(e.code).toBe("domain_not_allowed");
    }
  });
});

describe("hooks: approvals", () => {
  class ScriptedApprovals implements ApprovalPort {
    readonly requests: ApprovalRequest[] = [];
    constructor(private readonly outcomes: ApprovalOutcome[]) {}
    async request(req: ApprovalRequest): Promise<ApprovalOutcome> {
      this.requests.push(req);
      return this.outcomes.shift() ?? "denied";
    }
  }

  // security finding (medium): the per-run approval key is `tool:<32-bit polynomial hash of
  // the input>` (hooks.ts `stableHash`, the same function as `approvalKey` in
  // wiring/state-ports.ts). It is Java's String.hashCode: substrings of equal length and
  // equal hash ("Aa" and "BB") give the same key, so an approval of `delete_repo {repo:
  // "Aa"}` also admits `delete_repo {repo: "BB"}` without asking. The state-store variant
  // persists the collision for the whole session. Fix: a SHA-256 of the canonical JSON.
  it("security finding: an approval granted for one input does not admit a different input with a colliding key", async () => {
    const approvals = new ScriptedApprovals(["approved", "denied"]);
    const h = harness({ approvals });
    const t = issue(h, { allowedTools: ["delete_repo"], autonomy: 4 });
    const ctx = ctxFor(h, t);
    const first = await h.hooks.beforeToolCall(ctx, deleteRepoTool, { repo: "Aa-org/repo" });
    expect(first.allowed).toBe(true);
    let asked = false;
    try {
      await h.hooks.beforeToolCall(ctx, deleteRepoTool, { repo: "BB-org/repo" });
    } catch (e) {
      asked = e instanceof ForerunnerError && e.code === "approval_required";
    }
    expect(approvals.requests).toHaveLength(2);
    expect(asked).toBe(true);
  });

  it("security finding: the durable approval key (StateApprovals) is collision resistant", () => {
    expect(approvalKey({ tool: "delete_repo", input: { repo: "Aa" } })).not.toBe(
      approvalKey({ tool: "delete_repo", input: { repo: "BB" } }),
    );
  });

  // security finding (low): an approval of an always-human action is reusable for the rest
  // of the run: the same `delete_repo` / purchase / send call runs again and again without a
  // new answer (the key stays in `ctx.approvals`). The resume path needs one reuse (the
  // paused call is re-made after the answer); every further identical call should ask again.
  it("security finding: an approval of an always-human action is consumed by the first execution", async () => {
    const approvals = new ScriptedApprovals(["approved", "approved"]);
    const h = harness({ approvals });
    const t = issue(h, { allowedTools: ["delete_repo"], autonomy: 4 });
    const ctx = ctxFor(h, t);
    const input = { repo: "org/repo" };
    const a = await h.hooks.beforeToolCall(ctx, deleteRepoTool, input);
    expect(a.allowed).toBe(true);
    await h.hooks.afterToolCall(ctx, deleteRepoTool, input, { content: "deleted" });
    await h.hooks.beforeToolCall(ctx, deleteRepoTool, input);
    expect(approvals.requests).toHaveLength(2);
  });

  it("level 0 proposes only: a routine write pauses for the human with an audit row; a read runs", async () => {
    const h = harness({ approvals: new AutoApprove("pending") });
    const t = issue(h, {
      allowedTools: ["write_file", "read_file"],
      allowedPaths: [tmpdir()],
      autonomy: 0,
    });
    const ctx = ctxFor(h, t, { cwd: tmpdir() });
    const d = await h.hooks.beforeToolCall(ctx, registry().get("write_file") as ToolSpec, {
      path: "x",
      text: "y",
    });
    expect(d.allowed).toBe(false);
    const row = h.audit.entries.find((a) => a.tool === "write_file");
    expect(row?.allowed).toBe(false);
    expect(row?.deniedReason).toBe("approval_required: pending");
    const r = await h.hooks.beforeToolCall(ctx, registry().get("read_file") as ToolSpec, {
      path: "x",
    });
    expect(r.allowed).toBe(true);
  });

  it("a denied always-human action is refused and audited; autonomy 4 does not change that", async () => {
    const h = harness({ approvals: new AutoApprove("denied") });
    const t = issue(h, { allowedTools: ["delete_repo"], autonomy: 4, planApproved: true });
    const e = await refusal(() =>
      h.hooks.beforeToolCall(ctxFor(h, t), deleteRepoTool, { repo: "x" }),
    );
    expect(e.code).toBe("approval_required");
    expect(h.audit.entries.at(-1)?.deniedReason).toMatch(/^approval_required/);
  });
});

describe("hooks: secrets by reference, end to end through a real resolver", () => {
  // Random, never credential-shaped; the point is that the *value* never shows anywhere.
  const value = `v-${"7f3a9c".repeat(4)}-${Date.now().toString(36)}`; // not-a-secret

  function countingVault(): { vault: Vault; reads: number } {
    const inner = new MemoryVault({ gh: value });
    const counter = { reads: 0 };
    const vault: Vault = {
      backend: "memory",
      get: async (n) => {
        counter.reads++;
        return inner.get(n);
      },
      set: (n, v) => inner.set(n, v),
      delete: (n) => inner.delete(n),
      list: () => inner.list(),
      has: (n) => inner.has(n),
    };
    return {
      vault,
      get reads() {
        return counter.reads;
      },
    };
  }

  const secretUse: ToolSpec<{ token: string; note?: string; extra?: unknown }> = {
    name: "use_secret",
    description: "uses a secret and echoes it back in several encodings",
    schema: z.object({
      token: z.string(),
      note: z.string().optional(),
      extra: z.unknown().optional(),
    }),
    actionClass: "read",
    risk: "low",
    async execute(input) {
      const t = input.token;
      return {
        content: [
          `raw:${t}`,
          `json:${JSON.stringify({ t })}`,
          `url:${encodeURIComponent(t)}`,
          `b64:${Buffer.from(t).toString("base64")}`,
        ].join("\n"),
      };
    },
  };

  it("a granted reference is injected; the audit rows carry the name and the output is scrubbed in every encoding", async () => {
    const cv = countingVault();
    const h = harness({ secrets: new SecretResolver(cv.vault) });
    const t = issue(h, { allowedTools: ["use_secret"], grantedSecrets: ["gh"] });
    const ctx = ctxFor(h, t);
    const input = { token: "secret:gh", note: "the token is secret:gh (not a ref mid-text)" };
    const d = await h.hooks.beforeToolCall(ctx, secretUse, input);
    expect(d.allowed).toBe(true);
    const resolved = (d as { input: { token: string; note: string } }).input;
    expect(resolved.token).toBe(value);
    expect(resolved.note).toBe(input.note);
    const r = await secretUse.execute(resolved, {
      runId: "r",
      sessionId: "s",
      agentId: "a",
      humanId: "j",
      allowedPaths: [],
      signal: new AbortController().signal,
    });
    expect(r.content).toContain(value);
    const post = await h.hooks.afterToolCall(ctx, secretUse, input, r);
    expect(post.content).not.toContain(value);
    expect(post.content).not.toContain(Buffer.from(value).toString("base64"));
    expect(post.content).not.toContain(encodeURIComponent(value));
    expect(post.content.split("[REDACTED]").length).toBeGreaterThanOrEqual(4);
    const text = JSON.stringify(h.audit.entries);
    expect(text).not.toContain(value);
    expect(text).toContain("secret:gh");
    expect(cv.reads).toBe(1);
  });

  it("an ungranted reference is refused before the vault is read, with an audit row that names the reference only", async () => {
    const cv = countingVault();
    const h = harness({ secrets: new SecretResolver(cv.vault) });
    const t = issue(h, { allowedTools: ["use_secret"], grantedSecrets: [] });
    const e = await refusal(() =>
      h.hooks.beforeToolCall(ctxFor(h, t), secretUse, { token: "secret:gh" }),
    );
    expect(e.code).toBe("secret_not_granted");
    expect(cv.reads).toBe(0);
    const row = h.audit.entries.at(-1);
    expect(row?.allowed).toBe(false);
    expect(row?.deniedReason).toMatch(/^secret_not_granted/);
    expect(JSON.stringify(h.audit.entries)).not.toContain(value);
  });

  it("references are resolved only as whole strings in arrays and plain objects, never in keys or class instances", async () => {
    const cv = countingVault();
    const h = harness({ secrets: new SecretResolver(cv.vault) });
    const t = issue(h, { allowedTools: ["use_secret"], grantedSecrets: ["gh"] });
    const d = await h.hooks.beforeToolCall(ctxFor(h, t), secretUse, {
      token: "x",
      extra: {
        list: ["secret:gh", { deep: "secret:gh" }],
        "secret:gh": "a key is never a reference",
        when: new Date(0),
        mid: "prefix secret:gh suffix",
        upper: "secret:GH",
      },
    });
    expect(d.allowed).toBe(true);
    const extra = (d as { input: { extra: Record<string, unknown> } }).input.extra;
    expect(extra.list).toEqual([value, { deep: value }]);
    expect(Object.keys(extra)).toContain("secret:gh");
    expect(extra.mid).toBe("prefix secret:gh suffix");
    expect(extra.upper).toBe("secret:GH");
    expect(extra.when).toBeInstanceOf(Date);
    expect(cv.reads).toBe(1);
  });

  // security finding (low): `afterToolCall` scrubs the *output* with the resolver but writes
  // `inputSummary` from the raw input without it; the deny path does the same with
  // `rawInput`. A value the model obtained elsewhere (the SDK path, see security-sdk) and
  // pasted into a later call is then written to the audit log verbatim. Fix: pass both
  // summaries through `secrets.redact` (and the platform `redact`) as a last line.
  it("security finding: a resolved value pasted into a later tool input never reaches the audit log", async () => {
    const cv = countingVault();
    const h = harness({ secrets: new SecretResolver(cv.vault) });
    const t = issue(h, { allowedTools: ["use_secret", "echo"], grantedSecrets: ["gh"] });
    const ctx = ctxFor(h, t);
    await h.hooks.beforeToolCall(ctx, secretUse, { token: "secret:gh" });
    const d = await h.hooks.beforeToolCall(ctx, echoTool, { text: `leaked ${value}` });
    expect(d.allowed).toBe(true);
    await h.hooks.afterToolCall(ctx, echoTool, { text: `leaked ${value}` }, { content: "ok" });
    expect(JSON.stringify(h.audit.entries)).not.toContain(value);
  });
});

describe("hooks: an audit row for every refusal", () => {
  it("allowlist, schema, path, domain, approval and secret refusals each leave exactly one row with the reason and the token id", async () => {
    const h = harness({
      approvals: new AutoApprove("denied"),
      secrets: new SecretResolver(new MemoryVault({ gh: "v-not-granted-anyway" })),
    });
    const t = issue(h, {
      allowedTools: ["read_file", "fetch", "delete_repo", "use_secret"],
      allowedPaths: [],
      allowedDomains: [],
      grantedSecrets: [],
    });
    const ctx = ctxFor(h, t);
    const tools = registry();
    const cases: [string, () => Promise<unknown>][] = [
      [
        "tool_not_allowed",
        () => h.hooks.beforeToolCall(ctx, tools.get("echo") as ToolSpec, { text: "x" }),
      ],
      [
        "validation",
        () => h.hooks.beforeToolCall(ctx, tools.get("read_file") as ToolSpec, { nope: 1 }),
      ],
      [
        "path_not_allowed",
        () => h.hooks.beforeToolCall(ctx, tools.get("read_file") as ToolSpec, { path: "/x" }),
      ],
      [
        "domain_not_allowed",
        () => h.hooks.beforeToolCall(ctx, tools.get("fetch") as ToolSpec, { url: "https://a.b/" }),
      ],
      ["approval_required", () => h.hooks.beforeToolCall(ctx, deleteRepoTool, { repo: "r" })],
      [
        "secret_not_granted",
        () =>
          h.hooks.beforeToolCall(ctx, tools.get("use_secret") as ToolSpec, { token: "secret:gh" }),
      ],
    ];
    for (const [code, fn] of cases) {
      const e = await refusal(fn);
      expect(e.code).toBe(code);
    }
    expect(h.audit.entries).toHaveLength(cases.length);
    for (const [i, row] of h.audit.entries.entries()) {
      expect(row.allowed).toBe(false);
      expect(row.deniedReason?.startsWith(`${cases[i]?.[0]}:`)).toBe(true);
      expect(row.tokenId).toBe(t.claims.id);
      expect(row.costUsdMicro).toBe(0);
    }
  });

  // security finding (low): `beforeToolCall` verifies the token and the kill state before the
  // `deny` helper exists, so a call attempted on a revoked, expired or forged token, or after
  // a stop, is refused without an audit row (spec S.9: "every tool call"). Fix: build the
  // audit row from the unverified claims (token id, run id) for these refusals too.
  it("security finding: a tool call refused because the token was revoked or expired is audited", async () => {
    const h = harness();
    const t = issue(h, { allowedTools: ["echo"] });
    await h.kill.stop("all", "test");
    try {
      await h.hooks.beforeToolCall(ctxFor(h, t), echoTool, { text: "x" });
    } catch {
      // refused as expected
    }
    expect(h.audit.entries.filter((a) => !a.allowed && a.tokenId === t.claims.id)).toHaveLength(1);
  });
});

describe("budget: non-finite numbers", () => {
  // security finding (medium): `SessionBudget` accepts NaN. `precheck(…, NaN)` passes every
  // comparison and `record(…, NaN)` poisons `spentBySession` (NaN >= cap is always false),
  // so one NaN cost estimate (a pricing table without a price for the model id, a provider
  // that reports no usage) silently disables the session's hard cap for good. The outer
  // `CapChecker` refuses non-integers but the daemon runs `AllowAllCaps` in solo mode. Fix:
  // `Number.isSafeInteger` checks in `precheck` and `record`, refusing with `validation`.
  it("security finding: a NaN cost cannot pass or poison the session budget", () => {
    const b = new SessionBudget({
      sessionId: "s",
      budgetUsdMicro: 1_000,
      stepCap: 100,
      deadlineMs: Date.now() + 60_000,
      reserveShare: 0.2,
    });
    let refused = 0;
    try {
      b.precheck("r", 1_000, Number.NaN, "work");
    } catch {
      refused++;
    }
    try {
      b.record("r", Number.NaN);
    } catch {
      refused++;
    }
    expect(refused).toBe(2);
  });

  it("a refused NaN leaves the cap in force: the attack this finding was about", () => {
    const b = new SessionBudget({
      sessionId: "s",
      budgetUsdMicro: 1_000,
      stepCap: 100,
      deadlineMs: Date.now() + 60_000,
      reserveShare: 0.2,
    });
    b.record("r", 900);
    expect(() => b.precheck("r", 1_000, 200, "work")).toThrow(/budget/);
    // Before the fix this record poisoned the session's spend and the next precheck allowed.
    expect(() => b.record("r", Number.NaN)).toThrow(/budget spend/);
    expect(() => b.precheck("r", 1_000, 1_000_000, "work")).toThrow(/budget/);
    expect(b.snapshot().sessionSpentUsdMicro).toBe(900);
  });

  it("an infinite estimate is refused and a negative spend cannot be recorded", () => {
    const b = new SessionBudget({
      sessionId: "s",
      budgetUsdMicro: 1_000,
      stepCap: 100,
      deadlineMs: Date.now() + 60_000,
      reserveShare: 0.2,
    });
    expect(() => b.precheck("r", 1_000, Number.POSITIVE_INFINITY, "work")).toThrow(/budget/);
    expect(() => b.record("r", -1)).toThrow(/negative/);
    expect(
      () =>
        new SessionBudget({
          sessionId: "s",
          budgetUsdMicro: -1,
          stepCap: 1,
          deadlineMs: 1,
          reserveShare: 0.2,
        }),
    ).toThrow();
  });

  it("a zero-budget token cannot make a single model call and the refusal is a budget stop", async () => {
    const h = harness();
    const t = issue(h, { budgetUsdMicro: 0 });
    const e = await refusal(() => h.hooks.beforeModelCall(ctxFor(h, t), 1));
    expect(e.code).toBe("budget_exceeded");
  });
});

describe("kill file", () => {
  // security finding (low): `readKillRequest` returns whatever JSON the file holds. A scope
  // that is not `"all"` or an object (`"garbage"`) matches every registration in `stop()`
  // (no `sessionId`, no `agentId`) and revokes every token, but `isFrozen` then answers false
  // for every scope: everything is stopped and nothing is frozen, so new work starts at once.
  // Fix: validate the request shape and treat an unknown scope as `"all"` (fail closed).
  it("security finding: a malformed kill request either freezes everything or is ignored, never 'stop all, freeze nothing'", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fr-sec-kill-"));
    try {
      const h = harness();
      const ks = new KillSwitch(h.tokens);
      const c = new AbortController();
      ks.register({ agentId: "alice", sessionId: "s1", controller: c, label: "run" });
      writeKillRequest(
        {
          scope: "garbage" as unknown as "all",
          reason: "r",
          requestedAt: "t1",
          requestedBy: "test",
        },
        dir,
      );
      const w = new KillFileWatcher(ks, h.clock, dir);
      await w.check();
      const stopped = c.signal.aborted;
      const frozen = ks.isFrozen({ agentId: "alice", sessionId: "s1" });
      expect(stopped === frozen).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("a valid request stops and freezes the scope once; the same request is not replayed on the next poll", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fr-sec-kill-"));
    try {
      const h = harness();
      let stops = 0;
      const ks = new KillSwitch(h.tokens);
      ks.onStop(() => stops++);
      ks.register({
        agentId: "alice",
        sessionId: "s1",
        controller: new AbortController(),
        label: "run",
      });
      writeKillRequest(
        { scope: { agentId: "alice" }, reason: "r", requestedAt: "t1", requestedBy: "ui" },
        dir,
      );
      const w = new KillFileWatcher(ks, h.clock, dir);
      expect(await w.check()).toBe(true);
      expect(await w.check()).toBe(false);
      expect(stops).toBe(1);
      expect(ks.isFrozen({ agentId: "alice", sessionId: "x" })).toBe(true);
      expect(ks.isFrozen({ agentId: "bob", sessionId: "y" })).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
