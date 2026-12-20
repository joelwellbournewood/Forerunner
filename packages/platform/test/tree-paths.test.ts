import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  inGitFolder,
  isGitFolderName,
  linkOnTheWay,
  notWrittenSentence,
  strictlyInside,
  treePathUnder,
  writableTreePath,
  writeFileInFolder,
} from "../src/tree-paths.ts";

/**
 * A repository's tree can name anything (a hostile server serves ".." and ".git"; GitHub takes
 * a backslash): no tree path may lead a write, a rename or a removal out of the folder it is
 * joined onto, on any computer. Windows' rules are walked here with `path.win32` on every
 * computer, so a Linux run catches what only Windows would meet.
 */
describe("tree paths", () => {
  const win = path.win32;
  const posix = path.posix;
  const copyWin = "C:\\Users\\me\\AppData\\Local\\forerunner\\worktrees\\docs\\copy";
  const copyPosix = "/home/me/.local/share/forerunner/worktrees/docs/copy";

  it("a backslash name leads out of the copy on Windows: the Local only walk's names check of c0f4b8ab let it through", () => {
    // `Local only/..\..\notes.txt` from a tree GitHub accepts: Windows reads the backslashes as
    // folder breaks, so the join is the file beside the copy.
    expect(win.join(copyWin, "Local only", "..\\..\\notes.txt")).toBe(
      "C:\\Users\\me\\AppData\\Local\\forerunner\\worktrees\\docs\\notes.txt",
    );
    for (const p of [
      "Local only/..\\..\\notes.txt",
      "Local only/..\\..\\..\\..\\..\\..\\Documents",
      "Local only/a\\..\\..\\..\\b.txt",
      "Local only/C:\\Windows\\win.ini",
      "Local only/C:notes.txt",
      "Local only/notes.txt:secret",
      "Local only/\\\\server\\share\\x.txt",
      "docs./x.md",
      "docs /x.md",
      ".git./hooks/post-checkout",
      "GIT~1/hooks/post-checkout",
      "git~2/hooks/post-checkout",
      "Local only/CON",
    ])
      expect(treePathUnder(copyWin, p, win), p).toBeNull();
  });

  it("names git refuses on every computer lead nowhere: '', '.', '..', '.git' in any capitals, with trailing dots or spaces, and its short name git~1", () => {
    for (const rules of [win, posix]) {
      const dir = rules === win ? copyWin : copyPosix;
      for (const p of [
        "a/../../outside.txt",
        "../outside.txt",
        "Local only/../notes.txt",
        "./a.txt",
        "a//b.txt",
        "/etc/passwd",
        "",
        ".git/hooks/post-checkout",
        ".GIT/config",
        "sub/.Git/config",
        // git refuses these on Linux too (core.protectNTFS is on everywhere): `git add` stops on
        // them, so they are git's folder wherever the copy goes (U-114).
        ".git./config",
        ".git /config",
        ".Git. ./config",
        "GIT~1/config",
        "sub/git~1./config",
      ])
        expect(
          treePathUnder(dir, p, rules),
          `${rules === win ? "win32" : "posix"}: ${p}`,
        ).toBeNull();
    }
  });

  it("ordinary names land where git puts them, and a backslash or ':' is a plain character off Windows", () => {
    expect(treePathUnder(copyWin, "Local only/notes ä.txt", win)).toBe(
      `${copyWin}\\Local only\\notes ä.txt`,
    );
    expect(treePathUnder(copyWin, "docs/decisions/0001-a..b.md", win)).toBe(
      `${copyWin}\\docs\\decisions\\0001-a..b.md`,
    );
    expect(treePathUnder(copyWin, "..foo/.gitignore", win)).toBe(`${copyWin}\\..foo\\.gitignore`);
    expect(treePathUnder(copyPosix, "Local only/..\\..\\notes.txt", posix)).toBe(
      `${copyPosix}/Local only/..\\..\\notes.txt`,
    );
    expect(treePathUnder(copyPosix, "ab:c.txt", posix)).toBe(`${copyPosix}/ab:c.txt`);
    expect(treePathUnder(copyPosix, "docs./x.md", posix)).toBe(`${copyPosix}/docs./x.md`);
    // Git on Linux and macOS keeps "git~2": only Windows can give it to ".git".
    expect(treePathUnder(copyPosix, "git~2/x.md", posix)).toBe(`${copyPosix}/git~2/x.md`);
    expect(treePathUnder(copyPosix, ".github/workflows/ci.yml", posix)).toBe(
      `${copyPosix}/.github/workflows/ci.yml`,
    );
  });

  it("strictly inside: never the folder itself, its parent, a sibling with its name as a prefix, or another drive", () => {
    expect(strictlyInside(copyWin, `${copyWin}\\a`, win)).toBe(true);
    expect(strictlyInside(copyWin, `${copyWin.toUpperCase()}\\a`, win)).toBe(true);
    expect(strictlyInside(copyWin, copyWin, win)).toBe(false);
    expect(strictlyInside(copyWin, `${copyWin}2\\a`, win)).toBe(false);
    expect(strictlyInside(copyWin, "D:\\copy\\a", win)).toBe(false);
    expect(strictlyInside(copyPosix, `${copyPosix}/..foo`, posix)).toBe(true);
    expect(strictlyInside(copyPosix, `${copyPosix}/../x`, posix)).toBe(false);
  });

  it.skipIf(process.platform === "win32")(
    "a link the tree checked out is never written through: the first link on the way is named, and a path not yet there is fine",
    () => {
      const root = mkdtempSync(path.join(tmpdir(), "fr-tree-paths-"));
      const copy = path.join(root, "copy");
      mkdirSync(path.join(copy, "docs"), { recursive: true });
      mkdirSync(path.join(root, "outside"));
      writeFileSync(path.join(root, "outside", "agents.md"), "the person's\n");
      symlinkSync("../outside", path.join(copy, "notes"));
      symlinkSync("../outside/agents.md", path.join(copy, "AGENTS.md"));
      symlinkSync("../outside/nothing-yet.md", path.join(copy, "CLAUDE.md"));
      expect(linkOnTheWay(copy, path.join(copy, "notes", "x.md"))).toBe("notes");
      expect(linkOnTheWay(copy, path.join(copy, "AGENTS.md"))).toBe("AGENTS.md");
      expect(linkOnTheWay(copy, path.join(copy, "CLAUDE.md"))).toBe("CLAUDE.md");
      expect(linkOnTheWay(copy, path.join(copy, "docs", "overview.md"))).toBeNull();
      expect(linkOnTheWay(copy, path.join(copy, "new", "deep", "x.md"))).toBeNull();
      expect(linkOnTheWay(copy, path.join(root, "outside", "agents.md"))).toBe(".");
      expect(writableTreePath(copy, "notes/x.md")).toBeNull();
      expect(writableTreePath(copy, "AGENTS.md")).toBeNull();
      expect(writableTreePath(copy, "a/../../outside/agents.md")).toBeNull();
      expect(writableTreePath(copy, "docs/overview.md")).toBe(
        path.join(copy, "docs", "overview.md"),
      );
    },
  );

  it("a file where a folder goes is on the way too (Git for Windows checks a link out as a file without the right to make links)", () => {
    const root = mkdtempSync(path.join(tmpdir(), "fr-tree-paths-"));
    const copy = path.join(root, "copy");
    mkdirSync(copy);
    writeFileSync(path.join(copy, "notes"), "../outside\n");
    expect(linkOnTheWay(copy, path.join(copy, "notes", "x.md"))).toBe("notes");
    expect(linkOnTheWay(copy, path.join(copy, "notes"))).toBeNull();
    expect(writableTreePath(copy, "notes/x.md")).toBeNull();
    expect(writableTreePath(copy, "notes")).toBe(path.join(copy, "notes"));
  });

  it("the sentence names what was left out as code, so a name carries no link or formatting", () => {
    expect(
      notWrittenSentence(["a/../../outside.txt", ".git/hooks/post-checkout", "notes/x.md"]),
    ).toBe(
      "Not written: `a/../../outside.txt`, `.git/hooks/post-checkout` and `notes/x.md`. Forerunner writes no file outside the repository's folder, into its .git folder, through a link, or where the repository has a file in place of a folder.",
    );
    expect(notWrittenSentence(["[x](https://example.test)`y`"])).toBe(
      "Not written: `` [x](https://example.test)`y` ``. Forerunner writes no file outside the repository's folder, into its .git folder, through a link, or where the repository has a file in place of a folder.",
    );
    expect(notWrittenSentence(["1", "2", "3", "4", "5", "6", "7"])).toMatch(
      /^Not written: `1`, `2`, `3`, `4`, `5` and 2 more\. /,
    );
  });
});

