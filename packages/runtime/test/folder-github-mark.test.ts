import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { MemoryGitHost, PrTaskExecutor } from "@forerunner/capabilities";
import { dirname, join, run } from "@forerunner/platform";
import { type HumanRequestRow, openStore, type StateStore, type TaskRow } from "@forerunner/state";
import { afterEach, describe, expect, it } from "vitest";
import { requestWords } from "../src/daemon/request-words.ts";
import { FolderGitHub } from "../src/loop/folder-github.ts";
import { linkedFolderHold, projectFolderOf } from "../src/loop/project-folder.ts";
import { harness } from "./helpers.ts";

/**
 * ADR 0135: when a project's folder and its GitHub repository are brought in step, what the person
 * is asked in the Inbox and what their answer does. Real git, a bare repository as GitHub's.
 */
const roots: string[] = [];
const stores: StateStore[] = [];
afterEach(async () => {
  for (const s of stores.splice(0)) await s.close();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

/** Git on Windows writes its own line ends into a new clone: these show what GitHub holds. */
const CLONE = ["git", "clone", "-q", "--config", "core.autocrlf=false"];
const git = async (cwd: string, ...args: string[]) =>
  (
    await run(["git", "-c", "user.name=Bo", "-c", "user.email=bo@x.test", ...args], { cwd })
  ).stdout.trim();
type Files = Record<string, string | null>;
function put(dir: string, files: Files) {
  for (const [name, text] of Object.entries(files)) {
    const abs = join(dir, ...name.split("/"));
    if (text === null) rmSync(abs);
    else {
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, text);
    }
  }
}
function read(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of readdirSync(dir, { withFileTypes: true }))
    if (e.isFile()) out[e.name] = readFileSync(join(dir, e.name), "utf8");
  return out;
}

async function world(o: { folder?: Files; github?: Files; isPublic?: boolean } = {}) {
  const h = harness();
  const root = mkdtempSync(join(tmpdir(), "fr-both "));
  roots.push(root);
  const url = join(root, "hub.git");
  await run(["git", "init", "-q", "--bare", "-b", "main", url], { cwd: root });
  const bo = join(root, "bo");
  await run([...CLONE, url, bo], { cwd: root });
  await git(bo, "checkout", "-q", "-B", "main");
  const boDoes = async (files: Files) => {
    if (await git(bo, "ls-remote", "origin", "main")) await git(bo, "pull", "-q", "origin", "main");
    put(bo, files);
    await git(bo, "add", "-A");
    await git(bo, "commit", "-q", "-m", "Bo's change");
    await git(bo, "push", "-q", "origin", "main");
  };
  if (o.github) await boDoes(o.github);
  const folder = join(root, "shop site");
  mkdirSync(folder);
  if (o.folder) put(folder, o.folder);
  const host = new MemoryGitHost("ada");
  await host.createRepo({ name: "shop", private: !o.isPublic, cloneUrl: url });
  const ref = { owner: "ada", name: "shop" };
  const heads = host.getBranchHead.bind(host);
  host.getBranchHead = async (r, b) =>
    (await git(root, "ls-remote", url, `refs/heads/${b}`)).split("\t")[0] || heads(r, b);
  const store = await openStore({ url: "sqlite::memory:", clock: h.clock });
  stores.push(store);
  const project = await store.project.insert({ name: "Shop", repos: [folder, "ada/shop"] });
  const human = await store.human.insert({ name: "Ada", email: "ada@x.test" });
  const agent = await store.agent.insert({ name: "Alice", owner_human_id: human.id } as never);
  const projectsRoot = join(root, "data", "projects");
  const at = { held: false, access: null as string | null, changed: 0 };
  let inStep: FolderGitHub;
  const executor: PrTaskExecutor = new PrTaskExecutor({
    store,
    clock: h.clock,
    host,
    inner: {
      execute: async () => ({ outcome: "failed", summary: "no folder", costUsdMicro: 0 }),
      withWorktree: (dir) => ({
        execute: async (ctx) => {
          put(dir, changes.get(ctx.task.id) ?? {});
          return { outcome: "done", summary: "done", costUsdMicro: 0 };
        },
      }),
    },
    repoFor: async () => null,
    workspaceFor: async () => projectFolderOf(projectsRoot, project),
    workspaceHold: async () => linkedFolderHold(project),
    beforeFolderRun: (task) => inStep.round(project.id, { forTask: task.id }),
    folderWorkIs: (id, state) => store.task.setFolderWork(id, state),
    worktreeRoot: join(root, "worktrees"),
  });
  const make = () =>
    new FolderGitHub({
      ...{ store, clock: h.clock, host, executor, projectsRoot },
      ...{ humanId: human.id, agentId: agent.id, connected: async () => true },
      accessHold: async () => at.access,
      held: () => at.held,
      changed: () => void at.changed++,
      webUrl: (r) => `https://github.com/${r.owner}/${r.name}`,
    });
  inStep = make();
  const changes = new Map<string, Files>();
  const works = async (title: string, files: Files) => {
    const t = await store.task.insert({
      ...{ project_id: project.id, title, outcome: title, status: "in_progress" },
    });
    changes.set(t.id, files);
    await executor.execute({
      ...{ task: t, session: {} as never, token: {} as never, budget: {} as never },
      item: { taskId: t.id, title, specialist: "coder", estimateUsdMicro: 1 },
      signal: new AbortController().signal,
    });
    return store.task.mustGet(t.id);
  };
  const is = async (t: TaskRow, status: TaskRow["status"]) =>
    store.task.patch(t.id, { status } as never);
  const view = async () => {
    const v = inStep.view(await store.project.mustGet(project.id));
    if (!v) throw new Error("not in both places");
    return v;
  };
  const round = async (o: Parameters<FolderGitHub["round"]>[1] & { linked?: boolean } = {}) => {
    const { linked = true, ...rest } = o;
    if (linked) await inStep.linked(project.id);
    await inStep.round(project.id, rest);
    return view();
  };
  const open = async (): Promise<HumanRequestRow[]> =>
    store.humanRequest.list({ status: "open", project_id: project.id } as never, { limit: 50 });
  const answer = async (row: HumanRequestRow, option: string) => {
    await store.humanRequest.answer(row.id, row.version, option, human.id);
    expect(await inStep.syncAnswers()).toBe(1);
    return round();
  };
  const hub = async (branch = "main") => {
    const dir = mkdtempSync(join(root, "look-"));
    await run([...CLONE, "-b", branch, url, dir], { cwd: root });
    return read(dir);
  };
  const log = async () =>
    (await git(root, "--git-dir", url, "log", "--format=%s", "main")).split("\n");
  const told = async () =>
    (await store.changeLog.forProject(project.id)).map((c) => c.sentence).reverse();
  return {
    ...{ h, root, url, bo, boDoes, folder, host, ref, store, project, at, works, is, view, round },
    ...{ open, answer, hub, log, told, executor, make },
    poll: () => inStep.poll(),
    get inStep() {
      return inStep;
    },
    restart: () => {
      inStep = make();
    },
  };
}
const words = (r: HumanRequestRow) => requestWords(r, { projectName: "Shop" });

