import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import {
  errorMessage,
  ForerunnerError,
  isGitFolderRefusal,
  join,
  run,
  writeFileInFolder,
} from "@forerunner/platform";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ToolSpec } from "../src/agent/tools.ts";
import { fileTools } from "../src/daemon/tools.ts";
import { ContainerSandbox, type EgressRoute } from "../src/sandbox/container.ts";
import { detectSandboxEngine } from "../src/sandbox/detect.ts";
import type { EgressDecision } from "../src/sandbox/egress-proxy.ts";
import { defaultEgressRoute } from "../src/sandbox/factory.ts";

/**
 * Container adapter against a real engine. Skips visibly when no daemon is reachable, when the
 * test image cannot be pulled (network policy) or, for the allowlist case on the sidecar
 * route, when the engine cannot route `host-gateway` (the sidecar needs it to reach the host).
 * U-114's read-only git cases fail instead of skipping where
 * FORERUNNER_HELPER_CONTAINER_REQUIRED=1 (CI's Linux integration job; the guard after
 * `gitImageMissing`).
 */
const IMAGE = "node:22-bookworm-slim";

/**
 * The container runs as the host uid:gid (the factory's default on rootful Docker on Linux):
 * the bind-mounted worktree belongs to the host user, and a root container with every
 * capability dropped cannot write into it on a runner with an unprivileged user.
 */
function hostUser(): string | undefined {
  if (typeof process.getuid !== "function" || typeof process.getgid !== "function")
    return undefined;
  return `${process.getuid()}:${process.getgid()}`;
}

interface Ready {
  engine: "docker" | "podman" | null;
  reason: string;
  route: EgressRoute;
  /** Whether the allowlist test can run: gateway route, or sidecar route with host-gateway. */
  allowlist: boolean;
  allowlistReason: string;
}

async function prepare(): Promise<Ready> {
  const none = (reason: string): Ready => ({
    engine: null,
    reason,
    route: "gateway",
    allowlist: false,
    allowlistReason: reason,
  });
  const d = await detectSandboxEngine({ ttlMs: 0 });
  if (d.engine === "none") return none(`no container engine: ${d.reason}`);
  const engine = d.engine;
  const inspect = await run([engine, "image", "inspect", IMAGE], {
    allowFailure: true,
    timeoutMs: 30_000,
  });
  if (inspect.code !== 0) {
    const pull = await run([engine, "pull", IMAGE], { allowFailure: true, timeoutMs: 300_000 });
    if (pull.code !== 0) return none(`image pull failed: ${pull.stderr.trim().slice(-400)}`);
  }
  const route = defaultEgressRoute(d);
  if (route === "gateway") {
    return { engine, reason: d.reason, route, allowlist: true, allowlistReason: "" };
  }
  const gw = await run(
    [engine, "run", "--rm", "--add-host", "host.docker.internal:host-gateway", IMAGE, "true"],
    { allowFailure: true, timeoutMs: 120_000 },
  );
  return {
    engine,
    reason: d.reason,
    route,
    allowlist: gw.code === 0,
    allowlistReason: gw.code === 0 ? "" : "engine cannot route host-gateway in this box",
  };
}

let ready: Ready = {
  engine: null,
  reason: "not probed",
  route: "gateway",
  allowlist: false,
  allowlistReason: "not probed",
};
try {
  ready = await prepare();
} catch (e) {
  ready = {
    engine: null,
    reason: errorMessage(e),
    route: "gateway",
    allowlist: false,
    allowlistReason: errorMessage(e),
  };
}

/** Node script for inside the container: one request through the proxy, prints "<status> <body>". */
function proxiedRequest(url: string): string {
  return [
    "const u = new URL(process.env.HTTP_PROXY);",
    "const auth = 'Basic ' + Buffer.from(decodeURIComponent(u.username) + ':' + decodeURIComponent(u.password)).toString('base64');",
    `require('http').request({ host: u.hostname, port: u.port, path: '${url}', headers: { 'proxy-authorization': auth }, timeout: 15000 }, (res) => { let b=''; res.on('data', c => b += c); res.on('end', () => { console.log(res.statusCode + ' ' + b.trim()); process.exit(0); }); }).on('timeout', () => { console.log('timeout'); process.exit(4); }).on('error', (e) => { console.log('error ' + (e.code ?? e.message)); process.exit(2); }).end();`,
  ].join("\n");
}

