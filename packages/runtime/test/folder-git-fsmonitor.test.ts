import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, run } from "@forerunner/platform";
import type { TaskRow } from "@forerunner/state";
import { afterAll, describe, expect, it } from "vitest";
import { GitDiffPort } from "../src/loop/critic.ts";
import { holdFolder } from "../src/loop/folder-watch.ts";

/**
 * U-108 round 2 (N1): the folder's git config is the task's to write, and `core.fsmonitor`
 * there names a command git runs whenever it looks at the work tree (`git diff`, `git ls-files`,
 * `git check-ignore`). The git the critic's review diff and the review's folder watch run on the
 * person's computer must never run it. Before this fix both ran the folder's command (probed
 * with git 2.43: two runs per call).
 */
const folders: string[] = [];
afterAll(() => {
  for (const f of folders) rmSync(f, { recursive: true, force: true });
});

/**
 * A temp folder, and a monitor command (kept outside it) that records each run in a log; the
 * command goes into the folder's config once its first commit exists, so seeding never runs it.
 */
function monitoredFolder(): { dir: string; monitorCommand: string; ran: () => string } {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "fr-fsmonitor-")));
  const tools = realpathSync(mkdtempSync(join(tmpdir(), "fr-fsmonitor-tools-")));
  folders.push(dir, tools);
  const log = join(tools, "ran.log");
  writeFileSync(log, "");
  const monitor = join(tools, "monitor.cjs");
  writeFileSync(
    monitor,
    `require("node:fs").appendFileSync(${JSON.stringify(log)}, "ran\\n"); process.exit(1);\n`,
  );
  const slash = (p: string) => p.replace(/\\/g, "/");
  return {
    dir,
    monitorCommand: `"${slash(process.execPath)}" "${slash(monitor)}"`,
    ran: () => readFileSync(log, "utf8"),
  };
}

async function seed(dir: string, monitorCommand: string): Promise<void> {
  const git = (...args: string[]) =>
    run(["git", "-c", "user.name=t", "-c", "user.email=t@x.test", ...args], { cwd: dir });
  await git("init", "-q", "-b", "main");
  writeFileSync(join(dir, "clamp.js"), "export const clamp = (x) => x;\n");
  writeFileSync(join(dir, ".gitignore"), "dist/\n");
  await git("add", "-A");
  await git("commit", "-q", "-m", "before the task");
  await git("config", "core.fsmonitor", monitorCommand);
}

describe("U-108 round 2 (N1): git on the person's computer never runs the folder's fsmonitor command", () => {
  it("the critic's review diff reads the change and runs no monitor command", async () => {
    const f = monitoredFolder();
    await seed(f.dir, f.monitorCommand);
    writeFileSync(
      join(f.dir, "clamp.js"),
      "export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));\n",
    );
    writeFileSync(join(f.dir, "new.js"), "export const n = 1;\n");
    const diff = await new GitDiffPort(run).diffFor({ id: "t1" } as TaskRow, f.dir);
    expect(diff?.changedFiles).toEqual(["clamp.js", "new.js"]);
    expect(diff?.diff).toContain("+export const clamp = (x, lo, hi)");
    expect(f.ran()).toBe("");
  });

  it("the review's folder watch lists ignored and new files and runs no monitor command", async () => {
    const f = monitoredFolder();
    await seed(f.dir, f.monitorCommand);
    const held = await holdFolder(f.dir);
    // the check writes a new file of the work and one git ignores
    writeFileSync(join(f.dir, "out.txt"), "written by the check\n");
    mkdirSync(join(f.dir, "dist"));
    writeFileSync(join(f.dir, "dist", "bundle.js"), "built\n");
    const released = await held.release();
    expect(released.wrote?.created).toEqual(["out.txt"]);
    expect(f.ran()).toBe("");
  });
});

/**
 * U-114 (ADR 0126 item 2): a repository the run made inside its folder, with a `.git/config`
 * of its own naming a clean filter, a textconv program and a file-system monitor. Once the
 * folder tracks it (the run's own `git add sub && git commit`), `git diff` and `git status` on
 * this computer run `git status` inside it, and so its filter. The critic's review diff and the
 * review's folder watch never look into it.
 */
