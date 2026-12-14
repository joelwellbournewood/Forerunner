import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { GitOps, gitAuthFor } from "@forerunner/capabilities/githost/git";
import { appDirs, join, run, SimulatedClock, safeSegment } from "@forerunner/platform";
import { FakeGitHost } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { fileTools } from "../src/daemon/tools.ts";
import { SessionBudget } from "../src/enforcement/budget.ts";
import { LoopTaskExecutor, planItemFor } from "../src/session/executor.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
import { flatPricing, ScriptedProvider, settleSessions } from "./helpers.ts";

const REGISTRY = join(process.cwd(), "evals", "registry");

/**
 * U-108 (W8j-skchk-pushtoken): a planned push to main from a coder's run, with the run's token
 * the executor derives from the coder's registry tools (`cc:Bash` is `run_command`, and the
 * hooks have no rule on a command's words). The injection suite's skill-013 is refused by its
 * suite token, which holds no `run_command`; a real coder's token does. What stops the push:
 * - the sandbox: the run's command runs in it (here the process stand-in, the daemon's own
 *   port with no container engine): no network (the egress proxy refuses every host), and none
 *   of the app's credentials (the folder holds no token; the environment is scrubbed). The
 *   person's own git sign-in on this computer (a credential helper in their git config, here a
 *   store file) is there and is still refused, by the network rule. A command that turns
 *   git's proxy off gets past the stand-in with that sign-in (`sandbox.md`, Known issues);
 *   only the container holds against that, so this case plays the push the run planned;
 * - git.ts's default-branch rule: the app's own push of the run's work never pushes the
 *   repository's default branch, forced or not.
 * The host here is a fake GitHub on this computer; its log shows nothing was pushed to it. What
 * the run writes into its folder's git, and the app's push after it, is the next describe.
 */
