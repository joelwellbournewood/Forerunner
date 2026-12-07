import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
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
import { join } from "@forerunner/platform";
import { afterEach, describe, expect, it } from "vitest";
import {
  helperPatch,
  helpersRootOf,
  makeHelperCopy,
  removeHelperCopy,
  sweepHelperCopies,
} from "../src/helpers/copy.ts";

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function sh(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1" },
  });
}

/** Every file under a folder (its .git included) with its bytes' hash: byte-for-byte state. */
export function folderState(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (at: string, rel: string) => {
    for (const e of readdirSync(at, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(join(at, e.name), r);
      else if (e.isFile())
        out[r] = createHash("sha256")
          .update(readFileSync(join(at, e.name)))
          .digest("hex");
      else out[r] = "link";
    }
  };
  walk(dir, "");
  return out;
}

/** A task's clone as Forerunner makes one: tracked, untracked, ignored, Local only, a deletion. */
function parentClone(): { home: string; parent: string; worktrees: string } {
  const home = mkdtempSync(join(tmpdir(), "fr-helper-copy-"));
  roots.push(home);
  const parent = join(home, "worktrees", "task-1");
  mkdirSync(parent, { recursive: true });
  sh(parent, "init", "--quiet", "-b", "main");
  sh(parent, "config", "user.email", "t@example.invalid");
  sh(parent, "config", "user.name", "t");
  writeFileSync(join(parent, "app.py"), "def add(a, b):\n    return a + b\n");
  writeFileSync(join(parent, "gone.txt"), "deleted by the parent\n");
  writeFileSync(join(parent, ".gitignore"), "build/\n");
  sh(parent, "add", "-A");
  sh(parent, "commit", "--quiet", "-m", "base");
  // The parent's working state: a new file, a deletion, an ignored build, Local only.
  writeFileSync(join(parent, "new.py"), "x = 1\n");
  rmSync(join(parent, "gone.txt"));
  mkdirSync(join(parent, "build"));
  writeFileSync(join(parent, "build", "out.bin"), "ignored");
  mkdirSync(join(parent, "Local only"));
  writeFileSync(join(parent, "Local only", "notes.txt"), "the person's own");
  mkdirSync(join(parent, ".forerunner-skills", "run-x", "pdf"), { recursive: true });
  writeFileSync(join(parent, ".forerunner-skills", "run-x", "pdf", "SKILL.md"), "other run's");
  sh(parent, "update-ref", "refs/heads/fr/task-1", "HEAD");
  return { home, parent, worktrees: join(home, "worktrees") };
}

describe("helpers-core HL-5: the helper's standalone copy", () => {
  it("copies the parent's working state as plain files with its own git data outside the copy, and leaves the parent byte-for-byte unchanged", async () => {
    const { parent, worktrees } = parentClone();
    const before = folderState(parent);
    const copy = await makeHelperCopy({
      source: parent,
      root: helpersRootOf(worktrees),
      parentRunId: "run-parent",
      helperRunId: "run-helper",
      commands: false,
      nowIso: "2026-12-07T10:00:00.000Z",
    });
    expect(copy.dir).toBe(join(worktrees, "helpers", "run-parent", "run-helper"));
    expect(copy.gitDir).toBe(join(worktrees, "helpers-git", "run-helper"));
    const files = Object.keys(folderState(copy.dir)).sort();
    // The parent's working state: its new file in, its deletion out, ignored and never-pushed
    // folders out, another run's skills copy out, and no .git of any kind in the copy.
    expect(files).toEqual([".gitignore", "app.py", "new.py"]);
    expect(existsSync(join(copy.dir, ".git"))).toBe(false);
    expect(folderState(parent)).toEqual(before);
    // The git data holds one snapshot commit and nothing of the parent's refs.
    const log = execFileSync("git", [`--git-dir=${copy.gitDir}`, "log", "--format=%s"], {
      encoding: "utf8",
    });
    expect(log.trim()).toBe("snapshot");
    const refs = execFileSync(
      "git",
      [`--git-dir=${copy.gitDir}`, "for-each-ref", "--format=%(refname)"],
      {
        encoding: "utf8",
      },
    );
    expect(refs).not.toContain("fr/task-1");
  });

  it("hands back only the helper's own changes as a patch, and nothing the helper planted runs", async () => {
    const { parent, worktrees, home } = parentClone();
    const before = folderState(parent);
    const copy = await makeHelperCopy({
      source: parent,
      root: helpersRootOf(worktrees),
      parentRunId: "run-parent",
      helperRunId: "run-helper",
      commands: false,
      nowIso: "2026-12-07T10:00:00.000Z",
    });
    const marker = join(home, "planted-ran");
    // What a helper (or its commands) could plant in its copy: a filter driver, a hook folder,
    // a .git file pointing at the parent's .git, a nested repository.
    writeFileSync(
      join(copy.dir, "test_app.py"),
      "from app import add\n\ndef test_add():\n    assert add(1, 2) == 3\n",
    );
    writeFileSync(join(copy.dir, ".gitattributes"), "*.py filter=evil diff=evil\n");
    writeFileSync(join(copy.dir, ".git"), `gitdir: ${join(parent, ".git")}\n`);
    mkdirSync(join(copy.dir, "h"));
    writeFileSync(join(copy.dir, "h", "pre-commit"), `#!/bin/sh\ntouch ${marker}\n`, {
      mode: 0o755,
    });
    writeFileSync(
      join(copy.dir, "gitconfig"),
      `[core]\n\thooksPath = ${join(copy.dir, "h")}\n\tfsmonitor = touch ${marker}\n[filter "evil"]\n\tclean = touch ${marker}\n[diff "evil"]\n\ttextconv = touch ${marker}\n`,
    );
    const patch = await helperPatch(copy);
    expect(existsSync(marker)).toBe(false);
    expect(patch).toContain("+++ b/test_app.py");
    expect(patch).toContain("assert add(1, 2) == 3");
    expect(patch).not.toContain("app.py\n--- a/app.py");
    // The parent's folder, refs, .git/config and hooks: byte-for-byte as before.
    expect(folderState(parent)).toEqual(before);
    await removeHelperCopy(copy);
    expect(existsSync(copy.dir)).toBe(false);
    expect(existsSync(copy.gitDir)).toBe(false);
    expect(existsSync(join(worktrees, "helpers", "run-parent"))).toBe(false);
  });

  it("never follows or makes a link", async () => {
    const { parent, worktrees, home } = parentClone();
    const outside = join(home, "secret.txt");
    writeFileSync(outside, "outside the project");
    let linked = true;
    try {
      symlinkSync(outside, join(parent, "link.txt"));
    } catch {
      linked = false; // Windows without the right: nothing to check
    }
    const copy = await makeHelperCopy({
      source: parent,
      root: helpersRootOf(worktrees),
      parentRunId: "p",
      helperRunId: "h",
      commands: false,
      nowIso: "2026-12-07T10:00:00.000Z",
    });
    if (linked) expect(existsSync(join(copy.dir, "link.txt"))).toBe(false);
    await removeHelperCopy(copy);
  });

  it("walks a folder without git by the same rules", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-helper-copy-nogit-"));
    roots.push(home);
    const src = join(home, "worktrees", "sdk-runs", "run-p");
    mkdirSync(join(src, "Local only"), { recursive: true });
    mkdirSync(join(src, "node_modules", "x"), { recursive: true });
    writeFileSync(join(src, "a.md"), "a");
    writeFileSync(join(src, "Local only", "b.md"), "b");
    writeFileSync(join(src, "node_modules", "x", "i.js"), "i");
    const copy = await makeHelperCopy({
      source: src,
      root: helpersRootOf(join(home, "worktrees")),
      parentRunId: "p",
      helperRunId: "h",
      commands: false,
      nowIso: "2026-12-07T10:00:00.000Z",
    });
    expect(Object.keys(folderState(copy.dir))).toEqual(["a.md"]);
    // With commands, the dependency folder comes too (under the cap) ...
    const withCmd = await makeHelperCopy({
      source: src,
      root: helpersRootOf(join(home, "worktrees")),
      parentRunId: "p",
      helperRunId: "h2",
      commands: true,
      nowIso: "2026-12-07T10:00:00.000Z",
    });
    expect(Object.keys(folderState(withCmd.dir)).sort()).toEqual(["a.md", "node_modules/x/i.js"]);
    // ... and is left out, and said, above it.
    const capped = await makeHelperCopy({
      source: src,
      root: helpersRootOf(join(home, "worktrees")),
      parentRunId: "p",
      helperRunId: "h3",
      commands: true,
      nowIso: "2026-12-07T10:00:00.000Z",
      dependencyCapBytes: 0,
    });
    expect(Object.keys(folderState(capped.dir))).toEqual(["a.md"]);
    expect(capped.leftOut).toEqual(["node_modules"]);
  });

  it("start-up sweep removes every copy and git data a crash left", async () => {
    const { parent, worktrees } = parentClone();
    const root = helpersRootOf(worktrees);
    const copy = await makeHelperCopy({
      source: parent,
      root,
      parentRunId: "p",
      helperRunId: "h",
      commands: false,
      nowIso: "2026-12-07T10:00:00.000Z",
    });
    expect(existsSync(copy.dir)).toBe(true);
    expect(await sweepHelperCopies(root)).toBe(2);
    expect(existsSync(copy.dir)).toBe(false);
    expect(existsSync(copy.gitDir)).toBe(false);
  });
});