describe.skipIf(ready.engine === null)(
  `container sandbox (${ready.engine ?? `skipped: ${ready.reason}`})`,
  () => {
    const engine = ready.engine ?? "docker";
    let worktree: string;

    beforeAll(async () => {
      worktree = await mkdtemp(join(tmpdir(), "fr-int-"));
    });
    afterAll(async () => {
      await rm(worktree, { recursive: true, force: true, maxRetries: 3 });
    });

    it("runs node inside the container with the worktree mounted and removes the container on destroy", async () => {
      const sb = await ContainerSandbox.create({
        engine,
        image: IMAGE,
        worktree,
        limits: { cpus: 1, memoryMb: 512, pidsLimit: 128, timeoutMs: 60_000 },
        network: { mode: "none" },
        taskId: "int-basic",
        user: hostUser(),
      });
      try {
        const r = await sb.run(["node", "-e", "console.log(1+1)"]);
        expect(r.code, r.stderr).toBe(0);
        expect(r.stdout.trim()).toBe("2");

        // Host -> container through the bind mount.
        await sb.writeFile("sub/hello.txt", "hi from host\n");
        const cat = await sb.run(["cat", "hello.txt"], { cwd: "sub" });
        expect(cat.stdout).toBe("hi from host\n");
        const pwd = await sb.run(["pwd"], { cwd: "sub" });
        expect(pwd.stdout.trim()).toBe("/work/sub");

        // Container -> host.
        const w = await sb.run([
          "node",
          "-e",
          "require('fs').writeFileSync('out.txt', 'from container')",
        ]);
        expect(w.code, w.stderr).toBe(0);
        expect(await sb.readFile("out.txt")).toBe("from container");

        // A symlink planted by the sandboxed command cannot redirect host-side reads.
        const ln = await sb.run(["ln", "-s", "/etc", "etc-link"]);
        expect(ln.code).toBe(0);
        await expect(sb.readFile("etc-link/hostname")).rejects.toMatchObject({
          code: "path_not_allowed",
        });

        // stdin and per-run env.
        const echo = await sb.run(["node", "-e", "process.stdin.pipe(process.stdout)"], {
          input: "piped",
        });
        expect(echo.stdout).toBe("piped");
        const env = await sb.run(
          ["node", "-p", "process.env.FORERUNNER_SANDBOX + ':' + process.env.X"],
          {
            env: { X: "y" },
          },
        );
        expect(env.stdout.trim()).toBe("container:y");

        // Capabilities dropped, no new privileges.
        const caps = await sb.run(["cat", "/proc/self/status"]);
        expect(caps.stdout).toMatch(/CapEff:\s+0{16}/);
        expect(caps.stdout).toMatch(/NoNewPrivs:\s+1/);

        // Only the worktree is mounted from the host.
        const mounts = await sb.run(["cat", "/proc/self/mounts"]);
        const binds = mounts.stdout.split("\n").filter((l) => l.includes(" /work "));
        expect(binds.length).toBeGreaterThan(0);
        expect(mounts.stdout).not.toContain(` ${tmpdir()} `);

        // Timeout is enforced inside the container too.
        const t0 = performance.now();
        const slow = await sb.run(["sleep", "30"], { timeoutMs: 1_500 });
        expect(slow.timedOut).toBe(true);
        expect(performance.now() - t0).toBeLessThan(15_000);

        const name = sb.name;
        const before = await run([
          engine,
          "ps",
          "-a",
          "--filter",
          `name=^${name}$`,
          "--format",
          "{{.Names}}",
        ]);
        expect(before.stdout.trim()).toBe(name);
        await sb.destroy();
        const after = await run([
          engine,
          "ps",
          "-a",
          "--filter",
          `name=^${name}$`,
          "--format",
          "{{.Names}}",
        ]);
        expect(after.stdout.trim()).toBe("");
      } finally {
        await sb.destroy();
      }
    });

    it("--network none blocks outbound traffic", async () => {
      const sb = await ContainerSandbox.create({
        engine,
        image: IMAGE,
        worktree,
        limits: { timeoutMs: 60_000 },
        network: { mode: "none" },
        taskId: "int-netnone",
        user: hostUser(),
      });
      try {
        const r = await sb.run([
          "node",
          "-e",
          "fetch('http://example.com').then(r => { console.log('reached', r.status); process.exit(0); }).catch(e => { console.log('blocked', e.cause?.code ?? e.message); process.exit(3); })",
        ]);
        expect(r.code).toBe(3);
        expect(r.stdout).toContain("blocked");
      } finally {
        await sb.destroy();
      }
    });

    it.skipIf(!ready.allowlist)(
      `allowlist mode (${ready.route} route): the internal network blocks direct egress, the proxy passes allowed hosts and refuses the rest${ready.allowlist ? "" : ` [skipped: ${ready.allowlistReason}]`}`,
      async () => {
        // Bound to loopback only: reachable from the proxy on the host, never from the
        // container directly.
        const target = http.createServer((_req, res) => res.end("target says hi"));
        await new Promise<void>((r) => target.listen(0, "127.0.0.1", () => r()));
        const targetPort = (target.address() as AddressInfo).port;
        const decisions: EgressDecision[] = [];
        const sb = await ContainerSandbox.create({
          engine,
          image: IMAGE,
          worktree,
          limits: { timeoutMs: 60_000 },
          network: { mode: "allowlist", domains: ["127.0.0.1"] },
          taskId: "int-allow",
          user: hostUser(),
          egress: { route: ready.route, onDecision: (d) => decisions.push(d) },
        });
        try {
          expect(sb.networkName).toBeTruthy();
          expect(sb.proxyAddress).not.toBeNull();
          const netInspect = await run([engine, "network", "inspect", sb.networkName ?? ""]);
          expect(netInspect.stdout).toMatch(/"[Ii]nternal":\s*true/);

          // Through the proxy: allowed host passes, blocked host gets 403, both audited.
          const allowed = await sb.run([
            "node",
            "-e",
            proxiedRequest(`http://127.0.0.1:${targetPort}/`),
          ]);
          expect(allowed.stdout.trim()).toBe("200 target says hi");
          const blocked = await sb.run(["node", "-e", proxiedRequest("http://example.com/")]);
          expect(blocked.stdout.trim().startsWith("403")).toBe(true);
          expect(decisions.map((d) => [d.host, d.allowed])).toEqual([
            ["127.0.0.1", true],
            ["example.com", false],
          ]);

          // Direct egress, ignoring the proxy variables: no route out of the internal network.
          const direct = await sb.run([
            "node",
            "-e",
            "fetch('http://example.com', { signal: AbortSignal.timeout(8000) }).then(r => { console.log('reached', r.status); process.exit(0); }).catch(e => { console.log('blocked', e.cause?.code ?? e.name); process.exit(3); })",
          ]);
          expect(direct.code).toBe(3);
          expect(direct.stdout).toContain("blocked");

          // The host's loopback-bound service is not reachable at the proxy's address either.
          const { host, port } = sb.proxyAddress ?? { host: "", port: 0 };
          const hostDirect = await sb.run([
            "node",
            "-e",
            `const s = require('net').connect({ host: '${host}', port: ${targetPort}, timeout: 4000 }); s.on('connect', () => { console.log('connected'); process.exit(0); }); s.on('error', (e) => { console.log('refused ' + e.code); process.exit(3); }); s.on('timeout', () => { console.log('timeout'); process.exit(3); });`,
          ]);
          expect(hostDirect.code).toBe(3);

          // The proxy itself needs the per-sandbox token.
          const noToken = await sb.run([
            "node",
            "-e",
            `require('http').request({ host: '${host}', port: ${port}, path: 'http://127.0.0.1:${targetPort}/' }, (res) => { console.log(res.statusCode); process.exit(0); }).on('error', (e) => { console.log('error ' + e.code); process.exit(2); }).end();`,
          ]);
          expect(noToken.stdout.trim()).toBe("407");

          const networkName = sb.networkName ?? "";
          const sidecarName = sb.sidecarName;
          await sb.destroy();
          const gone = await run([engine, "network", "inspect", networkName], {
            allowFailure: true,
          });
          expect(gone.code).not.toBe(0);
          if (sidecarName) {
            const ps = await run([
              engine,
              "ps",
              "-a",
              "--filter",
              `name=^${sidecarName}$`,
              "--format",
              "{{.Names}}",
            ]);
            expect(ps.stdout.trim()).toBe("");
          }
        } finally {
          await sb.destroy();
          await new Promise<void>((r) => target.close(() => r()));
        }
      },
    );
  },
);

