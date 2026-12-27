import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { CloudCopy } from "@forerunner/capabilities";
import { dirname, join } from "@forerunner/platform/paths";
import { beforeEach, describe, expect, it } from "vitest";

/** The copy of a project that goes to the cloud, and what comes back (ADR 0138). */
const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@localhost", "-c", "core.autocrlf=false", ...args],
    { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
const put = (dir: string, files: Record<string, string | null>) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    if (text === null) rmSync(join(dir, path));
    else writeFileSync(join(dir, path), text);
  }
};
const read = (dir: string, path: string) => readFileSync(join(dir, path), "utf8");

let root: string;
let project: string;
let copy: CloudCopy;
let n = 0;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "cloud-copy-")));
  project = join(root, "project");
  mkdirSync(project);
  git(project, "init", "-q", "-b", "main");
  copy = new CloudCopy(join(root, "home"), (p) => p.endsWith(".env"));
  n = 0;
});

const make = (files: Record<string, string>) => {
  put(project, files);
  git(project, "add", "-A");
  git(project, "commit", "-qm", "all");
  return copy.make({ gitDir: join(project, ".git"), rev: "HEAD" });
};
/** The cloud's side: its clone, and one finished task handed back. */
const cloud = () => {
  const dir = join(root, "cloud");
  git(root, "clone", "-q", join(root, "home", "project.bundle"), dir);
  git(dir, "checkout", "-qb", "work");
  return dir;
};
const finish = async (dir: string, files: Record<string, string | null>) => {
  const last = git(dir, "rev-parse", "HEAD");
  put(dir, files);
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "task");
  const bundle = join(root, `task-${++n}.bundle`);
  git(dir, "bundle", "create", "-q", bundle, `${last}..work`);
  await copy.take(n, bundle, git(dir, "rev-parse", "HEAD"));
  return n;
};

describe("the copy that goes out", () => {
  it("holds the files and no history, and leaves out keys, Local only and links", async () => {
    put(project, { "old.txt": "a secret of last year\n" });
    git(project, "add", "-A");
    git(project, "commit", "-qm", "old");
    put(project, { "old.txt": null });
    symlinkSync("/etc/hosts", join(project, "link"));
    const made = await make({
      "a.txt": "a\n",
      "sub/ü b.txt": "b\n",
      "sub/.env": "KEY=1\n",
      "Local only/notes.txt": "mine\n",
    });
    expect(made).toMatchObject({ files: 2, keptBack: ["sub/.env"] });
    const dir = cloud();
    expect(git(dir, "-c", "core.quotePath=false", "ls-files").split("\n")).toEqual([
      "a.txt",
      "sub/ü b.txt",
    ]);
    expect(git(dir, "rev-list", "--count", "--all")).toBe("1");
    expect(
      git(dir, "cat-file", "--batch-check", "--batch-all-objects").match(/blob/g)?.length,
    ).toBe(2);
    expect(git(dir, "tag")).toBe("start");
  });

  it("does not need the project's own history afterwards", async () => {
    await make({ "a.txt": "a\n" });
    rmSync(join(project, ".git"), { recursive: true });
    await finish(cloud(), { "a.txt": "b\n" });
    expect((await copy.changesOf(1))[0]?.from?.bytes.toString()).toBe("a\n");
  });

  it("refuses a project with nothing to send", async () => {
    await expect(make({ ".env": "KEY=1\n" })).rejects.toThrow("no files yet");
  });
});

