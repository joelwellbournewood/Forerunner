// @vitest-environment node
import { dirname } from "@forerunner/platform/paths";
import type { RuntimeApp } from "@forerunner/runtime/daemon/compose";
import { afterEach, describe, expect, it } from "vitest";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { composeWithRolePlayer } from "./real-daemon-harness.ts";

/**
 * fixup2 live-early (W8j-lce-factdates sweep): the Tasks row of a running task reads
 * "Running · Alice, 12 min", the minutes counted from `display.since`. Before, `since` was the
 * latest run's start, else the task row's `updated_at`: a task claimed before its run's row was
 * written counted from its row's last write, and every claim renewal, cost booking or edit set
 * that back to "just now"; a task whose latest run was an earlier attempt that had ended (a
 * failed try, the critic's review before a send-back) counted from that old run. The minutes
 * now count from the run in flight only (its `outcome` is "running"), and say nothing without
 * one.
 */
describe("a running task's time counts from its run in flight, never its row's last write", () => {
  let rt: RuntimeApp | undefined;
  const homes: string[] = [];
  afterEach(async () => {
    if (rt) {
      await settleSessions(rt);
      await rt.close();
    }
    rt = undefined;
    removeHomes(homes.splice(0));
  });

  it("GET /projects/:id/tasks: no since before the run starts or from an ended run; the run's start once it runs", async () => {
    const world = await composeWithRolePlayer({});
    rt = world.rt;
    homes.push(dirname(world.rt.dirs.data));
    const { client } = world;
    const store = world.rt.store;
    const agentId = (await client.agents())[0]?.id ?? "";
    expect(agentId).toBeTruthy();
    const project = await client.createProject({ name: "Times", goal: "A page" });
    const task = await client.createTask(project.id, {
      title: "Write the page",
      outcome: "index.html says hello",
      acceptanceCriteria: ["index.html exists"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
      specialist: "coder",
      riskTier: 1,
    });
    // A second task, claimed by this computer's session, no run of it written at all.
    const fresh = await client.createTask(project.id, {
      title: "Write the footer",
      outcome: "footer.html says bye",
      acceptanceCriteria: ["footer.html exists"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      budgetUsdMicro: 0,
      specialist: "coder",
      riskTier: 1,
    });
    // An earlier attempt: a session that ended, with its finished run of this task.
    const earlier = await store.session.insert({
      agent_id: agentId,
      project_id: project.id,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 1_000_000,
      step_cap: 10,
      spent_usd_micro: 0,
      steps: 1,
      status: "completed",
      ended_at: store.clock.nowIso(),
      summary: "",
      handoff: {},
      runner: "pc",
      device_id: world.rt.sessionDeviceId(),
      author_agent: agentId,
    } as never);
    const oldRun = await store.run.insert({
      session_id: earlier.id,
      task_id: task.id,
      specialist: "coder",
      model: "fake",
      outcome: "failed",
    } as never);
    // This computer's session claims the task; its run's row is not written yet.
    const claim = await store.task.claim(task.id, agentId, 30 * 60_000, undefined, {
      deviceId: world.rt.sessionDeviceId(),
    });
    expect(claim.ok).toBe(true);
    await store.task.renewClaim(
      task.id,
      agentId,
      30 * 60_000,
      undefined,
      world.rt.sessionDeviceId(),
    );
    const rowOf = async (id = task.id) => (await client.tasks(project.id)).find((t) => t.id === id);
    // The task with no run: its row's last write (the renewal) is not when it began.
    expect(
      (
        await store.task.claim(fresh.id, agentId, 30 * 60_000, undefined, {
          deviceId: world.rt.sessionDeviceId(),
        })
      ).ok,
    ).toBe(true);
    const renewed = await store.task.renewClaim(
      fresh.id,
      agentId,
      30 * 60_000,
      undefined,
      world.rt.sessionDeviceId(),
    );
    const notStarted = await rowOf(fresh.id);
    expect(notStarted?.display).toMatchObject({ key: "running", label: "Running" });
    expect(notStarted?.display?.since, `row written ${renewed.updated_at}`).toBeNull();
    const claimed = await rowOf();
    expect(claimed?.display).toMatchObject({ key: "running", label: "Running" });
    // Neither the ended attempt's start nor the row's last write (the renewal) is when it began.
    expect(claimed?.display?.since, `old run ${oldRun.created_at}`).toBeNull();

    // The run starts: the executor writes its row with outcome "running".
    const live = await store.run.insert({
      session_id: earlier.id,
      task_id: task.id,
      specialist: "coder",
      model: "fake",
      outcome: "running",
    } as never);
    // A later write to the task row (a cost booked mid-run) moves nothing.
    await store.task.addCost(task.id, 1_000);
    const running = await rowOf();
    expect(running?.display).toMatchObject({ key: "running", label: "Running" });
    expect(running?.display?.since).toBe(live.created_at);
  }, 60_000);
});