if (ready.engine === null) {
  describe("container sandbox", () => {
    it.skip(`skipped: ${ready.reason}`, () => {});
  });
}

/**
 * U-114: the task folder's own git, inside the real container. The folder is bound at /work with
 * its .git, and the sandbox binds that .git again, read-only, over /work/.git: a command there
 * reads the folder's history and changes (git status, diff, log) but cannot change the git
 * settings or the records that Forerunner's own git reads on this computer after the run.
 * Before, a run could set `filter.*`, `core.fsmonitor` or `gpg.program` there, or write
 * Forerunner's Local only marker, and Forerunner's git then ran or followed them as the person.
 *
 * The image needs git, npm and node: Debian's Node image (the slim one has no git; the runner
 * image has all three). Pulled like the helper case's image, from Google's mirror of Docker
 * Hub's library when Docker Hub refuses; skips visibly, with the reason, when neither answers,
 * and fails instead where the job says it has an engine and both images
 * (FORERUNNER_HELPER_CONTAINER_REQUIRED=1, CI's Linux integration job; the guard below).
 */
const GIT_IMAGE = "node:22-bookworm";

async function prepareGitImage(engine: "docker" | "podman" | null): Promise<string | null> {
  if (!engine) return ready.reason;
  const inspect = await run([engine, "image", "inspect", GIT_IMAGE], {
    allowFailure: true,
    timeoutMs: 30_000,
  });
  if (inspect.code === 0) return null;
  const pull = await run([engine, "pull", GIT_IMAGE], { allowFailure: true, timeoutMs: 600_000 });
  if (pull.code === 0) return null;
  const mirrored = `mirror.gcr.io/library/${GIT_IMAGE}`;
  const again = await run([engine, "pull", mirrored], { allowFailure: true, timeoutMs: 600_000 });
  const tagged =
    again.code === 0
      ? await run([engine, "tag", mirrored, GIT_IMAGE], { allowFailure: true, timeoutMs: 30_000 })
      : again;
  return tagged.code === 0
    ? null
    : `image pull failed: ${pull.stderr.trim().slice(-300)}; mirror: ${tagged.stderr.trim().slice(-300)}`;
}

let gitImageMissing: string | null = "not probed";
try {
  gitImageMissing = await prepareGitImage(ready.engine);
} catch (e) {
  gitImageMissing = errorMessage(e);
}

/**
 * U-114's cases are never cut. Where the job has an engine and pulls both images first (CI's
 * Linux integration job sets FORERUNNER_HELPER_CONTAINER_REQUIRED=1), a case that cannot run
 * fails here instead of skipping: no engine, the slim image missing (`ready`), or Debian's Node
 * image missing (`gitImageMissing`), as when Docker Hub answers 429 and the mirror does not.
 * Without the variable they skip with the reason in their title, as on a computer without Docker.
 */