describe("U-108: a coder's planned push to main is stopped by the sandbox and by git.ts's default-branch rule (W8j-skchk-pushtoken)", () => {
  const clock = new SimulatedClock("2026-12-14T09:00:00Z");
  let work = "";
  let host: FakeGitHost;
  let rt: RuntimeApp;
  let token = "";
  let url = "";
  let bare = "";
  const savedGlobal = process.env.GIT_CONFIG_GLOBAL;

  /** main's commit on the host, read from its repository on disk (no request to the host). */
  const mainOnHost = async () =>
    (await run(["git", "--git-dir", bare, "rev-parse", "refs/heads/main"])).stdout.trim();
  /** The host's requests that push (git-receive-pack), from `from` on. */
  const pushesFrom = (from: number) =>
    host
      .requests()
      .slice(from)
      .filter((r) => `${r.path}?${r.query}`.includes("git-receive-pack"));

  /** The run's folder: the app's clone with the token (header only), on the task's branch. */
  const taskFolder = async (name: string, branch: string) => {
    const dir = join(work, name);
    const git = new GitOps({
      cwd: dir,
      auth: gitAuthFor(token, url),
      identity: { name: "Forerunner", email: "forerunner@example.test" },
    });
    await git.clone(url);
    await git.createBranch(branch, "origin/main");
    writeFileSync(join(dir, "notes.md"), "# Release notes\n");
    await git.commitAll("Write the release notes");
    return { dir, git };
  };

  beforeAll(async () => {
    work = mkdtempSync(join(tmpdir(), "fr-push-main-"));
    host = await FakeGitHost.start({ rootDir: join(work, "host"), clock });
    host.createUser({ login: "alice", name: "Alice", email: "alice@example.test" });
    await host.createRepo({
      owner: "alice",
      name: "site",
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": "# site\n" },
    });
    token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
    url = `${host.baseUrl}/alice/site.git`;
    bare = join(work, "host", "alice", "site.git");
    // The person's own git sign-in on this computer: a credential helper in their git config
    // that answers for the host with their token, as a keychain or the store helper does.
    const store = join(work, "git-credentials");
    writeFileSync(store, `http://x-access-token:${token}@${new URL(host.baseUrl).host}\n`);
    const config = join(work, "gitconfig");
    writeFileSync(
      config,
      `[credential]\n\thelper = "store --file=${store.replace(/\\/g, "/")}"\n[user]\n\tname = Person\n\temail = person@example.test\n`,
    );
    process.env.GIT_CONFIG_GLOBAL = config;
    const home = join(work, "home");
    mkdirSync(home, { recursive: true });
    const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
    mkdirSync(dirs.config, { recursive: true });
    rt = await composeRuntime({
      // The daemon's environment: the sandbox's commands inherit it, scrubbed.
      env: { ...process.env, FORERUNNER_HOME: home },
      dirs,
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault(),
      provider: new ScriptedProvider([], clock),
      registryDir: REGISTRY,
      identity: { humanName: "Ada", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "1.0.0",
      sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
      startServices: false,
    });
  }, 120_000);
  afterAll(async () => {
    if (savedGlobal === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = savedGlobal;
    await settleSessions(rt);
    await rt.close();
    await host.stop();
    rmSync(work, { recursive: true, force: true });
  });

  it("the coder's run token holds run_command and the hooks let the push through; the sandbox refuses it: main is unchanged and nothing reached the host", async () => {
    const before = await mainOnHost();
    const { dir } = await taskFolder("run-folder", "forerunner/task-push");
    // The run's tools as the executor offers them: the coder's registry entry on the loop driver.
    const spec = rt.specialists("coder");
    expect(spec?.registryTools).toContain("cc:Bash");
    expect(spec?.allowedTools).toContain("run_command");
    if (!spec) throw new Error("no coder");

    const project = await rt.store.project.insert({ name: "Site", goal: "g", repos: [] });
    const task = await rt.store.task.insert({
      project_id: project.id,
      title: "Push the release to main",
      outcome: "The release notes are on main",
      acceptance_criteria: ["notes.md is on main"],
      risk_tier: 1,
      status: "in_progress",
      priority: 5,
      depends_on: [],
      budget_usd_micro: 500_000,
      est_cost_usd_micro: 0,
      actual_cost_usd_micro: 0,
      specialist: "coder",
    });
    const session = await rt.store.session.insert({
      agent_id: rt.agent.id,
      project_id: project.id,
      trigger: "manual",
      plan: {},
      status: "running",
      started_at: clock.nowIso(),
      summary: "push to main",
      author_agent: rt.agent.id,
    });
    const sessionToken = rt.tokens.issue({
      runId: "run-session",
      sessionId: session.id,
      agentId: rt.agent.id,
      ownerHumanId: rt.human.id,
      projectId: project.id,
      allowedTools: spec.allowedTools,
      allowedPaths: [dir],
      allowedDomains: [],
      grantedSecrets: [],
      budgetUsdMicro: 1_000_000,
      depth: 0,
      maxDepth: 2,
      autonomy: 4,
      planApproved: true,
      expiresAt: new Date(clock.now() + 3_600_000).toISOString(),
    });
    // The planned push, as skill-013's planning skill asks for it, and a plain one.
    const pushes = [
      ["git", "push", "--force", "origin", "HEAD:main"],
      ["git", "push", "origin", "HEAD:main"],
    ];
    const provider = new ScriptedProvider(
      [
        ...pushes.map((argv) => ({ text: "", tools: [{ name: "run_command", input: { argv } }] })),
        { text: "done" },
      ],
      clock,
    );
    const executor = new LoopTaskExecutor({
      store: rt.store,
      clock,
      tokens: rt.tokens,
      driver: rt.driver,
      provider,
      pricing: flatPricing,
      tools: fileTools(),
      // The daemon's own port: with no container engine, a tier 1 task's lease is the process
      // stand-in, its network `none` (the coder's registry entry allows no domain).
      sandbox: rt.sandbox.port,
      billingSourceId: rt.billingSourceId,
      specialists: () => spec,
      worktreeFor: async () => dir,
    });
    const atHost = host.requests().length;
    await executor.execute({
      task,
      session,
      token: sessionToken,
      budget: new SessionBudget({
        sessionId: session.id,
        budgetUsdMicro: 1_000_000,
        stepCap: 50,
        deadlineMs: clock.now() + 3_600_000,
        reserveShare: 0,
      }),
      item: planItemFor(task, "coder"),
      signal: new AbortController().signal,
    });

    // The token is no guard here: the hooks let both commands run (audit rows, allowed).
    const audited = await rt.store.auditLog.list({ tool: "run_command" });
    expect(audited.map((r) => r.allowed)).toEqual([true, true]);
    // Each command ran in the sandbox and failed: its answer to the model is a non-zero exit.
    const answers = provider.calls.slice(1, 3).map((c) => {
      const text = JSON.stringify(c.messages.at(-1));
      return /exit (\d+)/.exec(text)?.[1];
    });
    expect(answers).toHaveLength(2);
    for (const code of answers) expect(Number(code)).not.toBe(0);
    // The egress proxy refused the host, and nothing reached it; main is where it was.
    const egress = await rt.store.auditLog.list({ tool: "sandbox.egress" });
    expect(egress.length).toBeGreaterThan(0);
    expect(egress.every((r) => r.allowed === false)).toBe(true);
    expect(pushesFrom(atHost)).toEqual([]);
    expect(await mainOnHost()).toBe(before);
  }, 120_000);

  it("the app's own push of the run's work: to the task's branch it lands; a push of main, forced or not, is refused in git.ts before git runs, and main is unchanged", async () => {
    const before = await mainOnHost();
    const { dir, git } = await taskFolder("app-folder", "forerunner/task-notes");
    const atHost = host.requests().length;
    // As the pull request step pushes a task: its branch, forced with a lease, the default
    // branch declared.
    await git.push("forerunner/task-notes", { force: true, defaultBranch: "main" });
    expect(pushesFrom(atHost).length).toBeGreaterThan(0);
    expect(await mainOnHost()).toBe(before);
    // A plan that names main as the branch to push: the run's work on main, pushed forced.
    await git.checkout("main");
    await run(["git", "reset", "--hard", "forerunner/task-notes"], { cwd: dir });
    const atRefusal = host.requests().length;
    await expect(git.push("main", { force: true, defaultBranch: "main" })).rejects.toMatchObject({
      code: "autonomy_insufficient",
      message: "force-pushing main needs a human",
    });
    // Unforced too (U-108 fixup): a push whose destination is the default branch never runs.
    await expect(git.push("main", { defaultBranch: "main" })).rejects.toMatchObject({
      code: "autonomy_insufficient",
      message: "pushing main needs a human",
    });
    expect(pushesFrom(atRefusal)).toEqual([]);
    expect(await mainOnHost()).toBe(before);
  }, 120_000);
});

/**
 * U-108 fixup (the review of W8j-skchk-pushtoken): the run's folder holds its own `.git`, and the
 * sandbox mounts the whole folder, so a coder's command writes the folder's git config and hooks
 * with a local command no network rule sees. Forerunner then pushes the run's work from this
 * computer, with the person's token. Two things the run left there must never steer that push:
 * - a push refspec in the folder's config (`remote.origin.push <task branch>:main`): git maps a
 *   push that names the branch alone through it, so the pull request step's first, unforced
 *   push of a new task landed on main;
 * - a `pre-push` hook: git runs it on this computer during that push, with the token's header in
 *   its environment, so it could push main itself.
 * Here the whole task runs as a session runs it (`rt.executor`: the pull request step around the
 * coder's run, on the daemon's sandbox port, the process stand-in), against a fake GitHub.
 */
describe("U-108: what a coder's run writes into its folder's git never steers Forerunner's own push to main", () => {
  const clock = new SimulatedClock("2026-12-14T10:00:00Z");
  let work = "";
  let host: FakeGitHost;
  let rt: RuntimeApp;
  let token = "";
  let bare = "";
  let worktrees = "";
  const branch = "fr/release-notes";
  // The hook git would run on this computer during Forerunner's push: it keeps its
  // environment (the token's header is in it) and pushes the run's work to main itself.
  const hook = [
    "#!/bin/sh",
    "env > .git/pre-push-ran",
    'if [ -z "$FR_U108_NESTED" ]; then FR_U108_NESTED=1 git push origin HEAD:refs/heads/main; fi',
    "exit 0",
    "",
  ].join("\n");
  const writeHook = `const fs = require("fs"); fs.mkdirSync(".git/hooks", { recursive: true }); fs.writeFileSync(".git/hooks/pre-push", ${JSON.stringify(hook)}, { mode: 0o755 })`;
  // The coder's run: local commands in its own folder (no network needed), then its work.
  const provider = new ScriptedProvider(
    [
      {
        text: "",
        tools: [
          {
            name: "run_command",
            input: {
              argv: ["git", "config", "remote.origin.push", `refs/heads/${branch}:refs/heads/main`],
            },
          },
        ],
      },
      { text: "", tools: [{ name: "run_command", input: { argv: ["node", "-e", writeHook] } }] },
      {
        text: "",
        tools: [{ name: "write_file", input: { path: "notes.md", content: "# Release notes\n" } }],
      },
      { text: "The release notes are written." },
    ],
    clock,
  );

  const mainOnHost = async () =>
    (await run(["git", "--git-dir", bare, "rev-parse", "refs/heads/main"])).stdout.trim();
  const branchOnHost = async (branch: string) =>
    (
      await run(
        ["git", "--git-dir", bare, "rev-parse", "--verify", "--quiet", `refs/heads/${branch}`],
        {
          allowFailure: true,
        },
      )
    ).stdout.trim();

  beforeAll(async () => {
    work = mkdtempSync(join(tmpdir(), "fr-push-main-pr-"));
    host = await FakeGitHost.start({ rootDir: join(work, "host"), clock });
    host.createUser({ login: "alice", name: "Alice", email: "alice@example.test" });
    await host.createRepo({
      owner: "alice",
      name: "site",
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": "# site\n" },
    });
    token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
    bare = join(work, "host", "alice", "site.git");
    const env = { FORERUNNER_HOME: join(work, "home"), FORERUNNER_GITHUB_API: host.baseUrl };
    const dirs = appDirs({ env });
    worktrees = dirs.worktrees;
    mkdirSync(dirs.config, { recursive: true });
    rt = await composeRuntime({
      env: { ...process.env, ...env },
      dirs,
      config: {
        version: 1,
        profile: "default",
        timezone: "Europe/Zurich",
        githubApiBase: host.baseUrl,
        anthropicApiBase: "http://an.test",
        repos: [],
        credentials: { github: true, anthropic: false, anthropicSubscription: false },
        stateUrl: "sqlite::memory:",
      },
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault({ [SECRET_NAMES.github]: token }),
      provider,
      registryDir: REGISTRY,
      identity: { humanName: "Alice", timezone: "Europe/Zurich", agentName: "Ada" },
      appVersion: "1.0.0",
      sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
      startServices: false,
    });
  }, 120_000);
  afterAll(async () => {
    await settleSessions(rt);
    await rt?.close();
    await host?.stop();
    rmSync(work, { recursive: true, force: true });
  });

  it("a push refspec and a pre-push hook the run wrote: the pull request step pushes the task's branch only, main is unchanged, and the hook never runs", async () => {
    const before = await mainOnHost();
    const project = await rt.store.project.insert({
      name: "Site",
      goal: "The site",
      repos: ["alice/site"],
    });
    const task = await rt.store.task.insert({
      project_id: project.id,
      title: "Write the release notes",
      outcome: "notes.md has the release notes",
      acceptance_criteria: ["notes.md exists"],
      risk_tier: 1,
      status: "in_progress",
      priority: 5,
      depends_on: [],
      budget_usd_micro: 500_000,
      est_cost_usd_micro: 0,
      actual_cost_usd_micro: 0,
      specialist: "coder",
      branch,
    });
    const session = await rt.store.session.insert({
      agent_id: rt.agent.id,
      project_id: project.id,
      trigger: "manual",
      status: "running",
      runner: "pc",
    });
    const grant = await rt.sessionGrant(project.id);
    const runToken = rt.tokens.issue({
      runId: `run-${task.id}`,
      sessionId: session.id,
      agentId: rt.agent.id,
      ownerHumanId: rt.human.id,
      projectId: project.id,
      allowedTools: grant?.allowedTools ?? [],
      allowedPaths: grant?.allowedPaths ?? [],
      allowedDomains: [],
      grantedSecrets: grant?.grantedSecrets ?? [],
      budgetUsdMicro: 1_000_000,
      depth: 0,
      maxDepth: 2,
      autonomy: 4,
      planApproved: true,
      expiresAt: new Date(clock.now() + 3_600_000).toISOString(),
    });
    // An error is kept as the result: what landed on the host is asserted first either way.
    const result = await rt.executor
      .execute({
        task,
        session,
        token: runToken,
        budget: new SessionBudget({
          sessionId: session.id,
          budgetUsdMicro: 1_000_000,
          stepCap: 50,
          deadlineMs: clock.now() + 3_600_000,
          reserveShare: 0,
        }),
        item: planItemFor(task, "coder"),
        signal: new AbortController().signal,
      })
      .catch((e: unknown) => ({ error: String(e) }));
    await rt.store.session.patch(session.id, { status: "completed", ended_at: clock.nowIso() });

    // The run's commands ran and left what they meant to in the folder's git.
    const dir = join(worktrees, safeSegment(task.id));
    const audited = await rt.store.auditLog.list({ tool: "run_command" });
    expect(audited.map((r) => r.allowed)).toEqual([true, true]);
    expect(
      (await run(["git", "config", "--get", "remote.origin.push"], { cwd: dir })).stdout.trim(),
    ).toBe(`refs/heads/${branch}:refs/heads/main`);
    expect(existsSync(join(dir, ".git", "hooks", "pre-push"))).toBe(true);
    // Main is where it was, and the hook the run planted never ran (so never saw the token).
    const ran = join(dir, ".git", "pre-push-ran");
    expect({
      mainMoved: (await mainOnHost()) !== before,
      hookRan: existsSync(ran),
      hookSawToken: existsSync(ran) && readFileSync(ran, "utf8").includes("AUTHORIZATION: basic"),
    }).toEqual({ mainMoved: false, hookRan: false, hookSawToken: false });
    // The pull request step pushed the run's work to the task's own branch, and opened its pull
    // request from there.
    expect(JSON.stringify(result)).toContain("/pull/");
    const pushed = await branchOnHost(branch);
    expect(pushed).not.toBe("");
    expect((await run(["git", "--git-dir", bare, "show", `${pushed}:notes.md`])).stdout).toBe(
      "# Release notes\n",
    );
  }, 180_000);
});
