// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtempSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { appDirs, ForerunnerError, join, SystemClock } from "@forerunner/platform";
import type { HeadroomPort, HeadroomProbe } from "@forerunner/runtime/context/headroom";
import { type ComposeOptions, composeRuntime } from "@forerunner/runtime/daemon/compose";
import { createDaemonApp } from "@forerunner/runtime/daemon/server";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it } from "vitest";
import { MemoryGitHost } from "../../../packages/capabilities/src/githost/memory.ts";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { ModelCallLog } from "../../../testenv/src/bench/call-log.ts";
import { benchOptionsFromEnv, createRolePlayer } from "../../../testenv/src/bench/role-player.ts";
import { createClient } from "../src/api/client.ts";
import { eventually } from "./real-daemon-harness.ts";

/**
 * sk-stopfix (W8j-sgfu-stopmiss, W8j-sgfu-laterow), at the boundary the person uses: the UI's own
 * client against the real daemon with the bench stand-in model. A session said to have started
 * has a row in the Sessions list from that moment, and Stop on it, or Stop all, stops it before
 * any model call, while it still prepares (the context step, the project's skills read).
 *
 * Before, the run's kill was registered only after its context step (the Headroom probe), so a
 * Stop in that window took the ended-session path: answered "stopped" and "Stopped by you" while
 * the run went on, did its task and paid its model calls. And the run read the project's skills
 * (GitHub) before its row was written, so a Start on a GitHub project whose GitHub answered slowly
 * showed no row for as long as GitHub took, and Stop had nothing to press.
 *
 * Each slow step is held on real state the test releases: a Headroom probe stand-in that waits,
 * and the stand-in git host's repository read that waits. No case waits on a timer.
 */

const REGISTRY = fileURLToPath(new URL("../../../evals/registry", import.meta.url));
const NO_ENGINE = {
  engine: "none" as const,
  problem: "not_installed" as const,
  reason: "test: no engine",
  checkedAt: "2026-03-05T08:00:00.000Z",
};

const homes: string[] = [];
afterAll(() => removeHomes(homes));

/** The system clock moved to a 5th of the month, so the monthly jobs never hold the agent. */
class ShiftedClock extends SystemClock {
  private readonly offset: number;
  constructor(start: string) {
    super();
    this.offset = new Date(start).getTime() - Date.now();
  }
  override now(): number {
    return Date.now() + this.offset;
  }
  override nowIso(): string {
    return new Date(this.now()).toISOString();
  }
}

/** A promise the test settles, and whether the code under test has reached it. */
function gate() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((r) => {
    open = r;
  });
  let reached: () => void = () => undefined;
  const asked = new Promise<void>((r) => {
    reached = r;
  });
  return { open, opened, asked, reached };
}

/**
 * The Headroom proxy as the context step probes it, held until the test opens it: the session's
 * context step waits on it (real state), as it waits up to its probe's timeout on a slow proxy.
 */
class HeldHeadroom implements HeadroomPort {
  readonly url = "http://127.0.0.1:8787";
  readonly held = gate();
  async probe(): Promise<HeadroomProbe> {
    this.held.reached();
    await this.held.opened;
    return { status: "not_running", available: false, url: this.url };
  }
  async tokensSaved(): Promise<number | null> {
    return null;
  }
}

async function open(prefix: string, over: Partial<ComposeOptions> = {}) {
  const home = mkdtempSync(join(tmpdir(), prefix));
  homes.push(home);
  const provider = createRolePlayer(
    benchOptionsFromEnv(
      { FORERUNNER_BENCH_DELAY_MS: "0" },
      new ModelCallLog({ file: join(home, "model-calls.jsonl") }),
    ),
  );
  // Every model call the daemon makes, counted where it leaves.
  let calls = 0;
  const stream = provider.stream.bind(provider);
  provider.stream = (req) => {
    calls += 1;
    return stream(req);
  };
  const rt = await composeRuntime({
    env: { FORERUNNER_HOME: home },
    dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
    config: null,
    clock: new ShiftedClock("2026-03-05T08:00:00Z"),
    stateUrl: `sqlite:${join(home, "state.sqlite")}`,
    vault: new MemoryVault(),
    provider,
    registryDir: REGISTRY,
    identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "0.0.0-ui-contract",
    sandboxDetection: NO_ENGINE,
    startServices: false,
    ...over,
  });
  const { app, token } = createDaemonApp(rt);
  const client = createClient(
    {
      baseUrl: "http://daemon.test",
      token,
      source: "env",
      installId: null,
      platform: null,
      shellVersion: null,
    },
    (input, init) => Promise.resolve(app.request(input, init)),
  );
  const agentId = (await client.agents())[0]?.id ?? "";
  return { rt, client, agentId, home, calls: () => calls };
}
type Opened = Awaited<ReturnType<typeof open>>;

