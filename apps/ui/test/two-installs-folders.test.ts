// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "@forerunner/platform";
import { afterEach, describe, expect, it } from "vitest";
import { removeHomes } from "../../../packages/runtime/test/helpers.ts";
import { composeTwo, type Home, type TwoHomes } from "./two-installs.ts";

/**
 * ADR 0137 (W4b): two people on one project, each with a Forerunner of their own and a folder of
 * their own on their own computer, kept in step with one repository on GitHub. Nothing is patched:
 * both are driven through the UI's client, and they meet only on GitHub.
 */
const NAME = "Team site";

async function until<T>(what: string, look: () => Promise<T | null | undefined | false>) {
  const end = Date.now() + 40_000;
  for (;;) {
    const seen = await look();
    if (seen) return seen;
    if (Date.now() > end) throw new Error(`still waiting after 40 s for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe("two people, a folder each, one repository (ADR 0137)", () => {
  const roots: string[] = [];
  let two: TwoHomes | undefined;
  afterEach(async () => {
    await two?.close();
    two = undefined;
    removeHomes(roots.splice(0));
  });

  const place = (of: string) => {
    const root = mkdtempSync(join(tmpdir(), "fr-two-folders-"));
    roots.push(root);
    const dir = join(root, `${of} Büro`, "site");
    mkdirSync(dir, { recursive: true });
    return dir;
  };
  /** What the app does by itself about once a minute. */
  const look = async (h: Home, project: string) =>
    h.rt.statusBoard.readBoard(await h.rt.store.project.mustGet(project));
  const meet = async (joined: Home, first: Home, project: string) => {
    for (const h of [joined, first]) {
      await look(h, project);
      await h.rt.statusBoard.settled();
    }
  };
  const round = (h: Home, project: string) => h.rt.folderGitHub.round(project);

  async function start() {
    two = await composeTwo({ host: "http" });
    const { ada, bob } = two;
    const dirs = { ada: place("Adas"), bob: place("Bobs") };
    const made = await ada.client.createProject({
      ...{ name: NAME, goal: "A small site for the team" },
      repos: [dirs.ada, "team/shared"],
    });
    await round(ada, made.id);
    await round(ada, made.id);
    return { ada, bob, dirs, project: made.id };
  }
  const joins = (bob: Home, dir: string, project: string) =>
    bob.client.createProject({
      ...{ name: "Bob's site", goal: "The team's site", switch: true },
      ...{ repos: [dir, "team/shared"], together: { project } },
    });
  const add = (h: Home, project: string, title: string) =>
    h.client.createTask(project, {
      ...{ title, outcome: `${title} is done`, riskTier: 1, specialist: "coder" },
    });
  async function run(h: Home, project: string) {
    const me = await h.client.me();
    const agents = await h.client.agents();
    const agent = agents.find((a) => a.ownerHumanId === me.id && a.kind === "principal");
    const s = await h.client.startSession({ agentId: agent?.id ?? "", projectId: project });
    const id = s.session?.id ?? "";
    expect(id).not.toBe("");
    await until(`${h.humanName}'s session to end`, async () => {
      return (await h.client.session(id)).status !== "running";
    });
    await h.rt.statusBoard.settled();
    return h.rt.store.event.list(id, 0, 10_000);
  }
  const state = async (h: Home, project: string) =>
    Object.fromEntries((await h.client.tasks(project)).map((t) => [t.title, t.status]));

  it("alone, no issue is opened; once somebody joined, both have their comment on one", async () => {
    const { ada, bob, dirs, project } = await start();
    const issues = () =>
      ["ada", "bob"].flatMap((w) => two?.writesBy(w) ?? []).filter((w) => /^issue/.test(w.action))
        .length;
    await add(ada, project, "Write the about page in about.md");
    await run(ada, project);
    expect(issues()).toBe(0);
    await joins(bob, dirs.bob, project);
    await meet(bob, ada, project);
    expect(issues()).toBeGreaterThan(0);
    const seen = (await look(bob, project)).read;
    expect(seen?.writers.map((w) => w.login)).toEqual(["ada"]);
    expect(seen?.merged.map((m) => m.title)).toContain("Write the about page in about.md");
  });

  it("the second one is offered to work together, and gets the files in their own folder", async () => {
    const { ada, bob, dirs, project } = await start();
    const other = bob.client.createProject({
      ...{ name: "Bob's site", goal: "The team's site", repos: [dirs.bob, "team/shared"] },
    });
    await expect(other).rejects.toThrow(/already the Forerunner project "Team site"/);
    const joined = await joins(bob, dirs.bob, project);
    expect(joined).toMatchObject({ id: project, name: NAME, repos: [dirs.bob, "team/shared"] });
    await round(bob, project);
    expect(readFileSync(join(dirs.bob, "README.md"), "utf8")).toContain("shared");
    writeFileSync(join(dirs.ada, "note.txt"), "Ada's note\n");
    await round(ada, project);
    await round(bob, project);
    expect(readFileSync(join(dirs.bob, "note.txt"), "utf8")).toBe("Ada's note\n");
  });

  it("a planned task is announced: the first to plan it does it, the other one leaves it", async () => {
    const { ada, bob, dirs, project } = await start();
    await joins(bob, dirs.bob, project);
    await meet(bob, ada, project);
    await round(bob, project);
    await add(ada, project, "Write the about page in about.md");
    await ada.rt.statusBoard.settled();
    await add(bob, project, "Make about.md");
    await add(bob, project, "Write the prices in prices.md");
    await bob.rt.statusBoard.settled();
    const log = await run(bob, project);
    expect(JSON.stringify(log)).toContain(`\\"Make about.md\\" left to ada's Forerunner`);
    expect(await state(bob, project)).toEqual({
      "Make about.md": "ready",
      "Write the prices in prices.md": "done",
    });
    await run(ada, project);
    expect(await state(ada, project)).toEqual({ "Write the about page in about.md": "done" });
    await round(ada, project);
    await round(bob, project);
    for (const f of ["about.md", "prices.md"])
      for (const d of [dirs.ada, dirs.bob]) expect(existsSync(join(d, f)), `${d} ${f}`).toBe(true);
  });

  it("the same task planned by both is done once, and what was done is said", async () => {
    const { ada, bob, dirs, project } = await start();
    await joins(bob, dirs.bob, project);
    await meet(bob, ada, project);
    const title = "Write the about page in about.md";
    await add(ada, project, title);
    await ada.rt.statusBoard.settled();
    await add(bob, project, title);
    await bob.rt.statusBoard.settled();
    await run(ada, project);
    const log = await run(bob, project);
    expect((await state(bob, project))[title]).toBe("ready");
    expect(log.filter((e) => e.type === "run_start")).toEqual([]);
    const next = JSON.stringify(await bob.client.project(project));
    expect(next).toContain("1 task is done by ada's Forerunner: mark it done");
  });
});
