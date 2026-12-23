import { describe, expect, it } from "vitest";
import { sessionLines } from "../src/conversation/session-lines.ts";
import { recoverInterruptedSessions } from "../src/session/recovery.ts";
import { setup, task, type World } from "./chat-world.ts";

/**
 * What Chat says of a session the person started from it, once it has ended (ADR 0129): before,
 * the conversation showed "Started a session" and never another word of it.
 */

const started = (w: World, over: Record<string, unknown> = {}) =>
  w.store.session.insert({
    agent_id: w.alice,
    project_id: w.quote,
    trigger: "manual",
    plan: {},
    budget_cap_usd_micro: 2_000_000,
    step_cap: 100,
    started_at: w.clock.nowIso(),
    status: "running",
    runner: "pc",
    ...over,
  } as never);

describe("the end of a session started in Chat", () => {
  it("is told where it ended, on one line, with what it spends now; one that works says nothing", async () => {
    const w = await setup();
    const turns = [{ transcriptId: "t-1", at: w.clock.nowIso() }];
    const s = await started(w);
    const running = await started(w);
    expect(await sessionLines(w.store, [s.id, running.id], turns)).toEqual([]);
    await w.clock.advance(60_000);
    const at = w.clock.nowIso();
    await w.store.session.setStatus(s.id, s.version, "completed", {
      summary: 'Did 1 task: "Write the FAQ".\nWaiting for you: 1 answer in the Inbox.\n$0.30.',
      handoff: { outcome: { done: [], failed: [], needsYou: [], spentUsdMicro: 300_000 } },
      now: at,
    } as never);
    // Its review was booked after its end.
    await w.store.costLedger.record({
      human_id: w.human,
      agent_id: w.alice,
      project_id: w.quote,
      session_id: s.id,
      kind: "api",
      usd_micro: 420_000,
      model: "fake-sonnet",
    } as never);
    await w.clock.advance(60_000);
    turns.push({ transcriptId: "t-2", at: w.clock.nowIso() });
    // Named twice (a start and its answer), told once.
    expect(await sessionLines(w.store, [s.id, s.id, running.id], turns)).toEqual([
      {
        id: `session:${s.id}`,
        at,
        afterTurn: "t-1",
        sessionId: s.id,
        text: 'The session you started here has ended. Did 1 task: "Write the FAQ". Waiting for you: 1 answer in the Inbox. $0.42.',
      },
    ]);
    // The turn it was started from is not among the ones shown.
    expect((await sessionLines(w.store, [s.id], turns.slice(1)))[0]?.afterTurn).toBeNull();
    await w.store.close();
  });

  it("one that Forerunner's close cut says so once it runs again, with the task that is ready again", async () => {
    const w = await setup();
    const t = await task(w, "Write the FAQ");
    const s = await started(w);
    expect((await w.store.task.claim(t.id, w.alice, 60_000, w.clock.now())).ok).toBe(true);
    await w.clock.advance(3 * 3_600_000);
    await recoverInterruptedSessions({
      store: w.store,
      clock: w.clock,
      agentIds: [w.alice],
      humanId: w.human,
      principalId: w.alice,
    });
    const [line] = await sessionLines(w.store, [s.id], []);
    expect(line?.text).toBe(
      'The session you started here has ended. Interrupted: Forerunner closed while this session ran. "Write the FAQ" is ready again.',
    );
    await w.store.close();
  });
});
