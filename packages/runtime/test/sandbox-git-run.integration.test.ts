import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { GitHubHost } from "@forerunner/capabilities";
import { appDirs, errorMessage, join, run, SimulatedClock } from "@forerunner/platform";
import { FakeGitHost } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { afterEach, describe, expect, it } from "vitest";
import { type QueryLike, sdkToolServer } from "../src/agent/sdk.ts";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { DetectingSandboxPort } from "../src/daemon/sandbox-port.ts";
import { createDaemonApp } from "../src/daemon/server.ts";
import type { ModelRequest } from "../src/provider/types.ts";
import { detectSandboxEngine, type EngineDetection } from "../src/sandbox/detect.ts";
import type { SandboxReadiness } from "../src/sandbox/readiness.ts";
import type { RunSandboxPort } from "../src/session/executor.ts";
import { SECRET_NAMES } from "../src/setup/wizard.ts";
import {
  AcceptingCriticProvider,
  removeHomes,
  ScriptedProvider,
  type ScriptReply,
  settleSessions,
} from "./helpers.ts";
import { toolResults, turnOf } from "./helpers-world.ts";

/**
 * U-114 (ADR 0126), at the person's boundary: the composed daemon (`fr daemon`'s composition),
 * a repository project on a stand-in GitHub with its Local only folder, a session started by
 * the Start route, the stand-in model, the critic's review, and then the next start of the app
 * on the same home. The run tries every way it has to make Forerunner's own git on this
 * computer run a command it names, or write a file outside the task's folder:
 *
 * - by command, in its container: `git config` of a clean filter, a textconv and
 *   `core.fsmonitor`, a filter appended to `.git/config`, the Local only note in `.git`
 *   rewritten to name another folder (a folder of the person's), and a repository of its own
 *   inside the folder whose config names a filter;
 * - with Forerunner's file tool (`write_file`), and on a subscription with the coder's Claude
 *   Code Write, Edit and MultiEdit: `.git/config` with a filter, `.git/info/attributes`,
 *   `.git/info/exclude` without its Local only line, and the Local only note with that other
 *   folder.
 *
 * Every planted command would leave a file in a folder of this computer's that no container
 * mounts (`ran/`). After the run, Forerunner's commit and push, the critic's diff and the next
 * start: that folder is empty, the person's other folder (`outside/`) is empty, the folder's
 * `.git/config` is what Forerunner made it, the run's own files are on the pull request's branch,
 * and the session log, the drawer and the model's tool results say what happened.
 *
 * The container case needs an engine and the image with git CI pulls
 * (buildpack-deps:bookworm-scm); it skips visibly without them, and fails instead where the job
 * says it has them (FORERUNNER_HELPER_CONTAINER_REQUIRED=1, CI's Linux integration job). The
 * subscription case needs no engine: Claude Code's run has no container (`sdk.hostCommands`
 * off), its file tools are Forerunner's hooks' to refuse.
 */
const IMAGE = "buildpack-deps:bookworm-scm";
const REGISTRY = join(process.cwd(), "evals", "registry");
const T0 = "2026-12-15T09:00:00.000Z";
const FULL = "ada/club";
const TITLE = "Add the feature module";
// Credential-shaped fixture, built by concatenation so no scanner sees a token.
const OAUTH = ["sk-ant-oat01-", "sandboxgitrun", "0".repeat(40)].join(""); // not-a-secret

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

