import { createHmac } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join, run, SimulatedClock } from "@forerunner/platform";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  FakeGitHost,
  type HostEvent,
  type IssuedToken,
  locateHttpBackend,
  signPayload,
} from "../src/githost/index.ts";

type Json = Record<string, unknown>;

interface ApiResponse {
  status: number;
  headers: Headers;
  json: Json;
  list: Json[];
  text: string;
}

async function api(
  base: string,
  method: string,
  path: string,
  opts: { token?: string; body?: unknown; raw?: Uint8Array; headers?: Record<string, string> } = {},
): Promise<ApiResponse> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "forerunner-test",
    ...(opts.headers ?? {}),
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: opts.raw
      ? Buffer.from(opts.raw)
      : opts.body !== undefined
        ? JSON.stringify(opts.body)
        : undefined,
  });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  return {
    status: res.status,
    headers: res.headers,
    json: parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Json) : {},
    list: Array.isArray(parsed) ? (parsed as Json[]) : [],
    text,
  };
}

/** A tiny receiver for webhook deliveries. */
async function startReceiver(): Promise<{
  url: string;
  received: Array<{ headers: Record<string, string>; body: string }>;
  close: () => Promise<void>;
}> {
  const received: Array<{ headers: Record<string, string>; body: string }> = [];
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers))
        headers[k] = Array.isArray(v) ? v.join(",") : (v ?? "");
      received.push({ headers, body: Buffer.concat(chunks).toString("utf8") });
      res.statusCode = 204;
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const addr = server.address();
  const port = addr && typeof addr !== "string" ? addr.port : 0;
  return {
    url: `http://127.0.0.1:${port}/hook`,
    received,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

function must<T>(v: T | undefined | null): T {
  if (v === undefined || v === null) throw new Error("expected a value");
  return v;
}

function fakeJwt(iss: string | number, exp?: number): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ iss, iat: 1, exp: exp ?? 4_000_000_000 })}.signature`;
}

const gitEnv = { GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "", GIT_CONFIG_NOSYSTEM: "1" };
const gitUser = [
  "-c",
  "user.name=Alice Tester",
  "-c",
  "user.email=alice@example.test",
  "-c",
  "credential.helper=",
];

async function gitIn(cwd: string, ...args: string[]): Promise<string> {
  const r = await run(["git", ...gitUser, ...args], { cwd, env: { ...process.env, ...gitEnv } });
  return r.stdout.trim();
}

describe("FakeGitHost", () => {
  let root: string;
  let host: FakeGitHost;
  let base: string;
  let alice: IssuedToken;
  let clock: SimulatedClock;
  const repoName = "demo";

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "fr-githost-"));
    clock = new SimulatedClock("2026-03-01T09:00:00.000Z");
    host = await FakeGitHost.start({ rootDir: root, clock });
    base = host.baseUrl;
    host.createUser({ login: "alice", name: "Alice", email: "alice@example.test" });
    host.createUser({ login: "bob", name: "Bob", email: "bob@example.test" });
    host.createOrg({ login: "acme", members: ["alice"] });
    alice = host.createToken({
      owner: "alice",
      kind: "classic",
      scopes: ["repo", "admin:repo_hook", "project"],
    });
    await host.createRepo({
      owner: "alice",
      name: repoName,
      private: true,
      initialFiles: { "README.md": "# demo\n", "src/app.ts": "export const v = 1;\n" },
    });
  });

  afterAll(async () => {
    await host.stop();
    await rm(root, { recursive: true, force: true });
  });

  const eventsOf = (name: string, action?: string): HostEvent[] =>
    host.events().filter((e) => e.event === name && (action === undefined || e.action === action));

  describe("authentication and users", () => {
    it("GET /user returns the token owner and X-OAuth-Scopes for classic tokens", async () => {
      const res = await api(base, "GET", "/user", { token: alice.token });
      expect(res.status).toBe(200);
      expect(res.json.login).toBe("alice");
      expect(res.json.type).toBe("User");
      expect(typeof res.json.id).toBe("number");
      expect(typeof res.json.node_id).toBe("string");
      expect(res.headers.get("x-oauth-scopes")).toBe("repo, admin:repo_hook, project");
      expect(res.headers.get("x-ratelimit-limit")).toBe("5000");
    });

    it("rejects unknown tokens with 401 Bad credentials and requires auth for /user", async () => {
      const bad = await api(base, "GET", "/user", { token: `ghp_${"x".repeat(36)}` }); // not-a-secret
      expect(bad.status).toBe(401);
      expect(bad.json.message).toBe("Bad credentials");
      const anon = await api(base, "GET", "/user");
      expect(anon.status).toBe(401);
      expect(anon.json.message).toBe("Requires authentication");
    });

    it("accepts token and Basic schemes like GitHub", async () => {
      const viaToken = await api(base, "GET", "/user", {
        headers: { Authorization: `token ${alice.token}` },
      });
      expect(viaToken.status).toBe(200);
      const basic = Buffer.from(`x-access-token:${alice.token}`).toString("base64");
      const viaBasic = await api(base, "GET", "/user", {
        headers: { Authorization: `Basic ${basic}` },
      });
      expect(viaBasic.status).toBe(200);
    });
  });

  describe("repositories", () => {
    it("serves the seeded repo in GitHub's shape", async () => {
      const res = await api(base, "GET", `/repos/alice/${repoName}`, { token: alice.token });
      expect(res.status).toBe(200);
      expect(res.json.full_name).toBe(`alice/${repoName}`);
      expect(res.json.private).toBe(true);
      expect(res.json.default_branch).toBe("main");
      expect(res.json.html_url).toBe(`${base}/alice/${repoName}`);
      expect(res.json.clone_url).toBe(`${base}/alice/${repoName}.git`);
      expect((res.json.owner as Json).login).toBe("alice");
      expect((res.json.permissions as Json).push).toBe(true);
      const list = await api(base, "GET", "/user/repos", { token: alice.token });
      expect(list.list.map((r) => r.full_name)).toContain(`alice/${repoName}`);
    });

    it("creates repos through POST /user/repos and /orgs/:org/repos with auto_init", async () => {
      const created = await api(base, "POST", "/user/repos", {
        token: alice.token,
        body: { name: "made-by-api", private: false, auto_init: true, description: "hello" },
      });
      expect(created.status).toBe(201);
      expect(created.json.full_name).toBe("alice/made-by-api");
      const branches = await api(base, "GET", "/repos/alice/made-by-api/branches", {
        token: alice.token,
      });
      expect(branches.list.map((b) => b.name)).toEqual(["main"]);
      const readme = await api(base, "GET", "/repos/alice/made-by-api/contents/README.md", {
        token: alice.token,
      });
      expect(Buffer.from(String(readme.json.content), "base64").toString("utf8")).toContain(
        "# made-by-api",
      );
      const dup = await api(base, "POST", "/user/repos", {
        token: alice.token,
        body: { name: "made-by-api" },
      });
      expect(dup.status).toBe(422);
      const org = await api(base, "POST", "/orgs/acme/repos", {
        token: alice.token,
        body: { name: "org-repo", private: true },
      });
      expect(org.status).toBe(201);
      expect(org.json.full_name).toBe("acme/org-repo");
      const orgList = await api(base, "GET", "/orgs/acme/repos", { token: alice.token });
      expect(orgList.list.map((r) => r.name)).toEqual(["org-repo"]);
    });

    it("lists branches, refs and commits and paginates with a Link header", async () => {
      await host.seedCommit(`alice/${repoName}`, { "docs/a.md": "a\n" }, "docs: a", "feature/docs");
      const refs = await api(base, "GET", `/repos/alice/${repoName}/git/refs/heads`, {
        token: alice.token,
      });
      expect(refs.list.map((r) => r.ref).sort()).toEqual([
        "refs/heads/feature/docs",
        "refs/heads/main",
      ]);
      const one = await api(base, "GET", `/repos/alice/${repoName}/git/ref/heads/main`, {
        token: alice.token,
      });
      expect(one.status).toBe(200);
      expect((one.json.object as Json).type).toBe("commit");
      const page = await api(base, "GET", `/repos/alice/${repoName}/branches?per_page=1`, {
        token: alice.token,
      });
      expect(page.list).toHaveLength(1);
      expect(page.headers.get("link")).toContain('rel="next"');
      const commits = await api(base, "GET", `/repos/alice/${repoName}/commits?sha=feature/docs`, {
        token: alice.token,
      });
      expect(commits.status).toBe(200);
      expect((must(commits.list[0]).commit as Json).message).toBe("docs: a");
      const single = await api(base, "GET", `/repos/alice/${repoName}/commits/feature/docs`, {
        token: alice.token,
      });
      expect((single.json.files as Json[]).map((f) => f.filename)).toEqual(["docs/a.md"]);
      const encoded = await api(
        base,
        "GET",
        `/repos/alice/${repoName}/commits/${encodeURIComponent("feature/docs")}`,
        { token: alice.token },
      );
      expect(encoded.json.sha).toBe(single.json.sha);
    });

    it("creates and deletes refs through the git refs API with create/delete events", async () => {
      const main = await api(base, "GET", `/repos/alice/${repoName}/branches/main`, {
        token: alice.token,
      });
      const sha = String((main.json.commit as Json).sha);
      const created = await api(base, "POST", `/repos/alice/${repoName}/git/refs`, {
        token: alice.token,
        body: { ref: "refs/heads/via-api", sha },
      });
      expect(created.status).toBe(201);
      expect(created.json.ref).toBe("refs/heads/via-api");
      expect(eventsOf("create").some((e) => e.payload.ref === "via-api")).toBe(true);
      const dup = await api(base, "POST", `/repos/alice/${repoName}/git/refs`, {
        token: alice.token,
        body: { ref: "refs/heads/via-api", sha },
      });
      expect(dup.status).toBe(422);
      const del = await api(base, "DELETE", `/repos/alice/${repoName}/git/refs/heads/via-api`, {
        token: alice.token,
      });
      expect(del.status).toBe(204);
      expect(eventsOf("delete").some((e) => e.payload.ref === "via-api")).toBe(true);
      const gone = await api(base, "GET", `/repos/alice/${repoName}/git/ref/heads/via-api`, {
        token: alice.token,
      });
      expect(gone.status).toBe(404);
    });
  });

  describe("contents API", () => {
    it("reads a file at a ref as base64 and lists directories", async () => {
      const file = await api(base, "GET", `/repos/alice/${repoName}/contents/src/app.ts?ref=main`, {
        token: alice.token,
      });
      expect(file.status).toBe(200);
      expect(file.json.type).toBe("file");
      expect(file.json.encoding).toBe("base64");
      expect(Buffer.from(String(file.json.content), "base64").toString("utf8")).toBe(
        "export const v = 1;\n",
      );
      expect(String(file.json.sha)).toMatch(/^[0-9a-f]{40}$/);
      const dir = await api(base, "GET", `/repos/alice/${repoName}/contents/src`, {
        token: alice.token,
      });
      expect(dir.list.map((e) => e.path)).toEqual(["src/app.ts"]);
      const root = await api(base, "GET", `/repos/alice/${repoName}/contents`, {
        token: alice.token,
      });
      expect(root.list.map((e) => e.name).sort()).toEqual(["README.md", "src"]);
      const missing = await api(base, "GET", `/repos/alice/${repoName}/contents/nope.txt`, {
        token: alice.token,
      });
      expect(missing.status).toBe(404);
      const raw = await api(base, "GET", `/repos/alice/${repoName}/contents/README.md`, {
        token: alice.token,
        headers: { Accept: "application/vnd.github.raw" },
      });
      expect(raw.text).toBe("# demo\n");
    });

    it("creates and updates files with commits, refusing stale shas", async () => {
      const create = await api(base, "PUT", `/repos/alice/${repoName}/contents/notes/todo.md`, {
        token: alice.token,
        body: {
          message: "add todo",
          content: Buffer.from("- one\n").toString("base64"),
          branch: "main",
        },
      });
      expect(create.status).toBe(201);
      const sha = String((create.json.content as Json).sha);
      expect((create.json.commit as Json).sha).toMatch(/^[0-9a-f]{40}$/);
      const noSha = await api(base, "PUT", `/repos/alice/${repoName}/contents/notes/todo.md`, {
        token: alice.token,
        body: { message: "x", content: Buffer.from("- two\n").toString("base64") },
      });
      expect(noSha.status).toBe(422);
      const stale = await api(base, "PUT", `/repos/alice/${repoName}/contents/notes/todo.md`, {
        token: alice.token,
        body: {
          message: "x",
          content: Buffer.from("- two\n").toString("base64"),
          sha: "0".repeat(40),
        },
      });
      expect(stale.status).toBe(409);
      const update = await api(base, "PUT", `/repos/alice/${repoName}/contents/notes/todo.md`, {
        token: alice.token,
        body: {
          message: "update todo",
          content: Buffer.from("- one\n- two\n").toString("base64"),
          sha,
        },
      });
      expect(update.status).toBe(200);
      const after = await api(base, "GET", `/repos/alice/${repoName}/contents/notes/todo.md`, {
        token: alice.token,
      });
      expect(Buffer.from(String(after.json.content), "base64").toString("utf8")).toBe(
        "- one\n- two\n",
      );
      const pushes = eventsOf("push").filter((e) => e.payload.ref === "refs/heads/main");
      const last = pushes[pushes.length - 1];
      expect(last).toBeDefined();
      expect((must(last).payload.head_commit as Json).message).toBe("update todo");
      expect(must((must(last).payload.commits as Json[])[0]).modified).toEqual(["notes/todo.md"]);
    });
  });

  // Each case is a few dozen git subprocesses (a seeded commit, a merge, a mergeability check):
  // about 1 s here and 6 to 7 s on the Windows runner, which ran a squash and a rebase in one
  // case past the 20 s default under load (CI on c8c16fb). One merge method per case, and a
  // limit for that much git on a loaded Windows runner; no case reads what another left.
  describe("pull requests", { timeout: 60_000 }, () => {
    /** The PRs `GET /pulls?state=` lists, each checked to be in that state; `seen` for messages. */
    const byState = async (state: "open" | "closed") => {
      const r = await api(base, "GET", `/repos/alice/${repoName}/pulls?state=${state}`, {
        token: alice.token,
      });
      const seen = r.list.map((p) => `#${p.number} ${p.state}`).join(", ");
      expect(
        r.list.every((p) => p.state === state),
        `state=${state} listed ${seen}`,
      ).toBe(true);
      return { numbers: r.list.map((p) => Number(p.number)), seen };
    };

    it("opens a PR, reports mergeability and files, and merges with a merge commit", async () => {
      await host.seedCommit(
        `alice/${repoName}`,
        { "src/feature.ts": "export const f = 2;\n" },
        "feat: f",
        "feature/one",
      );
      const opened = await api(base, "POST", `/repos/alice/${repoName}/pulls`, {
        token: alice.token,
        body: { title: "Feature one", body: "Adds f", head: "feature/one", base: "main" },
      });
      expect(opened.status).toBe(201);
      const number = Number(opened.json.number);
      expect(number).toBeGreaterThan(0);
      expect(opened.json.state).toBe("open");
      expect((opened.json.head as Json).ref).toBe("feature/one");
      expect(opened.json.html_url).toBe(`${base}/alice/${repoName}/pull/${number}`);
      expect(eventsOf("pull_request", "opened")).toHaveLength(1);

      const pr = await api(base, "GET", `/repos/alice/${repoName}/pulls/${number}`, {
        token: alice.token,
      });
      expect(pr.json.mergeable).toBe(true);
      expect(pr.json.mergeable_state).toBe("clean");
      expect(pr.json.changed_files).toBe(1);
      expect(pr.json.commits).toBe(1);

      const files = await api(base, "GET", `/repos/alice/${repoName}/pulls/${number}/files`, {
        token: alice.token,
      });
      expect(files.list).toHaveLength(1);
      expect(files.list[0]?.filename).toBe("src/feature.ts");
      expect(files.list[0]?.status).toBe("added");
      expect(files.list[0]?.additions).toBe(1);
      expect(String(files.list[0]?.patch)).toContain("+export const f = 2;");

      const dup = await api(base, "POST", `/repos/alice/${repoName}/pulls`, {
        token: alice.token,
        body: { title: "again", head: "feature/one", base: "main" },
      });
      expect(dup.status).toBe(422);

      const merged = await api(base, "PUT", `/repos/alice/${repoName}/pulls/${number}/merge`, {
        token: alice.token,
        body: { merge_method: "merge" },
      });
      expect(merged.status).toBe(200);
      expect(merged.json.merged).toBe(true);
      const mergeSha = String(merged.json.sha);
      const afterMerge = await api(base, "GET", `/repos/alice/${repoName}/pulls/${number}`, {
        token: alice.token,
      });
      expect(afterMerge.json.merged).toBe(true);
      expect(afterMerge.json.state).toBe("closed");
      expect(afterMerge.json.merge_commit_sha).toBe(mergeSha);
      const head = await api(base, "GET", `/repos/alice/${repoName}/commits/main`, {
        token: alice.token,
      });
      expect(head.json.sha).toBe(mergeSha);
      expect(head.json.parents as Json[]).toHaveLength(2);
      const closed = eventsOf("pull_request", "closed");
      expect((must(closed[closed.length - 1]).payload.pull_request as Json).merged).toBe(true);
      const again = await api(base, "PUT", `/repos/alice/${repoName}/pulls/${number}/merge`, {
        token: alice.token,
        body: {},
      });
      expect(again.status).toBe(405);
      const check = await api(base, "GET", `/repos/alice/${repoName}/pulls/${number}/merge`, {
        token: alice.token,
      });
      expect(check.status).toBe(204);
    });

    it("reports conflicts as mergeable=false and refuses to merge with 405", async () => {
      // the branch forks from main first, then both sides add conflict.txt differently
      await host.seedCommit(
        `alice/${repoName}`,
        { "conflict.txt": "branch version\n" },
        "branch side",
        "feature/conflict",
      );
      await host.seedCommit(
        `alice/${repoName}`,
        { "conflict.txt": "main version\n" },
        "main side",
        "main",
      );
      const opened = await api(base, "POST", `/repos/alice/${repoName}/pulls`, {
        token: alice.token,
        body: { title: "Conflicting", head: "feature/conflict", base: "main" },
      });
      expect(opened.status).toBe(201);
      const number = Number(opened.json.number);
      const pr = await api(base, "GET", `/repos/alice/${repoName}/pulls/${number}`, {
        token: alice.token,
      });
      expect(pr.json.mergeable).toBe(false);
      expect(pr.json.mergeable_state).toBe("dirty");
      const merge = await api(base, "PUT", `/repos/alice/${repoName}/pulls/${number}/merge`, {
        token: alice.token,
        body: { merge_method: "squash" },
      });
      expect(merge.status).toBe(405);
      expect(merge.json.message).toBe("Pull Request is not mergeable");
      // resolving the conflict on the branch (a new push to the PR head) makes it mergeable again
      await host.seedCommit(
        `alice/${repoName}`,
        { "conflict.txt": "main version\n" },
        "resolve",
        "feature/conflict",
      );
      const synced = eventsOf("pull_request", "synchronize").filter(
        (e) => e.payload.number === number,
      );
      expect(synced).toHaveLength(1);
      const fixed = await api(base, "GET", `/repos/alice/${repoName}/pulls/${number}`, {
        token: alice.token,
      });
      expect(fixed.json.mergeable).toBe(true);
      expect((fixed.json.head as Json).sha).toBe(synced[0]?.payload.after);
    });

    it("right after main moves, refuses the next merge with 405 'Base branch was modified' when asked to (baseModifiedRefusals, F19), then merges the same head", async () => {
      await host.seedCommit(
        `alice/${repoName}`,
        { "src/base-moved.ts": "export const b = 1;\n" },
        "feat: b",
        "feature/base-moved",
      );
      const opened = await api(base, "POST", `/repos/alice/${repoName}/pulls`, {
        token: alice.token,
        body: { title: "Base moved", head: "feature/base-moved", base: "main" },
      });
      const number = Number(opened.json.number);
      const head = String((opened.json.head as Json).sha);
      host.ops.baseModifiedRefusals = 1;
      try {
        // Another change reaches main (as a merge of the pull request before it would).
        await host.seedCommit(
          `alice/${repoName}`,
          { "docs/other.md": "other\n" },
          "other change",
          "main",
        );
        const refused = await api(base, "PUT", `/repos/alice/${repoName}/pulls/${number}/merge`, {
          token: alice.token,
          body: { merge_method: "merge", sha: head },
        });
        expect(refused.status).toBe(405);
        expect(refused.json.message).toBe(
          "Base branch was modified. Review and try the merge again.",
        );
        // The pull request itself did not change.
        const pr = await api(base, "GET", `/repos/alice/${repoName}/pulls/${number}`, {
          token: alice.token,
        });
        expect((pr.json.head as Json).sha).toBe(head);
        const merged = await api(base, "PUT", `/repos/alice/${repoName}/pulls/${number}/merge`, {
          token: alice.token,
          body: { merge_method: "merge", sha: head },
        });
        expect(merged.status).toBe(200);
        expect(merged.json.merged).toBe(true);
      } finally {
        host.ops.baseModifiedRefusals = 0;
      }
    });

    it("right after main moves, refuses the next merge with 405 'Pull Request is not mergeable' while it reads as mergeable when asked to (notMergeableRefusals, F19 fixup), then merges the same head", async () => {
      await host.seedCommit(
        `alice/${repoName}`,
        { "src/not-mergeable-yet.ts": "export const n = 1;\n" },
        "feat: n",
        "feature/not-mergeable-yet",
      );
      const opened = await api(base, "POST", `/repos/alice/${repoName}/pulls`, {
        token: alice.token,
        body: { title: "Not mergeable yet", head: "feature/not-mergeable-yet", base: "main" },
      });
      const number = Number(opened.json.number);
      const head = String((opened.json.head as Json).sha);
      host.ops.notMergeableRefusals = 1;
      try {
        await host.seedCommit(
          `alice/${repoName}`,
          { "docs/other-n.md": "other\n" },
          "other change",
          "main",
        );
        const refused = await api(base, "PUT", `/repos/alice/${repoName}/pulls/${number}/merge`, {
          token: alice.token,
          body: { merge_method: "merge", sha: head },
        });
        expect(refused.status).toBe(405);
        expect(refused.json.message).toBe("Pull Request is not mergeable");
        const pr = await api(base, "GET", `/repos/alice/${repoName}/pulls/${number}`, {
          token: alice.token,
        });
        expect((pr.json.head as Json).sha).toBe(head);
        expect(pr.json.mergeable).toBe(true);
        const merged = await api(base, "PUT", `/repos/alice/${repoName}/pulls/${number}/merge`, {
          token: alice.token,
          body: { merge_method: "merge", sha: head },
        });
        expect(merged.status).toBe(200);
      } finally {
        host.ops.notMergeableRefusals = 0;
      }
    });

    it("refuses the next merge pinned to the pull request's own head with 409 'Head branch was modified' when asked to (headModifiedRefusals, F19 fixup), the head unchanged, then merges it", async () => {
      await host.seedCommit(
        `alice/${repoName}`,
        { "src/head-modified.ts": "export const h = 1;\n" },
        "feat: h",
        "feature/head-modified",
      );
      const opened = await api(base, "POST", `/repos/alice/${repoName}/pulls`, {
        token: alice.token,
        body: { title: "Head modified", head: "feature/head-modified", base: "main" },
      });
      const number = Number(opened.json.number);
      const head = String((opened.json.head as Json).sha);
      host.ops.headModifiedRefusals = 1;
      try {
        const refused = await api(base, "PUT", `/repos/alice/${repoName}/pulls/${number}/merge`, {
          token: alice.token,
          body: { merge_method: "merge", sha: head },
        });
        expect(refused.status).toBe(409);
        expect(refused.json.message).toBe(
          "Head branch was modified. Review and try the merge again.",
        );
        const pr = await api(base, "GET", `/repos/alice/${repoName}/pulls/${number}`, {
          token: alice.token,
        });
        expect((pr.json.head as Json).sha).toBe(head);
        const merged = await api(base, "PUT", `/repos/alice/${repoName}/pulls/${number}/merge`, {
          token: alice.token,
          body: { merge_method: "merge", sha: head },
        });
        expect(merged.status).toBe(200);
      } finally {
        host.ops.headModifiedRefusals = 0;
      }
    });

    it("supports squash merges", async () => {
      await host.seedCommit(`alice/${repoName}`, { "sq/1.txt": "1\n" }, "sq one", "feature/squash");
      await host.seedCommit(`alice/${repoName}`, { "sq/2.txt": "2\n" }, "sq two", "feature/squash");
      const sq = await api(base, "POST", `/repos/alice/${repoName}/pulls`, {
        token: alice.token,
        body: { title: "Squash me", body: "two commits", head: "feature/squash", base: "main" },
      });
      const before = await api(base, "GET", `/repos/alice/${repoName}/commits/main`, {
        token: alice.token,
      });
      const squashed = await api(
        base,
        "PUT",
        `/repos/alice/${repoName}/pulls/${sq.json.number}/merge`,
        {
          token: alice.token,
          body: { merge_method: "squash" },
        },
      );
      expect(squashed.status).toBe(200);
      const tip = await api(base, "GET", `/repos/alice/${repoName}/commits/main`, {
        token: alice.token,
      });
      expect(tip.json.sha).toBe(squashed.json.sha);
      expect((tip.json.parents as Json[]).map((p) => p.sha)).toEqual([before.json.sha]);
      expect((tip.json.commit as Json).message).toBe(
        `Squash me (#${sq.json.number})\n\ntwo commits`,
      );
      expect((tip.json.files as Json[]).map((f) => f.filename).sort()).toEqual([
        "sq/1.txt",
        "sq/2.txt",
      ]);
      // A merged PR is listed as closed, no longer as open.
      const closed = await byState("closed");
      expect(closed.numbers, `closed: ${closed.seen}`).toContain(Number(sq.json.number));
      const open = await byState("open");
      expect(open.numbers, `open: ${open.seen}`).not.toContain(Number(sq.json.number));
    });

    it("supports rebase merges", async () => {
      await host.seedCommit(`alice/${repoName}`, { "rb/1.txt": "1\n" }, "rb one", "feature/rebase");
      await host.seedCommit(`alice/${repoName}`, { "rb/2.txt": "2\n" }, "rb two", "feature/rebase");
      await host.seedCommit(
        `alice/${repoName}`,
        { "main-moves.txt": "x\n" },
        "main moves on",
        "main",
      );
      const rb = await api(base, "POST", `/repos/alice/${repoName}/pulls`, {
        token: alice.token,
        body: { title: "Rebase me", head: "feature/rebase", base: "main" },
      });
      const mainBefore = await api(base, "GET", `/repos/alice/${repoName}/commits/main`, {
        token: alice.token,
      });
      const rebased = await api(
        base,
        "PUT",
        `/repos/alice/${repoName}/pulls/${rb.json.number}/merge`,
        {
          token: alice.token,
          body: { merge_method: "rebase" },
        },
      );
      expect(rebased.status).toBe(200);
      const log = await api(base, "GET", `/repos/alice/${repoName}/commits?sha=main&per_page=3`, {
        token: alice.token,
      });
      expect(log.list.map((c) => (c.commit as Json).message)).toEqual([
        "rb two",
        "rb one",
        "main moves on",
      ]);
      expect(log.list.every((c) => (c.parents as Json[]).length === 1)).toBe(true);
      expect((log.list[2] as Json).sha).toBe(mainBefore.json.sha);
    });

    it("lists PRs by state and head, edits them and records reviews", async () => {
      await host.seedCommit(
        `alice/${repoName}`,
        { "rv.txt": "r\n" },
        "review me",
        "feature/review",
      );
      const opened = await api(base, "POST", `/repos/alice/${repoName}/pulls`, {
        token: alice.token,
        body: { title: "Review", head: "feature/review", base: "main", draft: true },
      });
      const n = Number(opened.json.number);
      expect(opened.json.draft).toBe(true);
      const byHead = await api(
        base,
        "GET",
        `/repos/alice/${repoName}/pulls?head=alice:feature/review`,
        { token: alice.token },
      );
      expect(byHead.list.map((p) => p.number)).toEqual([n]);
      // By state, on this case's own pull request (the others' PRs are theirs: a case that ran
      // late or timed out must not change what this one counts).
      const openNow = await byState("open");
      expect(openNow.numbers, `open: ${openNow.seen}`).toContain(n);
      const closedNow = await byState("closed");
      expect(closedNow.numbers, `closed: ${closedNow.seen}`).not.toContain(n);
      const review = await api(base, "POST", `/repos/alice/${repoName}/pulls/${n}/reviews`, {
        token: alice.token,
        body: { event: "APPROVE", body: "LGTM" },
      });
      expect(review.status).toBe(200);
      expect(review.json.state).toBe("APPROVED");
      const reviews = await api(base, "GET", `/repos/alice/${repoName}/pulls/${n}/reviews`, {
        token: alice.token,
      });
      expect(reviews.list).toHaveLength(1);
      expect(eventsOf("pull_request_review", "submitted")).toHaveLength(1);
      const edited = await api(base, "PATCH", `/repos/alice/${repoName}/pulls/${n}`, {
        token: alice.token,
        body: { title: "Review (renamed)", state: "closed" },
      });
      expect(edited.json.title).toBe("Review (renamed)");
      expect(edited.json.state).toBe("closed");
      expect(edited.json.merged).toBe(false);
      const closedAfter = await byState("closed");
      expect(closedAfter.numbers, `closed: ${closedAfter.seen}`).toContain(n);
      const openAfter = await byState("open");
      expect(openAfter.numbers, `open: ${openAfter.seen}`).not.toContain(n);
    });

    it("updates a PR branch with the base branch", async () => {
      await host.seedCommit(
        `alice/${repoName}`,
        { "ub/branch.txt": "b\n" },
        "ub branch",
        "feature/update",
      );
      await host.seedCommit(`alice/${repoName}`, { "ub/main.txt": "m\n" }, "ub main", "main");
      const opened = await api(base, "POST", `/repos/alice/${repoName}/pulls`, {
        token: alice.token,
        body: { title: "Update branch", head: "feature/update", base: "main" },
      });
      const n = Number(opened.json.number);
      const res = await api(base, "PUT", `/repos/alice/${repoName}/pulls/${n}/update-branch`, {
        token: alice.token,
        body: {},
      });
      expect(res.status).toBe(202);
      const file = await api(
        base,
        "GET",
        `/repos/alice/${repoName}/contents/ub/main.txt?ref=feature/update`,
        { token: alice.token },
      );
      expect(file.status).toBe(200);
    });
  });

  describe("issues, comments and labels", () => {
    it("creates issues with labels, comments on them and closes them with events", async () => {
      const created = await api(base, "POST", `/repos/alice/${repoName}/issues`, {
        token: alice.token,
        body: { title: "Message from bob", body: "hello", labels: ["message", "bug"] },
      });
      expect(created.status).toBe(201);
      const n = Number(created.json.number);
      expect((created.json.labels as Json[]).map((l) => l.name)).toEqual(["message", "bug"]);
      expect(created.json.html_url).toBe(`${base}/alice/${repoName}/issues/${n}`);
      expect(eventsOf("issues", "opened").some((e) => (e.payload.issue as Json).number === n)).toBe(
        true,
      );

      const comment = await api(base, "POST", `/repos/alice/${repoName}/issues/${n}/comments`, {
        token: alice.token,
        body: { body: "ack" },
      });
      expect(comment.status).toBe(201);
      expect((comment.json.user as Json).login).toBe("alice");
      const comments = await api(base, "GET", `/repos/alice/${repoName}/issues/${n}/comments`, {
        token: alice.token,
      });
      expect(comments.list.map((c) => c.body)).toEqual(["ack"]);
      expect(
        eventsOf("issue_comment", "created").some(
          (e) => (e.payload.comment as Json).body === "ack",
        ),
      ).toBe(true);

      const labeled = await api(base, "POST", `/repos/alice/${repoName}/issues/${n}/labels`, {
        token: alice.token,
        body: { labels: ["urgent"] },
      });
      expect(labeled.list.map((l) => l.name)).toEqual(["message", "bug", "urgent"]);
      const removed = await api(base, "DELETE", `/repos/alice/${repoName}/issues/${n}/labels/bug`, {
        token: alice.token,
      });
      expect(removed.list.map((l) => l.name)).toEqual(["message", "urgent"]);
      const labels = await api(base, "GET", `/repos/alice/${repoName}/labels`, {
        token: alice.token,
      });
      expect(labels.list.map((l) => l.name)).toContain("urgent");
      const newLabel = await api(base, "POST", `/repos/alice/${repoName}/labels`, {
        token: alice.token,
        body: { name: "needs-human", color: "ff0000", description: "waiting" },
      });
      expect(newLabel.status).toBe(201);
      expect(newLabel.json.color).toBe("ff0000");

      const byLabel = await api(base, "GET", `/repos/alice/${repoName}/issues?labels=urgent`, {
        token: alice.token,
      });
      expect(byLabel.list.map((i) => i.number)).toEqual([n]);
      const closed = await api(base, "PATCH", `/repos/alice/${repoName}/issues/${n}`, {
        token: alice.token,
        body: { state: "closed", labels: ["done"] },
      });
      expect(closed.json.state).toBe("closed");
      expect(closed.json.closed_at).toBe(clock.nowIso());
      expect((closed.json.labels as Json[]).map((l) => l.name)).toEqual(["done"]);
      expect(eventsOf("issues", "closed").some((e) => (e.payload.issue as Json).number === n)).toBe(
        true,
      );
      const openOnly = await api(base, "GET", `/repos/alice/${repoName}/issues`, {
        token: alice.token,
      });
      expect(openOnly.list.map((i) => i.number)).not.toContain(n);
    });

    it("exposes PRs through the issues endpoints with a pull_request field and PR comments", async () => {
      const pulls = await api(base, "GET", `/repos/alice/${repoName}/pulls?state=all`, {
        token: alice.token,
      });
      const n = Number(pulls.list[0]?.number);
      const asIssue = await api(base, "GET", `/repos/alice/${repoName}/issues/${n}`, {
        token: alice.token,
      });
      expect(asIssue.status).toBe(200);
      expect((asIssue.json.pull_request as Json).url).toBe(
        `${base}/repos/alice/${repoName}/pulls/${n}`,
      );
      const comment = await api(base, "POST", `/repos/alice/${repoName}/issues/${n}/comments`, {
        token: alice.token,
        body: { body: "PR comment" },
      });
      expect(comment.status).toBe(201);
      expect(String(comment.json.html_url)).toContain(`/pull/${n}#issuecomment-`);
      const all = await api(base, "GET", `/repos/alice/${repoName}/issues?state=all`, {
        token: alice.token,
      });
      expect(all.list.some((i) => i.number === n && i.pull_request)).toBe(true);
    });
  });

  describe("releases", () => {
    it("creates releases with tags, accepts asset uploads with sha256 digests and serves latest/tags", async () => {
      const rel = await api(base, "POST", `/repos/alice/${repoName}/releases`, {
        token: alice.token,
        body: { tag_name: "v1.0.0", name: "Forerunner 1.0", body: "notes" },
      });
      expect(rel.status).toBe(201);
      const id = Number(rel.json.id);
      expect(String(rel.json.upload_url)).toBe(
        `${base}/repos/alice/${repoName}/releases/${id}/assets{?name,label}`,
      );
      const tag = await api(base, "GET", `/repos/alice/${repoName}/git/ref/tags/v1.0.0`, {
        token: alice.token,
      });
      expect(tag.status).toBe(200);
      expect(eventsOf("release", "published")).toHaveLength(1);

      const bytes = Buffer.from("binary-installer-content");
      const asset = await api(
        base,
        "POST",
        `/repos/alice/${repoName}/releases/${id}/assets?name=forerunner.msi`,
        {
          token: alice.token,
          raw: bytes,
          headers: { "Content-Type": "application/octet-stream" },
        },
      );
      expect(asset.status).toBe(201);
      const digest = createHmac("sha256", "").update(bytes).digest("hex");
      expect(String(asset.json.digest)).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(String(asset.json.digest)).not.toBe(`sha256:${digest}`); // a digest, not an HMAC
      expect(asset.json.size).toBe(bytes.length);
      const download = await fetch(String(asset.json.browser_download_url), {
        headers: { Authorization: `Bearer ${alice.token}` },
      });
      expect(Buffer.from(await download.arrayBuffer())).toEqual(bytes);
      expect(download.headers.get("x-checksum-sha256")).toBe(
        String(asset.json.digest).slice("sha256:".length),
      );
      const viaApi = await fetch(String(asset.json.url), {
        headers: { Accept: "application/octet-stream", Authorization: `Bearer ${alice.token}` },
      });
      expect(Buffer.from(await viaApi.arrayBuffer())).toEqual(bytes);

      await api(base, "POST", `/repos/alice/${repoName}/releases`, {
        token: alice.token,
        body: { tag_name: "v1.1.0-rc.1", name: "rc", prerelease: true },
      });
      const latest = await api(base, "GET", `/repos/alice/${repoName}/releases/latest`, {
        token: alice.token,
      });
      expect(latest.json.tag_name).toBe("v1.0.0");
      expect((latest.json.assets as Json[]).map((a) => a.name)).toEqual(["forerunner.msi"]);
      const byTag = await api(base, "GET", `/repos/alice/${repoName}/releases/tags/v1.1.0-rc.1`, {
        token: alice.token,
      });
      expect(byTag.json.prerelease).toBe(true);
      const list = await api(base, "GET", `/repos/alice/${repoName}/releases`, {
        token: alice.token,
      });
      expect(list.list).toHaveLength(2);
      const none = await api(base, "GET", "/repos/alice/made-by-api/releases/latest", {
        token: alice.token,
      });
      expect(none.status).toBe(404);
    });
  });

  describe("check runs and statuses", () => {
    it("records check runs per commit and emits check_run events on completion", async () => {
      const main = await api(base, "GET", `/repos/alice/${repoName}/commits/main`, {
        token: alice.token,
      });
      const sha = String(main.json.sha);
      const created = await api(base, "POST", `/repos/alice/${repoName}/check-runs`, {
        token: alice.token,
        body: { name: "ci", head_sha: sha, status: "in_progress", external_id: "run-1" },
      });
      expect(created.status).toBe(201);
      expect(created.json.status).toBe("in_progress");
      const id = Number(created.json.id);
      const done = await api(base, "PATCH", `/repos/alice/${repoName}/check-runs/${id}`, {
        token: alice.token,
        body: {
          status: "completed",
          conclusion: "success",
          output: { title: "ok", summary: "all green" },
        },
      });
      expect(done.json.conclusion).toBe("success");
      expect(done.json.completed_at).toBe(clock.nowIso());
      const list = await api(base, "GET", `/repos/alice/${repoName}/commits/${sha}/check-runs`, {
        token: alice.token,
      });
      expect(list.json.total_count).toBe(1);
      expect((list.json.check_runs as Json[])[0]?.name).toBe("ci");
      const completed = eventsOf("check_run", "completed");
      expect((must(completed[completed.length - 1]).payload.check_run as Json).id).toBe(id);
      const bad = await api(base, "POST", `/repos/alice/${repoName}/check-runs`, {
        token: alice.token,
        body: { name: "ci", head_sha: "0".repeat(40) },
      });
      expect(bad.status).toBe(422);
    });

    it("stores commit statuses and computes the combined status", async () => {
      const main = await api(base, "GET", `/repos/alice/${repoName}/commits/main`, {
        token: alice.token,
      });
      const sha = String(main.json.sha);
      const pending = await api(base, "POST", `/repos/alice/${repoName}/statuses/${sha}`, {
        token: alice.token,
        body: { state: "pending", context: "ci/build", description: "building" },
      });
      expect(pending.status).toBe(201);
      const combined1 = await api(base, "GET", `/repos/alice/${repoName}/commits/${sha}/status`, {
        token: alice.token,
      });
      expect(combined1.json.state).toBe("pending");
      await api(base, "POST", `/repos/alice/${repoName}/statuses/${sha}`, {
        token: alice.token,
        body: { state: "success", context: "ci/build", target_url: "http://ci.local/1" },
      });
      const combined2 = await api(base, "GET", `/repos/alice/${repoName}/commits/${sha}/status`, {
        token: alice.token,
      });
      expect(combined2.json.state).toBe("success");
      expect(combined2.json.total_count).toBe(1);
      const list = await api(base, "GET", `/repos/alice/${repoName}/commits/${sha}/statuses`, {
        token: alice.token,
      });
      expect(list.list).toHaveLength(2);
      expect(eventsOf("status").length).toBeGreaterThanOrEqual(2);
    });
  });

  describe("webhooks", () => {
    it("delivers ping and subscribed events with X-GitHub-Event and a valid HMAC signature", async () => {
      const receiver = await startReceiver();
      try {
        const hook = await api(base, "POST", `/repos/alice/${repoName}/hooks`, {
          token: alice.token,
          body: {
            name: "web",
            active: true,
            events: ["issues", "push"],
            config: { url: receiver.url, content_type: "json", secret: "hush" },
          },
        });
        expect(hook.status).toBe(201);
        expect((hook.json.config as Json).secret).toBe("********");
        const issue = await api(base, "POST", `/repos/alice/${repoName}/issues`, {
          token: alice.token,
          body: { title: "hooked", body: "" },
        });
        await api(base, "POST", `/repos/alice/${repoName}/issues/${issue.json.number}/comments`, {
          token: alice.token,
          body: { body: "not subscribed" },
        });
        await host.settle();
        const events = receiver.received.map((r) => r.headers["x-github-event"]);
        expect(events).toEqual(["ping", "issues"]);
        const delivery = receiver.received[1];
        expect(delivery).toBeDefined();
        if (!delivery) return;
        expect(delivery.headers["x-hub-signature-256"]).toBe(
          signPayload("hush", delivery.body, "sha256"),
        );
        expect(delivery.headers["x-github-delivery"]).toMatch(/^[0-9a-f-]{36}$/);
        expect(delivery.headers["content-type"]).toBe("application/json");
        const payload = JSON.parse(delivery.body) as Json;
        expect(payload.action).toBe("opened");
        expect((payload.repository as Json).full_name).toBe(`alice/${repoName}`);
        expect((payload.sender as Json).login).toBe("alice");
        const recorded = host.deliveries().filter((d) => d.hookId === hook.json.id);
        expect(recorded.map((d) => d.status)).toEqual(["delivered", "delivered"]);
        expect(recorded[1]?.responseStatus).toBe(204);
        const listed = await api(
          base,
          "GET",
          `/repos/alice/${repoName}/hooks/${hook.json.id}/deliveries`,
          { token: alice.token },
        );
        expect(listed.list).toHaveLength(2);
        await api(base, "DELETE", `/repos/alice/${repoName}/hooks/${hook.json.id}`, {
          token: alice.token,
        });
      } finally {
        await receiver.close();
      }
    });

    it("records failed deliveries without throwing", async () => {
      const hook = await api(base, "POST", `/repos/alice/${repoName}/hooks`, {
        token: alice.token,
        body: { config: { url: "http://127.0.0.1:1/unreachable" }, events: ["*"] },
      });
      await host.settle();
      const failed = host.deliveries().filter((d) => d.hookId === hook.json.id);
      expect(failed[0]?.status).toBe("failed");
      expect(failed[0]?.error).toBeTruthy();
      await api(base, "DELETE", `/repos/alice/${repoName}/hooks/${hook.json.id}`, {
        token: alice.token,
      });
    });
  });

  describe("token scopes and permissions", () => {
    it("hides private repos from classic tokens without the repo scope and keeps public repos readable", async () => {
      const noScopes = host.createToken({ owner: "alice", kind: "classic", scopes: [] });
      const hidden = await api(base, "GET", `/repos/alice/${repoName}`, { token: noScopes.token });
      expect(hidden.status).toBe(404);
      const pub = await api(base, "GET", "/repos/alice/made-by-api", { token: noScopes.token });
      expect(pub.status).toBe(200);
      expect((pub.json.permissions as Json).push).toBe(false);
      const write = await api(base, "POST", "/repos/alice/made-by-api/issues", {
        token: noScopes.token,
        body: { title: "x" },
      });
      expect(write.status).toBe(403);
      const withPublic = host.createToken({
        owner: "alice",
        kind: "classic",
        scopes: ["public_repo"],
      });
      const ok = await api(base, "POST", "/repos/alice/made-by-api/issues", {
        token: withPublic.token,
        body: { title: "x" },
      });
      expect(ok.status).toBe(201);
      const stillHidden = await api(base, "GET", `/repos/alice/${repoName}`, {
        token: withPublic.token,
      });
      expect(stillHidden.status).toBe(404);
      const hooks = await api(base, "GET", "/repos/alice/made-by-api/hooks", {
        token: withPublic.token,
      });
      expect(hooks.status).toBe(403);
    });

    it("enforces fine-grained allowlists (404) and permission levels (403)", async () => {
      await host.createRepo({
        owner: "alice",
        name: "other",
        private: true,
        initialFiles: { "a.txt": "a\n" },
      });
      const limited = host.createToken({
        owner: "alice",
        kind: "fine_grained",
        permissions: { contents: "read", issues: "read" },
        repos: [repoName],
      });
      const inList = await api(base, "GET", `/repos/alice/${repoName}`, { token: limited.token });
      expect(inList.status).toBe(200);
      const outside = await api(base, "GET", "/repos/alice/other", { token: limited.token });
      expect(outside.status).toBe(404);
      expect(outside.json.message).toBe("Not Found");
      const listed = await api(base, "GET", "/user/repos", { token: limited.token });
      expect(listed.list.map((r) => r.full_name)).toEqual([`alice/${repoName}`]);
      const read = await api(base, "GET", `/repos/alice/${repoName}/issues`, {
        token: limited.token,
      });
      expect(read.status).toBe(200);
      const write = await api(base, "POST", `/repos/alice/${repoName}/issues`, {
        token: limited.token,
        body: { title: "x" },
      });
      expect(write.status).toBe(403);
      expect(write.json.message).toBe("Resource not accessible by personal access token");
      const pulls = await api(base, "GET", `/repos/alice/${repoName}/pulls`, {
        token: limited.token,
      });
      expect(pulls.status).toBe(403);
      const contents = await api(base, "PUT", `/repos/alice/${repoName}/contents/x.txt`, {
        token: limited.token,
        body: { message: "m", content: Buffer.from("x").toString("base64") },
      });
      expect(contents.status).toBe(403);
      const noSuchUserRepo = await api(base, "GET", "/repos/nobody/nothing", {
        token: limited.token,
      });
      expect(noSuchUserRepo.status).toBe(404);
      const bobs = host.createToken({ owner: "bob", kind: "classic", scopes: ["repo"] });
      const foreign = await api(base, "GET", `/repos/alice/${repoName}`, { token: bobs.token });
      expect(foreign.status).toBe(404);
      host.addCollaborator(`alice/${repoName}`, "bob");
      const collaborator = await api(base, "GET", `/repos/alice/${repoName}`, {
        token: bobs.token,
      });
      expect(collaborator.status).toBe(200);
    });

    it("issues installation tokens for a GitHub App scoped to the installation", async () => {
      const app = host.createApp({ slug: "forerunner-bot", owner: "alice" });
      const inst = host.createInstallation({
        appId: app.id,
        account: "alice",
        repos: [repoName],
        permissions: { contents: "write", pull_requests: "write", metadata: "read" },
      });
      const denied = await api(base, "POST", `/app/installations/${inst.id}/access_tokens`, {
        token: alice.token,
      });
      expect(denied.status).toBe(401);
      const wrongApp = await fetch(`${base}/app/installations/${inst.id}/access_tokens`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${fakeJwt(999999)}`,
          Accept: "application/vnd.github+json",
        },
      });
      expect(wrongApp.status).toBe(401);
      const res = await fetch(`${base}/app/installations/${inst.id}/access_tokens`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${fakeJwt(app.id)}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ permissions: { contents: "read" } }),
      });
      expect(res.status).toBe(201);
      const body = (await res.json()) as Json;
      const token = String(body.token);
      expect(token.startsWith("ghs_")).toBe(true);
      expect(body.expires_at).toBe(new Date(clock.now() + 3_600_000).toISOString());
      expect((body.repositories as Json[]).map((r) => r.full_name)).toEqual([`alice/${repoName}`]);
      const repo = await api(base, "GET", `/repos/alice/${repoName}`, { token });
      expect(repo.status).toBe(200);
      const other = await api(base, "GET", "/repos/alice/other", { token });
      expect(other.status).toBe(404);
      const narrowed = await api(base, "PUT", `/repos/alice/${repoName}/contents/bot.txt`, {
        token,
        body: { message: "m", content: Buffer.from("x").toString("base64") },
      });
      expect(narrowed.status).toBe(403);
      expect(narrowed.json.message).toBe("Resource not accessible by integration");
      const installRepos = await api(base, "GET", "/installation/repositories", { token });
      expect(installRepos.json.total_count).toBe(1);
      const tooMuch = await fetch(`${base}/app/installations/${inst.id}/access_tokens`, {
        method: "POST",
        headers: { Authorization: `Bearer ${fakeJwt(app.id)}`, "Content-Type": "application/json" },
        body: JSON.stringify({ permissions: { issues: "write" } }),
      });
      expect(tooMuch.status).toBe(422);
      await clock.advance(3_600_000 + 1);
      const expired = await api(base, "GET", `/repos/alice/${repoName}`, { token });
      expect(expired.status).toBe(401);
    });
  });

  describe("projects (classic)", () => {
    it("creates projects, columns and cards and moves cards between columns", async () => {
      const project = await api(base, "POST", `/repos/alice/${repoName}/projects`, {
        token: alice.token,
        body: { name: "Forerunner board", body: "mirror" },
      });
      expect(project.status).toBe(201);
      const pid = Number(project.json.id);
      expect(project.json.columns_url).toBe(`${base}/projects/${pid}/columns`);
      const todo = await api(base, "POST", `/projects/${pid}/columns`, {
        token: alice.token,
        body: { name: "To do" },
      });
      const doing = await api(base, "POST", `/projects/${pid}/columns`, {
        token: alice.token,
        body: { name: "In progress" },
      });
      expect(todo.status).toBe(201);
      const cols = await api(base, "GET", `/projects/${pid}/columns`, { token: alice.token });
      expect(cols.list.map((c) => c.name)).toEqual(["To do", "In progress"]);
      const issue = await api(base, "POST", `/repos/alice/${repoName}/issues`, {
        token: alice.token,
        body: { title: "task A" },
      });
      const card = await api(base, "POST", `/projects/columns/${todo.json.id}/cards`, {
        token: alice.token,
        body: { content_id: issue.json.id, content_type: "Issue" },
      });
      expect(card.status).toBe(201);
      expect(card.json.content_url).toBe(
        `${base}/repos/alice/${repoName}/issues/${issue.json.number}`,
      );
      const note = await api(base, "POST", `/projects/columns/${todo.json.id}/cards`, {
        token: alice.token,
        body: { note: "free text" },
      });
      expect(note.status).toBe(201);
      const moved = await api(base, "POST", `/projects/columns/cards/${card.json.id}/moves`, {
        token: alice.token,
        body: { position: "top", column_id: doing.json.id },
      });
      expect(moved.status).toBe(201);
      const inDoing = await api(base, "GET", `/projects/columns/${doing.json.id}/cards`, {
        token: alice.token,
      });
      expect(inDoing.list.map((c) => c.id)).toEqual([card.json.id]);
      const patched = await api(base, "PATCH", `/projects/columns/cards/${note.json.id}`, {
        token: alice.token,
        body: { column_id: doing.json.id, note: "edited" },
      });
      expect(patched.json.column_url).toBe(`${base}/projects/columns/${doing.json.id}`);
      const inTodo = await api(base, "GET", `/projects/columns/${todo.json.id}/cards`, {
        token: alice.token,
      });
      expect(inTodo.list).toHaveLength(0);
      const listed = await api(base, "GET", `/repos/alice/${repoName}/projects`, {
        token: alice.token,
      });
      expect(listed.list.map((p) => p.name)).toEqual(["Forerunner board"]);
      const noProject = host.createToken({
        owner: "alice",
        kind: "fine_grained",
        permissions: { contents: "read" },
        repos: [repoName],
      });
      const denied = await api(base, "GET", `/projects/${pid}`, { token: noProject.token });
      expect(denied.status).toBe(403);
    });
  });

  describe("request log", () => {
    it("records every request with method, path, status and token identity but never the token value", async () => {
      await api(base, "GET", "/meta", { token: alice.token });
      const entries = host.requests();
      const last = entries[entries.length - 1];
      expect(last?.method).toBe("GET");
      expect(last?.path).toBe("/meta");
      expect(last?.status).toBe(200);
      expect(last?.auth).toEqual({ kind: "classic", login: "alice", tokenId: alice.id });
      expect(JSON.stringify(entries)).not.toContain(alice.token);
      expect(JSON.stringify(host.events())).not.toContain(alice.token);
    });
  });
});

describe("w8-two-homes, wave 8: two users, an organisation and a collaborator's role", () => {
  it("ada and bob of the organisation team push to team/shared; carol's role is write, read or none", async () => {
    const root = await mkdtemp(join(tmpdir(), "fr-githost-roles-"));
    const host = await FakeGitHost.start({ rootDir: root });
    try {
      for (const login of ["ada", "bob", "carol"]) host.createUser({ login });
      host.createOrg({ login: "team", members: ["ada", "bob"] });
      await host.createRepo({
        owner: "team",
        name: "shared",
        private: true,
        initialFiles: { "README.md": "# shared\n" },
      });
      const token = (owner: string) =>
        host.createToken({ owner, kind: "classic", scopes: ["repo"] }).token;
      const [ada, bob, carol] = [token("ada"), token("bob"), token("carol")];
      const repo = (t: string) => api(host.baseUrl, "GET", "/repos/team/shared", { token: t });
      const write = (t: string) =>
        api(host.baseUrl, "POST", "/repos/team/shared/issues", {
          token: t,
          body: { title: "Forerunner status: Team site" },
        });
      for (const t of [ada, bob]) {
        const seen = await repo(t);
        expect(seen.status).toBe(200);
        expect(seen.json.permissions).toMatchObject({ pull: true, push: true });
      }
      expect((await write(bob)).status).toBe(201);
      // Not a member, not a collaborator: the private repository is not there for carol.
      expect((await repo(carol)).status).toBe(404);
      host.setCollaboratorRole("team/shared", "carol", "read");
      const read = await repo(carol);
      expect(read.status).toBe(200);
      expect(read.json.permissions).toMatchObject({ pull: true, push: false });
      // w8-issue-host: as on GitHub, the read role opens issues and comments (so a read-only
      // person's comment can be on the status issue); every other write answers 403.
      expect((await write(carol)).status).toBe(201);
      const push = (t: string) =>
        api(host.baseUrl, "PUT", "/repos/team/shared/contents/carol.md", {
          token: t,
          body: { message: "carol", content: Buffer.from("carol\n").toString("base64") },
        });
      expect((await push(carol)).status).toBe(403);
      const label = await api(host.baseUrl, "POST", "/repos/team/shared/labels", {
        token: carol,
        body: { name: "carol" },
      });
      expect(label.status).toBe(403);
      host.setCollaboratorRole("team/shared", "carol", "write");
      expect((await push(carol)).status).toBe(201);
      expect((await repo(carol)).json.permissions).toMatchObject({ pull: true, push: true });
      expect((await write(carol)).status).toBe(201);
      host.setCollaboratorRole("team/shared", "carol", "none");
      expect((await repo(carol)).status).toBe(404);
      // Each call names its token's login in the request log, never the token.
      const logins = host.requests().map((r) => r.auth?.login);
      expect(new Set(logins)).toEqual(new Set(["ada", "bob", "carol"]));
      expect(JSON.stringify(host.requests())).not.toContain(carol);
    } finally {
      await host.stop();
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("FakeGitHost rate limiting", () => {
  it("returns 403 with rate-limit headers when exhausted and resets on the clock", async () => {
    const root = await mkdtemp(join(tmpdir(), "fr-githost-rl-"));
    const clock = new SimulatedClock("2026-03-01T09:00:00.000Z");
    const host = await FakeGitHost.start({ rootDir: root, clock, rateLimit: { perHour: 3 } });
    try {
      host.createUser({ login: "alice" });
      const tok = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] });
      const base = host.baseUrl;
      const first = await api(base, "GET", "/user", { token: tok.token });
      expect(first.headers.get("x-ratelimit-limit")).toBe("3");
      expect(first.headers.get("x-ratelimit-remaining")).toBe("2");
      const reset = Number(first.headers.get("x-ratelimit-reset"));
      expect(reset).toBe(Math.floor(clock.now() / 1000) + 3600);
      await api(base, "GET", "/user", { token: tok.token });
      const third = await api(base, "GET", "/user", { token: tok.token });
      expect(third.status).toBe(200);
      expect(third.headers.get("x-ratelimit-remaining")).toBe("0");
      const status = await api(base, "GET", "/rate_limit", { token: tok.token });
      expect(status.status).toBe(200);
      expect((status.json.rate as Json).remaining).toBe(0);
      const blocked = await api(base, "GET", "/user", { token: tok.token });
      expect(blocked.status).toBe(403);
      expect(String(blocked.json.message)).toContain("API rate limit exceeded");
      expect(blocked.headers.get("x-ratelimit-remaining")).toBe("0");
      expect(blocked.headers.get("x-ratelimit-reset")).toBe(String(reset));
      expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
      // another token has its own window
      const other = host.createToken({ owner: "alice", kind: "classic", scopes: [] });
      expect((await api(base, "GET", "/user", { token: other.token })).status).toBe(200);
      await clock.advance(3_600_000);
      const afterReset = await api(base, "GET", "/user", { token: tok.token });
      expect(afterReset.status).toBe(200);
      expect(afterReset.headers.get("x-ratelimit-remaining")).toBe("2");
      expect(Number(afterReset.headers.get("x-ratelimit-reset"))).toBe(reset + 3600);
    } finally {
      await host.stop();
      await rm(root, { recursive: true, force: true });
    }
  });
});

// Resolved at module load so skipIf() can see it when the suite is collected.
const backend = await locateHttpBackend();

describe("FakeGitHost git over HTTP", () => {
  let root: string;
  let work: string;
  let host: FakeGitHost;
  let token: IssuedToken;
  const full = "acme/service";

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "fr-githost-git-"));
    work = await mkdtemp(join(tmpdir(), "fr-githost-work-"));
    host = await FakeGitHost.start({
      rootDir: root,
      clock: new SimulatedClock("2026-03-01T09:00:00.000Z"),
    });
    host.createUser({ login: "alice", name: "Alice", email: "alice@example.test" });
    host.createUser({ login: "bob" });
    host.createOrg({ login: "acme", members: ["alice"] });
    token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] });
    await host.createRepo({
      owner: "acme",
      name: "service",
      private: true,
      initialFiles: { "README.md": "# service\n" },
    });
  });

  afterAll(async () => {
    await host.stop();
    await rm(root, { recursive: true, force: true });
    await rm(work, { recursive: true, force: true });
  });

  const skipReason = () => (backend ? false : "git http-backend not found next to git --exec-path");

  it.skipIf(skipReason())(
    "clones with a token, pushes a branch and emits a push webhook event",
    async () => {
      expect(host.gitHttpAvailable).toBe(true);
      const clone = join(work, "clone1");
      await gitIn(work, "clone", "--quiet", host.cloneUrl(full, token.token), clone);
      expect(await readFile(join(clone, "README.md"), "utf8")).toBe("# service\n");
      await gitIn(clone, "checkout", "--quiet", "-b", "feature/http");
      await writeFile(join(clone, "feature.txt"), "pushed over http\n");
      await gitIn(clone, "add", "feature.txt");
      await gitIn(clone, "commit", "--quiet", "-m", "feat: over http");
      const sha = await gitIn(clone, "rev-parse", "HEAD");
      await gitIn(clone, "push", "--quiet", "origin", "feature/http");
      await host.settle();
      const branches = await api(host.baseUrl, "GET", `/repos/${full}/branches`, {
        token: token.token,
      });
      expect(branches.list.map((b) => b.name).sort()).toEqual(["feature/http", "main"]);
      const push = host
        .events()
        .find((e) => e.event === "push" && e.payload.ref === "refs/heads/feature/http");
      expect(push).toBeDefined();
      expect(push?.payload.after).toBe(sha);
      expect(push?.payload.created).toBe(true);
      expect((must(push).payload.pusher as Json).name).toBe("alice");
      expect(must((must(push).payload.commits as Json[])[0]).added).toEqual(["feature.txt"]);
      const log = host.requests().filter((r) => r.path.endsWith("/git-receive-pack"));
      expect(log.length).toBeGreaterThan(0);
      expect(log[0]?.auth?.login).toBe("alice");
    },
  );

  it.skipIf(skipReason())(
    "updates PR head and mergeability on push, merge is visible to a fresh clone",
    async () => {
      const opened = await api(host.baseUrl, "POST", `/repos/${full}/pulls`, {
        token: token.token,
        body: { title: "over http", head: "feature/http", base: "main" },
      });
      expect(opened.status).toBe(201);
      const n = Number(opened.json.number);
      const clone = join(work, "clone1");
      await writeFile(join(clone, "feature.txt"), "pushed over http, twice\n");
      await gitIn(clone, "commit", "--quiet", "-am", "feat: second");
      const sha2 = await gitIn(clone, "rev-parse", "HEAD");
      await gitIn(clone, "push", "--quiet", "origin", "feature/http");
      await host.settle();
      const pr = await api(host.baseUrl, "GET", `/repos/${full}/pulls/${n}`, {
        token: token.token,
      });
      expect((pr.json.head as Json).sha).toBe(sha2);
      expect(pr.json.mergeable).toBe(true);
      expect(pr.json.commits).toBe(2);
      const sync = host
        .events()
        .filter((e) => e.event === "pull_request" && e.action === "synchronize");
      expect(sync[sync.length - 1]?.payload.after).toBe(sha2);
      const merged = await api(host.baseUrl, "PUT", `/repos/${full}/pulls/${n}/merge`, {
        token: token.token,
        body: { merge_method: "rebase" },
      });
      expect(merged.status).toBe(200);
      const clone2 = join(work, "clone2");
      await gitIn(work, "clone", "--quiet", host.cloneUrl(full, token.token), clone2);
      expect(await readFile(join(clone2, "feature.txt"), "utf8")).toBe("pushed over http, twice\n");
      expect(await gitIn(clone2, "rev-parse", "HEAD")).toBe(String(merged.json.sha));
    },
  );

  it.skipIf(skipReason())(
    "rejects anonymous access to private repos and pushes without write access",
    async () => {
      const anon = await run(["git", ...gitUser, "ls-remote", host.cloneUrl(full)], {
        cwd: work,
        env: { ...process.env, ...gitEnv },
        allowFailure: true,
      });
      expect(anon.code).not.toBe(0);
      expect(anon.stderr).toMatch(/Authentication failed|401|could not read Username/);
      const reader = host.createToken({
        owner: "alice",
        kind: "fine_grained",
        permissions: { contents: "read" },
        repos: ["acme/service"],
      });
      const clone = join(work, "clone-ro");
      await gitIn(work, "clone", "--quiet", host.cloneUrl(full, reader.token), clone);
      await writeFile(join(clone, "ro.txt"), "x\n");
      await gitIn(clone, "add", "ro.txt");
      await gitIn(clone, "commit", "--quiet", "-m", "should be rejected");
      const push = await run(
        ["git", ...gitUser, "push", "--quiet", "origin", "HEAD:refs/heads/ro"],
        {
          cwd: clone,
          env: { ...process.env, ...gitEnv },
          allowFailure: true,
        },
      );
      expect(push.code).not.toBe(0);
      expect(push.stderr).toMatch(/403|not granted|Forbidden/);
      const bobs = host.createToken({ owner: "bob", kind: "classic", scopes: ["repo"] });
      const hidden = await run(["git", ...gitUser, "ls-remote", host.cloneUrl(full, bobs.token)], {
        cwd: work,
        env: { ...process.env, ...gitEnv },
        allowFailure: true,
      });
      expect(hidden.code).not.toBe(0);
      expect(hidden.stderr).toMatch(/not found|404/);
    },
  );

  it.skipIf(skipReason())(
    "takes only Basic on git smart HTTP, like GitHub, while the REST API takes bearer",
    async () => {
      // github.com, 2026-10-26: `bearer` / `token` on /info/refs answer 401 "invalid
      // credentials" for a token the REST API accepts; Basic x-access-token:<token> works.
      const pat = host.createToken({
        owner: "alice",
        kind: "fine_grained",
        permissions: { contents: "write" },
        repos: [full],
      });
      const refs = `${host.baseUrl}/${full}.git/info/refs?service=git-upload-pack`;
      for (const scheme of ["bearer", "Bearer", "token"]) {
        const res = await fetch(refs, { headers: { Authorization: `${scheme} ${pat.token}` } });
        expect(res.status).toBe(401);
        expect(res.headers.get("www-authenticate")).toMatch(/^Basic/);
        expect(await res.text()).toBe("invalid credentials");
      }
      const basic = Buffer.from(`x-access-token:${pat.token}`).toString("base64");
      const ok = await fetch(refs, { headers: { Authorization: `Basic ${basic}` } });
      expect(ok.status).toBe(200);
      await ok.arrayBuffer();
      const rest = await api(host.baseUrl, "GET", "/user", { token: pat.token });
      expect(rest.status).toBe(200);
    },
  );
});

describe("w8-issue-host, wave 8: issues off, ETags, associations, the permission read and GraphQL pins", () => {
  // The stand-in's own answers, as GitHub gives them, without the adapter (the adapter's side
  // is packages/capabilities/test/githost-issues.test.ts).
  let host: FakeGitHost;
  let root: string;
  const clock = new SimulatedClock("2026-11-24T09:00:00.000Z");
  const tok: Record<string, string> = {};
  const gql = (token: string | undefined, operationName: string, query: string, variables: Json) =>
    api(host.baseUrl, "POST", "/graphql", {
      ...(token ? { token } : {}),
      body: { operationName, query, variables },
    });
  const PIN =
    "mutation StatusPinIssue($issueId: ID!) { pinIssue(input: { issueId: $issueId }) { issue { id number isPinned } } }";
  const PINNED =
    "query StatusPinnedIssues($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { pinnedIssues(first: 3) { totalCount nodes { issue { id number } } } } }";

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "fr-githost-issues-"));
    host = await FakeGitHost.start({ rootDir: root, clock });
    for (const login of ["ada", "bob", "carol", "dave", "erin"]) host.createUser({ login });
    host.createOrg({ login: "team", members: ["ada", "bob", "dave"], basePermission: "read" });
    await host.createRepo({
      owner: "team",
      name: "board",
      private: true,
      initialFiles: { "README.md": "# board\n" },
    });
    host.setCollaboratorRole("team/board", "ada", "admin");
    host.setCollaboratorRole("team/board", "bob", "write");
    host.setCollaboratorRole("team/board", "carol", "read");
    for (const login of ["ada", "bob", "carol", "dave", "erin"])
      tok[login] = host.createToken({ owner: login, kind: "classic", scopes: ["repo"] }).token;
  });
  afterAll(async () => {
    await host?.stop();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("each author's association is worked out from the repository: MEMBER for members of any access, COLLABORATOR for a read role; the org's read members read but do not push", async () => {
    const issue = await api(host.baseUrl, "POST", "/repos/team/board/issues", {
      token: tok.bob,
      body: { title: "Forerunner status: Board" },
    });
    expect(issue.status).toBe(201);
    expect(issue.json.author_association).toBe("MEMBER");
    for (const login of ["ada", "bob", "carol", "dave"]) {
      const c = await api(
        host.baseUrl,
        "POST",
        `/repos/team/board/issues/${issue.json.number}/comments`,
        { token: tok[login], body: { body: `${login} here` } },
      );
      expect(c.status, login).toBe(201);
    }
    const list = await api(
      host.baseUrl,
      "GET",
      `/repos/team/board/issues/${issue.json.number}/comments`,
      { token: tok.ada },
    );
    expect(list.list.map((c) => [(c.user as Json).login, c.author_association])).toEqual([
      ["ada", "MEMBER"],
      ["bob", "MEMBER"],
      ["carol", "COLLABORATOR"],
      ["dave", "MEMBER"],
    ]);
    // dave reads the private repository through the organisation's read access; he may not push.
    const dave = await api(host.baseUrl, "GET", "/repos/team/board", { token: tok.dave });
    expect(dave.json.permissions).toMatchObject({ pull: true, push: false });
    const daves = await api(host.baseUrl, "GET", "/user/repos", { token: tok.dave });
    expect(daves.list.map((r) => r.full_name)).toEqual(["team/board"]);
    // erin is a stranger: the repository is not there.
    const erin = await api(host.baseUrl, "GET", "/repos/team/board", { token: tok.erin });
    expect(erin.status).toBe(404);
    // An author edits their own comment with the read role; another's needs write access.
    const carols = list.list.find((c) => (c.user as Json).login === "carol") as Json;
    const adas = list.list.find((c) => (c.user as Json).login === "ada") as Json;
    const edit = (token: string | undefined, id: unknown, body: string) =>
      api(host.baseUrl, "PATCH", `/repos/team/board/issues/comments/${id}`, {
        token,
        body: { body },
      });
    expect((await edit(tok.carol, carols.id, "carol, edited")).status).toBe(200);
    expect((await edit(tok.carol, adas.id, "mine")).status).toBe(403);
    await clock.advance(60_000);
    const byBob = await edit(tok.bob, adas.id, "tampered");
    expect(byBob.status).toBe(200);
    expect((byBob.json.user as Json).login).toBe("ada");
    expect(byBob.json.updated_at).toBe(clock.nowIso());
    expect(byBob.json).not.toHaveProperty("editor");
  });

  it("GET answers carry an ETag; If-None-Match with it is a 304 with no body that costs no rate-limit point, and the request log records it", async () => {
    const issue = await api(host.baseUrl, "POST", "/repos/team/board/issues", {
      token: tok.ada,
      body: { title: "Polled" },
    });
    const path = `/repos/team/board/issues/${issue.json.number}/comments`;
    const first = await api(host.baseUrl, "GET", path, { token: tok.bob });
    const etag = first.headers.get("etag") ?? "";
    expect(etag).toMatch(/^W\/"[0-9a-f]{40}"$/);
    const remaining = Number(first.headers.get("x-ratelimit-remaining"));
    const again = await api(host.baseUrl, "GET", path, {
      token: tok.bob,
      headers: { "If-None-Match": etag },
    });
    expect(again.status).toBe(304);
    expect(again.text).toBe("");
    expect(again.headers.get("etag")).toBe(etag);
    expect(Number(again.headers.get("x-ratelimit-remaining"))).toBe(remaining);
    const logged = host.requests().filter((r) => r.path === path && r.method === "GET");
    expect(logged.map((r) => [r.status, r.ifNoneMatch, r.auth?.login])).toEqual([
      [200, null, "bob"],
      [304, etag, "bob"],
    ]);
    // A new comment changes the answer: a full read with a new ETag.
    await api(host.baseUrl, "POST", path, { token: tok.ada, body: { body: "new" } });
    const changed = await api(host.baseUrl, "GET", path, {
      token: tok.bob,
      headers: { "If-None-Match": etag },
    });
    expect(changed.status).toBe(200);
    expect(changed.headers.get("etag")).not.toBe(etag);
  });

  it("GET /issues sorts by created, updated or comments, either direction", async () => {
    const made: number[] = [];
    for (const title of ["S1", "S2", "S3"]) {
      await clock.advance(60_000);
      const i = await api(host.baseUrl, "POST", "/repos/team/board/issues", {
        token: tok.ada,
        body: { title, labels: ["sorted"] },
      });
      made.push(Number(i.json.number));
    }
    await clock.advance(60_000);
    await api(host.baseUrl, "PATCH", `/repos/team/board/issues/${made[0]}`, {
      token: tok.ada,
      body: { title: "S1 again" },
    });
    await clock.advance(60_000);
    await api(host.baseUrl, "POST", `/repos/team/board/issues/${made[1]}/comments`, {
      token: tok.ada,
      body: { body: "one" },
    });
    const order = async (q: string) =>
      (
        await api(host.baseUrl, "GET", `/repos/team/board/issues?labels=sorted&${q}`, {
          token: tok.bob,
        })
      ).list.map((i) => i.number);
    expect(await order("sort=created")).toEqual([made[2], made[1], made[0]]);
    expect(await order("sort=created&direction=asc")).toEqual([made[0], made[1], made[2]]);
    expect(await order("sort=updated")).toEqual([made[1], made[0], made[2]]);
    expect(await order("sort=comments")).toEqual([made[1], made[2], made[0]]);
  });

  it("issues off: the repository says has_issues false and the issue routes are 410; a pull request's conversation stays on", async () => {
    await host.createRepo({
      owner: "team",
      name: "quiet",
      private: true,
      initialFiles: { "README.md": "# quiet\n" },
    });
    host.setCollaboratorRole("team/quiet", "ada", "admin");
    const issue = await api(host.baseUrl, "POST", "/repos/team/quiet/issues", {
      token: tok.ada,
      body: { title: "Before" },
    });
    await host.seedCommit("team/quiet", { "x.md": "x\n" }, "x", "fr/x");
    const pr = await api(host.baseUrl, "POST", "/repos/team/quiet/pulls", {
      token: tok.ada,
      body: { title: "X", head: "fr/x", base: "main" },
    });
    expect(pr.status).toBe(201);
    // The admin turns issues off as Settings does (PATCH has_issues).
    const off = await api(host.baseUrl, "PATCH", "/repos/team/quiet", {
      token: tok.ada,
      body: { has_issues: false },
    });
    expect(off.json.has_issues).toBe(false);
    const n = issue.json.number;
    const calls: [string, string, Json | undefined][] = [
      ["GET", "/repos/team/quiet/issues", undefined],
      ["POST", "/repos/team/quiet/issues", { title: "Status" }],
      ["GET", `/repos/team/quiet/issues/${n}`, undefined],
      ["GET", `/repos/team/quiet/issues/${n}/comments`, undefined],
      ["POST", `/repos/team/quiet/issues/${n}/comments`, { body: "x" }],
    ];
    for (const [method, path, body] of calls) {
      const res = await api(host.baseUrl, method, path, { token: tok.ada, body });
      expect([method, path, res.status, res.json.message]).toEqual([
        method,
        path,
        410,
        "Issues are disabled for this repo",
      ]);
    }
    const prComment = await api(
      host.baseUrl,
      "POST",
      `/repos/team/quiet/issues/${pr.json.number}/comments`,
      { token: tok.ada, body: { body: "looks good" } },
    );
    expect(prComment.status).toBe(201);
    host.setIssuesEnabled("team/quiet", true);
    const on = await api(host.baseUrl, "GET", "/repos/team/quiet/issues", { token: tok.ada });
    expect(on.status).toBe(200);
  });

  it("the permission read answers each role and its legacy permission, and 404 for a caller without push access or a login that is not a user", async () => {
    host.setCollaboratorRole("team/board", "erin", "triage");
    const read = (caller: string, login: string, headers: Record<string, string> = {}) =>
      api(host.baseUrl, "GET", `/repos/team/board/collaborators/${login}/permission`, {
        token: tok[caller],
        headers,
      });
    const seen: [string, unknown, unknown][] = [];
    for (const login of ["ada", "bob", "carol", "dave", "erin"]) {
      const r = await read("bob", login);
      expect(r.status).toBe(200);
      seen.push([login, r.json.role_name, r.json.permission]);
    }
    expect(seen).toEqual([
      ["ada", "admin", "admin"],
      ["bob", "write", "write"],
      ["carol", "read", "read"],
      // A member by association, read by access.
      ["dave", "read", "read"],
      ["erin", "triage", "read"],
    ]);
    host.setCollaboratorRole("team/board", "erin", "maintain");
    expect((await read("bob", "erin")).json).toMatchObject({
      role_name: "maintain",
      permission: "write",
    });
    host.setCollaboratorRole("team/board", "erin", "none");
    expect((await read("bob", "erin")).json).toMatchObject({
      role_name: "none",
      permission: "none",
    });
    // Only a caller who may push reads anyone's permission.
    expect((await read("carol", "bob")).status).toBe(404);
    expect((await read("dave", "bob")).status).toBe(404);
    expect((await read("bob", "nobody")).status).toBe(404);
    // Read twice with the ETag: a 304.
    const first = await read("ada", "dave");
    const again = await read("ada", "dave", { "If-None-Match": first.headers.get("etag") ?? "" });
    expect(again.status).toBe(304);
  });

  it("POST /graphql pins an issue on its node id, three at most; a reader is forbidden; the request log names the operation; without a token it is 401", async () => {
    await host.createRepo({
      owner: "team",
      name: "pins",
      private: true,
      initialFiles: { "README.md": "# pins\n" },
    });
    host.setCollaboratorRole("team/pins", "ada", "admin");
    host.setCollaboratorRole("team/pins", "carol", "read");
    const issues: Json[] = [];
    for (const n of [1, 2, 3, 4]) {
      const made = await api(host.baseUrl, "POST", "/repos/team/pins/issues", {
        token: tok.ada,
        body: { title: `Pin ${n}` },
      });
      issues.push(made.json);
    }
    const anonymous = await gql(undefined, "StatusPinnedIssues", PINNED, {
      owner: "team",
      name: "pins",
    });
    expect(anonymous.status).toBe(401);
    const forbidden = await gql(tok.carol, "StatusPinIssue", PIN, { issueId: issues[0]?.node_id });
    expect(forbidden.status).toBe(200);
    expect((forbidden.json.errors as Json[])[0]?.type).toBe("FORBIDDEN");
    for (const i of issues.slice(0, 3)) {
      const pinned = await gql(tok.ada, "StatusPinIssue", PIN, { issueId: i.node_id });
      expect(pinned.json.data).toEqual({
        pinIssue: { issue: { id: i.node_id, number: i.number, isPinned: true } },
      });
    }
    const fourth = await gql(tok.ada, "StatusPinIssue", PIN, { issueId: issues[3]?.node_id });
    expect((fourth.json.errors as Json[])[0]?.type).toBe("UNPROCESSABLE");
    const list = await gql(tok.carol, "StatusPinnedIssues", PINNED, {
      owner: "team",
      name: "pins",
    });
    expect(list.json.data).toEqual({
      repository: {
        pinnedIssues: {
          totalCount: 3,
          nodes: issues.slice(0, 3).map((i) => ({ issue: { id: i.node_id, number: i.number } })),
        },
      },
    });
    expect(host.pinnedIssues("team/pins")).toEqual(issues.slice(0, 3).map((i) => i.number));
    const missing = await gql(tok.ada, "StatusPinIssue", PIN, {
      issueId: Buffer.from("Issue:999999").toString("base64"),
    });
    expect((missing.json.errors as Json[])[0]?.type).toBe("NOT_FOUND");
    const logged = host.requests().filter((r) => r.path === "/graphql" && r.status === 200);
    expect(new Set(logged.map((r) => `${r.graphql?.kind} ${r.graphql?.operation}`))).toEqual(
      new Set(["query StatusPinnedIssues", "mutation StatusPinIssue"]),
    );
    // GitHub's issues webhook says pinned.
    const pinEvents = host.events().filter((e) => e.event === "issues" && e.action === "pinned");
    expect(pinEvents).toHaveLength(3);
  });

  it("a GitHub App's comment is by a Bot, with no association", async () => {
    const app = host.createApp({ slug: "status-bot", owner: "ada" });
    const inst = host.createInstallation({
      appId: app.id,
      account: "team",
      repos: ["board"],
      permissions: { issues: "write", metadata: "read" },
    });
    const botToken = host.createToken({
      owner: "ada",
      kind: "app_installation",
      installationId: inst.id,
    }).token;
    const issue = await api(host.baseUrl, "POST", "/repos/team/board/issues", {
      token: tok.ada,
      body: { title: "Bots" },
    });
    const c = await api(
      host.baseUrl,
      "POST",
      `/repos/team/board/issues/${issue.json.number}/comments`,
      { token: botToken, body: { body: "beep" } },
    );
    expect(c.status).toBe(201);
    expect(c.json.user).toMatchObject({ login: "status-bot[bot]", type: "Bot" });
    expect(c.json.author_association).toBe("NONE");
  });

  it("fixup-w8-issue-host: a member of an organisation whose base permission is read still creates a repository in it, as GitHub's default member privilege allows; a stranger cannot", async () => {
    // The base permission is what members may do in the organisation's repositories; creating
    // one is a separate member privilege, on by default.
    const made = await api(host.baseUrl, "POST", "/orgs/team/repos", {
      token: tok.dave,
      body: { name: "daves-notes", private: true },
    });
    expect(made.status).toBe(201);
    expect(made.json.full_name).toBe("team/daves-notes");
    const stranger = await api(host.baseUrl, "POST", "/orgs/team/repos", {
      token: tok.erin,
      body: { name: "erins-notes", private: true },
    });
    expect(stranger.status).toBe(404);
  });
});

describe("w8-status-write, wave 8: the stand-in's repository-wide comment list and its admin flag (W8a-left-2)", () => {
  // Two answers the status tests meet, as GitHub gives them: the repository's every issue
  // comment (GET /repos/:o/:r/issues/comments), and `permissions.admin` only for an admin.
  let host: FakeGitHost;
  let root: string;
  const clock = new SimulatedClock("2026-11-24T09:00:00.000Z");
  const tok: Record<string, string> = {};

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "fr-githost-status-"));
    host = await FakeGitHost.start({ rootDir: root, clock });
    for (const login of ["ada", "bob", "carol"]) host.createUser({ login });
    host.createOrg({ login: "team", members: ["ada", "bob"] });
    await host.createRepo({
      owner: "team",
      name: "site",
      private: true,
      initialFiles: { "README.md": "# site\n" },
    });
    host.setCollaboratorRole("team/site", "carol", "admin");
    for (const login of ["ada", "bob", "carol"])
      tok[login] = host.createToken({ owner: login, kind: "classic", scopes: ["repo"] }).token;
  });
  afterAll(async () => {
    await host?.stop();
    if (root) await rm(root, { recursive: true, force: true });
  });

  it("GET /repos/:o/:r/issues/comments lists every issue's comments, oldest first, and /issues/:number still answers an issue", async () => {
    const one = await api(host.baseUrl, "POST", "/repos/team/site/issues", {
      token: tok.ada,
      body: { title: "One" },
    });
    const two = await api(host.baseUrl, "POST", "/repos/team/site/issues", {
      token: tok.ada,
      body: { title: "Two" },
    });
    for (const [n, who, text] of [
      [one.json.number, "ada", "first"],
      [two.json.number, "bob", "second"],
      [one.json.number, "bob", "third"],
    ] as const)
      expect(
        (
          await api(host.baseUrl, "POST", `/repos/team/site/issues/${n}/comments`, {
            token: tok[who],
            body: { body: text },
          })
        ).status,
      ).toBe(201);
    const all = await api(host.baseUrl, "GET", "/repos/team/site/issues/comments", {
      token: tok.bob,
    });
    expect(all.status).toBe(200);
    const listed = all.list as unknown as { body: string; user: { login: string } }[];
    expect(listed.map((c) => [c.body, c.user.login])).toEqual([
      ["first", "ada"],
      ["second", "bob"],
      ["third", "bob"],
    ]);
    const issue = await api(host.baseUrl, "GET", `/repos/team/site/issues/${one.json.number}`, {
      token: tok.bob,
    });
    expect(issue.status).toBe(200);
    expect(issue.json.title).toBe("One");
  });

  it("permissions.admin is true only for the repository's admin: a member who may push reads push true and admin false", async () => {
    const asMember = await api(host.baseUrl, "GET", "/repos/team/site", { token: tok.bob });
    expect(asMember.status).toBe(200);
    expect(asMember.json.permissions).toMatchObject({ admin: false, push: true, pull: true });
    const asAdmin = await api(host.baseUrl, "GET", "/repos/team/site", { token: tok.carol });
    expect(asAdmin.json.permissions).toMatchObject({ admin: true, push: true, pull: true });
    // The role read agrees with the flag.
    const role = await api(host.baseUrl, "GET", "/repos/team/site/collaborators/bob/permission", {
      token: tok.carol,
    });
    expect(role.json.role_name).toBe("write");
  });
});

describe("w8-shared-repo, wave 8: GitHub's email privacy check (GH007) and a collaborator's access", () => {
  it.skipIf(backend ? false : "git http-backend not found next to git --exec-path")(
    "a push whose commit carries an address bob keeps private is refused in GitHub's words and lands nothing; the same work with his noreply address goes through; ada's pushes are not checked",
    async () => {
      const root = await mkdtemp(join(tmpdir(), "fr-githost-gh007-"));
      const work = await mkdtemp(join(tmpdir(), "fr-githost-gh007-work-"));
      const host = await FakeGitHost.start({ rootDir: root });
      try {
        host.createUser({ login: "ada" });
        host.createUser({ login: "bob", email: "bob@example.com" });
        host.createOrg({ login: "team", members: ["ada", "bob"] });
        await host.createRepo({
          owner: "team",
          name: "shared",
          private: true,
          initialFiles: { "README.md": "# shared\n" },
        });
        const bob = host.createToken({ owner: "bob", kind: "classic", scopes: ["repo"] });
        host.setEmailPrivate("bob");
        const clone = join(work, "bob");
        await gitIn(work, "clone", "--quiet", host.cloneUrl("team/shared", bob.token), clone);
        const commitAs = async (email: string, file: string) => {
          await writeFile(join(clone, file), `${file}\n`);
          await gitIn(clone, "add", file);
          await run(
            [
              "git",
              "-c",
              "user.name=Bob's agent (Forerunner)",
              "-c",
              `user.email=${email}`,
              "commit",
              "--quiet",
              "-m",
              `Add ${file}`,
            ],
            { cwd: clone, env: { ...process.env, ...gitEnv } },
          );
        };
        await gitIn(clone, "checkout", "--quiet", "-b", "fr/about");
        await commitAs("bob@example.com", "about.md");
        const refused = await run(["git", ...gitUser, "push", "origin", "fr/about"], {
          cwd: clone,
          env: { ...process.env, ...gitEnv },
          allowFailure: true,
        });
        expect(refused.code).not.toBe(0);
        expect(refused.stderr).toContain(
          "remote: error: GH007: Your push would publish a private email address.",
        );
        await host.settle();
        const shared = host.store.repo("team", "shared");
        expect((await shared?.git.branches())?.map((b) => b.name)).toEqual(["main"]);

        // The same work committed with his noreply address goes through.
        const bobId = host.store.user("bob")?.id;
        await gitIn(clone, "reset", "--quiet", "--hard", "origin/main");
        await commitAs(`${bobId}+bob@users.noreply.github.com`, "about.md");
        await gitIn(clone, "push", "--quiet", "origin", "fr/about");
        await host.settle();
        expect((await shared?.git.branches())?.map((b) => b.name).sort()).toEqual([
          "fr/about",
          "main",
        ]);
      } finally {
        await host.stop();
        await rm(root, { recursive: true, force: true });
        await rm(work, { recursive: true, force: true });
      }
    },
  );
});

describe("w8-shared-repo, wave 8: a repository invitation the invitee accepts (W8-repo-4)", () => {
  it("ada invites bob to her private repository with push: until he accepts he cannot see it; once he accepts he pushes; a non-admin cannot invite; a declined invitation gives nothing", async () => {
    const root = await mkdtemp(join(tmpdir(), "fr-githost-invite-"));
    const host = await FakeGitHost.start({ rootDir: root });
    try {
      host.createUser({ login: "ada" });
      host.createUser({ login: "bob" });
      host.createUser({ login: "carol" });
      await host.createRepo({ owner: "ada", name: "shared", private: true });
      const ada = host.createToken({ owner: "ada", kind: "classic", scopes: ["repo"] }).token;
      const bob = host.createToken({ owner: "bob", kind: "classic", scopes: ["repo"] }).token;
      const carol = host.createToken({ owner: "carol", kind: "classic", scopes: ["repo"] }).token;
      const repoOf = (token: string) => api(host.baseUrl, "GET", "/repos/ada/shared", { token });
      expect((await repoOf(bob)).status).toBe(404);
      const invited = await api(host.baseUrl, "PUT", "/repos/ada/shared/collaborators/bob", {
        token: ada,
        body: { permission: "push" },
      });
      expect(invited.status).toBe(201);
      expect(invited.json.permissions).toBe("write");
      expect((invited.json.invitee as Json).login).toBe("bob");
      // Not in before he accepts.
      expect((await repoOf(bob)).status).toBe(404);
      const mine = await api(host.baseUrl, "GET", "/user/repository_invitations", { token: bob });
      expect(mine.list.map((i) => i.id)).toEqual([invited.json.id]);
      // Only an admin invites; only the invitee answers.
      expect(
        (
          await api(host.baseUrl, "PUT", "/repos/ada/shared/collaborators/carol", {
            token: bob,
            body: { permission: "push" },
          })
        ).status,
      ).toBe(404);
      expect(
        (
          await api(host.baseUrl, "PATCH", `/user/repository_invitations/${invited.json.id}`, {
            token: carol,
          })
        ).status,
      ).toBe(404);
      const accepted = await api(
        host.baseUrl,
        "PATCH",
        `/user/repository_invitations/${invited.json.id}`,
        { token: bob },
      );
      expect(accepted.status).toBe(204);
      expect((await repoOf(bob)).json.permissions).toMatchObject({ pull: true, push: true });
      expect(host.invitationsOf("bob")).toEqual([]);
      // A declined one gives nothing.
      const second = await api(host.baseUrl, "PUT", "/repos/ada/shared/collaborators/carol", {
        token: ada,
        body: { permission: "pull" },
      });
      await api(host.baseUrl, "DELETE", `/user/repository_invitations/${second.json.id}`, {
        token: carol,
      });
      expect((await repoOf(carol)).status).toBe(404);
    } finally {
      await host.stop();
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("the stand-in holds only what Git for Windows can put in an index (CI on 4775831f)", () => {
  // Git for Windows' verify_path refuses a path that starts with a drive prefix, one character
  // and a colon, before any other rule and whatever core.protectNTFS says: "error: Invalid path
  // 'a:b.txt'" from `update-index --cacheinfo`, and a removal through `--index-info` is skipped
  // with "Ignoring path". Linux git holds such a path, so a fixture seeding one passed on Linux
  // and failed only on the Windows CI runners. The stand-in now refuses it on every computer.
  const refusal = (path: string) =>
    `Git for Windows cannot put ${path} in an index: it reads a path that starts with one character and a colon as a drive (as in C:) and refuses it even with core.protectNTFS off, so a repository made with it here fails on Windows only. Pick another name, with the colon later (ab:c.txt) or in a folder (x/a:b.txt).`;

  it("a path that starts with one character and a colon fails loudly on every computer, added or removed, with why and what to do; the colon later or in a folder is held", async () => {
    const root = await mkdtemp(join(tmpdir(), "fr-githost-drive-"));
    const host = await FakeGitHost.start({ rootDir: root });
    try {
      host.createUser({ login: "alice" });
      await expect(
        host.createRepo({
          owner: "alice",
          name: "drive",
          initialFiles: { "a:b.txt": "a and b\n" },
        }),
      ).rejects.toThrow(refusal("a:b.txt"));
      // A colon after the first character is no drive: ab:c.txt, and 日本:x.txt (Git for Windows
      // reads at most four bytes before the colon, and 日本 is six).
      const held = await host.createRepo({
        owner: "alice",
        name: "held",
        initialFiles: {
          "README.md": "# held\n",
          "ab:c.txt": "colon later\n",
          "x/a:b.txt": "in a folder\n",
          "日本:x.txt": "two characters before the colon\n",
        },
      });
      // Any one character, not only a letter, and a letter beyond ASCII too.
      for (const path of ["Z:notes.md", "1:x.txt", "ä:x.txt", "日:x.txt"])
        await expect(
          host.seedCommit("alice/held", { [path]: "x\n" }, "add", "main"),
        ).rejects.toThrow(refusal(path));
      // A removal too: Git for Windows skips it with "Ignoring path" and the file stays.
      await expect(
        host.seedCommit("alice/held", { "a:b.txt": null }, "remove", "main"),
      ).rejects.toThrow(refusal("a:b.txt"));
      const names = (
        await run(["git", "-C", held.dir, "ls-tree", "-r", "-z", "--name-only", "main"])
      ).stdout
        .split("\0")
        .filter(Boolean);
      expect(names.sort()).toEqual(["README.md", "ab:c.txt", "x/a:b.txt", "日本:x.txt"].sort());
    } finally {
      await host.stop();
      await rm(root, { recursive: true, force: true });
    }
  });
});
