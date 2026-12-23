import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { AGENT_TEXT_MARKER, GitHubHost, PrTaskExecutor } from "@forerunner/capabilities";
import { renderStandardDoc } from "@forerunner/memory";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import type { TaskRow } from "@forerunner/state";
import { FakeGitHost } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { expect } from "vitest";
import { ProjectPullRequestsView, PullRequestMergeAnswer } from "../src/daemon/api-types.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import { requestView } from "../src/daemon/views.ts";
import { SessionBudget } from "../src/enforcement/budget.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
import { ScriptedProvider, type ScriptReply } from "./helpers.ts";

/**
 * F18 (U-107): the world of the docs-conflict tests (`intake-docs-no-conflict.test.ts`,
 * `intake-docs-orders.test.ts`): a composed daemon on testenv's fake GitHub with `alice/app`, a
 * scripted planner shaped as the real project's (10 Dec 2026: a coder task, the tester's task,
 * the planner's docs), the routes the person uses, and a task's run made by the real PR executor
 * (`PrTaskExecutor`: its branch from main, or from the branches of what it waits for; its push and
 * pull request) with the composed task-start step (`RuntimeApp.docsRepair.beforeTaskBranch`), the
 * work written as the tester's instructions say (docs/testing.md, rule 8).
 */
export const identity = { name: "Alice (Forerunner)", email: "alice@example.test" };
export const REPO = { owner: "alice", name: "app" };
export const FULL = "alice/app";
export const REGISTRY = join(process.cwd(), "evals", "registry");
export const TESTS_TITLE = "Add node --test tests for the season data";
export const TESTS2_TITLE = "Add node --test tests for the calendar files";
/** The package.json scripts added to main one by one, each a new fact of the guide's checks. */
export const SCRIPTS = ["test", "lint", "build", "format", "check", "e2e"];
/** The Layers line a tests task writes in docs/testing.md: its own words (`runTask`). */
export const testerLayers = (title: string) =>
  `## Layers\n\nUnit: "${title}" checks the nine lines.`;
/** docs/testing.md as the tester of `title` writes it on a main without the file (`runTask`). */
export const testerTesting = (title: string) =>
  `# Testing\n\n## Commands\n\n\`node --test\` from the repository root.\n\n${testerLayers(title)}\n`;
/** docs/testing.md as the plan's tests task writes it on a main without the file. */
export const TESTER_TESTING = testerTesting(TESTS_TITLE);

const roots: string[] = [];
const hosts: FakeGitHost[] = [];
const apps: RuntimeApp[] = [];

/** For the test file's `afterEach`: every world's daemon, host and folder. */
export async function closeWorlds(): Promise<void> {
  for (const a of apps.splice(0)) await a.close().catch(() => undefined);
  for (const h of hosts.splice(0)) await h.stop();
  for (const r of roots.splice(0)) await rm(r, { recursive: true, force: true });
}

export interface WorldOptions {
  /** Main has the creation-time scaffold's untouched docs/testing.md (the real repository). */
  mainHasPlaceholder: boolean;
  /** The planner drafts docs/testing.md (the real plan did). */
  draftsTesting: boolean;
  /** The tester tasks of the plan, by title (default: the one tests task). */
  testers?: readonly string[];
  /** How many plans the planner drafts (one per Draft a new plan after a Reject). */
  plans?: number;
  /** The waits for GitHub's answers after a push or a refused merge (compose's `mergeSettleMs`). */
  mergeSettleMs?: readonly number[];
  /** The repository's default branch (default `main`). */
  defaultBranch?: string;
}

