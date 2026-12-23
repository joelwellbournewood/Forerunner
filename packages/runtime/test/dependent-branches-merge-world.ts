import { mkdtempSync, writeFileSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { GitHubHost, PrTaskExecutor } from "@forerunner/capabilities";
import { join, run } from "@forerunner/platform";
import type { MergeRecordRow, TaskRow } from "@forerunner/state";
import { FakeGitHost } from "@forerunner/testenv";
import { requestViews } from "../src/daemon/views.ts";
import { EnforcementHooks } from "../src/enforcement/hooks.ts";
import {
  AllowAllCaps,
  AutoApprove,
  MemoryAudit,
  MemoryLedger,
  NoSecrets,
} from "../src/enforcement/ports.ts";
import { MERGE_PR_TOOL, ReviewedPrMerge } from "../src/loop/merge.ts";
import type { MergeMode } from "../src/loop/merge-mode.ts";
import { DependentBranches } from "../src/session/dependent-branches.ts";
import { GitHostWatcher } from "../src/session/githost-watcher.ts";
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
 * The world of `dependent-branches-merge.test.ts`, `dependent-branches-merge-wave15.test.ts` and
 * `dependent-branches-merge-github.test.ts`: the parts composed as the daemon composes them
 * (the session runner, the PR executor, the merge step with its record, the git host watcher
 * whose callbacks reach `DependentBranches`, and the testenv fake GitHub). Until 2026-12-15 the
 * three were one file; they are three so vitest can run them side by side (testing.md, "Windows
 * unit 3 of 3 split").
 */
export const identity = { name: "Alice (Forerunner)", email: "alice@example.test" };
export const REPO = { owner: "alice", name: "app" };
export const FULL = "alice/app";
export const roots: string[] = [];
const hosts: FakeGitHost[] = [];
const worlds: LoopWorld[] = [];

/** For each test file's `afterEach`: every world, its fake GitHub and its folders. */
export async function closeWorlds(): Promise<void> {
  for (const w of worlds.splice(0)) await w.close();
  for (const h of hosts.splice(0)) await h.stop();
  for (const r of roots.splice(0)) await rm(r, { recursive: true, force: true });
}

export async function chainWorld(opts: {
  level: 2 | 3;
  /** Default "you" (You press Merge); null: the project has no choice of its own (ADR 0130). */
  mode?: MergeMode | null;
  /** The merge step's poll (FORERUNNER_MERGE_CHECKS_POLL_MS); default 30 s. */
  checksPollMs?: number;
  /** The first reviews' answers, in order (every later one accepts). */
  reviews?: Parameters<typeof submitReply>[0][];
}) {
  const w = await loopWorld({
    replies: [
      ...(opts.reviews ?? []).map((r) => submitReply(r, { times: 1 })),
      submitReply({ grade: 91 }, { times: Number.POSITIVE_INFINITY }),
      closingReply(),
    ],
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
    ...(opts.mode === null ? {} : { settings: { merge_mode: opts.mode ?? "you" } }),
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
  /** Or what it does in its folder, by title (a line added to a file earlier work wrote). */
  const works = new Map<string, (dir: string) => void>();
  const fileOf = (title: string) => `src/${title.toLowerCase().replace(/[^a-z]+/g, "-")}.ts`;
  /** Runs held open by title (`holdRun`): each resolves once the test releases it. */
  const runHolds = new Map<string, () => Promise<void>>();
  /** Tasks a run that starts now reads as still in review (`runTask`'s `beside`). */
  const notYetAccepted = new Set<string>();
  const tasks = new Proxy(w.store.task, {
    get(target, prop, receiver) {
      if (prop !== "list") {
        const value = Reflect.get(target, prop, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      }
      return async (...args: Parameters<typeof target.list>) =>
        (await target.list(...args)).map((t) =>
          notYetAccepted.has(t.id) ? { ...t, status: "in_review" as const } : t,
        );
    },
  });
  const executor = new PrTaskExecutor({
    store: new Proxy(w.store, {
      get: (target, prop) => (prop === "task" ? tasks : Reflect.get(target, prop)),
    }),
    clock: w.clock,
    host: github,
    inner: {
      execute: (ctx) => done.execute(ctx),
      withWorktree: (dir) => ({
        async execute(ctx) {
          // A run a test holds open (TM-5): its folder stays locked until the test releases it.
          await runHolds.get(ctx.task.title)?.();
          await mkdir(join(dir, "src"), { recursive: true });
          const work = works.get(ctx.task.title);
          work?.(dir);
          const files = writes.get(ctx.task.title) ?? {
            ...(work
              ? {}
              : {
                  [fileOf(ctx.task.title)]: `export const v = "${ctx.task.title}";\n`,
                }),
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
    works,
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
        /**
         * Tasks done before that are accepted only after this one started (the person looked at
         * them later): its branch starts from main without their work (ADR 0130), so both can
         * change the same lines.
         */
        beside?: string[];
      } = {},
    ): Promise<TaskRow> {
      const task = await w.addTask(title, { depends_on: o.dependsOn ?? [] });
      for (const id of o.beside ?? []) notYetAccepted.add(id);
      await m.session(o);
      notYetAccepted.clear();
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
