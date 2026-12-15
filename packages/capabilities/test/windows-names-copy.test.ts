import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  CANNOT_HOLD_REASON,
  cannotHoldSentence,
  ForerunnerError,
  join,
  pathsThisComputerCannotHold,
  run,
  SimulatedClock,
  useNameRulesOf,
  windowsUnsafePaths,
} from "@forerunner/platform";
import { SessionBudget, TokenIssuer } from "@forerunner/runtime";
import { openStore } from "@forerunner/state";
import { gitForWindowsRefuses } from "@forerunner/testenv";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GitOps } from "../src/githost/git.ts";
import { MemoryGitHost } from "../src/githost/memory.ts";
import { PrTaskExecutor } from "../src/githost/pr-executor.ts";

/**
 * U-110 (W8j-wf-wincopy): a repository whose tree holds names Windows cannot hold as files.
 * Git for Windows refuses the checkout of such a tree after the clone ("invalid path"), which
 * left a folder whose every file read as deleted, and a run then committed and pushed from it.
 * The repository here is made with git's plumbing (hash-object, update-index --cacheinfo, with
 * core.protectNTFS off), so every platform can hold it as GitHub does (not a:b.txt at the root:
 * Git for Windows refuses a path that starts with one character and a colon even then, so
 * ab:c.txt stands for the colon, CI on 4775831f); off Windows the copy
 * applies Windows' rules (`useNameRulesOf`), so the case walks what Windows meets. On the
 * Windows CI runners (the unit shards) the clone is Git for Windows' own. Review of U-110: a task
 * folder made before such a name reached the default branch.
 */

const ON_WINDOWS = process.platform === "win32";
const identity = { name: "Forerunner", email: "agent@example.test" };

/** The tree's names that Windows cannot hold, in git's order (README.md is kept, readme.md not). */
const CANNOT = ["CON.txt", "ab:c.txt", "readme.md", "what?.md"];

/**
 * A commit on `bare`'s main holding `files` on top of main's tree (none: a new main), made with
 * git's plumbing and no checkout; `null` removes a file.
 */
async function plumbedCommit(
  bare: string,
  scratch: string,
  files: Record<string, string | null>,
): Promise<string> {
  const env = { ...process.env, GIT_INDEX_FILE: join(scratch, `seed-index-${Date.now()}`) };
  const git = (args: string[], input?: string) =>
    run(["git", "-c", "core.protectNTFS=false", "-C", bare, ...args], {
      env,
      ...(input === undefined ? {} : { input }),
    });
  const parent = (
    await run(["git", "-C", bare, "rev-parse", "-q", "--verify", "main"], {
      allowFailure: true,
    })
  ).stdout.trim();
  if (parent) expect((await git(["read-tree", parent])).code).toBe(0);
  for (const [path, content] of Object.entries(files)) {
    // A name Git for Windows cannot put in an index even with core.protectNTFS off (a:b.txt at
    // the root) fails here on every computer, as the stand-in's commits do (testenv).
    expect(gitForWindowsRefuses(path), path).toBeNull();
    if (content === null) {
      const gone = await git(["update-index", "--force-remove", path]);
      expect(gone.code, gone.stderr).toBe(0);
      continue;
    }
    const blob = (await git(["hash-object", "-w", "--stdin"], content)).stdout.trim();
    const added = await git(["update-index", "--add", "--cacheinfo", `100644,${blob},${path}`]);
    expect(added.code, added.stderr).toBe(0);
  }
  const tree = (await git(["write-tree"])).stdout.trim();
  const commitEnv = {
    GIT_AUTHOR_NAME: "Alice",
    GIT_AUTHOR_EMAIL: "alice@example.test",
    GIT_COMMITTER_NAME: "Alice",
    GIT_COMMITTER_EMAIL: "alice@example.test",
  };
  const commit = (
    await run(
      ["git", "-C", bare, "commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", "names"],
      { env: { ...process.env, ...commitEnv } },
    )
  ).stdout.trim();
  const moved = await git(["update-ref", "refs/heads/main", commit]);
  expect(moved.code, moved.stderr).toBe(0);
  return commit;
}

