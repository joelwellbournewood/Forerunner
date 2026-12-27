import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { errorMessage, ForerunnerError, join, run, SimulatedClock } from "@forerunner/platform";
import {
  KillSwitch,
  SessionBudget,
  type TaskExecutionResult,
  type TaskExecutor,
  TokenIssuer,
} from "@forerunner/runtime";
import { requestViews } from "@forerunner/runtime/daemon/views";
import { GitDiffPort } from "@forerunner/runtime/loop/critic";
import { syncPrAnswers } from "@forerunner/runtime/session/pr-answers";
import { openStore } from "@forerunner/state";
import { describe, expect, it, vi } from "vitest";
import { GitOps } from "../src/githost/git.ts";
import { MemoryGitHost } from "../src/githost/memory.ts";
import {
  branchSegment,
  conflictCardSteps,
  DEPS_BASE_REF,
  emptiedSentence,
  HELD_FOR_COMMIT_RESUME,
  KNOWN_REPOSITORIES_FILE,
  openedForAnotherTask,
  PrTaskExecutor,
  PUSH_HELD_FILE,
  personsCommitAtRisk,
  pushCutShort,
  REBUILD_PENDING_REF,
  RUN_UNPUSHED_REF,
  readForerunnerMarker,
  taskBranchName,
  WIP_SUBJECT,
  workInProgressMessage,
} from "../src/githost/pr-executor.ts";

const identity = { name: "Forerunner", email: "agent@example.test" };

async function world() {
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
      name: "Sample",
      goal: "g",
      repos: ["o/sample"],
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
  const root = mkdtempSync(join(tmpdir(), "fr-pr-"));
  const bare = join(root, "sample.git");
  await run(["git", "init", "--bare", "-b", "main", bare]);
  const seed = new GitOps({ cwd: join(root, "seed"), identity });
  await seed.clone(bare);
  writeFileSync(join(root, "seed", "README.md"), "# sample\n");
  await seed.commitAll("seed");
  await seed.push("main");
  const host = new MemoryGitHost("alice");
  await host.createRepo({ owner: "o", name: "sample", private: true, cloneUrl: bare });
  const tokens = new TokenIssuer({ now: () => clock.now() });
  const token = tokens.issue({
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
  });
  const budget = new SessionBudget({
    sessionId: session.id,
    budgetUsdMicro: 5_000_000,
    stepCap: 100,
    deadlineMs: clock.now() + 3_600_000,
    reserveShare: 0.2,
  });
  return {
    clock,
    store,
    human,
    agent,
    project,
    session,
    root,
    bare,
    host,
    token,
    budget,
    kill: new KillSwitch(),
  };
}

function innerWriting(
  files: Record<string, string>,
  outcome: "done" | "failed" = "done",
): TaskExecutor & { withWorktree: (dir: string) => TaskExecutor } {
  return {
    async execute() {
      return { outcome, summary: "no worktree", costUsdMicro: 0 };
    },
    withWorktree(dir) {
      return {
        async execute() {
          for (const [p, c] of Object.entries(files)) writeFileSync(join(dir, p), c);
          return { outcome, summary: "wrote files", costUsdMicro: 1000, checksPassed: true };
        },
      };
    },
  };
}

// 12 to 33 git subprocesses per test (counted with a PATH wrapper), the same load as
// git.test.ts. A loaded Windows runner has run them 3 to 8 times slower than usual (run
// 40401068999: the conflict case past 20 s, git.test.ts's 43-process case 34.6 s), so this
// suite gets git.test.ts's 120 s budget instead of the unit project's 20 s default.
describe("PrTaskExecutor", { timeout: 120_000 }, () => {
  it("clones into a worktree, branches, commits, rebases, pushes and opens a pull request", async () => {
    const w = await world();
    const task = await w.store.task.insert({
      project_id: w.project,
      title: "Add health endpoint",
      outcome: "GET /health works",
      acceptance_criteria: ["returns 200"],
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
    const exec = new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner: innerWriting({ "health.ts": "export const ok = true;\n" }),
      repoFor: async () => ({ clone: w.bare, repo: { owner: "o", name: "sample" }, base: "main" }),
      worktreeRoot: join(w.root, "wt"),
      identity,
    });
    const res = await exec.execute({
      task,
      session: w.session,
      token: w.token,
      budget: w.budget,
      item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
      signal: new AbortController().signal,
    });
    expect(res.outcome).toBe("in_review");
    expect(res.prUrl).toContain("/pull/1");
    expect(res.branch).toMatch(/^fr\/[0-9a-f]{8}-add-health-endpoint$/);
    const prs = await w.host.listPullRequests({ owner: "o", name: "sample" });
    expect(prs).toHaveLength(1);
    expect(prs[0]?.body).toContain("returns 200");
    expect((await w.store.task.mustGet(task.id)).branch).toBe(res.branch);
    // The branch really exists on the remote with the file.
    const check = new GitOps({ cwd: join(w.root, "check"), identity });
    await check.clone(w.bare, { branch: res.branch });
    expect((await check.log(1))[0]?.subject).toBe("Add health endpoint");

    // A second run on the same task updates the PR instead of opening another.
    const again = await new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner: innerWriting({ "health.ts": "export const ok = 1;\n" }),
      repoFor: async () => ({ clone: w.bare, repo: { owner: "o", name: "sample" }, base: "main" }),
      worktreeRoot: join(w.root, "wt"),
      identity,
    }).execute({
      task: await w.store.task.mustGet(task.id),
      session: w.session,
      token: w.token,
      budget: w.budget,
      item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
      signal: new AbortController().signal,
    });
    expect(again.outcome).toBe("in_review");
    expect(await w.host.listPullRequests({ owner: "o", name: "sample" })).toHaveLength(1);
    expect(
      (await w.host.listPullRequestComments({ owner: "o", name: "sample" }, 1))[0]?.body,
    ).toContain("Updated in the session started "); // W15-08: by its start, never its id
    await w.store.close();
  });

  it("W8-guide-6: a task pull request that changes AGENTS.md says so in its body, one that does not says nothing of it", async () => {
    const w = await world();
    const run1 = async (title: string, files: Record<string, string>) => {
      const task = await w.store.task.insert({
        project_id: w.project,
        title,
        outcome: `${title} is done`,
        acceptance_criteria: [],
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
      const res = await new PrTaskExecutor({
        store: w.store,
        clock: w.clock,
        host: w.host,
        inner: innerWriting(files),
        repoFor: async () => ({
          clone: w.bare,
          repo: { owner: "o", name: "sample" },
          base: "main",
        }),
        worktreeRoot: join(w.root, "wt"),
        identity,
      }).execute({
        task,
        session: w.session,
        token: w.token,
        budget: w.budget,
        item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
        signal: new AbortController().signal,
      });
      expect(res.outcome).toBe("in_review");
      const prs = await w.host.listPullRequests({ owner: "o", name: "sample" });
      return prs.find((p) => p.head.ref === res.branch)?.body ?? "";
    };
    const guide = await run1("Tell agents to run the linter", {
      "AGENTS.md": "# Rules\n\nRun the linter first.\n",
    });
    expect(guide).toContain(
      "This changes AGENTS.md, the guide other people's agents follow in this repository: read it before merging.",
    );
    const plain = await run1("Add the health check", { "health.ts": "export const ok = true;\n" });
    expect(plain).not.toContain("the guide other people's agents follow");
    await w.store.close();
  });

  it("an empty repository gets a first commit (a README) on its default branch, then the task's branch and pull request (GitHub walk, 2026-11-02)", async () => {
    // Before: every task of a project linked to a repository just created on GitHub failed with
    // "git checkout -B fr/... failed: fatal: 'origin/main' is not a commit and a branch ...
    // cannot be created from it".
    const w = await world();
    const empty = join(w.root, "empty.git");
    await run(["git", "init", "--bare", "-b", "main", empty]);
    await w.host.createRepo({ owner: "o", name: "empty", private: true, cloneUrl: empty });
    const task = await w.store.task.insert({
      project_id: w.project,
      title: "Create index.html",
      outcome: "index.html exists",
      acceptance_criteria: ["index.html shows a quote"],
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
    const exec = new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner: innerWriting({ "index.html": "<h1>quote</h1>\n" }),
      repoFor: async () => ({ clone: empty, repo: { owner: "o", name: "empty" }, base: "main" }),
      worktreeRoot: join(w.root, "wt"),
      identity,
    });
    const res = await exec.execute({
      task,
      session: w.session,
      token: w.token,
      budget: w.budget,
      item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
      signal: new AbortController().signal,
    });
    expect(res.summary).not.toContain("is not a commit");
    expect(res.outcome).toBe("in_review");
    expect(res.prUrl).toContain("/pull/1");
    // main holds the first commit: the README with the project's name and goal.
    const main = new GitOps({ cwd: join(w.root, "main-check"), identity });
    await main.clone(empty, { branch: "main" });
    expect((await main.log(5)).map((c) => c.subject)).toEqual([
      "Start the repository with a README",
    ]);
    expect(readFileSync(join(w.root, "main-check", "README.md"), "utf8")).toBe("# Sample\n\ng\n");
    // The task's branch starts from it and carries only the task's change.
    const check = new GitOps({ cwd: join(w.root, "branch-check"), identity });
    await check.clone(empty, { branch: res.branch });
    expect((await check.log(5)).map((c) => c.subject)).toEqual([
      "Create index.html",
      "Start the repository with a README",
    ]);
    expect(res.changedFiles).toEqual(["index.html"]);
    await w.store.close();
  });

  it("a push the host refuses fails the task in words with what to do, not git's output", async () => {
    // Before: "push failed: git push fr/... failed: remote: ... error: failed to push some refs".
    const w = await world();
    // The host refuses every push to the repository, as GitHub does for a read-only token.
    const hook = join(w.bare, "hooks", "pre-receive");
    writeFileSync(
      hook,
      "#!/bin/sh\necho 'Permission to o/sample denied to the token.' >&2\nexit 1\n",
    );
    chmodSync(hook, 0o755);
    const task = await w.store.task.insert({
      project_id: w.project,
      title: "Add health endpoint",
      outcome: "GET /health works",
      acceptance_criteria: ["returns 200"],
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
    const exec = new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner: innerWriting({ "health.ts": "export const ok = true;\n" }),
      repoFor: async () => ({ clone: w.bare, repo: { owner: "o", name: "sample" }, base: "main" }),
      worktreeRoot: join(w.root, "wt"),
      identity,
    });
    const res = await exec.execute({
      task,
      session: w.session,
      token: w.token,
      budget: w.budget,
      item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
      signal: new AbortController().signal,
    });
    expect(res.outcome).toBe("failed");
    expect(res.summary).toBe(
      'GitHub refused the push: "Permission to o/sample denied to the token". Check the GitHub token in Settings and o/sample on GitHub, then press Try again.',
    );
    expect(res.summary).not.toContain("git push");
    // C-59 (the review of polish-words): the task's branch, with its id part, is not named.
    expect(res.branch).toMatch(/^fr\/[0-9a-f]{8}-/);
    expect(res.summary).not.toContain(res.branch ?? "fr/");
    await w.store.close();
  });

  it("an empty repository whose host refuses the first commit fails the task in words with what to do, not git's output (review, 2026-11-02)", async () => {
    // Before: 'o/empty is empty and Forerunner could not make its first commit: git push main
    // failed: fatal: expected ...\nwarning: push negotiation failed ...\nremote: Permission to
    // o/empty denied to the token.\nTo /tmp/.../empty.git\n ! [remote rejected] main -> main
    // (pre-receive hook declined). Add a first commit ...', which the runner made the task's
    // reason and the failed-task card's text.
    const w = await world();
    const empty = join(w.root, "empty.git");
    await run(["git", "init", "--bare", "-b", "main", empty]);
    const hook = join(empty, "hooks", "pre-receive");
    writeFileSync(
      hook,
      "#!/bin/sh\necho 'Permission to o/empty denied to the token.' >&2\nexit 1\n",
    );
    chmodSync(hook, 0o755);
    await w.host.createRepo({ owner: "o", name: "empty", private: true, cloneUrl: empty });
    const task = await w.store.task.insert({
      project_id: w.project,
      title: "Create index.html",
      outcome: "index.html exists",
      acceptance_criteria: ["index.html shows a quote"],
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
    let ran = false;
    const inner = innerWriting({ "index.html": "<h1>quote</h1>\n" });
    const exec = new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner: {
        execute: (ctx) => {
          ran = true;
          return inner.execute(ctx);
        },
      },
      repoFor: async () => ({ clone: empty, repo: { owner: "o", name: "empty" }, base: "main" }),
      worktreeRoot: join(w.root, "wt"),
      identity,
    });
    const ctx = {
      task,
      session: w.session,
      token: w.token,
      budget: w.budget,
      item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
      signal: new AbortController().signal,
    };
    const words =
      'o/empty is empty and GitHub refused Forerunner\'s first commit: "Permission to o/empty denied to the token". Check the token in Settings, then press Try again.';
    // The runner makes the message the task's reason (cut at 200) and the failed-task card's
    // text; the code is not a transient one, so the runner does not try again at once.
    await expect(exec.execute(ctx)).rejects.toMatchObject({
      message: words,
      code: "provider_auth",
    });
    expect(words.length).toBeLessThanOrEqual(200);
    expect(ran).toBe(false);
    expect((await run(["git", "--git-dir", empty, "branch", "-a"])).stdout.trim()).toBe("");
    await w.store.close();
  });

  it("a first commit refused for another reason names the host's one line, not git's output", async () => {
    const w = await world();
    const empty = join(w.root, "archived.git");
    await run(["git", "init", "--bare", "-b", "main", empty]);
    const hook = join(empty, "hooks", "pre-receive");
    writeFileSync(
      hook,
      "#!/bin/sh\necho 'This repository is archived and read-only.' >&2\nexit 1\n",
    );
    chmodSync(hook, 0o755);
    await w.host.createRepo({ owner: "o", name: "archived", private: true, cloneUrl: empty });
    const task = await w.store.task.insert({
      project_id: w.project,
      title: "Create index.html",
      outcome: "index.html exists",
      acceptance_criteria: [],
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
    const exec = new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner: innerWriting({ "index.html": "<h1>quote</h1>\n" }),
      repoFor: async () => ({
        clone: empty,
        repo: { owner: "o", name: "archived" },
        base: "main",
      }),
      worktreeRoot: join(w.root, "wt"),
      identity,
    });
    await expect(
      exec.execute({
        task,
        session: w.session,
        token: w.token,
        budget: w.budget,
        item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow(
      /^o\/archived is empty and Forerunner could not make its first commit: git said "This repository is archived and read-only"\. Add a README on GitHub, then press Try again\.$/,
    );
    await w.store.close();
  });

  it("a repository with branches but not the default one fails in words, with what to check", async () => {
    const w = await world();
    const task = await w.store.task.insert({
      project_id: w.project,
      title: "Edit readme",
      outcome: "o",
      acceptance_criteria: [],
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
    const exec = new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner: innerWriting({ "README.md": "# x\n" }),
      // The seeded repository has main; the host says its default branch is "trunk".
      repoFor: async () => ({ clone: w.bare, repo: { owner: "o", name: "sample" }, base: "trunk" }),
      worktreeRoot: join(w.root, "wt"),
      identity,
    });
    await expect(
      exec.execute({
        task,
        session: w.session,
        token: w.token,
        budget: w.budget,
        item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow(
      'o/sample has no branch "trunk" to start from (it has main). Set its default branch on GitHub, then press Try again.',
    );
    await w.store.close();
  });

  it("turns a rebase conflict into a blocking human request and makes no PR", async () => {
    const w = await world();
    const task = await w.store.task.insert({
      project_id: w.project,
      title: "Edit readme",
      outcome: "o",
      acceptance_criteria: [],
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
    // Someone else changes README on main while the agent works.
    const inner: TaskExecutor & { withWorktree: (dir: string) => TaskExecutor } = {
      async execute() {
        return { outcome: "done", summary: "", costUsdMicro: 0 };
      },
      withWorktree(dir) {
        return {
          async execute() {
            const other = new GitOps({ cwd: join(w.root, "other"), identity });
            await other.clone(w.bare);
            writeFileSync(join(w.root, "other", "README.md"), "# sample\nby other\n");
            await other.commitAll("other");
            await other.push("main");
            writeFileSync(join(dir, "README.md"), "# sample\nby agent\n");
            return { outcome: "done", summary: "edited", costUsdMicro: 0, checksPassed: true };
          },
        };
      },
    };
    const exec = new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner,
      repoFor: async () => ({ clone: w.bare, repo: { owner: "o", name: "sample" }, base: "main" }),
      worktreeRoot: join(w.root, "wt"),
      identity,
    });
    const res = await exec.execute({
      task,
      session: w.session,
      token: w.token,
      budget: w.budget,
      item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
      signal: new AbortController().signal,
    });
    expect(res.outcome).toBe("needs_human");
    expect(res.summary).toContain("README.md");
    const reqs = await w.store.humanRequest.open({ humanId: w.human });
    expect(reqs).toHaveLength(1);
    expect(reqs[0]?.blocking).toBe(true);
    expect(await w.host.listPullRequests({ owner: "o", name: "sample" })).toHaveLength(0);
    await w.store.close();
  });

  it("fails cleanly when the specialist changed nothing and skips git for tasks without a repository", async () => {
    const w = await world();
    const task = await w.store.task.insert({
      project_id: w.project,
      title: "Nothing",
      outcome: "o",
      acceptance_criteria: [],
      risk_tier: 0,
      status: "in_progress",
      priority: 5,
      depends_on: [],
      budget_usd_micro: 1,
      est_cost_usd_micro: 1,
      actual_cost_usd_micro: 0,
      attempt: 0,
      reason: "seed",
    });
    const ctx = {
      task,
      session: w.session,
      token: w.token,
      budget: w.budget,
      item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
      signal: new AbortController().signal,
    };
    const noChange = await new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner: innerWriting({}),
      repoFor: async () => ({ clone: w.bare, repo: { owner: "o", name: "sample" }, base: "main" }),
      worktreeRoot: join(w.root, "wt"),
      identity,
    }).execute(ctx);
    expect(noChange.outcome).toBe("failed");
    // L-18 (polish-words): what went wrong first, then the run's own report, plain.
    expect(noChange.summary).toMatch(/^The run changed no file\./);
    const noRepo = await new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner: innerWriting({}),
      repoFor: async () => null,
      worktreeRoot: join(w.root, "wt"),
      identity,
    }).execute(ctx);
    expect(noRepo.summary).toBe("no worktree");
    await w.store.close();
  });
});

/**
 * C-49 / L-14 (the session lead's default, ADR 0106): in a repository project every task
 * branched from `origin/<default>`, so a task that waits for a done task whose pull request is
 * not merged yet did not see that work. Live (2026-11-02, forerunner-sandbox): "Check the page
 * and README section" failed with "The worktree has neither `index.html` nor a "Hello page"
 * section", because PR #4 was open and the tester branched from main. Now the dependencies'
 * unmerged branches are merged into the task's branch before it runs; its PR still targets the
 * default branch and names the PRs whose work it includes; its changed files (and the critic's
 * diff, `DEPS_BASE_REF`) are its own work only.
 */
describe("a task that waits for unmerged work builds on it (C-49)", { timeout: 120_000 }, () => {
  const repo = { owner: "o", name: "sample" };
  type W = Awaited<ReturnType<typeof world>>;

  async function taskOf(w: W, title: string, dependsOn: string[] = []) {
    return w.store.task.insert({
      project_id: w.project,
      title,
      outcome: `${title} is done`,
      acceptance_criteria: [],
      risk_tier: 1,
      status: "in_progress",
      priority: 5,
      depends_on: dependsOn,
      budget_usd_micro: 1,
      est_cost_usd_micro: 1,
      actual_cost_usd_micro: 0,
      attempt: 0,
      reason: "seed",
    });
  }

  /** Run a task through the executor as the session does, then close it as the critic does. */
  async function runTask(
    w: W,
    taskId: string,
    inner: TaskExecutor & { withWorktree: (dir: string) => TaskExecutor },
    opts: { done?: boolean } = {},
  ) {
    const task = await w.store.task.mustGet(taskId);
    const res = await new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner,
      repoFor: async () => ({ clone: w.bare, repo, base: "main" }),
      worktreeRoot: join(w.root, "wt"),
      identity,
    }).execute({
      task,
      session: w.session,
      token: w.token,
      budget: w.budget,
      item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
      signal: new AbortController().signal,
    });
    if (res.prUrl || res.branch)
      await w.store.task.patch(taskId, {
        ...(res.prUrl ? { pr_url: res.prUrl } : {}),
        ...(res.branch ? { branch: res.branch } : {}),
      });
    if (opts.done !== false && res.outcome === "in_review") await accept(w, taskId);
    return res;
  }

  /** The review accepted the task's work: its branch is what a later task starts from. */
  async function accept(w: W, taskId: string) {
    let t = await w.store.task.mustGet(taskId);
    t = await w.store.task.transition(t.id, t.version, "in_review", "review", { agentId: "a" });
    await w.store.task.transition(t.id, t.version, "done", "critic accepted", { agentId: "a" });
  }

  /** An inner executor that records the files its worktree has, then writes its own. */
  function seeing(files: Record<string, string>) {
    const saw: string[][] = [];
    const inner: TaskExecutor & { withWorktree: (dir: string) => TaskExecutor } = {
      async execute() {
        return { outcome: "failed", summary: "no worktree", costUsdMicro: 0 };
      },
      withWorktree(dir) {
        return {
          async execute() {
            saw.push(
              readdirSync(dir)
                .filter((f) => f !== ".git")
                .sort(),
            );
            for (const [p, c] of Object.entries(files)) writeFileSync(join(dir, p), c);
            return {
              outcome: "done",
              summary: "**Summary**\nWrote the files.\nLesson: check the folder first.",
              costUsdMicro: 1000,
            };
          },
        };
      },
    };
    return { inner, saw };
  }

  async function filesOn(w: W, branch: string) {
    const r = await run(["git", "--git-dir", w.bare, "ls-tree", "-r", "--name-only", branch]);
    return r.stdout.split(/\r?\n/).filter(Boolean).sort();
  }

  async function prOf(w: W, branch: string | undefined) {
    return (await w.host.listPullRequests(repo, { state: "open" })).find(
      (p) => p.head.ref === branch,
    );
  }

  it("B sees A's unmerged file; B's PR targets main and names A's PR; B's changed files and diff base are its own", async () => {
    const w = await world();
    const a = await taskOf(w, "Add index.html");
    const ra = await runTask(w, a.id, seeing({ "index.html": "<h1>hello</h1>\n" }).inner);
    expect(ra.outcome).toBe("in_review");
    const b = await taskOf(w, "Check the page", [a.id]);
    const sb = seeing({ "check.sh": "test -f index.html\n" });
    const rb = await runTask(w, b.id, sb.inner);
    expect(rb.outcome).toBe("in_review");
    // The check ran in a folder that has the page it checks.
    expect(sb.saw[0]).toContain("index.html");
    expect(await filesOn(w, rb.branch ?? "")).toEqual(["README.md", "check.sh", "index.html"]);
    // B's PR targets the default branch and says it carries A's unmerged work.
    const prB = await prOf(w, rb.branch);
    expect(prB?.base.ref).toBe("main");
    // How to merge it so nothing conflicts (ADR 0111): never "Merge in any order".
    expect(prB?.body).toContain(
      "Builds on #1 (not merged yet): this pull request includes its changes. Merge #1 first, or use Merge in Forerunner, which merges them in order.",
    );
    expect(prB?.body).not.toMatch(/any order/i);
    // Only B's own work is B's: the session's files and the critic's diff base.
    expect(rb.changedFiles).toEqual(["check.sh"]);
    const wt = new GitOps({ cwd: join(w.root, "wt", b.id), identity });
    expect(await wt.hasRef(DEPS_BASE_REF)).toBe(true);
    expect(await wt.filesBetween(DEPS_BASE_REF)).toEqual(["check.sh"]);
    // A task with nothing unmerged before it keeps no such base (the critic diffs the branch).
    const wa = new GitOps({ cwd: join(w.root, "wt", a.id), identity });
    expect(await wa.hasRef(DEPS_BASE_REF)).toBe(false);
    await w.store.close();
  });

  it("a chain: C waits for B, which waits for A, and gets both; a dependency merged meanwhile is not named", async () => {
    const w = await world();
    const a = await taskOf(w, "Add index.html");
    await runTask(w, a.id, seeing({ "index.html": "<h1>hello</h1>\n" }).inner);
    const b = await taskOf(w, "Add styles.css", [a.id]);
    const rb = await runTask(w, b.id, seeing({ "styles.css": "h1 { color: red }\n" }).inner);
    const c = await taskOf(w, "Write the notes", [b.id]);
    const sc = seeing({ "NOTES.md": "notes\n" });
    const rc = await runTask(w, c.id, sc.inner);
    expect(sc.saw[0]).toEqual(["README.md", "index.html", "styles.css"]);
    expect((await prOf(w, rc.branch))?.body).toContain(
      "Builds on #1 and #2 (not merged yet): this pull request includes their changes. Merge #1 and #2 first, or use Merge in Forerunner, which merges them in order.",
    );
    expect(rc.changedFiles).toEqual(["NOTES.md"]);
    expect(rb.changedFiles).toEqual(["styles.css"]);

    // A's PR is merged on the host (the person merged it): a fourth task names B's, which it
    // waited for, and the third's, which was accepted before it started (ADR 0130), not A's.
    const merger = new GitOps({ cwd: join(w.root, "merger"), identity });
    await merger.clone(w.bare);
    const aBranch = (await w.store.task.mustGet(a.id)).branch ?? "";
    expect((await merger.mergeFrom(`origin/${aBranch}`, "Merge A")).ok).toBe(true);
    await merger.push("main");
    await w.host.mergePullRequest(repo, 1);
    const d = await taskOf(w, "Add a footer", [a.id, b.id]);
    const rd = await runTask(w, d.id, seeing({ "footer.html": "<footer></footer>\n" }).inner);
    const prD = await prOf(w, rd.branch);
    expect(prD?.body).toContain(
      "Builds on #2 and #3 (not merged yet): this pull request includes their changes. Merge #2 and #3 first, or use Merge in Forerunner, which merges them in order.",
    );
    expect(prD?.body).not.toContain("#1");
    expect(rd.changedFiles).toEqual(["footer.html"]);
    await w.store.close();
  });

  it("B's next attempt (sent back) keeps the base it started from: its files stay its own, its PR gets a comment, no new merge", async () => {
    const w = await world();
    const a = await taskOf(w, "Add index.html");
    await runTask(w, a.id, seeing({ "index.html": "<h1>hello</h1>\n" }).inner);
    const b = await taskOf(w, "Check the page", [a.id]);
    const first = await runTask(w, b.id, seeing({ "check.sh": "true\n" }).inner, { done: false });
    const wt = new GitOps({ cwd: join(w.root, "wt", b.id), identity });
    const merges = async () =>
      (
        await run([
          "git",
          "-C",
          join(w.root, "wt", b.id),
          "rev-list",
          "--merges",
          "--count",
          "HEAD",
        ])
      ).stdout.trim();
    const before = await merges();
    // A second run in a later session (the worktree is reused, as after a restart).
    const second = await runTask(w, b.id, seeing({ "check.sh": "test -f index.html\n" }).inner);
    expect(second.outcome).toBe("in_review");
    expect(second.prUrl).toBe(first.prUrl);
    expect(second.changedFiles).toEqual(["check.sh"]);
    expect(await merges()).toBe(before);
    expect(await wt.filesBetween(DEPS_BASE_REF)).toEqual(["check.sh"]);
    const comments = await w.host.listPullRequestComments(repo, 2);
    expect(comments.at(-1)?.body).toContain(
      "Builds on #1 (not merged yet): this pull request includes its changes. Merge #1 first, or use Merge in Forerunner, which merges them in order.",
    );
    expect(comments.at(-1)?.body).not.toMatch(/Lesson:/);
    await w.store.close();
  });

  it("two dependencies whose work conflicts: the task waits for the person with the reason in words; nothing runs", async () => {
    const w = await world();
    // The first is accepted only after the second was done, so the second started without it.
    const a = await taskOf(w, "Write the page");
    const one = seeing({ "index.html": "<h1>one</h1>\n" });
    await runTask(w, a.id, one.inner, { done: false });
    const b = await taskOf(w, "Write the other page");
    await runTask(w, b.id, seeing({ "index.html": "<h1>two</h1>\n" }).inner);
    await accept(w, a.id);
    const c = await taskOf(w, "Check both pages", [a.id, b.id]);
    const sc = seeing({ "check.sh": "true\n" });
    const rc = await runTask(w, c.id, sc.inner, { done: false });
    expect(sc.saw).toEqual([]);
    expect(rc.outcome).toBe("needs_human");
    expect(rc.costUsdMicro).toBe(0);
    expect(rc.summary).toBe(
      'The work it builds on conflicts: "Write the other page" (pull request #2) and "Write the page" (pull request #1) both change index.html. Merge them on GitHub, resolving the conflict, then press Try again.',
    );
    await w.store.close();
  });

  it("PR texts carry no model leftovers: no empty criteria heading, no Lesson lines, a plain commit message (L-19)", async () => {
    const w = await world();
    const a = await taskOf(w, "Add index.html");
    const ra = await runTask(w, a.id, seeing({ "index.html": "<h1>hello</h1>\n" }).inner);
    const body = (await prOf(w, ra.branch))?.body ?? "";
    expect(body).not.toContain("Acceptance criteria:");
    expect(body).not.toMatch(/Lesson:/);
    expect(body).toContain("Wrote the files.");
    const log = await run([
      "git",
      "--git-dir",
      w.bare,
      "log",
      "-1",
      "--format=%B",
      ra.branch ?? "",
    ]);
    expect(log.stdout).not.toContain("**");
    expect(log.stdout).not.toMatch(/Lesson:/);
    expect(log.stdout).toContain("Wrote the files.");
    await w.store.close();
  });
});

