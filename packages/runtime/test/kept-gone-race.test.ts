import { SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore, type TaskRow } from "@forerunner/state";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PR_KEPT_GONE_REASON, PR_WAITS_REASON } from "../src/session/github-wait.ts";
import { forgetGoneKeptWork } from "../src/session/review-pending.ts";
import { type SeededWorld, seedWorld } from "./context-helpers.ts";

/**
 * w8i-redo-minor-b, wave 8 (W8h-st2-race): the gone sweep (`forgetGoneKeptWork`, behind
 * `RuntimeApp.forgetGoneKeptWork`: the start check, the Tasks list and the Overview) marks an
 * accepted task whose kept work is gone from this computer, and never a task whose pull request
 * a session opened meanwhile. A session opening it writes `pr_url` and its reason in one write,
 * after its hold is gone, so the sweep's reads can find the hold gone and the reason still
 * waiting, and the session's write can land before the sweep's. Before, the sweep wrote
 * `PR_KEPT_GONE_REASON` after its own read whatever happened since, so the task read "its work
 * is gone" beside an open pull request. Now the write is conditional: done, still waiting, no
 * pull request.
 */
describe("w8i-redo-minor-b, wave 8: the gone sweep never overwrites a pull request opened meanwhile (W8h-st2-race)", () => {
  let store: StateStore;
  let w: SeededWorld;
  const OPENED = "accepted; its pull request opened once GitHub answered";
  const URL = "https://github.com/o/sample/pull/7";

  beforeEach(async () => {
    store = await openStore({
      url: "sqlite::memory:",
      clock: new SimulatedClock("2026-12-03T07:00:00Z"),
    });
    w = await seedWorld(store, {}, { session: false });
  });
  afterEach(async () => {
    await store.close();
  });

  const kept = (): Promise<TaskRow> =>
    store.task.insert({
      project_id: w.project,
      title: "Write the offline note in offline.md",
      outcome: "offline.md says what to do offline",
      acceptance_criteria: ["works"],
      risk_tier: 1,
      status: "done",
      priority: 5,
      est_cost_usd_micro: 100_000,
      reason: PR_WAITS_REASON,
    });
  const goneHere = { keepsWorkFor: () => false, deviceId: null };

  /**
   * The store as the sweep sees it, with the session's write landing at `at`: right before the
   * sweep's own write to the task (after every read it made), or right after its running check.
   */
  function racing(at: "write" | "session.list", task: TaskRow): StateStore {
    let landed = false;
    const land = async () => {
      if (landed) return;
      landed = true;
      await store.task.patch(task.id, { pr_url: URL, reason: OPENED });
    };
    const taskRepo = new Proxy(store.task, {
      get(target, prop, receiver) {
        const v = Reflect.get(target, prop, receiver);
        if ((prop === "patch" || prop === "update" || prop === "updateWhere") && at === "write")
          return async (...args: unknown[]) => {
            await land();
            return (v as (...a: unknown[]) => unknown).apply(target, args);
          };
        return typeof v === "function" ? v.bind(target) : v;
      },
    });
    const sessionRepo = new Proxy(store.session, {
      get(target, prop, receiver) {
        const v = Reflect.get(target, prop, receiver);
        if (prop === "list" && at === "session.list")
          return async (...args: Parameters<typeof target.list>) => {
            const rows = await target.list(...args);
            await land();
            return rows;
          };
        return typeof v === "function" ? v.bind(target) : v;
      },
    });
    return new Proxy(store, {
      get(target, prop, receiver) {
        if (prop === "task") return taskRepo;
        if (prop === "session") return sessionRepo;
        return Reflect.get(target, prop, receiver);
      },
    });
  }

  it("the session's write lands between the sweep's last read and its write: the task keeps its pull request and the session's words", async () => {
    const task = await kept();
    expect(await forgetGoneKeptWork(racing("write", task), w.project, goneHere)).toEqual([]);
    const now = await store.task.mustGet(task.id);
    expect(now.pr_url).toBe(URL);
    expect(now.reason).toBe(OPENED);
  });

  it("the session opens it and ends between the sweep's list and its running check: the same", async () => {
    const task = await kept();
    expect(await forgetGoneKeptWork(racing("session.list", task), w.project, goneHere)).toEqual([]);
    const now = await store.task.mustGet(task.id);
    expect(now.pr_url).toBe(URL);
    expect(now.reason).toBe(OPENED);
  });

  it("with nothing meanwhile, kept work gone from this computer is marked gone; work still kept, or a session running, is left as it is", async () => {
    const gone = await kept();
    expect(await forgetGoneKeptWork(store, w.project, goneHere)).toEqual([gone.id]);
    expect((await store.task.mustGet(gone.id)).reason).toBe(PR_KEPT_GONE_REASON);
    const still = await kept();
    expect(
      await forgetGoneKeptWork(store, w.project, { keepsWorkFor: () => true, deviceId: null }),
    ).toEqual([]);
    expect((await store.task.mustGet(still.id)).reason).toBe(PR_WAITS_REASON);
    await store.session.insert({
      agent_id: w.agent,
      project_id: w.project,
      trigger: "manual",
      plan: {},
      budget_cap_usd_micro: 5_000_000,
      step_cap: 100,
      spent_usd_micro: 0,
      steps: 0,
      status: "running",
      summary: "",
      handoff: {},
      runner: "pc",
    });
    expect(await forgetGoneKeptWork(store, w.project, goneHere)).toEqual([]);
    expect((await store.task.mustGet(still.id)).reason).toBe(PR_WAITS_REASON);
  });
});