/** A project with one ready task; `compression: "headroom"` makes its sessions probe Headroom. */
async function projectWithTask(
  a: Opened,
  opts: { name: string; repos?: string[]; headroom?: boolean; level?: number },
) {
  const project = await a.client.createProject({
    name: opts.name,
    goal: "A page that greets the visitor",
    ...(opts.repos ? { repos: opts.repos } : {}),
    ...(opts.level !== undefined ? { autonomyLevel: opts.level } : {}),
  });
  if (opts.headroom) {
    const row = await a.rt.store.project.mustGet(project.id);
    await a.rt.store.project.patch(project.id, {
      settings: { ...(row.settings as object), context: { compression: "headroom" } },
    } as never);
  }
  const task = await a.client.createTask(project.id, {
    title: "Create index.html",
    outcome: "index.html greets the visitor",
    riskTier: 1,
    specialist: "coder",
  });
  return { project, task };
}

/** What the person reads of the session once it ended, and what it did. */
async function ended(a: Opened, sessionId: string, taskId: string) {
  const s = await a.client.session(sessionId);
  const events = await a.client.sessionEvents(sessionId);
  const task = (await a.client.task(taskId)).task;
  return {
    status: s.status,
    statusText: s.statusText,
    task: task.status,
    types: events.map((e) => e.type),
    lines: events.map((e) => e.text),
  };
}

