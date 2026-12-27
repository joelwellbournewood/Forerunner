import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { MemoryGitHost } from "@forerunner/capabilities";
import { join, SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore, type TaskRow } from "@forerunner/state";
import { afterEach, describe, expect, it } from "vitest";
import { heldByOthersWhy } from "../src/daemon/held-by-others.ts";
import { heldLabel } from "../src/daemon/held-display.ts";
import { StatusBoard } from "../src/loop/status-board.ts";
import { heldByPullRequestsLine } from "../src/loop/status-board-words.ts";
import { removeHomes } from "./helpers.ts";

const K = "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const REPO = { owner: "team", name: "shared" };
const H = 3_600_000;

const set = async (w: { store: StateStore }, id: string, patch: object) => {
  const names = Object.keys(patch);
  await w.store.db.query(
    `UPDATE "task" SET ${names.map((n) => `"${n}" = ?`).join(", ")} WHERE "id" = ?`,
    [...Object.values(patch), id] as never,
  );
  return (await w.store.task.get(id)) as TaskRow;
};

describe("whose task it is when two people plan (ADR 0137)", () => {
  const dirs: string[] = [];
  const stores: StateStore[] = [];
  afterEach(async () => {
    for (const s of stores.splice(0)) await s.close().catch(() => undefined);
    removeHomes(dirs.splice(0));
  });
  async function world() {
    const clock = new SimulatedClock("2026-11-24T21:00:00.000Z");
    const github = new MemoryGitHost("setup");
    github.now = () => clock.nowIso();
    await github.createRepo({ ...REPO, private: true });
    github.setCollaboratorRole(REPO, "setup", "admin");
    const make = async (login: string, o: { folder?: boolean; together?: boolean } = {}) => {
      github.setCollaboratorRole(REPO, login, "write");
      const root = mkdtempSync(join(tmpdir(), `fr-reva-${login}-`));
      dirs.push(root);
      const store = await openStore({ url: "sqlite::memory:", clock });
      stores.push(store);
      const project = await store.project.insert({
        id: K,
        name: "Team site",
        goal: "g",
        repos: o.folder ? [join(root, "site"), "team/shared"] : ["team/shared"],
        stage: "build",
        status: "active",
        budget_usd_micro: 1,
        autonomy_level: 2,
        summary_cache: {},
        data_assets: [],
        settings: o.together
          ? { together: { name: "Team site", at: "", activeOn: null, login: null } }
          : {},
        small_project_mode: false,
        active: true,
      } as never);
      const calls = { n: 0 };
      const host = new Proxy(github.asLogin(login), {
        get(t, p) {
          const v = Reflect.get(t, p);
          return typeof v !== "function"
            ? v
            : (...a: unknown[]) => {
                calls.n++;
                return v.apply(t, a);
              };
        },
      });
      const mk = () =>
        new StatusBoard({
          store,
          clock,
          host: async () => host as never,
          writerId: () => `dev-${login}`,
          agentName: async () => `${login} agent`,
          projectsRoot: join(root, "projects"),
          tell: async () => {},
          bodyIntervalMs: 0,
          announceSettleMs: 1,
        });
      const w = {
        login,
        store,
        project,
        calls,
        board: mk(),
        restart: () => {
          w.board = mk();
        },
        add: (title: string, more: Partial<TaskRow> = {}) =>
          store.task.insert({
            project_id: K,
            title,
            outcome: "",
            status: "ready",
            ...more,
          } as never),
        changed: async () => {
          w.board.tasksChanged(K);
          await w.board.settled();
        },
        read: async () => {
          await w.board.readBoard(project);
          await w.board.settled();
        },
        held: async () => {
          const s = w.board.read(K);
          return heldByOthersWhy(
            await store.task.list({ project_id: K }),
            s.lastRead?.announced ?? [],
            clock.now(),
            {
              merged: s.lastRead?.merged ?? [],
              mine: (id) => w.board.announcerOf(K, id),
            },
          );
        },
        comment: async () =>
          (await github.listIssueComments(REPO, 1)).comments.find((c) => c.author === login)
            ?.body ?? "",
      };
      return w;
    };
    return { clock, github, make };
  }

  it("a task done by the other must not go on holding the other's next task on that file", async () => {
    const { clock, make } = await world();
    const ada = await make("ada", { folder: true });
    const bob = await make("bob", { folder: true, together: true });
    await bob.add("Write about.md");
    await bob.changed();
    await clock.advance(H);
    await ada.add("Write about.md", { status: "done", folder_work: "in" } as never);
    await ada.read();
    await ada.changed();
    await clock.advance(60_000);
    await bob.read();
    await bob.changed(); // the feed's own "project" event
    await clock.advance(60_000);
    const next = await ada.add("Add the phone number to about.md");
    await ada.changed();
    await ada.read();
    await bob.read();
    expect((await ada.held()).get(next.id)).toBeUndefined();
  });

  it("after a restart, cancelling the only planned task takes its line back", async () => {
    const { clock, make } = await world();
    const ada = await make("ada");
    const t = await ada.add("Write about.md");
    await ada.changed();
    expect(await ada.comment()).toContain("Write about.md");
    ada.restart();
    await clock.advance(60_000);
    await set(ada, t.id, { status: "cancelled" });
    expect((await ada.store.task.get(t.id))?.status).toBe("cancelled");
    await ada.changed();
    expect(await ada.comment()).not.toContain("Write about.md");
  });

  it("alone in a folder: not 'waiting', and looking at Settings asks GitHub nothing", async () => {
    const { clock, make } = await world();
    const ada = await make("ada", { folder: true });
    await ada.add("Write about.md");
    await ada.changed();
    await clock.advance(60_000);
    await ada.add("Write b.md");
    await ada.changed();
    const before = ada.calls.n;
    const _words = ada.board.words(ada.project, "UTC");
    await ada.board.settled();
    ada.board.words(ada.project, "UTC");
    await ada.board.settled();
    expect({ kind: ada.board.place(ada.project).kind, calls: ada.calls.n - before }).toEqual({
      kind: "not_yet",
      calls: 0,
    });
  });

  it("the issue's own summary lists what is planned", async () => {
    const { github, make } = await world();
    const ada = await make("ada");
    await ada.add("Write about.md");
    await ada.changed();
    const body = (await github.getIssue(REPO, 1)).body;
    expect(body).toContain("Write about.md");
  });

  it("same second, logins ada and ada-b: exactly one does it", async () => {
    const { clock, make } = await world();
    const a = await make("ada");
    const b = await make("ada-b");
    const ta = await a.add("Write about.md");
    const tb = await b.add("Make about.md");
    await a.changed();
    await b.changed();
    await clock.advance(5000);
    await a.read();
    await b.read();
    const heldA = (await a.held()).size,
      heldB = (await b.held()).size;
    const start = async (w: typeof a, t: TaskRow) => {
      await set(w, t.id, { status: "claimed" });
      const p = w.board.announceFirst(w.project, t);
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 5));
        await clock.advance(1);
      }
      return p;
    };
    const gaveUp = heldA ? await start(b, tb) : await start(a, ta);
    // The runner gives the task back; then both homes look again, a minute apart, for an hour.
    if (gaveUp) await set(heldA ? b : a, heldA ? tb.id : ta.id, { status: "ready" });
    let _after: number[] = [];
    for (let i = 0; i < 5; i++) {
      await clock.advance(60_000);
      for (const w of [a, b]) {
        await w.read();
        await w.changed();
      }
      _after = [(await a.held()).size, (await b.held()).size];
    }
    expect(heldA + heldB).toBe(1);
    expect(gaveUp).toBeNull();
  });

  it("a planned task renamed: both do not think they were first", async () => {
    const { clock, make } = await world();
    const ada = await make("ada");
    const bob = await make("bob");
    const ta = await ada.add("Write about.md");
    await ada.changed();
    await clock.advance(H);
    const tb = await bob.add("Make about.md");
    await bob.changed();
    await clock.advance(H);
    const renamed = await set(ada, ta.id, { title: "Write a short about.md" });
    await ada.changed();
    await clock.advance(H);
    await ada.read();
    await bob.read();
    const held = [(await ada.held()).size, (await bob.held()).size];
    await set(ada, ta.id, { status: "claimed" });
    await set(bob, tb.id, { status: "claimed" });
    const one = await ada.board.announceFirst(ada.project, renamed as TaskRow);
    await clock.advance(1000);
    const two = await bob.board.announceFirst(bob.project, tb);
    expect(held).not.toEqual([0, 0]);
    expect([one, two].filter(Boolean)).toHaveLength(1);
  });

  it("a long title done by the other is known as done", async () => {
    const { make } = await world();
    const title =
      "Write the about page in about.md with who we are, where we meet, how to join, what it costs, and a map of the hall";
    const ada = await make("ada", { folder: true });
    const bob = await make("bob", { folder: true, together: true });
    await bob.add("Other in o.md");
    await bob.changed();
    await ada.add(title, { status: "done", folder_work: "in" } as never);
    await ada.read();
    await ada.changed();
    const t = await bob.add(title);
    await bob.read();
    expect((await bob.held()).get(t.id)?.why).toBe("same_work_merged");
  });

  it("Quit while something else runs keeps who planned first", async () => {
    const { clock, make } = await world();
    const ada = await make("ada");
    const bob = await make("bob");
    const ta = await ada.add("Write about.md");
    const y = await ada.add("Write y.md");
    await ada.changed();
    await clock.advance(H);
    await bob.add("Make about.md");
    await bob.changed();
    await ada.read();
    await set(ada, y.id, { status: "claimed" });
    ada.board.taskStarted(K, y);
    await ada.board.settled();
    expect((await ada.held()).get(ta.id)).toBeUndefined();
    await clock.advance(H);
    await ada.board.close();
    ada.restart();
    await ada.read();
    await ada.changed();
    expect((await ada.held()).get(ta.id)).toBeUndefined();
  });

  it("a title with double quotes done by the other is known as done", async () => {
    const { make } = await world();
    const title = 'Write the "About us" page in about.md';
    const ada = await make("ada", { folder: true });
    const bob = await make("bob", { folder: true, together: true });
    await bob.add("Other in o.md");
    await bob.changed();
    await ada.add(title, { status: "done", folder_work: "in" } as never);
    await ada.read();
    await ada.changed();
    const t = await bob.add(title);
    await bob.read();
    expect((await bob.held()).get(t.id)?.why).toBe("same_work_merged");
  });

  it("words: two tasks done without a pull request; a task only planned there", async () => {
    const two = heldByPullRequestsLine("same_work_merged", [
      { title: "A", login: "ada", number: 0 },
      { title: "B", login: "ada", number: 0 },
    ]);
    const { clock, make } = await world();
    const ada = await make("ada");
    const bob = await make("bob");
    await ada.add("Write about.md");
    await ada.changed();
    await clock.advance(H);
    const t = await bob.add("Make about.md");
    await bob.read();
    const label = heldLabel((await bob.held()).get(t.id) as never);
    expect.soft(two).not.toContain("#0");
    expect.soft(label).not.toContain("works on it");
  });
});
