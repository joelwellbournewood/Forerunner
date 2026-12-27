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

// Two apps and much git: 4 to 6 s here, over 20 s on GitHub's Windows computers.
describe("two people, a folder each, one repository (ADR 0137)", { timeout: 120_000 }, () => {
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
    // Done work is announced once it is on GitHub: a slow computer has not sent it yet.
    await round(ada, project);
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
    // It is told as done once it is on GitHub, not when Ada accepted it.
    await round(ada, project);
    await look(bob, project);
    const next = JSON.stringify(await bob.client.project(project));
    expect(next).toContain("1 task is done by ada's Forerunner: mark it done");
  });

  it("work that waits in a pull request on GitHub is not told as done", async () => {
    const { ada, bob, dirs, project } = await start();
    await joins(bob, dirs.bob, project);
    await meet(bob, ada, project);
    await round(bob, project);
    const p = await ada.rt.store.project.mustGet(project);
    await ada.rt.store.project.update(project, p.version, {
      settings: { ...(p.settings as object), merge_mode: "you" },
    } as never);
    const title = "Write the about page in about.md";
    await add(ada, project, title);
    await run(ada, project);
    await round(ada, project);
    await round(bob, project);
    await add(bob, project, title);
    await look(bob, project);
    const next = JSON.stringify(await bob.client.project(project));
    expect(existsSync(join(dirs.bob, "about.md"))).toBe(false);
    expect(next).not.toContain("is done by ada's Forerunner");
  });

  it("the plan cancelled after a restart leaves GitHub, and frees the other", async () => {
    const { ada, bob, dirs, project } = await start();
    await joins(bob, dirs.bob, project);
    await meet(bob, ada, project);
    const t = await add(ada, project, "Write the about page in about.md");
    await ada.rt.statusBoard.settled();
    await ada.restart();
    const row = await ada.rt.store.task.mustGet(t.id);
    await ada.client.taskAction(t.id, { version: row.version, action: "cancel" } as never);
    await new Promise((r) => setTimeout(r, 1500));
    await ada.rt.statusBoard.settled();
    await add(bob, project, "Make about.md");
    const read = (await look(bob, project)).read;
    expect(read?.announced).toEqual([]);
  });

  it("alone in a folder: Settings says something true about the status issue", async () => {
    const { ada, project } = await start();
    const words = async () =>
      ada.rt.statusBoard.words(await ada.rt.store.project.mustGet(project), "UTC");
    await words();
    await add(ada, project, "Write the about page in about.md");
    await run(ada, project);
    await add(ada, project, "Write the prices in prices.md");
    await run(ada, project);
    await ada.rt.statusBoard.settled();
    await words();
    await ada.rt.statusBoard.settled();
    const third = await words();
    expect(third.sentence).not.toMatch(/when GitHub answers|is written when a task starts/);
  });

  it("Bob leaves the shared project and uses his folder for a repository of his own", async () => {
    const { bob, dirs, project } = await start();
    await joins(bob, dirs.bob, project);
    await round(bob, project);
    await round(bob, project);
    const undo = (await bob.client.changes({ projectId: project })).find((r) =>
      /Created|together/i.test(r.sentence),
    );
    await bob.client.undoChange(undo?.id ?? "");
    const made = await bob.client.createProject({
      ...{ name: "Bob's own", goal: "His own", switch: true },
      ...{ repos: [dirs.bob, "team/empty"] },
    } as never);
    for (let i = 0; i < 3; i++) await round(bob, made.id);
    await bob.rt.statusBoard.settled();
    expect(readFileSync(join(dirs.bob, ".forerunner", "project.json"), "utf8")).toContain(made.id);
  });

  it("both had it before the mark: Bob's own project joins Ada's from the Overview", async () => {
    two = await composeTwo({ host: "http" });
    const { ada, bob } = two;
    const dirs = { ada: place("Adas"), bob: place("Bobs") };
    const a = await ada.client.createProject({
      ...{ name: NAME, goal: "g", repos: [dirs.ada, "team/shared"] },
    } as never);
    const b = await bob.client
      .createProject({
        ...{ name: "Bobs", goal: "g", repos: [dirs.bob, "team/shared"] },
      } as never)
      .catch((e: Error) => e.message);
    if (typeof b === "string") throw new Error(`U3 refused ${b}`);
    for (let i = 0; i < 5; i++) await round(ada, a.id);
    for (let i = 0; i < 3; i++) await round(bob, b.id);
    const inbox = await bob.rt.store.humanRequest.list({ status: "open" } as never);
    for (const r of inbox)
      await bob.rt.store.humanRequest.answer(r.id, r.version, "Keep GitHub's", bob.rt.human.id);
    for (let i = 0; i < 3; i++) await round(bob, b.id);
    // GitHub is read behind the page, which looks again until the offer is there.
    await expect
      .poll(async () => (await bob.client.project(b.id)).repositoryElsewhere?.kind, {
        ...{ timeout: 30_000, interval: 250 },
      })
      .toBe("elsewhere");
    await bob.client.executeCommands({
      commands: [{ name: "project.join", params: { keep: { together: true }, close: [b.id] } }],
      wordsUsed: "Work together (Overview)",
      source: "ui",
      projectId: b.id,
      confirm: "tap",
    });
    writeFileSync(join(dirs.ada, "n.txt"), "n\n");
    await round(ada, a.id);
    for (let i = 0; i < 3; i++) await round(bob, a.id);
    const after = await bob.rt.store.humanRequest.list({ status: "open" } as never);
    expect(existsSync(join(dirs.bob, "n.txt"))).toBe(true);
    expect(after).toEqual([]);
  });
});
