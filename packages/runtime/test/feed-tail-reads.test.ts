import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { GitHubHost } from "@forerunner/capabilities";
import { join, SimulatedClock } from "@forerunner/platform";
import { openStore, type StateStore } from "@forerunner/state";
import { FakeGitHost } from "@forerunner/testenv";
import { afterEach, describe, expect, it } from "vitest";
import { StatusBoard } from "../src/loop/status-board.ts";
import { removeHomes } from "./helpers.ts";

/**
 * w8f-feed-tail, wave 8: what one read of the status board costs on GitHub, counted in the http
 * stand-in's request log (two writers, ada and bob, each with their own token): one permission
 * read per login per read (W8e-left-62), and one GraphQL edits query per covering comment per
 * `announceFirst`, with the comment's node id taken from the list read (W8f-left-22).
 */

const K = "0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const REPO = { owner: "team", name: "shared" };
const dirs: string[] = [];
const stores: StateStore[] = [];
const hosts: FakeGitHost[] = [];

afterEach(async () => {
  for (const s of stores.splice(0)) await s.close().catch(() => undefined);
  for (const h of hosts.splice(0)) await h.stop().catch(() => undefined);
  removeHomes(dirs.splice(0));
});

async function world() {
  const clock = new SimulatedClock("2026-12-01T09:00:00.000Z");
  const root = mkdtempSync(join(tmpdir(), "fr-feed-tail-reads-"));
  dirs.push(root);
  const http = await FakeGitHost.start({ rootDir: join(root, "github"), clock });
  hosts.push(http);
  for (const login of ["ada", "bob"]) http.createUser({ login, name: login });
  http.createOrg({ login: "team", name: "Team", members: ["ada", "bob"] });
  await http.createRepo({
    ...REPO,
    private: true,
    defaultBranch: "main",
    initialFiles: { "README.md": "# shared\n" },
  });
  http.setCollaboratorRole("team/shared", "ada", "write");
  http.setCollaboratorRole("team/shared", "bob", "write");
  const make = async (login: string, device: string) => {
    const home = join(root, login);
    const store = await openStore({ url: "sqlite::memory:", clock });
    stores.push(store);
    const project = await store.project.insert({
      id: K,
      name: "Team site",
      goal: "A small site",
      repos: ["team/shared"],
      stage: "build",
      status: "active",
      budget_usd_micro: 50_000_000,
      autonomy_level: 2,
      summary_cache: {},
      data_assets: [],
      settings: {},
      small_project_mode: false,
      active: true,
    });
    const token = http.createToken({ owner: login, kind: "classic", scopes: ["repo"] }).token;
    const host = new GitHubHost({ token, baseUrl: http.baseUrl, clock });
    const board = new StatusBoard({
      store,
      clock,
      host: async () => host,
      writerId: () => device,
      agentName: async () => `${login}'s agent`,
      projectsRoot: join(home, "projects"),
      tell: async () => undefined,
      bodyIntervalMs: 0,
    });
    return { login, store, project, board };
  };
  /** The requests `login` made since `from` (the log's length then). */
  const by = (login: string, from = 0) =>
    http
      .requests()
      .slice(from)
      .filter((r) => r.auth?.login === login);
  return { clock, http, make, by };
}

describe("w8f-feed-tail, wave 8: one permission read per login per read (W8e-left-62)", () => {
  it("Ada's read of the board after Bob's comment reads bob's permission once (before: once for the writer filter and again for the open pull requests' lines)", async () => {
    const { http, make, by } = await world();
    const ada = await make("ada", "dev-ada");
    const bob = await make("bob", "dev-bob");
    const task = await bob.store.task.insert({
      project_id: K,
      title: "Write the about page in about.md",
      outcome: "about.md says who the team is",
      status: "in_progress",
    });
    bob.board.taskStarted(K, task);
    await bob.board.settled();
    // Ada's board knows the issue (her first read finds it); the read counted is her second.
    await ada.board.readBoard(ada.project);
    const from = http.requests().length;
    const read = await ada.board.readBoard(ada.project);
    expect(read.ok).toBe(true);
    expect(read.read?.writers.map((w) => w.login)).toEqual(["bob"]);
    const permissionReads = by("ada", from).filter((r) =>
      r.path.endsWith("/collaborators/bob/permission"),
    );
    expect(permissionReads.map((r) => r.status)).toHaveLength(1);
  });
});

describe("w8f-feed-tail, wave 8: one edits read per covering comment per announceFirst (W8f-left-22)", () => {
  it("Bob holds about.md; Ada's announceFirst of a task on about.md makes one GraphQL edits query for his comment and no REST read of it (its node id comes from the list read)", async () => {
    const { clock, http, make, by } = await world();
    const ada = await make("ada", "dev-ada");
    const bob = await make("bob", "dev-bob");
    const title = "Write the about page in about.md";
    const bobTask = await bob.store.task.insert({
      project_id: K,
      title,
      outcome: "about.md says who the team is",
      status: "in_progress",
    });
    bob.board.taskStarted(K, bobTask);
    await bob.board.settled();
    await clock.advance(5000);
    const adaTask = await ada.store.task.insert({
      project_id: K,
      title,
      outcome: "about.md says who the team is",
      status: "in_progress",
    });
    const from = http.requests().length;
    const kept = await ada.board.announceFirst(ada.project, adaTask);
    expect(kept?.login).toBe("bob");
    const mine = by("ada", from);
    const edits = mine.filter((r) => r.graphql?.operation === "StatusCommentEdits");
    expect(edits, JSON.stringify(mine.map((r) => `${r.method} ${r.path}`))).toHaveLength(1);
    // His comment is not read by itself (her own comment's read is the tamper rule's, as before).
    const his = ada.board.read(K).lastRead?.writers.find((w) => w.login === "bob")?.commentId;
    expect(his).toBeDefined();
    expect(
      mine.filter(
        (r) => r.method === "GET" && r.path === `/repos/team/shared/issues/comments/${his}`,
      ),
    ).toEqual([]);
  });
});
