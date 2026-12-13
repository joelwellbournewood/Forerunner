import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import {
  GitHubHost,
  GitOps,
  inWorktree,
  PrTaskExecutor,
  REBASE_CONFLICT_KEY,
  REDO_FROM_BASE_FIELD,
} from "@forerunner/capabilities";
import { taskReopen } from "@forerunner/commands";
import { join, Logger, run, safeSegment } from "@forerunner/platform";
import type { MergeRecordRow, TaskRow } from "@forerunner/state";
import { FakeGitHost } from "@forerunner/testenv";
import { afterEach, describe, expect, it } from "vitest";
import { filesBlock, repositoryFacts } from "../src/conversation/project-facts.ts";
import { ProjectPullRequests } from "../src/daemon/pull-requests.ts";
import { loadTaskDisplayContext, taskDisplay } from "../src/daemon/task-display.ts";
import { describeEvent, projectSummary, requestViews } from "../src/daemon/views.ts";
import { EnforcementHooks } from "../src/enforcement/hooks.ts";
import {
  AllowAllCaps,
  AutoApprove,
  MemoryAudit,
  MemoryLedger,
  NoSecrets,
} from "../src/enforcement/ports.ts";
import {
  fileLeftOpenRequest,
  MERGE_LEFT_OPEN_KEY,
  MERGE_PR_TOOL,
  REBUILD_CARD_OPTIONS,
  ReviewedPrMerge,
} from "../src/loop/merge.ts";
import { MERGE_CARD_KEY, type MergeMode, REDO_FROM_BASE } from "../src/loop/merge-mode.ts";
import { TaskTakeOut } from "../src/loop/take-out.ts";
import { syncCannotRunAnswers } from "../src/session/cannot-run-card.ts";
import { DependentBranches } from "../src/session/dependent-branches.ts";
import { syncSignoffAnswers } from "../src/session/findings.ts";
import { GitHostWatcher } from "../src/session/githost-watcher.ts";
import { syncPrAnswers } from "../src/session/pr-answers.ts";
import type { TaskExecutor } from "../src/session/runner.ts";
import {
  closingReply,
  doneExecutor,
  grant,
  type LoopWorld,
  loopWorld,
  submitReply,
} from "./loop-helpers.ts";

/**
 * Dependent branches stay true when what they build on is merged, closed or redone (ADR 0111,
 * 'dependent-branches'), with the parts composed as the daemon composes them: the session
 * runner, the PR executor, the merge step with its record, the git host watcher whose
 * callbacks reach `DependentBranches`, and the testenv fake GitHub (its REST API and git smart
 * HTTP, squash and rebase merges as GitHub makes them). Real git.
 *
 * Before: a dependency merged by squash on GitHub left the dependent branch holding its
 * commits (nothing rebuilt it, the dependency's record stayed "waiting for you"), a dependency
 * closed or redone stayed inside the dependent branch and could reach main with it, a rebuilt
 * branch whose own change was unchanged could be merged unattended although it was reviewed on
 * top of work that is gone, and the watcher reported nothing about merged or closed PRs.
 */
const identity = { name: "Alice (Forerunner)", email: "alice@example.test" };
const REPO = { owner: "alice", name: "app" };
const FULL = "alice/app";
const roots: string[] = [];
const hosts: FakeGitHost[] = [];
const worlds: LoopWorld[] = [];

afterEach(async () => {
  for (const w of worlds.splice(0)) await w.close();
  for (const h of hosts.splice(0)) await h.stop();
  for (const r of roots.splice(0)) await rm(r, { recursive: true, force: true });
});

