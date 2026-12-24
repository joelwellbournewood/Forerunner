import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { MemoryGitHost } from "@forerunner/capabilities";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { claudeCodeToolNames } from "../src/agent/cc-tools.ts";
import type { QueryLike, SdkServerTool, SdkToolServerFactory } from "../src/agent/sdk.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { SessionBudget } from "../src/enforcement/budget.ts";
import { PAGE_VIEW_LINE, PAGE_VIEW_RULE } from "../src/loop/try-it.ts";
import { FakeSandbox } from "../src/sandbox/fake.ts";
import type { SandboxReadiness } from "../src/sandbox/readiness.ts";
import { needsOf } from "../src/session/credential-choice.ts";
import {
  planItemFor,
  type RunSandboxPort,
  SDK_COMMANDS_LINE,
  SDK_NO_COMMANDS_LINE,
} from "../src/session/executor.ts";
import { NO_COMMANDS_RULE } from "../src/session/intake.ts";
import { ranCommands } from "../src/session/ran-commands.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
import { chooseAmong, DEFAULT_CHOOSER_FACTS } from "../src/wiring/billing-pick.ts";
import { removeHomes, ScriptedProvider } from "./helpers.ts";

/**
 * Commands on a Claude subscription (ADR 0133). Live on the owner's Windows PC (2026-12-24), Docker
 * ready and the subscription first: the plan had a task for the tester, the run was refused Bash
 * and PowerShell, asked the person for them in the Inbox, did the same after "Go ahead without",
 * the critic sent it back for want of commands and the agent added a second task that could not
 * succeed either. Now the run's commands go to its own Docker sandbox; without Docker nothing is
 * planned that needs one and the run is told never to ask.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const OAUTH = ["sk-ant-oat01-", "commands", "0".repeat(40)].join(""); // not-a-secret
const homes: string[] = [];
const runtimes: RuntimeApp[] = [];
afterEach(async () => {
  for (const rt of runtimes.splice(0)) await rt.close();
});
afterAll(() => removeHomes(homes));

type Hook = (input: Record<string, unknown>) => Promise<Record<string, unknown>>;

async function world(opts: {
  /** null: as the readiness check says. */
  dockerReady: boolean | null;
  engine?: string;
  /** How the command ends. */
  code?: number;
}) {
  const clock = new SimulatedClock("2026-12-24T09:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-sub-commands-"));
  homes.push(home);
  const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
  mkdirSync(dirs.config, { recursive: true });
  const box = new FakeSandbox({ defaultResult: { stdout: "2 passing\n", code: opts.code ?? 0 } });
  const opened: string[] = [];
  const sandbox: RunSandboxPort = {
    async open(req) {
      opened.push(req.worktree);
      return { sandbox: box, engine: opts.engine ?? "docker", warnings: [] };
    },
  };
  const served: SdkServerTool[][] = [];
  const calls: { prompt: string; options: Record<string, unknown> }[] = [];
  const printed: string[] = [];
  const shown: Record<string, unknown>[] = [];
  const toolServer: SdkToolServerFactory = async (name, tools) => {
    served.push(tools);
    return { name };
  };
  const sdkQuery: QueryLike = ({ prompt, options }) => {
    calls.push({ prompt, options: options ?? {} });
    const tools = served.at(-1) ?? [];
    return (async function* () {
      yield { type: "system", subtype: "init", session_id: "sdk-1" };
      const run = tools.find((t) => t.name === "run_command");
      if (run) {
        // As Claude Code does it: the hooks around the call, and an answer marked as an error goes
        // to PostToolUseFailure with none of its text recorded.
        const hooks = options?.hooks as Record<string, { hooks: Hook[] }[]>;
        const fire = (name: string, more: Record<string, unknown>) =>
          hooks[name]?.[0]?.hooks[0]?.({
            hook_event_name: name,
            tool_name: "mcp__forerunner__run_command",
            tool_use_id: "use-1",
            tool_input: { argv: ["node", "--test"] },
            ...more,
          });
        const pre = await fire("PreToolUse", {});
        expect(JSON.stringify(pre)).toContain('"permissionDecision":"allow"');
        const out = await run.handler({ argv: ["node", "--test"] });
        printed.push(out.content[0]?.text ?? "");
        if (out.isError) await fire("PostToolUseFailure", { error: "MCP tool returned error" });
        else shown.push((await fire("PostToolUse", { tool_response: out.content })) ?? {});
      }
      yield {
        type: "assistant",
        message: {
          content: [{ type: "text", text: "Done. Lesson: none." }],
          usage: { input_tokens: 100, output_tokens: 20 },
        },
      };
      yield {
        type: "result",
        subtype: "success",
        is_error: false,
        result: "Done. Lesson: none.",
        total_cost_usd: 0.001,
      };
    })();
  };
  const provider = new ScriptedProvider([{ text: "no json here" }], clock);
  const rt = await composeRuntime({
    env: { FORERUNNER_HOME: home, FORERUNNER_PLAN_USD_MONTHLY: "100" },
    dirs,
    config: null,
    clock,
    stateUrl: "sqlite::memory:",
    vault: new MemoryVault({ [SECRET_NAMES.anthropicOauth]: OAUTH }),
    provider,
    gitHost: new MemoryGitHost("alice"),
    registryDir: REGISTRY,
    data: { gitRemoteBase: "http://127.0.0.1:9" },
    identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "1.0.0",
    sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
    sandbox,
    startServices: false,
    ...(opts.dockerReady === null ? {} : { billing: { facts: { dockerReady: opts.dockerReady } } }),
    sdkQuery,
    sdkToolServer: toolServer,
  });
  runtimes.push(rt);
  return { rt, clock, provider, box, opened, served, calls, printed, shown };
}