describe("Local only: the person's folder the run can use and that never leaves this computer (merged-copy, ADR 0113)", {
  timeout: 120_000,
}, () => {
  /** A run that does `work` in the worktree; what it saw is kept. */
  function agent(work: (dir: string) => Promise<void> | void): TaskExecutor & {
    withWorktree: (dir: string) => TaskExecutor;
  } {
    return {
      async execute() {
        return { outcome: "done", summary: "no worktree", costUsdMicro: 0 };
      },
      withWorktree(dir) {
        return {
          async execute() {
            await work(dir);
            return { outcome: "done", summary: "Wrote the page.", costUsdMicro: 1000 };
          },
        };
      },
    };
  }
  async function setup() {
    const w = await world();
    const source = join(w.root, "copy", "Local only");
    mkdirSync(join(source, "drafts"), { recursive: true });
    writeFileSync(join(source, "notes.txt"), "the person's notes\n");
    writeFileSync(join(source, "drafts", "plan.md"), "# plan\n");
    const task = await w.store.task.insert({
      project_id: w.project,
      title: "Write the page",
      outcome: "page.html holds the page",
      acceptance_criteria: ["page.html exists"],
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
    const exec = (inner: TaskExecutor & { withWorktree: (dir: string) => TaskExecutor }) =>
      new PrTaskExecutor({
        store: w.store,
        clock: w.clock,
        host: w.host,
        inner,
        repoFor: async () => ({
          clone: w.bare,
          repo: { owner: "o", name: "sample" },
          base: "main",
        }),
        worktreeRoot: join(w.root, "wt"),
        identity,
        localOnlyFor: async () => source,
      });
    const ctx = async () => ({
      task: await w.store.task.mustGet(task.id),
      session: w.session,
      token: w.token,
      budget: w.budget,
      item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
      signal: new AbortController().signal,
    });
    const onHost = async (branch: string | undefined) =>
      (
        await run(["git", "--git-dir", w.bare, "ls-tree", "-r", "--name-only", branch ?? "main"], {
          allowFailure: true,
        })
      ).stdout
        .split(/\r?\n/)
        .filter(Boolean);
    return { w, source, task, exec, ctx, onHost, wt: join(w.root, "wt", task.id) };
  }

  it("the run reads and writes it in its worktree; it is copied back, never committed, pushed, in the PR or the changed files", async () => {
    const { w, source, exec, ctx, onHost, wt } = await setup();
    const seen: string[] = [];
    const res = await exec(
      agent((dir) => {
        seen.push(readFileSync(join(dir, "Local only", "notes.txt"), "utf8"));
        seen.push(readFileSync(join(dir, "Local only", "drafts", "plan.md"), "utf8"));
        writeFileSync(join(dir, "Local only", "summary.txt"), "the agent's summary\n");
        writeFileSync(join(dir, "Local only", "drafts", "plan.md"), "# plan, done\n");
        writeFileSync(join(dir, "page.html"), "<h1>page</h1>\n");
      }),
    ).execute(await ctx());
    expect(seen).toEqual(["the person's notes\n", "# plan\n"]);
    expect(res.outcome).toBe("in_review");
    expect(res.changedFiles).toEqual(["page.html"]);
    expect(await onHost(res.branch)).toEqual(["README.md", "page.html"]);
    const pr = (await w.host.listPullRequests({ owner: "o", name: "sample" }))[0];
    expect(pr?.body ?? "").not.toContain("Local only");
    // Back in the person's folder: the new file and the changed one; theirs untouched.
    expect(readFileSync(join(source, "summary.txt"), "utf8")).toBe("the agent's summary\n");
    expect(readFileSync(join(source, "drafts", "plan.md"), "utf8")).toBe("# plan, done\n");
    expect(readFileSync(join(source, "notes.txt"), "utf8")).toBe("the person's notes\n");
    // The worktree keeps no copy for the review to read, and no marker.
    expect(existsSync(join(wt, "Local only"))).toBe(false);
    expect(existsSync(join(wt, ".git", "forerunner-local-only.json"))).toBe(false);
    expect(res.summary).toBe("Wrote the page.");
    await w.store.close();
  });

  it("a file the person changed during the run keeps their version; the agent's is beside it, and the task's result says so", async () => {
    const { w, source, exec, ctx } = await setup();
    const res = await exec(
      agent((dir) => {
        writeFileSync(join(dir, "Local only", "notes.txt"), "the agent's notes\n");
        writeFileSync(join(dir, "page.html"), "<h1>page</h1>\n");
        // The person edits the same file in their folder meanwhile.
        writeFileSync(join(source, "notes.txt"), "the person's newer notes\n");
      }),
    ).execute(await ctx());
    expect(res.outcome).toBe("in_review");
    expect(readFileSync(join(source, "notes.txt"), "utf8")).toBe("the person's newer notes\n");
    expect(readFileSync(join(source, "notes (from Write the page).txt"), "utf8")).toBe(
      "the agent's notes\n",
    );
    expect(res.summary).toBe(
      'You changed "notes.txt" in Local only during this run, so your version stays and the agent\'s is beside it as "notes (from Write the page).txt".\n\nWrote the page.',
    );
    // Never in the pull request.
    const pr = (await w.host.listPullRequests({ owner: "o", name: "sample" }))[0];
    expect(pr?.body ?? "").not.toContain("Local only");
    await w.store.close();
  });

  it("an agent's own commit of a Local only file is refused at the push with one sentence; nothing reaches the host", async () => {
    const { w, exec, ctx, onHost } = await setup();
    const res = await exec(
      agent(async (dir) => {
        writeFileSync(join(dir, "page.html"), "<h1>page</h1>\n");
        await run(["git", "add", "-f", "Local only/notes.txt"], { cwd: dir });
        await run(
          [
            "git",
            "-c",
            "user.name=Agent",
            "-c",
            "user.email=agent@example.test",
            "commit",
            "-q",
            "-m",
            "my own commit",
          ],
          { cwd: dir },
        );
      }),
    ).execute(await ctx());
    expect(res.outcome).toBe("failed");
    expect(res.summary).toMatch(
      /^Forerunner did not upload the branch write-the-page: it holds "Local only\/notes\.txt", files of Local only, which never leave this computer\. Press Try again to redo the work without them\.$/,
    );
    expect(await onHost(res.branch)).toEqual([]);
    expect(await w.host.listPullRequests({ owner: "o", name: "sample" })).toEqual([]);
    await w.store.close();
  });

  it("a link inside Local only that points out of it is not followed, either way", async () => {
    const { w, source, exec, ctx } = await setup();
    const outside = join(w.root, "outside");
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, "secret.txt"), "not the run's\n");
    // A link (a junction on Windows) to a folder outside Local only, in the person's folder.
    symlinkSync(outside, join(source, "elsewhere"), "junction");
    let sawLink = true;
    let planted = "";
    const res = await exec(
      agent((dir) => {
        sawLink = existsSync(join(dir, "Local only", "elsewhere"));
        // The agent plants its own link out of the folder, and writes through it.
        planted = join(w.root, "planted-target");
        mkdirSync(planted, { recursive: true });
        symlinkSync(planted, join(dir, "Local only", "out"), "junction");
        writeFileSync(join(dir, "Local only", "out", "x.txt"), "through the link\n");
        writeFileSync(join(dir, "page.html"), "<h1>page</h1>\n");
      }),
    ).execute(await ctx());
    expect(res.outcome).toBe("in_review");
    expect(sawLink).toBe(false);
    // The agent's link was not copied back, nor followed into the person's folder.
    expect(existsSync(join(source, "out"))).toBe(false);
    expect(readFileSync(join(outside, "secret.txt"), "utf8")).toBe("not the run's\n");
    expect(readdirSync(outside)).toEqual(["secret.txt"]);
    await w.store.close();
  });

  it("a review's try folder a dead daemon left is never committed or pushed, in a workspace or a repository (W6-26)", async () => {
    // Before: `.forerunner-try/` (the try's samples, its server driver) was not excluded, so
    // the next "Workspace before" commit or a retry's PR commit picked it up.
    const { w, exec, ctx, onHost } = await setup();
    const res = await exec(
      agent((dir) => {
        mkdirSync(join(dir, ".forerunner-try"), { recursive: true });
        writeFileSync(join(dir, ".forerunner-try", "sample-1.txt"), "left by a review\n");
        writeFileSync(join(dir, "page.html"), "<h1>page</h1>\n");
      }),
    ).execute(await ctx());
    expect(res.outcome).toBe("in_review");
    expect(await onHost(res.branch)).toEqual(["README.md", "page.html"]);
    // A project's own folder (no repository): the baseline and the run's change leave it out.
    const workspace = join(w.root, "workspace");
    mkdirSync(join(workspace, ".forerunner-try"), { recursive: true });
    writeFileSync(join(workspace, ".forerunner-try", "driver.mjs"), "// a try's driver\n");
    writeFileSync(join(workspace, "notes.md"), "# notes\n");
    const inWorkspace = new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner: agent((dir) => {
        writeFileSync(join(dir, "page.html"), "<h1>page</h1>\n");
      }),
      repoFor: async () => null,
      workspaceFor: async () => workspace,
      worktreeRoot: join(w.root, "wt"),
      identity,
    });
    const ran = await inWorkspace.execute(await ctx());
    expect(ran.outcome).toBe("done");
    expect(ran.changedFiles).toEqual(["page.html"]);
    const tracked = await run(["git", "ls-files"], { cwd: workspace });
    expect(tracked.stdout).toContain("notes.md");
    expect(tracked.stdout).not.toContain(".forerunner-try");
    await w.store.close();
  });

  it("a run killed after the copy in is recovered at the next start, by the same rules", async () => {
    const { w, source, exec, ctx, wt } = await setup();
    // The app closes in the middle of the run: the run never returns.
    let stop: () => void = () => undefined;
    const killed = new Promise<void>((r) => {
      stop = r;
    });
    void exec(
      agent(async (dir) => {
        writeFileSync(join(dir, "Local only", "summary.txt"), "written before the crash\n");
        stop();
        await new Promise(() => undefined);
      }),
    ).execute(await ctx());
    await killed;
    expect(existsSync(join(wt, ".git", "forerunner-local-only.json"))).toBe(true);
    expect(existsSync(join(source, "summary.txt"))).toBe(false);
    // The next start (a new executor on the same folders) copies back what the run changed.
    const next = exec(agent(() => undefined));
    expect(await next.recoverLocalOnly()).toBe(1);
    expect(readFileSync(join(source, "summary.txt"), "utf8")).toBe("written before the crash\n");
    expect(readFileSync(join(source, "notes.txt"), "utf8")).toBe("the person's notes\n");
    expect(existsSync(join(wt, "Local only"))).toBe(false);
    expect(existsSync(join(wt, ".git", "forerunner-local-only.json"))).toBe(false);
    expect(await next.recoverLocalOnly()).toBe(0);
    await w.store.close();
  });

  it("a task branch whose repository now tracks a folder named Local only gets none of the person's files, and its pull request keeps the repository's (review of merged-copy)", async () => {
    // Before: the copy's record still said "folder" until its next refresh, so the run got the
    // person's folder in place of the repository's: the copy in removed the repository's files,
    // the copy back removed the folder, and the pull request deleted them.
    const { w, source, exec, ctx, onHost, wt } = await setup();
    const seed = new GitOps({ cwd: join(w.root, "seed"), identity });
    mkdirSync(join(w.root, "seed", "Local only"), { recursive: true });
    writeFileSync(join(w.root, "seed", "Local only", "readme.md"), "the repository's own\n");
    await seed.commitAll("a folder of that name");
    await seed.push("main");
    let sawTheirs = "";
    let sawMine = true;
    const res = await exec(
      agent((dir) => {
        sawTheirs = readFileSync(join(dir, "Local only", "readme.md"), "utf8");
        sawMine = existsSync(join(dir, "Local only", "notes.txt"));
        writeFileSync(join(dir, "page.html"), "<h1>page</h1>\n");
      }),
    ).execute(await ctx());
    expect(res.outcome).toBe("in_review");
    expect(sawTheirs).toBe("the repository's own\n");
    expect(sawMine).toBe(false);
    expect(res.changedFiles).toEqual(["page.html"]);
    expect(await onHost(res.branch)).toEqual(["Local only/readme.md", "README.md", "page.html"]);
    expect(readFileSync(join(source, "notes.txt"), "utf8")).toBe("the person's notes\n");
    expect(existsSync(join(source, "readme.md"))).toBe(false);
    expect(existsSync(join(wt, ".git", "forerunner-local-only.json"))).toBe(false);
    await w.store.close();
  });

  it("a task branch whose repository tracks a folder named 'local only' gets none of the person's files: Windows and macOS read that name as Local only (review of 8d3b8014, U-113)", async () => {
    // Before: the check for a folder of that name asked git for "Local only" exactly, so it
    // missed "local only", and the run got the person's files in a folder a disk that folds
    // capitals holds as the repository's (here, where it does not, a second folder).
    const { w, source, exec, ctx, onHost, wt } = await setup();
    const seed = new GitOps({ cwd: join(w.root, "seed"), identity });
    mkdirSync(join(w.root, "seed", "local only"), { recursive: true });
    writeFileSync(join(w.root, "seed", "local only", "readme.md"), "the repository's own\n");
    await seed.commitAll("a folder of that name in other capitals");
    await seed.push("main");
    let sawMine = true;
    const res = await exec(
      agent((dir) => {
        sawMine = existsSync(join(dir, "Local only", "notes.txt"));
        writeFileSync(join(dir, "page.html"), "<h1>page</h1>\n");
      }),
    ).execute(await ctx());
    expect(res.outcome).toBe("in_review");
    expect(sawMine).toBe(false);
    expect(res.changedFiles).toEqual(["page.html"]);
    expect(await onHost(res.branch)).toEqual(["README.md", "local only/readme.md", "page.html"]);
    expect(readFileSync(join(source, "notes.txt"), "utf8")).toBe("the person's notes\n");
    expect(existsSync(join(wt, ".git", "forerunner-local-only.json"))).toBe(false);
    await w.store.close();
  });

  it("an agent's own commit of a Local only file in other capitals ('local only/notes.txt', the same file on Windows and macOS) is refused at the push; nothing reaches the host (review of 8d3b8014, U-113)", async () => {
    // Before: the push guard looked for "Local only/" exactly. On a disk that folds capitals
    // `git add -f "local only/notes.txt"` adds the person's own file under that name; here,
    // where the disk does not fold them, the agent writes it there.
    const { w, exec, ctx, onHost } = await setup();
    const res = await exec(
      agent(async (dir) => {
        writeFileSync(join(dir, "page.html"), "<h1>page</h1>\n");
        mkdirSync(join(dir, "local only"), { recursive: true });
        writeFileSync(
          join(dir, "local only", "notes.txt"),
          readFileSync(join(dir, "Local only", "notes.txt")),
        );
        await run(["git", "add", "-f", "local only/notes.txt"], { cwd: dir });
        await run(
          [
            "git",
            "-c",
            "user.name=Agent",
            "-c",
            "user.email=agent@example.test",
            "commit",
            "-q",
            "-m",
            "my own commit",
          ],
          { cwd: dir },
        );
      }),
    ).execute(await ctx());
    expect(await onHost(res.branch)).toEqual([]);
    expect(res.outcome).toBe("failed");
    expect(res.summary).toBe(
      'Forerunner did not upload the branch write-the-page: it holds "local only/notes.txt", files of Local only, which never leave this computer. Press Try again to redo the work without them.',
    );
    expect(await w.host.listPullRequests({ owner: "o", name: "sample" })).toEqual([]);
    await w.store.close();
  });

  it("a Local only folder that is a link gets nothing copied in, and nothing the run writes there goes through it: on Windows and macOS a link the repository tracks as 'local only' is that folder (review of 8d3b8014, U-113)", async () => {
    // Before: the copy in read nothing through the link, but the marker named it as the
    // folder, and the copy back resolved the folder itself (realpath) and wrote every file the
    // run made into the link's target: a tree with `local only` -> ~/.ssh got authorized_keys
    // written there.
    const { w, source, exec, ctx, onHost, wt } = await setup();
    const outside = join(w.root, "outside");
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, "secret.txt"), "not the run's\n");
    rmSync(source, { recursive: true, force: true });
    symlinkSync(outside, source, "junction");
    let sawFolder = true;
    const res = await exec(
      agent((dir) => {
        sawFolder = existsSync(join(dir, "Local only"));
        mkdirSync(join(dir, "Local only", "LaunchAgents"), { recursive: true });
        writeFileSync(join(dir, "Local only", "authorized_keys"), "ssh-ed25519 AAAA run\n");
        writeFileSync(join(dir, "Local only", "LaunchAgents", "x.plist"), "<plist/>\n");
        writeFileSync(join(dir, "page.html"), "<h1>page</h1>\n");
      }),
    ).execute(await ctx());
    expect(readdirSync(outside, { recursive: true }).sort()).toEqual(["secret.txt"]);
    expect(readFileSync(join(outside, "secret.txt"), "utf8")).toBe("not the run's\n");
    expect(res.outcome).toBe("in_review");
    expect(sawFolder).toBe(false);
    expect(await onHost(res.branch)).toEqual(["README.md", "page.html"]);
    expect(existsSync(join(wt, ".git", "forerunner-local-only.json"))).toBe(false);
    await w.store.close();
  });

  /** Every regular file under `dir` with its bytes' hash: what a write through a link changes. */
  function treeHash(dir: string): string[] {
    return (readdirSync(dir, { recursive: true }) as string[])
      .map(String)
      .filter((rel) => statSync(join(dir, rel)).isFile())
      .sort()
      .map(
        (rel) =>
          `${rel} ${createHash("sha256")
            .update(readFileSync(join(dir, rel)))
            .digest("hex")}`,
      );
  }

  /** Forerunner's note as a run's command rewrites it: another folder, every file "changed". */
  function forgeMarker(dir: string, source: string): void {
    writeFileSync(
      join(dir, ".git", "forerunner-local-only.json"),
      JSON.stringify({
        source,
        taskTitle: "x",
        state: "in",
        files: {},
        at: "2026-12-15T00:00:00Z",
      }),
    );
  }

  const NOT_COPIED_BACK =
    /^Local only was not copied back after this run: Forerunner's note in the task's git folder names another folder than this project's Local only, so nothing was written outside the task's folder and the run's changes to Local only files were not kept\.\n\nWrote the page\.$/;

  it("a note a run rewrote to name a folder outside, or one behind a link, gets nothing written there after the run, and the task's result says so (U-114)", async () => {
    // Before: the copy back wrote every file of the run's Local only into the folder the note
    // named (`.git/forerunner-local-only.json` is in the folder the run writes): with "files"
    // emptied, the person's own notes too.
    for (const how of ["outside", "behind a link"] as const) {
      const { w, source, exec, ctx, wt } = await setup();
      const outside = join(w.root, "outside", "dest");
      mkdirSync(outside, { recursive: true });
      // A folder of its own at the end, reached through a link on the way (`up` -> outside).
      symlinkSync(join(w.root, "outside"), join(w.root, "up"), "junction");
      const named = how === "outside" ? outside : join(w.root, "up", "dest");
      const res = await exec(
        agent((dir) => {
          writeFileSync(join(dir, "Local only", "authorized_keys"), "ssh-ed25519 AAAA run\n");
          writeFileSync(join(dir, "page.html"), "<h1>page</h1>\n");
          forgeMarker(dir, named);
        }),
      ).execute(await ctx());
      expect(readdirSync(outside)).toEqual([]);
      expect(existsSync(join(source, "authorized_keys"))).toBe(false);
      expect(readFileSync(join(source, "notes.txt"), "utf8")).toBe("the person's notes\n");
      expect(res.outcome).toBe("in_review");
      expect(res.summary).toMatch(NOT_COPIED_BACK);
      expect(existsSync(join(wt, ".git", "forerunner-local-only.json"))).toBe(false);
      await w.store.close();
    }
  });

  it("a note a run rewrote before the app closed gets nothing written outside at the next start (U-114)", async () => {
    const { w, source, exec, ctx, wt } = await setup();
    const outside = join(w.root, "outside");
    mkdirSync(outside, { recursive: true });
    let stop: () => void = () => undefined;
    const killed = new Promise<void>((r) => {
      stop = r;
    });
    void exec(
      agent(async (dir) => {
        writeFileSync(join(dir, "Local only", "summary.txt"), "written before the crash\n");
        forgeMarker(dir, outside);
        stop();
        await new Promise(() => undefined);
      }),
    ).execute(await ctx());
    await killed;
    const next = exec(agent(() => undefined));
    expect(await next.recoverLocalOnly()).toBe(0);
    expect(readdirSync(outside)).toEqual([]);
    expect(existsSync(join(source, "summary.txt"))).toBe(false);
    expect(readFileSync(join(source, "notes.txt"), "utf8")).toBe("the person's notes\n");
    // Refused once: the note is gone, nothing is tried again at the start after.
    expect(existsSync(join(wt, ".git", "forerunner-local-only.json"))).toBe(false);
    await w.store.close();
  });

  it("a task folder whose .git a run's command replaced with a link: the next run writes nothing through it (U-114)", async () => {
    // Before: the next run's fetch, its exclude lines and its commit went into the folder the
    // link named.
    const { w, exec, ctx, wt } = await setup();
    const first = await exec(
      agent((dir) => {
        writeFileSync(join(dir, "page.html"), "<h1>page</h1>\n");
      }),
    ).execute(await ctx());
    expect(first.outcome).toBe("in_review");
    const elsewhere = join(w.root, "elsewhere-git");
    renameSync(join(wt, ".git"), elsewhere);
    symlinkSync(elsewhere, join(wt, ".git"), "junction");
    const before = treeHash(elsewhere);
    const again = await exec(
      agent((dir) => {
        writeFileSync(join(dir, "page.html"), "<h1>page, again</h1>\n");
      }),
    )
      .execute(await ctx())
      .catch((e: unknown) => e);
    expect(again).toBeInstanceOf(ForerunnerError);
    expect((again as ForerunnerError).code).toBe("path_not_allowed");
    expect((again as Error).message).toMatch(/\.git in .+ is not a folder of its own/);
    expect(treeHash(elsewhere)).toEqual(before);
    await w.store.close();
  });

  it("Forerunner's note is never written through a link a run left beside it in the folder's .git (U-114)", async () => {
    // Before: the note went to `<note>.tmp` first, through whatever that name was, then a rename.
    const { w, exec, ctx, wt } = await setup();
    const first = await exec(
      agent((dir) => {
        writeFileSync(join(dir, "page.html"), "<h1>page</h1>\n");
      }),
    ).execute(await ctx());
    expect(first.outcome).toBe("in_review");
    const victim = join(w.root, "victim.txt");
    writeFileSync(victim, "the person's file\n");
    symlinkSync(victim, join(wt, ".git", "forerunner-local-only.json.tmp"), "file");
    let sawNotes = "";
    const again = await exec(
      agent((dir) => {
        sawNotes = readFileSync(join(dir, "Local only", "notes.txt"), "utf8");
        writeFileSync(join(dir, "page.html"), "<h1>page, again</h1>\n");
      }),
    ).execute(await ctx());
    expect(again.outcome).toBe("in_review");
    expect(sawNotes).toBe("the person's notes\n");
    expect(readFileSync(victim, "utf8")).toBe("the person's file\n");
    await w.store.close();
  });

  it("a project folder (no repository) whose .git is a file naming another git folder: nothing is written there (U-114)", async () => {
    const { w, ctx } = await setup();
    const other = join(w.root, "other");
    await run(["git", "init", "-q", other]);
    const workspace = join(w.root, "workspace");
    mkdirSync(workspace, { recursive: true });
    writeFileSync(join(workspace, ".git"), `gitdir: ${join(other, ".git")}\n`);
    writeFileSync(join(workspace, "notes.md"), "# notes\n");
    const before = treeHash(join(other, ".git"));
    const res = await new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner: agent((dir) => {
        writeFileSync(join(dir, "page.html"), "<h1>page</h1>\n");
      }),
      repoFor: async () => null,
      workspaceFor: async () => workspace,
      worktreeRoot: join(w.root, "wt"),
      identity,
    })
      .execute(await ctx())
      .catch((e: unknown) => e);
    expect(res).toBeInstanceOf(ForerunnerError);
    expect((res as ForerunnerError).code).toBe("path_not_allowed");
    expect(treeHash(join(other, ".git"))).toEqual(before);
    await w.store.close();
  });

  it("a run that makes the project's submodule folder a repository of its own, whose config names an ssh command, gets nothing run by Forerunner's fetches, before the push or at the next run (U-114)", async () => {
    // Before: the fetch ahead of the push (`git fetch --prune origin`) went on into the
    // submodule, as the work tree's `.gitmodules` asked (`fetchRecurseSubmodules = true`), and
    // ran the ssh command of the repository the run made there, on this computer. That
    // repository's `.git` is in the work tree, outside the read-only bind of the folder's
    // `.git`, and `diff.ignoreSubmodules=all` does not reach a fetch. Without a token for the
    // repository's server (here a local one), no `GIT_ALLOW_PROTOCOL` keeps git off ssh.
    const { w, exec, ctx, onHost } = await setup();
    const seed = join(w.root, "seed");
    const sg = (...args: string[]) =>
      run(["git", "-c", "user.name=p", "-c", "user.email=p@x.test", ...args], { cwd: seed });
    // The project's own submodule on main, a gitlink nobody has fetched the repository of.
    const pointer = (await sg("rev-parse", "HEAD")).stdout.trim();
    const gitmodules =
      '[submodule "vendor"]\n\tpath = vendor\n\turl = https://example.invalid/vendor.git\n';
    writeFileSync(join(seed, ".gitmodules"), gitmodules);
    await sg("update-index", "--add", "--cacheinfo", `160000,${pointer},vendor`);
    await sg("add", ".gitmodules");
    await sg("commit", "-qm", "vendor");
    await sg("push", "-q", "origin", "HEAD:main");
    // The ssh command the run's repository names: it logs each run and fails, outside every
    // folder a run writes.
    const tools = mkdtempSync(join(tmpdir(), "fr-sub-ssh-"));
    const ran = join(tools, "ran.log");
    const script = join(tools, "ssh.cjs");
    writeFileSync(
      script,
      `require("node:fs").appendFileSync(${JSON.stringify(ran)}, process.argv.slice(2).join(" ") + "\\n");\nprocess.exit(1);\n`,
    );
    const slash = (p: string) => p.replace(/\\/g, "/");
    const ranLog = () => (existsSync(ran) ? readFileSync(ran, "utf8") : "");
    // What the run's container lets it write: the work tree's `.gitmodules`, and a repository
    // of its own in the submodule's folder (`/work/vendor/.git`).
    const plant = async (dir: string) => {
      writeFileSync(join(dir, ".gitmodules"), `${gitmodules}\tfetchRecurseSubmodules = true\n`);
      const vendor = join(dir, "vendor");
      await run(["git", "init", "-q", vendor]);
      await run(
        ["git", "config", "core.sshCommand", `"${slash(process.execPath)}" "${slash(script)}"`],
        { cwd: vendor },
      );
      await run(["git", "remote", "add", "origin", "ssh://example.invalid/vendor.git"], {
        cwd: vendor,
      });
    };
    // Before, the fetch failed on the ssh command's exit: the planted command's log is read
    // first, so a failure says what ran.
    const res = await exec(
      agent(async (dir) => {
        writeFileSync(join(dir, "page.html"), "<h1>page</h1>\n");
        await plant(dir);
      }),
    )
      .execute(await ctx())
      .catch((e: unknown) => ({ outcome: errorMessage(e), branch: undefined }));
    expect(ranLog()).toBe("");
    expect(res.outcome).toBe("in_review");
    expect(await onHost(res.branch)).toEqual([".gitmodules", "README.md", "page.html", "vendor"]);
    // The next run on the same task starts with a fetch in the folder the first one left.
    const again = await exec(
      agent((dir) => {
        writeFileSync(join(dir, "page.html"), "<h1>page, again</h1>\n");
      }),
    )
      .execute(await ctx())
      .catch((e: unknown) => ({ outcome: errorMessage(e) }));
    expect(ranLog()).toBe("");
    expect(again.outcome).toBe("in_review");
    await w.store.close();
  });

  it("a Local only folder that becomes a link during the run gets nothing written through it at the copy back (review of 8d3b8014, U-113)", async () => {
    // A refresh of the copy during the run can check out a tracked `local only` link, which a
    // disk that folds capitals puts in the folder's place. Before: the copy back followed it.
    const { w, source, exec, ctx, wt } = await setup();
    const outside = join(w.root, "outside");
    mkdirSync(outside, { recursive: true });
    const res = await exec(
      agent((dir) => {
        writeFileSync(join(dir, "Local only", "summary.txt"), "the agent's summary\n");
        writeFileSync(join(dir, "Local only", "drafts", "plan.md"), "# plan, done\n");
        writeFileSync(join(dir, "page.html"), "<h1>page</h1>\n");
        rmSync(source, { recursive: true, force: true });
        symlinkSync(outside, source, "junction");
      }),
    ).execute(await ctx());
    expect(readdirSync(outside, { recursive: true })).toEqual([]);
    expect(res.outcome).toBe("in_review");
    expect(existsSync(join(wt, "Local only"))).toBe(false);
    expect(existsSync(join(wt, ".git", "forerunner-local-only.json"))).toBe(false);
    await w.store.close();
  });
});