async function chainWorld(opts: {
  level: 2 | 3;
  mode?: MergeMode;
  /** The merge step's poll (FORERUNNER_MERGE_CHECKS_POLL_MS); default 30 s. */
  checksPollMs?: number;
}) {
  const w = await loopWorld({
    replies: [submitReply({ grade: 91 }, { times: Number.POSITIVE_INFINITY }), closingReply()],
  });
  worlds.push(w);
  const root = mkdtempSync(join(tmpdir(), "fr-dep-merge-"));
  roots.push(root);
  const host = await FakeGitHost.start({ rootDir: join(root, "host"), clock: w.clock });
  hosts.push(host);
  host.createUser({ login: "alice", name: "Alice", email: identity.email });
  const repo = await host.createRepo({
    owner: "alice",
    name: "app",
    private: true,
    defaultBranch: "main",
    initialFiles: { "README.md": "# app\n" },
  });
  const token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
  const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock: w.clock });
  await w.store.project.patch(w.project, {
    repos: [FULL],
    autonomy_level: opts.level,
    ...(opts.mode ? { settings: { merge_mode: opts.mode } } : {}),
  });
  const worktreeRoot = join(root, "worktrees");
  await mkdir(worktreeRoot, { recursive: true });
  const audit = new MemoryAudit();
  const hooks = new EnforcementHooks({
    tokens: w.tokens,
    caps: new AllowAllCaps(),
    secrets: new NoSecrets(),
    kill: w.kill,
    clock: w.clock,
    ledger: new MemoryLedger(),
    audit,
    approvals: new AutoApprove("approved"),
  });
  const done = doneExecutor(w);
  /** What each task's run writes, by title (default: its own file under src/). */
  const writes = new Map<string, Record<string, string>>();
  const fileOf = (title: string) => `src/${title.toLowerCase().replace(/[^a-z]+/g, "-")}.ts`;
  /** Runs held open by title (`holdRun`): each resolves once the test releases it. */
  const runHolds = new Map<string, () => Promise<void>>();
  const executor = new PrTaskExecutor({
    store: w.store,
    clock: w.clock,
    host: github,
    inner: {
      execute: (ctx) => done.execute(ctx),
      withWorktree: (dir) => ({
        async execute(ctx) {
          // A run a test holds open (TM-5): its folder stays locked until the test releases it.
          await runHolds.get(ctx.task.title)?.();
          await mkdir(join(dir, "src"), { recursive: true });
          const files = writes.get(ctx.task.title) ?? {
            [fileOf(ctx.task.title)]: `export const v = "${ctx.task.title}";\n`,
          };
          for (const [p, c] of Object.entries(files)) writeFileSync(join(dir, p), c);
          return done.execute(ctx);
        },
      }),
    },
    repoFor: async () => ({ clone: host.cloneUrl(FULL), repo: REPO, base: "main" }),
    worktreeRoot,
    token,
    identity,
  });
  // The merge step's view of GitHub, on which a test holds one call open (R-lock): the call
  // waits until the test releases it, then goes to the fake GitHub as it is.
  const holds = new Map<string, { reached: () => void; released: Promise<void> }>();
  const mergeHost = new Proxy(github, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      return async (...args: unknown[]) => {
        const held = holds.get(String(prop));
        if (held) {
          holds.delete(String(prop));
          held.reached();
          await held.released;
        }
        return value.apply(target, args);
      };
    },
  });
  // F19: the merge step's waits while GitHub still updates a pull request pass on the test's
  // clock (the fake GitHub's too), each one kept so a case can see how long it waited.
  const settleWaits: number[] = [];
  /** F19 fixup: what happens while the next of those waits passes (Stop all pressed, say). */
  let duringSettle: (() => Promise<void> | void) | null = null;
  const merge = new ReviewedPrMerge({
    store: w.store,
    clock: w.clock,
    tokens: w.tokens,
    hooks,
    audit,
    host: mergeHost,
    worktreeRoot,
    token,
    identity,
    agentIds: [w.alice],
    allowedDomains: ["127.0.0.1"],
    stopped: (agentId) => w.kill.isFrozen({ agentId }),
    // As compose.ts wires it: a merge outside a session is a run Stop all and Quit end.
    register: (run) => w.kill.register(run),
    checksWaitMs: 0,
    ...(opts.checksPollMs ? { checksPollMs: opts.checksPollMs } : {}),
    settleClock: {
      // The test's clock, which a stop does not cut short: the merge step looks after each wait.
      sleep: async (ms: number) => {
        settleWaits.push(ms);
        await w.clock.advance(ms);
        const during = duringSettle;
        duringSettle = null;
        await during?.();
      },
    },
  });
  // As compose.ts wires them.
  const dependents = new DependentBranches({
    store: w.store,
    clock: w.clock,
    merge,
    executor,
  });
  merge.onMerged((e) => dependents.dependencyMerged(e));
  // L3-github-1: the merge step checks the branch before a merge outside a session.
  merge.checkBranchesWith((task, o) => dependents.checkBeforeMerge(task, o));
  const watcher = new GitHostWatcher({
    store: w.store,
    clock: w.clock,
    host: github,
    agentIds: [w.alice],
    humanId: w.human,
    retryMerges: () => merge.retryWaiting(),
    onPullRequestState: (pr, info) => dependents.pullRequestState(pr, info),
    repositoryProjects: async () => [{ projectId: w.project, repo: REPO }],
    onDefaultBranchHead: (p) => dependents.sweep(p.projectId),
  });
  const api = async (method: string, path: string, body?: unknown) => {
    const res = await fetch(`${host.baseUrl}/repos/${FULL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
    return res.json() as Promise<unknown>;
  };
  const m = {
    w,
    host,
    github,
    merge,
    dependents,
    watcher,
    audit,
    writes,
    worktreeRoot,
    /** F19: each wait of the merge step while GitHub still updated a pull request, in ms. */
    settleWaits,
    /** F19 fixup: `fn` runs while the merge step's next wait on GitHub passes. */
    duringNextSettle(fn: () => Promise<void> | void) {
      duringSettle = fn;
    },
    /** The PR executor the session and the rebuilds use (w15-merge: a rebuild cut short). */
    executor,
    /** The bare repository behind the fake GitHub (w15-merge: a commit pushed to main). */
    hostDir: repo.dir,
    /** The person's token on the fake GitHub (w15-merge: a push from a task's folder). */
    token,
    fileOf,
    /** One task through one session: the executor (branch, PR), the critic, the merge step. */
    async runTask(
      title: string,
      o: {
        dependsOn?: string[];
        afterPr?: (pr: { number: number; headSha: string }) => Promise<void>;
        /** The session's wall-clock cap (F19 fixup: the waits on GitHub end inside it). */
        wallClockMs?: number;
      } = {},
    ): Promise<TaskRow> {
      const task = await w.addTask(title, { depends_on: o.dependsOn ?? [] });
      await m.session(o);
      return w.store.task.mustGet(task.id);
    },
    /** One session over the tasks that are ready (a redo runs this way). */
    async session(
      o: {
        afterPr?: (pr: { number: number; headSha: string }) => Promise<void>;
        wallClockMs?: number;
      } = {},
    ): Promise<void> {
      const ex: TaskExecutor = {
        async execute(ctx) {
          const result = await executor.execute(ctx);
          await host.settle();
          if (result.prUrl && o.afterPr) {
            const n = Number(/\/pull\/(\d+)/.exec(result.prUrl)?.[1]);
            await o.afterPr({
              number: n,
              headSha: (await github.getPullRequest(REPO, n)).head.sha,
            });
          }
          return result;
        },
      };
      await w.start(w.runner(ex, { merge: dependents.mergePort(merge) }), {
        grant: {
          allowedTools: [...grant.allowedTools, MERGE_PR_TOOL],
          allowedPaths: [worktreeRoot],
          allowedDomains: ["127.0.0.1"],
          grantedSecrets: [],
        },
        ...(o.wallClockMs ? { wallClockMs: o.wallClockMs } : {}),
      });
      await host.settle();
    },
    async prNumber(taskId: string) {
      const t = await w.store.task.mustGet(taskId);
      return Number(/\/pull\/(\d+)/.exec(t.pr_url ?? "")?.[1]);
    },
    async pr(taskId: string) {
      return github.getPullRequest(REPO, await m.prNumber(taskId));
    },
    async record(taskId: string): Promise<MergeRecordRow> {
      const r = await w.store.mergeRecord.forTask(taskId);
      if (!r) throw new Error("no merge record");
      return r;
    },
    /** The person's Merge click (the in-app Merge that 'merge-in-app' adds). */
    async mergeByPerson(taskId: string) {
      const out = await merge.mergeRecorded(await m.record(taskId), {
        kind: "person",
        humanId: w.human,
      });
      await host.settle();
      return out;
    },
    async poll() {
      const r = await watcher.pollOnce();
      await host.settle();
      return r;
    },
    async prCommits(n: number) {
      return ((await api("GET", `/pulls/${n}/commits`)) as { commit: { message: string } }[]).map(
        (c) => c.commit.message.split("\n")[0] ?? "",
      );
    },
    async prFiles(n: number) {
      return ((await api("GET", `/pulls/${n}/files`)) as { filename: string }[])
        .map((f) => f.filename)
        .sort();
    },
    async close(taskId: string) {
      await github.updatePullRequest(REPO, await m.prNumber(taskId), { state: "closed" });
    },
    async check(sha: string, status: "in_progress" | "completed", conclusion?: string) {
      await api("POST", "/check-runs", {
        name: "ci/test",
        head_sha: sha,
        status,
        ...(conclusion ? { conclusion } : {}),
      });
    },
    async hostGit(...args: string[]) {
      return (await run(["git", "--git-dir", repo.dir, ...args])).stdout.trim();
    },
    forcedPushes(branch: string) {
      return host
        .events()
        .filter(
          (e) =>
            e.event === "push" &&
            e.payload.ref === `refs/heads/${branch}` &&
            e.payload.forced === true,
        );
    },
    async cards(taskId: string) {
      const rows = await w.store.humanRequest.list({ task_id: taskId, status: "open" } as never);
      return (await requestViews(w.store, rows)).map((v) => ({ title: v.title, body: v.body }));
    },
    /**
     * Holds the next run of the task titled `title` open inside its folder (TM-5): `reached`
     * resolves once the run started (the PR executor holds the folder's lock), and the run goes
     * on only after `release`.
     */
    holdRun(title: string) {
      let reached!: () => void;
      let release!: () => void;
      const was = new Promise<void>((r) => {
        reached = r;
      });
      const released = new Promise<void>((r) => {
        release = r;
      });
      runHolds.set(title, async () => {
        runHolds.delete(title);
        reached();
        await released;
      });
      return { reached: was, release: () => release() };
    },
    /**
     * Holds the merge step's next call of `method` on GitHub open (R-lock): `reached` resolves
     * once the call is made, and nothing reaches GitHub until `release`.
     */
    hold(method: string) {
      let reached!: () => void;
      let release!: () => void;
      const was = new Promise<void>((r) => {
        reached = r;
      });
      holds.set(method, {
        reached,
        released: new Promise<void>((r) => {
          release = r;
        }),
      });
      return { reached: was, release: () => release() };
    },
  };
  return m;
}

describe("dependent branches stay true, composed (ADR 0111)", { timeout: 240_000 }, () => {
  it("(b) a chain of three with main moving before each merge, merged in order with merge commits: each task's own commit reaches main once, every PR is marked merged, nothing is rebuilt or force-pushed", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add styles", { dependsOn: [a.id] });
    const c = await m.runTask("Add footer", { dependsOn: [b.id] });
    for (const t of [a, b, c]) expect((await m.record(t.id)).state).toBe("left_to_you");
    const heads = new Map<string, string>();
    for (const t of [a, b, c]) heads.set(t.id, (await m.pr(t.id)).head.sha);
    await m.poll(); // the watcher's baseline: nothing to rebuild
    for (const [i, t] of [a, b, c].entries()) {
      await m.host.seedCommit(FULL, { [`docs/note-${i}.md`]: "notes\n" }, "main moved", "main");
      expect((await m.mergeByPerson(t.id)).status).toBe("merged");
      await m.poll();
    }
    for (const t of [a, b, c]) {
      expect(await m.pr(t.id)).toMatchObject({ merged: true, state: "closed" });
      expect(await m.record(t.id)).toMatchObject({ state: "merged", method: "merge" });
      // Its own file came to main in one commit: nothing was copied.
      expect(
        (await m.hostGit("log", "--format=%H", "main", "--", m.fileOf(t.title))).split("\n"),
      ).toHaveLength(1);
      // Its pull request still has the head it was reviewed with: no rebuild, no force-push.
      expect((await m.pr(t.id)).head.sha).toBe(heads.get(t.id));
      expect(m.forcedPushes((await m.pr(t.id)).head.ref)).toEqual([]);
    }
  });

  it("(c) the dependency squash-merged on GitHub: the watcher's report rebuilds the dependent onto main, the dependency is no longer waiting, and the dependent merges without a conflict", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prA = await m.prNumber(a.id);
    const prB = await m.prNumber(b.id);
    expect(await m.prCommits(prB)).toContain("Add page");
    const reviewed = await m.record(b.id);
    // The person clicks Squash and merge on GitHub's website.
    await m.github.mergePullRequest(REPO, prA, { method: "squash" });
    await m.poll();
    // The dependency's record says what GitHub did: merged, by squash.
    expect(await m.record(a.id)).toMatchObject({ state: "merged", method: "squash" });
    // The dependent's pull request now holds only its own work, on top of main.
    expect(await m.prCommits(prB)).toEqual(["Add footer"]);
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
    expect(m.forcedPushes((await m.pr(b.id)).head.ref)).toHaveLength(1);
    expect((await m.pr(b.id)).body).not.toContain("Builds on");
    // Its own change is the one reviewed: the record follows the new head and still waits for
    // the person (level 2), with no card.
    const moved = await m.record(b.id);
    expect(moved).toMatchObject({ state: "left_to_you", own_change_id: reviewed.own_change_id });
    expect(moved.reviewed_head_sha).toBe((await m.pr(b.id)).head.sha);
    expect(moved.reviewed_head_sha).not.toBe(reviewed.reviewed_head_sha);
    expect(await m.cards(b.id)).toEqual([]);
    // It merges without a conflict, and main has the page once (its squash) and the footer.
    expect((await m.mergeByPerson(b.id)).status).toBe("merged");
    expect(
      (await m.hostGit("log", "--format=%s", "main", "--", m.fileOf("Add page"))).split("\n"),
    ).toEqual([`Add page (#${prA})`]);
    expect(await m.hostGit("ls-tree", "-r", "--name-only", "main")).toContain(
      m.fileOf("Add footer"),
    );
  });

  it("(c) a chain of three, the first squash-merged on GitHub: the second is rebuilt onto main and the third follows it (bench walk, 2026-11-03), nothing is voided and both merge in order", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const c = await m.runTask("Add notes", { dependsOn: [b.id] });
    const [prA, prB, prC] = [
      await m.prNumber(a.id),
      await m.prNumber(b.id),
      await m.prNumber(c.id),
    ];
    await m.github.mergePullRequest(REPO, prA, { method: "squash" });
    await m.poll();
    expect(await m.prCommits(prB)).toEqual(["Add footer"]);
    // C holds B's rebuilt branch and its own commit, nothing of A.
    expect(await m.prFiles(prC)).toEqual([m.fileOf("Add footer"), m.fileOf("Add notes")].sort());
    expect(await m.prCommits(prC)).not.toContain("Add page");
    expect((await m.pr(c.id)).body).toContain(`Builds on #${prB} (not merged yet)`);
    // Neither review is void: both still wait for the person with their own sentence.
    for (const t of [b, c]) {
      const r = await m.record(t.id);
      expect(r.state).toBe("left_to_you");
      expect(r.last_outcome).toBe("not_allowed");
      expect(r.reviewed_head_sha).toBe((await m.pr(t.id)).head.sha);
    }
    expect(await m.cards(c.id)).toEqual([]);
    // Merged in order, each one cleanly; main has each task's change once.
    expect((await m.mergeByPerson(b.id)).status).toBe("merged");
    await m.poll();
    expect((await m.mergeByPerson(c.id)).status).toBe("merged");
    for (const t of [a, b, c])
      expect(
        (await m.hostGit("log", "--format=%H", "main", "--", m.fileOf(t.title))).split("\n"),
      ).toHaveLength(1);
  });

  it("(c) a chain of three whose middle task's folder is busy when the first is squash-merged: once the middle is free, the third's pull request holds none of the first's original commits (R-chain)", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const c = await m.runTask("Add notes", { dependsOn: [b.id] });
    const [prA, prB, prC] = [
      await m.prNumber(a.id),
      await m.prNumber(b.id),
      await m.prNumber(c.id),
    ];
    await m.poll();
    // B's folder holds a change nobody committed: B cannot be rebuilt while it is there.
    const scratch = join(m.worktreeRoot, safeSegment(b.id), "scratch.txt");
    writeFileSync(scratch, "trying something\n");
    await m.github.mergePullRequest(REPO, prA, { method: "squash" });
    await m.poll();
    expect(await m.prCommits(prB)).toContain("Add page");
    // The folder is free again: the next poll rebuilds B, and C follows the rebuilt B.
    rmSync(scratch);
    await m.poll();
    expect(await m.prCommits(prB)).toEqual(["Add footer"]);
    expect(await m.prCommits(prC)).not.toContain("Add page");
    expect(await m.prFiles(prC)).toEqual([m.fileOf("Add footer"), m.fileOf("Add notes")].sort());
    expect((await m.pr(c.id)).body).toContain(`Builds on #${prB} (not merged yet)`);
    // Neither review is void, nothing is owed: both wait for the person on their new heads.
    for (const t of [b, c]) {
      const r = await m.record(t.id);
      expect(r).toMatchObject({ state: "left_to_you", rebuild_owed_for: null });
      expect(r.last_outcome).toBe("not_allowed");
      expect(r.reviewed_head_sha).toBe((await m.pr(t.id)).head.sha);
    }
    expect(await m.cards(c.id)).toEqual([]);
    // A later poll changes nothing more; the chain merges in order, cleanly, each change once.
    const heads = [(await m.pr(b.id)).head.sha, (await m.pr(c.id)).head.sha];
    await m.poll();
    expect([(await m.pr(b.id)).head.sha, (await m.pr(c.id)).head.sha]).toEqual(heads);
    expect((await m.mergeByPerson(b.id)).status).toBe("merged");
    await m.poll();
    expect((await m.mergeByPerson(c.id)).status).toBe("merged");
    for (const t of [a, b, c])
      expect(
        (await m.hostGit("log", "--format=%H", "main", "--", m.fileOf(t.title))).split("\n"),
      ).toHaveLength(1);
  });

  it("(c) the dependent changes the dependency's own file (live check 1's second chain): after a squash on GitHub it is rebuilt with only its own commit and merges with no conflict", async () => {
    const m = await chainWorld({ level: 2 });
    m.writes.set("Add page", { "src/page.ts": 'export const title = "Hello";\n' });
    const a = await m.runTask("Add page");
    m.writes.set("Change the page", {
      "src/page.ts": 'export const title = "Hello";\nexport const footer = "Bye";\n',
    });
    const b = await m.runTask("Change the page", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    await m.github.mergePullRequest(REPO, await m.prNumber(a.id), { method: "squash" });
    await m.poll();
    expect(await m.prCommits(prB)).toEqual(["Change the page"]);
    expect(await m.prFiles(prB)).toEqual(["src/page.ts"]);
    expect((await m.record(b.id)).last_outcome).toBe("not_allowed");
    expect((await m.mergeByPerson(b.id)).status).toBe("merged");
    expect(await m.hostGit("show", "main:src/page.ts")).toContain('footer = "Bye"');
  });

  it("(d) a dependency closed without merging: the dependent is rebuilt without it, its review is void (one sentence, one card), and a merge the gate would make unattended (Merge automatically after review) does not happen", async () => {
    const m = await chainWorld({ level: 2, mode: "after_review" });
    // A waits for the person (its checks fail), B's checks are still running when it is accepted.
    const a = await m.runTask("Add page", {
      afterPr: (pr) => m.check(pr.headSha, "completed", "failure"),
    });
    expect((await m.pr(a.id)).merged).toBe(false);
    const b = await m.runTask("Add footer", {
      dependsOn: [a.id],
      afterPr: (pr) => m.check(pr.headSha, "in_progress"),
    });
    expect(await m.record(b.id)).toMatchObject({ state: "waiting_checks" });
    const prA = await m.prNumber(a.id);
    const prB = await m.prNumber(b.id);
    // The person closes the dependency's pull request.
    await m.close(a.id);
    await m.poll();
    expect(await m.record(a.id)).toMatchObject({
      state: "left_to_you",
      sentence: `#${prA} was closed without merging.`,
    });
    // B no longer carries A's work, on the host.
    const branchB = (await m.pr(b.id)).head.ref;
    expect(await m.hostGit("ls-tree", "-r", "--name-only", branchB)).not.toContain(
      m.fileOf("Add page"),
    );
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
    const sentence = `#${prB} was rebuilt without #${prA}, which was closed. It was reviewed with #${prA}'s changes, so it waits for you: look at it, then merge it or redo the task.`;
    expect(await m.record(b.id)).toMatchObject({ state: "left_to_you", sentence });
    // One card, titled by the task and the pull request it was rebuilt without.
    expect(await m.cards(b.id)).toEqual([
      { title: `"Add footer" was rebuilt without pull request #${prA}`, body: sentence },
    ]);
    // Its checks pass on the rebuilt head: still nothing merges it unattended.
    await m.check((await m.pr(b.id)).head.sha, "completed", "success");
    await m.poll();
    await m.merge.retryWaiting();
    expect((await m.pr(b.id)).merged).toBe(false);
    expect((await m.record(b.id)).state).toBe("left_to_you");
  });

  /** A closes without merging; B, built on it, is rebuilt without it: its card. */
  async function rebuiltWithout() {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    await m.close(a.id);
    await m.poll();
    const rows = await m.w.store.humanRequest.list({ task_id: b.id, status: "open" } as never);
    const [view] = await requestViews(m.w.store, rows);
    if (!view || !rows[0]) throw new Error("no rebuild card");
    return { m, b, prB, row: rows[0], view };
  }
  const answerCard = async (
    m: Awaited<ReturnType<typeof chainWorld>>,
    row: { id: string; version: number },
    label: string,
  ) => {
    await m.w.store.humanRequest.answer(row.id, row.version, label, m.w.human);
    return syncPrAnswers({
      store: m.w.store,
      clock: m.w.clock,
      humanId: m.w.human,
      agentId: m.w.alice,
      merge: m.merge,
    });
  };

  it("the rebuild card offers Merge and Redo, never 'I merged it' while the pull request is open; Merge merges it through the merge step and the card says so (R-rebuildcard)", async () => {
    const { m, b, prB, row, view } = await rebuiltWithout();
    expect(view.choices?.map((c) => c.label)).toEqual(["Merge", "Redo"]);
    expect(view.choices?.map((c) => c.label)).not.toContain("I merged it");
    expect(view.choices?.[0]?.explain).toBe(
      `Merges #${prB} as it is now, as Merge on the Overview does.`,
    );
    const rowsBefore = m.audit.entries.filter((e) => e.tool === MERGE_PR_TOOL).length;
    const done = await answerCard(m, row, view.choices?.[0]?.label ?? "");
    expect(done.merging).toBe(1);
    expect((await m.pr(b.id)).merged).toBe(true);
    expect(await m.record(b.id)).toMatchObject({ state: "merged", approval: "person" });
    // Gated calls with the person's approval in their audit rows (the first finds the rebuilt
    // head and follows it, as the Overview's Merge does, since the task's own change is the one
    // reviewed).
    const rows = m.audit.entries.filter((e) => e.tool === MERGE_PR_TOOL).slice(rowsBefore);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.allowed && r.inputSummary.includes(`the person ${m.w.human}`))).toBe(
      true,
    );
    // The task's reason never says "merged by you" for a merge it made.
    expect((await m.w.store.task.mustGet(b.id)).reason).not.toMatch(/merged by you/);
    const answered = await m.w.store.humanRequest.mustGet(row.id);
    const [after] = await requestViews(m.w.store, [answered]);
    expect(after?.outcome).toBe(`Merged #${prB}.`);
  });

  it("the rebuild card's Redo makes the task ready again; nothing is merged (R-rebuildcard)", async () => {
    const { m, b, row, view } = await rebuiltWithout();
    const done = await answerCard(m, row, view.choices?.[1]?.label ?? "");
    expect(done.redone).toBe(1);
    expect((await m.w.store.task.mustGet(b.id)).status).toBe("ready");
    expect((await m.pr(b.id)).merged).toBe(false);
    const answered = await m.w.store.humanRequest.mustGet(row.id);
    const [after] = await requestViews(m.w.store, [answered]);
    // S-2 (d1109-starts-engine): no session is running and this one-shot has no prepare port,
    // so the Done line promises no session.
    expect(after?.outcome).toBe("Redone: the task is ready again.");
  });

  it("the rebuilt card's Redo also does the task again from main: one new commit of the task's own on main, not the old commit with the new one on top (fix-up of R-rebuildcard)", async () => {
    const { m, b, prB, row, view } = await rebuiltWithout();
    const redo = view.choices?.find((c) => c.label === "Redo");
    expect(redo?.explain).toBe("The task is done again from main; it runs at your next Start.");
    const oldHead = (await m.pr(b.id)).head.sha;
    expect((await answerCard(m, row, redo?.label ?? "")).redone).toBe(1);
    const ready = await m.w.store.task.mustGet(b.id);
    await m.w.store.task.patch(b.id, { attempt: ready.attempt + 1 });
    m.writes.set("Add footer", { [m.fileOf("Add footer")]: 'export const v = "redone";\n' });
    await m.session();
    expect((await m.w.store.task.mustGet(b.id)).status).toBe("done");
    const pr = await m.pr(b.id);
    expect(pr.number).toBe(prB);
    expect(pr.head.sha).not.toBe(oldHead);
    // Resumed, the branch would hold the rebuilt commit and the redo's on top of it.
    expect(await m.prCommits(prB)).toEqual(["Add footer"]);
    expect(await m.hostGit("rev-parse", `${pr.head.sha}^`)).toBe(
      await m.hostGit("rev-parse", "refs/heads/main"),
    );
  });

  it("the conflict rebuild card's Redo does the task again from main, as its line says: the next run starts the branch from main, the open pull request gets only the task's own work, and no second conflict card (fix-up of R-rebuildcard)", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    // The dependent edits its dependency's own file: the common chain.
    m.writes.set("Fix the page", { [m.fileOf("Add page")]: 'export const v = "fixed";\n' });
    const b = await m.runTask("Fix the page", { dependsOn: [a.id] });
    const prA = await m.prNumber(a.id);
    const prB = await m.prNumber(b.id);
    await m.close(a.id);
    await m.poll();
    const rows = await m.w.store.humanRequest.list({ task_id: b.id, status: "open" } as never);
    const [view] = await requestViews(m.w.store, rows);
    if (!view || !rows[0]) throw new Error("no rebuild card");
    expect(view.title).toBe(`"Fix the page" could not be rebuilt without pull request #${prA}`);
    const redo = view.choices?.find((c) => c.label === "Redo");
    expect(redo?.explain).toBe("The task is done again from main; it runs at your next Start.");
    const answered = await answerCard(m, rows[0], redo?.label ?? "");
    expect(answered.redone).toBe(1);
    // The stand-in executor names its run by the attempt: the redo is the next one.
    const ready = await m.w.store.task.mustGet(b.id);
    await m.w.store.task.patch(b.id, { attempt: ready.attempt + 1 });
    // The person's next Start runs it (the Redo only prepared it, ADR 0118).
    await m.session();
    const after = await m.w.store.task.mustGet(b.id);
    // Before: the run resumed the open pull request's branch, rebuilt it again, hit the same
    // conflict and stopped: needs_human, "merge conflict in src/add-page.ts", a second card.
    expect([after.status, /conflict/.test(after.reason ?? "")]).toEqual(["done", false]);
    const open = await m.cards(b.id);
    expect(
      open.filter((c) => /conflict|could not be rebuilt/i.test(`${c.title} ${c.body}`)),
    ).toEqual([]);
    // The same pull request, now with only the task's own work on main.
    expect(await m.prNumber(b.id)).toBe(prB);
    const pr = await m.pr(b.id);
    expect(pr.state).toBe("open");
    expect(await m.prCommits(prB)).toEqual(["Fix the page"]);
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add page")]);
    expect(await m.hostGit("rev-parse", `${pr.head.sha}^`)).toBe(
      await m.hostGit("rev-parse", "refs/heads/main"),
    );
    // Its merge record follows the new review: nothing is merged unattended.
    expect(pr.merged).toBe(false);
    expect((await m.record(b.id)).reviewed_head_sha).toBe(pr.head.sha);
  });

  it("(d) a dependency redone: the dependent is rebuilt without it at the next poll, its review is void", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prA = await m.prNumber(a.id);
    const prB = await m.prNumber(b.id);
    // Redo of A (the Tasks tab's Redo).
    const done = await m.w.store.task.mustGet(a.id);
    await m.w.store.task.reopen(a.id, done.version, "ready", "Redo asked by you");
    await m.poll();
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      sentence: `#${prB} was rebuilt without #${prA}, whose task was reopened. It was reviewed with #${prA}'s changes, so it waits for you: look at it, then merge it or redo the task.`,
    });
    // A later poll changes nothing more.
    const head = (await m.pr(b.id)).head.sha;
    await m.poll();
    expect((await m.pr(b.id)).head.sha).toBe(head);
  });

  it("(d) a dependency cancelled: the dependent is rebuilt without it at the next poll, its review is void", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prA = await m.prNumber(a.id);
    const prB = await m.prNumber(b.id);
    // Redone, then cancelled by the person before it ran again.
    const done = await m.w.store.task.mustGet(a.id);
    const ready = await m.w.store.task.reopen(a.id, done.version, "ready", "Redo asked by you");
    await m.w.store.task.transition(a.id, ready.version, "cancelled", "Cancelled by you", {
      humanId: m.w.human,
    });
    await m.poll();
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
    expect((await m.record(b.id)).sentence).toBe(
      `#${prB} was rebuilt without #${prA}, whose task was cancelled. It was reviewed with #${prA}'s changes, so it waits for you: look at it, then merge it or redo the task.`,
    );
  });

  it("(d) a rebuild that conflicts leaves the branch as it was and files one card naming the pull requests", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    // The dependent changes the dependency's own file.
    m.writes.set("Fix the page", { [m.fileOf("Add page")]: 'export const v = "fixed";\n' });
    const b = await m.runTask("Fix the page", { dependsOn: [a.id] });
    const prA = await m.prNumber(a.id);
    const prB = await m.prNumber(b.id);
    const head = (await m.pr(b.id)).head.sha;
    await m.close(a.id);
    await m.poll();
    expect((await m.pr(b.id)).head.sha).toBe(head);
    expect(m.forcedPushes((await m.pr(b.id)).head.ref)).toEqual([]);
    const sentence = `#${prB} could not be rebuilt without #${prA}, which was closed: both change ${m.fileOf("Add page")}. It waits for you: redo the task, or merge it on GitHub only if you want #${prA}'s changes too.`;
    expect(await m.record(b.id)).toMatchObject({ state: "left_to_you", sentence });
    const cards = await m.cards(b.id);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toEqual({
      title: `"Fix the page" could not be rebuilt without pull request #${prA}`,
      body: sentence,
    });
    // The next poll files no second card.
    await m.poll();
    expect(await m.cards(b.id)).toHaveLength(1);
  });

  it("a dependency closed while the dependent was being reviewed: the dependent is rebuilt before its merge and is not merged unattended", async () => {
    const m = await chainWorld({ level: 2, mode: "after_review" });
    const a = await m.runTask("Add page", {
      afterPr: (pr) => m.check(pr.headSha, "completed", "failure"),
    });
    const prA = await m.prNumber(a.id);
    const b = await m.runTask("Add footer", {
      dependsOn: [a.id],
      afterPr: async (pr) => {
        await m.check(pr.headSha, "completed", "success");
        // Closed after the run, while the critic reviews it.
        await m.close(a.id);
      },
    });
    const prB = await m.prNumber(b.id);
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      sentence: `#${prB} was rebuilt without #${prA}, which was closed. It was reviewed with #${prA}'s changes, so it waits for you: look at it, then merge it or redo the task.`,
    });
    await m.merge.retryWaiting();
    expect((await m.pr(b.id)).merged).toBe(false);
  });

  it("(e) a redo of a task whose pull request was squash-merged on GitHub: a new pull request from a fresh branch, and its merge record starts again (it is not reported merged)", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const first = await m.pr(a.id);
    await m.github.mergePullRequest(REPO, first.number, { method: "squash" });
    await m.poll();
    expect(await m.record(a.id)).toMatchObject({ state: "merged", method: "squash" });
    const done = await m.w.store.task.mustGet(a.id);
    await m.w.store.task.reopen(a.id, done.version, "ready", "Redo asked by you");
    // The stand-in executor names its run by the attempt: the redo is the next one.
    await m.w.store.task.patch(a.id, { attempt: done.attempt + 1 });
    m.writes.set("Add page", { [m.fileOf("Add page")]: 'export const v = "redone";\n' });
    await m.session();
    const redo = await m.pr(a.id);
    expect(redo.number).not.toBe(first.number);
    expect(redo).toMatchObject({ state: "open", merged: false });
    expect(redo.head.ref).toBe(`${first.head.ref}-r2`);
    // The old branch is still on GitHub; the redo's record waits for the person, not "merged".
    expect(await m.hostGit("rev-parse", "--verify", `refs/heads/${first.head.ref}`)).toMatch(
      /^[0-9a-f]{40}$/,
    );
    expect(await m.record(a.id)).toMatchObject({
      state: "left_to_you",
      pr_number: redo.number,
      merge_sha: null,
      method: null,
    });
    const left = m.w.events.filter((e) => e.type === "pr.merged" || e.type === "pr.left_open");
    expect(left.at(-1)?.type).toBe("pr.left_open");
  });

  it("a merge the dependency's PR got inside the dependent's merge commit marks its record merged (merge-record's leftover)", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    expect((await m.mergeByPerson(b.id)).status).toBe("merged");
    // GitHub marks A's pull request merged: its commits reached main with B's.
    expect(await m.pr(a.id)).toMatchObject({ merged: true });
    expect((await m.record(a.id)).state).toBe("left_to_you");
    await m.poll();
    expect(await m.record(a.id)).toMatchObject({ state: "merged", method: "merge" });
  });

  /** `p`, or a failure that says what never happened (a real-time wait: never on CI's speed). */
  const within = <T>(p: Promise<T>, what: string): Promise<T> =>
    Promise.race([
      p,
      new Promise<T>((_, reject) =>
        setTimeout(() => reject(new Error(`${what} within 20 s`)), 20_000),
      ),
    ]);
  const withoutA = (prB: number, prA: number) =>
    `#${prB} was rebuilt without #${prA}, which was closed. It was reviewed with #${prA}'s changes, so it waits for you: look at it, then merge it or redo the task.`;

  it("a dependency closed while the person's Merge brings main into the dependent: the rebuild waits for the merge step's git, and the head that still holds the closed work is never merged (R-lock)", async () => {
    const m = await chainWorld({ level: 2 });
    // The branch must be up to date with main: Merge brings main in first, in B's folder.
    m.host.setBranchRules(FULL, "main", [
      {
        type: "required_status_checks",
        parameters: { strict_required_status_checks_policy: true, required_status_checks: [] },
      },
    ]);
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    await m.poll();
    await m.host.seedCommit(FULL, { "docs/notes.md": "notes\n" }, "main moved", "main");
    const headB = (await m.pr(b.id)).head.sha;
    // The person presses Merge on B; the merge step is bringing main into B's folder (it reads
    // the checks on the head before it merges main in) when the person closes A on GitHub.
    const held = m.hold("listCheckRuns");
    const merging = m.mergeByPerson(b.id);
    await within(held.reached, "the merge step did not start bringing main in");
    await m.close(a.id);
    await m.poll();
    // The watcher's rebuild did not touch B's folder or branch while the merge step works there:
    // it is owed, and B's merge cannot go ahead before it ran.
    expect((await m.pr(b.id)).head.sha).toBe(headB);
    expect((await m.record(b.id)).rebuild_owed_for).toBe(a.id);
    held.release();
    const out = await within(merging, "the merge did not end");
    expect(out.status).not.toBe("merged");
    expect((await m.pr(b.id)).merged).toBe(false);
    // The next poll runs the owed rebuild: B holds only its own work, its review is void, one card.
    await m.poll();
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      sentence: withoutA(prB, prA),
      rebuild_owed_for: null,
    });
    expect(await m.cards(b.id)).toEqual([
      { title: `"Add footer" was rebuilt without pull request #${prA}`, body: withoutA(prB, prA) },
    ]);
    // Nothing merges it later by itself.
    await m.merge.retryWaiting();
    await m.poll();
    expect((await m.pr(b.id)).merged).toBe(false);
  });

  it("a dependency closed while the merge call is held open on GitHub: the rebuild pushes first, GitHub refuses the old head, and the record keeps the rebuild's word (R-lock)", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    await m.poll();
    const held = m.hold("mergePullRequest");
    const merging = m.mergeByPerson(b.id);
    await within(held.reached, "the merge step did not call GitHub's merge");
    await m.close(a.id);
    await m.poll();
    held.release();
    const out = await within(merging, "the merge did not end");
    expect(out.status).not.toBe("merged");
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
    // GitHub's refusal of the old head does not replace what the rebuild said.
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      sentence: withoutA(prB, prA),
    });
    expect(await m.cards(b.id)).toHaveLength(1);
  });

  it("an open pull request that conflicts with main once another merges: one card after one poll, none more at the next, Merge no longer offered; once the person resolves it on GitHub, their commit is not the reviewed version, so the row still offers no Merge and the one card says it changed after the review (R-conflict)", async () => {
    const m = await chainWorld({ level: 2 });
    m.writes.set("Write the page", { "index.html": "<h1>one</h1>\n" });
    m.writes.set("Write the other page", { "index.html": "<h1>two</h1>\n" });
    const a = await m.runTask("Write the page");
    const b = await m.runTask("Write the other page");
    const prB = await m.prNumber(b.id);
    await m.poll();
    expect(await m.cards(b.id)).toEqual([]);
    // The person merges the first; the second now changes the same lines as main.
    expect((await m.mergeByPerson(a.id)).status).toBe("merged");
    expect((await m.pr(b.id)).mergeable).toBe(false);
    await m.poll();
    const sentence = `#${prB} conflicts with main in index.html: resolve the conflict on GitHub, or redo the task.`;
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "conflict",
      sentence,
    });
    const rows = await m.w.store.humanRequest.list({ task_id: b.id, status: "open" } as never);
    const views = await requestViews(m.w.store, rows);
    expect(views.map((v) => ({ title: v.title, body: v.body }))).toEqual([
      { title: `"Write the other page" conflicts with main`, body: sentence },
    ]);
    expect(views[0]?.choices?.map((c) => c.label)).toEqual(["Redo", "Leave it open"]);
    // The next poll files nothing more.
    await m.poll();
    expect(await m.cards(b.id)).toHaveLength(1);
    // The person resolves it on GitHub, as the notice says (main's version kept on the branch):
    // a commit after the review. Before (the review of leftovers7-merge2): the record went back
    // to no sentence and Merge was offered again, and the person's Merge was then refused ("#N
    // changed after the review") with a second card.
    const reviewed = (await m.record(b.id)).reviewed_head_sha;
    await m.host.seedCommit(
      FULL,
      { "index.html": "<h1>one</h1>\n" },
      "Resolve",
      (await m.pr(b.id)).head.ref,
    );
    const resolved = await m.pr(b.id);
    expect([resolved.mergeable, resolved.head.sha === reviewed]).toEqual([true, false]);
    await m.poll();
    // W15B-11 (w15-words): where each way out is.
    const moved = `#${prB} changed after the review: look at the new commits, then merge it yourself on GitHub, or redo the task from its row in Tasks.`;
    // The head-moved word the merge step itself gives (no Merge on the Overview: `NO_CLICK`).
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "head_moved",
      sentence: moved,
      reviewed_head_sha: reviewed,
    });
    // Still one card, saying so, with what the person can do now.
    const open = await m.w.store.humanRequest.list({ task_id: b.id, status: "open" } as never);
    const later = await requestViews(m.w.store, open);
    expect(later.map((v) => ({ title: v.title, body: v.body }))).toEqual([
      {
        // W15B-11 (w15-words): titled by what happened.
        title: '"Write the other page" changed after the review',
        body: moved,
      },
    ]);
    expect(later[0]?.choices?.map((c) => c.label)).toEqual(["Redo", "Leave it open"]);
    // Its Details say what to do now, not how to resolve a conflict that is gone.
    // W15B-11 (w15-words): no "ask for a new review", which nothing offers.
    expect(later[0]?.details).toEqual([
      "Look at the commits pushed after the review",
      "Merge it yourself on GitHub, or redo the task from its row in Tasks",
    ]);
    // Nothing more at the next poll, and nothing merged.
    await m.poll();
    expect(await m.cards(b.id)).toHaveLength(1);
    expect((await m.record(b.id)).last_outcome).toBe("head_moved");
    expect((await m.pr(b.id)).merged).toBe(false);
  });

  it("a conflict that goes away on main (the conflicting change taken out again) leaves the reviewed version as it was: the card closes, Merge is offered again, and the person's Merge merges it (R-conflict fix-up)", async () => {
    const m = await chainWorld({ level: 2 });
    m.writes.set("Retitle the app", { "README.md": "# one\n" });
    m.writes.set("Retitle the app again", { "README.md": "# two\n" });
    const a = await m.runTask("Retitle the app");
    const b = await m.runTask("Retitle the app again");
    const prB = await m.prNumber(b.id);
    expect((await m.mergeByPerson(a.id)).status).toBe("merged");
    await m.poll();
    expect(await m.record(b.id)).toMatchObject({
      last_outcome: "conflict",
      sentence: `#${prB} conflicts with main in README.md: resolve the conflict on GitHub, or redo the task.`,
    });
    expect(await m.cards(b.id)).toHaveLength(1);
    // Someone puts main's title back: the reviewed head merges cleanly as it is.
    const reviewed = (await m.record(b.id)).reviewed_head_sha;
    await m.host.seedCommit(FULL, { "README.md": "# app\n" }, "Put the title back", "main");
    const pr = await m.pr(b.id);
    expect([pr.mergeable, pr.head.sha]).toEqual([true, reviewed]);
    await m.poll();
    expect(await m.cards(b.id)).toEqual([]);
    // It says again what it said before the notice (TM-7, leftovers7-tailmerge: before, an
    // empty sentence, which lost words such as a rebuild's warning); the row offers Merge with
    // no sentence, as it did then.
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "not_allowed",
      sentence: `#${prB} waits for you to merge it: press Merge on the Overview.`,
      reviewed_head_sha: reviewed,
    });
    const overview = await new ProjectPullRequests({ store: m.w.store, host: m.github }).view(
      await m.w.store.project.mustGet(m.w.project),
    );
    expect(overview.waiting.find((w) => w.number === prB)?.merge).toMatchObject({
      state: "left_to_you",
      canMerge: true,
      sentence: null,
    });
    // The Merge the row offers again works.
    expect((await m.mergeByPerson(b.id)).status).toBe("merged");
    expect((await m.pr(b.id)).merged).toBe(true);
    expect(await m.hostGit("show", "main:README.md")).toBe("# two");
  });

  it("the conflict notice's Redo does the task again from main, as its line says: the session the person starts next ends with the same pull request merging cleanly, no second card, and the person's Merge merges it (R-conflict fix-up)", async () => {
    const m = await chainWorld({ level: 2 });
    m.writes.set("Write the page", { "index.html": "<h1>one</h1>\n" });
    m.writes.set("Write the other page", { "index.html": "<h1>two</h1>\n" });
    const a = await m.runTask("Write the page");
    const b = await m.runTask("Write the other page");
    const prB = await m.prNumber(b.id);
    expect((await m.mergeByPerson(a.id)).status).toBe("merged");
    await m.poll();
    const rows = await m.w.store.humanRequest.list({ task_id: b.id, status: "open" } as never);
    const [view] = await requestViews(m.w.store, rows);
    if (!view || !rows[0]) throw new Error("no conflict card");
    expect(view.title).toBe(`"Write the other page" conflicts with main`);
    // The answer the Inbox sends: the card's own option.
    const redo = view.choices?.find((c) => c.label === "Redo");
    expect(redo?.explain).toBe("The task is done again from main; it runs at your next Start.");
    expect((await answerCard(m, rows[0], redo?.label ?? "")).redone).toBe(1);
    // The stand-in executor names its run by the attempt: the redo is the next one.
    const ready = await m.w.store.task.mustGet(b.id);
    expect(ready.status).toBe("ready");
    await m.w.store.task.patch(b.id, { attempt: ready.attempt + 1 });
    // The person's next Start runs it (the Redo only prepared it, ADR 0118).
    await m.session();
    const after = await m.w.store.task.mustGet(b.id);
    // Before: the run resumed the open pull request's branch, its rebase onto main conflicted in
    // index.html, and the task stopped with a second card in git words ("Rebase of fr/... onto
    // main conflicts in ...", I resolved it / Drop the branch / Cancel the task).
    expect([after.status, /conflict/i.test(after.reason ?? "")]).toEqual(["done", false]);
    expect(
      (await m.cards(b.id)).filter((c) => /conflict|rebase/i.test(`${c.title} ${c.body}`)),
    ).toEqual([]);
    // The same pull request, with only the task's own work on main, merging cleanly.
    expect(await m.prNumber(b.id)).toBe(prB);
    const pr = await m.pr(b.id);
    expect([pr.state, pr.merged, pr.mergeable]).toEqual(["open", false, true]);
    expect(await m.prCommits(prB)).toEqual(["Write the other page"]);
    expect(await m.hostGit("rev-parse", `${pr.head.sha}^`)).toBe(
      await m.hostGit("rev-parse", "refs/heads/main"),
    );
    // Its record follows the new review and waits for the person's Merge, as any accept does in
    // "You press Merge"; the poll says nothing more.
    await m.poll();
    expect(await m.cards(b.id)).toEqual([]);
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "not_allowed",
      sentence: `#${prB} waits for you to merge it: press Merge on the Overview.`,
      reviewed_head_sha: pr.head.sha,
    });
    expect((await m.mergeByPerson(b.id)).status).toBe("merged");
    expect(await m.hostGit("show", "main:index.html")).toBe("<h1>two</h1>");
  });

  it("two unmerged dependencies that conflict: the dependent waits with one Inbox card naming both pull requests (W6-22)", async () => {
    const m = await chainWorld({ level: 2 });
    m.writes.set("Write the page", { "index.html": "<h1>one</h1>\n" });
    m.writes.set("Write the other page", { "index.html": "<h1>two</h1>\n" });
    const a = await m.runTask("Write the page");
    const b = await m.runTask("Write the other page");
    const c = await m.runTask("Check both pages", { dependsOn: [a.id, b.id] });
    expect(c.status).toBe("needs_human");
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    const cards = await m.cards(c.id);
    expect(cards).toHaveLength(1);
    expect(`${cards[0]?.title} ${cards[0]?.body}`).toContain(
      `"Write the other page" (pull request #${prB}) and "Write the page" (pull request #${prA}) both change index.html`,
    );
  });
});