/**
 * U-114: a run writes the files of its work, never its folder's git. A config, a hook or a
 * marker written there runs on this computer at Forerunner's next git command in the folder
 * (a filter, an fsmonitor, a hook), outside every sandbox. `inGitFolder` is the one check every
 * host-side writer a run can steer asks: a name on the way is git's own folder as written,
 * once ".." is resolved, and once the links on the way are followed.
 */
describe("a run's write into a git folder (U-114)", () => {
  const win = path.win32;
  const posix = path.posix;
  const copyWin = "C:\\Users\\me\\AppData\\Local\\forerunner\\worktrees\\task";
  const copyPosix = "/home/me/.local/share/forerunner/worktrees/task";

  it("git's folder in every name git reads as it: any capitals, trailing dots or spaces, the short name git~1", () => {
    for (const n of [
      ".git",
      ".GIT",
      ".Git",
      ".git.",
      ".git ",
      ".git. .",
      "git~1",
      "GIT~1",
      "git~1 ",
      // A ":" opens a stream of the same folder on Windows (NTFS, CVE-2019-1352): git's own
      // check reads ".git" followed by ":" as ".git", and refuses it on Linux too.
      ".git::$INDEX_ALLOCATION",
      ".git:$I30:$INDEX_ALLOCATION",
      ".GIT. :x",
      "git~1::$INDEX_ALLOCATION",
      // Code points HFS+ ignores in a name, as git's is_hfs_dotgit skips them (CVE-2014-9390).
      ".g\u200cit",
      "\ufeff.git",
      ".GIT\u200d",
      ".git\u200e",
      "\u202a.g\u206fi\u200ft",
    ])
      expect(isGitFolderName(n), n).toBe(true);
    for (const n of [
      ".github",
      ".gitignore",
      ".gitkeep",
      "git",
      "..git",
      "x.git",
      ".git-x",
      "git~",
      "git~2",
      "a.git.",
      "a.git:x",
      ".gitx:y",
      // A zero width space is not one HFS+ ignores, nor does git.
      ".g\u200bit",
    ])
      expect(isGitFolderName(n), n).toBe(false);
  });

  it("a path is in a git folder when a name on the way is one, '..' resolved, with each computer's rules", () => {
    for (const [rules, root] of [
      [win, copyWin],
      [posix, copyPosix],
    ] as const) {
      const at = (p: string) => rules.resolve(root, ...p.split("/"));
      const name = rules === win ? "win32" : "posix";
      for (const p of [
        ".git/config",
        ".GIT/config",
        "a/../.git/hooks/x",
        ".git/forerunner-local-only.json",
        "sub/.git/config",
        ".git./config",
        ".git /hooks/pre-commit",
        "GIT~1/config",
        ".git",
      ])
        expect(inGitFolder(root, at(p), rules), `${name}: ${p}`).toBe(true);
      for (const p of [
        ".gitignore",
        ".github/workflows/ci.yml",
        "src/git.ts",
        "docs/.gitkeep",
        "a/.git-notes/x",
        "git~2/x",
      ])
        expect(inGitFolder(root, at(p), rules), `${name}: ${p}`).toBe(
          rules === win && p === "git~2/x",
        );
    }
    // A backslash is a folder break on Windows: "sub\\.git\\config" is the nested git's config.
    expect(inGitFolder(copyWin, `${copyWin}\\sub\\.git\\config`, win)).toBe(true);
    // NTFS opens ".git::$INDEX_ALLOCATION" and ".git:$I30:$INDEX_ALLOCATION" as the folder .git
    // itself (CVE-2019-1352), and so does Windows' short name with a stream; git's is_ntfs_dotgit
    // reads them as .git, so a write there is a write into git's folder.
    for (const p of [
      `${copyWin}\\.git::$INDEX_ALLOCATION\\config`,
      `${copyWin}\\.git:$I30:$INDEX_ALLOCATION\\hooks\\pre-commit`,
      `${copyWin}\\GIT~1::$INDEX_ALLOCATION\\config`,
      `${copyWin}\\git~2:$I30:$INDEX_ALLOCATION\\config`,
      `${copyWin}\\sub\\.Git. ::$INDEX_ALLOCATION\\config`,
    ])
      expect(inGitFolder(copyWin, p, win), p).toBe(true);
    expect(inGitFolder(copyPosix, `${copyPosix}/.git::$INDEX_ALLOCATION/config`, posix)).toBe(true);
  });

  it.skipIf(process.platform === "win32")(
    "a link on the way is followed, a dangling one by its text: a write through it lands in the git folder",
    () => {
      const root = mkdtempSync(path.join(tmpdir(), "fr-git-folder-"));
      const copy = path.join(root, "copy");
      mkdirSync(path.join(copy, ".git", "hooks"), { recursive: true });
      mkdirSync(path.join(copy, "sub"), { recursive: true });
      mkdirSync(path.join(copy, "src"), { recursive: true });
      symlinkSync(".git", path.join(copy, "alias"));
      symlinkSync(".git/hooks", path.join(copy, "hooksdir"));
      symlinkSync(".git/not-yet", path.join(copy, "later"));
      symlinkSync("../.git", path.join(copy, "sub", "up"));
      symlinkSync("src", path.join(copy, "plain"));
      symlinkSync("loop", path.join(copy, "loop"));
      const at = (p: string) => path.join(copy, ...p.split("/"));
      for (const p of ["alias/config", "hooksdir/pre-commit", "later/x", "sub/up/config", "loop/x"])
        expect(inGitFolder(copy, at(p)), p).toBe(true);
      for (const p of ["plain/a.ts", "src/a.ts", "new/deep/x.md", "sub/x.md"])
        expect(inGitFolder(copy, at(p)), p).toBe(false);
      rmSync(root, { recursive: true, force: true });
    },
  );

  // U-114 review, round 3: a relative link in the folder that climbs out of it and comes back by
  // the folder's own name leads into the folder, as the kernel reads it. Before, the walk refused
  // the first ".." at the folder. Both walks: Linux's, through the folders it holds open, and
  // the walk by path of macOS and Windows.
  it.skipIf(process.platform === "win32")(
    "a relative link that climbs out of the folder and back in by its own name is written through on both walks; one that stays out, or reaches .git, is refused",
    () => {
      const root = mkdtempSync(path.join(tmpdir(), "fr-back-in-"));
      const copy = path.join(root, "copy");
      mkdirSync(path.join(copy, ".git"), { recursive: true });
      mkdirSync(path.join(copy, "inner"), { recursive: true });
      writeFileSync(path.join(copy, ".git", "config"), "[core]\n");
      symlinkSync(path.join("..", "copy", "inner"), path.join(copy, "deep"));
      // From copy/inner: out of copy and of root, back in by root's name and then copy's.
      symlinkSync(
        path.join("..", "..", "..", path.basename(root), "copy"),
        path.join(copy, "inner", "up"),
      );
      symlinkSync(path.join("..", "copy-not"), path.join(copy, "away"));
      symlinkSync(path.join("..", "copy", ".git"), path.join(copy, "gitback"));
      for (const anchored of process.platform === "linux" ? [true, false] : [false]) {
        writeFileInFolder(copy, path.join(copy, "deep", `a-${anchored}.txt`), "ok", { anchored });
        expect(readFileSync(path.join(copy, "inner", `a-${anchored}.txt`), "utf8")).toBe("ok");
        writeFileInFolder(copy, path.join(copy, "inner", "up", `b-${anchored}.txt`), "ok", {
          anchored,
        });
        expect(readFileSync(path.join(copy, `b-${anchored}.txt`), "utf8")).toBe("ok");
        expect(() =>
          writeFileInFolder(copy, path.join(copy, "away", "x.txt"), "x", { anchored }),
        ).toThrow(/is not inside the folder/);
        expect(() =>
          writeFileInFolder(copy, path.join(copy, "gitback", "config"), "x", { anchored }),
        ).toThrow(/\.git/);
      }
      expect(existsSync(path.join(root, "copy-not"))).toBe(false);
      expect(readFileSync(path.join(copy, ".git", "config"), "utf8")).toBe("[core]\n");
      rmSync(root, { recursive: true, force: true });
    },
  );

  // U-114 follow-up: when the walk gives up (a loop of links, or a folder on the way that keeps
  // changing while it writes, as a command of the run that keeps exchanging `sub` with a link
  // to .git does), it refuses through `refuse("loop", rel)` like every other refusal, with words
  // that say what happened. Before, it threw a plain Error (code ELOOP, "too many links or
  // changes on the way to ..."), which write_file and the sandbox's writer passed on as it was
  // (2 failures in 7 runs of the container's exchange case). The loop here is one only the walk
  // meets: `l1` is `missing/../m/../back`, and a check by path (`inGitFolder`) stops at
  // `missing`, which is not there yet, and reads the rest by its text (`back`, not there
  // either); the walk makes `missing`, goes back up, follows `m` into `sub/deep`, back up into
  // `sub`, and `sub/back` leads to `l1` again.
  it.skipIf(process.platform === "win32")(
    "a loop of links only the walk meets is refused as a loop on both walks, in the words of a path that kept changing or loops; nothing is written",
    () => {
      const root = mkdtempSync(path.join(tmpdir(), "fr-loop-"));
      const copy = path.join(root, "copy");
      mkdirSync(path.join(copy, ".git"), { recursive: true });
      writeFileSync(path.join(copy, ".git", "config"), "[core]\n");
      mkdirSync(path.join(copy, "sub", "deep"), { recursive: true });
      symlinkSync(path.join("sub", "deep"), path.join(copy, "m"));
      symlinkSync(path.join("..", "l1"), path.join(copy, "sub", "back"));
      symlinkSync(["missing", "..", "m", "..", "back"].join(path.sep), path.join(copy, "l1"));
      const target = path.join(copy, "l1", "x");
      expect(inGitFolder(copy, target)).toBe(false);
      for (const anchored of process.platform === "linux" ? [true, false] : [false]) {
        expect(() =>
          writeFileInFolder(copy, target, "x", {
            anchored,
            refuse: (reason, rel) => new Error(`refused (${reason}): ${rel}`),
          }),
        ).toThrow(`refused (loop): ${path.join("l1", "x")}`);
        expect(() => writeFileInFolder(copy, target, "x", { anchored })).toThrow(
          /^Forerunner did not write `l1.x`: the folders on the way to it kept changing while it was being written, or the links on the way lead round in a loop\. Stop any command that keeps changing them, or write the file by a path without links, then try again\.$/,
        );
      }
      expect(readFileSync(path.join(copy, ".git", "config"), "utf8")).toBe("[core]\n");
      expect(existsSync(path.join(copy, "back"))).toBe(false);
      expect(existsSync(path.join(copy, "x"))).toBe(false);
      expect(existsSync(path.join(copy, "sub", "x"))).toBe(false);
      expect(existsSync(path.join(copy, "sub", "deep", "x"))).toBe(false);
      expect(existsSync(path.join(copy, "missing", "x"))).toBe(false);
      rmSync(root, { recursive: true, force: true });
    },
  );
});
