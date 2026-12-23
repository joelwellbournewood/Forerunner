import { SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore, type TaskRow } from "@forerunner/state";
import { afterEach, describe, expect, it } from "vitest";
import {
  agentLines,
  agentMessages,
  agentMessagesBlock,
} from "../src/conversation/agent-messages.ts";

/**
 * ADR 0129 (D10-3): Chat brings an agent's answer back. What became of each message is read from
 * its own record: the conversation shows it after the turn it came in, and Chat's facts carry it,
 * so "did the coder see my note?" has one answer.
 */

const stores: StateStore[] = [];
afterEach(async () => {
  for (const s of stores.splice(0)) await s.close();
});

async function world() {
  const clock = new SimulatedClock("2026-03-02T09:00:00Z");
  const store = await openStore({ url: "sqlite::memory:", clock });
  stores.push(store);
  const human = (await store.human.insert({ name: "J", email: "j@example.test" })).id;
  const other = (await store.human.insert({ name: "K", email: "k@example.test" })).id;
  const project = (await store.project.insert({ name: "Shop" })).id;
  const task = (title: string, status: TaskRow["status"]) =>
    store.task.insert({ project_id: project, title, status });
  const say = async (t: TaskRow, text: string, by = human) => {
    clock.advance(60_000);
    return store.queue.enqueue({
      project_id: project,
      human_id: by,
      kind: "note",
      text: `About "${t.title}": ${text}`,
      task_id: t.id,
    });
  };
  return { clock, store, human, other, project, task, say };
}

describe("the person's messages to agents, as Chat shows and knows them", () => {
  it("each line comes after the turn that was the newest then; an answer stands for its reading", async () => {
    const w = await world();
    const page = await w.task("Contact page", "in_progress");
    const first = await w.say(page, "Use blue");
    const second = await w.say(page, "Keep it short");
    w.clock.advance(60_000);
    await w.store.queue.markRead([first.id, second.id]);
    w.clock.advance(60_000);
    await w.store.queue.setAnswer(first.id, "Blue it is.");
    // Another person's message on a shared project is theirs.
    await w.say(page, "Not yours", w.other);
    const messages = await agentMessages(w.store, { projectId: w.project, humanId: w.human });
    const turns = [
      { transcriptId: "a", at: "2026-03-02T09:00:30Z" },
      { transcriptId: "b", at: "2026-03-02T09:03:30.000Z" },
    ];
    expect(agentLines(messages, turns)).toEqual([
      {
        id: `read:${second.id}`,
        at: "2026-03-02T09:03:00.000Z",
        afterTurn: "a",
        kind: "read",
        taskId: page.id,
        title: "Contact page",
        text: 'The agent on "Contact page" read your message.',
      },
      {
        id: `answer:${first.id}`,
        at: "2026-03-02T09:04:00.000Z",
        afterTurn: "b",
        kind: "answer",
        taskId: page.id,
        title: "Contact page",
        text: "Blue it is.",
      },
    ]);
    // A page that shows only newer turns does not pull an old answer to its top.
    expect(agentLines(messages, [{ transcriptId: "z", at: "2026-03-02T10:00:00Z" }])).toEqual([]);
  });

  it("one no agent read before its task ended says so, and what to do", async () => {
    const w = await world();
    const page = await w.task("Contact page", "done");
    const m = await w.say(page, "Use blue");
    const messages = await agentMessages(w.store, { ids: [m.id] });
    expect(agentLines(messages, []).map((l) => [l.kind, l.text])).toEqual([
      [
        "missed",
        '"Contact page" was finished before the agent read this. Ask me to redo it with your message, or to add a task for it.',
      ],
    ]);
  });

  it("one taken back is gone from both", async () => {
    const w = await world();
    const m = await w.say(await w.task("Contact page", "ready"), "Use blue");
    await w.store.queue.dismiss(m.id, m.version);
    expect(await agentMessages(w.store, { projectId: w.project, humanId: w.human })).toEqual([]);
    expect(agentMessagesBlock([])).toBe("");
  });

  it("Chat's facts say what was sent, whether it was read, and the answer", async () => {
    const w = await world();
    const page = await w.task("Contact page", "in_progress");
    const read = await w.say(page, "Use blue");
    await w.say(page, "Keep it short");
    await w.say(await w.task("Old page", "done"), "Too late");
    await w.store.queue.markRead([read.id]);
    await w.store.queue.setAnswer(read.id, "Blue\nit is.");
    const messages = await agentMessages(w.store, { projectId: w.project, humanId: w.human });
    expect(agentMessagesBlock(messages, "Europe/Zurich")).toBe(
      [
        "# Your messages to agents",
        '- To the agent on "Contact page", sent 2 Mar 10:01: "Use blue". Read. The agent answered 2 Mar 10:03: "Blue it is.".',
        '- To the agent on "Contact page", sent 2 Mar 10:02: "Keep it short". Not read yet.',
        '- To the agent on "Old page", sent 2 Mar 10:03: "Too late". Never read: the task was finished first.',
      ].join("\n"),
    );
  });
});
