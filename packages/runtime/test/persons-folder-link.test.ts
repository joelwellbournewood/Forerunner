import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { dirname, join, keepHistoryOutside, run, SystemClock } from "@forerunner/platform";
import { openStore } from "@forerunner/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ToolExecutionContext, ToolSpec } from "../src/agent/tools.ts";
import { fileTools } from "../src/daemon/tools.ts";
import { folderLinkRefusal, linkedFolderHold } from "../src/loop/project-folder.ts";
import { gitConstraints } from "../src/session/executor.ts";
import { SkillCopies } from "../src/skills/copy-in.ts";
import { typedLink } from "../src/sources/locators.ts";
import { RepositoryUse } from "../src/sources/repository-use.ts";

/**
 * W1 (ADR 0127): which folder of the person's a project may be linked to, and what an agent that
 * works in it may not do to what the person has there.
 */
const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});
function folder(name = "shop site"): string {
  const root = mkdtempSync(join(tmpdir(), "fr-link "));
  roots.push(root);
  const dir = join(root, "Mein Büro", name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), "<h1>Shop</h1>\n");
  return dir;
}

describe("the folder a project is linked to (W1)", () => {
  it("one project's folder is taken; nothing is written in it by the check", async () => {
    const dir = folder();
    expect(await folderLinkRefusal(dir)).toBeNull();
    expect(readdirSync(dir)).toEqual(["index.html"]);
  });

  it("a whole drive, the home folder or one that holds it, and Forerunner's own data are refused, also for a project linked before", async () => {
    const dir = folder();
    let drive = dir;
    while (dirname(drive) !== drive) drive = dirname(drive);
    const one = "Link the folder of one project, so agents cannot change anything else.";
    expect(await folderLinkRefusal(drive)).toBe(`"${drive}" is a whole drive. ${one}`);
    expect(linkedFolderHold({ repos: [drive] })).toBe(`"${drive}" is a whole drive. ${one}`);
    expect(linkedFolderHold({ repos: [homedir()] })).toBe(
      `"${homedir()}" is your whole home folder. ${one}`,
    );
    expect(await folderLinkRefusal(dirname(dir), { home: dir })).toBe(
      `"${dirname(dir)}" holds your whole home folder. ${one}`,
    );
    expect(await folderLinkRefusal(dir, { data: join(dir, "data") })).toBe(
      `"${dir}" holds Forerunner's own data. Link another folder.`,
    );
    expect(await folderLinkRefusal(join(dir, "x"), { data: dir })).toBe(
      `"${join(dir, "x")}" is Forerunner's own data. Link another folder.`,
    );
  });

  it("a folder that is not there, and a file, are refused in words", async () => {
    const dir = folder();
    expect(await folderLinkRefusal(join(dir, "gone"))).toBe(
      `There is no folder "${join(dir, "gone")}" on this computer. Make it first, or check the path.`,
    );
    expect(existsSync(join(dir, "gone"))).toBe(false);
    expect(await folderLinkRefusal(join(dir, "index.html"))).toContain("is a file. Link a folder.");
  });

  it("one with a folder in it that has its own git history is refused, and says which; the folder's own git is no reason", async () => {
    const dir = folder();
    const git = (cwd: string) => run(["git", "init", "-q"], { cwd });
    await git(dir);
    expect(await folderLinkRefusal(dir)).toBeNull();
    mkdirSync(join(dir, "old site"));
    writeFileSync(join(dir, "old site", "a.txt"), "a\n");
    await git(join(dir, "old site"));
    expect(await folderLinkRefusal(dir)).toBe(
      `"${dir}" holds a folder with a git history of its own ("old site"), and Forerunner could not undo work in it. Link that folder instead, or one without such a folder in it.`,
    );
  });

  it("more than Undo can keep copies of is refused; a few very big files and what .gitignore names do not count", async () => {
    const dir = folder();
    const big = (f: string, mb: number) => {
      writeFileSync(join(dir, f), "");
      truncateSync(join(dir, f), mb * 1024 * 1024);
    };
    big("film.mp4", 4000);
    writeFileSync(join(dir, ".gitignore"), "raw/\n");
    mkdirSync(join(dir, "raw"));
    for (let i = 0; i < 80; i++) big(`raw/${i}.bin`, 45);
    expect(await folderLinkRefusal(dir)).toBeNull();
    mkdirSync(join(dir, "scans"));
    for (let i = 0; i < 80; i++) big(`scans/${i}.tif`, 45);
    expect(await folderLinkRefusal(dir)).toBe(
      `"${dir}" holds more than 3 GB of files, more than Forerunner can keep undo copies of. Link the folder of one project.`,
    );
  });

  it("a place is told by where it is, not by how its path is written: through a link, or Windows' short names", async () => {
    const dir = folder();
    const other = join(dirname(dirname(dir)), "other name");
    // A junction on Windows, which takes no rights to make.
    symlinkSync(dir, other, "junction");
    const refused = "is your whole home folder";
    expect(await folderLinkRefusal(dir, { home: other })).toContain(`"${dir}" ${refused}`);
    expect(await folderLinkRefusal(other, { home: dir })).toContain(`"${other}" ${refused}`);
    expect(linkedFolderHold({ repos: [other] }, { home: dir })).toContain(`"${other}" ${refused}`);
    expect(await folderLinkRefusal(join(other, "x"), { data: dir })).toContain("own data");
    const store = await openStore({ url: "sqlite::memory:" });
    try {
      const use = new RepositoryUse({
        store,
        clock: new SystemClock(),
        host: async () => null,
        folderRefusal: (f) => folderLinkRefusal(f, { home: dir }),
      });
      // The sentence names the folder as the person wrote it.
      await expect(use.check([other])).rejects.toThrow(`"${other}" ${refused}`);
    } finally {
      await store.close();
    }
  });

  it("New project's link check answers with that sentence and makes nothing", async () => {
    const dir = folder();
    const store = await openStore({ url: "sqlite::memory:" });
    try {
      const use = new RepositoryUse({
        store,
        clock: new SystemClock(),
        host: async () => null,
        folderRefusal: (f) => folderLinkRefusal(f, { home: dir }),
      });
      await expect(use.check([dir])).rejects.toMatchObject({
        message: expect.stringContaining("is your whole home folder"),
        details: { cause: "folder_refused" },
      });
      await expect(use.check([dirname(dir)])).rejects.toThrow("holds your whole home folder");
    } finally {
      await store.close();
    }
  });
});

