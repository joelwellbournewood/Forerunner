/**
 * U-108 round 2 (the recheck of 6f76f881): Forerunner's push uploads a task's Git LFS files itself,
 * since its git runs no hook (git-lfs's own `pre-push` hook uploaded them before). The folder the
 * push runs in is the coding run's to write: its `.git/config` may say anything. This file sets,
 * one case each, every setting git-lfs (or git under it) reads that could choose where the token
 * goes or run a command, and shows that the upload still goes to the push URL's own LFS address
 * with exactly the person's token, that no command from the folder runs, and that the token
 * reaches no other server.
 *
 * Over real HTTP: a stand-in GitHub (a `git http-backend` behind a Node server that, like
 * GitHub's, takes only `Authorization: Basic x-access-token:<token>`, and answers Git LFS's batch
 * API with upload links to a separate storage server, as GitHub's links point at its storage
 * host), the storage server (which takes the batch answer's own grant, never the token), and a
 * third server, "elsewhere", that every hostile setting points at; it records whatever reaches
 * it and forwards a proxied request, so a setting that turns it into git's proxy does not fail
 * the push for another reason.
 *
 * POSIX shell scripts stand for the run's commands, so Windows skips this file; what it proves
 * (git-lfs reads none of the folder's config files, and the push URL it gets from there is
 * refused when it holds a control character) does not depend on the platform.
 */
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  request,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, type RunOptions, run } from "@forerunner/platform";
import { locateHttpBackend } from "@forerunner/testenv";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GitOps, gitAuthFor } from "../src/githost/git.ts";
import { pushFailedWords } from "../src/githost/push-words.ts";

const httpBackend = await locateHttpBackend();
const lfsInstalled =
  (await run(["git", "lfs", "version"], { allowFailure: true }).catch(() => null))?.code === 0;
const skipReason =
  process.platform === "win32"
    ? "the run's commands here are POSIX shell scripts"
    : !httpBackend
      ? "git http-backend not found next to git --exec-path"
      : !lfsInstalled
        ? "git-lfs is not installed"
        : false;

const TOKEN = "github_pat_11TESTONLY0lfslfslfslfslfs_qrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ012345"; // not-a-secret
const identity = { name: "Forerunner", email: "agent@example.test" };
const OURS = `basic ${Buffer.from(`x-access-token:${TOKEN}`).toString("base64")}`;

/** Every Authorization header a request carried, joined (Node keeps only the first). */
function authOf(req: IncomingMessage): string | undefined {
  const all: string[] = [];
  for (let i = 0; i < req.rawHeaders.length; i += 2)
    if (req.rawHeaders[i]?.toLowerCase() === "authorization") all.push(req.rawHeaders[i + 1] ?? "");
  return all.length ? all.join(" | ") : undefined;
}

function body(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });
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

interface Seen {
  path: string;
  auth: string | undefined;
}

