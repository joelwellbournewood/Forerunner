import { createServer, type Server } from "node:http";
import { ForerunnerError, SimulatedClock, SystemClock } from "@forerunner/platform";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GitHubHost } from "../src/githost/github.ts";
import { MemoryGitHost } from "../src/githost/memory.ts";
import { issueRefusalOf } from "../src/githost/types.ts";

interface Seen {
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

function stub(): Promise<{
  server: Server;
  url: string;
  seen: Seen[];
  rateLimitOnce: { on: boolean };
  /** Another origin the stub names in a `Link` header and an `upload_url` (set by the test). */
  other: { url: string };
}> {
  const seen: Seen[] = [];
  const rateLimitOnce = { on: false };
  const secondaryOnce = { n: 0 };
  const other = { url: "" };
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => {
        body += c;
      });
      req.on("end", () => {
        seen.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body });
        const json = (status: number, obj: unknown, headers: Record<string, string> = {}) => {
          res.writeHead(status, { "content-type": "application/json", ...headers });
          res.end(JSON.stringify(obj));
        };
        const u = req.url ?? "";
        if (rateLimitOnce.on) {
          rateLimitOnce.on = false;
          return json(
            403,
            { message: "API rate limit exceeded" },
            {
              "x-ratelimit-remaining": "0",
              "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 1),
            },
          );
        }
        if (u === "/user") return json(200, { login: "alice" });
        if (u === "/repos/o/r")
          return json(200, {
            name: "r",
            full_name: "o/r",
            owner: { login: "o" },
            default_branch: "main",
            private: true,
            html_url: "http://x/o/r",
            clone_url: "http://x/o/r.git",
            permissions: { pull: true, push: true, admin: false },
          });
        if (u === "/repos/o/r/pulls" && req.method === "POST")
          return json(201, {
            number: 7,
            title: JSON.parse(body).title,
            body: "",
            state: "open",
            mergeable: true,
            head: { ref: "feat", sha: "abc" },
            base: { ref: "main", sha: "def" },
            html_url: "http://x/o/r/pull/7",
          });
        if (u === "/repos/o/r/pulls/7/merge" && req.method === "PUT")
          return json(405, { message: "Pull Request is not mergeable" });
        if (u === "/repos/o/r/issues/7/comments" && req.method === "POST")
          return json(201, {
            id: 1,
            body: JSON.parse(body).body,
            user: { login: "alice" },
            created_at: "2026-01-01T00:00:00Z",
            html_url: "http://x/c/1",
          });
        if (u.startsWith("/repos/o/r/contents/docs/a.md"))
          return req.method === "GET"
            ? json(200, {
                type: "file",
                sha: "s1",
                content: Buffer.from("hello").toString("base64"),
              })
            : json(200, { content: { sha: "s2" } });
        if (u === "/repos/o/r/releases/latest") return json(404, { message: "Not Found" });
        if (u === "/repos/o/r/commits/abc/check-runs?per_page=100")
          return json(200, {
            check_runs: [
              { id: 1, name: "ci", status: "completed", conclusion: "success", details_url: null },
            ],
          });
        if (u === "/repos/o/r/commits/abc/status?per_page=100")
          return json(200, {
            state: "failure",
            statuses: [
              { id: 9, context: "ci/jenkins", state: "failure", target_url: "https://ci.test/9" },
            ],
          });
        if (u === "/repos/o/missing") return json(404, { message: "Not Found" });
        // Repository listings page through the Link header the way GitHub does.
        const repoJson = (owner: string, name: string) => ({
          name,
          full_name: `${owner}/${name}`,
          owner: { login: owner },
          default_branch: "main",
          private: false,
          html_url: `http://x/${owner}/${name}`,
          clone_url: `http://x/${owner}/${name}.git`,
        });
        if (u === "/orgs/acme/repos?per_page=2")
          return json(200, [repoJson("acme", "alpha"), repoJson("acme", "beta")], {
            link: `<http://127.0.0.1:${(server.address() as { port: number }).port}/orgs/acme/repos?per_page=2&page=2>; rel="next", <http://x/orgs/acme/repos?per_page=2&page=2>; rel="last"`,
          });
        if (u === "/orgs/acme/repos?per_page=2&page=2")
          return json(200, [repoJson("acme", "gamma")], {
            link: `<http://x/orgs/acme/repos?per_page=2&page=1>; rel="prev", <http://x/orgs/acme/repos?per_page=2&page=1>; rel="first"`,
          });
        // A host that names another origin as the next page: the token must not follow.
        if (u === "/orgs/leaky/repos?per_page=100")
          return json(200, [repoJson("leaky", "one")], {
            link: `<${other.url}/orgs/leaky/repos?per_page=100&page=2>; rel="next"`,
          });
        // GitHub hands out its upload origin for release assets: the one other origin by design.
        if (u === "/repos/o/r/releases/5")
          return json(200, { id: 5, upload_url: `${other.url}/uploads/5/assets{?name,label}` });
        if (u === "/users/bob/repos?per_page=100") return json(200, [repoJson("bob", "notes")]);
        if (u === "/user/repos?per_page=100&affiliation=owner,collaborator,organization_member")
          return json(200, [repoJson("alice", "mine"), repoJson("acme", "alpha")]);
        if (u === "/flaky") return json(500, { message: "boom" });
        // GitHub's secondary rate limit: a 403 with its own words, with or without Retry-After.
        if (u === "/repos/o/secondary")
          return json(
            403,
            {
              message:
                "You have exceeded a secondary rate limit. Please wait a few minutes before you try again.",
            },
            { "retry-after": "120" },
          );
        if (u === "/repos/o/secondary-bare")
          return json(403, {
            message:
              "You have exceeded a secondary rate limit. Please wait a few minutes before you try again.",
          });
        // live-early fixup: GitHub may send the secondary limit as a 429, and its older words.
        if (u === "/repos/o/secondary-429")
          return json(
            429,
            { message: "You have exceeded a secondary rate limit." },
            { "retry-after": "600" },
          );
        if (u === "/repos/o/abuse")
          return json(403, {
            message:
              "You have triggered an abuse detection mechanism. Please wait a few minutes before you try again.",
          });
        // A short Retry-After the first time, then the answer: the host waits it out, once.
        if (u === "/repos/o/secondary-once") {
          secondaryOnce.n++;
          if (secondaryOnce.n === 1)
            return json(
              403,
              { message: "You have exceeded a secondary rate limit." },
              { "retry-after": "1" },
            );
          return json(200, {
            name: "secondary-once",
            full_name: "o/secondary-once",
            owner: { login: "o" },
            default_branch: "main",
            private: true,
            html_url: "http://x/o/secondary-once",
            clone_url: "http://x/o/secondary-once.git",
            permissions: { pull: true, push: true, admin: false },
          });
        }
        // live-early fixup 2 (W8j-stf-sourcewords): the secondary limit on a change (an issue
        // write), GitHub's primary limit as a 429 with no requests left (its docs: a 403 or a
        // 429), and GraphQL's RATE_LIMITED in a 200 body.
        if (u === "/repos/o/secondary/issues")
          return json(
            403,
            {
              message:
                "You have exceeded a secondary rate limit. Please wait a few minutes before you try again.",
            },
            { "retry-after": "600" },
          );
        if (u === "/repos/o/primary-429")
          return json(
            429,
            { message: "API rate limit exceeded for user ID 1." },
            {
              "x-ratelimit-remaining": "0",
              "x-ratelimit-reset": String(Date.parse("2026-03-05T14:05:00.000Z") / 1000),
            },
          );
        if (u === "/graphql")
          return json(
            200,
            { errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }] },
            { "retry-after": "600" },
          );
        // A refusal that is no limit stays a refusal.
        if (u === "/repos/o/forbidden")
          return json(403, { message: "Resource not accessible by integration" });
        json(404, { message: `unhandled ${u}` });
      });
    });
    server.listen(0, "127.0.0.1", () =>
      resolve({
        server,
        url: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
        seen,
        rateLimitOnce,
        other,
      }),
    );
  });
}

