import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { GitOps, MemoryGitHost, PrTaskExecutor } from "@forerunner/capabilities";
import { join, run } from "@forerunner/platform";
import type { TaskRow } from "@forerunner/state";
import { openStore, type StateStore } from "@forerunner/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadTaskDisplayContext } from "../src/daemon/task-display.ts";
import { taskDisplay } from "../src/daemon/task-words.ts";
import { GitDiffPort } from "../src/loop/critic.ts";
import { FolderWatch } from "../src/loop/folder-watch.ts";
import { FolderWriters } from "../src/loop/folder-writers.ts";
import { scriptsBefore } from "../src/loop/project-checks.ts";
import { linkedFolderHold, linkedFolderOf, projectFolderOf } from "../src/loop/project-folder.ts";
import { TaskTakeOut } from "../src/loop/take-out.ts";
import { harness } from "./helpers.ts";

/**
 * W1 (ADR 0127): a project linked to the person's own folder does its work in that folder. Before,
 * its runs got no folder at all ("no worktree for this run", every path refused; F116). The folder
 * stays the person's: no `.git`, no `.gitignore` and no marker of Forerunner's appears in it, and
 * git of their own (its commits and what they staged) is as it was.
 */
const roots: string[] = [];
const stores: StateStore[] = [];
afterEach(async () => {
  for (const s of stores.splice(0)) await s.close();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

const git = async (cwd: string, ...args: string[]) =>
  (
    await run(["git", "-c", "user.name=Ada", "-c", "user.email=ada@x.test", ...args], {
      cwd,
      env: { ...process.env, GIT_DIR: undefined, GIT_WORK_TREE: undefined },
    })
  ).stdout;

/** Ada's folder with a page in it, and a project linked to it. */
async function world(opts: { git?: boolean } = {}) {
  const h = harness();
  const root = mkdtempSync(join(tmpdir(), "fr-own "));
  roots.push(root);
  const folder = join(root, "Mein Büro", "shop site");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "index.html"), "<h1>Shop</h1>\n", "utf8");
  if (opts.git) {
    await git(folder, "init", "-q", "-b", "main");
    await git(folder, "add", "-A");
    await git(folder, "commit", "-q", "-m", "Ada's own commit");
    // Ada is in the middle of something: one change staged, one not.
    writeFileSync(join(folder, "prices.txt"), "soap 3\n", "utf8");
    await git(folder, "add", "prices.txt");
    writeFileSync(join(folder, "notes.txt"), "call the printer\n", "utf8");
  }
  const projectsRoot = join(root, "data", "projects");
  const store = await openStore({ url: "sqlite::memory:", clock: h.clock });
  stores.push(store);
  const project = await store.project.insert({ name: "Shop", repos: [folder] });
  const task = async (title: string) =>
    store.task.insert({ project_id: project.id, title, outcome: title, status: "in_progress" });
  const work = (
    t: TaskRow,
    change: (dir: string) => void | Promise<void>,
    o: { others?: string[]; writers?: FolderWriters } = {},
  ) =>
    new PrTaskExecutor({
      store,
      clock: h.clock,
      host: new MemoryGitHost("ada"),
      inner: {
        execute: async () => ({ outcome: "failed", summary: "no folder", costUsdMicro: 0 }),
        withWorktree: (dir) => ({
          execute: async () => {
            await change(dir);
            return { outcome: "done", summary: "done", costUsdMicro: 0 };
          },
        }),
      },
      repoFor: async () => null,
      workspaceFor: async () => projectFolderOf(projectsRoot, project),
      workspaceHold: async () => linkedFolderHold(project),
      ...(o.others ? { changedByOthers: () => ({ files: o.others ?? [], shared: [] }) } : {}),
      ...(o.writers
        ? { changedByOthers: (dir, files, since) => o.writers?.others(dir, files, since) as never }
        : {}),
      folderWorkIs: (id, state) => store.task.setFolderWork(id, state),
      worktreeRoot: join(root, "worktrees"),
    }).execute({
      task: t,
      session: {} as never,
      token: {} as never,
      budget: {} as never,
      item: { taskId: t.id, title: t.title, specialist: "coder", estimateUsdMicro: 1 },
      signal: new AbortController().signal,
    });
  return { root, folder, projectsRoot, store, project, task, work };
}

