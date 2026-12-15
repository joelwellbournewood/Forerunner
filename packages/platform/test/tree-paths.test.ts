import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  linkOnTheWay,
  notWrittenSentence,
  strictlyInside,
  treePathUnder,
  writableTreePath,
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
      "Local only/CON",
    ])
      expect(treePathUnder(copyWin, p, win), p).toBeNull();
  });

  it("names git refuses on every computer lead nowhere: '', '.', '..', '.git' in any capitals", () => {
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
