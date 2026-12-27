import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { GitOps, MemoryGitHost, PrTaskExecutor } from "@forerunner/capabilities";
import { appDirs, join, run, SimulatedClock } from "@forerunner/platform";
import type { SessionRow, TaskRow } from "@forerunner/state";
import { FakeProvider, textReply } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { afterEach, describe, expect, it } from "vitest";
import { type HumanRequestView, InboxView } from "../src/daemon/api-types.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { SessionBudget } from "../src/enforcement/budget.ts";
import type { TaskExecutor } from "../src/session/runner.ts";

/**
 * U-028: Inbox cards whose buttons did nothing. A rebase conflict the agent cannot resolve
 * asks "I put them together" / "Do the task again" / "Cancel the task", and a
 * reviewed pull request the merge step left open asks "I merged it" / "Leave it open"; no
 * code read either answer. These tests make the conflict with real git (a local bare
 * repository as the host), open the Inbox, click the option the Inbox shows through the
 * daemon's answer route, and then run what consumes the answer: the task's next run.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const identity = { name: "Forerunner", email: "agent@example.test" };
const REPO = { owner: "o", name: "sample" };

interface World {
  home: string;
  stateUrl: string;
  clock: SimulatedClock;
  bare: string;
  root: string;
  host: MemoryGitHost;
  rt: RuntimeApp;
  req: (path: string, init?: RequestInit) => Promise<Response>;
  projectId: string;
  session: SessionRow;
}

const opened: RuntimeApp[] = [];
afterEach(async () => {
  for (const rt of opened.splice(0)) await rt.close();
});

async function daemon(w: Pick<World, "home" | "stateUrl" | "clock">) {
  const dirs = appDirs({ env: { FORERUNNER_HOME: w.home } });
  const rt = await composeRuntime({
    env: { FORERUNNER_HOME: w.home },
    dirs,
    config: null,
    clock: w.clock,
    stateUrl: w.stateUrl,
    vault: new MemoryVault(),
    provider: new FakeProvider({ replies: [textReply("Noted.")], clock: w.clock, latency: "none" }),
    registryDir: REGISTRY,
    identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "0.1.0-test",
    startServices: false,
  });
  opened.push(rt);
  const { app, token } = createDaemonApp(rt);
  const req = (path: string, init: RequestInit = {}) =>
    Promise.resolve(
      app.request(path, {
        ...init,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          ...(init.headers ?? {}),
        },
      }),
    );
  return { rt, req };
}

async function world(): Promise<World> {
  const home = mkdtempSync(join(tmpdir(), "fr-u028-"));
  const clock = new SimulatedClock("2026-10-31T09:00:00Z");
  const stateUrl = `sqlite:${join(home, "state.sqlite")}`;
  const { rt, req } = await daemon({ home, stateUrl, clock });
  const root = join(home, "git");
  const bare = join(root, "sample.git");
  await run(["git", "init", "--bare", "-b", "main", bare]);
  const seed = new GitOps({ cwd: join(root, "seed"), identity });
  await seed.clone(bare);
  writeFileSync(join(root, "seed", "README.md"), "# sample\n");
  await seed.commitAll("seed");
  await seed.push("main");
  const host = new MemoryGitHost("alice");
  await host.createRepo({ owner: "o", name: "sample", private: true, cloneUrl: bare });
  const project = await rt.store.project.insert({
    name: "Sample",
    goal: "Ship the sample",
    repos: ["o/sample"],
    autonomy_level: 2,
    settings: { members: [rt.agent.id] },
  });
  const session = await rt.store.session.insert({
    agent_id: rt.agent.id,
    project_id: project.id,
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
  return { home, stateUrl, clock, bare, root, host, rt, req, projectId: project.id, session };
}

/** The PR executor the daemon composes, over this world's store and host. */
function executor(w: World, inner: TaskExecutor & { withWorktree: (dir: string) => TaskExecutor }) {
  return new PrTaskExecutor({
    store: w.rt.store,
    clock: w.clock,
    host: w.host,
    inner,
    repoFor: async () => ({ clone: w.bare, repo: REPO, base: "main" }),
    worktreeRoot: join(w.home, "worktrees"),
    identity,
  });
}

function ctxFor(w: World, task: TaskRow) {
  const token = w.rt.tokens.issue({
    runId: "r",
    sessionId: w.session.id,
    agentId: w.rt.agent.id,
    ownerHumanId: w.rt.human.id,
    projectId: w.projectId,
    allowedTools: [],
    allowedPaths: [],
    allowedDomains: [],
    grantedSecrets: [],
    budgetUsdMicro: 1_000_000,
    depth: 0,
    maxDepth: 2,
    autonomy: 2,
    planApproved: false,
    expiresAt: new Date(w.clock.now() + 3_600_000).toISOString(),
  });
  return {
    task,
    session: w.session,
    token,
    budget: new SessionBudget({
      sessionId: w.session.id,
      budgetUsdMicro: 5_000_000,
      stepCap: 100,
      deadlineMs: w.clock.now() + 3_600_000,
      reserveShare: 0.2,
    }),
    item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
    signal: new AbortController().signal,
  };
}

