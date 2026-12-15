/**
 * Git over HTTPS uses exactly the token GitOps was given (live failure on Windows, 2026-10-26:
 * the REST API accepted a fine-grained PAT, every clone answered "remote: invalid credentials").
 *
 * A real `git http-backend` behind a small Node server that, like GitHub's git endpoint, accepts
 * only `Authorization: Basic <user>:<token>` with a non-empty user and the right token, and
 * answers anything else (a `bearer` header, a stale password) with 401 "invalid credentials".
 * The human's git config is simulated through GIT_CONFIG_GLOBAL: a credential helper that would
 * offer a stale credential (and records being asked) and a stale global `http.extraheader`.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, type RunOptions, run } from "@forerunner/platform";
import { locateHttpBackend } from "@forerunner/testenv";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type GitAuth, GitOps, gitAuthFor } from "../src/githost/git.ts";

const httpBackend = await locateHttpBackend();
const skipReason = httpBackend ? false : "git http-backend not found next to git --exec-path";
// Git LFS ships with Git for Windows and is on CI's Linux runners; a machine without it skips
// the LFS case and says why in its name.
const lfsVersion = await run(["git", "lfs", "version"], { allowFailure: true }).catch(() => null);
const lfsSkip = lfsVersion?.code === 0 ? false : "git-lfs is not installed";

const TOKEN = "github_pat_11TESTONLY0abcdefghijklmnop_qrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ012345"; // not-a-secret
const STALE = "stale-cached-password"; // not-a-secret
const identity = { name: "Forerunner", email: "agent@example.test" };

function accepted(header: string | undefined): boolean {
  // Exactly one Basic credential: two headers joined with " | " never match.
  const m = /^basic ([A-Za-z0-9+/=]+)$/i.exec(header ?? "");
  if (!m) return false;
  const decoded = Buffer.from(m[1] ?? "", "base64").toString("utf8");
  const colon = decoded.indexOf(":");
  return colon > 0 && decoded.slice(colon + 1) === TOKEN;
}

/** Run one request through `git http-backend` (CGI) and copy its answer back. */
function backend(projectRoot: string, req: IncomingMessage, res: ServerResponse): void {
  const url = new URL(req.url ?? "/", "http://localhost");
  const child = spawn("git", ["http-backend"], {
    env: {
      ...process.env,
      GIT_PROJECT_ROOT: projectRoot,
      GIT_HTTP_EXPORT_ALL: "1",
      PATH_INFO: decodeURIComponent(url.pathname),
      QUERY_STRING: url.search.replace(/^\?/, ""),
      REQUEST_METHOD: req.method ?? "GET",
      CONTENT_TYPE: req.headers["content-type"] ?? "",
      HTTP_CONTENT_ENCODING: req.headers["content-encoding"] ?? "",
      HTTP_GIT_PROTOCOL: String(req.headers["git-protocol"] ?? ""),
      REMOTE_USER: "agent",
      REMOTE_ADDR: "127.0.0.1",
    },
    stdio: ["pipe", "pipe", "inherit"],
  });
  req.pipe(child.stdin);
  const chunks: Buffer[] = [];
  child.stdout.on("data", (c: Buffer) => chunks.push(c));
  child.on("close", () => {
    const out = Buffer.concat(chunks);
    const end = out.indexOf("\r\n\r\n");
    const head = out.subarray(0, end).toString("utf8");
    let status = 200;
    const headers: Record<string, string> = {};
    for (const line of head.split("\r\n")) {
      const i = line.indexOf(":");
      if (i <= 0) continue;
      const name = line.slice(0, i).trim();
      const value = line.slice(i + 1).trim();
      if (name.toLowerCase() === "status") status = Number.parseInt(value, 10);
      else headers[name] = value;
    }
    res.writeHead(status, headers);
    res.end(out.subarray(end + 4));
  });
}