describe("what comes back", () => {
  it("goes in task by task, new, changed and removed files", async () => {
    await make({ "a.txt": "a\n", "gone/b.txt": "b\n" });
    const dir = cloud();
    await finish(dir, { "a.txt": "a2\n", "new/c.bin": "\0\u00ff" });
    await finish(dir, { "gone/b.txt": null, "new/c.bin": "\0x" });
    expect(await copy.put(project, await copy.changesOf(1))).toEqual({
      ok: true,
      files: ["a.txt", "new/c.bin"],
    });
    expect(existsSync(join(project, "gone/b.txt"))).toBe(true);
    expect(await copy.put(project, await copy.changesOf(2))).toMatchObject({ ok: true });
    expect(existsSync(join(project, "gone"))).toBe(false);
    expect(read(project, "new/c.bin")).toBe("\0x");
    // A second time changes nothing.
    expect(await copy.put(project, await copy.changesOf(2))).toEqual({ ok: true, files: [] });
  });

  it("goes together with what the person changed meanwhile, with their line ends", async () => {
    await make({ "a.txt": "1\n2\n3\n4\n5\n" });
    await finish(cloud(), { "a.txt": "1\n2\n3\n4\nfive\n" });
    put(project, { "a.txt": "one\r\n2\r\n3\r\n4\r\n5\r\n" });
    expect(await copy.put(project, await copy.changesOf(1))).toMatchObject({ ok: true });
    expect(read(project, "a.txt")).toBe("one\r\n2\r\n3\r\n4\r\nfive\r\n");
  });

  it("changes nothing at all when one file does not go together", async () => {
    await make({ "a.txt": "a\n", "b.txt": "b\n", "c.txt": "c\n" });
    await finish(cloud(), { "a.txt": "cloud\n", "b.txt": "cloud\n", "c.txt": null });
    put(project, { "b.txt": "mine\n", "c.txt": "mine\n" });
    expect(await copy.put(project, await copy.changesOf(1))).toEqual({
      ok: false,
      clash: ["b.txt", "c.txt"],
    });
    expect(read(project, "a.txt")).toBe("a\n");
  });

  it.runIf(process.platform !== "win32")(
    "keeps a program a program, and writes through no link",
    async () => {
      await make({ "run.sh": "x\n", "sub/a.txt": "a\n" });
      const dir = cloud();
      chmodSync(join(dir, "run.sh"), 0o755);
      await finish(dir, {});
      await finish(dir, { "sub/a.txt": "cloud\n" });
      expect(await copy.put(project, await copy.changesOf(1))).toMatchObject({ ok: true });
      expect(statSync(join(project, "run.sh")).mode & 0o111).toBe(0o111);
      rmSync(join(project, "sub"), { recursive: true });
      mkdirSync(join(root, "elsewhere"));
      writeFileSync(join(root, "elsewhere", "a.txt"), "a\n");
      symlinkSync(join(root, "elsewhere"), join(project, "sub"));
      expect(await copy.put(project, await copy.changesOf(2))).toEqual({
        ok: false,
        clash: ["sub/a.txt"],
      });
      expect(read(root, "elsewhere/a.txt")).toBe("a\n");
    },
  );

  it.each([
    ["Local only/x.txt", "stays on this computer"],
    ["conf/.env", "stays on this computer"],
  ])("refuses a task that changed %s", async (path, why) => {
    await make({ "a.txt": "a\n" });
    await finish(cloud(), { [path]: "x\n", "a.txt": "b\n" });
    await expect(copy.changesOf(1)).rejects.toThrow(why);
  });

  it("refuses links and work that does not follow from what was sent", async () => {
    await make({ "a.txt": "a\n" });
    const dir = cloud();
    symlinkSync("a.txt", join(dir, "l"));
    await finish(dir, {});
    await expect(copy.changesOf(1)).rejects.toThrow("link");
    git(dir, "checkout", "-q", "--orphan", "other");
    git(dir, "commit", "-qm", "other");
    const bundle = join(root, "other.bundle");
    git(dir, "bundle", "create", "-q", bundle, "other");
    await expect(copy.take(2, bundle, git(dir, "rev-parse", "HEAD"))).rejects.toThrow(
      "does not follow",
    );
    await expect(copy.take(2, bundle, "--all")).rejects.toThrow("no commit");
  });
});
