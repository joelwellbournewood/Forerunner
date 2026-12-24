import type { StateStore } from "@forerunner/state";
import { expect, it } from "vitest";
import { world } from "./helpers.ts";

/** ADR 0135: the undo of linking and unlinking, when the links changed since. */
async function linked() {
  const w = await world();
  const store: StateStore = w.store;
  (w.ports as unknown as Record<string, unknown>).folderGitHub = {
    check: async (_: string, r: string) => ({ link: r, fullName: r }),
    usedBy: async (id: string, link: string) =>
      (await store.project.list()).find((p) => p.id !== id && p.repos.includes(link))?.name ?? null,
    linked: async () => undefined,
    unlinked: async () => undefined,
  };
  const id = w.pharma.id;
  await store.project.patch(id, { repos: ["/home/ada/shop", "ada/shop"] });
  const ctx = () => w.ctx({ source: "ui" });
  const run = async (name: string, params: Record<string, unknown>) => {
    const r = await w.executor.execute({
      ...{ name, params: { project: id, ...params }, ctx: ctx() },
      confirmation: { kind: "tap", by: { kind: "human", id: w.human.id } },
    } as never);
    const change = (r as { changeLogId?: string }).changeLogId;
    if (!change) throw new Error(JSON.stringify(r));
    return change;
  };
  const undo = async (change: string) =>
    (await w.executor.undo(change, ctx())) as { status: string; reason?: string };
  const repos = async () => (await store.project.mustGet(id)).repos;
  return { w, store, run, undo, repos };
}

it("Undo of Stop keeping in step does not take a repository another project uses by now", async () => {
  const l = await linked();
  const stopped = await l.run("repo.unlink", {});
  const other = await l.store.project.insert({ name: "Second", repos: ["ada/shop"] } as never);
  const refused = await l.undo(stopped);
  expect(refused.reason).toContain('ada/shop is used by the project "Second" now');
  expect(await l.repos()).toEqual(["/home/ada/shop"]);
  await l.store.project.patch(other.id, { repos: [] });
  await l.undo(stopped);
  expect(await l.repos()).toEqual(["/home/ada/shop", "ada/shop"]);
  await l.store.close();
});

it("nor does an Undo replace a repository that was linked since", async () => {
  const l = await linked();
  const stopped = await l.run("repo.unlink", {});
  await l.run("repo.link", { repository: "ada/new" });
  expect((await l.undo(stopped)).reason).toContain("was changed again since");
  expect(await l.repos()).toEqual(["/home/ada/shop", "ada/new"]);
  await l.store.close();
});
