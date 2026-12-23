// @vitest-environment node
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join } from "@forerunner/platform";
import { afterAll, describe, expect, it } from "vitest";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { mapLayout, nowWords, storyOf } from "../src/lib/timeline-map.ts";
import { composeWithRolePlayer } from "./real-daemon-harness.ts";

/**
 * The UI's own client against the real daemon (U-008 in docs/status/UPDATE-LOG.md).
 *
 * Here: the Timeline tab's list (ADR 0129, W3b) against the records and against what the other
 * tabs say of the same work.
 */
describe("the Timeline tab reads what happened (W3b)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("a project from its first task to a finished session: states, money and story are the records' own", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-timeline-"));
    homes.push(home);
    const env = { FORERUNNER_HOME: home };
    const { rt, client } = await composeWithRolePlayer(
      {},
      {
        env,
        dirs: appDirs({ env }),
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        tryIt: false,
      },
    );
    try {
      const project = await client.createProject({ name: "Bookshop", goal: "Pages" });
      const other = await client.createProject({ name: "Bakery", goal: "Pages" });
      // Nothing yet: an empty map, no invented stage.
      expect(await client.timeline(project.id)).toMatchObject({
        projectName: "Bookshop",
        tasks: [],
        stages: [],
        spentUsdMicro: 0,
        wholeSince: null,
      });
      const add = (projectId: string, page: string, dependsOn: string[] = []) =>
        client.createTask(projectId, {
          title: `${page} page in ${page.toLowerCase()}.html`,
          outcome: `${page.toLowerCase()}.html is there`,
          acceptanceCriteria: [`${page.toLowerCase()}.html exists`],
          priority: "medium",
          status: "ready",
          dependsOn,
          budgetUsdMicro: 0,
          specialist: "coder",
          riskTier: 1,
        });
      const contact = await add(project.id, "Contact");
      const prices = await add(project.id, "Prices", [contact.id]);
      const bread = await add(other.id, "Bread");

      // Before the first Start: an order, no date and no bar.
      const planned = await client.timeline(project.id);
      expect(planned.tasks.map((t) => [t.id, t.order, t.spans])).toEqual([
        [contact.id, 1, []],
        [prices.id, 2, []],
      ]);
      expect(planned.stages).toEqual([
        {
          id: null,
          name: "All work",
          targetDate: null,
          closed: false,
          done: 0,
          total: 2,
          costUsdMicro: 0,
        },
      ]);

      const started = await client.startSession({
        agentId: rt.agent.id,
        projectId: project.id,
        budgetUsdMicro: 2_000_000,
      });
      expect(started.result, JSON.stringify(started)).toBe("started");
      await settleSessions(rt);

      const view = await client.timeline(project.id);
      const rows = await client.tasks(project.id, { limit: 100 });
      // The Tasks tab's own words, for every task and no other project's.
      expect(view.tasks.map((t) => [t.id, t.status]).sort()).toEqual(
        rows.map((t) => [t.id, t.display?.label]).sort(),
      );
      expect(view.entries.some((e) => e.taskId === bread.id || /Bread/.test(e.text))).toBe(false);
      expect(view.stages[0]).toMatchObject({ done: 2, total: 2 });

      // The money: the session's is the session page's, the whole is the Costs tab's.
      const sessions = await client.sessions({ projectId: project.id });
      const money = storyOf(view, { filter: "money" });
      expect(money.map((e) => [e.sessionId, e.costUsdMicro])).toEqual(
        sessions.map((s) => [s.id, s.spent.usdMicro]),
      );
      expect(view.spentUsdMicro).toBe(
        (await client.costs({ projectId: project.id })).totals.usdMicro,
      );
      expect(view.spentUsdMicro).toBeGreaterThan(0);

      // Each try and each review in the story is a record of the task, and none is missing.
      for (const id of [contact.id, prices.id]) {
        const detail = await client.task(id);
        const said = storyOf(view, { filter: "all", taskId: id }).map((e) => e.id);
        const tries = (detail.runs ?? [])
          .filter((r) => r.kind === "work")
          .map((r) => `run:${r.id}`);
        expect(tries.length).toBeGreaterThan(0);
        expect(said).toEqual(expect.arrayContaining(tries));
        expect(said.filter((s) => s.startsWith("run:"))).toHaveLength(tries.length);
        expect(said.filter((s) => s.startsWith("review:"))).toHaveLength(
          await rt.store.review.count({ task_id: id }),
        );
        // What the entries cost is what the row says the task cost, its reviews included.
        const paid = storyOf(view, { filter: "all", taskId: id });
        expect(paid.reduce((n, e) => n + e.costUsdMicro, 0)).toBe(
          view.tasks.find((t) => t.id === id)?.costUsdMicro,
        );
        // Every bar on the map has room, left of Now.
        const map = mapLayout(view, "all");
        const task = view.tasks.find((t) => t.id === id);
        if (!task) throw new Error("the task is not on the map");
        const bars = map.bars(task);
        expect(bars.length).toBe(task.spans.length);
        for (const b of bars) {
          expect(b.left).toBeGreaterThanOrEqual(0);
          expect(b.left + b.width).toBeLessThanOrEqual(map.now + 0.001);
        }
      }
      expect(nowWords(view)).toEqual({ running: null, waits: null });
      // Newest first, and nothing lies in the future.
      const at = view.entries.map((e) => e.at);
      expect([...at].sort().reverse()).toEqual(at);
      expect((at[0] ?? "") <= view.now).toBe(true);

      // A stage taken off the plan and put back: both in the story, the stage gone and back.
      const stage = await rt.store.milestone.insert({
        project_id: project.id,
        name: "Go online",
        success_criteria: [],
        order_index: 1,
        reason: "planned",
        author_human: rt.human.id,
      } as never);
      const names = async () => (await client.timeline(project.id)).stages.map((s) => s.name);
      expect(await names()).toEqual(["Go online", "Other work"]);
      const off = await client.changeMilestone(stage.id, {
        version: stage.version,
        reason: "later",
        status: "cancelled",
      });
      expect(await names()).toEqual(["All work"]);
      await client.changeMilestone(stage.id, {
        version: off.version,
        reason: "now",
        status: "planned",
      });
      expect(await names()).toEqual(["Go online", "Other work"]);
      const changed = storyOf(await client.timeline(project.id), { filter: "all" });
      expect(changed.slice(0, 2).map((e) => [e.text, e.who])).toEqual([
        ['Put the stage "Go online" back on the plan', "you"],
        ['Took the stage "Go online" off the plan', "you"],
      ]);
      expect(changed.slice(0, 2).map((e) => e.stageId)).toEqual([stage.id, stage.id]);

      await expect(client.timeline("nope")).rejects.toMatchObject({ status: 404 });
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});
