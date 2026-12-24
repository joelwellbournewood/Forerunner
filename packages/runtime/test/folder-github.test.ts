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
import { IN_STEP_BRANCH, MemoryGitHost, PrTaskExecutor } from "@forerunner/capabilities";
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
  await run(["git", "clone", "-q", url, bo], { cwd: root });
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
  const at = { held: false, access: null as string | null };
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
      changed: () => undefined,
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
  const round = async (o: Parameters<FolderGitHub["round"]>[1] = {}) => {
    await inStep.round(project.id, o);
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
    await run(["git", "clone", "-q", "-b", branch, url, dir], { cwd: root });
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

describe("a project's folder and its GitHub repository, brought in step (ADR 0135)", () => {
  it("sends accepted work as a commit with its task's title, never work that waits for its review", async () => {
    const w = await world({ github: { "index.html": "1\n2\n3\n" } });
    expect(await w.round()).toMatchObject({ state: "in_step", reason: null });
    expect(read(w.folder)).toEqual({ "index.html": "1\n2\n3\n" });
    // Somebody changed GitHub: the task starts from that.
    await w.boDoes({ "bo.txt": "his\n" });
    const menu = await w.works("Add a menu", { "index.html": "menu\n1\n2\n3\n" });
    expect(read(w.folder)["bo.txt"]).toBe("his\n");
    await w.is(menu, "needs_human");
    put(w.folder, { "mine.txt": "Ada's\n" });
    expect(await w.round()).toMatchObject({ waiting: ["index.html"], state: "in_step" });
    expect(await w.hub()).toEqual({
      ...{ "index.html": "1\n2\n3\n", "bo.txt": "his\n", "mine.txt": "Ada's\n" },
    });
    await w.is(menu, "in_progress");
    await w.is(menu, "done");
    expect(await w.round()).toMatchObject({ waiting: [] });
    expect((await w.hub())["index.html"]).toBe("menu\n1\n2\n3\n");
    expect((await w.log()).slice(0, 2)).toEqual(["Add a menu", "Change mine.txt"]);
    expect(await w.told()).toEqual([
      "Sent mine.txt to GitHub. Brought index.html and bo.txt from GitHub into the folder.",
      'Sent "Add a menu" (index.html) to GitHub.',
    ]);
    expect(await w.open()).toEqual([]);
  });

  it("a round waits for nobody: a task at work in the folder means no round", async () => {
    const w = await world({ github: { "a.txt": "a\n" } });
    await w.round();
    const t = await w.store.task.insert({
      ...{ project_id: w.project.id, title: "Busy", outcome: "x", status: "in_progress" },
    });
    put(w.folder, { "half.txt": "half\n" });
    await w.round();
    expect(await w.hub()).toEqual({ "a.txt": "a\n" });
    await w.store.task.patch(t.id, { status: "needs_human" } as never);
    await w.round();
    expect(await w.hub()).toEqual({ "a.txt": "a\n", "half.txt": "half\n" });
  });

  it("asks once which version counts, and does what the answer says", async () => {
    const w = await world({ github: { "a.txt": "a\n", "b.txt": "b\n" } });
    await w.round();
    put(w.folder, { "a.txt": "Ada\n", "b.txt": "Ada\n" });
    await w.boDoes({ "a.txt": "Bo\n", "b.txt": "Bo\n" });
    expect((await w.round()).asked).toEqual(["a.txt", "b.txt"]);
    await w.round();
    const cards = await w.open();
    expect(cards).toHaveLength(2);
    const [a, b] = cards as [HumanRequestRow, HumanRequestRow];
    expect(words(a)).toMatchObject({
      title: 'Shop: Which "a.txt" counts?',
      choices: [
        { label: "Keep the folder's", explain: "Your folder's version goes to ada/shop." },
        { label: "Keep GitHub's" },
        { label: "Keep both" },
      ],
    });
    expect(a.steps).toEqual(['"-" is your folder\'s version, "+" is GitHub\'s:', "-Ada", "+Bo"]);
    // It was changed again since the question: the answer is about what was shown.
    await w.answer(a, "Keep the folder's");
    expect((await w.hub())["a.txt"]).toBe("Ada\n");
    await w.answer(b, "Keep both");
    expect(await w.hub()).toEqual(read(w.folder));
    expect(read(w.folder)).toEqual({
      ...{ "a.txt": "Ada\n", "b.txt": "Ada\n", "b (from GitHub).txt": "Bo\n" },
    });
    expect(await w.open()).toEqual([]);
    expect(await w.view()).toMatchObject({ asked: [], state: "in_step" });
  });

  it("an answer about a version that is gone by now asks again; a question nobody needs is closed", async () => {
    const w = await world({ github: { "a.txt": "a\n" } });
    await w.round();
    put(w.folder, { "a.txt": "Ada\n" });
    await w.boDoes({ "a.txt": "Bo\n" });
    await w.round();
    const [card] = (await w.open()) as [HumanRequestRow];
    await w.boDoes({ "a.txt": "Bo again\n" });
    await w.answer(card, "Keep the folder's");
    expect((await w.hub())["a.txt"]).toBe("Bo again\n");
    const again = await w.open();
    expect(again).toHaveLength(1);
    // Ada settles it by hand.
    put(w.folder, { "a.txt": "Bo again\n" });
    await w.round();
    expect(await w.open()).toEqual([]);
  });

  it("many files at once are one question", async () => {
    const files = (t: string) => Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`p${n}.txt`, t]));
    const w = await world({ github: files("a\n") });
    await w.round();
    put(w.folder, files("Ada\n"));
    await w.boDoes(files("Bo\n"));
    await w.round();
    const [card, ...more] = (await w.open()) as [HumanRequestRow];
    expect(more).toEqual([]);
    expect(words(card).title).toBe("Shop: Which version of 5 files counts?");
    expect(card.steps).toHaveLength(5);
    await w.answer(card, "Keep GitHub's");
    expect(read(w.folder)).toEqual(files("Bo\n"));
  });

  it("asks before it puts files on a public repository; a no is kept until the button is pressed", async () => {
    const w = await world({ folder: { "diary.txt": "d\n" }, isPublic: true });
    expect(await w.round()).toMatchObject({ state: "asks" });
    await w.round();
    const [card, ...more] = (await w.open()) as [HumanRequestRow];
    expect(more).toEqual([]);
    expect(words(card).title).toContain("where everyone can read them?");
    expect(await w.answer(card, "Not now")).toMatchObject({ state: "declined" });
    w.restart();
    expect(await w.round()).toMatchObject({ state: "declined" });
    expect(await git(w.root, "ls-remote", w.url)).toBe("");
    expect(await w.round({ askAgain: true })).toMatchObject({ state: "asks" });
    const [again] = (await w.open()) as [HumanRequestRow];
    expect(await w.answer(again, "Yes, keep them in step")).toMatchObject({ state: "in_step" });
    expect(await w.hub()).toEqual({ "diary.txt": "d\n" });
  });

  it("asks before it mixes a folder and a repository that have nothing in common", async () => {
    const w = await world({ folder: { "a.txt": "a\n" }, github: { "b.txt": "b\n" } });
    expect(await w.round()).toMatchObject({ state: "asks" });
    expect(read(w.folder)).toEqual({ "a.txt": "a\n" });
    const [card] = (await w.open()) as [HumanRequestRow];
    expect(words(card).body).toContain("no file in common");
    await w.answer(card, "Yes, keep them in step");
    expect(await w.hub()).toEqual({ "a.txt": "a\n", "b.txt": "b\n" });
  });

  it("an emptied folder: put back, or removed there too, as the person says", async () => {
    const many = Object.fromEntries([...Array(12)].map((_, i) => [`p${i}.txt`, `${i}\n`]));
    const none = Object.fromEntries(Object.keys(many).map((k) => [k, null]));
    const w = await world({ github: many });
    await w.round();
    put(w.folder, none);
    expect(await w.round()).toMatchObject({ state: "asks" });
    const [card] = (await w.open()) as [HumanRequestRow];
    expect(words(card).title).toBe("Shop: 12 of 12 files are gone from your folder");
    await w.answer(card, "Put them back");
    expect(read(w.folder)).toEqual(many);
    put(w.folder, none);
    await w.round();
    const [again] = (await w.open()) as [HumanRequestRow];
    await w.answer(again, "Remove them there too");
    expect(await w.hub()).toEqual({});
    expect(await w.view()).toMatchObject({ state: "in_step" });
  });

  it("where the branch wants a pull request, one carries the changes until it is merged", async () => {
    const w = await world({ github: { "a.txt": "a\n" } });
    w.host.setBranchRules(w.ref, "main", { pullRequest: true, requiredApprovals: 1 });
    await w.round();
    put(w.folder, { "mine.txt": "m\n" });
    const v = await w.round();
    expect(v.pull).toMatchObject({ number: 1, note: expect.stringContaining("approving review") });
    expect(await w.hub()).toEqual({ "a.txt": "a\n" });
    expect(await w.hub(IN_STEP_BRANCH)).toEqual({ "a.txt": "a\n", "mine.txt": "m\n" });
    put(w.folder, { "mine.txt": "more\n" });
    await w.round();
    await w.round();
    expect(await w.host.listPullRequests(w.ref, { state: "all" })).toHaveLength(1);
    expect(await w.told()).toHaveLength(1);
  });

  it("says why nothing goes when GitHub, the folder or the account is in the way, and goes on after", async () => {
    const w = await world({ github: { "a.txt": "a\n" } });
    const getRepo = w.host.getRepo.bind(w.host);
    w.host.getRepo = async () => {
      throw new Error("git ls-remote failed: Could not resolve host: github.com");
    };
    expect(await w.round()).toMatchObject({
      state: "waits",
      reason: expect.stringContaining("by itself"),
    });
    w.at.access = "Your GitHub account cannot see ada/shop.";
    expect(await w.round()).toMatchObject({ reason: expect.any(String) });
    w.host.getRepo = getRepo;
    expect(await w.round()).toMatchObject({ state: "in_step", reason: null });
    rmSync(w.folder, { recursive: true });
    expect(await w.round()).toMatchObject({ state: "stopped" });
    expect(existsSync(w.folder)).toBe(false);
    expect(await w.hub()).toEqual({ "a.txt": "a\n" });
  });

  it("Stop all holds it; another repository starts from nothing", async () => {
    const w = await world({ github: { "a.txt": "a\n" } });
    w.at.held = true;
    expect(await w.round()).toMatchObject({ state: "starting" });
    expect(read(w.folder)).toEqual({});
    w.at.held = false;
    await w.round();
    const other = join(w.root, "other.git");
    await run(["git", "init", "-q", "--bare", "-b", "main", other], { cwd: w.root });
    await w.host.createRepo({ name: "other", private: true, cloneUrl: other });
    await w.store.project.patch(w.project.id, { repos: [w.folder, "ada/other"] });
    expect(await w.round()).toMatchObject({ state: "in_step" });
    expect(await git(w.root, "--git-dir", other, "ls-tree", "--name-only", "main")).toBe("a.txt");
    expect(read(w.folder)).toEqual({ "a.txt": "a\n" });
  });
});
