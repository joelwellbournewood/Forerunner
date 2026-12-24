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
import { dirname, join, keepHistoryOutside, run } from "@forerunner/platform";
import { afterEach, describe, expect, it } from "vitest";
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
  await run(["git", "clone", "-q", url, bo], { cwd: root });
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
  if (o.clone) await run(["git", "clone", "-q", url, folder], { cwd: root });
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
    await run(["git", "clone", "-q", "-b", branch, url, dir], { cwd: root });
    return read(dir);
  };
  const task = async (id: string, change: Files) => {
    const run_ = await work.startRun({ id, title: `Task ${id}` }, undefined);
    put(folder, change);
    await work.endRun(run_, undefined, { reviewed: true });
  };
  return { root, url, bo, boDoes, folder, work, round, ok, hub, task };
}

describe("a folder and GitHub kept in step (ADR 0135)", () => {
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
    expect(await w.round()).toEqual({ result: "many_gone", side: "folder", gone: 12, of: 13 });
    expect(Object.keys(await w.hub())).toHaveLength(13);
    await w.ok({ manyGone: { side: "folder", choice: "put_back" } });
    expect(Object.keys(await w.hub())).toHaveLength(13);
    expect(read(w.folder)["p3.txt"]).toBe("3\n");
    put(w.folder, none);
    await w.ok({ manyGone: { side: "folder", choice: "remove" } });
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
    const push = w.work as unknown as { send: (...a: unknown[]) => Promise<string> };
    const send = push.send.bind(w.work);
    push.send = async (...a) => {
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
});