/**
 * Leftovers of waves 12 and 14, merge side (leftovers7-tailmerge, wave 13), composed as above:
 * the runner, the PR executor, the critic, the merge step, the watcher and the fake GitHub.
 */
describe("leftovers7-tailmerge, wave 13", { timeout: 240_000 }, () => {
  type ChainWorld = Awaited<ReturnType<typeof chainWorld>>;
  /** The person's answer, as the Inbox sends it (one of the card's options), then applied. */
  const answer = async (m: ChainWorld, row: { id: string; version: number }, label: string) => {
    await m.w.store.humanRequest.answer(row.id, row.version, label, m.w.human);
    return syncPrAnswers({
      store: m.w.store,
      clock: m.w.clock,
      humanId: m.w.human,
      agentId: m.w.alice,
      merge: m.merge,
    });
  };
  /** What the Overview lists (GET /projects/:id/pull-requests) and what the Tasks row says. */
  const screens = async (m: ChainWorld, taskId: string) => {
    const project = await m.w.store.project.mustGet(m.w.project);
    const view = await new ProjectPullRequests({ store: m.w.store, host: m.github }).view(project);
    const tasks = await m.w.store.task.list({ project_id: m.w.project } as never);
    const ctx = await loadTaskDisplayContext(m.w.store, tasks, null);
    const task = await m.w.store.task.mustGet(taskId);
    return { waiting: view.waiting, row: taskDisplay(task, ctx) };
  };
  /** A runs and its pull request merges; B, on the same lines, then conflicts with main. */
  async function conflictingPair() {
    const m = await chainWorld({ level: 2 });
    m.writes.set("Write the page", { "index.html": "<h1>one</h1>\n" });
    m.writes.set("Write the other page", { "index.html": "<h1>two</h1>\n" });
    const a = await m.runTask("Write the page");
    const b = await m.runTask("Write the other page");
    const prB = await m.prNumber(b.id);
    expect((await m.mergeByPerson(a.id)).status).toBe("merged");
    return { m, a, b, prB };
  }
  /** B's next attempt (the stand-in names its run by the attempt), whose run changes nothing. */
  const redoChangingNothing = async (m: ChainWorld, taskId: string) => {
    const ready = await m.w.store.task.mustGet(taskId);
    expect(ready.status).toBe("ready");
    await m.w.store.task.patch(taskId, { attempt: ready.attempt + 1 });
    // Main already says what the task says: done again from main, it changes nothing.
    m.writes.set(ready.title, { "index.html": "<h1>one</h1>\n" });
    await m.session();
    return m.w.store.task.mustGet(taskId);
  };

  it("the conflict notice's Redo whose run changes nothing: no empty pull request is left open and offered for Merge; the task fails in one sentence and the Overview lists nothing for it (TM-1)", async () => {
    const { m, b, prB } = await conflictingPair();
    await m.poll();
    const rows = await m.w.store.humanRequest.list({ task_id: b.id, status: "open" } as never);
    const [view] = await requestViews(m.w.store, rows);
    if (!view || !rows[0]) throw new Error("no conflict card");
    const redo = view.choices?.find((c) => c.label === "Redo");
    expect((await answer(m, rows[0], redo?.label ?? "")).redone).toBe(1);
    const after = await redoChangingNothing(m, b.id);
    // Before: the run committed nothing, main's head was force-pushed to the open pull request,
    // the task was accepted and the empty pull request waited for the person's Merge.
    const sentence = `The redo from main changed nothing, so #${prB} was closed.`;
    expect([after.status, after.reason]).toEqual(["failed", sentence]);
    const pr = await m.pr(b.id);
    expect([pr.state, pr.merged]).toEqual(["closed", false]);
    expect(await m.hostGit("rev-parse", `refs/heads/${pr.head.ref}`)).not.toBe(
      await m.hostGit("rev-parse", "refs/heads/main"),
    );
    await m.poll();
    const { waiting, row } = await screens(m, b.id);
    expect(waiting.map((w) => w.number)).not.toContain(prB);
    expect(row.label).toBe(`Failed: ${sentence}`);
    // Its record offers nothing more: the pull request was closed.
    expect(await m.record(b.id)).toMatchObject({ state: "left_to_you", last_outcome: "closed" });
  });

  for (const mainMoves of [true, false]) {
    it(`a done task redone while its merge waits for its checks${mainMoves ? ", main moved" : ", main where it was"}: the watcher's poll still delivers a comment while the redo runs, and the old head is not merged (TM-5)`, async () => {
      const m = await chainWorld({ level: 2, mode: "after_review" });
      const a = await m.runTask("Add page", {
        afterPr: (pr) => m.check(pr.headSha, "in_progress"),
      });
      expect(await m.record(a.id)).toMatchObject({ state: "waiting_checks" });
      const pr = await m.pr(a.id);
      // Someone else comments on pull requests: a person the watcher hears.
      m.host.createUser({ login: "bob", name: "Bob", email: "bob@example.test" });
      m.host.addCollaborator(FULL, "bob");
      const bob = m.host.createToken({ owner: "bob", kind: "classic", scopes: ["repo"] }).token;
      await m.poll();
      // The person presses Redo on the done task, and its session's run starts (held open: it
      // keeps the task's folder, as a real run does for minutes).
      const done = await m.w.store.task.mustGet(a.id);
      await m.w.store.task.reopen(a.id, done.version, "ready", "Redo asked by you");
      await m.w.store.task.patch(a.id, { attempt: done.attempt + 1 });
      const held = m.holdRun("Add page");
      const session = m.session();
      try {
        await held.reached;
        // Meanwhile the old head's checks pass, main may move on (someone else's merge), and
        // Bob comments on the pull request.
        await m.check(pr.head.sha, "completed", "success");
        if (mainMoves)
          await m.host.seedCommit(FULL, { "other.txt": "other\n" }, "Someone's change", "main");
        const res = await fetch(`${m.host.baseUrl}/repos/${FULL}/issues/${pr.number}/comments`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${bob}`,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ body: "Please also add a footer." }),
        });
        expect(res.status).toBe(201);
        // Before: the retry pass, which the poll awaits, took the waiting record. With main
        // moved, the gate's look at it waited for the folder's lock until the redo's run ended:
        // no event, no copy refresh, no conflict notice for that long. With main where it was,
        // the pass merged the old head while the task was being done again.
        const polled = m.watcher.pollOnce();
        const outcome = await Promise.race([
          polled.then((r) => ({ done: true as const, r })),
          new Promise<{ done: false }>((r) => setTimeout(() => r({ done: false }), 15_000)),
        ]);
        expect(
          outcome.done,
          "the watcher's poll did not end within 15 s while the redo's run held the task's folder",
        ).toBe(true);
        const events = outcome.done ? outcome.r.events : [];
        expect(events.map((e) => (e.kind === "comment" ? e.comment.body : e.kind))).toContain(
          "Please also add a footer.",
        );
        // The old head is never merged while the task is being done again.
        expect((await m.pr(a.id)).merged).toBe(false);
        expect((await m.record(a.id)).state).toBe("waiting_checks");
      } finally {
        held.release();
        await session;
      }
    });
  }

  it("Merge pressed while a rebuild is owed because the task's folder holds changes nobody committed: the Overview row and the Tasks row say why it waits and what to do, never 'Merging…'; the warning is logged once (TM-4)", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    // Someone left a change in B's folder (a conflict card's steps, a look by hand).
    const left = join(m.worktreeRoot, safeSegment(b.id), "notes.txt");
    writeFileSync(left, "my notes\n");
    const warned: string[] = [];
    const off = Logger.addSink((r) => {
      if (r.msg.includes("its worktree has uncommitted changes")) warned.push(r.msg);
    });
    try {
      await m.close(a.id);
      await m.poll();
      expect((await m.record(b.id)).rebuild_owed_for).toBe(a.id);
      // The person presses Merge on B's row: the merge waits for the rebuild (R-lock).
      const project = await m.w.store.project.mustGet(m.w.project);
      const prs = new ProjectPullRequests({ store: m.w.store, host: m.github, merge: m.merge });
      await prs.merge(project, prB, m.w.human);
      await prs.idle();
      expect((await m.pr(b.id)).merged).toBe(false);
      const sentence = `#${prB} waits for changes left in its task's folder: take them out or redo the task.`;
      // Before: the row read "Merging…" (state queued) and the Tasks row "Accepted · merging",
      // with no reason, until the folder was cleaned.
      const { waiting, row } = await screens(m, b.id);
      expect(waiting.find((w) => w.number === prB)?.merge).toMatchObject({
        state: "waiting_checks",
        canMerge: false,
        sentence,
      });
      expect(row).toMatchObject({ label: "Accepted · merge waits for you", detail: sentence });
      // More polls and retries: the merge still waits, and the warning was logged once.
      await m.poll();
      await m.poll();
      expect((await m.pr(b.id)).merged).toBe(false);
      expect(warned).toHaveLength(1);
      // The change put away: the next poll rebuilds B, and the wait's words are gone.
      rmSync(left);
      await m.poll();
      const after = await m.record(b.id);
      expect(after.rebuild_owed_for).toBeNull();
      expect(after.last_outcome).not.toBe("owed_folder_changes");
      const again = await screens(m, b.id);
      expect(again.row.detail ?? "").not.toContain("waits for the changes left");
      expect(again.waiting.find((w) => w.number === prB)?.merge?.sentence ?? "").not.toContain(
        "waits for the changes left",
      );
    } finally {
      off();
    }
  });

  it("a record rebuilt without its dependency that then conflicts with main, and the conflict goes away on main: the row and the card say again what they said before the notice, with the Merge they offered (TM-7)", async () => {
    const m = await chainWorld({ level: 2 });
    m.writes.set("Retitle the app", { "README.md": "# footer\n" });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Retitle the app", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    // A is closed: B is rebuilt without it, and waits for the person with its warning.
    await m.close(a.id);
    await m.poll();
    const warning = `#${prB} was rebuilt without #${prA}, which was closed. It was reviewed with #${prA}'s changes, so it waits for you: look at it, then merge it or redo the task.`;
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "rebuilt_without",
      sentence: warning,
    });
    const rowOf = async () => (await screens(m, b.id)).waiting.find((w) => w.number === prB);
    expect((await rowOf())?.merge).toMatchObject({ canMerge: true, sentence: warning });
    const head = (await m.pr(b.id)).head.sha;
    // Someone changes the same line on main: the notice.
    await m.host.seedCommit(FULL, { "README.md": "# other\n" }, "Retitle on main", "main");
    await m.poll();
    expect((await m.record(b.id)).last_outcome).toBe("conflict");
    expect((await rowOf())?.merge).toMatchObject({ state: "blocked", canMerge: false });
    // The change on main is taken back: B's head is the one the row offered Merge for.
    await m.host.seedCommit(FULL, { "README.md": "# app\n" }, "Put the title back", "main");
    expect([(await m.pr(b.id)).mergeable, (await m.pr(b.id)).head.sha]).toEqual([true, head]);
    await m.poll();
    // Before: the record went to "changed after the review" (its reviewed head is the one
    // before the rebuild), or with an empty sentence, and the warning was gone.
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "rebuilt_without",
      sentence: warning,
    });
    expect((await rowOf())?.merge).toMatchObject({
      state: "left_to_you",
      canMerge: true,
      sentence: warning,
    });
    // The one card says it again too, with what it offered.
    const rows = await m.w.store.humanRequest.list({ task_id: b.id, status: "open" } as never);
    const views = await requestViews(m.w.store, rows);
    expect(views.map((v) => ({ title: v.title, body: v.body }))).toEqual([
      { title: `"Retitle the app" was rebuilt without pull request #${prA}`, body: warning },
    ]);
    expect(views[0]?.choices?.map((c) => c.label)).toEqual(["Merge", "Redo"]);
    // Nothing more at the next poll.
    await m.poll();
    expect((await m.record(b.id)).last_outcome).toBe("rebuilt_without");
  });

  it("'Drop the branch and retry from scratch' whose run changes nothing: the same, one sentence and a closed pull request (TM-1)", async () => {
    const { m, b, prB } = await conflictingPair();
    // The Tasks tab's Redo: the run resumes the open pull request's branch, and its rebase onto
    // main conflicts: the person's conflict card.
    const done = await m.w.store.task.mustGet(b.id);
    await m.w.store.task.reopen(b.id, done.version, "ready", "Redo asked by you");
    await m.w.store.task.patch(b.id, { attempt: done.attempt + 1 });
    await m.session();
    expect((await m.w.store.task.mustGet(b.id)).status).toBe("needs_human");
    const rows = await m.w.store.humanRequest.list({ task_id: b.id, status: "open" } as never);
    const [view] = await requestViews(m.w.store, rows);
    const drop = view?.choices?.find((c) => c.label === "Drop the branch and retry from scratch");
    if (!rows[0] || !drop) throw new Error("no rebase conflict card");
    expect((await answer(m, rows[0], drop.label)).dropped).toBe(1);
    const after = await redoChangingNothing(m, b.id);
    const sentence = `The redo from main changed nothing, so #${prB} was closed.`;
    expect([after.status, after.reason]).toEqual(["failed", sentence]);
    expect((await m.pr(b.id)).state).toBe("closed");
    await m.poll();
    const { waiting, row } = await screens(m, b.id);
    expect(waiting.map((w) => w.number)).not.toContain(prB);
    expect(row.label).toBe(`Failed: ${sentence}`);
  });

  it("the Tasks tab's Redo of a done task whose change main already has: no empty pull request is offered for Merge; the task fails in one sentence and its pull request is closed (TM-1's sibling, fix-up)", async () => {
    const m = await chainWorld({ level: 2 });
    m.writes.set("Write the page", { "index.html": "<h1>one</h1>\n" });
    const a = await m.runTask("Write the page");
    expect(a.status).toBe("done");
    const pr = await m.pr(a.id);
    // Someone else makes the same change on main; the pull request still merges cleanly.
    await m.host.seedCommit(FULL, { "index.html": "<h1>one</h1>\n" }, "The same page", "main");
    // The person presses Redo on the Tasks tab, and the next session runs it: it resumes the
    // open pull request's branch and writes the same page again.
    const done = await m.w.store.task.mustGet(a.id);
    await m.w.store.task.reopen(a.id, done.version, "ready", "Redo asked by you");
    await m.w.store.task.patch(a.id, { attempt: done.attempt + 1 });
    await m.session();
    // Before: the rebase onto main dropped the commit main already had, main's head was
    // force-pushed to the pull request (no file left in it), the critic accepted it and the
    // Overview offered Merge on the empty pull request (bench, review of wave 13, step 29).
    const after = await m.w.store.task.mustGet(a.id);
    const sentence = `#${pr.number} no longer changes anything on main, so it was closed.`;
    expect([after.status, after.reason]).toEqual(["failed", sentence]);
    const closed = await m.pr(a.id);
    expect([closed.state, closed.merged]).toEqual(["closed", false]);
    expect(closed.head.sha).toBe(pr.head.sha);
    expect(await m.hostGit("rev-parse", `refs/heads/${pr.head.ref}`)).not.toBe(
      await m.hostGit("rev-parse", "refs/heads/main"),
    );
    expect(m.forcedPushes(pr.head.ref)).toEqual([]);
    await m.poll();
    const { waiting, row } = await screens(m, a.id);
    expect(waiting.map((w) => w.number)).not.toContain(pr.number);
    expect(row.label).toBe(`Failed: ${sentence}`);
  });

  /**
   * TM-4's wait, as the person meets it: A <- B, a file left in B's folder, A closed (B owes a
   * rebuild), the person's Merge on B. The row's sentence offers only ways out the code keeps
   * (the review of wave 13: "commit them" was offered, and the rebuild then reset the branch to
   * GitHub's, so the person's commit was on no branch and the file gone from the folder).
   */
  async function mergeWaitingForFolder() {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    const folder = join(m.worktreeRoot, safeSegment(b.id));
    writeFileSync(join(folder, "notes.txt"), "my notes\n");
    await m.close(a.id);
    await m.poll();
    const project = await m.w.store.project.mustGet(m.w.project);
    const prs = new ProjectPullRequests({ store: m.w.store, host: m.github, merge: m.merge });
    await prs.merge(project, prB, m.w.human);
    await prs.idle();
    const sentence = `#${prB} waits for changes left in its task's folder: take them out or redo the task.`;
    const { waiting, row } = await screens(m, b.id);
    expect(waiting.find((w) => w.number === prB)?.merge).toMatchObject({
      canMerge: false,
      sentence,
    });
    expect(row).toMatchObject({ label: "Accepted · merge waits for you", detail: sentence });
    return { m, a, b, prA, prB, folder };
  }

  it("the folder's wait, way out 'take them out': the person moves the file out of the folder; the next check rebuilds the branch, the file is where the person put it, and the row says what came of the rebuild with its Merge (TM-4, review fix-up)", async () => {
    const { m, b, prA, prB, folder } = await mergeWaitingForFolder();
    const kept = join(mkdtempSync(join(tmpdir(), "fr-mine-")), "notes.txt");
    roots.push(join(kept, ".."));
    renameSync(join(folder, "notes.txt"), kept);
    await m.poll();
    // The person's file is theirs, as they left it, and never went to GitHub.
    expect(readFileSync(kept, "utf8")).toBe("my notes\n");
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
    // B was rebuilt without A: it waits for the person again, with the rebuild's warning and
    // Merge (before, the user guide said "your Merge goes on"; nothing merges it unasked).
    const warning = `#${prB} was rebuilt without #${prA}, which was closed. It was reviewed with #${prA}'s changes, so it waits for you: look at it, then merge it or redo the task.`;
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "rebuilt_without",
      rebuild_owed_for: null,
      sentence: warning,
    });
    const { waiting } = await screens(m, b.id);
    expect(waiting.find((w) => w.number === prB)?.merge).toMatchObject({
      canMerge: true,
      sentence: warning,
    });
    expect((await m.pr(b.id)).merged).toBe(false);
  });

  it("the folder's wait, way out 'redo the task': the redo does the task again without the folder's changes, the critic reviews it, and the row waits for the person's Merge again; nothing merges unasked (TM-4, review fix-up)", async () => {
    const { m, b, prB, folder } = await mergeWaitingForFolder();
    const done = await m.w.store.task.mustGet(b.id);
    await m.w.store.task.reopen(b.id, done.version, "ready", "Redo asked by you");
    await m.w.store.task.patch(b.id, { attempt: done.attempt + 1 });
    await m.session();
    await m.poll();
    expect((await m.w.store.task.mustGet(b.id)).status).toBe("done");
    // The redo set the folder's changes aside: the folder is clean and the pull request holds
    // only the task's own file, rebuilt without the closed dependency.
    expect(existsSync(join(folder, "notes.txt"))).toBe(false);
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
    // The person's earlier Merge is not carried over to the redone work: it waits for them.
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      rebuild_owed_for: null,
      sentence: `#${prB} waits for you to merge it: press Merge on the Overview.`,
    });
    const { waiting, row } = await screens(m, b.id);
    expect(waiting.find((w) => w.number === prB)?.merge).toMatchObject({ canMerge: true });
    expect(row.label).toBe("Accepted · waiting for you to merge");
    expect((await m.pr(b.id)).merged).toBe(false);
  });
});

