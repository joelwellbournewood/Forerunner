// @vitest-environment node
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, run } from "@forerunner/platform";
import { dirname } from "@forerunner/platform/paths";
import type { RuntimeApp } from "@forerunner/runtime/daemon/compose";
import type { ModelRequest } from "@forerunner/runtime/provider/types";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GitOps } from "../../../packages/capabilities/src/githost/git.ts";
import { MemoryGitHost } from "../../../packages/capabilities/src/githost/memory.ts";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import type { DaemonClient } from "../src/api/client.ts";
import { composeWithRolePlayer, eventually } from "./real-daemon-harness.ts";

/**
 * live-early (W8j-lce-pycache-repo, never cut: what goes into the person's repository). On a
 * GitHub project both pull requests of a plan carried tests/__pycache__/*.pyc ("Changed
 * docs/testing.md, tests/__pycache__/__init__.cpython-313.pyc ... in pull request #4"), and the
 * critic accepted them: a task's clone kept only Forerunner's own folders out of `git add -A`,
 * and only a project without a repository got the cache lines (in its own `.gitignore`).
 *
 * Here the stand-in coder leaves what a test command leaves (FORERUNNER_BENCH_CACHES: a
 * `tests/__pycache__/*.pyc` and a `.pytest_cache` file) beside its work, on a repository
 * served by the memory git host as the bench's --githost serves it. Its pushed branch, its
 * pull request's file list and the critic's review hold the work and never the caches, and the
 * person's repository gets no `.gitignore` from Forerunner.
 */
describe("a task's pushed branch never carries the caches a command left (W8j-lce-pycache-repo)", () => {
  let rt: RuntimeApp | undefined;
  let client: DaemonClient;
  let criticCalls: ModelRequest[] = [];
  let bare = "";
  const homes: string[] = [];
  const host = new MemoryGitHost("alice");
  const title = "Create the page skeleton in index.html";

  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), "fr-ui-real-leftovers-"));
    homes.push(dir);
    bare = join(dir, "seeded.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const seed = new GitOps({
      cwd: join(dir, "seed"),
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await seed.clone(bare);
    writeFileSync(join(dir, "seed", "README.md"), "# seeded\n");
    await seed.commitAll("seed");
    await seed.push("main");
    await host.createRepo({ owner: "o", name: "seeded", private: true, cloneUrl: bare });
    const world = await composeWithRolePlayer(
      { FORERUNNER_BENCH_CACHES: title },
      { gitHost: host },
    );
    rt = world.rt;
    client = world.client;
    criticCalls = world.criticCalls;
    homes.push(dirname(world.rt.dirs.data));
  }, 120_000);
  afterAll(async () => {
    if (rt) {
      await settleSessions(rt);
      await rt.close();
    }
    removeHomes(homes.splice(0));
  });

  it("the branch holds index.html and no __pycache__ or .pytest_cache; the PR's files, the session log and the review never name them", async () => {
    const project = await client.createProject({
      name: "On a repository",
      goal: "A page in a repository",
      repos: ["o/seeded"],
    });
    const task = await client.createTask(project.id, {
      title,
      outcome: "index.html is a valid HTML5 page with a heading",
      riskTier: 1,
      specialist: "coder",
    });
    const agentId = (await client.agents())[0]?.id ?? "";
    const started = await client.startSession({ agentId, projectId: project.id });
    const sessionId = started.session?.id ?? "";
    expect(sessionId).not.toBe("");
    const states = async () =>
      (await client.tasks(project.id))
        .map((t) => `${t.title}=${t.status} (${t.reason})`)
        .join(", ");
    await eventually(
      async () => (await client.session(sessionId)).status !== "running",
      "the session to end",
      states,
      90_000,
    );
    const done = await client.task(task.id);
    expect(done.task.status, await states()).toBe("done");
    const branch = (await rt?.store.task.mustGet(task.id))?.branch ?? "";
    expect(branch).toMatch(/^fr\//);

    // What was pushed: the work, and nothing a command left behind.
    const onBranch = (
      await run(["git", "--git-dir", bare, "ls-tree", "-r", "--name-only", branch])
    ).stdout
      .split(/\r?\n/)
      .filter(Boolean);
    expect(onBranch).toContain("index.html");
    expect(onBranch.filter((f) => /__pycache__|\.pyc$|\.pytest_cache/.test(f))).toEqual([]);
    // The person's repository gets no .gitignore from Forerunner: the clone's own exclude does it.
    expect(onBranch).not.toContain(".gitignore");

    // The session log's line of what changed names the work only.
    const changed = (await client.sessionEvents(sessionId))
      .map((e) => e.text)
      .filter((t) => /^Changed /.test(t));
    expect(changed.length, "a 'Changed ...' line").toBeGreaterThan(0);
    for (const line of changed) expect(line).not.toMatch(/__pycache__|\.pyc|pytest_cache/);

    // The critic's review was given the work's files, not the caches: its changed files, its
    // diff and the files it may read (the worker's own report is its claim, data the critic
    // checks against these).
    const review = criticCalls
      .flatMap((c) => c.messages.map((m) => (typeof m.content === "string" ? m.content : "")))
      .filter((m) => m.startsWith("# Review request") && m.includes(title));
    expect(review.length).toBeGreaterThan(0);
    const section = (m: string, head: string) =>
      m.split(/\n(?=## )/).find((s) => s.startsWith(`## ${head}`)) ?? "";
    for (const m of review) {
      expect(section(m, "Changed files").trim()).toBe("## Changed files\n- index.html");
      for (const head of ["Diff", "Project files you can read"]) {
        expect(section(m, head), head).not.toBe("");
        expect(section(m, head), head).not.toMatch(/__pycache__|\.pyc|pytest_cache/);
      }
    }
  }, 150_000);
});
