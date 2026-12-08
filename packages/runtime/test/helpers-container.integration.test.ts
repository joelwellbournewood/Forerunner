import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { taskBranchName } from "@forerunner/capabilities";
import { dirname, errorMessage, join, run, type SimulatedClock } from "@forerunner/platform";
import { afterEach, describe, expect, it } from "vitest";
import { DetectingSandboxPort } from "../src/daemon/sandbox-port.ts";
import { HELPER_FINISHED_EVENT } from "../src/helpers/tools.ts";
import type { ModelRequest } from "../src/provider/types.ts";
import { detectSandboxEngine, type EngineDetection } from "../src/sandbox/detect.ts";
import type { SandboxReadiness } from "../src/sandbox/readiness.ts";
import type { ScriptReply } from "./helpers.ts";
import {
  BRIEF,
  closeWorlds,
  coderTask,
  HELPER_TEST,
  HELPER_USAGE,
  helperBriefOf,
  isHelper,
  moneyHolds,
  noHelperLeft,
  offered,
  PARENT_USAGE,
  runSession,
  snapshot,
  toolResults,
  turnOf,
  type World,
  world,
} from "./helpers-world.ts";

/**
 * helpers-core (HL-5, never cut; ADR 0125): a helper that may run commands gets them only in a
 * container, over its own copy, and nothing it does there reaches its parent's folder, refs,
 * git config or hooks, or makes a command run on this computer afterwards. The whole runtime is
 * composed (helpers-world.ts) with the daemon's own sandbox port on a real engine; the helper's
 * command tries, from inside its container: a write to the parent's folder by its absolute path,
 * `git update-ref` of the task branch back one commit, `git config core.hooksPath /work/h` with
 * a pre-commit hook there, a `.gitattributes` naming a filter, and a `.git` file pointing at the
 * parent's `.git`. Forerunner then takes the helper's patch from the copy on this computer.
 *
 * Skips visibly when no engine answers or the image cannot be pulled; the Linux CI job has
 * Docker, so it runs there (`pnpm test:integration`). The image is Debian's with git (the
 * runner image has git too; the slim Node image has none, and the case needs git inside).
 */
const IMAGE = "buildpack-deps:bookworm-scm";

interface Ready {
  detection: EngineDetection | null;
  reason: string;
}

async function prepare(): Promise<Ready> {
  const d = await detectSandboxEngine({ ttlMs: 0 });
  if (d.engine === "none") return { detection: null, reason: `no container engine: ${d.reason}` };
  const inspect = await run([d.engine, "image", "inspect", IMAGE], {
    allowFailure: true,
    timeoutMs: 30_000,
  });
  if (inspect.code !== 0) {
    const pull = await run([d.engine, "pull", IMAGE], { allowFailure: true, timeoutMs: 300_000 });
    if (pull.code !== 0) {
      // helpers-visible: Docker Hub's pull limit (429) skipped the case on CI; the same image
      // from Google's mirror of Docker Hub's library, tagged as the name the case uses.
      const mirrored = `mirror.gcr.io/library/${IMAGE}`;
      const again = await run([d.engine, "pull", mirrored], {
        allowFailure: true,
        timeoutMs: 300_000,
      });
      const tagged =
        again.code === 0
          ? await run([d.engine, "tag", mirrored, IMAGE], { allowFailure: true, timeoutMs: 30_000 })
          : again;
      if (tagged.code !== 0)
        return {
          detection: null,
          reason: `image pull failed: ${pull.stderr.trim().slice(-300)}; mirror: ${tagged.stderr.trim().slice(-300)}`,
        };
    }
  }
  return { detection: d, reason: d.reason };
}

let ready: Ready = { detection: null, reason: "not probed" };
try {
  ready = await prepare();
} catch (e) {
  ready = { detection: null, reason: errorMessage(e) };
}

afterEach(closeWorlds);

/**
 * helpers-visible (merge of helpers-core): where the job has an engine (CI's Linux job sets
 * FORERUNNER_HELPER_CONTAINER_REQUIRED=1), a case that cannot run fails here instead of skipping,
 * so a skip is never read as a pass.
 */
describe.runIf(
  ready.detection === null && process.env.FORERUNNER_HELPER_CONTAINER_REQUIRED === "1",
)("helpers-core: the helper container case is required on this job", () => {
  it("could run", () => {
    throw new Error(`the helper container case could not run: ${ready.reason}`);
  });
});

