// @vitest-environment node
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join } from "@forerunner/platform";
import { INTERRUPTED_STOP_REASON } from "@forerunner/runtime/session/recovery";
import { afterAll, describe, expect, it } from "vitest";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import type { DaemonClient } from "../src/api/client.ts";
import { composeWithRolePlayer, eventually } from "./real-daemon-harness.ts";

/**
 * The UI's own client against the real daemon (U-008 in docs/status/UPDATE-LOG.md).
 *
 * Here: every "Continue" goes on with the session it names, on what that has left (ADR 0131; the
 * walk through the app of 2026-12-23).
 */
describe("Continue goes on with the session it names (ADR 0131, the walk of 2026-12-23)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  const compose = () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-continue-"));
    homes.push(home);
    const env = { FORERUNNER_HOME: home };
    return composeWithRolePlayer(
      {},
      {
        env,
        dirs: appDirs({ env }),
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        tryIt: false,
      },
    );
  };

  const addPage = (client: DaemonClient, projectId: string, page: string, budgetUsdMicro = 0) =>
    client.createTask(projectId, {
      title: `${page} page in ${page.toLowerCase()}.html`,
      outcome: `${page.toLowerCase()}.html is there`,
      acceptanceCriteria: [`${page.toLowerCase()}.html exists`],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro,
      specialist: "coder",
      riskTier: 1,
    });

  it("a session a crash cut: Home, the Start window and the Start name what it left; an amount the person types counts", async () => {
    const { rt, client } = await compose();
    try {
      const project = await client.createProject({ name: "Garden club", goal: "Pages" });
      const contact = await addPage(client, project.id, "Contact");
      await addPage(client, project.id, "Prices");
      // What a crash leaves: $0.02 and a bit spent of $0.59, and one of the two tasks promised.
      const cut = await rt.store.session.insert({
        agent_id: rt.agent.id,
        project_id: project.id,
        trigger: "manual",
        status: "stopped",
        started_at: new Date(Date.now() - 60_000).toISOString(),
        ended_at: new Date(Date.now() - 1_000).toISOString(),
        budget_cap_usd_micro: 590_000,
        reason: "planned",
        author_agent: rt.agent.id,
        plan: { promise: { taskIds: [contact.id] } },
        handoff: { stop_reason: INTERRUPTED_STOP_REASON, released: [contact.id] },
      } as never);
      await rt.store.costLedger.record({
        occurred_at: new Date(Date.now() - 30_000).toISOString(),
        human_id: rt.human.id,
        agent_id: rt.agent.id,
        project_id: project.id,
        session_id: cut.id,
        kind: "api",
        usd_micro: 23_400,
        model: "stand-in",
        tokens_in: 0,
        tokens_out: 0,
        cache_read_tokens: 0,
        cache_write_tokens: 0,
      });

      const left = { usdMicro: 566_600 };
      expect(
        (await client.projects()).find((p) => p.id === project.id)?.statusLine?.action,
      ).toEqual({
        kind: "start",
        label: "Continue",
        to: null,
        continues: { sessionId: cut.id, budgetLeft: left },
      });
      // The Start window plans what that session had left to do, on what it had left.
      const asked = await client.startCheck(project.id, { continues: cut.id });
      expect(asked.sessionBudget).toEqual(left);
      expect(asked.runnable.map((t) => t.title)).toEqual(["Contact page in contact.html"]);
      expect(asked.ready).toBe(1);

      const started = await client.startSession({
        agentId: rt.agent.id,
        projectId: project.id,
        continues: cut.id,
        budgetUsdMicro: 300_000,
      });
      expect(started.result, JSON.stringify(started)).toBe("started");
      expect(started.session?.budgetCap).toEqual({ usdMicro: 300_000 });
      await settleSessions(rt);
      expect((await client.task(contact.id)).task.status).toBe("done");
      // It went on with that session: Home's Continue names it no more.
      expect(
        (await client.projects()).find((p) => p.id === project.id)?.statusLine?.action?.continues,
      ).toBeUndefined();
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  it("a task paused at its budget: Continue goes on with that session's own work on what it had left and the amount on the button; other ready work waits for a Start", async () => {
    const { rt, client } = await compose();
    try {
      const me = await client.me();
      const project = await client.createProject({ name: "Budget card", goal: "Pages" });
      const contact = await addPage(client, project.id, "Contact", 10_000);
      // Earlier runs spent its budget: the run stops before it calls the model.
      await rt.store.task.patch(contact.id, {
        actual_cost_usd_micro: 10_000,
        est_cost_usd_micro: 80_000,
      });
      const first = await client.startSession({
        agentId: rt.agent.id,
        projectId: project.id,
        budgetUsdMicro: 1_000_000,
      });
      await settleSessions(rt);
      const paused = await client.session(first.session?.id ?? "");
      const prices = await addPage(client, project.id, "Prices");
      const card = (await client.inbox(me.id)).requests.find((r) => r.taskId === contact.id);
      expect(card?.choices?.[0]).toMatchObject({
        label: "Continue ($0.13 more)",
        explain:
          "Adds $0.13 to its budget and goes on with the session it paused in, on what that had left.",
      });
      await client.answerRequest(card?.id ?? "", {
        version: card?.version ?? 0,
        answer: "Continue ($0.13 more)",
      });
      await eventually(
        async () => (await client.task(contact.id)).task.status === "done",
        "the paused task to be done",
        async () => (await client.task(contact.id)).task.status,
        20_000,
      );
      await settleSessions(rt);
      const sessions = await client.sessions({ projectId: project.id });
      expect(sessions).toHaveLength(2);
      const next = sessions.find((s) => s.id !== paused.id);
      expect(next?.budgetCap.usdMicro).toBe(
        paused.budgetCap.usdMicro - paused.spent.usdMicro + 130_000,
      );
      expect((await client.task(prices.id)).task.status).toBe("ready");
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});