describe("sk-stopfix: Stop while a session prepares (the real daemon through the UI client)", () => {
  it("(a) Stop on the row while the context step runs: the answer is not 'stopped' while it works; it ends killed, 'Stopped by you', with no model call, no task done and no docs status", async () => {
    const headroom = new HeldHeadroom();
    const a = await open("fr-ui-real-stopwin-a-", { headroom });
    try {
      const { project, task } = await projectWithTask(a, { name: "Greeting", headroom: true });
      const started = await a.client.startSession({ agentId: a.agentId, projectId: project.id });
      expect(started.result).toBe("started");
      const sessionId = started.session?.id ?? "";
      expect(sessionId).not.toBe("");
      // The run is in its context step, held on the probe.
      await headroom.held.asked;
      const rows = await a.client.sessions({ projectId: project.id });
      expect(rows.map((r) => [r.id, r.status])).toEqual([[sessionId, "running"]]);
      const callsAtStop = a.calls();
      const answer = await a.client.stopSession(sessionId);
      // The run still holds its context step: never "stopped" nor "Stopped by you" yet.
      expect(answer.status).toBe("running");
      expect(answer.statusText).not.toBe("Stopped by you");
      headroom.held.open();
      await settleSessions(a.rt);
      const end = await ended(a, sessionId, task.id);
      expect(end).toMatchObject({ status: "killed", statusText: "Stopped by you", task: "ready" });
      expect(end.types).toContain("session.stopped");
      expect(end.types).not.toContain("task.started");
      expect(end.types).not.toContain("docs.status_written");
      expect(a.calls()).toBe(callsAtStop);
    } finally {
      headroom.held.open();
      await settleSessions(a.rt);
      await a.rt.close();
    }
  });

  it("(c) Stop all while the context step runs: it counts the session it stopped, Continue where it stopped names its project, and it ends killed by Stop all with no model call", async () => {
    const headroom = new HeldHeadroom();
    const a = await open("fr-ui-real-stopwin-c-", { headroom });
    try {
      const { project, task } = await projectWithTask(a, { name: "Greeting", headroom: true });
      const started = await a.client.startSession({ agentId: a.agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      expect(sessionId).not.toBe("");
      await headroom.held.asked;
      const callsAtStop = a.calls();
      const report = await a.client.kill({ scope: "all", reason: "stop all from the UI" });
      expect(report.killActive).toBe(true);
      // The run it stopped is counted, and the stopped bar's Continue names its project.
      expect(report.stoppedRuns).toBe(1);
      expect((await a.client.killState()).stoppedProjects).toEqual([project.id]);
      headroom.held.open();
      await settleSessions(a.rt);
      const end = await ended(a, sessionId, task.id);
      expect(end).toMatchObject({
        status: "killed",
        statusText: "Stopped: Stop all",
        task: "ready",
      });
      expect(end.types).not.toContain("task.started");
      expect(a.calls()).toBe(callsAtStop);
    } finally {
      headroom.held.open();
      await settleSessions(a.rt);
      await a.rt.close();
    }
  });

  it("(b) Start on a GitHub project whose repository read is held: the row is in the Sessions list while it reads the project's skills, with that line; Stop ends it killed with no model call", async () => {
    const host = new MemoryGitHost("alice");
    const a = await open("fr-ui-real-stopwin-b-", { gitHost: host });
    const repoRead = gate();
    try {
      const git = (cwd: string, ...args: string[]) =>
        execFileSync("git", ["-c", "user.name=S", "-c", "user.email=s@example.test", ...args], {
          cwd,
          encoding: "utf8",
        });
      const bare = join(a.home, "app.git");
      const seed = join(a.home, "seed");
      git(a.home, "init", "-q", "--bare", "-b", "main", bare);
      git(a.home, "init", "-q", "-b", "main", seed);
      git(seed, "remote", "add", "origin", bare);
      writeFileSync(join(seed, "README.md"), "# app\n");
      git(seed, "add", "-A");
      git(seed, "commit", "-q", "-m", "seed");
      git(seed, "push", "-q", "origin", "HEAD:main");
      await host.createRepo({ owner: "alice", name: "app", private: true, cloneUrl: bare });
      const { project, task } = await projectWithTask(a, {
        name: "Skills app",
        repos: ["alice/app"],
      });
      // The Start dialog's check, as the person opens it before pressing Start.
      await a.client.startCheck(project.id);
      // From the press on, every read of the repository waits until the test lets it go.
      const getRepo = host.getRepo.bind(host);
      host.getRepo = (async (ref: Parameters<typeof getRepo>[0]) => {
        repoRead.reached();
        await repoRead.opened;
        return getRepo(ref);
      }) as typeof host.getRepo;
      const pressed = a.client.startSession({ agentId: a.agentId, projectId: project.id });
      // The run reads the project's skills (GitHub holds the read).
      await repoRead.asked;
      const rows = await a.client.sessions({ projectId: project.id });
      expect(rows.map((r) => r.status)).toEqual(["running"]);
      const sessionId = rows[0]?.id ?? "";
      // The Sessions tab's working row says what it does now.
      const listed = await a.client.projectSessions(project.id);
      expect(listed.working.map((r) => [r.id, r.gist])).toEqual([
        [sessionId, "Skills app · reads the project's skills"],
      ]);
      const started = await pressed;
      expect(started.result).toBe("started");
      expect(started.session?.id).toBe(sessionId);
      const callsAtStop = a.calls();
      const answer = await a.client.stopSession(sessionId);
      expect(answer.status).toBe("running");
      // It ends while GitHub still holds the read.
      await settleSessions(a.rt);
      const end = await ended(a, sessionId, task.id);
      expect(end).toMatchObject({ status: "killed", statusText: "Stopped by you", task: "ready" });
      expect(end.types).not.toContain("task.started");
      // Its log says what it was doing when it stopped, and never that the read ended.
      expect(end.lines).toContain("Reading the project's skills.");
      expect(end.types).not.toContain("session.skills_read");
      expect(a.calls()).toBe(callsAtStop);
    } finally {
      repoRead.open();
      await settleSessions(a.rt);
      await a.rt.close();
    }
  });
});

/** A repository `alice/app` on the stand-in host, its `main` seeded with one commit. */
async function seededRepo(a: Opened, host: MemoryGitHost) {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=S", "-c", "user.email=s@example.test", ...args], {
      cwd,
      encoding: "utf8",
    });
  const bare = join(a.home, "app.git");
  const seed = join(a.home, "seed");
  git(a.home, "init", "-q", "--bare", "-b", "main", bare);
  git(a.home, "init", "-q", "-b", "main", seed);
  git(seed, "remote", "add", "origin", bare);
  writeFileSync(join(seed, "README.md"), "# app\n");
  git(seed, "add", "-A");
  git(seed, "commit", "-q", "-m", "seed");
  git(seed, "push", "-q", "origin", "HEAD:main");
  await host.createRepo({ owner: "alice", name: "app", private: true, cloneUrl: bare });
  /** The branches the repository on the host has now. */
  const branches = () =>
    git(bare, "for-each-ref", "--format=%(refname:short)", "refs/heads")
      .split("\n")
      .filter((l) => l.trim().length > 0);
  return { branches };
}