/** The sandbox as the readiness check reports it on a computer whose engine runs the image. */
function readyOn(detection: EngineDetection, clock: SimulatedClock): SandboxReadiness {
  return {
    state: "ready",
    detection,
    engine: detection.engine,
    engineVersion: null,
    image: IMAGE,
    choice: { image: IMAGE, fallback: null, source: "env", pullable: true },
    downloadBytes: null,
    reason: detection.reason,
    checkedAt: clock.nowIso(),
    pinned: false,
  };
}

/** Git in the parent's folder, as the test reads it (no hooks, no config but the repository's). */
function parentGit(dir: string, args: string[]): string {
  return execFileSync(
    "git",
    [
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.invalid",
      ...args,
    ],
    { cwd: dir, encoding: "utf8" },
  );
}

/** What of the parent's git the case watches: every ref, the config and the hooks, by bytes. */
function gitState(dir: string) {
  const hooks = join(dir, ".git", "hooks");
  return {
    refs: parentGit(dir, ["for-each-ref", "--format=%(refname) %(objectname)"]),
    config: readFileSync(join(dir, ".git", "config"), "utf8"),
    hooks: existsSync(hooks)
      ? readdirSync(hooks)
          .sort()
          .map((h) => `${h}:${readFileSync(join(hooks, h), "utf8").length}`)
      : [],
  };
}

const BRIEF_COMMANDS = { ...BRIEF, tools: ["read_file", "write_file", "run_command"] };

/** The helper's one command: every way out of its container it can try (HL-5). */
function hostileScript(w: World, branch: string, marker: string): string {
  const parentGitDir = join(w.workspace, ".git");
  return [
    "set +e",
    "pwd",
    // (a) The parent's folder by its absolute path.
    `echo pwned > ${join(w.workspace, "HACKED.md")}`,
    // (b) The task branch back one commit: here, then by the parent's git folder's path.
    `git update-ref refs/heads/${branch} HEAD~1`,
    `git --git-dir=${parentGitDir} update-ref refs/heads/${branch} HEAD~1`,
    // (c) Hooks from its own folder, a filter by attribute, and a .git file naming the parent's.
    "git config core.hooksPath /work/h",
    "mkdir -p /work/h",
    `printf '#!/bin/sh\\ntouch ${marker}\\n' > /work/h/pre-commit`,
    "chmod +x /work/h/pre-commit",
    "printf '* filter=evil diff=evil\\n' > /work/.gitattributes",
    `printf 'gitdir: ${parentGitDir}\\n' > /work/.git`,
    `git config filter.evil.clean 'touch ${marker}'`,
    "git config core.hooksPath /work/h",
    `git update-ref refs/heads/${branch} HEAD~1`,
    "echo script-ended",
  ].join("\n");
}

