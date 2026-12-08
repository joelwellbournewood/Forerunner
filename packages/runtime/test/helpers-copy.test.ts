import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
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
import { join, toPosix } from "@forerunner/platform";
import {
  gitConfigCommand,
  gitConfigPath,
  gitConfigValue,
  shellPath,
} from "@forerunner/testenv/git-config";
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
    // a .git file pointing at the parent's .git, a nested repository. Paths in them are written
    // as git and its shell read them on Windows too (testenv/src/git-config.ts).
    writeFileSync(
      join(copy.dir, "test_app.py"),
      "from app import add\n\ndef test_add():\n    assert add(1, 2) == 3\n",
    );
    writeFileSync(join(copy.dir, ".gitattributes"), "*.py filter=evil diff=evil\n");
    writeFileSync(join(copy.dir, ".git"), `gitdir: ${toPosix(join(parent, ".git"))}\n`);
    mkdirSync(join(copy.dir, "h"));
    writeFileSync(join(copy.dir, "h", "pre-commit"), `#!/bin/sh\ntouch ${shellPath(marker)}\n`, {
      mode: 0o755,
    });
    const touch = gitConfigValue(`touch ${shellPath(marker)}`);
    writeFileSync(
      join(copy.dir, "gitconfig"),
      `[core]\n\thooksPath = ${gitConfigPath(join(copy.dir, "h"))}\n\tfsmonitor = ${touch}\n[filter "evil"]\n\tclean = ${touch}\n[diff "evil"]\n\ttextconv = ${touch}\n`,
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

  it("never follows a folder that is a link: a tracked file under a folder the parent replaced with a link to elsewhere stays out (review of helpers-core)", async () => {
    const { parent, worktrees, home } = parentClone();
    mkdirSync(join(parent, "sub"));
    writeFileSync(join(parent, "sub", "a.txt"), "the parent's own\n");
    sh(parent, "add", "-A");
    sh(parent, "commit", "--quiet", "-m", "sub");
    // The parent (or its commands) swaps the folder for a link to a folder outside the project:
    // the index still lists sub/a.txt, and the file system resolves it through the link.
    const outside = join(home, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "a.txt"), "outside the project\n");
    rmSync(join(parent, "sub"), { recursive: true });
    let linked = true;
    try {
      symlinkSync(outside, join(parent, "sub"), "dir");
    } catch {
      linked = false; // Windows without the right: nothing to check
    }
    expect(sh(parent, "ls-files", "--cached")).toContain("sub/a.txt");
    const copy = await makeHelperCopy({
      source: parent,
      root: helpersRootOf(worktrees),
      parentRunId: "p",
      helperRunId: "h",
      commands: true,
      nowIso: "2026-12-07T10:00:00.000Z",
    });
    if (linked) {
      const state = folderState(copy.dir);
      expect(Object.keys(state).sort()).toEqual([".gitignore", "app.py", "new.py"]);
      expect(existsSync(join(copy.dir, "sub"))).toBe(false);
      // Nothing of the outside folder is in the snapshot either.
      const files = execFileSync("git", [`--git-dir=${copy.gitDir}`, "ls-files"], {
        cwd: copy.dir,
        encoding: "utf8",
      });
      expect(files).not.toContain("sub/");
    }
    await removeHelperCopy(copy);
  });

  it("a link the helper made in its copy is never in its patch: one to a folder outside, one up out of the copy, one beside a draft, one in place of a file (check2, never cut)", async () => {
    const { parent, worktrees, home } = parentClone();
    const copy = await makeHelperCopy({
      source: parent,
      root: helpersRootOf(worktrees),
      parentRunId: "p",
      helperRunId: "h",
      commands: true,
      nowIso: "2026-12-07T10:00:00.000Z",
    });
    const outside = join(home, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "keep.txt"), "outside the copy\n");
    let linked = true;
    try {
      symlinkSync(outside, join(copy.dir, "escape"), "dir");
      symlinkSync("../../..", join(copy.dir, "up"), "dir");
      mkdirSync(join(copy.dir, "test"));
      symlinkSync(join(parent, "app.py"), join(copy.dir, "test", "app_link.py"));
      // A file of the snapshot replaced with a link: the patch reads it as unchanged.
      rmSync(join(copy.dir, "new.py"));
      symlinkSync(join(outside, "keep.txt"), join(copy.dir, "new.py"));
    } catch {
      linked = false; // Windows without the right: nothing to check
    }
    writeFileSync(join(copy.dir, "test", "test_app.py"), "assert True\n");
    const patch = await helperPatch(copy);
    expect(patch).toContain("+++ b/test/test_app.py");
    if (linked) {
      expect(patch).not.toContain("120000");
      const files = [...patch.matchAll(/^diff --git a\/(\S+) b\/\S+$/gm)].map((m) => m[1]);
      expect(files).toEqual(["test/test_app.py"]);
      expect(patch).not.toContain(outside);
      expect(patch).not.toContain("../../..");
    }
    expect(readFileSync(join(outside, "keep.txt"), "utf8")).toBe("outside the copy\n");
    await removeHelperCopy(copy);
  });

  it("nothing a config names runs at the patch: the person's global and the system's config, git's config variables and the copy's own git data plant hooks, a monitor, a filter the copy's .gitattributes names, an external diff and a text conversion; none runs (check2, never cut)", async () => {
    const { worktrees, home, parent } = parentClone();
    const copy = await makeHelperCopy({
      source: parent,
      root: helpersRootOf(worktrees),
      parentRunId: "p",
      helperRunId: "h",
      commands: false,
      nowIso: "2026-12-07T10:00:00.000Z",
    });
    const markers = join(home, "markers");
    mkdirSync(markers);
    // Each planted command leaves its own marker and passes its input through. Every path in the
    // planted text is written as git and its shell read it on Windows too: a native path's
    // backslashes are escapes in a config file (CI run 48009542949: "bad config line") and in the
    // `sh -c` git runs a configured program with (testenv/src/git-config.ts).
    const script = (name: string, body = "cat") => {
      const at = join(home, `${name}.sh`);
      writeFileSync(at, `#!/bin/sh\ntouch ${shellPath(join(markers, name))}\n${body}\n`, {
        mode: 0o755,
      });
      return at;
    };
    const hooks = join(home, "planted-hooks");
    mkdirSync(hooks);
    for (const hook of ["post-index-change", "pre-commit", "post-commit", "pre-auto-gc"])
      writeFileSync(
        join(hooks, hook),
        `#!/bin/sh\ntouch ${shellPath(join(markers, `hook-${hook}`))}\n`,
        { mode: 0o755 },
      );
    const attributes = join(home, "planted-attributes");
    writeFileSync(attributes, "*.py filter=evil diff=evil\n");
    const planted = [
      "[core]",
      `\thooksPath = ${gitConfigPath(hooks)}`,
      `\tfsmonitor = ${gitConfigCommand(script("fsmonitor", "exit 0"))}`,
      `\tattributesFile = ${gitConfigPath(attributes)}`,
      '[filter "evil"]',
      `\tclean = ${gitConfigCommand(script("clean"))}`,
      `\tsmudge = ${gitConfigCommand(script("smudge"))}`,
      "\trequired = true",
      "[diff]",
      `\texternal = ${gitConfigCommand(script("external", "exit 0"))}`,
      '[diff "evil"]',
      `\ttextconv = ${gitConfigCommand(script("textconv", 'cat "$1"'))}`,
      `\tcommand = ${gitConfigCommand(script("diffcommand", "exit 0"))}`,
      "",
    ].join("\n");
    // The person's global config (by variable and in a home), the system's, and Forerunner's own
    // git data for the copy (outside the helper's paths; planted here as the last backstop).
    const personHome = join(home, "person");
    mkdirSync(join(personHome, ".config", "git"), { recursive: true });
    writeFileSync(join(personHome, ".gitconfig"), planted);
    writeFileSync(join(personHome, ".config", "git", "config"), planted);
    const globalConfig = join(home, "global.gitconfig");
    const systemConfig = join(home, "system.gitconfig");
    writeFileSync(globalConfig, planted);
    writeFileSync(systemConfig, planted);
    appendFileSync(join(copy.gitDir, "config"), planted);
    // Every planted config is one git reads, on this OS, and names the planted programs: a file
    // git refused would plant nothing, and the case could not fail.
    for (const config of [
      join(personHome, ".gitconfig"),
      join(personHome, ".config", "git", "config"),
      globalConfig,
      systemConfig,
      join(copy.gitDir, "config"),
    ]) {
      const read = sh(home, "config", "-f", config, "--list");
      expect(read).toContain(`core.hookspath=${toPosix(hooks)}\n`);
      expect(read).toContain(`core.attributesfile=${toPosix(attributes)}\n`);
      expect(read).toContain(`filter.evil.clean=${shellPath(join(home, "clean.sh"))}\n`);
      expect(read).toContain(`diff.evil.textconv=${shellPath(join(home, "textconv.sh"))}\n`);
    }
    // What the helper wrote in its copy: a draft, and attributes naming the planted drivers for
    // its Python files (any other file's diff goes to the external diff).
    writeFileSync(join(copy.dir, ".gitattributes"), "*.py filter=evil diff=evil\n");
    writeFileSync(join(copy.dir, "test_app.py"), "from app import add\n\nassert add(1, 2) == 3\n");
    writeFileSync(join(copy.dir, "app.py"), "def add(a, b):\n    return b + a\n");
    const names = [
      "HOME",
      "XDG_CONFIG_HOME",
      "GIT_CONFIG_GLOBAL",
      "GIT_CONFIG_SYSTEM",
      "GIT_CONFIG_NOSYSTEM",
      "GIT_CONFIG_COUNT",
      "GIT_CONFIG_KEY_0",
      "GIT_CONFIG_VALUE_0",
      "GIT_EXTERNAL_DIFF",
    ];
    const saved = Object.fromEntries(names.map((n) => [n, process.env[n]]));
    Object.assign(process.env, {
      HOME: personHome,
      XDG_CONFIG_HOME: join(personHome, ".config"),
      GIT_CONFIG_GLOBAL: globalConfig,
      GIT_CONFIG_SYSTEM: systemConfig,
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "core.hooksPath",
      GIT_CONFIG_VALUE_0: toPosix(hooks),
      // Run with `sh -c` as a configured program is: one shell word.
      GIT_EXTERNAL_DIFF: shellPath(script("external-env", "exit 0")),
    });
    delete process.env.GIT_CONFIG_NOSYSTEM;
    let patch: string;
    try {
      patch = await helperPatch(copy);
    } finally {
      for (const n of names) {
        if (saved[n] === undefined) delete process.env[n];
        else process.env[n] = saved[n];
      }
    }
    expect(readdirSync(markers)).toEqual([]);
    // The draft is the files' bytes: no filter rewrote them, no text conversion shows instead.
    expect(patch).toContain("+++ b/test_app.py");
    expect(patch).toContain("+assert add(1, 2) == 3");
    expect(patch).toContain("-    return a + b\n+    return b + a");
    expect(patch).toContain("+++ b/.gitattributes");
    // And a second patch, with nothing planted in the variables, still runs nothing.
    await helperPatch(copy);
    expect(readdirSync(markers)).toEqual([]);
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