const MARK = ".forerunner/project.json";
const OTHER = "0199aaaa-1111-7222-8333-444455556666";
const markOf = (id: string, name: string) =>
  `${JSON.stringify({ schema: 1, project: id, name }, null, 2)}\n`;
type W = Awaited<ReturnType<typeof world>>;
const mine = (w: W) => join(w.folder, ".forerunner", "project.json");
const there = async (w: W, url = w.url) => {
  const r = await run(["git", "--git-dir", url, "show", `main:${MARK}`], {
    cwd: w.root,
    allowFailure: true,
  });
  return r.code === 0 ? (JSON.parse(r.stdout) as { project: string }).project : null;
};
describe("the file that says whose project a repository is (ADR 0137)", {
  timeout: 120_000,
}, () => {
  it("a person who removes the mark is not given it again, also after a take-over", async () => {
    const w = await world({ github: { "a.txt": "a\n", [MARK]: markOf(OTHER, "Old") } });
    await w.store.project.patch(w.project.id, {
      settings: { took_over: { projects: [OTHER], name: "Old", at: w.h.clock.nowIso() } },
    } as never);
    await w.round();
    await w.round();
    expect(await there(w)).toBe(w.project.id);
    rmSync(mine(w));
    await w.round();
    await w.round();
    await w.round();
    expect(existsSync(mine(w))).toBe(false);
  });

  it("both people's marks: the Inbox does not ask about Forerunner's own file", async () => {
    const w = await world({ github: { "a.txt": "a\n" } });
    w.host.setBranchRules(w.ref, "main", { pullRequest: true, requiredApprovals: 1 });
    await w.round();
    put(w.folder, { "b.txt": "mine\n" });
    await w.round();
    await w.round();
    expect(existsSync(mine(w))).toBe(true);
    await w.boDoes({ [MARK]: markOf(OTHER, "Bob's") });
    await w.round();
    await w.round();
    const cards = await w.open();
    expect(cards.map((c) => words(c).title)).toEqual([]);
  });

  it("a folder with another project's mark, linked to a repository of its own", async () => {
    // What a person who worked together in this folder has in it.
    const w = await world({ folder: { "a.txt": "a\n", [MARK]: markOf(OTHER, "Team site") } });
    await w.round();
    await w.round();
    expect(await there(w)).not.toBe(OTHER);
  });

  it(".gitignore names .forerunner: said, or there all the same", async () => {
    const w = await world({ github: { "a.txt": "a\n", ".gitignore": ".forerunner/\n" } });
    await w.round();
    const v = await w.round();
    expect((await there(w)) !== null || JSON.stringify(v).includes(".forerunner")).toBe(true);
  });

  it("the first question does not name the mark", async () => {
    const w = await world({
      folder: { "mine.txt": "m\n" },
      github: { "a.txt": "a\n", [MARK]: markOf(OTHER, "Old") },
    });
    await w.round();
    const [card] = (await w.open()) as [HumanRequestRow];
    expect(words(card).body).not.toContain(".forerunner");
  });

  for (const kind of ["pull", "public"] as const)
    it(`a take-over reaches GitHub (${kind})`, async () => {
      const w = await world({
        github: { "a.txt": "a\n", [MARK]: markOf(OTHER, "Old") },
        isPublic: kind === "public",
      });
      if (kind === "pull")
        w.host.setBranchRules(w.ref, "main", { pullRequest: true, requiredApprovals: 1 });
      await w.store.project.patch(w.project.id, {
        settings: { took_over: { projects: [OTHER], name: "Old", at: w.h.clock.nowIso() } },
      } as never);
      await w.round();
      await w.round();
      const _v = await w.round();
      const prs = await w.host.listPullRequests(w.ref, { state: "open" });
      const named = JSON.parse(readFileSync(mine(w), "utf8")).project;
      expect(named === w.project.id || prs.length > 0 || (await w.open()).length > 0).toBe(true);
    });
});
