import { SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore } from "@forerunner/state";
import { afterEach, describe, expect, it } from "vitest";
import { workingNowBlock } from "../src/conversation/project-facts.ts";
import { RecallScope, recallTools } from "../src/conversation/recall.ts";

/**
 * w8h-own-devices-rest, wave 8 (W8g-od2-sessionpage, never cut: a false sentence, chat's half).
 * Chat's recall built a session's record with `sessionRowView` and no `here`, so a session the
 * person's other computer runs, its computer gone (not seen within the claim's TTL), read as
 * working: 'Club site · the coder works on "Fix the menu"' and "It is working now.". The facts'
 * `# Working now` said "is running" too. Now both say where it runs, and a gone computer's session
 * says when it was last seen, never that it works. The text the model receives is exact.
 */
const T0 = "2026-11-30T08:00:00.000Z";

interface World {
  store: StateStore;
  clock: SimulatedClock;
  human: string;
  agent: string;
  project: string;
  here: string;
  other: string;
  session: string;
}

async function world(): Promise<World> {
  const clock = new SimulatedClock(T0);
  const store = await openStore({ url: "sqlite::memory:", clock });
  const human = (
    await store.human.insert({
      name: "Ada",
      email: "ada@example.test",
      timezone: "UTC",
      notify_prefs: {},
      default_autonomy: 2,
      monthly_cap_usd_micro: 150_000_000,
      locale: "en",
    })
  ).id;
  const agent = (
    await store.agent.insert({
      name: "Alice",
      owner_human_id: human,
      model_config: {},
      memory_location: "local",
      status: "active",
      kind: "principal",
    })
  ).id;
  const project = (
    await store.project.insert({
      name: "Club site",
      goal: "Menus that work",
      repos: [],
      stage: "build",
      status: "active",
      budget_usd_micro: 0,
      autonomy_level: 2,
      summary_cache: {},
      data_assets: [],
      settings: { members: [agent] },
      small_project_mode: false,
      active: true,
    })
  ).id;
  const device = async (name: string) =>
    (
      await store.device.register({
        owner_human_id: human,
        name,
        platform: "linux",
        public_key: `${name}-key`,
        kind: "desktop",
      })
    ).id;
  const here = await device("ada-laptop");
  const other = await device("ada-desk");
  // Her other computer runs a session on "Fix the menu" (the coder), started at 08:00.
  const row = await store.session.insert({
    agent_id: agent,
    project_id: project,
    trigger: "manual",
    plan: {},
    budget_cap_usd_micro: 2_000_000,
    step_cap: 100,
    spent_usd_micro: 0,
    steps: 3,
    started_at: T0,
    status: "planned",
    summary: "",
    handoff: {},
    runner: "pc",
    device_id: other,
  } as never);
  const started = await store.session.start(row.id, row.version);
  await store.event.append(started.id, "task.started", {
    taskId: "t1",
    title: "Fix the menu",
    specialist: "coder",
  } as never);
  await store.device.seen(other, T0);
  return { store, clock, human, agent, project, here, other, session: started.id };
}

const stores: StateStore[] = [];
afterEach(async () => {
  for (const s of stores.splice(0)) await s.close();
});

/** Recall's session hit, opened as recall_open opens it (its whole record). */
async function recalled(w: World): Promise<string> {
  const deps = {
    store: w.store,
    humanId: w.human,
    agent: await w.store.agent.mustGet(w.agent),
    projectId: w.project,
    timeZone: "UTC",
    nowMs: w.clock.now(),
    line: "what runs now?",
    countTokens: (t: string) => Math.ceil(t.length / 4),
    deviceId: w.here,
  };
  const [recall, open] = recallTools({ ...deps, scope: new RecallScope() });
  const found = (await recall?.execute({ kinds: ["sessions"] } as never, {} as never)) as {
    content: string;
  };
  expect(found.content).toContain("r1");
  const opened = (await open?.execute({ ref: "r1" } as never, {} as never)) as { content: string };
  return opened.content;
}

describe("w8h-own-devices-rest, wave 8: chat says where your other computer's session runs (W8g-od2-sessionpage)", () => {
  it("recall: seen lately it is working on your other computer; gone, it says when it was last seen and never that it works", async () => {
    const w = await world();
    stores.push(w.store);
    const seen = await recalled(w);
    expect(seen).toContain('What it did: Club site · the coder works on "Fix the menu"');
    expect(seen).toContain("It is working on your other computer now.");
    expect(seen).not.toContain("It is working now.");

    // Her other computer is not seen for longer than the claim's TTL (30 minutes).
    await w.clock.advance(31 * 60_000);
    const gone = await recalled(w);
    expect(gone).toContain("What it did: Club site · on your other computer, last seen at 08:00");
    expect(gone).not.toMatch(/working|works on/);
  });

  it("the facts' # Working now: where it runs and that this computer cannot stop it; gone, when it was last seen", async () => {
    const w = await world();
    stores.push(w.store);
    const here = { deviceId: w.here, timezone: "UTC" };
    expect(await workingNowBlock(w.store, w.agent, w.project, w.clock.now(), 1, here)).toBe(
      [
        "# Working now",
        '- A session on Club site is running on your other computer: "Fix the menu" (the coder); started 0 min ago, 3 steps, CHF 0.00 spent. This computer cannot stop it.',
      ].join("\n"),
    );
    await w.clock.advance(31 * 60_000);
    expect(await workingNowBlock(w.store, w.agent, w.project, w.clock.now(), 1, here)).toBe(
      [
        "# Working now",
        '- A session on Club site is on your other computer, last seen at 08:00: "Fix the menu" (the coder); nothing here knows that it still works, and this computer cannot stop it.',
      ].join("\n"),
    );
    // On the computer that runs it, it is its own: the words as before.
    expect(
      await workingNowBlock(w.store, w.agent, w.project, w.clock.now(), 1, {
        deviceId: w.other,
        timezone: "UTC",
      }),
    ).toBe(
      [
        "# Working now",
        '- A session on Club site is running: "Fix the menu" (the coder); started 31 min ago, 3 steps, CHF 0.00 spent.',
      ].join("\n"),
    );
  });
});