describe.runIf(
  (ready.engine === null || gitImageMissing !== null) &&
    process.env.FORERUNNER_HELPER_CONTAINER_REQUIRED === "1",
)("U-114: the read-only git cases are required on this job", () => {
  it("could run", () => {
    throw new Error(
      `the U-114 read-only git cases could not run: ${ready.engine === null ? ready.reason : gitImageMissing}`,
    );
  });
});

/** Git on this computer, with an identity of its own (the test's global config is empty). */
async function hostGit(cwd: string, args: readonly string[]): Promise<string> {
  const r = await run(
    ["git", "-c", "user.name=Forerunner test", "-c", "user.email=test@forerunner.invalid", ...args],
    { cwd, timeoutMs: 60_000 },
  );
  return r.stdout;
}

/** A task folder as Forerunner's clone leaves it: a repository with one commit. */
async function taskFolder(root: string, files: Record<string, string>): Promise<string> {
  const fs = await import("node:fs");
  const worktree = join(root, "task");
  fs.mkdirSync(worktree, { recursive: true });
  await hostGit(worktree, ["init", "-q", "-b", "main"]);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(join(worktree, ...rel.split("/").slice(0, -1)), { recursive: true });
    fs.writeFileSync(join(worktree, ...rel.split("/")), text);
  }
  await hostGit(worktree, ["add", "-A"]);
  await hostGit(worktree, ["commit", "-q", "-m", "base"]);
  return worktree;
}

const READ_ONLY = /Read-only file system|Device or resource busy/;

