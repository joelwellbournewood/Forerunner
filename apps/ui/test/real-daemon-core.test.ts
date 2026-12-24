// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import {
  appDirs,
  ForerunnerError,
  join,
  run,
  SimulatedClock,
  SystemClock,
} from "@forerunner/platform";
import {
  DAEMON_ROUTES,
  KILL_ACTIVE_START_MESSAGE,
  NO_SUCH_PROJECT,
  type SessionView as SessionViewT,
} from "@forerunner/runtime/daemon/api-types";
import {
  type ComposeOptions,
  composeRuntime,
  type RuntimeApp,
} from "@forerunner/runtime/daemon/compose";
import { createRefusedDaemonApp } from "@forerunner/runtime/daemon/refused";
import { RUN_CHANGED_EVENT } from "@forerunner/runtime/daemon/run-words";
import { createDaemonApp } from "@forerunner/runtime/daemon/server";
import { projectWorkspaceDir } from "@forerunner/runtime/loop/docs";
import { fileLeftOpenRequest, headMovedSentence } from "@forerunner/runtime/loop/merge";
import type { ModelRequest } from "@forerunner/runtime/provider/types";
import { FakeContainerEngine } from "@forerunner/runtime/sandbox/fake-engine";
import { clockTime } from "@forerunner/runtime/session/credential-wait";
import { conflictNoticeSentence } from "@forerunner/runtime/session/dependent-branches";
import { fileReviewFailedRequest } from "@forerunner/runtime/session/findings";
import { PR_WAITS_REASON } from "@forerunner/runtime/session/github-wait";
import { answersBlockFor } from "@forerunner/runtime/session/person-questions";
import { isIntakeSession } from "@forerunner/runtime/session/recovery";
import { SECRET_NAMES } from "@forerunner/runtime/setup/wizard";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GitOps } from "../../../packages/capabilities/src/githost/git.ts";
import { GitHubHost } from "../../../packages/capabilities/src/githost/github.ts";
import { MemoryGitHost } from "../../../packages/capabilities/src/githost/memory.ts";
import { PUSH_HELD_FILE } from "../../../packages/capabilities/src/githost/pr-executor.ts";
import { saidByName } from "../../../packages/critic/src/followup.ts";
import { providerReply } from "../../../packages/runtime/test/cred-world.ts";
import {
  AcceptingCriticProvider,
  removeHomes,
  ScriptedProvider,
  settleSessions,
} from "../../../packages/runtime/test/helpers.ts";
import { ModelCallLog } from "../../../testenv/src/bench/call-log.ts";
import {
  type BenchOptions,
  benchOptionsFromEnv,
  createRolePlayer,
} from "../../../testenv/src/bench/role-player.ts";
import { detectRole } from "../../../testenv/src/bench/roles.ts";
import { FakeGitHost } from "../../../testenv/src/githost/fake-git-host.ts";
import { FakeProvider } from "../../../testenv/src/provider/fake-provider.ts";
import {
  keyRule,
  messagesApiStandIn,
  standInFetch,
} from "../../../testenv/src/provider/messages-api.ts";
import { textReply, toolReply } from "../../../testenv/src/provider/replies.ts";
import { streamChat } from "../src/api/chat-stream.ts";
import { ApiError, createClient, type DaemonClient, describeError } from "../src/api/client.ts";
import { followSandboxPull } from "../src/api/sandbox.ts";
import { parseDaemonEvent, readSseStream, subscribeSessionEvents } from "../src/api/sse.ts";
import { formatUsd } from "../src/lib/money.ts";
import { currentFromLog, taskStepsFromLog } from "../src/lib/session-steps.ts";
import { memoryStorage } from "../src/lib/storage.ts";
import { actionExplain, specialistName } from "../src/lib/task-actions.ts";
import { setPersonZone } from "../src/lib/time.ts";
import { goalFromBrief } from "../src/pages/NewProjectDialog.tsx";
import { refreshIdentity } from "../src/store/context.tsx";
import { createStore } from "../src/store/store.ts";
import {
  composeWithRolePlayer,
  daemonEventSource,
  eventually,
  firstCallGate,
  gatedFetch,
  goneDesktopsWorld,
  inProcessFetch,
  mismatch,
  NO_ENGINE,
  REGISTRY,
  ShiftedClock,
  setMonthlyCapUsd,
  untilAgentFree,
  WAITING_CALL,
  youPressMerge,
} from "./real-daemon-harness.ts";

/**
 * The UI's own client against the real daemon (U-008 in docs/status/UPDATE-LOG.md). The screen
 * tests run against `fake-daemon.ts`, which answered routes the daemon never had (the
 * next-session queue, the docs, the import) and a session from `POST /sessions` where the daemon
 * answers the scheduler's outcome; the screens passed their tests and failed in the app
 * (U-003 to U-006). Here the whole runtime is composed as `fr daemon` composes it, the client
 * the screens use calls it through `app.request`, and every answer is parsed with the UI's
 * schemas: a route the daemon lacks or an answer of another shape fails this file.
 *
 * Here: every screen's read call in the shape the screen parses, GET /health, the
 * setup assistant's profile, your agent's name, Settings → Sandbox (Docker), Claude
 * credentials (no key, keys and the subscription, limits, the chooser, research on
 * the web), your own devices and records (another computer, refused settings keys
 * and starts, a project this computer does not have) and the words routes and
 * commands say.
 */

describe("the UI client against the real daemon", () => {
  let rt: RuntimeApp;
  let client: DaemonClient;
  let projectId = "";
  let agentId = "";
  let humanId = "";
  let dataDir = "";

  beforeAll(async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-"));
    dataDir = join(home, "incoming");
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs,
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "Done for today." }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
    });
    const { app, token } = createDaemonApp(rt);
    client = createClient(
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
    const me = await client.me();
    humanId = me.id;
    agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name: "Contract", goal: "Screens match" });
    projectId = project.id;
    // Composing the whole runtime on a cold Windows runner has exceeded the default hook timeout.
  }, 120_000);

  afterAll(async () => {
    await rt?.close();
  });

  it("answers every screen's read call in the shape the screen parses", async () => {
    const reads: Array<[string, () => Promise<unknown>]> = [
      ["health", () => client.health()],
      ["me", () => client.me()],
      ["agents", () => client.agents()],
      ["projects", () => client.projects()],
      ["project", () => client.project(projectId)],
      ["projectSummary", () => client.projectSummary(projectId)],
      ["conversation", () => client.conversation(projectId)],
      ["generalConversation", () => client.conversation(null)],
      ["tasks", () => client.tasks(projectId)],
      ["startCheck", () => client.startCheck(projectId)],
      ["runs", () => client.runs(projectId)],
      ["decisions", () => client.decisions(projectId)],
      ["peers", () => client.peers(projectId)],
      ["sessions", () => client.sessions({ projectId })],
      ["desktopStatus", () => client.desktopStatus()],
      ["inbox", () => client.inbox(humanId)],
      ["costs", () => client.costs({ projectId })],
      ["costEstimates", () => client.costEstimates()],
      ["settings", () => client.settings()],
      ["modelSettings", () => client.modelSettings()],
      ["billingOrder", () => client.billingOrder()],
      ["extensions", () => client.extensions()],
      ["extensionCatalog", () => client.extensionCatalog()],
      ["voiceStatus", () => client.voiceStatus()],
      ["sandboxStatus", () => client.sandboxStatus()],
      ["updates", () => client.updates()],
      ["updatesStatus", () => client.updatesStatus()],
      ["modelWatchReports", () => client.modelWatchReports()],
      ["reviews", () => client.reviews(projectId)],
      ["memoryScopes", () => client.memoryScopes()],
      ["memory", () => client.memory({ scope: "shared" })],
      ["consolidation", () => client.consolidation()],
      ["memoryPromotions", () => client.memoryPromotions()],
      ["memoryOffers", () => client.memoryOffers()],
      ["commandDefs", () => client.commandDefs()],
      ["pendingCommands", () => client.pendingCommands()],
      ["changes", () => client.changes({ projectId })],
      ["emailSettings", () => client.emailSettings(agentId)],
      ["emailSent", () => client.emailSent(agentId)],
      ["emailCommands", () => client.emailCommands(agentId)],
      ["queue", () => client.queue(projectId)],
      ["milestones", () => client.milestones(projectId)],
      ["dataAssets", () => client.dataAssets(projectId)],
      ["docs", () => client.docs(projectId)],
      ["projectPullRequests", () => client.projectPullRequests(projectId)],
      ["performance", () => client.performance({ projectId })],
      ["sources", () => client.sources()],
      ["devices", () => client.devices()],
      ["setupStatus", () => client.setupStatus()],
      ["desktopAllowlist", () => client.desktopAllowlist(humanId)],
      ["intakeStatus", () => client.intakeStatus(projectId)],
    ];
    const failures: string[] = [];
    for (const [name, call] of reads) {
      try {
        await call();
      } catch (error) {
        const why = mismatch(error);
        if (why) failures.push(`${name}: ${why}`);
      }
    }
    expect(failures).toEqual([]);
  });

  /**
   * A ready task for the next start: a session runs only when there is something to run
   * (design §4.8; POST /sessions refuses with the start check's sentence otherwise, later #38).
   */
  const someWork = (title: string) =>
    client.createTask(projectId, { title, outcome: `${title} exists`, riskTier: 0 });

  /**
   * CI-flake-1 (Desktop app run 86, Windows): a case that starts a session waits for it to end
   * before the next case starts one (one session per agent). The wait is on the daemon's own
   * answer, bounded at 30 s of real time, and fails with what it saw: a slow runner is no
   * reason for the next case to read a session that never started.
   */
  const sessionEnds = (sessionId: string, why: string) =>
    eventually(
      async () => !!(await client.session(sessionId)).endedAt,
      `${why}: the session to end (30 s)`,
      async () => {
        const s = await client.session(sessionId);
        const running = (await client.sessions({ projectId })).filter((x) => !x.endedAt);
        return `status ${s.status}, ${running.length} running`;
      },
      30_000,
    );

  it("start session: answers with the session it started, which the dialog opens (U-003)", async () => {
    // Nothing to run yet: refused in the Start dialog's words, no session.
    await expect(
      client.startSession({ agentId, projectId, trigger: "manual" }),
    ).rejects.toMatchObject({ code: "validation", message: "Nothing can run: no task is ready." });
    await someWork("Write contract.md");
    const started = await client.startSession({ agentId, projectId, trigger: "manual" });
    expect(started.result).toBe("started");
    expect(started.startId).toEqual(expect.any(String));
    const session = started.session;
    expect(session).not.toBeNull();
    expect(session?.agentId).toBe(agentId);
    expect(session?.projectId).toBe(projectId);
    // The dialog navigates to the session page, which reads it by id.
    expect((await client.session(session?.id ?? "")).id).toBe(session?.id);
    // Nothing is left running for the next case (CI-flake-1).
    await sessionEnds(session?.id ?? "", "the first start");
  });

  it("start session with a note: the session keeps it for every task's brief (design §4.6)", async () => {
    // The session the case before started has ended (CI-flake-1: one session per agent; on a
    // slow runner a second start answered without a session and the read met 404).
    const running = (await client.sessions({ projectId })).filter((s) => !s.endedAt);
    for (const s of running) await sessionEnds(s.id, "the session the case before started");
    await someWork("Write note.md");
    const started = await client.startSession({
      agentId,
      projectId,
      trigger: "manual",
      note: "Keep it in plain HTML.",
    });
    expect(started.result, JSON.stringify(started)).toBe("started");
    const id = started.session?.id ?? "";
    expect(id).not.toBe("");
    await sessionEnds(id, "the session with a note");
    expect((await client.session(id)).handoff).toMatchObject({ note: "Keep it in plain HTML." });
  });

  it("next-session queue: add, list and dismiss (U-004)", async () => {
    const added = await client.enqueue(projectId, {
      kind: "correction",
      text: "Use the staging database",
      priority: 7,
    });
    expect(added).toMatchObject({
      projectId,
      humanId,
      kind: "correction",
      text: "Use the staging database",
      priority: 7,
      status: "queued",
    });
    const queued = await client.queue(projectId, { status: "queued" });
    expect(queued.map((q) => q.id)).toContain(added.id);
    const dismissed = await client.dismissQueueItem(added.id);
    expect(dismissed).toMatchObject({ id: added.id, status: "dismissed" });
    expect((await client.queue(projectId, { status: "queued" })).map((q) => q.id)).not.toContain(
      added.id,
    );
    expect((await client.queue(projectId)).find((q) => q.id === added.id)?.status).toBe(
      "dismissed",
    );
  });

  it("tasks: each task says what stops its runs, its budget or its specialist's limit (U-042)", async () => {
    const budgeted = await client.createTask(projectId, {
      title: "Cap from the budget",
      outcome: "The cap is shown",
      acceptanceCriteria: [],
      priority: 5,
      status: "draft",
      dependsOn: [],
      budgetUsdMicro: 2_000_000,
    });
    expect(budgeted.capSource).toBe("task_budget");
    expect(budgeted.cap.usdMicro).toBe(2_000_000);
    const open = await client.createTask(projectId, {
      title: "Cap from the specialist",
      outcome: "The cap is shown",
      acceptanceCriteria: [],
      priority: 5,
      status: "draft",
      dependsOn: [],
      budgetUsdMicro: 0,
    });
    // No budget and no specialist named: the planner's coder, whose registry limit is $3.
    expect(open.capSource).toBe("specialist_limit");
    expect(open.cap.usdMicro).toBe(3_000_000);
    const listed = await client.tasks(projectId);
    expect(listed.find((t) => t.id === budgeted.id)?.capSource).toBe("task_budget");
  });

  it("create a repository: the card names the project's repos, and without a GitHub token the command says what to do (U-037)", async () => {
    // The project page shows "Create a repository" for a card whose repos are empty.
    expect((await client.project(projectId)).repos).toEqual([]);
    // This daemon has no GitHub token: the dialog's call is refused with the next step.
    const r = await client.executeCommands({
      commands: [{ name: "repo.create", params: { project: projectId, private: true } }],
      wordsUsed: "Create a repository (project page)",
      source: "ui",
      projectId,
    });
    expect(r.status).toBe("refused");
    expect(r.reason).toContain("add one in the setup assistant (the GitHub step)");
    expect((await client.project(projectId)).repos).toEqual([]);
  });

  it("docs: lists the standard doc set and reads one (U-005)", async () => {
    const docs = await client.docs(projectId);
    const readme = docs.find((d) => d.path === "README.md");
    expect(readme).toMatchObject({ exists: true });
    expect(docs.map((d) => d.path)).toContain("docs/status.md");
    const content = await client.doc(projectId, "README.md");
    expect(content.path).toBe("README.md");
    expect(content.content).toContain("Contract");
  });

  it("files: the project's folder and what the work wrote, one file's text, nothing outside it; Docs opens a decision record (design §3.10)", async () => {
    const card = await client.project(projectId);
    const listed = await client.projectFiles(projectId);
    // The folder the card names is the one listed: the project's workspace here.
    expect(listed.folder).toBeTruthy();
    expect(listed.folder).toBe(card.folder);
    const folder = listed.folder ?? "";
    // What a specialist writes there, a folder with a file and a file that is not text.
    mkdirSync(join(folder, "site"), { recursive: true });
    writeFileSync(join(folder, "site", "index.html"), "<!doctype html><h1>Quotes</h1>\n");
    writeFileSync(join(folder, "logo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2]));
    mkdirSync(join(folder, "node_modules", "x"), { recursive: true });
    writeFileSync(join(folder, "node_modules", "x", "index.js"), "skip me");
    const after = await client.projectFiles(projectId);
    const paths = after.entries.map((e) => e.path);
    expect(paths).toEqual(expect.arrayContaining(["README.md", "site", "site/index.html"]));
    expect(after.entries.find((e) => e.path === "site")?.kind).toBe("dir");
    // The git folder and node_modules are left out; a session's .gitignore is a file like any
    // other (ADR 0106), listed now that the cases above ran sessions in this project.
    expect(
      paths.some(
        (p) =>
          p === "node_modules" ||
          p.startsWith("node_modules/") ||
          p === ".git" ||
          p.startsWith(".git/"),
      ),
    ).toBe(false);
    const page = await client.projectFile(projectId, "site/index.html");
    expect(page).toMatchObject({ path: "site/index.html", binary: false });
    expect(page.content).toContain("<h1>Quotes</h1>");
    const logo = await client.projectFile(projectId, "logo.png");
    expect(logo).toMatchObject({ binary: true, content: null });
    // A path that leaves the folder is refused, whatever its form.
    for (const outside of [
      "../daemon.json",
      "/etc/passwd",
      "site/../../x",
      "node_modules/x/index.js",
    ]) {
      const refused = await client.projectFile(projectId, outside).catch((e: unknown) => e);
      expect(refused, outside).toBeInstanceOf(ApiError);
      expect((refused as ApiError).status, outside).toBe(404);
    }
    // Docs opens a decision record, not only the standard set (walk: "not one of the docs").
    mkdirSync(join(folder, "docs", "decisions"), { recursive: true });
    writeFileSync(
      join(folder, "docs", "decisions", "0001-where-it-is-published.md"),
      "# 0001 Where it is published\n\nOnly as a local file for now.\n",
    );
    const record = await client.doc(projectId, "docs/decisions/0001-where-it-is-published.md");
    expect(record.content).toContain("Only as a local file for now.");
    const notADoc = await client.doc(projectId, "site/index.html").catch((e: unknown) => e);
    expect((notADoc as ApiError).status).toBe(404);
  });

  it("rename the agent: Settings' call renames the principal and /me and /agents follow (U-025)", async () => {
    const renamed = await client.renameAgent(agentId, "  Robin  ");
    expect(renamed).toMatchObject({ id: agentId, name: "Robin", ownerHumanId: humanId });
    expect((await client.agents()).find((a) => a.id === agentId)?.name).toBe("Robin");
    expect(rt.agent.name).toBe("Robin");
    // The daemon's refusal reaches the field as an ApiError with its own words.
    const refused = await client.renameAgent(agentId, "critic").catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ApiError);
    expect((refused as ApiError).status).toBe(409);
    expect((refused as ApiError).message).toContain("already have an agent named Critic");
  });

  it("data import: imports a folder through the daemon's import (U-006)", async () => {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(join(dataDir, "notes.csv"), "a,b\n1,2\n");
    const result = await client.importProject(projectId, { source: "folder", locator: dataDir });
    expect(result.projectId).toBe(projectId);
    expect(result.entryCount).toBeGreaterThanOrEqual(1);
  });

  it("stop session: answers with the session, and Stop all set before stays in force (U-032)", async () => {
    await someWork("Write stop.md");
    const started = await client.startSession({ agentId, projectId, trigger: "manual" });
    const id = started.session?.id ?? (await client.sessions({ projectId }))[0]?.id ?? "";
    expect(id).not.toBe("");
    expect((await client.kill({ scope: "all", reason: "stop all from the UI" })).killActive).toBe(
      true,
    );
    // The live view's Stop button: it reads the answer as the session it shows.
    const stopped = await client.stopSession(id, "stopped from the live view");
    expect(stopped.id).toBe(id);
    // The header still shows the kill and Resume; only Resume lifts it.
    expect((await client.health()).killActive).toBe(true);
    expect((await client.resume()).killActive).toBe(false);
    expect((await client.health()).killActive).toBe(false);
  });

  it("stop on a session nothing runs (a dead daemon's): it ends, its task is ready, the next Start works (design §4.10)", async () => {
    const task = await rt.store.task.insert({
      project_id: projectId,
      title: "Half built page",
      outcome: "index.html exists",
      acceptance_criteria: ["index.html exists"],
      risk_tier: 0,
      status: "ready",
      priority: 5,
    });
    // What a crash leaves: a running row nobody runs, its task held under a lapsed-never claim.
    let ghost = await rt.store.session.insert({
      agent_id: agentId,
      project_id: projectId,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 1_000_000,
      step_cap: 10,
      spent_usd_micro: 0,
      steps: 0,
      status: "planned",
      summary: "",
      handoff: {},
      runner: "pc",
      author_agent: agentId,
    });
    ghost = await rt.store.session.start(ghost.id, ghost.version);
    const claim = await rt.store.task.claim(task.id, agentId, 3_600_000);
    expect(claim.ok).toBe(true);
    // The session page's Stop, as the client sends it: the view says who stopped it.
    const stopped = await client.stopSession(ghost.id);
    expect(stopped).toMatchObject({
      id: ghost.id,
      status: "stopped",
      stopReason: "you",
      statusText: "Stopped by you",
      // An ended session has no current task, whatever its log's last start says.
      currentTask: null,
    });
    expect(stopped.summary).toBe('Stopped by you. "Half built page" is ready again.');
    const after = (await client.tasks(projectId)).find((t) => t.id === task.id);
    expect(after?.status).toBe("ready");
    // The agent holds no session any more: a start is not refused as "already active".
    const started = await client.startSession({ agentId, projectId, trigger: "manual" });
    expect(["started", "queued"]).toContain(started.result);
    // Leave nothing running or waiting for the next case: a queued start now runs as soon as
    // the session before it ends (no scheduler tick needed), so wait until it has run. The wait
    // is for that state, however long the Start works (`untilAgentFree`): this Start also runs
    // the ready tasks earlier cases left, which took up to 17.5 s on the Windows runner.
    await untilAgentFree(rt, client);
  }, 120_000);

  it("start check: what runs and what follows, why nothing would, the default budget, the month left (design §3.6)", async () => {
    const project = await client.createProject({ name: "Chain", goal: "Steps in order" });
    const first = await client.createTask(project.id, {
      title: "Create index.html",
      outcome: "index.html exists",
      acceptanceCriteria: [],
      riskTier: 0,
      priority: "high",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
    });
    await client.createTask(project.id, {
      title: "Add script.js",
      outcome: "script.js exists",
      acceptanceCriteria: [],
      riskTier: 0,
      priority: "medium",
      status: "ready",
      dependsOn: [first.id],
      budgetUsdMicro: 0,
    });
    const check = await client.startCheck(project.id);
    expect(check.runnable.map((t) => t.title)).toEqual(["Create index.html"]);
    expect(check.later.map((t) => t.title)).toEqual(["Add script.js"]);
    expect(check.blocked).toBeNull();
    expect(check.sessionBudget.usdMicro).toBeGreaterThan(0);
    expect(check.monthLeft?.usdMicro).toBeGreaterThan(0);
    // Stop all: refused before Start with the reason and the button.
    await client.kill({ scope: "all", reason: "stop all from the UI" });
    expect((await client.startCheck(project.id)).blocked).toMatchObject({
      kind: "stopped",
      sentence: "Sessions are stopped (Stop all), so nothing can start.",
      action: { kind: "resume", label: "Allow sessions again" },
    });
    await client.resume();
    // A budget above what is left this month is refused in words.
    // Whole cents, as a person types it: what is left can hold parts of one.
    const leftUsdMicro = check.monthLeft?.usdMicro ?? 0;
    const tooMuch = Math.ceil(leftUsdMicro / 10_000) * 10_000 + 1_000_000;
    const refused = await client
      .startSession({ agentId, projectId: project.id, trigger: "manual", budgetUsdMicro: tooMuch })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(refused).toBeInstanceOf(ApiError);
    expect((refused as ApiError).message).toContain(
      "That is more than what is left of your monthly cap",
    );
    // A project where nothing can run says why.
    const empty = await client.createProject({ name: "Empty", goal: "Nothing yet" });
    expect((await client.startCheck(empty.id)).blocked).toMatchObject({
      kind: "nothing_runnable",
      sentence: "Nothing can run: no task is ready.",
      action: { kind: "link", label: "Open Tasks", to: `/projects/${empty.id}/tasks` },
    });
  });

  it("stop after this task on a session nothing runs: it ends at once, as asked (design §3.7)", async () => {
    let ghost = await rt.store.session.insert({
      agent_id: agentId,
      project_id: projectId,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 1_000_000,
      step_cap: 10,
      spent_usd_micro: 0,
      steps: 0,
      status: "planned",
      summary: "",
      handoff: {},
      runner: "pc",
      author_agent: agentId,
    });
    ghost = await rt.store.session.start(ghost.id, ghost.version);
    const stopped = await client.pauseSession(ghost.id);
    expect(stopped).toMatchObject({
      id: ghost.id,
      status: "stopped",
      stopReason: "stopped_after_task",
      statusText: "Stopped after the task, as asked",
    });
  });

  it("dependencies: refused when unknown, changed by title from the Tasks tab, named by the start check (U-040)", async () => {
    const deps = await client.createProject({ name: "Deps", goal: "Tasks that can run" });
    const newTask = (
      title: string,
      dependsOn: string[] = [],
      status: "draft" | "ready" = "draft",
    ) =>
      client.createTask(deps.id, {
        title,
        outcome: `${title} is done`,
        acceptanceCriteria: [],
        priority: "medium",
        status,
        dependsOn,
        budgetUsdMicro: 0,
      });
    // The New task dialog's call with a dependency that is no task of the project.
    const refused = await newTask("Ship it", ["tsk_typo"]).then(
      () => null,
      (e: unknown) => e,
    );
    expect(refused).toBeInstanceOf(ApiError);
    expect(refused).toMatchObject({ status: 409 });
    expect((refused as ApiError).message).toContain(
      '"tsk_typo" is not a task of this project. Pick the tasks it waits on',
    );
    const parser = await newTask("Write the parser");
    const tests = await newTask("Write the tests", [parser.id], "ready");
    expect(tests.dependsOn).toEqual([parser.id]);
    // The start check names the ready task and what it waits on.
    const check = await client.startCheck(deps.id, { budgetUsdMicro: 5_000_000 });
    expect(check).toMatchObject({ ready: 1, runnable: [], overBudget: [] });
    expect(check.sessionBudget.usdMicro).toBe(5_000_000);
    expect(check.waiting).toEqual([
      {
        taskId: tests.id,
        title: "Write the tests",
        waitsOn: [{ taskId: parser.id, title: "Write the parser", status: "draft" }],
      },
    ]);
    // The Tasks tab's Depends on… dialog: every dependency it keeps, the version, a reason.
    const freed = await client.setTaskDependencies(tests.id, {
      version: tests.version,
      dependsOn: [],
      reason: "Dependencies changed in the app",
    });
    expect(freed).toMatchObject({
      id: tests.id,
      dependsOn: [],
      reason: "Dependencies changed in the app",
    });
    expect((await client.startCheck(deps.id)).runnable.map((t) => t.title)).toEqual([
      "Write the tests",
    ]);
    // A cycle is refused with the titles; nothing changes.
    await client.setTaskDependencies(tests.id, {
      version: freed.version,
      dependsOn: [parser.id],
      reason: "needs the parser",
    });
    const cycle = await client
      .setTaskDependencies(parser.id, {
        version: parser.version,
        dependsOn: [tests.id],
        reason: "loop",
      })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(cycle).toBeInstanceOf(ApiError);
    expect((cycle as ApiError).message).toContain(
      '"Write the tests" already waits on "Write the parser"',
    );
  });

  it("Tasks tab: rows in run order with their status in words; Waiting for a task and for Docker (design §2, §3.5)", async () => {
    const own = await client.createProject({ name: "Hand tasks", goal: "Tasks made by hand" });
    const add = (title: string, extra: Partial<Parameters<DaemonClient["createTask"]>[1]> = {}) =>
      client.createTask(own.id, {
        title,
        outcome: `${title} is done`,
        acceptanceCriteria: [],
        ...extra,
      });
    const readme = await add("Write a README for the project");
    // New task answers the change log entry with its Undo, like every change from the tab.
    // d1109-starts-engine S-9: a ready task's line says when it runs (no session is running).
    expect(readme.change?.sentence).toBe(
      'Added "Write a README for the project" to Hand tasks. It runs at your next Start.',
    );
    expect(readme.change?.undoToken).toBe(readme.change?.changeLogId);
    const license = await add("Add a LICENSE file (MIT)", { riskTier: 2 });
    const notes = await add("Create notes/todo.md", { dependsOn: [readme.id], priority: "high" });
    const mine = await add("Confirm the hosting with me", { specialist: "person" });
    expect(mine.specialist).toBe("person");
    const rows = await client.tasks(own.id);
    // Run order: what a task waits for comes before it, then priority, then age.
    expect(rows.map((t) => t.title)).toEqual([
      "Write a README for the project",
      "Create notes/todo.md",
      "Add a LICENSE file (MIT)",
      "Confirm the hosting with me",
    ]);
    expect(rows.map((t) => t.runOrder)).toEqual([0, 1, 2, 3]);
    const label = (id: string) => rows.find((t) => t.id === id)?.display?.label;
    expect(label(readme.id)).toBe("Ready");
    expect(label(notes.id)).toBe('Waiting for "Write a README for the project"');
    // No Docker on this computer: the full-review task waits for it, in words.
    expect(label(license.id)).toBe("Waiting for Docker");
    const docker = rows.find((t) => t.id === license.id)?.display?.detail ?? "";
    expect(docker).toBe(
      "Full review needs Docker, not running on this computer. Set it up, or edit to a light review.",
    );
    expect(docker.length).toBeLessThanOrEqual(100);
    // A deploy keeps the full review (ADR 0104, the owner's decision 4): its wait suggests no
    // light review as a way out.
    const ops = await client.createProject({ name: "Site deploy", goal: "Deploy the site" });
    const deploy = await client.createTask(ops.id, {
      title: "Deploy the site",
      outcome: "The site is live with a rollback runbook",
      riskTier: 2,
      specialist: "ops-deploy",
    });
    const deployRow = (await client.tasks(ops.id)).find((t) => t.id === deploy.id);
    expect(deployRow?.display?.label).toBe("Waiting for Docker");
    expect(deployRow?.display?.detail).toBe(
      "A deploy or a migration keeps the full review, which needs Docker. Set it up in Settings.",
    );
    expect(deployRow?.display?.detail?.length).toBeLessThanOrEqual(100);
    // No raw state, tier or id in anything the row says.
    const said = JSON.stringify(rows.map((t) => t.display));
    expect(said).not.toMatch(/needs_human|in_progress|claimed|tier \d|request 01/);
    // The drawer: what it asks for and what waits on it.
    const detail = await client.task(readme.id);
    expect(detail.task.outcome).toBe("Write a README for the project is done");
    expect(detail.waitedOnBy).toEqual([{ taskId: notes.id, title: "Create notes/todo.md" }]);
    expect(detail.runs).toEqual([]);
    expect((await client.task(notes.id)).waitsOn).toEqual([
      {
        taskId: readme.id,
        title: "Write a README for the project",
        status: "Ready",
        done: false,
      },
    ]);
  });

  it("Tasks tab actions: Pause makes no card and no 'needs you'; Resume; every action has its Undo (design §3.5)", async () => {
    const own = await client.createProject({ name: "Actions", goal: "One undo per action" });
    const task = await client.createTask(own.id, {
      title: "Create notes/todo.md",
      outcome: "notes/todo.md lists the next steps",
    });
    const open = async () =>
      (await client.inbox(humanId)).requests.filter((r) => r.projectId === own.id).length;
    const cardsBefore = await open();
    const paused = await client.taskAction(task.id, { version: task.version, action: "pause" });
    expect(paused.display?.label).toBe("Paused by you");
    expect(paused.change?.sentence).toBe(
      'Paused "Create notes/todo.md": no session runs it until you press Resume.',
    );
    // A pause is the person's own: no Inbox card, and the project does not say "needs you".
    expect(await open()).toBe(cardsBefore);
    expect((await client.project(own.id)).needsYou).toBeNull();
    // Changes says what they pressed in the button's words, never the action's key.
    const logged = (await client.changes({ projectId: own.id })).find(
      (ch) => ch.id === paused.change?.changeLogId,
    );
    expect(logged?.wordsUsed).toBe("Pause");
    // Undo puts it back as it was.
    const undone = await client.undoChange(paused.change?.undoToken ?? "");
    expect(undone.sentence).toBe('Undone: the task "Create notes/todo.md" is ready again.');
    let row = (await client.tasks(own.id)).find((t) => t.id === task.id);
    expect(row?.display?.label).toBe("Ready");
    // Pause again, then Resume with a note: it is ready and the note waits for its brief.
    const again = await client.taskAction(task.id, {
      version: row?.version ?? 0,
      action: "pause",
    });
    const resumed = await client.taskAction(task.id, {
      version: again.version,
      action: "resume",
      note: "Keep it under 20 lines.",
    });
    expect(resumed.display?.label).toBe("Ready");
    expect(resumed.change?.sentence).toBe(
      '"Create notes/todo.md" is ready again. Your note goes into its next brief. It runs at your next Start.',
    );
    const queued = await client.queue(own.id);
    expect(queued.map((q) => q.text)).toContain(
      'About "Create notes/todo.md": Keep it under 20 lines.',
    );
    // Undo takes the note back with the move.
    await client.undoChange(resumed.change?.undoToken ?? "");
    row = (await client.tasks(own.id)).find((t) => t.id === task.id);
    expect(row?.display?.label).toBe("Paused by you");
    expect(
      (await client.queue(own.id)).find((q) => q.text.endsWith("Keep it under 20 lines."))?.status,
    ).toBe("dismissed");
    // A stale row: the 409 says what the task is now, and carries it for the row.
    const stale = await client.taskAction(task.id, { version: task.version, action: "pause" }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(stale).toBeInstanceOf(ApiError);
    expect((stale as ApiError).message).toBe("This task changed: it is now Paused by you.");
    expect(((stale as ApiError).details?.task as { version?: number })?.version).toBe(row?.version);
    // An action the status does not offer is refused in words.
    const notOffered = await client
      .taskAction(task.id, { version: row?.version ?? 0, action: "redo" })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect((notOffered as ApiError).message).toBe(
      '"Create notes/todo.md" is Paused by you: Redo is not offered for it.',
    );
  });

  it("Tasks tab: Cancel names what waits on it; Reopen and Redo bring tasks back; Edit lowers the review level (U-080, design §3.5)", async () => {
    const own = await client.createProject({ name: "Reopen", goal: "Nothing is final" });
    const first = await client.createTask(own.id, {
      title: "Write a README",
      outcome: "README.md says what it is",
    });
    const next = await client.createTask(own.id, {
      title: "Create notes/todo.md",
      outcome: "notes/todo.md exists",
      dependsOn: [first.id],
    });
    const cancelled = await client.taskAction(first.id, {
      version: first.version,
      action: "cancel",
    });
    expect(cancelled.display?.label).toBe("Cancelled");
    expect(cancelled.change?.sentence).toBe(
      'Cancelled "Write a README". "Create notes/todo.md" waits on it and is stuck now.',
    );
    expect((await client.tasks(own.id)).find((t) => t.id === next.id)?.display?.label).toBe(
      'Stuck: "Write a README" was cancelled',
    );
    const reopened = await client.taskAction(first.id, {
      version: cancelled.version,
      action: "reopen",
    });
    expect(reopened.display?.label).toBe("Ready");
    expect(reopened.change?.sentence).toBe(
      'Reopened "Write a README": it is ready again. It runs at your next Start.',
    );
    // Redo on a done task, with what to fix: ready again, the note queued for its brief.
    const t = await rt.store.task.mustGet(first.id);
    await rt.store.task.restoreStatus(t.id, t.version, "done", "work done", { agentId });
    const doneRow = (await client.tasks(own.id)).find((x) => x.id === first.id);
    expect(doneRow?.display?.label).toBe("Done");
    const redo = await client.taskAction(first.id, {
      version: doneRow?.version ?? 0,
      action: "redo",
      note: "The README must say how to open index.html.",
    });
    expect(redo.status).toBe("ready");
    expect(redo.change?.sentence).toBe(
      'Reopened "Write a README" to redo it. Your note goes into its next brief. It runs at your next Start.',
    );
    expect((await client.queue(own.id)).map((q) => q.text)).toContain(
      'About "Write a README": The README must say how to open index.html.',
    );
    // Undo of the Redo: done again.
    await client.undoChange(redo.change?.undoToken ?? "");
    expect((await client.tasks(own.id)).find((x) => x.id === first.id)?.display?.label).toBe(
      "Done",
    );
    // Edit: a full-review task waiting for Docker goes to a light review and is ready.
    const full = await client.createTask(own.id, {
      title: "Add a LICENSE file (MIT)",
      outcome: "LICENSE holds the MIT text",
      riskTier: 2,
    });
    expect(full.display?.label).toBe("Waiting for Docker");
    const edited = await client.updateTask(full.id, { version: full.version, riskTier: 1 });
    expect(edited.riskTier).toBe(1);
    expect(edited.display?.label).toBe("Ready");
    expect(edited.change?.sentence).toBe(
      'Changed "Add a LICENSE file (MIT)": review level to Light review.',
    );
    await client.undoChange(edited.change?.undoToken ?? "");
    expect((await client.tasks(own.id)).find((x) => x.id === full.id)?.riskTier).toBe(2);
    // What it waits for, through the command: logged with its Undo.
    const deps = await client.setTaskDependencies(next.id, {
      version: (await client.tasks(own.id)).find((x) => x.id === next.id)?.version ?? 0,
      dependsOn: [],
    });
    // l4-chat-depth (L4-chat-207): a change that makes the task runnable says when it runs.
    expect(deps.change?.sentence).toBe(
      '"Create notes/todo.md" waits for no other task now. It runs at your next Start.',
    );
    await client.undoChange(deps.change?.undoToken ?? "");
    expect((await client.tasks(own.id)).find((x) => x.id === next.id)?.dependsOn).toEqual([
      first.id,
    ]);
  });

  it("Tasks tab: Go ahead without on a task waiting for answers withdraws its card with a line (design §3.8)", async () => {
    const own = await client.createProject({ name: "Answers", goal: "Cards follow tasks" });
    const task = await client.createTask(own.id, {
      title: "Decide where the page is published",
      outcome: "The place is chosen",
    });
    const t = await rt.store.task.mustGet(task.id);
    await rt.store.task.transition(t.id, t.version, "needs_human", "asks the person", {
      agentId,
    });
    const card = await rt.store.humanRequest.insert({
      human_id: humanId,
      project_id: own.id,
      task_id: task.id,
      kind: "decision",
      why: "Where should the page be published?",
      options: ["Cancel the task"],
      blocking: true,
      risk: "low",
    });
    const row = (await client.tasks(own.id)).find((x) => x.id === task.id);
    expect(row?.display).toMatchObject({
      label: "Needs your answer",
      blocker: { kind: "card", requestId: card.id },
    });
    expect((await client.task(task.id)).cards).toEqual([
      { requestId: card.id, question: "Where should the page be published?" },
    ]);
    const went = await client.taskAction(task.id, {
      version: row?.version ?? 0,
      action: "go_ahead",
    });
    expect(went.display?.label).toBe("Ready");
    expect(went.change?.sentence).toBe(
      '"Decide where the page is published" is ready again. Its card in the Inbox was withdrawn. It runs at your next Start.',
    );
    expect((await rt.store.humanRequest.mustGet(card.id)).status).toBe("withdrawn");
    // No longer a card that needs you; the Answered list says it was withdrawn (design §3.8).
    const afterGo = await client.inbox(humanId);
    expect(afterGo.requests.filter((r) => r.status === "open").map((r) => r.id)).not.toContain(
      card.id,
    );
    expect(afterGo.requests.find((r) => r.id === card.id)).toMatchObject({
      status: "withdrawn",
      outcome: "Withdrawn: you moved the task, so this card was closed.",
    });
    // The specialist is told the person went ahead without answering.
    expect((await client.queue(own.id)).map((q) => q.text).join("\n")).toContain(
      "The person chose to go ahead without answering",
    );
    // Undo puts it back as it was: it needs the answer again and its card is back in the
    // Inbox; the note for the brief is taken back.
    const undone = await client.undoChange(went.change?.undoToken ?? "");
    expect(undone.status).toBe("done");
    expect(undone.sentence).toBe(
      'Undone: the task "Decide where the page is published" needs your answer again; its card is back in the Inbox.',
    );
    const back = (await client.tasks(own.id)).find((x) => x.id === task.id);
    expect(back?.display).toMatchObject({
      label: "Needs your answer",
      blocker: { kind: "card", requestId: card.id },
    });
    expect((await rt.store.humanRequest.mustGet(card.id)).status).toBe("open");
    expect(
      (await client.inbox(humanId)).requests.filter((r) => r.status === "open").map((r) => r.id),
    ).toContain(card.id);
    expect(
      (await client.queue(own.id)).filter(
        (q) => q.status === "queued" && q.text.includes("go ahead without answering"),
      ),
    ).toEqual([]);
  });

  it("Tasks tab: Cancel and Try again withdraw a task's card; Undo brings the card back and the task as it was (design §3.5, §3.8)", async () => {
    const own = await client.createProject({ name: "Cards back", goal: "Undo is whole" });
    const card = async (taskId: string, why: string) =>
      rt.store.humanRequest.insert({
        human_id: humanId,
        project_id: own.id,
        task_id: taskId,
        kind: "decision",
        why,
        options: ["Try again", "Cancel"],
        blocking: true,
        risk: "low",
      });
    // The cards that need you: a withdrawn one moves to the Answered list (design §3.8).
    const inboxIds = async () =>
      (await client.inbox(humanId)).requests.filter((r) => r.status === "open").map((r) => r.id);
    const rowOf = async (id: string) => (await client.tasks(own.id)).find((x) => x.id === id);

    // A task that waits for the person's answer, cancelled and then undone.
    const asks = await client.createTask(own.id, {
      title: "Pick the colour scheme",
      outcome: "The colours are chosen",
    });
    let t = await rt.store.task.mustGet(asks.id);
    await rt.store.task.transition(t.id, t.version, "needs_human", "asked the person", {
      agentId,
    });
    const question = await card(asks.id, "Which colours should the page use?");
    const cancelled = await client.taskAction(asks.id, {
      version: (await rowOf(asks.id))?.version ?? 0,
      action: "cancel",
    });
    expect(cancelled.change?.sentence).toBe(
      'Cancelled "Pick the colour scheme". Its card in the Inbox was withdrawn.',
    );
    expect(await inboxIds()).not.toContain(question.id);
    const undoCancel = await client.undoChange(cancelled.change?.undoToken ?? "");
    expect(undoCancel.sentence).toBe(
      'Undone: reopened the task "Pick the colour scheme"; it needs your answer again and its card is back in the Inbox.',
    );
    expect((await rowOf(asks.id))?.display?.label).toBe("Needs your answer");
    expect(await inboxIds()).toContain(question.id);
    // The agent's reason is back on the row, not the undo's.
    expect((await rt.store.task.mustGet(asks.id)).reason).toBe("asked the person");

    // A task that failed after its tries, with its card: Try again, then Undo.
    const broken = await client.createTask(own.id, {
      title: "Style the page in styles.css",
      outcome: "styles.css styles the page",
    });
    t = await rt.store.task.mustGet(broken.id);
    t = await rt.store.task.transition(
      t.id,
      t.version,
      "failed",
      "retry ladder exhausted after 4 failed attempt(s) (ceiling opus): could not do it",
      { agentId },
    );
    const attemptBefore = t.attempt;
    const retry = await card(
      broken.id,
      'Retry ladder exhausted for "Style the page in styles.css"',
    );
    expect((await rowOf(broken.id))?.display?.label).toBe("Failed: tried 4 times");
    const again = await client.taskAction(broken.id, {
      version: (await rowOf(broken.id))?.version ?? 0,
      action: "try_again",
    });
    expect(again.display?.label).toBe("Ready");
    expect(await inboxIds()).not.toContain(retry.id);
    const undoAgain = await client.undoChange(again.change?.undoToken ?? "");
    expect(undoAgain.sentence).toBe(
      'Undone: the task "Style the page in styles.css" is marked failed again; its card is back in the Inbox.',
    );
    expect((await rowOf(broken.id))?.display?.label).toBe("Failed: tried 4 times");
    expect(await inboxIds()).toContain(retry.id);
    // The retry count is as it was, so the next Try again is counted once.
    expect((await rt.store.task.mustGet(broken.id)).attempt).toBe(attemptBefore);
    // Edit keeps what the status says: still why it failed, not the edit.
    const edited = await client.updateTask(broken.id, {
      version: (await rowOf(broken.id))?.version ?? 0,
      priority: "high",
    });
    expect(edited.display?.label).toBe("Failed: tried 4 times");
    expect(edited.change?.sentence).toBe(
      'Changed "Style the page in styles.css": priority to High.',
    );
    // An agent's pause without a card stays the agent's ("Paused"), not "Paused by you".
    const parked = await client.createTask(own.id, {
      title: "Check the links",
      outcome: "Every link works",
    });
    t = await rt.store.task.mustGet(parked.id);
    await rt.store.task.transition(t.id, t.version, "needs_human", "the run hit its budget", {
      agentId,
    });
    const before = await rowOf(parked.id);
    expect(before?.display?.label).toBe("Paused");
    const parkedEdit = await client.updateTask(parked.id, {
      version: before?.version ?? 0,
      riskTier: 0,
    });
    expect(parkedEdit.display?.label).toBe("Paused");
    expect(parkedEdit.display?.detail).toContain("the run hit its budget");

    // A task only the person can do: nobody goes ahead without its answers.
    const mine = await client.createTask(own.id, {
      title: "Choose the domain name",
      outcome: "The domain is chosen",
      specialist: "person",
    });
    // Its questions are a card at once (design §3.8): it already needs the person's answer.
    expect(mine.display?.label).toBe("Needs your answer");
    const refused = await client
      .taskAction(mine.id, { version: (await rowOf(mine.id))?.version ?? 0, action: "go_ahead" })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect((refused as ApiError).message).toBe(
      '"Choose the domain name" is a task only you can do: answer its card in the Inbox, or cancel it.',
    );
    expect((await rowOf(mine.id))?.display?.label).toBe("Needs your answer");
  });

  it("priority: New task's level comes back as the word; an old row's number reads as its level, highest first (U-041)", async () => {
    const levels = await client.createProject({ name: "Levels", goal: "High first" });
    // A row from before the change holds a number; the higher ran first.
    await rt.store.task.insert({
      project_id: levels.id,
      title: "Old urgent",
      outcome: "x",
      status: "draft",
      priority: 9,
    });
    await rt.store.task.insert({
      project_id: levels.id,
      title: "Old later",
      outcome: "x",
      status: "draft",
      priority: 2,
    });
    // What the New task dialog sends.
    const created = await client.createTask(levels.id, {
      title: "New normal",
      outcome: "it is done",
      acceptanceCriteria: [],
      priority: "medium",
      status: "draft",
      dependsOn: [],
      budgetUsdMicro: 0,
    });
    expect(created.priority).toBe("medium");
    expect((await client.tasks(levels.id)).map((t) => [t.title, t.priority])).toEqual([
      ["Old urgent", "high"],
      ["New normal", "medium"],
      ["Old later", "low"],
    ]);
  });

  it("extensions: Approve or Deny in the panel takes the card out of the Inbox (U-030)", async () => {
    // The cards that need you: an answered one moves to the Answered list (design §3.8).
    const cardsFor = async (extensionId: string) =>
      (await client.inbox(humanId)).requests.filter(
        (r) =>
          r.status === "open" &&
          (r.changeCard as { extensionId?: string } | null)?.extensionId === extensionId,
      );
    const approveMe = await client.addExtension({ catalogId: "browser" });
    expect(approveMe.status).toBe("pending_approval");
    expect((await cardsFor(approveMe.id)).map((r) => r.options)).toEqual([["Approve", "Deny"]]);
    expect((await client.approveExtension(approveMe.id)).status).toBe("enabled");
    expect(await cardsFor(approveMe.id)).toEqual([]);

    const denyMe = await client.addExtension({ catalogId: "cloudflare" });
    expect(await cardsFor(denyMe.id)).toHaveLength(1);
    await client.denyExtension(denyMe.id);
    expect(await cardsFor(denyMe.id)).toEqual([]);
    expect((await client.extensions()).map((e) => e.id)).not.toContain(denyMe.id);
  });

  it("extensions: Add on a built-in entry is confirmed in the panel on this PC's device, with no Inbox card; Cancel adds nothing (U-026)", async () => {
    // The cards that need you: an answered one moves to the Answered list (design §3.8).
    const cardsFor = async (extensionId: string) =>
      (await client.inbox(humanId)).requests.filter(
        (r) =>
          r.status === "open" &&
          (r.changeCard as { extensionId?: string } | null)?.extensionId === extensionId,
      );
    const me = await client.me();
    expect(me.desktopDeviceId).toEqual(expect.any(String));
    // What the panel's Add sends: the entry waits with its change card, nothing in the Inbox.
    const added = await client.addExtension({ catalogId: "desktop-control", confirmIn: "panel" });
    expect(added).toMatchObject({
      status: "pending_approval",
      pendingStage: "grant",
      confirmIn: "panel",
    });
    expect(added.review?.permissions.tools).toContain("desktop_click");
    expect(added.review?.permissions.scopes.length).toBeGreaterThan(0);
    expect(await cardsFor(added.id)).toEqual([]);
    // A plain yes is not the high-risk confirmation: refused, the row still waits.
    const plain = await client.approveExtension(added.id).catch((e: unknown) => e);
    expect(plain).toBeInstanceOf(ApiError);
    expect(plain).toMatchObject({ status: 403, code: "approval_required" });
    expect((plain as ApiError).message).toContain("Confirm on this device");
    // A device that is not one of this human's paired devices: refused by the policy.
    const foreign = await client
      .approveExtension(added.id, { answer: "device", deviceId: "device_not_paired" })
      .catch((e: unknown) => e);
    expect(foreign).toMatchObject({ status: 403, code: "approval_required" });
    expect((await client.extension(added.id)).status).toBe("pending_approval");
    // This PC's device, as the dialog's Confirm sends it: granted, and still no card.
    const granted = await client.approveExtension(added.id, {
      answer: "device",
      deviceId: me.desktopDeviceId ?? "",
    });
    expect(granted).toMatchObject({ status: "enabled", confirmIn: null });
    expect(await cardsFor(added.id)).toEqual([]);
    const audit = await rt.store.auditLog.list({ tool: "extensions.confirm_device" });
    expect(audit.map((a) => a.allowed)).toEqual([false, true]);

    // Cancel: the dialog takes the row back; nothing is left and no card was ever filed.
    const cancelled = await client.addExtension({ catalogId: "cloudflare", confirmIn: "panel" });
    expect(cancelled.confirmIn).toBe("panel");
    await client.denyExtension(cancelled.id);
    expect((await client.extensions()).map((e) => e.id)).not.toContain(cancelled.id);
    expect(await cardsFor(cancelled.id)).toEqual([]);
  });

  it("extensions: the agent's email row is read-only and points to the Email page; email is no catalog entry (U-075)", async () => {
    // Opening the Email page creates the agent's settings row, which the panel lists.
    const settings = await client.emailSettings(agentId);
    const row = (await client.extensions()).find((e) => e.name === `email:${agentId}`);
    expect(row).toMatchObject({ kind: "capability", managedIn: "email" });
    // Its switch and Remove are refused with where it is set; nothing changes.
    for (const attempt of [
      () => client.toggleExtension(row?.id ?? "", !row?.enabled),
      () => client.removeExtension(row?.id ?? ""),
    ]) {
      const refused = await attempt().catch((e: unknown) => e);
      expect(refused).toBeInstanceOf(ApiError);
      expect(refused).toMatchObject({ status: 400 });
      expect((refused as ApiError).message).toContain("set on the Email page");
    }
    expect(await client.emailSettings(agentId)).toEqual(settings);
    expect((await client.extensionCatalog()).entries.map((e) => e.id)).not.toContain("email");
  });

  it("project card: only a card is 'needs you' (a task an agent left without one wants attention); its card makes it blocked and names it; a person's Pause is neither (U-071, design §2, §3.8)", async () => {
    const own = await client.createProject({ name: "Health", goal: "State follows reality" });
    const task = await client.createTask(own.id, {
      title: "Confirm the stack",
      outcome: "The stack is chosen",
      acceptanceCriteria: ["chosen"],
    });
    // The Tasks tab's Pause: the person's own, so nothing waits on them (design §2).
    const paused = await client.taskAction(task.id, { version: task.version, action: "pause" });
    expect(paused.display?.label).toBe("Paused by you");
    expect((await client.project(own.id)).needsYou).toBeNull();
    await client.taskAction(task.id, { version: paused.version, action: "resume" });
    // A session left it needing the person (a budget stop) with no card: the project wants
    // attention, but nothing is "needs you" without a card (design §3.8), so "needs you: X"
    // never stands beside "Waiting on you 0".
    const t = await rt.store.task.mustGet(task.id);
    await rt.store.task.transition(t.id, t.version, "needs_human", "budget stop", { agentId });
    const named = await client.project(own.id);
    expect(named.health).toBe("attention");
    expect(named.needsYou).toBeNull();
    expect(named.waitingOnYou).toBe(0);
    await rt.store.humanRequest.insert({
      human_id: humanId,
      project_id: own.id,
      task_id: task.id,
      kind: "decision",
      why: "Which stack?",
      steps: [],
      options: ["Node", "Python"],
      blocking: false,
      risk: "low",
      change_card: null,
    });
    // Its card: blocked, and the card names it, as the Inbox counts it.
    const blocked = await client.project(own.id);
    expect(blocked.health).toBe("blocked");
    expect(blocked.needsYou).toEqual({ taskId: task.id, title: "Confirm the stack" });
    expect(blocked.waitingOnYou).toBe(1);
    expect((await client.projects()).find((p) => p.id === own.id)?.needsYou?.title).toBe(
      "Confirm the stack",
    );
  });

  it("project status sentence: Ready to continue, Waiting for you, Done with the folder, and the Overview's Next (design §2, §3.4)", async () => {
    const own = await client.createProject({ name: "Status line", goal: "One sentence" });
    const first = await client.createTask(own.id, {
      title: "Create index.html",
      outcome: "a page",
    });
    const second = await client.createTask(own.id, {
      title: "Style the page",
      outcome: "styled",
      dependsOn: [first.id],
    });
    const ready = await client.project(own.id);
    expect(ready.statusLine).toEqual({
      kind: "ready",
      text: "Ready: 1 task waits for your Start",
      action: { kind: "start", label: "Continue", to: null },
    });
    expect(ready.progress).toEqual({ done: 0, total: 2 });
    expect(ready.working).toBeNull();
    // A model is in force here: /me names it, so the header shows no "not connected" bar.
    expect(typeof (await client.me()).provider).toBe("string");
    // The list Home reads carries the same sentence.
    expect((await client.projects()).find((p) => p.id === own.id)?.statusLine?.text).toBe(
      "Ready: 1 task waits for your Start",
    );
    // The Overview's Next, computed when read.
    expect((await client.projectSummary(own.id)).next).toEqual([
      '"Create index.html": Ready',
      '"Style the page": Waiting for "Create index.html"',
    ]);
    const card = await rt.store.humanRequest.insert({
      human_id: humanId,
      project_id: own.id,
      task_id: null,
      kind: "decision",
      why: "Where is it published?",
      steps: [],
      options: ["Locally"],
      blocking: true,
      risk: "low",
      change_card: null,
    });
    expect((await client.project(own.id)).statusLine).toMatchObject({
      kind: "waiting",
      text: "Waiting for you: 1 question",
    });
    await rt.store.humanRequest.answer(card.id, card.version, "Locally", humanId);
    for (const id of [first.id, second.id])
      for (const to of ["claimed", "in_progress", "in_review", "done"] as const) {
        const t = await rt.store.task.mustGet(id);
        await rt.store.task.transition(t.id, t.version, to, "finished", { agentId });
      }
    const done = await client.project(own.id);
    expect(done.statusLine?.kind).toBe("done");
    // later #53/#54 (polish-words): no path in the line (it held the project's id, about 130
    // characters); "Open your files" opens Files, and the Overview shows the folder.
    expect(done.statusLine?.text).toBe("Done: all 2 tasks.");
    expect(done.statusLine?.action).toMatchObject({
      label: "Open your files",
      to: `/projects/${own.id}/files`,
    });
    expect(done.folder).toBeTruthy();
    expect(done.progress).toEqual({ done: 2, total: 2 });
  });

  it("an Undo on the Changes page that brings a card back tells the header (inbox.changed), so its count is true at once", async () => {
    const own = await client.createProject({ name: "Undo count", goal: "The badge follows" });
    const task = await client.createTask(own.id, { title: "Pick the colours", outcome: "chosen" });
    const t = await rt.store.task.mustGet(task.id);
    await rt.store.task.transition(t.id, t.version, "needs_human", "asked the person", { agentId });
    await rt.store.humanRequest.insert({
      human_id: humanId,
      project_id: own.id,
      task_id: task.id,
      kind: "decision",
      why: "Which colours?",
      options: ["Cancel the task"],
      blocking: true,
      risk: "low",
    });
    const row = (await client.tasks(own.id)).find((x) => x.id === task.id);
    const cancelled = await client.taskAction(task.id, {
      version: row?.version ?? 0,
      action: "cancel",
    });
    let told = 0;
    const onInbox = () => {
      told++;
    };
    rt.events.on("inbox", onInbox);
    try {
      await client.undoChange(cancelled.change?.undoToken ?? "");
    } finally {
      rt.events.off("inbox", onInbox);
    }
    expect(told).toBeGreaterThan(0);
  });

  it("answers that came after their task had finished say so and offer Redo with these answers, whose next brief reads them (design §3.8)", async () => {
    const own = await client.createProject({ name: "Late", goal: "Answers in time" });
    const created = await client.createTask(own.id, {
      title: "Pick a quote list",
      outcome: "chosen",
    });
    let t = await rt.store.task.mustGet(created.id);
    t = await rt.store.task.transition(t.id, t.version, "needs_human", "asks", { agentId });
    const filed = await rt.store.humanRequest.insert({
      human_id: humanId,
      project_id: own.id,
      task_id: t.id,
      kind: "decision",
      why: '"Pick a quote list" needs your answers.',
      steps: ["Which quotes?"],
      options: ["Cancel the task"],
      blocking: true,
      risk: "low",
      change_card: {
        key: `person_questions:${t.id}`,
        task_id: t.id,
        task_title: t.title,
        questions: ["Which quotes?"],
        source: "specialist",
        on_answer: "ready",
        context: null,
        applied_at: null,
      },
    });
    // The task moved on without the answers (an agent closed it): ready to done.
    for (const to of ["ready", "claimed", "in_progress", "in_review", "done"] as const) {
      t = await rt.store.task.mustGet(t.id);
      t = await rt.store.task.transition(t.id, t.version, to, "moved on", { agentId });
    }
    const late = await client.answerRequest(filed.id, {
      version: filed.version,
      answer: { answers: [{ question: "Which quotes?", answer: "Only Seneca." }] },
    });
    expect(late.outcome).toBe(
      'Your answers came after "Pick a quote list" had finished. They are kept in the decision record.',
    );
    expect(late.followUp).toMatchObject({ label: "Redo with these answers", action: "redo" });
    const row = (await client.tasks(own.id)).find((x) => x.id === t.id);
    const redone = await client.taskAction(t.id, { version: row?.version ?? 0, action: "redo" });
    expect(redone.status).toBe("ready");
    // The next attempt's brief carries the answers.
    expect(await answersBlockFor(rt.store, t.id)).toContain("Only Seneca.");
  });

  it("New task with 'Me: ask me in the Inbox' is a question card at once, and no session runs it (design §3.5, §3.8)", async () => {
    const own = await client.createProject({ name: "Mine", goal: "A task for me" });
    const created = await client.createTask(own.id, {
      title: "Choose the hosting",
      outcome: "The hosting is chosen",
      acceptanceCriteria: ["Where should the site be hosted?"],
      specialist: "person",
    });
    // At once: no poll, no session.
    expect(created.display).toMatchObject({ key: "answer", label: "Needs your answer" });
    const card = (await client.inbox(humanId)).requests.find(
      (r) => r.taskId === created.id && r.status === "open",
    );
    expect(card?.title).toBe('"Choose the hosting" needs your answers');
    expect(card?.reply).toBe("form");
    expect((await client.startCheck(own.id)).runnable).toEqual([]);
    // A first-person title on the Tasks tab is the person's too.
    const said = await client.createTask(own.id, {
      title: "Confirm the domain with me",
      outcome: "The domain is confirmed",
    });
    expect(said.display?.label).toBe("Needs your answer");
  });

  it("the Inbox does not echo the person: Tasks tab moves, chat commands and project switches add no Update (design §3.8, §5.11)", async () => {
    const own = await client.createProject({ name: "Quiet", goal: "No echoes" });
    const updates = async () =>
      (await client.inbox(humanId)).messages.filter(
        (m) => m.projectId === own.id || m.projectId === null,
      ).length;
    const before = await updates();
    const task = await client.createTask(own.id, {
      title: "Write notes.md",
      outcome: "notes.md exists",
    });
    let v = task.version;
    for (const action of ["pause", "resume", "pause", "resume"] as const)
      v = (await client.taskAction(task.id, { version: v, action })).version;
    for (const text of ["add a task: write the README", "add a task: write the FAQ"])
      await client.chat({ humanId, agentId, projectId: own.id, text, source: "text" });
    await client.executeCommands({
      commands: [{ name: "project.switch", params: { project: own.id } }],
      wordsUsed: `Switch project: ${own.name}`,
      source: "ui",
    });
    expect(await updates()).toBe(before);
    // They are in Changes, with their Undo.
    expect((await client.changes({ projectId: own.id })).length).toBeGreaterThanOrEqual(6);
  });

  it("setup: a human the daemon named with its placeholder gets an empty name field, not 'me' (U-077)", async () => {
    const before = await rt.store.human.mustGet(humanId);
    await rt.store.human.patch(humanId, { name: "me" });
    try {
      expect((await client.setupStatus()).name).toBe("");
    } finally {
      await rt.store.human.patch(humanId, { name: before.name });
    }
    expect((await client.setupStatus()).name).toBe(before.name);
  });

  it("Settings → Basics → Your name: the setup assistant's profile route renames you, and /me says so (design §6)", async () => {
    const before = (await client.me()).name;
    try {
      // The body the Basics form sends.
      const status = await client.setupProfile({ name: "Robin" });
      expect(status.name).toBe("Robin");
      expect((await client.me()).name).toBe("Robin");
    } finally {
      await client.setupProfile({ name: before });
    }
    expect((await client.me()).name).toBe(before);
  });

  it("start session under Stop all: 409 with what to do, not a server error (U-077)", async () => {
    expect((await client.kill({ scope: "all", reason: "stop all from the UI" })).killActive).toBe(
      true,
    );
    try {
      const refused = await client.startSession({ agentId, projectId, trigger: "manual" }).then(
        () => null,
        (e: unknown) => e,
      );
      expect(refused).toBeInstanceOf(ApiError);
      expect(refused).toMatchObject({ status: 409, code: "killed" });
      expect((refused as ApiError).message).toBe(KILL_ACTIVE_START_MESSAGE);
    } finally {
      await client.resume();
    }
  });

  it("a task only the person can do: its questions are in the Inbox and the form's answers close it (U-022)", async () => {
    const task = await rt.store.task.insert({
      project_id: projectId,
      title: "Confirm stack, hosting and repository with the human",
      outcome: "decided",
      status: "ready",
      specialist: "ops",
      reason: "a 1.0.3 plan",
      author_agent: agentId,
    });
    await rt.syncApprovals();
    const card = (await client.inbox(humanId)).requests.find(
      (r) => r.taskId === task.id && r.status === "open",
    );
    expect(card).toMatchObject({
      kind: "decision",
      options: ["Cancel the task"],
      steps: [
        "Stack: what do you choose?",
        "Hosting: what do you choose?",
        "Repository: what do you choose?",
      ],
    });
    // What the Inbox form sends: one answer per question, the blank ones left out.
    const answered = await client.answerRequest(card?.id ?? "", {
      version: card?.version ?? 0,
      answer: {
        answers: [
          { question: "Stack: what do you choose?", answer: "TypeScript and Hono" },
          { question: "Hosting: what do you choose?", answer: "Cloudflare" },
        ],
      },
    });
    expect(answered.status).toBe("answered");
    expect((await client.tasks(projectId)).find((t) => t.id === task.id)?.status).toBe("done");
    expect(
      (await client.inbox(humanId)).requests.some(
        (r) => r.taskId === task.id && r.status === "open",
      ),
    ).toBe(false);
    // Overview → Decisions (design §3.4, §5 "Decision"): each question with its answer in the
    // person's words and their name; never the card's instructions, JSON or an id.
    const decisions = (await client.decisions(projectId)).filter((d) => d.kind === "answer");
    expect(decisions.map((d) => [d.question, d.chosen, d.decidedByName])).toEqual(
      expect.arrayContaining([
        ["Stack: what do you choose?", "TypeScript and Hono", "J"],
        ["Hosting: what do you choose?", "Cloudflare", "J"],
      ]),
    );
    for (const d of decisions) {
      expect(`${d.question} ${d.chosen}`).not.toMatch(
        /[{}]|needs your answers|answer the questions/,
      );
      expect(d.options).toEqual([]);
    }
  });

  it("a failed plan from the brief: the project page reads why, and Retry drafts it again (U-046)", async () => {
    // The scripted model answers no plan, so the intake a new project asks for fails.
    const project = await client.createProject({
      name: "Briefed",
      goal: "Plan from a brief",
      brief: "A small site for the club.",
      intake: true,
    });
    expect((await client.intakeStatus(project.id)).state).toBe("drafting");
    await rt.intake.inFlight(project.id)?.catch(() => undefined);
    const failed = await client.intakeStatus(project.id);
    expect(failed).toMatchObject({ projectId: project.id, state: "failed", requestId: null });
    expect(failed.error).toEqual(expect.any(String));
    const retried = await client.retryIntake(project.id);
    expect(retried).toMatchObject({ projectId: project.id, state: "drafting", error: null });
    await rt.intake.inFlight(project.id)?.catch(() => undefined);
    expect((await client.intakeStatus(project.id)).state).toBe("failed");
  });

  it("every Inbox card names its task beside its project (U-073)", async () => {
    const task = await rt.store.task.insert({
      project_id: projectId,
      title: "Set up the contact form",
      outcome: "mail arrives",
      status: "needs_human",
      reason: "seed",
    });
    const card = await rt.store.humanRequest.insert({
      human_id: humanId,
      project_id: projectId,
      task_id: task.id,
      kind: "approval",
      why: "Critic sign-off needed",
      steps: [],
      options: ["accept", "revise", "cancel"],
      blocking: true,
      risk: "medium",
    });
    const shown = (await client.inbox(humanId)).requests.find((r) => r.id === card.id);
    expect(shown).toMatchObject({ projectName: "Contract", taskTitle: "Set up the contact form" });
    await rt.store.humanRequest.withdraw(card.id, card.version);
  });

  it("answering a request: an answer that is none of a card's options is refused with them, the card stays (U-034)", async () => {
    const card = await rt.store.humanRequest.insert({
      human_id: humanId,
      project_id: projectId,
      kind: "approval",
      why: "The task cannot close: one critic finding is still open",
      steps: [],
      options: ["rework", "accept", "cancel"],
      blocking: true,
      risk: "medium",
      change_card: { key: "findings:blocked", applied_at: null },
    });
    const refused = await client
      .answerRequest(card.id, { version: card.version, answer: "maybe next week" })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(refused).toBeInstanceOf(ApiError);
    expect(refused).toMatchObject({ status: 400, code: "validation" });
    expect((refused as ApiError).message).toContain("Choose one of: rework, accept, cancel");
    const inbox = await client.inbox(humanId);
    const still = inbox.requests.find((r) => r.id === card.id);
    expect(still?.status).toBe("open");
    const answered = await client.answerRequest(card.id, {
      version: still?.version ?? card.version,
      answer: "Rework",
    });
    expect(answered.status).toBe("answered");
  });

  it("Settings -> Devices without a state service: what pairing needs, for the plain steps (U-055)", async () => {
    const list = await client.devices();
    expect(list.pairingAvailable).toBe(false);
    expect(list.pairingSetup).toMatchObject({
      serviceUrl: null,
      adminSecretName: "state_api_admin",
      adminSecretStored: false,
    });
    expect(list.pairingSetup?.guideUrl).toContain(
      "docs/setup-guide.md#what-to-set-up-first-the-shared-state-service",
    );
    const refused = await client.startPairing().then(
      () => null,
      (e: unknown) => e,
    );
    expect(refused).toBeInstanceOf(ApiError);
    expect((refused as ApiError).status).toBe(503);
    expect((refused as ApiError).message).toContain(
      "environment variable FORERUNNER_STATE_API_URL",
    );
  });

  it("secrets typed in the app: a mailbox password and a voice key stored by name, never sent back (U-054)", async () => {
    const password = ["real", "daemon", "pass", "5".repeat(8)].join("-"); // not-a-secret
    const before = await client.storedSecrets("critic_imap_password");
    expect(before.secrets.map((s) => s.name)).toContain("agent_imap_password");
    expect(before.secrets.find((s) => s.name === "critic_imap_password")?.stored).toBe(false);
    const stored = await client.storeSecret("agent_imap_password", password);
    expect(stored).toEqual({
      name: "agent_imap_password",
      stored: true,
      ref: "secret:agent_imap_password",
    });
    expect(await rt.vault.get("agent_imap_password")).toBe(password);
    const after = await client.storedSecrets();
    expect(after.secrets.find((s) => s.name === "agent_imap_password")?.stored).toBe(true);
    expect(JSON.stringify(after)).not.toContain(password);
    const refused = await client.storeSecret("github_token", password).then(
      () => null,
      (e: unknown) => e,
    );
    expect(refused).toBeInstanceOf(ApiError);
    expect((refused as ApiError).status).toBe(400);
    expect((refused as ApiError).message).toContain("is not a secret the app stores");
    expect(await rt.vault.has("github_token")).toBe(false);
  });

  it("Settings' subscription allowance: set, stored and read back in dollars (U-052)", async () => {
    const before = await client.planAllowance();
    // sk-carried-nc (W8j-rvcr-allowdefault): the default is $40.00.
    expect(before).toMatchObject({ usdMonthly: 40, origin: "default", overridden: false });
    const saved = await client.setPlanAllowance(160);
    expect(saved.origin).toBe("config");
    expect(saved.usdMonthly).toBe(160);
    expect(rt.billing.planAllowance.usdMonthly).toBe(saved.usdMonthly);
    expect((await client.planAllowance()).usdMonthly).toBe(saved.usdMonthly);
    const refused = await client.setPlanAllowance(0).then(
      () => null,
      (e: unknown) => e,
    );
    expect(refused).toBeInstanceOf(ApiError);
    expect((refused as ApiError).status).toBe(400);
    expect((refused as ApiError).message).toContain("positive amount of dollars per month");
  });

  it("Settings' Claude order: the credentials in order, an order posted is stored as the policy it maps onto and in Changes (U-078; d1109-cred-screens CS-2)", async () => {
    const before = await client.billingOrder();
    expect(before.chosen).toBe(false);
    // A subscription row and an API key row as a start seeds them (turned off here, so the
    // other cases' sessions keep running on the stand-in provider).
    for (const [kind, ref, priority] of [
      ["subscription", "anthropic_subscription_token", 1],
      ["api_key", "anthropic_api_key", 2],
    ] as const) {
      await rt.store.billingSource.insert({
        human_id: humanId,
        kind,
        label: kind,
        credential_ref: ref,
        limits: {},
        enabled: false,
        priority,
      });
    }
    const listed = await client.billingOrder();
    expect(listed.sources.map((s) => [s.kind, s.name, s.via, s.blocked])).toEqual([
      ["subscription", "Claude subscription", "claude_code", "disabled"],
      ["api_key", "API key", "api", "disabled"],
    ]);
    // What the older Move up on the API key row posted: d1109-cred-screens (CS-2, C5-left-4)
    // stores it as the credential policy it maps onto, the rule kept ('wait': API key only).
    const saved = await client.setBillingOrder(["api_key", "subscription"]);
    expect(saved).toMatchObject({ chosen: true, order: ["api_key", "subscription"] });
    expect(saved.sources.map((s) => s.kind)).toEqual(["api_key", "subscription"]);
    expect((await client.billingOrder()).order).toEqual(["api_key", "subscription"]);
    expect((await client.credentialPolicy()).selected).toBe("key_only");
    const change = (await client.changes({})).find((r) =>
      r.sentence.includes("which Claude does the work"),
    );
    expect(change?.sentence).toBe(
      "Set which Claude does the work from Subscription first, then wait to API key only: only your API key does the work, at a cost per use; when it stops, the work waits. Undo.",
    );
    const refused = await client.setBillingOrder(["api_key", "api_key"]).then(
      () => null,
      (e: unknown) => e,
    );
    expect(refused).toBeInstanceOf(ApiError);
    expect((refused as ApiError).status).toBe(400);
    expect((refused as ApiError).message).toContain("each once");
  });

  it("setup's GitHub check: the repositories the token reaches, with their access and warnings (U-051)", async () => {
    // GitHub as the daemon's check meets it; the token is a fixture, never a real one.
    const token = ["github_pat_", "realdaemon_", "1".repeat(40)].join(""); // not-a-secret
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = new URL(String(input instanceof Request ? input.url : input));
      const body =
        url.pathname === "/user"
          ? { login: "joel" }
          : url.pathname === "/user/repos"
            ? [
                { full_name: "joel/site", permissions: { push: true, pull: true } },
                { full_name: "joel/notes", permissions: { push: false, pull: true } },
              ]
            : null;
      return new Response(JSON.stringify(body), {
        status: body ? 200 : 404,
        headers: { "content-type": "application/json" },
      });
    });
    try {
      const checked = await client.setupGitHub({ token });
      expect(checked).toMatchObject({ ok: true, kind: "github", login: "joel" });
      expect(checked.repos).toEqual([
        { fullName: "joel/site", access: "write" },
        { fullName: "joel/notes", access: "read" },
      ]);
      expect(checked.summary).toBe("Token works for joel. It reaches 2 repositories.");
      expect(checked.problems.join("\n")).toContain("joel/notes: read only");
      expect(JSON.stringify(checked)).not.toContain(token);
    } finally {
      spy.mockRestore();
    }
  });

  it("one active project: the header's switch is /me's, a project's Chat tab wins for its turn (U-056)", async () => {
    const tab = await client.createProject({ name: "Tab project", goal: "Its own chat tab" });
    const switched = await client.executeCommands({
      commands: [{ name: "project.switch", params: { project: projectId } }],
      wordsUsed: "Switch project: Contract",
      source: "ui",
    });
    expect(switched.status).toBe("done");
    expect((await client.me()).activeProjectId).toBe(projectId);
    const reply = await client.chat({
      humanId,
      agentId,
      projectId: tab.id,
      projectTab: true,
      text: "add a task: write the tab README",
      source: "text",
    });
    expect(reply.actions.map((a) => a.kind)).toEqual(["task.create"]);
    expect((await client.tasks(tab.id)).map((t) => t.title)).toContain("Write the tab README");
    expect(reply.activeProjectId).toBe(projectId);
    expect((await client.me()).activeProjectId).toBe(projectId);
  });

  it("a project created in the app starts at the default autonomy (U-058)", async () => {
    const set = await client.executeCommands({
      commands: [{ name: "settings.set", params: { key: "default_autonomy", value: 3 } }],
      wordsUsed: "Settings: Default autonomy for new projects to 3",
      source: "ui",
      confirm: "tap",
    });
    expect(set.status).toBe("done");
    // The level by its name (design §2), and the same change again is refused in words, with
    // nothing written to Changes (the walks: "from 3 to 3" was accepted and logged).
    expect(set.sentence).toMatch(/to Trusted \(level 3\)\. Undo\.$/);
    const changesBefore = (await client.changes()).length;
    const again = await client.executeCommands({
      commands: [{ name: "settings.set", params: { key: "default_autonomy", value: 3 } }],
      source: "ui",
      confirm: "tap",
    });
    expect(again).toMatchObject({
      status: "refused",
      code: "validation",
      reason: "The default autonomy for new projects is already Trusted (level 3).",
    });
    expect((await client.changes()).length).toBe(changesBefore);
    const created = await client.createProject({ name: "At three", goal: "Default autonomy" });
    expect(created.autonomyLevel).toBe(3);
  });

  it("undo of a lowered monthly cap waits for this PC; Changes logs it as ui (U-057, U-061)", async () => {
    const lowered = await client.executeCommands({
      commands: [{ name: "budget.set", params: { scope: "month", amountUsd: 90 } }],
      source: "ui",
      confirm: "tap",
    });
    expect(lowered.status).toBe("done");
    const undo = await client.undoChange(lowered.changeLogId ?? "");
    expect(undo).toMatchObject({ status: "pending", decision: "needs_device" });
    const confirmed = await client.confirmCommand(undo.pendingId ?? "", { answer: "device" });
    expect(confirmed.status).toBe("done");
    const rows = await client.changes({});
    expect(rows.find((r) => r.id === confirmed.changeLogId)?.source).toBe("ui");
    expect(rows.find((r) => r.id === lowered.changeLogId)?.undoState).toBe("undone");
  });

  it("the monthly cap changed from a project's page is for all projects on Changes, and so is its Undo (the walk of 2026-12-23)", async () => {
    const lowered = await client.executeCommands({
      commands: [{ name: "budget.set", params: { scope: "month", amountUsd: 80 } }],
      source: "ui",
      confirm: "tap",
      projectId,
    });
    const undo = await client.undoChange(lowered.changeLogId ?? "");
    const undone = await client.confirmCommand(undo.pendingId ?? "", { answer: "device" });
    const ids = [lowered.changeLogId, undone.changeLogId];
    const all = (await client.changes({})).filter((r) => ids.includes(r.id));
    expect(all.map((r) => [r.projectId, r.projectName])).toEqual([
      [null, null],
      [null, null],
    ]);
    const its = (await client.changes({ projectId })).map((r) => r.id);
    expect(its.filter((id) => ids.includes(id))).toEqual([]);
  });

  it("a task move is logged with Undo; an undo that cannot work says why (U-061)", async () => {
    const task = await client.createTask(projectId, {
      title: "Move me",
      outcome: "moved",
      acceptanceCriteria: [],
      riskTier: 1,
      status: "ready",
      priority: 1,
      dependsOn: [],
      budgetUsdMicro: 0,
    });
    const moved = await client.transitionTask(task.id, {
      version: task.version,
      to: "cancelled",
      reason: "not needed",
    });
    expect(moved.status).toBe("cancelled");
    expect(moved.change?.undoToken).toBe(moved.change?.changeLogId);
    const undone = await client.undoChange(moved.change?.undoToken ?? "");
    expect(undone.sentence).toBe('Undone: reopened the task "Move me"; it is ready again.');
    const created = await client.chat({
      humanId,
      agentId,
      projectId,
      projectTab: true,
      text: "add a task: finish me",
      source: "text",
    });
    const changeId = created.actions[0]?.id ?? "";
    // Its title as a title (phase E: capitalised), the words as said its outcome.
    const made = (await client.tasks(projectId)).find((t) => t.title === "Finish me");
    for (const to of ["claimed", "in_progress", "in_review", "done"] as const) {
      const t = await rt.store.task.mustGet(made?.id ?? "");
      await rt.store.task.transition(t.id, t.version, to, "work", { agentId });
    }
    const row = (await client.changes({ projectId })).find((r) => r.id === changeId);
    expect(row).toMatchObject({ undoable: false, undoState: "undoable" });
    expect(row?.undoBlockedReason).toContain("a done task cannot be cancelled");
  });

  it("Settings lists every setting with a label; the model rows say what runs; the allowlist saves (U-059, U-060)", async () => {
    const settings = await client.settings();
    const byKey = new Map(settings.map((s) => [s.key, s]));
    for (const key of [
      "human.quiet_hours",
      "human.notify_channel",
      "human.voice_alerts",
      "human.language",
      "human.model_watch",
      "project.session_cap",
      "project.critic_ceiling",
      "project.small_project_mode",
    ])
      expect(byKey.get(key)?.label, key).toEqual(expect.any(String));
    const quiet = await client.executeCommands({
      commands: [
        {
          name: "settings.set",
          params: { key: "quiet_hours", value: { start: "22:00", end: "07:00" } },
        },
      ],
      source: "ui",
    });
    expect(quiet.status).toBe("done");
    // Times in words, never JSON (design §5; before: 'unset → {"start":"22:00",…}').
    expect(quiet.sentence).toBe("Set quiet hours from off to 22:00–07:00. Undo.");
    expect((await client.settings()).find((s) => s.key === "human.quiet_hours")?.value).toEqual({
      start: "22:00",
      end: "07:00",
    });
    const models = await client.modelSettings();
    const chat = models.agents[0]?.modes.find((m) => m.mode === "text_chat");
    expect(chat?.speedModeApplies).toBe(false);
    expect(chat?.ceiling?.raisable).toBe(false);
    const saved = await client.setDesktopAllowlist(humanId, ["code", "firefox"]);
    expect(saved.entries).toEqual([{ app: "code" }, { app: "firefox" }]);
    expect((await client.desktopAllowlist(humanId)).entries).toEqual([
      { app: "code" },
      { app: "firefox" },
    ]);
  });
});

describe("the UI client against the real daemon: Settings → Sandbox (Docker) (U-079)", () => {
  const IMAGE = "registry.example/forerunner-runner:ui-contract";
  const engine = new FakeContainerEngine({
    registry: { [IMAGE]: { layers: 2, bytes: 500_000_000 } },
  });
  let rt: RuntimeApp;
  let client: DaemonClient;

  beforeAll(async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-sandbox-"));
    // Docker answers, the image is not here yet: the engine is a stand-in, never CI's Docker.
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home, FORERUNNER_RUNNER_IMAGE: IMAGE },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock: new SimulatedClock("2026-10-31T08:00:00Z"),
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxRun: engine.run,
      sandboxWhich: engine.which,
    });
    const { app, token } = createDaemonApp(rt);
    client = createClient(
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
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
  });

  it("the card's status, the Start dialog's waiting task, Download with its progress, Check again", async () => {
    const before = await client.sandboxStatus();
    expect(before).toMatchObject({
      state: "image_missing",
      ready: false,
      image: IMAGE,
      pullable: true,
      downloadBytes: 500_000_000,
      waiting: 0,
    });
    expect(before.steps[0]).toContain("Download the sandbox");

    // A full-review task waits; the Start dialog says so with the step.
    const project = await client.createProject({ name: "Docker", goal: "Reviewed" });
    await client.createTask(project.id, {
      title: "Rework the payment flow",
      outcome: "it is reworked",
      acceptanceCriteria: [],
      riskTier: 2,
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
    });
    const check = await client.startCheck(project.id);
    expect(check.runnable).toEqual([]);
    expect(check.waitingForSandbox).toMatchObject({
      state: "image_missing",
      tasks: [{ title: "Rework the payment flow" }],
    });
    expect((await client.sandboxStatus()).waiting).toBe(1);

    // Download the sandbox: 202 with the download, its events to the end, then ready.
    const started = await client.pullSandbox();
    expect(started.pull?.image).toBe(IMAGE);
    const events: string[] = [];
    await followSandboxPull(client, 0, (e) => events.push(e.event.type));
    await rt.sandbox.readiness.settled;
    expect(events).toContain("layers");
    expect(events.at(-1)).toBe("result");
    const after = await client.sandboxStatus();
    expect(after).toMatchObject({ state: "ready", ready: true, waiting: 0 });
    expect(after.pull).toMatchObject({ state: "done", layersDone: 2, layersTotal: 2 });
    expect(engine.callsOf("pull")).toEqual([["docker", "pull", IMAGE]]);
    expect((await client.startCheck(project.id)).waitingForSandbox).toBeNull();

    // Docker quits: Check again says so, with the step; a Download is refused with it.
    engine.set({ running: false });
    const stopped = await client.checkSandbox();
    expect(stopped.state).toBe("not_running");
    expect(stopped.headline).toBe("Docker is installed but not running.");
    const refused = await client.pullSandbox().catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ApiError);
    expect((refused as ApiError).status).toBe(409);
    expect((refused as ApiError).message).toContain("Docker is installed but not running.");
    engine.set({ running: true });
  });
});

/**
 * U-106 (F3 of the real project, 10 Dec 2026): "Download the sandbox" finished (637 MB in 21 s)
 * and the card kept "downloading", "9 of 11 parts" and "image ... is not on this computer". The
 * daemon ended the download's stream as soon as it wrote the result, then re-checked Docker; the
 * card read GET /sandbox once when the stream ended and got "pulling", 150 ms before the daemon
 * published "ready" (daemon-shell.log 04:36:41.379 result, 04:36:41.528 ready). Here the
 * re-check after the download is as slow (the stand-in's `docker info` and `image inspect` take
 * 200 ms once the pull is over): a read right after the stream ends must say where it stands.
 */
describe("the UI client against the real daemon: GET /sandbox right after the download's stream ends (U-106)", () => {
  const IMAGE = "registry.example/forerunner-runner:ui-race";
  const homes: string[] = [];
  afterAll(() => {
    for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true });
  });

  async function world(engine: FakeContainerEngine, holdRecheck?: Promise<void>) {
    let pulled = false;
    const slowAfterPull: typeof engine.run = async (argv, opts) => {
      if (argv[1] === "pull") {
        const r = await engine.run(argv, opts);
        pulled = true;
        return r;
      }
      if (pulled && (argv[1] === "info" || argv[1] === "image"))
        await (holdRecheck ?? new Promise((r) => setTimeout(r, 200)));
      return engine.run(argv, opts);
    };
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-sandbox-race-"));
    homes.push(home);
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home, FORERUNNER_RUNNER_IMAGE: IMAGE },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock: new SimulatedClock("2026-12-10T04:36:00Z"),
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxRun: slowAfterPull,
      sandboxWhich: engine.which,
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
    return { rt, client };
  }

  it("a download that worked: the read after the stream's end says ready, not downloading", async () => {
    const engine = new FakeContainerEngine({
      registry: { [IMAGE]: { layers: 11, bytes: 637_000_000 } },
    });
    const { rt, client } = await world(engine);
    try {
      expect((await client.sandboxStatus()).state).toBe("image_missing");
      await client.pullSandbox();
      const events: string[] = [];
      await followSandboxPull(client, 0, (e) => events.push(e.event.type));
      expect(events.at(-1)).toBe("result");
      // What the card reads the moment the stream ends.
      const after = await client.sandboxStatus();
      expect(after.state).toBe("ready");
      expect(after.headline).toBe(`Ready: full-review tasks run in ${IMAGE} on docker 27.3.1.`);
      expect(after.reason).not.toContain("is not on this computer");
      expect(after.pull).toMatchObject({ state: "done", layersDone: 11, layersTotal: 11 });
    } finally {
      await rt.close();
    }
  }, 120_000);

  /**
   * U-106 join review: Settings opened while the daemon re-checks Docker after the download.
   * GET /sandbox says "pulling" with the download's record done, and its stream is still open:
   * followed from the last entry the record has (as the card's attach does), it gives the last
   * entry and ends, and the read after it says ready (the fake's `sandboxRecheckingAfterPull`).
   */
  it("Settings opened during the re-check: pulling with the download done, and its stream still gives the end", async () => {
    const engine = new FakeContainerEngine({
      registry: { [IMAGE]: { layers: 11, bytes: 637_000_000 } },
    });
    let release = () => {};
    const held = new Promise<void>((r) => {
      release = r;
    });
    const { rt, client } = await world(engine, held);
    try {
      await client.pullSandbox();
      const during = await vi.waitFor(
        async () => {
          const v = await client.sandboxStatus();
          expect(v.pull?.state).toBe("done");
          return v;
        },
        { timeout: 30_000, interval: 20 },
      );
      expect(during.state).toBe("pulling");
      expect(during.pull?.recent.map((e) => e.event.type)).not.toContain("result");
      const events: string[] = [];
      const followed = followSandboxPull(client, during.pull?.recent.at(-1)?.seq ?? 0, (e) =>
        events.push(e.event.type),
      );
      release();
      await followed;
      expect(events).toEqual(["result"]);
      expect((await client.sandboxStatus()).state).toBe("ready");
    } finally {
      release();
      await rt.close();
    }
  }, 120_000);

  it("a download that failed: the read after the stream's end says not downloaded, with Download again", async () => {
    const engine = new FakeContainerEngine({ deniedPulls: [IMAGE] });
    const { rt, client } = await world(engine);
    try {
      await client.pullSandbox();
      await followSandboxPull(client, 0, () => {});
      const after = await client.sandboxStatus();
      expect(after.state).toBe("image_missing");
      expect(after.headline).toBe("Docker is ready; the sandbox is not downloaded yet.");
      expect(after.pull?.state).toBe("failed");
    } finally {
      await rt.close();
    }
  }, 120_000);
});

describe("the UI client against the real daemon without a Claude key (U-047)", () => {
  let rt: RuntimeApp;
  let client: DaemonClient;

  beforeAll(async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-nokey-"));
    // No provider and an empty vault: the install before the setup assistant ran.
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock: new SimulatedClock("2026-03-05T08:00:00Z"),
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
    });
    const { app, token } = createDaemonApp(rt);
    client = createClient(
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
  }, 120_000);

  afterAll(async () => {
    await rt?.close();
  });

  it("Chat runs a command that needs no model, and names the setup assistant for any other line", async () => {
    const me = await client.me();
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name: "No key yet", goal: "Chat works" });
    const line = (text: string) =>
      client.chat({ humanId: me.id, agentId, projectId: project.id, text, source: "text" });
    const added = await line("add a task: write the README");
    expect(added.reply).not.toMatch(/fr setup/);
    expect((await client.tasks(project.id)).map((t) => [t.title, t.status])).toContainEqual([
      "Write the README",
      "ready",
    ]);
    const told = await line("What should we do first?");
    expect(told.reply).toContain("Settings → Accounts and keys → Open the setup assistant");
    expect(told.reply).not.toMatch(/fr setup/);
    // It does not promise a session start (review of fix/chat: it listed "start a session",
    // which refuses without Claude); that one says why at once, with no Yes/No card.
    expect(told.reply).not.toContain("start a session");
    const start = await line("start a session");
    expect(start.pendingConfirmation).toBeNull();
    expect(start.reply).toBe(
      "Claude is not connected: planning and tasks need it. Connect Claude in Settings.",
    );
  });

  it("/me says no provider is in force, which the header's no-key bar reads (design §3.1)", async () => {
    expect((await client.me()).provider).toBeNull();
  });

  // Review of fix/progress-navigation: Home read "Planning failed: Planning from the brief needs
  // a Claude key or subscription. Add one in the app: Settings → Accounts and keys → Open the
  // setup assistant, then retry." (about 170 characters) with no button. Design §2 item 5, §5.1.
  it("a brief without Claude: the project's card says planning failed in one short sentence with Connect Claude, and the screens hear it", async () => {
    const heard: Promise<string>[] = [];
    const onProject = (p: { id: string }) =>
      heard.push(rt.intake.status(p.id).then((s) => s.state));
    rt.events.on("project", onProject);
    try {
      const created = await client.createProject({
        name: "No key plan",
        goal: "One page",
        brief: "A page that shows a random quote.",
        intake: true,
      });
      expect(created.statusLine?.text).toBe("Drafting the plan…");
      await rt.intake.inFlight(created.id)?.catch(() => undefined);
      // The draft's end is announced (`project.changed`), so Home and the header re-read the
      // card without a reload; before, only the creation was, while the plan was drafting.
      await eventually(
        async () => (await Promise.all(heard)).includes("failed"),
        "a project.changed after the plan failed",
        async () => (await Promise.all(heard)).join(", "),
        10_000,
      );
      const row = (await client.projects()).find((p) => p.id === created.id);
      expect(row?.statusLine).toEqual({
        kind: "planning_failed",
        text: "Planning failed: Claude is not connected",
        action: { kind: "link", label: "Connect Claude", to: "/setup" },
      });
      expect(row?.statusLine?.text.length).toBeLessThanOrEqual(80);
      // The project page's plan banner keeps the reason in full, with where to add a key.
      expect((await client.intakeStatus(created.id)).error).toContain(
        "Settings → Accounts and keys → Open the setup assistant",
      );
    } finally {
      rt.events.off("project", onProject);
    }
  });

  it("the Start dialog's check says Claude is not connected, with the button that fixes it (design §3.6)", async () => {
    const project = await client.createProject({ name: "No key start", goal: "One page" });
    await client.createTask(project.id, {
      title: "Write index.html",
      outcome: "index.html exists",
      acceptanceCriteria: [],
      riskTier: 0,
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
    });
    const check = await client.startCheck(project.id);
    // A ready task, and still nothing can start: the reason and the button, not a failed run.
    expect(check.ready).toBe(1);
    expect(check.blocked).toEqual({
      kind: "no_model",
      sentence: "Claude is not connected: planning and tasks need it.",
      action: { kind: "link", label: "Connect Claude", to: "/settings" },
    });
  });
});

describe("a project name another project has (wave 1 handoff)", () => {
  it("POST /projects answers a sentence with a stable code, not a 500, and writes nothing", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-dup-"));
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "ok" }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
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
    await client.createProject({ name: "Quote page", goal: "A quote a day" });
    const error = await client.createProject({ name: "Quote page", goal: "Again" }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(409);
    expect((error as ApiError).message).toBe(
      'There is already a project called "Quote page". Pick another name.',
    );
    expect((await client.projects()).map((p) => p.name)).toEqual(["Quote page"]);
    await rt.close();
  }, 120_000);
});

describe("the UI client against the real daemon: research on an API key reads the web (ADR 0107)", () => {
  // Live (2026-11-02, phase D): on an API key the researcher was refused at once ("Paused",
  // "needs your decision" with no card in the Inbox) and nothing ran. The bench's stand-in runs
  // on the loop driver as an API key does; its researcher reads the pages a brief names through
  // `web_fetch` and writes from them.
  let rt: RuntimeApp;
  let client: DaemonClient;
  let criticCalls: ModelRequest[];
  let server: Server;
  let pageUrl = "";
  const hits: string[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      hits.push(`${req.method} ${req.url}`);
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(
        "<!doctype html><html><head><title>Static site generators compared</title></head><body><main>" +
          "<h1>Static site generators compared</h1>" +
          "<p>Hugo builds a 10,000-page site in about 2 seconds.</p>" +
          "<p>Eleventy needs Node.js 18 or newer.</p></main></body></html>",
      );
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    pageUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/ssg.html`;
    ({ rt, client, criticCalls } = await composeWithRolePlayer({}));
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
    server?.closeAllConnections();
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  });

  it("a researcher task fetches the page, writes docs/research.md citing it, and the critic is shown the page", async () => {
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name: "Docs site", goal: "Pick a generator" });
    // The fixture runs on this computer: the daemon reads it through the bench's loopback seam
    // (`webReadLoopback`, as `--provider bench` composes it); no list opens this computer.
    const task = await client.createTask(project.id, {
      title: "Compare two static site generators",
      outcome: `docs/research.md says how fast Hugo builds and which Node.js Eleventy needs, citing ${pageUrl}`,
      riskTier: 1,
      specialist: "researcher",
    });
    // A page the network rules refuse: a private address the project does not name.
    const refused = await client.createTask(project.id, {
      title: "Read the router's admin page",
      outcome: "docs/router.md says what http://10.0.0.7/admin shows",
      riskTier: 1,
      specialist: "researcher",
    });
    const states = async () =>
      (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", ");
    const started = await client.startSession({ agentId, projectId: project.id });
    const sessionId = started.session?.id ?? "";
    expect(sessionId, await states()).not.toBe("");
    await eventually(
      async () => (await client.session(sessionId)).status !== "running",
      "the session to end",
      states,
      60_000,
    );
    // The researcher ran (no refusal, no hand-over to the person) and the critic reviewed it.
    const done = await client.task(task.id);
    expect(done.task.status, await states()).toBe("done");
    expect(done.runs.map((r) => [r.kind, r.specialist])).toEqual([
      ["review", "critic"],
      ["work", "researcher"],
    ]);
    expect(hits).toContain("GET /ssg.html");
    // The person opens the file on the Files tab: it cites the page and quotes it.
    const file = await client.projectFile(project.id, "docs/research.md");
    expect(file.content).toContain(pageUrl);
    expect(file.content).toContain("Hugo builds a 10,000-page site in about 2 seconds.");
    // The session's log names the page it read, in one short line.
    const lines = (await client.sessionEvents(sessionId)).map((e) => e.text);
    expect(lines).toContain(`read the web page ${new URL(pageUrl).host}/ssg.html`);
    expect(lines).toContain("read the web page 10.0.0.7/admin (failed)");
    // The critic was shown the page the researcher read, as data, beside the report.
    const shown = criticCalls.map((c) => JSON.stringify(c.messages)).join("\n");
    expect(shown).toContain(`### web page ${pageUrl}`);
    expect(shown).toContain("Eleventy needs Node.js 18 or newer.");
    // The refused page: the researcher was told why in words and wrote that it was not read.
    const router = await client.projectFile(project.id, "docs/router.md");
    expect(router.content).toContain(
      "http://10.0.0.7/admin was not read: Refused: 10.0.0.7 is a private or local network address",
    );
    expect(shown).toContain("web page not read: http://10.0.0.7/admin (");
    expect((await client.task(refused.id)).task.status, await states()).toBe("done");
    expect(hits.every((h) => h === "GET /ssg.html")).toBe(true);
    // This install reads the web: Settings' specialists list says nothing is missing.
    const models = await client.modelSettings();
    expect(models.specialists.find((x) => x.name === "researcher")?.limitation).toBeNull();
  }, 120_000);

  it("'Web pages research may read' ('sites'): PUT's old block list becomes the one never list, settings.set changes the next page read, and the Overview carries the line", async () => {
    const agentId = (await client.agents())[0]?.id ?? "";
    const project = await client.createProject({ name: "Rules", goal: "Read only one site" });
    const rowOf = async () =>
      (await client.settings({ scope: "project", scopeId: project.id })).find(
        (s) => s.key === "project.web_access" && s.scopeId === project.id,
      );
    // The default: any public website, on the row and on the Overview's line.
    expect((await rowOf())?.value).toEqual({ mode: "any", only: [], never: [] });
    expect((await rowOf())?.label).toBe("Web pages research may read");
    expect((await client.project(project.id)).researchReads).toBe(
      "Research reads: any public website",
    );
    // A block written the old way (PUT /projects/:id/settings, browser.blockedDomains) is taken
    // into the one never list in the same write, with an audit row: enforced and shown.
    const row = await rt.store.project.mustGet(project.id);
    const put = await client.updateProjectSettings(project.id, {
      version: row.version,
      settings: { browser: { blockedDomains: ["*.example.org", "https://www.facebook.com/x"] } },
    });
    expect(put.settings).toMatchObject({
      web_access: { mode: "any", only: [], never: ["example.org", "facebook.com"] },
    });
    expect(put.settings.browser).toBeUndefined();
    expect((await rowOf())?.value).toEqual({
      mode: "any",
      only: [],
      never: ["example.org", "facebook.com"],
    });
    const moved = await rt.store.auditLog.list({ tool: "project.settings" } as never);
    expect(moved.map((r) => r.result_summary)).toEqual([
      "browser.blockedDomains taken into web_access.never: example.org, facebook.com",
    ]);
    // The rule itself is not written through that route: it skips the yes a widening needs.
    const sneak = await rt.store.project.mustGet(project.id);
    await expect(
      client.updateProjectSettings(project.id, {
        version: sneak.version,
        settings: { web_access: { mode: "any", only: [], never: [] } },
      }),
    ).rejects.toMatchObject({ status: 403 });
    // "Only these websites" through settings.set (the Settings row's command): a narrowing,
    // done at once.
    const set = await client.executeCommands({
      commands: [
        {
          name: "settings.set",
          params: {
            key: "web_access",
            value: { mode: "only", only: ["https://example.com/docs"], never: ["example.org"] },
            project: project.id,
          },
        },
      ],
      wordsUsed: "Settings: Web pages research may read to only example.com",
      source: "ui",
      projectId: project.id,
    });
    expect(set.status).toBe("done");
    expect((await rowOf())?.value).toEqual({
      mode: "only",
      only: ["example.com"],
      never: ["example.org"],
    });
    expect((await client.project(project.id)).researchReads).toBe(
      "Research reads: only example.com",
    );
    // Back to any public website is a widening: a yes first.
    const widen = await client.executeCommands({
      commands: [
        {
          name: "settings.set",
          params: {
            key: "web_access",
            value: { mode: "any", only: [], never: [] },
            project: project.id,
          },
        },
      ],
      wordsUsed: "Settings: Web pages research may read to Any public website",
      source: "ui",
      projectId: project.id,
    });
    expect(widen.status).toBe("pending");
    if (widen.pendingId) await client.confirmCommand(widen.pendingId, { answer: "no" });
    // The next page read follows the rule: the stand-in page is not on the "only" list, and the
    // words the researcher got (and wrote) name the rule.
    hits.length = 0;
    const task = await client.createTask(project.id, {
      title: "Compare two static site generators",
      outcome: `docs/research.md says how fast Hugo builds, citing ${pageUrl}`,
      riskTier: 1,
      specialist: "researcher",
    });
    const started = await client.startSession({ agentId, projectId: project.id });
    const sessionId = started.session?.id ?? "";
    await eventually(
      async () => (await client.session(sessionId)).status !== "running",
      "the session to end",
      async () => (await client.tasks(project.id)).map((t) => t.status).join(", "),
      60_000,
    );
    expect(hits).toEqual([]);
    const file = await client.projectFile(project.id, "docs/research.md");
    expect(file.content).toContain(
      `${pageUrl} was not read: Refused: 127.0.0.1 is not on this project's "only these websites" list (example.com).`,
    );
    const drawer = await client.task(task.id);
    expect(JSON.stringify(drawer.runs)).toContain("only these websites");
  }, 120_000);

  it("an install without web access says so for the researcher, and its task still runs from the project's files", async () => {
    // The page reader turned off and no subscription: no specialist reads the web.
    const off = await composeWithRolePlayer({}, {}, { FORERUNNER_WEB_FETCH: "off" });
    try {
      const models = await off.client.modelSettings();
      const limits = Object.fromEntries(models.specialists.map((x) => [x.name, x.limitation]));
      expect(limits.researcher).toBe("Cannot read the web on this computer");
      expect(limits["science-evaluator"]).toBe("Cannot read the web on this computer");
      expect(limits.coder).toBeNull();
      const agentId = (await off.client.agents())[0]?.id ?? "";
      const project = await off.client.createProject({ name: "Notes", goal: "Summaries" });
      const task = await off.client.createTask(project.id, {
        title: "Summarise the notes",
        outcome: `docs/summary.md says what ${pageUrl} and the notes say`,
        riskTier: 1,
        specialist: "researcher",
      });
      const started = await off.client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await eventually(
        async () => (await off.client.session(sessionId)).status !== "running",
        "the session to end",
        async () => (await off.client.tasks(project.id)).map((t) => t.status).join(", "),
        60_000,
      );
      // Never handed to the person for a missing tool: the researcher ran and was reviewed.
      const done = await off.client.task(task.id);
      expect(done.task.status).toBe("done");
      expect(done.runs.map((r) => [r.kind, r.specialist])).toEqual([
        ["review", "critic"],
        ["work", "researcher"],
      ]);
      expect((await off.client.projectFile(project.id, "docs/summary.md")).content).toBeTruthy();
      expect(hits.filter((h) => h !== "GET /ssg.html")).toEqual([]);
    } finally {
      await off.rt.close();
    }
  }, 120_000);
});

describe("the UI client against the real daemon without a Claude key: the ready line (phase E, screens)", () => {
  let rt: RuntimeApp;
  let client: DaemonClient;

  beforeAll(async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-nokey-ready-"));
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock: new SimulatedClock("2026-03-05T08:00:00Z"),
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
    });
    const { app, token } = createDaemonApp(rt);
    client = createClient(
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
  }, 120_000);
  afterAll(async () => {
    await rt?.close();
  });

  it("GET /projects: a project with a ready task reads 'Claude is not connected' with Connect Claude, the Start dialog's blocker (later #62)", async () => {
    // Before: "Ready to continue: 1 task ready [Continue]", and Continue led to a disabled Start.
    const project = await client.createProject({ name: "No key, ready", goal: "Say so" });
    await client.createTask(project.id, { title: "Write the README", outcome: "README.md exists" });
    const card = (await client.projects()).find((p) => p.id === project.id);
    expect(card?.statusLine).toEqual({
      kind: "ready",
      text: "Ready: 1 task. Claude is not connected.",
      action: { kind: "link", label: "Connect Claude", to: "/setup" },
    });
    expect((await client.startCheck(project.id)).blocked?.kind).toBe("no_model");
  });
});

describe("the UI client against the real daemon: research on a Claude subscription alone reads pages too ('sites', was C-64)", () => {
  // Credential-shaped fixtures, built by concatenation so no scanner sees a token.
  const oauth = ["sk-ant-oat01-", "subscription", "0".repeat(40)].join(""); // not-a-secret
  const apiKey = ["sk-ant-api03-", "apikey", "0".repeat(40)].join(""); // not-a-secret

  it("a subscription and no API key: the researcher and the science-evaluator read pages there, so the screens say nothing is missing", async () => {
    const sub = await composeWithRolePlayer(
      {},
      { vault: new MemoryVault({ anthropic_subscription_token: oauth }) },
    );
    try {
      const models = await sub.client.modelSettings();
      const limits = Object.fromEntries(models.specialists.map((x) => [x.name, x.limitation]));
      // Before 'sites': "Searches the web but opens no page on a Claude subscription" and
      // "Reads no web page on a Claude subscription"; Forerunner's reader runs there now.
      expect(limits.researcher).toBeNull();
      expect(limits["science-evaluator"]).toBeNull();
      expect(limits.coder).toBeNull();
      // Where each runs and why, the chooser's words (the plan card's and New task's).
      const runsOn = Object.fromEntries(models.specialists.map((x) => [x.name, x.runsOn]));
      expect(runsOn.researcher).toEqual({ kind: "subscription", line: null });
      expect(runsOn["science-evaluator"]?.kind).toBe("subscription");
      // P7-33 (polish-words): asserted exactly, not only as not naming web pages.
      expect(runsOn["science-evaluator"]).toEqual({ kind: "subscription", line: null });
    } finally {
      await sub.rt.close();
    }
  }, 120_000);

  it("with an API key saved beside it, research reads pages there: no limitation (where it runs is the chooser's, below)", async () => {
    const both = await composeWithRolePlayer(
      {},
      {
        vault: new MemoryVault({
          anthropic_subscription_token: oauth,
          anthropic_api_key: apiKey,
        }),
      },
    );
    try {
      const models = await both.client.modelSettings();
      expect(models.specialists.find((x) => x.name === "researcher")?.limitation).toBeNull();
    } finally {
      await both.rt.close();
    }
  }, 120_000);
});

describe("the UI client against the real daemon: the credential chooser says where each task runs and why (U-078)", () => {
  // Credential-shaped fixtures, built by concatenation so no scanner sees a token.
  const oauth = ["sk-ant-oat01-", "chooser", "0".repeat(40)].join(""); // not-a-secret
  const apiKey = ["sk-ant-api03-", "chooser", "0".repeat(40)].join(""); // not-a-secret
  // Since 'sites' both credentials read pages and search: research follows the person's order
  // (the subscription first here), and nothing needs saying. Before: "Runs on your API key: only
  // it can read web pages here."

  it("both credentials, the subscription first: the plan card, New task and Settings say the same words", async () => {
    const both = await composeWithRolePlayer(
      { FORERUNNER_BENCH_PLAN: "research" },
      {
        vault: new MemoryVault({
          anthropic_subscription_token: oauth,
          anthropic_api_key: apiKey,
        }),
      },
    );
    const { rt, client } = both;
    try {
      const brief =
        "Compare two static site generators and write a page that summarises them for a club website.";
      const project = await client.createProject({
        name: "Club research",
        goal: goalFromBrief(brief),
        brief,
        intake: true,
      });
      await rt.intake.inFlight(project.id);
      const me = await client.me();
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.projectId === project.id && r.status === "open",
      );
      if (!card?.planTasks) throw new Error(`no plan card with planTasks: ${JSON.stringify(card)}`);
      // The plan card's tasks, as the Inbox reads them, each with the daemon's view.
      const research = card.planTasks.find((t) => t.specialist === "researcher");
      expect(research?.runsOn).toEqual({ kind: "subscription", line: null });
      // A new project has no dependencies to install yet: the coder stays on the subscription,
      // with nothing to say.
      const coder = card.planTasks.find((t) => t.specialist === "coder");
      expect(coder?.runsOn).toEqual({ kind: "subscription", line: null });
      expect(card.planTasks.every((t) => t.unknown === null)).toBe(true);
      // New task and Settings: the same words, from GET /settings/models.
      const models = await client.modelSettings(undefined, project.id);
      const runsOn = Object.fromEntries(models.specialists.map((s) => [s.name, s.runsOn]));
      expect(runsOn.researcher).toEqual({ kind: "subscription", line: null });
      expect(runsOn["science-evaluator"]?.kind).toBe("subscription");
      // P7-33 (polish-words): asserted exactly, not only as not naming web pages.
      expect(runsOn["science-evaluator"]).toEqual({ kind: "subscription", line: null });
      // Settings' "What each can do here": the capability function's output.
      expect(models.credentials?.columns).toEqual([
        { kind: "api_key", name: "API key", saved: true },
        { kind: "subscription", name: "Claude subscription", saved: true },
      ]);
      expect(
        models.credentials?.rows.map((r) => [r.label, ...r.cells.map((c) => c.words)]),
      ).toEqual([
        // Forerunner's page reader on the subscription too ('sites'; before: "Not yet").
        ["Read web pages", "Yes", "Yes"],
        // Anthropic's web search on the API key ('web-search', the owner's decision of 2026-11-02).
        ["Search the web", "Yes", "Yes"],
        [
          "Run commands (its tests)",
          "Yes, in a separate folder; a full review waits for Docker",
          "No: that needs Docker",
        ],
        ["Ask you while it works", "Yes", "No: it lists its questions in its report"],
        ["What it costs", "Money per use", "Your plan's limits, no money per use"],
      ]);
      // The project gets dependencies to install: the coder's tests will not run on the
      // subscription, and New task says so for this project.
      // (Nothing is written before the plan is approved: the project's workspace folder.)
      const folder = projectWorkspaceDir(rt.data.assets.projectsRoot, project.id);
      mkdirSync(folder, { recursive: true });
      writeFileSync(
        join(folder, "package.json"),
        JSON.stringify({ scripts: { test: "vitest run" }, devDependencies: { vitest: "^3.0.0" } }),
      );
      const withDeps = await client.modelSettings(undefined, project.id);
      expect(withDeps.specialists.find((s) => s.name === "coder")?.runsOn).toEqual({
        kind: "subscription",
        // W15-86 (w15-words): one subject per clause.
        line: "On your subscription this task's tests will not run: commands cannot run there.",
      });
      const plan = (await client.inbox(me.id)).requests.find((r) => r.id === card.id);
      // P7-14 (polish-words): the plan card says a shared runs-on line once, for the plan, under
      // the first task it holds for ("the tests of 2 tasks"), not under every code task.
      const said = (plan?.planTasks ?? []).map((t) => t.runsOn?.line).filter(Boolean);
      // W15-86 (w15-words): the line names the tasks it holds for (before: "the tests of 2 tasks").
      const shared = said.filter((l) => /tests .*will not run/.test(l ?? ""));
      expect(shared).toHaveLength(1);
      expect(shared[0]).toMatch(
        /^On your subscription the tests of ".+" and ".+" will not run: commands cannot run there\.$/,
      );
      for (const t of (plan?.planTasks ?? []).filter((x) => x.specialist === "coder"))
        expect(shared[0]).toContain(t.title.slice(0, 15));
      // "Code tasks that need commands: the API key", as the Settings dialog sends it (a yes).
      const asked = await client.executeCommands({
        commands: [{ name: "settings.set", params: { key: "code_commands", value: "api_key" } }],
        wordsUsed:
          "Settings: Code tasks that need commands to The API key (runs their tests; costs money)",
        source: "ui",
      });
      expect(asked.status, JSON.stringify(asked)).toBe("pending");
      const yes = await client.confirmCommand(asked.pendingId ?? "", { answer: "yes" });
      expect(yes.status, JSON.stringify(yes)).toBe("done");
      expect((await client.settings()).find((s) => s.key === "human.code_commands")?.value).toBe(
        "api_key",
      );
      const moved = await client.modelSettings(undefined, project.id);
      expect(moved.specialists.find((s) => s.name === "coder")?.runsOn).toEqual({
        kind: "api_key",
        line: "Runs on your API key: only it can run commands here.",
      });
      // Nothing is left open for another case.
      await client.answerRequest(card.id, { version: card.version, answer: "Reject" });
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("a plan naming a specialist this install does not have: the card says the task will wait (C-68)", async () => {
    const { rt, client } = await composeWithRolePlayer(
      {},
      { vault: new MemoryVault({ anthropic_api_key: apiKey }) },
    );
    try {
      const project = await client.createProject({ name: "Logo", goal: "A logo" });
      const me = await client.me();
      // A plan card as the intake files it, with a specialist the registry does not have.
      await rt.store.humanRequest.insert({
        human_id: me.id,
        project_id: project.id,
        task_id: null,
        session_id: null,
        kind: "approval",
        why: 'Intake for "Logo": 1 task.',
        steps: [],
        options: ["approve", "reject"],
        blocking: true,
        risk: "medium",
        change_card: {
          key: `intake:${project.id}`,
          project_id: project.id,
          proposal: {
            plan: {
              reason: "planned",
              milestones: [],
              tasks: [
                {
                  key: "logo",
                  title: "Draw the logo",
                  outcome: "logo.svg",
                  acceptanceCriteria: [],
                  specialist: "illustrator",
                },
                {
                  key: "page",
                  title: "Build the page",
                  outcome: "index.html",
                  acceptanceCriteria: [],
                  specialist: "Coder",
                },
              ],
            },
            docs: {},
            firstSession: { summary: "", items: [] },
          },
        },
        status: "open",
        answer: null,
      } as never);
      const card = (await client.inbox(me.id)).requests.find((r) => r.projectId === project.id);
      expect(card?.planTasks).toEqual([
        {
          key: "logo",
          title: "Draw the logo",
          specialist: null,
          unknown: "illustrator",
          // The plan's first session names no figure for it (leftovers7-session: each plan task
          // carries the figure the Start dialog will show; none here).
          estimateUsdMicro: null,
          // w8g-start-tail (W8g-sm2-rate): the same figure as Money; none.
          estimate: null,
          runsOn: null,
          // W15B-07: no limit of the project's to say.
          note: null,
        },
        // The plan's "Coder" is the registry's coder; on the API key alone nothing is said.
        {
          key: "page",
          title: "Build the page",
          specialist: "coder",
          unknown: null,
          estimateUsdMicro: null,
          estimate: null,
          runsOn: { kind: "api_key", line: null },
          note: null,
        },
      ]);
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("no credential saved while the daemon answers with the model it was started with: Settings is told so", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const view = await client.billingOrder();
      expect(view.sources).toEqual([]);
      expect(view.startedWith).toBe(rt.provider?.name);
      expect(view.startedWith).toBeTruthy();
    } finally {
      await rt.close();
    }
  }, 120_000);
});

describe("the UI client against the real daemon: a Claude credential at its limit (credential-limits, U-078)", () => {
  // Credential-shaped fixtures, built by concatenation so no scanner sees a token.
  const oauth = ["sk-ant-oat01-", "credlimit", "8".repeat(40)].join(""); // not-a-secret
  const apiKey = ["sk-ant-api03-", "credlimit", "9".repeat(40)].join(""); // not-a-secret
  const resetAt = "2026-03-05T10:40:00.000Z";

  /** Claude Code at the plan's limit on its first `limited` turns, then answering. */
  const claudeCode =
    (calls: string[], limited: number): NonNullable<ComposeOptions["sdkQuery"]> =>
    ({ prompt }) => {
      calls.push(prompt);
      const atLimit = calls.length <= limited;
      return (async function* () {
        yield { type: "system", subtype: "init", session_id: "sdk" };
        if (atLimit) {
          yield {
            type: "rate_limit_event",
            rate_limit_info: { status: "rejected", resetsAt: Date.parse(resetAt) / 1000 },
          };
          yield {
            type: "assistant",
            error: "rate_limit",
            message: { content: [{ type: "text", text: "You've hit your limit" }] },
          };
          yield { type: "result", subtype: "success", is_error: true, result: "limit" };
          return;
        }
        yield {
          type: "assistant",
          message: {
            id: `m${calls.length}`,
            content: [{ type: "text", text: "Wrote it. Lesson: none." }],
            usage: { input_tokens: 10, output_tokens: 5 },
          },
        };
        yield { type: "result", subtype: "success", is_error: false, result: "Wrote it." };
      })();
    };

  async function compose(sdkQuery: NonNullable<ComposeOptions["sdkQuery"]>) {
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-cred-"));
    const onKey = new ScriptedProvider([{ text: "Done on the API key. Lesson: none." }], clock);
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault({ anthropic_subscription_token: oauth, anthropic_api_key: apiKey }),
      provider: new AcceptingCriticProvider(onKey),
      sdkQuery,
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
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
    return { rt, client, clock, onKey };
  }

  const addTask = (client: DaemonClient, projectId: string, title: string) =>
    client.createTask(projectId, {
      title,
      outcome: `${title} is written`,
      acceptanceCriteria: ["it is written"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
      specialist: "coder",
      riskTier: 0,
    });

  async function runToEnd(client: DaemonClient, projectId: string): Promise<string> {
    const agentId = (await client.agents())[0]?.id ?? "";
    const started = await client.startSession({ agentId, projectId });
    const sessionId = started.session?.id ?? "";
    await eventually(
      async () =>
        !["running", "paused", "planned"].includes((await client.session(sessionId)).status),
      "the session to end",
      async () => (await client.session(sessionId)).status,
      20_000,
    );
    return sessionId;
  }

  /** A model call of a task's run (the critic's reviews are not). */
  const workCalls = (onKey: ScriptedProvider) =>
    onKey.calls.filter((c) => !(c.tools ?? []).some((t) => t.name === "submit_review"));

  it("under the default 'Wait': the tasks wait (none on the API key), the screens say until when, and the start at the reset runs them", async () => {
    const sdkCalls: string[] = [];
    const { rt, client, clock, onKey } = await compose(claudeCode(sdkCalls, 1));
    try {
      // d1109-cred-screens (CS-2): the older row is gone from Settings; the one choice, at its
      // default, is "Which Claude does the work".
      expect((await client.settings()).some((s) => s.key === "human.mid_session_limit")).toBe(
        false,
      );
      expect((await client.credentialPolicy()).selected).toBe("subscription_then_wait");
      const project = await client.createProject({ name: "Waits", goal: "Two notes" });
      await addTask(client, project.id, "Write note A");
      await addTask(client, project.id, "Write note B");
      const sessionId = await runToEnd(client, project.id);
      const session = await client.session(sessionId);
      // 10:40 UTC is 11:40 in Zurich. One sentence, no failed task.
      expect(session.summary?.split("\n")[0]).toBe(
        // d1109-starts-engine S-10: the person's session goes on by itself at the reset.
        "Waits until 11:40 (your subscription's limit); then your session goes on.",
      );
      const tasks = await client.tasks(project.id);
      expect(tasks.map((t) => [t.status, t.display?.label])).toEqual([
        ["ready", "Waits until 11:40 (your subscription's limit)"],
        ["ready", "Waits until 11:40 (your subscription's limit)"],
      ]);
      // w8f-words-fake (W8h-ghwd-credfilter): the Status filter lists them under "Waiting for
      // Claude" (before: key "waiting", listed under "Waiting for a task").
      expect(tasks.map((t) => t.display?.key)).toEqual(["claude", "claude"]);
      // 'Wait': nothing moved onto the API key.
      expect(workCalls(onKey)).toHaveLength(0);
      expect(sdkCalls).toHaveLength(1);
      const order = await client.billingOrder();
      expect(order.sources.find((s) => s.kind === "subscription")).toMatchObject({
        usable: false,
        blocked: "resting",
        restingUntil: resetAt,
      });
      // No card: a limit asks nothing of the person.
      const me = await client.me();
      expect((await client.inbox(me.id)).requests.filter((r) => r.status === "open")).toEqual([]);
      // At the reset the scheduler starts the project's session by itself.
      clock.set(Date.parse("2026-03-05T10:41:00Z"));
      await rt.scheduler.tick();
      await eventually(
        async () => (await client.tasks(project.id)).every((t) => t.status === "done"),
        "the tasks the reset's session ran",
        async () => (await client.tasks(project.id)).map((t) => t.status).join(", "),
        20_000,
      );
      expect(workCalls(onKey)).toHaveLength(0);
      const sessions = await client.sessions({ projectId: project.id });
      expect(sessions.map((s) => s.trigger).sort()).toEqual(["budget_reset", "manual"]);
    } finally {
      await rt.close();
    }
  }, 120_000);

  // d1109-starts-engine S-10 (ADR 0118): the routes the Sessions page and the Start dialog use for
  // the person's session that waits to go on after its credential.
  it("S-10: the person's session that waited goes on once at the reset unless Cancel (POST /projects/:id/continuation/cancel) dropped it", async () => {
    const sdkCalls: string[] = [];
    const { rt, client, clock } = await compose(claudeCode(sdkCalls, 1));
    try {
      const project = await client.createProject({ name: "Goes on", goal: "A note" });
      await addTask(client, project.id, "Write note A");
      // Nothing waits yet: the route says so, as the fake does.
      expect(await client.cancelContinuation(project.id)).toEqual({
        cancelled: false,
        sentence: "Nothing waits to go on for this project.",
      });
      const sessionId = await runToEnd(client, project.id);
      expect((await client.session(sessionId)).summary?.split("\n")[0]).toBe(
        "Waits until 11:40 (your subscription's limit); then your session goes on.",
      );
      // One wait per project: Start while it waits starts nothing and says when it goes on.
      const agentId = (await client.agents())[0]?.id ?? "";
      const again = await client.startSession({ agentId, projectId: project.id }).then(
        () => null,
        (e: unknown) => e,
      );
      expect(again).toBeInstanceOf(ApiError);
      expect((again as ApiError).message).toBe("Your session of 09:00 goes on by itself at 11:40.");
      // l4-starts-carried (L4g-left-4): the project's card says its own start waits, so the
      // header offers no Start session that would only meet this 409.
      expect((await client.project(project.id)).startWait).toBe("goes_on");
      expect(await client.cancelContinuation(project.id)).toEqual({
        cancelled: true,
        sentence: "Cancelled: nothing goes on by itself; its tasks run at your next Start.",
      });
      expect((await client.project(project.id)).startWait ?? null).toBeNull();
      clock.set(Date.parse("2026-03-05T10:41:00Z"));
      await rt.scheduler.tick();
      await rt.scheduler.tick();
      expect((await client.sessions({ projectId: project.id })).map((s) => s.trigger)).toEqual([
        "manual",
      ]);
      expect((await client.tasks(project.id)).map((t) => t.status)).toEqual(["ready"]);
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("S-10: Continue on an ended session (POST /sessions with continues) goes on with the rest of its budget, and is refused in words when none is left", async () => {
    const { rt, client } = await compose(claudeCode([], 0));
    try {
      const project = await client.createProject({ name: "Continue", goal: "Two notes" });
      await addTask(client, project.id, "Write note A");
      const first = await runToEnd(client, project.id);
      const row = await rt.store.session.mustGet(first);
      const agentId = (await client.agents())[0]?.id ?? "";
      // Its own work is done: another task that is ready is not that session's (ADR 0131), and
      // the refusal says so (before: "Nothing can run: no task is ready.").
      await addTask(client, project.id, "Write note B");
      const nothing = await client
        .startSession({ agentId, projectId: project.id, continues: first })
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect((nothing as ApiError).message).toBe(
        'Nothing of that session is left to run. "Write note B" is ready for a new session.',
      );
      // Redone, it is that session's own work again.
      const [note] = (await client.tasks(project.id)).filter((t) => t.title === "Write note A");
      await rt.store.task.reopen(note?.id ?? "", note?.version ?? 0, "ready", "again", {
        humanId: rt.human.id,
      });
      const started = await client.startSession({
        agentId,
        projectId: project.id,
        continues: first,
      });
      expect(started.result).toBe("started");
      const second = started.session?.id ?? "";
      await eventually(
        async () =>
          !["running", "paused", "planned"].includes((await client.session(second)).status),
        "the continued session to end",
        async () => (await client.session(second)).status,
        20_000,
      );
      const after = await rt.store.session.mustGet(second);
      // A01: the rest of its budget is the amount set less the amount its ledger booked.
      const bookedFirst = (await rt.store.costLedger.sum({ sessionId: first })).usd_micro;
      const capUsd = row.budget_cap_usd_micro ?? 0;
      expect(capUsd).toBeGreaterThan(0);
      const leftUsd = capUsd - bookedFirst;
      expect(after.budget_cap_usd_micro).toBe(leftUsd);
      expect((after.plan as { startedBy?: unknown }).startedBy).toMatchObject({
        by: "person",
        continues: first,
      });
      // A session that used its whole budget has nothing to go on with: its ledger booked the
      // rest of its amount (A01: what is left is read from the amount booked, as its Update says it).
      await rt.store.session.patch(first, { spent_usd_micro: row.budget_cap_usd_micro });
      await rt.store.costLedger.record({
        human_id: rt.human.id,
        project_id: project.id,
        session_id: first,
        kind: "api",
        usd_micro: capUsd - bookedFirst,
        model: "fake",
      } as never);
      const refused = await client
        .startSession({ agentId, projectId: project.id, continues: first })
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect((refused as ApiError).message).toBe(
        "That session used its whole budget: start a new one to go on.",
      );
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("Settings' 'Use the other one' is stored after a yes, and the stopped task goes on at once on the API key", async () => {
    const { rt, client } = await compose(claudeCode([], 99));
    try {
      // What the Settings dialog sends; moving plan-limit work onto money asks a yes first.
      const asked = await client.executeCommands({
        commands: [
          { name: "settings.set", params: { key: "mid_session_limit", value: "use_other" } },
        ],
        wordsUsed:
          "Settings: When my first choice runs out mid-session to Use the other one at once (may cost money)",
        source: "ui",
      });
      expect(asked.status, JSON.stringify(asked)).toBe("pending");
      const yes = await client.confirmCommand(asked.pendingId ?? "", { answer: "yes" });
      expect(yes.status, JSON.stringify(yes)).toBe("done");
      // d1109-cred-screens: the older key, stored before a preset is, reads as its preset.
      expect((await client.credentialPolicy()).selected).toBe("subscription_then_key");
      const project = await client.createProject({ name: "Other", goal: "A note" });
      await addTask(client, project.id, "Write the note");
      const sessionId = await runToEnd(client, project.id);
      expect((await client.tasks(project.id)).map((t) => t.status)).toEqual(["done"]);
      // C5-left-1 (d1109-cred-screens, CE-11): the switch's line, once, from the run that goes
      // on (before: 'Your Claude subscription reached its usage limit; "Write the note"
      // continues on your API key now.').
      const events = await client.sessionEvents(sessionId);
      const switched = events
        .filter((e) => e.audience !== "detail")
        .map((e) => e.text)
        .filter((l) => l.includes("goes on with your API key"));
      expect(switched).toHaveLength(1);
      expect(switched[0]).toMatch(
        /^"Write the note" goes on with your API key from where it stopped: your subscription is at its limit until \d\d:\d\d\.$/,
      );
      expect(events.some((e) => e.text.includes("continues on your API key now"))).toBe(false);
    } finally {
      await rt.close();
    }
  }, 120_000);

  /** Claude Code refusing the sign-in (an expired token's 401) on every turn. */
  const refusedSignIn =
    (calls: string[]): NonNullable<ComposeOptions["sdkQuery"]> =>
    ({ prompt }) => {
      calls.push(prompt);
      return (async function* () {
        yield { type: "system", subtype: "init", session_id: "sdk" };
        yield {
          type: "result",
          subtype: "error_during_execution",
          is_error: true,
          result: 'API Error: 401 {"type":"error","error":{"type":"authentication_error"}}',
        };
      })();
    };

  it("a refused Claude sign-in under the default 'Wait': the task waits for a new sign-in (nothing on the API key); under 'use the other one' the card says the API key costs money (U-078)", async () => {
    const sdkCalls: string[] = [];
    const { rt, client, onKey } = await compose(refusedSignIn(sdkCalls));
    try {
      const project = await client.createProject({ name: "Sign-in", goal: "A note" });
      await addTask(client, project.id, "Write the note");
      const sessionId = await runToEnd(client, project.id);
      // Before: '"Write the note" continues on your API key now.' (money under 'Wait').
      // S-10: the person's session goes on once a new sign-in is saved.
      expect((await client.session(sessionId)).summary?.split("\n")[0]).toBe(
        "Waits for a new Claude sign-in: save one in Settings; then your session goes on.",
      );
      expect((await client.tasks(project.id)).map((t) => [t.status, t.display?.label])).toEqual([
        ["ready", "Waits for a new Claude sign-in"],
      ]);
      expect(workCalls(onKey)).toHaveLength(0);
      const me = await client.me();
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.status === "open" && r.title === "Anthropic refused your Claude sign-in",
      );
      expect(card?.body).toBe(
        "The sign-in has expired or was signed out. Save a new one in Settings; until then the work waits.",
      );
      // "Use the other one", as Settings sends it (a yes): the card says where the tasks go on,
      // and what it costs, and the next session runs the task on the API key.
      const asked = await client.executeCommands({
        commands: [
          { name: "settings.set", params: { key: "mid_session_limit", value: "use_other" } },
        ],
        wordsUsed:
          "Settings: When my first choice runs out mid-session to Use the other one at once (may cost money)",
        source: "ui",
      });
      await client.confirmCommand(asked.pendingId ?? "", { answer: "yes" });
      const moved = (await client.inbox(me.id)).requests.find((r) => r.id === card?.id);
      expect(moved?.body).toBe(
        "The sign-in has expired or was signed out. Save a new one in Settings; until then your API key does the work, at a cost per use.",
      );
      // d1109-starts-engine S-10: the API key can serve the work now, so the person's session
      // that waited for a new sign-in goes on by itself (once), on the API key.
      await rt.scheduler.tick();
      await eventually(
        async () => (await client.tasks(project.id)).every((t) => t.status === "done"),
        "the person's session to go on and finish the task",
        async () => (await client.tasks(project.id)).map((t) => t.status).join(", "),
        20_000,
      );
      const sessions = await client.sessions({ projectId: project.id });
      expect(sessions.map((s) => s.trigger).sort()).toEqual(["budget_reset", "manual"]);
      expect(workCalls(onKey).length).toBeGreaterThan(0);
    } finally {
      await rt.close();
    }
  }, 120_000);

  it("a refused API key: one card with where to save a new one, planning and tasks wait (none failed), Settings says Refused, and the key saved in the setup assistant starts both by itself", async () => {
    // As `fr daemon` composes it, with no injected provider: the routed provider over the
    // vault's key calls the Messages API stand-in, which answers a key holding "refused" with
    // 401; the bench's role-player is the model behind it once a key serves.
    const refused = ["sk-ant-api03-", "refused", "7".repeat(40)].join(""); // not-a-secret
    const good = ["sk-ant-api03-", "good", "6".repeat(40)].join(""); // not-a-secret
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-refused-"));
    const model = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0" },
        new ModelCallLog({ file: join(home, "model-calls.jsonl") }),
      ),
    );
    const standIn = messagesApiStandIn({
      model,
      clock,
      answerFor: keyRule({ refuse: ["refused"] }),
    });
    // w8h-start-tests (W8f-left-35): the planning call that meets the refusal is held at the API
    // until the person's Start on Notes is pressed, so that Start goes through POST /sessions.
    const gate = firstCallGate();
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault({ anthropic_api_key: refused }),
      fetchImpl: gatedFetch(
        standInFetch(standIn, {
          fallback: async () => new Response("not here", { status: 404 }),
        }),
        gate,
      ),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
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
    const calls = () => standIn.requests.filter((r) => r.path === "/v1/messages");
    try {
      const me = await client.me();
      // New project with a brief (the dialog's body): planning meets the refusal and waits.
      const planned = await client.createProject({
        name: "Quotes",
        goal: goalFromBrief("A page that shows a random quote."),
        brief: "A page that shows a random quote.",
        intake: true,
      });
      // A project with two tasks, and the person's Start on it through POST /sessions, pressed
      // while the planning call is at the API (the refusal not known yet): it waits behind the
      // planning call, which holds the agent; its session then meets the key's mark, not the API.
      // Before (W8f-left-35): the start came from rt.scheduler.requestStart, an internal path.
      await gate.reached;
      const notes = await client.createProject({ name: "Notes", goal: "Two notes" });
      await addTask(client, notes.id, "Write note A");
      await addTask(client, notes.id, "Write note B");
      const agentId = (await client.agents())[0]?.id ?? "";
      const pressed = await client.startSession({ agentId, projectId: notes.id });
      expect(pressed).toMatchObject({ result: "queued", session: null });
      gate.release();
      await eventually(
        async () => (await client.intakeStatus(planned.id)).state === "waiting",
        "the planning to wait for a new key",
        async () => JSON.stringify(await client.intakeStatus(planned.id)),
        20_000,
      );
      // The hold ended; the start that waited begins at the scheduler's next tick (this world
      // composes without the daemon's services, so the case runs the tick the daemon runs).
      await rt.scheduler.tick();
      const plan = await client.intakeStatus(planned.id);
      expect(plan.error).toBeNull();
      expect(plan.wait).toMatchObject({
        reason: "refused",
        text: "Planning waits for a new API key: save one in Settings.",
        save: { label: "Save a new key", to: "/setup" },
      });
      expect((await client.project(planned.id)).statusLine).toEqual({
        kind: "waiting",
        text: "Planning waits for a new API key",
        action: { kind: "link", label: "Save a new key", to: "/setup" },
      });
      // The Start dialog names the wait with the same link, never "add a task".
      expect((await client.startCheck(planned.id)).blocked).toEqual({
        kind: "nothing_runnable",
        sentence: "Nothing can run yet. Planning waits for a new API key: save one in Settings.",
        action: { kind: "link", label: "Save a new key", to: "/setup" },
      });

      // Notes' session meets the mark, not the API, and ends on one sentence; the rows wait,
      // none failed.
      await eventually(
        async () =>
          (await client.sessions({ projectId: notes.id })).some(
            (s) => !["running", "paused", "planned"].includes(s.status),
          ),
        "the session that met the refusal to end (20 s)",
        async () => JSON.stringify(await client.sessions({ projectId: notes.id })),
        20_000,
      );
      const sessionId = (await client.sessions({ projectId: notes.id }))[0]?.id ?? "";
      // S-10: the person's session goes on once a new key is saved.
      expect((await client.session(sessionId)).summary?.split("\n")[0]).toBe(
        "Waits for a new API key: save one in Settings; then your session goes on.",
      );
      expect((await client.tasks(notes.id)).map((t) => [t.status, t.display?.label])).toEqual([
        ["ready", "Waits for a new API key"],
        ["ready", "Waits for a new API key"],
      ]);
      expect((await client.project(notes.id)).statusLine).toEqual({
        kind: "waiting",
        // d1109-run-visible (V-3): the person's session that waits for the key goes on once
        // one is saved, and the line says so (it read "Waiting for a new API key: 2 tasks").
        text: "Waiting for a new API key, then it goes on",
        action: { kind: "link", label: "Save a new key", to: "/setup" },
      });
      // One request reached Anthropic, and was refused.
      expect(calls().map((c) => c.status)).toEqual([401]);
      // l4-starts-carried (L4d-left-2): with the refusal known, a person's Start through the API
      // is refused in words (the Start dialog's sentence).
      const refusedStart = await client.startSession({ agentId, projectId: notes.id }).then(
        () => null,
        (e: unknown) => e,
      );
      expect((refusedStart as ApiError).message).toBe(
        "Nothing can run until you save a new API key in Settings.",
      );

      // The Inbox: exactly one card, with nothing to answer and the link to the setup assistant.
      const open = (await client.inbox(me.id)).requests.filter((r) => r.status === "open");
      expect(open.map((r) => r.title)).toEqual(["Anthropic refused your API key"]);
      expect(open[0]?.choices ?? []).toEqual([]);
      expect(open[0]?.links?.map((l) => [l.label, l.to])).toEqual([["Save a new key", "/setup"]]);
      // Settings -> Claude: which to use first.
      expect((await client.billingOrder()).sources.map((s) => [s.kind, s.blocked])).toEqual([
        ["api_key", "refused"],
      ]);

      // The setup assistant saves a new key: the mark and the card go, the tasks' session starts
      // by itself, and the plan is drafted on the next tick (a planning call would hold the
      // agent's one session while the tasks' start is made).
      const saved = await client.setupAnthropic(good);
      expect(saved.ok).toBe(true);
      expect((await client.billingOrder()).sources.map((s) => s.blocked)).toEqual([null]);
      const answered = (await client.inbox(me.id)).requests.find(
        (r) => r.title === "Anthropic refused your API key",
      );
      expect(answered?.status).not.toBe("open");
      expect(answered?.outcome).toBe("A new one is saved; the work that waited for it goes on.");
      await eventually(
        async () => (await client.tasks(notes.id)).every((t) => t.status === "done"),
        "the tasks that waited to finish",
        async () => (await client.tasks(notes.id)).map((t) => t.status).join(", "),
        30_000,
      );
      expect((await client.sessions({ projectId: notes.id })).map((s) => s.trigger).sort()).toEqual(
        ["budget_reset", "manual"],
      );
      await rt.scheduler.tick();
      await eventually(
        async () => (await client.intakeStatus(planned.id)).state === "pending",
        "the plan to be drafted after the new key",
        async () => JSON.stringify(await client.intakeStatus(planned.id)),
        30_000,
      );
      expect((await client.project(planned.id)).statusLine?.text).toBe(
        "Waiting for you: approve the plan",
      );
      // Every call after the refusal went with the new key, and none was refused.
      expect(
        calls()
          .slice(1)
          .every((c) => c.status === 200),
      ).toBe(true);
    } finally {
      await rt.close();
    }
  }, 120_000);
});

describe("the UI client against the real daemon: research searches the web on the API key ('web-search')", () => {
  // The owner's decision of 2026-11-02 (Q5): Anthropic's web search on the API key, capped per
  // task, sourced only once a page was opened. As `fr daemon --provider bench-api` composes it:
  // no injected provider, the routed provider over the vault's key calls the Messages API
  // stand-in, which plays Anthropic's server (searches, sealed results it checks come back byte
  // for byte) with the bench's role-player behind it; the pages are this computer's test server,
  // on the project's site list. Before, the researcher's tools had no search, its brief said
  // "Web search is not available on this run" and it read only the addresses the brief named.
  const key = ["sk-ant-api03-", "search", "8".repeat(40)].join(""); // not-a-secret
  let server: Server;
  let base = "";
  const hits: string[] = [];
  const PAGES: Record<string, [string, string]> = {
    "/hosts/alpha": ["Alpha Pages free tier", "Alpha Pages gives 100 GB of bandwidth a month."],
    "/hosts/beta": ["Beta Static free plan", "Beta Static allows 3 sites and 10 GB of storage."],
    "/hosts/gamma": ["Gamma Host pricing", "Gamma Host builds 300 minutes a month for free."],
  };
  beforeAll(async () => {
    server = createServer((req, res) => {
      hits.push(`${req.method} ${req.url}`);
      const page = PAGES[(req.url ?? "/").split("?")[0] ?? ""];
      res.writeHead(page ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
      res.end(
        page
          ? `<!doctype html><html><head><title>${page[0]}</title></head><body><main><h1>${page[0]}</h1><p>${page[1]}</p></main></body></html>`
          : "not found",
      );
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    server?.closeAllConnections();
    await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  });

  it("a researcher task searches, opens two of the three results, writes its notes citing only those, and the review is told which it never opened", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-search-"));
    const results = Object.entries(PAGES).map(([path, [title]]) => `${base}${path}|${title}`);
    const callLog = join(home, "model-calls.jsonl");
    const model = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0", FORERUNNER_BENCH_SEARCH_RESULTS: results.join(",") },
        new ModelCallLog({ file: callLog }),
      ),
    );
    const criticCalls: ModelRequest[] = [];
    const stream = model.stream.bind(model);
    model.stream = (req) => {
      if (detectRole(req).role === "critic")
        criticCalls.push({ ...req, messages: structuredClone(req.messages) });
      return stream(req);
    };
    const standIn = messagesApiStandIn({ model, clock: new SystemClock(), search: {} });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      // As `fr daemon --provider bench-api` composes it: the pages are on 127.0.0.1.
      webReadLoopback: true,
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock: new ShiftedClock("2026-03-05T08:00:00Z"),
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault({ anthropic_api_key: key }),
      fetchImpl: standInFetch(standIn, {
        fallback: async () => new Response("not here", { status: 404 }),
      }),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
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
    try {
      // Settings' "What each can do here": the API key searches the web now.
      const models = await client.modelSettings();
      expect(models.credentials?.rows.find((r) => r.need === "webSearch")?.cells[0]?.words).toBe(
        "Yes",
      );
      const project = await client.createProject({ name: "Hosts", goal: "Pick a host" });
      // The pages are on this computer (the bench's loopback seam reads them); the block list
      // holds a "*." entry, which web search takes as the bare domain.
      const row = await rt.store.project.mustGet(project.id);
      await client.updateProjectSettings(project.id, {
        version: row.version,
        settings: { browser: { blockedDomains: ["*.example.org"] } },
      });
      const task = await client.createTask(project.id, {
        title: "Compare the free tiers of static site hosts",
        outcome: "research/hosts.md compares the free tiers of static site hosts, with sources",
        acceptanceCriteria: ["research/hosts.md names each host and the source of each figure"],
        priority: "medium",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 0,
        specialist: "researcher",
        riskTier: 1,
      });
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await eventually(
        async () =>
          !["running", "paused", "planned"].includes((await client.session(sessionId)).status),
        "the session to end",
        async () =>
          `${(await client.session(sessionId)).status}; ${(await client.tasks(project.id)).map((t) => t.status).join(", ")}`,
        30_000,
      );
      expect(standIn.refusals).toEqual([]);
      const done = await client.task(task.id);
      expect(done.task.status).toBe("done");
      // The API saw the server tool with max_uses of at most 10 and the block list in the
      // server's form, and got the search's blocks back unchanged on the next request.
      const asked = standIn.requests.filter((r) => r.webSearch);
      expect(asked.length).toBeGreaterThan(0);
      for (const r of asked) {
        expect(Number(r.webSearch?.max_uses)).toBeGreaterThan(0);
        expect(Number(r.webSearch?.max_uses)).toBeLessThanOrEqual(10);
        expect(r.webSearch?.blocked_domains).toEqual(["example.org"]);
      }
      expect(standIn.requests.some((r) => (r.serverBlocksBack ?? 0) >= 2)).toBe(true);
      expect(standIn.searches.map((s) => s.urls.length)).toEqual([3]);
      // It opened the first two results, never the third.
      expect(hits).toEqual(["GET /hosts/alpha", "GET /hosts/beta"]);
      // Its notes cite only the pages it opened.
      const file = await client.projectFile(project.id, "research/hosts.md");
      expect(file.content).toContain(`${base}/hosts/alpha`);
      expect(file.content).toContain(`${base}/hosts/beta`);
      expect(file.content).not.toContain(`${base}/hosts/gamma`);
      // The session's log: the search and the pages, one short line each.
      const lines = (await client.sessionEvents(sessionId)).map((e) => e.text);
      expect(lines).toContain("searched the web for compare the free tiers of static site hosts");
      expect(lines).toContain(`read the web page ${new URL(base).host}/hosts/alpha`);
      // Offering search leaves the run's wrap-up line where it is (review of 'web-search': ten
      // searches' worst case had moved it to $0.96, a reserve of $1.54).
      expect(lines).toContain(
        "This run may spend $2.50: before a step that could take it past $2.00 it is told to wrap up, keeping at least $0.50 to finish.",
      );
      expect(lines.some((l) => l?.startsWith("Told the researcher to wrap up"))).toBe(false);
      // The run's cost holds the search's $0.01, and its row counts the task's searches.
      const work = (await rt.store.run.forTask(task.id)).find((r) => r.specialist === "researcher");
      expect(work?.artifacts).toContainEqual({ webSearches: 1 });
      expect(work?.cost_usd_micro ?? 0).toBeGreaterThan(10_000);
      // The review is told which search result it never opened: no source.
      const shown = criticCalls.map((c) => JSON.stringify(c.messages)).join("\n");
      expect(shown).toContain(`web search result, page not opened: ${base}/hosts/gamma`);
      expect(shown).toContain("is not sourced");
      expect(shown).toContain(`### web page ${base}/hosts/alpha`);
      // The model-call log shows the server tool, the blocks sent back and the search count.
      const logged = readFileSync(callLog, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as Record<string, unknown>);
      const searched = logged.find(
        (l) => (l.reply as { searches?: unknown[] } | undefined)?.searches?.length,
      );
      expect(searched?.webSearch).toMatchObject({ blockedDomains: ["example.org"] });
      expect(
        (searched?.reply as { usage?: { server_tool_use?: unknown } } | undefined)?.usage
          ?.server_tool_use,
      ).toEqual({ web_search_requests: 1 });
    } finally {
      await rt.close();
    }
  }, 120_000);
});

/**
 * leftovers7-web (wave 14): the Start check while every ready task's credential waits
 * (R-startcred). The client's `startCheck` against the real daemon, as the Start dialog reads it.
 */
describe("leftovers7-web: the Start check names a credential wait (R-startcred)", () => {
  it("with the only key refused and two ready tasks, start-check says they wait for a new key, with where to save one", async () => {
    const refused = ["sk-ant-api03-", "refused", "8".repeat(40)].join(""); // not-a-secret
    const clock = new SimulatedClock("2026-11-08T08:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-startcred-"));
    const model = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0" },
        new ModelCallLog({ file: join(home, "model-calls.jsonl") }),
      ),
    );
    const standIn = messagesApiStandIn({
      model,
      clock,
      answerFor: keyRule({ refuse: ["refused"] }),
    });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault({ anthropic_api_key: refused }),
      fetchImpl: standInFetch(standIn, {
        fallback: async () => new Response("not here", { status: 404 }),
      }),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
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
    try {
      const notes = await client.createProject({ name: "Notes", goal: "Two notes" });
      for (const title of ["Write note A", "Write note B"])
        await client.createTask(notes.id, {
          title,
          outcome: `${title} is written`,
          acceptanceCriteria: ["it is written"],
          priority: "medium",
          status: "ready",
          dependsOn: [],
          budgetUsdMicro: 0,
          specialist: "coder",
          riskTier: 0,
        });
      // Before any session: the key is not marked yet, so the check cannot know (it says what
      // the session runs). One session meets the refusal; from then on the check says so.
      const agentId = (await client.agents())[0]?.id ?? "";
      const first = await client.startSession({ agentId, projectId: notes.id });
      const sessionId = first.session?.id ?? "";
      await eventually(
        async () =>
          !["running", "paused", "planned"].includes((await client.session(sessionId)).status),
        "the session to end",
        async () => (await client.session(sessionId)).status,
        20_000,
      );
      const check = await client.startCheck(notes.id);
      // Before: blocked null, the dialog said 'This session runs "Write note A" ...'.
      expect(check.blocked).toEqual({
        kind: "nothing_runnable",
        // W15-78 (before: "Nothing can run yet. Waits for a new API key: save one in Settings.").
        sentence: "Nothing can run until you save a new API key in Settings.",
        action: { kind: "link", label: "Save a new key", to: "/setup" },
        // d1109-starts-engine S-10: the person's session waits to go on; Cancel the wait is offered.
        kept: true,
      });
      // R-runsonrefused: New task's line (and the plan card's) says the wait, never "Runs on
      // your API key" for a key Anthropic refused.
      const settings = await client.modelSettings(undefined, notes.id);
      for (const name of ["coder", "researcher"]) {
        const runsOn = settings.specialists.find((s) => s.name === name)?.runsOn;
        expect(runsOn, name).toEqual({
          kind: "api_key",
          line: "Waits for a new API key: save one in Settings.",
        });
      }
      // The rows say the same, and the wait is kept, so a new key starts the work by itself.
      expect((await client.tasks(notes.id)).map((t) => t.display?.label)).toEqual([
        "Waits for a new API key",
        "Waits for a new API key",
      ]);
    } finally {
      await rt.close();
    }
  }, 120_000);
});

/**
 * leftovers7-web (wave 14): GET /inbox asks the credential chooser once per request for what does
 * not change between a plan card's tasks (R-inboxperf): before, every task of every open plan card
 * asked the vault for every source on every poll (slow on an OS keyring).
 */
describe("leftovers7-web: the Inbox reads the credentials once per request (R-inboxperf)", () => {
  it("a plan card with five tasks: GET /inbox asks the vault at most once per source", async () => {
    const key = ["sk-ant-api03-", "inboxperf", "1".repeat(40)].join(""); // not-a-secret
    const oauth = ["sk-ant-oat01-", "inboxperf", "2".repeat(40)].join(""); // not-a-secret
    let asked = 0;
    class CountingVault extends MemoryVault {
      override async has(name: string): Promise<boolean> {
        asked++;
        return super.has(name);
      }
    }
    const { rt, client } = await composeWithRolePlayer(
      {},
      { vault: new CountingVault({ anthropic_api_key: key, anthropic_oauth_token: oauth }) },
    );
    try {
      const project = await client.createProject({ name: "Five", goal: "Five pages" });
      const me = await client.me();
      const tasks = [1, 2, 3, 4, 5].map((n) => ({
        key: `p${n}`,
        title: `Build page ${n}`,
        outcome: `page${n}.html`,
        acceptanceCriteria: [],
        specialist: "coder",
      }));
      await rt.store.humanRequest.insert({
        human_id: me.id,
        project_id: project.id,
        task_id: null,
        session_id: null,
        kind: "approval",
        why: 'Intake for "Five": 5 tasks.',
        steps: [],
        options: ["approve", "reject"],
        blocking: true,
        risk: "medium",
        change_card: {
          key: `intake:${project.id}`,
          project_id: project.id,
          proposal: {
            plan: { reason: "planned", milestones: [], tasks },
            docs: {},
            firstSession: { summary: "", items: [] },
          },
        },
        status: "open",
        answer: null,
      } as never);
      const sources = (await rt.store.billingSource.list({} as never, { limit: 10 })).filter(
        (s) => s.credential_ref,
      ).length;
      asked = 0;
      const card = (await client.inbox(me.id)).requests.find((r) => r.projectId === project.id);
      // The person still sees where each task runs.
      expect(card?.planTasks).toHaveLength(5);
      expect(card?.planTasks?.every((t) => t.runsOn !== undefined)).toBe(true);
      // Before: 5 tasks x every source.
      expect(asked).toBeLessThanOrEqual(sources);
    } finally {
      await rt.close();
    }
  }, 120_000);
});

/**
 * leftovers7-tailrun (wave 13): the run-side leftovers of waves 12 and 14, through the UI's client
 * against the real daemon.
 */
describe("leftovers7-tailrun, wave 13", () => {
  it("TR-2: looking at the Start check while the only key rests records nothing; Start keeps the wait and that work starts at the reset (d1109-starts-engine S-10: the Start itself is kept, 'Start at 09:30')", async () => {
    const key = ["sk-ant-api03-", "tailrun", "5".repeat(40)].join(""); // not-a-secret
    const clock = new SimulatedClock("2026-11-09T08:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-tailrun-"));
    const model = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0" },
        new ModelCallLog({ file: join(home, "model-calls.jsonl") }),
      ),
    );
    const standIn = messagesApiStandIn({ model, clock, answerFor: keyRule({}) });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault({ anthropic_api_key: key }),
      fetchImpl: standInFetch(standIn, {
        fallback: async () => new Response("not here", { status: 404 }),
      }),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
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
    const waitsOnKey = async () => {
      const src = (await rt.store.billingSource.list({} as never, { limit: 20 })).find(
        (s) => s.kind === "api_key",
      );
      const list = Array.isArray(src?.limits.waiting) ? src.limits.waiting : [];
      return (list as { projectId: string }[]).map((w) => w.projectId);
    };
    try {
      const projects = [];
      for (const name of ["Looked", "Started"]) {
        const p = await client.createProject({ name, goal: `${name} notes` });
        await client.createTask(p.id, {
          title: `Write the ${name} note`,
          outcome: "The note is written",
          acceptanceCriteria: ["it is written"],
          priority: "medium",
          status: "ready",
          dependsOn: [],
          budgetUsdMicro: 0,
          specialist: "coder",
          riskTier: 0,
        });
        projects.push(p);
      }
      const [looked, started] = projects as [(typeof projects)[0], (typeof projects)[0]];
      // The only key rests until 08:30 UTC (09:30 in Zurich): another session met its limit.
      const src = (await rt.store.billingSource.list({} as never, { limit: 20 })).find(
        (s) => s.kind === "api_key",
      );
      if (!src) throw new Error("no api_key source");
      await rt.store.billingSource.patch(src.id, {
        limits: { ...src.limits, restingUntil: "2026-11-09T08:30:00Z" },
      });
      // The Start dialog opens on both projects and closes again.
      for (const p of [looked, started]) {
        const check = await client.startCheck(p.id);
        // No wait is kept yet, so the line says what Start does, and Start stays pressable.
        expect(check.blocked).toEqual({
          kind: "nothing_runnable",
          // W15-65 (before: "... Press Start and it runs then.").
          sentence:
            "Nothing can run until 09:30 (your API key's limit). Press Start at 09:30 and the work starts then.",
          action: null,
          startable: true,
          // S-10: the Start button says when its start runs.
          startLabel: "Start at 09:30",
        });
      }
      // Looking recorded nothing (before: both projects' waits were kept on the key).
      expect(await waitsOnKey()).toEqual([]);
      // Start on one of them, as the dialog sends it: d1109-starts-engine S-10 (ADR 0118), the
      // Start is kept for the reset; no session runs now (before: one ran only to meet the wait).
      const agentId = (await client.agents())[0]?.id ?? "";
      const first = await client.startSession({ agentId, projectId: started.id });
      expect(first).toMatchObject({
        result: "kept",
        session: null,
        sentence: "A session of Started starts at 09:30.",
      });
      expect(await rt.store.session.list({ project_id: started.id } as never)).toEqual([]);
      expect(await waitsOnKey()).toEqual([started.id]);
      // The project's status says when it starts.
      // d1109-run-visible (V-3): said with Cancel on the project's line (it read "...: 1 task").
      expect((await client.project(started.id)).statusLine?.text).toBe(
        "Starts at 09:30 (your API key's limit)",
      );
      // From then on its check says when the kept Start starts (true now), with Start off.
      expect((await client.startCheck(started.id)).blocked).toEqual({
        kind: "nothing_runnable",
        // W15-78 (before: "Nothing can run yet. Waits until 09:30 (...) and starts by itself.");
        // l4-cred-screens (L4-creds-26, C6L-8): a kept person Start is no session yet, so it
        // reads when it starts (before: "...; then your session goes on.").
        sentence: "Starts at 09:30 (your API key's limit).",
        action: null,
        // The person's Start is kept: the dialog offers Cancel the wait.
        kept: true,
      });
      // At the reset: the work Start waited for starts by itself; the project only looked at
      // does not (before: both started).
      clock.set(Date.parse("2026-11-09T08:31:00Z"));
      expect(await rt.billing.waits.wake()).toBe(1);
      const triggers = async (projectId: string) =>
        (await rt.store.session.list({ project_id: projectId } as never, { limit: 10 })).map(
          (s) => s.trigger,
        );
      await eventually(
        async () => (await triggers(started.id)).includes("budget_reset"),
        "the session started at the reset",
        async () => (await triggers(started.id)).join(", "),
        15_000,
      );
      // One session, at the reset, the person's own start (S-10).
      expect(await triggers(started.id)).toEqual(["budget_reset"]);
      const [reset] = await rt.store.session.list({ project_id: started.id } as never);
      expect((reset?.plan as { startedBy?: unknown } | null)?.startedBy).toEqual({ by: "person" });
      expect(await triggers(looked.id)).toEqual([]);
    } finally {
      await rt.kill.stop("all", "test over", { by: "you", freeze: false }).catch(() => undefined);
      await rt.close();
    }
  }, 120_000);

  it("TR-11: New task's runs-on line for words that need the owner's decision is the API key's, before Create", async () => {
    const key = ["sk-ant-api03-", "newtaskwords", "6".repeat(40)].join(""); // not-a-secret
    const oauth = ["sk-ant-oat01-", "newtaskwords", "7".repeat(40)].join(""); // not-a-secret
    const { rt, client } = await composeWithRolePlayer(
      {},
      {
        vault: new MemoryVault({
          [SECRET_NAMES.anthropic]: key,
          [SECRET_NAMES.anthropicOauth]: oauth,
        }),
      },
    );
    try {
      const project = await client.createProject({ name: "Hosting", goal: "A hosting page" });
      const coderLine = async (words?: { title?: string; outcome?: string; criteria?: string[] }) =>
        (await client.modelSettings(undefined, project.id, words)).specialists.find(
          (s) => s.name === "coder",
        )?.runsOn ?? null;
      // The specialist alone, or plain words: the subscription first, nothing to say.
      expect((await coderLine())?.line ?? null).toBeNull();
      expect(
        (await coderLine({ title: "Write the hosting page", outcome: "The page lists hosts" }))
          ?.line ?? null,
      ).toBeNull();
      // Words that need the owner's decision: only the API key can ask them while it works.
      // Before: the route took no words, so New task said nothing and the task ran on the key.
      expect(
        await coderLine({
          title: "Write the hosting page",
          outcome: "The page names the owner's choice of hosting",
        }),
      ).toEqual({
        kind: "api_key",
        line: "Runs on your API key: only it can ask you questions while it works here.",
      });
      // The criteria count too, one per line.
      expect(
        (
          await coderLine({
            title: "Write the hosting page",
            criteria: ["It is reachable", "It uses the owner's choice of host"],
          })
        )?.kind,
      ).toBe("api_key");
    } finally {
      await rt.close();
    }
  }, 120_000);
  it("TR-12: while a planning call holds the agent the Start check says so; a Start queues behind it", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const project = await client.createProject({ name: "Planned", goal: "Two notes" });
      await client.createTask(project.id, {
        title: "Write note A",
        outcome: "note A is written",
        acceptanceCriteria: ["it is written"],
        priority: "medium",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 0,
        specialist: "coder",
        riskTier: 0,
      });
      const agentId = (await client.agents())[0]?.id ?? "";
      const idle = await client.startCheck(project.id);
      expect([idle.busy, idle.planning]).toEqual([false, false]);
      // Another project's plan is being drafted (New project with a brief): it holds the agent.
      const release = rt.scheduler.hold(agentId);
      try {
        const check = await client.startCheck(project.id);
        // Before: busy false, so the dialog said "This session runs ..." as if it started now.
        expect(check.busy).toBe(true);
        expect(check.planning).toBe(true);
        expect(check.blocked).toBeNull();
        const started = await client.startSession({ agentId, projectId: project.id });
        expect(started.result).toBe("queued");
      } finally {
        release();
      }
      // The plan is drafted: the start that waited runs; nothing holds the agent any more.
      const after = await client.startCheck(project.id);
      expect(after.planning).toBe(false);
    } finally {
      await rt.kill.stop("all", "test over", { by: "you", freeze: false }).catch(() => undefined);
      await rt.close();
    }
  }, 120_000);
});

describe("polish-words, wave 13", () => {
  // The words the routes serve (design §5), read through the UI's own client against the real
  // daemon: the project's status line, the Tasks rows, the costs, the reviews, a session's end.
  let rt: RuntimeApp;
  let client: DaemonClient;
  let bench: BenchOptions;

  beforeAll(async () => {
    ({ rt, client, bench } = await composeWithRolePlayer({}));
  }, 60_000);
  afterAll(async () => {
    await rt?.close();
  });

  const seedTask = (
    projectId: string,
    title: string,
    over: Record<string, unknown> = {},
  ): Promise<{ id: string; version: number }> =>
    rt.store.task.insert({
      project_id: projectId,
      title,
      outcome: `${title} is done`,
      acceptance_criteria: ["it is done"],
      risk_tier: 1,
      status: "done",
      priority: 5,
      depends_on: [],
      budget_usd_micro: 1,
      est_cost_usd_micro: 1,
      actual_cost_usd_micro: 0,
      attempt: 0,
      reason: "seed",
      ...over,
    } as never) as never;

  const card = async (
    projectId: string,
    taskId: string,
    changeCard: Record<string, unknown>,
    options: string[],
  ) => {
    const me = await client.me();
    return rt.store.humanRequest.insert({
      human_id: me.id,
      project_id: projectId,
      task_id: taskId,
      session_id: null,
      kind: "approval",
      why: "seed",
      steps: [],
      options,
      blocking: true,
      risk: "medium",
      change_card: changeCard,
      author_agent: rt.agent.id,
    } as never);
  };

  it("a finished folder project's line is 'Done: all N tasks.' with no path; Open your files opens Files (later #53, #54)", async () => {
    const project = await client.createProject({ name: "Notes", goal: "A notes page" });
    await seedTask(project.id, "Write the notes in notes.md");
    await seedTask(project.id, "Check the notes");
    const line = (await client.project(project.id)).statusLine;
    expect(line?.text).toBe("Done: all 2 tasks.");
    expect(line?.text.length).toBeLessThanOrEqual(80);
    expect(line?.text).not.toContain(project.id);
    expect(line?.action).toEqual({
      kind: "link",
      label: "Open your files",
      to: `/projects/${project.id}/files`,
    });
    // The Overview keeps the path (FolderPath reads `folder`).
    expect((await client.project(project.id)).folder).toContain(project.id);
  });

  it("a finished repository project says how many pull requests wait for the Merge and how many were taken out (C-58)", async () => {
    const project = await client.createProject({ name: "Guides", goal: "Two guides" });
    await rt.store.project.patch(project.id, { repos: ["o/guides"] } as never);
    const agentId = rt.agent.id;
    for (const [i, title] of ["Write the guide", "Write the notes"].entries()) {
      const url = `https://github.com/o/guides/pull/${i + 2}`;
      const t = await seedTask(project.id, title, { pr_url: url });
      const record = await rt.store.mergeRecord.pin({
        task_id: t.id,
        project_id: project.id,
        agent_id: agentId,
        pr_number: i + 2,
        pr_url: url,
        reviewed_head_sha: "a".repeat(40),
      } as never);
      await rt.store.mergeRecord.move(record.id, "left_to_you", {
        sentence: `#${i + 2} waits for you: press Merge on the Overview.`,
      });
    }
    // One merged and taken out again in #9 (merged-actions).
    const url = "https://github.com/o/guides/pull/1";
    const out = await seedTask(project.id, "Write the intro", { pr_url: url });
    const merged = await rt.store.mergeRecord.pin({
      task_id: out.id,
      project_id: project.id,
      agent_id: agentId,
      pr_number: 1,
      pr_url: url,
      reviewed_head_sha: "b".repeat(40),
    } as never);
    await rt.store.mergeRecord.patch(merged.id, {
      state: "merged",
      take_out_pr_number: 9,
      take_out_pr_url: "https://github.com/o/guides/pull/9",
      take_out_state: "merged",
    } as never);
    const line = (await client.project(project.id)).statusLine;
    expect(line?.text).toBe(
      "Done: all 3 tasks; 1 taken out. 2 pull requests wait for you to merge.",
    );
    expect(line?.text.length).toBeLessThanOrEqual(80);
    expect(line?.action).toEqual({
      kind: "link",
      label: "Open Overview",
      to: `/projects/${project.id}`,
    });
  });

  it("Answer opens the oldest card; two cards of different kinds are named by kind, not '2 questions' (later #55, L-13a)", async () => {
    const project = await client.createProject({ name: "Deploys", goal: "A deploy" });
    const deploy = await seedTask(project.id, "Deploy the page", {
      status: "needs_human",
      specialist: "ops-deploy",
    });
    const signoff = await card(
      project.id,
      deploy.id,
      {
        key: "critic:signoff",
        task_id: deploy.id,
        review_id: null,
        run_id: null,
        finding_ids: [],
        reason: "verdict",
        applied_at: null,
      },
      ["accept", "revise", "cancel"],
    );
    const one = (await client.project(project.id)).statusLine;
    expect(one?.text).toBe('Waiting for you: "Deploy the page"');
    expect(one?.action).toEqual({
      kind: "link",
      label: "Answer",
      to: `/inbox#card-${signoff.id}`,
    });
    const long = await seedTask(project.id, "Write the long guide", { status: "needs_human" });
    await card(project.id, long.id, { key: "task:budget_stop", task_id: long.id, source: "task" }, [
      "Continue",
      "Cancel task",
    ]);
    const two = (await client.project(project.id)).statusLine;
    expect(two?.text).toBe("Waiting for you: 1 sign-off and 1 paused task");
    expect(two?.action?.to).toBe(`/inbox#card-${signoff.id}`);
  });

  it("a task waiting on its sign-off reads 'Needs your sign-off' with its card's own choices; the card is unchanged (C-21, L-9)", async () => {
    const project = await client.createProject({ name: "Sign-offs", goal: "A deploy" });
    const deploy = await seedTask(project.id, "Deploy the page to the server", {
      status: "needs_human",
      specialist: "ops-deploy",
    });
    const request = await card(
      project.id,
      deploy.id,
      {
        key: "critic:signoff",
        task_id: deploy.id,
        review_id: null,
        run_id: null,
        finding_ids: [],
        reason: "verdict",
        applied_at: null,
      },
      ["accept", "revise", "cancel"],
    );
    const row = (await client.tasks(project.id)).find((t) => t.id === deploy.id);
    expect(row?.display).toMatchObject({
      key: "answer",
      label: "Needs your sign-off",
      detail: "Its card is in the Inbox: accept the work, send it back, or cancel it.",
      blocker: { kind: "card", requestId: request.id, cardKind: "signoff" },
    });
    expect(row?.display?.label).not.toMatch(/decision/);
    // The card itself: Accept the work, Send it back, Cancel task (unchanged).
    const me = await client.me();
    const shown = (await client.inbox(me.id)).requests.find((r) => r.id === request.id);
    expect(shown?.choices?.map((c) => c.label)).toEqual([
      "Accept the work",
      "Send it back",
      "Cancel task",
    ]);
  });

  it("an accepted info note shows no 'To fix' line (L-13e)", async () => {
    const project = await client.createProject({ name: "Notes review", goal: "A page" });
    const task = await seedTask(project.id, "Write the page");
    const review = await rt.store.review.insert({
      task_id: task.id,
      critic_model: "fake-sonnet",
      tier: 1,
      grade: 90,
      confidence: 0.9,
      verdict: "accept",
      evidence: [],
      summary: "Accepted: the changed file matches the brief.",
      author_agent: rt.criticAgent.id,
    } as never);
    await rt.store.finding.insert({
      review_id: review.id,
      task_id: task.id,
      severity: "info",
      description: "The page has no favicon.",
      required_action: "Resolve it and show the evidence",
      status: "open",
      fingerprint: "fp-favicon",
      author_agent: rt.criticAgent.id,
    } as never);
    await rt.store.finding.insert({
      review_id: review.id,
      task_id: task.id,
      severity: "medium",
      description: "The title is missing.",
      required_action: "Resolve it and show the evidence",
      status: "open",
      fingerprint: "fp-title",
      author_agent: rt.criticAgent.id,
    } as never);
    const view = await client.reviews(project.id);
    const findings = view.reviews.flatMap((r) => r.findings);
    expect(findings.find((f) => f.severity === "info")?.requiredAction).toBe("");
    // l3-small, run L3 (L3-research-3): a finding of any severity the critic named no fix for
    // has no "To fix" line either; "Resolve it and show the evidence" told the person nothing.
    expect(findings.find((f) => f.severity === "medium")?.requiredAction).toBe("");
  });

  it("the Tasks screen names a specialist as the session log and the cards do (later #74)", () => {
    for (const id of [
      "writer-marketing",
      "migration-specialist",
      "data-analyst",
      "ops-deploy",
      "science-evaluator",
      "coder",
      "some_new-kind",
    ])
      expect(specialistName(id)).toBe(saidByName(id));
  });

  it("Costs name the specialist as the log does, and a model's accepted runs compare with its work runs (later #91)", async () => {
    const project = await client.createProject({ name: "Writer costs", goal: "A README" });
    const task = await client.createTask(project.id, {
      title: "Write the README in README.md",
      outcome: "README.md says what the project is",
      riskTier: 1,
      specialist: "writer-marketing",
    });
    const started = await client.startSession({ agentId: rt.agent.id, projectId: project.id });
    const sessionId = started.session?.id ?? "";
    await eventually(
      async () => !["planned", "running"].includes((await client.session(sessionId)).status),
      "the session to end (at least 10 s of real time)",
      async () => `${(await client.task(task.id)).task.status}`,
      60_000,
    );
    expect((await client.task(task.id)).task.status).toBe("done");
    const costs = await client.costs({ projectId: project.id });
    const labels = costs.bySpecialist.map((s) => s.label);
    expect(labels).toContain("the writer");
    expect(labels).toContain("the critic");
    expect(labels).not.toContain("writer-marketing");
    // One work run, accepted: the critic's review and the planning call are not runs to accept.
    const model = costs.byModel.find((b) => b.accepted !== null);
    expect(model?.runs).toBe(1);
    expect(model?.accepted).toBe(1);
  }, 90_000);

  it("a session's page stops saying '1 task needs you' once the person answered its card (L-21)", async () => {
    const project = await client.createProject({ name: "Answered", goal: "A page" });
    const task = await client.createTask(project.id, {
      title: "Write the broken page in page.html",
      outcome: "page.html exists",
      riskTier: 1,
      specialist: "coder",
    });
    bench.fail = ["broken page"];
    let sessionId = "";
    try {
      const started = await client.startSession({ agentId: rt.agent.id, projectId: project.id });
      sessionId = started.session?.id ?? "";
      await eventually(
        async () => !["planned", "running"].includes((await client.session(sessionId)).status),
        "the session to end (at least 10 s of real time)",
        async () => `${(await client.task(task.id)).task.status}`,
        60_000,
      );
    } finally {
      bench.fail = [];
    }
    expect((await client.session(sessionId)).statusText).toBe("Ended: 1 task needs you");
    const me = await client.me();
    const open = (await client.inbox(me.id)).requests.find(
      (r) => r.taskId === task.id && r.status === "open",
    );
    expect(open).toBeTruthy();
    await client.answerRequest(open?.id ?? "", {
      version: open?.version ?? 0,
      answer: "Cancel task",
    });
    await eventually(
      async () => (await client.task(task.id)).task.status === "cancelled",
      "the card's Cancel task to cancel it",
    );
    const after = await client.session(sessionId);
    expect(after.statusText).not.toMatch(/needs you/);
    expect((await client.sessions({ projectId: project.id }))[0]?.statusText).not.toMatch(
      /needs you/,
    );
  }, 90_000);

  it("a pull request that conflicts reads 'Accepted · conflicts with <base>' with what to do, never 'waiting for you to merge'; the done line counts what Merge can merge (W14-5)", async () => {
    const project = await client.createProject({ name: "Conflicts", goal: "Three guides" });
    await rt.store.project.patch(project.id, { repos: ["o/conflicts"] } as never);
    // As the merge record says it (the conflict notice, `dependent-branches.ts`; the merge
    // step's own conflict uses the same `last_outcome`), with the card answered "Leave it open":
    // nothing else holds the task.
    const seedPr = async (title: string, n: number, sentence: string, lastOutcome?: string) => {
      const url = `https://github.com/o/conflicts/pull/${n}`;
      const t = await seedTask(project.id, title, { pr_url: url });
      const record = await rt.store.mergeRecord.pin({
        task_id: t.id,
        project_id: project.id,
        agent_id: rt.agent.id,
        pr_number: n,
        pr_url: url,
        reviewed_head_sha: String(n).repeat(40),
      } as never);
      await rt.store.mergeRecord.move(record.id, "left_to_you", {
        sentence,
        ...(lastOutcome ? { last_outcome: lastOutcome } : {}),
      });
      return t;
    };
    const waiting = await seedPr(
      "Write the guide",
      2,
      "#2 waits for you: press Merge on the Overview.",
    );
    const onMain = await seedPr(
      "Write the notes",
      3,
      conflictNoticeSentence(3, "main", ["README.md"]),
      "conflict",
    );
    const onTrunk = await seedPr(
      "Write the intro",
      4,
      conflictNoticeSentence(4, "trunk", []),
      "conflict",
    );
    const rows = await client.tasks(project.id);
    const display = (id: string) => rows.find((r) => r.id === id)?.display;
    expect(display(onMain.id)).toMatchObject({
      key: "done",
      label: "Accepted · conflicts with main",
      tone: "warn",
      detail:
        "#3 conflicts with main in README.md: resolve the conflict on GitHub, or redo the task.",
    });
    expect(display(onTrunk.id)).toMatchObject({
      label: "Accepted · conflicts with trunk",
      tone: "warn",
      detail: "#4 conflicts with trunk: resolve the conflict on GitHub, or redo the task.",
    });
    // The one Merge can merge says so, and its detail (the Overview's button) is not repeated.
    expect(display(waiting.id)).toMatchObject({
      label: "Accepted · waiting for you to merge",
      tone: "good",
      detail: null,
    });
    // No row names a branch (C-59).
    expect(JSON.stringify(rows.map((r) => r.display))).not.toMatch(/fr\/|branch/);
    // Home's done line counts the pull request Merge can merge; the two that conflict say so on
    // their rows and the Overview, where its button leads.
    const line = (await client.project(project.id)).statusLine;
    // W15B-12 (w15-words): the two that conflict need the person too, and the line says so,
    // never as waiting to be merged (before: "Done: all 3 tasks. 1 pull request waits for you to
    // merge.").
    expect(line?.text).toBe(
      "Done: all 3 tasks. 1 pull request and 2 tasks wait for you on the Overview.",
    );
    expect(line?.action?.to).toBe(`/projects/${project.id}`);
  });
});

/**
 * polish-screens (wave 13): what the screens it changes read and send, against the real daemon.
 */
describe("polish-screens, wave 13", () => {
  let rt: RuntimeApp;
  let client: DaemonClient;

  beforeAll(async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-polish-screens-"));
    const clock = new SimulatedClock("2026-11-08T08:00:00Z");
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "Done for today." }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    const { app, token } = createDaemonApp(rt);
    client = createClient(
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
  }, 120_000);

  afterAll(async () => {
    await rt?.close();
  });

  it("opening a project (the reads its page makes) writes nothing to GET /changes (later #61)", async () => {
    const a = await client.createProject({ name: "Look A", goal: "One" });
    const b = await client.createProject({ name: "Look B", goal: "Two" });
    const before = await client.changes({ limit: 200 });
    // What Home's link opens: the project page's reads. No project.switch any more.
    await client.project(b.id);
    await client.projectSummary(b.id);
    await client.tasks(b.id);
    await client.startCheck(b.id);
    await client.project(a.id);
    const after = await client.changes({ limit: 200 });
    expect(after.map((c) => c.id)).toEqual(before.map((c) => c.id));
    expect(after.some((c) => /Switch project/.test(c.wordsUsed))).toBe(false);
  });

  it("a fresh install's monthly cap reads $150.00 through GET /settings (later #28)", async () => {
    // A project, so its rows (fast mode's among them) are read too.
    await client.createProject({ name: "Fast price", goal: "One page" });
    const rows = await client.settings();
    const cap = rows.find((r) => r.key === "human.monthly_cap");
    // Before: $150.40, while setup said $150.
    expect((cap?.value as { usdMicro?: number } | undefined)?.usdMicro).toBe(150_000_000);
    expect(cap?.risk).toBe("medium");
    expect(cap?.description).toContain("It cannot be 0");
    // "$", never "USD", in every row (the calibration's run cap, later #38; fast mode's price,
    // W15-47: no row is left out).
    expect(rows.some((r) => r.key.endsWith("fast_mode"))).toBe(true);
    for (const r of rows) expect(`${r.description} ${JSON.stringify(r.value)}`).not.toMatch(/USD/);
    expect(rows.find((r) => r.key.endsWith("fast_mode"))?.description).toContain("about $");
    const calibration = rows.find((r) => r.key === "human.calibration");
    expect((calibration?.value as { budget_usd?: number } | undefined)?.budget_usd).toBe(8);
  });

  it("budget.set with 0 on a project is no budget; GET /settings and the sentence say so (later #43)", async () => {
    const p = await client.createProject({ name: "Zero budget", goal: "One page" });
    const first = await client.executeCommands({
      commands: [{ name: "budget.set", params: { scope: "project", amountUsd: 3, project: p.id } }],
      wordsUsed: "Settings: Project budget to 3",
      source: "ui",
      confirm: "tap",
    });
    expect(first.status).toBe("done");
    const zero = await client.executeCommands({
      commands: [{ name: "budget.set", params: { scope: "project", amountUsd: 0, project: p.id } }],
      wordsUsed: "Settings: Project budget to no budget",
      source: "ui",
      confirm: "tap",
    });
    expect(zero.status).toBe("done");
    expect(zero.sentence).toBe(
      "Set the project budget for Zero budget from $3.00 to no budget: only the monthly cap limits its spending. Undo.",
    );
    const row = (await client.settings()).find(
      (r) => r.key === "project.budget" && r.scopeId === p.id,
    );
    expect((row?.value as { usdMicro?: number } | undefined)?.usdMicro).toBe(0);
    // The monthly cap's 0 is refused with why.
    const month = await client.executeCommands({
      commands: [{ name: "budget.set", params: { scope: "month", amountUsd: 0 } }],
      wordsUsed: "Settings: Monthly spending cap to 0",
      source: "ui",
    });
    // The Settings field refuses it first in words (settings-money.test.tsx); chat asks which
    // value was meant with the same words (the parameters' issue).
    expect(month.status).toBe("refused");
    expect(month.code).toBe("validation");
  });

  it("a settings.set merge_mode card: its value is the label, what it means is the Inbox card's body (P7-10)", async () => {
    const p = await youPressMerge(
      rt,
      await client.createProject({ name: "Merging", goal: "Merge words" }),
    );
    const r = await client.executeCommands({
      commands: [
        {
          name: "settings.set",
          params: { key: "merge_mode", value: "after_review", project: p.id },
        },
      ],
      wordsUsed: "Settings: Who merges accepted work to Merge automatically after review",
      source: "ui",
      projectId: p.id,
    });
    expect(r.status).toBe("pending");
    const card = r.card as { newValue?: string } | undefined;
    expect(card?.newValue).toBe("Merge automatically after review");
    const inbox = await client.inbox((await client.me()).id);
    const request = inbox.requests.find(
      (q) => q.projectId === p.id && q.status === "open" && q.kind === "approval",
    );
    expect(request?.title).toBe(
      "Set who merges accepted work for Merging to Merge automatically after review?",
    );
    expect(request?.body).toMatch(/^Forerunner merges each task's pull request once the critic/);
    // The site rule's change: one colon in its sentence (P7-31).
    const sites = await client.executeCommands({
      commands: [
        {
          name: "settings.set",
          params: {
            key: "web_access",
            value: { mode: "only", only: ["example.com"], never: [] },
            project: p.id,
          },
        },
      ],
      wordsUsed: "Settings: Web pages research may read to only example.com",
      source: "ui",
      projectId: p.id,
    });
    expect(sites.status).toBe("done");
    expect(sites.sentence?.split(":")).toHaveLength(2);
    expect(sites.sentence).toContain("from any public website to only example.com:");
  });

  it("GET start-check says what runs before a task left out for the budget (C-45)", async () => {
    const p = await client.createProject({ name: "Ahead", goal: "Three pages" });
    const task = async (title: string, priority: "high" | "low", budgetUsdMicro: number) =>
      client.createTask(p.id, {
        title,
        outcome: `${title} exists`,
        acceptanceCriteria: [],
        priority,
        status: "ready",
        dependsOn: [],
        budgetUsdMicro,
        specialist: "coder",
        riskTier: 0,
      });
    await task("Home page", "high", 300_000);
    await task("About page", "low", 300_000);
    await task("Contact page", "low", 10_000);
    // The prices the check gives each task, with room for all three.
    const wide = await client.startCheck(p.id, { budgetUsdMicro: 100_000_000 });
    const price = (title: string) =>
      [...wide.runnable, ...wide.overBudget].find((t) => t.title === title)?.estimate.usdMicro ?? 0;
    const [home, about, contact] = [price("Home page"), price("About page"), price("Contact page")];
    expect(contact).toBeLessThan(about);
    // A work budget one micro-dollar short of "Home" and "About": "About" does not fit after
    // "Home", and "Contact", after it in the order, still does.
    const work = home + about - 1;
    const check = await client.startCheck(p.id, { budgetUsdMicro: Math.ceil(work / 0.8) });
    expect(check.runnable.map((t) => t.title)).toEqual(["Home page", "Contact page"]);
    expect(check.overBudget.map((t) => t.title)).toEqual(["About page"]);
    // What runs before it is "Home" alone, not "Home" and "Contact" (the dialog's sum before).
    expect(check.overBudget[0]?.ahead?.usdMicro).toBe(home);
    expect(check.overBudget[0]?.ahead?.usdMicro).toBeGreaterThan(0);
  });
});

describe("w15-tail, wave 15 run B: run A's owed route cases (W15B-08: W15-55, W15-68)", () => {
  // The review of w15-merge (non-blocking 7): the Tasks labels of a done task's merge record were
  // tested on taskDisplay alone. Here they are read through GET /projects/:id/tasks, as the Tasks
  // tab reads them, on records as the merge step and the poll write them.
  it("GET /projects/:id/tasks: a closed pull request, a rebuild conflict and a merge GitHub did not answer each have their own label and the record's sentence, never 'waiting for you to merge'", async () => {
    const { rt, client } = await composeWithRolePlayer({});
    try {
      const project = await client.createProject({ name: "Merge labels", goal: "Three pages" });
      const agentId = rt.agent.id;
      const doneTaskWith = async (
        title: string,
        n: number,
        record: { state: string; last_outcome: string; sentence: string },
      ) => {
        const created = await client.createTask(project.id, {
          title,
          outcome: `${title} is written`,
          riskTier: 1,
          specialist: "coder",
        });
        const t = await rt.store.task.mustGet(created.id);
        await rt.store.task.restoreStatus(t.id, t.version, "done", "accepted by the critic", {
          agentId,
        });
        const prUrl = `https://github.com/o/app/pull/${n}`;
        await rt.store.task.patch(t.id, { pr_url: prUrl });
        await rt.store.mergeRecord.insert({
          task_id: t.id,
          project_id: project.id,
          agent_id: agentId,
          pr_number: n,
          pr_url: prUrl,
          reviewed_head_sha: "a".repeat(40),
          ...record,
        });
        return t.id;
      };
      const closed = await doneTaskWith("Write the first page", 8, {
        state: "left_to_you",
        last_outcome: "closed",
        sentence: "#8 was closed without merging.",
      });
      const conflict = await doneTaskWith("Write the second page", 9, {
        state: "left_to_you",
        last_outcome: "rebuild_conflict",
        sentence:
          "#9 could not be rebuilt without #4, which was closed: both change index.html. It waits for you: redo the task, or resolve it on GitHub.",
      });
      const unreachable = await doneTaskWith("Write the third page", 10, {
        state: "waiting_checks",
        last_outcome: "unreachable",
        sentence: "GitHub did not answer about #10: Forerunner tries the merge again.",
      });
      const rows = await client.tasks(project.id);
      const display = (id: string) => {
        const d = rows.find((r) => r.id === id)?.display;
        return { label: d?.label, detail: d?.detail };
      };
      expect(display(closed)).toEqual({
        label: "Accepted · pull request closed",
        detail: "#8 was closed without merging.",
      });
      expect(display(conflict)).toEqual({
        label: "Accepted · could not be rebuilt",
        detail:
          "#9 could not be rebuilt without #4, which was closed: both change index.html. It waits for you: redo the task, or resolve it on GitHub.",
      });
      expect(display(unreachable)).toEqual({
        label: "Accepted · merges once GitHub answers",
        detail: "GitHub did not answer about #10: Forerunner tries the merge again.",
      });
      for (const r of rows)
        expect(r.display?.label).not.toBe("Accepted · waiting for you to merge");
    } finally {
      await rt.close();
    }
  }, 60_000);
});

/**
 * w15-words (wave 15 run B): the sentences a person reads, against the real daemon, each at the
 * route the screen reads it from.
 */
describe("w15-words, wave 15 run B", () => {
  it("W15B-10: a session that paused two tasks at their budget reads 'Ended: 2 paused', also after a restart", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w15-words-paused-"));
    const env = { FORERUNNER_HOME: home };
    const compose = () =>
      composeWithRolePlayer(
        { FORERUNNER_BENCH_LONG: "Write the guide" },
        { env, dirs: appDirs({ env }), stateUrl: `sqlite:${join(home, "state.sqlite")}` },
      );
    let { rt, client } = await compose();
    try {
      const project = await client.createProject({ name: "Two guides", goal: "Guides" });
      for (const [title, file] of [
        ["Write the guide for members in members.md", "members.md"],
        ["Write the guide in guide.md", "guide.md"],
      ] as const)
        await client.createTask(project.id, {
          title,
          outcome: `${file} explains the club`,
          acceptanceCriteria: [`${file} exists`],
          priority: "medium",
          status: "ready",
          dependsOn: [],
          budgetUsdMicro: 10_000,
          specialist: "coder",
          riskTier: 1,
        });
      const started = await client.startSession({ agentId: rt.agent.id, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      expect(sessionId, JSON.stringify(started)).toBeTruthy();
      await eventually(
        async () =>
          !["planned", "running", "paused"].includes((await client.session(sessionId)).status),
        "the session to end (at least 10 s of real time)",
        async () =>
          (await client.tasks(project.id)).map((t) => `${t.title}=${t.display?.label}`).join(", "),
        60_000,
      );
      const labels = (await client.tasks(project.id)).map((t) => t.display?.label);
      expect(labels).toEqual(["Paused at its budget", "Paused at its budget"]);
      // As the log's end line says it (before: "Ended: 2 tasks need you").
      expect((await client.session(sessionId)).statusText).toBe("Ended: 2 paused");
      expect(
        (await client.sessions({ projectId: project.id })).find((s) => s.id === sessionId)
          ?.statusText,
      ).toBe("Ended: 2 paused");
      await rt.close();
      ({ rt, client } = await compose());
      expect((await client.session(sessionId)).statusText).toBe("Ended: 2 paused");
    } finally {
      await rt.close();
    }
  }, 120_000);

  describe("W15-56: a task paused before it wrote anything promises no set-aside", () => {
    let rt: RuntimeApp;
    let client: DaemonClient;

    beforeAll(async () => {
      // The stand-in writes the guide one part per call until the budget stops it.
      ({ rt, client } = await composeWithRolePlayer({ FORERUNNER_BENCH_LONG: "Write the guide" }));
    }, 60_000);
    afterAll(async () => {
      await rt?.close();
    });

    it("its row, drawer and Inbox card say Drops it., never 'its work so far is kept' or 'set aside'; a paused task that wrote files keeps the set-aside line", async () => {
      const me = await client.me();
      const project = await client.createProject({ name: "Club notes", goal: "Guides" });
      const make = (
        title: string,
        file: string,
        budgetUsdMicro: number,
        priority: "high" | "low",
      ) =>
        client.createTask(project.id, {
          title,
          outcome: `${file} explains the club`,
          acceptanceCriteria: [`${file} exists`],
          priority,
          status: "ready",
          dependsOn: [],
          budgetUsdMicro,
          specialist: "coder",
          riskTier: 1,
        });
      // As the bench's smallest guide: its budget stops it before it writes anything. It runs
      // first, so no task builds on the other guide's work in the folder.
      const empty = await make(
        "Write the guide for members in members.md",
        "members.md",
        10_000,
        "high",
      );
      const wrote = await make("Write the guide in guide.md", "guide.md", 50_000, "low");
      const started = await client.startSession({ agentId: rt.agent.id, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      expect(sessionId, JSON.stringify(started)).toBeTruthy();
      await eventually(
        async () =>
          !["planned", "running", "paused"].includes((await client.session(sessionId)).status),
        "the session to end (at least 10 s of real time)",
        async () =>
          (await client.tasks(project.id)).map((t) => `${t.title}=${t.display?.label}`).join(", "),
        60_000,
      );
      const folder = projectWorkspaceDir(rt.data.assets.projectsRoot, project.id);
      expect(existsSync(join(folder, "guide.md")), "the second run wrote guide.md").toBe(true);
      expect(existsSync(join(folder, "members.md")), "the first run wrote nothing").toBe(false);
      const rows = await client.tasks(project.id);
      const row = (id: string) => rows.find((r) => r.id === id);
      // L3-left-3: the guide that wrote its file heard the wrap-up and reads as its card; the
      // members guide, stopped at its budget before it wrote anything, reads "Paused at its
      // budget" (before: "Paused at its budget" for both).
      for (const t of [wrote, empty])
        expect(row(t.id)?.display?.label, `${t.title}: ${row(t.id)?.reason}`).toBe(
          t === wrote ? "Paused before its budget ran out" : "Paused at its budget",
        );
      // The row's button title, the dialog and the drawer read actionExplain.
      const nothing = row(empty.id);
      expect(nothing?.display?.cancelWork).toBeUndefined();
      expect(nothing ? actionExplain("cancel", nothing) : "").toBe("Drops it.");
      const held = row(wrote.id);
      expect(held?.display?.cancelWork).toBe(
        "Its work so far is set aside unless a later task built on it; Undo brings it back.",
      );
      expect(held ? actionExplain("cancel", held) : "").toBe(
        "Drops it. Its work so far is set aside unless a later task built on it; Undo brings it back.",
      );
      // The Inbox cards say the same.
      const cards = (await client.inbox(me.id)).requests.filter((r) => r.status === "open");
      const cardOf = (taskId: string) => cards.find((c) => c.taskId === taskId);
      const emptyCard = cardOf(empty.id);
      expect(emptyCard?.title).toContain("paused at its budget");
      expect(emptyCard?.body ?? "").not.toContain("its work so far is kept");
      expect(emptyCard?.body ?? "").not.toContain("set aside");
      expect(emptyCard?.choices?.find((c) => c.label === "Cancel task")?.explain).toBe("Drops it.");
      expect(cardOf(wrote.id)?.choices?.find((c) => c.label === "Cancel task")?.explain).toBe(
        "Drops it; its work is set aside unless a later task built on it.",
      );
      // And the Cancel does what it said: nothing is set aside for the empty one.
      const paused = await rt.store.task.mustGet(empty.id);
      const cancelled = await client.taskAction(empty.id, {
        version: paused.version,
        action: "cancel",
      });
      expect(cancelled.change?.sentence ?? "").not.toContain("set aside");
    }, 120_000);
  });

  describe("words read from the store as it is (no session)", () => {
    let rt: RuntimeApp;
    let client: DaemonClient;

    beforeAll(async () => {
      ({ rt, client } = await composeWithRolePlayer({}));
    }, 60_000);
    afterAll(async () => {
      await rt?.close();
    });

    it("W15B-12: the Done line counts a folder wait and a closed pull request as needing you, never as waiting to be merged", async () => {
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Club page",
          goal: "A page, its footer and its menu",
          repos: ["alice/club"],
        }),
      );
      const done = async (title: string, pr: number) =>
        rt.store.task.insert({
          project_id: project.id,
          title,
          outcome: `${title} is written`,
          status: "done",
          reason: "critic accepted",
          pr_url: `https://github.example/alice/club/pull/${pr}`,
        } as never);
      const record = (
        task: { id: string; pr_url: string | null },
        pr: number,
        extra: Record<string, unknown>,
      ) =>
        rt.store.mergeRecord.insert({
          task_id: task.id,
          project_id: project.id,
          agent_id: rt.agent.id,
          pr_number: pr,
          pr_url: task.pr_url ?? "",
          reviewed_head_sha: "a".repeat(40),
          ...extra,
        } as never);
      const page = await done("Write the page", 2);
      const footer = await done("Write the footer", 3);
      await record(page, 2, { state: "queued", sentence: "" });
      // #3 waits for a commit made in its task's folder (W15-05).
      await record(footer, 3, {
        state: "left_to_you",
        rebuild_owed_for: page.id,
        last_outcome: "owed_folder_commits",
        sentence: "#3 waits for a commit made in its task's folder: push it to GitHub or undo it.",
      });
      const overview = { kind: "link", label: "Open Overview", to: `/projects/${project.id}` };
      const labels = async () =>
        (await client.tasks(project.id)).map((t) => `${t.title}=${t.display?.label}`).join(", ");
      expect((await client.project(project.id)).statusLine, await labels()).toMatchObject({
        kind: "done",
        text: "Done: all 2 tasks. 1 pull request and 1 task wait for you on the Overview.",
        action: overview,
      });
      // A closed pull request does not wait to be merged.
      const menu = await done("Write the menu", 4);
      await record(menu, 4, {
        state: "left_to_you",
        last_outcome: "closed",
        sentence: "#4 was closed without merging.",
      });
      const line = (await client.project(project.id)).statusLine;
      expect(line?.text).toBe(
        "Done: all 3 tasks. 1 pull request and 2 tasks wait for you on the Overview.",
      );
      // Home says the same.
      expect((await client.projects()).find((p) => p.id === project.id)?.statusLine?.text).toBe(
        line?.text,
      );
      // With the plain wait merged, nothing is said to wait to be merged.
      await rt.store.mergeRecord.patch((await rt.store.mergeRecord.forTask(page.id))?.id ?? "", {
        state: "merged",
        sentence: "Merged.",
      } as never);
      expect((await client.project(project.id)).statusLine).toMatchObject({
        text: "Done: all 3 tasks. 2 tasks need you on the Overview.",
        action: overview,
      });
    });

    it("W15B-11: the head-moved card's title says what happened and its words name where each way out is; the row's Redo takes it away", async () => {
      const me = await client.me();
      const project = await client.createProject({
        name: "Moved page",
        goal: "A page",
        repos: ["alice/moved"],
      });
      const task = await rt.store.task.insert({
        project_id: project.id,
        title: "Write the page",
        outcome: "page.html is written",
        status: "done",
        reason: "critic accepted",
        pr_url: "https://github.example/alice/moved/pull/3",
      } as never);
      const sentence = headMovedSentence(3);
      const filed = await fileLeftOpenRequest(rt.store, {
        task: await rt.store.task.mustGet(task.id),
        sessionId: null,
        humanId: me.id,
        agentId: rt.agent.id,
        outcome: {
          status: "head_moved",
          reason: "the PR head moved",
          prUrl: task.pr_url ?? "",
          sentence,
        } as never,
      });
      const card = (await client.inbox(me.id)).requests.find((r) => r.id === filed.id);
      expect(card?.title).toBe('"Write the page" changed after the review');
      expect(card?.body).toBe(
        "#3 changed after the review: look at the new commits, then merge it yourself on GitHub, or redo the task from its row in Tasks.",
      );
      expect(card?.choices?.map((c) => c.label)).toEqual(["I merged it", "Leave it open"]);
      // Nothing on it offers what no button and no named place does.
      expect(`${card?.title} ${card?.body} ${(card?.details ?? []).join(" ")}`).not.toMatch(
        /new review|send it back/,
      );
      // The task's row offers the Redo the card names.
      const row = (await client.tasks(project.id)).find((t) => t.id === task.id);
      expect(row?.status).toBe("done");
      const redone = await client.taskAction(task.id, {
        version: (await rt.store.task.mustGet(task.id)).version,
        action: "redo",
      });
      expect(redone.status).toBe("ready");
      expect(
        (await client.inbox(me.id)).requests.find((r) => r.id === filed.id && r.status === "open"),
      ).toBeUndefined();
    });
  });

  describe("the only API key rests and no Start kept its wait (W15-66, W15-65, W15-67)", () => {
    const key = ["sk-ant-api03-", "w15words", "6".repeat(40)].join(""); // not-a-secret
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w15-words-rest-"));
    const clock = new SimulatedClock("2026-11-09T08:00:00Z");
    /** The daemon on one home: composed again on it, it is a restart. */
    const compose = async () => {
      const model = createRolePlayer(
        benchOptionsFromEnv(
          { FORERUNNER_BENCH_DELAY_MS: "0" },
          new ModelCallLog({ file: join(home, "model-calls.jsonl") }),
        ),
      );
      const standIn = messagesApiStandIn({ model, clock, answerFor: keyRule({}) });
      const rt = await composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: new MemoryVault({ anthropic_api_key: key }),
        fetchImpl: standInFetch(standIn, {
          fallback: async () => new Response("not here", { status: 404 }),
        }),
        registryDir: REGISTRY,
        identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        startServices: false,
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
      return { rt, client };
    };

    it("New task's runs-on line, the Start check and the project's line say the wait and what Start does, also after a restart", async () => {
      let { rt, client } = await compose();
      try {
        const project = await client.createProject({ name: "Notes", goal: "Notes for the club" });
        await client.createTask(project.id, {
          title: "Write the club note",
          outcome: "The note is written",
          acceptanceCriteria: ["it is written"],
          priority: "medium",
          status: "ready",
          dependsOn: [],
          budgetUsdMicro: 0,
          specialist: "coder",
          riskTier: 0,
        });
        // With the key serving, the line reads as today.
        expect((await client.project(project.id)).statusLine).toMatchObject({
          text: "Ready: 1 task waits for your Start",
          action: { kind: "start", label: "Continue" },
        });
        // The only key rests until 08:30 UTC (09:30 in Zurich): another session met its limit.
        const src = (await rt.store.billingSource.list({} as never, { limit: 20 })).find(
          (s) => s.kind === "api_key",
        );
        if (!src) throw new Error("no api_key source");
        await rt.store.billingSource.patch(src.id, {
          limits: { ...src.limits, restingUntil: "2026-11-09T08:30:00Z" },
        });
        const seen = async () => {
          // W15-66: New task (and Settings) say where the coder runs: creating a task keeps no
          // wait, so nothing starts by itself.
          const coder = (await client.modelSettings(undefined, project.id)).specialists.find(
            (s) => s.name === "coder",
          );
          expect(coder?.runsOn?.line).toBe(
            "Waits until 09:30 (your API key's limit). Press Start and the work starts then.",
          );
          // W15-65: the Start check says what Start does (d1109-starts-engine S-10: its button
          // reads "Start at 09:30", since a Start now is kept for the reset).
          expect((await client.startCheck(project.id)).blocked).toEqual({
            kind: "nothing_runnable",
            sentence:
              "Nothing can run until 09:30 (your API key's limit). Press Start at 09:30 and the work starts then.",
            action: null,
            startable: true,
            startLabel: "Start at 09:30",
          });
          // W15-67: the project's line names the wait and its time; Continue keeps the wait.
          const line = (await client.project(project.id)).statusLine;
          expect(line).toEqual({
            kind: "ready",
            text: "Ready: 1 task; nothing runs until 09:30 (your API key's limit)",
            action: { kind: "start", label: "Continue", to: null },
          });
          expect((await client.projects()).find((p) => p.id === project.id)?.statusLine).toEqual(
            line,
          );
        };
        await seen();
        // Looking recorded nothing; after a restart it reads the same.
        await rt.close();
        ({ rt, client } = await compose());
        await seen();
      } finally {
        await rt.close();
      }
    }, 60_000);
  });

  describe("W15B-16: the daemon's budget and yes/no sentences, as the fake says them", () => {
    let rt: RuntimeApp;
    let client: DaemonClient;

    beforeAll(async () => {
      ({ rt, client } = await composeWithRolePlayer({}));
    }, 60_000);
    afterAll(async () => {
      await rt?.close();
    });

    const run = (name: string, params: Record<string, unknown>) =>
      client.executeCommands({
        commands: [{ name, params }],
        wordsUsed: "Settings",
        source: "ui",
        confirm: "tap",
      });

    it("a session budget of 0 is refused with $0.00 and what to do; the month and the session read as the fake's", async () => {
      const project = await client.createProject({ name: "Atlas", goal: "A page" });
      const zero = await run("budget.set", { scope: "session", amountUsd: 0, project: project.id });
      expect(zero.status).toBe("refused");
      expect(zero.reason).toBe(
        "The budget per session must be more than $0.00: a session plans its work within it. Enter the most a session may spend.",
      );
      // The literals w15-words.test.tsx reads from the fake daemon (the session first: once the
      // month is $3.00, a session of $8.00 is above it and asks for more than a tap).
      expect(
        (await run("budget.set", { scope: "session", amountUsd: 8, project: project.id })).sentence,
      ).toBe("Raised the session budget for Atlas from $5.00 to $8.00. Undo.");
      expect((await run("budget.set", { scope: "month", amountUsd: 3 })).sentence).toBe(
        "Lowered the monthly cap from $150.00 to $3.00. Undo.",
      );
    });

    it("Opus fast mode reads from off to on, and its undo asks to put it back to on", async () => {
      const project = await client.createProject({ name: "Beacon", goal: "A page" });
      const on = await run("settings.set", { key: "fast_mode", value: true, project: project.id });
      expect(on.sentence).toMatch(/^Set Opus fast mode for Beacon from off to on: /);
      const off = await run("settings.set", {
        key: "fast_mode",
        value: false,
        project: project.id,
      });
      expect(off.sentence).toMatch(/^Set Opus fast mode for Beacon from on to off: /);
      expect(`${on.sentence} ${off.sentence}`).not.toMatch(/\b(true|false|unset)\b/);
    });
  });

  it("W15B-14: after the waiting review's verdict, while its session ends, the session page, the drawer and the header say no task runs", async () => {
    const clock = new SimulatedClock("2026-11-09T04:24:00Z");
    const critic = (r: ModelRequest) => (r.tools ?? []).some((t) => t.name === "submit_review");
    const firstTurn = (r: ModelRequest) =>
      critic(r) && !JSON.stringify(r.messages.at(-1)?.content ?? "").includes("tool_result");
    const coder = (r: ModelRequest) => (r.origin?.label ?? "").startsWith("coder on Rules index");
    const provider = new FakeProvider({
      clock,
      latency: "none",
      onNoMatch: "echo",
      replies: [
        toolReply(
          "submit_review",
          {
            grade: 92,
            confidence: "high",
            verdict: "accept",
            summary: "Criteria met.",
            findings: [],
            criteria: [],
            checks_run: [],
          },
          "Reviewing.",
          { when: firstTurn, times: Number.POSITIVE_INFINITY },
        ),
        textReply("Reviewed.", { when: critic, times: Number.POSITIVE_INFINITY }),
        textReply("Wrote rules.html.\n\nLeft to do: nothing", {
          when: (r: ModelRequest) => coder(r) && JSON.stringify(r.messages).includes("tool_result"),
          times: Number.POSITIVE_INFINITY,
          usage: { input_tokens: 500, output_tokens: 20 },
        }),
        toolReply("write_file", { path: "rules.html", content: "<p>Rules</p>\n" }, "Writing.", {
          when: coder,
          times: Number.POSITIVE_INFINITY,
          usage: { input_tokens: 500, output_tokens: 20 },
        }),
      ],
    });
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w15-words-review-only-"));
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      provider,
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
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
    const ended = ["completed", "stopped", "failed", "killed"];
    const repo = rt.store.session;
    const setStatus = repo.setStatus;
    let release: () => void = () => undefined;
    try {
      const project = await client.createProject({ name: "Rules", goal: "Pages for the club" });
      // The project's budget lets the work run and refuses its review (W15-27's paused review).
      await rt.store.project.patch(project.id, { budget_usd_micro: 10_000 });
      const task = await client.createTask(project.id, {
        title: "Rules index",
        outcome: "rules.html exists",
        acceptanceCriteria: ["the page exists"],
        priority: "high",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 2_000_000,
        specialist: "coder",
        riskTier: 1,
      });
      const first = await client.startSession({ agentId: rt.agent.id, projectId: project.id });
      const firstId = first.session?.id ?? "";
      expect(firstId, JSON.stringify(first)).toBeTruthy();
      await eventually(
        async () => ended.includes((await client.session(firstId)).status),
        "the first session to end (at least 10 s of real time)",
        async () => (await rt.store.task.mustGet(task.id)).status,
        20_000,
      );
      expect((await rt.store.task.mustGet(task.id)).status).toBe("needs_human");
      // The next session's last status change waits: its verdict and its status doc are
      // written, and it still runs.
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let held: string | null = null;
      repo.setStatus = (async (...args: Parameters<typeof setStatus>) => {
        const [id, , to] = args;
        if (held === null && id !== firstId && ended.includes(to)) {
          held = id;
          await gate;
        }
        return setStatus.apply(repo, args);
      }) as typeof setStatus;
      // Settings > Project budget, as the UI sends it; the waiting review wakes.
      let raised = await client.executeCommands({
        commands: [
          { name: "budget.set", params: { scope: "project", amountUsd: 5, project: project.id } },
        ],
        wordsUsed: "Settings: Project budget to 5",
        source: "ui",
        projectId: project.id,
      });
      if (raised.status === "pending" && raised.pendingId)
        raised = await client.confirmCommand(raised.pendingId, { answer: "tap" });
      expect(raised.status, JSON.stringify(raised)).toBe("done");
      await rt.scheduler.tick();
      // d1109-starts-engine (ADR 0118): the raise prepares the review; the person's Start runs it.
      expect(held).toBeNull();
      const second = await client.startSession({ agentId: rt.agent.id, projectId: project.id });
      expect(second.result, JSON.stringify(second)).toBe("started");
      await eventually(
        async () => held !== null,
        "the review's session to reach its end (at least 10 s of real time)",
        async () => (await rt.store.task.mustGet(task.id)).status,
        20_000,
      );
      const sessionId = String(held);
      const events = await client.sessionEvents(sessionId);
      expect(events.map((e) => e.type)).toContain("critic.verdict");
      expect(events.filter((e) => e.audience === "person").map((e) => e.text)).toContain(
        'The critic reviews "Rules index": its work was done in an earlier session.',
      );
      // The session page's Current task (before: '"Rules index" · critic' next to Stop now,
      // after the verdict) and the task's drawer (its steps while the session runs it).
      const view = await client.session(sessionId);
      expect(view.status).toBe("running");
      expect(view.currentTask ?? null).toBeNull();
      expect(currentFromLog(events)).toBeNull();
      expect(taskStepsFromLog(events, task.id)).toBeNull();
      // The project's header and Home line (before: 'Working on "Rules index"').
      const card = await client.project(project.id);
      expect(card.working?.taskTitle ?? null).toBeNull();
      expect(card.statusLine?.text ?? "").not.toContain('"Rules index"');
    } finally {
      release();
      repo.setStatus = setStatus;
      await eventually(
        async () =>
          !(await rt.store.session.active(rt.agent.id)).some((s) => s.summary !== "conversation"),
        "the review's session to end (at least 10 s of real time)",
        async () => "",
        20_000,
      ).catch(() => undefined);
      await rt.close();
    }
  }, 120_000);

  it("W15B-79: a specialist that asked reads 'has questions for you' in the session log (the executor's sentence, as it is)", async () => {
    const { rt, client } = await composeWithRolePlayer({
      FORERUNNER_BENCH_ASK: "Choose the colours",
    });
    try {
      const project = await client.createProject({ name: "Colours", goal: "A club page" });
      const task = await client.createTask(project.id, {
        title: "Choose the colours in colours.md",
        outcome: "colours.md names the club's colours",
        acceptanceCriteria: ["colours.md exists"],
        priority: "high",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 0,
        specialist: "coder",
        riskTier: 1,
      });
      const started = await client.startSession({ agentId: rt.agent.id, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      expect(sessionId, JSON.stringify(started)).toBeTruthy();
      await eventually(
        async () =>
          !["planned", "running", "paused"].includes((await client.session(sessionId)).status),
        "the session to end (at least 10 s of real time)",
        async () => (await rt.store.task.mustGet(task.id)).status,
        20_000,
      );
      expect((await rt.store.task.mustGet(task.id)).status).toBe("needs_human");
      const said = (await client.sessionEvents(sessionId))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(said).toContain(
        'The coder has questions for you about "Choose the colours in colours.md" (Inbox).',
      );
      expect(said.join(" | ")).not.toContain("could not run");
    } finally {
      await rt.close();
    }
  }, 60_000);
});

// d1109-cred-engine (run C5, ADR 0120; the owner's 7a: "use subscription until runs out --> go
// to API after asking human"): "Which Claude does the work" set through the client, then one ask
// card per stop in the Inbox, answered with the option the card shows.
describe("d1109-cred-engine, run C", () => {
  const oauth = ["sk-ant-oat01-", "credengine", "8".repeat(40)].join(""); // not-a-secret
  const apiKey = ["sk-ant-api03-", "credengine", "9".repeat(40)].join(""); // not-a-secret
  const resetAt = "2026-03-05T10:40:00.000Z";

  /** Claude Code at the plan's limit on its first turn, then answering. */
  const claudeCode =
    (calls: string[]): NonNullable<ComposeOptions["sdkQuery"]> =>
    ({ prompt }) => {
      calls.push(prompt);
      const atLimit = calls.length <= 1;
      return (async function* () {
        yield { type: "system", subtype: "init", session_id: "sdk" };
        if (atLimit) {
          yield {
            type: "rate_limit_event",
            rate_limit_info: { status: "rejected", resetsAt: Date.parse(resetAt) / 1000 },
          };
          yield {
            type: "assistant",
            error: "rate_limit",
            message: { content: [{ type: "text", text: "You've hit your limit" }] },
          };
          yield { type: "result", subtype: "success", is_error: true, result: "limit" };
          return;
        }
        yield {
          type: "assistant",
          message: {
            id: `m${calls.length}`,
            content: [{ type: "text", text: "Wrote it. Lesson: none." }],
            usage: { input_tokens: 10, output_tokens: 5 },
          },
        };
        yield { type: "result", subtype: "success", is_error: false, result: "Wrote it." };
      })();
    };

  it("CE-7, CE-13: 'Subscription first, then ask me' set with a yes; one ask card per stop; Use API key, as the card shows it, runs the waiting work on the key", async () => {
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-credengine-"));
    const onKey = new ScriptedProvider([{ text: "Done on the API key. Lesson: none." }], clock);
    const sdkCalls: string[] = [];
    // No injected provider (the fix-up of d1109-cred-engine): the key is the Messages API
    // stand-in, so the critic's reviews and chat go through the person's policy as in the app.
    const standIn = messagesApiStandIn({ model: new AcceptingCriticProvider(onKey), clock });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault({ anthropic_subscription_token: oauth, anthropic_api_key: apiKey }),
      fetchImpl: standInFetch(standIn, {
        fallback: async () => new Response("not here", { status: 404 }),
      }),
      sdkQuery: claudeCode(sdkCalls),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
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
    const work = () =>
      standIn.requests.filter((r) => r.method === "POST" && r.path === "/v1/messages");
    try {
      // CE-13: from the default ('then wait') to 'then ask me' moves more money: it asks a yes.
      const asked = await client.executeCommands({
        commands: [
          {
            name: "settings.set",
            params: { key: "credential_policy", value: "subscription_then_ask" },
          },
        ],
        wordsUsed: "Settings: Which Claude does the work to Subscription first, then ask me",
        source: "ui",
      });
      expect(asked.status, JSON.stringify(asked)).toBe("pending");
      const yes = await client.confirmCommand(asked.pendingId ?? "", { answer: "yes" });
      expect(yes.status, JSON.stringify(yes)).toBe("done");

      const project = await client.createProject({ name: "Quote page", goal: "A quote page" });
      for (const title of ["Style the page", "Write the copy"])
        await client.createTask(project.id, {
          title,
          outcome: `${title} is done`,
          acceptanceCriteria: ["it is done"],
          priority: "medium",
          status: "ready",
          dependsOn: [],
          budgetUsdMicro: 0,
          specialist: "coder",
          riskTier: 0,
        });
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await eventually(
        async () =>
          !["running", "paused", "planned"].includes((await client.session(sessionId)).status),
        "the session to end (at least 10 s of real time)",
        async () => (await client.session(sessionId)).status,
        20_000,
      );
      // Nothing on the API key while the card waits; the rows say so.
      expect(work()).toHaveLength(0);
      expect((await client.tasks(project.id)).map((t) => t.display?.label)).toEqual([
        "Waits for your answer: use your API key?",
        "Waits for your answer: use your API key?",
      ]);
      const me = await client.me();
      const open = (await client.inbox(me.id)).requests.filter(
        (r) => r.status === "open" && (r.title ?? "").startsWith("Use your API key"),
      );
      expect(open).toHaveLength(1);
      const card = open[0];
      expect(card?.title).toBe("Use your API key until 11:40?");
      expect(card?.choices?.map((c) => c.label)).toEqual(["Use API key", "Wait"]);
      expect(card?.choices?.[1]?.explain).toBe(
        "Nothing moves until 11:40; then your session goes on with your subscription.",
      );
      // Answered with the option the card shows (validation rule 1).
      const answered = await client.answerRequest(card?.id ?? "", {
        version: card?.version ?? 0,
        answer: card?.choices?.[0]?.label ?? "",
      });
      expect(answered.outcome).toBe(
        "Your API key does the work until 11:40; your session goes on now.",
      );
      await eventually(
        async () => (await client.tasks(project.id)).every((t) => t.status === "done"),
        "the waiting tasks to run on the API key (at least 10 s of real time)",
        async () => (await client.tasks(project.id)).map((t) => t.status).join(", "),
        20_000,
      );
      expect(work().length).toBeGreaterThan(0);
      expect(sdkCalls).toHaveLength(1);
    } finally {
      await rt.close();
    }
  }, 120_000);
});

// d1109-cred-screens (run C, C6; ADR 0120 amended 2026-11-16; the owner's answer 4 of 2026-11-09:
// "There should be a nice clean options menu"): Settings -> Basics -> "Which Claude does the work"
// read and changed through the UI's client against the real daemon, composed twice on one home.
describe("d1109-cred-screens, run C", () => {
  const oauth = ["sk-ant-oat01-", "credscreens", "8".repeat(40)].join(""); // not-a-secret
  const apiKey = ["sk-ant-api03-", "credscreens", "9".repeat(40)].join(""); // not-a-secret
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  async function composeCs(
    opts: {
      home?: string;
      clock?: SimulatedClock;
      vault?: MemoryVault;
      sdkQuery?: ComposeOptions["sdkQuery"];
      standIn?: ReturnType<typeof messagesApiStandIn>;
    } = {},
  ) {
    const home = opts.home ?? mkdtempSync(join(tmpdir(), "fr-ui-real-credscreens-"));
    if (!homes.includes(home)) homes.push(home);
    const clock = opts.clock ?? new SimulatedClock("2026-03-05T08:00:00Z");
    const vault =
      opts.vault ??
      new MemoryVault({ anthropic_subscription_token: oauth, anthropic_api_key: apiKey });
    const standIn =
      opts.standIn ??
      messagesApiStandIn({
        model: new AcceptingCriticProvider(
          new ScriptedProvider([{ text: "Done on the API key. Lesson: none." }], clock),
        ),
        clock,
      });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault,
      fetchImpl: standInFetch(standIn, {
        fallback: async () => new Response("not here", { status: 404 }),
      }),
      ...(opts.sdkQuery ? { sdkQuery: opts.sdkQuery } : {}),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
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
    return { rt, client, home, clock, vault, standIn };
  }

  /** The subscription's row rests until `until` (its usage limit), as the router writes it. */
  async function restSubscription(
    rt: RuntimeApp,
    until: string,
    extra: Record<string, unknown> = {},
  ) {
    const row = (await rt.store.billingSource.list({ human_id: rt.human.id }, { limit: 10 })).find(
      (r) => r.kind === "subscription",
    );
    if (!row) throw new Error("no subscription row");
    await rt.store.billingSource.update(row.id, row.version, {
      limits: {
        ...(row.limits as Record<string, unknown>),
        restingUntil: until,
        ...extra,
      } as never,
    });
    return row.id;
  }

  it("CS-1: GET /settings/credential-policy answers the fake's shape; the default is shown as used until you pick; picking it stores it with no yes; a widening asks first; composed again, the same preset is selected", async () => {
    const first = await composeCs();
    const { client, home, vault } = first;
    try {
      const view = await client.credentialPolicy();
      expect(view.selected).toBe("subscription_then_wait");
      expect(view.chosen).toBe("default");
      expect(view.choiceLine).toBe(
        "Used until you choose: your subscription first for everything it can do here; when it runs out, the work waits.",
      );
      expect(view.presets.map((p) => p.label)).toEqual([
        "Subscription first, then wait",
        "Subscription first, ask before API key",
        "Subscription first, then API key",
        "API key first, then subscription",
        "API key only",
      ]);
      expect(view.rows.map((r) => [r.kind, r.role, r.state])).toEqual([
        ["subscription", "Does the work", "Works now"],
        ["api_key", "Only for a task your subscription cannot do", "Works now"],
      ]);
      expect(view.nowLine).toBe("If your subscription runs out, the work waits for it.");
      expect(view.single).toBeNull();

      // Picking the default stores it: one change, no yes.
      const stored = await client.executeCommands({
        commands: [
          {
            name: "settings.set",
            params: { key: "credential_policy", value: "subscription_then_wait" },
          },
        ],
        wordsUsed: "Settings: Which Claude does the work to Subscription first, then wait",
        source: "ui",
      });
      expect(stored.status, JSON.stringify(stored)).toBe("done");
      expect(stored.sentence).toBe(
        "Set which Claude does the work to Subscription first, then wait: when your subscription runs out, nothing moves until it can work again. Undo.",
      );
      expect((await client.credentialPolicy()).chosen).toBe("stored");

      // 'Subscription first, then API key' moves more money: the yes first, nothing stored before.
      const asked = await client.executeCommands({
        commands: [
          {
            name: "settings.set",
            params: { key: "credential_policy", value: "subscription_then_key" },
          },
        ],
        wordsUsed: "Settings: Which Claude does the work to Subscription first, then API key",
        source: "ui",
      });
      expect(asked.status).toBe("pending");
      expect(asked.readback).toBe(
        "Set which Claude does the work to Subscription first, then API key? When your subscription runs out, work goes on with your API key at once, at a cost per use.",
      );
      expect((await client.credentialPolicy()).selected).toBe("subscription_then_wait");
      const yes = await client.confirmCommand(asked.pendingId ?? "", { answer: "tap" });
      expect(yes.status, JSON.stringify(yes)).toBe("done");
      const after = await client.credentialPolicy();
      expect(after.selected).toBe("subscription_then_key");
      expect(after.nowLine).toBe(
        "If your subscription runs out, the work goes on with your API key (costs money).",
      );
      expect(after.rows[1]?.role).toBe("Takes over when your subscription runs out");
    } finally {
      await first.rt.close();
    }
    // Composed again on the same home: the stored preset is selected.
    const second = await composeCs({ home, vault });
    try {
      const view = await second.client.credentialPolicy();
      expect(view.selected).toBe("subscription_then_key");
      expect(view.chosen).toBe("stored");
      // C5-left-4: the older order view reads the policy in force, after the restart too.
      const order = await second.client.billingOrder();
      expect(order.chosen).toBe(true);
      expect(order.order[0]).toBe("subscription");
    } finally {
      await second.rt.close();
    }
  }, 60_000);

  it("CS-1: an earlier API-key-first order reads as its preset (use_other) or as 'your earlier choice' (wait), with no new change", async () => {
    const { rt, client } = await composeCs();
    try {
      const human = await rt.store.human.mustGet(rt.human.id);
      await rt.store.human.update(human.id, human.version, {
        notify_prefs: {
          ...human.notify_prefs,
          billing_order: ["api_key", "subscription"],
          mid_session_limit: "use_other",
        },
      } as never);
      const derived = await client.credentialPolicy();
      expect(derived.selected).toBe("key_then_subscription");
      expect(derived.chosen).toBe("derived");
      expect(derived.choiceLine).toBeNull();
      expect(derived.rows.map((r) => r.kind)).toEqual(["api_key", "subscription"]);
      const h2 = await rt.store.human.mustGet(rt.human.id);
      await rt.store.human.update(h2.id, h2.version, {
        notify_prefs: { ...h2.notify_prefs, mid_session_limit: "wait" },
      } as never);
      const earlier = await client.credentialPolicy();
      expect(earlier.selected).toBeNull();
      expect(earlier.choiceLine).toBe(
        "Your earlier choice: your API key first, your subscription only for a task your key cannot do here. When your key runs out, the work waits.",
      );
      expect((await client.changes()).length).toBe(0);
    } finally {
      await rt.close();
    }
  }, 60_000);

  it("CS-1: with a yes standing the now line names it; Stop using it ends the grant and the next pick waits; the grant survives a restart until then", async () => {
    const first = await composeCs();
    const until = "2026-03-05T10:40:00.000Z";
    try {
      await first.client.executeCommands({
        commands: [
          {
            name: "settings.set",
            params: { key: "credential_policy", value: "subscription_then_ask" },
          },
        ],
        wordsUsed: "Settings: Which Claude does the work to Subscription first, ask before API key",
        source: "ui",
        confirm: "tap",
      } as never);
      const pending = await first.client.pendingCommands();
      for (const p of pending) await first.client.confirmCommand(p.id, { answer: "tap" });
      await restSubscription(first.rt, until, {
        grant: { to: "api_key", stopKey: `limit:${until}`, by: "card", at: "2026-03-05T08:00:00Z" },
      });
      const view = await first.client.credentialPolicy();
      expect(view.selected).toBe("subscription_then_ask");
      expect(view.nowLine).toBe("Your work and chat use your API key until 11:40: you said yes.");
      expect(view.grant).toBe(true);
      expect(view.grantEndLine).toBe(
        "Stop using it: what already runs on your API key finishes; new work waits for your subscription.",
      );
      expect(view.rows[0]?.state).toBe("At its limit until 11:40");
    } finally {
      await first.rt.close();
    }
    const second = await composeCs({ home: first.home, vault: first.vault });
    try {
      expect((await second.client.credentialPolicy()).grant).toBe(true);
      const ended = await second.client.endCredentialGrant();
      expect(ended.grant).toBe(false);
      // l4-cred-screens (L4-creds-25): under ask the line says the person is asked first.
      expect(ended.nowLine).toBe(
        "Your subscription is at its limit until 11:40; you are asked before your API key is used.",
      );
      // The next pick waits for the stop's end: nothing goes to the API key.
      const picker = second.rt.billing.pick;
      const agentId = (await second.client.agents())[0]?.id ?? "";
      const waited = await picker
        .pick({
          agentId,
          agentOwnerHumanId: second.rt.human.id,
          runner: "pc",
          modelTier: "standard",
          purpose: "session",
        })
        .then(
          () => null,
          (e: unknown) => e as { code?: string; details?: { waitFor?: { reason?: string } } },
        );
      expect(waited?.code).toBe("unavailable");
      expect(waited?.details?.waitFor?.reason).toBe("limit");
    } finally {
      await second.rt.close();
    }
  }, 60_000);

  it("CS-2: POST /settings/billing-order still answers and is stored as the policy the order maps onto (the rule kept), in Changes", async () => {
    const { rt, client } = await composeCs();
    try {
      const order = await client.setBillingOrder(["api_key", "subscription"]);
      expect(order.order[0]).toBe("api_key");
      const view = await client.credentialPolicy();
      expect(view.selected).toBe("key_only");
      expect(view.chosen).toBe("stored");
      const changes = await client.changes();
      expect(changes[0]?.sentence).toBe(
        "Set which Claude does the work from Subscription first, then wait to API key only: only your API key does the work, at a cost per use; when it stops, the work waits. Undo.",
      );
      // The settings list has no "When my first choice runs out mid-session" row any more.
      expect((await client.settings()).some((s) => s.key === "human.mid_session_limit")).toBe(
        false,
      );
    } finally {
      await rt.close();
    }
  }, 60_000);

  // CS-3: the Start dialog says what happens if the first choice runs out; with it out under
  // 'ask' or 'wait' it offers "Use API key" and "Start at 11:40" (the preset's lean first), or,
  // when the project's own session waits to go on, that session's line and "Use API key".
  const resetAt = "2026-03-05T10:40:00.000Z";
  /** Claude Code at the plan's limit on its first turn (resets 10:40 UTC, 11:40 in Zurich). */
  const claudeCodeAtLimit =
    (calls: string[]): NonNullable<ComposeOptions["sdkQuery"]> =>
    ({ prompt }) => {
      calls.push(prompt);
      const atLimit = calls.length <= 1;
      return (async function* () {
        yield { type: "system", subtype: "init", session_id: "sdk" };
        if (atLimit) {
          yield {
            type: "rate_limit_event",
            rate_limit_info: { status: "rejected", resetsAt: Date.parse(resetAt) / 1000 },
          };
          yield {
            type: "assistant",
            error: "rate_limit",
            message: { content: [{ type: "text", text: "You've hit your limit" }] },
          };
          yield { type: "result", subtype: "success", is_error: true, result: "limit" };
          return;
        }
        yield {
          type: "assistant",
          message: {
            id: `m${calls.length}`,
            content: [{ type: "text", text: "Wrote it. Lesson: none." }],
            usage: { input_tokens: 10, output_tokens: 5 },
          },
        };
        yield { type: "result", subtype: "success", is_error: false, result: "Wrote it." };
      })();
    };
  const setPolicyCs = async (client: DaemonClient, value: string) => {
    const r = await client.executeCommands({
      commands: [{ name: "settings.set", params: { key: "credential_policy", value } }],
      wordsUsed: `Settings: Which Claude does the work to ${value}`,
      source: "ui",
    });
    if (r.status === "pending") await client.confirmCommand(r.pendingId ?? "", { answer: "tap" });
  };
  const addReady = (client: DaemonClient, projectId: string, title: string) =>
    client.createTask(projectId, {
      title,
      outcome: `${title} is done`,
      acceptanceCriteria: ["it is done"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
      specialist: "coder",
      riskTier: 0,
    });

  it("CS-3: one line under the plan per preset, none with one credential; under 'then API key' with the subscription out, the run-out line", async () => {
    const { rt, client } = await composeCs();
    try {
      const project = await client.createProject({ name: "Quote page", goal: "A quote page" });
      await addReady(client, project.id, "Style the page");
      expect((await client.startCheck(project.id)).credential?.line).toBe(
        "If your subscription runs out, the work waits for it.",
      );
      await setPolicyCs(client, "subscription_then_ask");
      expect((await client.startCheck(project.id)).credential?.line).toBe(
        "If your subscription runs out, you are asked before your API key is used.",
      );
      await setPolicyCs(client, "key_then_subscription");
      expect((await client.startCheck(project.id)).credential?.line).toBe(
        "If your API key runs out, the work goes on with your subscription.",
      );
      await setPolicyCs(client, "subscription_then_key");
      await restSubscription(rt, resetAt);
      const out = await client.startCheck(project.id);
      expect(out.blocked).toBeNull();
      expect(out.credential?.line).toMatch(
        /^Your subscription is at its limit until 11:40, so this runs on your API key \((about \$\d+\.\d\d|less than \$0\.01)\)\.$/,
      );
      expect(out.credential?.runOut).toBeNull();
    } finally {
      await rt.close();
    }
    // One credential saved: no line.
    const single = await composeCs({
      vault: new MemoryVault({ anthropic_subscription_token: oauth }),
    });
    try {
      const project = await single.client.createProject({ name: "Solo", goal: "One" });
      await addReady(single.client, project.id, "Write it");
      expect((await single.client.startCheck(project.id)).credential).toBeNull();
    } finally {
      await single.rt.close();
    }
  }, 60_000);

  it("CS-3, C3-left-9: under 'wait' with the subscription out, 'Start at 11:40' first; it keeps one person start (no key request), also after a restart", async () => {
    const first = await composeCs();
    const keyCalls = () =>
      first.standIn.requests.filter((r) => r.method === "POST" && r.path === "/v1/messages");
    let projectId = "";
    try {
      const project = await first.client.createProject({ name: "Quote page", goal: "A quote" });
      projectId = project.id;
      await addReady(first.client, project.id, "Style the page");
      await restSubscription(first.rt, resetAt);
      const check = await first.client.startCheck(project.id);
      // One sentence that matches the buttons beside it (C3-left-9): with "Use API key" and
      // "Start at 11:40" offered, the stop alone ("Nothing can run until 11:40" is not true when
      // the key can run it now; each button says what it does).
      expect(check.blocked?.sentence).toBe("Your subscription is at its limit until 11:40.");
      expect(check.credential?.runOut?.stoppedLine).toBe(
        "Your subscription is at its limit until 11:40.",
      );
      expect(check.credential?.line).toBeNull();
      const runOut = check.credential?.runOut;
      expect(runOut?.lean).toBe("later");
      expect(runOut?.later).toEqual({
        label: "Start at 11:40",
        explain: "Runs on your subscription once it is back; nothing moves before.",
      });
      expect(runOut?.use.label).toBe("Use API key");
      expect(runOut?.use.explain).toMatch(
        /^Runs now on your API key until 11:40, (about \$\d+\.\d\d|less than \$0\.01); nothing passes this session's budget\.$/,
      );
      expect(runOut?.goesOnLine).toBeNull();
      const agentId = (await first.client.agents())[0]?.id ?? "";
      const kept = await first.client.startSession({ agentId, projectId: project.id });
      expect(kept.result).toBe("kept");
      expect(keyCalls()).toHaveLength(0);
      // The kept start is the project's one wait: no second "Start at".
      expect((await first.client.startCheck(project.id)).credential?.runOut?.later).toBeNull();
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    const second = await composeCs({ home: first.home, vault: first.vault, clock: first.clock });
    try {
      const card = (await second.client.projects()).find((p) => p.id === projectId);
      expect(JSON.stringify(card)).toContain("Starts at 11:40 (your subscription's limit)");
    } finally {
      await second.rt.close();
    }
  }, 60_000);

  it("CS-3: under 'ask', the session that ended to wait goes on now with Use API key: its line, the grant by the person's start, the card closed with its Done line; composed again the key still serves until 11:40", async () => {
    const sdkCalls: string[] = [];
    const first = await composeCs({ sdkQuery: claudeCodeAtLimit(sdkCalls) });
    const { client } = first;
    const keyCalls = () =>
      first.standIn.requests.filter((r) => r.method === "POST" && r.path === "/v1/messages");
    let projectId = "";
    try {
      await setPolicyCs(client, "subscription_then_ask");
      const project = await client.createProject({ name: "Quote page", goal: "A quote" });
      projectId = project.id;
      await addReady(client, project.id, "Style the page");
      await addReady(client, project.id, "Write the copy");
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await eventually(
        async () =>
          !["running", "paused", "planned"].includes((await client.session(sessionId)).status),
        "the session to end to wait (at least 10 s of real time)",
        async () => (await client.session(sessionId)).status,
        20_000,
      );
      expect(keyCalls()).toHaveLength(0);
      const check = await client.startCheck(project.id);
      const runOut = check.credential?.runOut;
      expect(runOut?.lean).toBe("use");
      expect(runOut?.later).toBeNull();
      expect(runOut?.goesOnLine).toBe("Your session of 09:00 goes on by itself at 11:40.");
      expect(check.blocked?.sentence).toBe("Your session of 09:00 goes on by itself at 11:40.");
      const me = await client.me();
      const open = (await client.inbox(me.id)).requests.filter(
        (r) => r.status === "open" && (r.title ?? "").startsWith("Use your API key"),
      );
      expect(open).toHaveLength(1);
      // "Use API key", as the dialog sends it.
      const goes = await client.startSession({
        agentId,
        projectId: project.id,
        useOtherCredential: true,
      });
      expect(["started", "queued"]).toContain(goes.result);
      await eventually(
        async () => (await client.tasks(project.id)).every((t) => t.status === "done"),
        "the waiting tasks to run on the API key (at least 10 s of real time)",
        async () => (await client.tasks(project.id)).map((t) => t.status).join(", "),
        20_000,
      );
      expect(keyCalls().length).toBeGreaterThan(0);
      const card = (await client.inbox(me.id)).requests.find((r) => r.id === open[0]?.id);
      expect(card?.outcome).toBe(
        "Your API key does the work until 11:40; your session goes on now.",
      );
      // C5-left-1 (C5's review: before, the log said only 'The session started with a budget
      // of $5.00.'): the session that went on says the work ran on the key and why, once.
      const later = (await first.rt.store.session.forProject(project.id, { limit: 10 })).filter(
        (s) => s.id !== sessionId,
      );
      const lines: string[] = [];
      for (const s of later)
        for (const e of await client.sessionEvents(s.id))
          if (e.type === "billing.switch" && e.audience !== "detail") lines.push(e.text);
      expect(lines).toEqual([
        '"Style the page" goes on with your API key from where it stopped: your subscription is at its limit until 11:40, and you said yes.',
      ]);
      // CS-6: the session that went on says so under its spend, and the drawer's run on the key.
      await settleSessions(first.rt);
      const went = await client.session(later[0]?.id ?? "");
      expect(went.switchLine).toMatch(
        /^Your API key took over at \d\d:\d\d \(your subscription's limit\): (\$\d+\.\d\d|less than \$0\.01) of (\$\d+\.\d\d|less than \$0\.01)\.$/,
      );
      const styleId = (await client.tasks(project.id)).find(
        (t) => t.title === "Style the page",
      )?.id;
      const runLines = (await client.task(styleId ?? "")).runs
        .map((r) => r.switchLine)
        .filter(Boolean);
      expect(runLines.length).toBeGreaterThan(0);
      for (const l of runLines)
        expect(l).toMatch(
          /^On your API key after your subscription's limit · (\$\d+\.\d\d|less than \$0\.01)$/,
        );
      expect((await client.session(sessionId)).switchLine).toBeNull();
      const source = (
        await first.rt.store.billingSource.list({ human_id: first.rt.human.id }, { limit: 10 })
      ).find((r) => r.kind === "subscription");
      expect((source?.limits as { grant?: { by?: string } } | undefined)?.grant?.by).toBe("start");
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    // Composed again before 11:40: the yes stands, the dialog says so and a new Start runs on the key.
    const second = await composeCs({
      home: first.home,
      vault: first.vault,
      clock: first.clock,
      sdkQuery: claudeCodeAtLimit(sdkCalls),
      standIn: first.standIn,
    });
    try {
      await addReady(second.client, projectId, "Add a footer");
      const check = await second.client.startCheck(projectId);
      expect(check.credential?.line).toMatch(
        /^You said yes to your API key until 11:40, so this runs on it \((about \$\d+\.\d\d|less than \$0\.01)\)\.$/,
      );
      expect(check.credential?.runOut).toBeNull();
    } finally {
      await second.rt.close();
    }
  }, 120_000);

  it("CS-4: the plan card's foot line says what happens if the first choice runs out, its run-out form while it is out, and follows a preset change without a restart", async () => {
    const both = await composeWithRolePlayer(
      {},
      {
        vault: new MemoryVault({ anthropic_subscription_token: oauth, anthropic_api_key: apiKey }),
      },
    );
    const { rt, client } = both;
    try {
      await setPolicyCs(client, "subscription_then_ask");
      const brief = "A small web page that shows a quote of the day.";
      const project = await client.createProject({
        name: "Quote page",
        goal: goalFromBrief(brief),
        brief,
        intake: true,
      });
      await rt.intake.inFlight(project.id);
      const me = await client.me();
      const card = async () =>
        (await client.inbox(me.id)).requests.find(
          (r) => r.projectId === project.id && r.status === "open" && r.planTasks,
        );
      expect((await card())?.planCredentialLine).toBe(
        "If your subscription runs out, you are asked before your API key is used.",
      );
      // The per-task runs-on lines are the chooser's, unchanged.
      const until = new Date(rt.clock.now() + 40 * 60_000).toISOString();
      await restSubscription(rt, until);
      const at = clockTime(until, rt.human.timezone, rt.clock.now());
      // l4-cred-screens (L4-creds-15): with the plan's figure, as the ask card says it.
      expect((await card())?.planCredentialLine).toMatch(
        new RegExp(
          // W8f-left-34: within 100 characters (was ": you are asked before your API key is used").
          `^Your subscription is at its limit until ${at}: your API key needs your yes \\(about \\$\\d+\\.\\d\\d\\)\\.$`,
        ),
      );
      await setPolicyCs(client, "subscription_then_wait");
      expect((await card())?.planCredentialLine).toBe(
        `Your subscription is at its limit until ${at}: the work waits for it.`,
      );
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  describe("w8-l4-leftovers, wave 8: the plan card's foot line under 'API key first, then subscription' (L4i-left-32)", () => {
    // L4d-left-1: with the key resting, the foot line said "your subscription does the work
    // meanwhile" for a plan whose tasks only the key can do here (code tasks with commands set
    // to the API key), beside each task's own "Waits until ..." line.
    it("says the work waits for the key when only it can do the plan's tasks", async () => {
      const both = await composeWithRolePlayer(
        {},
        {
          vault: new MemoryVault({
            anthropic_subscription_token: oauth,
            anthropic_api_key: apiKey,
          }),
        },
      );
      const { rt, client } = both;
      try {
        await setPolicyCs(client, "key_then_subscription");
        const commands = await client.executeCommands({
          commands: [{ name: "settings.set", params: { key: "code_commands", value: "api_key" } }],
          wordsUsed: "Settings: Code tasks that need commands to the API key",
          source: "ui",
        });
        if (commands.status === "pending")
          await client.confirmCommand(commands.pendingId ?? "", { answer: "tap" });
        const brief = "A small web page that shows a quote of the day.";
        const project = await client.createProject({
          name: "Quote page",
          goal: goalFromBrief(brief),
          brief,
          intake: true,
        });
        await rt.intake.inFlight(project.id);
        const me = await client.me();
        const card = async () =>
          (await client.inbox(me.id)).requests.find(
            (r) => r.projectId === project.id && r.status === "open" && r.planTasks,
          );
        const key = (
          await rt.store.billingSource.list({ human_id: rt.human.id }, { limit: 10 })
        ).find((r) => r.kind === "api_key");
        const until = new Date(rt.clock.now() + 40 * 60_000).toISOString();
        await rt.store.billingSource.update(key?.id ?? "", key?.version ?? 0, {
          limits: { ...(key?.limits as Record<string, unknown>), restingUntil: until } as never,
        });
        const at = clockTime(until, rt.human.timezone, rt.clock.now());
        const shown = await card();
        const tasks = shown?.planTasks ?? [];
        const placed = tasks.filter((t) => t.runsOn);
        const held = placed.filter((t) => t.runsOn?.kind === "api_key");
        expect(placed.length).toBeGreaterThan(0);
        if (held.length === placed.length)
          expect(shown?.planCredentialLine).toBe(
            `Your API key is at its limit until ${at}: the work waits for it.`,
          );
        else
          expect(shown?.planCredentialLine).toBe(
            `Your API key is at its limit until ${at}: your subscription does the work meanwhile. ${
              held.length === 1
                ? `"${held[0]?.title}" waits for your API key.`
                : `"${held[0]?.title}" and ${held.length - 1} more wait for your API key.`
            }`,
          );
        expect(shown?.planCredentialLine).not.toBe(
          `Your API key is at its limit until ${at}: your subscription does the work meanwhile.`,
        );
      } finally {
        await settleSessions(rt);
        await rt.close();
      }
    }, 120_000);
  });

  describe("w8-l4-leftovers-chat, wave 8: both foot lines under 'API key first, then subscription', each on a plan pinned to it (W8b-left-9 a)", () => {
    // W8b-left-9 (a): the case above branches on the stand-in's plan, so the mixed foot line
    // ('... your subscription does the work meanwhile. "X" waits for your API key.') may never
    // be asserted. Here each line has the plan that gives it: a brief with a list gets the
    // stand-in's full plan (a writer's scope, a coder's build, a tester's check and a writer's
    // README), a one-line web brief its small plan (a coder's page and a tester's check). With
    // code tasks that need commands set to the API key and the key resting, the writers' tasks
    // run on the subscription and the code tasks wait for the key.
    async function footLineOf(brief: string) {
      const both = await composeWithRolePlayer(
        {},
        {
          vault: new MemoryVault({
            anthropic_subscription_token: oauth,
            anthropic_api_key: apiKey,
          }),
        },
      );
      const { rt, client } = both;
      try {
        await setPolicyCs(client, "key_then_subscription");
        const commands = await client.executeCommands({
          commands: [{ name: "settings.set", params: { key: "code_commands", value: "api_key" } }],
          wordsUsed: "Settings: Code tasks that need commands to the API key",
          source: "ui",
        });
        if (commands.status === "pending")
          await client.confirmCommand(commands.pendingId ?? "", { answer: "tap" });
        const project = await client.createProject({
          name: "Word counter",
          goal: goalFromBrief(brief),
          brief,
          intake: true,
        });
        await rt.intake.inFlight(project.id);
        const me = await client.me();
        const key = (
          await rt.store.billingSource.list({ human_id: rt.human.id }, { limit: 10 })
        ).find((r) => r.kind === "api_key");
        const until = new Date(rt.clock.now() + 40 * 60_000).toISOString();
        await rt.store.billingSource.update(key?.id ?? "", key?.version ?? 0, {
          limits: { ...(key?.limits as Record<string, unknown>), restingUntil: until } as never,
        });
        const at = clockTime(until, rt.human.timezone, rt.clock.now());
        const shown = (await client.inbox(me.id)).requests.find(
          (r) => r.projectId === project.id && r.status === "open" && r.planTasks,
        );
        return {
          at,
          line: shown?.planCredentialLine ?? null,
          tasks: (shown?.planTasks ?? []).map((t) => ({
            title: t.title,
            specialist: t.specialist,
            on: t.runsOn?.kind ?? null,
          })),
        };
      } finally {
        await settleSessions(rt);
        await rt.close();
      }
    }

    it("a plan with a writer's task and a coder's task: the subscription does the writer's work meanwhile, and the line names the tasks that wait for the key", async () => {
      const { at, line, tasks } = await footLineOf(
        [
          "A command line tool that counts the words in a text file.",
          "",
          "- It reads the file named on the command line.",
          "- It prints the number of words.",
          "- It says so when the file is missing.",
        ].join("\n"),
      );
      // The plan this case is pinned to.
      expect(tasks.map((t) => [t.title, t.specialist, t.on])).toEqual([
        ["Write down the scope in docs/scope.md", "writer-marketing", "subscription"],
        ["Build the first working version in src/main.js", "coder", "api_key"],
        ["Add a check for src/main.js in test/main.test.js", "tester", "api_key"],
        ["Write the README with how to run it", "writer-marketing", "subscription"],
      ]);
      expect(line).toBe(
        `Your API key is at its limit until ${at}: your subscription does the work meanwhile. "Build the first working version in src/main.js" and 1 more wait for your API key.`,
      );
    }, 120_000);

    it("a plan of code tasks only: the work waits for the key", async () => {
      const { at, line, tasks } = await footLineOf(
        "A small web page that shows a quote of the day.",
      );
      expect(tasks.map((t) => [t.specialist, t.on])).toEqual([
        ["coder", "api_key"],
        ["tester", "api_key"],
      ]);
      expect(line).toBe(`Your API key is at its limit until ${at}: the work waits for it.`);
    }, 120_000);
  });

  // CS-10's walk: under "Subscription first, then API key" with the subscription at its limit,
  // the card's foot said "your API key does the work meanwhile" while each task's line said
  // "Waits until 02:43 (your subscription's limit). Press Start and the work starts then.": the
  // runs-on line read the stop without the preset. A task the key can do runs on it then.
  it("CS-4, CS-10: under 'then API key' with the subscription out, no task's line says it waits; under 'then wait' it does", async () => {
    const both = await composeWithRolePlayer(
      {},
      {
        vault: new MemoryVault({ anthropic_subscription_token: oauth, anthropic_api_key: apiKey }),
      },
    );
    const { rt, client } = both;
    try {
      await setPolicyCs(client, "subscription_then_key");
      const brief = "A small web page that shows a quote of the day.";
      const project = await client.createProject({
        name: "Quote page",
        goal: goalFromBrief(brief),
        brief,
        intake: true,
      });
      await rt.intake.inFlight(project.id);
      const me = await client.me();
      const card = async () =>
        (await client.inbox(me.id)).requests.find(
          (r) => r.projectId === project.id && r.status === "open" && r.planTasks,
        );
      const until = new Date(rt.clock.now() + 40 * 60_000).toISOString();
      await restSubscription(rt, until);
      const at = clockTime(until, rt.human.timezone, rt.clock.now());
      const first = await card();
      // l4-cred-screens (L4-creds-15): the plan's figure says what it costs.
      expect(first?.planCredentialLine).toMatch(
        new RegExp(
          `^Your subscription is at its limit until ${at}: your API key does the work meanwhile \\(about \\$\\d+\\.\\d\\d\\)\\.$`,
        ),
      );
      const lines = (first?.planTasks ?? []).map((t) => t.runsOn?.line ?? null);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) expect(line ?? "").not.toMatch(/^Waits until/);
      // Under "then wait" the same tasks wait for the reset, and say so.
      await setPolicyCs(client, "subscription_then_wait");
      const waiting = (await card())?.planTasks ?? [];
      expect(waiting.some((t) => (t.runsOn?.line ?? "").startsWith(`Waits until ${at}`))).toBe(
        true,
      );
      // l4-cred-screens (L4-creds-26, C6L-8): the card's button is "Approve and start", and its
      // task lines name it (before: "Press Start and the work starts then.").
      const lineOf = (ts: typeof waiting) => ts.map((t) => t.runsOn?.line ?? "");
      for (const line of lineOf(waiting)) expect(line).not.toContain("Press Start");
      expect(lineOf(waiting)).toContain(
        `Waits until ${at} (your subscription's limit); Approve and start keeps it for then.`,
      );
      await setPolicyCs(client, "subscription_then_ask");
      const asking = (await card())?.planTasks ?? [];
      for (const line of lineOf(asking)) expect(line).not.toContain("Press Start");
      expect(lineOf(asking)).toContain(
        `Waits until ${at} (your subscription's limit); Approve and start asks before your API key is used.`,
      );
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  // CS-8, C5-left-3 (CE-9, the owner's 7b): under "then wait", chat holds with the hold reply
  // and its one-off press; POST /chat with oneOff answers that one question on the API key (one
  // ledger row on the key, the note under it), and the next plain question holds again.
  it("CS-8: POST /chat's hold reply carries Use API key; the one-off flag answers that question on the key with its note, once", async () => {
    const { rt, client, standIn } = await composeCs();
    try {
      await restSubscription(rt, "2026-03-05T10:40:00.000Z");
      const me = await client.me();
      const agentId = (await client.agents())[0]?.id ?? "";
      const keyId = (
        await rt.store.billingSource.list({ human_id: rt.human.id }, { limit: 10 })
      ).find((r) => r.kind === "api_key")?.id;
      const keyRows = async () =>
        (await rt.store.costLedger.list({ human_id: rt.human.id } as never, { limit: 500 })).filter(
          (r) => r.billing_source_id === keyId,
        ).length;
      const keyCalls = () =>
        standIn.requests.filter((r) => r.method === "POST" && r.path === "/v1/messages").length;
      const held = await client.chat({ humanId: me.id, agentId, text: "what is next?" });
      expect(held.reply).toBe(
        "Your Claude subscription is at its limit until 11:40, so I have not answered. I can still add and change tasks.",
      );
      expect(held.oneOff?.label).toBe("Use API key");
      expect(held.oneOff?.explain).toMatch(
        /^Answers this question on your API key: (about \$\d+\.\d\d|less than \$0\.01)\.$/,
      );
      expect(keyCalls()).toBe(0);
      expect(await keyRows()).toBe(0);
      // The conversation shows the press under its newest reply.
      const conv = await client.conversation(null);
      const last = conv.turns.at(-1)?.reply;
      expect(last?.oneOff?.label).toBe("Use API key");
      const answered = await client.chat({
        humanId: me.id,
        agentId,
        text: "what is next?",
        oneOff: true,
      });
      expect(answered.reply).not.toContain("so I have not answered");
      expect(answered.oneOff ?? null).toBeNull();
      expect(answered.footer).toBe(
        "Answered with your API key: your subscription is at its limit until 11:40.",
      );
      expect(keyCalls()).toBe(1);
      expect(await keyRows()).toBe(1);
      // No grant, no card: the next plain question holds again.
      const again = await client.chat({ humanId: me.id, agentId, text: "and then?" });
      expect(again.reply).toMatch(/so I have not answered/);
      expect(keyCalls()).toBe(1);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  // CS-9 (CE-11's CostView.byCredential): Costs splits the spend by the credential that paid it,
  // from the ledger, the rows adding up to the total; the subscription's row is an estimate with
  // its share of the allowance.
  it("CS-9: GET /costs carries By credential: the key's amount, the subscription's estimate and share, adding up to the total", async () => {
    const { rt, client, clock } = await composeCs();
    try {
      const sources = await rt.store.billingSource.list({ human_id: rt.human.id }, { limit: 10 });
      const key = sources.find((s) => s.kind === "api_key");
      const sub = sources.find((s) => s.kind === "subscription");
      await rt.store.costLedger.insert({
        human_id: rt.human.id,
        billing_source_id: key?.id ?? null,
        kind: "api",
        usd_micro: 1_200_000,
        model: "claude-sonnet-5-5",
        occurred_at: clock.nowIso(),
      } as never);
      await rt.store.costLedger.insert({
        human_id: rt.human.id,
        billing_source_id: sub?.id ?? null,
        kind: "subscription",
        usd_micro: 2_100_000,
        plan_usage_share: 0.12,
        model: "claude-sonnet-5-5",
        occurred_at: clock.nowIso(),
      } as never);
      const costs = await client.costs({});
      const rows = costs.byCredential ?? [];
      expect(rows.map((r) => r.kind)).toEqual(["subscription", "api_key"]);
      expect(rows.reduce((a, r) => a + r.cost.usdMicro, 0)).toBe(costs.totals.usdMicro);
      expect(rows[0]?.words).toMatch(
        /^Your Claude subscription: \$\d+\.\d\d \(estimate, 12% of its allowance\)$/,
      );
      expect(rows[1]?.words).toBe(`Your API key: ${formatUsd(rows[1]?.cost.usdMicro ?? -1)}`);
      expect(rows[0]?.share).toBe(0.12);
    } finally {
      await rt.close();
    }
  }, 60_000);

  it("C4b-left-5: GET /projects/:id/start-check names a task whose own budget may leave too little for its review; a roomy one is not named; a budget no step fits is named as that", async () => {
    const { rt, client } = await composeCs();
    try {
      const project = await client.createProject({ name: "Club page", goal: "A club page" });
      const tight = await client.createTask(project.id, {
        title: "Add a footer line with the club's name to index.html",
        outcome: "The footer names the club",
        acceptanceCriteria: ["the footer names the club"],
        priority: "high",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 450_000,
        specialist: "coder",
        riskTier: 1,
      });
      await rt.store.task.patch(tight.id, { est_cost_usd_micro: 400_000 });
      await addReady(client, project.id, "Write the about page");
      const check = await client.startCheck(project.id);
      expect(check.reviewMayWait.map((t) => [t.taskId, t.line])).toEqual([
        [
          tight.id,
          expect.stringMatching(
            /^"Add a footer line with the club's name to index\.html": its budget of \$\d+\.\d\d may leave too little for its review, which then waits for Continue\.$/,
          ),
        ],
      ]);
      // The walk of 2026-12-23: with $0.09 it stopped before its first step, so the review is not
      // what it lacks room for.
      await client.updateTask(tight.id, {
        version: (await client.task(tight.id)).task.version,
        budgetUsdMicro: 90_000,
      });
      expect((await client.startCheck(project.id)).reviewMayWait.map((t) => t.line)).toEqual([
        expect.stringMatching(
          /^"Add a footer line with the club's name to index\.html": its budget of \$0\.09 is too small to start with\. It needs about \$\d+\.\d\d\.$/,
        ),
      ]);
    } finally {
      await rt.close();
    }
  }, 60_000);

  it("CS-3: no Use API key while the key is refused or the month's cap has no room; Use API key with a budget above what is left this month is refused and writes no yes", async () => {
    const { rt, client } = await composeCs();
    try {
      await setPolicyCs(client, "subscription_then_ask");
      const project = await client.createProject({ name: "Quote page", goal: "A quote" });
      await addReady(client, project.id, "Style the page");
      const subscription = await restSubscription(rt, resetAt);
      expect((await client.startCheck(project.id)).credential?.runOut?.use.label).toBe(
        "Use API key",
      );
      const key = (
        await rt.store.billingSource.list({ human_id: rt.human.id }, { limit: 10 })
      ).find((r) => r.kind === "api_key");
      if (!key) throw new Error("no key row");
      // The key is refused: nothing to offer, the plain wait only.
      await rt.store.billingSource.update(key.id, key.version, {
        limits: {
          ...(key.limits as Record<string, unknown>),
          refusedAt: rt.clock.nowIso(),
        } as never,
      });
      const refused = await client.startCheck(project.id);
      expect(refused.credential?.runOut ?? null).toBeNull();
      expect(JSON.stringify(refused.credential)).not.toContain("Use API key");
      const fresh = await rt.store.billingSource.mustGet(key.id);
      const { refusedAt: _r, ...limits } = fresh.limits as Record<string, unknown>;
      await rt.store.billingSource.update(fresh.id, fresh.version, { limits: limits as never });
      expect((await client.startCheck(project.id)).credential?.runOut?.use.label).toBe(
        "Use API key",
      );
      // The month's cap has no room: nothing to offer either.
      // Set as the person sets it. A01 (W8j-lce-budgetround): a typed amount has at most two
      // decimals, so the cap is $0.02, below the $0.024 booked (before: a cap of $0.024, refused
      // now in words).
      await setMonthlyCapUsd(client, 0.02);
      await rt.store.costLedger.record({
        human_id: rt.human.id,
        agent_id: rt.agent.id,
        project_id: project.id,
        session_id: null,
        task_id: null,
        run_id: null,
        kind: "api",
        usd_micro: 24_000,
        model: "fake",
      });
      expect((await client.startCheck(project.id)).credential?.runOut ?? null).toBeNull();
      // Room again, but the session's budget is above what is left this month: refused in words,
      // and no yes is written for the stop (the key is not widened by a start that never ran).
      // $0.82 less the $0.024 booked: $0.80 left this month.
      await setMonthlyCapUsd(client, 0.82, rt);
      const agentId = (await client.agents())[0]?.id ?? "";
      await expect(
        client.startSession({
          agentId,
          projectId: project.id,
          budgetUsdMicro: 2_000_000,
          useOtherCredential: true,
        }),
      ).rejects.toThrow(/more than what is left of your monthly cap/);
      const row = await rt.store.billingSource.mustGet(subscription);
      expect((row.limits as { grant?: unknown }).grant).toBeUndefined();
      expect(await rt.store.session.forProject(project.id, { limit: 5 })).toHaveLength(0);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);

  it("CS-7: GET /running shows the waiting session under 'ask' with Answer opening the card and Cancel; GET /sessions/:id's wait block says the time with Answer; the share's wait reads its time with Change the allowance", async () => {
    const sdkCalls: string[] = [];
    const { rt, client } = await composeCs({ sdkQuery: claudeCodeAtLimit(sdkCalls) });
    try {
      await setPolicyCs(client, "subscription_then_ask");
      const project = await client.createProject({ name: "Quote page", goal: "A quote" });
      await addReady(client, project.id, "Style the page");
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await eventually(
        async () =>
          !["running", "paused", "planned"].includes((await client.session(sessionId)).status),
        "the session to end to wait (at least 10 s of real time)",
        async () => (await client.session(sessionId)).status,
        20_000,
      );
      await settleSessions(rt);
      const me = await client.me();
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.status === "open" && (r.title ?? "").startsWith("Use your API key"),
      );
      expect(card).toBeDefined();
      const to = `/inbox#card-${encodeURIComponent(card?.id ?? "")}`;
      expect(await client.running()).toEqual([
        expect.objectContaining({
          projectId: project.id,
          state: "waiting",
          text: "Quote page · waiting until 11:40, then it goes on",
          cancel: true,
          links: [{ label: "Answer", to }],
        }),
      ]);
      const page = await client.session(sessionId);
      expect(page.waitBlock?.text).toBe(
        'Waiting until 11:40 (your subscription\'s limit), then it goes on with "Style the page".',
      );
      expect(page.waitBlock?.answer).toEqual({ label: "Answer", to });
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
    // The share: a person's session waiting on it reads the month's start in the person's clock.
    const share = await composeCs();
    try {
      const sub = (
        await share.rt.store.billingSource.list({ human_id: share.rt.human.id }, { limit: 10 })
      ).find((r) => r.kind === "subscription");
      await share.rt.store.costLedger.record({
        human_id: share.rt.human.id,
        agent_id: share.rt.agent.id,
        billing_source_id: sub?.id ?? null,
        kind: "subscription",
        usd_micro: 0,
        plan_usage_share: 0.95,
        model: "claude-sonnet-5-5",
      } as never);
      const project = await share.client.createProject({ name: "Quote page", goal: "A quote" });
      await addReady(share.client, project.id, "Style the page");
      // l4-cred-screens (L4-creds-18): a Start pressed while the share is known is kept for the
      // month's start ("Start on 1 Apr") and makes no session; the person's session that meets
      // the share inside it ends to wait and goes on then.
      await share.rt.runner.start({
        agentId: share.rt.agent.id,
        projectId: project.id,
        trigger: "manual",
        by: "person",
        budgetCapUsdMicro: 5_000_000,
        grant: await share.rt.sessionGrant(project.id),
      });
      await settleSessions(share.rt);
      // The clock is 5 March: the share ends on 1 April, 00:00 UTC, 02:00 in Zurich (summer time).
      expect(await share.client.running()).toEqual([
        expect.objectContaining({
          state: "waiting",
          text: "Quote page · waiting until Wed 1 Apr, 02:00, then it goes on",
          cancel: true,
          links: [{ label: "Change the allowance", to: "/settings#plan-allowance" }],
        }),
      ]);
    } finally {
      await settleSessions(share.rt);
      await share.rt.close();
    }
  }, 120_000);

  // fixup-d1109-cred-screens (the review: fix_scope's restart list names an Undo of a preset
  // after a restart; only a unit test covered undoRisk): the pick's Undo token works after the
  // daemon is composed again, and the section shows the preset before it.
  it("CS-1 (fix-up): a preset's Undo works after a restart; the section shows the earlier preset again", async () => {
    const first = await composeCs();
    let token = "";
    try {
      const done = await first.client.executeCommands({
        commands: [
          {
            name: "settings.set",
            params: { key: "credential_policy", value: "subscription_then_ask" },
          },
        ],
        wordsUsed: "Settings: Which Claude does the work to Subscription first, ask before API key",
        source: "ui",
      });
      const result =
        done.status === "pending"
          ? await first.client.confirmCommand(done.pendingId ?? "", { answer: "tap" })
          : done;
      expect(result.status, JSON.stringify(result)).toBe("done");
      token = result.undoToken ?? "";
      expect(token).not.toBe("");
      expect((await first.client.credentialPolicy()).selected).toBe("subscription_then_ask");
    } finally {
      await first.rt.close();
    }
    const second = await composeCs({ home: first.home, vault: first.vault, clock: first.clock });
    try {
      expect((await second.client.credentialPolicy()).selected).toBe("subscription_then_ask");
      const undone = await second.client.undoChange(token);
      expect(undone.status, JSON.stringify(undone)).toBe("done");
      const view = await second.client.credentialPolicy();
      expect(view.selected).toBe("subscription_then_wait");
      expect(view.nowLine).toBe("If your subscription runs out, the work waits for it.");
    } finally {
      await second.rt.close();
    }
  }, 60_000);

  // fixup-d1109-cred-screens (review blocking 1): under "ask", "Start at 11:40" kept the start
  // but the kept start's own wait filed "Use your API key until 11:40?" (keepStart's noteWait
  // asked before the person's Wait was recorded), with an urgent notification, and the reopened
  // dialog said "Waits for your answer". The person's choice is the answer for this stop.
  it("CS-3 (fix-up): under 'ask', 'Start at 11:40' is the person's Wait for this stop: one start kept and no ask card, also after a restart", async () => {
    const first = await composeCs();
    const keyCalls = () =>
      first.standIn.requests.filter((r) => r.method === "POST" && r.path === "/v1/messages");
    const asks = async (client: DaemonClient) => {
      const me = await client.me();
      return (await client.inbox(me.id)).requests
        .filter((r) => r.status === "open" && (r.title ?? "").startsWith("Use your API key"))
        .map((r) => r.title);
    };
    let projectId = "";
    try {
      await setPolicyCs(first.client, "subscription_then_ask");
      const project = await first.client.createProject({ name: "Quote page", goal: "A quote" });
      projectId = project.id;
      await addReady(first.client, project.id, "Style the page");
      await restSubscription(first.rt, resetAt);
      const check = await first.client.startCheck(project.id);
      expect(check.credential?.runOut?.lean).toBe("use");
      expect(check.credential?.runOut?.later?.label).toBe("Start at 11:40");
      const agentId = (await first.client.agents())[0]?.id ?? "";
      // "Start at 11:40", as the dialog sends it: a plain start.
      const kept = await first.client.startSession({ agentId, projectId: project.id });
      expect(kept.result).toBe("kept");
      expect(keyCalls()).toHaveLength(0);
      expect(await asks(first.client)).toEqual([]);
      // No urgent notification of a card either.
      expect(
        first.rt.notifier
          .recent({ humanId: first.rt.human.id, limit: 200 })
          .filter((r) => r.notification.kind === "request_blocking"),
      ).toEqual([]);
      const again = await first.client.startCheck(project.id);
      expect(again.blocked?.sentence ?? "").not.toMatch(/answer/);
      expect(again.credential?.runOut?.later ?? null).toBeNull();
      const card = JSON.stringify((await first.client.projects()).find((p) => p.id === projectId));
      expect(card).toContain("Starts at 11:40 (your subscription's limit)");
      expect(card).not.toContain("Waiting for you");
      // The wake (as every minute) asks nothing either.
      await first.rt.billing.waits.wake();
      expect(await asks(first.client)).toEqual([]);
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    const second = await composeCs({ home: first.home, vault: first.vault, clock: first.clock });
    try {
      await second.rt.billing.waits.wake();
      expect(await asks(second.client)).toEqual([]);
      const card = JSON.stringify((await second.client.projects()).find((p) => p.id === projectId));
      expect(card).toContain("Starts at 11:40 (your subscription's limit)");
    } finally {
      await settleSessions(second.rt);
      await second.rt.close();
    }
  }, 60_000);

  // fixup-d1109-cred-screens (review blocking 2): with the person's yes standing for the stop,
  // each task's line on the plan card said "Waits until 11:40 ... Press Start and the work
  // starts then." under a foot line that said the API key does the work meanwhile, and Approve
  // and start ran the tasks on the key at once. The lines follow the pick, as under "then API key".
  it("CS-4 (fix-up): with a yes standing for the stop, no task line of the plan card says it waits; the foot line says the yes", async () => {
    const both = await composeWithRolePlayer(
      {},
      {
        vault: new MemoryVault({ anthropic_subscription_token: oauth, anthropic_api_key: apiKey }),
      },
    );
    const { rt, client } = both;
    try {
      await setPolicyCs(client, "subscription_then_ask");
      const brief = "A small web page that shows a quote of the day.";
      const project = await client.createProject({
        name: "Quote page",
        goal: goalFromBrief(brief),
        brief,
        intake: true,
      });
      await rt.intake.inFlight(project.id);
      const me = await client.me();
      const card = async () =>
        (await client.inbox(me.id)).requests.find(
          (r) => r.projectId === project.id && r.status === "open" && r.planTasks,
        );
      const until = new Date(rt.clock.now() + 40 * 60_000).toISOString();
      await restSubscription(rt, until);
      const at = clockTime(until, rt.human.timezone, rt.clock.now());
      // Before the yes, under "ask", the tasks wait for the person's answer or the reset.
      const before = (await card())?.planTasks ?? [];
      expect(before.some((t) => (t.runsOn?.line ?? "").startsWith(`Waits until ${at}`))).toBe(true);
      // The yes, from the Start dialog's "Use API key" on another project.
      const other = await client.createProject({ name: "Recipes", goal: "Recipes" });
      await addReady(client, other.id, "Write a recipe");
      const agentId = (await client.agents())[0]?.id ?? "";
      const goes = await client.startSession({
        agentId,
        projectId: other.id,
        useOtherCredential: true,
      });
      expect(["started", "queued"]).toContain(goes.result);
      const after = await card();
      // l4-cred-screens (L4-creds-15): with the plan's figure, as the ask card says it.
      expect(after?.planCredentialLine).toMatch(
        new RegExp(
          `^Your subscription is at its limit until ${at}: you said yes, so your API key does the work meanwhile \\(about \\$\\d+\\.\\d\\d\\)\\.$`,
        ),
      );
      const lines = (after?.planTasks ?? []).map((t) => t.runsOn?.line ?? "");
      expect(lines.length).toBeGreaterThan(0);
      // Each task runs on the key the person said yes to, with no line of its own (the foot
      // line says why), as under "then API key".
      for (const t of after?.planTasks ?? [])
        expect(t.runsOn).toEqual({ kind: "api_key", line: null });
      for (const line of lines) expect(line).not.toMatch(/Waits until|Press Start/);
      // New task's runs-on line reads the same chooser: no wait either.
      const models = await client.modelSettings(undefined, project.id);
      const runsOn = models.specialists.map((x) => x.runsOn?.line ?? "");
      expect(runsOn.length).toBeGreaterThan(0);
      for (const line of runsOn) expect(line).not.toMatch(/Waits until|Press Start/);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  // fixup-d1109-cred-screens (review blocking 3): with nothing to run, start-check still offered
  // "Use API key" ("about $0.00"), and pressing it wrote the person's standing yes for the
  // stop before the start was refused: every other project's work and chat then moved onto the
  // key. The offer needs a start that runs something, and the yes is written after every refusal.
  it("CS-3 (fix-up): Use API key is offered only for a start that runs something; a start refused for nothing to run or for Stop all writes no yes", async () => {
    const { rt, client } = await composeCs();
    try {
      await setPolicyCs(client, "subscription_then_ask");
      const project = await client.createProject({ name: "Quote page", goal: "A quote" });
      await client.createTask(project.id, {
        title: "Style the page",
        outcome: "Style the page is done",
        acceptanceCriteria: ["it is done"],
        priority: "medium",
        status: "draft",
        dependsOn: [],
        budgetUsdMicro: 0,
        specialist: "coder",
        riskTier: 0,
      });
      const subscription = await restSubscription(rt, resetAt);
      const grantOfRow = async () =>
        ((await rt.store.billingSource.mustGet(subscription)).limits as { grant?: unknown }).grant;
      const agentId = (await client.agents())[0]?.id ?? "";
      const nothing = await client.startCheck(project.id);
      expect(nothing.blocked?.sentence).toBe("Nothing can run: no task is ready.");
      expect(nothing.credential?.runOut ?? null).toBeNull();
      expect(JSON.stringify(nothing.credential ?? {})).not.toContain("$0.00");
      await expect(
        client.startSession({ agentId, projectId: project.id, useOtherCredential: true }),
      ).rejects.toThrow("Nothing can run: no task is ready.");
      expect(await grantOfRow()).toBeUndefined();
      // A ready task: offered. Stop all: not offered, and the start writes no yes.
      await addReady(client, project.id, "Write the copy");
      expect((await client.startCheck(project.id)).credential?.runOut?.use.label).toBe(
        "Use API key",
      );
      await client.kill({ scope: "all", reason: "stop all from the UI" });
      expect((await client.startCheck(project.id)).credential?.runOut ?? null).toBeNull();
      await expect(
        client.startSession({ agentId, projectId: project.id, useOtherCredential: true }),
      ).rejects.toThrow(/Stop all is on/);
      expect(await grantOfRow()).toBeUndefined();
      await client.resume();
      expect(await rt.store.session.forProject(project.id, { limit: 5 })).toHaveLength(0);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);
});

describe("l4-cred-engine, run L4", () => {
  const oauth = ["sk-ant-oat01-", "l4credeng", "4".repeat(40)].join(""); // not-a-secret
  const apiKey = ["sk-ant-api03-", "l4credeng", "5".repeat(40)].join(""); // not-a-secret
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  /** The daemon as `fr daemon` composes it, no injected provider, read through the UI client. */
  async function daemon(
    clock: SimulatedClock,
    sdkQuery: NonNullable<ComposeOptions["sdkQuery"]>,
    prefix: string,
  ) {
    const home = mkdtempSync(join(tmpdir(), prefix));
    homes.push(home);
    const onKey = new ScriptedProvider([{ text: "Done on the API key. Lesson: none." }], clock);
    const standIn = messagesApiStandIn({ model: new AcceptingCriticProvider(onKey), clock });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault({ anthropic_subscription_token: oauth, anthropic_api_key: apiKey }),
      fetchImpl: standInFetch(standIn, {
        fallback: async () => new Response("not here", { status: 404 }),
      }),
      sdkQuery,
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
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
    const keyCalls = () =>
      standIn.requests.filter((r) => r.method === "POST" && r.path === "/v1/messages");
    /** A route the UI client does not call (GET /notifications/recent), read as the shell does. */
    const raw = async <T>(path: string): Promise<T> =>
      (await (
        await app.request(path, { headers: { authorization: `Bearer ${token}` } })
      ).json()) as T;
    return { rt, client, keyCalls, raw };
  }

  /** The critic's review and chat are one-turn provider calls (cred-world's reply). */
  const providerCall = (prompt: unknown, options: unknown) => {
    const o = (options ?? {}) as {
      maxTurns?: number;
      tools?: unknown[];
      systemPrompt?: { prompt?: string };
    };
    if (!(o.maxTurns === 1 && Array.isArray(o.tools) && o.tools.length === 0)) return null;
    const system = o.systemPrompt?.prompt ?? "";
    return providerReply({
      prompt: String(prompt),
      provider: true,
      review: system.includes("submit_review"),
      system,
    });
  };

  // L4-creds-3 (live check 4, LC-C24: "Use your API key until 07:26?" while every screen said
  // 08:26): the ask card's notification is built from the context the Inbox reads, in the
  // person's zone, whatever zone the machine runs in.
  // fixup-l4-cred-engine (review): with TZ unset and TZ=Europe/Zurich as the spec asks, and UTC
  // (a CI runner, a fresh install) where the machine's zone is not the person's.
  for (const tz of [undefined, "Europe/Zurich", "UTC"] as const)
    it(`L4-creds-3: the ask card's notification says its title and its reset in the person's zone (TZ ${tz ?? "unset"})`, async () => {
      const before = process.env.TZ;
      // The machine's own zone: the person's is Zurich.
      if (tz === undefined) delete process.env.TZ;
      else process.env.TZ = tz;
      const clock = new SimulatedClock("2026-11-17T06:00:00Z");
      const resetMs = Date.parse("2026-11-17T07:26:00Z");
      const sdkQuery: NonNullable<ComposeOptions["sdkQuery"]> = ({ prompt, options }) =>
        providerCall(prompt, options) ??
        (async function* () {
          yield { type: "system", subtype: "init", session_id: "sdk" };
          yield {
            type: "rate_limit_event",
            rate_limit_info: { status: "rejected", resetsAt: resetMs / 1000 },
          };
          yield {
            type: "assistant",
            error: "rate_limit",
            message: { content: [{ type: "text", text: "You've hit your limit" }] },
          };
          yield { type: "result", subtype: "success", is_error: true, result: "limit" };
          throw new Error("Claude Code returned an error result: You've hit your limit");
        })();
      const { rt, client, raw } = await daemon(clock, sdkQuery, "fr-ui-real-l4notify-");
      try {
        const me = await client.me();
        await rt.store.human.patch(me.id, {
          notify_prefs: { credential_policy: "subscription_then_ask" } as never,
        });
        const project = await client.createProject({ name: "Quote page", goal: "A quote page" });
        await client.createTask(project.id, {
          title: "Style the page",
          outcome: "The page is styled",
          acceptanceCriteria: ["it is done"],
          priority: "medium",
          status: "ready",
          dependsOn: [],
          budgetUsdMicro: 0,
          specialist: "coder",
          riskTier: 0,
        });
        const agentId = (await client.agents())[0]?.id ?? "";
        const started = await client.startSession({ agentId, projectId: project.id });
        const sessionId = started.session?.id ?? "";
        await eventually(
          async () =>
            !["running", "paused", "planned"].includes((await client.session(sessionId)).status),
          "the session to end at the limit (at least 10 s of real time)",
          async () => (await client.session(sessionId)).status,
          20_000,
        );
        const card = (await client.inbox(me.id)).requests.find(
          (r) => r.status === "open" && (r.title ?? "").startsWith("Use your API key"),
        );
        expect(card?.title).toBe("Use your API key until 08:26?");
        const { notifications } = await raw<{
          notifications: { kind: string; title: string; body: string }[];
        }>("/notifications/recent?limit=50");
        const asked = notifications.filter((n) => n.kind === "request_blocking");
        expect(asked.map((n) => n.title)).toEqual([card?.title]);
        expect(asked[0]?.body).toContain("until 08:26");
        expect(asked[0]?.body).not.toContain("07:26");
        await settleSessions(rt);
      } finally {
        await rt.close();
        if (before === undefined) delete process.env.TZ;
        else process.env.TZ = before;
      }
    }, 120_000);

  // L4-creds-1 (CE-6; the owner's D5: "Running out includes a usage limit, a plan-share cap and a
  // monthly cap"): the share reached mid-run is a stop under 'then wait', and Settings' raise of
  // the allowance (POST /settings/plan-allowance) ends it with its change line.
  it("L4-creds-1: the share reached mid-run waits under 'then wait'; raising the allowance says the session goes on, and it does", async () => {
    const clock = new SimulatedClock("2026-11-17T09:00:00Z");
    let overShare = true;
    const sdkQuery: NonNullable<ComposeOptions["sdkQuery"]> = ({ prompt, options }) => {
      // The critic's review and chat are one-turn provider calls (cred-world's reply).
      const o = (options ?? {}) as {
        maxTurns?: number;
        tools?: unknown[];
        systemPrompt?: { prompt?: string };
      };
      if (o.maxTurns === 1 && Array.isArray(o.tools) && o.tools.length === 0) {
        const system = o.systemPrompt?.prompt ?? "";
        return providerReply({
          prompt: String(prompt),
          provider: true,
          review: system.includes("submit_review"),
          system,
        });
      }
      const big = overShare;
      overShare = false;
      return (async function* () {
        yield { type: "system", subtype: "init", session_id: "sdk" };
        yield {
          type: "assistant",
          message: {
            id: big ? "m-big" : "m-small",
            model: "claude-sonnet-5-5",
            content: [{ type: "text", text: "Wrote it. Lesson: none." }],
            usage: big
              ? { input_tokens: 2_000, output_tokens: 1_000 }
              : { input_tokens: 10, output_tokens: 5 },
          },
        };
        if (big)
          yield {
            type: "assistant",
            message: {
              id: "m-after",
              model: "claude-sonnet-5-5",
              content: [{ type: "text", text: "Still writing." }],
              usage: { input_tokens: 10, output_tokens: 5 },
            },
          };
        yield { type: "result", subtype: "success", is_error: false, result: "Wrote it." };
      })();
    };
    const { rt, client, keyCalls } = await daemon(clock, sdkQuery, "fr-ui-real-l4share-");
    try {
      // $0.01 a month: the first call passes Forerunner's share of it.
      await client.setPlanAllowance(0.01);
      const project = await client.createProject({ name: "Pond notes", goal: "Pond notes" });
      await client.createTask(project.id, {
        title: "Write notes/pond.md",
        outcome: "The notes are written",
        acceptanceCriteria: ["it is done"],
        priority: "medium",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 0,
        specialist: "coder",
        riskTier: 0,
      });
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await eventually(
        async () =>
          !["running", "paused", "planned"].includes((await client.session(sessionId)).status),
        "the session to end to wait (at least 10 s of real time)",
        async () => (await client.session(sessionId)).status,
        20_000,
      );
      // No budget card that waits until the 1st; the row says the share's wait; nothing on the key.
      const me = await client.me();
      const open = (await client.inbox(me.id)).requests.filter((r) => r.status === "open");
      expect(open.map((r) => r.title)).toEqual([]);
      expect((await client.tasks(project.id)).map((t) => t.display?.label)).toEqual([
        "Waits until Tue 1 Dec (your subscription's share)",
      ]);
      expect(keyCalls()).toHaveLength(0);
      // A while later the person raises the allowance in Settings.
      await clock.advance(10 * 60_000);
      const raised = await client.setPlanAllowance(160);
      expect(raised.changeLine).toBe(
        "Your subscription's allowance is raised: your session of 10:00 goes on now.",
      );
      await eventually(
        async () => (await client.tasks(project.id)).every((t) => t.status === "done"),
        "the waiting session to go on and finish the task (at least 10 s of real time)",
        async () => (await client.tasks(project.id)).map((t) => t.status).join(", "),
        20_000,
      );
      expect(keyCalls()).toHaveLength(0);
      await settleSessions(rt);
    } finally {
      await rt.close();
    }
  }, 120_000);
});

describe("l4-cred-screens, run L4", () => {
  const oauth = ["sk-ant-oat01-", "l4credscr", "6".repeat(40)].join(""); // not-a-secret
  const apiKey = ["sk-ant-api03-", "l4credscr", "7".repeat(40)].join(""); // not-a-secret
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  /** 10:40 UTC, 11:40 in Zurich (the person's zone). */
  const resetAt = "2026-03-05T10:40:00.000Z";

  /**
   * Claude Code at its limit on its first `atLimit` calls, then it serves: a task run writes its
   * report; a one-turn provider call (the critic's review, chat) answers as cred-world's does.
   */
  const claudeCode =
    (calls: string[], atLimit = 1): NonNullable<ComposeOptions["sdkQuery"]> =>
    ({ prompt, options }) => {
      calls.push(prompt);
      const limited = calls.length <= atLimit;
      const o = (options ?? {}) as {
        maxTurns?: number;
        tools?: unknown[];
        systemPrompt?: { prompt?: string };
      };
      if (!limited && o.maxTurns === 1 && Array.isArray(o.tools) && o.tools.length === 0) {
        const system = o.systemPrompt?.prompt ?? "";
        return providerReply({
          prompt: String(prompt),
          provider: true,
          review: system.includes("submit_review"),
          system,
        }) as never;
      }
      return (async function* () {
        yield { type: "system", subtype: "init", session_id: "sdk" };
        if (limited) {
          yield {
            type: "rate_limit_event",
            rate_limit_info: { status: "rejected", resetsAt: Date.parse(resetAt) / 1000 },
          };
          yield {
            type: "assistant",
            error: "rate_limit",
            message: { content: [{ type: "text", text: "You've hit your limit" }] },
          };
          yield { type: "result", subtype: "success", is_error: true, result: "limit" };
          return;
        }
        yield {
          type: "assistant",
          message: {
            id: `m${calls.length}`,
            content: [{ type: "text", text: "Wrote it. Lesson: none." }],
            usage: { input_tokens: 10, output_tokens: 5 },
          },
        };
        yield { type: "result", subtype: "success", is_error: false, result: "Wrote it." };
      })();
    };

  /** The daemon as `fr daemon` composes it (no injected provider), read through the UI client. */
  async function composeL4(
    opts: {
      home?: string;
      clock?: SimulatedClock;
      vault?: MemoryVault;
      sdkQuery?: ComposeOptions["sdkQuery"];
      standIn?: ReturnType<typeof messagesApiStandIn>;
      billing?: ComposeOptions["billing"];
    } = {},
  ) {
    const home = opts.home ?? mkdtempSync(join(tmpdir(), "fr-ui-real-l4credscr-"));
    if (!homes.includes(home)) homes.push(home);
    const clock = opts.clock ?? new SimulatedClock("2026-03-05T08:00:00Z");
    const vault =
      opts.vault ??
      new MemoryVault({ anthropic_subscription_token: oauth, anthropic_api_key: apiKey });
    const standIn =
      opts.standIn ??
      messagesApiStandIn({
        model: new AcceptingCriticProvider(
          new ScriptedProvider([{ text: "Done on the API key. Lesson: none." }], clock),
        ),
        clock,
      });
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault,
      fetchImpl: standInFetch(standIn, {
        fallback: async () => new Response("not here", { status: 404 }),
      }),
      ...(opts.sdkQuery ? { sdkQuery: opts.sdkQuery } : {}),
      ...(opts.billing ? { billing: opts.billing } : {}),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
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
    const keyCalls = () =>
      standIn.requests.filter((r) => r.method === "POST" && r.path === "/v1/messages");
    /** A route answered as the UI's client sees it, status included. */
    const raw = async (path: string, body?: unknown) => {
      const res = await app.request(path, {
        method: body === undefined ? "GET" : "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: res.status, body: (await res.json().catch(() => null)) as unknown };
    };
    return { rt, client, home, clock, vault, standIn, keyCalls, raw };
  }

  const setPolicyL4 = async (client: DaemonClient, value: string) => {
    const r = await client.executeCommands({
      commands: [{ name: "settings.set", params: { key: "credential_policy", value } }],
      wordsUsed: `Settings: Which Claude does the work to ${value}`,
      source: "ui",
    });
    if (r.status === "pending") await client.confirmCommand(r.pendingId ?? "", { answer: "tap" });
  };
  const addTask = (
    client: DaemonClient,
    projectId: string,
    title: string,
    over: { dependsOn?: string[]; specialist?: string } = {},
  ) =>
    client.createTask(projectId, {
      title,
      outcome: `${title} is done`,
      acceptanceCriteria: ["it is done"],
      priority: "medium",
      status: "ready",
      dependsOn: over.dependsOn ?? [],
      budgetUsdMicro: 0,
      specialist: over.specialist ?? "coder",
      riskTier: 0,
    });
  /** A billing source's row rests until `until`, as the router writes it. */
  async function restSource(rt: RuntimeApp, kind: string, until: string) {
    const row = (await rt.store.billingSource.list({ human_id: rt.human.id }, { limit: 10 })).find(
      (r) => r.kind === kind,
    );
    if (!row) throw new Error(`no ${kind} row`);
    await rt.store.billingSource.update(row.id, row.version, {
      limits: { ...(row.limits as Record<string, unknown>), restingUntil: until } as never,
    });
    return row.id;
  }
  const usdIn = (s: string | null | undefined) => /about (\$\d+\.\d\d)/.exec(s ?? "")?.[1];

  // L4-creds-15 (live check 4, LC-C24: the ask card said about $0.10, the Start dialog
  // $0.15 and the plan card $0.37 for the same waiting work): one figure, the promise of the
  // task that met the stop and its follower with their review parts.
  it("L4-creds-15: the ask card's figure and the Start dialog's Use API key say the same, A and its follower B with their review parts; the dialog still names both", async () => {
    const calls: string[] = [];
    const { rt, client, keyCalls } = await composeL4({ sdkQuery: claudeCode(calls) });
    try {
      await setPolicyL4(client, "subscription_then_ask");
      const project = await client.createProject({ name: "Quote page", goal: "A quote" });
      const a = await addTask(client, project.id, "Style the page");
      await addTask(client, project.id, "Write the copy", { dependsOn: [a.id] });
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await eventually(
        async () =>
          !["running", "paused", "planned"].includes((await client.session(sessionId)).status),
        "the session to end to wait (at least 10 s of real time)",
        async () => (await client.session(sessionId)).status,
        20_000,
      );
      const me = await client.me();
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.status === "open" && (r.title ?? "").startsWith("Use your API key"),
      );
      const onCard = usdIn(card?.body);
      expect(onCard, card?.body ?? "no ask card").toBeDefined();
      const check = await client.startCheck(project.id);
      expect(check.runnable.map((t) => t.title)).toEqual(["Style the page"]);
      expect(check.later.map((t) => t.title)).toEqual(["Write the copy"]);
      expect(usdIn(check.credential?.runOut?.use.explain)).toBe(onCard);
      const both = [...check.runnable, ...check.later].reduce(
        (sum, t) => sum + t.estimate.usdMicro,
        0,
      );
      expect(Math.abs(Number(onCard?.slice(1)) - both / 1_000_000)).toBeLessThanOrEqual(0.011);
      expect(keyCalls()).toHaveLength(0);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);

  it("L4-creds-15: the plan card's foot line under 'ask' with the subscription out says the plan's figure, its tasks' figures within the work budget", async () => {
    const both = await composeWithRolePlayer(
      {},
      {
        vault: new MemoryVault({ anthropic_subscription_token: oauth, anthropic_api_key: apiKey }),
      },
    );
    const { rt, client } = both;
    try {
      await setPolicyL4(client, "subscription_then_ask");
      const brief = "A small web page that shows a quote of the day.";
      const project = await client.createProject({
        name: "Quote page",
        goal: goalFromBrief(brief),
        brief,
        intake: true,
      });
      await rt.intake.inFlight(project.id);
      const me = await client.me();
      const until = new Date(rt.clock.now() + 40 * 60_000).toISOString();
      await restSource(rt, "subscription", until);
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.projectId === project.id && r.status === "open" && r.planTasks,
      );
      const figure = usdIn(card?.planCredentialLine);
      expect(figure, card?.planCredentialLine ?? "no plan card").toBeDefined();
      const check = await client.startCheck(project.id);
      const planned = Math.min(
        (card?.planTasks ?? []).reduce((s, t) => s + (t.estimateUsdMicro ?? 0), 0),
        check.workBudget.usdMicro,
      );
      expect(Math.abs(Number(figure?.slice(1)) - planned / 1_000_000)).toBeLessThan(0.011);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  // L4-creds-16 (CS-5's needs form, run C decision 55: never cut): under "API key first, then
  // subscription" with the key at its limit, a research task only the key can do here (its page
  // reading: the subscription cannot read pages on this install) waits for the key and says why
  // on its row, the project's status line and the bar, also after a restart.
  it("L4-creds-16: a task only the resting API key can do says why it waits on GET /projects/:id/tasks, the status line and GET /running, the same after composing again", async () => {
    // This install reads pages only on the key, and the key does not search (one need).
    const billing = { facts: { subscriptionPages: false, keySearch: false } };
    const first = await composeL4({ billing });
    let projectId = "";
    const row = "Waits for your API key: only it can read web pages here.";
    try {
      await setPolicyL4(first.client, "key_then_subscription");
      await restSource(first.rt, "api_key", resetAt);
      const project = await first.client.createProject({ name: "Map notes", goal: "Notes" });
      projectId = project.id;
      await addTask(first.client, project.id, "Research the sources", {
        specialist: "researcher",
      });
      // The person's session meets the key's stop inside it (a Start pressed while the stop is
      // known is kept for its end, L4-creds-18).
      await first.rt.runner.start({
        agentId: first.rt.agent.id,
        projectId: project.id,
        trigger: "manual",
        by: "person",
        budgetCapUsdMicro: 5_000_000,
        grant: await first.rt.sessionGrant(project.id),
      });
      const task = (await first.client.tasks(project.id)).find(
        (t) => t.title === "Research the sources",
      );
      expect(task?.display?.label).toBe(row);
      expect(task?.display?.detail).toBe(
        "Your API key is at its limit until 11:40; then your session goes on.",
      );
      // The person's session waits to go on: the status line names the need.
      const card = await first.client.project(project.id);
      expect(card.statusLine?.text).toBe(
        "Waiting for your API key (only it can read web pages here), then it goes on",
      );
      const entry = (await first.client.running()).find((r) => r.projectId === project.id);
      expect(entry?.state).toBe("waiting");
      expect(entry?.explain).toBe("Only your API key can read web pages here.");
      expect(first.keyCalls()).toHaveLength(0);
      await settleSessions(first.rt);
    } finally {
      await first.rt.close();
    }
    // Composed again on the same home: the wait and its need are read the same.
    const second = await composeL4({
      home: first.home,
      vault: first.vault,
      clock: first.clock,
      billing,
    });
    try {
      const task = (await second.client.tasks(projectId)).find(
        (t) => t.title === "Research the sources",
      );
      expect(task?.display?.label).toBe(row);
      expect((await second.client.project(projectId)).statusLine?.text).toBe(
        "Waiting for your API key (only it can read web pages here), then it goes on",
      );
      const entry = (await second.client.running()).find((r) => r.projectId === projectId);
      expect(entry?.explain).toBe("Only your API key can read web pages here.");
    } finally {
      await second.rt.close();
    }
  }, 120_000);

  // L4-creds-17 (live check 4, LC-C26: under "API key first, then subscription" with the key at
  // its limit the Start dialog said nothing of which Claude does the work): the 'next' branch
  // names the stop in either direction, and Start runs on the subscription.
  it("L4-creds-17: key first with the key resting: the dialog's line names the key's limit and the subscription, and Start runs on the subscription", async () => {
    const calls: string[] = [];
    const { rt, client, keyCalls } = await composeL4({ sdkQuery: claudeCode(calls, 0) });
    try {
      await setPolicyL4(client, "key_then_subscription");
      const project = await client.createProject({ name: "Quote page", goal: "A quote" });
      await addTask(client, project.id, "Style the page");
      await restSource(rt, "api_key", resetAt);
      const check = await client.startCheck(project.id);
      expect(check.credential?.line).toMatch(
        /^Your API key is at its limit until 11:40, so this runs on your subscription \((about \$\d+\.\d\d|less than \$0\.01)\)\.$/,
      );
      expect(check.blocked).toBeNull();
      expect(check.credential?.runOut).toBeNull();
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await eventually(
        async () => (await client.tasks(project.id)).every((t) => t.status === "done"),
        "the task to run on the subscription (at least 10 s of real time)",
        async () => (await client.tasks(project.id)).map((t) => t.status).join(", "),
        20_000,
      );
      expect(keyCalls()).toHaveLength(0);
      const runs = await rt.store.run.list({ session_id: sessionId } as never, { limit: 20 });
      const work = runs.filter((r) => r.specialist !== "critic");
      expect(work.length).toBeGreaterThan(0);
      for (const r of work) {
        const source = r.billing_source_id
          ? await rt.store.billingSource.get(r.billing_source_id)
          : undefined;
        expect(source?.kind).toBe("subscription");
      }
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);

  // fixup-l4-cred-screens (the review's blocking #3; L4-creds-17, design §1 "what the app says is
  // true now"): under "API key first, then subscription" with the key resting, work that only the
  // key can do here does not run on the subscription; it waits for the key. The dialog said "...,
  // so this runs on your subscription (about $0.06)." beside "Nothing can run until 11:40
  // (your API key's limit). ...". Both forms of such work: commands set to the API key, and a
  // task that needs the person's answers (the subscription cannot ask while it works).
  it("L4-creds-17: key first with the key resting and work only the key can do: the dialog says only that nothing can run until the key is back", async () => {
    const calls: string[] = [];
    const { rt, client, keyCalls } = await composeL4({ sdkQuery: claudeCode(calls, 0) });
    try {
      await setPolicyL4(client, "key_then_subscription");
      const commands = await client.executeCommands({
        commands: [{ name: "settings.set", params: { key: "code_commands", value: "api_key" } }],
        wordsUsed: "Settings: Code tasks that need commands to the API key",
        source: "ui",
      });
      if (commands.status === "pending")
        await client.confirmCommand(commands.pendingId ?? "", { answer: "tap" });
      const project = await client.createProject({ name: "Tool notes", goal: "Notes" });
      await addTask(client, project.id, "Write the tool notes");
      await restSource(rt, "api_key", resetAt);
      const check = await client.startCheck(project.id);
      expect(check.blocked?.sentence).toBe(
        "Nothing can run until 11:40 (your API key's limit). Press Start at 11:40 and the work starts then.",
      );
      expect(check.credential?.line ?? null).toBeNull();
      expect(check.credential?.runOut ?? null).toBeNull();
      expect(JSON.stringify(check.credential)).not.toContain("runs on your subscription");
      // The sibling, New task's line for a coder task here (the plan card's task lines read the
      // same chooser): it waits for the key. Before: "Runs on your Claude subscription, where
      // commands cannot run: this task's tests will not run." for work the pick holds for the key.
      const waitsLine =
        "Waits until 11:40 (your API key's limit). Press Start and the work starts then.";
      const models = await client.modelSettings(undefined, project.id);
      expect(models.specialists.find((s) => s.name === "coder")?.runsOn).toEqual({
        kind: "api_key",
        line: waitsLine,
      });
      // A task that needs the person's answers, with commands back on the person's order: only
      // the key can ask while it works.
      const back = await client.executeCommands({
        commands: [
          { name: "settings.set", params: { key: "code_commands", value: "first_choice" } },
        ],
        wordsUsed: "Settings: Code tasks that need commands to my first choice anyway",
        source: "ui",
      });
      if (back.status === "pending")
        await client.confirmCommand(back.pendingId ?? "", { answer: "tap" });
      const asks = await client.createProject({ name: "Palette", goal: "Colours" });
      await client.createTask(asks.id, {
        title: "Choose the colours",
        outcome: "The palette needs your decision on the colours",
        acceptanceCriteria: ["it is done"],
        priority: "medium",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 0,
        specialist: "coder",
        riskTier: 0,
      });
      const asked = await client.startCheck(asks.id);
      expect(asked.blocked?.sentence).toBe(
        "Nothing can run until 11:40 (your API key's limit). Press Start at 11:40 and the work starts then.",
      );
      expect(asked.credential?.line ?? null).toBeNull();
      const typed = await client.modelSettings(undefined, asks.id, {
        title: "Choose the colours",
        outcome: "The palette needs your decision on the colours",
      });
      expect(typed.specialists.find((s) => s.name === "coder")?.runsOn?.line).toBe(waitsLine);
      // A task the subscription can do here still runs there, and the dialog says so.
      const plain = await client.createProject({ name: "Quote page", goal: "A quote" });
      await addTask(client, plain.id, "Style the page");
      expect((await client.startCheck(plain.id)).credential?.line).toMatch(
        /^Your API key is at its limit until 11:40, so this runs on your subscription \((about \$\d+\.\d\d|less than \$0\.01)\)\.$/,
      );
      expect(calls).toHaveLength(0);
      expect(keyCalls()).toHaveLength(0);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);

  describe("w8-l4-leftovers, wave 8: mixed work under 'API key first, then subscription' (L4i-left-32)", () => {
    // L4d-left-1: with the key resting and mixed work, the Start dialog said the work runs on the
    // subscription, and its figure covered the task only the key can do here (reading web pages).
    it("names what waits for the key and gives no figure for it", async () => {
      const calls: string[] = [];
      const { rt, client, keyCalls } = await composeL4({ sdkQuery: claudeCode(calls, 0) });
      try {
        await setPolicyL4(client, "key_then_subscription");
        // Code tasks that need commands go to the API key: a coder task only the key can do here.
        const commands = await client.executeCommands({
          commands: [{ name: "settings.set", params: { key: "code_commands", value: "api_key" } }],
          wordsUsed: "Settings: Code tasks that need commands to the API key",
          source: "ui",
        });
        if (commands.status === "pending")
          await client.confirmCommand(commands.pendingId ?? "", { answer: "tap" });
        const alone = await client.createProject({ name: "Launch", goal: "A post" });
        await addTask(client, alone.id, "Write the launch post", {
          specialist: "writer-marketing",
        });
        const mixed = await client.createProject({ name: "Tool notes", goal: "Notes" });
        await addTask(client, mixed.id, "Write the launch post", {
          specialist: "writer-marketing",
        });
        await addTask(client, mixed.id, "Write the tool notes");
        await restSource(rt, "api_key", resetAt);
        const plain = (await client.startCheck(alone.id)).credential?.line ?? "";
        expect(plain).toMatch(
          /^Your API key is at its limit until 11:40, so this runs on your subscription \((about \$\d+\.\d\d|less than \$0\.01)\)\.$/,
        );
        const check = await client.startCheck(mixed.id);
        const line = check.credential?.line ?? "";
        expect(line).toMatch(
          /^Your API key is at its limit until 11:40, so this runs on your subscription \((about \$\d+\.\d\d|less than \$0\.01)\)\. "Write the tool notes" waits for your API key\.$/,
        );
        // The figure is the subscription's work alone, as for the project without the key's task.
        expect(/\((.*)\)\./.exec(line)?.[1]).toBe(/\((.*)\)\./.exec(plain)?.[1]);
        expect(check.blocked).toBeNull();
        expect(calls).toHaveLength(0);
        expect(keyCalls()).toHaveLength(0);
      } finally {
        await settleSessions(rt);
        await rt.close();
      }
    }, 60_000);
  });

  // L4-creds-18 (C6L-2: "Start on 1 Dec" at the share's stop started a session that stopped at
  // once): the start is kept for the month's start as "Start at 15:40" is for a limit, and starts
  // exactly one session then, also after a restart.
  it("L4-creds-18: 'Start on 1 Apr' at the share's stop keeps the start (no session row); at the month's start exactly one session starts, after composing again", async () => {
    const calls: string[] = [];
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const first = await composeL4({ clock, sdkQuery: claudeCode(calls, 0) });
    let projectId = "";
    try {
      const sub = (
        await first.rt.store.billingSource.list({ human_id: first.rt.human.id }, { limit: 10 })
      ).find((r) => r.kind === "subscription");
      await first.rt.store.costLedger.record({
        human_id: first.rt.human.id,
        agent_id: first.rt.agent.id,
        billing_source_id: sub?.id ?? null,
        kind: "subscription",
        usd_micro: 0,
        plan_usage_share: 0.95,
        model: "claude-sonnet-5-5",
      } as never);
      const project = await first.client.createProject({ name: "Quote page", goal: "A quote" });
      projectId = project.id;
      await addTask(first.client, project.id, "Style the page");
      const check = await first.client.startCheck(project.id);
      expect(check.credential?.runOut?.later?.label).toBe("Start on 1 Apr");
      // "Start on 1 Apr" sends a plain start, as the dialog does.
      const agentId = (await first.client.agents())[0]?.id ?? "";
      const kept = await first.client.startSession({ agentId, projectId: project.id });
      expect(kept.result).toBe("kept");
      expect(kept.sentence).toBe("A session of Quote page starts at Wed 1 Apr, 02:00.");
      const rows = async (rt: RuntimeApp) =>
        (await rt.store.session.forProject(projectId, { limit: 20 })).filter(
          (s) => !isIntakeSession(s),
        );
      expect(await rows(first.rt)).toHaveLength(0);
      expect(first.keyCalls()).toHaveLength(0);
      await settleSessions(first.rt);
    } finally {
      await first.rt.close();
    }
    // Composed again on the same home: the kept start starts exactly one session on the 1st.
    const second = await composeL4({
      home: first.home,
      vault: first.vault,
      clock,
      sdkQuery: claudeCode(calls, 0),
    });
    try {
      clock.set(Date.parse("2026-04-01T00:01:00Z"));
      expect(await second.rt.billing.waits.wake()).toBe(1);
      expect(await second.rt.billing.waits.wake()).toBe(0);
      await eventually(
        async () => (await second.client.tasks(projectId)).every((t) => t.status === "done"),
        "the kept start's session to run the task (at least 10 s of real time)",
        async () => (await second.client.tasks(projectId)).map((t) => t.status).join(", "),
        20_000,
      );
      const sessions = (await second.rt.store.session.forProject(projectId, { limit: 20 })).filter(
        (s) => !isIntakeSession(s),
      );
      expect(sessions).toHaveLength(1);
      await settleSessions(second.rt);
    } finally {
      await second.rt.close();
    }
  }, 120_000);

  // L4-creds-18 (C6L-5: "Change the allowance" was only on the run bar): the person's session
  // that met the share waits to go on; the project's status line and the session page's wait
  // block offer Change the allowance too.
  it("L4-creds-18: the share's wait offers Change the allowance on the status line and the session page's wait block", async () => {
    const calls: string[] = [];
    const { rt, client } = await composeL4({ sdkQuery: claudeCode(calls, 0) });
    try {
      const sub = (
        await rt.store.billingSource.list({ human_id: rt.human.id }, { limit: 10 })
      ).find((r) => r.kind === "subscription");
      await rt.store.costLedger.record({
        human_id: rt.human.id,
        agent_id: rt.agent.id,
        billing_source_id: sub?.id ?? null,
        kind: "subscription",
        usd_micro: 0,
        plan_usage_share: 0.95,
        model: "claude-sonnet-5-5",
      } as never);
      const project = await client.createProject({ name: "Quote page", goal: "A quote" });
      await addTask(client, project.id, "Style the page");
      await addTask(client, project.id, "Write the copy");
      const r = await rt.runner.start({
        agentId: rt.agent.id,
        projectId: project.id,
        trigger: "manual",
        by: "person",
        budgetCapUsdMicro: 5_000_000,
        grant: await rt.sessionGrant(project.id),
      });
      await settleSessions(rt);
      const allowance = { label: "Change the allowance", to: "/settings#plan-allowance" };
      const card = await client.project(project.id);
      expect(card.statusLine?.text).toBe(
        "Waiting until Wed 1 Apr, 02:00 (your subscription's share), then it goes on",
      );
      expect(card.statusLine?.action).toEqual({ kind: "link", ...allowance });
      const block = (await client.session(r.sessionId)).waitBlock;
      expect(block?.state).toBe("goes_on");
      expect(block?.answer).toEqual(allowance);
      expect(block?.action).toBe("cancel");
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);

  // L4a-left-1, L4a-left-2 (l4-cred-engine's leftovers): with the subscription refused and the
  // person's session kept to go on, a start from the API, the phone or Continue gets the Start
  // dialog's sentence (not the kept session's), and the kept wait names the person's step.
  it("L4a-left-1/2: a refused sign-in with the session kept: POST /sessions says the dialog's sentence (400 validation); the kept wait names the step", async () => {
    const { rt, client, raw } = await composeL4();
    try {
      const sub = (
        await rt.store.billingSource.list({ human_id: rt.human.id }, { limit: 10 })
      ).find((r) => r.kind === "subscription");
      if (!sub) throw new Error("no subscription row");
      await rt.store.billingSource.update(sub.id, sub.version, {
        limits: {
          ...(sub.limits as Record<string, unknown>),
          refusedAt: rt.clock.nowIso(),
        } as never,
      });
      const project = await client.createProject({ name: "Quote page", goal: "A quote" });
      await addTask(client, project.id, "Style the page");
      await rt.runner.start({
        agentId: rt.agent.id,
        projectId: project.id,
        trigger: "manual",
        by: "person",
        budgetCapUsdMicro: 5_000_000,
        grant: await rt.sessionGrant(project.id),
      });
      await settleSessions(rt);
      expect(await rt.continuations.waiting(project.id)).toBe(
        "Your session of 09:00 goes on by itself once you sign in again in Settings.",
      );
      const dialog = (await client.startCheck(project.id)).blocked?.sentence;
      expect(dialog).toBe("Nothing can run until you save a new Claude sign-in in Settings.");
      const agentId = (await client.agents())[0]?.id ?? "";
      const refused = await raw("/sessions", { agentId, projectId: project.id });
      expect(refused.status).toBe(400);
      expect(refused.body).toMatchObject({ code: "validation", message: dialog });
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);

  // L4-creds-21 (C6L-9): a start refused for nothing to run answers 400 "validation" (before:
  // 409 "conflict"), with the Start dialog's sentence.
  it("L4-creds-21: POST /sessions with nothing to run answers 400 validation with the dialog's sentence", async () => {
    const { rt, client, raw } = await composeL4();
    try {
      const project = await client.createProject({ name: "Empty", goal: "Nothing yet" });
      const sentence = (await client.startCheck(project.id)).blocked?.sentence;
      expect(sentence).toBeTruthy();
      const agentId = (await client.agents())[0]?.id ?? "";
      const refused = await raw("/sessions", { agentId, projectId: project.id });
      expect(refused.status).toBe(400);
      expect(refused.body).toMatchObject({ code: "validation", message: sentence });
      // The UI's client reads the same sentence.
      const err = await client
        .startSession({ agentId, projectId: project.id })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).status).toBe(400);
      expect((err as ApiError).message).toBe(sentence);
    } finally {
      await rt.close();
    }
  }, 60_000);

  // L4-creds-25 (live check 4's LC-C25: Costs said "Your API key: $0.00" beside "less than
  // $0.01" for three small rows): By credential follows the money rule (design §5 rule 7).
  it("L4-creds-25: GET /costs' By credential reads 'Your API key: less than $0.01' for three small rows, and no $0.00 for an amount above zero", async () => {
    const { rt, client, clock } = await composeL4();
    try {
      const project = await client.createProject({ name: "Quote page", goal: "A quote" });
      const key = (
        await rt.store.billingSource.list({ human_id: rt.human.id }, { limit: 10 })
      ).find((s) => s.kind === "api_key");
      // The live check's three API rows, each far under a cent.
      for (const usd of [1665, 181, 189])
        await rt.store.costLedger.insert({
          human_id: rt.human.id,
          project_id: project.id,
          billing_source_id: key?.id ?? null,
          kind: "api",
          usd_micro: usd,
          model: "claude-sonnet-5-5",
          occurred_at: clock.nowIso(),
        } as never);
      const costs = await client.costs({ projectId: project.id });
      const rows = costs.byCredential ?? [];
      expect(rows.map((r) => r.kind)).toEqual(["api_key"]);
      expect(rows[0]?.cost.usdMicro ?? 0).toBeGreaterThan(0);
      expect(rows[0]?.words).toBe("Your API key: less than $0.01");
      // Nothing the Costs tab shows in words reads $0.00 for the spend above zero.
      expect(rows.map((r) => r.words).join(" ")).not.toMatch(/\$0\.00/);
    } finally {
      await rt.close();
    }
  }, 60_000);

  // L4-creds-26 (C6L-8): under "ask" with the key able to run, the header said "nothing runs
  // until 11:40" beside a dialog that offers Use API key; after "Start at 11:40" the reopened
  // dialog said "...; then your session goes on." for a start that is no session yet.
  it("L4-creds-26: under 'ask' the header names the stop and the ask; after Start at 11:40 the dialog reads when it starts, with Cancel", async () => {
    const { rt, client, keyCalls } = await composeL4();
    try {
      await setPolicyL4(client, "subscription_then_ask");
      const project = await client.createProject({ name: "Quote page", goal: "A quote" });
      await addTask(client, project.id, "Style the page");
      await addTask(client, project.id, "Write the copy");
      await restSource(rt, "subscription", resetAt);
      const header = (await client.project(project.id)).statusLine;
      expect(header?.text).toBe(
        "Ready: 2 tasks; your subscription is at its limit until 11:40; Start asks first",
      );
      expect(header?.text ?? "").not.toMatch(/nothing runs/);
      expect(header?.action).toEqual({ kind: "start", label: "Continue", to: null });
      // The dialog offers what the header says: Use API key, or Start at 11:40.
      const check = await client.startCheck(project.id);
      expect(check.credential?.runOut?.use.label).toBe("Use API key");
      expect(check.credential?.runOut?.later?.label).toBe("Start at 11:40");
      // "Start at 11:40" keeps the person's start: the reopened dialog says when it starts, with
      // its Cancel, and never that "your session goes on".
      const agentId = (await client.agents())[0]?.id ?? "";
      const kept = await client.startSession({ agentId, projectId: project.id });
      expect(kept.result).toBe("kept");
      const again = await client.startCheck(project.id);
      expect(again.blocked?.sentence).toBe("Starts at 11:40 (your subscription's limit).");
      expect(again.blocked?.kept).toBe(true);
      expect(JSON.stringify(again.blocked)).not.toContain("your session goes on");
      expect((await client.project(project.id)).statusLine?.text).toBe(
        "Starts at 11:40 (your subscription's limit)",
      );
      expect(keyCalls()).toHaveLength(0);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);

  // L4-creds-19 (live check 4's LC-C25, C6L-6): chat's one-off "Use API key" sent the held
  // question again as a new turn: it showed twice, stayed twice after a reload, and the model got
  // the question twice with the hold reply ("so I have not answered") between them.
  it("L4-creds-19: chat's one-off Use API key answers the held question in its place: it shows once, after composing again too, and reaches the model once", async () => {
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const scripted = new ScriptedProvider([{ text: "Next is the quote page." }], clock);
    const standIn = messagesApiStandIn({ model: new AcceptingCriticProvider(scripted), clock });
    const first = await composeL4({ clock, standIn });
    const said = "what is next?";
    try {
      await restSource(first.rt, "subscription", resetAt);
      const me = await first.client.me();
      const agentId = (await first.client.agents())[0]?.id ?? "";
      const held = await first.client.chat({ humanId: me.id, agentId, text: said });
      expect(held.reply).toMatch(/so I have not answered/);
      expect(held.oneOff?.label).toBe("Use API key");
      // The press, as the conversation sends it: the same question, the one-off flag and the
      // held turn it answers.
      const answered = await first.client.chat({
        humanId: me.id,
        agentId,
        text: said,
        oneOff: true,
        heldTurn: held.transcriptId,
      });
      expect(answered.reply).toContain("Next is the quote page.");
      const once = async (client: DaemonClient) => {
        const turns = (await client.conversation(null)).turns;
        expect(turns.filter((t) => t.said === said)).toHaveLength(1);
        expect(JSON.stringify(turns)).not.toContain("so I have not answered");
        expect(turns.at(-1)?.reply?.text ?? "").toContain("Next is the quote page.");
      };
      await once(first.client);
      // The model got the question once, without the hold reply before it.
      const messages = (scripted.calls.at(-1)?.messages ?? []).map((m) => ({
        role: m.role,
        text: typeof m.content === "string" ? m.content : JSON.stringify(m.content),
      }));
      expect(messages.filter((m) => m.role === "user" && m.text.includes(said))).toHaveLength(1);
      expect(messages.some((m) => m.text.includes("so I have not answered"))).toBe(false);
      await settleSessions(first.rt);
    } finally {
      await first.rt.close();
    }
    const second = await composeL4({ home: first.home, clock, vault: first.vault, standIn });
    try {
      const turns = (await second.client.conversation(null)).turns;
      expect(turns.filter((t) => t.said === said)).toHaveLength(1);
      expect(JSON.stringify(turns)).not.toContain("so I have not answered");
    } finally {
      await second.rt.close();
    }
  }, 60_000);

  // fixup-l4-cred-screens (the review's blocking #2; L4-creds-19): two held questions, then the
  // press on the newest. The app's own hold reply under the first one reached the model as an
  // assistant turn ("... so I have not answered. I can still add and change tasks."): words the
  // model never wrote, in its history. The history leaves out every hold reply; the conversation
  // still shows the first question with its hold reply, and the answered one once.
  it("L4-creds-19: with two held questions, the press on the newest reaches the model with no hold reply in its history, after composing again too", async () => {
    const clock = new SimulatedClock("2026-03-05T08:00:00Z");
    const scripted = new ScriptedProvider([{ text: "It has cost $0.40 so far." }], clock);
    const standIn = messagesApiStandIn({ model: new AcceptingCriticProvider(scripted), clock });
    const first = await composeL4({ clock, standIn });
    const earlier = "which task is next?";
    const said = "how much has this project cost?";
    const modelSaw = () =>
      (scripted.calls.at(-1)?.messages ?? []).map((m) => ({
        role: m.role,
        text: typeof m.content === "string" ? m.content : JSON.stringify(m.content),
      }));
    let home = "";
    try {
      await restSource(first.rt, "subscription", resetAt);
      const me = await first.client.me();
      const agentId = (await first.client.agents())[0]?.id ?? "";
      const one = await first.client.chat({ humanId: me.id, agentId, text: earlier });
      expect(one.reply).toMatch(/so I have not answered/);
      const two = await first.client.chat({ humanId: me.id, agentId, text: said });
      expect(two.reply).toMatch(/so I have not answered/);
      expect(two.oneOff?.label).toBe("Use API key");
      const answered = await first.client.chat({
        humanId: me.id,
        agentId,
        text: said,
        oneOff: true,
        heldTurn: two.transcriptId,
      });
      expect(answered.reply).toContain("It has cost $0.40 so far.");
      // The model's request: the pressed question once, and no line the model never wrote.
      const messages = modelSaw();
      expect(messages.filter((m) => m.role === "user" && m.text.includes(said))).toHaveLength(1);
      expect(messages.some((m) => m.text.includes("so I have not answered"))).toBe(false);
      expect(messages.some((m) => m.text.includes("I can still add and change tasks"))).toBe(false);
      expect(messages.filter((m) => m.role === "assistant")).toEqual([]);
      // The conversation as the person sees it: the first question with its hold reply, the
      // answered one once.
      const turns = (await first.client.conversation(null)).turns;
      expect(turns.map((t) => t.said)).toEqual([earlier, said]);
      expect(turns[0]?.reply?.text).toMatch(/so I have not answered/);
      expect(turns[1]?.reply?.text ?? "").toContain("It has cost $0.40 so far.");
      await settleSessions(first.rt);
      home = first.home;
    } finally {
      await first.rt.close();
    }
    // Composed again: the next question's history has the answered turn, and still no hold reply.
    const second = await composeL4({ home, clock, vault: first.vault, standIn });
    try {
      const me = await second.client.me();
      const agentId = (await second.client.agents())[0]?.id ?? "";
      // The subscription's rest is kept across the restart: this one is answered on the key too.
      const next = await second.client.chat({
        humanId: me.id,
        agentId,
        text: "and what is left?",
        oneOff: true,
      });
      expect(next.reply).toContain("It has cost $0.40 so far.");
      const messages = modelSaw();
      expect(messages.some((m) => m.text.includes("so I have not answered"))).toBe(false);
      expect(messages.filter((m) => m.role === "user" && m.text.includes(said))).toHaveLength(1);
      expect(
        messages.filter((m) => m.role === "assistant" && m.text.includes("$0.40")),
      ).toHaveLength(1);
      await settleSessions(second.rt);
    } finally {
      await second.rt.close();
    }
  }, 60_000);
});

describe("w8-shared-repo, wave 8: the setup assistant's profile step names the agent (W8-repo-2, W8a-left-13)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  /** A new install as the desktop app starts it: no name given, the person is the placeholder. */
  async function open(dir: string) {
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: dir },
      dirs: appDirs({ env: { FORERUNNER_HOME: dir } }),
      config: null,
      clock: new SystemClock(),
      stateUrl: `sqlite:${join(dir, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: createRolePlayer(
        benchOptionsFromEnv(
          { FORERUNNER_BENCH_DELAY_MS: "0" },
          new ModelCallLog({ file: join(dir, "model-calls.jsonl") }),
        ),
      ),
      registryDir: REGISTRY,
      identity: { timezone: "Europe/Zurich" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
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
    return { rt, client };
  }
  const principalName = async (client: DaemonClient) => {
    const me = await client.me();
    return (await client.agents()).find((a) => a.ownerHumanId === me.id && a.kind === "principal")
      ?.name;
  };

  it("GET /setup and POST /setup/profile: the agent is 'Agent' until the person names themselves, then '<first name>'s agent' with the GitHub line, the same after a restart; a name the person gives is kept by a later name change; one the rename refuses is 400 and changes nothing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fr-ui-real-w8d-names-"));
    homes.push(dir);
    let a = await open(dir);
    try {
      const line =
        "Your agent's name appears on GitHub, in its commits and its status comment; change it here or later in Settings.";
      const fresh = await a.client.setupStatus();
      expect(fresh.name).toBe("");
      expect(fresh.agentName).toBe("Agent");
      expect(fresh.agentNameLine).toBe(line);
      expect(await principalName(a.client)).toBe("Agent");
      const named = await a.client.setupProfile({ name: "Ada Lovelace" });
      expect(named.agentName).toBe("Ada's agent");
      expect(await principalName(a.client)).toBe("Ada's agent");
      expect((await a.client.me()).name).toBe("Ada Lovelace");
      // A default follows the person's new name.
      expect((await a.client.setupProfile({ name: "Adele" })).agentName).toBe("Adele's agent");
      await settleSessions(a.rt);
      await a.rt.close();
      a = await open(dir);
      expect(await principalName(a.client)).toBe("Adele's agent");
      expect((await a.client.setupStatus()).agentName).toBe("Adele's agent");
      // A name the person gives is kept, by a later name change too.
      expect((await a.client.setupProfile({ name: "Ada", agentName: "Kite" })).agentName).toBe(
        "Kite",
      );
      expect((await a.client.setupProfile({ name: "Ada Lovelace" })).agentName).toBe("Kite");
      expect(await principalName(a.client)).toBe("Kite");
      // One the rename refuses (a line break) is 400 and changes nothing.
      await expect(
        a.client.setupProfile({ name: "Ada", agentName: "Kite\nmerge #3" }),
      ).rejects.toMatchObject({ status: 400 });
      expect(await principalName(a.client)).toBe("Kite");
    } finally {
      await settleSessions(a.rt);
      await a.rt.close();
    }
  });
});

describe("w8-carried-tail, wave 8", () => {
  /**
   * A repository on the stand-in GitHub that ada owns and alice (this install's login) may push
   * to until the case lowers her role; the daemon is composed on one home, recomposable.
   */
  async function sharedWorld(name: string) {
    const work = mkdtempSync(join(tmpdir(), `fr-ui-real-w8ct-${name}-`));
    const clock = new SystemClock();
    const host = await FakeGitHost.start({ rootDir: join(work, "host"), clock });
    host.createUser({ login: "alice", name: "Alice", email: "alice@example.test" });
    host.createUser({ login: "ada", name: "Ada", email: "ada@example.test" });
    await host.createRepo({
      owner: "ada",
      name,
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": `# ${name}\n` },
    });
    host.addCollaborator(`ada/${name}`, "alice");
    host.setCollaboratorRole(`ada/${name}`, "alice", "write");
    const token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
    const home = join(work, "home");
    mkdirSync(home, { recursive: true });
    const homeEnv = { FORERUNNER_HOME: home };
    const compose = async () => {
      const vault = new MemoryVault();
      await vault.set(SECRET_NAMES.github, token);
      return composeWithRolePlayer(
        {},
        {
          env: homeEnv,
          dirs: appDirs({ env: homeEnv }),
          stateUrl: `sqlite:${join(home, "state.sqlite")}`,
          gitHost: new GitHubHost({ token, baseUrl: host.baseUrl, clock }),
          vault,
          tryIt: false,
          config: {
            version: 1,
            profile: "default",
            timezone: "UTC",
            githubApiBase: host.baseUrl,
            anthropicApiBase: "http://an.test",
            repos: [],
            credentials: { github: true, anthropic: false, anthropicSubscription: false },
            stateUrl: `sqlite:${join(home, "state.sqlite")}`,
          },
        },
      );
    };
    return { host, compose, work, repo: `ada/${name}` };
  }
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  // W8d-left-20 (design §5 rule 5, no zero figures): after a session that only held a task (the
  // access hold, W8-repo-1), the Overview's Last result read '"X" needs your decision (Inbox).
  // $0.00.'. A session that spent nothing names no money, whatever it ended on.
  it("W8d-left-20: GET /projects/:id/summary after a session whose only task waited on the access hold: Last result says what needs the person and no $0.00", async () => {
    const w = await sharedWorld("w8ctheld");
    homes.push(w.work);
    const { rt, client } = await w.compose();
    try {
      const project = await client.createProject({
        name: "Kite club",
        goal: "The club's pages",
        repos: [w.repo],
      });
      const task = await client.createTask(project.id, {
        title: "Write kite/about.txt about the club",
        outcome: "kite/about.txt tells the club's story",
        riskTier: 1,
        specialist: "coder",
      });
      w.host.setCollaboratorRole(w.repo, "alice", "read");
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await eventually(
        async () => (await client.session(sessionId)).status !== "running",
        "the session to end (at least 60 s)",
        async () =>
          (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", "),
        60_000,
      );
      expect((await rt.store.task.mustGet(task.id)).status).toBe("needs_human");
      const held = '"Write kite/about.txt about the club" needs your decision (Inbox).';
      expect((await client.projectSummary(project.id)).lastSession?.summary).toBe(held);
      expect((await client.session(sessionId)).summary).toBe(held);
      // fixup-w8-carried-tail (review finding 2): the same session's page named the money twice
      // more: its log's end line read "Session over: 1 needs you. $0.00." and the task's row
      // "$0.00". The session spent nothing, so neither names money.
      expect((await client.session(sessionId)).spent.usdMicro).toBe(0);
      const person = (await client.sessionEvents(sessionId))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(person.at(-1)).toBe("Session over: 1 needs you.");
      expect(person.join("\n")).not.toContain("$0.00");
      expect(
        (await client.sessionTasks(sessionId)).tasks.map((t) => [t.title, t.spentWords]),
      ).toEqual([["Write kite/about.txt about the club", ""]]);
    } finally {
      await settleSessions(rt);
      await rt.close();
      await w.host.stop();
    }
  }, 120_000);
});

describe("w8-carried-tail, wave 8: your agent keeps the name you gave it (W8d-left-15)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  /**
   * An install as the desktop app starts it (no agent name given), with `env` beside its home and
   * `humanName` as its config.json holds the name the person gave (the profile step writes it).
   */
  async function open(dir: string, env: Record<string, string> = {}, humanName?: string) {
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: dir, ...env },
      dirs: appDirs({ env: { FORERUNNER_HOME: dir } }),
      config:
        humanName === undefined
          ? null
          : {
              version: 1,
              profile: "default",
              timezone: "Europe/Zurich",
              githubApiBase: "http://gh.test",
              anthropicApiBase: "http://an.test",
              repos: [],
              credentials: { github: false, anthropic: false, anthropicSubscription: false },
              stateUrl: `sqlite:${join(dir, "state.sqlite")}`,
              humanName,
            },
      clock: new SystemClock(),
      stateUrl: `sqlite:${join(dir, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: createRolePlayer(
        benchOptionsFromEnv(
          { FORERUNNER_BENCH_DELAY_MS: "0" },
          new ModelCallLog({ file: join(dir, "model-calls.jsonl") }),
        ),
      ),
      registryDir: REGISTRY,
      identity: { timezone: "Europe/Zurich" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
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
    return { rt, client };
  }
  const principalOf = async (client: DaemonClient) => {
    const me = await client.me();
    const agent = (await client.agents()).find(
      (a) => a.ownerHumanId === me.id && a.kind === "principal",
    );
    if (!agent) throw new Error("no principal agent");
    return agent;
  };

  // Before: isDefaultAgentName treated "Alice" and "Agent" as defaults without reading the rename
  // record, so Settings' Your name Save (POST /setup/profile with a name and no agentName)
  // renamed an agent the person had named "Alice" to "Ada's agent", against "a rename in
  // Settings is kept"; the name is on GitHub in commits and the status comment.
  it("POST /agents/:id/rename to 'Alice', then Settings' Save of the name (POST /setup/profile {name}): the agent stays 'Alice', after a restart too; GET /setup shows 'Alice'; the same for 'Agent'", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fr-ui-real-w8ct-alice-"));
    homes.push(dir);
    let a = await open(dir);
    try {
      expect((await a.client.setupProfile({ name: "Ada Lovelace" })).agentName).toBe("Ada's agent");
      const agent = await principalOf(a.client);
      expect((await a.client.renameAgent(agent.id, "Alice")).name).toBe("Alice");
      // Settings, Your name: Save sends the name alone.
      expect((await a.client.setupProfile({ name: "Ada" })).agentName).toBe("Alice");
      expect((await principalOf(a.client)).name).toBe("Alice");
      await settleSessions(a.rt);
      await a.rt.close();
      a = await open(dir);
      expect((await principalOf(a.client)).name).toBe("Alice");
      expect((await a.client.setupStatus()).agentName).toBe("Alice");
      expect((await a.client.setupProfile({ name: "Ada Byron" })).agentName).toBe("Alice");
      // "Agent", the neutral default's word, chosen in Settings, is kept the same way.
      await a.client.renameAgent(agent.id, "Agent");
      expect((await a.client.setupProfile({ name: "Ada" })).agentName).toBe("Agent");
      expect((await principalOf(a.client)).name).toBe("Agent");
      // The field's own default sent back unchanged (the setup step's Continue) stays a default:
      // the next name change makes it follow again.
      await a.client.setupProfile({ name: "Ada", agentName: "Ada's agent" });
      expect((await a.client.setupProfile({ name: "Bob" })).agentName).toBe("Bob's agent");
    } finally {
      await settleSessions(a.rt);
      await a.rt.close();
    }
  });

  it("an install from before the default name: its agent 'Alice' (no rename record) becomes '<first>'s agent' when the daemon starts, and at the next profile Save; FORERUNNER_AGENT_NAME's name is never replaced", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fr-ui-real-w8ct-legacy-"));
    homes.push(dir);
    let a = await open(dir);
    try {
      // As every install had it before w8-shared-repo: "Alice", set without a rename record, and
      // the person's name from its profile step (that build renamed no agent there; its
      // config.json holds the name, read at the next start).
      const legacy = async () => {
        const row = await a.rt.store.agent.mustGet(a.rt.agent.id);
        await a.rt.store.agent.update(row.id, row.version, { name: "Alice" });
      };
      await legacy();
      await a.rt.store.human.patch(a.rt.human.id, { name: "Ada Lovelace" });
      expect(
        await a.rt.store.auditLog.list({ agentId: a.rt.agent.id, tool: "agent.rename" }),
      ).toEqual([]);
      await settleSessions(a.rt);
      await a.rt.close();
      a = await open(dir, {}, "Ada Lovelace");
      expect((await principalOf(a.client)).name).toBe("Ada's agent");
      expect((await a.client.setupStatus()).agentName).toBe("Ada's agent");
      // A later name change makes the default follow again (the compose's rename was its own).
      expect((await a.client.setupProfile({ name: "Adele" })).agentName).toBe("Adele's agent");
      await legacy();
      expect((await a.client.setupProfile({ name: "Ada" })).agentName).toBe("Ada's agent");
      await settleSessions(a.rt);
      await a.rt.close();
      // FORERUNNER_AGENT_NAME chose "Agent": neither the start nor a Save replaces it.
      const other = mkdtempSync(join(tmpdir(), "fr-ui-real-w8ct-env-"));
      homes.push(other);
      a = await open(other, { FORERUNNER_AGENT_NAME: "Agent" });
      expect((await a.client.setupProfile({ name: "Ada" })).agentName).toBe("Agent");
      expect((await principalOf(a.client)).name).toBe("Agent");
    } finally {
      await settleSessions(a.rt);
      await a.rt.close();
    }
  });

  // fixup-w8-carried-tail (review finding 1): the start's follow used `human.name`, which on an
  // install whose person never named themselves is the computer's account name (USERNAME/USER;
  // the desktop app passes its environment through), so a fresh install's "Agent" read
  // "JSmith's agent" after the first restart, and that name is the commit author on GitHub.
  it("a fresh install whose person never named themselves (setup skipped; the account name is JSmith): the agent stays 'Agent' across restarts; the legacy 'Alice' becomes 'Agent'; a name from the profile step is kept", async () => {
    const accountEnv = { USERNAME: "JSmith", USER: "jsmith" };
    const dir = mkdtempSync(join(tmpdir(), "fr-ui-real-w8ct-account-"));
    homes.push(dir);
    let a = await open(dir, accountEnv);
    try {
      expect((await a.client.me()).name).toBe("JSmith");
      expect((await principalOf(a.client)).name).toBe("Agent");
      await settleSessions(a.rt);
      await a.rt.close();
      a = await open(dir, accountEnv);
      expect((await principalOf(a.client)).name).toBe("Agent");
      await settleSessions(a.rt);
      await a.rt.close();
      a = await open(dir, accountEnv);
      expect((await principalOf(a.client)).name).toBe("Agent");
      // The profile step's fields: the account name is offered as the person's name and the
      // agent's field shows its default beside it; nothing is renamed until the person saves.
      const shown = await a.client.setupStatus();
      expect([shown.name, shown.agentName]).toEqual(["JSmith", "JSmith's agent"]);
      expect((await principalOf(a.client)).name).toBe("Agent");
      // An install from before the default name, with no name given: "Alice" becomes "Agent".
      const row = await a.rt.store.agent.mustGet(a.rt.agent.id);
      await a.rt.store.agent.update(row.id, row.version, { name: "Alice" });
      await settleSessions(a.rt);
      await a.rt.close();
      a = await open(dir, accountEnv);
      expect((await principalOf(a.client)).name).toBe("Agent");
      // The person names themselves: the default follows, and stays across restarts.
      expect((await a.client.setupProfile({ name: "Jane Smith" })).agentName).toBe("Jane's agent");
      await settleSessions(a.rt);
      await a.rt.close();
      a = await open(dir, accountEnv);
      expect((await principalOf(a.client)).name).toBe("Jane's agent");
      await settleSessions(a.rt);
      await a.rt.close();
      a = await open(dir, accountEnv, "Jane Smith");
      expect((await principalOf(a.client)).name).toBe("Jane's agent");
      expect((await a.client.setupStatus()).agentName).toBe("Jane's agent");
    } finally {
      await settleSessions(a.rt);
      await a.rt.close();
    }
  });
});

// w8-own-devices, wave 8 (W8-own-1, D-W8-1): a second Forerunner pointed at another person's
// store does not compose; the refused daemon answers the UI's client in one sentence: /health
// carries it, and the setup state and the setup assistant's Save are refused in it.
describe("w8-own-devices, wave 8: the refused start", () => {
  it("the client reads the refusal from /health and meets the same sentence on the setup routes", async () => {
    // w8g-own-devices (W8f-left-68): Bob's install has no record, so the refusal also says what
    // the person sets to open their own data from an earlier Forerunner (w8h-own-devices-rest,
    // W8g-od2-humanhint: the exact value, the id the data has for its one person).
    const sentenceFor = (humanId: string) =>
      `This computer points at another person's Forerunner data. Use your own Forerunner, link the repository and choose Work together. If this is your own data from an earlier Forerunner, set FORERUNNER_HUMAN to ${humanId}, your id there, then start Forerunner again.`;
    const adaHome = mkdtempSync(join(tmpdir(), "fr-ui-refused-ada-"));
    const adaStore = `sqlite:${join(adaHome, "state.sqlite")}`;
    const clock = new SimulatedClock("2026-11-30T09:00:00Z");
    const composeAt = (home: string) =>
      composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl: adaStore,
        vault: new MemoryVault(),
        provider: new ScriptedProvider([{ text: "ok" }], clock),
        registryDir: REGISTRY,
        identity: { humanName: "Ada" },
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        startServices: false,
      });
    const ada = await composeAt(adaHome);
    const adaId = ada.human.id;
    const sentence = sentenceFor(adaId);
    await ada.close();
    const bobHome = mkdtempSync(join(tmpdir(), "fr-ui-refused-bob-"));
    const refusal = await composeAt(bobHome).then(
      () => null,
      (e: unknown) => e,
    );
    expect((refusal as Error).message).toBe(sentence);
    const { app, token } = createRefusedDaemonApp({
      dirs: appDirs({ env: { FORERUNNER_HOME: bobHome } }),
      appVersion: "0.0.0-ui-contract",
      profile: "default",
      stateUrl: adaStore,
      sentence: (refusal as Error).message,
      clock,
    });
    const refused = createClient(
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
    expect((await refused.health()).refused).toEqual({ code: "identity_foreign", sentence });
    expect(describeError(await refused.setupStatus().catch((e: unknown) => e))).toBe(sentence);
    expect(
      describeError(await refused.setupProfile({ name: "Bob" }).catch((e: unknown) => e)),
    ).toBe(sentence);
    const again = await composeAt(adaHome);
    expect(again.human.id).toBe(adaId);
    expect((await again.store.human.mustGet(adaId)).name).toBe("Ada");
    expect(await again.store.human.count()).toBe(1);
    await again.close();
  });
});

// w8-own-devices, wave 8 (W8-own-9, D-W8-43): PUT /projects/:id/settings merged any key into
// project.settings with no command, no change row and no yes; every key settings.set or
// budget.set owns is refused in words naming the command, and nothing is written.
describe("w8-own-devices, wave 8: PUT /projects/:id/settings refuses the keys a command owns", () => {
  let rt: RuntimeApp;
  let client: DaemonClient;
  beforeAll(async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-settings-route-"));
    const clock = new SimulatedClock("2026-11-30T08:00:00Z");
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "ok" }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "Ada", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    const { app, token } = createDaemonApp(rt);
    client = createClient(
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
  }, 60_000);
  afterAll(async () => {
    await rt?.close();
  });

  const cases: [string, unknown, string][] = [
    [
      "session_cap_usd_micro",
      40_000_000,
      "The session budget is changed in Settings (or with budget.set), which asks a yes before it goes up.",
    ],
    [
      "budget_usd_micro",
      400_000_000,
      "The project's budget is changed in Settings (or with budget.set), which asks a yes before it goes up.",
    ],
    [
      "critic_ceiling",
      "opus",
      "The highest model is changed in Settings (or with settings.set), which asks a yes when the change needs one.",
    ],
    [
      "start_by_itself",
      true,
      "When work is ready is changed in Settings (or with settings.set), which asks a yes when the change needs one.",
    ],
    [
      "handover",
      { enabled: true, budget_usd_micro: 90_000_000 },
      "The monthly handover test is changed in Settings (or with settings.set), which asks a yes when the change needs one.",
    ],
    [
      "status_issue",
      { enabled: false },
      "The status issue on GitHub is changed in Settings (or with settings.set), which asks a yes when the change needs one.",
    ],
  ];

  it.each(cases)(
    "refuses %s in words naming its command and writes nothing",
    async (key, value, words) => {
      const project = await client.createProject({ name: `Caps ${key}`, goal: "Keep the caps" });
      const before = await rt.store.project.mustGet(project.id);
      const refused = await client
        .updateProjectSettings(project.id, { version: before.version, settings: { [key]: value } })
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(refused).toMatchObject({ status: 403 });
      expect(describeError(refused)).toBe(words);
      const after = await rt.store.project.mustGet(project.id);
      expect(after.version).toBe(before.version);
      expect(after.settings).toEqual(before.settings);
      // A key a command owns in a body with an allowed one: the whole write is refused.
      const mixed = await client
        .updateProjectSettings(project.id, {
          version: before.version,
          settings: { mirror: { enabled: false }, [key]: value },
        })
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(describeError(mixed)).toBe(words);
      expect((await rt.store.project.mustGet(project.id)).version).toBe(before.version);
    },
  );

  it("the mirror and sandbox switches still save", async () => {
    const project = await client.createProject({ name: "Switches", goal: "Mirror it" });
    const before = await rt.store.project.mustGet(project.id);
    const put = await client.updateProjectSettings(project.id, {
      version: before.version,
      settings: { mirror: { enabled: false }, sandbox: { network: "none" } },
    });
    expect(put.version).toBe(before.version + 1);
    const stored = (await rt.store.project.mustGet(project.id)).settings as Record<string, unknown>;
    expect(stored.mirror).toEqual({ enabled: false });
    expect(stored.sandbox).toEqual({ network: "none" });
  });
});

// W8c-left-16 (L4i-left-45, never cut): the third path of the person's note, the review-failed
// card (findings.ts syncInReviewCards with REVIEW_FAILED_KEY), at the person's boundary: the note
// typed with Try again is queued as the install's bound human's, never the agent's, and stays so
// after the daemon starts again (validation rule 4).
describe("w8-own-devices, wave 8: the review-failed card's note is the person's (W8c-left-16)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  async function compose(dir: string) {
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: dir },
      dirs: appDirs({ env: { FORERUNNER_HOME: dir } }),
      config: null,
      clock: new SystemClock(),
      stateUrl: `sqlite:${join(dir, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: createRolePlayer(
        benchOptionsFromEnv(
          { FORERUNNER_BENCH_DELAY_MS: "0" },
          new ModelCallLog({ file: join(dir, "model-calls.jsonl") }),
        ),
      ),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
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
    return { rt, client, me: await client.me() };
  }

  it("Try again with a note on the review-failed card queues the note as the bound human's, across two restarts", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fr-ui-real-w8-own-review-note-"));
    homes.push(dir);
    const first = await compose(dir);
    let projectId = "";
    let taskId = "";
    try {
      const project = await first.client.createProject({ name: "Review club", goal: "A page" });
      projectId = project.id;
      const task = await first.rt.store.task.insert({
        project_id: project.id,
        title: "Write the Contact page",
        outcome: "contact.html says how to reach the club",
        acceptance_criteria: ["contact.html exists"],
        risk_tier: 1,
        status: "in_review",
        priority: 5,
        specialist: "coder",
        reason: "Wrote contact.html.",
        author_agent: first.rt.agent.id,
      } as never);
      taskId = task.id;
      await fileReviewFailedRequest({
        store: first.rt.store,
        task,
        session: null,
        humanId: first.me.id,
        agentId: first.rt.agent.id,
        runId: null,
        error: "the critic's model did not answer",
      });
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }

    // The daemon starts again; the person answers the card it shows.
    const second = await compose(dir);
    try {
      expect(second.me.id).toBe(first.me.id);
      const card = (await second.client.inbox(second.me.id)).requests.find(
        (r) => r.projectId === projectId && r.status === "open",
      );
      expect(card?.why).toBe(
        '"Write the Contact page" could not be reviewed. The critic failed (the critic\'s model did not answer), so nobody checked the work.',
      );
      const tryAgain = card?.choices?.find((c) => c.label === "Try again");
      expect(tryAgain?.input).toBe("note");
      const answered = await second.client.answerRequest(card?.id ?? "", {
        version: card?.version ?? 0,
        answer: { choice: tryAgain?.label ?? "", note: "Keep the phone number at the top." },
      });
      expect(answered.status).toBe("answered");
      expect((await second.rt.store.task.mustGet(taskId)).status).toBe("ready");
      const queued = await second.client.queue(projectId);
      expect(queued.map((q) => q.text)).toEqual([
        'About "Write the Contact page": Keep the phone number at the top.',
      ]);
      const rows = await second.rt.store.queue.list({ project_id: projectId } as never, {
        limit: 10,
      });
      expect(rows.map((n) => [n.author_human, n.author_agent])).toEqual([[second.me.id, null]]);
    } finally {
      await settleSessions(second.rt);
      await second.rt.close();
    }

    // And once more: the note is still the person's.
    const third = await compose(dir);
    try {
      const rows = await third.rt.store.queue.list({ project_id: projectId } as never, {
        limit: 10,
      });
      expect(rows.map((n) => [n.author_human, n.author_agent])).toEqual([[first.me.id, null]]);
      expect((await third.client.queue(projectId)).map((q) => q.text)).toEqual([
        'About "Write the Contact page": Keep the phone number at the top.',
      ]);
    } finally {
      await settleSessions(third.rt);
      await third.rt.close();
    }
  }, 90_000);
});

// w8f-own-devices, wave 8 (W8e-left-24, never cut): PUT /projects/:id/settings still took the
// planning call's hard cap (intake_budget_usd_micro: $99 per planning call answered 200) and
// the project's ownership and link records (members, shared_with, took_over, together and the
// join records). No command owns them through this route, so it refuses each in words and
// writes nothing; the fake daemon refuses them the same way (settings-route-refusals.test.ts).
describe("w8f-own-devices, wave 8: PUT /projects/:id/settings refuses money and ownership records (W8e-left-24)", () => {
  let rt: RuntimeApp;
  let client: DaemonClient;
  let home: string;
  beforeAll(async () => {
    home = mkdtempSync(join(tmpdir(), "fr-ui-settings-records-"));
    const clock = new SimulatedClock("2026-11-30T08:00:00Z");
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "ok" }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "Ada", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    const { app, token } = createDaemonApp(rt);
    client = createClient(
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
  }, 60_000);
  afterAll(async () => {
    await rt?.close();
    rmSync(home, { recursive: true, force: true });
  });

  const MONEY =
    "The planning call's budget is not changed here; the monthly cap in Settings bounds what planning spends.";
  const OWNER = "Who a project belongs to is set when it is made or joined, never written here.";
  const LINK =
    "How a project was linked, taken over or joined is recorded when you do it, never written here.";
  const cases: [string, unknown, string][] = [
    ["intake_budget_usd_micro", 99_000_000, MONEY],
    ["members", ["agent-of-someone-else"], OWNER],
    [
      "shared_with",
      ["human-of-someone-else"],
      "Who the project is shared with is changed in Settings (or with settings.set), which asks a yes when the change needs one.",
    ],
    ["took_over", { projects: ["p-other"], name: "Kite club", at: "2026-11-30T08:00:00Z" }, LINK],
    ["together", { name: "Kite club", at: "2026-11-30T08:00:00Z" }, LINK],
    ["joined_from", ["p-other"], LINK],
    ["joined_into", { project: "p-other", name: "Kite club" }, LINK],
    ["was_linked", [], LINK],
    ["removed_name", "Kite club", LINK],
  ];

  it.each(cases)("refuses %s in words and writes nothing", async (key, value, words) => {
    const project = await client.createProject({ name: `Records ${key}`, goal: "Keep it mine" });
    const before = await rt.store.project.mustGet(project.id);
    const refused = await client
      .updateProjectSettings(project.id, { version: before.version, settings: { [key]: value } })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(refused).toMatchObject({ status: 403 });
    expect(describeError(refused)).toBe(words);
    const after = await rt.store.project.mustGet(project.id);
    expect(after.version).toBe(before.version);
    expect(after.settings).toEqual(before.settings);
    // Beside a switch the route may write, the whole body is refused.
    const mixed = await client
      .updateProjectSettings(project.id, {
        version: before.version,
        settings: { sandbox: { network: "none" }, [key]: value },
      })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(describeError(mixed)).toBe(words);
    expect((await rt.store.project.mustGet(project.id)).settings).toEqual(before.settings);
  });
});

// w8f-own-devices, wave 8 (W8e-left-25, never cut): POST /setup/profile renamed whatever human
// the install was bound to. The person's own second computer, pointed at the store her first
// computer made and bound to her by id, could rename her there unseen. Two homes of one person
// on one store (the second bound by humanId): the second's Save of a new name is refused in
// words and writes nothing; the first, which made her, still renames her.
describe("w8f-own-devices, wave 8: POST /setup/profile never renames a human this install did not make (W8e-left-25)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("the second computer's new name is refused in words; the first computer's is saved", async () => {
    const homeA = mkdtempSync(join(tmpdir(), "fr-ui-profile-a-"));
    const homeB = mkdtempSync(join(tmpdir(), "fr-ui-profile-b-"));
    homes.push(homeA, homeB);
    const storeOfA = `sqlite:${join(homeA, "data", "state.sqlite")}`;
    const compose = (home: string, extra: Partial<ComposeOptions>) => {
      const clock = new SimulatedClock("2026-11-30T08:00:00Z");
      return composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        vault: new MemoryVault(),
        provider: new ScriptedProvider([{ text: "ok" }], clock),
        registryDir: REGISTRY,
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        startServices: false,
        ...extra,
      });
    };
    const clientOf = (rt: RuntimeApp) => {
      const { app, token } = createDaemonApp(rt);
      return createClient(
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
    };
    // The first computer makes Ada on its own default store.
    const first = await compose(homeA, {
      stateUrl: storeOfA,
      identity: { humanName: "Ada", agentName: "Alice" },
    });
    const adaId = first.human.id;
    expect(first.humanMadeHere).toBe(true);
    await first.close();
    // Her second computer points at that store and is bound to her by id.
    const second = await compose(homeB, {
      stateUrl: storeOfA,
      identity: { humanId: adaId, agentName: "Alice" },
    });
    try {
      expect(second.human.id).toBe(adaId);
      expect(second.humanMadeHere).toBe(false);
      const fromSecond = clientOf(second);
      const refused = await fromSecond.setupProfile({ name: "Ada Lovelace" }).then(
        () => null,
        (e: unknown) => e,
      );
      expect(refused).toMatchObject({ status: 403 });
      expect(describeError(refused)).toBe(
        "This computer uses Forerunner data made on your other computer, so your name is changed there.",
      );
      expect((await second.store.human.mustGet(adaId)).name).toBe("Ada");
      expect((await fromSecond.me()).name).toBe("Ada");
      // Her own name sent back unchanged (the setup step's Continue) and a time zone still save.
      const same = await fromSecond.setupProfile({ name: "Ada", timezone: "Europe/Zurich" });
      expect(same.name).toBe("Ada");
      expect((await second.store.human.mustGet(adaId)).timezone).toBe("Europe/Zurich");
    } finally {
      await second.close();
    }
    // The first computer, which made her, still renames her.
    const again = await compose(homeA, { stateUrl: storeOfA });
    try {
      expect(again.human.id).toBe(adaId);
      expect(again.humanMadeHere).toBe(true);
      const saved = await clientOf(again).setupProfile({ name: "Ada Lovelace" });
      expect(saved.name).toBe("Ada Lovelace");
      expect((await again.store.human.mustGet(adaId)).name).toBe("Ada Lovelace");
    } finally {
      await again.close();
    }
  }, 60_000);

  // fixup-w8f-own-devices (review finding 2, W8e-left-32's sibling): her own computer from before
  // the record, on a store of its own that is not its default one (her own Postgres; a second
  // sqlite file stands in) and bound only by its own device row there, was told its name is
  // changed "on your other computer" (there was none) and saved nothing, at every start. The
  // computer whose desktop row is her first on that store made her and renames her; her laptop,
  // whose row there came later, still renames nobody.
  it("her own computer from before the record, on its own store, renames her; her laptop that ran there later does not", async () => {
    const homeA = mkdtempSync(join(tmpdir(), "fr-ui-profile-own-a-"));
    const homeB = mkdtempSync(join(tmpdir(), "fr-ui-profile-own-b-"));
    const homeDb = mkdtempSync(join(tmpdir(), "fr-ui-profile-own-db-"));
    homes.push(homeA, homeB, homeDb);
    const ownStore = `sqlite:${join(homeDb, "own.sqlite")}`;
    const compose = (home: string, extra: Partial<ComposeOptions>) => {
      const clock = new SimulatedClock("2026-11-30T08:00:00Z");
      return composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl: ownStore,
        vault: new MemoryVault(),
        provider: new ScriptedProvider([{ text: "ok" }], clock),
        registryDir: REGISTRY,
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        startServices: false,
        ...extra,
      });
    };
    const clientOf = (rt: RuntimeApp) => {
      const { app, token } = createDaemonApp(rt);
      return createClient(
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
    };
    // Her computer made Ada on its own store and registered itself there; then the record is
    // gone (an install from before it).
    const made = await compose(homeA, {
      identity: { humanName: "Ada", agentName: "Alice" },
      remote: { enabled: true, deviceName: "ada-desk" },
    });
    const adaId = made.human.id;
    await made.close();
    rmSync(join(appDirs({ env: { FORERUNNER_HOME: homeA } }).config, "install-human.json"), {
      force: true,
    });
    // Her laptop ran on that store later, named for that start, and registered its own row.
    const laptopFirst = await compose(homeB, {
      env: { FORERUNNER_HOME: homeB, FORERUNNER_HUMAN: adaId },
      remote: { enabled: true, deviceName: "ada-laptop" },
    });
    expect(laptopFirst.human.id).toBe(adaId);
    await laptopFirst.close();

    // Her own computer, bound by nothing but its own device row there: Save renames her.
    const desk = await compose(homeA, { remote: { enabled: true, deviceName: "ada-desk" } });
    try {
      expect(desk.identity).toEqual({ humanId: adaId, source: "only", selector: null });
      const saved = await clientOf(desk).setupProfile({ name: "Ada Lovelace" });
      expect(saved.name).toBe("Ada Lovelace");
      expect((await clientOf(desk).me()).name).toBe("Ada Lovelace");
    } finally {
      await desk.close();
    }
    // Her laptop, bound the same way through its own later row: refused in words, nothing saved.
    const laptop = await compose(homeB, { remote: { enabled: true, deviceName: "ada-laptop" } });
    try {
      expect(laptop.identity).toEqual({ humanId: adaId, source: "only", selector: null });
      const fromLaptop = clientOf(laptop);
      const refused = await fromLaptop.setupProfile({ name: "Ada L." }).then(
        () => null,
        (e: unknown) => e,
      );
      expect(refused).toMatchObject({ status: 403 });
      expect(describeError(refused)).toBe(
        "This computer uses Forerunner data made on your other computer, so your name is changed there.",
      );
      expect((await fromLaptop.me()).name).toBe("Ada Lovelace");
    } finally {
      await laptop.close();
    }
    // After a restart her own computer still renames her: nothing about it was one start's.
    const deskAgain = await compose(homeA, { remote: { enabled: true, deviceName: "ada-desk" } });
    try {
      expect((await clientOf(deskAgain).setupProfile({ name: "Ada" })).name).toBe("Ada");
      expect((await deskAgain.store.human.mustGet(adaId)).name).toBe("Ada");
    } finally {
      await deskAgain.close();
    }
  }, 60_000);
});

// w8f-own-devices, wave 8 (W8e-left-26, never cut): the desktop's crash recovery and Stop now /
// Stop after this task ended any session row of the person's agents that nothing in this process
// ran. So a session her cloud runner (or her other computer) was running read "Interrupted" or
// "Stopped by you" in the Sessions list after the desktop restarted or after Stop on the PC.
// Now a row names the device that runs it; recovery and the two routes end only this install's
// rows, and Stop on another device's session says where it runs. One store, the person's
// runtimes composed on it (the desktop composed twice).
describe("w8f-own-devices, wave 8: a session another of your devices runs is never ended on this computer (W8e-left-26)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
    removeHomes(homes);
  });
  const T0 = "2026-11-30T08:00:00Z";
  const clientOf = (rt: RuntimeApp) => {
    const { app, token } = createDaemonApp(rt);
    return createClient(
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
  };
  const sessionRowOf = (v: { working: { id: string }[]; rows: { id: string }[] }, id: string) =>
    [...v.working, ...v.rows].find((r) => r.id === id);
  const refusal = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: unknown) => e,
    );

  /** Ada's store, made by her desktop (home A): her project, one ready task and her devices. */
  async function world() {
    const dataDir = mkdtempSync(join(tmpdir(), "fr-ui-rows-data-"));
    const homeA = mkdtempSync(join(tmpdir(), "fr-ui-rows-desk-"));
    const homeB = mkdtempSync(join(tmpdir(), "fr-ui-rows-other-"));
    homes.push(dataDir, homeA, homeB);
    const stateUrl = `sqlite:${join(dataDir, "state.sqlite")}`;
    const compose = (
      home: string,
      extra: Partial<ComposeOptions>,
      script: ConstructorParameters<typeof ScriptedProvider>[0] = [{ text: "ok" }],
    ) => {
      const clock = new SimulatedClock(T0);
      return composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl,
        vault: new MemoryVault(),
        provider: new AcceptingCriticProvider(new ScriptedProvider(script, clock)),
        registryDir: REGISTRY,
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        startServices: false,
        statusDaemon: false,
        ...extra,
      });
    };
    const first = await compose(homeA, { identity: { humanName: "Ada", agentName: "Alice" } });
    const ada = first.human.id;
    const agentId = first.agent.id;
    const project = await first.store.project.insert({
      name: "Club site",
      goal: "Menus that work",
      autonomy_level: 2,
    });
    await first.store.task.insert({
      project_id: project.id,
      title: "Fix the menu",
      outcome: "The menu opens on phones",
      acceptance_criteria: ["opens"],
      risk_tier: 0,
      status: "ready",
      priority: 5,
      est_cost_usd_micro: 100_000,
      reason: "seed",
    });
    const device = (name: string, kind: "desktop" | "runner") =>
      first.store.device.register({
        owner_human_id: ada,
        name,
        platform: "linux",
        public_key: `${name}-public-key`,
        kind,
      });
    const deskA = await device("ada-laptop", "desktop");
    const deskB = await device("ada-desk", "desktop");
    const runner = await device("ada-runner", "runner");
    await first.close();
    /** The desktop (home A), composed as the daemon does at start: its recovery runs. */
    const desktop = () =>
      compose(homeA, { claimDeviceId: deskA.id, recoverSessions: true }).then((rt) => {
        open.push(rt);
        return rt;
      });
    return { compose, ada, agentId, project, deskA, deskB, runner, homeB, desktop };
  }

  it("the cloud runner's running session stays running on the desktop's restart, and Stop and Stop after this task say where it runs", async () => {
    const w = await world();
    const homeC = mkdtempSync(join(tmpdir(), "fr-ui-rows-runner-"));
    homes.push(homeC);
    // The cloud runner runs her agent on its own row; its model call is held.
    const cloud = await w.compose(
      homeC,
      { identity: { humanId: w.ada, agentId: w.agentId }, claimDeviceId: w.runner.id },
      [WAITING_CALL],
    );
    open.push(cloud);
    const run = cloud.runner.start({
      agentId: w.agentId,
      projectId: w.project.id,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      runner: "cloud",
      deviceId: w.runner.id,
      appVersion: "0.0.0-ui-contract",
      grant: {
        allowedTools: cloud.toolsForRun().names(),
        allowedPaths: [],
        allowedDomains: [],
        grantedSecrets: [],
      },
    });
    const working = async () =>
      (await cloud.store.session.active(w.agentId)).find((s) => s.runner === "cloud");
    await eventually(
      async () => {
        const s = await working();
        return (
          !!s && (await cloud.store.event.ofTypes(s.id, ["task.started"], { limit: 1 })).length > 0
        );
      },
      "the cloud runner's task to start",
      async () => JSON.stringify(await working()),
      15_000,
    );
    const row = (await working()) as NonNullable<Awaited<ReturnType<typeof working>>>;
    expect(row.device_id).toBe(w.runner.id);

    // The desktop starts (its crash recovery runs) and reads the Sessions list.
    const desk = await w.desktop();
    const client = clientOf(desk);
    const listed = async () => sessionRowOf(await client.projectSessions(w.project.id), row.id);
    const shown = {
      working: true,
      endedAt: null,
      gist: 'Club site · the coder works on "Fix the menu"',
      endedWords: null,
    };
    expect(await listed()).toMatchObject(shown);

    // Stop now and Stop after this task from the desktop say where it runs and end nothing.
    const stopped = await refusal(client.stopSession(row.id));
    expect(stopped).toMatchObject({ status: 409 });
    expect(describeError(stopped)).toBe(
      "This session runs on your cloud runner, not on this computer, so it keeps running.",
    );
    expect(describeError(await refusal(client.pauseSession(row.id)))).toBe(
      "This session runs on your cloud runner, not on this computer, so it keeps running.",
    );
    expect((await desk.store.session.mustGet(row.id)).status).toBe("running");
    expect(await listed()).toMatchObject(shown);

    // The desktop restarts: its recovery leaves the row as it is.
    await desk.close();
    const again = await w.desktop();
    expect((await again.store.session.mustGet(row.id)).status).toBe("running");
    expect(sessionRowOf(await clientOf(again).projectSessions(w.project.id), row.id)).toMatchObject(
      shown,
    );

    // The cloud runner stops its own run.
    await cloud.kill.stop({ sessionId: row.id }, "test over", { freeze: false, by: "you" });
    await run.catch(() => undefined);
    await settleSessions(cloud);
  }, 90_000);

  it("the other computer's running session stays running when this desktop starts, and Stop says it runs there", async () => {
    const w = await world();
    // Her other computer (home B), bound to her by id, starts a session through its own app.
    const other = await w.compose(
      w.homeB,
      { identity: { humanId: w.ada, agentId: w.agentId }, claimDeviceId: w.deskB.id },
      [WAITING_CALL],
    );
    open.push(other);
    const started = await clientOf(other).startSession({
      agentId: w.agentId,
      projectId: w.project.id,
      trigger: "manual",
    });
    const sessionId = started.session?.id ?? "";
    await eventually(
      async () =>
        (await other.store.event.ofTypes(sessionId, ["task.started"], { limit: 1 })).length > 0,
      "the other computer's task to start",
      async () =>
        JSON.stringify({
          started,
          sessions: (await other.store.session.active(w.agentId)).map((s) => [s.id, s.status]),
          events: sessionId
            ? (await other.store.event.list(sessionId, 0, 50)).map((e) => e.type)
            : [],
        }),
      15_000,
    );
    expect((await other.store.session.mustGet(sessionId)).device_id).toBe(w.deskB.id);

    const desk = await w.desktop();
    const row = await desk.store.session.mustGet(sessionId);
    expect(row.status).toBe("running");
    expect(row.summary).not.toContain("Interrupted");
    const client = clientOf(desk);
    expect(sessionRowOf(await client.projectSessions(w.project.id), row.id)).toMatchObject({
      working: true,
      gist: 'Club site · the coder works on "Fix the menu"',
    });
    const stopped = await refusal(client.stopSession(row.id));
    expect(describeError(stopped)).toBe(
      "This session runs on your other computer, not on this one, so it keeps running.",
    );
    expect((await desk.store.session.mustGet(row.id)).status).toBe("running");

    await other.kill.stop({ sessionId: row.id }, "test over", { freeze: false, by: "you" });
    await settleSessions(other);
  }, 90_000);

  it("a session this desktop left running when it died is still ended as interrupted", async () => {
    const w = await world();
    const desk = await w.desktop();
    // A ghost of this desktop's own device (its process died while it ran).
    const ghost = await desk.store.session.insert({
      agent_id: w.agentId,
      project_id: w.project.id,
      trigger: "manual",
      plan: {} as never,
      budget_cap_usd_micro: 1_000_000,
      step_cap: 10,
      spent_usd_micro: 0,
      steps: 0,
      started_at: T0,
      status: "planned",
      summary: "",
      handoff: {},
      runner: "pc",
      device_id: w.deskA.id,
      author_agent: w.agentId,
    });
    await desk.store.session.start(ghost.id, ghost.version);
    await desk.close();
    const again = await w.desktop();
    const ended = await again.store.session.mustGet(ghost.id);
    expect(ended.status).toBe("stopped");
    expect(ended.summary).toBe("Interrupted: Forerunner closed while this session ran.");
  }, 60_000);
});

// w8f-own-devices, wave 8 (W8e-left-28, never cut): POST /sessions passed body.agentId to the
// start without checking whose agent it is. Another person's agent on the store (a legacy
// shared store's row) or an id that names nobody is refused in words before the start check's
// prelude, and nothing starts, is kept or is written.
describe("w8f-own-devices, wave 8: POST /sessions starts only your own agent (W8e-left-28)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("another person's agent and an unknown agent id are 403 in words; nothing starts", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-start-agent-"));
    homes.push(home);
    const clock = new SimulatedClock("2026-11-30T08:00:00Z");
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "ok" }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "Ada", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    try {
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
      const project = await client.createProject({ name: "Club site", goal: "Menus that work" });
      await rt.store.task.insert({
        project_id: project.id,
        title: "Fix the menu",
        outcome: "The menu opens on phones",
        acceptance_criteria: ["opens"],
        risk_tier: 0,
        status: "ready",
        priority: 5,
        est_cost_usd_micro: 100_000,
        reason: "seed",
      });
      // Another person's row and agent on this store.
      const bob = await rt.store.human.insert({ name: "Bob", email: "bob@example.test" });
      const bobsAgent = await rt.store.agent.insert({
        name: "Bob's agent",
        owner_human_id: bob.id,
      });
      for (const agentId of [bobsAgent.id, "no-such-agent"]) {
        const refused = await client
          .startSession({ agentId, projectId: project.id, trigger: "manual" })
          .then(
            () => null,
            (e: unknown) => e,
          );
        expect(refused).toMatchObject({ status: 403 });
        expect(describeError(refused)).toBe(
          "That agent is not one of yours, so no session starts for it.",
        );
      }
      expect(await rt.store.session.active(bobsAgent.id)).toEqual([]);
      expect(await rt.store.session.active(rt.agent.id)).toEqual([]);
      expect(rt.scheduler.isActive(bobsAgent.id)).toBe(false);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);
});

// w8f-own-devices, wave 8 (W8e-left-29, never cut; L4i-left-11 with W8a-left-17): POST
// /projects/:id/take-over/retry read any project by id with no ownership check, unlike the
// take-out and close routes; and the fake daemon answered 403 "not your project" where the
// daemon answers 404 for an unknown project (own-devices-routes.test.ts mirrors these cases).
describe("w8f-own-devices, wave 8: take-over retry refuses another person's project; an unknown project is 404 (W8e-left-29)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("another person's project is 403 and nothing is tried; an unknown project is 404 on the retry, merge, preview and close routes", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-retry-owner-"));
    homes.push(home);
    const clock = new SimulatedClock("2026-11-30T08:00:00Z");
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "ok" }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "Ada", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    try {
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
      // Bob's project on this store (a legacy shared store's row), taken over by him.
      const bob = await rt.store.human.insert({ name: "Bob", email: "bob@example.test" });
      const bobsAgent = await rt.store.agent.insert({
        name: "Bob's agent",
        owner_human_id: bob.id,
      });
      const bobs = await rt.store.project.insert({
        name: "Kite club",
        goal: "Kites",
        autonomy_level: 2,
        repos: ["https://github.com/o/kite"],
        settings: {
          members: [bobsAgent.id],
          took_over: { projects: ["p-old"], name: "Old kite", at: "2026-11-29T08:00:00Z" },
        },
        author_human: bob.id,
      });
      const before = await rt.store.project.mustGet(bobs.id);
      const refused = await client.retryTakeOver(bobs.id).then(
        () => null,
        (e: unknown) => e,
      );
      expect(refused).toMatchObject({ status: 403 });
      expect(describeError(refused)).toBe("not your project");
      expect(await rt.store.project.mustGet(bobs.id)).toEqual(before);

      // An id that names no project: 404 on each route, as the fake answers.
      for (const call of [
        () => client.retryTakeOver("no-such-project"),
        () => client.mergePullRequest("no-such-project", 3),
        () => client.previewPullRequest("no-such-project", 3),
        () => client.closePullRequest("no-such-project", 3),
      ]) {
        const missing = await call().then(
          () => null,
          (e: unknown) => e,
        );
        expect(missing).toMatchObject({ status: 404 });
      }
    } finally {
      await rt.close();
    }
  }, 60_000);
});

// w8f-own-devices, wave 8 (W8e-left-27): GET /health reported config.json's store (or "sqlite")
// while compose opened the one FORERUNNER_STATE_URL named (bench A showed "stateUrl":"sqlite").
// It names the store compose opened, redacted; the fake daemon answers alike.
describe("w8f-own-devices, wave 8: GET /health names the store compose opened (W8e-left-27)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("with FORERUNNER_STATE_URL set and no config.json store, /health names that store", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-health-store-"));
    const data = mkdtempSync(join(tmpdir(), "fr-ui-health-store-data-"));
    homes.push(home, data);
    const storeUrl = `sqlite:${join(data, "elsewhere.sqlite")}`;
    const clock = new SimulatedClock("2026-11-30T08:00:00Z");
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home, FORERUNNER_STATE_URL: storeUrl },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "ok" }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "Ada", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    try {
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
      expect((await client.health()).stateUrl).toBe(storeUrl);
    } finally {
      await rt.close();
    }
  }, 60_000);
});

// w8f-own-devices, wave 8 (W8e-left-31): the refused daemon's /health put the refusal's sentence
// into sandbox.reason too, so a screen that shows the sandbox's reason repeated it. The sentence
// is said once, in `refused`.
describe("w8f-own-devices, wave 8: the refused /health says its sentence once (W8e-left-31)", () => {
  it("refused carries the sentence; sandbox.reason holds no copy of it", async () => {
    const sentence =
      "This computer points at another person's Forerunner data. Use your own Forerunner, link the repository and choose Work together.";
    const { app, token } = createRefusedDaemonApp({
      dirs: { runtime: mkdtempSync(join(tmpdir(), "fr-ui-refused-health-")) },
      appVersion: "0.0.0-ui-contract",
      profile: "default",
      stateUrl: "postgres://bob:secret@db.example:5432/forerunner",
    });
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
    const health = await client.health();
    expect(health.refused).toEqual({ code: "identity_foreign", sentence });
    expect(health.sandbox.reason).toBe("Not checked.");
    expect(JSON.stringify(health).split(sentence)).toHaveLength(2);
    expect(health.stateUrl).toBe("postgres://[REDACTED]@db.example:5432/forerunner");
  });
});

// w8f-own-devices-tail, wave 8 (W8e-left-35, W8a-left-14): a name or time zone saved in the setup
// assistant reached only the window that saved it: POST /setup/profile published nothing on
// /events, so another open window (a second app window, the phone's browser) kept the old name
// and the old zone's clocks until a reload. The route now announces the save with the frame on
// which every window reads /me again (agent.changed, the same frame a rename sends).
describe("w8f-own-devices-tail, wave 8: a name or zone saved in setup reaches every open window (W8e-left-35)", () => {
  const homes: string[] = [];
  afterAll(() => {
    setPersonZone(null);
    return removeHomes(homes);
  });

  it("window A saves a new name and zone through POST /setup/profile; window B, live on /events, reads /me again and shows both without a reload", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8f-profile-event-"));
    homes.push(home);
    const clock = new SystemClock();
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "ok" }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "Ada", agentName: "Alice", timezone: "Europe/Zurich" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    const events = new AbortController();
    try {
      const { app, token } = createDaemonApp(rt);
      const config = {
        baseUrl: "http://daemon.test",
        token,
        source: "env" as const,
        installId: null,
        platform: null,
        shellVersion: null,
      };
      const windowOf = () => {
        const client = createClient(config, inProcessFetch(app));
        return { client, store: createStore(config, memoryStorage()) };
      };
      const a = windowOf();
      const b = windowOf();
      await refreshIdentity(b.client, b.store);
      expect(b.store.getState().me).toMatchObject({ name: "Ada", timezone: "Europe/Zurich" });
      // Window B listens as the app does: each frame parsed by the app's own parser, and on
      // agent.changed the app's own handler (refreshIdentity) reads /me and /agents again.
      const heard: string[] = [];
      const res = await b.client.raw({
        method: "GET",
        path: "/events",
        accept: "text/event-stream",
        signal: events.signal,
      });
      void (async () => {
        try {
          for await (const f of readSseStream(res)) {
            const ev = parseDaemonEvent(f.event, f.data);
            if (!ev) continue;
            heard.push(ev.event);
            if (ev.event === "agent.changed") await refreshIdentity(b.client, b.store);
          }
        } catch {
          // closed at the end of the test
        }
      })();
      // Window A: the setup assistant's Continue (name and zone; the agent's name unchanged).
      const saved = await a.client.setupProfile({
        name: "Ada Lovelace",
        timezone: "America/New_York",
        agentName: "Alice",
      });
      expect(saved.agentName).toBe("Alice");
      await eventually(
        async () => b.store.getState().me?.timezone === "America/New_York",
        "window B to read the new zone from /me",
        async () =>
          `heard ${JSON.stringify(heard)}; B has ${JSON.stringify(b.store.getState().me)}`,
        10_000,
      );
      expect(b.store.getState().me).toMatchObject({
        name: "Ada Lovelace",
        timezone: "America/New_York",
      });
      // A refused or empty save announces nothing: an unknown zone is 400 and writes nothing.
      const before = heard.filter((e) => e === "agent.changed").length;
      await expect(a.client.setupProfile({ timezone: "Mars/Olympus" })).rejects.toMatchObject({
        status: 400,
      });
      await new Promise((r) => setTimeout(r, 50));
      expect(heard.filter((e) => e === "agent.changed")).toHaveLength(before);
    } finally {
      events.abort();
      await rt.close();
    }
  }, 60_000);
});

// w8f-own-devices-tail, wave 8 (W8e-left-38, W8c-left-20): a project this computer does not have
// reached the page as the daemon's raw text with its id ("project 01a2… not found"). Every route's
// 404 for it now says NO_SUCH_PROJECT, which the page and Talk show as they get it.
describe("w8f-own-devices-tail, wave 8: a project this computer does not have is said in words (W8e-left-38)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("GET /projects/:id, its conversation and its sessions answer 404 with the sentence, no id; the client's banner text is the sentence", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8f-no-project-"));
    homes.push(home);
    const clock = new SimulatedClock("2026-11-30T08:00:00Z");
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "ok" }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "Ada", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    try {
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
      const gone = "01a2c3d4-0000-7000-8000-000000000000";
      const reads: Array<[string, () => Promise<unknown>]> = [
        ["GET /projects/:id", () => client.project(gone)],
        ["GET /projects/:id/conversation", () => client.conversation(gone)],
        ["GET /projects/:id/sessions", () => client.projectSessions(gone)],
      ];
      for (const [route, read] of reads) {
        const err = await read().then(
          () => null,
          (e: unknown) => e,
        );
        expect(err, route).toBeInstanceOf(ApiError);
        expect((err as ApiError).status, route).toBe(404);
        expect(describeError(err), route).toBe(NO_SUCH_PROJECT);
        expect(describeError(err), route).not.toContain("01a2c3d4");
      }
    } finally {
      await rt.close();
    }
  }, 60_000);

  // fixup-w8f-own-devices-tail (review of 2026-12-01): Talk offers no voice for a project this
  // computer does not have, and the daemon starts no voice session about one either: before,
  // POST /voice/sessions took any projectId and failed only when voice was not installed.
  it("POST /voice/sessions for a project this computer does not have answers 404 with the sentence; for a known project it gets past that check", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8f-no-project-voice-"));
    homes.push(home);
    const clock = new SimulatedClock("2026-11-30T08:00:00Z");
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "ok" }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "Ada", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    try {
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
      const gone = "01a2c3d4-0000-7000-8000-000000000000";
      const err = await client
        .startVoiceSession({ mode: "push_to_talk", replyMode: "voice", projectId: gone })
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).status).toBe(404);
      expect(describeError(err)).toBe(NO_SUCH_PROJECT);
      expect(rt.voice.list()).toEqual([]);
      // A project this computer has passes the check: this daemon has no voice installed, so
      // it answers what it always did (503 with the reason), not the sentence.
      const project = await client.createProject({ name: "Kite club", goal: "Fly kites" });
      const known = await client
        .startVoiceSession({ mode: "push_to_talk", replyMode: "voice", projectId: project.id })
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(known).toBeInstanceOf(ApiError);
      expect((known as ApiError).status).toBe(503);
      expect(describeError(known)).not.toBe(NO_SUCH_PROJECT);
      // Sibling (rule 8): a line about a project this computer does not have, by POST /chat and
      // by the stream the Chat tab uses, gets the same sentence (before: 500 "FOREIGN KEY
      // constraint failed").
      const line = {
        humanId: rt.human.id,
        agentId: rt.agent.id,
        projectId: gone,
        projectTab: true,
        text: "what is left?",
        source: "text" as const,
      };
      for (const [route, send] of [
        ["POST /chat", () => client.chat(line)],
        ["POST /chat/stream", () => streamChat(client, line)],
      ] as const) {
        const refused = await send().then(
          () => null,
          (e: unknown) => e,
        );
        expect(refused, route).toBeInstanceOf(ApiError);
        expect((refused as ApiError).status, route).toBe(404);
        expect(describeError(refused), route).toBe(NO_SUCH_PROJECT);
      }
    } finally {
      await rt.close();
    }
  }, 60_000);

  // fixup-w8f-own-devices-tail (review of 2026-12-01, rule 8): the Data tab's routes have their
  // own error handler. For a project this computer does not have, GET answered 200 with an empty
  // list (as if the project had no data) and the writes answered "project <id> not found".
  it("the Data tab's routes for a project this computer does not have answer 404 with the sentence, no id", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8f-no-project-data-"));
    homes.push(home);
    const clock = new SimulatedClock("2026-11-30T08:00:00Z");
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "ok" }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "Ada", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    try {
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
      const gone = "01a2c3d4-0000-7000-8000-000000000000";
      const calls: Array<[string, () => Promise<unknown>]> = [
        ["GET /projects/:id/data", () => client.dataAssets(gone)],
        [
          "POST /projects/:id/data",
          () =>
            client.registerDataAsset(gone, {
              locator: "https://example.com/members.csv",
              kind: "table",
            }),
        ],
        [
          "POST /projects/:id/data/import",
          () => client.importProject(gone, { source: "folder", locator: "/tmp/nothing-here" }),
        ],
      ];
      for (const [route, call] of calls) {
        const err = await call().then(
          () => null,
          (e: unknown) => e,
        );
        expect(err, route).toBeInstanceOf(ApiError);
        expect((err as ApiError).status, route).toBe(404);
        expect(describeError(err), route).toBe(NO_SUCH_PROJECT);
        expect(describeError(err), route).not.toContain("01a2c3d4");
      }
      // A project this computer has still lists its data (none yet).
      const project = await client.createProject({ name: "Kite club", goal: "Fly kites" });
      expect(await client.dataAssets(project.id)).toEqual([]);
    } finally {
      await rt.close();
    }
  }, 60_000);
});

// w8g-own-devices, wave 8 (W8f-left-8, never cut): when the person's other computer is gone
// (crashed or asleep for good), this computer still showed its session as working with a growing
// minute count, and Stop answered 'This session runs on your other computer, not on this one, so
// it keeps running.', which nothing here could know. Now, once that computer was not seen within
// the claim's TTL (its device row's last_seen, or the session's last write), the run bar, the
// Sessions row and Stop say when it was last seen and what ends its session; a computer seen
// lately keeps 'keeps running'. One store, the person's two desktops composed on it.
describe("w8g-own-devices, wave 8: a session on your other computer that is gone is never said to keep running (W8f-left-8)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
    removeHomes(homes);
  });
  const T0 = "2026-11-30T08:00:00Z";
  const clientOf = (rt: RuntimeApp) => {
    const { app, token } = createDaemonApp(rt);
    return createClient(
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
  };
  const refusal = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: unknown) => e,
    );

  it("past the claim's TTL the run bar, the Sessions row and Stop say when it was last seen; seen lately it keeps running", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "fr-ui-gone-data-"));
    const homeA = mkdtempSync(join(tmpdir(), "fr-ui-gone-desk-"));
    const homeB = mkdtempSync(join(tmpdir(), "fr-ui-gone-other-"));
    homes.push(dataDir, homeA, homeB);
    const stateUrl = `sqlite:${join(dataDir, "state.sqlite")}`;
    const compose = (
      home: string,
      clock: SimulatedClock,
      extra: Partial<ComposeOptions>,
      script: ConstructorParameters<typeof ScriptedProvider>[0] = [{ text: "ok" }],
    ) =>
      composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl,
        vault: new MemoryVault(),
        provider: new AcceptingCriticProvider(new ScriptedProvider(script, clock)),
        registryDir: REGISTRY,
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        startServices: false,
        statusDaemon: false,
        ...extra,
      }).then((rt) => {
        open.push(rt);
        return rt;
      });
    const first = await compose(homeA, new SimulatedClock(T0), {
      identity: { humanName: "Ada", agentName: "Alice", timezone: "UTC" },
    });
    const ada = first.human.id;
    const agentId = first.agent.id;
    const project = await first.store.project.insert({
      name: "Club site",
      goal: "Menus that work",
      autonomy_level: 2,
    });
    await first.store.task.insert({
      project_id: project.id,
      title: "Fix the menu",
      outcome: "The menu opens on phones",
      acceptance_criteria: ["opens"],
      risk_tier: 0,
      status: "ready",
      priority: 5,
      est_cost_usd_micro: 100_000,
      reason: "seed",
    });
    const device = (name: string) =>
      first.store.device.register({
        owner_human_id: ada,
        name,
        platform: "linux",
        public_key: `${name}-public-key`,
        kind: "desktop",
      });
    const deskA = await device("ada-laptop");
    const deskB = await device("ada-desk");
    await first.close();

    // Her other computer starts a session; its model call is held.
    const other = await compose(
      homeB,
      new SimulatedClock(T0),
      { identity: { humanId: ada, agentId }, claimDeviceId: deskB.id },
      [WAITING_CALL],
    );
    const started = await clientOf(other).startSession({
      agentId,
      projectId: project.id,
      trigger: "manual",
    });
    const sessionId = started.session?.id ?? "";
    await eventually(
      async () =>
        (await other.store.event.ofTypes(sessionId, ["task.started"], { limit: 1 })).length > 0,
      "the other computer's task to start",
      async () => JSON.stringify(started),
      15_000,
    );
    await other.store.device.seen(deskB.id, T0);

    // This computer, while the other was seen lately: its session keeps running, in the old words.
    const deskClock = new SimulatedClock(T0);
    const desk = await compose(homeA, deskClock, { claimDeviceId: deskA.id });
    const client = clientOf(desk);
    const entry = async () => (await client.running()).find((r) => r.sessionId === sessionId);
    expect(await entry()).toMatchObject({
      text: 'Club site · the coder works on "Fix the menu"',
      elsewhere: "running",
    });
    expect(describeError(await refusal(client.stopSession(sessionId)))).toBe(
      "This session runs on your other computer, not on this one, so it keeps running.",
    );

    // The other computer is not seen for longer than the claim's TTL (30 minutes).
    await deskClock.advance(31 * 60_000);
    const gone =
      "Your other computer was last seen at 08:00: its session ends when Forerunner starts there again, or goes on if it wakes.";
    expect(await entry()).toMatchObject({
      text: "Club site · on your other computer, last seen at 08:00",
      elsewhere: "gone",
    });
    const stopped = await refusal(client.stopSession(sessionId));
    expect(stopped).toMatchObject({ status: 409 });
    expect(describeError(stopped)).toBe(gone);
    expect(describeError(await refusal(client.pauseSession(sessionId)))).toBe(gone);
    expect((await desk.store.session.mustGet(sessionId)).status).toBe("running");
    expect((await client.health()).running).toMatchObject({ waiting: true });
    // The Sessions row says the same, and its length stops at the last sign of that computer.
    const row = async () =>
      (await client.projectSessions(project.id)).working.find((r) => r.id === sessionId);
    const listed = await row();
    expect(listed).toMatchObject({
      working: true,
      gist: "Club site · on your other computer, last seen at 08:00",
    });
    expect(listed?.durationMs).not.toBeNull();
    await deskClock.advance(10 * 60_000);
    expect((await row())?.durationMs).toBe(listed?.durationMs);

    await other.kill.stop({ sessionId }, "test over", { freeze: false, by: "you" });
    await settleSessions(other);
    await settleSessions(desk);
  }, 90_000);
});

// w8g-own-devices, wave 8 (W8f-left-9, W8f-left-10; never cut): Settings > Your name on the
// person's own computer answered "This computer uses Forerunner data made on your other computer,
// so your name is changed there." after they revoked that computer's first row from their other
// computer (Settings > Devices), and on a desktop app start bound by FORERUNNER_HUMAN to a store
// where they had no desktop row. Through the UI's client against the real daemon, exact text.
describe("w8g-own-devices, wave 8: your own computer renames you (W8f-left-9, W8f-left-10)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
    removeHomes(homes);
  });
  const NAME_MADE_ELSEWHERE =
    "This computer uses Forerunner data made on your other computer, so your name is changed there.";
  const mk = (prefix: string) => {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    homes.push(dir);
    return dir;
  };
  const compose = (home: string, stateUrl: string, extra: Partial<ComposeOptions> = {}) => {
    const clock = new SimulatedClock("2026-12-01T08:00:00Z");
    return composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl,
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "ok" }], clock),
      registryDir: REGISTRY,
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
      ...extra,
    }).then((rt) => {
      open.push(rt);
      return rt;
    });
  };
  const clientOf = (rt: RuntimeApp) => {
    const { app, token } = createDaemonApp(rt);
    return createClient(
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
  };
  const refusal = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: unknown) => e,
    );
  const config = (stateUrl: string, humanId: string) => ({
    version: 1 as const,
    profile: "default",
    timezone: "UTC",
    githubApiBase: "http://gh.test",
    anthropicApiBase: "http://an.test",
    repos: [],
    credentials: { github: false, anthropic: false, anthropicSubscription: false },
    stateUrl,
    humanId,
  });

  it("revoked from her laptop in Settings > Devices, her desk's first row: the desk still renames her, also after a restart", async () => {
    const deskHome = mk("fr-ui-w8g-revoke-desk-");
    const stateUrl = `sqlite:${join(mk("fr-ui-w8g-revoke-data-"), "own.sqlite")}`;
    const deskRemote = { enabled: true, deviceName: "ada-desk" };
    // Her desk made her on its own store (its own Postgres), from before the install record.
    const made = await compose(deskHome, stateUrl, {
      identity: { humanName: "Ada", agentName: "Alice" },
      remote: deskRemote,
    });
    const ada = made.human.id;
    const deskRow = made.sessionDeviceId() as string;
    await made.close();
    rmSync(join(appDirs({ env: { FORERUNNER_HOME: deskHome } }).config, "install-human.json"), {
      force: true,
    });
    // Her laptop, bound by its settings, revokes the desk's row in Settings > Devices.
    const laptop = await compose(mk("fr-ui-w8g-revoke-laptop-"), stateUrl, {
      config: config(stateUrl, ada),
      remote: { enabled: true, deviceName: "ada-laptop" },
    });
    const revoked = await clientOf(laptop).revokeDevice(deskRow);
    expect(revoked.device.revoked).toBe(true);
    expect(describeError(await refusal(clientOf(laptop).setupProfile({ name: "Ada L." })))).toBe(
      NAME_MADE_ELSEWHERE,
    );
    await laptop.close();
    // The desk starts again with a new row: Settings > Your name saves.
    const desk = await compose(deskHome, stateUrl, {
      config: config(stateUrl, ada),
      remote: deskRemote,
    });
    expect(desk.sessionDeviceId()).not.toBe(deskRow);
    expect((await clientOf(desk).setupProfile({ name: "Ada Lovelace" })).name).toBe("Ada Lovelace");
    await desk.close();
    const again = await compose(deskHome, stateUrl, {
      config: config(stateUrl, ada),
      remote: deskRemote,
    });
    expect((await clientOf(again).setupProfile({ name: "Ada" })).name).toBe("Ada");
    expect((await clientOf(again).me()).name).toBe("Ada");
  }, 60_000);

  it("W8f-left-10: an app start named by FORERUNNER_HUMAN where she had no desktop row registers its row first, and Settings > Your name saves", async () => {
    const stateUrl = `sqlite:${join(mk("fr-ui-w8g-env-data-"), "own.sqlite")}`;
    // A command-line one-shot made her there: no desktop row of hers.
    const oneShot = await compose(mk("fr-ui-w8g-env-cli-"), stateUrl, {
      identity: { humanName: "Ada", agentName: "Alice" },
    });
    const ada = oneShot.human.id;
    await oneShot.close();
    const deskHome = mk("fr-ui-w8g-env-desk-");
    const desk = await compose(deskHome, stateUrl, {
      env: { FORERUNNER_HOME: deskHome, FORERUNNER_HUMAN: ada },
      remote: { enabled: true, deviceName: "ada-desk" },
    });
    const client = clientOf(desk);
    expect((await client.devices()).devices.map((d) => d.name)).toContain("ada-desk");
    expect((await client.setupProfile({ name: "Ada Lovelace" })).name).toBe("Ada Lovelace");
  }, 60_000);
});

// w8g-own-devices, wave 8 (W8f-left-68, never cut): the person's own install from before the
// install record, on a store of its own with no settings naming them and no device row there, was
// refused only as another person's data. The refusal now says what to set; set, the data opens.
// Through the UI's client: the refused daemon's /health and setup route, then the composed start.
describe("w8g-own-devices, wave 8: your own data from before says what to set (W8f-left-68)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("/health carries the refusal with what to set; with FORERUNNER_HUMAN set her project opens", async () => {
    // w8h-own-devices-rest (W8g-od2-humanhint; changed for the design): the exact value to set.
    const sentenceFor = (humanId: string) =>
      `This computer points at another person's Forerunner data. Use your own Forerunner, link the repository and choose Work together. If this is your own data from an earlier Forerunner, set FORERUNNER_HUMAN to ${humanId}, your id there, then start Forerunner again.`;
    const installHome = mkdtempSync(join(tmpdir(), "fr-ui-w8g-own-data-"));
    const dataHome = mkdtempSync(join(tmpdir(), "fr-ui-w8g-own-data-store-"));
    homes.push(installHome, dataHome);
    const stateUrl = `sqlite:${join(dataHome, "own.sqlite")}`;
    const clock = new SimulatedClock("2026-12-01T09:00:00Z");
    const compose = (env: Record<string, string> = {}, extra: Partial<ComposeOptions> = {}) =>
      composeRuntime({
        env: { FORERUNNER_HOME: installHome, ...env },
        dirs: appDirs({ env: { FORERUNNER_HOME: installHome } }),
        config: null,
        clock,
        stateUrl,
        vault: new MemoryVault(),
        provider: new ScriptedProvider([{ text: "ok" }], clock),
        registryDir: REGISTRY,
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        startServices: false,
        ...extra,
      });
    // Her earlier Forerunner made her there (no services ran: no device row).
    const first = await compose({}, { identity: { humanName: "Ada", email: "ada@example.test" } });
    const project = await first.store.project.insert({ name: "Club site", goal: "Menus" });
    const sentence = sentenceFor(first.human.id);
    const adaId = first.human.id;
    await first.close();
    // From before the install record.
    rmSync(join(appDirs({ env: { FORERUNNER_HOME: installHome } }).config, "install-human.json"), {
      force: true,
    });
    const refusal = await compose().then(
      () => null,
      (e: unknown) => e,
    );
    expect((refusal as Error).message).toBe(sentence);
    const { app, token } = createRefusedDaemonApp({
      dirs: appDirs({ env: { FORERUNNER_HOME: installHome } }),
      appVersion: "0.0.0-ui-contract",
      profile: "default",
      stateUrl,
      sentence: (refusal as Error).message,
      clock,
    });
    const refused = createClient(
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
    expect((await refused.health()).refused).toEqual({ code: "identity_foreign", sentence });
    expect(describeError(await refused.setupStatus().catch((e: unknown) => e))).toBe(sentence);
    // She sets FORERUNNER_HUMAN to the id the refusal named.
    const named = await compose({ FORERUNNER_HUMAN: adaId });
    try {
      const { app: own, token: ownToken } = createDaemonApp(named);
      const client = createClient(
        {
          baseUrl: "http://daemon.test",
          token: ownToken,
          source: "env",
          installId: null,
          platform: null,
          shellVersion: null,
        },
        (input, init) => Promise.resolve(own.request(input, init)),
      );
      expect((await client.health()).refused).toBeUndefined();
      expect((await client.projects()).map((p) => p.name)).toContain("Club site");
      expect((await client.project(project.id)).name).toBe("Club site");
    } finally {
      await named.close();
    }
  }, 60_000);
});

// w8g-own-devices, wave 8 (W8f-left-13, W8e-left-38's siblings): routes that name a project this
// computer does not have (an old link, a project of the person's other computer) answered 200
// with nothing, a body refusal, a raw 500 or the commands' lower-case lines. Every route that
// takes a projectId in its path, POST /sessions and the commands now say it in words: 404
// NO_SUCH_PROJECT, never a 500 or an id. The sweep walks DAEMON_ROUTES, so a new project route
// is covered as it is listed.
describe("w8g-own-devices, wave 8: a project this computer does not have is said in words on every route (W8f-left-13)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  const SAID = "This computer has no such project. Open one from Home.";

  it("every project route, POST /sessions and the commands answer in words", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8g-no-project-"));
    homes.push(home);
    const clock = new SimulatedClock("2026-12-01T08:00:00Z");
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "ok" }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "Ada", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    try {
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
      const gone = "01a2c3d4-0000-7000-8000-000000000000";
      const routes = Object.values(DAEMON_ROUTES)
        .map((r) => /^(GET|POST|PUT|DELETE|PATCH) (\/[^ ?]*)/.exec(r))
        .filter((m): m is RegExpExecArray => !!m)
        .filter((m) => /\/projects\/:(id|projectId)/.test(m[2] as string));
      expect(routes.length).toBeGreaterThan(30);
      const answers: string[] = [];
      for (const m of routes) {
        const method = m[1] as string;
        const path = (m[2] as string)
          .replace(/:(id|projectId)/, gone)
          .replace(":number", "7")
          .replace(":path", "README.md");
        const res = await app.request(path, {
          method,
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          ...(method === "GET" ? {} : { body: "{}" }),
        });
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        answers.push(`${method} ${m[2]} -> ${res.status} ${body.message ?? ""}`);
      }
      expect(answers.filter((a) => !a.endsWith(`-> 404 ${SAID}`))).toEqual([]);
      // POST /sessions with a project this computer does not have: in words, before the start gate.
      const start = await client
        .startSession({ agentId: rt.agent.id, projectId: gone, trigger: "manual" })
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(start).toMatchObject({ status: 404 });
      expect(describeError(start)).toBe(SAID);
      // A command naming a project nobody has here, and one about an active project that is gone.
      const named = await client.executeCommands({
        commands: [
          { name: "task.create", params: { project: "Nowhere", title: "Write the menu" } },
        ],
        wordsUsed: "add a task to Nowhere",
        source: "ui",
      });
      expect(named.status).toBe("refused");
      expect(named.reason).toBe('This computer has no project named "Nowhere".');
      const active = await client.executeCommands({
        commands: [{ name: "task.create", params: { title: "Write the menu" } }],
        wordsUsed: "add a task",
        source: "ui",
        projectId: gone,
      });
      expect(active.status).toBe("refused");
      expect(active.reason).toBe(SAID);
    } finally {
      await rt.close();
    }
  }, 60_000);
});

// w8h-own-devices-rest, wave 8 (W8g-od2-stopmenu, W8g-od2-sessionpage; never cut: false
// sentences). For a session the person's other computer runs, seen lately or gone, GET /running
// still offered Stop after this task and Stop now (their lines promise "It goes back to Ready"),
// and GET /sessions/:id read "Working" with no word of where it runs, although POST
// /sessions/:id/stop and /pause refuse it. Now the run bar's entry offers Stop all alone with the
// refusal's own sentence as its line, and the session view says where it runs; a gone computer's
// session reads when it was last seen. One store, the person's two desktops composed on it.
describe("w8h-own-devices-rest, wave 8: a session on your other computer offers no stop this computer cannot do (W8g-od2-stopmenu, W8g-od2-sessionpage, W8g-od2-pulse)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
    removeHomes(homes);
  });
  const T0 = "2026-11-30T08:00:00Z";
  const clientOf = (rt: RuntimeApp) => {
    const { app, token } = createDaemonApp(rt);
    return createClient(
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
  };

  it("GET /running offers Stop all alone with where it runs; GET /sessions/:id says where it runs, and once its computer is gone when it was last seen", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "fr-ui-away-data-"));
    const homeA = mkdtempSync(join(tmpdir(), "fr-ui-away-desk-"));
    const homeB = mkdtempSync(join(tmpdir(), "fr-ui-away-other-"));
    homes.push(dataDir, homeA, homeB);
    const stateUrl = `sqlite:${join(dataDir, "state.sqlite")}`;
    const compose = (
      home: string,
      clock: SimulatedClock,
      extra: Partial<ComposeOptions>,
      script: ConstructorParameters<typeof ScriptedProvider>[0] = [{ text: "ok" }],
    ) =>
      composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl,
        vault: new MemoryVault(),
        provider: new AcceptingCriticProvider(new ScriptedProvider(script, clock)),
        registryDir: REGISTRY,
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        startServices: false,
        statusDaemon: false,
        ...extra,
      }).then((rt) => {
        open.push(rt);
        return rt;
      });
    const first = await compose(homeA, new SimulatedClock(T0), {
      identity: { humanName: "Ada", agentName: "Alice", timezone: "UTC" },
    });
    const ada = first.human.id;
    const agentId = first.agent.id;
    const project = await first.store.project.insert({
      name: "Club site",
      goal: "Menus that work",
      autonomy_level: 2,
    });
    await first.store.task.insert({
      project_id: project.id,
      title: "Fix the menu",
      outcome: "The menu opens on phones",
      acceptance_criteria: ["opens"],
      risk_tier: 0,
      status: "ready",
      priority: 5,
      est_cost_usd_micro: 100_000,
      reason: "seed",
    });
    const device = (name: string) =>
      first.store.device.register({
        owner_human_id: ada,
        name,
        platform: "linux",
        public_key: `${name}-public-key`,
        kind: "desktop",
      });
    const deskA = await device("ada-laptop");
    const deskB = await device("ada-desk");
    await first.close();

    // Her other computer starts a session; its model call is held.
    const other = await compose(
      homeB,
      new SimulatedClock(T0),
      { identity: { humanId: ada, agentId }, claimDeviceId: deskB.id },
      [WAITING_CALL],
    );
    const started = await clientOf(other).startSession({
      agentId,
      projectId: project.id,
      trigger: "manual",
    });
    const sessionId = started.session?.id ?? "";
    await eventually(
      async () =>
        (await other.store.event.ofTypes(sessionId, ["task.started"], { limit: 1 })).length > 0,
      "the other computer's task to start",
      async () => JSON.stringify(started),
      15_000,
    );
    await other.store.device.seen(deskB.id, T0);
    // On the other computer itself the session is its own: every stop, no line.
    const there = (await clientOf(other).running()).find((r) => r.sessionId === sessionId);
    expect(there).toMatchObject({ stop: ["after", "now", "all"], explain: null });
    expect(there?.elsewhere).toBeUndefined();
    expect((await clientOf(other).session(sessionId)).elsewhere).toBeUndefined();

    // This computer, while the other was seen lately.
    const deskClock = new SimulatedClock(T0);
    // This computer's model: chat's turn below reads what its facts say runs now.
    const deskModel = new ScriptedProvider([{ text: "It ran on your other computer." }], deskClock);
    const desk = await compose(homeA, deskClock, {
      claimDeviceId: deskA.id,
      provider: new AcceptingCriticProvider(deskModel),
    });
    const client = clientOf(desk);
    const entry = async () => (await client.running()).find((r) => r.sessionId === sessionId);
    const seenWords =
      "This session runs on your other computer, not on this one, so it keeps running.";
    expect(await entry()).toMatchObject({
      text: 'Club site · the coder works on "Fix the menu"',
      elsewhere: "running",
      stop: ["all"],
      explain: seenWords,
    });
    const seenView = await client.session(sessionId);
    expect(seenView.elsewhere).toEqual({ state: "running", text: seenWords });
    expect(seenView.statusText).toBe("Working");
    // The project's card says where its session runs; seen lately it still offers the running one.
    const seenCard = await client.project(project.id);
    expect(seenCard.working?.elsewhere).toBe("running");
    expect(seenCard.statusLine?.action?.label).toBe("Open running session");
    // W8g-od2-pulse: the Sessions row says it runs elsewhere (it still pulses while seen).
    const listed = async () =>
      (await client.projectSessions(project.id)).working.find((r) => r.id === sessionId);
    expect((await listed())?.elsewhere).toBe("running");

    // The other computer is not seen for longer than the claim's TTL (30 minutes).
    await deskClock.advance(31 * 60_000);
    const gone =
      "Your other computer was last seen at 08:00: its session ends when Forerunner starts there again, or goes on if it wakes.";
    expect(await entry()).toMatchObject({
      text: "Club site · on your other computer, last seen at 08:00",
      elsewhere: "gone",
      stop: ["all"],
      explain: gone,
    });
    const goneView = await client.session(sessionId);
    expect(goneView.elsewhere).toEqual({ state: "gone", text: gone });
    expect(goneView.statusText).toBe("On your other computer, last seen at 08:00");
    // Home's and the project's line never offer "Open running session" for it.
    const goneCard = await client.project(project.id);
    expect(goneCard.working?.elsewhere).toBe("gone");
    expect(goneCard.statusLine).toMatchObject({
      text: "On your other computer, last seen at 08:00 (0 of 1 done)",
      action: {
        kind: "link",
        label: "Open the session",
        to: `/sessions/${encodeURIComponent(sessionId)}`,
      },
    });
    // W8g-od2-pulse: the Sessions row is marked gone (the tab drops its pulse).
    expect(await listed()).toMatchObject({
      elsewhere: "gone",
      gist: "Club site · on your other computer, last seen at 08:00",
    });
    // Chat's facts (the text the model receives) say when that computer was last seen, never
    // that the session runs (W8g-od2-sessionpage's chat half).
    await client.chat({
      humanId: ada,
      agentId,
      projectId: project.id,
      text: "what runs now?",
      source: "text",
    });
    const facts = deskModel.calls
      .map((c) => JSON.stringify(c.messages))
      .find((m) => m.includes("# Working now"));
    expect(facts).toContain(
      'A session on Club site is on your other computer, last seen at 08:00: \\"Fix the menu\\" (the coder); nothing here knows that it still works, and this computer cannot stop it.',
    );
    expect(facts).not.toContain("A session on Club site is running");
    // The routes still refuse it with the same sentence; nothing here ended it.
    const refused = await client.stopSession(sessionId).then(
      () => null,
      (e: unknown) => e,
    );
    expect(describeError(refused)).toBe(gone);
    expect((await desk.store.session.mustGet(sessionId)).status).toBe("running");

    await other.kill.stop({ sessionId }, "test over", { freeze: false, by: "you" });
    await settleSessions(other);
    await settleSessions(desk);
    // Once it ended, its page is an ended session's: no line about where it runs.
    expect((await client.session(sessionId)).elsewhere).toBeUndefined();
    const ended = (await client.projectSessions(project.id)).rows.find((r) => r.id === sessionId);
    expect(ended?.elsewhere).toBeUndefined();
  }, 90_000);
});

/**
 * w8h-start-tests, wave 8 (W8h-st2-nodevice, never cut: writing to the person's own work on
 * another computer). Work kept for GitHub is called gone (its pull request never opens, Redo does
 * it again) only by the computer whose session ran it: `lastRunHere` is true only when the run's
 * session names this install's device. One store, two homes, through the UI's client: the laptop
 * (its daemon registers device L and keeps work while GitHub is away) and a one-shot composed
 * without its device row (`startServices: false` and no GitHub host: device null), as an `fr`
 * command on the same store is. Before (w8g-start-tail at 3599e20), a process with no device
 * counted every run as here, so the one-shot's reads (the Tasks list's and the summary's sweep)
 * found no hold in its own folders and marked the laptop's kept work gone.
 */
describe("w8h-start-tests, wave 8: kept work is gone only where its session ran (W8h-st2-nodevice)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  const GONE = "Accepted · its kept work is gone";
  const THERE = "Accepted · pull request opens on your other computer";
  const WAITS = "Accepted · pull request opens once GitHub answers";
  const OFFLINE = "Write the offline note in offline.md";

  it("one store: a one-shot without its device row reads the laptop's work kept for GitHub (the Tasks list, the summary, the Start dialog's check): it is never called gone, nothing is promised there, and the laptop's next Start opens its pull request", async () => {
    const root = mkdtempSync(join(tmpdir(), "fr-ui-real-w8h-nodevice-"));
    homes.push(root);
    const bare = join(root, "site.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const seed = new GitOps({
      cwd: join(root, "seed"),
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await seed.clone(bare);
    writeFileSync(join(root, "seed", "README.md"), "# site\n");
    await seed.commitAll("seed");
    await seed.push("main");
    const memory = new MemoryGitHost("alice");
    await memory.createRepo({ owner: "o", name: "site", private: true, cloneUrl: bare });
    const github = { off: false };
    const gitHost = new Proxy(memory, {
      get(target, prop) {
        const value = Reflect.get(target, prop);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) =>
          github.off
            ? Promise.reject(
                new ForerunnerError(
                  "provider_error",
                  "GitHub API unreachable at http://127.0.0.1:9: connection refused",
                  { retryable: true },
                ),
              )
            : (value as (...a: unknown[]) => unknown).apply(target, args);
      },
    }) as MemoryGitHost;
    const stateUrl = `sqlite:${join(root, "state.sqlite")}`;
    const laptopHome = join(root, "laptop");
    const oneShotHome = join(root, "one-shot");
    const laptopOver = {
      env: { FORERUNNER_HOME: laptopHome },
      dirs: appDirs({ env: { FORERUNNER_HOME: laptopHome } }),
      stateUrl,
      gitHost,
    };
    type World = Awaited<ReturnType<typeof composeWithRolePlayer>>;
    let laptop: World = await composeWithRolePlayer({}, laptopOver);
    let oneShot: World | null = null;
    const humanId = laptop.rt.human.id;
    const deviceL = laptop.rt.sessionDeviceId();
    expect(deviceL).toEqual(expect.any(String));
    const startAndSettle = async (w: World, projectId: string) => {
      const started = await w.client.startSession({ agentId: w.rt.agent.id, projectId });
      expect(started.result).toBe("started");
      await settleSessions(w.rt);
      return started.session?.id ?? "";
    };
    const addTask = (w: World, projectId: string, title: string) =>
      w.client.createTask(projectId, {
        title,
        outcome: `${title} is done`,
        riskTier: 1,
        specialist: "coder",
      });
    const reasonOf = async (w: World, id: string) => (await w.rt.store.task.get(id))?.reason;
    const labelOf = async (w: World, projectId: string, id: string) =>
      (await w.client.tasks(projectId)).find((t) => t.id === id)?.display?.label;
    try {
      const site = await laptop.client.createProject({
        name: "Kept site",
        goal: "A site",
        repos: ["o/site"],
      });
      // The laptop has the project's copy, then keeps one task's work while GitHub is away.
      await addTask(laptop, site.id, "Write the notes page in notes.md");
      await startAndSettle(laptop, site.id);
      const kept = await addTask(laptop, site.id, OFFLINE);
      github.off = true;
      const keptSession = await startAndSettle(laptop, site.id);
      expect((await laptop.rt.store.session.get(keptSession))?.device_id).toBe(deviceL);
      expect(await labelOf(laptop, site.id, kept.id)).toBe(WAITS);
      const hold = join(laptop.rt.dirs.worktrees, kept.id, ".git", PUSH_HELD_FILE);
      expect(existsSync(hold)).toBe(true);
      await laptop.rt.close();

      // A one-shot on the same store, in its own home, composed without its device row.
      oneShot = await composeWithRolePlayer(
        {},
        {
          env: { FORERUNNER_HOME: oneShotHome, FORERUNNER_HUMAN: humanId },
          dirs: appDirs({ env: { FORERUNNER_HOME: oneShotHome } }),
          stateUrl,
          startServices: false,
        },
      );
      const w1 = oneShot;
      expect(w1.rt.sessionDeviceId()).toBeNull();
      // Its reads leave the laptop's kept work waiting, and its check promises nothing it
      // cannot open. Before: the Tasks list's sweep marked it gone (the row read GONE).
      expect(await labelOf(w1, site.id, kept.id)).toBe(THERE);
      await w1.client.projectSummary(site.id);
      const check = await w1.client.startCheck(site.id);
      expect(check.pullRequestsWaiting).toEqual([]);
      expect(await reasonOf(w1, kept.id)).toBe(PR_WAITS_REASON);
      expect((await w1.client.tasks(site.id)).map((t) => t.display?.label)).not.toContain(GONE);
      await w1.rt.close();
      oneShot = null;

      // The laptop again, GitHub answering: still waiting here, and its Start opens it.
      github.off = false;
      laptop = await composeWithRolePlayer({}, laptopOver);
      expect(laptop.rt.sessionDeviceId()).toBe(deviceL);
      expect(await labelOf(laptop, site.id, kept.id)).toBe(WAITS);
      expect((await laptop.client.startCheck(site.id)).pullRequestsWaiting).toEqual([
        { taskId: kept.id, title: OFFLINE },
      ]);
      expect(existsSync(hold)).toBe(true);
      const opened = await startAndSettle(laptop, site.id);
      const lines = (await laptop.client.sessionEvents(opened))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(
        lines.filter((l) => l.startsWith(`GitHub answered: "${OFFLINE}" has its pull request #`)),
        lines.join("\n"),
      ).toHaveLength(1);
    } finally {
      if (oneShot) {
        await settleSessions(oneShot.rt);
        await oneShot.rt.close();
      }
      await settleSessions(laptop.rt);
      await laptop.rt.close();
    }
  }, 180_000);
});

// w8f-words-fake, wave 8 (W8h-od3-taskrunning, W8h-od3-sofar, W8h-od4-quit; never cut: false
// sentences). Once the person's other computer was not seen within the claim's TTL, the run bar,
// the session page and the Sessions row said when it was last seen, but the task its session
// held still read "Running" on its Tasks row, in the Overview's Next, in the session page's
// "Tasks in this session" and in chat's task list; chat's facts said "running_sessions: 1"; the
// Sessions row said "$0.00 so far"; and /health counted the other computer's session as this
// computer's (the desktop's Quit asked whether to stop a session that runs elsewhere). One store,
// the person's two desktops composed on it.
describe("w8f-words-fake, wave 8: a task your gone computer's session holds is never called running (W8h-od3-taskrunning, W8h-od3-sofar, W8h-od4-quit)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
    removeHomes(homes);
  });
  const T0 = "2026-11-30T08:00:00Z";
  const clientOf = (rt: RuntimeApp) => {
    const { app, token } = createDaemonApp(rt);
    return createClient(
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
  };

  it("GET /projects/:id/tasks, /projects/:id/summary, /sessions/:id/tasks, /projects/:id/sessions, chat's facts and /health say what is known of it", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "fr-ui-wf-data-"));
    const homeA = mkdtempSync(join(tmpdir(), "fr-ui-wf-desk-"));
    const homeB = mkdtempSync(join(tmpdir(), "fr-ui-wf-other-"));
    homes.push(dataDir, homeA, homeB);
    const stateUrl = `sqlite:${join(dataDir, "state.sqlite")}`;
    const compose = (
      home: string,
      clock: SimulatedClock,
      extra: Partial<ComposeOptions>,
      script: ConstructorParameters<typeof ScriptedProvider>[0] = [{ text: "ok" }],
    ) =>
      composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl,
        vault: new MemoryVault(),
        provider: new AcceptingCriticProvider(new ScriptedProvider(script, clock)),
        registryDir: REGISTRY,
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        startServices: false,
        statusDaemon: false,
        ...extra,
      }).then((rt) => {
        open.push(rt);
        return rt;
      });
    const first = await compose(homeA, new SimulatedClock(T0), {
      identity: { humanName: "Ada", agentName: "Alice", timezone: "UTC" },
    });
    const ada = first.human.id;
    const agentId = first.agent.id;
    const project = await first.store.project.insert({
      name: "Club site",
      goal: "Menus that work",
      autonomy_level: 2,
    });
    const task = await first.store.task.insert({
      project_id: project.id,
      title: "Fix the menu",
      outcome: "The menu opens on phones",
      acceptance_criteria: ["opens"],
      risk_tier: 0,
      status: "ready",
      priority: 5,
      est_cost_usd_micro: 100_000,
      reason: "seed",
    });
    const device = (name: string) =>
      first.store.device.register({
        owner_human_id: ada,
        name,
        platform: "linux",
        public_key: `${name}-public-key`,
        kind: "desktop",
      });
    const deskA = await device("ada-laptop");
    const deskB = await device("ada-desk");
    await first.close();

    // Her other computer starts a session; its model call is held.
    const other = await compose(
      homeB,
      new SimulatedClock(T0),
      { identity: { humanId: ada, agentId }, claimDeviceId: deskB.id },
      [WAITING_CALL],
    );
    const started = await clientOf(other).startSession({
      agentId,
      projectId: project.id,
      trigger: "manual",
    });
    const sessionId = started.session?.id ?? "";
    await eventually(
      async () =>
        (await other.store.event.ofTypes(sessionId, ["task.started"], { limit: 1 })).length > 0,
      "the other computer's task to start",
      async () => JSON.stringify(started),
      15_000,
    );
    await other.store.device.seen(deskB.id, T0);
    // W8h-od4-quit: the other computer's own /health counts its session (its Quit asks).
    expect((await clientOf(other).health()).activeSessions).toBe(1);

    const deskClock = new SimulatedClock(T0);
    const deskModel = new ScriptedProvider([{ text: "It ran on your other computer." }], deskClock);
    const desk = await compose(homeA, deskClock, {
      claimDeviceId: deskA.id,
      provider: new AcceptingCriticProvider(deskModel),
    });
    const client = clientOf(desk);
    // W8h-od4-quit: this computer runs nothing, so its Quit asks nothing (before: 1).
    expect((await client.health()).activeSessions).toBe(0);
    const row = async () => (await client.tasks(project.id)).find((t) => t.id === task.id);
    // Seen lately, the task runs there: "Running" is true.
    expect((await row())?.display).toMatchObject({ key: "running", label: "Running" });

    // The other computer is not seen for longer than the claim's TTL (30 minutes).
    await deskClock.advance(31 * 60_000);
    const lastSeen = "On your other computer, last seen at 08:00";
    const gone =
      "Your other computer was last seen at 08:00: its session ends when Forerunner starts there again, or goes on if it wakes.";
    // The Tasks row and the drawer (the same display), and the Status filter's group.
    expect((await row())?.display).toMatchObject({
      key: "gone",
      label: lastSeen,
      tone: "warn",
      detail: gone,
      agentName: null,
      since: null,
    });
    expect((await client.task(task.id)).task.display).toMatchObject({
      key: "gone",
      label: lastSeen,
    });
    // The Overview's Next.
    expect((await client.projectSummary(project.id)).next).toEqual([`"Fix the menu": ${lastSeen}`]);
    // The session page's "Tasks in this session".
    expect((await client.sessionTasks(sessionId)).tasks).toEqual([
      expect.objectContaining({ title: "Fix the menu", here: lastSeen, now: null }),
    ]);
    // W8h-od3-sofar: the Sessions row says no "so far" of a session nothing knows goes on.
    const listed = (await client.projectSessions(project.id)).working.find(
      (r) => r.id === sessionId,
    );
    // w8i-words-nc (W8e-left-73): nothing spent, so no amount (before: "$0.00").
    expect(listed).toMatchObject({ elsewhere: "gone", spentWords: "" });
    // W8h-od4-quit: still nothing of this computer's to stop.
    expect((await client.health()).activeSessions).toBe(0);
    // Chat's facts (the text the model receives): the task list says when it was last seen, and
    // no session is counted as running.
    await client.chat({
      humanId: ada,
      agentId,
      projectId: project.id,
      text: "what runs now?",
      source: "text",
    });
    const facts = deskModel.calls
      .map((c) => JSON.stringify(c.messages))
      .find((m) => m.includes("# Working now"));
    expect(facts).toContain(
      `A session on Club site is on your other computer, last seen at 08:00: \\"Fix the menu\\" (the coder); nothing here knows that it still works, and this computer cannot stop it.`,
    );
    // live-early (W8j-lce-quotedstatus): the facts say "status:" and the badge in lower case
    // after the title, so no status word stands right after a quoted title.
    expect(facts).toContain(
      `\\"Fix the menu\\": status: on your other computer, last seen at 08:00`,
    );
    expect(facts).not.toMatch(/is running|Running/);

    await other.kill.stop({ sessionId }, "test over", { freeze: false, by: "you" });
    await settleSessions(other);
    await settleSessions(desk);
  }, 90_000);
});

// w8f-words-fake fixup, wave 8 (W8h-od3-stale, never cut: a stale view; the review's blocking 1
// and its run bar note). A screen left open while the person's other computer went quiet kept
// the seen state: the session page's stream turned its header, but nothing told the run bar,
// Home or the Overview (on the bench the bar kept 'the writer works on "Write the bread list"'
// for 30 s): the run indicator sent `run.changed` only on this daemon's own session events,
// project changes and starts, and a computer that stops being seen sends none. Now the run
// indicator is read again on each /events heartbeat and when a session's stream sees where its
// session runs change; a list that changed goes out, with `project.changed` for each project
// whose session changed where it runs (Next, the project's line). One store, Ada's two desktops
// composed on it.
describe("w8f-words-fake fixup, wave 8: a screen left open hears when the other computer goes quiet (W8h-od3-stale)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
    removeHomes(homes);
  });
  const LAST_SEEN = "last seen at 08:00";
  /** Ada's other computer runs a session on "Fix the menu" (its model call held); this one watches. */
  const twoDesktops = () => goneDesktopsWorld(homes, open);

  it("/events alone (a run bar, Home or the Overview left open): within its next heartbeat, run.changed in the gone words and the project's project.changed", async () => {
    const w = await twoDesktops();
    const ac = new AbortController();
    const frames: { event: string; data: string }[] = [];
    const listening = w.desk.events.listenerCount(RUN_CHANGED_EVENT);
    try {
      const res = await w.client.raw({
        method: "GET",
        path: "/events",
        accept: "text/event-stream",
        signal: ac.signal,
      });
      void (async () => {
        try {
          for await (const f of readSseStream(res)) frames.push({ event: f.event, data: f.data });
        } catch {
          // closed at the end of the test
        }
      })();
      // The other computer is not seen for longer than the claim's TTL; nothing else happens.
      await w.deskClock.advance(31 * 60_000);
      const goneFrame = () =>
        frames.find((f) => f.event === "run.changed" && f.data.includes(LAST_SEEN));
      // The heartbeat comes every 15 s of real time.
      await eventually(
        async () => goneFrame() !== undefined,
        "a run.changed frame in the gone words (40 s)",
        async () => JSON.stringify(frames.map((f) => `${f.event} ${f.data.slice(0, 160)}`)),
        40_000,
      );
      const list = JSON.parse(goneFrame()?.data ?? "[]") as { sessionId: string; text: string }[];
      expect(list).toEqual([
        expect.objectContaining({
          sessionId: w.sessionId,
          text: `Club site · on your other computer, ${LAST_SEEN}`,
        }),
      ]);
      await eventually(
        async () =>
          frames.some(
            (f) =>
              f.event === "project.changed" &&
              (JSON.parse(f.data) as { id: string }).id === w.projectId,
          ),
        "the project's project.changed frame (10 s)",
        async () => JSON.stringify(frames.map((f) => f.event)),
        10_000,
      );
      // The screen closes: its stream ends on the daemon at once (W8h-wf6-ssetest's CI run: an
      // abort reached no in-process stream, so this one sent its heartbeat for the rest of the
      // file).
      ac.abort();
      await eventually(
        async () => w.desk.events.listenerCount(RUN_CHANGED_EVENT) <= listening,
        "the daemon's /events stream to end once the screen drops it (5 s)",
        async () => `${w.desk.events.listenerCount(RUN_CHANGED_EVENT)} listening`,
        5_000,
      );
    } finally {
      ac.abort();
      await w.done();
    }
  }, 120_000);

  it("the session's page open (no /events): its stream's frame pokes the run indicator, so run.changed and the project's change follow at once", async () => {
    const w = await twoDesktops();
    const ac = new AbortController();
    const frames: { event: string; data: string }[] = [];
    const runs: string[] = [];
    const projects: string[] = [];
    const onRun = (views: { text: string }[]) => runs.push(views.map((v) => v.text).join("|"));
    const onProject = (p: { id: string }) => projects.push(p.id);
    w.desk.events.on(RUN_CHANGED_EVENT, onRun);
    w.desk.events.on("project", onProject);
    const listening = w.desk.events.listenerCount("session");
    try {
      const res = await w.client.raw({
        method: "GET",
        path: `/sessions/${w.sessionId}/events`,
        accept: "text/event-stream",
        signal: ac.signal,
      });
      void (async () => {
        try {
          for await (const f of readSseStream(res)) frames.push({ event: f.event, data: f.data });
        } catch {
          // closed at the end of the test
        }
      })();
      // The stream took its first look (seen lately) once it listens for this daemon's events.
      await eventually(
        async () => w.desk.events.listenerCount("session") > listening,
        "the session's stream to read its session once (10 s)",
        async () => JSON.stringify(frames.map((f) => f.event)),
        10_000,
      );
      expect(frames.some((f) => f.event === "session.changed")).toBe(false);
      expect(runs.some((r) => r.includes(LAST_SEEN))).toBe(false);
      await w.deskClock.advance(31 * 60_000);
      await eventually(
        async () => frames.some((f) => f.event === "session.changed" && f.data.includes(LAST_SEEN)),
        "the session's stream to send its row in the gone words (15 s)",
        async () => JSON.stringify(frames.map((f) => f.event)),
        15_000,
      );
      await eventually(
        async () => runs.some((r) => r === `Club site · on your other computer, ${LAST_SEEN}`),
        "the run indicator's run.changed in the gone words (15 s)",
        async () => JSON.stringify(runs),
        15_000,
      );
      await eventually(
        async () => projects.includes(w.projectId),
        "the project's change (15 s)",
        async () => JSON.stringify(projects),
        15_000,
      );
      // The page closes while the session still runs: its stream ends on the daemon at once, so
      // nothing of it reads the store after the case closes it (W8h-wf6-ssetest's CI run: the
      // abort reached no in-process stream, whose next tick read the closed store).
      ac.abort();
      await eventually(
        async () => w.desk.events.listenerCount("session") <= listening,
        "the daemon's session stream to end once the page drops it (5 s)",
        async () => `${w.desk.events.listenerCount("session")} listening`,
        5_000,
      );
    } finally {
      w.desk.events.off(RUN_CHANGED_EVENT, onRun);
      w.desk.events.off("project", onProject);
      ac.abort();
      await w.done();
    }
  }, 120_000);
});

// w8h-words-redo, wave 8 (W8g-od2-lowercase; W8f-left-13's siblings): the commands refused a
// project they could not tell in lower-case internal lines the person can read in chat and the
// Make one project dialog: 'several projects match "Kite"', 'no project named "Nowhere"' (Make one
// project), 'no active project; say which project'. Each is a sentence now that says what to do;
// the fake daemon's project.join says the same (own-devices-routes.test.ts "w8h-words-redo").
describe("w8h-words-redo, wave 8: the commands' project refusals are sentences (W8g-od2-lowercase)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("POST /commands/execute: several projects match, no project named (Make one project), no project open", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8h-words-"));
    homes.push(home);
    const clock = new SimulatedClock("2026-12-02T08:00:00Z");
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "ok" }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "Ada", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    try {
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
      // No project is open yet: a command that names none.
      const none = await client.executeCommands({
        commands: [{ name: "task.create", params: { title: "Write the menu" } }],
        wordsUsed: "add a task",
        source: "ui",
      });
      expect(none.status).toBe("refused");
      expect(none.reason).toBe("No project is open; say which project it is for.");
      for (const name of ["Kite club", "Kite shop"])
        await rt.store.project.insert({ name, goal: name, autonomy_level: 2 });
      const several = await client.executeCommands({
        commands: [{ name: "task.create", params: { project: "Kite", title: "Write the menu" } }],
        wordsUsed: "add a task to Kite",
        source: "ui",
      });
      expect(several.status).toBe("refused");
      expect(several.reason).toBe(
        'Several projects match "Kite": "Kite club" and "Kite shop". Say which one.',
      );
      // Make one project: the dialog sends the names; one nobody has here, then one that matches two.
      const join1 = await client.executeCommands({
        commands: [{ name: "project.join", params: { keep: "Nowhere", close: ["Kite club"] } }],
        wordsUsed: "make one project",
        source: "ui",
      });
      expect(join1.status).toBe("refused");
      expect(join1.reason).toBe('This computer has no project named "Nowhere".');
      const join2 = await client.executeCommands({
        commands: [{ name: "project.join", params: { keep: "Kite", close: ["Kite club"] } }],
        wordsUsed: "make one project",
        source: "ui",
      });
      expect(join2.status).toBe("refused");
      expect(join2.reason).toBe(
        'Several projects match "Kite": "Kite club" and "Kite shop". Say which one.',
      );
    } finally {
      await rt.close();
    }
  }, 60_000);

  /**
   * w8i-redo-minor-a, wave 8 (W8h-wr7-lowercase): the siblings in project.switch, request.answer
   * and device.revoke. Before: "there is no previous project to go back to", "no open request
   * 0193", "several open requests start with 0", "no paired device named Tablet", "several
   * devices match pho" (lower case, and a request's id said back).
   */
  it("POST /commands/execute: back with no project before, a request nobody has open, a device nobody paired, one name two devices match", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-w8i-lower-"));
    homes.push(home);
    const clock = new SimulatedClock("2026-12-03T08:00:00Z");
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: new ScriptedProvider([{ text: "ok" }], clock),
      registryDir: REGISTRY,
      identity: { humanName: "Ada", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
      startServices: false,
    });
    try {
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
      const run = (name: string, params: Record<string, unknown>) =>
        client.executeCommands({ commands: [{ name, params }], wordsUsed: name, source: "ui" });
      const back = await run("project.switch", { back: true });
      expect(back.status).toBe("refused");
      expect(back.reason).toBe("There is no earlier project to go back to.");
      const asked = "0193aaaa";
      const request = await run("request.answer", { request: asked, answer: "Yes" });
      expect(request.status).toBe("refused");
      expect(request.reason).toBe("No open request matches that; the Inbox lists the open ones.");
      expect(request.reason).not.toContain(asked);
      for (const name of ["Phone at home", "Phone at work"])
        await rt.store.device.register({
          owner_human_id: rt.human.id,
          name,
          platform: "ios",
          public_key: `${name}-key`,
          kind: "phone",
        });
      const nobody = await run("device.revoke", { device: "Tablet" });
      expect(nobody.status).toBe("refused");
      expect(nobody.reason).toBe('None of your paired devices is named "Tablet".');
      const two = await run("device.revoke", { device: "phone" });
      expect(two.status).toBe("refused");
      expect(two.reason).toBe(
        'Several of your paired devices match "phone": "Phone at home" and "Phone at work". Say which one.',
      );
    } finally {
      await rt.close();
    }
  }, 60_000);
});

// w8i-tests-carried, wave 8 (W8h-wf6-ssetest, never cut; area 6's review NB3, validation rule 3):
// W8h-od3-stale's change to GET /sessions/:id/events (a session.changed frame once the other
// computer is not seen for longer than the claim's time) was tested through createDaemonApp and a
// raw read of the frames only. Here the session page's own subscription
// (`subscribeSessionEvents`, which SessionPage.tsx calls) reads the real daemon's stream through
// the UI's client, live (not polling), and hands the page a parsed SessionView in the gone words.
describe("w8i-tests-carried, wave 8: the session page's own stream hears the other computer go quiet (W8h-wf6-ssetest)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
    removeHomes(homes);
  });

  it("subscribeSessionEvents on the real daemon: live, no frame while the computer is seen; 31 minutes later the page gets the session in the gone words", async () => {
    const w = await goneDesktopsWorld(homes, open);
    const changed: SessionViewT[] = [];
    const modes: string[] = [];
    const listening = w.desk.events.listenerCount("session");
    const sub = subscribeSessionEvents(
      w.client,
      w.sessionId,
      {
        onEvent: (ev) => {
          if (ev.event === "session.changed" && ev.data.id === w.sessionId) changed.push(ev.data);
        },
        onMode: (m) => modes.push(m),
      },
      // Polling would read GET /sessions/:id each 5 s and hide what the stream sends.
      { eventSource: daemonEventSource(w.deskApp), pollIntervalMs: 600_000 },
    );
    try {
      await eventually(
        async () => sub.mode === "sse",
        "the stream to open (10 s)",
        async () => modes.join(","),
        10_000,
      );
      // Seen lately: a few of the stream's ticks (each second) send no change.
      await new Promise((r) => setTimeout(r, 2_500));
      expect(changed).toEqual([]);
      await w.deskClock.advance(31 * 60_000);
      await eventually(
        async () => changed.some((s) => s.elsewhere?.state === "gone"),
        "the session in the gone words on the page's stream (15 s)",
        async () => JSON.stringify(changed.map((s) => [s.statusText, s.elsewhere?.state])),
        15_000,
      );
      const gone = changed.find((s) => s.elsewhere?.state === "gone");
      expect(gone?.statusText).toBe("On your other computer, last seen at 08:00");
      expect(gone?.elsewhere).toEqual({
        state: "gone",
        text: "Your other computer was last seen at 08:00: its session ends when Forerunner starts there again, or goes on if it wakes.",
      });
      // Live all along: the page never fell back to polling.
      expect(modes).not.toContain("polling");
      expect(sub.mode).toBe("sse");
    } finally {
      sub.close();
      // The stream notices the page left at its next tick (each second) and stops listening;
      // nothing then reads the store after the case closes it.
      await eventually(
        async () => w.desk.events.listenerCount("session") <= listening,
        "the session's stream to end once the page closed it (10 s)",
        async () => String(w.desk.events.listenerCount("session")),
        10_000,
      );
      await w.done();
    }
  }, 120_000);
});

// w8i-fake-drift, wave 8 (W8h-wr7-fakeresolve): the twin of fake-drift-w8i.test.tsx's case. The
// daemon's budget.set, repo.create, repo.take_over and project.switch name their project by its
// words (`resolveProject`): one match is it, several are refused naming them, and with no name and
// none open "No project is open; say which project it is for.".
describe("w8i-fake-drift, wave 8: the commands name their project by its words (W8h-wr7-fakeresolve)", () => {
  it("POST /commands/execute: 'atlas' is Atlas; 'Kite' matches two for each command; none named and none open", async () => {
    const { rt, client } = await composeWithRolePlayer({}, {});
    try {
      const SEVERAL = 'Several projects match "Kite": "Kite club" and "Kite shop". Say which one.';
      const run = (name: string, params: Record<string, unknown>) =>
        client.executeCommands({
          commands: [{ name, params }],
          wordsUsed: name,
          source: "ui",
          confirm: "tap",
        });
      const none = await run("budget.set", { scope: "project", amountUsd: 3 });
      expect(none.status).toBe("refused");
      expect((none as { reason?: string }).reason).toBe(
        "No project is open; say which project it is for.",
      );
      for (const name of ["Atlas", "Kite club", "Kite shop"])
        await rt.store.project.insert({ name, goal: name, autonomy_level: 2 });
      const set = await run("budget.set", { scope: "project", amountUsd: 3, project: "atlas" });
      expect(set.status, JSON.stringify(set)).toBe("done");
      expect((set as { sentence?: string }).sentence).toMatch(/the project budget for Atlas/);
      for (const [name, params] of [
        ["budget.set", { scope: "project", amountUsd: 3, project: "Kite" }],
        ["repo.create", { project: "Kite" }],
        ["repo.take_over", { project: "Kite" }],
        ["project.switch", { project: "Kite" }],
      ] as const) {
        const r = await run(name, params);
        expect(r.status, name).toBe("refused");
        expect((r as { reason?: string }).reason, name).toBe(SEVERAL);
      }
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 60_000);
});

// w8i-redo-tests, wave 8 (W8h-od3-recalltest; the review of w8h-own-devices-rest, non-blocking 8):
// compose's wiring of this computer's device into chat (`ConversationDeps.sessionDevice`) reaches
// the facts' "# Working now" (the case above) and recall (`RecallDeps.deviceId`); only the first
// had a daemon-boundary case. Here a question about the past is answered through recall and
// recall_open in POST /chat on this computer while the person's other computer, which runs the
// session, has not been seen for longer than the claim's TTL: the record the model receives says
// when that computer was last seen, never that the session works.
describe("w8i-redo-tests, wave 8: chat's recall of a gone computer's session says when it was last seen (W8h-od3-recalltest)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  afterAll(async () => {
    for (const rt of open) await rt.close().catch(() => undefined);
    removeHomes(homes);
  });
  const T0 = "2026-11-30T08:00:00Z";
  const clientOf = (rt: RuntimeApp) => {
    const { app, token } = createDaemonApp(rt);
    return createClient(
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
  };

  it("POST /chat 'what did the session on Club site do?': recall's hit and its opened record say 'Club site · on your other computer, last seen at 08:00', never 'works on' or 'working'", async () => {
    const dataDir = mkdtempSync(join(tmpdir(), "fr-ui-recall-gone-data-"));
    const homeA = mkdtempSync(join(tmpdir(), "fr-ui-recall-gone-desk-"));
    const homeB = mkdtempSync(join(tmpdir(), "fr-ui-recall-gone-other-"));
    homes.push(dataDir, homeA, homeB);
    const stateUrl = `sqlite:${join(dataDir, "state.sqlite")}`;
    const compose = (
      home: string,
      clock: SimulatedClock,
      extra: Partial<ComposeOptions>,
      script: ConstructorParameters<typeof ScriptedProvider>[0] = [{ text: "ok" }],
    ) =>
      composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl,
        vault: new MemoryVault(),
        provider: new AcceptingCriticProvider(new ScriptedProvider(script, clock)),
        registryDir: REGISTRY,
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        startServices: false,
        statusDaemon: false,
        ...extra,
      }).then((rt) => {
        open.push(rt);
        return rt;
      });
    const first = await compose(homeA, new SimulatedClock(T0), {
      identity: { humanName: "Ada", agentName: "Alice", timezone: "UTC" },
    });
    const ada = first.human.id;
    const agentId = first.agent.id;
    const project = await first.store.project.insert({
      name: "Club site",
      goal: "Menus that work",
      autonomy_level: 2,
    });
    await first.store.task.insert({
      project_id: project.id,
      title: "Fix the menu",
      outcome: "The menu opens on phones",
      acceptance_criteria: ["opens"],
      risk_tier: 0,
      status: "ready",
      priority: 5,
      est_cost_usd_micro: 100_000,
      reason: "seed",
    });
    const device = (name: string) =>
      first.store.device.register({
        owner_human_id: ada,
        name,
        platform: "linux",
        public_key: `${name}-public-key`,
        kind: "desktop",
      });
    const deskA = await device("ada-laptop");
    const deskB = await device("ada-desk");
    await first.close();

    // Her other computer starts a session; its model call is held.
    const other = await compose(
      homeB,
      new SimulatedClock(T0),
      { identity: { humanId: ada, agentId }, claimDeviceId: deskB.id },
      [WAITING_CALL],
    );
    const started = await clientOf(other).startSession({
      agentId,
      projectId: project.id,
      trigger: "manual",
    });
    const sessionId = started.session?.id ?? "";
    await eventually(
      async () =>
        (await other.store.event.ofTypes(sessionId, ["task.started"], { limit: 1 })).length > 0,
      "the other computer's task to start",
      async () => JSON.stringify(started),
      15_000,
    );
    await other.store.device.seen(deskB.id, T0);

    // This computer: its chat model looks the session up (recall, then recall_open of its hit)
    // and answers.
    const deskClock = new SimulatedClock(T0);
    const deskModel = new ScriptedProvider(
      [
        { tools: [{ name: "recall", input: { kinds: ["sessions"] } }] },
        { tools: [{ name: "recall_open", input: { ref: "r1" } }] },
        { text: "It was on your other computer, last seen at 08:00." },
      ],
      deskClock,
    );
    const desk = await compose(homeA, deskClock, {
      claimDeviceId: deskA.id,
      provider: new AcceptingCriticProvider(deskModel),
    });
    const client = clientOf(desk);
    // The other computer is not seen for longer than the claim's TTL (30 minutes).
    await deskClock.advance(31 * 60_000);
    expect((await client.session(sessionId)).statusText).toBe(
      "On your other computer, last seen at 08:00",
    );
    const callsBefore = deskModel.calls.length;
    await client.chat({
      humanId: ada,
      agentId,
      projectId: project.id,
      text: "what did the session on Club site do?",
      source: "text",
    });
    // What the model received back from its two lookups, in the turn's later calls.
    const turn = deskModel.calls.slice(callsBefore).map((c) => JSON.stringify(c.messages));
    const afterRecall = turn.find((m) => m.includes("tool_result") && m.includes("r1"));
    const afterOpen = turn.find((m) => m.includes("What it did:"));
    expect(afterRecall, turn.join("\n---\n").slice(-3000)).toBeDefined();
    expect(afterOpen, turn.join("\n---\n").slice(-3000)).toBeDefined();
    // recall's hit line and recall_open's record, each in the words the Sessions list uses.
    expect(afterRecall).toContain(
      "r1 [session, Mon 30 Nov, Club site, strong] The session of Mon 30 Nov: Club site · on your other computer, last seen at 08:00",
    );
    expect(afterOpen).toContain(
      "What it did: Club site · on your other computer, last seen at 08:00",
    );
    expect(afterOpen).not.toContain("works on");
    expect(afterOpen).not.toContain("It is working");
    expect(afterOpen).not.toContain("working on your other computer");

    await other.kill.stop({ sessionId }, "test over", { freeze: false, by: "you" });
    await settleSessions(other);
    await settleSessions(desk);
  }, 90_000);
});
