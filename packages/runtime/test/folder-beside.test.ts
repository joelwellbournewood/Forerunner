import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { MemoryGitHost, PrTaskExecutor } from "@forerunner/capabilities";
import { dirname, gitFolderOf, join, run } from "@forerunner/platform";
import type { TaskExecutionResult } from "@forerunner/runtime";
import { openStore, type StateStore, type TaskRow } from "@forerunner/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GitDiffPort } from "../src/loop/critic.ts";
import { FolderWriters } from "../src/loop/folder-writers.ts";
import { projectFolderOf } from "../src/loop/project-folder.ts";
import { harness } from "./helpers.ts";

/** ADR 0136: tasks side by side in one folder, each in a copy of it; real files and git. */
const roots: string[] = [];
const stores: StateStore[] = [];
afterEach(async () => {
  for (const s of stores.splice(0)) await s.close();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

type Files = Record<string, string | null>;
function put(dir: string, files: Files) {
  for (const [name, text] of Object.entries(files)) {
    const at = join(dir, name);
    if (text === null) rmSync(at, { force: true });
    else {
      mkdirSync(dirname(at), { recursive: true });
      writeFileSync(at, text);
    }
  }
}
const read = (dir: string, under = ""): Files =>
  Object.fromEntries(
    readdirSync(join(dir, under), { withFileTypes: true })
      .filter((e) => e.name !== ".git")
      .flatMap((e) => {
        const name = under ? `${under}/${e.name}` : e.name;
        return e.isDirectory()
          ? Object.entries(read(dir, name))
          : [[name, readFileSync(join(dir, name), "utf8")] as [string, string]];
      }),
  );

type Work = (dir: string) => void | Promise<void>;

async function world(files: Files) {
  const h = harness();
  const root = mkdtempSync(join(tmpdir(), "fr-beside "));
  roots.push(root);
  const folder = join(root, "Mein Büro", "shop");
  mkdirSync(folder, { recursive: true });
  put(folder, files);
  const store = await openStore({ url: "sqlite::memory:", clock: h.clock });
  stores.push(store);
  const project = await store.project.insert({ name: "Shop", repos: [folder] });
  const worktreeRoot = join(root, "worktrees");
  const work = new Map<string, Work>();
  const executor = new PrTaskExecutor({
    ...{ store, clock: h.clock, host: new MemoryGitHost("ada"), worktreeRoot },
    inner: {
      execute: async () => ({ outcome: "failed", summary: "no folder", costUsdMicro: 0 }),
      withWorktree: (dir) => ({
        execute: async ({ task }) => {
          await work.get(task.id)?.(dir);
          return { outcome: "done", summary: `Wrote ${join(dir, "x")}`, costUsdMicro: 7 };
        },
      }),
    },
    repoFor: async () => null,
    workspaceFor: async () => projectFolderOf(join(root, "projects"), project),
    folderSteps: new FolderWriters(),
    folderWorkIs: (id, state) => store.task.setFolderWork(id, state),
  });
  const task = async (title: string, does: Work = () => undefined) => {
    const t = await store.task.insert({
      ...{ project_id: project.id, title, outcome: title, status: "in_progress" },
    });
    work.set(t.id, does);
    return t;
  };
  const go = (t: TaskRow, beside = true): Promise<TaskExecutionResult> =>
    executor.execute({
      ...{ task: t, session: {} as never, token: {} as never, budget: {} as never, beside },
      item: { taskId: t.id, title: t.title, specialist: "coder", estimateUsdMicro: 1 },
      signal: new AbortController().signal,
    });
  const copies = () =>
    existsSync(join(worktreeRoot, "beside")) ? readdirSync(join(worktreeRoot, "beside")) : [];
  return { root, folder, store, project, executor, task, go, copies };
}

/** Each waits until the others are here too: they really are at work at the same time. */
function meeting(n: number) {
  let here = 0;
  let open = () => {};
  const all = new Promise<void>((r) => {
    open = r;
  });
  return async () => {
    if (++here === n) open();
    await all;
  };
}

const LINES = "1\n2\n3\n4\n5\n6\n7\n8\n9\n";

describe("tasks side by side in the person's folder (ADR 0136)", () => {
  it("both results are in the folder, each reviewed by its own change, each can be taken out", async () => {
    const w = await world({ "index.html": LINES, "old.txt": "old\n" });
    const meet = meeting(2);
    const a = await w.task("Add a footer", async (dir) => {
      await meet();
      expect(dir).not.toBe(w.folder);
      put(dir, { "index.html": `${LINES}footer\n`, "a.txt": "a\n" });
      // Ada works in her folder meanwhile.
      put(w.folder, { "mine.txt": "mine\n" });
    });
    const b = await w.task("Add a menu", async (dir) => {
      await meet();
      // Nothing half done of the other one is seen here.
      expect(Object.keys(read(dir)).sort()).toEqual(["index.html", "old.txt"]);
      put(dir, { "index.html": `menu\n${LINES}`, "old.txt": null });
    });
    const [ra, rb] = await Promise.all([w.go(a), w.go(b)]);
    expect(ra).toMatchObject({
      ...{ outcome: "done", worktree: w.folder, changedFiles: ["a.txt", "index.html"] },
      summary: `Wrote ${join(w.folder, "x")}`,
    });
    expect(rb.changedFiles).toEqual(["index.html", "old.txt"]);
    expect(read(w.folder)).toEqual({
      ...{ "index.html": `menu\n${LINES}footer\n`, "a.txt": "a\n", "mine.txt": "mine\n" },
    });
    expect(w.copies()).toEqual([]);
    const diff = await new GitDiffPort(run).diffFor(b, w.folder);
    const text = JSON.stringify(diff);
    expect(text).toContain("+menu");
    expect(text).not.toContain("+footer");
    expect(text).not.toContain("mine");
    expect(await w.executor.takeOutOfFolder(a)).toMatchObject({ result: "moved" });
    expect(read(w.folder)).toEqual({ "index.html": `menu\n${LINES}`, "mine.txt": "mine\n" });
  });

  it("the same lines: the second one changes nothing and says which files; alone it goes on from the first", async () => {
    const w = await world({ "index.html": "title\n", "b.txt": "b\n" });
    const meet = meeting(2);
    let first = () => {};
    const done = new Promise<void>((r) => {
      first = r;
    });
    const a = await w.task("Red title", async (dir) => {
      await meet();
      put(dir, { "index.html": "red title\n" });
    });
    const b = await w.task("Blue title", async (dir) => {
      await meet();
      await done;
      put(dir, { "index.html": "blue title\n", "b.txt": "b2\n", "new.txt": "n\n" });
    });
    const [ra, rb] = await Promise.all([w.go(a).finally(first), w.go(b)]);
    expect(ra.clash).toBeUndefined();
    expect(rb).toMatchObject({ clash: ["index.html"], costUsdMicro: 7 });
    expect(rb.changedFiles).toBeUndefined();
    expect(read(w.folder)).toEqual({ "index.html": "red title\n", "b.txt": "b\n" });
    expect((await w.store.task.mustGet(b.id)).folder_work).toBeNull();
    expect(await w.executor.canWorkBeside(b)).toBe(true);
    const again = await w.go(b, false);
    expect(again.changedFiles).toEqual(["b.txt", "index.html", "new.txt"]);
    expect(await w.executor.canWorkBeside(b)).toBe(false);
  });

  it("the person's change to the same line while it worked: theirs stays, nothing of the task's goes in", async () => {
    const w = await world({ "index.html": "title\n" });
    const a = await w.task("Red title", (dir) => {
      put(dir, { "index.html": "red\n" });
      put(w.folder, { "index.html": "Ada's\n" });
    });
    expect((await w.go(a)).clash).toEqual(["index.html"]);
    expect(read(w.folder)).toEqual({ "index.html": "Ada's\n" });
  });

  it("what .gitignore names is in the copy too, and what the task makes there comes back", async () => {
    const w = await world({
      ...{ ".gitignore": "node_modules/\nout/\n.env\n", ".env": "KEY=1\n", "a.txt": "a\n" },
      "node_modules/tool/index.js": "tool\n",
    });
    if (process.platform !== "win32") symlinkSync("a.txt", join(w.folder, "link"));
    const a = await w.task("Build it", (dir) => {
      expect(read(dir)["node_modules/tool/index.js"]).toBe("tool\n");
      expect(read(dir)[".env"]).toBe("KEY=1\n");
      put(dir, { "out/page.html": "page\n", "a.txt": "a2\n" });
    });
    expect(await w.go(a)).toMatchObject({ outcome: "done" });
    expect(read(w.folder)).toMatchObject({ "out/page.html": "page\n", "a.txt": "a2\n" });
    expect(existsSync(join(w.folder, ".git"))).toBe(false);
  });

  it("a folder that is a clone: the person's git is as it was", async () => {
    const w = await world({ "a.txt": "a\n" });
    const git = async (...args: string[]) =>
      (
        await run(["git", "-c", "user.name=Ada", "-c", "user.email=ada@x.test", ...args], {
          ...{ cwd: w.folder, env: { ...process.env, GIT_DIR: undefined } },
        })
      ).stdout;
    await git("init", "-q", "-b", "main");
    await git("add", "-A");
    await git("commit", "-q", "-m", "Ada's");
    const a = await w.task("Change a", async (dir) => {
      expect((await run(["git", "log", "--format=%s"], { cwd: dir })).stdout.trim()).toBe("Ada's");
      put(dir, { "a.txt": "a2\n" });
    });
    await w.go(a);
    expect((await git("log", "--format=%s")).trim()).toBe("Ada's");
    expect((await git("status", "--porcelain")).trim()).toBe("M a.txt");
  });

  it("the app dies while two are at work: what they had done is in the folder at the next start", async () => {
    const w = await world({ "a.txt": "a\n", "b.txt": "b\n" });
    const meet = meeting(3);
    const never = new Promise<void>(() => {});
    const does = (file: string) => async (dir: string) => {
      put(dir, { [file]: "half\n" });
      await meet();
      await never;
    };
    const a = await w.task("Change a", does("a.txt"));
    const b = await w.task("Change b", does("b.txt"));
    void w.go(a);
    void w.go(b);
    await meet();
    expect(read(w.folder)).toEqual({ "a.txt": "a\n", "b.txt": "b\n" });
    expect(w.copies()).toHaveLength(2);
    // The app starts again: nothing of the process before is there.
    vi.resetModules();
    const again = await import("@forerunner/capabilities");
    const folders = await import("../src/loop/project-folder.ts");
    const folder = () => folders.projectFolderOf(join(w.root, "projects"), w.project);
    await new again.PrTaskExecutor({
      ...{ store: w.store, clock: harness().clock, host: new MemoryGitHost("ada") },
      inner: { execute: async () => ({ outcome: "done", summary: "", costUsdMicro: 0 }) },
      ...{ repoFor: async () => null, workspaceFor: async () => folder() },
      folderWorkIs: (id, state) => w.store.task.setFolderWork(id, state),
      worktreeRoot: join(w.root, "worktrees"),
    }).settleFolder(folder());
    expect(read(w.folder)).toEqual({ "a.txt": "half\n", "b.txt": "half\n" });
    expect(w.copies()).toEqual([]);
    expect((await w.store.task.mustGet(a.id)).folder_work).toBe("in");
    expect(existsSync(gitFolderOf(w.folder))).toBe(true);
  });
});
