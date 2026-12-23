import { describe, expect, it } from "vitest";
import { LoopAgentDriver, wrapUpText } from "../src/agent/loop.ts";
import { type QueryLike, SdkAgentDriver } from "../src/agent/sdk.ts";
import type { ChatMessage } from "../src/provider/types.ts";
import { budget, flatPricing, harness, issue, registry, ScriptedProvider } from "./helpers.ts";

/**
 * ADR 0129 (D10): the person can tell a working agent something. A run asks for what was said
 * since its last step (`hear`) and passes it on at its next one: on the loop driver as a text
 * block after the last tool results, on the Agent SDK path as PostToolUse's additional context.
 * A run about to hand its work in asks once more, so a message sent in its last step is not
 * missed. Before, a message waited for the next session, which a finished task never has.
 */

const MESSAGE = "The person sent you this: use the blue of the logo.";
const LATE = "The person sent you this before you handed in: add the phone number.";

/** Gives each text once, at the step it is due; records when it was asked. */
function hears(texts: { step?: number; atEnd?: boolean; text: string }[]) {
  const asked: boolean[] = [];
  const left = [...texts];
  return {
    asked,
    hear: async ({ atEnd }: { atEnd: boolean }): Promise<string | null> => {
      asked.push(atEnd);
      const i = left.findIndex((t) =>
        t.atEnd ? atEnd : asked.filter((a) => !a).length >= (t.step ?? 1),
      );
      return i < 0 ? null : (left.splice(i, 1)[0]?.text ?? null);
    },
  };
}

const texts = (m: ChatMessage | undefined) =>
  Array.isArray(m?.content)
    ? m.content.flatMap((b) => (b.type === "text" ? [b.text] : []))
    : [m?.content as string];

describe("the loop driver hears the person while it works", () => {
  const echo = { text: "", tools: [{ name: "echo", input: { text: "part" } }] };
  function run(
    replies: { text: string; tools?: { name: string; input: unknown }[] }[],
    heard: ReturnType<typeof hears>,
    opts: { capUsdMicro?: number; inputTokens?: number; maxTurns?: number } = {},
  ) {
    const h = harness();
    const provider = new ScriptedProvider(
      replies.map((r) => ({
        ...r,
        usage: { input_tokens: opts.inputTokens ?? 100, output_tokens: 10 },
      })) as never,
      h.clock,
    );
    return {
      provider,
      result: new LoopAgentDriver({ hooks: h.hooks, kill: h.kill, clock: h.clock }).run({
        token: issue(h, { budgetUsdMicro: opts.capUsdMicro ?? 10_000_000 }),
        budget: budget("sess-1", 50_000_000, h.clock),
        provider,
        model: "fake-haiku",
        billingSourceId: "bs",
        system: "You are a test agent.",
        messages: [{ role: "user", content: "do the parts" }],
        tools: registry(),
        pricing: flatPricing,
        timeoutMs: 60_000,
        maxTokensPerCall: 1_000,
        ...(opts.maxTurns ? { maxTurns: opts.maxTurns } : {}),
        wrapUp: wrapUpText,
        hear: heard.hear,
      }),
    };
  }

  it("a message goes after the tool results of the step before, in the next request, once", async () => {
    const heard = hears([{ step: 1, text: MESSAGE }]);
    const { provider, result } = run([echo, echo, { text: "The report." }], heard);
    const res = await result;
    expect([res.outcome, res.finalText]).toEqual(["completed", "The report."]);
    // Never on the first call: the brief says what was left before it.
    expect(JSON.stringify(provider.calls[0]?.messages)).not.toContain(MESSAGE);
    const last = provider.calls[1]?.messages.at(-1);
    expect(last?.role).toBe("user");
    const blocks = Array.isArray(last?.content) ? last.content : [];
    expect(blocks.map((b) => b.type)).toEqual(["tool_result", "text"]);
    expect(texts(last)).toEqual([MESSAGE]);
    const all = JSON.stringify(provider.calls.at(-1)?.messages);
    expect(all.split(MESSAGE)).toHaveLength(2);
  });

  it("asks once more before it hands in, and goes on with what it hears", async () => {
    const heard = hears([{ atEnd: true, text: LATE }]);
    const { provider, result } = run(
      [echo, { text: "The first report." }, { text: "The report, with the phone number." }],
      heard,
    );
    const res = await result;
    expect([res.outcome, res.finalText]).toEqual([
      "completed",
      "The report, with the phone number.",
    ]);
    expect(provider.calls).toHaveLength(3);
    const sent = provider.calls[2]?.messages ?? [];
    expect(sent.at(-2)?.role).toBe("assistant");
    expect(texts(sent.at(-1))).toEqual([LATE]);
    expect(heard.asked.at(-1)).toBe(true);
  });

  it("a run told to wrap up hears nothing more: its money left is for handing in", async () => {
    // Each step costs about 5,000 micro-USD of a 30,000 cap; the message comes after the line.
    const heard = hears([
      { step: 99, text: MESSAGE },
      { atEnd: true, text: LATE },
    ]);
    const { provider, result } = run(
      [echo, echo, echo, echo, echo, { text: "Where I stopped: two parts." }],
      heard,
      { capUsdMicro: 30_000, inputTokens: 5_000 },
    );
    const res = await result;
    expect([res.outcome, res.wrapUpSent]).toEqual(["completed", true]);
    expect(heard.asked).not.toContain(true);
    expect(JSON.stringify(provider.calls.at(-1)?.messages)).not.toContain(LATE);
  });

  it("a run at its last allowed step hands in what it has", async () => {
    const heard = hears([{ atEnd: true, text: LATE }]);
    const { result } = run([echo, { text: "The report." }], heard, { maxTurns: 2 });
    const res = await result;
    expect([res.outcome, res.finalText]).toEqual(["completed", "The report."]);
    expect(heard.asked).not.toContain(true);
  });
});