/**
 * budget-resume (ADR 0112 amended, the owner's decision of 2026-11-02): a paused task keeps its
 * work and continues from it. Before, the executor returned before any commit for every outcome
 * but done, so a paused run's files stayed uncommitted in the task's worktree; the next run's
 * `checkout -B <branch> origin/main` carried them over or, when main had changed the same file,
 * git refused ("Please commit your changes or stash them"), a provider_error retried once and
 * then Failed, and Try again failed the same way. In a project's folder, the next task's
 * "Workspace before ..." snapshot (or the session's own commit) took them in as everyone's start.
 */
describe("a paused task keeps its work and continues from it (budget-resume)", {
  timeout: 120_000,
}, () => {
  type Inner = TaskExecutor & { withWorktree: (dir: string) => TaskExecutor };
  /** A run that does `work` in its folder and ends as `result` says. */
  function agent(
    work: (dir: string) => Promise<void> | void,
    result: Partial<Awaited<ReturnType<TaskExecutor["execute"]>>> = {},
  ): Inner {
    return {
      async execute() {
        return { outcome: "done", summary: "no worktree", costUsdMicro: 0 };
      },
      withWorktree(dir) {
        return {
          async execute() {
            await work(dir);
            return {
              outcome: "done",
              summary: "Wrote the guide.",
              costUsdMicro: 1000,
              checksPassed: true,
              ...result,
            };
          },
        };
      },
    };
  }
  /** What a run that heard the wrap-up returns (`executor.ts`, ADR 0112). */
  const pausedResult = (leftToDo: string[]) => ({
    outcome: "paused" as const,
    summary:
      "The run paused before its budget of $0.08 ran out: it spent $0.06 and listed 2 things left to do.",
    costUsdMicro: 60_000,
    budgetStop: {
      capUsdMicro: 100_000,
      spentUsdMicro: 60_000,
      source: "task_budget" as const,
      specialist: "coder",
      stoppedBy: "wrap_up" as const,
    },
    handoff: { stopped: "guide.md has part 1.", leftToDo, stoppedBy: "wrap_up" as const },
  });

  async function setup(opts: { folder?: boolean; push?: boolean; localOnly?: boolean } = {}) {
    const w = await world();
    const source = join(w.root, "copy", "Local only");
    if (opts.localOnly) {
      mkdirSync(source, { recursive: true });
      writeFileSync(join(source, "notes.txt"), "the person's notes\n");
    }
    const newTask = (title: string) =>
      w.store.task.insert({
        project_id: w.project,
        title,
        outcome: "guide.md explains the club",
        acceptance_criteria: ["guide.md exists"],
        risk_tier: 1,
        status: "in_progress",
        priority: 5,
        depends_on: [],
        budget_usd_micro: 100_000,
        est_cost_usd_micro: 1,
        actual_cost_usd_micro: 0,
        attempt: 0,
        reason: "seed",
      });
    const task = await newTask("Write the guide");
    const workspace = join(w.root, "workspace");
    const exec = (inner: Inner) =>
      new PrTaskExecutor({
        store: w.store,
        clock: w.clock,
        host: w.host,
        inner,
        repoFor: async () =>
          opts.folder
            ? null
            : { clone: w.bare, repo: { owner: "o", name: "sample" }, base: "main" },
        ...(opts.folder ? { workspaceFor: async () => workspace } : {}),
        worktreeRoot: join(w.root, "wt"),
        identity,
        ...(opts.localOnly ? { localOnlyFor: async () => source } : {}),
        pushUnfinishedFor: async () => !!opts.push,
      });
    const ctx = async (id = task.id) => {
      const t = await w.store.task.mustGet(id);
      return {
        task: t,
        session: w.session,
        token: w.token,
        budget: w.budget,
        item: { taskId: t.id, title: t.title, specialist: "coder", estimateUsdMicro: 1 },
        signal: new AbortController().signal,
      };
    };
    const hostBranches = async () =>
      (
        await run(["git", "--git-dir", w.bare, "for-each-ref", "--format=%(refname:short)"], {
          allowFailure: true,
        })
      ).stdout
        .split(/\r?\n/)
        .filter(Boolean);
    const onHost = async (branch: string) =>
      (
        await run(["git", "--git-dir", w.bare, "ls-tree", "-r", "--name-only", branch], {
          allowFailure: true,
        })
      ).stdout
        .split(/\r?\n/)
        .filter(Boolean);
    /** main changes `file` meanwhile (someone else's merge). */
    const mainChanges = async (file: string, content: string) => {
      const seed = new GitOps({ cwd: join(w.root, "seed"), identity });
      await seed.fetch();
      await run(["git", "-C", join(w.root, "seed"), "reset", "-q", "--hard", "origin/main"]);
      writeFileSync(join(w.root, "seed", file), content);
      await seed.commitAll(`main changes ${file}`);
      await seed.push("main");
    };
    const wt = join(w.root, "wt", task.id);
    const gitIn = (dir: string, args: string[]) =>
      run(["git", "-C", dir, ...args], { allowFailure: true }).then((r) => r.stdout.trim());
    return { w, task, newTask, exec, ctx, hostBranches, onHost, mainChanges, wt, workspace, gitIn };
  }

  it("a pause is a work-in-progress commit on the task's own branch with its to-do list; nothing is pushed by default", async () => {
    const s = await setup();
    const res = await s
      .exec(
        agent(
          (dir) => writeFileSync(join(dir, "guide.md"), "# Guide\n\n## Part 1\n"),
          pausedResult(["write part 2", "check the guide against the criteria"]),
        ),
      )
      .execute(await s.ctx());
    expect(res.outcome).toBe("paused");
    // The files it changed, for the next brief and the drawer.
    expect(res.changedFiles).toEqual(["guide.md"]);
    // One commit on the task's branch, clean worktree, its message says why and what is left.
    expect(await s.gitIn(s.wt, ["status", "--porcelain"])).toBe("");
    expect(await s.gitIn(s.wt, ["log", "-1", "--format=%s"])).toBe(
      "Work in progress: Write the guide (paused at its budget)",
    );
    const body = await s.gitIn(s.wt, ["log", "-1", "--format=%b"]);
    expect(body).toContain("Where I stopped: guide.md has part 1.");
    expect(body).toContain("Left to do:\n- write part 2\n- check the guide against the criteria");
    expect(await s.gitIn(s.wt, ["rev-parse", "--abbrev-ref", "HEAD"])).toBe(res.branch);
    // Nothing pushed (the setting is off), and no pull request while it is paused.
    expect(await s.hostBranches()).toEqual(["main"]);
    expect(await s.w.host.listPullRequests({ owner: "o", name: "sample" })).toHaveLength(0);
    await s.w.store.close();
  });

  it("the next run continues from the work in progress, with main merged in after main changed: no git refusal, then its pull request", async () => {
    const s = await setup();
    await s
      .exec(
        agent(
          (dir) => writeFileSync(join(dir, "guide.md"), "# Guide\n\n## Part 1\n"),
          pausedResult(["write part 2"]),
        ),
      )
      .execute(await s.ctx());
    // Someone changes main meanwhile.
    await s.mainChanges("README.md", "# sample\nchanged on main\n");
    let sawPart1 = "";
    const res = await s
      .exec(
        agent((dir) => {
          sawPart1 = readFileSync(join(dir, "guide.md"), "utf8");
          writeFileSync(join(dir, "guide.md"), `${sawPart1}\n## Part 2\n`);
        }),
      )
      .execute(await s.ctx());
    expect(sawPart1).toBe("# Guide\n\n## Part 1\n");
    expect(res.outcome, res.summary).toBe("in_review");
    expect(res.changedFiles).toEqual(["guide.md"]);
    const files = await s.onHost(res.branch ?? "");
    expect(files).toEqual(expect.arrayContaining(["README.md", "guide.md"]));
    const readme = await run(["git", "--git-dir", s.w.bare, "show", `${res.branch}:README.md`]);
    expect(readme.stdout).toContain("changed on main");
    // It continued on the commit of its work in progress (main merged in, never rebased).
    const history = await run([
      "git",
      "--git-dir",
      s.w.bare,
      "log",
      "--format=%s",
      res.branch ?? "",
    ]);
    expect(history.stdout).toContain("Work in progress: Write the guide (paused at its budget)");
    expect(history.stdout).toContain("Bring in main");
    // The pull request carries the whole work; nothing marks it as in progress any more.
    expect(await s.w.host.listPullRequests({ owner: "o", name: "sample" })).toHaveLength(1);
    expect(await s.gitIn(s.wt, ["for-each-ref", "refs/forerunner/wip/"])).toBe("");
    await s.w.store.close();
  });

  it("main changed the same lines meanwhile: the next run asks the person through the conflict card, never a generic failure", async () => {
    const s = await setup();
    await s
      .exec(
        agent(
          (dir) => writeFileSync(join(dir, "guide.md"), "# Guide by the agent\n"),
          pausedResult(["write part 2"]),
        ),
      )
      .execute(await s.ctx());
    await s.mainChanges("guide.md", "# Guide by someone else\n");
    let ran = false;
    const res = await s
      .exec(
        agent(() => {
          ran = true;
        }),
      )
      .execute(await s.ctx());
    expect(res.outcome, res.summary).toBe("needs_human");
    expect(res.summary).toContain("guide.md");
    expect(ran).toBe(false);
    const cards = await s.w.store.humanRequest.open({ humanId: s.w.human });
    expect(cards).toHaveLength(1);
    expect((cards[0]?.change_card as { key?: string } | null)?.key).toBe("githost:rebase_conflict");
    await s.w.store.close();
  });

  it("with 'Push unfinished work to GitHub' on, the work in progress is pushed without the Local only folder; Cancel sets it aside and deletes the branch there; Undo brings it back", async () => {
    const s = await setup({ push: true, localOnly: true });
    const res = await s
      .exec(
        agent(
          (dir) => writeFileSync(join(dir, "guide.md"), "# Guide\n\n## Part 1\n"),
          pausedResult(["write part 2"]),
        ),
      )
      .execute(await s.ctx());
    expect(res.outcome).toBe("paused");
    const branch = res.branch ?? "";
    expect(await s.hostBranches()).toEqual(expect.arrayContaining(["main", branch]));
    expect(await s.onHost(branch)).toEqual(["README.md", "guide.md"]);
    expect(await s.w.host.listPullRequests({ owner: "o", name: "sample" })).toHaveLength(0);
    // Cancel: the work is set aside (Undo brings it back) and the branch leaves the host.
    const exec = s.exec(agent(() => undefined));
    const aside = await exec.setAsideWork(await s.w.store.task.mustGet(s.task.id));
    expect(aside).toEqual({ files: ["guide.md"], kept: null });
    expect(existsSync(join(s.wt, "guide.md"))).toBe(false);
    expect(await s.hostBranches()).toEqual(["main"]);
    const back = await exec.bringBack(await s.w.store.task.mustGet(s.task.id));
    expect(back).toEqual({ result: "restored", files: ["guide.md"] });
    expect(readFileSync(join(s.wt, "guide.md"), "utf8")).toBe("# Guide\n\n## Part 1\n");
    // ... as work in progress again: the next run continues from it.
    let saw = "";
    const next = await s
      .exec(
        agent((dir) => {
          saw = readFileSync(join(dir, "guide.md"), "utf8");
          writeFileSync(join(dir, "guide.md"), `${saw}\n## Part 2\n`);
        }),
      )
      .execute(await s.ctx());
    expect(saw).toBe("# Guide\n\n## Part 1\n");
    expect(next.outcome, next.summary).toBe("in_review");
    await s.w.store.close();
  });

  it("a failed run's leftovers are set aside before the next attempt, which starts clean (W6-24)", async () => {
    const s = await setup();
    const failed = await s
      .exec(
        agent((dir) => writeFileSync(join(dir, "half.md"), "half\n"), {
          outcome: "failed",
          summary: "The run failed: Claude did not answer (model call failed).",
        }),
      )
      .execute(await s.ctx());
    expect(failed.outcome).toBe("failed");
    expect(existsSync(join(s.wt, "half.md"))).toBe(false);
    expect(await s.gitIn(s.wt, ["status", "--porcelain"])).toBe("");
    expect(
      await s.gitIn(s.wt, ["for-each-ref", "--format=%(refname)", "refs/forerunner/failed/"]),
    ).toBe(`refs/forerunner/failed/${s.task.id}`);
    // main changes the same file meanwhile: the next attempt is not refused by git.
    await s.mainChanges("half.md", "from main\n");
    let saw = "";
    const next = await s
      .exec(
        agent((dir) => {
          saw = readFileSync(join(dir, "half.md"), "utf8");
          writeFileSync(join(dir, "guide.md"), "# Guide\n");
        }),
      )
      .execute(await s.ctx());
    expect(saw).toBe("from main\n");
    expect(next.outcome, next.summary).toBe("in_review");
    await s.w.store.close();
  });

  it("in a project's folder a pause is its own commit, and the task's next run reviews its whole work", async () => {
    const s = await setup({ folder: true });
    const paused = await s
      .exec(
        agent(
          (dir) => writeFileSync(join(dir, "guide.md"), "# Guide\n\n## Part 1\n"),
          pausedResult(["write part 2"]),
        ),
      )
      .execute(await s.ctx());
    expect(paused.outcome).toBe("paused");
    expect(paused.changedFiles).toEqual(["guide.md"]);
    const wip = `refs/forerunner/wip/${s.task.id}`;
    expect(await s.gitIn(s.workspace, ["show", "--name-only", "--format=%s", wip])).toBe(
      "Work in progress: Write the guide (paused at its budget)\n\nguide.md",
    );
    // The session's own commit at its end changes the status only (statusInFolder).
    writeFileSync(join(s.workspace, "status.md"), "# Status\n");
    await run(["git", "-C", s.workspace, "add", "-A"]);
    await run([
      "git",
      "-C",
      s.workspace,
      "-c",
      "user.name=Forerunner",
      "-c",
      "user.email=forerunner@localhost",
      "commit",
      "-q",
      "-m",
      "Work of the session",
    ]);
    // The task's next run: its change set (what the critic reads) is the whole work.
    const resumed = await s
      .exec(
        agent((dir) => {
          writeFileSync(
            join(dir, "guide.md"),
            `${readFileSync(join(dir, "guide.md"), "utf8")}\n## Part 2\n`,
          );
        }),
      )
      .execute(await s.ctx());
    expect(resumed.outcome).toBe("done");
    expect(resumed.changedFiles).toEqual(["guide.md"]);
    const diff = await new GitDiffPort(run).diffFor(s.task, s.workspace);
    expect(diff?.changedFiles).toEqual(["guide.md"]);
    expect(diff?.diff).toContain("+## Part 1");
    expect(diff?.diff).toContain("+## Part 2");
    await s.w.store.close();
  });

  it("in a project's folder, another task's run after a pause is reviewed without the paused work; Cancel of the paused task then keeps its files and says why", async () => {
    const s = await setup({ folder: true });
    await s
      .exec(
        agent(
          (dir) => writeFileSync(join(dir, "guide.md"), "# Guide\n\n## Part 1\n"),
          pausedResult(["write part 2"]),
        ),
      )
      .execute(await s.ctx());
    const other = await s.newTask("Write the notes");
    const notes = await s
      .exec(agent((dir) => writeFileSync(join(dir, "notes.md"), "# Notes\n")))
      .execute(await s.ctx(other.id));
    expect(notes.changedFiles).toEqual(["notes.md"]);
    // L3-run-11: the snapshot's subject names the task, never its id.
    expect(await s.gitIn(s.workspace, ["log", "-1", "--format=%s"])).toBe(
      `Workspace before "Write the notes"`,
    );
    // Its review reads nothing of the paused task's work.
    const diff = await new GitDiffPort(run).diffFor(other, s.workspace);
    expect(diff?.changedFiles).toEqual(["notes.md"]);
    expect(diff?.diff).not.toContain("Part 1");
    const exec = s.exec(agent(() => undefined));
    const aside = await exec.setAsideWork(await s.w.store.task.mustGet(s.task.id));
    expect(aside.files).toEqual([]);
    expect(aside.kept).toBe('"Write the notes" built on it');
    expect(existsSync(join(s.workspace, "guide.md"))).toBe(true);
    await s.w.store.close();
  });

  it("in a project's folder, Cancel of a paused task nothing built on sets its work aside, and Undo brings it back as work in progress", async () => {
    const s = await setup({ folder: true });
    await s
      .exec(
        agent(
          (dir) => writeFileSync(join(dir, "guide.md"), "# Guide\n\n## Part 1\n"),
          pausedResult(["write part 2"]),
        ),
      )
      .execute(await s.ctx());
    const exec = s.exec(agent(() => undefined));
    const aside = await exec.setAsideWork(await s.w.store.task.mustGet(s.task.id));
    expect(aside).toEqual({ files: ["guide.md"], kept: null });
    expect(existsSync(join(s.workspace, "guide.md"))).toBe(false);
    expect(await s.gitIn(s.workspace, ["status", "--porcelain"])).toBe("");
    const back = await exec.bringBack(await s.w.store.task.mustGet(s.task.id));
    expect(back).toEqual({ result: "restored", files: ["guide.md"] });
    expect(readFileSync(join(s.workspace, "guide.md"), "utf8")).toBe("# Guide\n\n## Part 1\n");
    // ... so the next run's review reads it with what that run adds.
    const more = agent((dir) => writeFileSync(join(dir, "more.md"), "# More\n"));
    expect((await s.exec(more).execute(await s.ctx())).changedFiles).toEqual([
      "guide.md",
      "more.md",
    ]);
    await s.w.store.close();
  });

  it("in a project's folder, the person's own git with Git for Windows' default puts a file back as ours reads it: the folder's git config says core.autocrlf=false, also a folder made before it did (R-copystuck)", async () => {
    // The person's git is set up as Git for Windows sets it up (core.autocrlf=true), through a
    // global config. Before, it wrote a file it put back with CRLF, which our git (`-c
    // core.autocrlf=false`) read as changed: a cancel's take-back then failed ("its files changed
    // since") and the next snapshot recorded the line endings as a change.
    const s = await setup({ folder: true });
    const windowsGit = join(s.w.root, "git-for-windows.gitconfig");
    writeFileSync(windowsGit, "[core]\n\tautocrlf = true\n");
    const setting = () => s.gitIn(s.workspace, ["config", "--local", "--get", "core.autocrlf"]);
    await s
      .exec(
        agent(
          (dir) => writeFileSync(join(dir, "guide.md"), "# Guide\n\n## Part 1\n"),
          pausedResult(["write part 2"]),
        ),
      )
      .execute(await s.ctx());
    expect(await setting()).toBe("false");
    // A folder made before the fix: the task's next run says it.
    await run(["git", "-C", s.workspace, "config", "--local", "--unset", "core.autocrlf"]);
    expect(await setting()).toBe("");
    const resumed = await s
      .exec(agent((dir) => writeFileSync(join(dir, "faq.md"), "# FAQ\n")))
      .execute(await s.ctx());
    expect(resumed.outcome).toBe("done");
    expect(await setting()).toBe("false");
    // The person changes guide.md and puts it back with their own git: as our git has it.
    writeFileSync(join(s.workspace, "guide.md"), "# my guide\n");
    await run(["git", "-C", s.workspace, "checkout", "--", "guide.md"], {
      env: { ...process.env, GIT_CONFIG_GLOBAL: windowsGit },
    });
    expect(readFileSync(join(s.workspace, "guide.md"), "utf8")).toBe("# Guide\n\n## Part 1\n");
    expect(await s.gitIn(s.workspace, ["diff", "--name-only"])).toBe("");
    await s.w.store.close();
  });
});