/** A bare repository on main holding `files`, made without a checkout. */
async function plumbedRepo(files: Record<string, string>): Promise<{ root: string; bare: string }> {
  const root = mkdtempSync(join(tmpdir(), "fr-winnames-"));
  const bare = join(root, "names.git");
  await run(["git", "init", "--bare", "-q", "-b", "main", bare]);
  await plumbedCommit(bare, root, files);
  return { root, bare };
}

/** The bare repository's branches and their heads ("refs/heads/main abc..."). */
async function headsOf(bare: string): Promise<string[]> {
  const r = await run([
    "git",
    "-C",
    bare,
    "for-each-ref",
    "--format=%(refname) %(objectname)",
    "refs/heads",
  ]);
  return r.stdout.trim().split("\n").filter(Boolean);
}

/**
 * A task executor over `bare` (the host's copy) with a store holding one task; `write` is what
 * the specialist writes in its folder (nothing: it only reports). `run()` runs the task once and
 * counts the specialist's runs.
 */
async function executorWorld(root: string, bare: string, write: Record<string, string> = {}) {
  const clock = new SimulatedClock("2026-03-03T08:00:00Z");
  const store = await openStore({ url: "sqlite::memory:", clock });
  const human = (
    await store.human.insert({
      name: "J",
      email: "j@x.test",
      timezone: "UTC",
      notify_prefs: {},
      default_autonomy: 2,
      monthly_cap_usd_micro: 1,
      locale: "en",
    })
  ).id;
  const agent = (
    await store.agent.insert({
      name: "Alice",
      owner_human_id: human,
      model_config: {},
      memory_location: "l",
      status: "active",
      kind: "principal",
    })
  ).id;
  const project = (
    await store.project.insert({
      name: "Names",
      goal: "g",
      repos: ["o/names"],
      stage: "s",
      status: "active",
      budget_usd_micro: 1,
      autonomy_level: 2,
      summary_cache: {},
      data_assets: [],
      settings: {},
      small_project_mode: false,
      active: true,
    })
  ).id;
  const session = await store.session.insert({
    agent_id: agent,
    project_id: project,
    trigger: "manual",
    plan: {},
    budget_cap_usd_micro: 5_000_000,
    step_cap: 100,
    spent_usd_micro: 0,
    steps: 0,
    status: "running",
    summary: "",
    handoff: {},
    runner: "pc",
  });
  const inserted = await store.task.insert({
    project_id: project,
    title: "Add a contact page",
    outcome: "site/contact.html exists",
    acceptance_criteria: ["site/contact.html exists"],
    risk_tier: 1,
    status: "in_progress",
    priority: 5,
    depends_on: [],
    budget_usd_micro: 1,
    est_cost_usd_micro: 1,
    actual_cost_usd_micro: 0,
    attempt: 0,
    reason: "seed",
  });
  const host = new MemoryGitHost("alice");
  await host.createRepo({ owner: "o", name: "names", private: true, cloneUrl: bare });
  const counts = { specialistRuns: 0 };
  const worktreeRoot = join(root, "wt");
  const exec = new PrTaskExecutor({
    store,
    clock,
    host,
    inner: {
      async execute() {
        counts.specialistRuns += 1;
        return { outcome: "done", summary: "no worktree", costUsdMicro: 1000 };
      },
      withWorktree: (dir) => ({
        async execute() {
          counts.specialistRuns += 1;
          for (const [p, c] of Object.entries(write)) writeFileSync(join(dir, p), c);
          return { outcome: "done", summary: "wrote", costUsdMicro: 1000, checksPassed: true };
        },
      }),
    },
    repoFor: async () => ({ clone: bare, repo: { owner: "o", name: "names" }, base: "main" }),
    worktreeRoot,
    identity,
  });
  const tokens = new TokenIssuer({ now: () => clock.now() });
  const runOnce = async () => {
    const task = await store.task.mustGet(inserted.id);
    return exec.execute({
      task,
      session,
      token: tokens.issue({
        runId: "r",
        sessionId: session.id,
        agentId: agent,
        ownerHumanId: human,
        projectId: project,
        allowedTools: ["echo"],
        allowedPaths: [],
        allowedDomains: [],
        grantedSecrets: [],
        budgetUsdMicro: 1_000_000,
        depth: 0,
        maxDepth: 2,
        autonomy: 2,
        planApproved: false,
        expiresAt: new Date(clock.now() + 3_600_000).toISOString(),
      }),
      budget: new SessionBudget({
        sessionId: session.id,
        budgetUsdMicro: 5_000_000,
        stepCap: 100,
        deadlineMs: clock.now() + 3_600_000,
        reserveShare: 0.2,
      }),
      item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
      signal: new AbortController().signal,
    });
  };
  return { store, host, counts, worktreeRoot, taskId: inserted.id, runOnce };
}