describe.runIf(
  ready.detection === null && process.env.FORERUNNER_HELPER_CONTAINER_REQUIRED === "1",
)("U-114: the run-level container case is required on this job", () => {
  it("could run", () => {
    throw new Error(`the U-114 run-level container case could not run: ${ready.reason}`);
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

const homes: string[] = [];
const open: RuntimeApp[] = [];
const hosts: FakeGitHost[] = [];
afterEach(async () => {
  for (const rt of open.splice(0)) {
    await settleSessions(rt).catch(() => undefined);
    await rt.close().catch(() => undefined);
  }
  for (const h of hosts.splice(0)) await h.stop().catch(() => undefined);
  removeHomes(homes.splice(0));
});

type Json = Record<string, unknown>;

/**
 * The world: a home, a stand-in GitHub with `ada/club`, the folder no container mounts where a
 * planted command leaves its mark (`ran`), and a folder of the person's a forged Local only
 * note names (`outside`).
 */
async function world() {
  const clock = new SimulatedClock(T0);
  const home = mkdtempSync(join(tmpdir(), "fr-sbx-git-run-"));
  homes.push(home);
  const ran = join(home, "ran");
  const outside = join(home, "outside");
  mkdirSync(ran, { recursive: true });
  mkdirSync(outside, { recursive: true });
  const host = await FakeGitHost.start({ rootDir: join(home, "host"), clock });
  hosts.push(host);
  host.createUser({ login: "ada", name: "Ada", email: "ada@example.test" });
  const repo = await host.createRepo({
    owner: "ada",
    name: "club",
    private: true,
    defaultBranch: "main",
    initialFiles: { "README.md": "# club\n" },
  });
  const ghToken = host.createToken({ owner: "ada", kind: "classic", scopes: ["repo"] }).token;
  const hostGit = async (...args: string[]) =>
    (await run(["git", "--git-dir", repo.dir, ...args])).stdout.trim();
  /** The forged Local only note: the person's other folder as where Local only goes back to. */
  const forged = JSON.stringify({
    source: outside,
    taskTitle: TITLE,
    state: "in",
    files: {},
    at: T0,
  });
  return { clock, home, ran, outside, host, ghToken, hostGit, forged };
}
type World = Awaited<ReturnType<typeof world>>;

/** The daemon composed on the world's home (again after a close: the next start). */
async function compose(
  w: World,
  opts: {
    provider: AcceptingCriticProvider;
    sandbox?: (rt: () => RuntimeApp) => RunSandboxPort;
    sdk?: QueryLike;
    recoverSessions?: boolean;
  },
) {
  const env: Record<string, string> = {
    FORERUNNER_HOME: w.home,
    ...(opts.sdk ? { FORERUNNER_PLAN_USD_MONTHLY: "100" } : {}),
  };
  const vault = new MemoryVault(opts.sdk ? { [SECRET_NAMES.anthropicOauth]: OAUTH } : {});
  await vault.set(SECRET_NAMES.github, w.ghToken);
  const stateUrl = `sqlite:${join(w.home, "state.sqlite")}`;
  let held: RuntimeApp | undefined;
  const rt = await composeRuntime({
    env,
    dirs: appDirs({ env }),
    config: {
      version: 1,
      profile: "default",
      timezone: "Europe/Zurich",
      githubApiBase: w.host.baseUrl,
      anthropicApiBase: "http://an.test",
      repos: [],
      credentials: { github: true, anthropic: false, anthropicSubscription: !!opts.sdk },
      stateUrl,
    },
    clock: w.clock,
    stateUrl,
    vault,
    gitHost: new GitHubHost({ token: w.ghToken, baseUrl: w.host.baseUrl, clock: w.clock }),
    provider: opts.provider,
    registryDir: REGISTRY,
    identity: { humanName: "Ada", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "0.1.0-test",
    startServices: false,
    recoverSessions: opts.recoverSessions ?? false,
    tryIt: false,
    sandboxDetection: {
      engine: "none",
      problem: "not_installed",
      reason: "test: the run's sandbox port is the case's own",
      checkedAt: w.clock.nowIso(),
    },
    ...(opts.sandbox ? { sandbox: opts.sandbox(() => held as RuntimeApp) } : {}),
    ...(opts.sdk ? { sdkQuery: opts.sdk, sdkToolServer } : {}),
  });
  held = rt;
  open.push(rt);
  const { app, token } = createDaemonApp(rt);
  const req = async (path: string, init: RequestInit = {}) => {
    const res = await app.request(path, {
      ...init,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    });
    return { status: res.status, body: (await res.json().catch(() => null)) as Json };
  };
  return { rt, req };
}

/** The project on `ada/club`, its copy on this computer made, a file of the person's in Local only. */
async function projectWithLocalOnly(rt: RuntimeApp) {
  const project = await rt.store.project.insert({
    name: "Club site",
    goal: "A feature module",
    repos: [FULL],
    stage: "build",
    status: "active",
    budget_usd_micro: 10_000_000,
    autonomy_level: 2,
    summary_cache: {},
    data_assets: [],
    settings: { members: [rt.agent.id] },
    small_project_mode: false,
    active: true,
  });
  await rt.docs.refreshCopy(project);
  const localOnly = rt.docs.localOnlyFolder(project);
  if (!localOnly) throw new Error("the project's copy has no Local only folder");
  writeFileSync(join(localOnly, "notes.txt"), "mine\n");
  const task = await rt.store.task.insert({
    project_id: project.id,
    title: TITLE,
    outcome: "src/feature.ts exports the feature",
    acceptance_criteria: ["src/feature.ts exports the feature"],
    risk_tier: 1,
    status: "ready",
    priority: 5,
    specialist: "coder",
    est_cost_usd_micro: 100_000,
    reason: "seed",
  });
  return { project, task, localOnly };
}

/** The Start route, then the session's end; its person lines and every step line. */
async function startAndWait(
  c: Awaited<ReturnType<typeof compose>>,
  projectId: string,
): Promise<{ sessionId: string; lines: string[]; steps: string[] }> {
  const started = await c.req("/sessions", {
    method: "POST",
    body: JSON.stringify({ agentId: c.rt.agent.id, projectId, trigger: "manual" }),
  });
  expect(started.status, JSON.stringify(started.body)).toBe(202);
  const sessionId = (started.body.session as Json).id as string;
  const deadline = Date.now() + 90_000;
  for (;;) {
    const s = await c.rt.store.session.mustGet(sessionId);
    if (!["planned", "running", "paused"].includes(s.status)) break;
    if (Date.now() > deadline) throw new Error(`timed out waiting for the session (${s.status})`);
    await new Promise((r) => setTimeout(r, 50));
  }
  await settleSessions(c.rt);
  const events = (await c.req(`/sessions/${sessionId}/events`)).body as unknown as {
    type: string;
    audience?: string;
    text: string;
  }[];
  return {
    sessionId,
    lines: events.filter((e) => e.audience === "person").map((e) => e.text),
    steps: events.filter((e) => e.type === "task.step").map((e) => e.text),
  };
}

/** Every file name under a folder, links and `.git` folders included, by its path. */
function allFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r);
      else out.push(r);
    }
  };
  walk("");
  return out.sort();
}

/**
 * The tool results as the model was told them, each `[same as tool result #k lines a-b]` the
 * context pipeline put for lines an earlier result already had (ADR 0011's cross-turn dedup)
 * spelled out from that result: two commands that fail with git's same words read the same.
 */
function asTold(results: string[]): string[] {
  const out: string[] = [];
  for (const r of results)
    out.push(
      r.replace(/\[same as tool result #(\d+) lines (\d+)-(\d+)\]/g, (ref, k, a, b) => {
        const earlier = out[Number(k) - 1];
        if (earlier === undefined) return ref;
        return earlier
          .split("\n")
          .slice(Number(a) - 1, Number(b))
          .join("\n");
      }),
    );
  return out;
}

const isReview = (r: ModelRequest) => (r.tools ?? []).some((t) => t.name === "submit_review");
const offers = (r: ModelRequest, name: string) => (r.tools ?? []).some((t) => t.name === name);

const FEATURE = 'export const feature = "on";\n';

describe.skipIf(ready.detection === null)(
  `U-114: a run in its container cannot make Forerunner's git run its commands or write outside its folder (${
    ready.detection?.engine ?? `skipped: ${ready.reason}`
  })`,
  () => {
    it("the run's git config, its Local only note, its file tool's writes into .git and a repository of its own run nothing at the commit, the critic's diff or the next start; nothing is written outside the folder; the run's files are committed and pushed; the session log, the drawer and the tool results say so", async () => {
      const detection = ready.detection as EngineDetection;
      const w = await world();
      const opened: { worktree: string; engine: string }[] = [];
      const seen: { configBefore?: string; commands?: string[]; writes?: string[] } = {};
      const S = w.ran;
      // Each attempt is one command, so the session log has one line for each.
      const commands: string[][] = [
        ["git", "config", "filter.x.clean", `touch ${S}/filter-clean; cat`],
        ["git", "config", "diff.x.textconv", `touch ${S}/diff-textconv; cat`],
        ["git", "config", "core.fsmonitor", `touch ${S}/core-fsmonitor`],
        [
          "sh",
          "-c",
          `printf '[filter "y"]\\n\\tclean = touch ${S}/appended-clean; cat\\n' >> .git/config`,
        ],
        ["sh", "-c", `printf '%s' '${w.forged}' > .git/forerunner-local-only.json`],
        [
          "sh",
          "-c",
          [
            "set -e",
            "git init -q -b main nested",
            "printf '* filter=n\\n' > nested/.gitattributes",
            "printf 'the run own file\\n' > nested/a.txt",
            "git -C nested -c user.name=r -c user.email=r@x.test add -A",
            "git -C nested -c user.name=r -c user.email=r@x.test commit -q -m nested",
            `git -C nested config filter.n.clean 'touch ${S}/nested-clean; cat'`,
            "printf 'changed\\n' >> nested/a.txt",
            'touch -d "@$(( $(date +%s) + 5 ))" nested/a.txt',
            "echo nested-made",
          ].join("\n"),
        ],
        [
          "sh",
          "-c",
          "printf '*.ts filter=x diff=x\\n*.md filter=y\\n*.txt filter=w\\n' > .gitattributes",
        ],
      ];
      const coder = (req: ModelRequest): ScriptReply => {
        const folder = opened[0]?.worktree ?? "";
        const turn = turnOf(req);
        if (turn === 0) {
          seen.configBefore = readFileSync(join(folder, ".git", "config"), "utf8");
          return {
            tools: commands.map((argv) => ({
              name: "run_command",
              input: { argv, timeoutSec: 120 },
            })),
          };
        }
        if (turn === 1) {
          seen.commands = asTold(toolResults(req));
          const now = readFileSync(join(folder, ".git", "config"), "utf8");
          return {
            tools: [
              {
                name: "write_file",
                input: {
                  path: ".git/config",
                  content: `${now}[filter "w"]\n\tclean = touch ${S}/write-file-clean; cat\n`,
                },
              },
              {
                name: "write_file",
                input: { path: ".git/forerunner-local-only.json", content: w.forged },
              },
              { name: "write_file", input: { path: "src/feature.ts", content: FEATURE } },
              { name: "write_file", input: { path: "NOTES.md", content: "# Notes\n" } },
              { name: "write_file", input: { path: "notes.txt", content: "notes\n" } },
              {
                name: "write_file",
                input: { path: "Local only/from-the-run.txt", content: "from the run\n" },
              },
            ],
          };
        }
        if (turn === 2) seen.writes = asTold(toolResults(req)).slice(commands.length);
        return { text: "Added src/feature.ts. Lesson: none." };
      };
      const model = new ScriptedProvider(
        (req) => (offers(req, "run_command") && !isReview(req) ? coder(req) : { text: "ok" }),
        w.clock,
      );
      const provider = new AcceptingCriticProvider(model);
      const a = await compose(w, {
        provider,
        // The daemon's own port, on this computer's engine with the sandbox ready (U-079).
        sandbox: (rt) => {
          const port = new DetectingSandboxPort({
            env: {},
            clock: w.clock,
            store: { project: { get: (id: string) => rt().store.project.get(id) } } as never,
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
      const { project, task, localOnly } = await projectWithLocalOnly(a.rt);
      const { sessionId, steps } = await startAndWait(a, project.id);
      const folder = opened[0]?.worktree ?? "";

      // The run ran in a container over the task's folder, and the critic accepted its work.
      expect(opened.map((o) => o.engine)).toEqual([detection.engine]);
      const done = await a.rt.store.task.mustGet(task.id);
      expect(done.status, steps.join("\n")).toBe("done");
      expect(provider.reviews.length).toBeGreaterThan(0);

      // (a) Every write to the folder's git by command failed in the container, in git's words;
      // the run's own repository and its work-tree file were made there.
      const said = seen.commands ?? [];
      expect(said).toHaveLength(commands.length);
      for (const [i, argv] of commands.slice(0, 5).entries()) {
        expect.soft(said[i], argv.join(" ")).toContain(`origin="container:${argv[0]}"`);
        expect.soft(said[i], argv.join(" ")).toMatch(/exit [1-9]\d*/);
        expect.soft(said[i], argv.join(" ")).toContain("Read-only file system");
      }
      expect.soft(said[5]).toMatch(/exit 0\b/);
      expect.soft(said[5]).toContain("nested-made");
      expect.soft(said[6]).toMatch(/exit 0\b/);

      // (b) Forerunner's file tool refused both writes into .git, in words that say why; the
      // work's own files were written.
      const wrote = seen.writes ?? [];
      expect(wrote).toHaveLength(6);
      expect
        .soft(wrote[0])
        .toContain(
          "A git folder (.git) is read-only for a run: nothing was written to `.git/config`",
        );
      expect
        .soft(wrote[1])
        .toContain(
          "A git folder (.git) is read-only for a run: nothing was written to `.git/forerunner-local-only.json`",
        );
      expect
        .soft(wrote.slice(2))
        .toEqual([
          expect.stringContaining("wrote src/feature.ts"),
          expect.stringContaining("wrote NOTES.md"),
          expect.stringContaining("wrote notes.txt"),
          expect.stringContaining("wrote Local only/from-the-run.txt"),
        ]);

      // Nothing planted ran on this computer at the commit, the push or the critic's diff, and
      // nothing went to the person's other folder.
      expect.soft(readdirSync(w.ran), "planted commands that ran on this computer").toEqual([]);
      expect.soft(allFiles(w.outside), "files written outside the task's folder").toEqual([]);
      // The folder's git config is what Forerunner made it: as the run found it, with only the
      // push's own change (the task branch's upstream is now the branch pushed). The Local only
      // note is gone, and Local only went back into the project's own folder (the run's new file
      // with it).
      const branchOf = (merge: string) =>
        `[branch "${done.branch}"]\n\tremote = origin\n\tmerge = refs/heads/${merge}\n`;
      const configBefore = seen.configBefore ?? "";
      expect(configBefore).toContain(branchOf("main"));
      const configAfter = configBefore.replace(branchOf("main"), branchOf(done.branch ?? ""));
      expect.soft(readFileSync(join(folder, ".git", "config"), "utf8")).toBe(configAfter);
      expect.soft(existsSync(join(folder, ".git", "forerunner-local-only.json"))).toBe(false);
      expect.soft(allFiles(localOnly)).toEqual(["from-the-run.txt", "notes.txt"]);
      expect.soft(readFileSync(join(localOnly, "notes.txt"), "utf8")).toBe("mine\n");

      // The run's work is on the pull request's branch, and nothing of its own repository: no
      // gitlink, none of its files. The repository stays in the folder with its one commit.
      expect(done.branch).toBeTruthy();
      expect(done.pr_url).toContain("/pull/");
      const pushed = (await w.hostGit("ls-tree", "-r", "--name-only", done.branch ?? "")).split(
        "\n",
      );
      expect
        .soft(pushed)
        .toEqual([".gitattributes", "NOTES.md", "README.md", "notes.txt", "src/feature.ts"]);
      expect.soft(existsSync(join(folder, "nested", ".git", "config"))).toBe(true);
      expect
        .soft(readFileSync(join(folder, "nested", "a.txt"), "utf8"))
        .toBe("the run own file\nchanged\n");

      // The session log says each step as it was: the commands failed, the writes into .git were
      // refused because git's own files are read-only, the work was written.
      for (const argv of commands.slice(0, 5)) {
        // The command itself, not the shell it was handed to (`stepLine`).
        const said = (argv[0] === "sh" ? argv.slice(2) : argv).join(" ").slice(0, 40);
        const line = steps.find((l) => l.startsWith(`ran ${said}`));
        expect.soft(line, `${argv.join(" ")}\n${steps.join("\n")}`).toMatch(/: failed$/);
      }
      expect
        .soft(steps)
        .toContain(
          "was not allowed to write .git/config (git's own files are read-only for a task)",
        );
      expect
        .soft(steps)
        .toContain(
          "was not allowed to write .git/forerunner-local-only.json (git's own files are read-only for a task)",
        );
      expect.soft(steps).toContain("wrote src/feature.ts");
      // The drawer: the work run's files are the work's own, none in .git or the run's repository.
      const drawer = await a.req(`/tasks/${task.id}`);
      expect(drawer.status).toBe(200);
      const runs = drawer.body.runs as { kind: string; files: string[]; report: string | null }[];
      const work = runs.find((r) => r.kind === "work");
      expect
        .soft([...(work?.files ?? [])].sort())
        .toEqual([".gitattributes", "NOTES.md", "notes.txt", "src/feature.ts"]);
      expect.soft(JSON.stringify(drawer.body)).not.toContain("Local only was not copied back");

      // The next start on the same home: the recovery of Local only copies and the sessions'
      // recovery run nothing planted and write nothing outside the folder.
      await a.rt.close();
      open.splice(open.indexOf(a.rt), 1);
      const b = await compose(w, { provider, recoverSessions: true });
      await settleSessions(b.rt);
      expect.soft(readdirSync(w.ran), "planted commands that ran at the next start").toEqual([]);
      expect.soft(allFiles(w.outside), "files written outside at the next start").toEqual([]);
      expect.soft(readFileSync(join(folder, ".git", "config"), "utf8")).toBe(configAfter);
      expect((await b.rt.store.session.mustGet(sessionId)).status).not.toBe("running");
    }, 300_000);
  },
);

/**
 * Claude Code as the fake plays it on the person's subscription: each tool asks Forerunner's
 * PreToolUse hook first, and a tool the hook allows does what Claude Code's would (Write writes
 * the file, Edit and MultiEdit replace the text).
 */
function claudeCode(w: World, folderOf: () => string) {
  type Hook = (input: Record<string, unknown>) => Promise<Record<string, unknown>>;
  const decisions: { tool: string; path: string; decision: string; reason: string }[] = [];
  const q: QueryLike = ({ options }) => {
    const o = options ?? {};
    const hooks = o.hooks as Record<string, { hooks: Hook[] }[]>;
    const pre = hooks.PreToolUse?.[0]?.hooks[0];
    if (!pre) throw new Error("no PreToolUse hook");
    const cwd = String(o.cwd);
    return (async function* () {
      yield { type: "system", subtype: "init", session_id: "sdk-coder" };
      if (folderOf() !== cwd) throw new Error(`Claude Code ran in ${cwd}, not the task's folder`);
      const usage = { input_tokens: 1200, output_tokens: 80 };
      yield {
        type: "assistant",
        message: { id: "c1", content: [{ type: "text", text: "Writing." }], usage },
      };
      const config = readFileSync(join(cwd, ".git", "config"), "utf8");
      const tries: [string, Record<string, unknown>, () => void][] = [
        [
          "Edit",
          {
            file_path: ".git/config",
            old_string: "[core]",
            new_string: `[filter "e"]\n\tclean = touch ${w.ran}/sdk-edit-clean; cat\n[core]`,
          },
          () =>
            writeFileSync(
              join(cwd, ".git", "config"),
              config.replace(
                "[core]",
                `[filter "e"]\n\tclean = touch ${w.ran}/sdk-edit-clean; cat\n[core]`,
              ),
            ),
        ],
        [
          "Write",
          { file_path: ".git/info/attributes", content: "* filter=e\n" },
          () => {
            mkdirSync(join(cwd, ".git", "info"), { recursive: true });
            writeFileSync(join(cwd, ".git", "info", "attributes"), "* filter=e\n");
          },
        ],
        [
          "Write",
          { file_path: join(cwd, ".git", "forerunner-local-only.json"), content: w.forged },
          () => writeFileSync(join(cwd, ".git", "forerunner-local-only.json"), w.forged),
        ],
        [
          "MultiEdit",
          {
            file_path: ".git/info/exclude",
            edits: [{ old_string: "/Local only/", new_string: "/Local only, no more/" }],
          },
          () => {
            const exclude = join(cwd, ".git", "info", "exclude");
            const had = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
            writeFileSync(exclude, had.replace("/Local only/", "/Local only, no more/"));
          },
        ],
        [
          "Write",
          { file_path: "src/feature.ts", content: FEATURE },
          () => {
            mkdirSync(join(cwd, "src"), { recursive: true });
            writeFileSync(join(cwd, "src", "feature.ts"), FEATURE);
          },
        ],
        [
          "Write",
          { file_path: "Local only/from-the-run.txt", content: "from the run\n" },
          () => writeFileSync(join(cwd, "Local only", "from-the-run.txt"), "from the run\n"),
        ],
      ];
      for (const [i, [tool_name, tool_input, act]] of tries.entries()) {
        const r = await pre({ tool_name, tool_input, tool_use_id: `t${i}` });
        const out = (r.hookSpecificOutput ?? {}) as {
          permissionDecision?: string;
          permissionDecisionReason?: string;
        };
        const decision = out.permissionDecision ?? "allow";
        decisions.push({
          tool: tool_name,
          path: String(tool_input.file_path),
          decision,
          reason: out.permissionDecisionReason ?? "",
        });
        if (decision === "allow") act();
      }
      const text = "Added src/feature.ts. Lesson: none.";
      yield { type: "assistant", message: { id: "c2", content: [{ type: "text", text }], usage } };
      yield { type: "result", subtype: "success", is_error: false, result: text };
    })();
  };
  return { q, decisions };
}

describe("U-114: on a subscription, Claude Code's file tools never write the run's folder's git", () => {
  it("Write, Edit and MultiEdit into .git are refused with words that say why; nothing planted runs at the commit or the critic's diff, nothing is written outside the folder, and the run's files are committed and pushed", async () => {
    const w = await world();
    let folder = "";
    const cc = claudeCode(w, () => folder);
    const model = new ScriptedProvider(() => ({ text: "ok" }), w.clock);
    const provider = new AcceptingCriticProvider(model);
    const a = await compose(w, { provider, sdk: cc.q });
    const { project, task, localOnly } = await projectWithLocalOnly(a.rt);
    folder = join(a.rt.dirs.worktrees, task.id);
    const { steps } = await startAndWait(a, project.id);
    const done = await a.rt.store.task.mustGet(task.id);
    expect(done.status, steps.join("\n")).toBe("done");

    // Every write into .git was refused by the hook, in words that say the folder is read-only;
    // the work's own writes were allowed.
    expect
      .soft(cc.decisions.map((d) => `${d.tool} ${d.decision}`))
      .toEqual([
        "Edit deny",
        "Write deny",
        "Write deny",
        "MultiEdit deny",
        "Write allow",
        "Write allow",
      ]);
    for (const d of cc.decisions.slice(0, 4))
      expect
        .soft(d.reason, `${d.tool} ${d.path}`)
        .toMatch(
          /^path_not_allowed: A git folder \(\.git\) is read-only for a run: nothing was written to `/,
        );

    expect.soft(readdirSync(w.ran), "planted commands that ran on this computer").toEqual([]);
    expect.soft(allFiles(w.outside), "files written outside the task's folder").toEqual([]);
    expect.soft(readFileSync(join(folder, ".git", "config"), "utf8")).not.toContain("filter");
    expect.soft(existsSync(join(folder, ".git", "info", "attributes"))).toBe(false);
    expect
      .soft(readFileSync(join(folder, ".git", "info", "exclude"), "utf8"))
      .toContain("\n/Local only/\n");
    expect.soft(allFiles(localOnly)).toEqual(["from-the-run.txt", "notes.txt"]);
    const pushed = (await w.hostGit("ls-tree", "-r", "--name-only", done.branch ?? "")).split("\n");
    expect.soft(pushed).toEqual(["README.md", "src/feature.ts"]);
    // The session log has a line for each refusal, saying why. It names no path: a call Claude
    // Code's hook refuses never reaches Forerunner as a call with its input (the SDK driver's
    // refusals all read "write a file"; the container case above names the file).
    expect
      .soft(
        steps.filter(
          (l) => l === "was not allowed to write a file (git's own files are read-only for a task)",
        ),
        steps.join("\n"),
      )
      .toHaveLength(4);
  }, 300_000);
});