describe("w15-merge, wave 15", { timeout: 240_000 }, () => {
  type ChainWorld = Awaited<ReturnType<typeof chainWorld>>;
  /** What the Overview lists (GET /projects/:id/pull-requests) and what the Tasks row says. */
  const screens = async (m: ChainWorld, taskId: string) => {
    const project = await m.w.store.project.mustGet(m.w.project);
    const view = await new ProjectPullRequests({ store: m.w.store, host: m.github }).view(project);
    const tasks = await m.w.store.task.list({ project_id: m.w.project } as never);
    const ctx = await loadTaskDisplayContext(m.w.store, tasks, null);
    const task = await m.w.store.task.mustGet(taskId);
    return { waiting: view.waiting, row: taskDisplay(task, ctx) };
  };
  /** git in a task's folder as the person (their own name, not Forerunner's). */
  const asPerson = (dir: string) => (args: string[]) =>
    run(["git", "-C", dir, "-c", "user.name=Pat", "-c", "user.email=pat@example.test", ...args], {
      allowFailure: true,
    });
  /** A commit on main on the fake GitHub, made by someone else. */
  async function pushToMain(m: ChainWorld, file: string, content: string) {
    const dir = mkdtempSync(join(tmpdir(), "fr-w15-main-"));
    try {
      await run(["git", "clone", "-q", m.hostDir, dir]);
      writeFileSync(join(dir, file), content);
      const g = asPerson(dir);
      await g(["add", file]);
      await g(["commit", "-q", "-m", `Add ${file}`]);
      await g(["push", "-q", "origin", "HEAD:main"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("a commit the person makes in a done task's folder is never dropped by a rebuild: the rebuild waits, the row says so in one sentence with no Merge; undone, the next poll rebuilds (W15-02)", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    const dir = join(m.worktreeRoot, safeSegment(b.id));
    const branch = (await m.w.store.task.mustGet(b.id)).branch ?? "";
    // The person commits a file in B's folder (the reviewer's case of wave 13).
    writeFileSync(join(dir, "notes.txt"), "my notes\n");
    const g = asPerson(dir);
    await g(["add", "notes.txt"]);
    await g(["commit", "-q", "-m", "my notes"]);
    const mine = (await g(["rev-parse", "HEAD"])).stdout.trim();
    await m.close(a.id);
    await m.poll();
    // Before: the rebuild reset B's branch to GitHub's, the commit was on no branch and
    // notes.txt was gone from the folder, without a word.
    expect((await g(["branch", "--contains", mine])).stdout).toContain(branch);
    expect((await g(["ls-files", "notes.txt"])).stdout.trim()).toBe("notes.txt");
    const record = await m.record(b.id);
    expect(record.rebuild_owed_for).toBe(a.id);
    const sentence = `#${prB} waits for a commit made in its task's folder: push it to GitHub or undo it.`;
    expect(record).toMatchObject({ last_outcome: "owed_folder_commits", sentence });
    const { waiting, row } = await screens(m, b.id);
    expect(waiting.find((w) => w.number === prB)?.merge).toMatchObject({
      canMerge: false,
      sentence,
    });
    expect(row.detail).toBe(sentence);
    // Polls go on: still held, the commit still there, nothing merged.
    await m.poll();
    expect((await g(["branch", "--contains", mine])).stdout).toContain(branch);
    expect((await m.pr(b.id)).merged).toBe(false);
    // The person undoes it: the next poll rebuilds B without the closed #A.
    await g(["reset", "-q", "--hard", `origin/${branch}`]);
    await m.poll();
    const after = await m.record(b.id);
    expect(after).toMatchObject({ rebuild_owed_for: null, last_outcome: "rebuilt_without" });
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
  });

  it("the person's commit pushed to GitHub, as the sentence offers: the next poll rebuilds B with it and B waits for the person's look (W15-02)", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    const dir = join(m.worktreeRoot, safeSegment(b.id));
    const branch = (await m.w.store.task.mustGet(b.id)).branch ?? "";
    writeFileSync(join(dir, "notes.txt"), "my notes\n");
    const g = asPerson(dir);
    await g(["add", "notes.txt"]);
    await g(["commit", "-q", "-m", "my notes"]);
    await m.close(a.id);
    await m.poll();
    expect((await m.record(b.id)).last_outcome).toBe("owed_folder_commits");
    // The person pushes the branch with their token, as the sentence offers.
    await new GitOps({ cwd: dir, auth: { token: m.token } }).push(branch);
    await m.poll();
    const after = await m.record(b.id);
    expect(after).toMatchObject({ rebuild_owed_for: null, last_outcome: "rebuilt_without" });
    expect(await m.prFiles(prB)).toEqual(["notes.txt", m.fileOf("Add footer")].sort());
    expect((await m.pr(b.id)).merged).toBe(false);
  });

  it("Forerunner's own unpushed base merge (a merge step cut short before its push) still rebuilds: it is not the person's commit (W15-02)", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    const dir = join(m.worktreeRoot, safeSegment(b.id));
    const branch = (await m.w.store.task.mustGet(b.id)).branch ?? "";
    await pushToMain(m, "CHANGELOG.md", "# changes\n");
    // What the merge step's update path leaves when it stops before its push.
    const forerunner = new GitOps({ cwd: dir, identity, auth: { token: m.token } });
    await forerunner.fetch();
    expect(
      (
        await forerunner.mergeFrom("origin/main", `Merge main into ${branch}`, {
          noFastForward: true,
        })
      ).ok,
    ).toBe(true);
    expect(await forerunner.isAncestor("HEAD", `origin/${branch}`)).toBe(false);
    await m.close(a.id);
    await m.poll();
    const after = await m.record(b.id);
    expect(after).toMatchObject({ rebuild_owed_for: null, last_outcome: "rebuilt_without" });
    expect(await m.prCommits(prB)).not.toContain("Add page");
  });

  it("a rebuild whose push failed is rebuilt at the next poll: Forerunner's own unpushed rebuild is not the person's commit (W15-02)", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    await m.close(a.id);
    // The rebuild runs and stops before its push (the push refused, the network gone).
    const cut = await m.executor.rebuildTask(await m.w.store.task.mustGet(b.id), {
      beforePush: async () => {
        throw new Error("the push did not go through");
      },
    });
    expect(cut.result).toBe("failed");
    expect(await m.prCommits(prB)).toContain("Add page");
    await m.poll();
    const after = await m.record(b.id);
    expect(after).toMatchObject({ rebuild_owed_for: null, last_outcome: "rebuilt_without" });
    expect(await m.prCommits(prB)).toEqual(["Add footer"]);
  });

  /**
   * The fix-up of the review: the rebuild read the branch as GitHub had it, with the person's
   * pushed commit in it, as the reviewed change (its own change was the same before and after
   * the rebuild), moved the record's reviewed head onto it, offered Merge under "Reviewed by the
   * critic" and let a kept Merge merge the commit nobody reviewed (bench J3, J4).
   */
  const changedAfterReview = (pr: number) =>
    `#${pr} changed after the review: look at the new commits, then merge it yourself on GitHub, or redo the task from its row in Tasks.`;

  it("the person's commit pushed to GitHub, as the sentence offers, with A squash-merged: the rebuild keeps it, but B is not taken as reviewed; it waits for the person's look with no Merge and nothing merges it (W15-02 fix-up)", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prA = await m.prNumber(a.id);
    const prB = await m.prNumber(b.id);
    const reviewed = await m.record(b.id);
    const dir = join(m.worktreeRoot, safeSegment(b.id));
    const branch = (await m.w.store.task.mustGet(b.id)).branch ?? "";
    writeFileSync(join(dir, "mine.txt"), "my own change\n");
    const g = asPerson(dir);
    await g(["add", "mine.txt"]);
    await g(["commit", "-q", "-m", "My own change"]);
    await m.github.mergePullRequest(REPO, prA, { method: "squash" });
    await m.poll();
    expect((await m.record(b.id)).last_outcome).toBe("owed_folder_commits");
    await new GitOps({ cwd: dir, auth: { token: m.token } }).push(branch);
    await m.poll();
    // The rebuild ran with the commit: B holds its own change and the person's, onto main.
    expect(await m.prFiles(prB)).toEqual(["mine.txt", m.fileOf("Add footer")].sort());
    expect(await m.prCommits(prB)).not.toContain("Add page");
    const after = await m.record(b.id);
    // Before: reviewed_head_sha moved onto the new head, last_outcome "not_allowed", Merge.
    expect(after).toMatchObject({
      state: "left_to_you",
      rebuild_owed_for: null,
      last_outcome: "head_moved",
      sentence: changedAfterReview(prB),
      reviewed_head_sha: reviewed.reviewed_head_sha,
      own_change_id: reviewed.own_change_id,
    });
    const { waiting, row } = await screens(m, b.id);
    expect(waiting.find((w) => w.number === prB)?.merge).toMatchObject({
      canMerge: false,
      sentence: changedAfterReview(prB),
    });
    expect(row).toMatchObject({
      label: "Accepted · changed after the review",
      detail: changedAfterReview(prB),
    });
    // The person's Merge on the app is refused with the same words; polls merge nothing.
    const project = await m.w.store.project.mustGet(m.w.project);
    const prs = new ProjectPullRequests({ store: m.w.store, host: m.github, merge: m.merge });
    expect(await prs.merge(project, prB, m.w.human)).toMatchObject({
      state: "refused",
      sentence: changedAfterReview(prB),
    });
    await m.poll();
    await m.merge.retryWaiting();
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await m.hostGit("ls-tree", "-r", "--name-only", "main")).not.toContain("mine.txt");
  });

  it("Merge pressed during the commit wait, then the commit pushed: the kept press is not carried over to work the review did not read; nothing merges #B, and one card says it changed after the review (W15-02, W15-05 fix-up)", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prA = await m.prNumber(a.id);
    const prB = await m.prNumber(b.id);
    const reviewed = await m.record(b.id);
    const dir = join(m.worktreeRoot, safeSegment(b.id));
    const branch = (await m.w.store.task.mustGet(b.id)).branch ?? "";
    writeFileSync(join(dir, "mine.txt"), "my own change\n");
    const g = asPerson(dir);
    await g(["add", "mine.txt"]);
    await g(["commit", "-q", "-m", "My own change"]);
    await m.github.mergePullRequest(REPO, prA, { method: "squash" });
    await m.poll();
    const project = await m.w.store.project.mustGet(m.w.project);
    const prs = new ProjectPullRequests({ store: m.w.store, host: m.github, merge: m.merge });
    const waitsForCommit = `#${prB} waits for a commit made in its task's folder: push it to GitHub or undo it.`;
    expect(await prs.merge(project, prB, m.w.human)).toMatchObject({
      state: "queued",
      sentence: waitsForCommit,
    });
    await prs.idle();
    expect(await m.record(b.id)).toMatchObject({ state: "queued", approval: "person" });
    await new GitOps({ cwd: dir, auth: { token: m.token } }).push(branch);
    await m.poll();
    await m.poll();
    await m.merge.retryWaiting();
    await m.host.settle();
    // Before: Forerunner merged #B by itself, and mine.txt (never reviewed) reached main.
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await m.hostGit("ls-tree", "-r", "--name-only", "main")).not.toContain("mine.txt");
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      approval: "none",
      last_outcome: "head_moved",
      sentence: changedAfterReview(prB),
      reviewed_head_sha: reviewed.reviewed_head_sha,
    });
    const cards = await m.cards(b.id);
    expect(cards).toHaveLength(1);
    expect(cards[0]?.body).toContain(changedAfterReview(prB));
  });

  it("a commit pushed to B's branch on GitHub before A is squash-merged: the rebuild does not take it as reviewed either (W15-02 fix-up, sibling)", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prA = await m.prNumber(a.id);
    const prB = await m.prNumber(b.id);
    const reviewed = await m.record(b.id);
    const branch = (await m.w.store.task.mustGet(b.id)).branch ?? "";
    // Someone pushes a commit to B's branch on GitHub (not from the task's folder).
    const elsewhere = mkdtempSync(join(tmpdir(), "fr-w15-push-"));
    try {
      await run(["git", "clone", "-q", "--branch", branch, m.hostDir, elsewhere]);
      writeFileSync(join(elsewhere, "theirs.txt"), "their change\n");
      const g = asPerson(elsewhere);
      await g(["add", "theirs.txt"]);
      await g(["commit", "-q", "-m", "Their change"]);
      await g(["push", "-q", "origin", `HEAD:${branch}`]);
    } finally {
      rmSync(elsewhere, { recursive: true, force: true });
    }
    await m.github.mergePullRequest(REPO, prA, { method: "squash" });
    await m.poll();
    expect(await m.prFiles(prB)).toEqual(["theirs.txt", m.fileOf("Add footer")].sort());
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "head_moved",
      sentence: changedAfterReview(prB),
      reviewed_head_sha: reviewed.reviewed_head_sha,
    });
    const { waiting } = await screens(m, b.id);
    expect(waiting.find((w) => w.number === prB)?.merge?.canMerge).toBe(false);
  });
});

describe("w15-merge, wave 15: a chain with a busy middle (W15-03)", { timeout: 240_000 }, () => {
  type ChainWorld = Awaited<ReturnType<typeof chainWorld>>;
  const screens = async (m: ChainWorld, taskId: string) => {
    const project = await m.w.store.project.mustGet(m.w.project);
    const view = await new ProjectPullRequests({ store: m.w.store, host: m.github }).view(project);
    const tasks = await m.w.store.task.list({ project_id: m.w.project } as never);
    const ctx = await loadTaskDisplayContext(m.w.store, tasks, null);
    const task = await m.w.store.task.mustGet(taskId);
    return { waiting: view.waiting, row: taskDisplay(task, ctx) };
  };

  it("a chain of three whose middle changes the first one's file and whose folder is busy when the first is squash-merged: the third gets no false conflict and waits as owed; once the middle is free, both are rebuilt cleanly, with no card, and merge in order (live check 2, F1)", async () => {
    const m = await chainWorld({ level: 2 });
    const v1 = "<ul>\n<li>Spring</li>\n<li>Night</li>\n</ul>\n";
    const v2 = "<ul>\n<li>Spring</li>\n<li>Night</li>\n<li>Autumn</li>\n</ul>\n";
    m.writes.set("Write events", { "src/events.html": v1 });
    const a = await m.runTask("Write events");
    m.writes.set("Add a third event", { "src/events.html": v2 });
    const b = await m.runTask("Add a third event", { dependsOn: [a.id] });
    m.writes.set("Link events", { "src/index.html": '<a href="events.html">Events</a>\n' });
    const c = await m.runTask("Link events", { dependsOn: [b.id] });
    const [prA, prB, prC] = [
      await m.prNumber(a.id),
      await m.prNumber(b.id),
      await m.prNumber(c.id),
    ];
    await m.poll();
    // B's folder is busy: something left in it nobody committed.
    const scratch = join(m.worktreeRoot, safeSegment(b.id), "scratch.txt");
    writeFileSync(scratch, "trying something\n");
    await m.github.mergePullRequest(REPO, prA, { method: "squash" });
    await m.poll();
    // Before: C was rebuilt onto B's old head merged into main (A's events.html twice, an
    // add/add conflict): a rebuild_conflict card and sentence, no Merge, for a conflict that
    // was not there.
    expect(await m.cards(c.id)).toEqual([]);
    const owed = await m.record(c.id);
    expect(owed.rebuild_owed_for).toBe(a.id);
    expect(owed.last_outcome).not.toBe("rebuild_conflict");
    const during = await screens(m, c.id);
    expect(during.waiting.find((w) => w.number === prC)?.merge?.sentence ?? "").not.toMatch(
      /could not be rebuilt|conflicts/,
    );
    expect(during.row.label).not.toMatch(/conflict/i);
    // The person's Merge on C waits (it owes a rebuild): nothing merges.
    expect((await m.mergeByPerson(c.id)).status).not.toBe("merged");
    expect((await m.pr(c.id)).merged).toBe(false);

    // The folder is free again: the next poll rebuilds B, then C onto B's new head.
    rmSync(scratch);
    await m.poll();
    expect(await m.prCommits(prB)).toEqual(["Add a third event"]);
    expect(await m.prCommits(prC)).not.toContain("Write events");
    expect(await m.prFiles(prC)).toEqual(["src/events.html", "src/index.html"]);
    expect(await m.cards(c.id)).toEqual([]);
    for (const t of [b, c]) {
      const r = await m.record(t.id);
      expect(r.rebuild_owed_for, t.title).toBeNull();
      expect(r.last_outcome, t.title).not.toBe("rebuild_conflict");
      expect(r.reviewed_head_sha, t.title).toBe((await m.pr(t.id)).head.sha);
    }
    const after = await screens(m, c.id);
    expect(after.waiting.find((w) => w.number === prC)?.merge).toMatchObject({ canMerge: true });
    expect(after.row.label).toBe("Accepted · waiting for you to merge");
    // B then C merge, each change once on main.
    expect((await m.mergeByPerson(b.id)).status).toBe("merged");
    await m.poll();
    const last = await m.mergeByPerson(c.id);
    expect(last.status).toBe("merged");
    expect(await m.hostGit("show", "main:src/events.html")).toBe(v2.trimEnd());
  });

  it("a stale rebuild_conflict record is cleared by a clean rebuild with the same own change: its sentence and card go, Merge is offered again (W15-03)", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    // What an earlier pass left: B's record and card say its rebuild conflicted.
    const sentence = `#${prB} could not be rebuilt without #1, which was merged: both change src/add-page.ts. It waits for you: redo the task, or resolve it on GitHub.`;
    const stale = await m.record(b.id);
    await m.w.store.mergeRecord.move(stale.id, "left_to_you", {
      sentence,
      last_outcome: "rebuild_conflict",
    });
    await fileLeftOpenRequest(m.w.store, {
      task: await m.w.store.task.mustGet(b.id),
      sessionId: null,
      humanId: m.w.human,
      agentId: m.w.alice,
      outcome: {
        taskId: b.id,
        prUrl: (await m.w.store.task.mustGet(b.id)).pr_url ?? "",
        status: "conflict",
        reason: `PR left open for you: ${sentence}`,
        sentence,
      },
      card: { rebuild: "conflict", without: [1] },
      options: [...REBUILD_CARD_OPTIONS.conflict],
    });
    expect(await m.cards(b.id)).toHaveLength(1);
    // A is squash-merged: B's rebuild onto main is clean, with the same own change.
    await m.github.mergePullRequest(REPO, await m.prNumber(a.id), { method: "squash" });
    await m.poll();
    const r = await m.record(b.id);
    expect(r.last_outcome).not.toBe("rebuild_conflict");
    expect(r.sentence).not.toContain("could not be rebuilt");
    expect(await m.cards(b.id)).toEqual([]);
    const { waiting } = await screens(m, b.id);
    expect(waiting.find((w) => w.number === prB)?.merge).toMatchObject({ canMerge: true });
    expect((await m.mergeByPerson(b.id)).status).toBe("merged");
  });
});

describe("w15-merge, wave 15: the Tasks tab's Redo on a task with a conflict notice (W15-04)", {
  timeout: 240_000,
}, () => {
  /** A runs and its pull request merges; B, on the same lines, then conflicts with main. */
  async function conflictingPair() {
    const m = await chainWorld({ level: 2 });
    m.writes.set("Write the page", { "index.html": "<h1>one</h1>\n" });
    m.writes.set("Write the other page", { "index.html": "<h1>two</h1>\n" });
    const a = await m.runTask("Write the page");
    const b = await m.runTask("Write the other page");
    expect((await m.mergeByPerson(a.id)).status).toBe("merged");
    return { m, a, b, prB: await m.prNumber(b.id) };
  }
  /** The Tasks tab's Redo: `task.reopen` with source "ui", as the row's button sends it. */
  const tasksRowRedo = async (m: Awaited<ReturnType<typeof chainWorld>>, taskId: string) =>
    taskReopen.run(
      { task: taskId } as never,
      {
        store: m.w.store,
        clock: m.w.clock,
        humanId: m.w.human,
        actor: { kind: "human", id: m.w.human },
        source: "ui",
        ports: {},
      } as never,
    );
  const openCards = async (m: Awaited<ReturnType<typeof chainWorld>>, taskId: string) =>
    m.w.store.humanRequest.list({ task_id: taskId, status: "open" } as never);

  it("Redo on the Tasks row answers the open conflict card as its own Redo does: one card at most at every step, the run starts from main (no rebase-conflict card), and once the task is done again with its PR mergeable, two polls leave no conflict card open (live check 2, F3)", async () => {
    const { m, b, prB } = await conflictingPair();
    await m.poll();
    expect(await openCards(m, b.id)).toHaveLength(1);
    const sessionsBefore = (await m.w.store.session.list({} as never)).length;
    const moved = (await tasksRowRedo(m, b.id)) as { sentence: string };
    expect(moved.sentence).toBeTruthy();
    // The card is answered "redone" now; nothing more is open, and no session started.
    expect(await openCards(m, b.id)).toEqual([]);
    expect((await m.w.store.session.list({} as never)).length).toBe(sessionsBefore);
    expect((await m.w.store.task.mustGet(b.id)).status).toBe("ready");
    // The next session does the task again from main: no rebase conflict, one PR, done.
    const ready = await m.w.store.task.mustGet(b.id);
    await m.w.store.task.patch(b.id, { attempt: ready.attempt + 1 });
    await m.session();
    const again = await m.w.store.task.mustGet(b.id);
    expect(again.status).toBe("done");
    const cards = await openCards(m, b.id);
    expect(
      cards.filter((r) => (r.change_card as { key?: string } | null)?.key === REBASE_CONFLICT_KEY),
    ).toEqual([]);
    expect(cards.length).toBeLessThanOrEqual(1);
    expect(await m.prNumber(b.id)).toBe(prB);
    expect((await m.pr(b.id)).mergeable).toBe(true);
    await m.poll();
    await m.poll();
    expect(
      (await openCards(m, b.id)).filter(
        (r) => (r.change_card as { notice?: string } | null)?.notice === "conflict",
      ),
    ).toEqual([]);
    expect((await m.mergeByPerson(b.id)).status).toBe("merged");
  });

  it("the Tasks row's Redo says the card closed and the task is done again from main; its Undo puts the task back to done and opens the same card again, without the Redo's mark; polls leave that one card open (W15-04 fix-up)", async () => {
    const { m, b, prB } = await conflictingPair();
    await m.poll();
    const [notice] = await openCards(m, b.id);
    expect(notice).toBeDefined();
    const moved = (await tasksRowRedo(m, b.id)) as {
      sentence: string;
      before: unknown;
      after: { withdrawn_requests?: string[] };
    };
    // Before: 'Reopened "Write the other page" to redo it: the next session works on it again.'
    // with nothing about the card it closed, and the change did not record the card.
    // d1109-starts-engine S-9: the move promises no session; the daemon's prepare port adds what
    // becomes of it (this one-shot has none).
    expect(moved.sentence).toBe(
      'Reopened "Write the other page" to redo it from main. Its card in the Inbox was withdrawn.',
    );
    expect(moved.after.withdrawn_requests).toEqual([notice?.id]);
    expect(await openCards(m, b.id)).toEqual([]);
    const ctx = {
      store: m.w.store,
      clock: m.w.clock,
      humanId: m.w.human,
      actor: { kind: "human", id: m.w.human },
      source: "ui",
      ports: {},
    } as never;
    expect(
      await taskReopen.undoBlocked?.({} as never, moved.before as never, moved.after as never, ctx),
    ).toBeNull();
    await taskReopen.undo?.({} as never, moved.before as never, moved.after as never, ctx);
    expect(
      taskReopen.undoSentence?.({} as never, moved.before as never, moved.after as never),
    ).toBe('Undone: the task "Write the other page" is done again; its card is back in the Inbox.');
    expect((await m.w.store.task.mustGet(b.id)).status).toBe("done");
    // Before: the card stayed withdrawn for good (answered "redone", redo_from_base set), and the
    // conflict notice is said once, so it never came back.
    const again = await openCards(m, b.id);
    expect(again.map((r) => r.id)).toEqual([notice?.id]);
    const card = again[0]?.change_card as Record<string, unknown>;
    expect(card[REDO_FROM_BASE]).toBeUndefined();
    expect(card.outcome).toBeUndefined();
    expect(card.applied_at).toBeUndefined();
    expect(card).toMatchObject({ key: MERGE_CARD_KEY, notice: "conflict" });
    await m.poll();
    await m.poll();
    expect((await openCards(m, b.id)).map((r) => r.id)).toEqual([notice?.id]);
    expect(await m.record(b.id)).toMatchObject({ last_outcome: "conflict" });
    expect(await m.prNumber(b.id)).toBe(prB);
  });

  it("the command registry spells a merge card's key and its Redo's mark as the merge step does (W15-04)", () => {
    expect(MERGE_CARD_KEY).toBe(MERGE_LEFT_OPEN_KEY);
    expect(REDO_FROM_BASE).toBe(REDO_FROM_BASE_FIELD);
  });

  it("a conflict notice whose record moved on (a new review of the task) is withdrawn once the pull request merges cleanly again (W15-04)", async () => {
    const { m, b } = await conflictingPair();
    await m.poll();
    const [notice] = await openCards(m, b.id);
    expect((notice?.change_card as { notice?: string } | null)?.notice).toBe("conflict");
    // The record moved on without the notice being answered (a new accept of the task).
    const record = await m.record(b.id);
    await m.w.store.mergeRecord.move(record.id, "left_to_you", {
      last_outcome: "not_allowed",
      sentence: `#${record.pr_number} waits for you to merge it: press Merge on the Overview.`,
    });
    // main put back as it was: the pull request merges cleanly again.
    await m.hostGit("update-ref", "refs/heads/main", "HEAD~1");
    await m.poll();
    expect((await m.pr(b.id)).mergeable).toBe(true);
    expect(await openCards(m, b.id)).toEqual([]);
  });
});

describe("w15-merge, wave 15: a merge GitHub does not answer (W15-68)", {
  timeout: 240_000,
}, () => {
  it("the person's Merge whose call to GitHub gets no answer waits saying GitHub has not answered, not its checks; the Tasks row says the same", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const pr = await m.prNumber(a.id);
    // GitHub stops answering while the merge call is on its way.
    const held = m.hold("mergePullRequest");
    const pressed = m.merge
      .mergeRecorded(await m.record(a.id), { kind: "person", humanId: m.w.human })
      .catch((e: unknown) => e);
    await held.reached;
    await m.host.stop();
    held.release();
    await pressed;
    const r = await m.record(a.id);
    expect(r).toMatchObject({
      state: "waiting_checks",
      last_outcome: "unreachable",
      sentence: `GitHub did not answer about #${pr}: Forerunner tries the merge again.`,
    });
    const tasks = await m.w.store.task.list({ project_id: m.w.project } as never);
    const ctx = await loadTaskDisplayContext(m.w.store, tasks, null);
    expect(taskDisplay(await m.w.store.task.mustGet(a.id), ctx)).toMatchObject({
      label: "Accepted · merges once GitHub answers",
      detail: `GitHub did not answer about #${pr}: Forerunner tries the merge again.`,
    });
  });
});

describe("w15-merge, wave 15: GitHub works out mergeability lazily (W15-07)", {
  timeout: 240_000,
}, () => {
  it("with GitHub answering null at the first read after a change, one poll after another merge says the conflict (one card, no Merge, the Tasks row too), and one poll after main is put back takes it away; the re-read stays within about 15 s", async () => {
    const m = await chainWorld({ level: 2 });
    m.writes.set("Write the page", { "index.html": "<h1>one</h1>\n" });
    m.writes.set("Write the other page", { "index.html": "<h1>two</h1>\n" });
    const a = await m.runTask("Write the page");
    const b = await m.runTask("Write the other page");
    const prB = await m.prNumber(b.id);
    await m.poll();
    // As GitHub does: the first read after a change answers mergeable null.
    m.host.ops.lazyMergeability = true;
    expect((await m.mergeByPerson(a.id)).status).toBe("merged");
    const started = Date.now();
    await m.poll();
    expect(Date.now() - started).toBeLessThan(20_000);
    // Before: the poll read null and dropped it; the notice came one poll (a minute) later.
    expect(await m.cards(b.id)).toHaveLength(1);
    const project = await m.w.store.project.mustGet(m.w.project);
    const view = await new ProjectPullRequests({ store: m.w.store, host: m.github }).view(project);
    expect(view.waiting.find((w) => w.number === prB)?.merge?.canMerge).toBe(false);
    const tasks = await m.w.store.task.list({ project_id: m.w.project } as never);
    const ctx = await loadTaskDisplayContext(m.w.store, tasks, null);
    expect(taskDisplay(await m.w.store.task.mustGet(b.id), ctx).label).toBe(
      "Accepted · conflicts with main",
    );
    // main put back as it was: the next poll takes the notice back.
    await m.hostGit("update-ref", "refs/heads/main", "HEAD~1");
    await m.poll();
    expect(await m.cards(b.id)).toEqual([]);
  });
});

