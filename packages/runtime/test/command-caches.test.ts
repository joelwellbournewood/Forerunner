import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { excludeCommandCaches, excludeNeverPushed } from "@forerunner/capabilities";
import {
  COMMAND_CACHE_PATTERNS,
  commandCachesIn,
  isCommandCache,
  join,
  run,
} from "@forerunner/platform";
import { afterAll, describe, expect, it } from "vitest";
import { claudeCodeEnv } from "../src/agent/sdk.ts";
import { buildContainerRunArgv } from "../src/sandbox/container.ts";
import { ProcessSandbox } from "../src/sandbox/process.ts";

/**
 * live-early (W8j-lce-pycache-repo): both pull requests of a live plan carried
 * tests/__pycache__/*.pyc that the coder's pytest left. Every place a run's command runs now
 * writes no Python bytecode cache (`PYTHONDONTWRITEBYTECODE=1`), and a clone Forerunner commits
 * in keeps the caches out of `git add -A` through its own `.git/info/exclude`, never the
 * person's `.gitignore`. The real daemon's case (a pushed branch without the caches):
 * apps/ui/test/real-daemon-command-leftovers.test.ts.
 */
const folders: string[] = [];
afterAll(() => {
  for (const f of folders) rmSync(f, { recursive: true, force: true });
});
const folder = (prefix: string) => {
  const f = mkdtempSync(join(tmpdir(), prefix));
  folders.push(f);
  return f;
};

describe("a run's commands write no Python bytecode cache (W8j-lce-pycache-repo)", () => {
  it("the process sandbox: every command gets PYTHONDONTWRITEBYTECODE=1, and a command reads it", async () => {
    const sandbox = await ProcessSandbox.create({
      worktree: folder("fr-caches-sandbox-"),
      limits: { timeoutMs: 30_000 },
      network: { mode: "none" },
      baseEnv: { ...process.env, PYTHONDONTWRITEBYTECODE: "" },
    });
    try {
      expect(sandbox.envFor().PYTHONDONTWRITEBYTECODE).toBe("1");
      const r = await sandbox.run([
        process.execPath,
        "-e",
        "console.log(process.env.PYTHONDONTWRITEBYTECODE)",
      ]);
      expect(r.stdout).toBe("1\n");
    } finally {
      await sandbox.destroy();
    }
  });

  it("the container sandbox: `-e PYTHONDONTWRITEBYTECODE=1` before the sandbox's own variables", () => {
    const argv = buildContainerRunArgv({
      engine: "docker",
      image: "forerunner-runner:local",
      name: "fr-x",
      worktree: "/w",
      limits: { timeoutMs: 30_000 },
      network: { mode: "none" },
      env: { CI: "1" },
    });
    const at = argv.indexOf("PYTHONDONTWRITEBYTECODE=1");
    expect(at).toBeGreaterThan(0);
    expect(argv[at - 1]).toBe("-e");
    expect(at).toBeLessThan(argv.indexOf("CI=1"));
  });

  it("Claude Code's own Bash (host commands) gets it; a run without commands gets nothing extra", () => {
    expect(claudeCodeEnv({ PATH: "/bin" }, { commands: true })).toEqual({
      PATH: "/bin",
      PYTHONDONTWRITEBYTECODE: "1",
    });
    expect(claudeCodeEnv({ PATH: "/bin" })).toEqual({ PATH: "/bin" });
  });
});

describe("a clone Forerunner commits in keeps a command's caches out of git (W8j-lce-pycache-repo)", () => {
  const git = (dir: string, ...args: string[]) =>
    run(["git", "-c", "user.name=t", "-c", "user.email=t@x.test", ...args], { cwd: dir });

  it("git add -A stages the work and no cache; the person's .gitignore is unchanged; a tracked cache that changes is still committed; idempotent", async () => {
    const dir = folder("fr-caches-clone-");
    await git(dir, "init", "-q", "-b", "main");
    writeFileSync(join(dir, ".gitignore"), "dist/\n");
    mkdirSync(join(dir, "legacy"), { recursive: true });
    writeFileSync(join(dir, "legacy", "old.pyc"), "tracked before\n");
    await git(dir, "add", "-A");
    await git(dir, "commit", "-q", "-m", "the person's repository");

    excludeNeverPushed(dir);
    expect(excludeCommandCaches(dir)).toBe(true);
    expect(excludeCommandCaches(dir)).toBe(true);
    const exclude = readFileSync(join(dir, ".git", "info", "exclude"), "utf8");
    for (const p of COMMAND_CACHE_PATTERNS)
      expect(exclude.split("\n").filter((l) => l === p)).toHaveLength(1);
    // Forerunner's never-pushed lines stay as they were.
    expect(exclude).toContain("/Local only/");

    mkdirSync(join(dir, "tests", "__pycache__"), { recursive: true });
    mkdirSync(join(dir, ".pytest_cache", "v"), { recursive: true });
    writeFileSync(join(dir, "index.html"), "<!doctype html>\n");
    writeFileSync(join(dir, "tests", "__pycache__", "test_x.cpython-313.pyc"), "x");
    writeFileSync(join(dir, "tests", "helper.pyc"), "x");
    writeFileSync(join(dir, ".pytest_cache", "v", "nodeids"), "[]");
    writeFileSync(join(dir, "legacy", "old.pyc"), "changed by the run\n");
    await git(dir, "add", "-A");
    const staged = (await git(dir, "diff", "--cached", "--name-only")).stdout.trim().split("\n");
    expect(staged.sort()).toEqual(["index.html", "legacy/old.pyc"]);
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).toBe("dist/\n");
  });

  it("false with no git; isCommandCache tells caches from work", () => {
    expect(excludeCommandCaches(folder("fr-caches-nogit-"))).toBe(false);
    expect(
      commandCachesIn([
        "tests/__pycache__/a.cpython-313.pyc",
        "src\\__pycache__\\b.pyc",
        "x.pyo",
        ".mypy_cache/3.12/cache.db",
        ".ruff_cache/content",
        "docs/.DS_Store",
        "Thumbs.db",
        "src/pycache_tools.py",
        "docs/testing.md",
        "node_modules/a/index.js",
        "pyc.md",
      ]),
    ).toEqual([
      "tests/__pycache__/a.cpython-313.pyc",
      "src\\__pycache__\\b.pyc",
      "x.pyo",
      ".mypy_cache/3.12/cache.db",
      ".ruff_cache/content",
      "docs/.DS_Store",
      "Thumbs.db",
    ]);
    expect(isCommandCache("__pycache__")).toBe(false);
  });
});