/**
 * sk-stopfix fix-up (review, lens stop): Stop after this task (the bar's Stop menu and the session
 * page, POST /sessions/:id/pause) pressed while the session prepares. The app answers "Stopping
 * after this task", so no task may start: the session ends "Stopped after the task, as asked" with
 * no model call, no push, no pull request and the task still ready, as when it is pressed after
 * the brief. Before, the brief's take-in of the inbox marked the pause message read without acting
 * on it, and the re-check before the first task never saw it: the session ran its task, pushed its
 * branch, left its pull request open and ended "Done".
 */
describe("sk-stopfix: Stop after this task while a session prepares (the real daemon through the UI client)", () => {
  it("(d) Stop after this task while GitHub holds the project's skills read: no task starts; it ends 'Stopped after the task, as asked' with no model call, no push and no pull request", async () => {
    const host = new MemoryGitHost("alice");
    const a = await open("fr-ui-real-stopwin-d-", { gitHost: host });
    const repoRead = gate();
    try {
      const repo = await seededRepo(a, host);
      const { project, task } = await projectWithTask(a, {
        name: "Skills app",
        repos: ["alice/app"],
      });
      await a.client.startCheck(project.id);
      // What the host holds before the press: the project's docs scaffold, made when it was
      // linked (its branch and its pull request), and `main`.
      const pullRequests = async () =>
        (await host.listPullRequests({ owner: "alice", name: "app" }, { state: "all" })).map(
          (p) => [p.number, p.head.ref],
        );
      const branchesBefore = repo.branches();
      const pullRequestsBefore = await pullRequests();
      expect(branchesBefore).toContain("main");
      // From the press on, every read of the repository waits until the test lets it go.
      const getRepo = host.getRepo.bind(host);
      host.getRepo = (async (ref: Parameters<typeof getRepo>[0]) => {
        repoRead.reached();
        await repoRead.opened;
        return getRepo(ref);
      }) as typeof host.getRepo;
      const pressed = a.client.startSession({ agentId: a.agentId, projectId: project.id });
      await repoRead.asked;
      const rows = await a.client.sessions({ projectId: project.id });
      expect(rows.map((r) => r.status)).toEqual(["running"]);
      const sessionId = rows[0]?.id ?? "";
      const callsAtPause = a.calls();
      const answer = await a.client.pauseSession(sessionId);
      expect(answer).toMatchObject({ status: "paused", statusText: "Stopping after this task" });
      // GitHub answers; the session goes on preparing, and stops before its first task.
      repoRead.open();
      expect((await pressed).result).toBe("started");
      await settleSessions(a.rt);
      const end = await ended(a, sessionId, task.id);
      expect(end, end.lines.join(" | ")).toMatchObject({
        status: "stopped",
        statusText: "Stopped after the task, as asked",
        task: "ready",
      });
      // Its log says so, and that the task did not start.
      expect(end.lines).toContain("Stopped after the task, as asked: 1 not started.");
      expect(end.types).not.toContain("task.started");
      expect(end.types).not.toContain("docs.status_written");
      expect(a.calls()).toBe(callsAtPause);
      // Nothing of a task reached GitHub: no branch pushed, no pull request opened.
      expect(repo.branches()).toEqual(branchesBefore);
      expect(await pullRequests()).toEqual(pullRequestsBefore);
    } finally {
      repoRead.open();
      await settleSessions(a.rt);
      await a.rt.close();
    }
  });

  it("(e) Stop after this task while the context step runs: no task starts; it ends 'Stopped after the task, as asked' with no model call", async () => {
    const headroom = new HeldHeadroom();
    const a = await open("fr-ui-real-stopwin-e-", { headroom });
    try {
      const { project, task } = await projectWithTask(a, { name: "Greeting", headroom: true });
      const started = await a.client.startSession({ agentId: a.agentId, projectId: project.id });
      expect(started.result).toBe("started");
      const sessionId = started.session?.id ?? "";
      expect(sessionId).not.toBe("");
      await headroom.held.asked;
      const callsAtPause = a.calls();
      const answer = await a.client.pauseSession(sessionId);
      expect(answer).toMatchObject({ status: "paused", statusText: "Stopping after this task" });
      headroom.held.open();
      await settleSessions(a.rt);
      const end = await ended(a, sessionId, task.id);
      expect(end, end.lines.join(" | ")).toMatchObject({
        status: "stopped",
        statusText: "Stopped after the task, as asked",
        task: "ready",
      });
      expect(end.lines).toContain("Stopped after the task, as asked: 1 not started.");
      expect(end.types).not.toContain("task.started");
      expect(a.calls()).toBe(callsAtPause);
      // live-early (W8j-stf-pauselevels): the update the Advisor and Assisted levels now send too.
      const me = await a.client.me();
      const updates = (await a.client.inbox(me.id)).messages
        .filter((m) => m.projectId === project.id)
        .map((m) => m.body);
      expect(updates).toContain(
        'Greeting: Stopped after the task, as asked. "Create index.html" is ready to continue.',
      );
    } finally {
      headroom.held.open();
      await settleSessions(a.rt);
      await a.rt.close();
    }
  });
});