describe("w15-tail, wave 15 run B: a Redo or a Try again never drops a commit made in the task's folder (W15B-01)", {
  timeout: 240_000,
}, () => {
  type ChainWorld = Awaited<ReturnType<typeof chainWorld>>;
  /** git in a task's folder as the person (their own name, not Forerunner's). */
  const asPerson = (dir: string) => (args: string[]) =>
    run(["git", "-C", dir, "-c", "user.name=Pat", "-c", "user.email=pat@example.test", ...args], {
      allowFailure: true,
    });
  /** The Tasks tab's Redo: `task.reopen` with source "ui", as the row's button sends it. */
  const tasksRowRedo = async (m: ChainWorld, taskId: string) =>
    (await taskReopen.run(
      { task: taskId } as never,
      {
        store: m.w.store,
        clock: m.w.clock,
        humanId: m.w.human,
        actor: { kind: "human", id: m.w.human },
        source: "ui",
        ports: {},
      } as never,
    )) as { sentence: string };
  /** The Tasks row and the open cards of a task, as the person reads them. */
  const screens = async (m: ChainWorld, taskId: string) => {
    const tasks = await m.w.store.task.list({ project_id: m.w.project } as never);
    const ctx = await loadTaskDisplayContext(m.w.store, tasks, null);
    const rows = await m.w.store.humanRequest.list({ task_id: taskId, status: "open" } as never);
    return {
      row: taskDisplay(await m.w.store.task.mustGet(taskId), ctx),
      rows,
      cards: await requestViews(m.w.store, rows),
    };
  };
  /** The card's own option, answered as the Inbox sends it; the answer applied as the daemon does. */
  const answerWith = async (
    m: ChainWorld,
    row: { id: string; version: number },
    option: string,
  ) => {
    await m.w.store.humanRequest.answer(row.id, row.version, option, m.w.human);
    return syncCannotRunAnswers({
      store: m.w.store,
      clock: m.w.clock,
      humanId: m.w.human,
      agentId: m.w.alice,
    });
  };
  const runsOf = async (m: ChainWorld, taskId: string) =>
    (await m.w.store.run.list({ task_id: taskId } as never)).length;
  /** The next run of a task gets a run row of its own (`doneExecutor` names it by attempt). */
  const nextAttempt = async (m: ChainWorld, taskId: string) => {
    const t = await m.w.store.task.mustGet(taskId);
    await m.w.store.task.patch(taskId, { attempt: t.attempt + 1 });
  };
  const RESUME_HOLD =
    "Its task folder has a commit that is not on GitHub: push it or undo it, then press Try again.";
  const REDO_HOLD =
    "Its task folder has a commit that is not on GitHub, and doing the task again from main would drop it: undo it or keep it on another branch, then press Try again.";

  it("(a) the Tasks row's Redo of a done task with an open pull request, no merge card: the session holds the task before any run, the commit stays on its branch, nothing is pushed, the card and the row say why with Try again; the session runs its other tasks; pushed, Try again goes on from the branch that holds the commit", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Write the page");
    const pr = await m.prNumber(a.id);
    const dir = join(m.worktreeRoot, safeSegment(a.id));
    const branch = (await m.w.store.task.mustGet(a.id)).branch ?? "";
    const g = asPerson(dir);
    writeFileSync(join(dir, "mine.txt"), "my own notes\n");
    await g(["add", "mine.txt"]);
    await g(["commit", "-q", "-m", "my own notes"]);
    const mine = (await g(["rev-parse", "HEAD"])).stdout.trim();
    expect((await tasksRowRedo(m, a.id)).sentence).toBeTruthy();
    expect((await m.w.store.task.mustGet(a.id)).status).toBe("ready");
    const other = await m.w.addTask("Write the footer");
    const runsBefore = await runsOf(m, a.id);
    const hostBefore = await m.hostGit("rev-parse", `refs/heads/${branch}`);
    await m.session();
    // Before: the resume reset the branch to GitHub's (`checkout -B`), the commit was on no
    // branch, mine.txt was gone, and the run spent on work the person had not asked to drop.
    expect((await g(["branch", "--contains", mine])).stdout).toContain(branch);
    expect(existsSync(join(dir, "mine.txt"))).toBe(true);
    expect(await m.hostGit("rev-parse", `refs/heads/${branch}`)).toBe(hostBefore);
    expect(await runsOf(m, a.id)).toBe(runsBefore);
    const held = await m.w.store.task.mustGet(a.id);
    expect(held.status).toBe("needs_human");
    expect(held.reason).toBe(RESUME_HOLD);
    expect((await m.w.store.task.mustGet(other.id)).status).toBe("done");
    const { row, rows, cards } = await screens(m, a.id);
    expect(row.label).toBe("Needs your decision: it could not run");
    expect(cards).toHaveLength(1);
    expect(cards[0]?.title).toBe('"Write the page" could not run');
    expect(cards[0]?.body).toContain(RESUME_HOLD);
    expect(cards[0]?.options).toEqual(["Try again", "Cancel task"]);
    // The person pushes the commit to GitHub, as the sentence offers, and presses Try again.
    await new GitOps({ cwd: dir, auth: { token: m.token } }).push(branch);
    const applied = await answerWith(m, rows[0] as never, cards[0]?.options[0] ?? "");
    expect(applied.retried).toBe(1);
    await nextAttempt(m, a.id);
    await m.session();
    expect((await m.w.store.task.mustGet(a.id)).status).toBe("done");
    expect(await m.prNumber(a.id)).toBe(pr);
    const head = (await m.pr(a.id)).head.sha;
    expect(await new GitOps({ cwd: dir }).isAncestor(mine, head)).toBe(true);
    expect(await m.prFiles(pr)).toContain("mine.txt");
  });

  it("(b) the Tasks row's Redo of a done task whose conflict notice is open (a redo from main): held with its own sentence before any run, nothing reset or pushed; undone, Try again does the task again from main", async () => {
    const m = await chainWorld({ level: 2 });
    m.writes.set("Write the page", { "index.html": "<h1>one</h1>\n" });
    m.writes.set("Write the other page", { "index.html": "<h1>two</h1>\n" });
    const a = await m.runTask("Write the page");
    const b = await m.runTask("Write the other page");
    expect((await m.mergeByPerson(a.id)).status).toBe("merged");
    await m.poll();
    expect(await m.cards(b.id)).toHaveLength(1);
    const prB = await m.prNumber(b.id);
    const dir = join(m.worktreeRoot, safeSegment(b.id));
    const branch = (await m.w.store.task.mustGet(b.id)).branch ?? "";
    const g = asPerson(dir);
    writeFileSync(join(dir, "mine.txt"), "my own notes\n");
    await g(["add", "mine.txt"]);
    await g(["commit", "-q", "-m", "my own notes"]);
    const mine = (await g(["rev-parse", "HEAD"])).stdout.trim();
    expect((await tasksRowRedo(m, b.id)).sentence).toContain("to redo it from main");
    const runsBefore = await runsOf(m, b.id);
    const hostBefore = await m.hostGit("rev-parse", `refs/heads/${branch}`);
    await m.session();
    // Before: the redo from main ran `checkout -B` over the branch, which kept its name while
    // its pull request was open, and the commit was gone.
    expect((await g(["branch", "--contains", mine])).stdout).toContain(branch);
    expect(await m.hostGit("rev-parse", `refs/heads/${branch}`)).toBe(hostBefore);
    expect(await runsOf(m, b.id)).toBe(runsBefore);
    const held = await m.w.store.task.mustGet(b.id);
    expect(held.status).toBe("needs_human");
    expect(held.reason).toBe(REDO_HOLD);
    const { row, rows, cards } = await screens(m, b.id);
    expect(row.label).toBe("Needs your decision: it could not run");
    expect(cards).toHaveLength(1);
    expect(cards[0]?.body).toContain(REDO_HOLD);
    expect(cards[0]?.options).toEqual(["Try again", "Cancel task"]);
    // The person undoes the commit; Try again does the task again from main.
    await g(["reset", "-q", "--hard", `origin/${branch}`]);
    expect((await answerWith(m, rows[0] as never, cards[0]?.options[0] ?? "")).retried).toBe(1);
    await nextAttempt(m, b.id);
    await m.session();
    expect((await m.w.store.task.mustGet(b.id)).status).toBe("done");
    expect(await m.prNumber(b.id)).toBe(prB);
    expect((await m.pr(b.id)).mergeable).toBe(true);
    expect(await m.prCommits(prB)).toEqual(["Write the other page"]);
    expect(
      (await m.w.store.humanRequest.list({ task_id: b.id, status: "open" } as never)).filter(
        (r) => (r.change_card as { key?: string } | null)?.key === REBASE_CONFLICT_KEY,
      ),
    ).toEqual([]);
  });

  it("Forerunner's own task commit whose push failed is not the person's: the next try runs again, as before (sibling of W15B-01)", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Write the page");
    const branch = (await m.w.store.task.mustGet(a.id)).branch ?? "";
    expect((await tasksRowRedo(m, a.id)).sentence).toBeTruthy();
    // GitHub refuses every push while the hook is there.
    const hook = join(m.hostDir, "hooks", "pre-receive");
    await mkdir(join(m.hostDir, "hooks"), { recursive: true });
    writeFileSync(hook, "#!/bin/sh\necho 'pushes are refused for now' >&2\nexit 1\n", {
      mode: 0o755,
    });
    await nextAttempt(m, a.id);
    m.writes.set("Write the page", { "page.html": "<h1>again</h1>\n" });
    const runsBefore = await runsOf(m, a.id);
    await m.session();
    const dir = join(m.worktreeRoot, safeSegment(a.id));
    // Its own commit is on the branch here only: the push was refused.
    expect(
      await new GitOps({ cwd: dir }).isAncestor(`refs/heads/${branch}`, `origin/${branch}`),
    ).toBe(false);
    expect(await runsOf(m, a.id)).toBe(runsBefore + 1);
    rmSync(hook, { force: true });
    // The failed task's card (its push was refused): Try again, as the Inbox sends it.
    const failed = await m.w.store.task.mustGet(a.id);
    expect(failed.status).toBe("failed");
    expect(failed.reason).toContain("could not push the work");
    const { rows, cards } = await screens(m, a.id);
    expect(cards).toHaveLength(1);
    const tryAgain = cards[0]?.options.find((o) => o === "Try again") ?? "";
    expect(tryAgain).toBe("Try again");
    const row = rows[0] as { id: string; version: number };
    await m.w.store.humanRequest.answer(row.id, row.version, tryAgain, m.w.human);
    await syncSignoffAnswers({
      store: m.w.store,
      clock: m.w.clock,
      humanId: m.w.human,
      agentId: m.w.alice,
    });
    expect((await m.w.store.task.mustGet(a.id)).status).toBe("ready");
    // The commit Forerunner could not push is its own: never held as the person's.
    await nextAttempt(m, a.id);
    await m.session();
    const after = await m.w.store.task.mustGet(a.id);
    expect(after.reason ?? "").not.toContain("commit that is not on GitHub");
    expect(await runsOf(m, a.id)).toBeGreaterThan(runsBefore + 1);
    expect(after.status).toBe("done");
  });

  /** The failed task's card answered with its own Try again, as the Inbox sends it. */
  const tryAgainOnFailedCard = async (m: ChainWorld, taskId: string) => {
    const { rows, cards } = await screens(m, taskId);
    expect(cards).toHaveLength(1);
    const tryAgain = cards[0]?.options.find((o) => o === "Try again") ?? "";
    expect(tryAgain).toBe("Try again");
    const row = rows[0] as { id: string; version: number };
    await m.w.store.humanRequest.answer(row.id, row.version, tryAgain, m.w.human);
    await syncSignoffAnswers({
      store: m.w.store,
      clock: m.w.clock,
      humanId: m.w.human,
      agentId: m.w.alice,
    });
    expect((await m.w.store.task.mustGet(taskId)).status).toBe("ready");
  };

  it("(c) a Try again of a task whose earlier run opened no pull request (it changed nothing, GitHub has no branch of it): held with the redo sentence before any run, the commit stays; kept on another branch, Try again does the task again from main (review of fix/w15-tail, blocking 1)", async () => {
    const m = await chainWorld({ level: 2 });
    m.writes.set("Write the faq", {});
    const a = await m.runTask("Write the faq");
    const failed = await m.w.store.task.mustGet(a.id);
    expect(failed.status).toBe("failed");
    expect(failed.pr_url ?? null).toBeNull();
    const branch = failed.branch ?? "";
    expect(branch).not.toBe("");
    expect(await m.hostGit("branch", "--list", branch)).toBe("");
    const dir = join(m.worktreeRoot, safeSegment(a.id));
    const g = asPerson(dir);
    writeFileSync(join(dir, "faq.md"), "my own answers\n");
    await g(["add", "faq.md"]);
    await g(["commit", "-q", "-m", "My FAQ by hand"]);
    const mine = (await g(["rev-parse", "HEAD"])).stdout.trim();
    await tryAgainOnFailedCard(m, a.id);
    m.writes.set("Write the faq", { "faq.md": "the run's answers\n" });
    await nextAttempt(m, a.id);
    const runsBefore = await runsOf(m, a.id);
    await m.session();
    // Before: the start from main ran `checkout -B` over the branch (it kept its name: no pull
    // request was ever opened on it), the commit was on no branch, and the run spent.
    expect((await g(["branch", "--contains", mine])).stdout).toContain(branch);
    expect(readFileSync(join(dir, "faq.md"), "utf8")).toBe("my own answers\n");
    expect(await m.hostGit("branch", "--list", branch)).toBe("");
    expect(await runsOf(m, a.id)).toBe(runsBefore);
    const held = await m.w.store.task.mustGet(a.id);
    expect(held.status).toBe("needs_human");
    expect(held.reason).toBe(REDO_HOLD);
    const { row, rows, cards } = await screens(m, a.id);
    expect(row.label).toBe("Needs your decision: it could not run");
    expect(cards).toHaveLength(1);
    expect(cards[0]?.title).toBe('"Write the faq" could not run');
    expect(cards[0]?.body).toContain(REDO_HOLD);
    expect(cards[0]?.options).toEqual(["Try again", "Cancel task"]);
    // The person keeps the commit on another branch, as the sentence offers, and presses Try
    // again: the task is done again from main, and the commit stays on that branch.
    await g(["branch", "my-faq"]);
    expect((await answerWith(m, rows[0] as never, cards[0]?.options[0] ?? "")).retried).toBe(1);
    await nextAttempt(m, a.id);
    await m.session();
    expect((await m.w.store.task.mustGet(a.id)).status).toBe("done");
    const pr = await m.prNumber(a.id);
    expect(await m.prCommits(pr)).toEqual(["Write the faq"]);
    expect(await m.hostGit("show", `${(await m.pr(a.id)).head.sha}:faq.md`)).toBe(
      "the run's answers",
    );
    expect((await g(["rev-parse", "my-faq"])).stdout.trim()).toBe(mine);
  });

  it("Forerunner's own commit whose first push was refused (no pull request yet) is not the person's: Try again runs the task again (sibling of the blocking finding)", async () => {
    const m = await chainWorld({ level: 2 });
    const hook = join(m.hostDir, "hooks", "pre-receive");
    await mkdir(join(m.hostDir, "hooks"), { recursive: true });
    writeFileSync(hook, "#!/bin/sh\necho 'pushes are refused for now' >&2\nexit 1\n", {
      mode: 0o755,
    });
    const a = await m.runTask("Write the page");
    const failed = await m.w.store.task.mustGet(a.id);
    expect(failed.status).toBe("failed");
    expect(failed.reason).toContain("could not push the work");
    expect(failed.pr_url ?? null).toBeNull();
    rmSync(hook, { force: true });
    await tryAgainOnFailedCard(m, a.id);
    await nextAttempt(m, a.id);
    const runsBefore = await runsOf(m, a.id);
    await m.session();
    const after = await m.w.store.task.mustGet(a.id);
    expect(after.reason ?? "").not.toContain("commit that is not on GitHub");
    expect(await runsOf(m, a.id)).toBeGreaterThan(runsBefore);
    expect(after.status).toBe("done");
  });

  it("a dependent task whose first run changed nothing (its branch is main with the work it builds on, merged in by Forerunner) is not held: Try again runs it (sibling of the blocking finding)", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    m.writes.set("Add footer", {});
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const failed = await m.w.store.task.mustGet(b.id);
    expect(failed.status).toBe("failed");
    expect(failed.pr_url ?? null).toBeNull();
    // Its branch holds Forerunner's merge of the work it builds on, which GitHub does not have.
    const dir = join(m.worktreeRoot, safeSegment(b.id));
    const git = new GitOps({ cwd: dir });
    expect(await git.hasMergesSince("origin/main", `refs/heads/${failed.branch}`)).toBe(true);
    m.writes.delete("Add footer");
    await tryAgainOnFailedCard(m, b.id);
    await nextAttempt(m, b.id);
    const runsBefore = await runsOf(m, b.id);
    await m.session();
    const after = await m.w.store.task.mustGet(b.id);
    expect(after.reason ?? "").not.toContain("commit that is not on GitHub");
    expect(await runsOf(m, b.id)).toBeGreaterThan(runsBefore);
    expect(after.status).toBe("done");
    expect(await m.prCommits(await m.prNumber(b.id))).toContain("Add footer");
  });
});

describe("w15-tail, wave 15 run B: the words a conflict notice keeps, across a restart (W15B-08, W15-04)", {
  timeout: 240_000,
}, () => {
  type ChainWorld = Awaited<ReturnType<typeof chainWorld>>;
  /**
   * The daemon started again on the same store and folders: a new merge step, dependent-branches
   * service, PR executor and watcher, wired as `chainWorld` (and compose.ts) wires them; nothing
   * of the old ones' memory is kept. The watcher's first poll is a baseline, which still reports
   * every open pull request and main's head (nothing fires from it).
   */
  function restarted(m: ChainWorld) {
    const w = m.w;
    const audit = new MemoryAudit();
    const hooks = new EnforcementHooks({
      tokens: w.tokens,
      caps: new AllowAllCaps(),
      secrets: new NoSecrets(),
      kill: w.kill,
      clock: w.clock,
      ledger: new MemoryLedger(),
      audit,
      approvals: new AutoApprove("approved"),
    });
    const executor = new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: m.github,
      inner: doneExecutor(w),
      repoFor: async () => ({ clone: m.host.cloneUrl(FULL), repo: REPO, base: "main" }),
      worktreeRoot: m.worktreeRoot,
      token: m.token,
      identity,
    });
    const merge = new ReviewedPrMerge({
      store: w.store,
      clock: w.clock,
      tokens: w.tokens,
      hooks,
      audit,
      host: m.github,
      worktreeRoot: m.worktreeRoot,
      token: m.token,
      identity,
      agentIds: [w.alice],
      allowedDomains: ["127.0.0.1"],
      stopped: (agentId) => w.kill.isFrozen({ agentId }),
      checksWaitMs: 0,
    });
    const dependents = new DependentBranches({ store: w.store, clock: w.clock, merge, executor });
    merge.onMerged((e) => dependents.dependencyMerged(e));
    merge.checkBranchesWith((task, o) => dependents.checkBeforeMerge(task, o));
    const watcher = new GitHostWatcher({
      store: w.store,
      clock: w.clock,
      host: m.github,
      agentIds: [w.alice],
      humanId: w.human,
      retryMerges: () => merge.retryWaiting(),
      onPullRequestState: (pr, info) => dependents.pullRequestState(pr, info),
      repositoryProjects: async () => [{ projectId: w.project, repo: REPO }],
      onDefaultBranchHead: (p) => dependents.sweep(p.projectId),
    });
    return {
      async poll() {
        const r = await watcher.pollOnce();
        await m.host.settle();
        return r;
      },
    };
  }

  it("a conflict notice that took over the rebuild card, with the daemon started again between the notice and the resolution: the same card says its earlier words again (why, options, Details), without the notice, and offers its Merge", async () => {
    const m = await chainWorld({ level: 2 });
    m.writes.set("Retitle the app", { "README.md": "# footer\n" });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Retitle the app", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    await m.close(a.id);
    await m.poll();
    const openCards = () => m.w.store.humanRequest.list({ task_id: b.id, status: "open" } as never);
    const [earlier] = await openCards();
    if (!earlier) throw new Error("no rebuild card");
    const warning = `#${prB} was rebuilt without #${prA}, which was closed. It was reviewed with #${prA}'s changes, so it waits for you: look at it, then merge it or redo the task.`;
    // Someone changes the same line on main: the notice takes the card over, keeping its words.
    await m.host.seedCommit(FULL, { "README.md": "# other\n" }, "Retitle on main", "main");
    await m.poll();
    const [notice] = await openCards();
    if (!notice) throw new Error("no notice card");
    expect(notice.id).toBe(earlier.id);
    const noticeCard = notice.change_card as {
      notice?: string;
      before_conflict?: { card?: unknown };
    };
    expect(noticeCard.notice).toBe("conflict");
    expect(noticeCard.before_conflict?.card).toMatchObject({
      why: earlier.why,
      options: earlier.options,
    });
    // Quit and start again: what the notice keeps is on the card in the store.
    const daemon = restarted(m);
    // The change on main is taken back: the conflict resolves.
    await m.host.seedCommit(FULL, { "README.md": "# app\n" }, "Put the title back", "main");
    expect((await m.pr(b.id)).mergeable).toBe(true);
    await daemon.poll();
    const [restored] = await openCards();
    expect(restored?.id).toBe(earlier.id);
    expect(restored?.why).toBe(earlier.why);
    expect(restored?.options).toEqual(earlier.options);
    expect(restored?.steps).toEqual(earlier.steps);
    const card = restored?.change_card as Record<string, unknown>;
    expect(card.notice ?? null).toBeNull();
    expect(card.before_conflict).toBeUndefined();
    const [view] = await requestViews(m.w.store, restored ? [restored] : []);
    expect({ title: view?.title, body: view?.body }).toEqual({
      title: `"Retitle the app" was rebuilt without pull request #${prA}`,
      body: warning,
    });
    expect(view?.choices?.map((c) => c.label)).toEqual(["Merge", "Redo"]);
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "rebuilt_without",
      sentence: warning,
    });
  });
});