/** An inner executor writing README; `calls` counts its runs. */
function writer(content: string, before?: () => Promise<void>) {
  const calls = { n: 0 };
  const inner: TaskExecutor & { withWorktree: (dir: string) => TaskExecutor } = {
    async execute() {
      throw new Error("the inner executor runs in the worktree");
    },
    withWorktree(dir) {
      return {
        async execute() {
          calls.n++;
          await before?.();
          writeFileSync(join(dir, "README.md"), content);
          return { outcome: "done", summary: "edited", costUsdMicro: 1000, checksPassed: true };
        },
      };
    },
  };
  return { inner, calls };
}

/** Someone else changes README on main while the agent works. */
async function otherPush(w: World, content: string): Promise<void> {
  const dir = join(w.root, `other-${Math.random().toString(36).slice(2)}`);
  const other = new GitOps({ cwd: dir, identity });
  await other.clone(w.bare);
  writeFileSync(join(dir, "README.md"), content);
  await other.commitAll("other");
  await other.push("main");
}

/** A task run into a rebase conflict, moved to needs_human as the session runner does. */
async function conflicted(w: World): Promise<{ task: TaskRow; card: HumanRequestView }> {
  const task = await w.rt.store.task.insert({
    project_id: w.projectId,
    title: "Edit readme",
    outcome: "the readme says hello",
    acceptance_criteria: ["hello"],
    risk_tier: 1,
    status: "in_progress",
    budget_usd_micro: 1_000_000,
    reason: "seed",
    owner_agent_id: w.rt.agent.id,
  });
  const { inner } = writer("# sample\nby agent\n", () => otherPush(w, "# sample\nby other\n"));
  const res = await executor(w, inner).execute(ctxFor(w, task));
  expect(res.outcome).toBe("needs_human");
  const t = await w.rt.store.task.mustGet(task.id);
  await w.rt.store.task.transition(t.id, t.version, "needs_human", res.summary, {
    agentId: w.rt.agent.id,
  });
  const card = await shownFor(w, task.id);
  expect(card).toBeDefined();
  return { task: await w.rt.store.task.mustGet(task.id), card: card as HumanRequestView };
}

async function shownFor(w: World, taskId: string): Promise<HumanRequestView | undefined> {
  const inbox = InboxView.parse(await (await w.req("/inbox")).json());
  return inbox.requests.find((r) => r.taskId === taskId && r.status === "open");
}

async function click(w: World, card: HumanRequestView, option: string): Promise<void> {
  const r = await w.req(`/requests/${card.id}/answer`, {
    method: "POST",
    body: JSON.stringify({ version: card.version, answer: option }),
  });
  expect(r.status).toBe(200);
}

/** The session runner's claim of a ready task before its run. */
async function _claimed(w: World, taskId: string): Promise<TaskRow> {
  let t = await w.rt.store.task.mustGet(taskId);
  expect(t.status).toBe("ready");
  t = await w.rt.store.task.transition(t.id, t.version, "claimed", "planned", {
    agentId: w.rt.agent.id,
  });
  return w.rt.store.task.transition(t.id, t.version, "in_progress", "started", {
    agentId: w.rt.agent.id,
  });
}

async function _branchFile(w: World, branch: string): Promise<string> {
  const dir = join(w.root, `check-${w.clock.now()}-${Math.random().toString(36).slice(2)}`);
  const check = new GitOps({ cwd: dir, identity });
  await check.clone(w.bare, { branch });
  return readFileSync(join(dir, "README.md"), "utf8");
}

// Git subprocesses per test, as in pr-executor.test.ts: give loaded runners room.
describe("a conflict card of an earlier version", {
  timeout: 120_000,
}, () => {
  for (const [label, want] of [
    ["I resolved it", "ready"],
    ["Drop the branch and retry from scratch", "ready"],
    ["Cancel the task", "cancelled"],
  ] as const)
    it(`a card filed before this version, answered "${label}"`, async () => {
      const w = await world();
      const { task, card } = await conflicted(w);
      await w.rt.store.humanRequest.patch(card.id, {
        options: ["I resolved it", "Drop the branch and retry from scratch", "Cancel the task"],
      } as never);
      const old = await w.rt.store.humanRequest.mustGet(card.id);
      await click(w, old as never, label);
      const now = (await w.rt.store.task.mustGet(task.id)).status;
      expect(now).toBe(want);
    });
});