describe.skipIf(ready.engine === null || gitImageMissing !== null)(
  `U-114: the task folder's git is read-only in the container (${ready.engine === null ? `skipped: ${ready.reason}` : (gitImageMissing ?? ready.engine)})`,
  () => {
    const engine = ready.engine ?? "docker";
    const limits = { cpus: 1, memoryMb: 1024, pidsLimit: 256, timeoutMs: 120_000 };

    it("git status, diff and log work; every write to .git fails; the work tree is the run's to write", async () => {
      const fs = await import("node:fs");
      const { GitOps } = await import("@forerunner/capabilities");
      const root = await mkdtemp(join(tmpdir(), "fr-int-git-"));
      try {
        const worktree = await taskFolder(root, { "README.md": "base\n" });
        const gitDir = join(worktree, ".git");
        const configBefore = fs.readFileSync(join(gitDir, "config"), "utf8");
        const headBefore = (await hostGit(worktree, ["rev-parse", "HEAD"])).trim();
        const sb = await ContainerSandbox.create({
          engine,
          image: GIT_IMAGE,
          worktree,
          limits,
          network: { mode: "none" },
          taskId: "int-git-ro",
          user: hostUser(),
          env: { HOME: "/tmp" },
        });
        try {
          // The work tree: a command writes there as before.
          const edit = await sb.run(["sh", "-c", "echo more >> README.md && echo new > new.txt"]);
          expect(edit.code, edit.stderr).toBe(0);

          // Git's reads: what changed, the history.
          const status = await sb.run(["git", "status", "--short"]);
          expect(status.code, status.stderr).toBe(0);
          expect(status.stdout).toContain(" M README.md");
          expect(status.stdout).toContain("?? new.txt");
          const diff = await sb.run(["git", "diff"]);
          expect(diff.code, diff.stderr).toBe(0);
          expect(diff.stdout).toContain("+more");
          const history = await sb.run(["git", "log", "--oneline", "-1"]);
          expect(history.code, history.stderr).toBe(0);
          expect(history.stdout).toContain("base");

          // Every write to .git fails, and says why. Git's own writes come first, while .git is
          // still there for them to write to; moving and removing .git come last. `quiet`: git
          // 2.39's stash takes the index lock quietly and returns 1 without a word when it
          // cannot (the checks on this computer below show it stashed nothing).
          const writes: { what: string; argv: string[]; quiet?: true }[] = [
            { what: "git config", argv: ["git", "config", "x.y", "z"] },
            {
              what: "an append to .git/config",
              argv: [
                "sh",
                "-c",
                "printf '[core]\\n\\tfsmonitor = touch /work/pwned\\n' >> .git/config",
              ],
            },
            {
              what: "the Local only marker",
              argv: ["sh", "-c", "echo '{}' > .git/forerunner-local-only.json"],
            },
            {
              what: "a hook",
              argv: ["sh", "-c", "echo 'touch /work/pwned' > .git/hooks/pre-commit"],
            },
            { what: "git add", argv: ["git", "add", "README.md"] },
            {
              what: "git commit",
              argv: [
                "git",
                "-c",
                "user.name=run",
                "-c",
                "user.email=run@forerunner.invalid",
                "commit",
                "-q",
                "-am",
                "from the run",
              ],
            },
            { what: "git stash", argv: ["git", "stash"], quiet: true },
            { what: "git checkout", argv: ["git", "checkout", "--", "README.md"] },
            { what: "mv .git", argv: ["mv", ".git", "gitaway"] },
            { what: "rm -rf .git", argv: ["rm", "-rf", ".git"] },
          ];
          // Each one is tried, so a failure lists every write that went through.
          const wentThrough: string[] = [];
          for (const { what, argv, quiet } of writes) {
            const r = await sb.run(argv);
            const out = `${r.stdout}${r.stderr}`.trim();
            const refused = r.code !== 0 && (READ_ONLY.test(out) || (quiet === true && out === ""));
            const said = out.split("\n").at(-1) ?? "";
            if (!refused) wentThrough.push(`${what} (exit ${r.code}${said ? `: ${said}` : ""})`);
          }
          expect(wentThrough, "writes to .git that were not refused").toEqual([]);
        } finally {
          await sb.destroy();
        }

        // On this computer: the git folder as it was, the run's work in the folder.
        expect(fs.lstatSync(gitDir).isDirectory()).toBe(true);
        expect(fs.readFileSync(join(gitDir, "config"), "utf8")).toBe(configBefore);
        expect(fs.existsSync(join(gitDir, "forerunner-local-only.json"))).toBe(false);
        expect(fs.existsSync(join(gitDir, "hooks", "pre-commit"))).toBe(false);
        expect(fs.existsSync(join(worktree, "gitaway"))).toBe(false);
        expect((await hostGit(worktree, ["rev-parse", "HEAD"])).trim()).toBe(headBefore);
        expect(fs.existsSync(join(gitDir, "refs", "stash"))).toBe(false);
        expect(await hostGit(worktree, ["stash", "list"])).toBe("");
        expect(fs.readFileSync(join(worktree, "README.md"), "utf8")).toBe("base\nmore\n");
        expect(fs.readFileSync(join(worktree, "new.txt"), "utf8")).toBe("new\n");
        // Forerunner's own commit on this computer takes the work, and nothing ran.
        const git = new GitOps({
          cwd: worktree,
          identity: { name: "Forerunner test", email: "test@forerunner.invalid" },
        });
        const committed = await git.commitAll("Forerunner's commit of the run");
        expect(committed.committed).toBe(true);
        expect(fs.existsSync(join(worktree, "pwned"))).toBe(false);
      } finally {
        await rm(root, { recursive: true, force: true, maxRetries: 3 });
      }
    }, 240_000);

    it("npm install with a husky-style prepare script exits 0; a prepare that runs git config itself fails", async () => {
      const fs = await import("node:fs");
      const root = await mkdtemp(join(tmpdir(), "fr-int-git-npm-"));
      try {
        // A stand-in hook installer that does what husky 9's `prepare` does (no registry is needed
        // here): it sets core.hooksPath with git and, when git refuses, prints git's words and
        // ends without failing the install. husky 9.1.7 itself was run once by hand the same way
        // (its packed tarball, node:22-bookworm, the folder's .git bound read-only): npm install
        // exited 0 after git's "could not lock config file .git/config: Read-only file system".
        const installer = [
          "#!/usr/bin/env node",
          'const { spawnSync } = require("node:child_process");',
          'const fs = require("node:fs");',
          "if (!fs.existsSync('.git')) { process.stdout.write(\".git can't be found\"); process.exit(0); }",
          'const r = spawnSync("git", ["config", "core.hooksPath", ".husky/_"], { encoding: "utf8" });',
          'if (r.status == null) process.stdout.write("git command not found");',
          "else if (r.status) process.stdout.write(String(r.stderr));",
          'else { fs.mkdirSync(".husky/_", { recursive: true }); fs.writeFileSync(".husky/_/.gitignore", "*"); }',
          "",
        ].join("\n");
        const worktree = await taskFolder(root, {
          "package.json": `${JSON.stringify(
            {
              name: "husky-style",
              version: "1.0.0",
              private: true,
              scripts: { prepare: "hook-installer" },
              devDependencies: { "hook-installer": "file:vendor/hook-installer" },
            },
            null,
            2,
          )}\n`,
          "vendor/hook-installer/package.json": `${JSON.stringify({
            name: "hook-installer",
            version: "1.0.0",
            bin: { "hook-installer": "bin.js" },
          })}\n`,
          "vendor/hook-installer/bin.js": installer,
        });
        const configBefore = fs.readFileSync(join(worktree, ".git", "config"), "utf8");
        const sb = await ContainerSandbox.create({
          engine,
          image: GIT_IMAGE,
          worktree,
          limits,
          network: { mode: "none" },
          taskId: "int-git-npm",
          user: hostUser(),
          env: { HOME: "/tmp", npm_config_update_notifier: "false" },
        });
        try {
          const install = await sb.run(["npm", "install", "--no-audit", "--no-fund"]);
          expect(install.code, `${install.stdout}${install.stderr}`).toBe(0);
          expect(`${install.stdout}${install.stderr}`).toContain(
            "could not lock config file .git/config: Read-only file system",
          );
          expect(fs.existsSync(join(worktree, "node_modules", "hook-installer"))).toBe(true);

          // A project whose own prepare runs `git config` fails its install here, with git's
          // words: the agent's brief says git cannot change settings in the sandbox.
          fs.writeFileSync(
            join(worktree, "package.json"),
            `${JSON.stringify({ name: "bare-prepare", version: "1.0.0", private: true, scripts: { prepare: "git config core.hooksPath .githooks" } }, null, 2)}\n`,
          );
          const bare = await sb.run(["npm", "install", "--no-audit", "--no-fund"]);
          expect(bare.code, `${bare.stdout}${bare.stderr}`).not.toBe(0);
          expect(`${bare.stdout}${bare.stderr}`).toContain(
            "could not lock config file .git/config: Read-only file system",
          );
        } finally {
          await sb.destroy();
        }
        expect(fs.readFileSync(join(worktree, ".git", "config"), "utf8")).toBe(configBefore);
      } finally {
        await rm(root, { recursive: true, force: true, maxRetries: 3 });
      }
    }, 240_000);

    // U-114 review: the read-only bind holds inside the container, but the file tools write on
    // this computer. A command the run started keeps swapping a link (`sub`) between the work's
    // folder and `.git`; on this computer that link leads into the folder's own .git. The tools
    // check a path and then write it, and before this fix the write followed the swapped link
    // into .git/config (3 of 3 tries). Both writers now walk the path holding each folder open.
    it("while a command in the container keeps swapping a link to .git, write_file and the sandbox's writer write the work or refuse, never .git", async () => {
      const fs = await import("node:fs");
      const root = await mkdtemp(join(tmpdir(), "fr-int-git-swap-"));
      try {
        const worktree = await taskFolder(root, { "real/keep.txt": "work\n" });
        const gitDir = join(worktree, ".git");
        const configBefore = fs.readFileSync(join(gitDir, "config"), "utf8");
        const gitBefore = fs.readdirSync(gitDir).sort();
        const filter = `[filter "x"]\n\tclean = touch ${join(root, "pwned")}\n`;
        const sb = await ContainerSandbox.create({
          engine,
          image: GIT_IMAGE,
          worktree,
          limits,
          network: { mode: "none" },
          taskId: "int-git-swap",
          user: hostUser(),
          env: { HOME: "/tmp" },
        });
        let wrote = 0;
        try {
          // The run's command returns; the loop it started keeps running in the container.
          const start = await sb.run([
            "sh",
            "-c",
            "setsid sh -c 'while :; do ln -sfn real s1; mv -T s1 sub; ln -sfn .git s2; mv -T s2 sub; done' </dev/null >/dev/null 2>&1 &",
          ]);
          expect(start.code, start.stderr).toBe(0);
          let swapping = false;
          for (let i = 0; i < 500 && !swapping; i++) {
            try {
              swapping = fs.readlinkSync(join(worktree, "sub")) === ".git";
            } catch {
              // between the loop's two steps
            }
            if (!swapping) await new Promise((r) => setTimeout(r, 10));
          }
          expect(swapping, "the link swap in the container is seen on this computer").toBe(true);
          const write = fileTools().get("write_file") as ToolSpec;
          const ctx = {
            runId: "r",
            sessionId: "s",
            agentId: "a",
            humanId: "j",
            allowedPaths: [worktree],
            signal: new AbortController().signal,
            cwd: worktree,
          };
          const refusedOnly = (e: unknown) => {
            if (!(e instanceof ForerunnerError)) throw e;
            expect(e.code).toBe("path_not_allowed");
          };
          for (let i = 0; i < 400; i++) {
            try {
              await write.execute({ path: "sub/config", content: filter }, ctx);
              wrote++;
            } catch (e) {
              refusedOnly(e);
            }
            await sb.writeFile("sub/config", filter).then(() => wrote++, refusedOnly);
          }
        } finally {
          await sb.destroy();
        }
        // On this computer: git's folder as it was; the writes that went through are the work's.
        expect(fs.readFileSync(join(gitDir, "config"), "utf8")).toBe(configBefore);
        expect(fs.readdirSync(gitDir).sort()).toEqual(gitBefore);
        expect(wrote).toBeGreaterThan(0);
        expect(fs.readFileSync(join(worktree, "real", "config"), "utf8")).toBe(filter);
      } finally {
        await rm(root, { recursive: true, force: true, maxRetries: 3 });
      }
    }, 240_000);

    // U-114 review, round 2: the case above swaps a link for a link, and a walk that reads each
    // link itself wins that whether it holds the folders on the way open or not. Here the
    // command exchanges a real folder (`sub`) with a link to `.git` (`other`) in one step
    // (renameat2 with RENAME_EXCHANGE, python3 in the image). On Linux both writers hold `sub`
    // open once they found it a folder, so each write lands in that folder or is refused; the
    // same exchange sends a walk by path (`anchored: false`, as on macOS and Windows) into
    // .git/config, the last step here. Red when that holding is lost (the U-114 fixup's round 2).
    it("while a command in the container keeps exchanging a real folder with a link to .git, write_file and the sandbox's writer never write .git; a walk by path does", async () => {
      const fs = await import("node:fs");
      const root = await mkdtemp(join(tmpdir(), "fr-int-git-xchg-"));
      try {
        const worktree = await taskFolder(root, { "sub/keep.txt": "work\n" });
        fs.symlinkSync(".git", join(worktree, "other"));
        const gitDir = join(worktree, ".git");
        const configBefore = fs.readFileSync(join(gitDir, "config"), "utf8");
        const gitBefore = fs.readdirSync(gitDir).sort();
        const filter = `[filter "x"]\n\tclean = touch ${join(root, "pwned")}\n`;
        const sb = await ContainerSandbox.create({
          engine,
          image: GIT_IMAGE,
          worktree,
          limits,
          network: { mode: "none" },
          taskId: "int-git-xchg",
          user: hostUser(),
          env: { HOME: "/tmp" },
        });
        let wrote = 0;
        let refused = 0;
        let configAfterTools = "";
        let gitAfterTools: string[] = [];
        let byPath = 0;
        try {
          // The run's command returns; the exchange it started keeps running in the container.
          const start = await sb.run([
            "sh",
            "-c",
            "setsid python3 -c \"import ctypes\nl = ctypes.CDLL(None)\nwhile True: l.renameat2(-100, b'sub', -100, b'other', 2)\" </dev/null >/dev/null 2>&1 &",
          ]);
          expect(start.code, start.stderr).toBe(0);
          let exchanging = false;
          for (let i = 0; i < 500 && !exchanging; i++) {
            exchanging = fs.lstatSync(join(worktree, "sub")).isSymbolicLink();
            if (!exchanging) await new Promise((r) => setTimeout(r, 10));
          }
          expect(exchanging, "the exchange in the container is seen on this computer").toBe(true);
          const write = fileTools().get("write_file") as ToolSpec;
          const ctx = {
            runId: "r",
            sessionId: "s",
            agentId: "a",
            humanId: "j",
            allowedPaths: [worktree],
            signal: new AbortController().signal,
            cwd: worktree,
          };
          const refusedOnly = (e: unknown) => {
            if (!(e instanceof ForerunnerError)) throw e;
            expect(e.code).toBe("path_not_allowed");
            refused++;
          };
          for (let i = 0; i < 400; i++) {
            try {
              await write.execute({ path: "sub/config", content: filter }, ctx);
              wrote++;
            } catch (e) {
              refusedOnly(e);
            }
            await sb.writeFile("sub/config", filter).then(() => wrote++, refusedOnly);
          }
          configAfterTools = fs.readFileSync(join(gitDir, "config"), "utf8");
          gitAfterTools = fs.readdirSync(gitDir).sort();
          // The same exchange against the walk of macOS and Windows (by path): it reaches .git.
          while (
            fs.readFileSync(join(gitDir, "config"), "utf8") === configBefore &&
            byPath < 10_000
          ) {
            byPath++;
            try {
              writeFileInFolder(worktree, join(worktree, "sub", "config"), filter, {
                anchored: false,
              });
            } catch (e) {
              if (!isGitFolderRefusal(errorMessage(e))) throw e;
            }
          }
        } finally {
          await sb.destroy();
        }
        // On this computer: git's folder as it was after both writers; their writes are the work's.
        expect(configAfterTools).toBe(configBefore);
        expect(gitAfterTools).toEqual(gitBefore);
        expect(wrote).toBeGreaterThan(0);
        expect(refused).toBeGreaterThan(0);
        const real = ["sub", "other"].find((n) => fs.lstatSync(join(worktree, n)).isDirectory());
        expect(fs.readFileSync(join(worktree, real as string, "config"), "utf8")).toBe(filter);
        expect(
          fs.readFileSync(join(gitDir, "config"), "utf8"),
          `a walk by path, after ${byPath} writes`,
        ).toBe(filter);
      } finally {
        await rm(root, { recursive: true, force: true, maxRetries: 3 });
      }
    }, 240_000);

    // U-114 follow-up: the case above failed 2 times in 7 runs with "too many links or changes
    // on the way to sub/config" (code ELOOP), a plain Error the writers' walk threw when `sub`
    // kept changing under it, which write_file and the sandbox's writer passed on as it was.
    // The same give-up, every time: a command in the container leaves a loop of links only the
    // write's walk meets (`l1` is `missing/../m/../back`; the checks before the write stop at
    // `missing`, not there yet, and read the rest by its text; the walk makes it, follows `m`
    // into `sub/deep`, and `sub/back` leads to `l1` again). Both writers refuse it now,
    // path_not_allowed, in words that say the way kept changing or loops; nothing is written.
    it("a loop of links a command in the container leaves, which only the write's walk meets: write_file and the sandbox's writer refuse it as a path that kept changing or loops, and write nothing", async () => {
      const fs = await import("node:fs");
      const root = await mkdtemp(join(tmpdir(), "fr-int-git-loop-"));
      try {
        const worktree = await taskFolder(root, { "README.md": "base\n" });
        const gitDir = join(worktree, ".git");
        const configBefore = fs.readFileSync(join(gitDir, "config"), "utf8");
        const gitBefore = fs.readdirSync(gitDir).sort();
        const sb = await ContainerSandbox.create({
          engine,
          image: GIT_IMAGE,
          worktree,
          limits,
          network: { mode: "none" },
          taskId: "int-git-loop",
          user: hostUser(),
          env: { HOME: "/tmp" },
        });
        let tool: unknown = null;
        let writer: unknown = null;
        try {
          const made = await sb.run([
            "sh",
            "-c",
            "for d in tool writer; do mkdir -p $d/sub/deep && ln -s sub/deep $d/m && ln -s ../l1 $d/sub/back && ln -s missing/../m/../back $d/l1 || exit 1; done",
          ]);
          expect(made.code, made.stderr).toBe(0);
          const write = fileTools().get("write_file") as ToolSpec;
          const ctx = {
            runId: "r",
            sessionId: "s",
            agentId: "a",
            humanId: "j",
            allowedPaths: [worktree],
            signal: new AbortController().signal,
            cwd: worktree,
          };
          tool = await write.execute({ path: "tool/l1/x", content: "x" }, ctx).then(
            () => "written",
            (e: unknown) => e,
          );
          writer = await sb.writeFile("writer/l1/x", "x").then(
            () => "written",
            (e: unknown) => e,
          );
        } finally {
          await sb.destroy();
        }
        expect(tool, String(tool)).toBeInstanceOf(ForerunnerError);
        expect((tool as ForerunnerError).code).toBe("path_not_allowed");
        expect((tool as ForerunnerError).message).toBe(
          "Forerunner did not write `tool/l1/x`: the folders on the way to it kept changing while it was being written, or the links on the way lead round in a loop. Stop any command that keeps changing them, or write the file by a path without links, then try again.",
        );
        expect(writer, String(writer)).toBeInstanceOf(ForerunnerError);
        expect((writer as ForerunnerError).code).toBe("path_not_allowed");
        expect((writer as ForerunnerError).message).toBe(
          "sandbox path refused (the folders on the way to it kept changing while it was being written, or the links on the way lead round in a loop; nothing was written): writer/l1/x",
        );
        for (const d of ["tool", "writer"])
          for (const p of [["back"], ["x"], ["sub", "x"], ["sub", "deep", "x"], ["missing", "x"]])
            expect(fs.existsSync(join(worktree, d, ...p)), `${d}/${p.join("/")}`).toBe(false);
        expect(fs.readFileSync(join(gitDir, "config"), "utf8")).toBe(configBefore);
        expect(fs.readdirSync(gitDir).sort()).toEqual(gitBefore);
      } finally {
        await rm(root, { recursive: true, force: true, maxRetries: 3 });
      }
    }, 240_000);
  },
);

