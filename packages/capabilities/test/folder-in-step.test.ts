import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, keepHistoryOutside, run, useNameRulesOf } from "@forerunner/platform";
import { afterEach, describe, expect, it } from "vitest";
import { FolderWriters } from "../../runtime/src/loop/folder-writers.ts";
import {
  FolderInStep,
  type InStepAnswer,
  type InStepRequest,
  type InStepRound,
  prepareOutsideHistory,
} from "../src/index.ts";

/**
 * ADR 0135: Ada's folder and the project's GitHub repository (a bare one here), kept in step with
 * real git. Bo works on GitHub through a clone of his own.
 */
const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

/** Git on Windows writes its own line ends into a new clone: these show what GitHub holds. */
const CLONE = ["git", "clone", "-q", "--config", "core.autocrlf=false"];
const git = async (cwd: string, ...args: string[]) =>
  (
    await run(
      [
        "git",
        "-c",
        "user.name=Bo",
        "-c",
        "user.email=bo@x.test",
        "-c",
        "core.autocrlf=false",
        ...args,
      ],
      { cwd },
    )
  ).stdout;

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
function read(dir: string, at = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of readdirSync(join(dir, at), { withFileTypes: true })) {
    const name = at ? `${at}/${e.name}` : e.name;
    if (e.name === ".git") continue;
    if (e.isDirectory()) Object.assign(out, read(dir, name));
    else if (e.isFile()) out[name] = readFileSync(join(dir, name), "utf8");
  }
  return out;
}

async function world(o: { folder?: Files; github?: Files; clone?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), "fr-step "));
  roots.push(root);
  const url = join(root, "hub.git");
  await run(["git", "init", "-q", "--bare", "-b", "main", url], { cwd: root });
  const bo = join(root, "bo");
  await run([...CLONE, url, bo], { cwd: root });
  await git(bo, "checkout", "-q", "-B", "main");
  const boDoes = async (files: Files, message = "Bo's change") => {
    if ((await git(bo, "ls-remote", "origin", "main")).trim())
      await git(bo, "pull", "-q", "origin", "main");
    put(bo, files);
    await git(bo, "add", "-A");
    await git(bo, "commit", "-q", "-m", message);
    await git(bo, "push", "-q", "origin", "main");
  };
  if (o.github) await boDoes(o.github);
  const folder = join(root, "Mein Büro");
  if (o.clone) await run([...CLONE, url, folder], { cwd: root });
  else mkdirSync(folder);
  if (o.folder) put(folder, o.folder);
  const history = join(root, "data", "history");
  keepHistoryOutside(folder, history);
  const work = new FolderInStep({ cwd: folder, identity: { name: "Fora", email: "f@x.test" } });
  await work.init("main");
  prepareOutsideHistory(folder);
  const round = (more: Partial<InStepRequest> = {}) =>
    work.round({ url, branch: "main", message: (f) => `Changes: ${f.join(", ")}`, ...more });
  const ok = async (more: Partial<InStepRequest> = {}) => {
    const r = await round(more);
    if (r.result !== "done") throw new Error(JSON.stringify(r));
    return r as Extract<InStepRound, { result: "done" }>;
  };
  const hub = async (branch = "main") => {
    const dir = mkdtempSync(join(root, "look-"));
    await run([...CLONE, "-b", branch, url, dir], { cwd: root });
    return read(dir);
  };
  const task = async (id: string, change: Files) => {
    const run_ = await work.startRun({ id, title: `Task ${id}` }, undefined);
    put(folder, change);
    await work.endRun(run_, undefined, { reviewed: true });
  };
  return { root, url, bo, boDoes, folder, work, round, ok, hub, task };
}

