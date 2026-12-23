import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "@forerunner/platform/paths";
import { afterAll, describe, expect, it } from "vitest";
import { ModelCallLog } from "../../../testenv/src/bench/call-log.ts";
import { benchOptionsFromEnv, createRolePlayer } from "../../../testenv/src/bench/role-player.ts";

/**
 * l4-chat-final, run L4 (L4h-left-1): a "tool:" line is the stand-in's own call, whatever words
 * its input holds; and FORERUNNER_BENCH_CHAT_NOTE adds the note the model makes up.
 */
describe("l4-chat-final, run L4: the stand-in's chat tool lines (L4h-left-1)", () => {
  const tools = [
    {
      name: "task_create",
      description: "Add a task.",
      input_schema: { type: "object", properties: { title: { type: "string" } } },
    },
    {
      name: "task_pause",
      description: "Pause a task.",
      input_schema: {
        type: "object",
        properties: { task: { type: "string" }, note: { type: "string" } },
      },
    },
  ];
  const chatRequest = (line: string) => ({
    model: "fake",
    system: "You are the conversation agent.",
    messages: [{ role: "user" as const, content: line }],
    tools,
    origin: { label: "conversation" },
  });

  const dir = mkdtempSync(join(tmpdir(), "fr-chat-final-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("a tool line calls the tool it names; the made-up note goes on a call that takes one", async () => {
    const log = new ModelCallLog({ file: join(dir, "model-calls.jsonl") });
    const calls = (r: { content: { type: string; name?: string; input?: unknown }[] }) =>
      r.content.filter((b) => b.type === "tool_use").map((b) => ({ name: b.name, input: b.input }));
    const plain = createRolePlayer(benchOptionsFromEnv({ FORERUNNER_BENCH_DELAY_MS: "0" }, log));
    const r = await plain.complete(
      chatRequest('tool: task_create {"title": "Write the review.md summary"}') as never,
    );
    expect(calls(r as never).map((c) => c.name)).toEqual(["task_create"]);
    const noting = createRolePlayer(
      benchOptionsFromEnv(
        {
          FORERUNNER_BENCH_DELAY_MS: "0",
          FORERUNNER_BENCH_CHAT_NOTE: "Put on hold by the person.",
        },
        log,
      ),
    );
    const pause = await noting.complete(
      chatRequest('tool: task_pause {"task": "Write the FAQ"}') as never,
    );
    expect(calls(pause as never)[0]?.input).toEqual({
      task: "Write the FAQ",
      note: "Put on hold by the person.",
    });
    const create = await noting.complete(
      chatRequest('tool: task_create {"title": "Write the FAQ"}') as never,
    );
    expect(calls(create as never)[0]?.input).toEqual({ title: "Write the FAQ" });
  });
});