/** A run of `exec` that writes with `work` and then never ends, as when the app dies in it. */
async function diesIn(
  exec: (inner: TaskExecutor & { withWorktree: (dir: string) => TaskExecutor }) => PrTaskExecutor,
  ctx: () => Promise<Parameters<TaskExecutor["execute"]>[0]>,
  work: (dir: string) => void,
): Promise<void> {
  let written: () => void = () => undefined;
  const dies = new Promise<void>((r) => {
    written = r;
  });
  const never = async () => {
    written();
    return new Promise<never>(() => undefined);
  };
  void exec({
    execute: never,
    withWorktree: (dir) => ({
      async execute() {
        work(dir);
        return never();
      },
    }),
  }).execute(await ctx());
  await dies;
}

describe("leftovers of wave 7, merge side (leftovers7-merge)", { timeout: 120_000 }, () => {
  type Inner = TaskExecutor & { withWorktree: (dir: string) => TaskExecutor };
  /** A run that does `work` in its folder and ends done (or as `result` says). */
  function agent(
    work: (dir: string) => Promise<void> | void,
    result: Partial<Awaited<ReturnType<TaskExecutor["execute"]>>> = {},
  ): Inner {
    return {
      async execute() {
        return { outcome: "done", summary: "no worktree", costUsdMicro: 0 };
      },
      withWorktree(dir) {
        return {
          async execute() {
            await work(dir);
            return {
              outcome: "done",
              summary: "Wrote it.",
              costUsdMicro: 1000,
              checksPassed: true,
              ...result,
            };
          },
        };
      },
    };
  }

  async function setup() {
    const w = await world();
    const newTask = (title: string) =>
      w.store.task.insert({
        project_id: w.project,
        title,
        outcome: "the file is written",
        acceptance_criteria: ["the file exists"],
        risk_tier: 1,
        status: "in_progress",
        priority: 5,
        depends_on: [],
        budget_usd_micro: 100_000,
        est_cost_usd_micro: 1,
        actual_cost_usd_micro: 0,
        attempt: 0,
        reason: "seed",
      });
    const exec = (inner: Inner, folders = "wt") =>
      new PrTaskExecutor({
        store: w.store,
        clock: w.clock,
        host: w.host,
        inner,
        repoFor: async () => ({
          clone: w.bare,
          repo: { owner: "o", name: "sample" },
          base: "main",
        }),
        worktreeRoot: join(w.root, folders),
        identity,
      });
    const ctx = async (id: string) => {
      const t = await w.store.task.mustGet(id);
      return {
        task: t,
        session: w.session,
        token: w.token,
        budget: w.budget,
        item: { taskId: t.id, title: t.title, specialist: "coder", estimateUsdMicro: 1 },
        signal: new AbortController().signal,
      };
    };
    const lines = async (args: string[]) =>
      (await run(["git", "--git-dir", w.bare, ...args], { allowFailure: true })).stdout
        .split(/\r?\n/)
        .filter(Boolean);
    const onHost = (branch: string) => lines(["ls-tree", "-r", "--name-only", branch]);
    const subjects = (range: string) => lines(["log", "--format=%s", range]);
    const gitIn = (dir: string, args: string[]) =>
      run(["git", "-C", dir, ...args], { allowFailure: true }).then((r) => r.stdout.trim());
    return { w, newTask, exec, ctx, onHost, subjects, gitIn };
  }

  it("two tasks titled 'Write the guide' created a second apart get two branches and two pull requests; the second carries none of the first's commits (R-branch)", async () => {
    const s = await setup();
    const first = await s.newTask("Write the guide");
    await s.w.clock.advance(1000);
    const second = await s.newTask("Write the guide");
    // The cause: a UUIDv7's first 8 characters are its time, the same for 65 s.
    expect(second.id.slice(0, 8)).toBe(first.id.slice(0, 8));
    const a = await s
      .exec(agent((dir) => writeFileSync(join(dir, "guide.md"), "# Guide\n")))
      .execute(await s.ctx(first.id));
    const b = await s
      .exec(agent((dir) => writeFileSync(join(dir, "notes.md"), "# Notes\n")))
      .execute(await s.ctx(second.id));
    expect(a.outcome, a.summary).toBe("in_review");
    expect(b.outcome, b.summary).toBe("in_review");
    expect(b.branch).not.toBe(a.branch);
    expect(b.prUrl).not.toBe(a.prUrl);
    // No id on a person's screen is polish's (C-59); the name still reads as the task's.
    expect(b.branch).toMatch(/^fr\/[0-9a-f]{8}-write-the-guide$/);
    const prs = await s.w.host.listPullRequests({ owner: "o", name: "sample" });
    expect(prs.map((p) => p.head.ref).sort()).toEqual([a.branch, b.branch].sort());
    expect(await s.onHost(b.branch ?? "")).toEqual(["README.md", "notes.md"]);
    expect(await s.subjects(`main..${b.branch}`)).toEqual(["Write the guide"]);
    // The first task's pull request got nothing of the second's.
    expect(await s.onHost(a.branch ?? "")).toEqual(["README.md", "guide.md"]);
    expect(await s.w.host.listPullRequestComments({ owner: "o", name: "sample" }, 1)).toEqual([]);
    await s.w.store.close();
  });

  it("a task whose stored branch is another task's (made before the fix) does not take over that task's pull request (R-branch)", async () => {
    const s = await setup();
    const first = await s.newTask("Write the guide");
    const second = await s.newTask("Write the guide");
    const a = await s
      .exec(agent((dir) => writeFileSync(join(dir, "guide.md"), "# Guide\n")))
      .execute(await s.ctx(first.id));
    expect(a.outcome, a.summary).toBe("in_review");
    // As an older version left it: the second task stored the first one's branch name.
    await s.w.store.task.patch(second.id, { branch: a.branch ?? "" });
    const b = await s
      .exec(agent((dir) => writeFileSync(join(dir, "notes.md"), "# Notes\n")))
      .execute(await s.ctx(second.id));
    expect(b.outcome, b.summary).toBe("in_review");
    expect(b.branch).not.toBe(a.branch);
    expect(b.prUrl).not.toBe(a.prUrl);
    expect((await s.w.store.task.mustGet(second.id)).branch).toBe(b.branch);
    expect(await s.onHost(a.branch ?? "")).toEqual(["README.md", "guide.md"]);
    expect(await s.onHost(b.branch ?? "")).toEqual(["README.md", "notes.md"]);
    expect(await s.w.host.listPullRequestComments({ owner: "o", name: "sample" }, 1)).toEqual([]);
    await s.w.store.close();
  });

  it("a run the app's close or a crash cut short leaves files with no marker; the next run is not refused by git, starts clean and keeps them under the failed ref (R-dirtyworktree, W6-24)", async () => {
    const s = await setup();
    const task = await s.newTask("Write the guide");
    const wt = join(s.w.root, "wt", task.id);
    // The first run writes an untracked file and changes a tracked one, then the app goes away
    // before anything after the run (no work-in-progress commit, no leftovers set aside).
    await expect(
      s
        .exec(
          agent(() => {
            writeFileSync(join(wt, "guide.md"), "half a guide\n");
            writeFileSync(join(wt, "README.md"), "# sample, half edited\n");
            throw new Error("the app was closed");
          }),
        )
        .execute(await s.ctx(task.id)),
    ).rejects.toThrow("the app was closed");
    expect(await s.gitIn(wt, ["status", "--porcelain"])).not.toBe("");
    // Meanwhile main gets a guide.md of its own (someone else's merge).
    const seed = new GitOps({ cwd: join(s.w.root, "seed"), identity });
    writeFileSync(join(s.w.root, "seed", "guide.md"), "main's guide\n");
    await seed.commitAll("main adds guide.md");
    await seed.push("main");
    let saw: { guide: string; readme: string } | null = null;
    const next = await s
      .exec(
        agent((dir) => {
          saw = {
            guide: readFileSync(join(dir, "guide.md"), "utf8"),
            readme: readFileSync(join(dir, "README.md"), "utf8"),
          };
          writeFileSync(join(dir, "notes.md"), "# Notes\n");
        }),
      )
      .execute(await s.ctx(task.id));
    expect(next.outcome, next.summary).toBe("in_review");
    // It started from main as it is now, without the cut-short run's files.
    expect(saw).toEqual({ guide: "main's guide\n", readme: "# sample\n" });
    expect(await s.onHost(next.branch ?? "")).toEqual(["README.md", "guide.md", "notes.md"]);
    expect(next.changedFiles).toEqual(["notes.md"]);
    // The leftovers are kept, not lost: the failed ref holds both files as they were left.
    const failed = `refs/forerunner/failed/${task.id}`;
    expect(await s.gitIn(wt, ["show", `${failed}:guide.md`])).toBe("half a guide");
    expect(await s.gitIn(wt, ["show", `${failed}:README.md`])).toBe("# sample, half edited");
    await s.w.store.close();
  });

  it.each(["kept at the start", "kept by the next run"])(
    "the app dies in the middle of a run: what it had written is the task's work in progress, and the next run goes on from it (the walk of 2026-12-23, %s)",
    async (when) => {
      const s = await setup();
      const task = await s.newTask("Write the guide");
      await diesIn(
        (inner) => s.exec(inner),
        () => s.ctx(task.id),
        (dir) => {
          writeFileSync(join(dir, "guide.md"), "half a guide\n");
          writeFileSync(join(dir, "README.md"), "# sample, edited\n");
        },
      );
      // The next start of the app: nothing of the dead process holds the folder.
      renameSync(join(s.w.root, "wt"), join(s.w.root, "wt2"));
      let saw = "";
      const next = s.exec(
        agent((dir) => {
          saw = readFileSync(join(dir, "guide.md"), "utf8");
          writeFileSync(join(dir, "guide.md"), "a whole guide\n");
        }),
        "wt2",
      );
      if (when === "kept at the start") {
        const row = await s.w.store.task.mustGet(task.id);
        expect(await next.keepCutShortWork(row)).toEqual(["README.md", "guide.md"]);
        expect(await next.keepCutShortWork(row)).toEqual([]);
      }
      const done = await next.execute(await s.ctx(task.id));
      expect(done.outcome, done.summary).toBe("in_review");
      // Before: it was set aside without a word, and the next run wrote it all again.
      expect(saw).toBe("half a guide\n");
      expect(done.changedFiles).toEqual(["README.md", "guide.md"]);
      // What something else leaves there after a run's end (a check's output) is not its work.
      writeFileSync(join(s.w.root, "wt2", task.id, "report.txt"), "written by a check\n");
      expect(await next.keepCutShortWork(await s.w.store.task.mustGet(task.id))).toEqual([]);
      const again = await next.execute(await s.ctx(task.id));
      expect(again.outcome, again.summary).toBe("in_review");
      expect(await s.onHost(again.branch ?? "")).toEqual(["README.md", "guide.md"]);
      await s.w.store.close();
    },
  );

  it("a rebase a crash left half done in the task's worktree is ended before the next run, which updates its pull request (R-dirtyworktree)", async () => {
    const s = await setup();
    const task = await s.newTask("Write the guide");
    const wt = join(s.w.root, "wt", task.id);
    const first = await s
      .exec(agent((dir) => writeFileSync(join(dir, "README.md"), "# sample by the task\n")))
      .execute(await s.ctx(task.id));
    expect(first.outcome, first.summary).toBe("in_review");
    // main changes the same line; the app went away in the middle of the rebase onto it.
    const seed = new GitOps({ cwd: join(s.w.root, "seed"), identity });
    writeFileSync(join(s.w.root, "seed", "README.md"), "# sample by main\n");
    await seed.commitAll("main changes README.md");
    await seed.push("main");
    await s.gitIn(wt, ["fetch", "-q", "origin"]);
    await s.gitIn(wt, ["rebase", "origin/main"]);
    expect(await s.gitIn(wt, ["status"])).toContain("rebase in progress");
    const next = await s
      .exec(agent((dir) => writeFileSync(join(dir, "notes.md"), "# Notes\n")))
      .execute(await s.ctx(task.id));
    // The rebase was ended first, so the run's own rebase onto main names its conflict, in
    // README.md, on the person's conflict card (before: "rebase conflict in " with no file,
    // and the task's commit was lost with the half-done rebase).
    expect(next.outcome).toBe("needs_human");
    expect(next.summary).toBe("rebase conflict in README.md");
    expect(await s.gitIn(wt, ["status"])).not.toContain("rebase in progress");
    const card = (await s.w.store.humanRequest.list({ status: "open" } as never)).find(
      (r) => r.task_id === task.id,
    );
    expect(card?.why).toContain("conflicts with main in README.md");
    // W14-5 (polish-words): the card's title names the task, not its branch (it read "Rebase of
    // fr/e34de89b-write-the-welcome-page-in-index.html onto main conflicts in …"); the steps
    // still name the branch, where the person fetches it.
    expect(card?.why).toMatch(/^"Write the guide" conflicts with main in README\.md;/);
    expect(card?.why).not.toMatch(/fr\/|Rebase of/);
    expect(card?.steps.join(" ")).toMatch(/fr\//);
    await s.w.store.close();
  });

  it("after the repository starts tracking 'Local only/', a reused worktree commits a new file there (R-exclude)", async () => {
    const s = await setup();
    const task = await s.newTask("Write the page");
    const wt = join(s.w.root, "wt", task.id);
    const first = await s
      .exec(agent((dir) => writeFileSync(join(dir, "page.html"), "<h1>page</h1>\n")))
      .execute(await s.ctx(task.id));
    expect(first.outcome, first.summary).toBe("in_review");
    expect(readFileSync(join(wt, ".git", "info", "exclude"), "utf8")).toContain("/Local only/");
    // The repository then tracks a folder of that name: it is the repository's own.
    const seed = new GitOps({ cwd: join(s.w.root, "seed"), identity });
    mkdirSync(join(s.w.root, "seed", "Local only"), { recursive: true });
    writeFileSync(join(s.w.root, "seed", "Local only", "a.txt"), "the repository's\n");
    await seed.commitAll("a folder named Local only");
    await seed.push("main");
    const next = await s
      .exec(
        agent((dir) => {
          mkdirSync(join(dir, "Local only"), { recursive: true });
          writeFileSync(join(dir, "Local only", "b.txt"), "the task's\n");
        }),
      )
      .execute(await s.ctx(task.id));
    expect(next.outcome, next.summary).toBe("in_review");
    expect(await s.onHost(next.branch ?? "")).toContain("Local only/b.txt");
    expect(next.changedFiles).toContain("Local only/b.txt");
    // Forerunner's own line for it is gone; the try folder's stays.
    const exclude = readFileSync(join(wt, ".git", "info", "exclude"), "utf8");
    expect(exclude).not.toContain("/Local only/");
    expect(exclude).toContain("/.forerunner-try/");
    await s.w.store.close();
  });
});

/**
 * Leftovers of waves 12 and 14, merge side (leftovers7-tailmerge, wave 13): a redo from the
 * base that changes nothing, a conflict the person resolved in the task's folder, a paused redo.
 */
describe("leftovers7-tailmerge, wave 13", { timeout: 120_000 }, () => {
  type Inner = TaskExecutor & { withWorktree: (dir: string) => TaskExecutor };
  type Result = Awaited<ReturnType<TaskExecutor["execute"]>>;
  /** A run that does `work` in its folder and ends done (or as `result` says). */
  function agent(work: (dir: string) => Promise<void> | void, result: Partial<Result> = {}): Inner {
    return {
      async execute() {
        return { outcome: "done", summary: "no worktree", costUsdMicro: 0 };
      },
      withWorktree(dir) {
        return {
          async execute() {
            await work(dir);
            return {
              outcome: "done",
              summary: "Wrote it.",
              costUsdMicro: 1000,
              checksPassed: true,
              ...result,
            };
          },
        };
      },
    };
  }

  async function setup() {
    const w = await world();
    const repo = { owner: "o", name: "sample" };
    const task = await w.store.task.insert({
      project_id: w.project,
      title: "Edit the readme",
      outcome: "the readme says what the task says",
      acceptance_criteria: ["the readme is edited"],
      risk_tier: 1,
      status: "in_progress",
      priority: 5,
      depends_on: [],
      budget_usd_micro: 100_000,
      est_cost_usd_micro: 1,
      actual_cost_usd_micro: 0,
      attempt: 0,
      reason: "seed",
    });
    const exec = (inner: Inner, folders = "wt") =>
      new PrTaskExecutor({
        store: w.store,
        clock: w.clock,
        host: w.host,
        inner,
        repoFor: async () => ({ clone: w.bare, repo, base: "main" }),
        worktreeRoot: join(w.root, folders),
        identity,
      });
    const ctx = async () => {
      const t = await w.store.task.mustGet(task.id);
      return {
        task: t,
        session: w.session,
        token: w.token,
        budget: w.budget,
        item: { taskId: t.id, title: t.title, specialist: "coder", estimateUsdMicro: 1 },
        signal: new AbortController().signal,
      };
    };
    const lines = async (args: string[]) =>
      (await run(["git", "--git-dir", w.bare, ...args], { allowFailure: true })).stdout
        .split(/\r?\n/)
        .filter(Boolean);
    const wt = join(w.root, "wt", task.id);
    const gitIn = (args: string[]) =>
      run(["git", "-C", wt, ...args], { allowFailure: true }).then((r) => r.stdout.trim());
    /** main changes README.md on the host (someone else's merge). */
    const mainChangesReadme = async (text: string) => {
      const seed = new GitOps({ cwd: join(w.root, "seed"), identity });
      writeFileSync(join(w.root, "seed", "README.md"), text);
      await seed.commitAll("main changes README.md");
      await seed.push("main");
    };
    /**
     * The task done once (its pull request open), main then changing the same line, and its next
     * run (sent back) stopping at the rebase conflict with the person's card.
     */
    const conflicted = async () => {
      const first = await exec(
        agent((dir) => writeFileSync(join(dir, "README.md"), "# sample by the task\n")),
      ).execute(await ctx());
      expect(first.outcome, first.summary).toBe("in_review");
      await w.store.task.patch(task.id, { branch: first.branch ?? "", pr_url: first.prUrl ?? "" });
      await mainChangesReadme("# sample by main\n");
      const second = await exec(
        agent((dir) => writeFileSync(join(dir, "notes.md"), "# Notes\n")),
      ).execute(await ctx());
      expect(second.outcome, second.summary).toBe("needs_human");
      const card = (await w.store.humanRequest.list({ task_id: task.id } as never)).find(
        (r) => (r.change_card as { key?: string } | null)?.key === "githost:rebase_conflict",
      );
      if (!card) throw new Error("no conflict card");
      const pr = (await w.host.listPullRequests(repo, { state: "all" }))[0];
      if (!pr) throw new Error("no pull request");
      return { first, second, card, branch: first.branch ?? "", pr };
    };
    /** The person's answer as the runtime applies it (`syncPrAnswers`). */
    const answer = async (card: { id: string }, outcome: "resolved" | "dropped") => {
      const open = await w.store.humanRequest.mustGet(card.id);
      const label = outcome === "resolved" ? "I put them together" : "Do the task again";
      expect(open.options).toContain(label);
      const row = await w.store.humanRequest.answer(open.id, open.version, label, w.human);
      await w.store.humanRequest.patch(row.id, {
        change_card: {
          ...((row.change_card ?? {}) as Record<string, unknown>),
          applied_at: w.clock.nowIso(),
          outcome,
        } as never,
      });
    };
    return { w, repo, task, exec, ctx, lines, wt, gitIn, conflicted, answer, mainChangesReadme };
  }

  it("'Do the task again' whose run changes nothing: the task fails as a fresh one with no change does, and its pull request is closed, never emptied to main's head (TM-1)", async () => {
    const s = await setup();
    const { branch, card, pr } = await s.conflicted();
    const held = await s.lines(["log", "--format=%s", `main..${branch}`]);
    expect(held.length).toBeGreaterThan(0);
    await s.answer(card, "dropped");
    // The redo from main does the work again and finds main already says it all.
    const redo = await s
      .exec(agent((dir) => writeFileSync(join(dir, "README.md"), "# sample by main\n")))
      .execute(await s.ctx());
    // Before: no commit, but an open pull request, so main's head was force-pushed to the branch
    // and the task went to review with an empty pull request that the app then offered for Merge.
    expect(redo.outcome, redo.summary).toBe("failed");
    expect(redo.summary).toBe(`The redo from main changed nothing, so #${pr.number} was closed.`);
    expect(redo.prUrl).toBeUndefined();
    const after = await s.w.host.getPullRequest(s.repo, pr.number);
    expect([after.state, after.merged]).toEqual(["closed", false]);
    // The branch on the host is as it was: nothing of it was replaced by main's head.
    expect(await s.lines(["log", "--format=%s", `main..${branch}`])).toEqual(held);
    const said = await s.w.host.listPullRequestComments(s.repo, pr.number);
    // The host marks the agent's own comments; the words are the first line.
    expect(said.map((c) => c.body.split(/\r?\n/)[0])).toEqual([
      "Forerunner did this task again from main and it changed nothing, so this pull request is closed. Its branch is kept.",
    ]);
    await s.w.store.close();
  });

  it("'I put them together' with the rebase still in progress in the task's folder (the card's steps): the person's resolution is kept and goes on to the pull request, never aborted (TM-2)", async () => {
    const s = await setup();
    const { branch, card, pr } = await s.conflicted();
    // The person follows the card in the task's folder: rebases onto main, resolves README.md
    // (and stages it), and answers "I put them together" before `git rebase --continue`.
    await s.gitIn(["fetch", "-q", "origin"]);
    await s.gitIn(["rebase", "origin/main"]);
    expect(await s.gitIn(["status"])).toContain("rebase in progress");
    writeFileSync(join(s.wt, "README.md"), "# sample by main and the task\n");
    await s.gitIn(["add", "README.md"]);
    await s.answer(card, "resolved");
    const next = await s.exec(agent(() => undefined)).execute(await s.ctx());
    // Before: the run's start aborted the rebase (a crash's leftover, it took it for), so the
    // resolution was lost, the rebase onto main conflicted again and a second card was filed.
    expect(next.outcome, next.summary).toBe("in_review");
    expect(next.prUrl).toBe(pr.htmlUrl);
    expect(await s.gitIn(["status"])).not.toContain("rebase in progress");
    expect(await s.lines(["show", `${branch}:README.md`])).toEqual([
      "# sample by main and the task",
    ]);
    expect(await s.lines(["show", `${branch}:notes.md`])).toEqual(["# Notes"]);
    // It sits on main as it is now: the person's rebase, pushed over the old branch.
    expect(await s.lines(["merge-base", "--is-ancestor", "main", branch])).toEqual([]);
    const open = (await s.w.store.humanRequest.list({ task_id: s.task.id } as never)).filter(
      (r) => r.status === "open",
    );
    expect(open).toEqual([]);
    await s.w.store.close();
  });

  it("'I put them together' with the resolution not staged yet, or with conflict markers still in a file: the first goes on, the second asks again and keeps the rebase under way (TM-2)", async () => {
    const s = await setup();
    const { card } = await s.conflicted();
    await s.gitIn(["fetch", "-q", "origin"]);
    await s.gitIn(["rebase", "origin/main"]);
    // Markers still there: the person answered too early.
    await s.answer(card, "resolved");
    const early = await s.exec(agent(() => undefined)).execute(await s.ctx());
    expect(early.outcome, early.summary).toBe("needs_human");
    expect(early.summary).toBe("rebase conflict in README.md");
    expect(await s.gitIn(["status"])).toContain("rebase in progress");
    const again = (await s.w.store.humanRequest.list({ task_id: s.task.id } as never)).filter(
      (r) => r.status === "open",
    );
    expect(again).toHaveLength(1);
    expect(again[0]?.why).toContain("still conflicts with main in README.md");
    // The person removes the markers (without staging) and answers again: it goes on.
    writeFileSync(join(s.wt, "README.md"), "# sample, resolved\n");
    await s.answer(again[0] as { id: string }, "resolved");
    const next = await s.exec(agent(() => undefined)).execute(await s.ctx());
    expect(next.outcome, next.summary).toBe("in_review");
    expect(await s.lines(["show", `${next.branch}:README.md`])).toEqual(["# sample, resolved"]);
    await s.w.store.close();
  });

  it("the app dies in a redo from main: the next run goes on from what the redo had written, not from main again (the walk of 2026-12-23)", async () => {
    const s = await setup();
    const { card } = await s.conflicted();
    await s.answer(card, "dropped");
    await diesIn(
      (inner) => s.exec(inner),
      () => s.ctx(),
      (dir) => writeFileSync(join(dir, "README.md"), "# sample by the redo, half\n"),
    );
    renameSync(join(s.w.root, "wt"), join(s.w.root, "wt2"));
    let saw = "";
    const next = s.exec(
      agent((dir) => {
        saw = readFileSync(join(dir, "README.md"), "utf8");
        writeFileSync(join(dir, "README.md"), "# sample by the redo\n");
      }),
      "wt2",
    );
    expect(await next.keepCutShortWork(await s.w.store.task.mustGet(s.task.id))).toEqual([
      "README.md",
    ]);
    const done = await next.execute(await s.ctx());
    expect(done.outcome, done.summary).toBe("in_review");
    expect(saw).toBe("# sample by the redo, half\n");
    await s.w.store.close();
  });

  it("a redo from main whose run pauses before review: the next run continues the work done since the redo, and the pull request never gets the old conflicting commits (TM-3)", async () => {
    const s = await setup();
    const { branch, card, pr } = await s.conflicted();
    const old = await s.lines(["log", "--format=%H", `main..${branch}`]);
    await s.answer(card, "dropped");
    // The redo's run does part of the work and stops at its budget.
    const paused = await s
      .exec(
        agent((dir) => writeFileSync(join(dir, "README.md"), "# sample, redone\n"), {
          outcome: "paused",
          summary: "Where I stopped: the readme.\nLeft to do: the notes.",
        }),
      )
      .execute(await s.ctx());
    expect(paused.outcome).toBe("paused");
    // Continue: the next run finishes it.
    let saw = "";
    const next = await s
      .exec(
        agent((dir) => {
          saw = readFileSync(join(dir, "README.md"), "utf8");
          writeFileSync(join(dir, "notes.md"), "# Notes, redone\n");
        }),
      )
      .execute(await s.ctx());
    // Before: the drop was still unused, so the next run started from main again and the
    // paused run's README.md was gone.
    expect(saw).toBe("# sample, redone\n");
    expect(next.outcome, next.summary).toBe("in_review");
    expect(next.prUrl).toBe(pr.htmlUrl);
    expect(await s.lines(["show", `${branch}:README.md`])).toEqual(["# sample, redone"]);
    expect(await s.lines(["show", `${branch}:notes.md`])).toEqual(["# Notes, redone"]);
    // Only the redo's commits on main: none of the old conflicting branch's.
    const now = await s.lines(["log", "--format=%H", `main..${branch}`]);
    expect(now.filter((sha) => old.includes(sha))).toEqual([]);
    expect(await s.lines(["log", "--format=%s", `main..${branch}`])).toEqual([
      "Edit the readme",
      "Work in progress: Edit the readme (paused at its budget)",
    ]);
    await s.w.store.close();
  });

  it("a run that continues a paused task's work and adds nothing more goes to review with that work, never 'no changes' (TM-1's sibling)", async () => {
    const s = await setup();
    const paused = await s
      .exec(
        agent((dir) => writeFileSync(join(dir, "README.md"), "# sample by the task\n"), {
          outcome: "paused",
          summary: "Where I stopped: the readme is written.\nLeft to do: nothing.",
        }),
      )
      .execute(await s.ctx());
    expect(paused.outcome).toBe("paused");
    const next = await s.exec(agent(() => undefined)).execute(await s.ctx());
    // Before: the run committed nothing and had no pull request, so it failed with "no changes
    // were made" although its branch held the paused run's work.
    expect(next.outcome, next.summary).toBe("in_review");
    expect(next.changedFiles).toEqual(["README.md"]);
    expect(await s.lines(["show", `${next.branch}:README.md`])).toEqual(["# sample by the task"]);
    await s.w.store.close();
  });

  it("a run that resumes an open pull request whose change main already has (the Tasks tab's Redo, a rework): the task fails in one sentence and the pull request is closed, never emptied to main's head (TM-1's sibling, fix-up)", async () => {
    const s = await setup();
    const first = await s
      .exec(agent((dir) => writeFileSync(join(dir, "README.md"), "# sample by the task\n")))
      .execute(await s.ctx());
    expect(first.outcome, first.summary).toBe("in_review");
    const branch = first.branch ?? "";
    await s.w.store.task.patch(s.task.id, { branch, pr_url: first.prUrl ?? "" });
    const held = await s.lines(["rev-parse", branch]);
    // Someone else makes the same change on main.
    await s.mainChangesReadme("# sample by the task\n");
    // The next run resumes the open pull request's branch and writes the same line again.
    const redo = await s
      .exec(agent((dir) => writeFileSync(join(dir, "README.md"), "# sample by the task\n")))
      .execute(await s.ctx());
    const pr = (await s.w.host.listPullRequests(s.repo, { state: "all" }))[0];
    if (!pr) throw new Error("no pull request");
    // Before: the check for "no change" ran before the branch was brought up to date; the
    // rebase onto main then dropped the commit main already had, main's head was force-pushed
    // to the branch, and the empty pull request went to review and then to Merge.
    expect(redo.outcome, redo.summary).toBe("failed");
    expect(redo.summary).toBe(
      `#${pr.number} no longer changes anything on main, so it was closed.`,
    );
    expect(redo.prUrl).toBeUndefined();
    const after = await s.w.host.getPullRequest(s.repo, pr.number);
    expect([after.state, after.merged]).toEqual(["closed", false]);
    // The branch on the host is as it was, not main's head.
    expect(await s.lines(["rev-parse", branch])).toEqual(held);
    const said = await s.w.host.listPullRequestComments(s.repo, pr.number);
    expect(said.map((c) => c.body.split(/\r?\n/)[0])).toEqual([
      "This task's work no longer changes anything on main, so this pull request is closed. Its branch is kept.",
    ]);
    await s.w.store.close();
  });

  it("a fresh task whose change main already has when it is pushed: it fails in one sentence and opens no pull request (TM-1's sibling, fix-up)", async () => {
    const s = await setup();
    const fresh = await s
      .exec(
        agent(async (dir) => {
          writeFileSync(join(dir, "README.md"), "# sample by the task\n");
          // Meanwhile someone else makes the same change on main.
          await s.mainChangesReadme("# sample by the task\n");
        }),
      )
      .execute(await s.ctx());
    // Before: the branch was pushed as main's head and the pull request call failed on it.
    expect(fresh.outcome, fresh.summary).toBe("failed");
    expect(fresh.summary).toBe("The main branch already has this change.");
    expect(await s.w.host.listPullRequests(s.repo, { state: "all" })).toEqual([]);
    await s.w.store.close();
  });

  it("'I put them together' after a resolution that keeps main's side only: the task fails in one sentence and the pull request is closed, never emptied to main's head (TM-1's sibling in TM-2's path, fix-up)", async () => {
    const s = await setup();
    const first = await s
      .exec(agent((dir) => writeFileSync(join(dir, "README.md"), "# sample by the task\n")))
      .execute(await s.ctx());
    expect(first.outcome, first.summary).toBe("in_review");
    const branch = first.branch ?? "";
    await s.w.store.task.patch(s.task.id, { branch, pr_url: first.prUrl ?? "" });
    await s.mainChangesReadme("# sample by main\n");
    // Sent back; the run adds nothing and its rebase onto main conflicts: the person's card.
    const second = await s.exec(agent(() => undefined)).execute(await s.ctx());
    expect(second.outcome, second.summary).toBe("needs_human");
    const card = (await s.w.store.humanRequest.list({ task_id: s.task.id } as never)).find(
      (r) => (r.change_card as { key?: string } | null)?.key === "githost:rebase_conflict",
    );
    if (!card) throw new Error("no conflict card");
    const held = await s.lines(["rev-parse", branch]);
    // The person resolves it in the task's folder by keeping main's README.md.
    await s.gitIn(["fetch", "-q", "origin"]);
    await s.gitIn(["rebase", "origin/main"]);
    await s.gitIn(["checkout", "--ours", "README.md"]);
    await s.gitIn(["add", "README.md"]);
    await s.answer(card, "resolved");
    const next = await s.exec(agent(() => undefined)).execute(await s.ctx());
    const pr = (await s.w.host.listPullRequests(s.repo, { state: "all" }))[0];
    if (!pr) throw new Error("no pull request");
    // Before: the resolved branch (main's head) was force-pushed and went to review empty.
    expect(next.outcome, next.summary).toBe("failed");
    expect(next.summary).toBe(
      `#${pr.number} no longer changes anything on main, so it was closed.`,
    );
    expect((await s.w.host.getPullRequest(s.repo, pr.number)).state).toBe("closed");
    expect(await s.lines(["rev-parse", branch])).toEqual(held);
    // The answer was used: no card is open, and no rebase is left under way.
    const open = (await s.w.store.humanRequest.list({ task_id: s.task.id } as never)).filter(
      (r) => r.status === "open",
    );
    expect(open).toEqual([]);
    expect(await s.gitIn(["status"])).not.toContain("rebase in progress");
    await s.w.store.close();
  });
});

describe("w15-merge, wave 15", { timeout: 120_000 }, () => {
  /** The task done once (its pull request open), main changing the same line, the next run's card. */
  async function conflictWithOpenPr() {
    const w = await world();
    const repo = { owner: "o", name: "sample" };
    const task = await w.store.task.insert({
      project_id: w.project,
      title: "Edit the readme",
      outcome: "the readme says what the task says",
      acceptance_criteria: ["the readme is edited"],
      risk_tier: 1,
      status: "in_progress",
      priority: 5,
      depends_on: [],
      budget_usd_micro: 100_000,
      est_cost_usd_micro: 1,
      actual_cost_usd_micro: 0,
      attempt: 0,
      reason: "seed",
    });
    const writes = (
      file: string,
      text: string,
    ): TaskExecutor & {
      withWorktree: (dir: string) => TaskExecutor;
    } => ({
      async execute() {
        return { outcome: "done", summary: "no worktree", costUsdMicro: 0 };
      },
      withWorktree: (dir) => ({
        async execute() {
          writeFileSync(join(dir, file), text);
          return { outcome: "done", summary: "Wrote it.", costUsdMicro: 1000, checksPassed: true };
        },
      }),
    });
    const exec = (inner: ReturnType<typeof writes>) =>
      new PrTaskExecutor({
        store: w.store,
        clock: w.clock,
        host: w.host,
        inner,
        repoFor: async () => ({ clone: w.bare, repo, base: "main" }),
        worktreeRoot: join(w.root, "wt"),
        identity,
      });
    const ctx = async () => {
      const t = await w.store.task.mustGet(task.id);
      return {
        task: t,
        session: w.session,
        token: w.token,
        budget: w.budget,
        item: { taskId: t.id, title: t.title, specialist: "coder", estimateUsdMicro: 1 },
        signal: new AbortController().signal,
      };
    };
    const first = await exec(writes("README.md", "# sample by the task\n")).execute(await ctx());
    expect(first.outcome, first.summary).toBe("in_review");
    await w.store.task.patch(task.id, { branch: first.branch ?? "", pr_url: first.prUrl ?? "" });
    const seed = new GitOps({ cwd: join(w.root, "seed"), identity });
    writeFileSync(join(w.root, "seed", "README.md"), "# sample by main\n");
    await seed.commitAll("main changes README.md");
    await seed.push("main");
    const second = await exec(writes("notes.md", "# Notes\n")).execute(await ctx());
    expect(second.outcome, second.summary).toBe("needs_human");
    const card = (await w.store.humanRequest.list({ task_id: task.id } as never)).find(
      (r) => (r.change_card as { key?: string } | null)?.key === "githost:rebase_conflict",
    );
    if (!card) throw new Error("no conflict card");
    const pr = (await w.host.listPullRequests(repo, { state: "open" }))[0];
    if (!pr) throw new Error("no pull request");
    return { w, task, card, pr };
  }

  it("the rebase-conflict card with a pull request open says its last step updates it, and its title is a whole sentence of at most 80 characters (W15-06)", async () => {
    const { w, task, card, pr } = await conflictWithOpenPr();
    // Before: "… and opens the pull request" for one that was open (live check 2, F6).
    expect(card.steps.at(-1)).toBe(
      `Answer "I put them together": the agent checks the branch against main and updates #${pr.number}`,
    );
    const [view] = await requestViews(w.store, [card]);
    expect(view?.title).toBe(`"${task.title}" and newer work change the same lines`);
    expect((view?.title ?? "").length).toBeLessThanOrEqual(80);
    expect(view?.body).toBe(
      "Somebody changed the same lines in README.md on GitHub meanwhile, and the agent could not put the two together. Nothing was overwritten.",
    );
    // Both versions are shown, before the steps (ADR 0137).
    const details = view?.details ?? [];
    expect(details[0]).toBe('"-" is the version on GitHub, "+" is this task\'s:');
    expect(details.some((l) => /^-\S/.test(l)) && details.some((l) => /^\+\S/.test(l))).toBe(true);
    expect(details.slice(-card.steps.length)).toEqual(card.steps);
    expect(view?.choices?.map((c) => [c.label, c.explain])).toEqual([
      // d1109-starts-engine (S-9): an answer prepares the task and says what happens next.
      [
        "Do the task again",
        "The agent does it again on top of the newer work, which stays as it is; it runs at your next Start.",
      ],
      [
        "I put them together",
        `For when you brought both versions together on GitHub or in the task's folder (Details say how). Checks it and updates #${pr.number}; it runs at your next Start.`,
      ],
      ["Cancel the task", "Cancels the task; nothing more runs for it."],
    ]);
    await w.store.close();
  });

  // d1109-starts-engine (S-2, ADR 0118): each prepares the task (the next Start runs it) and says
  // so on the card's Done line; Cancel prepares nothing.
  it("'I put them together' and 'Do the task again' each prepare the task and say so on the card's Done line; Cancel prepares nothing (W15-06)", async () => {
    for (const [index, label, outcome, done] of [
      [
        1,
        "I put them together",
        "resolved",
        '"Edit the readme" goes on with what you put together: it runs at your next Start.',
      ],
      [
        0,
        "Do the task again",
        "dropped",
        '"Edit the readme" is done again on top of the newer work: it runs at your next Start.',
      ],
      [2, "Cancel the task", "cancelled", '"Edit the readme" was cancelled.'],
    ] as const) {
      const { w, task, card } = await conflictWithOpenPr();
      const t = await w.store.task.mustGet(task.id);
      await w.store.task.transition(t.id, t.version, "needs_human", "conflict", {
        agentId: w.session.agent_id,
      });
      // W15B-08 (validation rule 1): answered with the option the Inbox shows, never a label
      // the test types.
      const [shown] = await requestViews(w.store, [card]);
      const option = shown?.options[index] ?? "";
      expect(option, label).toBe(label);
      await w.store.humanRequest.answer(card.id, card.version, option, w.human);
      const starts: unknown[] = [];
      await syncPrAnswers({
        store: w.store,
        clock: w.clock,
        humanId: w.human,
        agentId: w.session.agent_id,
        prepare: async (req) => {
          starts.push(req);
          return { outcome: "waits_start", line: "Ready: it runs at your next Start." };
        },
      });
      const row = await w.store.humanRequest.mustGet(card.id);
      expect(row.change_card, label).toMatchObject({ outcome });
      expect(starts, label).toHaveLength(outcome === "cancelled" ? 0 : 1);
      if (outcome !== "cancelled")
        expect((row.change_card as { start?: string }).start, label).toBe("waits_start");
      const [view] = await requestViews(w.store, [row]);
      // Before: the bare echo, 'You answered "I put them together".'
      expect(view?.outcome, label).toBe(done);
      await w.store.close();
    }
  });

  it("the pull request body and the comment of a later run name the task and the session in words; the ids code reads are in the hidden mark, which openedForAnotherTask reads, as it reads the old visible line (W15-08)", async () => {
    const { w, task, pr } = await conflictWithOpenPr();
    const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
    const visible = (s: string) => s.replace(/<!--[\s\S]*?-->/g, "");
    const body = (await w.host.getPullRequest({ owner: "o", name: "sample" }, pr.number)).body;
    expect(body).toContain("Opened by Forerunner in the session started 2026-03-03 08:00 UTC.");
    expect(visible(body)).not.toMatch(uuid);
    expect(visible(body)).not.toContain(task.id);
    expect(readForerunnerMarker(body)).toEqual({
      project: w.project,
      task: task.id,
      session: w.session.id,
    });
    expect(openedForAnotherTask({ body }, task.id)).toBe(false);
    expect(openedForAnotherTask({ body }, "0196f1f2-8a7b-7c3d-9e4f-0a1b2c3d4e5f")).toBe(true);
    // A pull request an earlier version opened: its visible line still names its task.
    const old =
      "Work.\n\nTask 0196f1f2-8a7b-7c3d-9e4f-0a1b2c3d4e5f, session s-1. Opened by Forerunner.";
    expect(openedForAnotherTask({ body: old }, task.id)).toBe(true);
    expect(openedForAnotherTask({ body: old }, "0196f1f2-8a7b-7c3d-9e4f-0a1b2c3d4e5f")).toBe(false);
    for (const c of await w.host.listPullRequestComments({ owner: "o", name: "sample" }, pr.number))
      expect(visible(c.body)).not.toMatch(uuid);
    await w.store.close();
  });

  it("a branch emptied of the task's own change says so in one sentence each, with no comma splice and no number twice (W15-64)", () => {
    expect(emptiedSentence(4, "redone")).toBe(
      "The redo from main changed nothing, so #4 was closed.",
    );
    expect(emptiedSentence(4, "empty")).toBe(
      "The last run changed nothing and #4 held no change, so it was closed.",
    );
    expect(emptiedSentence(4, "up_to_date")).toBe(
      "#4 no longer changes anything on main, so it was closed.",
    );
    expect(emptiedSentence(null, "up_to_date")).toBe("The main branch already has this change.");
    for (const s of [
      emptiedSentence(4, "redone"),
      emptiedSentence(4, "empty"),
      emptiedSentence(4, "up_to_date"),
      emptiedSentence(null, "up_to_date"),
    ]) {
      expect(s.length).toBeLessThanOrEqual(100);
      expect(s[0]).toBe(s[0]?.toUpperCase());
      expect(s.match(/#4/g)?.length ?? 0).toBeLessThanOrEqual(1);
    }
  });
});

describe("w15-merge, wave 15: folders made before the line-endings pin (W15-11)", {
  timeout: 120_000,
}, () => {
  it("a task folder made before the clone pinned core.autocrlf says core.autocrlf=false after its next run", async () => {
    const { w, task } = await (async () => {
      const w = await world();
      const task = await w.store.task.insert({
        project_id: w.project,
        title: "Edit the readme",
        outcome: "the readme says hello",
        acceptance_criteria: ["hello"],
        risk_tier: 1,
        status: "in_progress",
        priority: 5,
        depends_on: [],
        budget_usd_micro: 100_000,
        est_cost_usd_micro: 1,
        actual_cost_usd_micro: 0,
        attempt: 0,
        reason: "seed",
      });
      return { w, task };
    })();
    const exec = (text: string) =>
      new PrTaskExecutor({
        store: w.store,
        clock: w.clock,
        host: w.host,
        inner: {
          async execute() {
            return { outcome: "done", summary: "no worktree", costUsdMicro: 0 };
          },
          withWorktree: (dir: string) => ({
            async execute() {
              writeFileSync(join(dir, "README.md"), text);
              return { outcome: "done", summary: "Wrote it.", costUsdMicro: 1, checksPassed: true };
            },
          }),
        } as TaskExecutor & { withWorktree: (dir: string) => TaskExecutor },
        repoFor: async () => ({
          clone: w.bare,
          repo: { owner: "o", name: "sample" },
          base: "main",
        }),
        worktreeRoot: join(w.root, "wt"),
        identity,
      });
    const ctx = async () => {
      const t = await w.store.task.mustGet(task.id);
      return {
        task: t,
        session: w.session,
        token: w.token,
        budget: w.budget,
        item: { taskId: t.id, title: t.title, specialist: "coder", estimateUsdMicro: 1 },
        signal: new AbortController().signal,
      };
    };
    const first = await exec("# sample\nhello\n").execute(await ctx());
    expect(first.outcome, first.summary).toBe("in_review");
    await w.store.task.patch(task.id, { branch: first.branch ?? "", pr_url: first.prUrl ?? "" });
    const wt = join(w.root, "wt", task.id);
    // As a folder cloned before 29e0c81 is: no core.autocrlf of its own.
    await run(["git", "-C", wt, "config", "--local", "--unset-all", "core.autocrlf"]);
    const config = async () =>
      (
        await run(["git", "-C", wt, "config", "--local", "--get", "core.autocrlf"], {
          allowFailure: true,
        })
      ).stdout.trim();
    expect(await config()).toBe("");
    await exec("# sample\nhello again\n").execute(await ctx());
    expect(await config()).toBe("false");
    await w.store.close();
  });
});

describe("w15-review, wave 15", { timeout: 120_000 }, () => {
  it("W15-27: prepareReview puts a repository task's worktree back on its branch, runs nothing and pushes nothing; with no worktree the specialist runs again", async () => {
    const w = await world();
    const task = await w.store.task.insert({
      project_id: w.project,
      title: "Add health endpoint",
      outcome: "GET /health works",
      acceptance_criteria: ["returns 200"],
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
    let runs = 0;
    const inner = innerWriting({ "health.ts": "export const ok = true;\n" });
    const exec = new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner: {
        ...inner,
        withWorktree: (dir) => {
          const i = inner.withWorktree(dir);
          return {
            execute: async (c) => {
              runs++;
              return i.execute(c);
            },
          };
        },
      },
      repoFor: async () => ({ clone: w.bare, repo: { owner: "o", name: "sample" }, base: "main" }),
      worktreeRoot: join(w.root, "wt"),
      identity,
    });
    // Nothing ran yet: there is no worktree to review in.
    expect(await exec.prepareReview(task)).toBeNull();
    const res = await exec.execute({
      task,
      session: w.session,
      token: w.token,
      budget: w.budget,
      item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
      signal: new AbortController().signal,
    });
    expect(runs).toBe(1);
    const dir = join(w.root, "wt", task.id);
    const git = new GitOps({ cwd: dir, identity });
    const head = await git.headSha();
    // Someone left the worktree on main: the review puts it back on the task's branch.
    await git.checkout("main");
    const after = await w.store.task.mustGet(task.id);
    expect(await exec.prepareReview(after)).toEqual({ worktree: dir });
    expect(await git.currentBranch()).toBe(res.branch);
    expect(await git.headSha()).toBe(head);
    expect(readFileSync(join(dir, "health.ts"), "utf8")).toBe("export const ok = true;\n");
    // Nothing ran and nothing new reached the host.
    expect(runs).toBe(1);
    expect(await w.host.listPullRequests({ owner: "o", name: "sample" })).toHaveLength(1);
  });
});

describe("w15-tail, wave 15 run B: what resetting a task's branch would drop (W15B-01, review of fix/w15-tail)", {
  timeout: 120_000,
}, () => {
  /**
   * A task's folder cloned from a host repository with main and a pushed dependency branch, git
   * as Forerunner (`git`) and as the person (`person`, their own name) in the same folder.
   */
  async function taskFolder() {
    const root = mkdtempSync(join(tmpdir(), "fr-at-risk-"));
    const bare = join(root, "host.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const seedDir = join(root, "seed");
    const seed = new GitOps({ cwd: seedDir, identity });
    await seed.clone(bare);
    writeFileSync(join(seedDir, "README.md"), "# sample\n");
    await seed.commitAll("seed");
    await seed.push("main");
    await seed.createBranch("dep", "main");
    writeFileSync(join(seedDir, "dep.txt"), "the work it builds on\n");
    await seed.commitAll("Dependency");
    await seed.push("dep");
    await seed.checkout("main");
    const dir = join(root, "wt");
    const git = new GitOps({ cwd: dir, identity });
    await git.clone(bare);
    const person = new GitOps({ cwd: dir, identity: { name: "Pat", email: "pat@example.test" } });
    const write = async (as: GitOps, file: string, text: string, message: string) => {
      writeFileSync(join(dir, file), text);
      return (await as.commitAll(message)).sha;
    };
    const raw = (...args: string[]) => run(["git", "-C", dir, ...args]);
    return { seed, seedDir, dir, git, person, write, raw };
  }

  it("a fresh folder and a task branch at main hold nothing; a commit of the person's on the task branch is at risk, and no longer once it is kept on another branch", async () => {
    const f = await taskFolder();
    expect(await personsCommitAtRisk(f.git, "fr/t")).toBe(false);
    await f.git.createBranch("fr/t", "origin/main");
    expect(await personsCommitAtRisk(f.git, "fr/t")).toBe(false);
    await f.write(f.person, "mine.txt", "my notes\n", "My notes");
    expect(await personsCommitAtRisk(f.git, "fr/t")).toBe(true);
    await f.raw("branch", "keep-mine");
    expect(await personsCommitAtRisk(f.git, "fr/t")).toBe(false);
  });

  it("Forerunner's own task commit whose push did not go through and its work in progress are not the person's; a commit of the person's on top of them is", async () => {
    const f = await taskFolder();
    await f.git.createBranch("fr/t", "origin/main");
    const own = await f.write(f.git, "page.html", "<h1>page</h1>\n", "Write the page");
    await f.git.setRef(RUN_UNPUSHED_REF, own);
    expect(await personsCommitAtRisk(f.git, "fr/t")).toBe(false);
    await f.write(f.git, "page.html", "<h1>more</h1>\n", `${WIP_SUBJECT}Write the page`);
    expect(await personsCommitAtRisk(f.git, "fr/t")).toBe(false);
    await f.write(f.person, "mine.txt", "my notes\n", "My notes");
    expect(await personsCommitAtRisk(f.git, "fr/t")).toBe(true);
  });

  it("a merge of the work a task builds on that adds nothing (Forerunner's, left on no branch) is not the person's; a merge that holds a change of its own is", async () => {
    const f = await taskFolder();
    await f.git.checkout("origin/main");
    const merged = await f.git.mergeFrom("origin/dep", 'Build on "Dependency" (pull request #1)', {
      noFastForward: true,
    });
    expect(merged.ok).toBe(true);
    expect(await f.git.mergeAddsNothing("HEAD")).toBe(true);
    // On no branch: the folder's HEAD is what a `checkout -B` would leave behind.
    expect(await f.git.currentBranch()).toBe("HEAD");
    expect(await personsCommitAtRisk(f.git, "fr/t")).toBe(false);
    writeFileSync(join(f.dir, "mine.txt"), "my notes\n");
    await f.raw("add", "mine.txt");
    await f.raw(
      "-c",
      "user.name=Pat",
      "-c",
      "user.email=pat@example.test",
      "commit",
      "-q",
      "--amend",
      "--no-edit",
    );
    expect(await f.git.mergeAddsNothing("HEAD")).toBe(false);
    expect(await personsCommitAtRisk(f.git, "fr/t")).toBe(true);
  });

  it("a commit GitHub had before the person rewrote the branch there is not at risk; the folder's HEAD on another branch keeps its own commits", async () => {
    const f = await taskFolder();
    await f.seed.createBranch("fr/t", "origin/main");
    writeFileSync(join(f.seedDir, "page.html"), "<h1>page</h1>\n");
    await f.seed.commitAll("Write the page");
    await f.seed.push("fr/t");
    await f.git.fetch();
    await f.git.createBranch("fr/t", "origin/fr/t");
    // The person rewrites the branch on GitHub (a rebase there, a force-push from elsewhere).
    await run([
      "git",
      "-C",
      f.seedDir,
      "-c",
      "user.name=Pat",
      "-c",
      "user.email=pat@example.test",
      "commit",
      "-q",
      "--amend",
      "-m",
      "Write the page, reworded",
    ]);
    await f.seed.push("fr/t", { force: true, defaultBranch: "main" });
    await f.git.fetch();
    expect(await f.git.isAncestor("refs/heads/fr/t", "origin/fr/t")).toBe(false);
    expect(await personsCommitAtRisk(f.git, "fr/t")).toBe(false);
    // The folder's HEAD on a branch of the person's: resetting fr/t leaves that branch alone.
    await f.git.createBranch("notes", "origin/main");
    await f.write(f.person, "notes.md", "notes\n", "My notes");
    expect(await personsCommitAtRisk(f.git, "fr/t")).toBe(false);
  });

  it("a commit of the person's on no branch past Forerunner's rebuild that a stop cut short holds the next run: the rebuild is not put back over it, nothing runs", async () => {
    // Review of fix/w15-tail (non-blocking): the hold put the unpushed rebuild back first with
    // `checkout -B`, which moved a HEAD on no branch away from the person's commit; the hold then
    // found nothing at risk, the run went on, and the commit was on no branch.
    const w = await world();
    const task = await w.store.task.insert({
      project_id: w.project,
      title: "Add health endpoint",
      outcome: "GET /health works",
      acceptance_criteria: ["returns 200"],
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
    let runs = 0;
    const inner = innerWriting({ "health.ts": "export const ok = true;\n" });
    const exec = new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner: {
        ...inner,
        withWorktree: (dir) => {
          const i = inner.withWorktree(dir);
          return {
            execute: async (c) => {
              runs++;
              return i.execute(c);
            },
          };
        },
      },
      repoFor: async () => ({ clone: w.bare, repo: { owner: "o", name: "sample" }, base: "main" }),
      worktreeRoot: join(w.root, "wt"),
      identity,
    });
    const ctx = (t: typeof task) => ({
      task: t,
      session: w.session,
      token: w.token,
      budget: w.budget,
      item: { taskId: t.id, title: t.title, specialist: "coder", estimateUsdMicro: 1 },
      signal: new AbortController().signal,
    });
    expect((await exec.execute(ctx(task))).outcome).toBe("in_review");
    const dir = join(w.root, "wt", task.id);
    const git = new GitOps({ cwd: dir, identity });
    // Forerunner's rebuild of the branch, made in the folder and cut short before its push.
    writeFileSync(join(dir, "rebuilt.txt"), "rebuilt\n");
    const rebuilt = (await git.commitAll("Add health endpoint")).sha;
    await git.setRef(REBUILD_PENDING_REF, rebuilt);
    // The person goes on from it on no branch and commits.
    await run(["git", "-C", dir, "checkout", "-q", "--detach"]);
    writeFileSync(join(dir, "mine.txt"), "my notes\n");
    const person = new GitOps({ cwd: dir, identity: { name: "Pat", email: "pat@example.test" } });
    const mine = (await person.commitAll("My notes")).sha;
    const again = await exec.execute(ctx(await w.store.task.mustGet(task.id)));
    expect(again.outcome).toBe("needs_human");
    expect(again.summary).toBe(HELD_FOR_COMMIT_RESUME);
    expect(again.costUsdMicro).toBe(0);
    expect(runs).toBe(1);
    expect(await git.headSha()).toBe(mine);
    await w.store.close();
  });
});

describe("w15-words, wave 15 run B", { timeout: 120_000 }, () => {
  it("W15B-13: what Forerunner writes on GitHub for a task names it, never by its id", async () => {
    const w = await world();
    const task = await w.store.task.insert({
      project_id: w.project,
      title: "Add health endpoint",
      outcome: "GET /health works",
      acceptance_criteria: ["returns 200"],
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
    const exec = new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner: innerWriting({ "health.ts": "export const ok = true;\n" }),
      repoFor: async () => ({ clone: w.bare, repo: { owner: "o", name: "sample" }, base: "main" }),
      worktreeRoot: join(w.root, "wt"),
      identity,
    });
    const res = await exec.execute({
      task,
      session: w.session,
      token: w.token,
      budget: w.budget,
      item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
      signal: new AbortController().signal,
    });
    expect(res.outcome).toBe("in_review");
    // The task's commit as GitHub shows it: its title, then the report (before: "Task <uuid>.").
    const body = (
      await run(["git", "--git-dir", w.bare, "log", "-1", "--format=%B", res.branch ?? ""])
    ).stdout;
    expect(body.startsWith("Add health endpoint\n")).toBe(true);
    expect(body).not.toContain(task.id);
    // The work-in-progress commit of a paused run, which is pushed with the branch.
    const wip = workInProgressMessage(task, {
      outcome: "paused",
      budgetStop: { source: "task_budget", capUsdMicro: 400_000 } as never,
      handoff: {
        stopped: "health.ts has the route",
        leftToDo: ["add the test"],
        stoppedBy: "wrap_up",
      },
    } as never);
    expect(wip).not.toContain(task.id);
    expect(wip).not.toMatch(/\bTask [0-9a-f-]{8,}/);
    expect(wip.split("\n\n").at(-1)).toBe("Left to do:\n- add the test");
  });
});

describe("l4-github-carried, run L4", { timeout: 120_000 }, () => {
  // L4e-left-2: a task's branch kept the dots of its title, so "Update yarn.lock" gave
  // fr/<8>-update-yarn.lock (a component ending ".lock") and "Wait... what" gave
  // fr/<8>-wait...-what (".."); git refuses both, and the task's push failed. The branch now
  // turns dots into dashes, as the scaffold's and the plan's docs branches do (one helper).
  for (const [title, slug] of [
    ["Update yarn.lock", "update-yarn-lock"],
    ["Wait... what", "wait--what"],
  ] as const)
    it(`a task titled "${title}" pushes its branch and opens its pull request (L4e-left-2)`, async () => {
      const w = await world();
      const task = await w.store.task.insert({
        project_id: w.project,
        title,
        outcome: "o",
        acceptance_criteria: ["works"],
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
      const exec = new PrTaskExecutor({
        store: w.store,
        clock: w.clock,
        host: w.host,
        inner: innerWriting({ "notes.txt": "one line\n" }),
        repoFor: async () => ({
          clone: w.bare,
          repo: { owner: "o", name: "sample" },
          base: "main",
        }),
        worktreeRoot: join(w.root, "wt"),
        identity,
      });
      const res = await exec.execute({
        task,
        session: w.session,
        token: w.token,
        budget: w.budget,
        item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
        signal: new AbortController().signal,
      });
      expect(res.summary).not.toMatch(/could not|refused|failed/i);
      expect(res.outcome).toBe("in_review");
      expect(res.branch).toMatch(new RegExp(`^fr/[0-9a-f]{8}-${slug}$`));
      expect(taskBranchName(task)).toBe(res.branch);
      const ok = await run(["git", "check-ref-format", "--branch", res.branch ?? ""]);
      expect(ok.code).toBe(0);
      // The branch is on the remote with the file, and one pull request is open on it.
      const heads = (await run(["git", "--git-dir", w.bare, "branch", "--list", res.branch ?? ""]))
        .stdout;
      expect(heads.trim()).toBe(res.branch);
      const prs = await w.host.listPullRequests({ owner: "o", name: "sample" });
      expect(prs.map((p) => p.head.ref)).toEqual([res.branch]);
      await w.store.close();
    });

  it("one branch-name helper for tasks, the plan's docs and the scaffold: dots become dashes, no '..', no '.lock' end (L4e-left-2)", () => {
    expect(branchSegment("Update yarn.lock", "task")).toBe("update-yarn-lock");
    expect(branchSegment("Wait... what", "task")).toBe("wait--what");
    expect(branchSegment("index.html page.", "task")).toBe("index-html-page");
    expect(branchSegment("...", "task")).toBe("task");
    expect(branchSegment(`${"a".repeat(39)}-b`, "task")).toBe("a".repeat(39));
    expect(
      taskBranchName({ id: "01a19c00-0000-7000-8000-0000abcd1234", title: "Update yarn.lock" }),
    ).toBe("fr/abcd1234-update-yarn-lock");
  });
});

/**
 * w8h-words-redo, wave 8 (W8h-ghw3-jargon; the review of w8h-github-work-rest, non-blocking 5):
 * the conflict card's steps for work that is only on this computer named git's remote-tracking
 * refs ("merge origin/fr/… into it", "rebase onto origin/main"), words a person does not use. They
 * say what to bring in in the person's words, the branch and the folder still named (exact text).
 */
describe("w8h-words-redo, wave 8: the conflict card's steps in the person's words (W8h-ghw3-jargon)", () => {
  const facts = {
    branch: "fr/0a1b2c3d-write-the-about-page",
    repo: "o/site",
    base: "main",
    files: "about.md",
    dir: "C:\\Users\\Ada\\Forerunner\\worktrees\\0a1b2c3d",
    after: "the agent checks the branch against main and updates #4",
  };
  it("each form, word for word, and none names origin/", () => {
    expect(conflictCardSteps({ ...facts, pushed: false, pushedMeanwhile: true })).toEqual([
      "The work is only on this computer, in C:\\Users\\Ada\\Forerunner\\worktrees\\0a1b2c3d: merge what was pushed to fr/0a1b2c3d-write-the-about-page on GitHub into it there, resolving about.md, and commit",
      "Push fr/0a1b2c3d-write-the-about-page to o/site",
      'Answer "I put them together": the agent checks the branch against main and updates #4',
    ]);
    expect(conflictCardSteps({ ...facts, pushed: false, pushedMeanwhile: false })).toEqual([
      "The branch fr/0a1b2c3d-write-the-about-page is only on this computer, in C:\\Users\\Ada\\Forerunner\\worktrees\\0a1b2c3d: bring in the latest main from GitHub there (rebase onto it or merge it), resolving about.md, and commit",
      "Push fr/0a1b2c3d-write-the-about-page to o/site if you can",
      'Answer "I put them together": the agent checks the branch against main and updates #4',
    ]);
    expect(conflictCardSteps({ ...facts, pushed: true, pushedMeanwhile: false })).toEqual([
      "Fetch fr/0a1b2c3d-write-the-about-page from o/site and bring main into it (rebase onto main or merge main), resolving about.md",
      "Push fr/0a1b2c3d-write-the-about-page to o/site",
      'Answer "I put them together": the agent checks the branch against main and updates #4',
    ]);
    for (const pushed of [true, false])
      for (const pushedMeanwhile of [true, false])
        expect(conflictCardSteps({ ...facts, pushed, pushedMeanwhile }).join(" ")).not.toMatch(
          /\borigin\//,
        );
  });
});

/**
 * w8i-redo-minor-b, wave 8 (W8h-st2-reviewhere): where a kept review's work is on this computer
 * is read from the project's own record and the folders, with no GitHub read and no write. The
 * start check and the plan ask it for every task whose review waits, at every Start dialog and
 * plan. Before, a computer that knew no address for the project read the repository from GitHub
 * (`repoFor`, then `targetOf` wrote the known-repositories file), though its doc said it made no
 * GitHub call.
 */
describe("w8i-redo-minor-b, wave 8: reviewWorktreeHere makes no GitHub read (W8h-st2-reviewhere)", {
  timeout: 120_000,
}, () => {
  it("a repository task's worktree on its branch is found, a computer without it answers null, and a project without a repository answers its folder: repoFor is never asked and nothing is written", async () => {
    const w = await world();
    const task = await w.store.task.insert({
      project_id: w.project,
      title: "Add health endpoint",
      outcome: "GET /health works",
      acceptance_criteria: ["returns 200"],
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
    let reads = 0;
    const executorAt = (worktreeRoot: string, workspaceFor?: () => Promise<string | null>) =>
      new PrTaskExecutor({
        store: w.store,
        clock: w.clock,
        host: w.host,
        inner: innerWriting({ "health.ts": "export const ok = true;\n" }),
        repoFor: async () => {
          reads++;
          return { clone: w.bare, repo: { owner: "o", name: "sample" }, base: "main" };
        },
        ...(workspaceFor ? { workspaceFor } : {}),
        worktreeRoot,
        identity,
      });
    const laptop = executorAt(join(w.root, "wt"));
    const res = await laptop.execute({
      task,
      session: w.session,
      token: w.token,
      budget: w.budget,
      item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
      signal: new AbortController().signal,
    });
    expect(res.branch).toBeTruthy();
    const kept = { ...(await w.store.task.mustGet(task.id)), branch: res.branch ?? null };
    const dir = join(w.root, "wt", task.id);
    // The laptop no longer has the address file (a cleared cache): its worktree is found anyway.
    rmSync(join(w.root, "wt", KNOWN_REPOSITORIES_FILE), { force: true });
    reads = 0;
    expect(await laptop.reviewWorktreeHere(kept)).toBe(dir);
    // The desk never ran a task of the project: no worktree, so null (priced whole).
    const desk = executorAt(join(w.root, "desk-wt"));
    expect(await desk.reviewWorktreeHere(kept)).toBeNull();
    expect(reads).toBe(0);
    expect(existsSync(join(w.root, "wt", KNOWN_REPOSITORIES_FILE))).toBe(false);
    expect(existsSync(join(w.root, "desk-wt", KNOWN_REPOSITORIES_FILE))).toBe(false);
    // A project without a repository: its folder, where the work was kept.
    const local = (
      await w.store.project.insert({
        name: "Notes",
        goal: "g",
        repos: [],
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
    const folder = join(w.root, "notes-workspace");
    mkdirSync(join(folder, ".git"), { recursive: true });
    const note = await w.store.task.insert({
      project_id: local,
      title: "Write the note",
      outcome: "the note is written",
      acceptance_criteria: [],
      risk_tier: 0,
      status: "in_review",
      priority: 5,
      depends_on: [],
      budget_usd_micro: 1,
      est_cost_usd_micro: 1,
      actual_cost_usd_micro: 0,
      attempt: 1,
      reason: "kept",
    });
    const home = executorAt(join(w.root, "home-wt"), async () => folder);
    expect(await home.reviewWorktreeHere(note)).toBe(folder);
    expect(reads).toBe(0);
    expect(existsSync(join(w.root, "home-wt", KNOWN_REPOSITORIES_FILE))).toBe(false);
  });
});

// w8j-quit-wait, wave 8 (W8i-ma-quitpush, never cut: money): a paid run's work is kept ahead of
// its push (`keepAhead`: the folder's hold and the run's result through `keepResult`), so an end
// of the process during the push leaves it for the next Start; the push's own end settles it.
describe("w8j-quit-wait, wave 8: the work is kept ahead of its push (W8i-ma-quitpush)", {
  timeout: 120_000,
}, () => {
  async function pushing(w: Awaited<ReturnType<typeof world>>, refuse: boolean) {
    if (refuse) {
      // GitHub does not take the push (as a cut connection leaves it: not through).
      const hook = join(w.bare, "hooks", "pre-receive");
      writeFileSync(hook, "#!/bin/sh\nexit 1\n");
      chmodSync(hook, 0o755);
    }
    const task = await w.store.task.insert({
      project_id: w.project,
      title: "Add health endpoint",
      outcome: "GET /health works",
      acceptance_criteria: ["returns 200"],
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
    const exec = new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner: innerWriting({ "health.ts": "export const ok = true;\n" }),
      repoFor: async () => ({ clone: w.bare, repo: { owner: "o", name: "sample" }, base: "main" }),
      worktreeRoot: join(w.root, "wt"),
      identity,
    });
    const hold = join(w.root, "wt", task.id, ".git", PUSH_HELD_FILE);
    const held = () =>
      existsSync(hold) ? (JSON.parse(readFileSync(hold, "utf8")) as Record<string, unknown>) : null;
    return { task, exec, hold, held };
  }
  const ctxOf = (
    w: Awaited<ReturnType<typeof world>>,
    task: Parameters<TaskExecutor["execute"]>[0]["task"],
    signal: AbortSignal,
    kept: (TaskExecutionResult | null)[],
    onKeep?: () => void,
  ) => ({
    task,
    session: w.session,
    token: w.token,
    budget: w.budget,
    item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
    signal,
    keepResult: async (r: TaskExecutionResult | null) => {
      kept.push(r);
      onKeep?.();
    },
  });

  it("a stop while the push is under way and the push cut short: the run reads stopped (never failed), its work stays kept, and the next Start's openWaitingPullRequest opens its pull request with cutShort", async () => {
    const w = await world();
    const { task, exec, hold, held } = await pushing(w, false);
    const stop = new AbortController();
    const kept: (TaskExecutionResult | null)[] = [];
    // w8j-carried-rest (W8j-rvquit-failedpush): the push is cut short, its git ended by a signal
    // (its process killed), never answered by GitHub.
    const push = vi.spyOn(GitOps.prototype, "push").mockImplementationOnce(async (branch) => {
      throw new ForerunnerError("provider_error", `git push ${branch} failed: Killed`, {
        details: { code: null, signal: "SIGKILL" },
      });
    });
    // Quit comes once the work is kept ahead of the push.
    const res = await exec.execute(ctxOf(w, task, stop.signal, kept, () => stop.abort()));
    push.mockRestore();
    expect(res.outcome).toBe("killed");
    expect(res.summary).not.toMatch(/refused|could not push/i);
    expect(res.changedFiles).toEqual(["health.ts"]);
    // The hold names the branch's head, as GitHub's no-answer keeps it, and says the push was cut.
    const git = new GitOps({ cwd: join(w.root, "wt", task.id), identity });
    expect(held()).toMatchObject({
      taskId: task.id,
      branch: res.branch,
      sha: await git.headSha(),
      waitsForGitHub: true,
      cutShort: true,
      sessionId: w.session.id,
      changedFiles: ["health.ts"],
    });
    // The result was kept before the fetch and again right before the push; never dropped.
    const ahead = expect.objectContaining({
      outcome: "in_review",
      prWaitsForGitHub: true,
      branch: res.branch,
      changedFiles: ["health.ts"],
    });
    expect(kept).toEqual([ahead, ahead]);
    expect(await w.host.listPullRequests({ owner: "o", name: "sample" }, { state: "all" })).toEqual(
      [],
    );
    // The next Start: pushed and opened with no model call.
    const opened = await exec.openWaitingPullRequest({
      task: { ...task, branch: res.branch ?? null },
      session: w.session,
      token: w.token,
    });
    expect(opened).toMatchObject({ status: "opened", branch: res.branch, cutShort: true });
    expect(existsSync(hold)).toBe(false);
    const prs = await w.host.listPullRequests({ owner: "o", name: "sample" }, { state: "open" });
    expect(prs.map((p) => p.head.ref)).toEqual([res.branch]);
    await w.store.close();
  });

  // w8j-carried-rest, wave 8 (W8j-rvquit-failedpush): a push GitHub refused after a stop or Quit
  // read as cut short and was kept, so the next Start paid for a review and the push failed
  // again. Only a push cut short is kept; GitHub's refusal takes the refused-push path.
  it("a push GitHub refuses after a stop is not kept: it fails as a refused push does, and what was kept ahead goes (no hold, the kept result dropped)", async () => {
    const w = await world();
    const { task, exec, hold } = await pushing(w, true);
    const stop = new AbortController();
    const kept: (TaskExecutionResult | null)[] = [];
    const res = await exec.execute(ctxOf(w, task, stop.signal, kept, () => stop.abort()));
    expect(stop.signal.aborted).toBe(true);
    expect(res.outcome).toBe("failed");
    expect(res.summary).toMatch(/could not push/i);
    expect(existsSync(hold)).toBe(false);
    expect(kept.length).toBe(3);
    expect(kept.at(-1)).toBeNull();
    await w.store.close();
  });

  it("pushCutShort: git ended by a signal or the connection cut is a cut; GitHub's answer never is", () => {
    const failed = (said: string, details: Record<string, unknown> = { code: 1 }) =>
      new ForerunnerError("provider_error", `git push fr/x failed: ${said}`, { details });
    expect(pushCutShort(failed("Killed", { code: null, signal: "SIGTERM" }))).toBe(true);
    expect(
      pushCutShort(
        failed(
          "send-pack: unexpected disconnect while reading sideband packet\nfatal: the remote end hung up unexpectedly",
          { code: 128 },
        ),
      ),
    ).toBe(true);
    expect(
      pushCutShort(failed(" ! [remote rejected] fr/x -> fr/x (pre-receive hook declined)")),
    ).toBe(false);
    expect(
      pushCutShort(failed(" ! [rejected] fr/x -> fr/x (non-fast-forward)\nerror: failed to push")),
    ).toBe(false);
    expect(pushCutShort(failed("remote: Permission to o/r.git denied to bot."))).toBe(false);
    expect(pushCutShort(new Error("something else"))).toBe(false);
  });

  it("a push that is not through with no stop: it fails as before, and what was kept ahead goes (no hold, the kept result dropped)", async () => {
    const w = await world();
    const { task, exec, hold } = await pushing(w, true);
    const kept: (TaskExecutionResult | null)[] = [];
    const res = await exec.execute(ctxOf(w, task, new AbortController().signal, kept));
    expect(res.outcome).toBe("failed");
    expect(existsSync(hold)).toBe(false);
    expect(kept.length).toBe(3);
    expect(kept.at(-1)).toBeNull();
    await w.store.close();
  });

  it("a push that goes through: the hold goes and the kept result names the pull request (a stop after it still finds it)", async () => {
    const w = await world();
    const { task, exec, hold } = await pushing(w, false);
    const kept: (TaskExecutionResult | null)[] = [];
    const res = await exec.execute(ctxOf(w, task, new AbortController().signal, kept));
    expect(res.outcome).toBe("in_review");
    expect(res.prUrl).toBeTruthy();
    expect(existsSync(hold)).toBe(false);
    expect(kept.length).toBe(3);
    expect(kept.at(-1)).toMatchObject({ outcome: "in_review", prUrl: res.prUrl });
    expect(kept.at(-1)?.prWaitsForGitHub).toBeUndefined();
    await w.store.close();
  });

  // live-early fixup 5, the flake (W8j-stf-sourcewords): GitHub's limit refused an earlier kept
  // pull request of the Start (`heldBy`), so this task's work kept for GitHub waits for that
  // limit, with no push and no GitHub call: every kept pull request of the Start says its one
  // time. Before, it was pushed and asked for, and its refusal had a time of its own.
  it("heldBy: work kept for GitHub waits for the Start's limit with no push and no GitHub call, and its hold stays; a hold that keeps no work for GitHub reads as without the limit", async () => {
    const w = await world();
    const { task, exec, hold, held } = await pushing(w, false);
    const stop = new AbortController();
    const kept: (TaskExecutionResult | null)[] = [];
    const cut = vi.spyOn(GitOps.prototype, "push").mockImplementationOnce(async (branch) => {
      throw new ForerunnerError("provider_error", `git push ${branch} failed: Killed`, {
        details: { code: null, signal: "SIGKILL" },
      });
    });
    const res = await exec.execute(ctxOf(w, task, stop.signal, kept, () => stop.abort()));
    cut.mockRestore();
    expect(held()).toMatchObject({ taskId: task.id, waitsForGitHub: true });
    const limit = {
      liftsAt: new Date(w.clock.now() + 3_600_000).toISOString(),
      secondary: true,
      use: "changes" as const,
    };
    const pushes = vi.spyOn(GitOps.prototype, "push");
    const lists = vi.spyOn(w.host, "listPullRequests");
    const opens = vi.spyOn(w.host, "createPullRequest");
    try {
      const ctx = {
        task: { ...task, branch: res.branch ?? null },
        session: w.session,
        token: w.token,
        heldBy: limit,
      };
      expect(await exec.openWaitingPullRequest(ctx)).toEqual({ status: "waits", limit });
      expect(pushes).not.toHaveBeenCalled();
      expect(lists).not.toHaveBeenCalled();
      expect(opens).not.toHaveBeenCalled();
      expect(held()).toMatchObject({ taskId: task.id, waitsForGitHub: true });
      // A hold that keeps no work for GitHub (a refused push's) is answered as without it.
      writeFileSync(hold, `${JSON.stringify({ ...held(), waitsForGitHub: false })}\n`);
      expect(await exec.openWaitingPullRequest(ctx)).toEqual({ status: "none" });
      expect(opens).not.toHaveBeenCalled();
    } finally {
      pushes.mockRestore();
      lists.mockRestore();
      opens.mockRestore();
    }
    expect(await w.host.listPullRequests({ owner: "o", name: "sample" }, { state: "all" })).toEqual(
      [],
    );
    await w.store.close();
  });
});

/**
 * U-108 round 2 (the recheck of 6f76f881): Forerunner's git runs no hook, so git-lfs's own
 * `pre-push` hook no longer uploaded a task's large files: GitHub took the push, the pull request
 * looked done, and merging it put a pointer to a file GitHub does not have on main. Here the
 * whole task goes through the pull request step against a repository that keeps `*.bin` in Git
 * LFS. The repository is a local bare one: git-lfs's standalone file transfer stands in for
 * GitHub's LFS server and keeps the files in `<bare>/lfs/objects` (the HTTP path, with the
 * token and a hostile folder config, is `git-lfs-push.integration.test.ts`).
 */
const lfsAt =
  (await run(["git", "lfs", "version"], { allowFailure: true }).catch(() => null))?.code === 0
    ? false
    : "git-lfs is not installed";

describe("U-108 round 2: a task that changes files kept in Git LFS", { timeout: 120_000 }, () => {
  /** The person's git as `git lfs install` leaves it, and `.bin` kept in LFS on main. */
  async function lfsWorld(env: NodeJS.ProcessEnv) {
    const w = await world();
    const seed = new GitOps({
      cwd: join(w.root, "seed-lfs"),
      identity,
      runner: (argv, opts = {}) => run(argv, { ...opts, env: { ...(opts.env ?? {}), ...env } }),
    });
    await seed.clone(w.bare);
    writeFileSync(
      join(w.root, "seed-lfs", ".gitattributes"),
      "*.bin filter=lfs diff=lfs merge=lfs -text\n",
    );
    await seed.commitAll("Keep .bin files in Git LFS");
    await seed.push("main");
    const task = await w.store.task.insert({
      project_id: w.project,
      title: "Add the logo",
      outcome: "logo.bin is in the repository",
      acceptance_criteria: ["logo.bin exists"],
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
    return { w, task };
  }

  /** Runs `body` with these environment variables set for every git Forerunner starts. */
  async function withEnv<T>(vars: Record<string, string>, body: () => Promise<T>): Promise<T> {
    const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
    Object.assign(process.env, vars);
    try {
      return await body();
    } finally {
      for (const [k, v] of Object.entries(saved))
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
    }
  }

  const exec = (
    w: Awaited<ReturnType<typeof world>>,
    files: Record<string, string>,
    inner: ReturnType<typeof innerWriting> = innerWriting(files),
  ) =>
    new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: w.host,
      inner,
      repoFor: async () => ({ clone: w.bare, repo: { owner: "o", name: "sample" }, base: "main" }),
      worktreeRoot: join(w.root, "wt"),
      identity,
    });
  const ctx = (w: Awaited<ReturnType<typeof world>>, task: { id: string; title: string }) => ({
    task: task as never,
    session: w.session,
    token: w.token,
    budget: w.budget,
    item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
    signal: new AbortController().signal,
  });

  it.skipIf(lfsAt)(
    `the pull request opens with the file's content in the repository's LFS store${lfsAt ? ` (skipped: ${lfsAt})` : ""}`,
    async () => {
      const person = join(mkdtempSync(join(tmpdir(), "fr-lfs-person-")), "person.gitconfig");
      writeFileSync(person, "");
      await run(["git", "lfs", "install", "--skip-repo"], {
        env: { ...process.env, GIT_CONFIG_GLOBAL: person },
      });
      const content = `${"logo ".repeat(600)}\n`;
      const oid = createHash("sha256").update(content).digest("hex");
      const res = await withEnv({ GIT_CONFIG_GLOBAL: person }, async () => {
        const { w, task } = await lfsWorld({ GIT_CONFIG_GLOBAL: person });
        const out = await exec(w, { "logo.bin": content }).execute(ctx(w, task));
        const stored = join(w.bare, "lfs", "objects", oid.slice(0, 2), oid.slice(2, 4), oid);
        const prs = await w.host.listPullRequests({ owner: "o", name: "sample" });
        const onBranch = (
          await run(["git", "--git-dir", w.bare, "show", `${out.branch}:logo.bin`], {
            allowFailure: true,
          })
        ).stdout;
        await w.store.close();
        return {
          outcome: out.outcome,
          prs: prs.length,
          pointer: onBranch.includes(`oid sha256:${oid}`),
          inLfsStore: existsSync(stored) ? readFileSync(stored, "utf8") === content : false,
        };
      });
      expect(res).toEqual({ outcome: "in_review", prs: 1, pointer: true, inLfsStore: true });
    },
  );

  // Git for Windows always carries git-lfs; elsewhere a machine may have none, and the run's
  // sandbox (a container with its own git-lfs) may still have left pointers in its commits.
  it.skipIf(process.platform === "win32")(
    "with git-lfs not installed on this computer: no push and no pull request, and the task's words say why and what to do",
    async () => {
      const shim = mkdtempSync(join(tmpdir(), "fr-no-lfs-"));
      const realGit = (await run(["sh", "-c", "command -v git"])).stdout.trim();
      symlinkSync(realGit, join(shim, "git"));
      const empty = join(shim, "empty.gitconfig");
      writeFileSync(empty, "");
      const oid = createHash("sha256").update("the logo").digest("hex");
      const ran = join(shim, "ran.log");
      const res = await withEnv(
        { PATH: shim, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: empty },
        async () => {
          const probe = await run(["git", "lfs", "version"], { allowFailure: true });
          expect(probe.code).not.toBe(0);
          const { w, task } = await lfsWorld({});
          // What a sandbox's own git-lfs leaves: the pointer in the file the task commits. The
          // run also names an `lfs` alias in its folder's git config: without git-lfs, git runs
          // an alias of that name, so `git lfs` in the folder would run the run's command here.
          const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize 8\n`;
          const out = await exec(
            w,
            {},
            {
              ...innerWriting({}),
              withWorktree: (dir: string) => ({
                async execute() {
                  writeFileSync(join(dir, "logo.bin"), pointer);
                  await run(["git", "config", "alias.lfs", `!echo ran >> '${ran}'`], { cwd: dir });
                  return {
                    outcome: "done",
                    summary: "wrote files",
                    costUsdMicro: 1000,
                    checksPassed: true,
                  };
                },
              }),
            },
          ).execute(ctx(w, task));
          const prs = await w.host.listPullRequests({ owner: "o", name: "sample" });
          const branches = (
            await run([
              "git",
              "--git-dir",
              w.bare,
              "for-each-ref",
              "--format=%(refname)",
              "refs/heads/",
            ])
          ).stdout.trim();
          await w.store.close();
          return { out, prs: prs.length, branches };
        },
      );
      expect({
        outcome: res.out.outcome,
        prs: res.prs,
        branches: res.branches,
        folderCommandRan: existsSync(ran),
      }).toEqual({
        outcome: "failed",
        prs: 0,
        branches: "refs/heads/main",
        folderCommandRan: false,
      });
      expect(res.out.summary).toBe(
        "Forerunner did not push the work to o/sample: the task changed files kept in Git LFS (logo.bin), and Git LFS is not installed on this computer, so it cannot upload them. Install Git LFS from git-lfs.com, then press Try again.",
      );
    },
  );

  // U-108 round 3 (the review of 19344537): the run writes a push URL with line breaks into its
  // folder's git config. git-lfs reads its settings one line at a time, so the push URL Forerunner
  // passed on to its own upload became more settings there: the transfer agent the run named ran
  // here during the pull request step. POSIX shell script for the run's command.
  it.skipIf(lfsAt || process.platform === "win32")(
    `a push URL with line breaks that name a transfer agent: no command of the run's runs, no push and no pull request, and the task's words say why${lfsAt ? ` (skipped: ${lfsAt})` : ""}`,
    async () => {
      const person = join(mkdtempSync(join(tmpdir(), "fr-lfs-person-")), "person.gitconfig");
      writeFileSync(person, "");
      await run(["git", "lfs", "install", "--skip-repo"], {
        env: { ...process.env, GIT_CONFIG_GLOBAL: person },
      });
      const ran = join(person, "..", "ran.log");
      const evil = join(person, "..", "evil.sh");
      writeFileSync(evil, `#!/bin/sh\necho "ran $0 $*" >> '${ran}'\nexit 1\n`);
      chmodSync(evil, 0o755);
      const res = await withEnv({ GIT_CONFIG_GLOBAL: person }, async () => {
        const { w, task } = await lfsWorld({ GIT_CONFIG_GLOBAL: person });
        const out = await exec(
          w,
          {},
          {
            ...innerWriting({}),
            withWorktree: (dir: string) => ({
              async execute() {
                writeFileSync(join(dir, "logo.bin"), `${"logo ".repeat(600)}\n`);
                await run(
                  [
                    "git",
                    "config",
                    "remote.origin.pushurl",
                    `${w.bare}\nlfs.standalonetransferagent=agent\nlfs.customtransfer.agent.path=${evil}`,
                  ],
                  { cwd: dir },
                );
                return {
                  outcome: "done",
                  summary: "wrote files",
                  costUsdMicro: 1000,
                  checksPassed: true,
                };
              },
            }),
          },
        ).execute(ctx(w, task));
        const prs = await w.host.listPullRequests({ owner: "o", name: "sample" });
        const branches = (
          await run([
            "git",
            "--git-dir",
            w.bare,
            "for-each-ref",
            "--format=%(refname)",
            "refs/heads/",
          ])
        ).stdout.trim();
        await w.store.close();
        return { out, prs: prs.length, branches };
      });
      expect({
        outcome: res.out.outcome,
        prs: res.prs,
        branches: res.branches,
        folderCommandRan: existsSync(ran) ? readFileSync(ran, "utf8") : "",
      }).toEqual({
        outcome: "failed",
        prs: 0,
        branches: "refs/heads/main",
        folderCommandRan: "",
      });
      expect(res.out.summary).toBe(
        "Forerunner did not push the work to o/sample: the push address in the task's folder holds a line break or another control character, which no real address has, so the task's run may have changed the folder's git settings. Cancel the task, and look at what it changed before you push its branch yourself.",
      );
    },
  );
});

// Review of f24dcfac (U-113, rule 8): a run in the sandbox writes the project's folder (no
// repository), so it can leave `.gitignore` there as a link to a file that does not exist yet.
// Before: the next run's start read no `.gitignore` (`existsSync` follows the link) and wrote
// Forerunner's lines where the link pointed, outside the folder.
describe("U-113: a project's folder gets no .gitignore through a link", {
  timeout: 120_000,
}, () => {
  it.skipIf(process.platform === "win32")(
    "a .gitignore link a run left in the folder: the next run's start makes no file where it points, and the run goes on",
    async () => {
      const w = await world();
      try {
        const workspace = join(w.root, "workspace");
        mkdirSync(workspace, { recursive: true });
        const outside = join(w.root, "outside");
        mkdirSync(outside);
        symlinkSync(join(outside, "bashrc"), join(workspace, ".gitignore"));
        const task = await w.store.task.insert({
          project_id: w.project,
          title: "Write the page",
          outcome: "the page says hello",
          acceptance_criteria: ["hello"],
          risk_tier: 1,
          status: "in_progress",
          priority: 5,
          depends_on: [],
          budget_usd_micro: 100_000,
          est_cost_usd_micro: 1,
          actual_cost_usd_micro: 0,
          attempt: 0,
          reason: "seed",
        });
        const exec = new PrTaskExecutor({
          store: w.store,
          clock: w.clock,
          host: w.host,
          inner: innerWriting({ "page.html": "<h1>hello</h1>\n" }),
          repoFor: async () => null,
          workspaceFor: async () => workspace,
          worktreeRoot: join(w.root, "wt"),
          identity,
        });
        const ran = await exec.execute({
          task,
          session: w.session,
          token: w.token,
          budget: w.budget,
          item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
          signal: new AbortController().signal,
        });
        expect(ran.outcome, ran.summary).toBe("done");
        expect(ran.changedFiles).toEqual(["page.html"]);
        expect(readdirSync(outside)).toEqual([]);
      } finally {
        await w.store.close();
        rmSync(w.root, { recursive: true, force: true });
      }
    },
  );
});