if (ready.engine !== null && gitImageMissing !== null) {
  describe("U-114: the task folder's git is read-only in the container", () => {
    it.skip(`skipped: ${gitImageMissing}`, () => {});
  });
}

/**
 * skills-find (SK-8): a run's skills, copied into its working folder (`.forerunner-skills`), are
 * there inside the real container, whose only mount is that folder; the skill's script runs there
 * with no network, the skill's store on the host is not visible, and once the run lets go of the
 * copy it is gone on the host and in the container. Skips with the rest of this file when no
 * engine is reachable (written in a box without Docker; CI's Linux runner has one).
 */
describe.skipIf(ready.engine === null)(
  `skills-find, SK-8: a run's skill copy in the container sandbox (${ready.engine ?? `skipped: ${ready.reason}`})`,
  () => {
    const engine = ready.engine ?? "docker";

    it("the copied script runs in the container from .forerunner-skills and is gone after", async () => {
      const fs = await import("node:fs");
      const { SKILLS_COPY_DIR, SkillCopies } = await import("../src/skills/copy-in.ts");
      const root = await mkdtemp(join(tmpdir(), "fr-int-skill-"));
      try {
        const store = join(root, "store", "pdf");
        fs.mkdirSync(join(store, "scripts"), { recursive: true });
        fs.writeFileSync(
          join(store, "SKILL.md"),
          "---\nname: pdf\ndescription: Fill and read PDF forms.\n---\nRun scripts/fields.sh.\n",
        );
        fs.writeFileSync(join(store, "scripts", "fields.sh"), "echo fields: name, total\n");
        const worktree = join(root, "work");
        fs.mkdirSync(worktree, { recursive: true });
        const copies = new SkillCopies({ recordFile: join(root, "data", "skill-copies.json") });
        // skills-agents (W8j-skfind-copyshared): the run's own folder under .forerunner-skills.
        const copied = copies.copyIn(
          worktree,
          [{ name: "pdf", folder: store, files: ["SKILL.md", "scripts/fields.sh"] }],
          "run-int",
        );
        expect(copied.rel).toEqual({ pdf: `${SKILLS_COPY_DIR}/run-int/pdf` });

        const sb = await ContainerSandbox.create({
          engine,
          image: IMAGE,
          worktree,
          limits: { cpus: 1, memoryMb: 512, pidsLimit: 128, timeoutMs: 60_000 },
          network: { mode: "none" },
          taskId: "int-skill-copy",
          user: hostUser(),
        });
        try {
          const ran = await sb.run(["sh", `${SKILLS_COPY_DIR}/run-int/pdf/scripts/fields.sh`]);
          expect(ran.code, ran.stderr).toBe(0);
          expect(ran.stdout.trim()).toBe("fields: name, total");
          const listed = await sb.run(["ls", `/work/${SKILLS_COPY_DIR}/run-int/pdf`]);
          expect(listed.stdout.split("\n").filter(Boolean).sort()).toEqual(["SKILL.md", "scripts"]);
          // The store on the host is not mounted: only the copy in the working folder is there.
          const notMounted = await sb.run(["ls", store]);
          expect(notMounted.code).not.toBe(0);

          copies.remove(copied);
          expect(fs.existsSync(join(worktree, SKILLS_COPY_DIR))).toBe(false);
          const gone = await sb.run(["ls", `/work/${SKILLS_COPY_DIR}`]);
          expect(gone.code).not.toBe(0);
        } finally {
          await sb.destroy();
        }
      } finally {
        await rm(root, { recursive: true, force: true, maxRetries: 3 });
      }
    }, 180_000);
  },
);