/** The executor as the daemon has it between runs: for a cancel, or Take this work out. */
const executorOf = (w: Awaited<ReturnType<typeof world>>) =>
  new PrTaskExecutor({
    store: w.store,
    clock: harness().clock,
    host: new MemoryGitHost("ada"),
    inner: { execute: async () => ({ outcome: "done", summary: "", costUsdMicro: 0 }) },
    repoFor: async () => null,
    workspaceFor: async () => projectFolderOf(w.projectsRoot, w.project),
    folderWorkIs: (id, state) => w.store.task.setFolderWork(id, state),
    worktreeRoot: join(w.root, "worktrees"),
  });
/** Where the task's work is, as its row and its drawer read it. */
const where = async (w: Awaited<ReturnType<typeof world>>, t: TaskRow) =>
  (await w.store.task.mustGet(t.id)).folder_work;

describe("a project linked to the person's own folder works in that folder (W1)", () => {
  it("without git: the task changes the file in place, the review reads exactly that change, and nothing of Forerunner's is left in the folder", async () => {
    const w = await world();
    const t = await w.task("Add a footer");
    const result = await w.work(t, (dir) =>
      writeFileSync(join(dir, "index.html"), "<h1>Shop</h1>\n<footer>Hi</footer>\n", "utf8"),
    );
    expect(result).toMatchObject({
      outcome: "done",
      worktree: w.folder,
      changedFiles: ["index.html"],
    });
    expect(readFileSync(join(w.folder, "index.html"), "utf8")).toContain("<footer>Hi</footer>");
    const diff = await new GitDiffPort(run).diffFor(t, w.folder);
    expect(diff?.changedFiles).toEqual(["index.html"]);
    expect(diff?.diff).toContain("+<footer>Hi</footer>");
    expect(readdirSync(w.folder)).toEqual(["index.html"]);
  });

  it("with the person's own git: their commits, their branch and what they staged are as they were", async () => {
    const w = await world({ git: true });
    const before = {
      head: await git(w.folder, "rev-parse", "HEAD"),
      log: await git(w.folder, "log", "--all", "--format=%H %s"),
      staged: await git(w.folder, "diff", "--cached"),
      config: readFileSync(join(w.folder, ".git", "config"), "utf8"),
    };
    const t = await w.task("Add a footer");
    const result = await w.work(t, (dir) =>
      writeFileSync(join(dir, "footer.html"), "Hi\n", "utf8"),
    );
    // The task's change is the task's alone, not what Ada had under way.
    expect(result.changedFiles).toEqual(["footer.html"]);
    expect({
      head: await git(w.folder, "rev-parse", "HEAD"),
      log: await git(w.folder, "log", "--all", "--format=%H %s"),
      staged: await git(w.folder, "diff", "--cached"),
      config: readFileSync(join(w.folder, ".git", "config"), "utf8"),
    }).toEqual(before);
    expect(await git(w.folder, "status", "--porcelain")).toBe(
      "A  prices.txt\n?? footer.html\n?? notes.txt\n",
    );
  });

  it("a second task's change is its own, and the checks compare with the folder before the task", async () => {
    const w = await world();
    const first = await w.task("Add a test script");
    await w.work(first, (dir) =>
      writeFileSync(join(dir, "package.json"), '{"scripts":{"test":"node --test"}}\n', "utf8"),
    );
    const second = await w.task("Write the about page");
    const result = await w.work(second, (dir) =>
      writeFileSync(join(dir, "about.html"), "About\n", "utf8"),
    );
    expect(result.changedFiles).toEqual(["about.html"]);
    expect(await scriptsBefore(w.folder, second.id, run)).toEqual({
      scripts: { test: "node --test" },
    });
    expect(await scriptsBefore(w.folder, first.id, run)).toEqual({ scripts: {} });
  });

  it("the folder watch reads what the person's own .gitignore leaves out", async () => {
    const w = await world();
    writeFileSync(join(w.folder, ".gitignore"), "out/\n", "utf8");
    await w.work(await w.task("Add a page"), () => undefined);
    const held = await new FolderWatch(w.folder).hold({ subject: "the test run" });
    mkdirSync(join(w.folder, "out"));
    writeFileSync(join(w.folder, "out", "build.js"), "x\n", "utf8");
    writeFileSync(join(w.folder, "left-behind.txt"), "x\n", "utf8");
    const released = await held.release();
    expect(JSON.stringify(released)).toContain("left-behind.txt");
    expect(JSON.stringify(released)).not.toContain("build.js");
  });

  it("caches a command leaves are not the task's change, and no .gitignore is written for them", async () => {
    const w = await world();
    const result = await w.work(await w.task("Install"), (dir) => {
      mkdirSync(join(dir, "node_modules", "x"), { recursive: true });
      writeFileSync(join(dir, "node_modules", "x", "index.js"), "1\n", "utf8");
      writeFileSync(join(dir, "app.js"), "1\n", "utf8");
    });
    expect(result.changedFiles).toEqual(["app.js"]);
    expect(existsSync(join(w.folder, ".gitignore"))).toBe(false);
  });

  it("a cancelled task's work is taken out of the folder, and Undo brings it back", async () => {
    const w = await world();
    const t = await w.task("Add a footer");
    await w.work(t, (dir) => writeFileSync(join(dir, "footer.html"), "Hi\n", "utf8"));
    const exec = executorOf(w);
    expect(await exec.setAside(t)).toEqual(["footer.html"]);
    expect(existsSync(join(w.folder, "footer.html"))).toBe(false);
    expect(await exec.bringBack(t)).toEqual({ result: "restored", files: ["footer.html"] });
    expect(readFileSync(join(w.folder, "footer.html"), "utf8")).toBe("Hi\n");
  });

  it("a folder that is gone is said in words with what to do; it is never made anew and nothing runs", async () => {
    const w = await world();
    rmSync(w.folder, { recursive: true });
    let ran = false;
    const result = await w.work(await w.task("Add a footer"), () => {
      ran = true;
    });
    expect(result.outcome).toBe("needs_human");
    expect(result.summary).toContain(`The project's folder "${w.folder}" is not there now`);
    expect(result.summary).toContain("Then try again.");
    expect(ran).toBe(false);
    expect(existsSync(w.folder)).toBe(false);
  });

  it("only a link that is a folder is one; a repository's name is not", () => {
    expect(linkedFolderOf({ repos: ["ada/shop"] })).toBeNull();
    expect(linkedFolderOf({ repos: [] })).toBeNull();
    expect(linkedFolderHold({ repos: ["ada/shop"] })).toBeNull();
    expect(linkedFolderHold({ repos: ["~/shop"] })).toContain("full path");
  });
});

