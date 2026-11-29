import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isForerunnerError, join, Logger, type LogRecord, run } from "@forerunner/platform";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PROCESS_SANDBOX_WARNING, ProcessSandbox } from "../src/sandbox/process.ts";

const NODE = process.execPath;
// Built by concatenation so the secret scanner never sees a key shape. // not-a-secret
const FAKE_KEY = ["sk-ant", "api03", "x".repeat(24)].join("-"); // not-a-secret

describe("ProcessSandbox", () => {
  let worktree: string;
  const records: LogRecord[] = [];
  let removeSink: () => void;

  beforeEach(async () => {
    worktree = await realpath(await mkdtemp(join(tmpdir(), "fr-psb-")));
    removeSink = Logger.addSink((r) => records.push(r));
  });
  afterEach(async () => {
    removeSink();
    await rm(worktree, { recursive: true, force: true });
  });

  it("scrubs credentials from the environment, keeps PATH, routes through the egress proxy and warns visibly", async () => {
    const sb = await ProcessSandbox.create({
      worktree,
      limits: { timeoutMs: 20_000 },
      network: { mode: "allowlist", domains: ["github.com"] },
      env: { TASK_VAR: "1" },
      baseEnv: {
        PATH: process.env.PATH,
        HOME: "/home/someone",
        ANTHROPIC_API_KEY: FAKE_KEY,
        GITHUB_TOKEN: "ghp_notreal",
        MY_SECRET: "hunter2",
        SAFE_VAR: "ok",
      },
    });
    try {
      expect(records.some((r) => r.level === "warn" && r.msg === PROCESS_SANDBOX_WARNING)).toBe(
        true,
      );
      const r = await sb.run([NODE, "-e", "console.log(JSON.stringify(process.env))"], {
        env: { RUN_VAR: "2" },
      });
      expect(r.code).toBe(0);
      const env = JSON.parse(r.stdout) as Record<string, string>;
      expect(env.ANTHROPIC_API_KEY).toBeUndefined();
      expect(env.GITHUB_TOKEN).toBeUndefined();
      expect(env.MY_SECRET).toBeUndefined();
      expect(env.SAFE_VAR).toBe("ok");
      expect(env.PATH).toBe(process.env.PATH);
      expect(env.TASK_VAR).toBe("1");
      expect(env.RUN_VAR).toBe("2");
      expect(env.FORERUNNER_SANDBOX).toBe("process");
      expect(env.HTTP_PROXY).toBe(
        `http://forerunner:${encodeURIComponent(sb.proxy.token ?? "")}@127.0.0.1:${sb.proxy.port}`,
      );
      expect(env.HTTPS_PROXY).toBe(env.HTTP_PROXY);
      // A run cannot override the proxy.
      const r2 = await sb.run([NODE, "-e", "console.log(process.env.HTTPS_PROXY)"], {
        env: { HTTPS_PROXY: "http://evil:1" },
      });
      expect(r2.stdout.trim()).toBe(env.HTTPS_PROXY);
    } finally {
      await sb.destroy();
    }
  });

  it("keeps git working when the environment carries GIT_CONFIG_* entries, without a credential among them", async () => {
    // Live (2026-11-02, phase D and the GitHub walk): on a machine whose environment sets git
    // config through GIT_CONFIG_COUNT / _KEY_n / _VALUE_n, every git command a specialist ran
    // exited 128 "missing config key GIT_CONFIG_KEY_0": the scrub dropped the keys (their names
    // hold "_KEY_") and kept the count, and the coder wrote "Git doesn't work in this sandbox"
    // into its report and the pull request.
    const init = await run(["git", "init", "-q", worktree]);
    expect(init.code).toBe(0);
    const header = `AUTHORIZATION: basic ${Buffer.from("x-access-token:abc123", "utf8").toString("base64")}`;
    const sb = await ProcessSandbox.create({
      worktree,
      limits: { timeoutMs: 20_000 },
      network: { mode: "none" },
      baseEnv: {
        PATH: process.env.PATH,
        HOME: worktree,
        GIT_CONFIG_COUNT: "4",
        GIT_CONFIG_KEY_0: "credential.interactive",
        GIT_CONFIG_VALUE_0: "false",
        GIT_CONFIG_KEY_1: "http.https://github.com/.extraheader",
        GIT_CONFIG_VALUE_1: header,
        GIT_CONFIG_KEY_2: "core.quotepath",
        GIT_CONFIG_VALUE_2: "off",
        GIT_CONFIG_KEY_3: "credential.helper",
        GIT_CONFIG_VALUE_3: "store",
      },
    });
    try {
      for (const argv of [
        ["git", "status", "--short", "--branch"],
        ["git", "branch", "--show-current"],
        ["git", "log", "--oneline", "-n", "1"],
      ]) {
        const r = await sb.run(argv);
        expect(`${argv.join(" ")}: ${r.stderr}`).not.toContain("missing config key");
        if (argv[1] !== "log") expect(r.code, `${argv.join(" ")}: ${r.stderr}`).toBe(0);
      }
      const env = sb.envFor();
      // The entries without a credential stay, renumbered so the count matches the keys.
      expect(env.GIT_CONFIG_COUNT).toBe("2");
      expect([env.GIT_CONFIG_KEY_0, env.GIT_CONFIG_VALUE_0]).toEqual([
        "credential.interactive",
        "false",
      ]);
      expect([env.GIT_CONFIG_KEY_1, env.GIT_CONFIG_VALUE_1]).toEqual(["core.quotepath", "off"]);
      expect(env.GIT_CONFIG_KEY_2).toBeUndefined();
      expect(env.GIT_CONFIG_VALUE_2).toBeUndefined();
      expect(env.GIT_CONFIG_VALUE_3).toBeUndefined();
      expect(JSON.stringify(env)).not.toContain("AUTHORIZATION");
    } finally {
      await sb.destroy();
    }
  });

  it("drops a git config entry whose KEY carries a credential (url.<https://TOKEN@host/>.insteadOf), as well as one whose value does", async () => {
    // Review of the GIT_CONFIG fix (2026-11-02): the entries were checked by value only, and the
    // key only against a list of words, so `url.https://<token>@github.com/.insteadOf` (the usual
    // way to put a token into git's config) reached the specialist's environment, where the
    // model reads it with `env` or `git config -l`. Before that fix every key was dropped.
    const init = await run(["git", "init", "-q", worktree]);
    expect(init.code).toBe(0);
    const ghToken = `ghp_${"a1b2c3d4e5".repeat(4).slice(0, 36)}`;
    const sb = await ProcessSandbox.create({
      worktree,
      limits: { timeoutMs: 20_000 },
      network: { mode: "none" },
      baseEnv: {
        PATH: process.env.PATH,
        HOME: worktree,
        GIT_CONFIG_COUNT: "6",
        GIT_CONFIG_KEY_0: `url.https://${ghToken}@github.com/.insteadOf`,
        GIT_CONFIG_VALUE_0: "https://github.com/",
        GIT_CONFIG_KEY_1: "url.https://user:s3cretpass@example.com/.insteadOf",
        GIT_CONFIG_VALUE_1: "https://example.com/",
        GIT_CONFIG_KEY_2: "core.quotepath",
        GIT_CONFIG_VALUE_2: "off",
        // A token with no known shape, as the user part of a URL, in a key and in a value.
        GIT_CONFIG_KEY_3: "url.https://plainsecretvalue42@git.example.com/.pushInsteadOf",
        GIT_CONFIG_VALUE_3: "https://git.example.com/",
        GIT_CONFIG_KEY_4: "remote.origin.url",
        GIT_CONFIG_VALUE_4: "https://othersecretvalue42@git.example.com/o/r.git",
        GIT_CONFIG_KEY_5: "init.defaultBranch",
        GIT_CONFIG_VALUE_5: "main",
      },
    });
    try {
      const env = sb.envFor();
      expect(env.GIT_CONFIG_COUNT).toBe("2");
      expect([env.GIT_CONFIG_KEY_0, env.GIT_CONFIG_VALUE_0]).toEqual(["core.quotepath", "off"]);
      expect([env.GIT_CONFIG_KEY_1, env.GIT_CONFIG_VALUE_1]).toEqual([
        "init.defaultBranch",
        "main",
      ]);
      expect(env.GIT_CONFIG_KEY_2).toBeUndefined();
      const all = JSON.stringify(env);
      for (const secret of [ghToken, "s3cretpass", "plainsecretvalue42", "othersecretvalue42"])
        expect(all, secret).not.toContain(secret);
      // What the model would read with git itself: the kept entries, no credential.
      const listed = await sb.run(["git", "config", "-l"]);
      expect(listed.code, listed.stderr).toBe(0);
      expect(listed.stdout).toContain("core.quotepath=off");
      for (const secret of [ghToken, "s3cretpass", "plainsecretvalue42", "othersecretvalue42"])
        expect(listed.stdout, secret).not.toContain(secret);
    } finally {
      await sb.destroy();
    }
  });

  it("pins cwd inside the worktree and refuses escapes", async () => {
    await mkdir(join(worktree, "sub"));
    const sb = await ProcessSandbox.create({
      worktree,
      limits: { timeoutMs: 20_000 },
      network: { mode: "none" },
    });
    try {
      const root = await sb.run([NODE, "-p", "process.cwd()"]);
      expect(await realpath(root.stdout.trim())).toBe(worktree);
      const sub = await sb.run([NODE, "-p", "process.cwd()"], { cwd: "sub" });
      expect(await realpath(sub.stdout.trim())).toBe(join(worktree, "sub"));
      for (const bad of ["..", "../x", "/", "sub/../.."]) {
        let err: unknown;
        try {
          await sb.run([NODE, "-p", "1"], { cwd: bad });
        } catch (e) {
          err = e;
        }
        expect(isForerunnerError(err, "path_not_allowed"), bad).toBe(true);
      }
      await expect(sb.run([NODE, "-p", "1"], { cwd: "missing" })).rejects.toMatchObject({
        code: "not_found",
      });
    } finally {
      await sb.destroy();
    }
  });

  it("enforces the wall-clock timeout and the output cap, and reports non-zero exits as results", async () => {
    const sb = await ProcessSandbox.create({
      worktree,
      limits: { timeoutMs: 60_000 },
      network: { mode: "none" },
    });
    try {
      const t0 = performance.now();
      const r = await sb.run([NODE, "-e", "setTimeout(() => {}, 30000)"], { timeoutMs: 400 });
      expect(r.timedOut).toBe(true);
      expect(performance.now() - t0).toBeLessThan(10_000);

      const big = await sb.run([NODE, "-e", "process.stdout.write('x'.repeat(200000))"], {
        maxOutputBytes: 1024,
      });
      expect(big.truncated).toBe(true);
      expect(big.stdout.length).toBeLessThanOrEqual(1024);

      const fail = await sb.run([NODE, "-e", "process.exit(3)"]);
      expect(fail.code).toBe(3);
    } finally {
      await sb.destroy();
    }
  });

  it("network none denies every proxied request (deny-all egress proxy)", async () => {
    const decisions: { host: string; allowed: boolean }[] = [];
    const sb = await ProcessSandbox.create({
      worktree,
      limits: { timeoutMs: 20_000 },
      network: { mode: "none" },
      egress: { onDecision: (d) => decisions.push({ host: d.host, allowed: d.allowed }) },
    });
    try {
      const script = [
        "const u = new URL(process.env.HTTP_PROXY);",
        "const auth = 'Basic ' + Buffer.from(decodeURIComponent(u.username) + ':' + decodeURIComponent(u.password)).toString('base64');",
        "require('http').request({ host: u.hostname, port: u.port, path: 'http://example.com/', headers: { 'proxy-authorization': auth } }, (res) => { console.log(String(res.statusCode)); process.exit(0); }).on('error', (e) => { console.error(e.message); process.exit(2); }).end();",
      ].join("\n");
      const r = await sb.run([NODE, "-e", script]);
      expect(r.stdout.trim()).toBe("403");
      expect(decisions).toEqual([{ host: "example.com", allowed: false }]);
    } finally {
      await sb.destroy();
    }
  });

  it("writes files with LF endings inside the worktree and refuses escapes", async () => {
    const sb = await ProcessSandbox.create({
      worktree,
      limits: { timeoutMs: 20_000 },
      network: { mode: "none" },
    });
    try {
      await sb.writeFile("a/b.txt", "x\r\ny\r\n");
      expect(await sb.readFile("a/b.txt")).toBe("x\ny\n");
      expect(await sb.exists("a")).toBe(true);
      await expect(sb.writeFile("../b.txt", "x")).rejects.toMatchObject({
        code: "path_not_allowed",
      });
    } finally {
      await sb.destroy();
    }
    await expect(sb.run([NODE, "-p", "1"])).rejects.toMatchObject({ code: "unavailable" });
  });

  it("refuses file access and cwd through a symlink that leaves the worktree", async () => {
    const outside = await realpath(await mkdtemp(join(tmpdir(), "fr-psb-out-")));
    try {
      await writeFile(join(outside, "secret.txt"), "HOST SECRET");
      await mkdir(join(worktree, "inner"));
      const dirType = process.platform === "win32" ? "junction" : "dir";
      let linked = true;
      try {
        await symlink(outside, join(worktree, "link"), dirType);
        await symlink(join(worktree, "inner"), join(worktree, "stay"), dirType);
      } catch {
        linked = false;
      }
      if (!linked) return;
      const sb = await ProcessSandbox.create({
        worktree,
        limits: { timeoutMs: 20_000 },
        network: { mode: "none" },
      });
      try {
        await expect(sb.readFile("link/secret.txt")).rejects.toMatchObject({
          code: "path_not_allowed",
        });
        await expect(sb.writeFile("link/pwned.txt", "x")).rejects.toMatchObject({
          code: "path_not_allowed",
        });
        await expect(sb.exists("link/secret.txt")).rejects.toMatchObject({
          code: "path_not_allowed",
        });
        await expect(sb.run([NODE, "-p", "1"], { cwd: "link" })).rejects.toMatchObject({
          code: "path_not_allowed",
        });
        // A link that stays inside is followed and the real directory is used.
        const r = await sb.run([NODE, "-p", "process.cwd()"], { cwd: "stay" });
        expect(await realpath(r.stdout.trim())).toBe(join(worktree, "inner"));
        await sb.writeFile("stay/ok.txt", "inside");
        expect(await readFile(join(worktree, "inner", "ok.txt"), "utf8")).toBe("inside");
      } finally {
        await sb.destroy();
      }
      expect(await readFile(join(outside, "secret.txt"), "utf8")).toBe("HOST SECRET");
      await expect(readFile(join(outside, "pwned.txt"))).rejects.toThrow();
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
  });
});

/**
 * w8-l4-leftovers-chat, wave 8 (L4i-left-52): the Claude Code drivers' allow-list is theirs
 * only; the project's checks in the process sandbox still see their toolchain (scrubEnv alone).
 */
describe("w8-l4-leftovers-chat, wave 8: a project check in the process sandbox keeps its toolchain (L4i-left-52)", () => {
  it("JAVA_HOME and PATH reach a command run in the process sandbox", async () => {
    const worktree = await realpath(await mkdtemp(join(tmpdir(), "fr-psb-w8c-")));
    const sb = await ProcessSandbox.create({
      worktree,
      limits: { timeoutMs: 20_000 },
      network: { mode: "none" },
      baseEnv: { PATH: process.env.PATH, JAVA_HOME: "/opt/jdk", CLAUDE_FOO: "1" },
    });
    try {
      const r = await sb.run([NODE, "-e", "console.log(JSON.stringify(process.env))"]);
      expect(r.code).toBe(0);
      const env = JSON.parse(r.stdout) as Record<string, string>;
      expect(env.JAVA_HOME).toBe("/opt/jdk");
      expect(env.PATH).toBe(process.env.PATH);
    } finally {
      await sb.destroy();
      await rm(worktree, { recursive: true, force: true });
    }
  });
});
