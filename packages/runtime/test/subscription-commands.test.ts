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
import { FakeSandbox } from "../src/sandbox/fake.ts";
import {
  planItemFor,
  type RunSandboxPort,
  SDK_COMMANDS_LINE,
  SDK_NO_COMMANDS_LINE,
} from "../src/session/executor.ts";
import { NO_COMMANDS_RULE } from "../src/session/intake.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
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

async function world(opts: { dockerReady: boolean; engine?: string }) {
  const clock = new SimulatedClock("2026-12-24T09:00:00Z");
  const home = mkdtempSync(join(tmpdir(), "fr-sub-commands-"));
  homes.push(home);
  const dirs = appDirs({ env: { FORERUNNER_HOME: home } });
  mkdirSync(dirs.config, { recursive: true });
  const box = new FakeSandbox({ defaultResult: { stdout: "2 passing\n" } });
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
        const out = await run.handler({ argv: ["node", "--test"] });
        printed.push(out.content[0]?.text ?? "");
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
    billing: { facts: { dockerReady: opts.dockerReady } },
    sdkQuery,
    sdkToolServer: toolServer,
  });
  runtimes.push(rt);
  return { rt, clock, provider, box, opened, served, calls, printed };
}

type World = Awaited<ReturnType<typeof world>>;

async function runTester({ rt, clock }: World) {
  const project = await rt.store.project.insert({ name: "Reading evening", goal: "g", repos: [] });
  const task = await rt.store.task.insert({
    project_id: project.id,
    title: "Check the page",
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
  return { project, result };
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

  it("without Docker no command is offered, and the run is told never to ask the person for one", async () => {
    const w = await world({ dockerReady: false });
    await runTester(w);
    const { options, prompt } = w.calls.at(-1) as World["calls"][number];
    expect(options.allowedTools).not.toContain("mcp__forerunner__run_command");
    expect(options.allowedTools).not.toContain("Bash");
    expect(prompt).toContain(SDK_NO_COMMANDS_LINE);
    expect(w.opened).toEqual([]);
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
  });
});
