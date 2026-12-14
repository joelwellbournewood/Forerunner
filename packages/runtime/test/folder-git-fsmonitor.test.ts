import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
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
