import { describe, expect, it } from "vitest";
import type { ExecuteResult } from "../src/index.ts";
import { world } from "./helpers.ts";

/**
 * fixup-w8h-github-work-rest, wave 8 (W8f-left-2, review blocking 1 and 2): `task.mark_done`
 * closes a task only while the runtime's port says another Forerunner's merged pull request did
 * its work, with the port's words, logged with one Undo that puts the task back as it was; its
 * card is in words (never the request's ids). The Redo of a done task tells the port `redone`.
 */
function done(r: ExecuteResult): Extract<ExecuteResult, { status: "done" }> {
  if (r.status !== "done") throw new Error(`expected done, got ${r.status}: ${JSON.stringify(r)}`);
  return r;
}
const tap = (humanId: string) => ({
  kind: "tap" as const,
  by: { kind: "human" as const, id: humanId },
});

describe("fixup-w8h-github-work-rest, wave 8: task.mark_done and the Redo record (W8f-left-2)", () => {
  const TITLE = "Write the about page in about.md";
  const WORDS = {
    reason: "Done in bob's merged pull request #7; you marked it done.",
    sentence: `Marked "${TITLE}" done: bob's merged pull request #7 did its work.`,
    undone: `Undone: "${TITLE}" is open again; bob's merged pull request #7 did its work, so no Start runs it.`,
  };

  it("closes the held task with the port's words and logs it with an Undo that puts it back as it was; refused in words while the port says no; the card names the task", async () => {
    const w = await world();
    const task = await w.store.task.insert({
      project_id: w.pharma.id,
      title: TITLE,
      outcome: `${TITLE} is done`,
      status: "ready",
      reason: "created",
    } as never);
    let held = false;
    const ports = { ...w.ports, doneElsewhere: async () => (held ? WORDS : null) };
    const ctx = { ...w.ctx({ source: "ui" }), ports };
    const refused = await w.executor.execute({
      name: "task.mark_done",
      params: { task: task.id },
      ctx,
      confirmation: tap(w.human.id),
    });
    expect(refused.status).toBe("refused");
    expect((refused as { reason?: string }).reason).toBe(
      `"${TITLE}" is not done in a merged pull request now: Mark done is not offered for it.`,
    );
    expect((await w.store.task.mustGet(task.id)).status).toBe("ready");
    held = true;
    const card = await w.executor.plan({ name: "task.mark_done", params: { task: task.id } }, ctx);
    expect({
      what: card.what,
      old: card.oldValue,
      now: card.newValue,
      sentence: card.sentence,
    }).toEqual({
      what: `the task "${TITLE}"`,
      old: "ready",
      now: "done",
      sentence: WORDS.sentence,
    });
    const r = done(
      await w.executor.execute({
        name: "task.mark_done",
        params: { task: task.id },
        ctx,
        confirmation: tap(w.human.id),
      }),
    );
    expect(r.sentence).toContain(WORDS.sentence);
    const closed = await w.store.task.mustGet(task.id);
    expect({ status: closed.status, reason: closed.reason, by: closed.author_human }).toEqual({
      status: "done",
      reason: WORDS.reason,
      by: w.human.id,
    });
    const undone = done(await w.executor.undo(r.changeLogId ?? "", ctx));
    expect(undone.sentence).toContain(WORDS.undone);
    const back = await w.store.task.mustGet(task.id);
    expect({ status: back.status, reason: back.reason }).toEqual({
      status: "ready",
      reason: "created",
    });
    await w.store.close();
  });

  it("the Redo of a done task tells the port `redone`; a Reopen of a cancelled one does not", async () => {
    const w = await world();
    const redone: string[] = [];
    const ports = { ...w.ports, redone: (t: { id: string }) => void redone.push(t.id) };
    const ctx = { ...w.ctx({ source: "ui" }), ports };
    const finished = await w.store.task.insert({
      project_id: w.pharma.id,
      title: "Write the faq in faq.md",
      status: "done",
      reason: "accepted",
    } as never);
    const dropped = await w.store.task.insert({
      project_id: w.pharma.id,
      title: "Write the news in news.md",
      status: "cancelled",
      reason: "Cancelled by you",
    } as never);
    for (const t of [finished, dropped])
      done(
        await w.executor.execute({
          name: "task.reopen",
          params: { task: t.id },
          ctx,
          confirmation: tap(w.human.id),
        }),
      );
    expect(redone).toEqual([finished.id]);
    await w.store.close();
  });
});
