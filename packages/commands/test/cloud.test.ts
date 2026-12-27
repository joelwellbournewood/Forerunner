import { expect, it } from "vitest";
import { defaultRegistry, IntentParser } from "../src/index.ts";
import { world } from "./helpers.ts";

/** ADR 0138: work in the cloud from Chat: always a yes that names the limit and what pays. */
async function clouded(why: string | null = null) {
  const w = await world();
  const live = new Set<string>();
  const starts: [string, number][] = [];
  w.ports.cloud = {
    look: async (_id, limit) => ({
      why,
      tasks: ["Write the menu", "Write the prices"],
      leftOut: ['"Call the printer" stays here: it is for you.'],
      limitUsdMicro: limit ?? 3_000_000,
    }),
    start: async (id, limit) => {
      starts.push([id, limit]);
      live.add(id);
    },
    stop: async (id) => live.delete(id),
    live: async () => [...live].map((id) => ({ id, name: w.pharma.name })),
  };
  const say = (name: string, params: Record<string, unknown> = {}) =>
    w.executor.execute({
      name,
      params: { ...(name.startsWith("cloud") ? { project: w.pharma.id } : {}), ...params },
      ctx: w.ctx({ source: "chat" }),
    } as never) as Promise<{ status: string; changeLogId?: string; card?: { ask?: string } }>;
  return { w, live, starts, say };
}

const parsed = async (text: string) => {
  const w = await world();
  const r = await new IntentParser(defaultRegistry()).parse(text, {
    activeProjectId: w.pharma.id,
    projects: [{ id: w.pharma.id, name: w.pharma.name }],
    now: 0,
    timezone: "UTC",
  } as never);
  await w.store.close();
  return r.commands.map((c) => [c.name, (c.params as { limitUsd?: number }).limitUsd]);
};

it("Chat asks first, with the limit, the API key and what stays here; nothing starts before the yes", async () => {
  const { w, starts, say } = await clouded();
  const r = await say("cloud.start");
  expect(JSON.stringify(r)).toContain(
    `Send ${w.pharma.name} to the cloud, up to $3.00 on your API key? Your subscription does not cover it.`,
  );
  expect(JSON.stringify(r)).toContain("stays here: it is for you.");
  expect(starts).toEqual([]);
  await w.store.close();
});

it("what stands in the way is said at once, with no question", async () => {
  const { w, say } = await clouded("Work in the cloud needs an Anthropic API key.");
  await expect(
    say("cloud.start").then((r) => {
      throw new Error(JSON.stringify(r));
    }),
  ).rejects.toThrow("needs an Anthropic API key");
  await w.store.close();
});

it("the yes starts it once with the limit said, Undo stops it, and a bare stop reaches the cloud", async () => {
  const { w, live, starts } = await clouded();
  const press = async (name: string, params: Record<string, unknown>) =>
    (await w.executor.execute({
      ...{ name, params, ctx: w.ctx({ source: "ui" }) },
      confirmation: { kind: "tap", by: { kind: "human", id: w.human.id } },
    } as never)) as { changeLogId?: string; sentence?: string };
  const r = await press("cloud.start", { project: w.pharma.id, limitUsd: 1.5 });
  expect(starts).toEqual([[w.pharma.id, 1_500_000]]);
  await w.executor.undo(r.changeLogId as string, w.ctx({ source: "ui" }));
  expect(live.size).toBe(0);
  await press("cloud.start", { project: w.pharma.id });
  const stopped = await press("session.stop", { scope: "agent" });
  expect(JSON.stringify(stopped)).toContain(`Stopping the work on ${w.pharma.name} in the cloud.`);
  expect(live.size).toBe(0);
  await w.store.close();
});

it("the words for it are understood without a model", async () => {
  expect(await parsed("start in the cloud")).toEqual([["cloud.start", undefined]]);
  expect(await parsed("run it in the cloud")).toEqual([["cloud.start", undefined]]);
  expect(await parsed("start a session with $2 in the cloud")).toEqual([["cloud.start", 2]]);
  expect(await parsed("send it to the cloud")).toEqual([["cloud.start", undefined]]);
  expect(await parsed("stop the cloud")).toEqual([["cloud.stop", undefined]]);
  expect(await parsed("start a session")).toEqual([["session.start", undefined]]);
});

it("said in another project, 'stop the cloud' stops the one it works on, and asks which of two", async () => {
  const { w, live } = await clouded();
  const other = await w.store.project.insert({
    ...w.pharma,
    id: undefined,
    name: "Other",
  } as never);
  const names = new Map([
    [w.pharma.id, w.pharma.name],
    [other.id, "Other"],
  ]);
  if (w.ports.cloud)
    w.ports.cloud.live = async () => [...live].map((id) => ({ id, name: names.get(id) ?? "" }));
  const say = async (name: string, params: Record<string, unknown> = {}) =>
    JSON.stringify(
      await w.executor.execute({
        ...{ name, params, ctx: { ...w.ctx({ source: "ui" }), activeProjectId: other.id } },
        confirmation: { kind: "tap", by: { kind: "human", id: w.human.id } },
      } as never),
    );
  live.add(w.pharma.id);
  expect(await say("cloud.stop")).toContain(`Stopping the work on ${w.pharma.name} in the cloud`);
  expect(live.size).toBe(0);
  // Two at once: the open one; from a third, it asks.
  live.add(w.pharma.id).add(other.id);
  await say("cloud.stop");
  expect([...live]).toEqual([w.pharma.id]);
  // Stop all names what it stops there.
  expect(await say("session.stop", { scope: "all" })).toContain(
    `Stopped every running session. The work on ${w.pharma.name} in the cloud stops too`,
  );
  await w.store.close();
});

it("two in the cloud and neither open: it asks which one to stop", async () => {
  const { w, live } = await clouded();
  live.add("a").add("b");
  if (w.ports.cloud)
    w.ports.cloud.live = async () => ["Tea", "Kites"].map((name) => ({ id: name, name }));
  expect(
    await w.executor.execute({
      ...{ name: "cloud.stop", params: {}, ctx: w.ctx({ source: "ui" }) },
    } as never),
  ).toMatchObject({
    status: "refused",
    reason: "The cloud works on Tea and Kites: say which one to stop.",
  });
  await w.store.close();
});

it("Undo once the cloud has ended says so, and is not booked as undone", async () => {
  const { w, live } = await clouded();
  const r = (await w.executor.execute({
    ...{ name: "cloud.start", params: { project: w.pharma.id }, ctx: w.ctx({ source: "ui" }) },
    confirmation: { kind: "tap", by: { kind: "human", id: w.human.id } },
  } as never)) as { changeLogId?: string };
  live.clear();
  expect(await w.executor.undo(r.changeLogId as string, w.ctx({ source: "ui" }))).toMatchObject({
    status: "refused",
    reason: expect.stringContaining("The cloud has ended already"),
  });
  await w.store.close();
});
