import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { GitHubHost, GitOps, gitAuthFor } from "@forerunner/capabilities";
import { appDirs, join, SimulatedClock, safeSegment } from "@forerunner/platform";
import type { JsonObject } from "@forerunner/state";
import { FakeGitHost } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { HealthView } from "../src/daemon/api-types.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp, SHUTDOWN_DELAY_MS } from "../src/daemon/server.ts";
import { SessionBudget } from "../src/enforcement/budget.ts";
import { projectWorkspaceDir } from "../src/loop/docs.ts";
import {
  createRefusedSentence,
  firstPushFailedSentence,
  REPO_CREATING_SETTING,
  REPO_PROPOSAL_OPTIONS,
  repoNameFor,
} from "../src/loop/repo-create.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
import { ScriptedProvider } from "./helpers.ts";

/**
 * U-037 (with the owner's addition): a project without a repository works in its workspace
 * folder, and its agent can create a GitHub repository for it. Here the whole daemon is
 * composed with the person's GitHub token on the fake git host (REST and git smart HTTP):
 *
 * - the session grant carries the workspace folder;
 * - a session that plans code work proposes a repository in the Inbox, and nothing is created
 *   until the person answers with the card's own option; "Not now" is not asked again;
 * - "Create the repository" creates it (private, named after the project), pushes the
 *   workspace as the first commit and links it; the next run clones it into a worktree;
 * - the project page's button (the command with the card confirmed by a tap) and the Chat
 *   phrase reach the same command.
 */
const REGISTRY = fileURLToPath(new URL("../../../evals/registry", import.meta.url));