describe("a folder and GitHub kept in step (ADR 0135)", { timeout: 120_000 }, () => {
  it("brings an empty folder what GitHub holds, and an empty repository what the folder holds", async () => {
    const a = await world({ github: { "index.html": "hi\n", "docs/plan.md": "plan\n" } });
    expect(await a.ok()).toMatchObject({
      down: ["docs/plan.md", "index.html"],
      up: [],
      first: true,
      common: true,
    });
    expect(read(a.folder)).toEqual({ "index.html": "hi\n", "docs/plan.md": "plan\n" });
    expect(await a.ok()).toMatchObject({ down: [], up: [], first: false });

    const b = await world({ folder: { "index.html": "hi\n", "Räume.txt": "2\n" } });
    expect(await b.ok()).toMatchObject({ up: ["Räume.txt", "index.html"], down: [] });
    expect(await b.hub()).toEqual({ "index.html": "hi\n", "Räume.txt": "2\n" });
    expect((await b.ok()).commit).toBeNull();
  });

  it("carries each side's changes to the other, and puts one page's changes on different lines together", async () => {
    const w = await world({
      github: { "a.txt": "1\n2\n3\n4\n5\n", "gone.txt": "x\n", "old.txt": "x\n" },
    });
    await w.ok();
    put(w.folder, { "a.txt": "ONE\n2\n3\n4\n5\n", "new.txt": "mine\n", "gone.txt": null });
    await w.boDoes({ "a.txt": "1\n2\n3\n4\nFIVE\n", "bo.txt": "his\n", "old.txt": null });
    const r = await w.ok();
    expect(r.up).toEqual(["a.txt", "gone.txt", "new.txt"]);
    expect(r.down).toEqual(["a.txt", "bo.txt", "old.txt"]);
    const both = { "a.txt": "ONE\n2\n3\n4\nFIVE\n", "new.txt": "mine\n", "bo.txt": "his\n" };
    expect(read(w.folder)).toEqual(both);
    expect(await w.hub()).toEqual(both);
    expect(await w.ok()).toMatchObject({ up: [], down: [], conflicts: [], commit: null });
    expect(await git(w.bo, "ls-remote", w.url)).not.toContain("forerunner");
  });

  it("asks where both changed the same line, touches neither, and carries on with the rest", async () => {
    const w = await world({ github: { "a.txt": "price 3\n", "b.txt": "b\n", "c.txt": "c\n" } });
    await w.ok();
    put(w.folder, { "a.txt": "price 4\n", "b.txt": "B\n", "c.txt": null });
    await w.boDoes({ "a.txt": "price 5\n", "c.txt": "C\n" });
    const r = await w.ok();
    expect(r.up).toEqual(["b.txt"]);
    expect(r.conflicts.map((c) => c.file)).toEqual(["a.txt", "c.txt"]);
    expect(r.conflicts[1]?.folder).toBeNull();
    expect(read(w.folder)).toEqual({ "a.txt": "price 4\n", "b.txt": "B\n" });
    expect(await w.hub()).toEqual({ "a.txt": "price 5\n", "b.txt": "B\n", "c.txt": "C\n" });

    const [a, c] = r.conflicts as [InStepAnswer, InStepAnswer];
    const answers: InStepAnswer[] = [
      { ...a, choice: "both" },
      { ...c, choice: "github" },
    ];
    await w.ok({ answers });
    const end = {
      ...{
        "a.txt": "price 4\n",
        "a (from GitHub).txt": "price 5\n",
        "b.txt": "B\n",
        "c.txt": "C\n",
      },
    };
    expect(read(w.folder)).toEqual(end);
    expect(await w.hub()).toEqual(end);
    expect((await w.ok()).conflicts).toEqual([]);
  });

  it("an answer counts for the versions it was asked about", async () => {
    const w = await world({ github: { "a.txt": "1\n" } });
    await w.ok();
    put(w.folder, { "a.txt": "2\n" });
    await w.boDoes({ "a.txt": "3\n" });
    const [asked] = (await w.ok()).conflicts;
    await w.boDoes({ "a.txt": "4\n" });
    const again = await w.ok({ answers: [{ ...(asked as InStepAnswer), choice: "folder" }] });
    expect(again.conflicts).toHaveLength(1);
    expect(await w.hub()).toEqual({ "a.txt": "4\n" });
    await w.ok({ answers: [{ ...(again.conflicts[0] as InStepAnswer), choice: "folder" }] });
    expect(await w.hub()).toEqual({ "a.txt": "2\n" });
  });

  it("keeps a task's work here until it is accepted, and what the person changed goes on", async () => {
    const w = await world({ github: { "a.txt": "1\n2\n3\n4\n5\n", "b.txt": "b\n" } });
    await w.ok();
    await w.task("t1", { "a.txt": "1\n2\n3\n4\ntask\n", "page.html": "task\n" });
    put(w.folder, { "a.txt": "ada\n2\n3\n4\ntask\n", "mine.txt": "ada\n" });
    await w.boDoes({ "a.txt": "1\n2\n3\n4\n5\n6\n", "b.txt": "bo\n" });
    const r = await w.ok({ notAccepted: ["t1"] });
    expect(r.waiting).toEqual(["a.txt", "page.html"]);
    expect(await w.hub()).toMatchObject({ "mine.txt": "ada\n", "a.txt": "1\n2\n3\n4\n5\n6\n" });
    expect(await w.hub()).not.toHaveProperty(["page.html"]);
    expect(read(w.folder)).toMatchObject({ "b.txt": "bo\n", "a.txt": "ada\n2\n3\n4\ntask\n" });
    const accepted = await w.ok();
    expect(accepted.up).toContain("page.html");
    expect((await w.hub())["page.html"]).toBe("task\n");
  });

  it("taking work out of the folder reaches GitHub", async () => {
    const w = await world({ github: { "a.txt": "1\n" } });
    await w.ok();
    await w.task("t1", { "page.html": "task\n" });
    await w.ok();
    await w.work.takeOut({ id: "t1", title: "Task t1" });
    expect((await w.ok()).removed).toEqual(["page.html"]);
    expect(await w.hub()).toEqual({ "a.txt": "1\n" });
  });

  it("never sends keys, Local only, ignored files or links", async () => {
    const w = await world({
      folder: {
        ...{ ".gitignore": "secret/\n", "secret/x": "x", "Local only/diary.txt": "x" },
        ...{ "My passwords.txt": "hunter2", "a.txt": "a\n" },
      },
    });
    if (process.platform !== "win32") symlinkSync(join(w.root, "bo"), join(w.folder, "link"));
    const r = await w.ok({ holdsKeys: (p) => p.includes("password") });
    expect(await w.hub()).toEqual({ ".gitignore": "secret/\n", "a.txt": "a\n" });
    expect(r.stays.map((s) => s.why).sort()).toEqual(
      process.platform === "win32" ? ["keys", "local_only"] : ["keys", "link", "local_only"],
    );
    const objects = await git(
      w.bo,
      "--git-dir",
      w.url,
      "cat-file",
      "--batch-all-objects",
      "--batch",
    );
    expect(objects).not.toContain("hunter2");
  });

  it("a link on GitHub is not made here, and is not removed there", async () => {
    const w = await world({ github: { "a.txt": "a\n" } });
    const sha = (await git(w.bo, "hash-object", "-w", "a.txt")).trim();
    await git(w.bo, "update-index", "--add", "--cacheinfo", `120000,${sha},out`);
    await git(w.bo, "commit", "-q", "-m", "a link");
    await git(w.bo, "push", "-q", "origin", "main");
    expect((await w.ok()).stays).toEqual([{ file: "out", side: "github", why: "link" }]);
    put(w.folder, { "a.txt": "b\n" });
    await w.ok();
    expect(await git(w.bo, "--git-dir", w.url, "ls-tree", "main")).toContain("120000");
    expect(existsSync(join(w.folder, "out"))).toBe(false);
  });

  it("a clone starts from its own commit; Windows line ends stay in the folder and off GitHub", async () => {
    const w = await world({
      github: { "a.txt": "1\n2\n3\n", "b.txt": "b\n", "c.txt": "c\n" },
      clone: true,
    });
    await w.boDoes({ "a.txt": "1\n2\nTHREE\n" });
    put(w.folder, { "a.txt": "ONE\r\n2\r\n3\r\n", "b.txt": "b\r\n", "c.txt": null });
    const before = await git(w.folder, "log", "--format=%H%n%s");
    const r = await w.ok();
    expect(r.conflicts).toEqual([]);
    expect(await w.hub()).toEqual({ "a.txt": "ONE\n2\nTHREE\n", "b.txt": "b\n" });
    expect(read(w.folder)).toEqual({ "a.txt": "ONE\r\n2\r\nTHREE\r\n", "b.txt": "b\r\n" });
    put(w.folder, { "b.txt": "b\r\nmore\r\n" });
    await w.ok();
    expect((await w.hub())["b.txt"]).toBe("b\nmore\n");
    expect(await git(w.folder, "log", "--format=%H%n%s")).toBe(before);
  });

  it("two that never met: equal files agree, different ones are asked about, nothing is lost", async () => {
    const w = await world({
      folder: { "a.txt": "mine\n", "f.txt": "f\n" },
      github: { "a.txt": "his\n", "g.txt": "g\n" },
    });
    const dry = await w.ok({ dry: true });
    expect(dry).toMatchObject({ up: ["f.txt"], down: ["g.txt"], common: false });
    expect(read(w.folder)).toEqual({ "a.txt": "mine\n", "f.txt": "f\n" });
    expect(await w.hub()).toEqual({ "a.txt": "his\n", "g.txt": "g\n" });
    expect((await w.ok()).conflicts.map((c) => c.file)).toEqual(["a.txt"]);
    expect((await w.ok()).conflicts.map((c) => c.file)).toEqual(["a.txt"]);
  });

  it("an emptied folder does not empty GitHub, nor the other way round, without a yes", async () => {
    const many = Object.fromEntries([...Array(12)].map((_, i) => [`p${i}.txt`, `${i}\n`]));
    const none = Object.fromEntries(Object.keys(many).map((k) => [k, null]));
    const w = await world({ github: { ...many, "keep.txt": "k\n" } });
    await w.ok();
    put(w.folder, none);
    const files = Object.keys(many);
    expect(await w.round()).toMatchObject({ result: "many_gone", side: "folder", of: 13 });
    expect(Object.keys(await w.hub())).toHaveLength(13);
    await w.ok({ manyGone: { side: "folder", choice: "put_back", files } });
    expect(Object.keys(await w.hub())).toHaveLength(13);
    expect(read(w.folder)["p3.txt"]).toBe("3\n");
    put(w.folder, none);
    await w.ok({ manyGone: { side: "folder", choice: "remove", files } });
    expect(Object.keys(await w.hub())).toEqual(["keep.txt"]);

    const v = await world({ github: { ...many, "keep.txt": "k\n" } });
    await v.ok();
    await v.boDoes(none);
    expect(await v.round()).toMatchObject({ result: "many_gone", side: "github" });
    expect(Object.keys(read(v.folder))).toHaveLength(13);
  });

  it("GitHub moving while a round pushes: it reads again and keeps both", async () => {
    const w = await world({ github: { "a.txt": "a\n" } });
    await w.ok();
    put(w.folder, { "mine.txt": "m\n" });
    let once = true;
    const push = w.work as unknown as { pushed: (...a: unknown[]) => Promise<string> };
    const send = push.pushed.bind(w.work);
    push.pushed = async (...a) => {
      if (once) await w.boDoes({ "his.txt": "h\n" });
      once = false;
      return send(...a);
    };
    await w.ok();
    expect(await w.hub()).toEqual({ "a.txt": "a\n", "his.txt": "h\n", "mine.txt": "m\n" });
    expect(read(w.folder)).toEqual(await w.hub());
  });

  it("a branch that wants a pull request: the changes wait there, and agree once merged", async () => {
    const w = await world({ github: { "a.txt": "a\n" } });
    await w.ok();
    put(w.folder, { "b.txt": "b\n" });
    await w.ok({ viaPullRequest: true });
    expect(await w.hub()).toEqual({ "a.txt": "a\n" });
    const branch = "forerunner/folder-changes";
    expect(await w.hub(branch)).toEqual({ "a.txt": "a\n", "b.txt": "b\n" });
    const tip = await git(w.bo, "ls-remote", w.url, branch);
    await w.ok({ viaPullRequest: true });
    expect(await git(w.bo, "ls-remote", w.url, branch)).toBe(tip);
    put(w.folder, { "b.txt": "b2\n" });
    await w.boDoes({ "c.txt": "c\n" });
    await w.ok({ viaPullRequest: true });
    expect(await w.hub(branch)).toEqual({ "a.txt": "a\n", "b.txt": "b2\n", "c.txt": "c\n" });
    await git(w.bo, "fetch", "-q", "origin");
    await git(w.bo, "merge", "-q", "--no-edit", `origin/${branch}`);
    await git(w.bo, "push", "-q", "origin", "main");
    expect(await w.ok({ viaPullRequest: true })).toMatchObject({ up: [], down: [] });
  });

  it("refuses Git LFS, and a branch that is gone changes nothing", async () => {
    const w = await world({ github: { ".gitattributes": "*.psd filter=lfs diff=lfs\n" } });
    expect(await w.round()).toEqual({ result: "lfs" });
    const v = await world({ github: { "a.txt": "a\n" } });
    await v.ok();
    await git(v.bo, "push", "-q", "origin", "HEAD:refs/heads/other");
    await git(v.bo, "--git-dir", v.url, "update-ref", "-d", "refs/heads/main");
    expect(await v.round()).toEqual({ result: "branch_gone" });
    expect(read(v.folder)).toEqual({ "a.txt": "a\n" });
  });

  it("a name that is a file here and a folder there is carried nowhere", async () => {
    const w = await world({
      folder: { docs: "a file\n" },
      github: { "docs/plan.md": "plan\n", "a.txt": "a\n" },
    });
    const r = await w.ok();
    expect(r.stays.every((s) => s.why === "clash")).toBe(true);
    expect(read(w.folder)).toEqual({ docs: "a file\n", "a.txt": "a\n" });
    expect(await w.hub()).toEqual({ "docs/plan.md": "plan\n", "a.txt": "a\n" });
  });

  it("a file GitHub keeps although .gitignore names it follows GitHub, and is not taken as removed", async () => {
    const w = await world({ github: { ".gitignore": "dist/\n", "a.txt": "a\n" } });
    put(w.bo, { "dist/x.js": "1\n" });
    await git(w.bo, "add", "-f", "dist/x.js");
    await git(w.bo, "commit", "-q", "-m", "built");
    await git(w.bo, "push", "-q", "origin", "main");
    await w.ok();
    expect(await w.ok()).toMatchObject({ up: [], down: [] });
    await w.boDoes({ "dist/x.js": "2\n" });
    await w.ok();
    expect(read(w.folder)["dist/x.js"]).toBe("2\n");
    expect((await w.hub())["dist/x.js"]).toBe("2\n");
  });

  // --- the two reviews of 2026-12-24 ---------------------------------------------------------

  const BRANCH = "forerunner/folder-changes";
  const V = { viaPullRequest: true };
  type W = Awaited<ReturnType<typeof world>>;
  /** Bo works on the branch of the folder's pull request. */
  const boOnBranch = async (w: W, files: Files) => {
    await git(w.bo, "fetch", "-q", "origin", BRANCH);
    await git(w.bo, "checkout", "-q", "-B", BRANCH, "FETCH_HEAD");
    put(w.bo, files);
    await git(w.bo, "add", "-A");
    await git(w.bo, "commit", "-q", "-m", "fix");
    await git(w.bo, "push", "-q", "origin", BRANCH);
    await git(w.bo, "checkout", "-q", "main");
  };
  const boPushes = async (w: W, ...args: string[]) => {
    await git(w.bo, ...args);
    await git(w.bo, "commit", "-q", "-m", "Bo's change");
    await git(w.bo, "push", "-q", "origin", "main");
  };
  const inside = (w: W) =>
    w.work as unknown as {
      writeHere: (p: string, ...a: unknown[]) => boolean;
      move: (...a: unknown[]) => Promise<unknown>;
      git: (...a: unknown[]) => Promise<unknown>;
    };

  it("a file named in .gitignore since the question, or edited by a task, stays off GitHub", async () => {
    const w = await world({ folder: { "customers.csv": "private\n", "a.txt": "a\n" } });
    expect((await w.ok({ dry: true })).up).toContain("customers.csv");
    put(w.folder, { ".gitignore": "customers.csv\nlocal.json\n", "local.json": "ada's\n" });
    await w.ok();
    const steps = new FolderWriters();
    const run_ = await w.work.startRun({ id: "t1", title: "T" }, steps);
    const end = await steps.step(w.folder, ["local.json"]);
    put(w.folder, { "local.json": "ada's\nport 3\n" });
    await end();
    await w.work.endRun(run_, steps, { reviewed: true });
    await w.ok();
    expect(Object.keys(await w.hub()).sort()).toEqual([".gitignore", "a.txt"]);
    // On GitHub already, then ignored and removed there: Ada keeps hers.
    put(w.folder, { "b.txt": "b\n" });
    await w.ok();
    await w.boDoes({ "b.txt": null, ".gitignore": "customers.csv\nlocal.json\nb.txt\n" });
    await w.ok();
    await w.ok();
    expect(read(w.folder)["b.txt"]).toBe("b\n");
    expect(Object.keys(await w.hub())).not.toContain("b.txt");
  });

  it("GitHub's own .gitignore counts from the first round", async () => {
    const w = await world({
      github: { ".gitignore": "private/\n" },
      folder: { "private/x.txt": "secret\n", "a.txt": "a\n" },
    });
    expect((await w.ok()).up).toEqual(["a.txt"]);
  });

  it("a clone's files that are ignored or too big are not taken as removed", async () => {
    const w = await world({ github: { "a.txt": "a\n", "film.bin": "x".repeat(51 << 20) } });
    put(w.bo, { ".gitignore": "dist/\n", "dist/x.js": "1\n", "node_modules/v/i.js": "v\n" });
    await boPushes(w, "add", "-f", "-A", ".");
    const clone = join(w.root, "clone");
    await run([...CLONE, w.url, clone], { cwd: w.root });
    keepHistoryOutside(clone, join(w.root, "data", "h2"));
    const work = new FolderInStep({ cwd: clone, identity: { name: "F", email: "f@x.test" } });
    await work.init("main");
    prepareOutsideHistory(clone);
    const req = { url: w.url, branch: "main", message: () => "m" };
    const r = await work.round(req);
    expect(r).toMatchObject({ up: [], down: [], removed: [], conflicts: [] });
    expect(r).toMatchObject({ stays: [{ file: "film.bin", side: "folder", why: "big" }] });
    // And they are kept in step like the others.
    put(clone, { "dist/x.js": "2\n" });
    expect(await work.round(req)).toMatchObject({ up: ["dist/x.js"] });
  });

  it("lines both sides added are put together once, whatever stops the round", async () => {
    const both = async () => {
      const w = await world({ github: { "a.txt": "1\n" } });
      await w.ok();
      put(w.folder, { "a.txt": "1\nada\n" });
      await w.boDoes({ "a.txt": "1\nbo\n" });
      return w;
    };
    const once = (text: string | undefined) =>
      expect(text?.split("\n").filter(Boolean).sort()).toEqual(["1", "ada", "bo"]);

    const locked = await both();
    const write = inside(locked).writeHere.bind(locked.work);
    inside(locked).writeHere = () => {
      throw new Error("EBUSY");
    };
    for (let i = 0; i < 3; i++) expect((await locked.round()).result).toBe("stuck");
    inside(locked).writeHere = write;
    await locked.ok();
    once((await locked.hub())["a.txt"]);
    once(read(locked.folder)["a.txt"]);

    const killed = await both();
    const move = inside(killed).move.bind(killed.work);
    inside(killed).move = async () => {
      throw new Error("killed");
    };
    await expect(killed.round()).rejects.toThrow("killed");
    inside(killed).move = move;
    await killed.work.settle(undefined);
    await killed.ok();
    once((await killed.hub())["a.txt"]);
    once(read(killed.folder)["a.txt"]);

    const pull = await both();
    for (let i = 0; i < 4; i++) await pull.ok(V);
    once(read(pull.folder)["a.txt"]);
    once((await pull.hub(BRANCH))["a.txt"]);
  });

  it("killed at any step around the push, nothing is doubled and both sides end the same", async () => {
    // Real Windows starts a program some ten times slower: every fourth of these places there.
    for (let k = 1; k < 90; k += process.platform === "win32" ? 8 : 2) {
      const w = await world({ github: { a: "0\n", m: "1\n", d: "0\n" } });
      await w.ok();
      put(w.folder, { a: "ada\n", m: "1\nada\n", n: "new\n" });
      await w.boDoes({ m: "1\nbo\n", d: null, e: "e\n" });
      const real = inside(w).git;
      let n = 0;
      inside(w).git = async (...a) => {
        if (++n === k) throw new Error("killed");
        return real.apply(w.work, a);
      };
      await w.round().catch(() => undefined);
      inside(w).git = real;
      await w.work.settle(undefined);
      await w.ok();
      expect(read(w.folder), `killed at ${k}`).toEqual(await w.hub());
      expect(read(w.folder)).toMatchObject({ a: "ada\n", n: "new\n", e: "e\n" });
      expect(read(w.folder).m?.split("\n").filter(Boolean).sort()).toEqual(["1", "ada", "bo"]);
      if (n < k) break;
    }
  }, 240_000);

  it("names in other capitals on GitHub: renamed here too, and never two files as one", async () => {
    useNameRulesOf("windows");
    try {
      const w = await world({ github: { "Readme.md": "hello\n", "Docs/a.md": "a\n", z: "z\n" } });
      await w.ok();
      await git(w.bo, "mv", "Readme.md", "README.md");
      // In two steps: Windows takes "docs" for the folder that is there.
      await git(w.bo, "mv", "Docs", "between");
      await boPushes(w, "mv", "between", "docs");
      expect((await w.ok()).stays).toEqual([]);
      expect(read(w.folder)).toEqual({ "README.md": "hello\n", "docs/a.md": "a\n", z: "z\n" });
      // Ada has a file of that name in other capitals: hers is not written over.
      put(w.folder, { "Local only/x": "x", Notes: "ada's\n" });
      put(w.bo, { notes: "bo's\n" });
      await boPushes(w, "add", "-A");
      const r = await w.ok({ holdsKeys: (p) => p === "Notes" });
      expect(r.stays).toContainEqual({ file: "notes", side: "github", why: "name" });
      expect(read(w.folder).Notes).toBe("ada's\n");
      // Asked by the list: Windows answers for "notes" where "Notes" is.
      expect(readdirSync(w.folder)).not.toContain("notes");
    } finally {
      useNameRulesOf(null);
    }
  });

  it("the person's own file under the name of a link or a big file on GitHub is left alone", async () => {
    const w = await world({
      github: { "a.txt": "a\n", "data.csv": "x".repeat(51 << 20) },
      folder: { config: "ada's own\n", "data.csv": "sample\n" },
    });
    const to = (await git(w.bo, "hash-object", "-w", "a.txt")).trim();
    await boPushes(w, "update-index", "--add", "--cacheinfo", `120000,${to},config`);
    const stays = [
      { file: "config", side: "github", why: "link" },
      { file: "data.csv", side: "github", why: "big" },
    ];
    expect((await w.ok()).stays).toEqual(stays);
    put(w.folder, { "data.csv": "sample 2\n" });
    expect(await w.ok()).toMatchObject({ up: [], stays });
    expect((await w.hub())["data.csv"]).toHaveLength(51 << 20);
    await boPushes(w, "update-index", "--force-remove", "config");
    await w.ok();
    expect(read(w.folder).config).toBe("ada's own\n");
  }, 60_000);

  it("in a pull request an answer holds, and is not asked again", async () => {
    const w = await world({ github: { "a.txt": "1\n", "b.txt": "1\n", "c.txt": "1\n" } });
    await w.ok();
    put(w.folder, { "a.txt": "ada\n", "b.txt": "ada\n", "c.txt": null });
    await w.boDoes({ "a.txt": "bo\n", "b.txt": "bo\n", "c.txt": "bo\n" });
    const asked = (await w.ok(V)).conflicts;
    const choice = { "a.txt": "folder", "b.txt": "both", "c.txt": "folder" } as const;
    const answers = asked.map((c) => ({ ...c, choice: choice[c.file as keyof typeof choice] }));
    await w.ok({ ...V, answers });
    const want = { "a.txt": "ada\n", "b.txt": "ada\n", "b (from GitHub).txt": "bo\n" };
    for (let i = 0; i < 2; i++)
      expect(await w.ok(V)).toMatchObject({ conflicts: [], pushed: false, pull: true });
    expect(read(w.folder)).toEqual(want);
    expect(await w.hub(BRANCH)).toEqual(want);
    // The folder's version goes on, still without a question, also once GitHub merged it.
    put(w.folder, { "a.txt": "ada 2\n" });
    expect((await w.ok(V)).conflicts).toEqual([]);
    await git(w.bo, "fetch", "-q", "origin", BRANCH);
    await boPushes(w, "merge", "--squash", "-q", "FETCH_HEAD");
    put(w.folder, { "a.txt": "ada 3\n" });
    expect(await w.ok(V)).toMatchObject({ conflicts: [], up: ["a.txt"], down: [] });
  });

  it("what somebody else changes in the pull request stays in it", async () => {
    const w = await world({ github: { "a.txt": "1\n" } });
    await w.ok();
    put(w.folder, { "b.txt": "typo\n", "t.txt": "1\n2\n3\n4\n5\n" });
    await w.ok(V);
    await boOnBranch(w, { "b.txt": "fixed\n", "bo.txt": "bo\n", "t.txt": "bo\n2\n3\n4\n5\n" });
    const theirs = await w.hub(BRANCH);
    expect(await w.ok(V)).toMatchObject({ pushed: false, others: true });
    expect(await w.hub(BRANCH)).toEqual(theirs);
    // Ada goes on: her new things go up, his stay.
    put(w.folder, { "b.txt": "typos\n", "t.txt": "1\n2\n3\n4\nada\n", "n.txt": "n\n" });
    for (let i = 0; i < 3; i++) await w.ok(V);
    expect(await w.hub(BRANCH)).toEqual({
      ...{ "a.txt": "1\n", "b.txt": "fixed\n", "bo.txt": "bo\n", "n.txt": "n\n" },
      "t.txt": "bo\n2\n3\n4\nada\n",
    });
    // Merged: his version of the line both changed is asked about.
    await git(w.bo, "merge", "-q", "--no-edit", "-m", "m", (await tipOf(w)) as string);
    await git(w.bo, "push", "-q", "origin", "main");
    expect((await w.ok(V)).conflicts.map((c) => c.file)).toEqual(["b.txt"]);
  });
  const tipOf = async (w: W) => {
    await git(w.bo, "fetch", "-q", "origin", BRANCH);
    return (await git(w.bo, "rev-parse", "FETCH_HEAD")).trim();
  };

  it("a pull request that was closed gets nothing until the folder has something new", async () => {
    const w = await world({ github: { "a.txt": "1\n" } });
    await w.ok();
    put(w.folder, { "b.txt": "b\n" });
    await w.ok(V);
    await git(w.bo, "push", "-q", "origin", "--delete", BRANCH);
    const closed = { ...V, pull: async () => "closed" as const };
    expect(await w.ok(closed)).toMatchObject({ pushed: false });
    expect(await git(w.bo, "ls-remote", w.url, BRANCH)).toBe("");
    put(w.folder, { "b.txt": "b2\n" });
    expect(await w.ok(closed)).toMatchObject({ pushed: true });
    expect((await w.hub(BRANCH))["b.txt"]).toBe("b2\n");
  });

  it("a repository made anew is not taken as one whose files were removed", async () => {
    const files = { "a.txt": "a\n", "b.txt": "b\n" };
    const w = await world({ github: files });
    await w.ok();
    rmSync(w.url, { recursive: true });
    await run(["git", "init", "-q", "--bare", "-b", "main", w.url], { cwd: w.root });
    expect(await w.round()).toEqual({ result: "new_history" });
    await git(w.bo, "checkout", "-q", "--orphan", "anew");
    await git(w.bo, "rm", "-rfq", ".");
    put(w.bo, { "README.md": "new\n" });
    await git(w.bo, "add", "-A");
    await git(w.bo, "commit", "-q", "-m", "anew");
    await git(w.bo, "push", "-q", "origin", "HEAD:main");
    await w.ok();
    expect(read(w.folder)).toEqual({ ...files, "README.md": "new\n" });
    await git(w.bo, "checkout", "-q", "--orphan", "again");
    await git(w.bo, "commit", "-q", "-m", "again");
    await git(w.bo, "push", "-q", "-f", "origin", "HEAD:main");
    expect(await w.round()).toEqual({ result: "new_history" });
    expect(Object.keys(read(w.folder))).toHaveLength(3);
  });

  it("names every file that is not in step, and why", async () => {
    const w = await world({
      github: { "a.txt": "a\n", cfg: "bo\n" },
      folder: {
        ...{ "film.bin": "x".repeat(51 << 20), "sub/x.txt": "x\n" },
        ...{ ".gitignore": "cfg\n", cfg: "mine\n" },
      },
    });
    await run(["git", "init", "-q", join(w.folder, "sub")], { cwd: w.root });
    const r = await w.ok();
    expect(r.stays).toEqual([
      { file: "film.bin", side: "folder", why: "big" },
      { file: "sub", side: "folder", why: "repository" },
    ]);
    expect(r.conflicts.map((c) => c.file)).toEqual(["cfg"]);
  });

  it("a yes to removing files does not cover those that went after it", async () => {
    const many = Object.fromEntries([...Array(40)].map((_, i) => [`p${i}.txt`, `${i}\n`]));
    const names = Object.keys(many);
    const w = await world({ github: many });
    await w.ok();
    const none = (of: string[]) => Object.fromEntries(of.map((n) => [n, null]));
    put(w.folder, none(names.slice(0, 21)));
    const r = await w.round();
    if (r.result !== "many_gone") throw new Error(r.result);
    expect(r.files).toHaveLength(21);
    const manyGone = { side: r.side, choice: "remove" as const, files: r.files };
    put(w.folder, none(names.slice(21)));
    expect(await w.round({ manyGone })).toMatchObject({ result: "many_gone" });
    expect(Object.keys(await w.hub())).toHaveLength(40);
  });

  it.skipIf(process.platform === "win32")("carries a file being made a program", async () => {
    const w = await world({ github: { "run.sh": "x\n" } });
    await w.ok();
    chmodSync(join(w.folder, "run.sh"), 0o755);
    expect((await w.ok()).up).toEqual(["run.sh"]);
    expect(await git(w.root, "--git-dir", w.url, "ls-tree", "main", "run.sh")).toMatch(/^100755/);
  });

  it("one Windows line end does not turn all the others", async () => {
    const w = await world({ github: { "a.txt": "1\n2\n3\n4\n5\n" } });
    await w.ok();
    put(w.folder, { "a.txt": "1\n2\n3\n4\nada\r\n" });
    await w.boDoes({ "a.txt": "bo\n2\n3\n4\n5\n" });
    await w.ok();
    expect(read(w.folder)["a.txt"]).toBe("bo\n2\n3\n4\nada\r\n");
    expect((await w.hub())["a.txt"]).toBe("bo\n2\n3\n4\nada\r\n");
  });

  it("the lock of a git that was killed is cleared", async () => {
    const w = await world({ github: { "a.txt": "a\n" } });
    await w.ok();
    const lock = join(w.root, "data", "history", "index.lock");
    writeFileSync(lock, "");
    const before = new Date(Date.now() - 120_000);
    utimesSync(lock, before, before);
    await w.work.settle(undefined);
    await w.ok();
    expect(existsSync(lock)).toBe(false);
  });

  it("writes on neither side once it is not wanted any more", async () => {
    const w = await world({ github: { "a.txt": "a\n" } });
    put(w.folder, { "b.txt": "b\n" });
    expect(await w.round({ goOn: async () => false })).toEqual({ result: "held" });
    expect(await w.hub()).toEqual({ "a.txt": "a\n" });
    expect(read(w.folder)).toEqual({ "b.txt": "b\n" });
  });
});