describe("l3-merge, run L3", { timeout: 240_000 }, () => {
  type ChainWorld = Awaited<ReturnType<typeof chainWorld>>;
  const rebuiltWithout = (b: number, a: number, how = "which was closed") =>
    `#${b} was rebuilt without #${a}, ${how}. It was reviewed with #${a}'s changes, so it waits for you: look at it, then merge it or redo the task.`;
  const changedAfterReview = (pr: number) =>
    `#${pr} changed after the review: look at the new commits, then merge it yourself on GitHub, or redo the task from its row in Tasks.`;
  /**
   * The Overview's Merge, as compose wires it: the merge step itself, answered at once (and,
   * since fixup-l4-github-merge, a closed pull request the chain builds on settled on the press).
   */
  async function press(m: ChainWorld, n: number) {
    const project = await m.w.store.project.mustGet(m.w.project);
    const prs = new ProjectPullRequests({
      store: m.w.store,
      host: m.github,
      merge: m.merge,
      closedAtPress: (task, info) => m.dependents.closedAtPress(task, info),
    });
    const answer = await prs.merge(project, n, m.w.human);
    await prs.idle();
    await m.host.settle();
    return answer;
  }
  async function overviewRow(m: ChainWorld, n: number) {
    const project = await m.w.store.project.mustGet(m.w.project);
    const view = await new ProjectPullRequests({ store: m.w.store, host: m.github }).view(project);
    return view.waiting.find((r) => r.number === n);
  }
  const mainFiles = (m: ChainWorld) => m.hostGit("ls-tree", "-r", "--name-only", "main");
  const asPerson = (dir: string) => (args: string[]) =>
    run(["git", "-C", dir, "-c", "user.name=Pat", "-c", "user.email=pat@example.test", ...args], {
      allowFailure: true,
    });
  /** A commit someone pushes on GitHub: a file on `branch`, or main merged into it (`mergeMain`). */
  async function pushTo(
    m: ChainWorld,
    branch: string,
    o: { file?: string; mergeMain?: boolean } = {},
  ): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), "fr-l3-push-"));
    try {
      // Through the fake GitHub's git endpoint, so its pull request follows the push as
      // GitHub's does (a push straight into the bare repository leaves its listing behind).
      const auth = `http.extraheader=AUTHORIZATION: basic ${Buffer.from(`x-access-token:${m.token}`).toString("base64")}`;
      await run(["git", "-c", auth, "clone", "-q", "--branch", branch, m.host.cloneUrl(FULL), dir]);
      await run([
        "git",
        "-C",
        dir,
        "config",
        "http.extraheader",
        auth.slice("http.extraheader=".length),
      ]);
      const g = asPerson(dir);
      if (o.mergeMain) {
        await g(["fetch", "-q", "origin", "main"]);
        await g(["merge", "-q", "--no-edit", "origin/main"]);
      }
      if (o.file) {
        writeFileSync(join(dir, o.file), "pushed on GitHub after the review\n");
        await g(["add", o.file]);
        await g(["commit", "-q", "-m", `Add ${o.file}`]);
      }
      await g(["push", "-q", "origin", `HEAD:${branch}`]);
      // GitHub's pull request follows the push (the fake host updates it after the push).
      await m.host.settle();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  /** The open cards of a task as the Inbox shows them (title, body, Details, options). */
  async function openViews(m: ChainWorld, taskId: string) {
    const rows = await m.w.store.humanRequest.list({ task_id: taskId, status: "open" } as never);
    return requestViews(m.w.store, rows);
  }
  /** The line a card shows under Answered once it is closed or answered. */
  async function answeredLine(m: ChainWorld, id: string) {
    const [view] = await requestViews(m.w.store, [await m.w.store.humanRequest.mustGet(id)]);
    return view?.outcome;
  }

  it("L3-github-1: A closed on GitHub, then Merge pressed on B before any poll: B is not merged, its pull request is rebuilt without A, the press says so at once, one card; nothing merges it later", async () => {
    // Live check 3, step G7: "#46 closed_at 06:32:50, #48 merged_at 06:32:55 ... kite/club.txt
    // on main" after the press answered "Merging #48." (the watcher read the close at 06:33:19).
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    expect((await overviewRow(m, prB))?.merge?.first).toEqual([prA]);
    await m.close(a.id);
    const answer = await press(m, prB);
    const sentence = rebuiltWithout(prB, prA);
    expect(answer).toEqual({ state: "refused", sentence, order: [] });
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await mainFiles(m)).not.toContain(m.fileOf("Add page"));
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      sentence,
      last_outcome: "rebuilt_without",
    });
    expect(await m.cards(b.id)).toEqual([
      { title: `"Add footer" was rebuilt without pull request #${prA}`, body: sentence },
    ]);
    // Nothing merges it by itself: the retry pass and the watcher's polls leave it to the person.
    await m.merge.retryWaiting();
    await m.poll();
    await m.merge.retryWaiting();
    await m.host.settle();
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await m.cards(b.id)).toHaveLength(1);
    // Its row says so, with Merge for after the person's look.
    expect((await overviewRow(m, prB))?.merge).toMatchObject({
      canMerge: true,
      sentence,
      first: [],
    });
  });

  it("L3-github-1: a merge the app makes by itself (Merge automatically after review) whose dependency was closed before the watcher read it: the retry rebuilds B first and merges nothing (defence in the merge step)", async () => {
    const m = await chainWorld({ level: 2, mode: "after_review" });
    // A waits for the person (its checks fail); B's checks still run when it is accepted.
    const a = await m.runTask("Add page", {
      afterPr: (pr) => m.check(pr.headSha, "completed", "failure"),
    });
    const b = await m.runTask("Add footer", {
      dependsOn: [a.id],
      afterPr: (pr) => m.check(pr.headSha, "in_progress"),
    });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    expect(await m.record(b.id)).toMatchObject({ state: "waiting_checks" });
    // A is closed and B's checks pass; the retry runs before any poll read the close (the
    // watcher's read of #A was cut short, say).
    await m.close(a.id);
    await m.check((await m.pr(b.id)).head.sha, "completed", "success");
    await m.merge.retryWaiting();
    await m.host.settle();
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await mainFiles(m)).not.toContain(m.fileOf("Add page"));
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
    const sentence = rebuiltWithout(prB, prA);
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      sentence,
      last_outcome: "rebuilt_without",
    });
    expect(await m.cards(b.id)).toEqual([
      { title: `"Add footer" was rebuilt without pull request #${prA}`, body: sentence },
    ]);
    await m.poll();
    await m.merge.retryWaiting();
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await m.cards(b.id)).toHaveLength(1);
  });

  it("L3-github-1, control: a poll between the close and the press: B was rebuilt without A, and the person's Merge after their look merges B's own file only", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    await m.close(a.id);
    await m.poll();
    expect((await m.record(b.id)).last_outcome).toBe("rebuilt_without");
    const answer = await press(m, prB);
    expect(answer).toEqual({ state: "queued", sentence: `Merging #${prB}.`, order: [prB] });
    expect((await m.pr(b.id)).merged).toBe(true);
    const files = await mainFiles(m);
    expect(files).toContain(m.fileOf("Add footer"));
    expect(files).not.toContain(m.fileOf("Add page"));
  });

  it("L3-github-1, sibling: A redone and cancelled after both were accepted, Merge pressed on B before any poll: B is rebuilt without A's work, never merged with it", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    // The person redoes A, then cancels it (A's pull request stays open on GitHub).
    let row = await m.w.store.task.mustGet(a.id);
    await m.w.store.task.reopen(a.id, row.version, "ready", "Redo asked by you", {
      agentId: m.w.alice,
    });
    row = await m.w.store.task.mustGet(a.id);
    await m.w.store.task.transition(a.id, row.version, "cancelled", "you cancelled it", {
      agentId: m.w.alice,
    });
    const answer = await press(m, prB);
    const sentence = rebuiltWithout(prB, prA, "whose task was cancelled");
    expect(answer).toEqual({ state: "refused", sentence, order: [] });
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await mainFiles(m)).not.toContain(m.fileOf("Add page"));
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
  });

  it("L3-github-2: the rebuilt-without card closes once B is merged on GitHub (Closed: #B was merged.), its Details give a rebuild's steps (L3-github-7), and a poll after a restart keeps it closed", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    await m.close(a.id);
    await m.poll();
    const [card] = await openViews(m, b.id);
    expect(card?.choices?.map((c) => c.label)).toEqual(["Merge", "Redo"]);
    // L3-github-7: the steps of a rebuild, not those of commits pushed after the review.
    expect(card?.details).toEqual([
      `Look at #${prB} on GitHub: it no longer holds the changes of #${prA}`,
      "Then press Merge here, or Redo to do the task again from main",
    ]);
    // The person merges B on GitHub; the watcher's next poll reads it.
    expect((await m.github.mergePullRequest(REPO, prB)).merged).toBe(true);
    await m.poll();
    expect(await m.record(b.id)).toMatchObject({ state: "merged", last_outcome: "merged_on_host" });
    // Before: the card stayed in Needs you with Merge and Redo, through restarts.
    expect(await openViews(m, b.id)).toEqual([]);
    expect(await answeredLine(m, card?.id ?? "")).toBe(`Closed: #${prB} was merged.`);
  });

  it("L3-github-2: the 'changed after the review' card closes once its pull request is merged on GitHub; a card an earlier version left open for a merged pull request is closed at the next poll", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Link trips page");
    const pr = await m.prNumber(t.id);
    const branch = (await m.w.store.task.mustGet(t.id)).branch ?? "";
    await pushTo(m, branch, { file: "theirs.txt" });
    await press(m, pr);
    const [card] = await openViews(m, t.id);
    expect(card?.title).toBe('"Link trips page" changed after the review');
    expect(card?.choices?.map((c) => c.label)).toEqual(["I merged it", "Leave it open"]);
    // The person looks at the new commits and merges it on GitHub, as the card says.
    expect((await m.github.mergePullRequest(REPO, pr)).merged).toBe(true);
    await m.poll();
    expect(await m.record(t.id)).toMatchObject({ state: "merged" });
    expect(await openViews(m, t.id)).toEqual([]);
    expect(await answeredLine(m, card?.id ?? "")).toBe(`Closed: #${pr} was merged.`);
    // A card an earlier version left open for a merged pull request is closed by the next poll.
    const stale = await fileLeftOpenRequest(m.w.store, {
      task: await m.w.store.task.mustGet(t.id),
      sessionId: null,
      humanId: m.w.human,
      agentId: m.w.alice,
      outcome: {
        taskId: t.id,
        prUrl: (await m.w.store.task.mustGet(t.id)).pr_url ?? "",
        status: "head_moved",
        reason: "PR left open for you",
        sentence: changedAfterReview(pr),
      },
    });
    await m.poll();
    expect((await m.w.store.humanRequest.mustGet(stale.id)).status).toBe("withdrawn");
  });

  it("L3-github-2: Forerunner's own merge (the Overview's Merge) closes the task's open merge card too", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    await m.close(a.id);
    await m.poll();
    const [card] = await openViews(m, b.id);
    expect(card).toBeDefined();
    expect((await press(m, prB)).state).toBe("queued");
    expect((await m.pr(b.id)).merged).toBe(true);
    expect(await openViews(m, b.id)).toEqual([]);
    expect(await answeredLine(m, card?.id ?? "")).toBe(`Closed: #${prB} was merged.`);
  });

  it("L3-github-2: a rebuild card's Merge applied after its pull request was merged on GitHub says it is merged, never 'Merging #N.'", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    await m.close(a.id);
    await m.poll();
    const [row] = await m.w.store.humanRequest.list({ task_id: b.id, status: "open" } as never);
    if (!row) throw new Error("no rebuild card");
    const [view] = await requestViews(m.w.store, [row]);
    // The person presses the card's Merge while B is merged on GitHub; the answer is applied
    // after the watcher read the merge.
    await m.w.store.humanRequest.answer(
      row.id,
      row.version,
      view?.choices?.[0]?.label ?? "",
      m.w.human,
    );
    expect((await m.github.mergePullRequest(REPO, prB)).merged).toBe(true);
    await m.poll();
    await syncPrAnswers({
      store: m.w.store,
      clock: m.w.clock,
      humanId: m.w.human,
      agentId: m.w.alice,
      merge: m.merge,
    });
    expect(await answeredLine(m, row.id)).toBe(`#${prB} was merged on GitHub already.`);
  });

  it("L3-github-3: Merge pressed on a pull request whose branch got a commit on GitHub answers with the head-moved sentence at once: nothing merged, the record says head_moved, one card", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    const branch = (await m.w.store.task.mustGet(t.id)).branch ?? "";
    await pushTo(m, branch, { file: "theirs.txt" });
    const answer = await press(m, pr);
    // Before: {"state":"queued","sentence":"Merging #1.","order":[1]}.
    expect(answer).toEqual({ state: "refused", sentence: changedAfterReview(pr), order: [] });
    expect((await m.pr(t.id)).merged).toBe(false);
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "head_moved",
      sentence: changedAfterReview(pr),
    });
    expect(await m.cards(t.id)).toEqual([
      { title: '"Add page" changed after the review', body: changedAfterReview(pr) },
    ]);
    expect((await overviewRow(m, pr))?.merge).toMatchObject({
      canMerge: false,
      sentence: changedAfterReview(pr),
    });
  });

  it("L3-github-3, counter-case: a head that keeps the reviewed change (main merged into the branch, GitHub's Update branch) is merged on the press, with no refusal", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    const branch = (await m.w.store.task.mustGet(t.id)).branch ?? "";
    await m.host.seedCommit(FULL, { "NOTES.md": "# notes\n" }, "Notes on main", "main");
    await pushTo(m, branch, { mergeMain: true });
    expect((await m.pr(t.id)).head.sha).not.toBe((await m.record(t.id)).reviewed_head_sha);
    const answer = await press(m, pr);
    expect(answer).toEqual({ state: "queued", sentence: `Merging #${pr}.`, order: [pr] });
    expect((await m.pr(t.id)).merged).toBe(true);
    expect(await mainFiles(m)).toContain(m.fileOf("Add page"));
  });

  // Review of fix/l3-merge (blocking): the press's branch check rebuilt B onto main and moved
  // its record to the rebuilt head, then the head check compared that head with the listing read
  // before the rebuild, took the rebuild's own push for a commit pushed after the review, and
  // refused the press with "changed after the review" (record head_moved, no Merge for good, a
  // card about commits nobody pushed). At the base the same press merged B.
  for (const method of ["squash", "rebase"] as const)
    it(`L3-github-3 fix-up: A ${method}-merged on GitHub, then Merge pressed on B before any poll: the press's check rebuilds B onto main and B is merged, never refused as changed after the review`, async () => {
      const m = await chainWorld({ level: 2 });
      const a = await m.runTask("Add page");
      const b = await m.runTask("Add footer", { dependsOn: [a.id] });
      const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
      const reviewed = await m.record(b.id);
      await m.github.mergePullRequest(REPO, prA, { method });
      const answer = await press(m, prB);
      // Before the fix-up: {"state":"refused","sentence":"#2 changed after the review: ..."}.
      expect(answer).toEqual({ state: "queued", sentence: `Merging #${prB}.`, order: [prB] });
      expect((await m.pr(b.id)).merged).toBe(true);
      const files = await mainFiles(m);
      expect(files).toContain(m.fileOf("Add page"));
      expect(files).toContain(m.fileOf("Add footer"));
      // B was merged as rebuilt onto main: A's change is on main once (its own merge).
      expect(
        (await m.hostGit("log", "--format=%H", "main", "--", m.fileOf("Add page"))).split("\n"),
      ).toHaveLength(1);
      const record = await m.record(b.id);
      expect(record).toMatchObject({ state: "merged", own_change_id: reviewed.own_change_id });
      expect(record.last_outcome).not.toBe("head_moved");
      expect(record.reviewed_head_sha).not.toBe(reviewed.reviewed_head_sha);
      expect(await m.cards(b.id)).toEqual([]);
      expect((await m.w.store.task.mustGet(b.id)).reason).not.toContain("not the reviewed commit");
    });

  it("L3-github-3 fix-up, chain of three: A squash-merged, Merge pressed on C (waits for B, which waits for A) before any poll: B and C are rebuilt onto main by the press's check and merge in order", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const c = await m.runTask("Add notes", { dependsOn: [b.id] });
    const [prA, prB, prC] = [
      await m.prNumber(a.id),
      await m.prNumber(b.id),
      await m.prNumber(c.id),
    ];
    await m.github.mergePullRequest(REPO, prA, { method: "squash" });
    const answer = await press(m, prC);
    expect(answer).toEqual({
      state: "queued",
      sentence: `Merging #${prB} and #${prC} in order.`,
      order: [prB, prC],
    });
    expect((await m.pr(b.id)).merged).toBe(true);
    expect((await m.pr(c.id)).merged).toBe(true);
    for (const t of [a, b, c])
      expect(
        (await m.hostGit("log", "--format=%H", "main", "--", m.fileOf(t.title))).split("\n"),
      ).toHaveLength(1);
    for (const t of [b, c]) {
      expect((await m.record(t.id)).last_outcome).not.toBe("head_moved");
      expect(await m.cards(t.id)).toEqual([]);
    }
  });

  it("L3-github-3 fix-up, sibling: a commit pushed to B's branch on GitHub and A squash-merged, Merge pressed on B before any poll: refused at once as changed after the review, nothing merged, one card", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    const reviewed = await m.record(b.id);
    await pushTo(m, (await m.w.store.task.mustGet(b.id)).branch ?? "", { file: "theirs.txt" });
    await m.github.mergePullRequest(REPO, prA, { method: "squash" });
    const answer = await press(m, prB);
    expect(answer).toEqual({ state: "refused", sentence: changedAfterReview(prB), order: [] });
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await mainFiles(m)).not.toContain("theirs.txt");
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "head_moved",
      sentence: changedAfterReview(prB),
      reviewed_head_sha: reviewed.reviewed_head_sha,
    });
    expect(await m.cards(b.id)).toEqual([
      { title: '"Add footer" changed after the review', body: changedAfterReview(prB) },
    ]);
  });

  it("L3-github-3 fix-up, sibling: the press's head check reads the pull request again, so a listing from before a rebuild Forerunner pushed itself (the watcher's poll between the press's read and its check) is no head move", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    // The head the press's read listed, a moment before the watcher's poll rebuilt B.
    const listed = (await m.pr(b.id)).head.sha;
    await m.github.mergePullRequest(REPO, prA, { method: "squash" });
    await m.poll();
    const rebuilt = await m.record(b.id);
    expect(rebuilt.reviewed_head_sha).not.toBe(listed);
    expect(rebuilt.reviewed_head_sha).toBe((await m.pr(b.id)).head.sha);
    const task = await m.w.store.task.mustGet(b.id);
    // Before: "#2 changed after the review: ...", the record head_moved and one card.
    expect(await m.merge.headMovedNow(task, listed)).toBeNull();
    expect(await m.record(b.id)).toMatchObject({
      state: rebuilt.state,
      last_outcome: rebuilt.last_outcome,
      reviewed_head_sha: rebuilt.reviewed_head_sha,
    });
    expect(await m.cards(b.id)).toEqual([]);
    expect(await press(m, prB)).toEqual({
      state: "queued",
      sentence: `Merging #${prB}.`,
      order: [prB],
    });
    expect((await m.pr(b.id)).merged).toBe(true);
  });
});