describe("a repository for a project without one (U-037)", () => {
  let rt: RuntimeApp;
  let host: FakeGitHost;
  let github: GitHubHost;
  let ghToken = "";
  let root: string;
  let worktrees: string;
  let req: (path: string, init?: RequestInit) => Promise<Response>;
  const clock = new SimulatedClock("2026-10-31T09:00:00Z");
  /**
   * The cases that create, push and clone a repository through the fake host's real
   * http-backend: about 1 s here, several times that on Windows CI and under load (one failed in
   * a full `pnpm check`), so not the 20 s default.
   */
  const REPO_WORK_MS = 120_000;

  const json = async (res: Response) => (await res.json()) as Record<string, unknown>;

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), "fr-u037-repo "));
    host = await FakeGitHost.start({ rootDir: join(root, "host"), clock });
    host.createUser({ login: "alice", name: "Alice", email: "alice@example.test" });
    const token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
    ghToken = token;
    github = new GitHubHost({ token, baseUrl: host.baseUrl, clock });
    const env = { FORERUNNER_HOME: join(root, "home") };
    const dirs = appDirs({ env });
    worktrees = dirs.worktrees;
    rt = await composeRuntime({
      env,
      dirs,
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault({ [SECRET_NAMES.github]: token }),
      provider: new ScriptedProvider([{ text: "Nothing to change." }], clock),
      gitHost: github,
      registryDir: REGISTRY,
      identity: { humanName: "Alice", timezone: "Europe/Zurich", agentName: "Ada" },
      appVersion: "1.0.0",
      sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
      startServices: false,
    });
    const { app, token: bearer } = createDaemonApp(rt);
    req = (path, init = {}) =>
      Promise.resolve(
        app.request(path, {
          ...init,
          headers: {
            authorization: `Bearer ${bearer}`,
            "content-type": "application/json",
            ...(init.headers ?? {}),
          },
        }),
      );
  }, 120_000);

  afterAll(async () => {
    await rt?.close();
    await host?.stop();
    rmSync(root, { recursive: true, force: true });
  });

  /** A project without a repository, at Assisted (level 1), with one ready coder task. */
  async function projectWithCodeWork(name: string) {
    const res = await req("/projects", {
      method: "POST",
      body: JSON.stringify({ name, goal: `${name}: a small notes app` }),
    });
    expect(res.status).toBe(201);
    const id = String((await json(res)).id);
    await rt.store.project.patch(id, { autonomy_level: 1 });
    const task = await rt.store.task.insert({
      project_id: id,
      title: "Add the notes list",
      outcome: "The app lists notes",
      status: "ready",
      priority: 5,
      risk_tier: 1,
      specialist: "coder",
    });
    // A file the person or an earlier run left in the project's folder.
    writeFileSync(
      join(projectWorkspaceDir(rt.data.assets.projectsRoot, id), "notes.md"),
      "# Notes\n",
      "utf8",
    );
    return { id, task };
  }

  /** One session: it plans, and at level 1 files the plan for approval and runs nothing. */
  async function session(projectId: string) {
    return rt.runner.start({
      agentId: rt.agent.id,
      projectId,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant: await rt.sessionGrant(projectId),
    });
  }

  async function proposalCard(projectId: string) {
    const inbox = await json(await req("/inbox"));
    const requests = inbox.requests as Array<{
      id: string;
      projectId: string | null;
      options: string[];
      why: string;
      steps: string[];
      version: number;
      status: string;
    }>;
    return requests.find(
      (r) => r.projectId === projectId && r.why.startsWith("Create a repository for "),
    );
  }

  async function answer(card: { id: string; version: number }, option: string) {
    const res = await req(`/requests/${card.id}/answer`, {
      method: "POST",
      body: JSON.stringify({ version: card.version, answer: option }),
    });
    expect(res.status).toBe(200);
  }

  const hostHas = async (full: string) =>
    (await github.listRepos()).some((r) => r.fullName === full);

  it("the session grant carries the project's workspace folder", async () => {
    const { id } = await projectWithCodeWork("Grant Check");
    const grant = await rt.sessionGrant(id);
    expect(grant?.allowedPaths).toContain(projectWorkspaceDir(rt.data.assets.projectsRoot, id));
  });

  it("code work on a project without a repository puts a card in the Inbox; nothing is created without a yes, and Not now is not asked again", async () => {
    const { id } = await projectWithCodeWork("Field Journal");
    await session(id);
    const card = await proposalCard(id);
    expect(card).toBeDefined();
    if (!card) return;
    // The card says the name, the account and that it is private; its buttons are plain words.
    expect(card.options).toEqual([...REPO_PROPOSAL_OPTIONS]);
    expect(card.steps).toEqual(
      expect.arrayContaining([
        "Repository: alice/field-journal",
        "Under: your GitHub account alice",
        "Visibility: private",
      ]),
    );
    expect(await hostHas("alice/field-journal")).toBe(false);
    // The person clicks "Not now" (the card's own second option).
    await answer(card, card.options[1] as string);
    expect(await hostHas("alice/field-journal")).toBe(false);
    expect((await rt.store.project.mustGet(id)).repos).toEqual([]);
    // A later session with code work asks nothing more.
    await session(id);
    const again = await proposalCard(id);
    expect(again?.status === "open" ? again : undefined).toBeUndefined();
  });

  it(
    "Create the repository: private, the workspace as the first commit, linked; the next run clones it",
    async () => {
      const { id, task } = await projectWithCodeWork("Garden Planner");
      await session(id);
      const card = await proposalCard(id);
      if (!card) throw new Error("no proposal card");
      await answer(card, card.options[0] as string);
      // The answer's sync created it before the route answered; if not, say what the card and
      // the project say now (it failed once under load with nothing said of what it saw).
      const repo = await github
        .getRepo({ owner: "alice", name: "garden-planner" })
        .catch(async (e: unknown) => {
          throw new Error(
            `no repository after "${card.options[0]}": ${e instanceof Error ? e.message : String(e)}; the card now: ${JSON.stringify(await proposalCard(id))}; the project's repos: ${JSON.stringify((await rt.store.project.mustGet(id)).repos)}`,
          );
        });
      expect(repo.private).toBe(true);
      expect((await rt.store.project.mustGet(id)).repos).toEqual(["alice/garden-planner"]);
      // One commit on main holding the workspace: the scaffolded docs and the person's file.
      const check = new GitOps({
        cwd: join(root, "check-garden"),
        auth: gitAuthFor(ghToken, repo.cloneUrl),
      });
      await check.clone(repo.cloneUrl);
      const commits = await check.log(10);
      expect(commits.map((c) => c.subject)).toEqual([
        "Start Garden Planner from its Forerunner workspace",
      ]);
      expect(readFileSync(join(root, "check-garden", "notes.md"), "utf8")).toBe("# Notes\n");
      expect(existsSync(join(root, "check-garden", "README.md"))).toBe(true);
      expect(existsSync(join(root, "check-garden", ".git", "refs", "heads", "main"))).toBe(true);
      // The change log names it as the person's change, confirmed in the Inbox.
      const changes = await rt.store.changeLog.list({ project_id: id } as never);
      expect(changes.map((c) => c.sentence).join("\n")).toContain(
        "Created the private GitHub repository alice/garden-planner",
      );
      // The next run of the project's task works in a clone of it.
      const session2 = await rt.store.session.insert({
        agent_id: rt.agent.id,
        project_id: id,
        trigger: "manual",
        status: "running",
        runner: "pc",
      });
      const grant = await rt.sessionGrant(id);
      const token = rt.tokens.issue({
        runId: "run-session",
        sessionId: session2.id,
        agentId: rt.agent.id,
        ownerHumanId: rt.human.id,
        projectId: id,
        allowedTools: grant?.allowedTools ?? [],
        allowedPaths: grant?.allowedPaths ?? [],
        allowedDomains: [],
        grantedSecrets: [],
        budgetUsdMicro: 1_000_000,
        depth: 0,
        maxDepth: 2,
        autonomy: 2,
        planApproved: true,
        expiresAt: new Date(clock.now() + 60_000).toISOString(),
      });
      await rt.executor.execute({
        task: await rt.store.task.mustGet(task.id),
        session: session2,
        token,
        budget: new SessionBudget({
          sessionId: session2.id,
          budgetUsdMicro: 1_000_000,
          stepCap: 20,
          deadlineMs: clock.now() + 60_000,
          reserveShare: 0,
        }),
        item: { taskId: task.id, title: task.title, specialist: "coder", estimateUsdMicro: 1 },
        signal: new AbortController().signal,
      });
      await rt.store.session.patch(session2.id, { status: "completed", ended_at: clock.nowIso() });
      const clone = join(worktrees, safeSegment(task.id));
      expect(existsSync(join(clone, ".git"))).toBe(true);
      expect(readFileSync(join(clone, "notes.md"), "utf8")).toBe("# Notes\n");
    },
    REPO_WORK_MS,
  );

  it(
    "the project page's button: the card says what is created, and a tap creates it",
    async () => {
      const { id } = await projectWithCodeWork("Recipe Box");
      const res = await req("/commands/execute", {
        method: "POST",
        body: JSON.stringify({
          commands: [{ name: "repo.create", params: { project: id, private: true } }],
          source: "ui",
          projectId: id,
          wordsUsed: "Create a repository (project page)",
        }),
      });
      const pending = await json(res);
      expect(pending.status).toBe("pending");
      const cardJson = pending.card as Record<string, unknown>;
      expect(cardJson.newValue).toBe("alice/recipe-box (private, under your GitHub account alice)");
      expect(await hostHas("alice/recipe-box")).toBe(false);
      const confirmed = await json(
        await req(`/commands/${String(pending.pendingId)}/confirm`, {
          method: "POST",
          body: JSON.stringify({ answer: "tap" }),
        }),
      );
      expect(confirmed.status).toBe("done");
      expect(await hostHas("alice/recipe-box")).toBe(true);
      expect((await rt.store.project.mustGet(id)).repos).toEqual(["alice/recipe-box"]);
      // w8-shared-repo (W8-repo-3): made in the account; the line says how a second person gets
      // in on GitHub (before: nothing said it).
      expect(confirmed.sentence).toBe(
        "Created the private GitHub repository alice/recipe-box under your GitHub account alice for Recipe Box, pushed its workspace (11 files) as the first commit and linked it to the project. To work on it with someone, add them on GitHub under the repository's Settings, Collaborators.",
      );
      // A second one for the same project is refused with the reason: it has one now.
      const again = await json(
        await req("/commands/execute", {
          method: "POST",
          body: JSON.stringify({
            commands: [{ name: "repo.create", params: { project: id } }],
            source: "ui",
          }),
        }),
      );
      expect(again.status).toBe("refused");
      expect(String(again.reason)).toContain("already has a repository (alice/recipe-box)");
    },
    REPO_WORK_MS,
  );

  it(
    "at Autopilot (level 4) the agent asks too: one card, nothing created until Create the repository (the owner's decision of 2026-11-02)",
    async () => {
      const { id } = await projectWithCodeWork("Bird Counter");
      await rt.store.project.patch(id, { autonomy_level: 4 });
      await session(id);
      // Before: at level 4 the agent ran repo.create itself and the repository existed now.
      expect(await hostHas("alice/bird-counter")).toBe(false);
      expect((await rt.store.project.mustGet(id)).repos).toEqual([]);
      const card = await proposalCard(id);
      if (!card) throw new Error("no proposal card at Autopilot");
      expect(card.options).toEqual([...REPO_PROPOSAL_OPTIONS]);
      // Design \u00a75: the card says what and why in two sentences, without the old list of what
      // GitHub would not have.
      expect(card.why).toBe(
        'Create a repository for "Bird Counter"? Code work is planned for it, and it has none: its tasks run in the project\'s folder on this computer.',
      );
      expect(card.why).not.toContain("no branch, pull request or review on GitHub");
      // The person's yes creates it, as below Autopilot.
      await answer(card, card.options[0] as string);
      expect(await hostHas("alice/bird-counter")).toBe(true);
      expect((await rt.store.project.mustGet(id)).repos).toEqual(["alice/bird-counter"]);
    },
    REPO_WORK_MS,
  );

  it("the offer reads as its question and one sentence, whatever the project's name holds (review of merged-actions: a colon cut the title)", async () => {
    // Before: the card was titled by the first sentence of its text, cut at the first ": ",
    // ". " or "? ", so "Birds: a counter" read 'Create a repository for "Birds'.
    const { id } = await projectWithCodeWork("Birds: a counter");
    await session(id);
    const inbox = await json(await req("/inbox"));
    const card = (
      inbox.requests as Array<{
        projectId: string | null;
        projectName: string | null;
        why: string;
        title: string;
        body: string | null;
        choices: Array<{ label: string; explain: string | null; tone: string }>;
        reply: string;
      }>
    ).find((r) => r.projectId === id && r.why.startsWith("Create a repository for "));
    if (!card) throw new Error("no proposal card");
    expect(card.title).toBe('Create a repository for "Birds: a counter"?');
    expect(card.body).toBe(
      "Code work is planned for it, and it has none: its tasks run in the project's folder on this computer.",
    );
    expect(card.choices.map((c) => [c.label, c.explain, c.tone])).toEqual([
      [
        "Create the repository",
        "Makes it on GitHub, private, with the project's folder as its first commit.",
        "primary",
      ],
      [
        "Not now",
        "Tasks keep running in the project's folder; the agent does not ask again.",
        "secondary",
      ],
    ]);
    expect(card.reply).toBe("none");
    // Home's Needs you line: the project's name, then this title.
    expect(`${card.projectName}: ${card.title}`).toBe(
      'Birds: a counter: Create a repository for "Birds: a counter"?',
    );
  });

  it(
    "the chat agent's repo.create at Autopilot files a card and creates nothing until the person's yes",
    async () => {
      const { id } = await projectWithCodeWork("Kite Log");
      await rt.store.project.patch(id, { autonomy_level: 4 });
      const chat = await rt.store.session.insert({
        agent_id: rt.agent.id,
        project_id: id,
        trigger: "manual",
        plan: {},
        budget_cap_usd_micro: 0,
        step_cap: 1,
        spent_usd_micro: 0,
        steps: 0,
        started_at: clock.nowIso(),
        status: "completed",
        summary: "conversation",
        handoff: {},
        runner: "pc",
      });
      // The conversation agent's command tools run as the agent (commands.ts `tools`).
      const results: Array<{ status: string }> = [];
      const tools = rt.commands.tools(
        {
          humanId: rt.human.id,
          agentId: rt.agent.id,
          activeProjectId: id,
          sessionId: chat.id,
          source: "text",
          wordsUsed: "make a repository for this",
        },
        (r) => results.push(r as { status: string }),
      );
      const create = tools.find((t) => t.name === "repo_create");
      if (!create) throw new Error("repo_create tool missing");
      const out = await create.execute(
        { project: id, private: true },
        {
          runId: "turn-1",
          sessionId: chat.id,
          agentId: rt.agent.id,
          humanId: rt.human.id,
          projectId: id,
          allowedPaths: [],
          signal: new AbortController().signal,
        },
      );
      // Before: 'low' risk for the agent at Autopilot, so it was created at once with no card.
      expect(results.map((r) => r.status)).toEqual(["pending"]);
      expect(String(out.content)).toMatch(/Needs confirmation/);
      expect(await hostHas("alice/kite-log")).toBe(false);
      expect((await rt.store.project.mustGet(id)).repos).toEqual([]);
    },
    REPO_WORK_MS,
  );

  it("Home's line does not count the repository offer as a question: a finished project reads Done (C-60)", async () => {
    const { id, task } = await projectWithCodeWork("Pond Notes");
    await session(id);
    const offer = await proposalCard(id);
    if (!offer) throw new Error("no proposal card");
    // The work is finished: the task is done and the session's plan is no longer asked about;
    // only the offer is open.
    await rt.store.task.patch(task.id, { status: "done", reason: "accepted" });
    for (const r of await rt.store.humanRequest.list({ status: "open", project_id: id } as never))
      if (r.id !== offer.id) await rt.store.humanRequest.patch(r.id, { status: "answered" });
    const card = await json(await req(`/projects/${id}`));
    const line = card.statusLine as { text: string };
    // Before: "Waiting for you: 1 question" for a project with nothing left to do.
    expect(line.text).not.toMatch(/^Waiting for you/);
    expect(line.text).toMatch(/^Done/);
    // The offer is still in the Inbox for the person to answer when they like.
    expect((await proposalCard(id))?.status).toBe("open");
  });

  it("a project in the person's own folder gets a repository its folder is kept in step with (ADR 0135)", async () => {
    const folder = join(root, "Mein Laden");
    mkdirSync(folder);
    writeFileSync(join(folder, "index.html"), "hi\n");
    writeFileSync(join(folder, ".env"), "KEY=1\n");
    const made = await req("/projects", {
      method: "POST",
      body: JSON.stringify({ name: "Mein Laden", goal: "A page", repos: [folder] }),
    });
    const id = String((await json(made)).id);
    const asked = await json(
      await req("/commands/execute", {
        method: "POST",
        body: JSON.stringify({
          commands: [{ name: "repo.create", params: { project: id, private: true } }],
          wordsUsed: "Connect to GitHub",
          source: "ui",
          projectId: id,
        }),
      }),
    );
    expect(asked.status).toBe("pending");
    const done = await json(
      await req(`/commands/${asked.pendingId}/confirm`, {
        method: "POST",
        body: JSON.stringify({ answer: "tap" }),
      }),
    );
    expect(done.sentence).toContain("it is kept in step with the project's folder.");
    expect((await rt.store.project.mustGet(id)).repos).toEqual([folder, "alice/mein-laden"]);
    const card = await json(await req(`/projects/${id}/in-step`, { method: "POST", body: "{}" }));
    expect(card.inStep).toMatchObject({
      state: "in_step",
      stays: [{ file: ".env", side: "folder", why: "its name says it holds a password or a key" }],
    });
    const ref = { owner: "alice", name: "mein-laden" };
    expect(await github.getFile(ref, "index.html")).toMatchObject({ content: "hi\n" });
    expect(await github.getFile(ref, ".env")).toBeNull();
    // The folder has no more than Ada put there, and the file that says whose project it is.
    expect(readdirSync(folder).filter((f) => f !== ".forerunner")).toEqual([".env", "index.html"]);
  });

  it("a typed answer that is neither option is refused with the options; the card stays (U-034)", async () => {
    const { id } = await projectWithCodeWork("Seed Bank");
    await session(id);
    const card = await proposalCard(id);
    if (!card) throw new Error("no proposal card");
    const res = await req(`/requests/${card.id}/answer`, {
      method: "POST",
      body: JSON.stringify({ version: card.version, answer: "maybe next week" }),
    });
    expect(res.status).toBe(400);
    expect(String((await json(res)).message)).toContain(
      "Choose one of: Create the repository, Not now.",
    );
    expect((await proposalCard(id))?.status).toBe("open");
    expect(await hostHas("alice/seed-bank")).toBe(false);
  });

  it("Chat: 'create a repository for X' is the same command", async () => {
    const { id } = await projectWithCodeWork("Trail Log");
    const parsed = await json(
      await req("/commands/parse", {
        method: "POST",
        body: JSON.stringify({ text: "create a repository for Trail Log" }),
      }),
    );
    expect(parsed.commands).toEqual([
      { name: "repo.create", params: { private: true, project: id } },
    ]);
  });

  it(
    "a repository made on the project page while the agent's offer is open withdraws the offer: one card at most, never a warning (R-repooffer)",
    async () => {
      const { id } = await projectWithCodeWork("Pond Survey");
      await session(id);
      const offer = await proposalCard(id);
      if (!offer) throw new Error("no proposal card");
      const pending = await json(
        await req("/commands/execute", {
          method: "POST",
          body: JSON.stringify({
            commands: [{ name: "repo.create", params: { project: id, private: true } }],
            source: "ui",
            projectId: id,
            wordsUsed: "Create a repository (project page)",
          }),
        }),
      );
      expect(pending.status).toBe("pending");
      const confirmed = await json(
        await req(`/commands/${String(pending.pendingId)}/confirm`, {
          method: "POST",
          body: JSON.stringify({ answer: "tap" }),
        }),
      );
      expect(confirmed.status).toBe("done");
      expect((await rt.store.project.mustGet(id)).repos).toEqual(["alice/pond-survey"]);
      // Before: the offer stayed open; its Create then failed with a warning.
      const inbox = await json(await req("/inbox"));
      const offers = (
        inbox.requests as Array<{ projectId: string | null; why: string; status: string }>
      ).filter((r) => r.projectId === id && r.why.startsWith("Create a repository for "));
      // Under Answered: closed, saying it no longer needs the person.
      expect(offers.map((r) => [r.status, (r as { outcome?: string }).outcome])).toEqual([
        ["withdrawn", "Closed: it no longer needs you."],
      ]);
      const row = await rt.store.humanRequest.mustGet(offer.id);
      expect(row.status).toBe("withdrawn");
      const messages = await rt.store.message.inbox({ humanId: rt.human.id }, { limit: 50 });
      expect(messages.map((m) => m.body).join("\n")).not.toContain(
        "The repository you asked for was not created",
      );
    },
    REPO_WORK_MS,
  );

  it("Chat asks for a repository while the agent's offer is open: no second card, the answer points to the offer (R-repooffer)", async () => {
    const { id } = await projectWithCodeWork("Moth Count");
    await session(id);
    const offer = await proposalCard(id);
    if (!offer) throw new Error("no proposal card");
    const openCards = async () =>
      ((await json(await req("/inbox"))).requests as Array<{ id: string; status: string }>)
        .filter((r) => r.status === "open")
        .map((r) => r.id)
        .sort();
    const before = await openCards();
    const asked = await json(
      await req("/commands/execute", {
        method: "POST",
        body: JSON.stringify({
          commands: [{ name: "repo.create", params: { project: id, private: true } }],
          source: "text",
          projectId: id,
          wordsUsed: "create a repository for Moth Count",
        }),
      }),
    );
    expect(asked.status).toBe("refused");
    expect(String(asked.reason)).toContain(
      'A card in your Inbox already asks to create a repository for "Moth Count": answer it there.',
    );
    // Before: a second card ("a GitHub repository for Moth Count", yes/no) beside the offer.
    expect(await openCards()).toEqual(before);
    expect(before).toContain(offer.id);
  });

  /**
   * The project's open Inbox cards that ask for a repository (the agent's offer, a Chat or
   * project page card), as the Inbox lists them; the session's plan card is not one.
   */
  async function openCardsOf(projectId: string) {
    const inbox = await json(await req("/inbox"));
    return (
      inbox.requests as Array<{
        id: string;
        projectId: string | null;
        status: string;
        title: string;
        version: number;
        outcome?: string | null;
        choices: Array<{ label: string }>;
      }>
    ).filter(
      (r) => r.projectId === projectId && r.status === "open" && /repository/i.test(r.title),
    );
  }

  /** The person's messages, newest first, as one text. */
  const messagesText = async () =>
    (await rt.store.message.inbox({ humanId: rt.human.id }, { limit: 100 }))
      .map((m) => m.body)
      .join("\n");

  it(
    "Chat asks for a repository before the agent would offer one: the agent files no offer beside it, and its Yes leaves nothing open and no warning (fixup R-repooffer, the other order)",
    async () => {
      const { id } = await projectWithCodeWork("Bat Count");
      const asked = await json(
        await req("/commands/execute", {
          method: "POST",
          body: JSON.stringify({
            commands: [{ name: "repo.create", params: { project: id, private: true } }],
            source: "text",
            projectId: id,
            wordsUsed: "create a repository for Bat Count",
          }),
        }),
      );
      expect(asked.status).toBe("pending");
      // The session plans code work: before, it filed the offer too, two cards for one
      // repository, and once one was answered the other's Yes posted "was not applied".
      await session(id);
      const open = await openCardsOf(id);
      expect(open.map((r) => r.id)).toEqual([String(asked.pendingId)]);
      const card = open[0];
      if (!card) throw new Error("no card");
      const yes = card.choices[0]?.label;
      if (!yes) throw new Error(`the card shows no choices: ${JSON.stringify(card)}`);
      await answer(card, yes);
      const linked = (await rt.store.project.mustGet(id)).repos;
      if (linked.length === 0)
        throw new Error(
          `not linked after "${yes}": open cards ${JSON.stringify(await openCardsOf(id))}; messages: ${await messagesText()}`,
        );
      expect(linked).toEqual(["alice/bat-count"]);
      expect(await openCardsOf(id)).toEqual([]);
      expect(await messagesText()).not.toMatch(/was not applied|was not created/);
      // A later session has nothing to offer: the project has its repository.
      await session(id);
      expect(await proposalCard(id)).toBeUndefined();
    },
    REPO_WORK_MS,
  );

  it(
    "a repository linked by any path closes every open card that asks for one: the offer and the project page's previewed card both say Closed, the closed card's Yes creates nothing, and no warning (fixup R-repooffer)",
    async () => {
      const { id } = await projectWithCodeWork("Pond Census");
      await session(id);
      const offer = await proposalCard(id);
      if (!offer) throw new Error("no proposal card");
      // The project page's dialog: Preview files its card; the person closes the dialog.
      const previewed = await json(
        await req("/commands/execute", {
          method: "POST",
          body: JSON.stringify({
            commands: [{ name: "repo.create", params: { project: id, private: true } }],
            source: "ui",
            projectId: id,
            wordsUsed: "Create a repository (project page)",
          }),
        }),
      );
      expect(previewed.status).toBe("pending");
      // The offer's own first option creates and links it.
      await answer(offer, offer.options[0] as string);
      expect((await rt.store.project.mustGet(id)).repos).toEqual(["alice/pond-census"]);
      // Before: the previewed card stayed open beside a linked repository.
      expect(await openCardsOf(id)).toEqual([]);
      const closed = await rt.store.humanRequest.mustGet(String(previewed.pendingId));
      expect(closed.status).toBe("withdrawn");
      const inbox = await json(await req("/inbox"));
      const shown = (inbox.requests as Array<{ id: string; status: string; outcome?: string }>)
        .filter((r) => r.id === closed.id)
        .map((r) => [r.status, r.outcome]);
      expect(shown).toEqual([["withdrawn", "Closed: it no longer needs you."]]);
      // Nothing waits behind it any more: no Yes in Chat or the dialog can run it.
      const pendings = (await json(await req("/commands/pending"))) as unknown as Array<{
        id: string;
      }>;
      expect(pendings.map((p) => p.id)).not.toContain(closed.id);
      const late = await json(
        await req(`/commands/${closed.id}/confirm`, {
          method: "POST",
          body: JSON.stringify({ answer: "tap" }),
        }),
      );
      expect(late.status).toBe("refused");
      expect(await messagesText()).not.toMatch(/was not applied|was not created/);
    },
    REPO_WORK_MS,
  );

  it(
    "a Chat card for a project linked another way meanwhile is closed, not left to fail (fixup R-repooffer)",
    async () => {
      const { id } = await projectWithCodeWork("Hedge Log");
      const asked = await json(
        await req("/commands/execute", {
          method: "POST",
          body: JSON.stringify({
            commands: [{ name: "repo.create", params: { project: id, private: true } }],
            source: "text",
            projectId: id,
            wordsUsed: "create a repository for Hedge Log",
          }),
        }),
      );
      expect(asked.status).toBe("pending");
      // The project gets a repository another way (an import of its GitHub repository).
      await rt.store.project.patch(id, { repos: ["alice/hedge-log-old"] });
      // The next answer or poll applies what is due.
      await rt.syncApprovals();
      expect(await openCardsOf(id)).toEqual([]);
      expect((await rt.store.humanRequest.mustGet(String(asked.pendingId))).status).toBe(
        "withdrawn",
      );
      expect(await messagesText()).not.toMatch(/was not applied|was not created/);
    },
    REPO_WORK_MS,
  );

  it(
    "w8-shared-repo (W8-repo-3): with an organization named on the card it is made there, and the line says how a second person gets in through the organization",
    async () => {
      host.createOrg({ login: "team", members: ["alice"] });
      const { id } = await projectWithCodeWork("Team Board");
      const res = await req("/commands/execute", {
        method: "POST",
        body: JSON.stringify({
          commands: [
            { name: "repo.create", params: { project: id, private: true, owner: "team" } },
          ],
          source: "ui",
          projectId: id,
          wordsUsed: "Create a repository (project page)",
        }),
      });
      const pending = await json(res);
      expect(pending.status).toBe("pending");
      const confirmed = await json(
        await req(`/commands/${String(pending.pendingId)}/confirm`, {
          method: "POST",
          body: JSON.stringify({ answer: "tap" }),
        }),
      );
      expect(confirmed.status).toBe("done");
      expect(await hostHas("team/team-board")).toBe(true);
      expect((await rt.store.project.mustGet(id)).repos).toEqual(["team/team-board"]);
      expect(String(confirmed.sentence)).toMatch(
        /^Created the private GitHub repository team\/team-board under the organization team for Team Board, pushed its workspace \(\d+ files?\) as the first commit and linked it to the project\. To work on it with someone, give them write access in the organization team on GitHub, or add them under the repository's Settings, Collaborators\.$/,
      );
    },
    REPO_WORK_MS,
  );

  it(
    "w8-carried-tail (W8d-left-27): an organization the account may not create repositories in: the answer says so in words and what to ask its owner for, never GitHub's method, path or status line; nothing is linked",
    async () => {
      host.createOrg({ login: "club", members: [] });
      const { id } = await projectWithCodeWork("Club Board");
      const pending = await json(
        await req("/commands/execute", {
          method: "POST",
          body: JSON.stringify({
            commands: [
              { name: "repo.create", params: { project: id, private: true, owner: "club" } },
            ],
            source: "ui",
            projectId: id,
            wordsUsed: "Create a repository (project page)",
          }),
        }),
      );
      expect(pending.status).toBe("pending");
      const answered = await json(
        await req(`/commands/${String(pending.pendingId)}/confirm`, {
          method: "POST",
          body: JSON.stringify({ answer: "tap" }),
        }),
      );
      const said = JSON.stringify(answered);
      expect(said).toContain(
        "Your GitHub account cannot create repositories in the organization club. Ask an owner of club to let members create repositories, or to create club/club-board and give you write access.",
      );
      expect(said).not.toMatch(/POST|\/orgs\/|-> 40\d|Not Found/);
      expect(await hostHas("club/club-board")).toBe(false);
      expect((await rt.store.project.mustGet(id)).repos).toEqual([]);
    },
    REPO_WORK_MS,
  );

  it("any other failure is one plain sentence with no method, path or status (W8d-left-27)", () => {
    // w8i-words-nc (W8e-left-72 d): the real kinds are "account" and "organization" (the case
    // passed "user", a kind repo-create never sets). A failure with no cause of its own named
    // keeps the plain sentence.
    const e = Object.assign(new Error("POST /user/repos -> 500: Server Error"), {
      details: { status: 500, path: "/user/repos" },
    });
    expect(
      createRefusedSentence({ fullName: "alice/board", owner: "alice", accountKind: "account" }, e),
    ).toBe(
      "GitHub did not create alice/board. If your token may not create repositories, it needs a fine-grained token with Administration: write, or a classic token with the repo scope; then try again.",
    );
    expect(
      createRefusedSentence(
        { fullName: "club/board", owner: "club", accountKind: "organization" },
        {
          details: { status: 404 },
        },
      ),
    ).toBe(
      "Your GitHub account cannot create repositories in the organization club. Ask an owner of club to let members create repositories, or to create club/board and give you write access.",
    );
  });

  // w8i-words-nc, wave 8 (W8e-left-72): repository create's other refusals named a false cause or
  // sent the person to the wrong fix.
  it("w8i-words-nc (W8e-left-72): a token without Administration: write, a name already taken, each its own sentence", () => {
    // (a) GitHub's 403 for a token that may not create repositories, in an organization: the
    // token's cause, not the membership one (before: 'Your GitHub account cannot create
    // repositories in the organization club. ...').
    const tokenRefused = Object.assign(
      new Error("POST /orgs/club/repos -> 403: Resource not accessible by personal access token"),
      { details: { status: 403, path: "/orgs/club/repos" } },
    );
    expect(
      createRefusedSentence(
        { fullName: "club/board", owner: "club", accountKind: "organization" },
        tokenRefused,
      ),
    ).toBe(
      "Your GitHub token may not create repositories in club. Give it Administration: write (a fine-grained token) or the repo scope (a classic token), then try again.",
    );
    // The same 403 on the person's own account.
    expect(
      createRefusedSentence(
        { fullName: "alice/board", owner: "alice", accountKind: "account" },
        Object.assign(
          new Error("POST /user/repos -> 403: Resource not accessible by personal access token"),
          { details: { status: 403, path: "/user/repos" } },
        ),
      ),
    ).toBe(
      "Your GitHub token may not create repositories. Give it Administration: write (a fine-grained token) or the repo scope (a classic token), then try again.",
    );
    // A 404 keeps the organization's sentence.
    expect(
      createRefusedSentence(
        { fullName: "club/board", owner: "club", accountKind: "organization" },
        Object.assign(new Error("POST /orgs/club/repos -> 404: Not Found"), {
          details: { status: 404 },
        }),
      ),
    ).toBe(
      "Your GitHub account cannot create repositories in the organization club. Ask an owner of club to let members create repositories, or to create club/board and give you write access.",
    );
    // (b) GitHub's 422 for a name already taken (before: 'GitHub did not create alice/dup-board.
    // If your token may not create repositories, it needs ...').
    for (const [kind, owner] of [
      ["account", "alice"],
      ["organization", "club"],
    ] as const)
      expect(
        createRefusedSentence(
          { fullName: `${owner}/dup-board`, owner, accountKind: kind },
          Object.assign(new Error(`POST /x/repos -> 422: Repository creation failed.`), {
            details: { status: 422 },
          }),
        ),
      ).toBe(`A repository named dup-board already exists on ${owner}; choose another name.`);
    // (c) the first push's failure, in words with no raw error (before: '... pushing the
    // project's folder to it failed: <git's error>. It is not linked ...').
    expect(firstPushFailedSentence("alice/board")).toBe(
      "alice/board was created on GitHub, but the project's folder could not be pushed to it, so it is not linked to the project. Push the folder to it yourself and link it, or delete it on GitHub.",
    );
  });

  it("names a repository after its project", () => {
    expect(repoNameFor("Garden Planner", "0abc")).toBe("garden-planner");
    expect(repoNameFor("Zürich Café: v2!", "0abc")).toBe("zurich-cafe-v2");
    expect(repoNameFor("???", "0123456789")).toBe("project-01234567");
  });
});