describe("Take this work out, in the project's folder (W1)", () => {
  const read = (w: { folder: string }, f: string) => readFileSync(join(w.folder, f), "utf8");
  const page = (lines: string[]) => `${lines.join("\n")}\n`;

  it("takes out exactly one task's work, keeps what a later task and the person did, and puts it back", async () => {
    const w = await world();
    const top = ["<h1>Shop</h1>", "1", "2", "3", "4", "5", "6", "7", "8", "9", "<p>end</p>"];
    writeFileSync(join(w.folder, "index.html"), page(top), "utf8");
    const nav = await w.task("Add a menu");
    await w.work(nav, (dir) => {
      writeFileSync(join(dir, "index.html"), page(["<nav/>", ...top]), "utf8");
      mkdirSync(join(dir, "img"));
      writeFileSync(join(dir, "img", "logo.svg"), "<svg/>\n", "utf8");
    });
    const foot = await w.task("Add a footer");
    await w.work(foot, (dir) =>
      writeFileSync(join(dir, "index.html"), page(["<nav/>", ...top, "<footer/>"]), "utf8"),
    );
    writeFileSync(join(w.folder, "mine.txt"), "Ada's\n", "utf8");

    const ex = executorOf(w);
    expect([await where(w, nav), await where(w, foot)]).toEqual(["in", "in"]);
    expect(await ex.takeOutOfFolder(nav)).toEqual({
      result: "moved",
      files: ["img/logo.svg", "index.html"],
      kept: [],
      // It changed index.html after this one: the answer names it, to be checked.
      later: [foot.id],
    });
    expect(read(w, "index.html")).toBe(page([...top, "<footer/>"]));
    expect(existsSync(join(w.folder, "img"))).toBe(false);
    expect(read(w, "mine.txt")).toBe("Ada's\n");
    expect(await where(w, nav)).toBe("out");
    // A second press finds nothing more to take out.
    expect(await ex.takeOutOfFolder(nav)).toEqual({ result: "nothing" });

    expect(await ex.putBackInFolder(nav)).toMatchObject({ result: "moved", kept: [] });
    expect(read(w, "index.html")).toBe(page(["<nav/>", ...top, "<footer/>"]));
    expect(read(w, "img/logo.svg")).toBe("<svg/>\n");
    expect(await where(w, nav)).toBe("in");
    // And out again after that.
    expect(await ex.takeOutOfFolder(nav)).toMatchObject({ result: "moved" });
    expect(read(w, "index.html")).toBe(page([...top, "<footer/>"]));
  });

  it("where the same line changed since, the file stays as it is and the earlier version is beside it", async () => {
    const w = await world();
    const t = await w.task('Say: "hello"?');
    await w.work(t, (dir) =>
      writeFileSync(join(dir, "index.html"), "<h1>Hello shop</h1>\n", "utf8"),
    );
    writeFileSync(join(w.folder, "index.html"), "<h1>Ada's own title</h1>\n", "utf8");
    expect(await executorOf(w).takeOutOfFolder(t)).toEqual({
      result: "moved",
      files: [],
      kept: [{ file: "index.html", beside: "index (before Say hello).html" }],
      later: [],
    });
    // Nothing left the folder, so nothing says it did.
    expect(await where(w, t)).toBe("in");
    expect(read(w, "index.html")).toBe("<h1>Ada's own title</h1>\n");
    expect(read(w, "index (before Say hello).html")).toBe("<h1>Shop</h1>\n");
  });

  it("gives back a file's exact bytes: line ends, another encoding and a picture, whatever .gitattributes say", async () => {
    const w = await world();
    const was = {
      "notes.txt": Buffer.from("one\r\ntwo\r\n"),
      "alt.txt": Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0d, 0x0a]),
      "pic.png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 0xff, 0x0d, 0x0a]),
    };
    writeFileSync(join(w.folder, ".gitattributes"), "* text=auto eol=lf\n*.png filter=lfs\n");
    for (const [f, b] of Object.entries(was)) writeFileSync(join(w.folder, f), b);
    const t = await w.task("Rewrite everything");
    await w.work(t, (dir) => {
      writeFileSync(join(dir, "notes.txt"), "three\n");
      writeFileSync(join(dir, "pic.png"), Buffer.from([1, 2, 3]));
      rmSync(join(dir, "alt.txt"));
    });
    expect(await executorOf(w).takeOutOfFolder(t)).toMatchObject({ kept: [] });
    for (const [f, b] of Object.entries(was)) expect(readFileSync(join(w.folder, f))).toEqual(b);
  });

  it("names with umlauts and quotes are files like any other: changed, the person's, taken out", async () => {
    const w = await world();
    const names = ["Preisliste für März.txt", "Ada's (neu).txt"];
    const t = await w.task("Write the price list");
    const result = await w.work(
      t,
      (dir) => {
        for (const n of names) writeFileSync(join(dir, n), `${n}\n`);
        writeFileSync(join(dir, "Notizen Büro.txt"), "Ada's\n");
      },
      { others: ["Notizen Büro.txt"] },
    );
    expect(result.changedFiles?.sort()).toEqual([...names].sort());
    const diff = await new GitDiffPort(run).diffFor(t, w.folder);
    expect([...(diff?.changedFiles ?? [])].sort()).toEqual([...names].sort());
    expect(await executorOf(w).takeOutOfFolder(t)).toMatchObject({ files: [...names].sort() });
    expect(readdirSync(w.folder).sort()).toEqual(["Notizen Büro.txt", "index.html"]);
  });

  it("a task done in two runs is taken out as a whole; done again after that, only the new work counts", async () => {
    const w = await world();
    const t = await w.task("Write two pages");
    await w.work(t, (dir) => writeFileSync(join(dir, "a.html"), "a\n"));
    await w.work(t, (dir) => writeFileSync(join(dir, "b.html"), "b\n"));
    const ex = executorOf(w);
    expect(await ex.takeOutOfFolder(t)).toMatchObject({ files: ["a.html", "b.html"], kept: [] });
    expect(readdirSync(w.folder)).toEqual(["index.html"]);
    await w.work(t, (dir) => writeFileSync(join(dir, "c.html"), "c\n"));
    expect(await executorOf(w).takeOutOfFolder(t)).toMatchObject({ files: ["c.html"], kept: [] });
    expect(readdirSync(w.folder)).toEqual(["index.html"]);
  });

  it("a cancelled task has nothing to take out until its cancel is undone", async () => {
    const w = await world();
    const t = await w.task("Add a page");
    await w.work(t, (dir) => writeFileSync(join(dir, "a.html"), "a\n"));
    const ex = executorOf(w);
    await ex.setAside(t);
    expect(await ex.takeOutOfFolder(t)).toEqual({ result: "nothing" });
    expect(await where(w, t)).toBeNull();
    await ex.bringBack(t);
    expect(await where(w, t)).toBe("in");
    expect(await ex.takeOutOfFolder(t)).toMatchObject({ files: ["a.html"] });
  });

  it("is refused while another task works in the folder, and one that starts meanwhile waits for it", async () => {
    const w = await world();
    const t = await w.task("Add a page");
    await w.work(t, (dir) => writeFileSync(join(dir, "a.html"), "a\n"));
    const ex = executorOf(w);
    expect(await ex.takeOutOfFolder(t, async () => true)).toEqual({ result: "busy" });
    expect(existsSync(join(w.folder, "a.html"))).toBe(true);

    let go = () => {};
    const asked = new Promise<void>((r) => {
      go = r;
    });
    const out = ex.takeOutOfFolder(t, async () => {
      await asked;
      return false;
    });
    const seen: boolean[] = [];
    const next = w.work(await w.task("Another page"), (dir) => {
      seen.push(existsSync(join(dir, "a.html")));
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(seen).toEqual([]);
    go();
    expect(await out).toMatchObject({ result: "moved" });
    await next;
    expect(seen).toEqual([false]);
  });

  /** Two pages of one task, and a write that fails on the second (Windows: open in Word). */
  async function stuckWorld() {
    const w = await world();
    writeFileSync(join(w.folder, "about.html"), "about\n");
    const t = await w.task("Rewrite both");
    await w.work(t, (dir) => {
      for (const f of ["about.html", "index.html"]) writeFileSync(join(dir, f), "new\n");
    });
    const real = Reflect.get(GitOps.prototype, "writeBlob") as (...a: unknown[]) => Promise<void>;
    let writes = 0;
    const spy = vi.spyOn(GitOps.prototype as unknown as { writeBlob: typeof real }, "writeBlob");
    spy.mockImplementation(async function (this: unknown, ...a: unknown[]) {
      if (++writes === 2) throw new Error("EBUSY: resource busy or locked");
      return real.apply(this, a);
    });
    return { w, t, spy };
  }

  it("a file that cannot be written leaves the whole folder as it was; the next press takes it out", async () => {
    const { w, t, spy } = await stuckWorld();
    writeFileSync(join(w.folder, "mine.txt"), "Ada's\n");
    const ex = executorOf(w);
    expect(await ex.takeOutOfFolder(t)).toEqual({ result: "stuck" });
    for (const f of ["about.html", "index.html"]) expect(read(w, f)).toBe("new\n");
    expect(read(w, "mine.txt")).toBe("Ada's\n");
    expect(await where(w, t)).toBe("in");
    spy.mockRestore();
    expect(await ex.takeOutOfFolder(t)).toMatchObject({ files: ["about.html", "index.html"] });
    expect(read(w, "about.html")).toBe("about\n");
  });

  it("one the app died in is finished by the next press, and Put it back brings all of it back", async () => {
    const { w, t, spy } = await stuckWorld();
    const reset = vi.spyOn(GitOps.prototype, "resetHard").mockRejectedValue(new Error("killed"));
    await expect(executorOf(w).takeOutOfFolder(t)).rejects.toThrow("killed");
    expect([read(w, "about.html"), read(w, "index.html")]).toEqual(["about\n", "new\n"]);
    spy.mockRestore();
    reset.mockRestore();
    const ex = executorOf(w);
    expect(await ex.takeOutOfFolder(t)).toMatchObject({
      files: ["about.html", "index.html"],
      kept: [],
    });
    expect([read(w, "about.html"), read(w, "index.html")]).toEqual(["about\n", "<h1>Shop</h1>\n"]);
    expect(await ex.putBackInFolder(t)).toMatchObject({ files: ["about.html", "index.html"] });
    for (const f of ["about.html", "index.html"]) expect(read(w, f)).toBe("new\n");
  });

  it("work the person undid by hand is gone: nothing more is offered", async () => {
    const w = await world();
    const t = await w.task("Add a page");
    await w.work(t, (dir) => writeFileSync(join(dir, "a.html"), "a\n"));
    rmSync(join(w.folder, "a.html"));
    expect(await executorOf(w).takeOutOfFolder(t)).toMatchObject({ files: [], kept: [] });
    expect(await where(w, t)).toBeNull();
  });
});