describe("the Agent SDK path hears the person while it works", () => {
  type Hook = (i: Record<string, unknown>) => Promise<{
    hookSpecificOutput?: { hookEventName?: string; additionalContext?: string };
  }>;
  type Hooks = Record<"PostToolUse" | "Stop", { hooks: Hook[] }[]>;

  async function run(
    heard: ReturnType<typeof hears>,
    script: (h: {
      tool: (extra?: object) => ReturnType<Hook>;
      stop: () => ReturnType<Hook>;
    }) => Promise<void>,
  ) {
    const h = harness();
    const q: QueryLike = ({ options }) => {
      const hooks = (options as { hooks: Hooks }).hooks;
      const call = (on: keyof Hooks, input: Record<string, unknown>) => {
        const hook = hooks[on][0]?.hooks[0];
        if (!hook) throw new Error(`no ${on} hook`);
        return hook(input);
      };
      return (async function* () {
        await script({
          tool: (extra = {}) =>
            call("PostToolUse", {
              tool_name: "mcp__forerunner__echo",
              tool_input: { text: "x" },
              tool_use_id: "t1",
              tool_response: "ok",
              ...extra,
            }),
          stop: () => call("Stop", { hook_event_name: "Stop" }),
        });
        yield {
          type: "result",
          subtype: "success",
          is_error: false,
          result: "The report.",
          total_cost_usd: 0,
        };
      })();
    };
    return new SdkAgentDriver({
      hooks: h.hooks,
      kill: h.kill,
      clock: h.clock,
      queryImpl: q,
    }).run({
      token: issue(h, { allowedTools: ["echo"], budgetUsdMicro: 1_000_000 }),
      budget: budget("sess-1", 50_000_000, h.clock),
      billingSourceId: "bs",
      credential: { kind: "oauth_token", value: "oat-value" },
      model: "claude-sonnet-5-5",
      systemPrompt: "sys",
      prompt: "p",
      cwd: process.cwd(),
      tools: registry(),
      pricing: flatPricing,
      timeoutMs: 60_000,
      wrapUp: wrapUpText,
      hear: heard.hear,
    });
  }

  it("a message is the next tool result's additional context, once; a helper's own steps never take it", async () => {
    const heard = hears([{ step: 1, text: MESSAGE }]);
    const got: (string | undefined)[] = [];
    const res = await run(heard, async ({ tool }) => {
      // A step of one of Claude Code's own subagents: the message is for the agent itself.
      got.push((await tool({ agent_id: "sub-1" })).hookSpecificOutput?.additionalContext);
      got.push((await tool()).hookSpecificOutput?.additionalContext);
      got.push((await tool()).hookSpecificOutput?.additionalContext);
    });
    expect(res.outcome).toBe("completed");
    expect(got).toEqual([undefined, MESSAGE, undefined]);
  });

  it("asks once more when it stops, and goes on with what it hears", async () => {
    const heard = hears([{ atEnd: true, text: LATE }]);
    const got: unknown[] = [];
    await run(heard, async ({ tool, stop }) => {
      await tool();
      got.push(await stop(), await stop());
    });
    expect(got).toEqual([
      { hookSpecificOutput: { hookEventName: "Stop", additionalContext: LATE } },
      {},
    ]);
  });
});