type World = Awaited<ReturnType<typeof world>>;

async function runTester({ rt, clock }: World, title = "Check the page") {
  const project = await rt.store.project.insert({ name: "Reading evening", goal: "g", repos: [] });
  const task = await rt.store.task.insert({
    project_id: project.id,
    title,
    outcome: "the page matches the notes",
    acceptance_criteria: ["the page matches the notes"],
    risk_tier: 1,
    status: "in_progress",
    priority: 5,
    specialist: "tester",
    budget_usd_micro: 500_000,
    reason: "seed",
  });
  const session = await rt.store.session.insert({
    agent_id: rt.agent.id,
    project_id: project.id,
    trigger: "manual",
    status: "running",
    runner: "pc",
  });
  const grant = await rt.sessionGrant(project.id);
  const token = rt.tokens.issue({
    runId: `run-session-${task.id}`,
    sessionId: session.id,
    agentId: rt.agent.id,
    ownerHumanId: rt.human.id,
    projectId: project.id,
    allowedTools: [...rt.toolsForRun().names(), ...claudeCodeToolNames()],
    allowedPaths: grant?.allowedPaths ?? [],
    allowedDomains: [],
    grantedSecrets: [],
    allowedSkills: grant?.allowedSkills ?? [],
    budgetUsdMicro: 2_000_000,
    depth: 0,
    maxDepth: 2,
    autonomy: 3,
    planApproved: true,
    expiresAt: new Date(clock.now() + 60_000).toISOString(),
  });
  const result = await rt.executor.execute({
    task,
    session,
    token,
    budget: new SessionBudget({
      sessionId: session.id,
      budgetUsdMicro: 2_000_000,
      stepCap: 50,
      deadlineMs: clock.now() + 60_000,
      reserveShare: 0,
    }),
    item: planItemFor(task, "tester"),
    signal: new AbortController().signal,
  });
  return { project, task, result };
}

