import type { CommandPorts, defaultRegistry } from "@forerunner/commands";
import type { SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore, type TaskRow } from "@forerunner/state";
import { FakeProvider, type ScriptedReply } from "@forerunner/testenv";
import { LoopAgentDriver } from "../src/agent/loop.ts";
import { ConversationAgent, type ConversationDeps } from "../src/conversation/agent.ts";
import { CommandLoop } from "../src/loop/commands.ts";
import { flatPricing, harness } from "./helpers.ts";

/**
 * The chat as a daemon composes it, for the chat's unit tests: the real LoopAgentDriver and
 * EnforcementHooks, the real command loop, one person (Robin) with one project (Quote Page), and
 * a scripted provider, so a test reads what the model is SENT and what the store holds.
 */
export interface World {
  store: StateStore;
  clock: SimulatedClock;
  human: string;
  alice: string;
  quote: string;
  provider: FakeProvider;
  commands: CommandLoop;
  agent: ConversationAgent;
  starts: unknown[];
  kills: { scope: unknown; reason: string }[];
  /** A daemon restart: the command loop and the chat are built again on the same store. */
  restart: () => Promise<void>;
  chat: (text: string) => ReturnType<ConversationAgent["chat"]>;
  /** The content of every tool result the i-th model call carried, joined. */
  toolResults: (i: number) => string;
  /** The turn's last user message as text (the line and the facts). */
  last: (i: number) => string;
}

export const text = (c: unknown): string =>
  typeof c === "string"
    ? c
    : Array.isArray(c)
      ? c
          .map((b) =>
            b && typeof b === "object" && "text" in b
              ? String(b.text)
              : b && typeof b === "object" && "content" in b
                ? String((b as { content: unknown }).content)
                : "",
          )
          .join("")
      : "";

export async function setup(
  opts: {
    replies?: ScriptedReply[];
    agentDeps?: Partial<ConversationDeps>;
    ports?: Partial<CommandPorts>;
    registry?: ReturnType<typeof defaultRegistry>;
  } = {},
): Promise<World> {
  const h = harness();
  const store = await openStore({ url: "sqlite::memory:", clock: h.clock });
  const human = (
    await store.human.insert({
      name: "Robin",
      email: "robin@example.test",
      timezone: "Europe/Zurich",
      notify_prefs: {},
      default_autonomy: 2,
      monthly_cap_usd_micro: 150_000_000,
      locale: "en",
    })
  ).id;
  const alice = (
    await store.agent.insert({
      name: "Alice",
      owner_human_id: human,
      model_config: {},
      memory_location: "local",
      status: "active",
      kind: "principal",
    })
  ).id;
  const quote = (
    await store.project.insert({
      name: "Quote Page",
      goal: "A page that shows a random quote",
      repos: [],
      stage: "build",
      status: "active",
      budget_usd_micro: 0,
      autonomy_level: 2,
      summary_cache: {},
      data_assets: [],
      settings: {},
      small_project_mode: false,
      active: true,
    })
  ).id;
  const starts: unknown[] = [];
  const kills: { scope: unknown; reason: string }[] = [];
  const provider = new FakeProvider({
    replies: opts.replies ?? [],
    clock: h.clock,
    latency: "none",
  });
  // The command loop and the chat as a daemon builds them; `restart` builds them again on the
  // same store (a restarted daemon: the pending cards are armed again from their rows).
  const build = async () => {
    const commands = new CommandLoop({
      store,
      clock: h.clock,
      ...(opts.registry ? { registry: opts.registry } : {}),
      ports: {
        startSession: async (req) => {
          starts.push(req);
          return { startId: `start-${starts.length}` };
        },
        kill: async (scope, reason) => {
          kills.push({ scope, reason });
          return { stoppedRuns: 1, killedProcesses: 0 };
        },
        ...opts.ports,
      },
    });
    await commands.start();
    const agent = new ConversationAgent({
      store,
      clock: h.clock,
      tokens: h.tokens,
      kill: h.kill,
      provider,
      pricing: flatPricing,
      billingSourceId: "bs",
      hooksDriver: new LoopAgentDriver({ hooks: h.hooks, kill: h.kill, clock: h.clock }),
      modelId: "fake-haiku",
      commands,
      ...opts.agentDeps,
    });
    return { commands, agent };
  };
  const { commands, agent } = await build();
  const w: World = {
    store,
    clock: h.clock,
    human,
    alice,
    quote,
    provider,
    commands,
    agent,
    starts,
    kills,
    restart: async () => {
      w.commands.stop();
      const next = await build();
      w.commands = next.commands;
      w.agent = next.agent;
    },
    chat: (line) =>
      w.agent.chat({
        humanId: human,
        agentId: alice,
        projectId: quote,
        projectTab: true,
        text: line,
        source: "text",
      }),
    toolResults: (i) =>
      (w.provider.calls[i]?.request.messages ?? [])
        .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
        .filter((b) => b.type === "tool_result")
        .map((b) => text([b]))
        .join("\n---\n"),
    last: (i) => text(w.provider.calls[i]?.request.messages.at(-1)?.content),
  };
  return w;
}

export async function task(
  w: World,
  title: string,
  over: Partial<Parameters<StateStore["task"]["insert"]>[0]> = {},
): Promise<TaskRow> {
  return w.store.task.insert({
    project_id: w.quote,
    milestone_id: null,
    title,
    outcome: `${title}.`,
    acceptance_criteria: [],
    risk_tier: 1,
    status: "ready",
    priority: 5,
    depends_on: [],
    budget_usd_micro: 0,
    specialist: null,
    reason: "",
    ...over,
  });
}