const NAMES = {
  "README.md": "# names\n",
  "readme.md": "# the same name in other capitals\n",
  "what?.md": "what?\n",
  "ab:c.txt": "ab and c\n",
  "CON.txt": "a device name\n",
  "site/index.html": "<h1>site</h1>\n",
};

describe("U-110: a repository with names Windows cannot hold (W8j-wf-wincopy)", {
  timeout: 120_000,
}, () => {
  beforeAll(() => useNameRulesOf(ON_WINDOWS ? null : "windows"));
  afterAll(() => useNameRulesOf(null));

  it.runIf(ON_WINDOWS)(
    "Git for Windows itself refuses the checkout of such a tree: the clone fails after fetching (the reason for the refusal below)",
    async () => {
      const { root, bare } = await plumbedRepo(NAMES);
      // The failing clone is the point: without allowFailure `run` throws at exit 128 before
      // the code and the words are read (review of the CI fix on 4775831f).
      const r = await run(["git", "clone", "-q", bare, join(root, "plain")], {
        allowFailure: true,
      });
      expect(r.code).not.toBe(0);
      expect(r.stderr).toMatch(/invalid path/i);
    },
  );

  it("GitOps.clone checks the tree's names before any file is written: it refuses with the names, leaves no folder, and a tree Windows can hold is checked out as before", async () => {
    const { root, bare } = await plumbedRepo(NAMES);
    const dir = join(root, "copy");
    const err = await new GitOps({ cwd: dir, identity }).clone(bare).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ForerunnerError);
    expect((err as ForerunnerError).message).toBe(cannotHoldSentence(CANNOT));
    expect((err as ForerunnerError).details).toEqual({ reason: CANNOT_HOLD_REASON, paths: CANNOT });
    expect(existsSync(dir), "no half-written folder is left").toBe(false);

    // The names, read from what a copy fetched (the executor's and the Files copy's check).
    const fine = await plumbedRepo({ "README.md": "# fine\n", "site/index.html": "<h1>ok</h1>\n" });
    const ok = new GitOps({ cwd: join(fine.root, "copy"), identity });
    await ok.clone(fine.bare);
    expect(readdirSync(join(fine.root, "copy")).sort()).toEqual([".git", "README.md", "site"]);
    expect((await ok.status()).dirty).toBe(false);
    expect(await ok.pathsCannotHold("origin/main")).toEqual([]);
    await run(["git", "-C", join(fine.root, "copy"), "remote", "set-url", "origin", bare]);
    await ok.fetch();
    expect(await ok.pathsCannotHold("origin/main")).toEqual(CANNOT);
    expect(await ok.pathsCannotHold("origin/no-such-branch")).toEqual([]);
  });

  it("a task on such a repository waits for the person with the names: no specialist runs, nothing is paid, no folder is left and nothing reaches GitHub", async () => {
    const { root, bare } = await plumbedRepo(NAMES);
    const w = await executorWorld(root, bare);
    const res = await w.runOnce();
    expect(res).toMatchObject({
      outcome: "needs_human",
      summary: cannotHoldSentence(CANNOT, "o/names"),
      costUsdMicro: 0,
    });
    expect(w.counts.specialistRuns).toBe(0);
    const left = existsSync(w.worktreeRoot) ? readdirSync(w.worktreeRoot) : [];
    expect(
      left.filter((d) => existsSync(join(w.worktreeRoot, d, ".git"))),
      "no task folder with a checkout",
    ).toEqual([]);
    expect(await w.host.listPullRequests({ owner: "o", name: "names" })).toEqual([]);
    expect((await headsOf(bare)).map((h) => h.split(" ")[0])).toEqual(["refs/heads/main"]);
    await w.store.close();
  });

  it("a task whose folder was made before such names reached the default branch: its next run waits for the person with the names before any model call, and nothing more is pushed", async () => {
    // Review of U-110: every case above cloned into an empty folder; a task folder that exists
    // is fetched, not cloned, and only the check of what the run starts from stops it there.
    const { root, bare } = await plumbedRepo({
      "README.md": "# fine\n",
      "site/index.html": "<h1>ok</h1>\n",
    });
    const w = await executorWorld(root, bare, { "site/contact.html": "<h1>contact</h1>\n" });
    const first = await w.runOnce();
    expect(first.outcome, first.summary).toBe("in_review");
    expect(w.counts.specialistRuns).toBe(1);
    // A merge on GitHub brings CON.txt to main; the person sends the task back for more work.
    await plumbedCommit(bare, root, { "CON.txt": "a device name\n" });
    const heads = await headsOf(bare);
    const again = await w.runOnce();
    expect(again).toMatchObject({
      outcome: "needs_human",
      summary: cannotHoldSentence(["CON.txt"], "o/names"),
      costUsdMicro: 0,
    });
    expect(w.counts.specialistRuns, "no model call").toBe(1);
    expect(await headsOf(bare), "nothing pushed").toEqual(heads);
    expect(await w.host.listPullRequests({ owner: "o", name: "names" })).toHaveLength(1);
    // The folder stays as the first run left it: nothing of main's new commit is checked out.
    const folder = join(w.worktreeRoot, w.taskId);
    expect(existsSync(join(folder, ".git"))).toBe(true);
    // Listed, not probed: on Windows a path ending in CON.txt may name the console device.
    expect(readdirSync(folder)).not.toContain("CON.txt");
    expect(readFileSync(join(folder, "site/contact.html"), "utf8")).toBe("<h1>contact</h1>\n");
    await w.store.close();
  });
});