describe("Take this work out and Put it back, as the app answers them (W1)", () => {
  /** A done task with a later one on the same page, and the service the routes call. */
  async function app() {
    const w = await world();
    const human = await w.store.human.insert({ name: "Ada", email: "ada@example.test" });
    const agent = await w.store.agent.insert({ name: "Alice", owner_human_id: human.id });
    const first = await w.task("Add a menu");
    const page = (...l: string[]) =>
      writeFileSync(join(w.folder, "index.html"), `${l.join("\n")}\n`);
    page("<h1>Shop</h1>", "1", "2", "3", "4", "5", "6");
    await w.work(first, () => page("<nav/>", "<h1>Shop</h1>", "1", "2", "3", "4", "5", "6"));
    const second = await w.task("Add a footer");
    await w.work(second, () =>
      page("<nav/>", "<h1>Shop</h1>", "1", "2", "3", "4", "5", "6", "<footer/>"),
    );
    for (const t of [first, second]) await w.store.task.patch(t.id, { status: "done" });
    const service = new TaskTakeOut({
      store: w.store,
      host: new MemoryGitHost("ada"),
      git: executorOf(w),
      folderHold: async () => linkedFolderHold(w.project),
      humanId: human.id,
      agentId: agent.id,
    });
    const display = async (t: TaskRow) => {
      const rows = await w.store.task.forProject(w.project.id, {}, { limit: 100 });
      const ctx = await loadTaskDisplayContext(w.store, rows, true);
      const d = taskDisplay(rows.find((r) => r.id === t.id) as TaskRow, ctx);
      return [d.label, d.takeOut?.state, d.takeOut?.where];
    };
    return { ...w, first, second, service, display };
  }

  it("says what went and which later task to check; the row then offers Put it back, which brings it back", async () => {
    const a = await app();
    expect(await a.display(a.first)).toEqual(["Done", "offered", "folder"]);
    expect(await a.service.takeOut(a.first.id)).toEqual({
      state: "taken_out",
      sentence:
        'Took "Add a menu" out of the folder (1 file). Check "Add a footer": it came later and may need it.',
      number: null,
      url: null,
      builtOn: ["Add a footer"],
    });
    expect(readFileSync(join(a.folder, "index.html"), "utf8")).toMatch(/^<h1>[\s\S]*<footer\/>\n$/);
    expect(await a.display(a.first)).toEqual(["Taken out of the folder", "out", "folder"]);
    expect((await a.service.takeOut(a.first.id)).sentence).toBe(
      'The work of "Add a menu" is out of the folder already.',
    );
    expect(await a.service.putBack(a.first.id)).toMatchObject({
      state: "put_back",
      sentence: '"Add a menu" is back in the folder (1 file).',
    });
    expect(readFileSync(join(a.folder, "index.html"), "utf8")).toMatch(/^<nav\/>/);
    expect(await a.display(a.first)).toEqual(["Done", "offered", "folder"]);
    expect((await a.service.putBack(a.first.id)).sentence).toBe(
      'The work of "Add a menu" was not taken out of the folder.',
    );
  });

  it("where the person changed the same line since, it says what stays and where the earlier version is", async () => {
    const a = await app();
    writeFileSync(join(a.folder, "index.html"), "Ada's own page\n");
    expect(await a.service.takeOut(a.first.id)).toMatchObject({
      state: "conflict",
      sentence:
        '"Add a menu" could not be taken out by itself. index.html changed again since on the same lines, so it stays as it is; how it was before is in "index (before Add a menu).html".',
    });
    expect((await a.display(a.first))[1]).toBe("offered");
  });

  it("is refused in words while another task works there, when the folder is gone, and with nothing to take out", async () => {
    const a = await app();
    const now = await a.task("Fix the prices");
    expect((await a.service.takeOut(a.first.id)).sentence).toBe(
      '"Fix the prices" is being worked on in this folder: take "Add a menu" out once it is done.',
    );
    await a.store.task.patch(now.id, { status: "in_review" });
    expect(await a.service.takeOut(a.first.id)).toMatchObject({
      state: "refused",
      sentence:
        '"Fix the prices" is being reviewed in this folder: take "Add a menu" out once it is done.',
    });
    // One that ended with nothing in the folder offers nothing.
    await a.store.task.patch(now.id, { status: "done" });
    expect(await a.display(now)).toEqual(["Done", undefined, undefined]);
    expect((await a.service.takeOut(now.id)).sentence).toBe(
      '"Fix the prices" has no pull request, so there is nothing to take out of main.',
    );
    rmSync(a.folder, { recursive: true, force: true });
    expect((await a.service.takeOut(a.first.id)).sentence).toContain("is not there now");
    expect(existsSync(a.folder)).toBe(false);
  });

  it("a failed or cancelled task that left work in the folder offers it too, and once the project is on GitHub nothing does", async () => {
    const a = await app();
    await a.store.task.patch(a.first.id, { status: "failed", reason: "" });
    expect(await a.display(a.first)).toEqual(["Failed", "offered", "folder"]);
    await a.store.task.patch(a.first.id, { status: "cancelled" });
    expect((await a.service.takeOut(a.first.id)).state).toBe("taken_out");
    expect(await a.display(a.first)).toEqual(["Cancelled", "out", "folder"]);
    await a.store.project.patch(a.project.id, { repos: ["ada/shop"] });
    expect(await a.display(a.second)).toEqual(["Done", undefined, undefined]);
  });
});