describe("l4-github-merge, run L4", { timeout: 240_000 }, () => {
  type ChainWorld = Awaited<ReturnType<typeof chainWorld>>;
  const changedAfterReview = (pr: number) =>
    `#${pr} changed after the review: look at the new commits, then merge it yourself on GitHub, or redo the task from its row in Tasks.`;
  /**
   * The Overview's Merge, as compose wires it: the merge step itself, answered at once, and a
   * pull request the chain builds on found closed settled on the press (L4-github-124 (a)).
   */
  async function press(m: ChainWorld, n: number) {
    const project = await m.w.store.project.mustGet(m.w.project);
    const prs = new ProjectPullRequests({
      store: m.w.store,
      host: m.github,
      merge: m.merge,
      closedAtPress: (task, info) => m.dependents.closedAtPress(task, info),
    });
    const answer = await prs.merge(project, n, m.w.human);
    await prs.idle();
    await m.host.settle();
    return answer;
  }
  async function overviewRow(m: ChainWorld, n: number) {
    const project = await m.w.store.project.mustGet(m.w.project);
    const view = await new ProjectPullRequests({ store: m.w.store, host: m.github }).view(project);
    return view.waiting.find((r) => r.number === n);
  }
  const mainFiles = (m: ChainWorld) => m.hostGit("ls-tree", "-r", "--name-only", "main");
  /** The Tasks row's words of a task (GET /projects/:id/tasks reads `taskDisplay`). */
  async function rowOf(m: ChainWorld, taskId: string) {
    const tasks = await m.w.store.task.list({ project_id: m.w.project } as never);
    const ctx = await loadTaskDisplayContext(m.w.store, tasks, true);
    const t = tasks.find((x) => x.id === taskId);
    if (!t) throw new Error("no task");
    return taskDisplay(t, ctx);
  }
  async function openViews(m: ChainWorld, taskId: string) {
    const rows = await m.w.store.humanRequest.list({ task_id: taskId, status: "open" } as never);
    return requestViews(m.w.store, rows);
  }
  async function answeredLine(m: ChainWorld, id: string) {
    const [view] = await requestViews(m.w.store, [await m.w.store.humanRequest.mustGet(id)]);
    return view?.outcome;
  }
  /** A commit someone pushes to `branch` on GitHub (through its git endpoint). */
  async function pushTo(m: ChainWorld, branch: string, file: string): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), "fr-l4-push-"));
    try {
      const auth = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${m.token}`).toString("base64")}`;
      const g = (args: string[]) =>
        run([
          "git",
          "-C",
          dir,
          "-c",
          "user.name=Pat",
          "-c",
          "user.email=pat@example.test",
          "-c",
          `http.extraheader=${auth}`,
          ...args,
        ]);
      await run([
        "git",
        "-c",
        `http.extraheader=${auth}`,
        "clone",
        "-q",
        "--branch",
        branch,
        m.host.cloneUrl(FULL),
        dir,
      ]);
      writeFileSync(join(dir, file), "pushed on GitHub after the review\n");
      await g(["add", file]);
      await g(["commit", "-q", "-m", `Add ${file}`]);
      await g(["push", "-q", "origin", `HEAD:${branch}`]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  /** The person's answer on a card, with the option string the Inbox shows. */
  async function answer(m: ChainWorld, id: string, label: string) {
    const row = await m.w.store.humanRequest.mustGet(id);
    const [view] = await requestViews(m.w.store, [row]);
    const option = view?.choices?.find((c) => c.label === label)?.label;
    if (!option) throw new Error(`no option ${label}: ${JSON.stringify(view?.choices)}`);
    await m.w.store.humanRequest.answer(row.id, row.version, option, m.w.human);
  }
  function takeOutOf(m: ChainWorld) {
    return new TaskTakeOut({
      store: m.w.store,
      host: m.github,
      git: m.executor,
      humanId: m.w.human,
      agentId: m.w.alice,
    });
  }
  const sync = (m: ChainWorld) =>
    syncPrAnswers({
      store: m.w.store,
      clock: m.w.clock,
      humanId: m.w.human,
      agentId: m.w.alice,
      merge: m.merge,
      takeOut: takeOutOf(m),
    });
  /**
   * The daemon started again on the same store and folders: a new merge step, dependent-branches
   * service and watcher, wired as compose wires them (as in "w15-tail, wave 15 run B").
   */
  function restarted(m: ChainWorld) {
    const w = m.w;
    const audit = new MemoryAudit();
    const hooks = new EnforcementHooks({
      tokens: w.tokens,
      caps: new AllowAllCaps(),
      secrets: new NoSecrets(),
      kill: w.kill,
      clock: w.clock,
      ledger: new MemoryLedger(),
      audit,
      approvals: new AutoApprove("approved"),
    });
    const executor = new PrTaskExecutor({
      store: w.store,
      clock: w.clock,
      host: m.github,
      inner: doneExecutor(w),
      repoFor: async () => ({ clone: m.host.cloneUrl(FULL), repo: REPO, base: "main" }),
      worktreeRoot: m.worktreeRoot,
      token: m.token,
      identity,
    });
    const merge = new ReviewedPrMerge({
      store: w.store,
      clock: w.clock,
      tokens: w.tokens,
      hooks,
      audit,
      host: m.github,
      worktreeRoot: m.worktreeRoot,
      token: m.token,
      identity,
      agentIds: [w.alice],
      allowedDomains: ["127.0.0.1"],
      stopped: (agentId) => w.kill.isFrozen({ agentId }),
      checksWaitMs: 0,
    });
    const dependents = new DependentBranches({ store: w.store, clock: w.clock, merge, executor });
    merge.onMerged((e) => dependents.dependencyMerged(e));
    merge.checkBranchesWith((task, o) => dependents.checkBeforeMerge(task, o));
    const watcher = new GitHostWatcher({
      store: w.store,
      clock: w.clock,
      host: m.github,
      agentIds: [w.alice],
      humanId: w.human,
      retryMerges: () => merge.retryWaiting(),
      onPullRequestState: (pr, info) => dependents.pullRequestState(pr, info),
      repositoryProjects: async () => [{ projectId: w.project, repo: REPO }],
      onDefaultBranchHead: (p) => dependents.sweep(p.projectId),
    });
    return {
      dependents,
      async poll() {
        const r = await watcher.pollOnce();
        await m.host.settle();
        return r;
      },
    };
  }
  /** What the watcher reports for one task's pull request, read from the fake GitHub now. */
  async function report(
    m: ChainWorld,
    dependents: Pick<DependentBranches, "pullRequestState">,
    taskId: string,
  ) {
    const t = await m.w.store.task.mustGet(taskId);
    const n = await m.prNumber(taskId);
    await dependents.pullRequestState(
      {
        agentId: m.w.alice,
        projectId: m.w.project,
        taskId,
        repo: REPO,
        number: n,
        url: t.pr_url ?? "",
      },
      await m.github.getPullRequest(REPO, n),
    );
    await m.host.settle();
  }
  /** A, then B building on A; A closed on GitHub and B merged there (B holds A's change). */
  async function closedThenMergedThrough(m: ChainWorld) {
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    await m.close(a.id);
    expect((await m.github.mergePullRequest(REPO, prB)).merged).toBe(true);
    await m.host.settle();
    // GitHub's main holds both changes: A's came in through #B's merge commit.
    const files = await mainFiles(m);
    expect(files).toContain(m.fileOf("Add page"));
    expect(files).toContain(m.fileOf("Add footer"));
    return { a, b, prA, prB };
  }
  async function expectMergedThrough(
    m: ChainWorld,
    o: { a: TaskRow; prA: number; prB: number },
  ): Promise<string> {
    const sentence = `#${o.prA} was closed, but its change reached main through #${o.prB}.`;
    // Before: left_to_you, "closed", "#1 was closed without merging.", and no card.
    expect(await m.record(o.a.id)).toMatchObject({
      state: "merged",
      last_outcome: "merged_through",
      sentence,
    });
    const row = await rowOf(m, o.a.id);
    expect(row.label).toBe(`Merged through #${o.prB}`);
    expect(row.detail).toBe(sentence);
    expect(row.takeOut?.state).toBe("offered");
    const cards = await openViews(m, o.a.id);
    expect(cards.map((c) => c.title)).toEqual([
      `"Add page" reached main through pull request #${o.prB}`,
    ]);
    expect(cards[0]?.body).toBe(sentence);
    expect(cards[0]?.choices?.map((c) => c.label)).toEqual(["Take this work out", "Keep it"]);
    expect(cards[0]?.choices?.map((c) => c.explain)).toEqual([
      `Opens a pull request that takes only the change of #${o.prA} out of main; nothing changes until you merge it.`,
      `Closes this card; main keeps the change of #${o.prA}.`,
    ]);
    return cards[0]?.id ?? "";
  }

  it("L4-github-112: A closed on GitHub, then B (which holds A's change) merged there, one poll: A reads merged through #B with one card (Take this work out, Keep it); its Take this work out opens one pull request that takes out A's change only; nothing was written to GitHub before the press", async () => {
    const m = await chainWorld({ level: 2 });
    const o = await closedThenMergedThrough(m);
    const pullsBefore = (await m.github.listPullRequests(REPO, { state: "all" })).length;
    await m.poll();
    const cardId = await expectMergedThrough(m, o);
    expect(await m.record(o.b.id)).toMatchObject({ state: "merged" });
    // Nothing was written to GitHub by the poll: no pull request opened, A stays closed.
    expect((await m.github.listPullRequests(REPO, { state: "all" })).length).toBe(pullsBefore);
    expect((await m.pr(o.a.id)).state).toBe("closed");
    // The person presses Take this work out.
    await answer(m, cardId, "Take this work out");
    await sync(m);
    await m.host.settle();
    const opened = (await m.github.listPullRequests(REPO, { state: "open" })).filter((p) =>
      p.title.startsWith("Take out:"),
    );
    expect(opened.map((p) => p.title)).toEqual(["Take out: Add page"]);
    const takeOut = opened[0];
    expect(takeOut?.body).toContain(
      `(#${o.prA}, closed, its change merged through #${o.prB}): it reverts that change`,
    );
    expect(await answeredLine(m, cardId)).toMatch(new RegExp(`#${takeOut?.number}`));
    // Its branch takes out A's file and keeps B's.
    const onBranch = await m.hostGit("ls-tree", "-r", "--name-only", takeOut?.head.ref ?? "");
    expect(onBranch).not.toContain(m.fileOf("Add page"));
    expect(onBranch).toContain(m.fileOf("Add footer"));
    expect(await openViews(m, o.a.id)).toEqual([]);
    expect((await rowOf(m, o.a.id)).label).toBe(
      `Taken out in #${takeOut?.number} (waiting for you to merge)`,
    );
  });

  it("L4-github-112: the watcher reads B's merge before A's close: the same record, row and one card", async () => {
    const m = await chainWorld({ level: 2 });
    const o = await closedThenMergedThrough(m);
    await report(m, m.dependents, o.b.id);
    await report(m, m.dependents, o.a.id);
    await expectMergedThrough(m, o);
    // A poll after it files no second card.
    await m.poll();
    await expectMergedThrough(m, o);
    expect(await m.record(o.a.id)).toMatchObject({
      merge_sha: (await m.pr(o.b.id)).mergeCommitSha,
    });
  });

  it("L4-github-112: A's close read first (B still open), then B merged on GitHub and read by a daemon started again: A reads merged through #B with #B's merge commit; Keep it keeps it", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    await m.close(a.id);
    // A's close is read while B is open; B's branch is held busy so it is not rebuilt yet.
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    const lock = inWorktree(join(m.worktreeRoot, safeSegment(b.id)), () => held);
    await report(m, m.dependents, a.id);
    release();
    await lock;
    expect(await m.record(a.id)).toMatchObject({ state: "left_to_you", last_outcome: "closed" });
    // The person merges B on GitHub as it was reviewed (holding A); the daemon starts again.
    const again = restarted(m);
    expect((await m.github.mergePullRequest(REPO, prB)).merged).toBe(true);
    await m.host.settle();
    await report(m, again.dependents, b.id);
    const cardId = await expectMergedThrough(m, { a, prA, prB });
    expect(await m.record(a.id)).toMatchObject({
      merge_sha: (await m.pr(b.id)).mergeCommitSha,
    });
    await again.poll();
    expect(await openViews(m, a.id)).toHaveLength(1);
    await answer(m, cardId, "Keep it");
    await sync(m);
    expect(await answeredLine(m, cardId)).toBe(`Kept: the change of #${prA} stays on main.`);
    expect(await mainFiles(m)).toContain(m.fileOf("Add page"));
  });

  it("L4-github-117: a 'changed after the review' card closes once its pull request is closed on GitHub (Closed: #N was closed on GitHub.); a card an earlier version left open closes at the next poll, also after a restart", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Link trips page");
    const pr = await m.prNumber(t.id);
    await pushTo(m, (await m.w.store.task.mustGet(t.id)).branch ?? "", "theirs.txt");
    await m.host.settle();
    expect((await press(m, pr)).state).toBe("refused");
    const [card] = await openViews(m, t.id);
    expect(card?.choices?.map((c) => c.label)).toEqual(["I merged it", "Leave it open"]);
    await m.close(t.id);
    await m.poll();
    // Before: the card stayed in Needs you with "I merged it" for a pull request closed on GitHub.
    expect(await openViews(m, t.id)).toEqual([]);
    expect(await answeredLine(m, card?.id ?? "")).toBe(`Closed: #${pr} was closed on GitHub.`);
    expect((await rowOf(m, t.id)).label).toBe("Accepted · pull request closed");
    const stale = await fileLeftOpenRequest(m.w.store, {
      task: await m.w.store.task.mustGet(t.id),
      sessionId: null,
      humanId: m.w.human,
      agentId: m.w.alice,
      outcome: {
        taskId: t.id,
        prUrl: (await m.w.store.task.mustGet(t.id)).pr_url ?? "",
        status: "head_moved",
        reason: "PR left open for you",
        sentence: changedAfterReview(pr),
      },
    });
    await restarted(m).poll();
    expect((await m.w.store.humanRequest.mustGet(stale.id)).status).toBe("withdrawn");
    expect(await answeredLine(m, stale.id)).toBe(`Closed: #${pr} was closed on GitHub.`);
  });

  it("L4-chat-110: a cancelled task's pull request closed on GitHub is read by the watcher and recorded as closed: the chat's facts say 'Closed without merging', never 'Left open on GitHub'; it is read once", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    let row = await m.w.store.task.mustGet(t.id);
    await m.w.store.task.reopen(t.id, row.version, "ready", "Redo asked by you", {
      agentId: m.w.alice,
    });
    row = await m.w.store.task.mustGet(t.id);
    await m.w.store.task.transition(t.id, row.version, "cancelled", "you cancelled it", {
      agentId: m.w.alice,
    });
    const project = await m.w.store.project.mustGet(m.w.project);
    const before = await repositoryFacts(m.w.store, project);
    expect(before?.cancelled?.map((p) => p.title)).toEqual(["Add page"]);
    expect(before?.closed).toEqual([]);
    await m.close(t.id);
    await m.poll();
    const after = await repositoryFacts(m.w.store, project);
    // Before: still listed as left open (the watcher never read a cancelled task's pull request).
    expect(after?.cancelled).toEqual([]);
    expect(after?.closed.map((p) => p.title)).toEqual(["Add page"]);
    // What the chat model is told (`# Your files`).
    const told = filesBlock(null, after);
    expect(told).toContain(`Closed without merging: "Add page" ${row.pr_url}`);
    expect(told).not.toContain("Left open on GitHub");
    expect(await m.w.store.mergeRecord.forTask(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "closed",
    });
  });

  it("L4-chat-110: a cancelled task's pull request without a merge record gets one that says it was closed, with no Merge", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const record = await m.record(t.id);
    await m.w.store.mergeRecord.delete(record.id);
    const row = await m.w.store.task.mustGet(t.id);
    await m.w.store.task.reopen(t.id, row.version, "ready", "Redo asked by you", {
      agentId: m.w.alice,
    });
    const ready = await m.w.store.task.mustGet(t.id);
    await m.w.store.task.transition(t.id, ready.version, "cancelled", "you cancelled it", {
      agentId: m.w.alice,
    });
    await m.close(t.id);
    await m.poll();
    expect(await m.w.store.mergeRecord.forTask(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "closed",
      sentence: `#${await m.prNumber(t.id)} was closed without merging.`,
    });
    const facts = await repositoryFacts(m.w.store, await m.w.store.project.mustGet(m.w.project));
    expect(facts?.closed.map((p) => p.title)).toEqual(["Add page"]);
  });

  it("L4-github-122: a rebuild card's Merge answered while B was merged on GitHub and before any poll says '#B was merged on GitHub already.', and the record says merged on the host", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    await m.close(a.id);
    await m.poll();
    const [card] = await openViews(m, b.id);
    expect(card?.choices?.map((c) => c.label)).toEqual(["Merge", "Redo"]);
    await answer(m, card?.id ?? "", "Merge");
    // B is merged on GitHub, and no poll reads it before the answer is applied.
    expect((await m.github.mergePullRequest(REPO, prB)).merged).toBe(true);
    await sync(m);
    // Before: "Merged #2." and last_outcome "merged" (as if Forerunner had merged it).
    expect(await answeredLine(m, card?.id ?? "")).toBe(`#${prB} was merged on GitHub already.`);
    expect(await m.record(b.id)).toMatchObject({
      state: "merged",
      last_outcome: "merged_on_host",
    });
  });

  it("L4-github-118: a check that failed on GitHub after Forerunner's last look: Merge is refused at once with the merge step's sentence, nothing merges, one card", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    expect((await overviewRow(m, pr))?.merge?.canMerge).toBe(true);
    await m.check((await m.record(t.id)).reviewed_head_sha, "completed", "failure");
    const sentence = `A check failed on #${pr} (ci/test): fix it, or merge it on GitHub.`;
    // Before: {"state":"queued","sentence":"Merging #1.","order":[1]} and the refusal later.
    expect(await press(m, pr)).toEqual({ state: "refused", sentence, order: [] });
    expect((await m.pr(t.id)).merged).toBe(false);
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "checks_failed",
      sentence,
    });
    expect(await m.cards(t.id)).toEqual([
      {
        title: `The critic accepted "Add page", but pull request #${pr} was not merged`,
        body: sentence,
      },
    ]);
    expect((await overviewRow(m, pr))?.merge).toMatchObject({ canMerge: false, sentence });
  });

  it("L4-github-118: a pull request that stopped merging cleanly after Forerunner's last look: Merge is refused at once with the conflict sentence, nothing merges, one card", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    await m.host.seedCommit(
      FULL,
      { [m.fileOf("Add page")]: "main's own line\n" },
      "Main changes it",
      "main",
    );
    await m.host.settle();
    const sentence = `#${pr} conflicts with main in ${m.fileOf("Add page")}: resolve the conflict on GitHub, then merge it.`;
    expect(await press(m, pr)).toEqual({ state: "refused", sentence, order: [] });
    expect((await m.pr(t.id)).merged).toBe(false);
    expect(await m.record(t.id)).toMatchObject({ state: "left_to_you", last_outcome: "conflict" });
    expect(await m.cards(t.id)).toHaveLength(1);
  });

  it("L4-creds-22: Merge pressed right after a push, while GitHub's pull request still shows the old head: refused at once as changed after the review (the branch head is read), nothing merged, one card", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    const reviewed = (await m.record(t.id)).reviewed_head_sha;
    m.host.ops.pullHeadLag = 5;
    await pushTo(m, (await m.w.store.task.mustGet(t.id)).branch ?? "", "theirs.txt");
    await m.host.settle();
    // GitHub's pull request has not followed the push yet.
    expect((await m.github.getPullRequest(REPO, pr)).head.sha).toBe(reviewed);
    // Before: {"state":"queued","sentence":"Merging #1.","order":[1]}, refused 1.5 s later.
    expect(await press(m, pr)).toEqual({
      state: "refused",
      sentence: changedAfterReview(pr),
      order: [],
    });
    m.host.ops.pullHeadLag = 0;
    expect((await m.pr(t.id)).merged).toBe(false);
    expect(await mainFiles(m)).not.toContain("theirs.txt");
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "head_moved",
      reviewed_head_sha: reviewed,
    });
    expect(await m.cards(t.id)).toEqual([
      { title: '"Add page" changed after the review', body: changedAfterReview(pr) },
    ]);
  });

  it("L4-github-119: B builds on A closed on GitHub, and B's folder is busy at the press: refused with the 'checks first' sentence, nothing merges, the row keeps its Merge", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    await m.close(a.id);
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    const lock = inWorktree(join(m.worktreeRoot, safeSegment(b.id)), () => held);
    try {
      expect(await press(m, prB)).toEqual({
        state: "refused",
        sentence: `#${prB} is not merged yet: Forerunner first checks what it holds of the work it builds on. Press Merge again in a minute.`,
        order: [],
      });
      expect((await m.pr(b.id)).merged).toBe(false);
      expect((await overviewRow(m, prB))?.merge?.canMerge).toBe(true);
      // fixup-l4-github-merge (L4-github-124 (a)): the press read A closed, so A's row says it
      // even though B's check could not run.
      expect((await rowOf(m, a.id)).label).toBe("Accepted · pull request closed");
    } finally {
      release();
      await lock;
    }
    expect(await mainFiles(m)).not.toContain(m.fileOf("Add page"));
  });

  it("L4-github-124 (a): A closed on GitHub, then Merge pressed on B before any poll: A's Tasks row reads its pull request closed right after the press, with no poll; B is refused as before (L3-github-1); the next poll and a restart keep both", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    const waiting = (await rowOf(m, a.id)).label;
    await m.close(a.id);
    const sentence = `#${prB} was rebuilt without #${prA}, which was closed. It was reviewed with #${prA}'s changes, so it waits for you: look at it, then merge it or redo the task.`;
    expect(await press(m, prB)).toEqual({ state: "refused", sentence, order: [] });
    // Before: A's row still read as it did before the close until the watcher's next poll.
    const closed = `#${prA} was closed without merging.`;
    const expectA = async () => {
      expect(await m.record(a.id)).toMatchObject({
        state: "left_to_you",
        last_outcome: "closed",
        sentence: closed,
      });
      const row = await rowOf(m, a.id);
      expect(row.label).toBe("Accepted · pull request closed");
      expect(row.label).not.toBe(waiting);
      expect(await openViews(m, a.id)).toEqual([]);
    };
    await expectA();
    // B as L3-github-1 has it: rebuilt without A, one card, nothing on main.
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(await m.prFiles(prB)).toEqual([m.fileOf("Add footer")]);
    expect(await m.record(b.id)).toMatchObject({ state: "left_to_you", sentence });
    expect(await openViews(m, b.id)).toHaveLength(1);
    // Nothing more was written to GitHub for A: it stays closed and unmerged.
    expect(await m.pr(a.id)).toMatchObject({ state: "closed", merged: false });
    // The watcher's next poll reads A's close again: nothing changes.
    await m.poll();
    await expectA();
    expect(await openViews(m, b.id)).toHaveLength(1);
    expect((await m.pr(b.id)).merged).toBe(false);
    // The daemon started again: the record is on the store, and its poll keeps it.
    await restarted(m).poll();
    await expectA();
    expect(await openViews(m, b.id)).toHaveLength(1);
    expect(await mainFiles(m)).not.toContain(m.fileOf("Add page"));
  });

  it("L4-github-124 (a), counter-case: a dependency redone after both were accepted keeps its pull request open on GitHub; the press reads it open and leaves its record and row as they were", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const prB = await m.prNumber(b.id);
    const row = await m.w.store.task.mustGet(a.id);
    await m.w.store.task.reopen(a.id, row.version, "ready", "Redo asked by you", {
      agentId: m.w.alice,
    });
    const before = await m.record(a.id);
    expect((await press(m, prB)).state).toBe("refused");
    expect(await m.record(a.id)).toMatchObject({
      state: before.state,
      last_outcome: before.last_outcome,
      sentence: before.sentence,
    });
    expect((await m.pr(a.id)).state).toBe("open");
  });
});

describe("l4-github-carried, run L4", { timeout: 240_000 }, () => {
  type ChainWorld = Awaited<ReturnType<typeof chainWorld>>;
  /** The daemon started again: a new PR executor on the same folders, and its take-out. */
  function takeOutAfterRestart(m: ChainWorld) {
    const executor = new PrTaskExecutor({
      store: m.w.store,
      clock: m.w.clock,
      host: m.github,
      inner: doneExecutor(m.w),
      repoFor: async () => ({ clone: m.host.cloneUrl(FULL), repo: REPO, base: "main" }),
      worktreeRoot: m.worktreeRoot,
      token: m.token,
      identity,
    });
    return new TaskTakeOut({
      store: m.w.store,
      host: m.github,
      git: executor,
      humanId: m.w.human,
      agentId: m.w.alice,
    });
  }
  async function rowOf(m: ChainWorld, taskId: string) {
    const tasks = await m.w.store.task.list({ project_id: m.w.project } as never);
    const ctx = await loadTaskDisplayContext(m.w.store, tasks, true);
    const t = tasks.find((x) => x.id === taskId);
    if (!t) throw new Error("no task");
    return taskDisplay(t, ctx);
  }
  /**
   * A, its pull request closed on GitHub, and then its branch put on main by someone outside
   * Forerunner: with a merge commit of its own (`merge`), or fast-forwarded (`ff`). No pull
   * request of Forerunner's carried it, so the merged-through record names none.
   */
  async function reachedMainByHand(m: ChainWorld, how: "merge" | "ff") {
    const a = await m.runTask("Add page");
    const prA = await m.prNumber(a.id);
    const head = (await m.pr(a.id)).head.sha;
    await m.close(a.id);
    let merge: string | null = null;
    if (how === "merge") {
      const tree = await m.hostGit("rev-parse", `${head}^{tree}`);
      merge = await m.hostGit(
        "-c",
        "user.name=Pat",
        "-c",
        "user.email=pat@example.test",
        "commit-tree",
        tree,
        "-p",
        "main",
        "-p",
        head,
        "-m",
        "Merge the page by hand",
      );
      await m.hostGit("update-ref", "refs/heads/main", merge);
    } else await m.hostGit("update-ref", "refs/heads/main", head);
    await m.poll();
    expect(await m.record(a.id)).toMatchObject({
      state: "merged",
      last_outcome: "merged_through",
      merge_sha: null,
      sentence: `#${prA} was closed, but its change reached main.`,
    });
    expect((await rowOf(m, a.id)).takeOut?.state).toBe("offered");
    return { a, prA, merge };
  }

  it("L4e-left-3: a merged-through change that reached main through no named pull request: Take this work out after a restart reads the merge commit from main's history and opens one pull request that takes A's change out; the record keeps it across another restart", async () => {
    const m = await chainWorld({ level: 2 });
    const { a, prA, merge } = await reachedMainByHand(m, "merge");
    const pullsBefore = (await m.github.listPullRequests(REPO, { state: "all" })).length;
    // Before: refused with "Forerunner is still reading where the change of #1 reached main.
    // Try again in a minute." at every press, for good (nothing ever filled the merge commit in).
    const answer = await takeOutAfterRestart(m).takeOut(a.id);
    await m.host.settle();
    expect(answer.sentence).not.toMatch(/still reading|Try again in a minute/);
    expect(answer.state).toBe("opened");
    const opened = (await m.github.listPullRequests(REPO, { state: "open" })).filter((p) =>
      p.title.startsWith("Take out:"),
    );
    expect(opened.map((p) => p.title)).toEqual(["Take out: Add page"]);
    expect(answer.sentence).toBe(
      `Opened #${opened[0]?.number} to take "Add page" out: merge it to remove the work, or close it to keep the work.`,
    );
    expect(opened[0]?.body).toContain(
      `(#${prA}, closed, its change merged through another): it reverts that change`,
    );
    expect((await m.github.listPullRequests(REPO, { state: "all" })).length).toBe(pullsBefore + 1);
    const onBranch = await m.hostGit("ls-tree", "-r", "--name-only", opened[0]?.head.ref ?? "");
    expect(onBranch).not.toContain(m.fileOf("Add page"));
    expect(onBranch).toContain("README.md");
    // The record is settled: the merge commit read from history, the take-out kept.
    expect(await m.record(a.id)).toMatchObject({
      state: "merged",
      last_outcome: "merged_through",
      merge_sha: merge,
      method: null,
      take_out_pr_number: opened[0]?.number,
      take_out_state: "open",
    });
    // Started again: the row and a second press read the stored record.
    expect((await rowOf(m, a.id)).label).toBe(
      `Taken out in #${opened[0]?.number} (waiting for you to merge)`,
    );
    const again = await takeOutAfterRestart(m).takeOut(a.id);
    expect(again).toMatchObject({
      state: "refused",
      sentence: `"Add page" is being taken out in #${opened[0]?.number}: merge #${opened[0]?.number} to finish it.`,
    });
  });

  it("L4e-left-3: a merged-through change fast-forwarded onto main (no merge commit): Take this work out says in one sentence that it cannot be taken out here and what to do, at every press and after a restart; nothing is pushed or opened", async () => {
    const m = await chainWorld({ level: 2 });
    const { a, prA } = await reachedMainByHand(m, "ff");
    const branchesBefore = await m.hostGit("for-each-ref", "--format=%(refname)", "refs/heads");
    const pullsBefore = (await m.github.listPullRequests(REPO, { state: "all" })).length;
    const sentence = `#${prA}'s change reached main without a merge commit, so Forerunner cannot take it out by itself: undo it by hand, or ask in Chat for a task that does it.`;
    for (let press = 0; press < 2; press++) {
      const answer = await takeOutAfterRestart(m).takeOut(a.id);
      await m.host.settle();
      expect(answer).toMatchObject({ state: "refused", sentence, number: null, url: null });
    }
    expect(sentence).not.toMatch(/Try again/);
    expect(await m.hostGit("for-each-ref", "--format=%(refname)", "refs/heads")).toBe(
      branchesBefore,
    );
    expect((await m.github.listPullRequests(REPO, { state: "all" })).length).toBe(pullsBefore);
    expect(await m.record(a.id)).toMatchObject({ merge_sha: null, take_out_state: null });
  });

  it("L4-github-124 (c): a pull request rebuilt without the closed one it built on is marked rebuilt in the Overview's list (its critic's review read work that is gone), and one that was not rebuilt is not", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const c = await m.runTask("Add rules");
    const [prB, prC] = [await m.prNumber(b.id), await m.prNumber(c.id)];
    await m.close(a.id);
    await m.poll();
    expect(await m.record(b.id)).toMatchObject({ last_outcome: "rebuilt_without" });
    const project = await m.w.store.project.mustGet(m.w.project);
    const view = await new ProjectPullRequests({ store: m.w.store, host: m.github }).view(project);
    const rowB = view.waiting.find((r) => r.number === prB);
    const rowC = view.waiting.find((r) => r.number === prC);
    // Before: B was listed with review "critic" and nothing else, so the Overview put it under
    // "Reviewed by the critic" as if that review covered what its branch holds now.
    expect(rowB).toMatchObject({ kind: "task", review: "critic", rebuilt: true });
    expect(rowC?.rebuilt).toBeUndefined();
  });

  it("L4e-left-6: after A was closed and its change reached main through B's merge, the Overview's Last result says so, never 'merged #A and #B'; chat's facts do not list A as merged", async () => {
    const m = await chainWorld({ level: 2 });
    // One session leaves both pull requests for the person.
    const a = await m.w.addTask("Add page");
    const b = await m.w.addTask("Add footer", { depends_on: [a.id] });
    await m.session();
    const [prA, prB] = [await m.prNumber(a.id), await m.prNumber(b.id)];
    await m.close(a.id);
    expect((await m.github.mergePullRequest(REPO, prB)).merged).toBe(true);
    await m.host.settle();
    await m.poll();
    expect(await m.record(a.id)).toMatchObject({ last_outcome: "merged_through" });
    const summary = await projectSummary(m.w.store, m.w.project, 1);
    // Before: ["Since then: merged #1 and #2."].
    expect(summary.lastSession?.since).toEqual([
      `Since then: merged #${prB}. #${prA}'s change reached main through #${prB}.`,
    ]);
    const block = filesBlock(
      null,
      await repositoryFacts(m.w.store, await m.w.store.project.mustGet(m.w.project)),
    );
    const urlA = `/pull/${prA}`;
    const merged = block.split("\n").find((l) => l.startsWith("Merged: ")) ?? "";
    // Before: A's pull request was listed under "Merged:" beside B's.
    expect(merged).toContain(`/pull/${prB}`);
    expect(merged).not.toContain(urlA);
    expect(block).toContain(`Closed, but its change reached main through #${prB}: "Add page"`);
  });
});