describe("commands on a Claude subscription", () => {
  it("with Docker ready the tester's commands run in its own sandbox, never in Claude Code's shell", async () => {
    const w = await world({ dockerReady: true });
    const { result } = await runTester(w);
    expect(result.outcome).toBe("done");
    const { options, prompt } = w.calls.at(-1) as World["calls"][number];
    expect(options.allowedTools).toContain("mcp__forerunner__run_command");
    expect(options.allowedTools).not.toContain("Bash");
    expect(prompt).toContain(SDK_COMMANDS_LINE);
    expect(w.opened).toEqual([options.cwd]);
    expect(w.box.calls.map((c) => c.argv)).toEqual([["node", "--test"]]);
    expect(w.printed[0]).toContain("2 passing");
    expect(w.box.destroyed).toBe(true);
  });

  it.each([0, 1])(
    "a command that ends with exit %i is recorded for the critic, and its output is data to the model",
    async (code) => {
      const w = await world({ dockerReady: true, code });
      const { task } = await runTester(w);
      const runs = await w.rt.store.run.forTask(task.id);
      const ran = await ranCommands(
        w.rt.store,
        runs.map((r) => r.id),
      );
      expect(ran).toEqual([
        expect.objectContaining({
          command: "node --test",
          ended: `exit ${code}`,
          output: "2 passing",
        }),
      ]);
      const text = JSON.stringify(w.shown[0]);
      expect(text).toContain("2 passing");
      expect(text).toContain("tool_output");
    },
  );

  it("the person's choice of the API key for code tasks holds, Docker ready or not", () => {
    const needs = needsOf({ registryTools: ["cc:Bash"], codeCommands: "api_key" });
    for (const dockerReady of [true, false])
      expect(
        chooseAmong(["subscription", "api_key"], needs, { ...DEFAULT_CHOOSER_FACTS, dockerReady })
          ?.kind,
      ).toBe("api_key");
    const free = needsOf({ registryTools: ["cc:Bash"], codeCommands: "first_choice" });
    expect(
      chooseAmong(["subscription", "api_key"], free, {
        ...DEFAULT_CHOOSER_FACTS,
        dockerReady: true,
      })?.kind,
    ).toBe("subscription");
  });

  it("Docker that became ready after the app started is found before the next run and plan", async () => {
    const w = await world({ dockerReady: null });
    const checks: unknown[] = [];
    const last = w.rt.sandbox.readiness.current() as SandboxReadiness;
    let now: SandboxReadiness = last;
    w.rt.sandbox.readiness.current = () => now;
    w.rt.sandbox.readiness.check = async (o) => {
      checks.push(o);
      now = { ...last, state: "ready", engine: "docker" };
      return now;
    };
    await runTester(w);
    expect(checks[0]).toEqual({ force: true });
    expect(w.calls.at(-1)?.options.allowedTools).toContain("mcp__forerunner__run_command");
  });

  it("without Docker no command is offered, and the run is told never to ask the person for one", async () => {
    const w = await world({ dockerReady: false });
    await runTester(w);
    const { options, prompt } = w.calls.at(-1) as World["calls"][number];
    expect(options.allowedTools).not.toContain("mcp__forerunner__run_command");
    expect(options.allowedTools).not.toContain("Bash");
    expect(prompt).toContain(SDK_NO_COMMANDS_LINE);
    expect(w.opened).toEqual([]);
  });

  it("a task on how a page looks is told that the review opens it; another task is not (ADR 0134)", async () => {
    const w = await world({ dockerReady: true });
    await runTester(w, "Check the page at phone width");
    expect(w.calls.at(-1)?.prompt).toContain(PAGE_VIEW_LINE);
    const other = await world({ dockerReady: true });
    await runTester(other, "Check the page against the notes");
    expect(other.calls.at(-1)?.prompt).not.toContain(PAGE_VIEW_LINE);
  });

  it("Docker gone since the pick: nothing runs in the stand-in on this computer", async () => {
    const w = await world({ dockerReady: true, engine: "process" });
    await runTester(w);
    expect(w.box.calls).toEqual([]);
    expect(w.printed[0]).toContain(SDK_NO_COMMANDS_LINE);
    expect(w.box.destroyed).toBe(true);
  });

  it.each([
    [true, false],
    [false, true],
  ])("Docker ready %s: the planner is told to plan no command %s", async (dockerReady, told) => {
    const w = await world({ dockerReady });
    const project = await w.rt.store.project.insert({ name: "Plan", goal: "g", repos: [] });
    await w.rt.intake.propose(project.id).catch(() => undefined);
    const system = w.provider.calls.at(-1)?.system ?? "";
    expect(system).not.toBe("");
    expect(system.includes(NO_COMMANDS_RULE)).toBe(told);
    expect(system).toContain(PAGE_VIEW_RULE);
  });
});
