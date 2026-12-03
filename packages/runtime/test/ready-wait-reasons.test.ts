import { SimulatedClock } from "@forerunner/platform";
import { openStore, READY_WAIT_REASONS, type StateStore } from "@forerunner/state";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CREDENTIAL_WAIT_REASON } from "../src/session/credential-wait.ts";
import { GITHUB_WAIT_REASON } from "../src/session/github-wait.ts";
import { type SeededWorld, seedWorld } from "./context-helpers.ts";

/**
 * w8i-words-nc, wave 8 (W8h-ct8-waitkept, never cut): the state layer keeps a ready task's wait
 * reason through a change that keeps its status (`READY_WAIT_REASONS` in packages/state's task
 * repository; the runtime writes them). The strings must stay the runtime's: a drift would lose the
 * wait again. The person's boundary is apps/ui/test/chat-tail-real.test.ts 'w8i-words-nc, wave 8'.
 */
describe("w8i-words-nc, wave 8: a ready task's wait for GitHub or Claude survives an edit (W8h-ct8-waitkept)", () => {
  let store: StateStore;
  let w: SeededWorld;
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

  it("the state layer's list is the runtime's two reasons, exact", () => {
    expect([...READY_WAIT_REASONS].sort()).toEqual(
      [GITHUB_WAIT_REASON, CREDENTIAL_WAIT_REASON].sort(),
    );
  });

  it("edit and setDependencies keep either wait on a ready row and take the person as author; any other reason is replaced", async () => {
    const insert = (title: string, reason: string) =>
      store.task.insert({
        project_id: w.project,
        title,
        outcome: `${title} done`,
        acceptance_criteria: ["works"],
        risk_tier: 1,
        status: "ready",
        priority: 5,
        reason,
      });
    for (const reason of [GITHUB_WAIT_REASON, CREDENTIAL_WAIT_REASON]) {
      const t = await insert(`Task ${reason.slice(0, 12)}`, reason);
      const edited = await store.task.edit(
        t.id,
        t.version,
        { title: `${t.title} again` },
        "Edited by you",
        { humanId: w.human },
      );
      expect({ reason: edited.reason, author_human: edited.author_human }).toEqual({
        reason,
        author_human: w.human,
      });
      const other = await insert(`Other ${reason.slice(0, 12)}`, "planned");
      const moved = await store.task.setDependencies(
        edited.id,
        edited.version,
        [other.id],
        "What it waits for changed by you",
        { humanId: w.human },
      );
      expect(moved.reason).toBe(reason);
    }
    const plain = await insert("Plain", "planned");
    const edited = await store.task.edit(
      plain.id,
      plain.version,
      { title: "Plain two" },
      "Edited by you",
      {
        humanId: w.human,
      },
    );
    expect(edited.reason).toBe("Edited by you");
  });
});