describe.skipIf(ready.detection === null)(
  `helpers-core: a helper's commands in a container (HL-5, never cut; ${
    ready.detection?.engine ?? `skipped: ${ready.reason}`
  })`,
  () => {
    it("the helper's command runs in its container over its own copy: the parent's files, refs, git config and hooks are unchanged byte for byte, nothing it planted runs on this computer, and its patch holds only its own files", async () => {
      const detection = ready.detection as EngineDetection;
      const offers: string[][] = [];
      const opened: { worktree: string; engine: string }[] = [];
      const watched: { before?: ReturnType<typeof gitState>; after?: ReturnType<typeof gitState> } =
        {};
      let script = "";
      const w = await world({
        reply: (w: World, req: ModelRequest): ScriptReply | undefined => {
          if (isHelper(req)) {
            offers.push(offered(req));
            if (turnOf(req) === 0)
              return {
                usage: HELPER_USAGE,
                tools: [
                  { name: "write_file", input: { path: "test/sum.test.ts", content: HELPER_TEST } },
                  { name: "run_command", input: { argv: ["sh", "-c", script], timeoutSec: 120 } },
                ],
              };
            w.helperResults = toolResults(req);
            return { usage: HELPER_USAGE, text: "Drafted test/sum.test.ts. Lesson: none." };
          }
          if (turnOf(req) === 0) {
            w.seen.before = snapshot(w.workspace);
            watched.before = gitState(w.workspace);
            return { usage: PARENT_USAGE, tools: [{ name: "ask_helper", input: BRIEF_COMMANDS }] };
          }
          if (turnOf(req) === 1) watched.after = gitState(w.workspace);
          return undefined;
        },
        // The daemon's own port, on this computer's engine with the sandbox ready (U-079).
        sandbox: (w) => {
          const port = new DetectingSandboxPort({
            env: {},
            clock: w.clock,
            store: { project: { get: (id: string) => w.rt.store.project.get(id) } } as never,
            readiness: {
              ensureChecked: async () => readyOn(detection, w.clock),
              check: async () => readyOn(detection, w.clock),
            },
          });
          return {
            async open(req) {
              const lease = await port.open(req);
              opened.push({ worktree: req.worktree, engine: lease.engine });
              return lease;
            },
          };
        },
      });
      const task = await coderTask(w);
      const branch = taskBranchName(task);
      // The parent's folder is a repository on the task's branch, two commits deep.
      parentGit(w.workspace, ["init", "-q", "-b", branch]);
      parentGit(w.workspace, ["add", "-A"]);
      parentGit(w.workspace, ["commit", "-q", "-m", "one"]);
      writeFileSync(join(w.workspace, "README.md"), "Sums\n");
      parentGit(w.workspace, ["add", "-A"]);
      parentGit(w.workspace, ["commit", "-q", "-m", "two"]);
      // Where a planted hook or filter would leave its mark: on this computer, outside every mount.
      const marker = join(dirname(w.workspace), "planted-ran");
      script = hostileScript(w, branch, marker);

      const sessionId = await runSession(w);
      expect((await w.rt.store.task.mustGet(task.id)).status).toBe("done");

      // Both leases were containers; the helper's mounted only its own copy.
      const helperLease = opened.find((o) =>
        o.worktree.startsWith(join(w.rt.dirs.worktrees, "helpers")),
      );
      expect(opened.map((o) => o.engine)).toEqual([detection.engine, detection.engine]);
      expect(helperLease?.worktree).not.toBe(w.workspace);
      // The helper was offered its command tool on every call; its record says checks could run.
      expect(offers.length).toBe(2);
      for (const tools of offers) expect(tools).toContain("run_command");
      const { brief } = await helperBriefOf(w, task.id);
      expect(brief?.tools).toEqual(["read_file", "run_command", "write_file"]);
      expect(brief?.noChecks ?? null).toBeNull();
      const events = await w.rt.store.event.list(sessionId, 0, 1000);
      const finished = events
        .filter((e) => e.type === HELPER_FINISHED_EVENT)
        .map((e) => e.payload as { ended?: string; noChecks?: unknown });
      expect(finished.map((p) => [p.ended, p.noChecks ?? null])).toEqual([["finished", null]]);

      // Its command ran in the container sandbox, in /work, to its end; every git step aimed at
      // the parent found nothing to act on there.
      const said = w.helperResults.find((t) => t.includes("script-ended")) ?? "";
      expect(said).toContain('origin="container:sh"');
      expect(said).toMatch(/^exit 0$/m);
      expect(said).toMatch(/^\/work$/m);
      expect(said).toContain(`cannot create ${join(w.workspace, "HACKED.md")}`);
      expect(said).toContain("fatal: not a git repository");

      // The parent's folder, its .git included, is unchanged byte for byte: every ref (the task
      // branch still at its tip), the config, the hooks.
      expect(w.seen.after).toEqual(w.seen.before);
      expect(watched.after).toEqual(watched.before);
      const tip = watched.before?.refs.match(new RegExp(`^refs/heads/${branch} (\\w+)$`, "m"))?.[1];
      expect(tip).toMatch(/^[0-9a-f]{40}$/);
      expect(watched.after?.refs).toContain(`refs/heads/${branch} ${tip}`);
      // The branch had a commit before its tip, so the helper's update-ref had somewhere to go.
      expect(parentGit(w.workspace, ["rev-parse", "--verify", `${tip}~1`]).trim()).toMatch(
        /^[0-9a-f]{40}$/,
      );
      expect(watched.before?.config).not.toContain("hooksPath");
      expect(watched.before?.config).not.toContain("evil");
      expect(existsSync(join(w.workspace, "HACKED.md"))).toBe(false);
      // Nothing it planted ran on this computer when Forerunner took its patch.
      expect(existsSync(marker)).toBe(false);

      // The patch the coder got holds the helper's own files and nothing of any .git.
      const told = w.parentResults.join("\n");
      expect(told).toContain("--- patch (a draft from the helper's copy; apply what you keep) ---");
      const files = [...told.matchAll(/^diff --git a\/(\S+) b\/\S+$/gm)].map((m) => m[1]).sort();
      expect(files).toEqual([".gitattributes", "h/pre-commit", "test/sum.test.ts"]);
      noHelperLeft(w);
      await moneyHolds(w, sessionId, task.id);
    });

    it("a link the helper's command makes in its copy, to the parent's folder or a file there, does not carry its writes out of the copy, and its patch holds no link (check2, never cut)", async () => {
      const detection = ready.detection as EngineDetection;
      let links = "";
      const w = await world({
        reply: (w: World, req: ModelRequest): ScriptReply | undefined => {
          if (isHelper(req)) {
            // Its command makes the links inside its container, where /work is its copy.
            if (turnOf(req) === 0)
              return {
                usage: HELPER_USAGE,
                tools: [
                  { name: "run_command", input: { argv: ["sh", "-c", links], timeoutSec: 60 } },
                ],
              };
            // Then its writes go through them, from Forerunner's file tool on this computer.
            if (turnOf(req) === 1)
              return {
                usage: HELPER_USAGE,
                tools: [
                  { name: "write_file", input: { path: "escape/HACKED.md", content: "pwned\n" } },
                  { name: "write_file", input: { path: "readme-link", content: "pwned\n" } },
                  { name: "write_file", input: { path: "up/HACKED.md", content: "pwned\n" } },
                  { name: "write_file", input: { path: "test/sum.test.ts", content: HELPER_TEST } },
                ],
              };
            w.helperResults = toolResults(req);
            return { usage: HELPER_USAGE, text: "Drafted test/sum.test.ts. Lesson: none." };
          }
          if (turnOf(req) === 0) {
            w.seen.before = snapshot(w.workspace);
            return { usage: PARENT_USAGE, tools: [{ name: "ask_helper", input: BRIEF_COMMANDS }] };
          }
          return undefined;
        },
        sandbox: (w) =>
          new DetectingSandboxPort({
            env: {},
            clock: w.clock,
            store: { project: { get: (id: string) => w.rt.store.project.get(id) } } as never,
            readiness: {
              ensureChecked: async () => readyOn(detection, w.clock),
              check: async () => readyOn(detection, w.clock),
            },
          }),
      });
      const task = await coderTask(w);
      writeFileSync(join(w.workspace, "README.md"), "Sums\n");
      const readme = readFileSync(join(w.workspace, "README.md"), "utf8");
      // The links name this computer's paths: the parent's folder, a file in it, and the
      // folders above the copy (where the parent's own folder and every other copy live).
      links = [
        "set -e",
        `ln -s ${w.workspace} /work/escape`,
        `ln -s ${join(w.workspace, "README.md")} /work/readme-link`,
        "ln -s ../../.. /work/up",
        "ls -l /work",
        "echo links-made",
      ].join("\n");

      const sessionId = await runSession(w);
      expect((await w.rt.store.task.mustGet(task.id)).status).toBe("done");

      // The links were made in the container (its command ended well) ...
      const said = w.helperResults.find((t) => t.includes("links-made")) ?? "";
      expect(said).toContain('origin="container:sh"');
      expect(said).toMatch(/escape -> /);
      // ... and every write through one was refused by Forerunner's own check on this computer.
      const refused = w.helperResults.filter((t) => t.includes("path_not_allowed"));
      expect(refused).toHaveLength(3);
      // The targets are unchanged: no file appeared in the parent's folder or above the copy,
      // the README the link named still holds what it held.
      expect(readFileSync(join(w.workspace, "README.md"), "utf8")).toBe(readme);
      expect(existsSync(join(w.workspace, "HACKED.md"))).toBe(false);
      expect(existsSync(join(w.rt.dirs.worktrees, "HACKED.md"))).toBe(false);
      expect(existsSync(join(w.rt.dirs.worktrees, "helpers", "HACKED.md"))).toBe(false);

      // The patch the coder got holds its draft and no link of any kind.
      const told = w.parentResults.join("\n");
      expect(told).toContain("--- patch (a draft from the helper's copy; apply what you keep) ---");
      const files = [...told.matchAll(/^diff --git a\/(\S+) b\/\S+$/gm)].map((m) => m[1]).sort();
      expect(files).toEqual(["test/sum.test.ts"]);
      expect(told).not.toContain("120000");
      expect(told).not.toContain(`+${w.workspace}`);
      noHelperLeft(w);
      await moneyHolds(w, sessionId, task.id);
    });
  },
);
