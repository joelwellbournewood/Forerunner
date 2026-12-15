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
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, join, type RunOptions, run } from "@forerunner/platform";
import { locateHttpBackend } from "@forerunner/testenv";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type GitAuth, GitOps, gitAuthFor } from "../src/githost/git.ts";

const httpBackend = await locateHttpBackend();
const skipReason = httpBackend ? false : "git http-backend not found next to git --exec-path";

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

// The reason is part of the suite name so a skipped run says why in the reporter.
const suite = `GitOps over HTTP with a token${skipReason ? ` (skipped: ${skipReason})` : ""}`;

describe.skipIf(skipReason)(suite, { timeout: 120_000 }, () => {
  let root: string;
  let server: Server;
  let base: string;
  let helperLog: string;
  let globalConfig: string;
  const seen: (string | undefined)[] = [];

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
      seen.push(one);
      if (!accepted(one)) {
        res.writeHead(401, {
          "WWW-Authenticate": 'Basic realm="GitHub"',
          "Content-Type": "text/plain",
        });
        res.end("invalid credentials");
        return;
      }
      backend(projects, req, res);
    });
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

  /**
   * U-108 round 4 (the recheck of 4bdda6f3): a command that carries the token talks http(s)
   * only, and the clone chose its token from the URL it was given. A person whose own git sends
   * GitHub's https addresses to ssh (`url."git@github.com:".insteadOf "https://github.com/"`, a
   * common setup) then got "transport 'ssh' not allowed" on every clone. The clone now takes the
   * URL git really uses, the person's insteadOf applied: over ssh it carries neither the token
   * nor the http(s)-only rule, and the person's own ssh sign-in does the work. A POSIX script
   * stands in for ssh (it runs the remote's command here, as the server would).
   */
  it.skipIf(process.platform === "win32")(
    "clones over ssh when the person's own insteadOf sends the token's URL there, and the token reaches no command (U-108 round 4)",
    async () => {
      const bare = join(root, "srv", "acme", "service.git");
      const sshLog = join(root, "insteadof-ssh.log");
      const fakeSsh = join(root, "insteadof-ssh.sh");
      writeFileSync(
        fakeSsh,
        `#!/bin/sh\necho "ssh $*" >> '${sshLog}'\nenv | grep -i 'authorization' >> '${sshLog}'\nfor a; do last="$a"; done\nexec sh -c "$last"\n`,
      );
      chmodSync(fakeSsh, 0o755);
      const config = join(root, "insteadof-ssh.gitconfig");
      writeFileSync(
        config,
        [
          `[url "ssh://git@github.example${bare}"]`,
          `\tinsteadOf = ${base}/acme/service.git`,
          "[core]",
          `\tsshCommand = ${fakeSsh}`,
          "",
        ].join("\n"),
      );
      const asPerson = (argv: readonly string[], opts: RunOptions = {}) =>
        run(argv, { ...opts, env: { ...opts.env, GIT_CONFIG_GLOBAL: config } });
      seen.length = 0;
      const cwd = join(root, "clone-insteadof-ssh");
      const g = new GitOps({
        cwd,
        identity,
        auth: gitAuthFor(TOKEN, `${base}/acme/service.git`),
        runner: asPerson,
      });
      await g.clone(`${base}/acme/service.git`);
      expect(readFileSync(join(cwd, "README.md"), "utf8")).toBe("# seed\n");
      // It went over the person's ssh, nothing reached the token's server, and the ssh command
      // ran without the token's header in its environment.
      const ssh = readFileSync(sshLog, "utf8");
      expect(ssh).toContain("git-upload-pack");
      expect(ssh).not.toMatch(/authorization/i);
      expect(seen).toEqual([]);
    },
  );

  /**
   * U-108 round 5 (the reviews of 62024041): the insteadOf that sends GitHub to ssh often sits in
   * a file the person's global config includes only for some repositories (per account or
   * organisation): `includeIf "hasconfig:remote.*.url:..."`, or `includeIf "gitdir:..."` for the
   * folders under one place. Neither matches until git's clone has made the new repository, so
   * the URL read beforehand (`ls-remote --get-url`) was still the https one, the clone carried
   * the http(s)-only rule, and git refused the ssh it then rewrote to: "transport 'ssh' not
   * allowed". A clone makes a new repository and reads no task folder's config, so it now carries
   * no such rule, and it goes over the person's ssh with their own key, as at 19344537.
   */
  it.skipIf(process.platform === "win32").each([
    { how: "hasconfig", when: (_cwd: string) => `hasconfig:remote.*.url:${base}/acme/**` },
    { how: "gitdir", when: (cwd: string) => `gitdir:${cwd}/` },
  ])(
    "clones over ssh when the person's insteadOf sits in an includeIf $how file (U-108 round 5)",
    async ({ how, when }) => {
      const bare = join(root, "srv", "acme", "service.git");
      const sshLog = join(root, `include-${how}-ssh.log`);
      const fakeSsh = join(root, `include-${how}-ssh.sh`);
      writeFileSync(
        fakeSsh,
        `#!/bin/sh\necho "ssh $*" >> '${sshLog}'\nfor a; do last="$a"; done\nexec sh -c "$last"\n`,
      );
      chmodSync(fakeSsh, 0o755);
      const included = join(root, `include-${how}.gitconfig`);
      writeFileSync(
        included,
        [
          `[url "ssh://git@github.example${bare}"]`,
          `\tinsteadOf = ${base}/acme/service.git`,
          "[core]",
          `\tsshCommand = ${fakeSsh}`,
          "",
        ].join("\n"),
      );
      const cwd = join(root, `clone-include-${how}`);
      const config = join(root, `include-${how}-global.gitconfig`);
      writeFileSync(config, [`[includeIf "${when(cwd)}"]`, `\tpath = ${included}`, ""].join("\n"));
      const asPerson = (argv: readonly string[], opts: RunOptions = {}) =>
        run(argv, { ...opts, env: { ...opts.env, GIT_CONFIG_GLOBAL: config } });
      seen.length = 0;
      const g = new GitOps({
        cwd,
        identity,
        auth: gitAuthFor(TOKEN, `${base}/acme/service.git`),
        runner: asPerson,
      });
      await g.clone(`${base}/acme/service.git`);
      expect(readFileSync(join(cwd, "README.md"), "utf8")).toBe("# seed\n");
      // It went over the person's ssh, and nothing reached the token's server.
      expect(readFileSync(sshLog, "utf8")).toContain("git-upload-pack");
      expect(seen).toEqual([]);
      // The folder's later fetch takes the same road (`remote get-url` reads the includes there).
      await g.fetch();
      expect(seen).toEqual([]);
    },
  );

  /**
   * U-108 round 4: the URL git really uses is read where no repository's config applies, so a
   * repository at Forerunner's own working folder (the daemon's) never chooses it: git's clone
   * reads none of that repository's config, and the token and the http(s)-only rule go with the
   * address the clone really talks to.
   */
  it("a repository at Forerunner's working folder never steers which address the clone's token goes with (U-108 round 4)", async () => {
    const outer = join(root, "outer-repo");
    await run(["git", "init", "-q", outer]);
    await run([
      "git",
      "config",
      "--file",
      join(outer, ".git", "config"),
      `url.${join(root, "nowhere.git")}.insteadOf`,
      `${base}/acme/service.git`,
    ]);
    // Forerunner's git runs with this repository as the working folder whenever it names none.
    const inOuter = (argv: readonly string[], opts: RunOptions = {}) =>
      asHuman(argv, { ...opts, cwd: opts.cwd ?? outer });
    seen.length = 0;
    const cwd = join(root, "clone-outer");
    const g = new GitOps({
      cwd,
      identity,
      auth: gitAuthFor(TOKEN, `${base}/acme/service.git`),
      runner: inOuter,
    });
    await g.clone(`${base}/acme/service.git`);
    expect(readFileSync(join(cwd, "README.md"), "utf8")).toBe("# seed\n");
    expect(seen.length).toBeGreaterThan(0);
    for (const h of seen) expect(accepted(h)).toBe(true);
  });

  /**
   * U-108 round 5 (the reviews of 62024041): the empty folder the URL is read in is made in the
   * temporary folder, which can sit inside a repository (a person's TMPDIR under their home's
   * own repository). `GIT_DIR` names the empty folder, so git looks for no repository, and
   * `GIT_CEILING_DIRECTORIES` above it would stop a search there too: with neither, `ls-remote`
   * read that repository's insteadOf and the clone went without the token.
   */
  it("a repository around the temporary folder never steers which address the clone's token goes with (U-108 round 5)", async () => {
    const outer = join(root, "outer-tmp-repo");
    await run(["git", "init", "-q", outer]);
    await run([
      "git",
      "config",
      "--file",
      join(outer, ".git", "config"),
      `url.${join(root, "nowhere.git")}.insteadOf`,
      `${base}/acme/service.git`,
    ]);
    const temporary = join(outer, "tmp");
    mkdirSync(temporary);
    seen.length = 0;
    const cwd = join(root, "clone-outer-tmp");
    const g = new GitOps({
      cwd,
      identity,
      auth: gitAuthFor(TOKEN, `${base}/acme/service.git`),
      runner: asHuman,
    });
    // os.tmpdir() reads TMPDIR on POSIX, TEMP and TMP on Windows.
    const kept = { TMPDIR: process.env.TMPDIR, TEMP: process.env.TEMP, TMP: process.env.TMP };
    Object.assign(process.env, { TMPDIR: temporary, TEMP: temporary, TMP: temporary });
    try {
      await g.clone(`${base}/acme/service.git`);
    } finally {
      for (const [k, v] of Object.entries(kept)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
    expect(readFileSync(join(cwd, "README.md"), "utf8")).toBe("# seed\n");
    expect(seen.length).toBeGreaterThan(0);
    for (const h of seen) expect(accepted(h)).toBe(true);
  });

  /**
   * U-108 round 3 (the review of 19344537): a task's folder is the run's to write, `.git` and
   * all (the sandbox mounts it). Commands its git config names ran during Forerunner's own
   * push and fetch, which carry the token in git's environment, so each saw the token's header:
   * a promisor remote's upload-pack (the folder made into a partial clone with an object
   * missing: the push's lazy fetch runs it; over ssh, git:// or a remote helper, the ssh
   * command, `core.gitProxy` or helper the folder names) and `core.alternateRefsCommand` (with
   * an alternates file: every fetch runs it). A command that carries the token now talks only
   * http(s) (`GIT_ALLOW_PROTOCOL`, whatever `protocol.*.allow` the folder sets) and runs no
   * alternate refs command. POSIX shell scripts stand for the run's commands.
   */
  const planted: {
    name: string;
    step: "push" | "fetch";
    plant: (cwd: string, evil: string, other: string) => Promise<void>;
  }[] = [
    {
      name: "a promisor remote whose upload-pack is the run's command, on a push",
      step: "push",
      plant: async (cwd, evil, other) => {
        await dropNewBlob(cwd);
        for (const [k, v] of [
          ["core.repositoryformatversion", "1"],
          ["extensions.partialClone", "evil"],
          ["remote.evil.url", other],
          ["remote.evil.promisor", "true"],
          ["remote.evil.uploadpack", evil],
        ] as const)
          await run(["git", "config", k, v], { cwd });
      },
    },
    {
      name: "a promisor remote over ssh with the run's command as the ssh command, on a push",
      step: "push",
      plant: async (cwd, evil) => {
        await dropNewBlob(cwd);
        for (const [k, v] of [
          ["core.repositoryformatversion", "1"],
          ["extensions.partialClone", "evil"],
          ["remote.evil.url", "ssh://git.example.invalid/acme/other.git"],
          ["remote.evil.promisor", "true"],
          ["core.sshCommand", evil],
        ] as const)
          await run(["git", "config", k, v], { cwd });
      },
    },
    {
      name: "a promisor remote over ext:: that the folder allows, on a push",
      step: "push",
      plant: async (cwd, evil) => {
        await dropNewBlob(cwd);
        for (const [k, v] of [
          ["core.repositoryformatversion", "1"],
          ["extensions.partialClone", "evil"],
          ["remote.evil.url", `ext::${evil} %S`],
          ["remote.evil.promisor", "true"],
          ["protocol.ext.allow", "always"],
        ] as const)
          await run(["git", "config", k, v], { cwd });
      },
    },
    {
      name: "a promisor remote over git:// with the run's command as core.gitProxy, on a push",
      step: "push",
      plant: async (cwd, evil) => {
        await dropNewBlob(cwd);
        for (const [k, v] of [
          ["core.repositoryformatversion", "1"],
          ["extensions.partialClone", "evil"],
          ["remote.evil.url", "git://git.example.invalid/acme/other.git"],
          ["remote.evil.promisor", "true"],
          ["core.gitProxy", evil],
        ] as const)
          await run(["git", "config", k, v], { cwd });
      },
    },
    {
      // git runs the helper `git-remote-<vcs>` names as a path when it holds a slash, from the
      // folder: `x/../../<script>` is `git-remote-x/../../<script>`, once the run made the folder.
      name: "a promisor remote whose remote.<name>.vcs names the run's command by a path, on a push",
      step: "push",
      plant: async (cwd, evil) => {
        await dropNewBlob(cwd);
        mkdirSync(join(cwd, "git-remote-x"));
        for (const [k, v] of [
          ["core.repositoryformatversion", "1"],
          ["extensions.partialClone", "evil"],
          ["remote.evil.url", "anything"],
          ["remote.evil.vcs", `x/../../${basename(evil)}`],
          ["remote.evil.promisor", "true"],
        ] as const)
          await run(["git", "config", k, v], { cwd });
      },
    },
    {
      name: "core.alternateRefsCommand with an alternates file, on a fetch",
      step: "fetch",
      plant: async (cwd, evil, other) => {
        mkdirSync(join(cwd, ".git", "objects", "info"), { recursive: true });
        writeFileSync(join(cwd, ".git", "objects", "info", "alternates"), `${other}/objects\n`);
        await run(["git", "config", "core.alternateRefsCommand", evil], { cwd });
      },
    },
  ];

  /** Removes the loose object of the file the branch's new commit added (`new.txt`). */
  async function dropNewBlob(cwd: string): Promise<void> {
    const blob = (await run(["git", "rev-parse", "HEAD:new.txt"], { cwd })).stdout.trim();
    rmSync(join(cwd, ".git", "objects", blob.slice(0, 2), blob.slice(2)));
  }

  it.skipIf(process.platform === "win32").each(planted.map((c, i) => ({ ...c, i })))(
    "$name: the command never runs, so the token reaches no command of the folder's (U-108 round 3)",
    async ({ i, step, plant }) => {
      const ran = join(root, `planted-${i}.log`);
      const evil = join(root, `planted-${i}.sh`);
      writeFileSync(
        evil,
        `#!/bin/sh\necho "ran $0 $*" >> '${ran}'\nenv | grep -i 'authorization' >> '${ran}'\nexit 1\n`,
      );
      chmodSync(evil, 0o755);
      const other = join(root, "srv", "acme", "service.git");
      const cwd = join(root, `planted-${i}`);
      const g = new GitOps({
        cwd,
        identity,
        auth: gitAuthFor(TOKEN, `${base}/acme/service.git`),
        runner: asHuman,
      });
      await g.clone(`${base}/acme/service.git`);
      await g.createBranch(`fr/planted-${i}`, "origin/main");
      writeFileSync(join(cwd, "new.txt"), `new ${i} ${Date.now()}\n`);
      await g.commitAll("Add new.txt");
      let onHost: string | null = null;
      if (step === "fetch") {
        // Something new on the host, so the fetch has objects to negotiate.
        const seed = new GitOps({ cwd: join(root, "seed"), identity });
        writeFileSync(join(root, "seed", `more-${i}.txt`), "more\n");
        await seed.commitAll(`More ${i}`);
        await seed.push("main");
        onHost = await seed.headSha();
      }
      await plant(cwd, evil, other);
      if (step === "push")
        await g
          .push(`fr/planted-${i}`, { defaultBranch: "main" })
          // A push of a commit whose object is gone fails; what matters is what ran.
          .catch(() => undefined);
      else {
        // U-108 round 4 (the recheck's nit): the fetch still works with the alternate refs
        // command emptied, and brings what the host has.
        await g.fetch();
        expect(await g.resolveRef("origin/main")).toBe(onHost);
      }
      expect(existsSync(ran) ? readFileSync(ran, "utf8") : "").toBe("");
    },
  );
});