/** The planner's reply, shaped as the real project's: a coder task, the testers' tasks, docs. */
export function proposal(o: WorldOptions) {
  const testers = o.testers ?? [TESTS_TITLE];
  return {
    plan: {
      reason: "planned from the brief",
      milestones: [
        {
          name: "Season page",
          successCriteria: ["The season page lists the club days"],
          targetDate: null,
          tasks: [
            {
              key: "data",
              title: "Save the club days as kite/season-2027.txt",
              outcome: "The nine club-day lines in one file",
              acceptanceCriteria: ["The file has exactly nine non-empty lines"],
              priority: "high",
              specialist: "coder",
            },
            ...testers.map((title, i) => ({
              key: `tests${i}`,
              title,
              outcome: "Tests that check the data file",
              acceptanceCriteria: ["`node --test` exits 0 and reports at least one test"],
              priority: "medium",
              specialist: "tester",
            })),
          ],
        },
      ],
      tasks: [],
    },
    docs: {
      "docs/overview.md": "# Overview\n\n## Goal\n\nThe club's 2027 season on one page.\n",
      "docs/data.md": "# Data\n\nkite/season-2027.txt holds the club days, one per line.\n",
      "docs/decisions/0001-plain-files.md":
        "# 0001 — Plain files\n\nDate: 2026-03-05\nStatus: accepted\n\n## Context\n\nNo build step.\n",
      ...(o.draftsTesting
        ? {
            "docs/testing.md":
              "# Testing\n\nRun `node --test` from the repository root. Tests never change source files.\n",
          }
        : {}),
    },
    firstSession: {
      summary: "The data first, then its tests.",
      items: [{ key: "data", estimateUsdMicro: 300_000, rationale: "the rest reads it" }],
    },
  };
}