/**
 * sk-carried-rest (W8j-wf-firstfail): the session's own read of the project's skills, through the
 * same client. Before, a run whose read of the repository failed with nothing kept from an earlier
 * read (no read of the project's skills since it was made) logged "Read the project's skills: none
 * is on." (the empty answer was taken for a read that worked). Now it logs that the skills could
 * not be read now and the session goes on without them. GitHub is out of reach from the press on.
 */
/**
 * live-early (W8j-stf-pauselevels): at the Advisor and Assisted levels (0 and 1) a session files
 * its plan as one card for the person to approve and ends there. Stop after this task pressed
 * while it prepares (the context step) starts no task and spends nothing at every level; at these
 * two levels it also files no plan card: the person asked it to stop, and it ends and tells them so
as a level-2 session does. Before,
 * the session filed the plan card anyway, ended "Ended with a plan for you to approve: nothing
 * done." and told the person '"Create index.html" is ready to continue.'; the guide's "Stopped
 * after the task, as asked: N not started." held only from level 2 up.
 */
describe("live-early: Stop after this task while a session prepares, at the Advisor and Assisted levels (W8j-stf-pauselevels)", () => {
  for (const level of [0, 1]) {
    it(`(level ${level}) no plan card is filed and it ends 'Stopped after the task, as asked: 1 not started.' with no model call`, async () => {
      const headroom = new HeldHeadroom();
      const a = await open(`fr-ui-real-stopwin-l${level}-`, { headroom });
      try {
        const { project, task } = await projectWithTask(a, {
          name: "Greeting",
          headroom: true,
          level,
        });
        const me = await a.client.me();
        const cardsBefore = (await a.client.inbox(me.id)).requests.map((r) => r.id);
        const updatesBefore = (await a.client.inbox(me.id)).messages.map((m) => m.id);
        const started = await a.client.startSession({ agentId: a.agentId, projectId: project.id });
        expect(started.result).toBe("started");
        const sessionId = started.session?.id ?? "";
        expect(sessionId).not.toBe("");
        await headroom.held.asked;
        const callsAtPause = a.calls();
        const answer = await a.client.pauseSession(sessionId);
        expect(answer).toMatchObject({ status: "paused", statusText: "Stopping after this task" });
        headroom.held.open();
        await settleSessions(a.rt);
        const end = await ended(a, sessionId, task.id);
        expect(end, end.lines.join(" | ")).toMatchObject({
          status: "stopped",
          statusText: "Stopped after the task, as asked",
          task: "ready",
        });
        expect(end.lines).toContain("Stopped after the task, as asked: 1 not started.");
        expect(end.lines.join(" | ")).not.toContain("plan for you to approve");
        expect(end.types).not.toContain("session.plan_filed");
        expect(end.types).not.toContain("task.started");
        expect(a.calls()).toBe(callsAtPause);
        // The Inbox holds no plan card of this session; its one update says it stopped as asked.
        const inbox = await a.client.inbox(me.id);
        const newCards = inbox.requests.filter((r) => !cardsBefore.includes(r.id));
        expect(newCards.map((r) => [r.kind, r.why])).toEqual([]);
        const newUpdates = inbox.messages
          .filter((m) => !updatesBefore.includes(m.id))
          .map((m) => m.body);
        expect(newUpdates).toEqual([
          'Greeting: Stopped after the task, as asked. "Create index.html" is ready to continue.',
        ]);
      } finally {
        headroom.held.open();
        await settleSessions(a.rt);
        await a.rt.close();
      }
    });
  }
});

