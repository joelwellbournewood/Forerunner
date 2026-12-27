import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, run, SimulatedClock } from "@forerunner/platform";
import { KillSwitch, SessionBudget, type TaskExecutor, TokenIssuer } from "@forerunner/runtime";
import { requestViews } from "@forerunner/runtime/daemon/views";
import { openStore } from "@forerunner/state";
import { describe, expect, it } from "vitest";
import { GitOps } from "../src/githost/git.ts";
import { MemoryGitHost } from "../src/githost/memory.ts";
import { PrTaskExecutor } from "../src/githost/pr-executor.ts";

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

function _innerWriting(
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
describe("a conflict with newer work", { timeout: 120_000 }, () => {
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

  const cardOf = async (s: Awaited<ReturnType<typeof setup>>) => {
    const [row] = (
      await s.w.store.humanRequest.list({ task_id: s.task.id, status: "open" } as never)
    ).filter((r) => (r.change_card as { key?: string } | null)?.key === "githost:rebase_conflict");
    if (!row) throw new Error("no card");
    const [view] = await requestViews(s.w.store, [row]);
    return { row, view, card: row.change_card as { lines: string[]; pushed: boolean } };
  };
  const personPushes = async (
    s: Awaited<ReturnType<typeof setup>>,
    branch: string,
    text: string,
  ) => {
    const dir = join(s.w.root, `person-${Math.random().toString(36).slice(2)}`);
    const g = new GitOps({ cwd: dir, identity: { name: "Bo", email: "bo@x.test" } });
    await g.clone(s.w.bare, { branch });
    writeFileSync(join(dir, "README.md"), text);
    await g.commitAll("Bo's words");
    await g.push(branch, { defaultBranch: "main" });
  };

  it("pushed meanwhile: 'Do the task again' keeps the newer work, as its button says", async () => {
    const s = await setup();
    const first = await s
      .exec(agent((dir) => writeFileSync(join(dir, "README.md"), "# by the task\n")))
      .execute(await s.ctx());
    const branch = first.branch ?? "";
    await s.w.store.task.patch(s.task.id, { branch, pr_url: first.prUrl ?? "" });
    const second = await s
      .exec(
        agent(async (dir) => {
          writeFileSync(join(dir, "README.md"), "# by the task, reworked\n");
          await personPushes(s, branch, "# by Bo\n");
        }),
      )
      .execute(await s.ctx());
    expect(second.outcome, second.summary).toBe("needs_human");
    const { row } = await cardOf(s);
    expect(await s.lines(["log", "--format=%s", branch])).toContain("Bo's words");
    await s.answer(row, "dropped");
    const third = await s
      .exec(agent((dir) => writeFileSync(join(dir, "README.md"), "# again\n")))
      .execute(await s.ctx());
    expect(third.outcome, third.summary).toBe("in_review");
    const on = await s.lines(["log", "--format=%s", branch]);
    expect(on).toContain("Bo's words");
    expect(await s.lines(["show", `${branch}:README.md`])).toEqual(["# again"]);
  });

  it("paused, then pushed on GitHub: the card shows what was pushed, not main", async () => {
    const s = await setup();
    const first = await s
      .exec(agent((dir) => writeFileSync(join(dir, "README.md"), "# by the task\n")))
      .execute(await s.ctx());
    const branch = first.branch ?? "";
    await s.w.store.task.patch(s.task.id, { branch, pr_url: first.prUrl ?? "" });
    const paused = await s
      .exec(
        agent((dir) => writeFileSync(join(dir, "README.md"), "# by the task, half\n"), {
          outcome: "paused",
        } as never),
      )
      .execute(await s.ctx());
    expect(paused.outcome).toBe("paused");
    await personPushes(s, branch, "# by Bo\n");
    const next = await s.exec(agent(() => undefined)).execute(await s.ctx());
    expect(next.outcome, next.summary).toBe("needs_human");
    const { card } = await cardOf(s);
    expect(card.lines).toContain("-# by Bo");
  });

  it("a private key in a conflicting file is not shown", async () => {
    const { shownDifference } = await import("../src/githost/git.ts");
    const out = shownDifference(
      [
        "@@ -1 +1,4 @@",
        "-old",
        `+-----BEGIN RSA ${"PRIVATE"} KEY-----`,
        "+MIIEpAIBAAKCAQEAsecretsecret",
        "+c2VjcmV0c2VjcmV0",
        `+-----END RSA ${"PRIVATE"} KEY-----`,
      ].join("\n"),
    );
    expect(out.join("\n")).not.toContain("MIIEpAIBAAKCAQEAsecretsecret");
  });

  it("a removed line that starts with '-- ' is shown", async () => {
    const { shownDifference } = await import("../src/githost/git.ts");
    const out = shownDifference(
      [
        "--- a/x.sql",
        "+++ b/x.sql",
        "@@ -1 +1 @@",
        "--- drop the old table",
        "+-- keep the old table",
      ].join("\n"),
    );
    expect(out).toContain("--- drop the old table");
  });
});