describe("a link as people type it (W1)", () => {
  async function check(link: string, home: string, projects: string[] = []) {
    const store = await openStore({ url: "sqlite::memory:" });
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    try {
      for (const [i, repo] of projects.entries())
        await store.project.insert({ name: `Shop ${i}`, repos: [repo] });
      const use = new RepositoryUse({ store, clock: new SystemClock(), host: async () => null });
      return await use.check([link]).then(
        () => "taken",
        (e: Error) => e.message,
      );
    } finally {
      vi.unstubAllEnvs();
      await store.close();
    }
  }

  it("quotes, a file: address and ~ are read as the folder they name", () => {
    const dir = folder();
    for (const t of [`"${dir}"`, `'${dir}'`, `“${dir}”`, ` ${dir} `, pathToFileURL(dir).href])
      expect(typedLink(t), t).toBe(dir);
    expect(typedLink("~/Mein Büro", dirname(dir))).toBe(join(dirname(dir), "Mein Büro"));
    expect(typedLink("~", dir)).toBe(dir);
    expect(typedLink("https://github.com/ada/shop")).toBe("https://github.com/ada/shop");
  });

  it("a name or a path that is not a full one is refused with the folder it may mean", async () => {
    const dir = folder("Bookshop");
    const home = dirname(dirname(dir));
    expect(await check("Bookshop", home)).toBe(
      "\"Bookshop\" is not a GitHub repository's address, and not the full path of a folder on this computer. Copy the address from GitHub, or the folder's path from your file manager.",
    );
    expect(await check("Bookshop", dirname(dir))).toContain(
      `If you mean the folder "${dir}", give that path.`,
    );
    expect(await check("./Bookshop", dirname(dir))).toContain("not the full path of a folder");
    // It reads as a repository of the account "Work", and it is a folder of that name too.
    mkdirSync(join(home, "Work", "Bookshop"), { recursive: true });
    expect(await check("Work/Bookshop", home)).toBe(
      `"Work/Bookshop" could be a GitHub repository or your folder "${join(home, "Work", "Bookshop")}". For the folder, give that path; for the repository, give https://github.com/Work/Bookshop.`,
    );
    expect(await check("Work/Other", home)).toBe("taken");
    expect(await check("https://github.com/Work/Bookshop", home)).toBe("taken");
  });

  it("a folder inside, or around, another project's folder is refused as that", async () => {
    const dir = folder();
    mkdirSync(join(dir, "img"));
    expect(await check(join(dir, "img"), "/nowhere", [dir])).toBe(
      'This folder is inside the folder of the project "Shop 0", so agents of both would change the same files. Open that project, or link a folder outside it.',
    );
    expect(await check(dirname(dir), "/nowhere", [dir])).toBe(
      'This folder holds the folder of the project "Shop 0", so agents of both would change the same files. Link a folder that does not hold it.',
    );
    expect(await check(dir, "/nowhere", [dir])).toContain("This folder is already used by");
  });

  it.skipIf(process.platform === "win32")(
    "a folder of the computer's own system is refused",
    async () => {
      expect(await folderLinkRefusal("/etc")).toBe(
        '"/etc" belongs to the computer\'s own system. Link the folder of one project, so agents cannot change anything else.',
      );
      expect(await folderLinkRefusal("/usr/share")).toContain("the computer's own system");
    },
  );

  it("a folder that cannot be looked through is not taken", async () => {
    const dir = folder();
    vi.stubEnv("PATH", "/nowhere");
    try {
      expect(await folderLinkRefusal(dir).catch(() => "threw")).toBe(
        `Forerunner could not look through "${dir}", so it was not linked. Check that you can open every folder in it, then try again.`,
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("an agent in the person's own folder (W1)", () => {
  function tools(dir: string) {
    const all = fileTools();
    const call = async (name: string, input: Record<string, string>, runId = "run-1") =>
      (all.get(name) as ToolSpec).execute(input, {
        cwd: dir,
        allowedPaths: [dir],
        runId,
      } as unknown as ToolExecutionContext);
    return {
      read: (path: string, runId?: string) => call("read_file", { path }, runId),
      write: (path: string, content: string, runId?: string) =>
        call("write_file", { path, content }, runId),
    };
  }
  const linked = () => {
    const dir = folder();
    keepHistoryOutside(dir, join(dirname(dirname(dir)), "history"));
    return dir;
  };

  it("never writes over a file the person saved since it read it, nor over one it never read", async () => {
    const dir = linked();
    const t = tools(dir);
    const page = join(dir, "index.html");
    expect(await t.write("index.html", "mine\n")).toEqual({
      content:
        "index.html is there already and you have not read it: read it first, so nothing the person wrote is lost.",
      isError: true,
    });
    await t.read("index.html");
    writeFileSync(page, "<h1>Ada's title</h1>\n");
    expect(await t.write("index.html", "mine\n")).toEqual({
      content:
        "index.html changed since you read it, and the person works in this folder too: read it again and write your change into what is there now.",
      isError: true,
    });
    expect(readFileSync(page, "utf8")).toBe("<h1>Ada's title</h1>\n");
    // What another run read is nothing this one knows.
    await t.read("index.html", "run-2");
    expect(await t.write("index.html", "mine\n")).toMatchObject({ isError: true });
    await t.read("index.html");
    expect(await t.write("index.html", "mine\n")).not.toHaveProperty("isError");
    // Its own file it may write again, and a new one at once.
    expect(await t.write("index.html", "mine 2\n")).not.toHaveProperty("isError");
    expect(await t.write("neu/Über uns.html", "hi\n")).not.toHaveProperty("isError");
    expect(readFileSync(page, "utf8")).toBe("mine 2\n");
  });

  it("in a folder Forerunner made, it writes as before", async () => {
    const dir = folder();
    expect(await tools(dir).write("index.html", "new\n")).not.toHaveProperty("isError");
  });

  it("is told whose folder it is, that the person may be changing it, and that git is not its to write", () => {
    const lines = gitConstraints(null, [folder()]).join("\n");
    expect(lines).toContain("You work directly in the person's own folder on this computer");
    expect(lines).toContain("Read a file right before you change it");
    expect(lines).toContain("Do not commit, and change nothing with git");
    expect(lines).toContain("do not report it as not met");
    expect(lines).not.toContain("the person keeps the history");
  });

  it("its skills' copies are no new files to git of the person's own, and all of it goes when the run ends", async () => {
    const dir = linked();
    await run(["git", "init", "-q"], { cwd: dir });
    const skill = join(dirname(dir), "skill");
    mkdirSync(skill);
    writeFileSync(join(skill, "SKILL.md"), "# s\n");
    const copies = new SkillCopies({ recordFile: join(dirname(dir), "copies.json") });
    const copied = copies.copyIn(dir, [{ name: "s", folder: skill, files: ["SKILL.md"] }], "run-1");
    const status = await run(["git", "status", "--porcelain", "-uall"], { cwd: dir });
    expect(status.stdout.trim()).toBe("?? index.html");
    copies.remove(copied);
    expect(readdirSync(dir).sort()).toEqual([".git", "index.html"]);
  });
});