describe("sk-carried-rest: a session whose first read of the project's skills fails", () => {
  it("its log says it could not read the project's skills now and goes on without them, never that none is on (W8j-wf-firstfail)", async () => {
    const host = new MemoryGitHost("alice");
    const a = await open("fr-ui-real-firstfail-", { gitHost: host });
    try {
      const git = (cwd: string, ...args: string[]) =>
        execFileSync("git", ["-c", "user.name=S", "-c", "user.email=s@example.test", ...args], {
          cwd,
          encoding: "utf8",
        });
      const bare = join(a.home, "app.git");
      const seed = join(a.home, "seed");
      git(a.home, "init", "-q", "--bare", "-b", "main", bare);
      git(a.home, "init", "-q", "-b", "main", seed);
      git(seed, "remote", "add", "origin", bare);
      writeFileSync(join(seed, "README.md"), "# app\n");
      git(seed, "add", "-A");
      git(seed, "commit", "-q", "-m", "seed");
      git(seed, "push", "-q", "origin", "HEAD:main");
      await host.createRepo({ owner: "alice", name: "app", private: true, cloneUrl: bare });
      const { project, task } = await projectWithTask(a, {
        name: "Skills app",
        repos: ["alice/app"],
      });
      // No read of the project's skills before the press: nothing of one is kept. From the
      // press on, GitHub cannot be reached.
      host.getRepo = (async () => {
        throw new ForerunnerError(
          "provider_error",
          "GitHub API unreachable at https://api.github.com: getaddrinfo ENOTFOUND api.github.com",
          { retryable: true },
        );
      }) as typeof host.getRepo;
      const started = await a.client.startSession({ agentId: a.agentId, projectId: project.id });
      expect(started.result).toBe("started");
      const sessionId = started.session?.id ?? "";
      expect(sessionId).not.toBe("");
      await settleSessions(a.rt);
      const end = await ended(a, sessionId, task.id);
      expect(end.lines).toContain("Reading the project's skills.");
      expect(end.lines, end.lines.join(" | ")).toContain(
        "Could not read the project's skills now; the session goes on without them.",
      );
      expect(end.lines).not.toContain("Read the project's skills: none is on.");
    } finally {
      await settleSessions(a.rt);
      await a.rt.close();
    }
  });
});

/**
 * U-112 (W8j-stf-startgate, W8j-sg-skillreadwait): a Start on a GitHub project whose first read of
 * its skills GitHub holds. The first read after Forerunner starts is the one the price waits for
 * (later starts price from it). Before, the start check (the Start dialog's figures) and the one
 * start check every press passes (POST /sessions, chat, the phone, Approve and start) waited for
 * that read: the press answered only once GitHub did (20 s in a review's probe, up to about a
 * minute when GitHub hangs), with no session row and no word of why. Now the press starts the
 * session at once: its row and log say it reads the project's skills (the session's own read waits
 * on the same GitHub read), and the dialog's check waits for it only a moment, as the skills list
 * does. GitHub's read itself keeps its time limits; when it gives up, the log says so plainly.
 * The read is held on real state the test releases (the stand-in git host's repository read).
 */