describe("f19: Merge on a chain right after main moved (GitHub's 'Base branch was modified')", {
  timeout: 240_000,
}, () => {
  type ChainWorld = Awaited<ReturnType<typeof chainWorld>>;
  const changedAfterReview = /changed after the review/;
  /** The Overview's Merge, as compose wires it: answered at once, the merges in the background. */
  async function press(m: ChainWorld, n: number) {
    const project = await m.w.store.project.mustGet(m.w.project);
    const prs = new ProjectPullRequests({
      store: m.w.store,
      host: m.github,
      merge: m.merge,
      closedAtPress: (task, info) => m.dependents.closedAtPress(task, info),
    });
    const answer = await prs.merge(project, n, m.w.human);
    await prs.idle();
    await m.host.settle();
    return answer;
  }
  async function overviewRow(m: ChainWorld, n: number) {
    const project = await m.w.store.project.mustGet(m.w.project);
    const view = await new ProjectPullRequests({ store: m.w.store, host: m.github }).view(project);
    return view.waiting.find((r) => r.number === n);
  }
  /** The Tasks row's words of a task (GET /projects/:id/tasks reads `taskDisplay`). */
  async function rowOf(m: ChainWorld, taskId: string) {
    const tasks = await m.w.store.task.list({ project_id: m.w.project } as never);
    const ctx = await loadTaskDisplayContext(m.w.store, tasks, true);
    const t = tasks.find((x) => x.id === taskId);
    if (!t) throw new Error("no task");
    return taskDisplay(t, ctx);
  }
  /** GitHub's answers to the merge calls of pull request `n` (its REST log): 200, 405, ... */
  const mergeAnswers = (m: ChainWorld, n: number) =>
    m.host
      .requests()
      .filter((r) => r.method === "PUT" && r.path === `/repos/${FULL}/pulls/${n}/merge`)
      .map((r) => r.status);
  /** Everything the person reads about a task's merge: its record, its row, its cards. */
  async function wordsOf(m: ChainWorld, taskId: string, n: number) {
    const record = await m.record(taskId);
    const row = await rowOf(m, taskId);
    const cards = await m.cards(taskId);
    const overview = await overviewRow(m, n);
    return JSON.stringify({ sentence: record.sentence, row, cards, overview });
  }
  /** Three tasks, each built on the one before (as #66, #67 and #68 were). */
  async function chainOfThree() {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const c = await m.runTask("Add header", { dependsOn: [b.id] });
    const prs = [await m.prNumber(a.id), await m.prNumber(b.id), await m.prNumber(c.id)] as const;
    return { m, a, b, c, prs };
  }

  it("Merge on the last of a chain while GitHub refuses each next merge for a moment after main moved: all three merge in order, each record says merged, nothing says 'changed after the review', no card", async () => {
    const { m, a, b, c, prs } = await chainOfThree();
    const [prA, prB, prC] = prs;
    // As GitHub does right after a merge into main (the real project, 10 Dec: #67 a few seconds
    // after #66): the next merge call of each open pull request on main is refused once with 405
    // "Base branch was modified. Review and try the merge again."
    m.host.ops.baseModifiedRefusals = 1;
    expect(await press(m, prC)).toEqual({
      state: "queued",
      sentence: `Merging #${prA}, #${prB} and #${prC} in order.`,
      order: [prA, prB, prC],
    });
    for (const [t, n] of [
      [a, prA],
      [b, prB],
      [c, prC],
    ] as const)
      expect(await wordsOf(m, t.id, n)).not.toMatch(changedAfterReview);
    for (const t of [a, b, c]) {
      expect(await m.record(t.id)).toMatchObject({ state: "merged", last_outcome: "merged" });
      expect((await m.pr(t.id)).merged).toBe(true);
      expect(await m.cards(t.id)).toEqual([]);
      expect((await rowOf(m, t.id)).label).toBe("Merged");
    }
    // GitHub did refuse B and C once each; Forerunner read them again and merged.
    expect(mergeAnswers(m, prB)).toEqual([405, 200]);
    expect(mergeAnswers(m, prC)).toEqual([405, 200]);
    // In order, merge commits: B's merge commit's first parent is A's, C's is B's.
    const parents = async (sha: string | null) =>
      (await m.hostGit("rev-list", "--parents", "-n", "1", sha ?? "")).split(" ").slice(1);
    const [ra, rb, rc] = [await m.record(a.id), await m.record(b.id), await m.record(c.id)];
    expect((await parents(rb.merge_sha))[0]).toBe(ra.merge_sha);
    expect((await parents(rc.merge_sha))[0]).toBe(rb.merge_sha);
    // The wait was short: a few seconds at most for each.
    expect(m.settleWaits.reduce((s, ms) => s + ms, 0)).toBeLessThanOrEqual(2 * 15_000);
  });

  it("GitHub still refusing after a few tries: the chain stops there with a true sentence and Merge still offered, never 'changed after the review' and no card; the next Merge, once GitHub is done, merges the rest in order", async () => {
    const { m, a, b, c, prs } = await chainOfThree();
    const [, prB, prC] = prs;
    m.host.ops.baseModifiedRefusals = 1_000;
    expect((await press(m, prC)).state).toBe("queued");
    expect((await m.pr(a.id)).merged).toBe(true);
    expect((await m.pr(b.id)).merged).toBe(false);
    expect((await m.pr(c.id)).merged).toBe(false);
    const sentence = `GitHub was still updating #${prB} after a change to main: press Merge on the Overview in a moment.`;
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "host_updating",
      sentence,
    });
    // Bounded: a few tries a few seconds apart, then it stops.
    const answers = mergeAnswers(m, prB);
    expect(answers.every((s) => s === 405)).toBe(true);
    expect(answers.length).toBeGreaterThan(1);
    expect(answers.length).toBeLessThanOrEqual(6);
    expect(m.settleWaits.reduce((s, ms) => s + ms, 0)).toBeLessThanOrEqual(15_000);
    expect(mergeAnswers(m, prC)).toEqual([]);
    // The Overview still offers Merge for B and says why it is not merged; the Tasks row too.
    expect((await overviewRow(m, prB))?.merge).toMatchObject({
      state: "left_to_you",
      canMerge: true,
      sentence,
    });
    expect(await rowOf(m, b.id)).toMatchObject({
      label: "Accepted · waiting for you to merge",
      detail: sentence,
    });
    // C waits for B, with B's Merge in front of it.
    expect(await m.record(c.id)).toMatchObject({
      state: "left_to_you",
      sentence: `#${prC} builds on #${prB}, which is not merged yet: merge #${prB} first.`,
    });
    expect((await overviewRow(m, prC))?.merge).toMatchObject({ canMerge: true, first: [prB] });
    for (const [t, n] of [
      [b, prB],
      [c, prC],
    ] as const) {
      expect(await m.cards(t.id)).toEqual([]);
      expect(await wordsOf(m, t.id, n)).not.toMatch(changedAfterReview);
    }
    // GitHub is done: Merge on C again merges B and C, in order.
    m.host.ops.baseModifiedRefusals = 0;
    expect(await press(m, prC)).toEqual({
      state: "queued",
      sentence: `Merging #${prB} and #${prC} in order.`,
      order: [prB, prC],
    });
    for (const t of [b, c]) {
      expect((await m.pr(t.id)).merged).toBe(true);
      expect(await m.record(t.id)).toMatchObject({ state: "merged", sentence: "" });
      expect((await rowOf(m, t.id)).label).toBe("Merged");
    }
  });

  // F25 (real project, step P): a chain that stopped at one pull request said "#M builds on #N,
  // which is not merged yet: merge #N first." of every pull request after it in the merge order,
  // also of one that does not build on #N at all (a sibling the pressed task also builds on).
  it("a chain that stops at one pull request says 'builds on' only of those that build on it (directly or through another not merged); a sibling after it in the order keeps a plain Merge and merges on its own", async () => {
    const m = await chainWorld({ level: 2 });
    const a = await m.runTask("Add page");
    const b = await m.runTask("Add footer", { dependsOn: [a.id] });
    const c = await m.runTask("Add header", { dependsOn: [a.id] });
    const d = await m.runTask("Add layout", { dependsOn: [b.id, c.id] });
    const e = await m.runTask("Add theme", { dependsOn: [d.id] });
    const [prA, prB, prC, prD, prE] = [
      await m.prNumber(a.id),
      await m.prNumber(b.id),
      await m.prNumber(c.id),
      await m.prNumber(d.id),
      await m.prNumber(e.id),
    ];
    // GitHub refuses every merge after A's moved main: the chain stops at B.
    m.host.ops.baseModifiedRefusals = 1_000;
    expect((await press(m, prE)).order).toEqual([prA, prB, prC, prD, prE]);
    expect((await m.pr(a.id)).merged).toBe(true);
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "host_updating",
    });
    // C builds on A (merged), not on B: it waits for the person's Merge like any accepted pull
    // request, and the Overview offers Merge with nothing in front of it and no sentence.
    expect((await m.record(c.id)).sentence).not.toMatch(/builds on/);
    expect(await m.record(c.id)).toMatchObject({
      state: "left_to_you",
      approval: "none",
      sentence: `#${prC} waits for you to merge it: press Merge on the Overview.`,
    });
    expect((await overviewRow(m, prC))?.merge).toEqual({
      state: "left_to_you",
      canMerge: true,
      sentence: null,
      first: [],
    });
    expect(await rowOf(m, c.id)).toMatchObject({ label: "Accepted · waiting for you to merge" });
    expect(JSON.stringify(await rowOf(m, c.id))).not.toMatch(/builds on/);
    // D builds on B directly, E through D (not merged): each says so.
    expect((await m.record(d.id)).sentence).toBe(
      `#${prD} builds on #${prB}, which is not merged yet: merge #${prB} first.`,
    );
    expect((await m.record(e.id)).sentence).toBe(
      `#${prE} builds on #${prB}, which is not merged yet: merge #${prB} first.`,
    );
    for (const t of [c, d, e]) expect(await m.cards(t.id)).toEqual([]);
    // GitHub is done: Merge on C merges C alone; D and E still wait for B.
    m.host.ops.baseModifiedRefusals = 0;
    expect(await press(m, prC)).toEqual({
      state: "queued",
      sentence: `Merging #${prC}.`,
      order: [prC],
    });
    expect((await m.pr(c.id)).merged).toBe(true);
    expect(await m.record(c.id)).toMatchObject({ state: "merged" });
    for (const t of [b, d, e]) expect((await m.pr(t.id)).merged).toBe(false);
    // Merge on E then merges the rest, in order.
    expect((await press(m, prE)).order).toEqual([prB, prD, prE]);
    for (const t of [b, d, e]) expect((await m.pr(t.id)).merged).toBe(true);
  });

  it("a commit pushed to the branch on GitHub between the press and the merge call is still 'changed after the review', at once: nothing merges, no wait, one card, no Merge", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    const reviewed = (await m.record(t.id)).reviewed_head_sha;
    const branch = (await m.w.store.task.mustGet(t.id)).branch ?? "";
    const held = m.hold("mergePullRequest");
    const pressed = press(m, pr);
    await held.reached;
    await m.host.seedCommit(FULL, { "theirs.txt": "pushed on GitHub\n" }, "Their change", branch);
    held.release();
    expect((await pressed).state).toBe("queued");
    expect((await m.pr(t.id)).merged).toBe(false);
    // GitHub refused the reviewed head (409); Forerunner did not wait or try again.
    expect(mergeAnswers(m, pr)).toEqual([409]);
    expect(m.settleWaits).toEqual([]);
    const sentence = `#${pr} changed after the review: look at the new commits, then merge it yourself on GitHub, or redo the task from its row in Tasks.`;
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "head_moved",
      reviewed_head_sha: reviewed,
      sentence,
    });
    expect(await m.cards(t.id)).toEqual([
      { title: '"Add page" changed after the review', body: sentence },
    ]);
    expect((await overviewRow(m, pr))?.merge).toMatchObject({ canMerge: false, sentence });
  });

  // Review of the fix: Stop all holds the merges too ("Stop all holds the merges too", S.8). The
  // waits on GitHub made the person's Merge a run of up to 15 s and four more merge calls, and
  // nothing looked at the kill switch after the first: Stop all pressed during a wait still
  // merged the pull request on GitHub.
  it("Stop all pressed while the Merge waits for GitHub: no merge call after it, the pull request is not merged and its row says why, nothing is tried while Stop all holds, and the chain merges in order once sessions are allowed again", async () => {
    const { m, a, b, c, prs } = await chainOfThree();
    const [, prB, prC] = prs;
    m.host.ops.baseModifiedRefusals = 1_000;
    let pressedStop = false;
    m.duringNextSettle(async () => {
      await m.w.kill.stop("all", "Stop all", { by: "stop_all" });
      pressedStop = true;
      // GitHub is done a moment later: only Stop all may hold B now.
      m.host.ops.baseModifiedRefusals = 0;
    });
    expect((await press(m, prC)).state).toBe("queued");
    expect(pressedStop).toBe(true);
    expect((await m.pr(a.id)).merged).toBe(true);
    // B was refused once before Stop all; nothing asked GitHub to merge it, or C, after it.
    expect(mergeAnswers(m, prB)).toEqual([405]);
    expect(mergeAnswers(m, prC)).toEqual([]);
    expect((await m.pr(b.id)).merged).toBe(false);
    expect((await m.pr(c.id)).merged).toBe(false);
    const sentence = `Stop all stopped the merge of #${prB}: it merges once you allow sessions again.`;
    expect(await m.record(b.id)).toMatchObject({ state: "waiting_checks", sentence });
    expect((await overviewRow(m, prB))?.merge).toMatchObject({
      state: "waiting_checks",
      canMerge: false,
      sentence,
    });
    expect(await rowOf(m, b.id)).toMatchObject({
      label: "Accepted · merges once you allow sessions again",
      detail: sentence,
    });
    for (const [t, n] of [
      [b, prB],
      [c, prC],
    ] as const) {
      expect(await m.cards(t.id)).toEqual([]);
      expect(await wordsOf(m, t.id, n)).not.toMatch(changedAfterReview);
    }
    // While Stop all holds, the retry pass tries nothing.
    expect(await m.merge.retryWaiting()).toEqual([]);
    expect(mergeAnswers(m, prB)).toEqual([405]);
    expect((await m.pr(b.id)).merged).toBe(false);
    // Allowed again: the retry pass merges B, then C, in order, each with a merge commit.
    m.w.kill.resume();
    for (let i = 0; i < 3 && !(await m.pr(c.id)).merged; i++) {
      await m.merge.retryWaiting();
      await m.host.settle();
    }
    for (const t of [b, c]) {
      expect((await m.pr(t.id)).merged).toBe(true);
      expect(await m.record(t.id)).toMatchObject({ state: "merged", sentence: "" });
      expect((await rowOf(m, t.id)).label).toBe("Merged");
    }
    expect(mergeAnswers(m, prB)).toEqual([405, 200]);
    const parents = async (sha: string | null) =>
      (await m.hostGit("rev-list", "--parents", "-n", "1", sha ?? "")).split(" ").slice(1);
    const [rb, rc] = [await m.record(b.id), await m.record(c.id)];
    expect((await parents(rc.merge_sha))[0]).toBe(rb.merge_sha);
  });

  // Review of the fix: GitHub's 409 "Head branch was modified" while the branch on GitHub is
  // still at the head being merged is asked again too; nothing tested it.
  it("GitHub answers 409 'Head branch was modified' once while the pull request and its branch are still at the reviewed head: Merge waits a moment and merges it, no card, never 'changed after the review'", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    const reviewed = (await m.record(t.id)).reviewed_head_sha;
    m.host.ops.headModifiedRefusals = 1;
    expect(await press(m, pr)).toEqual({
      state: "queued",
      sentence: `Merging #${pr}.`,
      order: [pr],
    });
    expect(mergeAnswers(m, pr)).toEqual([409, 200]);
    expect(m.settleWaits).toEqual([1000]);
    expect((await m.pr(t.id)).merged).toBe(true);
    expect(await m.record(t.id)).toMatchObject({
      state: "merged",
      last_outcome: "merged",
      reviewed_head_sha: reviewed,
    });
    expect(await m.cards(t.id)).toEqual([]);
    expect((await rowOf(m, t.id)).label).toBe("Merged");
    expect(await wordsOf(m, t.id, pr)).not.toMatch(changedAfterReview);
  });

  it("GitHub keeps answering 409 'Head branch was modified' while the pull request and its branch stay at the reviewed head: a few tries, then a true sentence with Merge still offered, no card, never 'changed after the review'; Merge again once GitHub is done merges it", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    const reviewed = (await m.record(t.id)).reviewed_head_sha;
    m.host.ops.headModifiedRefusals = 1_000;
    expect((await press(m, pr)).state).toBe("queued");
    expect((await m.pr(t.id)).merged).toBe(false);
    // Bounded: the first call and one after each wait, 15 s of waits in all.
    expect(mergeAnswers(m, pr)).toEqual([409, 409, 409, 409, 409]);
    expect(m.settleWaits).toEqual([1000, 2000, 4000, 8000]);
    const sentence = `GitHub did not merge #${pr} yet: press Merge on the Overview in a moment, or merge it on GitHub.`;
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "host_updating",
      reviewed_head_sha: reviewed,
      sentence,
    });
    expect((await overviewRow(m, pr))?.merge).toMatchObject({
      state: "left_to_you",
      canMerge: true,
      sentence,
    });
    expect(await rowOf(m, t.id)).toMatchObject({
      label: "Accepted · waiting for you to merge",
      detail: sentence,
    });
    expect(await m.cards(t.id)).toEqual([]);
    expect(await wordsOf(m, t.id, pr)).not.toMatch(changedAfterReview);
    m.host.ops.headModifiedRefusals = 0;
    expect(await press(m, pr)).toEqual({
      state: "queued",
      sentence: `Merging #${pr}.`,
      order: [pr],
    });
    expect((await m.pr(t.id)).merged).toBe(true);
    expect(await m.record(t.id)).toMatchObject({ state: "merged", sentence: "" });
  });

  // Review of the fix: GitHub's 405 "Pull Request is not mergeable" comes in the same window
  // (main moved a moment before, GitHub still works mergeability out); it was said as a
  // conflict at once, with a card and no Merge, although GitHub reported no conflict.
  it("Merge on the last of a chain while GitHub answers each next merge 'Pull Request is not mergeable' for a moment after main moved, though it reports no conflict: all three merge in order, no card, nothing says it conflicts", async () => {
    const { m, a, b, c, prs } = await chainOfThree();
    const [prA, prB, prC] = prs;
    m.host.ops.notMergeableRefusals = 1;
    expect(await press(m, prC)).toEqual({
      state: "queued",
      sentence: `Merging #${prA}, #${prB} and #${prC} in order.`,
      order: [prA, prB, prC],
    });
    expect(mergeAnswers(m, prB)).toEqual([405, 200]);
    expect(mergeAnswers(m, prC)).toEqual([405, 200]);
    for (const [t, n] of [
      [a, prA],
      [b, prB],
      [c, prC],
    ] as const) {
      expect((await m.pr(t.id)).merged).toBe(true);
      expect(await m.record(t.id)).toMatchObject({ state: "merged", last_outcome: "merged" });
      expect(await m.cards(t.id)).toEqual([]);
      expect(await wordsOf(m, t.id, n)).not.toMatch(/conflicts with|changed after the review/);
    }
  });

  it("GitHub keeps answering 'Pull Request is not mergeable' while it reports no conflict: a few tries, then a true sentence with Merge still offered and no card; once GitHub is done, Merge again merges the rest", async () => {
    const { m, b, c, prs } = await chainOfThree();
    const [, prB, prC] = prs;
    m.host.ops.notMergeableRefusals = 1_000;
    expect((await press(m, prC)).state).toBe("queued");
    expect((await m.pr(b.id)).merged).toBe(false);
    expect(mergeAnswers(m, prB)).toEqual([405, 405, 405, 405, 405]);
    const sentence = `GitHub did not merge #${prB} yet: press Merge on the Overview in a moment, or merge it on GitHub.`;
    expect(await m.record(b.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "host_updating",
      sentence,
    });
    expect((await overviewRow(m, prB))?.merge).toMatchObject({ canMerge: true, sentence });
    for (const [t, n] of [
      [b, prB],
      [c, prC],
    ] as const) {
      expect(await m.cards(t.id)).toEqual([]);
      expect(await wordsOf(m, t.id, n)).not.toMatch(/conflicts with|changed after the review/);
    }
    m.host.ops.notMergeableRefusals = 0;
    expect((await press(m, prC)).order).toEqual([prB, prC]);
    for (const t of [b, c]) expect((await m.pr(t.id)).merged).toBe(true);
  });

  it("a real conflict on main between the press and the merge call is still a conflict, at once: GitHub reports it on the read after its refusal, no wait, its file named, one card, no Merge", async () => {
    const m = await chainWorld({ level: 2 });
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    const file = m.fileOf("Add page");
    const held = m.hold("mergePullRequest");
    const pressed = press(m, pr);
    await held.reached;
    await m.host.seedCommit(FULL, { [file]: "export const v = 'theirs';\n" }, "Their page", "main");
    held.release();
    expect((await pressed).state).toBe("queued");
    expect((await m.pr(t.id)).merged).toBe(false);
    expect(mergeAnswers(m, pr)).toEqual([405]);
    expect(m.settleWaits).toEqual([]);
    const sentence = `#${pr} conflicts with main in ${file}: resolve the conflict on GitHub, then merge it.`;
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "conflict",
      sentence,
    });
    expect((await m.cards(t.id)).map((x) => x.body)).toEqual([sentence]);
    expect((await overviewRow(m, pr))?.merge).toMatchObject({ canMerge: false, sentence });
  });

  /** The session log's lines about a task's pull request left open, as the session page words them. */
  const leftOpenLines = (m: ChainWorld, taskId: string) =>
    m.w.events
      .filter((e) => e.type === "pr.left_open" && e.payload.taskId === taskId)
      .map((e) => describeEvent(e.type, e.payload));

  // Review of the fix: the session log line and the record's sentence of a merge GitHub kept
  // refusing said two different things ("GitHub was still updating it" in the log, "GitHub did
  // not merge #N yet ... or merge it on GitHub" on the row), and both said "press Merge again"
  // after a session that merged by itself, where nobody had pressed Merge.
  it("a session merging by itself while GitHub keeps answering 409 'Head branch was modified' at the reviewed head: the session log says the row's own words, the Overview offers Merge, no card; Merge once GitHub is done merges it", async () => {
    const m = await chainWorld({ level: 2, mode: "after_review" });
    m.host.ops.headModifiedRefusals = 1_000;
    const t = await m.runTask("Add page");
    const pr = await m.prNumber(t.id);
    expect((await m.pr(t.id)).merged).toBe(false);
    expect(mergeAnswers(m, pr)).toEqual([409, 409, 409, 409, 409]);
    const sentence = `GitHub did not merge #${pr} yet: press Merge on the Overview in a moment, or merge it on GitHub.`;
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "host_updating",
      sentence,
    });
    expect((await overviewRow(m, pr))?.merge).toMatchObject({ canMerge: true, sentence });
    expect(leftOpenLines(m, t.id)).toEqual([sentence]);
    expect(await m.cards(t.id)).toEqual([]);
    m.host.ops.headModifiedRefusals = 0;
    expect((await press(m, pr)).state).toBe("queued");
    expect((await m.pr(t.id)).merged).toBe(true);
  });

  it("a session merging by itself while main moves during its merge call and GitHub keeps answering 'Base branch was modified': the session log says the row's own words, naming main, the Overview offers Merge, no card", async () => {
    const m = await chainWorld({ level: 2, mode: "after_review" });
    m.host.ops.baseModifiedRefusals = 1_000;
    const held = m.hold("mergePullRequest");
    const running = m.runTask("Add page");
    await held.reached;
    await m.host.seedCommit(FULL, { "docs/other.md": "other\n" }, "Other change", "main");
    held.release();
    const t = await running;
    const pr = await m.prNumber(t.id);
    expect((await m.pr(t.id)).merged).toBe(false);
    expect(mergeAnswers(m, pr)).toEqual([405, 405, 405, 405, 405]);
    const sentence = `GitHub was still updating #${pr} after a change to main: press Merge on the Overview in a moment.`;
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "host_updating",
      sentence,
    });
    expect((await overviewRow(m, pr))?.merge).toMatchObject({ canMerge: true, sentence });
    expect(leftOpenLines(m, t.id)).toEqual([sentence]);
    expect(await m.cards(t.id)).toEqual([]);
  });

  // Review of the fix: inside a session the waits on GitHub came after the checks wait, which
  // ends one poll before the session's deadline, so with a short poll the last merge calls (up to
  // 15 s later) and their audit rows landed after the session's time was up.
  it("in a session with little time left and a short poll, the waits on GitHub end inside the session's time: no merge call after its deadline, and the row says GitHub did not merge it yet, with Merge offered", async () => {
    const m = await chainWorld({ level: 2, mode: "after_review", checksPollMs: 10 });
    m.host.ops.headModifiedRefusals = 1_000;
    const wallClockMs = 5_000;
    const t = await m.runTask("Add page", { wallClockMs });
    const pr = await m.prNumber(t.id);
    const [session] = await m.w.store.session.list({ project_id: m.w.project } as never, {
      limit: 5,
    });
    const deadline = Date.parse(session?.started_at ?? session?.created_at ?? "") + wallClockMs;
    const calls = m.host
      .requests()
      .filter((r) => r.method === "PUT" && r.path === `/repos/${FULL}/pulls/${pr}/merge`);
    expect(calls.filter((r) => Date.parse(r.at) >= deadline).map((r) => r.at)).toEqual([]);
    expect(calls.map((r) => r.status)).toEqual([409, 409, 409]);
    // 1 s and 2 s fit before the deadline (less one poll); 4 s more would not.
    expect(m.settleWaits).toEqual([1000, 2000]);
    expect((await m.pr(t.id)).merged).toBe(false);
    const sentence = `GitHub did not merge #${pr} yet: press Merge on the Overview in a moment, or merge it on GitHub.`;
    expect(await m.record(t.id)).toMatchObject({
      state: "left_to_you",
      last_outcome: "host_updating",
      sentence,
    });
    expect((await overviewRow(m, pr))?.merge).toMatchObject({ canMerge: true, sentence });
    expect(leftOpenLines(m, t.id)).toEqual([sentence]);
    expect(await m.cards(t.id)).toEqual([]);
  });
});