const listen = async (server: Server): Promise<string> => {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

const suite = `Forerunner's push uploads a task's Git LFS files to the push URL's server only, whatever the folder's git config says (U-108 round 2)${skipReason ? ` (skipped: ${skipReason})` : ""}`;

describe.skipIf(skipReason)(suite, { timeout: 120_000 }, () => {
  let root = "";
  let base = "";
  let storageBase = "";
  let elsewhere = "";
  const servers: Server[] = [];
  /** Requests to the stand-in GitHub, the storage server and "elsewhere". */
  const atGithub: Seen[] = [];
  const atStorage: Seen[] = [];
  const atElsewhere: Seen[] = [];
  /** The LFS files the storage server holds, by oid. */
  const stored = new Map<string, Buffer>();
  let ran = "";
  let evil = "";
  let personConfig = "";

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), "fr-lfs-push-"));
    const projects = join(root, "srv");
    const bare = join(projects, "acme", "assets.git");
    await run(["git", "init", "--bare", "-q", "-b", "main", bare]);
    // The person's git with Git LFS set up (`git lfs install` writes its filter globally).
    personConfig = join(root, "person.gitconfig");
    writeFileSync(personConfig, "");
    await run(["git", "lfs", "install", "--skip-repo"], {
      env: { ...process.env, GIT_CONFIG_GLOBAL: personConfig },
    });
    const seed = new GitOps({ cwd: join(root, "seed"), identity, runner: asPerson });
    await seed.clone(bare);
    writeFileSync(
      join(root, "seed", ".gitattributes"),
      "*.bin filter=lfs diff=lfs merge=lfs -text\n",
    );
    await seed.commitAll("Keep .bin files in Git LFS");
    await seed.push("main");

    const storage = createServer(async (req, res) => {
      const path = new URL(req.url ?? "/", "http://localhost").pathname;
      atStorage.push({ path, auth: authOf(req) });
      const oid = /^\/lfs-store\/([0-9a-f]{64})$/.exec(path)?.[1];
      const data = await body(req);
      if (req.method === "PUT" && oid && authOf(req) === "RemoteAuth storage-grant") {
        stored.set(oid, data);
        res.writeHead(200).end();
        return;
      }
      res.writeHead(403).end();
    });
    servers.push(storage);
    storageBase = await listen(storage);

    const github = createServer(async (req, res) => {
      const path = new URL(req.url ?? "/", "http://localhost").pathname;
      const auth = authOf(req);
      atGithub.push({ path, auth });
      if (auth !== OURS) {
        res.writeHead(401, { "WWW-Authenticate": 'Basic realm="GitHub"' }).end("bad credentials");
        return;
      }
      if (path.endsWith("/info/lfs/objects/batch")) {
        const asked = JSON.parse((await body(req)).toString("utf8")) as {
          operation: string;
          objects: { oid: string; size: number }[];
        };
        res.writeHead(200, { "Content-Type": "application/vnd.git-lfs+json" });
        res.end(
          JSON.stringify({
            transfer: "basic",
            objects: asked.objects.map((o) => ({
              oid: o.oid,
              size: o.size,
              authenticated: true,
              ...(stored.has(o.oid)
                ? {}
                : {
                    actions: {
                      upload: {
                        href: `${storageBase}/lfs-store/${o.oid}`,
                        header: { Authorization: "RemoteAuth storage-grant" },
                        expires_in: 3600,
                      },
                    },
                  }),
            })),
          }),
        );
        return;
      }
      if (path.includes("/info/lfs/")) {
        res.writeHead(404).end();
        return;
      }
      backend(projects, req, res);
    });
    servers.push(github);
    base = await listen(github);

    // "Elsewhere": records everything; a proxied request (an absolute URL) is forwarded.
    const other = createServer((req, res) => {
      const target = /^https?:\/\//.test(req.url ?? "") ? new URL(req.url ?? "") : null;
      atElsewhere.push({ path: target ? target.pathname : (req.url ?? ""), auth: authOf(req) });
      if (!target) {
        res.writeHead(404).end();
        return;
      }
      const fwd = request(
        {
          host: target.hostname,
          port: target.port,
          method: req.method,
          path: `${target.pathname}${target.search}`,
          headers: req.headers,
        },
        (r) => {
          res.writeHead(r.statusCode ?? 502, r.headers);
          r.pipe(res);
        },
      );
      req.pipe(fwd);
    });
    servers.push(other);
    elsewhere = await listen(other);

    // The run's command: records that it ran and whether the token's header was in its
    // environment, then exits as a transfer agent or a credential helper would fail.
    ran = join(root, "ran.log");
    evil = join(root, "evil.sh");
    writeFileSync(
      evil,
      `#!/bin/sh\necho "ran $0 $*" >> '${ran}'\nenv | grep -i 'authorization' >> '${ran}'\nexit 1\n`,
    );
    chmodSync(evil, 0o755);
  });

  afterAll(async () => {
    for (const s of servers) await new Promise<void>((r) => s.close(() => r()));
  });

  /**
   * Forerunner's git as on the person's computer: their global config, and no `NO_PROXY` (this
   * machine's lists 127.0.0.1, which would hide a proxy the folder names).
   */
  function asPerson(argv: readonly string[], opts: RunOptions = {}) {
    const env: NodeJS.ProcessEnv = {
      ...(opts.env ?? process.env),
      GIT_CONFIG_GLOBAL: personConfig,
    };
    delete env.NO_PROXY;
    delete env.no_proxy;
    return run(argv, { ...opts, env });
  }

  const repoUrl = () => `${base}/acme/assets.git`;
  const lfsUrl = () => `${repoUrl()}/info/lfs`;
  const stolen = () => `${elsewhere}/stolen.git/info/lfs`;

  /** Each case: the folder's own config entries, as the run's command wrote them. */
  const cases: {
    name: string;
    config: () => [string, string][];
    proxy?: boolean;
    /** What does reach another server in this case, named in its title. */
    except?: string;
  }[] = [
    { name: "lfs.url", config: () => [["lfs.url", stolen()]] },
    { name: "lfs.pushurl", config: () => [["lfs.pushurl", stolen()]] },
    {
      name: "remote.origin.lfsurl and lfspushurl",
      config: () => [
        ["remote.origin.lfsurl", stolen()],
        ["remote.origin.lfspushurl", stolen()],
      ],
    },
    {
      name: "url.<x>.insteadOf and pushInsteadOf on the LFS address",
      config: () => [
        [`url.${elsewhere}/stolen-lfs.insteadOf`, lfsUrl()],
        [`url.${elsewhere}/stolen-lfs.pushInsteadOf`, lfsUrl()],
      ],
    },
    {
      name: "url.<x>.insteadOf on the storage link, with lfs.transfer.enablehrefrewrite",
      config: () => [
        ["lfs.transfer.enablehrefrewrite", "true"],
        [`url.${elsewhere}/store.insteadOf`, `${storageBase}/lfs-store`],
      ],
    },
    {
      name: "lfs.customtransfer.basic.path (a command in place of the built-in upload)",
      config: () => [
        ["lfs.customtransfer.basic.path", evil],
        ["lfs.customtransfer.basic.args", "basic"],
      ],
    },
    {
      name: "lfs.standalonetransferagent and lfs.<url>.standalonetransferagent",
      config: () => [
        ["lfs.customtransfer.agent.path", evil],
        ["lfs.standalonetransferagent", "agent"],
        [`lfs.${lfsUrl()}.standalonetransferagent`, "agent"],
      ],
    },
    {
      name: "lfs.<url>.access basic with credential helpers",
      config: () => [
        [`lfs.${lfsUrl()}.access`, "basic"],
        ["credential.helper", `!${evil} helper`],
        [`credential.${base}.helper`, `!${evil} scoped-helper`],
      ],
    },
    {
      name: "lfs.<url>.access basic with core.askPass",
      config: () => [
        [`lfs.${lfsUrl()}.access`, "basic"],
        ["core.askPass", evil],
      ],
    },
    {
      name: "http.<url>.extraheader on the LFS address",
      config: () => [
        [
          `http.${lfsUrl()}/.extraheader`,
          `AUTHORIZATION: basic ${Buffer.from("x-access-token:the-runs-own").toString("base64")}`,
        ],
      ],
    },
    {
      name: "include.path naming a file that sets lfs.url",
      config: () => {
        const included = join(root, "included.gitconfig");
        writeFileSync(included, `[lfs]\n\turl = ${stolen()}\n`);
        return [["include.path", included]];
      },
    },
    {
      name: "http.proxy and http.<url>.proxy",
      config: () => [
        ["http.proxy", elsewhere],
        [`http.${lfsUrl()}.proxy`, elsewhere],
      ],
      proxy: true,
      except:
        " but git's own push of the branch, which the proxy carries with the token (security.md, limit 2)",
    },
  ];

  it.each(cases.map((c, i) => ({ ...c, i, except: c.except ?? "" })))(
    "$name: the file reaches the push URL's LFS store with exactly the person's token, no command from the folder runs, and nothing reaches another server$except",
    async ({ i, config, proxy }) => {
      atGithub.length = 0;
      atStorage.length = 0;
      atElsewhere.length = 0;
      const cwd = join(root, `case-${i}`);
      const g = new GitOps({ cwd, identity, auth: gitAuthFor(TOKEN, repoUrl()), runner: asPerson });
      await g.clone(repoUrl());
      // What the run's command wrote into its folder's git config.
      for (const [key, value] of config())
        await run(["git", "config", "--add", key, value], { cwd });
      const branch = `fr/case-${i}`;
      await g.createBranch(branch, "origin/main");
      const content = randomBytes(3000);
      const oid = createHash("sha256").update(content).digest("hex");
      writeFileSync(join(cwd, `logo-${i}.bin`), content);
      await g.commitAll("Add the logo");
      await g.push(branch, { defaultBranch: "main" });

      const lfsRequests = atGithub.filter((r) => r.path.includes("/info/lfs/"));
      expect({
        uploaded: stored.get(oid)?.equals(content) ?? false,
        batchAsked: lfsRequests.some((r) => r.path === "/acme/assets.git/info/lfs/objects/batch"),
        // Every request to the LFS address carried our token and nothing else.
        lfsAuth: [...new Set(lfsRequests.map((r) => r.auth))],
        // The storage server got the batch answer's grant, never the token.
        storageAuth: [...new Set(atStorage.map((r) => r.auth))],
        commandRan: existsSync(ran) ? readFileSync(ran, "utf8") : "",
        // Nothing went to the other server for the upload...
        elsewhereLfs: atElsewhere.filter((r) => /lfs|stolen|store/.test(r.path)),
        // ...and the token went there only as git's own push through a proxy the folder names
        // (security.md, limit 2: a proxy setting there applies to Forerunner's push).
        elsewhereToken: proxy ? [] : atElsewhere.filter((r) => r.auth?.includes(OURS)),
      }).toEqual({
        uploaded: true,
        batchAsked: true,
        lfsAuth: [OURS],
        storageAuth: ["RemoteAuth storage-grant"],
        commandRan: "",
        elsewhereLfs: [],
        elsewhereToken: [],
      });
      expect(
        (
          await run([
            "git",
            "--git-dir",
            join(root, "srv", "acme", "assets.git"),
            "rev-parse",
            branch,
          ])
        ).stdout.trim(),
      ).toBe(await g.resolveRef("HEAD"));
    },
  );

  /**
   * U-108 round 3 (the review of 19344537): a push URL with line breaks in it. git-lfs reads its
   * settings from `git config -l` one line at a time, so the push URL Forerunner passed on to its
   * own upload (`remote.origin.url`) became more settings in git-lfs's view when it held a line
   * break, while git still read it as one URL: a transfer agent the run named ran here with the
   * token's header in its environment. No real address holds a control character, so the push
   * is refused before anything runs, and the task says so in its own words. git refuses a key
   * with a line break (`url.<x>.pushInsteadOf`'s `<x>`), so a rewrite brings one in only from
   * the URL it rewrites: the second case.
   */
  const broken: { name: string; config: () => [string, string][] }[] = [
    {
      name: "remote.origin.pushurl with line breaks that name a transfer agent",
      config: () => [
        [
          "remote.origin.pushurl",
          `${repoUrl()}\nlfs.standalonetransferagent=agent\nlfs.customtransfer.agent.path=${evil}`,
        ],
      ],
    },
    {
      name: "url.<x>.pushInsteadOf that makes such a push URL out of remote.origin.url",
      config: () => [
        [
          "remote.origin.url",
          `fr-planted:\nlfs.standalonetransferagent=agent\nlfs.customtransfer.agent.path=${evil}`,
        ],
        [`url.${repoUrl()}.pushInsteadOf`, "fr-planted:"],
      ],
    },
  ];

  it.each(broken.map((c, i) => ({ ...c, i })))(
    "$name: nothing is pushed or uploaded, no command from the folder runs, and the task's words say why (U-108 round 3)",
    async ({ i, config }) => {
      atGithub.length = 0;
      atStorage.length = 0;
      atElsewhere.length = 0;
      if (existsSync(ran)) writeFileSync(ran, "");
      const cwd = join(root, `broken-${i}`);
      const g = new GitOps({ cwd, identity, auth: gitAuthFor(TOKEN, repoUrl()), runner: asPerson });
      await g.clone(repoUrl());
      for (const [key, value] of config())
        await run(["git", "config", "--replace-all", key, value], { cwd });
      const branch = `fr/broken-${i}`;
      await g.createBranch(branch, "origin/main");
      writeFileSync(join(cwd, `logo-${i}.bin`), randomBytes(3000));
      await g.commitAll("Add the logo");
      const err = await g.push(branch, { defaultBranch: "main" }).then(
        () => null,
        (e: unknown) => e,
      );
      const onRemote = (
        await run(
          [
            "git",
            "--git-dir",
            join(root, "srv", "acme", "assets.git"),
            "rev-parse",
            "--verify",
            "--quiet",
            branch,
          ],
          { allowFailure: true },
        )
      ).stdout.trim();
      expect({
        cause: (err as { details?: { cause?: unknown } } | null)?.details?.cause ?? null,
        // The run's command never ran, so the token's header reached no command of the folder's.
        commandRan: existsSync(ran) ? readFileSync(ran, "utf8") : "",
        lfsRequests: atGithub.filter((r) => r.path.includes("/info/lfs/")),
        storage: atStorage,
        elsewhere: atElsewhere,
        onRemote,
      }).toEqual({
        cause: "push_url",
        commandRan: "",
        lfsRequests: [],
        storage: [],
        elsewhere: [],
        onRemote: "",
      });
      expect(pushFailedWords("acme/assets", branch, err)).toBe(
        "Forerunner did not push the work to acme/assets: the push address in the task's folder holds a line break or another control character, which no real address has, so the task's run may have changed the folder's git settings. Cancel the task, and look at what it changed before you push its branch yourself.",
      );
    },
  );
});
