import { expect, it } from "vitest";
import { world } from "./helpers.ts";

/** W7: a suggestion to change a task that was just cancelled stayed in the Inbox. */
it("cancelling a task closes the suggestion that is only about it, and leaves one about other tasks too", async () => {
  const w = await world();
  const seed = (title: string) =>
    w.store.task.insert({
      project_id: w.pharma.id,
      title,
      outcome: `${title} is done`,
      acceptance_criteria: ["it works"],
      risk_tier: 1,
      status: "ready",
      priority: 5,
      reason: "planned",
      author_agent: w.agent.id,
    } as never);
  const [style, menu] = [await seed("Style the page"), await seed("Write the menu")];
  const change = (id: string) => ({
    line: "Edit it",
    calls: [{ name: "task.edit", params: { task: id, title: "Other words" } }],
  });
  const suggest = async (ids: string[]) =>
    (
      await w.store.humanRequest.insert({
        human_id: w.human.id,
        project_id: w.pharma.id,
        kind: "decision",
        why: "The list changed",
        steps: [],
        options: ["Make these changes", "Keep the tasks"],
        blocking: false,
        risk: "low",
        change_card: { key: "task_proposal", changes: ids.map(change) },
      } as never)
    ).id;
  const only = await suggest([style.id]);
  const both = await suggest([style.id, menu.id]);
  const asked = await w.executor.execute({
    name: "task.transition",
    params: { task: style.id, to: "cancelled" },
    ctx: w.ctx({ source: "ui" }),
  });
  if (asked.status !== "pending") throw new Error(JSON.stringify(asked));
  await w.executor.confirmByText(asked.pendingId, "yes", w.ctx().actor);
  expect((await w.store.humanRequest.mustGet(only)).status).toBe("withdrawn");
  expect((await w.store.humanRequest.mustGet(both)).status).toBe("open");
  await w.store.close();
});