/**
 * GitHub's Git LFS batch answer for a download: each object with a link to its own address
 * (`/lfs-store/<oid>`), already granted ("authenticated"), as GitHub's storage links are.
 */
function lfsBatchAnswer(base: string, body: string): string {
  const asked = JSON.parse(body) as { objects?: { oid: string; size: number }[] };
  return JSON.stringify({
    transfer: "basic",
    objects: (asked.objects ?? []).map((o) => ({
      oid: o.oid,
      size: o.size,
      authenticated: true,
      actions: { download: { href: `${base}/lfs-store/${o.oid}`, expires_in: 3600 } },
    })),
  });
}

// The reason is part of the suite name so a skipped run says why in the reporter.
const suite = `GitOps over HTTP with a token${skipReason ? ` (skipped: ${skipReason})` : ""}`;

describe.skipIf(skipReason)(suite, { timeout: 120_000 }, () => {
  let root: string;
  let server: Server;
  let base: string;
  let helperLog: string;
  let globalConfig: string;
  const seen: (string | undefined)[] = [];
  /** The Authorization header of each Git LFS batch request (the one the token must reach). */
  const lfsBatch: (string | undefined)[] = [];
  /** The Git LFS objects the stand-in serves, by sha256 (as GitHub's storage does). */
  const lfsObjects = new Map<string, Buffer>();

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), "fr-git-auth-"));
    const projects = join(root, "srv");
    const bare = join(projects, "acme", "service.git");
    await run(["git", "init", "--bare", "-q", "-b", "main", bare]);
    // Seed main from a scratch clone over the filesystem.
    const seed = join(root, "seed");
    const g = new GitOps({ cwd: seed, identity });
    await g.clone(bare);
    writeFileSync(join(seed, "README.md"), "# seed\n");
    await g.commitAll("seed");
    await g.push("main");

    server = createServer((req, res) => {
      // Every Authorization header as sent (Node keeps only the first in req.headers).
      const all: string[] = [];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        if (req.rawHeaders[i]?.toLowerCase() === "authorization")
          all.push(req.rawHeaders[i + 1] ?? "");
      }
      const one = all.length === 1 ? all[0] : all.length === 0 ? undefined : all.join(" | ");
      const path = new URL(req.url ?? "/", "http://localhost").pathname;
      // An LFS object's own address, which the batch answer hands out with its own grant (as
      // GitHub's storage links do): no token needed or checked.
      const object = /^\/lfs-store\/([0-9a-f]{64})$/.exec(path)?.[1];
      if (object) {
        const body = lfsObjects.get(object);
        res.writeHead(body ? 200 : 404, { "Content-Type": "application/octet-stream" });
        res.end(body ?? "");
        return;
      }
      if (path.endsWith("/info/lfs/objects/batch")) lfsBatch.push(one);
      seen.push(one);
      if (!accepted(one)) {
        res.writeHead(401, {
          "WWW-Authenticate": 'Basic realm="GitHub"',
          "Content-Type": "text/plain",
        });
        res.end("invalid credentials");
        return;
      }
      if (path.endsWith("/info/lfs/objects/batch")) {
        lfsAnswer(req, res);
        return;
      }
      backend(projects, req, res);
    });
    /** Answer an LFS batch request (the token was checked above, as for git's own requests). */
    const lfsAnswer = (req: IncomingMessage, res: ServerResponse) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        res.writeHead(200, { "Content-Type": "application/vnd.git-lfs+json" });
        res.end(lfsBatchAnswer(base, Buffer.concat(chunks).toString("utf8")));
      });
    };
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    // The human's own git config: a helper with a stale credential, and a stale header.
    helperLog = join(root, "helper-called.log");
    const logPath = helperLog.replace(/\\/g, "/");
    // A stale header at every level git's urlmatch knows: unscoped, the origin, a parent path,
    // and the repository URL with and without a trailing slash. A more specific entry beats a
    // less specific one, so ours has to sit at (and reset) the most specific level.
    const header = (who: string) =>
      `AUTHORIZATION: basic ${Buffer.from(`${who}:${STALE}`).toString("base64")}`;
    globalConfig = join(root, "human.gitconfig");
    writeFileSync(
      globalConfig,
      [
        "[credential]",
        `\thelper = "!f() { echo \\"$1\\" >> '${logPath}'; echo username=someone; echo password=${STALE}; }; f"`,
        "[http]",
        `\textraheader = ${header("global")}`,
        `[http "${base}/"]`,
        `\textraheader = ${header("origin")}`,
        `[http "${base}/acme/"]`,
        `\textraheader = ${header("parent")}`,
        `[http "${base}/acme/service.git"]`,
        `\textraheader = ${header("repo")}`,
        `[http "${base}/acme/service.git/"]`,
        `\textraheader = ${header("repo-slash")}`,
        "",
      ].join("\n"),
    );
  });

  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  /** The platform runner with the simulated human config in place. */
  const asHuman = (argv: readonly string[], opts: RunOptions = {}) =>
    run(argv, { ...opts, env: { ...opts.env, GIT_CONFIG_GLOBAL: globalConfig } });

  it("clones, fetches and pushes with exactly our token, never asking a credential helper", async () => {
    // The simulated human config really is in effect for git run this way.
    const probe = await asHuman(["git", "config", "--global", "--get", "credential.helper"]);
    expect(probe.stdout).toContain("password=");

    // Without an origin, and with the one every caller now passes (gitAuthFor).
    const variants: GitAuth[] = [
      { token: TOKEN },
      gitAuthFor(TOKEN, `${base}/acme/service.git`) ?? {},
    ];
    for (const auth of variants) {
      const origin = auth.origin;
      seen.length = 0;
      const cwd = join(root, `clone-${origin ? "scoped" : "global"}`);
      const g = new GitOps({ cwd, identity, auth, runner: asHuman });
      await g.clone(`${base}/acme/service.git`);
      expect(existsSync(join(cwd, "README.md"))).toBe(true);
      await g.createBranch(`forerunner/${origin ? "scoped" : "global"}`);
      writeFileSync(join(cwd, "x.txt"), "x\n");
      await g.commitAll("add x");
      await g.push(`forerunner/${origin ? "scoped" : "global"}`);
      await g.fetch();
      // Every request carried our token and nothing else; the stale header was never sent.
      expect(seen.length).toBeGreaterThan(0);
      for (const h of seen) expect(accepted(h)).toBe(true);
    }
    expect(existsSync(helperLog)).toBe(false);
  });

  it("fails cleanly on a wrong token: no helper asked, no stale credential, token redacted", async () => {
    seen.length = 0;
    const wrong = "github_pat_11WRONGTOKEN0zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz"; // not-a-secret
    const g = new GitOps({
      cwd: join(root, "clone-wrong"),
      identity,
      auth: { token: wrong, origin: base },
      runner: asHuman,
      timeoutMs: 60_000,
    });
    const err = await g.clone(`${base}/acme/service.git`).then(
      () => null,
      (e: unknown) => e as Error,
    );
    expect(err).not.toBeNull();
    expect(err?.message).toMatch(/clone failed/);
    expect(err?.message).not.toContain(wrong);
    expect(existsSync(helperLog) ? readFileSync(helperLog, "utf8") : "").toBe("");
    // Only the wrong token was offered: no stale header, no helper credential.
    expect(seen.length).toBeGreaterThan(0);
    for (const h of seen) {
      expect(h).toBe(`basic ${Buffer.from(`x-access-token:${wrong}`).toString("base64")}`);
    }
  });

  it("names the missing token for a private clone without one, never asking a helper", async () => {
    seen.length = 0;
    const g = new GitOps({ cwd: join(root, "clone-tokenless"), identity, runner: asHuman });
    await expect(g.clone(`${base}/acme/service.git`)).rejects.toMatchObject({
      code: "provider_auth",
      message: expect.stringContaining(`no token configured for ${base}`),
    });
    expect(existsSync(helperLog) ? readFileSync(helperLog, "utf8") : "").toBe("");
  });
  // U-110 fixup: every clone is made without a checkout and the files are written afterwards
  // (`GitOps.clone`). Git LFS's smudge filter fetches a large file's content during that
  // checkout, from the repository's LFS address, which needs the token as git's own requests
  // do; with the credential helpers emptied, the token header is its only way to get it. Git for
  // Windows turns the filter on for every person; this case turns it on through the person's
  // own config (this machine's system config may say `--skip`, which a global entry overrides).
  it.skipIf(lfsSkip)(
    `clones a private repository whose files are in Git LFS: the checkout carries our token${lfsSkip ? ` (skipped: ${lfsSkip})` : ""}`,
    async () => {
      const content = Buffer.from("hello from LFS\n");
      const oid = createHash("sha256").update(content).digest("hex");
      lfsObjects.set(oid, content);
      const bare = join(root, "srv", "acme", "assets.git");
      await run(["git", "init", "--bare", "-q", "-b", "main", bare]);
      const seed = join(root, "seed-assets");
      // git-lfs puts its pre-push hook in the seed at the first `git add` and would upload an
      // object the seed does not hold; the stand-in already serves it, so that push skips it.
      const g = new GitOps({
        cwd: seed,
        identity,
        runner: (argv, opts = {}) =>
          run(argv, { ...opts, env: { ...opts.env, GIT_LFS_SKIP_PUSH: "1" } }),
      });
      await g.clone(bare);
      // The pointer git-lfs commits in place of the file, and the attribute that names it.
      writeFileSync(
        join(seed, "logo.bin"),
        `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${content.length}\n`,
      );
      await g.commitAll("the pointer");
      writeFileSync(join(seed, ".gitattributes"), "*.bin filter=lfs diff=lfs merge=lfs -text\n");
      await g.commitAll("the attribute");
      await g.push("main");

      const lfsConfig = join(root, "human-lfs.gitconfig");
      writeFileSync(
        lfsConfig,
        [
          '[filter "lfs"]',
          "\tclean = git-lfs clean -- %f",
          "\tsmudge = git-lfs smudge -- %f",
          "\tprocess = git-lfs filter-process",
          "\trequired = true",
          "",
        ].join("\n"),
      );
      const withLfs = (argv: readonly string[], opts: RunOptions = {}) =>
        run(argv, {
          ...opts,
          env: { ...opts.env, GIT_CONFIG_GLOBAL: lfsConfig, GIT_LFS_SKIP_SMUDGE: "0" },
        });
      // The filter really is on for git run this way.
      const probe = await withLfs(["git", "config", "--get", "filter.lfs.process"], { cwd: seed });
      expect(probe.stdout.trim()).toBe("git-lfs filter-process");

      const auths: GitAuth[] = [
        { token: TOKEN },
        gitAuthFor(TOKEN, `${base}/acme/assets.git`) ?? {},
      ];
      // Review of U-110 (round 2): git-lfs chose at random between two config keys for the
      // repository's address, one of which had no token, and about one checkout in five failed
      // ("Git credentials for ... not found", "smudge filter lfs failed"). One clone passed or
      // failed by chance, so each variant clones 20 times and every clone must check out.
      const failed: string[] = [];
      const notOurs: string[] = [];
      for (const auth of auths) {
        const variant = auth.origin ? "scoped" : "global";
        for (let i = 0; i < 20; i++) {
          lfsBatch.length = 0;
          seen.length = 0;
          const cwd = join(root, `clone-lfs-${variant}-${i}`);
          const clone = new GitOps({ cwd, identity, auth, runner: withLfs });
          try {
            await clone.clone(`${base}/acme/assets.git`);
          } catch (e) {
            failed.push(`${variant} ${i}: ${(e as Error).message.slice(-300)}`);
            continue;
          }
          // The file's content, not its pointer, fetched with our token. Every request, git's and
          // the LFS batch (`seen` holds both), carries exactly our token: none goes without it,
          // and no other credential is ever sent.
          expect(readFileSync(join(cwd, "logo.bin"), "utf8")).toBe(content.toString("utf8"));
          expect(lfsBatch.length, "the LFS batch was asked").toBeGreaterThan(0);
          const wrong = seen.filter((h) => !accepted(h));
          if (wrong.length) notOurs.push(`${variant} ${i}: ${wrong.length} of ${seen.length}`);
        }
      }
      expect(failed, `${failed.length} of 40 LFS clones failed`).toEqual([]);
      expect(notOurs, `requests without exactly our token in ${notOurs.length} clones`).toEqual([]);
    },
  );

  // Review of U-110 (round 2), the cause behind the case above: git-lfs reads the config git
  // gives it (`git config --includes -l`, our GIT_CONFIG_* entries included) and takes the
  // values of ONE `http.<url>.extraheader` key, the one that matches the request best. It counts
  // `<repo>` and `<repo>/` as equally good and picks either, and it sends every non-empty value
  // of the key it picked (an empty value resets nothing for git-lfs). So every key at the
  // repository's address must carry exactly our header. Before: the address without its slash
  // held only an empty reset, and git-lfs sent no token when it picked that one.
  // It needs no git-lfs: it reads the config any checkout of ours hands the smudge filter.
  it("gives git-lfs our token on every key for the repository's address, and only ours", async () => {
    const repo = `${base}/acme/service.git`;
    const batchUrl = `${repo}/info/lfs/objects/batch`;
    const ours = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${TOKEN}`).toString("base64")}`;
    const noHeaders = join(root, "no-headers.gitconfig");
    writeFileSync(noHeaders, "");
    for (const auth of [{ token: TOKEN }, gitAuthFor(TOKEN, repo) ?? {}] as GitAuth[]) {
      const variant = auth.origin ? "scoped" : "global";
      const cwd = join(root, `clone-lfs-config-${variant}`);
      let checkoutEnv: NodeJS.ProcessEnv | undefined;
      const recording = (argv: readonly string[], opts: RunOptions = {}) => {
        const env = { ...opts.env, GIT_CONFIG_GLOBAL: noHeaders };
        if (argv.includes("reset")) checkoutEnv = env;
        return run(argv, { ...opts, env });
      };
      await new GitOps({ cwd, identity, auth, runner: recording }).clone(repo);
      expect(checkoutEnv, "the checkout ran").toBeDefined();
      // What git-lfs reads during that checkout, from the folder the checkout ran in.
      const listed = await run(["git", "config", "--includes", "-l", "-z"], {
        cwd,
        env: checkoutEnv,
      });
      const values = new Map<string, string[]>();
      for (const entry of listed.stdout.split("\0")) {
        const nl = entry.indexOf("\n");
        const key = nl < 0 ? entry : entry.slice(0, nl);
        const m = /^http\.(.+)\.extraheader$/i.exec(key);
        if (!m) continue;
        const at = (m[1] ?? "").replace(/\/+$/, "");
        // Keys at the repository's address or deeper that still match the LFS request.
        if (at !== repo && !(at.startsWith(`${repo}/`) && batchUrl.startsWith(`${at}/`))) continue;
        values.set(key, [...(values.get(key) ?? []), nl < 0 ? "" : entry.slice(nl + 1)]);
      }
      expect(values.size, `${variant}: a key at ${repo}`).toBeGreaterThan(0);
      for (const [key, all] of values) {
        expect(
          all.filter((v) => v !== ""),
          `${variant}: what git-lfs sends if it picks ${key}`,
        ).toEqual([ours]);
      }
    }
  });
});