/** A composed daemon on the fake GitHub, with a scripted planner and `alice/app`. */
export async function world(o: WorldOptions) {
  const clock = new SimulatedClock("2026-03-05T08:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-intake-docs-conflict-"));
  roots.push(home);
  const host = await FakeGitHost.start({ rootDir: join(home, "host"), clock });
  hosts.push(host);
  host.createUser({ login: "alice", name: "Alice", email: identity.email });
  // Main as the real repository had it: the creation-time scaffold's untouched placeholder.
  const placeholder = renderStandardDoc("docs/testing.md", { name: "App" });
  await host.createRepo({
    owner: "alice",
    name: "app",
    private: true,
    defaultBranch: o.defaultBranch ?? "main",
    initialFiles: {
      "README.md": "# app\n",
      ...(o.mainHasPlaceholder ? { "docs/testing.md": placeholder } : {}),
    },
  });
  const ghToken = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
  const github = new GitHubHost({ token: ghToken, baseUrl: host.baseUrl, clock });
  const env = { FORERUNNER_HOME: home, FORERUNNER_MERGE_CHECKS_WAIT_MS: "0" };
  const dirs = appDirs({ env });
  const vault = new MemoryVault();
  await vault.set(SECRET_NAMES.github, ghToken);
  const stateUrl = `sqlite:${join(home, "state.sqlite")}`;
  const replies: ScriptReply[] = Array.from({ length: o.plans ?? 1 }, () => ({
    text: JSON.stringify(proposal(o)),
  }));
  const compose = async () => {
    const rt = await composeRuntime({
      env,
      dirs,
      config: {
        version: 1,
        profile: "default",
        timezone: "UTC",
        githubApiBase: host.baseUrl,
        anthropicApiBase: "http://an.test",
        repos: [],
        credentials: { github: true, anthropic: false, anthropicSubscription: false },
        stateUrl,
      },
      clock,
      stateUrl,
      vault,
      provider: new ScriptedProvider(replies, clock),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.1.0-test",
      startServices: false,
      ...(o.mergeSettleMs ? { mergeSettleMs: o.mergeSettleMs } : {}),
    });
    apps.push(rt);
    const { app, token } = createDaemonApp(rt);
    const req = (path: string, init: RequestInit = {}) =>
      app.request(path, {
        ...init,
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          ...(init.headers ?? {}),
        },
      });
    return { rt, req };
  };
  let { rt, req } = await compose();
  const project = await rt.store.project.insert({
    name: "App",
    goal: "The club's season page",
    repos: [FULL],
    // The orders are the person's: every merge here is a press of theirs (ADR 0130: without the
    // choice, a task's accepted work merges by itself).
    settings: { members: [rt.agent.id], merge_mode: "you" },
  });
  const api = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`${host.baseUrl}/repos/${FULL}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${ghToken}`,
        Accept: "application/vnd.github+json",
        "content-type": "application/json",
      },
    });
    expect(res.ok, `${init.method ?? "GET"} ${path}`).toBe(true);
    return res.json() as Promise<unknown>;
  };
  let facts = 0;
  let runs = 0;
  const w = {
    get rt() {
      return rt;
    },
    host,
    github,
    project,
    placeholder,
    clock,
    /**
     * The app quits and starts again on the same home (rule 4): a new composed daemon on the same
     * state and folders; GitHub stays as it is.
     */
    async restart() {
      await rt.close();
      ({ rt, req } = await compose());
    },
    async open() {
      return github.listPullRequests(REPO, { state: "open" });
    },
    /** The plan's docs pull request, open. */
    async intakePr() {
      return (await w.open()).find((p) => /^fr\/intake-/.test(p.head.ref));
    },
    /** The plan is drafted (POST /projects/:id/intake) and answered with the Inbox's option. */
    async intake(answer: "approve" | "Reject") {
      const planned = (await (
        await req(`/projects/${project.id}/intake`, { method: "POST", body: "{}" })
      ).json()) as { requestId: string };
      return w.answerPlan(planned.requestId, answer);
    },
    /** The plan card's choices as the Inbox shows them (GET /inbox): label and explanation. */
    async choices(requestId: string) {
      const inbox = (await (await req("/inbox")).json()) as {
        requests: { id: string; choices?: { label: string; explain: string }[] }[];
      };
      const card = inbox.requests.find((r) => r.id === requestId);
      return (card?.choices ?? []).map((c) => ({ label: c.label, explain: c.explain }));
    },
    /** The card answered (POST /requests/:id/answer); the answer's view, its outcome included. */
    async answerPlan(requestId: string, answer: "approve" | "Reject") {
      const row = await rt.store.humanRequest.mustGet(requestId);
      const options = requestView(row, null).options.map(String);
      const pick = answer === "approve" ? options[0] : options.find((x) => x === "Reject");
      expect(pick, `the card offers ${answer}`).toBeTruthy();
      const choices = await w.choices(requestId);
      const res = await req(`/requests/${row.id}/answer`, {
        method: "POST",
        body: JSON.stringify({ version: row.version, answer: pick }),
      });
      expect(res.status).toBe(200);
      const answered = (await res.json()) as { outcome?: string | null };
      await host.settle();
      await rt.intake.inFlight?.(project.id);
      await host.settle();
      return { requestId, choices, outcome: answered.outcome ?? null };
    },
    /** The person approves the plan in the Inbox, with the option the card shows. */
    async approve() {
      await w.intake("approve");
      const open = await w.open();
      expect(open).toHaveLength(1);
      return open[0] as (typeof open)[number];
    },
    /** The project page's "Draft a new plan" after a Reject, then its card answered. */
    async draftNewPlan(answer: "approve" | "Reject") {
      const res = await req(`/projects/${project.id}/intake/retry`, { method: "POST" });
      expect(res.status).toBe(202);
      await rt.intake.inFlight?.(project.id);
      const status = (await (await req(`/projects/${project.id}/intake`)).json()) as {
        requestId: string | null;
      };
      expect(status.requestId).toBeTruthy();
      await w.answerPlan(String(status.requestId), answer);
    },
    /** New task on the project page (POST /projects/:id/tasks), as the dialog sends it. */
    async addTask(title: string, specialist: string) {
      const res = await req(`/projects/${project.id}/tasks`, {
        method: "POST",
        body: JSON.stringify({
          title,
          outcome: "Tests that check the data file",
          acceptanceCriteria: ["`node --test` exits 0"],
          priority: "medium",
          specialist,
        }),
      });
      expect(res.status, await res.clone().text()).toBe(201);
    },
    async task(title: string): Promise<TaskRow> {
      const task = (await rt.store.task.list({ project_id: project.id } as never)).find(
        (t) => t.title === title,
      );
      if (!task) throw new Error(`no task ${title}`);
      return task;
    },
    async prFiles(n: number) {
      return ((await api(`/pulls/${n}/files`)) as { filename: string }[])
        .map((f) => f.filename)
        .sort();
    },
    /** The pull request's comments as GitHub shows them (Forerunner's hidden mark left out). */
    async comments(n: number) {
      return ((await api(`/issues/${n}/comments`)) as { body: string }[]).map((c) =>
        c.body.replace(`\n\n${AGENT_TEXT_MARKER}`, ""),
      );
    },
    /** The person closes or reopens a pull request on GitHub. */
    async setPrState(n: number, state: "open" | "closed") {
      await api(`/pulls/${n}`, { method: "PATCH", body: JSON.stringify({ state }) });
      await host.settle();
    },
    /**
     * A task's run, as a session runs it: the real PR executor with the composed daemon's own
     * task-start step (`beforeBranch` as compose's `prExecutor` made it, so the wiring to
     * `RuntimeApp.docsRepair` is what runs), the work written in its folder as the tester's
     * instructions say (the command under Commands, what its own tests cover under Layers: each
     * task's words differ), then the task accepted with its merge record (ADR 0111), as the
     * critic's accept leaves it.
     */
    async runTask(title: string, t: { writesTesting?: boolean } = {}) {
      const task = await w.task(title);
      const composed = (
        rt.executor as unknown as { deps: { beforeBranch?: (t: TaskRow) => Promise<void> } }
      ).deps.beforeBranch;
      if (!composed) throw new Error("the composed executor has no task-start step");
      const writes = async (dir: string) => {
        const testing = join(dir, "docs", "testing.md");
        const was = existsSync(testing) ? readFileSync(testing, "utf8") : null;
        const commands = "## Commands\n\n`node --test` from the repository root.";
        const layers = testerLayers(title);
        await mkdir(join(dir, "docs"), { recursive: true });
        await mkdir(join(dir, "kite", "test"), { recursive: true });
        if (t.writesTesting !== false)
          writeFileSync(
            testing,
            was === null
              ? `# Testing\n\n${commands}\n\n${layers}\n`
              : was.includes("To be written")
                ? was
                    .replace("## Commands\n\nTo be written.", commands)
                    .replace("## Layers\n\nUnit, integration, end to end: to be written.", layers)
                : `${was}\n${title}: \`node --test\`.\n`,
          );
        writeFileSync(join(dir, "kite", "test", `${task.id.slice(-8)}.test.js`), `// ${title}\n`);
      };
      const done = async () => ({
        outcome: "done" as const,
        summary: `${title}: done.`,
        costUsdMicro: 0,
      });
      const executor = new PrTaskExecutor({
        store: rt.store,
        clock,
        host: github,
        inner: {
          execute: done,
          withWorktree: (dir) => ({
            async execute() {
              await writes(dir);
              return done();
            },
          }),
        },
        repoFor: async () => ({
          clone: host.cloneUrl(FULL),
          repo: REPO,
          base: o.defaultBranch ?? "main",
        }),
        worktreeRoot: join(dirs.worktrees, "runs"),
        token: ghToken,
        identity,
        // compose's own task-start step (`prExecutor`), which calls `RuntimeApp.docsRepair`.
        beforeBranch: (task) => composed(task),
      });
      runs += 1;
      const session = await rt.store.session.insert({
        agent_id: rt.agent.id,
        project_id: project.id,
        trigger: "manual",
        status: "running",
        runner: "pc",
      });
      const token = rt.tokens.issue({
        runId: `run-${runs}`,
        sessionId: session.id,
        agentId: rt.agent.id,
        ownerHumanId: rt.human.id,
        projectId: project.id,
        allowedTools: [],
        allowedPaths: [],
        allowedDomains: [],
        grantedSecrets: [],
        budgetUsdMicro: 1_000_000,
        depth: 0,
        maxDepth: 2,
        autonomy: 2,
        planApproved: true,
        expiresAt: new Date(clock.now() + 600_000).toISOString(),
      });
      const result = await executor.execute({
        task,
        session,
        token,
        budget: new SessionBudget({
          sessionId: session.id,
          budgetUsdMicro: 1_000_000,
          stepCap: 20,
          deadlineMs: clock.now() + 600_000,
          reserveShare: 0,
        }),
        item: {
          taskId: task.id,
          title,
          specialist: task.specialist ?? "coder",
          estimateUsdMicro: 1,
        },
        signal: new AbortController().signal,
      });
      // The executor hands a run with an open pull request to review (`in_review`).
      expect(result.outcome, result.summary).toBe("in_review");
      if (!result.prUrl) throw new Error(`no pull request for ${title}: ${result.summary}`);
      await rt.store.session.patch(session.id, { status: "completed", ended_at: clock.nowIso() });
      await host.settle();
      const number = Number(result.prUrl.split("/").pop());
      const pr = await github.getPullRequest(REPO, number);
      await rt.store.task.patch(task.id, {
        status: "done",
        reason: "critic accepted",
        pr_url: pr.htmlUrl,
        branch: pr.head.ref,
      });
      await rt.store.mergeRecord.pin({
        task_id: task.id,
        project_id: project.id,
        agent_id: rt.agent.id,
        pr_number: pr.number,
        pr_url: pr.htmlUrl,
        reviewed_head_sha: pr.head.sha,
      });
      return { task, pr };
    },
    /** The plan's tests task's run (`runTask`). */
    async testsTaskDone(t: { writesTesting?: boolean } = {}) {
      const task = await w.task(TESTS_TITLE);
      expect(task.specialist).toBe("tester");
      return w.runTask(TESTS_TITLE, t);
    },
    /** The person's Merge on the Overview, its merges run to the end. */
    async press(n: number) {
      const answer = await rt.pullRequests.merge(
        await rt.store.project.mustGet(project.id),
        n,
        rt.human.id,
      );
      await rt.pullRequests.idle();
      await host.settle();
      return answer;
    },
    /**
     * The Overview's Merge through the daemon's route (`POST /projects/:id/pull-requests/:n/merge`),
     * its answer read with the schema the app reads it with; its merges run to the end.
     */
    async pressRoute(n: number) {
      const res = await req(`/projects/${project.id}/pull-requests/${n}/merge`, { method: "POST" });
      expect(res.status).toBe(200);
      const answer = PullRequestMergeAnswer.parse(await res.json());
      await rt.pullRequests.idle();
      await host.settle();
      return answer;
    },
    async row(n: number) {
      const view = await rt.pullRequests.view(await rt.store.project.mustGet(project.id));
      return view.waiting.find((r) => r.number === n);
    },
    /**
     * The Overview's list through the daemon's route (`GET /projects/:id/pull-requests`), read
     * with the schema the app reads it with.
     */
    async viewRoute() {
      const res = await req(`/projects/${project.id}/pull-requests`);
      expect(res.status).toBe(200);
      return ProjectPullRequestsView.parse(await res.json());
    },
    /**
     * A guide fact changes on main (someone adds a test script to package.json), and a session
     * ends: its status write refreshes this computer's copy, then the guide is refreshed
     * (runner.ts, `docs.refreshGuide`), which opens Forerunner's scaffold docs pull request.
     */
    async testScriptOnMainThenSessionEnd() {
      return w.guideFactOnMainThenSessionEnd();
    },
    /**
     * Each call adds one more script to package.json on main (test, then lint, then build...),
     * a new guide fact each time, then a session ends as above.
     */
    async guideFactOnMainThenSessionEnd() {
      facts += 1;
      const scripts = Object.fromEntries(
        SCRIPTS.slice(0, facts).map((s) => [s, s === "test" ? "node --test" : `echo ${s}`]),
      );
      await host.seedCommit(
        FULL,
        { "package.json": `${JSON.stringify({ name: "app", scripts })}\n` },
        `Add a ${SCRIPTS[facts - 1]} script`,
      );
      const now = await rt.store.project.mustGet(project.id);
      await rt.docs.refreshCopy(now);
      const out = await rt.docs.refreshGuide(await rt.store.project.mustGet(project.id));
      await host.settle();
      return out;
    },
    /**
     * Settings, "Status issue on GitHub" switched off for the project (the command the Settings
     * row sends, `POST /commands/execute`): the guide's status fact changes, and the daemon
     * refreshes the guide in the background (compose's `statusIssueChanged`), on the open docs
     * pull request when there is one. Waits until that refresh has recorded its check.
     */
    async statusIssueOff() {
      const before = (await rt.store.project.mustGet(project.id)).summary_cache?.docs as
        | { guide_at?: unknown }
        | undefined;
      const res = await req("/commands/execute", {
        method: "POST",
        body: JSON.stringify({
          commands: [
            {
              name: "settings.set",
              params: { key: "status_issue", value: false, project: project.id },
            },
          ],
          wordsUsed: "Settings: project.status_issue to false",
          source: "ui",
          projectId: project.id,
        }),
      });
      expect(((await res.json()) as { status: string }).status).toBe("done");
      for (let i = 0; i < 400; i += 1) {
        const docs = (await rt.store.project.mustGet(project.id)).summary_cache?.docs as
          | { guide_at?: unknown }
          | undefined;
        if (docs?.guide_at && docs.guide_at !== before?.guide_at) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      await host.settle();
    },
    /** Someone pushes a commit of their own to `branch` on GitHub (the person, a colleague). */
    async personPushes(branch: string, files: Record<string, string>, message = "My notes") {
      await host.seedCommit(FULL, files, message, branch);
      await host.settle();
      return (await github.getBranchHead(REPO, branch)) as string;
    },
    /**
     * Another Forerunner install (rule 11): Bob, a collaborator on alice/app, with a home, a
     * token and a project of his own on the same repository, composed as this one is.
     */
    async otherInstall() {
      host.createUser({ login: "bob", name: "Bob", email: "bob@example.test" });
      host.addCollaborator(FULL, "bob");
      const bobToken = host.createToken({ owner: "bob", kind: "classic", scopes: ["repo"] }).token;
      const bobHome = mkdtempSync(join(tmpdir(), "fr-intake-docs-bob-"));
      roots.push(bobHome);
      const bobEnv = { FORERUNNER_HOME: bobHome, FORERUNNER_MERGE_CHECKS_WAIT_MS: "0" };
      const bobVault = new MemoryVault();
      await bobVault.set(SECRET_NAMES.github, bobToken);
      const bobState = `sqlite:${join(bobHome, "state.sqlite")}`;
      const bob = await composeRuntime({
        env: bobEnv,
        dirs: appDirs({ env: bobEnv }),
        config: {
          version: 1,
          profile: "default",
          timezone: "UTC",
          githubApiBase: host.baseUrl,
          anthropicApiBase: "http://an.test",
          repos: [],
          credentials: { github: true, anthropic: false, anthropicSubscription: false },
          stateUrl: bobState,
        },
        clock,
        stateUrl: bobState,
        vault: bobVault,
        provider: new ScriptedProvider([], clock),
        registryDir: REGISTRY,
        identity: { humanName: "Bob", timezone: "Europe/Zurich", agentName: "Bob's agent" },
        appVersion: "0.1.0-test",
        startServices: false,
      });
      apps.push(bob);
      const bobProject = await bob.store.project.insert({
        name: "Bob's app",
        goal: "Bob's own page",
        repos: [FULL],
        settings: { members: [bob.agent.id] },
      });
      return { rt: bob, project: bobProject };
    },
  };
  return w;
}

export type World = Awaited<ReturnType<typeof world>>;
