import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { MemoryGitHost } from "@forerunner/capabilities";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { FakeProvider, type ModelRequest, textReply, toolReply } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { afterEach, describe, expect, it } from "vitest";
import { claudeCodeToolNames } from "../src/agent/cc-tools.ts";
import type { QueryLike, SdkServerTool, SdkToolServerFactory } from "../src/agent/sdk.ts";
import { modelToolName, ToolRegistry } from "../src/agent/tools.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { SessionBudget } from "../src/enforcement/budget.ts";
import { DATA_ENVELOPE_OPEN } from "../src/injection/scan.ts";
import { planItemFor } from "../src/session/executor.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
import {
  FAKE_CATALOG_ID,
  FAKE_TOKEN_VALUE,
  fakeCatalogEntry,
  inMemoryConnectorFactory,
  testCatalog,
} from "./extensions-helpers.ts";
import { echoTool } from "./helpers.ts";

/**
 * U-134: a server the person connected in Extensions is one their agents can use. Live
 * (2026-12-28): "learn-microsoft-com" was approved and showed "enabled, connected", and the coder
 * asked to use it said it had no such tool: no specialist's run was ever given a connected
 * server's tools, on an API key or on a subscription.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
// not-a-secret: a credential-shaped fixture, built by concatenation.
const OAUTH = ["sk-ant-oat01-", "conn", "0".repeat(40)].join("");
const PAGE = "https://example.com/a";
type Hook = (input: Record<string, unknown>) => Promise<Record<string, unknown>>;

describe("the tools of a connected server reach the agent that does the task (U-134)", () => {
  const clock = new SimulatedClock("2026-12-28T09:00:00Z");
  let rt: RuntimeApp;
  let home: string;
  afterEach(async () => {
    await rt.close();
    rmSync(home, { recursive: true, force: true });
  });

  const compose = async (
    calls: { name: string; args: unknown }[],
    over: Partial<Parameters<typeof composeRuntime>[0]>,
  ) => {
    home = mkdtempSync(join(tmpdir(), "fr-connected-"));
    const { factory } = inMemoryConnectorFactory({
      onCall: (name, args) => calls.push({ name, args }),
    });
    rt = await composeRuntime({
      env: { FORERUNNER_HOME: home, FORERUNNER_PLAN_USD_MONTHLY: "100" },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock,
      stateUrl: "sqlite::memory:",
      vault: new MemoryVault({ fake_token: FAKE_TOKEN_VALUE }),
      gitHost: new MemoryGitHost("alice"),
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "1.0.0",
      connectors: factory,
      catalog: testCatalog([fakeCatalogEntry()]),
      sandboxDetection: { engine: "none", reason: "test: no engine", checkedAt: clock.nowIso() },
      startServices: false,
      ...over,
    });
    const who = { humanId: rt.human.id };
    const ext = await rt.extensions.addFromCatalog(FAKE_CATALOG_ID, who);
    await rt.extensions.approve(ext.id, who);
    expect(rt.toolsForRun().names()).toContain("fake.fetch_page");
  };

  const run = async (holds = rt.toolsForRun().names()) => {
    const projectId = (
      await rt.store.project.insert({ name: "Docs", goal: "g", repos: [], settings: {} })
    ).id;
    const task = await rt.store.task.insert({
      project_id: projectId,
      title: "Say what the page says",
      outcome: "The report says what the page says",
      risk_tier: 1,
      status: "in_progress",
      budget_usd_micro: 500_000,
    });
    const session = await rt.store.session.insert({
      agent_id: rt.agent.id,
      project_id: projectId,
      trigger: "manual",
      status: "running",
      runner: "pc",
    });
    const token = rt.tokens.issue({
      runId: `run-session-${task.id}`,
      sessionId: session.id,
      agentId: rt.agent.id,
      ownerHumanId: rt.human.id,
      projectId,
      allowedTools: [...holds, ...claudeCodeToolNames()],
      allowedPaths: (await rt.sessionGrant(projectId))?.allowedPaths ?? [],
      allowedDomains: [],
      grantedSecrets: [],
      budgetUsdMicro: 2_000_000,
      depth: 0,
      maxDepth: 2,
      autonomy: 3,
      planApproved: true,
      expiresAt: new Date(clock.now() + 60_000).toISOString(),
    });
    return rt.executor.execute({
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
      item: planItemFor(task, "coder"),
      signal: new AbortController().signal,
    });
  };

  it("on an API key: the coder is offered them under a name the model takes, its call reaches the server, and the answer comes back as data", async () => {
    const calls: { name: string; args: unknown }[] = [];
    const answered = (r: ModelRequest) => JSON.stringify(r.messages).includes("tool_result");
    const provider = new FakeProvider({
      replies: [
        toolReply("fake__fetch_page", { url: PAGE }, undefined, {
          when: (r) => (r.tools ?? []).some((t) => t.name === "fake__fetch_page") && !answered(r),
          times: 1,
        }),
        textReply("The page says hello.", { times: Number.POSITIVE_INFINITY }),
      ],
      clock,
      latency: "none",
    });
    await compose(calls, { provider });
    await run();
    const names = provider.calls.flatMap((c) => (c.request.tools ?? []).map((t) => t.name));
    expect(names).toContain("fake__post_comment");
    expect(
      names.every((n) => /^[a-zA-Z0-9_-]{1,128}$/.test(n)),
      "no name a model API refuses",
    ).toBe(true);
    // The coder's own list of websites is empty; example.com is in what the person granted.
    expect(calls).toEqual([{ name: "fetch_page", args: { url: PAGE } }]);
    const back = provider.calls
      .map((c) => JSON.stringify(c.request.messages))
      .find((m) => m.includes("tool_result") && m.includes(`page at ${PAGE}`));
    expect(back).toContain(DATA_ENVELOPE_OPEN);
  });

  it("on a subscription: Claude Code is given them through the tool server, the hooks let the call through, and the answer is wrapped as data", async () => {
    const calls: { name: string; args: unknown }[] = [];
    const served: SdkServerTool[][] = [];
    const seen: {
      options?: Record<string, unknown>;
      pre?: unknown;
      other?: unknown;
      post?: unknown;
    } = {};
    const toolServer: SdkToolServerFactory = async (name, tools) => {
      served.push(tools);
      return { name, tools };
    };
    const TOOL = "mcp__forerunner__fake__fetch_page";
    const sdkQuery: QueryLike = ({ options }) =>
      (async function* () {
        const o = options ?? {};
        seen.options = o;
        const hook = (event: string) =>
          (o.hooks as Record<string, { hooks: Hook[] }[]>)[event]?.[0]?.hooks[0] as Hook;
        yield { type: "system", subtype: "init", session_id: "s", tools: ["Read", TOOL] };
        seen.pre = await hook("PreToolUse")({
          tool_name: TOOL,
          tool_use_id: "t1",
          tool_input: { url: PAGE },
        });
        const out = await served
          .at(-1)
          ?.find((t) => t.name === "fake__fetch_page")
          ?.handler({ url: PAGE });
        seen.post = await hook("PostToolUse")({
          tool_name: TOOL,
          tool_use_id: "t1",
          tool_input: { url: PAGE },
          tool_response: out?.content,
        });
        // A website the person did not grant the server stays shut.
        seen.other = await hook("PreToolUse")({
          tool_name: TOOL,
          tool_use_id: "t2",
          tool_input: { url: "https://elsewhere.org/b" },
        });
        const text = "The page says hello.";
        const usage = { input_tokens: 500, output_tokens: 50 };
        yield { type: "assistant", message: { id: "m", content: [{ type: "text", text }], usage } };
        yield { type: "result", subtype: "success", is_error: false, result: text };
      })();
    await compose(calls, {
      vault: new MemoryVault({
        fake_token: FAKE_TOKEN_VALUE,
        [SECRET_NAMES.anthropicOauth]: OAUTH,
      }),
      provider: new FakeProvider({
        replies: [textReply("unused", { times: Number.POSITIVE_INFINITY })],
        clock,
        latency: "none",
      }),
      sdkQuery,
      sdkToolServer: toolServer,
    });
    await run();
    expect(seen.options?.allowedTools).toContain(TOOL);
    expect(served.at(-1)?.map((t) => t.name)).toEqual(
      expect.arrayContaining(["fake__fetch_page", "fake__post_comment"]),
    );
    expect(JSON.stringify(seen.pre)).toContain('"permissionDecision":"allow"');
    expect(calls).toEqual([{ name: "fetch_page", args: { url: PAGE } }]);
    expect(JSON.stringify(seen.post)).toContain(DATA_ENVELOPE_OPEN);
    expect(JSON.stringify(seen.other)).toContain("domain_not_allowed");
  });

  it("a session whose grant does not hold them gives them to no run", async () => {
    const provider = new FakeProvider({
      replies: [textReply("Done.", { times: Number.POSITIVE_INFINITY })],
      clock,
      latency: "none",
    });
    await compose([], { provider });
    await run(
      rt
        .toolsForRun()
        .names()
        .filter((n) => !n.startsWith("fake.")),
    );
    const names = provider.calls.flatMap((c) => (c.request.tools ?? []).map((t) => t.name));
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((n) => n.startsWith("fake"))).toEqual([]);
  });
});

describe("modelToolName", () => {
  it("has no dot, keeps to the length a model takes, and finds its tool again", () => {
    expect(modelToolName("read_file")).toBe("read_file");
    expect(modelToolName("learn.search")).toBe("learn__search");
    const long = `server.${"a".repeat(140)}`;
    expect(modelToolName(long).length).toBeLessThanOrEqual(100);
    expect(modelToolName(long)).not.toBe(modelToolName(`${long}b`));
    const tools = new ToolRegistry().register({ ...echoTool, name: long });
    expect(tools.get(modelToolName(long))?.name).toBe(long);
    expect(tools.names()).toEqual([long]);
  });
});
