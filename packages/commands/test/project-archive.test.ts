import { describe, expect, it } from "vitest";
import { ACTIVE_PROJECT_KEY, type ExecuteResult } from "../src/index.ts";
import { type World, world } from "./helpers.ts";

/** project.archive and project.restore (ADR 0095): "how do I delete a project". */

function done(r: ExecuteResult): Extract<ExecuteResult, { status: "done" }> {
  if (r.status !== "done") throw new Error(`expected done, got ${r.status}: ${JSON.stringify(r)}`);
  return r;
}
function refused(r: ExecuteResult): string {
  if (r.status !== "refused") throw new Error(`expected refused, got ${r.status}`);
  return r.reason;
}
const run = (w: World, name: string, project: string, confirm = true) =>
  w.executor.execute({
    name,
    params: { project },
    ctx: w.ctx(),
    ...(confirm
      ? { confirmation: { kind: "tap" as const, by: { kind: "human" as const, id: w.human.id } } }
      : {}),
  });
const activeOf = async (w: World) =>
  (await w.store.human.mustGet(w.human.id)).notify_prefs[ACTIVE_PROJECT_KEY];

describe("deleting and restoring a project", () => {
  it("asks for a yes, takes the project out of use, keeps its data, and restores it", async () => {
    const w = await world();
    const changed: string[] = [];
    w.ports.projectStatusChanged = async (id) => void changed.push(id);
    await w.store.human.patch(w.human.id, {
      notify_prefs: { [ACTIVE_PROJECT_KEY]: w.pharma.id, project_history: [w.supplement.id] },
    });
    await w.store.task.insert({ project_id: w.pharma.id, title: "kept" });

    expect((await run(w, "project.archive", "PharmaWatch", false)).status).toBe("pending");
    expect((await w.store.project.mustGet(w.pharma.id)).status).toBe("active");

    const gone = done(await run(w, "project.archive", "PharmaWatch"));
    expect(gone.sentence).toBe(
      "Deleted the project PharmaWatch. Its data is kept and it can be restored. Undo.",
    );
    expect(await w.store.project.mustGet(w.pharma.id)).toMatchObject({
      status: "archived",
      active: false,
    });
    expect((await w.store.project.active()).map((p) => p.name)).not.toContain("PharmaWatch");
    // The last project worked on becomes the active one.
    expect(await activeOf(w)).toBe(w.supplement.id);
    expect(await w.store.task.list({ project_id: w.pharma.id })).toHaveLength(1);
    expect(refused(await run(w, "project.archive", w.pharma.id))).toMatch(
      /is deleted; restore it first/,
    );
    // Its name stays taken, and the refusal says by what.
    expect(
      refused(
        await w.executor.execute({
          name: "project.create",
          params: { name: "PharmaWatch" },
          ctx: w.ctx(),
        }),
      ),
    ).toMatch(/deleted project named PharmaWatch/);

    done(await run(w, "project.restore", "pharmawatch"));
    expect(await w.store.project.mustGet(w.pharma.id)).toMatchObject({
      status: "active",
      active: true,
    });
    expect(changed).toEqual([w.pharma.id, w.pharma.id]);
    expect(refused(await run(w, "project.restore", "Game"))).toMatch(/no deleted project/);
    await w.store.close();
  });

  it("undo gives back the status it had and the active project", async () => {
    const w = await world();
    await w.store.project.patch(w.pharma.id, { status: "paused", active: false });
    await w.store.human.patch(w.human.id, {
      notify_prefs: { [ACTIVE_PROJECT_KEY]: w.pharma.id },
    });
    const gone = done(await run(w, "project.archive", w.pharma.id));
    expect(await activeOf(w)).toBeUndefined();
    done(await w.executor.undo(gone.changeLogId, w.ctx()));
    expect(await w.store.project.mustGet(w.pharma.id)).toMatchObject({
      status: "paused",
      active: false,
    });
    expect(await activeOf(w)).toBe(w.pharma.id);
    await w.store.close();
  });

  it("refuses while a session runs in it, and for another human's project", async () => {
    const w = await world();
    await w.store.session.patch(w.conversation.id, { status: "running" });
    expect(refused(await run(w, "project.archive", "PharmaWatch"))).toMatch(/session is running/);
    await w.store.project.patch(w.supplement.id, { author_human: w.other.id });
    expect(refused(await run(w, "project.archive", "Supplement Site"))).toMatch(/not your project/);
    await w.store.close();
  });
});