describe("U-112: Start while GitHub holds the first read of the project's skills (the real daemon through the UI client)", () => {
  /** What `p` gave, or "still waiting" when it has not answered within `ms` (GitHub still holds). */
  const within = async <T>(p: Promise<T>, ms: number): Promise<T | "still waiting"> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"still waiting">((r) => {
      timer = setTimeout(() => r("still waiting"), ms);
    });
    try {
      return await Promise.race([p, late]);
    } finally {
      clearTimeout(timer);
    }
  };
  /** From now on every read of the repository on the host waits until `held` opens. */
  const holdRepoReads = (host: MemoryGitHost, held: ReturnType<typeof gate>, fail = false) => {
    const getRepo = host.getRepo.bind(host);
    host.getRepo = (async (ref: Parameters<typeof getRepo>[0]) => {
      held.reached();
      await held.opened;
      if (fail)
        throw new ForerunnerError(
          "provider_error",
          "GitHub API did not answer at https://api.github.com within 30000 ms",
          { retryable: true },
        );
      return getRepo(ref);
    }) as typeof host.getRepo;
  };

  it("(f) Start with no Start dialog before: POST /sessions answers 'started' while GitHub still holds the read; the row says it reads the project's skills and the log says so; when GitHub gives up, the log says the session goes on without them", async () => {
    const host = new MemoryGitHost("alice");
    const a = await open("fr-ui-real-u112-f-", { gitHost: host });
    const repoRead = gate();
    try {
      await seededRepo(a, host);
      const { project } = await projectWithTask(a, { name: "Skills app", repos: ["alice/app"] });
      // The first read of the project's skills since Forerunner started: GitHub holds it, then
      // gives up (its request's time limit), as a GitHub that hangs does.
      holdRepoReads(host, repoRead, true);
      const callsBefore = a.calls();
      const pressed = a.client.startSession({ agentId: a.agentId, projectId: project.id });
      await repoRead.asked;
      const started = await within(pressed, 15_000);
      expect(started, "the Start answered only once GitHub did").not.toBe("still waiting");
      if (started === "still waiting") return;
      expect(started.result).toBe("started");
      const sessionId = started.session?.id ?? "";
      expect(sessionId).not.toBe("");
      // GitHub still holds the read: the session's row and its log say what it waits for.
      const listed = await a.client.projectSessions(project.id);
      expect(listed.working.map((r) => [r.id, r.gist])).toEqual([
        [sessionId, "Skills app · reads the project's skills"],
      ]);
      expect((await a.client.sessionEvents(sessionId)).map((e) => e.text)).toContain(
        "Reading the project's skills.",
      );
      // Nothing was spent while GitHub held the read.
      expect(a.calls()).toBe(callsBefore);
      // GitHub gives up: the log says so in one plain line, and the session goes on.
      repoRead.open();
      await eventually(
        async () =>
          (await a.client.sessionEvents(sessionId))
            .map((e) => e.text)
            .includes("Could not read the project's skills now; the session goes on without them."),
        "the session's line that it goes on without its skills",
        async () => (await a.client.sessionEvents(sessionId)).map((e) => e.text).join(" | "),
        30_000,
      );
      await a.client.stopSession(sessionId);
    } finally {
      repoRead.open();
      await settleSessions(a.rt);
      await a.rt.close();
    }
  }, 60_000);

  it("(g) the Start dialog's check while GitHub holds the first read: it answers in a moment with the session's plan, and the Start then starts the session at once", async () => {
    const host = new MemoryGitHost("alice");
    const a = await open("fr-ui-real-u112-g-", { gitHost: host });
    const repoRead = gate();
    try {
      await seededRepo(a, host);
      const { project } = await projectWithTask(a, { name: "Skills app", repos: ["alice/app"] });
      holdRepoReads(host, repoRead);
      const checked = await within(a.client.startCheck(project.id), 15_000);
      expect(checked, "the Start dialog waited for GitHub").not.toBe("still waiting");
      if (checked === "still waiting") return;
      // The dialog says what the session runs, and its default budget is filled in.
      expect(checked.blocked).toBeNull();
      expect(checked.ready).toBe(1);
      expect(checked.sessionBudget.usdMicro).toBeGreaterThan(0);
      // GitHub still holds the read; the person presses Start.
      const started = await within(
        a.client.startSession({ agentId: a.agentId, projectId: project.id }),
        20_000,
      );
      expect(started, "the Start answered only once GitHub did").not.toBe("still waiting");
      if (started === "still waiting") return;
      expect(started.result).toBe("started");
      const sessionId = started.session?.id ?? "";
      const listed = await a.client.projectSessions(project.id);
      expect(listed.working.map((r) => [r.id, r.gist])).toEqual([
        [sessionId, "Skills app · reads the project's skills"],
      ]);
      await a.client.stopSession(sessionId);
    } finally {
      repoRead.open();
      await settleSessions(a.rt);
      await a.rt.close();
    }
  }, 60_000);

  it("(h) a run's own read of the project's skills held by GitHub: after a moment the log says the task waits for GitHub and the row says it reads the project's skills; when GitHub gives up, the log says the task starts without them", async () => {
    const host = new MemoryGitHost("alice");
    const a = await open("fr-ui-real-u112-h-", { gitHost: host });
    const repoRead = gate();
    try {
      await seededRepo(a, host);
      const { project, task } = await projectWithTask(a, {
        name: "Skills app",
        repos: ["alice/app"],
      });
      // The session's own read of the project's skills goes through; the run's read (each run
      // reads them again at its start, ADR 0124 point 5) is the second one: from then on GitHub
      // holds every read of the repository (its API), then gives up, and its git cannot be
      // reached either (the repository's address answers nothing).
      const bare = join(a.home, "app.git");
      const catalog = a.rt.skills.catalog;
      const forProject = catalog.forProject.bind(catalog);
      let reads = 0;
      let holding = false;
      catalog.forProject = (projectId) => {
        reads += 1;
        if (reads >= 2 && !holding) {
          holding = true;
          renameSync(bare, `${bare}.away`);
        }
        return forProject(projectId);
      };
      const getRepo = host.getRepo.bind(host);
      host.getRepo = (async (ref: Parameters<typeof getRepo>[0]) => {
        if (!holding) return getRepo(ref);
        repoRead.reached();
        await repoRead.opened;
        throw new ForerunnerError(
          "provider_error",
          "GitHub API did not answer at https://api.github.com within 30000 ms",
          { retryable: true },
        );
      }) as typeof host.getRepo;
      const started = await a.client.startSession({ agentId: a.agentId, projectId: project.id });
      expect(started.result).toBe("started");
      const sessionId = started.session?.id ?? "";
      expect(sessionId).not.toBe("");
      // The run's read is held: nothing of the run has started.
      await repoRead.asked;
      const callsAtHold = a.calls();
      const lines = async () => (await a.client.sessionEvents(sessionId)).map((e) => e.text);
      const waiting = `Waiting for GitHub to read the project's skills before "${task.title}" starts.`;
      await eventually(
        async () => (await lines()).includes(waiting),
        "the log's line that the task waits for GitHub",
        async () => (await lines()).join(" | "),
        15_000,
      );
      // The Sessions tab's working row says what it waits for, never "picks the next task".
      const listed = await a.client.projectSessions(project.id);
      expect(listed.working.map((r) => [r.id, r.gist])).toEqual([
        [sessionId, "Skills app · reads the project's skills"],
      ]);
      expect((await a.client.sessionEvents(sessionId)).map((e) => e.type)).not.toContain(
        "task.started",
      );
      expect(a.calls()).toBe(callsAtHold);
      // GitHub gives up: one plain line, and the run goes on.
      repoRead.open();
      await eventually(
        async () =>
          (await lines()).includes(
            `Could not read the project's skills now; "${task.title}" starts without them.`,
          ),
        "the log's line that the task goes on without its skills",
        async () => (await lines()).join(" | "),
        30_000,
      );
      await a.client.stopSession(sessionId);
    } finally {
      repoRead.open();
      await settleSessions(a.rt);
      await a.rt.close();
    }
  }, 60_000);
});