describe("the names check leaves what git refuses on every computer to git (CI on 4775831f)", () => {
  it("a path with a '.' or '..' name is never listed as one Windows cannot hold, so git's own refusal (invalid path) is the one a copy ends with everywhere; the Windows rules the skills writers use still flag '..'", () => {
    // Windows CI: an import of a tree holding ../escape.txt ended with "Windows cannot hold
    // ../escape.txt", a validation, where every other computer ends with git's provider_error.
    // ".." ends in a dot, but git refuses "." and ".." (and .git) in any checkout itself.
    const paths = [
      "../escape.txt",
      "a/../b.txt",
      "a/./b.txt",
      "./c.txt",
      ".git/config",
      "ok.txt",
      "what?.md",
      "trail.",
      "dir./x.txt",
    ];
    expect(pathsThisComputerCannotHold(paths, "windows")).toEqual([
      "what?.md",
      "trail.",
      "dir./x.txt",
    ]);
    expect(pathsThisComputerCannotHold(paths, "linux")).toEqual([]);
    // Two names in other capitals beside a '..' path are still found.
    expect(pathsThisComputerCannotHold(["../x.md", "README.md", "readme.md"], "windows")).toEqual([
      "readme.md",
    ]);
    // The skills writers join a tree's path onto a folder and rely on '..' being flagged here.
    const unsafe = windowsUnsafePaths(paths);
    for (const p of ["../escape.txt", "a/../b.txt", "a/./b.txt", "./c.txt"]) {
      expect(unsafe.has(p), p).toBe(true);
    }
  });
});