describe("what the person changes in the folder while a task runs stays theirs (W1)", () => {
  const at = (file: string, ms: number) => utimesSync(file, new Date(ms), new Date(ms));

  it("a file no step of the run wrote is the person's; when a command may have written it, it is the task's", () => {
    const dir = mkdtempSync(join(tmpdir(), "fr-own "));
    roots.push(dir);
    let now = 1_000_000_000_000;
    const start = now;
    const writers = new FolderWriters(() => now);
    for (const f of ["page.html", "built.js", "mine.txt", "moved-in.txt"])
      writeFileSync(join(dir, f), f);
    const files = ["page.html", "built.js", "mine.txt", "moved-in.txt", "gone.txt"];
    const all = () => writers.others(dir, files, start).files;
    // No step seen at all: everything is the run's.
    expect(all()).toEqual([]);
    const steps = (command = true) => {
      now = start + 10_000;
      writers.begin(dir, ["page.html"])();
      now = start + 20_000;
      const ran = command ? writers.begin(dir) : undefined;
      now = start + 40_000;
      ran?.();
      now = start + 120_000;
    };
    steps();
    at(join(dir, "page.html"), start + 80_000);
    at(join(dir, "built.js"), start + 30_000);
    at(join(dir, "mine.txt"), start + 80_000);
    at(join(dir, "moved-in.txt"), start - 500_000);
    expect(all()).toEqual(["mine.txt"]);
    // A command left running may write at any time.
    steps();
    writers.begin(dir, undefined, { staysOpen: true })();
    now += 60_000;
    at(join(dir, "mine.txt"), now - 30_000);
    expect(all()).toEqual([]);
    // Without a command nothing else can have written, or removed, a file no step named: also
    // one saved in the very second of a step.
    steps(false);
    at(join(dir, "mine.txt"), start + 10_000);
    expect(all()).toEqual(["built.js", "mine.txt", "moved-in.txt", "gone.txt"]);
  });

  /** A run whose steps are `write`s of the page, with what Ada saves in between. */
  async function together(
    script: (page: { write: (text: string) => void; ada: (text: string | null) => void }) => void,
    start: string | null = PAGE,
  ) {
    const w = await world();
    const file = join(w.folder, "index.html");
    if (start === null) rmSync(file);
    else writeFileSync(file, start);
    const writers = new FolderWriters();
    const t = await w.task("Add a menu");
    const work = w.work(
      t,
      (dir) =>
        script({
          write: (text) => {
            const end = writers.begin(dir, ["index.html"]);
            writeFileSync(file, text);
            end();
          },
          ada: (text) => (text === null ? rmSync(file) : writeFileSync(file, text)),
        }),
      { writers },
    );
    return { w, t, result: await work.catch(() => null), file };
  }
  const PAGE = "<h1>Shop</h1>\n1\n2\n3\n4\n5\n6\n7\n8\n";
  const adas = PAGE.replace("Shop", "Ada's shop");

  it("in the page the run changes too, the person's lines are theirs: before its first change, between two and after the last", async () => {
    const menu = (p: string) => `${p}<nav/>\n`;
    for (const [when, script] of [
      ["before", (p) => [p.ada(adas), p.write(menu(adas))]],
      ["between", (p) => [p.write(menu(PAGE)), p.ada(menu(adas)), p.write(`${menu(adas)}<hr/>\n`)]],
      ["after", (p) => [p.write(menu(PAGE)), p.ada(menu(adas))]],
    ] as [string, Parameters<typeof together>[0]][]) {
      const { w, t, result, file } = await together(script);
      expect(result?.changedFiles, when).toEqual(["index.html"]);
      expect(result?.summary, when).toContain(
        "Changed by you too while this task worked on it: index.html.",
      );
      // The review reads the menu alone.
      const diff = await new GitDiffPort(run).diffFor(t, w.folder);
      expect(diff?.diff, when).toContain("+<nav/>");
      expect(diff?.diff, when).not.toContain("Shop");
      expect(await executorOf(w).takeOutOfFolder(t), when).toMatchObject({ kept: [] });
      expect(readFileSync(file, "utf8"), when).toBe(adas);
    }
  });

  it("a page the person removed or put back as it was after the run's change is no work of the task", async () => {
    for (const ends of [null, PAGE]) {
      const { w, t, result } = await together((p) => [p.write("new\n"), p.ada(ends)]);
      expect(result?.changedFiles).toBeUndefined();
      expect(await where(w, t)).toBeNull();
    }
  });

  it("on the very lines the run changed, what the person wrote wins; the rest stays the task's", async () => {
    const { w, t, result, file } = await together((p) => {
      p.write(`${PAGE.replace("Shop", "Our shop")}<nav/>\n`);
      p.ada(`${adas}<nav/>\n`);
    });
    expect(result?.changedFiles).toEqual(["index.html"]);
    expect(await executorOf(w).takeOutOfFolder(t)).toMatchObject({ files: ["index.html"] });
    expect(readFileSync(file, "utf8")).toBe(adas);
  });

  it("a file the run made and the person changed since is reviewed as the task's, and neither taking it out nor a cancel removes it", async () => {
    const script = (p: Parameters<Parameters<typeof together>[0]>[0], stop = false) => {
      p.write("<h1>About</h1>\n");
      p.ada("<h1>About</h1>\nAda's lines\n");
      p.write("<h1>About</h1>\nAda's lines\n<hr/>\n");
      if (stop) throw new Error("stopped");
    };
    const { w, t, result, file } = await together(script, null);
    expect(result?.changedFiles).toEqual(["index.html"]);
    expect(await executorOf(w).takeOutOfFolder(t)).toMatchObject({
      files: [],
      kept: [{ file: "index.html", beside: null }],
    });
    expect(readFileSync(file, "utf8")).toContain("Ada's lines");
    const cut = await together((p) => script(p, true), null);
    expect(await executorOf(cut.w).setAsideWork(cut.t, { running: true })).toEqual({
      files: [],
      kept: null,
    });
    expect(readFileSync(cut.file, "utf8")).toContain("Ada's lines");
  });

  it("the review, a cancel and Take this work out leave the person's file alone, and the report names it", async () => {
    const w = await world();
    const t = await w.task("Add a footer");
    const result = await w.work(
      t,
      (dir) => {
        writeFileSync(join(dir, "footer.html"), "Hi\n");
        writeFileSync(join(dir, "mine.txt"), "Ada's\n");
      },
      { others: ["mine.txt"] },
    );
    expect(result.changedFiles).toEqual(["footer.html"]);
    expect(result.summary).toContain(
      "Changed in the folder meanwhile, not by this task: mine.txt.",
    );
    const diff = await new GitDiffPort(run).diffFor(t, w.folder);
    expect(diff?.changedFiles).toEqual(["footer.html"]);
    const ex = executorOf(w);
    expect(await ex.setAside(t)).toEqual(["footer.html"]);
    expect(readdirSync(w.folder).sort()).toEqual(["index.html", "mine.txt"]);
  });
});