// w8j-carried-rest (W8j-rvquit-heldwrites, never cut): the repository the Inbox's "Create the
// repository" makes. Before, Quit held the answer's repo.create with no word at most 8 s and then
// cut it, and the cut create's retry was refused as existing ("A repository named ... already
// exists"): the repository GitHub made then was never linked. Now Quit waits for it and says so,
// and the retry takes up the repository the cut create made (the project's `repo_creating` mark).
describe("w8j-carried-rest: Quit and the repository the Inbox's answer creates (W8j-rvquit-heldwrites)", () => {
  let host: FakeGitHost;
  let github: GitHubHost;
  let ghToken = "";
  let root: string;
  const clock = new SimulatedClock("2026-10-31T09:00:00Z");
  const REPO_WORK_MS = 120_000;
  const json = async (res: Response) => (await res.json()) as Record<string, unknown>;

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), "fr-w8j-repo-quit "));
    host = await FakeGitHost.start({ rootDir: join(root, "host"), clock });
    host.createUser({ login: "alice", name: "Alice", email: "alice@example.test" });
    ghToken = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
    github = new GitHubHost({ token: ghToken, baseUrl: host.baseUrl, clock });
  }, 120_000);
  afterAll(async () => {
    await host?.stop();
    rmSync(root, { recursive: true, force: true });
  });

  /** A daemon on `home`'s store (a file: a second one on the same home is the next start). */
  async function daemon(home: string) {
    const env = { FORERUNNER_HOME: home };
    const rt = await composeRuntime({
      env,
      dirs: appDirs({ env }),
      config: null,
      clock,
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault({ [SECRET_NAMES.github]: ghToken }),
      provider: new ScriptedProvider([{ text: "Nothing to change." }], clock),
      gitHost: github,
      registryDir: REGISTRY,
      identity: { humanName: "Alice", timezone: "Europe/Zurich", agentName: "Ada" },
      appVersion: "1.0.0",
      sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
      startServices: false,
    });
    const { app, token: bearer } = createDaemonApp(rt);
    const req = (path: string, init: RequestInit = {}) =>
      Promise.resolve(
        app.request(path, {
          ...init,
          headers: {
            authorization: `Bearer ${bearer}`,
            "content-type": "application/json",
            ...(init.headers ?? {}),
          },
        }),
      );
    return { rt, req };
  }

  /** A project with code work and no repository, and the Inbox's card asking for one. */
  async function asked(d: Awaited<ReturnType<typeof daemon>>, name: string) {
    const res = await d.req("/projects", {
      method: "POST",
      body: JSON.stringify({ name, goal: `${name}: a small notes app` }),
    });
    expect(res.status).toBe(201);
    const id = String((await json(res)).id);
    await d.rt.store.project.patch(id, { autonomy_level: 1 });
    await d.rt.store.task.insert({
      project_id: id,
      title: "Add the notes list",
      outcome: "The app lists notes",
      status: "ready",
      priority: 5,
      risk_tier: 1,
      specialist: "coder",
    });
    writeFileSync(
      join(projectWorkspaceDir(d.rt.data.assets.projectsRoot, id), "notes.md"),
      "# Notes\n",
      "utf8",
    );
    await d.rt.runner.start({
      agentId: d.rt.agent.id,
      projectId: id,
      trigger: "manual",
      budgetCapUsdMicro: 5_000_000,
      grant: await d.rt.sessionGrant(id),
    });
    const inbox = await json(await d.req("/inbox"));
    const card = (
      inbox.requests as Array<{
        id: string;
        projectId: string | null;
        why: string;
        version: number;
        options: string[];
      }>
    ).find((r) => r.projectId === id && r.why.startsWith("Create a repository for "));
    if (!card) throw new Error("no repository card");
    return { id, card };
  }

  const answering = (
    d: Awaited<ReturnType<typeof daemon>>,
    card: { id: string; version: number },
  ) =>
    d.req(`/requests/${card.id}/answer`, {
      method: "POST",
      body: JSON.stringify({ version: card.version, answer: REPO_PROPOSAL_OPTIONS[0] }),
    });

  /** The files on the repository's default branch, from a fresh clone. */
  async function filesOn(full: string, dir: string): Promise<string[]> {
    const [owner, name] = full.split("/") as [string, string];
    const repo = await github.getRepo({ owner, name });
    const check = new GitOps({ cwd: join(root, dir), auth: gitAuthFor(ghToken, repo.cloneUrl) });
    await check.clone(repo.cloneUrl);
    return ["notes.md", "README.md"].filter((f) => existsSync(join(root, dir, f)));
  }

  it(
    "Quit while the answer's repo.create runs: /shutdown and /health say it finishes a new repository in the closing window's words, and the process is asked to end only once it is created and linked",
    async () => {
      const d = await daemon(join(root, "home-quit"));
      let released = false;
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = () => {
          released = true;
          resolve();
        };
      });
      let entered = false;
      const real = github.createRepo.bind(github);
      const spy = vi.spyOn(github, "createRepo").mockImplementation(async (o) => {
        entered = true;
        await gate;
        return real(o);
      });
      let ended: { afterRelease: boolean } | null = null;
      try {
        const { id, card } = await asked(d, "Quit Board");
        const answer = answering(d, card);
        await vi.waitFor(() => expect(entered).toBe(true), { timeout: 30_000, interval: 20 });
        const quitApp = createDaemonApp(d.rt, {
          onShutdown: () => {
            ended ??= { afterRelease: released };
          },
        });
        const health = async () =>
          (await (await quitApp.app.request("/health")).json()) as HealthView;
        const quit = await quitApp.app.request("/shutdown", {
          method: "POST",
          headers: { authorization: `Bearer ${quitApp.token}` },
        });
        expect(quit.status).toBe(202);
        expect(await quit.json()).toMatchObject({ stopping: true, finishing: "repo" });
        expect((await health()).closing).toEqual({
          finishing: "repo",
          line: "Finishing a new repository on GitHub; Forerunner quits when it is done.",
          quitNow: "Quitting now stops it; Forerunner finishes the repository when it starts.",
        });
        await new Promise((r) => setTimeout(r, SHUTDOWN_DELAY_MS * 5));
        expect(ended).toBeNull();
        release();
        expect((await answer).status).toBe(200);
        await vi.waitFor(() => expect(ended).not.toBeNull(), { timeout: 30_000, interval: 20 });
        expect(ended).toEqual({ afterRelease: true });
        expect((await health()).closing).toEqual({ finishing: null, line: null, quitNow: null });
        const project = await d.rt.store.project.mustGet(id);
        expect(project.repos).toEqual(["alice/quit-board"]);
        expect(project.settings?.[REPO_CREATING_SETTING]).toBeUndefined();
        expect(await filesOn("alice/quit-board", "check-quit-board")).toEqual([
          "notes.md",
          "README.md",
        ]);
      } finally {
        release();
        spy.mockRestore();
        await d.rt.close();
      }
    },
    REPO_WORK_MS,
  );

  it(
    "a create Quit now cut short after GitHub made the repository: the next start takes that repository up, pushes the workspace to it and links it, never 'already exists'; a repository of that name the person made is never taken",
    async () => {
      const home = join(root, "home-cut");
      const first = await daemon(home);
      // The first daemon ends while GitHub's answer is on its way: its create never returns.
      let end: (e: Error) => void = () => undefined;
      const never = new Promise<never>((_, reject) => {
        end = reject;
      });
      never.catch(() => undefined);
      let made = false;
      const real = github.createRepo.bind(github);
      const spy = vi.spyOn(github, "createRepo").mockImplementation(async (o) => {
        const info = await real(o);
        if (!made) {
          made = true;
          await never;
        }
        return info;
      });
      let second: Awaited<ReturnType<typeof daemon>> | null = null;
      let pending: Promise<unknown> = Promise.resolve();
      try {
        const { id, card } = await asked(first, "Cut Board");
        pending = answering(first, card).catch(() => undefined);
        await vi.waitFor(() => expect(made).toBe(true), { timeout: 30_000, interval: 20 });
        // What the cut leaves: the repository on GitHub, the project's mark, nothing linked, and
        // the answer not applied.
        expect((await github.getRepo({ owner: "alice", name: "cut-board" })).fullName).toBe(
          "alice/cut-board",
        );
        const cut = await first.rt.store.project.mustGet(id);
        expect(cut.repos).toEqual([]);
        expect(cut.settings?.[REPO_CREATING_SETTING]).toMatchObject({
          full_name: "alice/cut-board",
        });
        expect(
          ((await first.rt.store.humanRequest.mustGet(card.id)).change_card as JsonObject)
            .applied_at,
        ).toBeUndefined();

        // The next start, on the same store: its approvals sync finishes the answer.
        second = await daemon(home);
        const rt2 = second.rt;
        await vi.waitFor(
          async () =>
            expect((await rt2.store.project.mustGet(id)).repos).toEqual(["alice/cut-board"]),
          { timeout: 60_000, interval: 50 },
        );
        const linked = await rt2.store.project.mustGet(id);
        expect(linked.settings?.[REPO_CREATING_SETTING]).toBeUndefined();
        expect((await rt2.store.humanRequest.mustGet(card.id)).change_card).toMatchObject({
          outcome: "created",
        });
        expect(await filesOn("alice/cut-board", "check-cut-board")).toEqual([
          "notes.md",
          "README.md",
        ]);
        // Nothing told the person it was not created.
        const warnings = await rt2.store.message.list({ type: "warning" } as never);
        expect(warnings.map((m) => m.body).join("\n")).not.toContain("was not created");

        // A repository of a name the person made on GitHub themselves (no mark of this project)
        // is still refused as existing: it is never taken as this project's.
        await github.createRepo({ name: "own-board", private: true, autoInit: false });
        const own = await asked(second, "Own Board");
        expect((await answering(second, own.card)).status).toBe(200);
        expect((await rt2.store.project.mustGet(own.id)).repos).toEqual([]);
        expect((await rt2.store.humanRequest.mustGet(own.card.id)).change_card).toMatchObject({
          outcome: "failed",
          reason: "A repository named own-board already exists on alice; choose another name.",
        });
      } finally {
        await second?.rt.close();
        end(new Error("the first daemon ended"));
        spy.mockRestore();
        await pending;
        await first.rt.close();
      }
    },
    REPO_WORK_MS,
  );
});
