import { SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore } from "@forerunner/state";
import { afterEach, describe, expect, it } from "vitest";
import { requestView } from "../src/daemon/views.ts";
import { tellAutomaticMerging } from "../src/setup/automatic-merging.ts";

/**
 * W4 (ADR 0130), the code review of 2026-12-23: accepted work of a project made before the change
 * began to join main on its own, with no word in the app.
 */
let store: StateStore;
afterEach(() => store.close());

/** A store whose upgrade to this version came on 23 December, with projects made before it. */
async function upgraded() {
  const clock = new SimulatedClock("2026-12-01T09:00:00Z");
  store = await openStore({ url: "sqlite::memory:", clock });
  const human = await store.human.insert({ name: "Robin", email: "r@x.test" } as never);
  const agent = await store.agent.insert({
    name: "Alice",
    owner_human_id: human.id,
    kind: "principal",
  } as never);
  await store.db.exec(
    `UPDATE "schema_migrations" SET "applied_at" = '2026-12-23T09:00:00.000Z' WHERE "version" = 19`,
  );
  const project = (name: string, over: Record<string, unknown> = {}) =>
    store.project.insert({
      name,
      goal: "g",
      repos: ["https://github.com/alice/shop"],
      ...over,
    } as never);
  const tell = () => tellAutomaticMerging(store, human.id, agent.id);
  const notices = () => store.humanRequest.list({ kind: "info" } as never);
  return { clock, project, tell, notices };
}

describe("a project made before accepted work joined by itself (W4)", () => {
  it("is told once, by name, what changed and how to keep pressing Merge", async () => {
    const { clock, project, tell, notices } = await upgraded();
    const shop = await project("Bookshop");
    await project("Chosen", { settings: { merge_mode: "you" } });
    await project("Only on this computer", { repos: [] });
    clock.set("2026-12-24T09:00:00Z");
    await project("Made since");
    await tell();
    await tell();
    const [row, ...more] = await notices();
    expect(more).toEqual([]);
    expect(row?.project_id).toBe(shop.id);
    const view = requestView(row as never, null);
    expect(view.title).toBe("Accepted work now joins your project by itself");
    expect(view.lists).toEqual([{ label: "Project", items: ["Bookshop"] }]);
    expect(view.body).toContain('choose "You press Merge" in the project\'s settings');
  });

  it("nothing is said on a new install, or where every project is new or chosen", async () => {
    const { clock, project, tell, notices } = await upgraded();
    await project("Chosen", { settings: { merge_mode: "after_review" } });
    clock.set("2026-12-24T09:00:00Z");
    await project("Made since");
    await tell();
    expect(await notices()).toEqual([]);
  });
});