/** A second listener on its own origin that records every request it receives. */
function otherOrigin(): Promise<{ server: Server; url: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      seen.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body: "" });
      res.writeHead(201, { "content-type": "application/json" });
      res.end(JSON.stringify(req.url?.startsWith("/uploads/") ? { name: "a.zip" } : []));
    });
    server.listen(0, "127.0.0.1", () =>
      resolve({
        server,
        url: `http://127.0.0.1:${(server.address() as { port: number }).port}`,
        seen,
      }),
    );
  });
}

describe("GitHubHost", () => {
  let s: Awaited<ReturnType<typeof stub>>;
  beforeAll(async () => {
    s = await stub();
  });
  afterAll(() => s.server.close());

  it("sends the token as a bearer header and maps repos, PRs, comments, files, checks", async () => {
    const gh = new GitHubHost({ token: "tok", baseUrl: s.url });
    expect((await gh.whoAmI()).login).toBe("alice");
    expect(s.seen.at(-1)?.headers.authorization).toBe("Bearer tok");
    const repo = await gh.getRepo({ owner: "o", name: "r" });
    expect(repo).toMatchObject({
      fullName: "o/r",
      defaultBranch: "main",
      permissions: { push: true },
    });
    const pr = await gh.createPullRequest(
      { owner: "o", name: "r" },
      { title: "Add thing", body: "b", head: "feat", base: "main" },
    );
    expect(pr.number).toBe(7);
    expect(pr.htmlUrl).toContain("/pull/7");
    const merge = await gh.mergePullRequest({ owner: "o", name: "r" }, 7);
    expect(merge.merged).toBe(false);
    expect(merge.message).toContain("not mergeable");
    // The merge pins the head the caller checked (ADR 0062): the host refuses a moved head.
    await gh.mergePullRequest({ owner: "o", name: "r" }, 7, { sha: "abc123" });
    expect(JSON.parse(s.seen.at(-1)?.body ?? "{}")).toMatchObject({ sha: "abc123" });
    const c = await gh.commentOnPullRequest({ owner: "o", name: "r" }, 7, "looks good");
    // What the port writes carries the agent's hidden mark (ADR 0075).
    expect(c.body).toBe("looks good\n\n<!-- forerunner:agent -->");
    const f = await gh.getFile({ owner: "o", name: "r" }, "docs/a.md");
    expect(f?.content).toBe("hello");
    expect(
      (
        await gh.putFile(
          { owner: "o", name: "r" },
          { path: "docs/a.md", content: "x", message: "m", branch: "feat", sha: "s1" },
        )
      ).sha,
    ).toBe("s2");
    expect(await gh.getFile({ owner: "o", name: "r" }, "nope.md")).toBeNull();
    expect(await gh.getLatestRelease({ owner: "o", name: "r" })).toBeNull();
    expect((await gh.listCheckRuns({ owner: "o", name: "r" }, "abc"))[0]?.conclusion).toBe(
      "success",
    );
    // Commit statuses (the status API external CIs report through) from the combined status.
    expect(await gh.listCommitStatuses({ owner: "o", name: "r" }, "abc")).toEqual([
      { id: 9, context: "ci/jenkins", state: "failure", targetUrl: "https://ci.test/9" },
    ]);
  });

  it("lists an org's, a user's and the token's repositories, following Link pagination", async () => {
    const gh = new GitHubHost({ token: "tok", baseUrl: s.url, pageSize: 2 });
    const org = await gh.listRepos({ org: "acme" });
    expect(org.map((r) => r.fullName)).toEqual(["acme/alpha", "acme/beta", "acme/gamma"]);
    const pages = s.seen.filter((x) => x.url.startsWith("/orgs/acme/repos")).map((x) => x.url);
    expect(pages).toEqual(["/orgs/acme/repos?per_page=2", "/orgs/acme/repos?per_page=2&page=2"]);
    const user = await new GitHubHost({ token: "tok", baseUrl: s.url }).listRepos({ user: "bob" });
    expect(user.map((r) => r.fullName)).toEqual(["bob/notes"]);
    const mine = await new GitHubHost({ token: "tok", baseUrl: s.url }).listRepos();
    expect(mine.map((r) => r.fullName)).toEqual(["alice/mine", "acme/alpha"]);
    expect(() => new GitHubHost({ token: "tok", baseUrl: s.url, pageSize: 0 })).toThrow(/pageSize/);
  });

  it("never sends the token to a Link URL on another origin; the release upload origin is the one opt-in", async () => {
    const other = await otherOrigin();
    s.other.url = other.url;
    try {
      const gh = new GitHubHost({ token: "tok", baseUrl: s.url });
      // The next page the host names is on another origin: the listing stops there, with the
      // host's answer as the reason, and that origin sees no request at all.
      await expect(gh.listRepos({ org: "leaky" })).rejects.toMatchObject({
        code: "provider_error",
        message: expect.stringMatching(/another origin/),
      });
      expect(other.seen).toEqual([]);
      // Release assets go to the upload origin GitHub hands out (uploads.github.com on
      // github.com): the explicit opt-in, and the only one.
      const up = await gh.uploadReleaseAsset(
        { owner: "o", name: "r" },
        5,
        "a.zip",
        new Uint8Array(3),
      );
      expect(up.name).toBe("a.zip");
      expect(other.seen.map((x) => [x.method, x.url])).toEqual([
        ["POST", "/uploads/5/assets?name=a.zip"],
      ]);
      expect(other.seen[0]?.headers.authorization).toBe("Bearer tok");
    } finally {
      other.server.close();
      s.other.url = "";
    }
  });

  it("maps errors to codes and waits once for a rate-limit reset", async () => {
    const clock = new SimulatedClock(Date.now());
    const gh = new GitHubHost({ token: "tok", baseUrl: s.url, clock });
    await expect(gh.getRepo({ owner: "o", name: "missing" })).rejects.toMatchObject({
      code: "not_found",
    });
    s.rateLimitOnce.on = true;
    const p = gh.whoAmI();
    await new Promise((r) => setTimeout(r, 20));
    await clock.advance(1_200);
    expect((await p).login).toBe("alice");
    await expect(
      new GitHubHost({ token: "tok", baseUrl: s.url, clock }).getRepo({
        owner: "flaky",
        name: "x",
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(() => new GitHubHost({ token: "" })).toThrow(/needs a token/);
  });

  // live-early (W8j-stf-sourcewords): a refusal that says when to ask again carries when, so the
  // skills panel can say when GitHub's limit lifts; one without Retry-After carries no time.
  // live-early fixup (the review's blocking finding 1): GitHub's secondary rate limit is a rate
  // limit (`provider_rate_limit`, retryable, `resetAt` from its Retry-After) as the primary limit
  // is, never `tool_not_allowed`: every reader of that code told the person the token had no
  // access (the pull request list: "The saved GitHub token cannot read o/r", with Connect
  // GitHub), the status issue writer stopped trying ("no_permission"), and a role read failed
  // closed as "none". Before the fix the code was `tool_not_allowed` here.
  it("a 403 for GitHub's secondary rate limit is a rate limit that keeps GitHub's words and says when it lifts from its Retry-After", async () => {
    const clock = new SimulatedClock("2026-03-05T13:05:00.000Z");
    // A Retry-After longer than the host waits: it gives up at once and says when.
    const gh = new GitHubHost({ token: "tok", baseUrl: s.url, clock, maxRateLimitWaitSec: 60 });
    const refused = await gh.getRepo({ owner: "o", name: "secondary" }).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(ForerunnerError);
    expect(refused).toMatchObject({
      code: "provider_rate_limit",
      retryable: true,
      message:
        "GET /repos/o/secondary -> 403: You have exceeded a secondary rate limit. Please wait a few minutes before you try again.",
      details: { status: 403, path: "/repos/o/secondary", resetAt: "2026-03-05T13:07:00.000Z" },
    });
    expect(issueRefusalOf(refused)).toBe("rate_limited");
    const bare = await gh.getRepo({ owner: "o", name: "secondary-bare" }).catch((e: unknown) => e);
    expect(bare).toMatchObject({ code: "provider_rate_limit", retryable: true });
    // live-early fixup 2: the limit says it is GitHub's and that the refused request was a read.
    expect((bare as ForerunnerError).details).toEqual({
      status: 403,
      path: "/repos/o/secondary-bare",
      github: true,
      use: "reads",
    });
    // GitHub's 429 and its older words for the same limit.
    const many = await gh.getRepo({ owner: "o", name: "secondary-429" }).catch((e: unknown) => e);
    expect(many).toMatchObject({
      code: "provider_rate_limit",
      details: { status: 429, resetAt: "2026-03-05T13:15:00.000Z" },
    });
    const abuse = await gh.getRepo({ owner: "o", name: "abuse" }).catch((e: unknown) => e);
    expect(abuse).toMatchObject({ code: "provider_rate_limit", details: { status: 403 } });
    // A 403 that is no limit stays a refusal.
    const forbidden = await gh.getRepo({ owner: "o", name: "forbidden" }).catch((e: unknown) => e);
    expect(forbidden).toMatchObject({ code: "tool_not_allowed", details: { status: 403 } });
    expect(issueRefusalOf(forbidden)).toBe("no_permission");
  });

  // live-early fixup 2 (W8j-stf-sourcewords): every reader says whether GitHub limited a read or
  // a change, and when it lifts. Before: no limit said which it was (so a refused close, merge or
  // status issue write read as "GitHub's limit on reads"), GitHub's primary limit as a 429 carried
  // no time it lifts (it read as the secondary limit), and GraphQL's limit carried none either.
  it("a limit says whether GitHub refused a read or a change, and a 429 with no requests left or GraphQL's RATE_LIMITED says when it lifts", async () => {
    const clock = new SimulatedClock("2026-03-05T13:05:00.000Z");
    const gh = new GitHubHost({ token: "tok", baseUrl: s.url, clock, maxRateLimitWaitSec: 60 });
    const read = await gh.getRepo({ owner: "o", name: "secondary" }).catch((e: unknown) => e);
    expect(read).toMatchObject({
      code: "provider_rate_limit",
      details: { github: true, use: "reads", resetAt: "2026-03-05T13:07:00.000Z" },
    });
    const write = await gh
      .createIssue({ owner: "o", name: "secondary" }, { title: "Status", body: "b" })
      .catch((e: unknown) => e);
    expect(write).toMatchObject({
      code: "provider_rate_limit",
      retryable: true,
      details: {
        status: 403,
        github: true,
        use: "changes",
        resetAt: "2026-03-05T13:15:00.000Z",
      },
    });
    const primary = await gh.getRepo({ owner: "o", name: "primary-429" }).catch((e: unknown) => e);
    expect(primary).toMatchObject({
      code: "provider_rate_limit",
      message: "GitHub API rate limit exceeded",
      details: {
        status: 429,
        github: true,
        use: "reads",
        resetAt: "2026-03-05T14:05:00.000Z",
      },
    });
    const graphql = await gh
      .graphql("mutation AddItem { addProjectV2ItemById { item { id } } }", {})
      .catch((e: unknown) => e);
    expect(graphql).toMatchObject({
      code: "provider_rate_limit",
      details: { github: true, use: "changes", resetAt: "2026-03-05T13:15:00.000Z" },
    });
  });

  it("a short Retry-After on GitHub's secondary limit is waited out once, as the primary limit's reset is", async () => {
    const gh = new GitHubHost({ token: "tok", baseUrl: s.url, clock: new SystemClock() });
    const before = s.seen.filter((x) => x.url === "/repos/o/secondary-once").length;
    expect((await gh.getRepo({ owner: "o", name: "secondary-once" })).name).toBe("secondary-once");
    expect(s.seen.filter((x) => x.url === "/repos/o/secondary-once").length - before).toBe(2);
  }, 15_000);
});

describe("MemoryGitHost merge", () => {
  it("refuses a merge pinned to a head the PR no longer has, merges the pinned one", async () => {
    const host = new MemoryGitHost("alice");
    const repo = { owner: "o", name: "r" };
    await host.createRepo({ ...repo, private: true });
    const pr = await host.createPullRequest(repo, {
      title: "t",
      body: "",
      head: "f",
      base: "main",
    });
    const moved = await host.mergePullRequest(repo, pr.number, { sha: "not-the-head" });
    expect(moved).toMatchObject({ merged: false });
    expect(moved.message).toContain("Head branch was modified");
    expect((await host.getPullRequest(repo, pr.number)).state).toBe("open");
    const ok = await host.mergePullRequest(repo, pr.number, { sha: pr.head.sha });
    expect(ok.merged).toBe(true);
  });
});

describe("GitHubHost when GitHub cannot be reached (U-053)", () => {
  const token = ["github_pat_", "unreachable_", "9".repeat(40)].join(""); // not-a-secret

  it("says what failed (DNS, refused, a proxy's certificate), not only 'fetch failed'", async () => {
    const host = new GitHubHost({
      token,
      baseUrl: "https://api.github.test",
      fetchImpl: (async () => {
        throw new TypeError("fetch failed", {
          cause: Object.assign(new Error("getaddrinfo ENOTFOUND api.github.test"), {
            code: "ENOTFOUND",
          }),
        });
      }) as typeof fetch,
    });
    const err = await host.getRepo({ owner: "o", name: "r" }).then(
      () => null,
      (e: unknown) => e as Error & { code?: string },
    );
    expect(err?.code).toBe("provider_error");
    expect(err?.message).toContain("could not find the server (DNS)");
    expect(err?.message).toContain("ENOTFOUND");
    expect(err?.message).not.toContain(token);
  });

  it("a token the runtime cannot send is described without the token", async () => {
    // What fetch says about a header with a line break: it quotes the whole header.
    const host = new GitHubHost({
      token,
      baseUrl: "https://api.github.test",
      fetchImpl: (async () => {
        throw new TypeError(`Headers.append: "Bearer ${token}" is an invalid header value.`);
      }) as typeof fetch,
    });
    const err = await host.getRepo({ owner: "o", name: "r" }).then(
      () => null,
      (e: unknown) => e as Error,
    );
    expect(err?.message).toContain("a credential has a character that cannot be sent");
    expect(err?.message).not.toContain(token);
  });
});

describe("d1109-onerepo-join, run C: a GitHub that never answers (C2-left-10)", () => {
  it("a request that gets no answer fails as unreachable after the request timeout instead of waiting for ever", async () => {
    // fetch that never answers, ending only when its signal aborts (as a real fetch does).
    const hanging = ((_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      })) as typeof fetch;
    const gh = new GitHubHost({
      token: "t",
      baseUrl: "http://github.test",
      fetchImpl: hanging,
      requestTimeoutMs: 50,
    });
    const started = Date.now();
    await expect(gh.getRepo({ owner: "o", name: "kite" })).rejects.toThrow(
      "GitHub API at http://github.test did not answer in time",
    );
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});

describe("d1109-onerepo-join, run C: the stand-in reads owner and name as GitHub does (C2-left-12)", () => {
  it("finds a repository and its files whatever the letters' case, and keeps the name as made", async () => {
    // GitHub's owner and name are case-insensitive; the stand-in answered "repo O/Kite not
    // found" for o/kite, so a check through it disagreed with one through GitHub.
    const host = new MemoryGitHost("alice");
    await host.createRepo({ owner: "o", name: "kite", private: true });
    await host.putFile(
      { owner: "o", name: "kite" },
      { path: ".forerunner/project.json", content: "{}", message: "marker", branch: "main" },
    );
    const upper = { owner: "O", name: "Kite" };
    expect((await host.getRepo(upper)).fullName).toBe("o/kite");
    expect((await host.getFile(upper, ".forerunner/project.json"))?.content).toBe("{}");
    expect((await host.listRepos({ user: "O" })).map((r) => r.fullName)).toEqual(["o/kite"]);
    await expect(host.getRepo({ owner: "o", name: "kites" })).rejects.toThrow(
      "repo o/kites not found",
    );
  });
});

describe("l4-github-merge, run L4", () => {
  /** A fetch that answers 200 with headers at once, then never sends the body until aborted. */
  const stallingBody = ((_url: string, init?: RequestInit) =>
    Promise.resolve(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            init?.signal?.addEventListener("abort", () => controller.error(init.signal?.reason));
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    )) as typeof fetch;

  it("L4-github-120: a REST answer whose body stalls past the request timeout is GitHub not answering in time (retryable, no token), never a plain abort", async () => {
    const marker = ["sent", "with", "every", "call"].join("-");
    const gh = new GitHubHost({
      token: marker,
      baseUrl: "http://github.test",
      fetchImpl: stallingBody,
      requestTimeoutMs: 50,
    });
    const err = await gh.getRepo({ owner: "o", name: "kite" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ForerunnerError);
    expect((err as ForerunnerError).code).toBe("provider_error");
    expect((err as ForerunnerError).retryable).toBe(true);
    expect((err as Error).message).toBe("GitHub API at http://github.test did not answer in time");
    expect(JSON.stringify(err)).not.toContain(marker);
    expect(String((err as Error).stack ?? "")).not.toContain(marker);
  });

  it("L4-github-120: the same for a GraphQL call", async () => {
    const gh = new GitHubHost({
      token: "t",
      baseUrl: "http://github.test",
      fetchImpl: stallingBody,
      requestTimeoutMs: 50,
    });
    const err = await gh.graphql("query { viewer { login } }", {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ForerunnerError);
    expect((err as ForerunnerError).code).toBe("provider_error");
    expect((err as ForerunnerError).retryable).toBe(true);
    expect((err as Error).message).toBe("GitHub API at http://github.test did not answer in time");
  });
});