describe("U-114: a repository inside the task folder runs none of its own commands on this computer", () => {
  /** The folder with the run's repository `sub` tracked as a gitlink, and its tools' log. */
  async function nestedFolder(): Promise<{ dir: string; ran: () => string; clear: () => void }> {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "fr-nested-")));
    const tools = realpathSync(mkdtempSync(join(tmpdir(), "fr-nested-tools-")));
    folders.push(dir, tools);
    const log = join(tools, "ran.log");
    writeFileSync(log, "");
    const script = join(tools, "tool.cjs");
    writeFileSync(
      script,
      [
        'const fs = require("node:fs");',
        `fs.appendFileSync(${JSON.stringify(log)}, process.argv[2] + "\\n");`,
        'if (process.argv[2] === "clean") process.stdin.pipe(process.stdout);',
        'else if (process.argv[2] === "textconv") process.stdout.write(fs.readFileSync(process.argv[3]));',
        "else process.exit(1);",
        "",
      ].join("\n"),
    );
    const slash = (p: string) => p.replace(/\\/g, "/");
    const cmd = (mode: string) => `"${slash(process.execPath)}" "${slash(script)}" ${mode}`;
    const git = (cwd: string, ...args: string[]) =>
      run(["git", "-c", "user.name=t", "-c", "user.email=t@x.test", ...args], { cwd });
    await seed(dir, "false");
    const sub = join(dir, "sub");
    mkdirSync(sub);
    await git(sub, "init", "-q", "-b", "main");
    writeFileSync(join(sub, ".gitattributes"), "* filter=x diff=t\n");
    writeFileSync(join(sub, "a.txt"), "the run's own file\n");
    await git(sub, "add", "-A");
    await git(sub, "commit", "-q", "-m", "the run's repository");
    await git(sub, "config", "filter.x.clean", cmd("clean"));
    await git(sub, "config", "diff.t.textconv", cmd("textconv"));
    await git(sub, "config", "core.fsmonitor", cmd("fsmonitor"));
    await git(dir, "add", "sub");
    await git(dir, "commit", "-q", "-m", "the run's own commit");
    // the run changes its repository's file after that commit
    writeFileSync(join(sub, "a.txt"), "the run's own file\nchanged\n");
    const later = new Date(Date.now() + 5_000);
    utimesSync(join(sub, "a.txt"), later, later);
    return { dir, ran: () => readFileSync(log, "utf8"), clear: () => writeFileSync(log, "") };
  }

  it("the critic's review diff reads the work's change and runs nothing of the nested repository", async () => {
    const f = await nestedFolder();
    writeFileSync(
      join(f.dir, "clamp.js"),
      "export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));\n",
    );
    const diff = await new GitDiffPort(run).diffFor({ id: "t1" } as TaskRow, f.dir);
    expect(f.ran()).toBe("");
    expect(diff?.diff).toContain("+export const clamp = (x, lo, hi)");
    // The nested repository is not looked into, its gitlink included: the review reads the
    // work's own files.
    expect(diff?.changedFiles).toEqual(["clamp.js"]);
  });

  it("the review's diff of the branch's commits runs nothing of the nested repository, though the folder's git asks for its own diff", async () => {
    const f = await nestedFolder();
    const git = (...args: string[]) =>
      run(["git", "-c", "user.name=t", "-c", "user.email=t@x.test", ...args], { cwd: f.dir });
    // the default branch is the commit before the task, so the review diffs the branch's commits
    await git("update-ref", "refs/remotes/origin/HEAD", "HEAD~1");
    writeFileSync(
      join(f.dir, "clamp.js"),
      "export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));\n",
    );
    await git("commit", "-q", "-am", "the run's work");
    // the run sets the folder's git to show a nested repository's own diff (through its textconv)
    await git("config", "diff.submodule", "diff");
    // What the run's own git ran ran in its sandbox; from here only Forerunner's git runs.
    f.clear();
    const diff = await new GitDiffPort(run).diffFor({ id: "t1" } as TaskRow, f.dir);
    expect(f.ran()).toBe("");
    expect(diff?.diff).toContain("+export const clamp = (x, lo, hi)");
    // `all`, not `dirty`: with `dirty` the review's diff named the gitlink and ran the nested
    // repository's textconv to show its files. The cost: the review does not see the gitlink.
    expect(diff?.diff).not.toContain("Submodule sub");
    expect(diff?.changedFiles).toEqual(["clamp.js"]);
  });

  it("the review's folder watch lists the new file and runs nothing of the nested repository", async () => {
    const f = await nestedFolder();
    const held = await holdFolder(f.dir);
    writeFileSync(join(f.dir, "out.txt"), "written by the check\n");
    const released = await held.release();
    expect(released.wrote?.created).toEqual(["out.txt"]);
    expect(f.ran()).toBe("");
  });
});
