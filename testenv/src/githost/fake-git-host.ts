/**
 * FakeGitHost: an in-process GitHub stand-in. REST API in GitHub's shapes (Hono on
 * @hono/node-server, 127.0.0.1 on an ephemeral port), git smart HTTP through
 * `git http-backend`, token scopes and permissions, rate limits, webhooks with HMAC
 * signatures and an admin API for seeding. See docs/maintainers/testing.md, "Fake git host".
 */
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import {
  type Clock,
  errorMessage,
  ForerunnerError,
  join,
  log,
  redact,
  systemClock,
} from "@forerunner/platform";
import { createAdaptorServer } from "@hono/node-server";
import { Hono } from "hono";
import {
  canSeeRepo,
  checkRepoAccess,
  newTokenValue,
  normaliseRepoPattern,
  RateLimiter,
  type TokenRecord,
} from "./auth.ts";
import { handleGitHttp } from "./cgi.ts";
import { gh007PreReceiveHook } from "./gh007.ts";
import { locateHttpBackend } from "./git.ts";
import { type AuthContext, DOCS_URL, type HostContext, type HostEnv, HttpError } from "./http.ts";
import { LOGIN_NAME, RepoOps } from "./ops.ts";
import { INSTALLATION_TOKEN_TTL_MS, registerAppRoutes } from "./routes-app.ts";
import { registerCheckRoutes } from "./routes-checks.ts";
import { registerCollaboratorRoutes } from "./routes-collaborators.ts";
import { registerGraphqlRoutes } from "./routes-graphql.ts";
import { registerIssueRoutes } from "./routes-issues.ts";
import { registerProjectRoutes } from "./routes-projects.ts";
import { registerPullRoutes } from "./routes-pulls.ts";
import { registerReleaseRoutes } from "./routes-releases.ts";
import { registerRepoRoutes } from "./routes-repos.ts";
import {
  HostStore,
  type InstallationRecord,
  type Json,
  type RepoRecord,
  type UserRecord,
} from "./store.ts";
import type {
  CollaboratorRole,
  CreateAppInput,
  CreateInstallationInput,
  CreateOrgInput,
  CreateRepoInput,
  CreateTokenInput,
  CreateUserInput,
  FakeGitHostOptions,
  HostEvent,
  IssuedToken,
  OrgBasePermission,
  PermissionLevel,
  RepoPermission,
  RequestLogEntry,
  SeedCommitResult,
  WebhookDelivery,
} from "./types.ts";
import { WebhookDispatcher } from "./webhooks.ts";

const logger = log("testenv:githost");

const GIT_PATH = /^\/([^/]+)\/([^/]+)\.git(\/.*)?$/;

export interface RepoSummary {
  id: number;
  owner: string;
  name: string;
  fullName: string;
  private: boolean;
  defaultBranch: string;
  htmlUrl: string;
  cloneUrl: string;
  /** The bare repository directory on disk. */
  dir: string;
}

export interface UserSummary {
  id: number;
  login: string;
  type: "User" | "Organization";
}

/** GitHub's secondary rate limit, as `FakeGitHost.secondaryLimit` answers it. */
export interface SecondaryLimit {
  /** 403 (GitHub's usual answer) or 429. */
  status: 403 | 429;
  /** Seconds in the answer's Retry-After; absent, GitHub's answer without one. */
  retryAfterSec?: number;
  /** Only requests with this method (GET, POST, PATCH, PUT, DELETE); all when absent. */
  method?: string;
  /** Only requests whose path matches; all when absent. */
  path?: RegExp;
  /** Only this many answers, then the limit clears itself; every request while absent. */
  times?: number;
}

/**
 * U-110 (W8j-lce-paidlimit): GitHub's primary rate limit on chosen requests, as
 * `FakeGitHost.primaryLimit` answers it: no requests left (`X-RateLimit-Remaining: 0`) until
 * `X-RateLimit-Reset`, `resetSec` seconds after the answer, with a 403 (GitHub's usual answer)
 * or a 429.
 */
export interface PrimaryLimit {
  status: 403 | 429;
  /** Seconds from the answer to the reset GitHub names (`X-RateLimit-Reset`). */
  resetSec: number;
  /** Only requests with this method (GET, POST, PATCH, PUT, DELETE); all when absent. */
  method?: string;
  /** Only requests whose path matches; all when absent. */
  path?: RegExp;
  /** Only this many answers, then the limit clears itself; every request while absent. */
  times?: number;
}

/** GitHub's own words for its secondary rate limit (REST). */
export const SECONDARY_LIMIT_MESSAGE =
  "You have exceeded a secondary rate limit. Please wait a few minutes before you try again. If you reach out to GitHub Support for help, please include the request ID.";

export class FakeGitHost {
  readonly clock: Clock;
  readonly store: HostStore;
  readonly ops: RepoOps;
  readonly rootDir: string;
  private readonly app: Hono<HostEnv>;
  private readonly limiter: RateLimiter;
  private readonly dispatcher: WebhookDispatcher;
  private readonly pending = new Set<Promise<unknown>>();
  private server: Server | null = null;
  private httpBackend: string | null = null;
  /**
   * w8-shared-repo (W8-repo-2): the addresses each account keeps private with GitHub's "Block
   * command line pushes that expose my email", by lower-case login (`setEmailPrivate`).
   */
  private readonly privateEmails = new Map<string, Set<string>>();
  private requestCounter = 0;
  private baseUrlValue = "";
  /**
   * live-early fixup 2 (W8j-stf-sourcewords): GitHub's secondary rate limit, on demand. While
   * set, each API request that matches (`method`, `path`) is answered as GitHub answers its
   * secondary limit: `status` (403 or 429), GitHub's message, and `Retry-After: retryAfterSec`
   * when given; with `times`, only that many requests, then it clears itself. git over HTTP is
   * never limited (GitHub's secondary limit is the API's). Off (null) by default; a test sets it
   * (`host.secondaryLimit = { status: 403, retryAfterSec: 600, method: "PATCH" }`).
   */
  secondaryLimit: SecondaryLimit | null = null;
  /**
   * U-110 (W8j-lce-paidlimit): GitHub's primary rate limit on chosen requests, on demand. While
   * set, each API request that matches (`method`, `path`) is answered as GitHub answers a token
   * with no requests left: `status` (403 or 429), GitHub's message, `X-RateLimit-Remaining: 0`
   * and `X-RateLimit-Reset` `resetSec` seconds on; with `times`, only that many requests, then it
   * clears itself. git over HTTP is never limited. Off (null) by default; a test sets it
   * (`host.primaryLimit = { status: 403, resetSec: 3600, method: "POST", path: /\/pulls$/ }`).
   */
  primaryLimit: PrimaryLimit | null = null;

  private constructor(opts: FakeGitHostOptions) {
    this.clock = opts.clock ?? systemClock;
    this.rootDir = opts.rootDir;
    this.store = new HostStore(this.clock);
    this.ops = new RepoOps(this.store, this.clock, this.rootDir);
    this.limiter = new RateLimiter(this.clock, opts.rateLimit?.perHour ?? 5000);
    this.dispatcher = new WebhookDispatcher(this.clock);
    this.store.onEvent = (repo, event) => this.dispatcher.dispatch(event, repo.hooks.values());
    this.app = this.buildApp();
  }

  /** Start listening. `baseUrl` is `http://127.0.0.1:<port>` until `stop()`. */
  static async start(opts: FakeGitHostOptions): Promise<FakeGitHost> {
    const host = new FakeGitHost(opts);
    host.httpBackend = await locateHttpBackend();
    if (!host.httpBackend) logger.warn("git http-backend not found; git over HTTP is disabled");
    const server = createAdaptorServer({ fetch: host.app.fetch }) as Server;
    host.server = server;
    await new Promise<void>((resolveListen, reject) => {
      server.once("error", reject);
      server.listen(opts.port ?? 0, opts.host ?? "127.0.0.1", () => {
        server.off("error", reject);
        resolveListen();
      });
    });
    const addr = server.address();
    if (!addr || typeof addr === "string")
      throw new ForerunnerError("internal", "fake git host: no address");
    host.baseUrlValue = `http://${addr.address}:${addr.port}`;
    host.store.baseUrl = host.baseUrlValue;
    return host;
  }

  get baseUrl(): string {
    return this.baseUrlValue;
  }

  /** False when `git http-backend` could not be located; git over HTTP then answers 503. */
  get gitHttpAvailable(): boolean {
    return this.httpBackend !== null;
  }

  async stop(): Promise<void> {
    await this.settle();
    const server = this.server;
    this.server = null;
    if (!server) return;
    await new Promise<void>((resolveClose) => {
      server.close(() => resolveClose());
      server.closeAllConnections();
    });
  }

  /** Wait for post-push processing and every webhook delivery started so far. */
  async settle(): Promise<void> {
    while (this.pending.size > 0) await Promise.all([...this.pending]);
    await this.dispatcher.flush();
    while (this.pending.size > 0) await Promise.all([...this.pending]);
  }

  // ---- admin API -----------------------------------------------------------------------------

  createUser(input: CreateUserInput): UserSummary {
    return this.addAccount(input.login, "User", input.name, input.email, []);
  }

  createOrg(input: CreateOrgInput): UserSummary {
    const org = this.addAccount(
      input.login,
      "Organization",
      input.name,
      undefined,
      input.members ?? [],
    );
    if (input.basePermission) this.setOrgBasePermission(input.login, input.basePermission);
    return org;
  }

  /**
   * What a member may do in every repository of the organisation (Settings -> Member
   * privileges -> Base permissions; w8-issue-host): `write` (the default), `read` (members see
   * and read private repositories, every write but an issue or a comment is 403) or `none`.
   */
  setOrgBasePermission(org: string, permission: OrgBasePermission): void {
    const o = this.store.user(org);
    if (o?.type !== "Organization") throw new ForerunnerError("not_found", `org ${org} not found`);
    o.basePermission = permission;
  }

  addMember(org: string, login: string): void {
    const o = this.store.user(org);
    if (o?.type !== "Organization") throw new ForerunnerError("not_found", `org ${org} not found`);
    if (!this.store.user(login)) throw new ForerunnerError("not_found", `user ${login} not found`);
    o.members.add(login.toLowerCase());
  }

  /**
   * Takes `login` out of the organisation (w8-shared-repo, W8-repo-4): its repositories then give
   * the person only what a collaborator role on them gives (`setCollaboratorRole`).
   */
  removeMember(org: string, login: string): void {
    const o = this.store.user(org);
    if (o?.type !== "Organization") throw new ForerunnerError("not_found", `org ${org} not found`);
    o.members.delete(login.toLowerCase());
  }

  addCollaborator(repo: string, login: string): void {
    this.setCollaboratorRole(repo, login, "write");
  }

  /**
   * A collaborator's role on one repository, as its Settings -> Collaborators sets it
   * (w8-two-homes, for the access cases of a second person): `write` pushes, opens and merges
   * pull requests; `read` sees and reads a private repository, opens issues and comments, and
   * every other write answers 403, as on GitHub; `none` removes the person (a private repository
   * is 404 again). Org membership is separate. w8-issue-host adds the other roles GitHub has:
   * `admin` and `maintain` push as `write` does, `triage` reads as `read` does; the permission
   * read (GET /collaborators/:login/permission) answers the role's name.
   */
  setCollaboratorRole(repo: string, login: string, role: CollaboratorRole): void {
    const r = this.requireRepo(repo);
    if (!this.store.user(login)) throw new ForerunnerError("not_found", `user ${login} not found`);
    this.store.setRole(r, login, role);
  }

  /** w8-shared-repo (W8-repo-4): the invitations `login` has not answered yet, oldest first. */
  invitationsOf(login: string): { id: number; repo: string; role: CollaboratorRole }[] {
    return [...this.store.invitations.values()]
      .filter((i) => i.invitee.toLowerCase() === login.toLowerCase())
      .map((i) => ({ id: i.id, repo: i.repo.fullName, role: i.role }));
  }

  /**
   * GitHub's "Keep my email addresses private" with "Block command line pushes that expose my
   * email" (w8-shared-repo, W8-repo-2): a push by `login` whose new commits carry `email` (the
   * account's own address when not given) as author or committer is refused as GitHub refuses
   * it, "GH007: Your push would publish a private email address.", and nothing of it lands. A
   * commit with the account's noreply address goes through.
   */
  setEmailPrivate(login: string, email?: string): void {
    const user = this.store.user(login);
    if (!user) throw new ForerunnerError("not_found", `user ${login} not found`);
    const key = login.toLowerCase();
    const set = this.privateEmails.get(key) ?? new Set<string>();
    set.add((email ?? user.email).toLowerCase());
    this.privateEmails.set(key, set);
    const dir = this.hooksDir();
    mkdirSync(dir, { recursive: true });
    const lines = [...this.privateEmails].flatMap(([l, emails]) =>
      [...emails].map((e) => `${l} ${e}`),
    );
    writeFileSync(join(dir, "private-emails"), `${lines.join("\n")}\n`);
    const hook = join(dir, "pre-receive");
    writeFileSync(hook, gh007PreReceiveHook(join(dir, "private-emails").replace(/\\/g, "/")));
    chmodSync(hook, 0o755);
  }

  /** Where the stand-in's git hooks live (beside the repositories, never one of them). */
  private hooksDir(): string {
    return join(this.rootDir, ".fake-hooks");
  }

  /** The repository's "Issues" setting (`has_issues`; w8-issue-host): off, issue routes are 410. */
  setIssuesEnabled(repo: string | { owner: string; name: string }, enabled: boolean): void {
    this.requireRepo(repo).hasIssues = enabled;
  }

  /** The repository's pinned issues' numbers, in pin order (pinned through POST /graphql). */
  pinnedIssues(repo: string | { owner: string; name: string }): number[] {
    return [...this.requireRepo(repo).pinned];
  }

  createToken(input: CreateTokenInput): IssuedToken {
    const owner = this.store.user(input.owner);
    if (!owner) throw new ForerunnerError("not_found", `user ${input.owner} not found`);
    let record: TokenRecord;
    if (input.kind === "classic") {
      record = this.newToken(
        "classic",
        owner.login,
        input.scopes,
        {},
        ["*"],
        input.expiresAt ?? null,
        null,
      );
    } else if (input.kind === "fine_grained") {
      record = this.newToken(
        "fine_grained",
        owner.login,
        [],
        input.permissions,
        input.repos.map((r) => normaliseRepoPattern(r, owner.login)),
        input.expiresAt ?? null,
        null,
      );
    } else {
      const inst = this.store.installations.get(input.installationId);
      if (!inst)
        throw new ForerunnerError("not_found", `installation ${input.installationId} not found`);
      record = this.issueInstallationToken(inst, {
        repos: input.repos,
        permissions: input.permissions,
      });
    }
    return this.issued(record);
  }

  createApp(input: CreateAppInput): { id: number; slug: string } {
    if (!this.store.user(input.owner))
      throw new ForerunnerError("not_found", `user ${input.owner} not found`);
    const id = this.store.nextId();
    this.store.apps.set(id, {
      id,
      slug: input.slug,
      name: input.name ?? input.slug,
      owner: input.owner,
    });
    const bot = `${input.slug}[bot]`;
    if (!this.store.user(bot))
      this.addAccount(bot, "User", input.name ?? input.slug, undefined, [], true);
    return { id, slug: input.slug };
  }

  createInstallation(input: CreateInstallationInput): { id: number } {
    if (!this.store.apps.get(input.appId))
      throw new ForerunnerError("not_found", `app ${input.appId} not found`);
    if (!this.store.user(input.account))
      throw new ForerunnerError("not_found", `account ${input.account} not found`);
    const id = this.store.nextId();
    this.store.installations.set(id, {
      id,
      appId: input.appId,
      account: input.account,
      repos:
        input.repos === "all"
          ? "all"
          : input.repos.map((r) => normaliseRepoPattern(r, input.account)),
      permissions: { ...input.permissions },
    });
    return { id };
  }

  async createRepo(input: CreateRepoInput): Promise<RepoSummary> {
    const repo = await this.ops.createRepo(input);
    return this.summary(repo);
  }

  /** Commit files on a branch (created from the default branch when missing); emits `push`. */
  async seedCommit(
    repo: string | { owner: string; name: string },
    files: Record<string, string | Uint8Array | null>,
    message: string,
    branch?: string,
  ): Promise<SeedCommitResult> {
    const r = this.requireRepo(repo);
    const target = branch ?? r.defaultBranch;
    const sha = await this.ops.commitFiles(r, target, files, message, r.owner);
    return { sha, branch: target };
  }

  /**
   * w8-feed-tail (W8d-left-2): `user` opens a pull request from a branch of its fork
   * (`<user>/<name>`), as anyone who can read a public repository may on GitHub. The fork's
   * commit is kept on a branch of the stand-in's repository (`fork/<user>/<branch>`), as GitHub
   * keeps a fork pull request's head under the base's `refs/pull`; the API names the fork as the
   * head's repository and the author association GitHub derives.
   */
  async openForkPull(
    repo: string | { owner: string; name: string },
    input: {
      user: string;
      title: string;
      body: string;
      files: Record<string, string>;
      branch?: string;
    },
  ): Promise<{ number: number; headRepo: string }> {
    const r = this.requireRepo(repo);
    const ref = `fork/${input.user}/${input.branch ?? "patch-1"}`;
    await this.ops.commitFiles(r, ref, input.files, input.title, input.user);
    const issue = await this.ops.openPull(r, {
      title: input.title,
      body: input.body,
      head: ref,
      base: r.defaultBranch,
      draft: false,
      user: input.user,
    });
    const headRepo = `${input.user}/${r.name}`;
    issue.pull.headRepo = headRepo;
    return { number: issue.number, headRepo };
  }

  /**
   * The repository's merge settings, as its Settings page sets them (`allow_merge_commit`,
   * `allow_squash_merge`, `allow_rebase_merge`).
   */
  setMergeSettings(
    repo: string | { owner: string; name: string },
    settings: {
      allowMergeCommit?: boolean;
      allowSquashMerge?: boolean;
      allowRebaseMerge?: boolean;
    },
  ): void {
    const r = this.requireRepo(repo);
    if (settings.allowMergeCommit !== undefined) r.allowMergeCommit = settings.allowMergeCommit;
    if (settings.allowSquashMerge !== undefined) r.allowSquashMerge = settings.allowSquashMerge;
    if (settings.allowRebaseMerge !== undefined) r.allowRebaseMerge = settings.allowRebaseMerge;
  }

  /**
   * The rules of a ruleset on `branch`, in GitHub's shape (`[{ type: "pull_request",
   * parameters: { required_approving_review_count: 1 } }, ...]`); the merge applies them.
   */
  setBranchRules(
    repo: string | { owner: string; name: string },
    branch: string,
    rules: Record<string, unknown>[],
  ): void {
    this.requireRepo(repo).branchRules.set(branch, rules as never);
  }

  /**
   * Classic branch protection on `branch`, in GitHub's shape (`required_pull_request_reviews`,
   * `required_status_checks`, `enforce_admins`, ...); null removes it. The merge applies it to
   * everyone but an admin unless `enforce_admins.enabled`.
   */
  setBranchProtection(
    repo: string | { owner: string; name: string },
    branch: string,
    protection: Record<string, unknown> | null,
  ): void {
    const r = this.requireRepo(repo);
    if (protection) r.protection.set(branch, protection as never);
    else r.protection.delete(branch);
  }

  repo(repo: string | { owner: string; name: string }): RepoSummary | null {
    const r =
      typeof repo === "string"
        ? this.store.repoByFullName(repo)
        : this.store.repo(repo.owner, repo.name);
    return r ? this.summary(r) : null;
  }

  /** Clone URL with the token embedded the way GitHub documents it (`x-access-token:<token>@`). */
  cloneUrl(repo: string | { owner: string; name: string }, token?: string): string {
    const r = this.requireRepo(repo);
    const url = new URL(`${this.baseUrl}/${r.fullName}.git`);
    if (token) {
      url.username = "x-access-token";
      url.password = token;
    }
    return url.toString();
  }

  events(): HostEvent[] {
    return [...this.store.events];
  }

  deliveries(): WebhookDelivery[] {
    return [...this.dispatcher.deliveries];
  }

  requests(): RequestLogEntry[] {
    return [...this.store.requests];
  }

  // ---- internals -----------------------------------------------------------------------------

  private addAccount(
    login: string,
    type: "User" | "Organization",
    name: string | undefined,
    email: string | undefined,
    members: string[],
    allowBotSuffix = false,
  ): UserSummary {
    const plain = allowBotSuffix ? login.replace(/\[bot\]$/, "") : login;
    if (!LOGIN_NAME.test(plain)) throw new ForerunnerError("validation", `invalid login: ${login}`);
    if (this.store.user(login))
      throw new ForerunnerError("validation", `account ${login} already exists`);
    for (const m of members) {
      if (!this.store.user(m)) throw new ForerunnerError("not_found", `user ${m} not found`);
    }
    const u: UserRecord = {
      id: this.store.nextId(),
      login,
      name: name ?? login,
      email: email ?? `${login.replace(/\[bot\]$/, "")}@users.noreply.fake-git-host`,
      type,
      members: new Set(members.map((m) => m.toLowerCase())),
      createdAt: this.clock.nowIso(),
    };
    this.store.users.set(login.toLowerCase(), u);
    return { id: u.id, login: u.login, type: u.type };
  }

  private newToken(
    kind: TokenRecord["kind"],
    owner: string,
    scopes: string[],
    permissions: Partial<Record<RepoPermission, PermissionLevel>>,
    repos: string[],
    expiresAt: string | null,
    installationId: number | null,
  ): TokenRecord {
    const record: TokenRecord = {
      id: this.store.nextId(),
      value: newTokenValue(kind),
      kind,
      owner,
      scopes: [...scopes],
      permissions: { ...permissions },
      repos,
      expiresAt: expiresAt ? new Date(expiresAt).getTime() : null,
      installationId,
      createdAt: this.clock.nowIso(),
    };
    this.store.tokens.set(record.value, record);
    this.store.tokensById.set(record.id, record);
    return record;
  }

  private issueInstallationToken(
    inst: InstallationRecord,
    narrow: { repos?: string[]; permissions?: Partial<Record<RepoPermission, PermissionLevel>> },
  ): TokenRecord {
    const appRec = this.store.apps.get(inst.appId);
    const bot = appRec ? `${appRec.slug}[bot]` : inst.account;
    const repos = narrow.repos
      ? narrow.repos.map((r) => normaliseRepoPattern(r, inst.account))
      : inst.repos === "all"
        ? [`${inst.account.toLowerCase()}/*`]
        : [...inst.repos];
    const permissions = narrow.permissions ?? inst.permissions;
    return this.newToken(
      "app_installation",
      bot,
      [],
      permissions,
      repos,
      new Date(this.clock.now() + INSTALLATION_TOKEN_TTL_MS).toISOString(),
      inst.id,
    );
  }

  private issued(t: TokenRecord): IssuedToken {
    return {
      id: t.id,
      token: t.value,
      kind: t.kind,
      owner: t.owner,
      scopes: [...t.scopes],
      permissions: { ...t.permissions },
      repos: [...t.repos],
      expiresAt: t.expiresAt ? new Date(t.expiresAt).toISOString() : null,
      installationId: t.installationId,
    };
  }

  private requireRepo(repo: string | { owner: string; name: string }): RepoRecord {
    const r =
      typeof repo === "string"
        ? this.store.repoByFullName(repo)
        : this.store.repo(repo.owner, repo.name);
    if (!r)
      throw new ForerunnerError(
        "not_found",
        `repo ${typeof repo === "string" ? repo : `${repo.owner}/${repo.name}`} not found`,
      );
    return r;
  }

  private summary(r: RepoRecord): RepoSummary {
    return {
      id: r.id,
      owner: r.owner,
      name: r.name,
      fullName: r.fullName,
      private: r.private,
      defaultBranch: r.defaultBranch,
      htmlUrl: `${this.baseUrl}/${r.fullName}`,
      cloneUrl: `${this.baseUrl}/${r.fullName}.git`,
      dir: r.dir,
    };
  }

  private track<T>(p: Promise<T>): void {
    const wrapped = p
      .catch((e: unknown) =>
        logger.warn("post-request work failed", { error: redact(errorMessage(e)) }),
      )
      .finally(() => this.pending.delete(wrapped));
    this.pending.add(wrapped);
  }

  /** Parse the Authorization header into a token (or an app JWT). `bad` when it names nothing. */
  private parseAuth(header: string | undefined, path: string): AuthContext & { bad: boolean } {
    const empty: AuthContext & { bad: boolean } = {
      token: null,
      subject: this.store.subjectFor(null),
      login: null,
      appJwt: null,
      bad: false,
    };
    if (!header) return empty;
    const space = header.indexOf(" ");
    const scheme = (space === -1 ? header : header.slice(0, space)).toLowerCase();
    const rest = space === -1 ? "" : header.slice(space + 1).trim();
    let candidate = "";
    if (scheme === "token" || scheme === "bearer") candidate = rest;
    else if (scheme === "basic") {
      const decoded = Buffer.from(rest, "base64").toString("utf8");
      const colon = decoded.indexOf(":");
      const user = colon === -1 ? decoded : decoded.slice(0, colon);
      const pass = colon === -1 ? "" : decoded.slice(colon + 1);
      candidate = pass && pass !== "x-oauth-basic" ? pass : user;
    } else return { ...empty, bad: true };
    if (
      scheme === "bearer" &&
      (path === "/app" || path.startsWith("/app/")) &&
      candidate.split(".").length === 3
    ) {
      const payload = candidate.split(".")[1] ?? "";
      try {
        const json: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
        if (json && typeof json === "object") return { ...empty, appJwt: json as Json };
      } catch {
        // not a JWT after all; fall through to token lookup
      }
    }
    const token = this.store.tokens.get(candidate);
    if (!token) return { ...empty, bad: true };
    if (token.expiresAt !== null && this.clock.now() >= token.expiresAt)
      return { ...empty, bad: true };
    return {
      token,
      subject: this.store.subjectFor(token),
      login: token.owner,
      appJwt: null,
      bad: false,
    };
  }

  private buildApp(): Hono<HostEnv> {
    const app = new Hono<HostEnv>();
    const store = this.store;

    // request log + auth parsing
    app.use("*", async (c, next) => {
      const started = this.clock.monotonic();
      const parsed = this.parseAuth(c.req.header("authorization"), c.req.path);
      c.set("auth", parsed);
      c.set("rate", null);
      c.set("graphql", null);
      await next();
      this.requestCounter += 1;
      const url = new URL(c.req.url);
      const entry: RequestLogEntry = {
        id: this.requestCounter,
        at: this.clock.nowIso(),
        method: c.req.method,
        path: url.pathname,
        query: url.search.replace(/^\?/, ""),
        status: c.res.status,
        auth: parsed.token
          ? { kind: parsed.token.kind, login: parsed.token.owner, tokenId: parsed.token.id }
          : null,
        durationMs: Math.round(this.clock.monotonic() - started),
        ifNoneMatch: c.req.header("if-none-match") ?? null,
      };
      const graphql = c.get("graphql");
      if (graphql) entry.graphql = graphql;
      store.requests.push(entry);
      c.res.headers.set("X-GitHub-Request-Id", `FAKE:${entry.id}`);
    });

    // git smart HTTP
    app.use("*", async (c, next) => {
      const m = GIT_PATH.exec(c.req.path);
      if (!m) return next();
      return this.handleGit(c, m[1] ?? "", m[2] ?? "", m[3] ?? "/");
    });

    // API: credentials, rate limit, common headers
    app.use("*", async (c, next) => {
      const auth = c.get("auth") as AuthContext & { bad?: boolean };
      if (auth.bad) throw new HttpError(401, "Bad credentials");
      const key = auth.token ? `token:${auth.token.id}` : "anon:127.0.0.1";
      const counted = c.req.path !== "/rate_limit";
      let rate = counted
        ? this.limiter.consume(key)
        : { ...this.limiter.peek(key), exceeded: false };
      c.set("rate", rate);
      // live-early fixup 2: the secondary limit, when a test set it (before the primary one is
      // told: GitHub answers it with requests still left).
      const limit = this.secondaryLimit;
      if (
        limit &&
        (!limit.method || limit.method.toUpperCase() === c.req.method.toUpperCase()) &&
        (!limit.path || limit.path.test(c.req.path))
      ) {
        if (limit.times !== undefined) {
          limit.times -= 1;
          if (limit.times <= 0) this.secondaryLimit = null;
        }
        const res = c.json(
          {
            message: SECONDARY_LIMIT_MESSAGE,
            documentation_url: `${DOCS_URL}/overview/rate-limits-for-the-rest-api#about-secondary-rate-limits`,
          },
          limit.status,
        );
        if (limit.retryAfterSec !== undefined)
          res.headers.set("Retry-After", String(limit.retryAfterSec));
        return res;
      }
      // U-110: the primary limit on chosen requests, when a test set it.
      const primary = this.primaryLimit;
      if (
        primary &&
        (!primary.method || primary.method.toUpperCase() === c.req.method.toUpperCase()) &&
        (!primary.path || primary.path.test(c.req.path))
      ) {
        if (primary.times !== undefined) {
          primary.times -= 1;
          if (primary.times <= 0) this.primaryLimit = null;
        }
        const who = auth.token ? `user ID ${store.user(auth.token.owner)?.id ?? 0}` : "127.0.0.1";
        const res = c.json(
          {
            message: `API rate limit exceeded for ${who}.`,
            documentation_url: `${DOCS_URL}/overview/resources-in-the-rest-api#rate-limiting`,
          },
          primary.status,
        );
        res.headers.set("X-RateLimit-Limit", String(rate.limit));
        res.headers.set("X-RateLimit-Remaining", "0");
        res.headers.set(
          "X-RateLimit-Reset",
          String(Math.floor(this.clock.now() / 1000) + primary.resetSec),
        );
        res.headers.set("X-RateLimit-Used", String(rate.limit));
        res.headers.set("X-RateLimit-Resource", "core");
        return res;
      }
      const setRateHeaders = (headers: Headers) => {
        headers.set("X-RateLimit-Limit", String(rate.limit));
        headers.set("X-RateLimit-Remaining", String(rate.remaining));
        headers.set("X-RateLimit-Reset", String(rate.reset));
        headers.set("X-RateLimit-Used", String(rate.used));
        headers.set("X-RateLimit-Resource", "core");
        headers.set("X-GitHub-Media-Type", "github.v3; format=json");
        if (auth.token?.kind === "classic") {
          headers.set("X-OAuth-Scopes", auth.token.scopes.join(", "));
          headers.set("X-Accepted-OAuth-Scopes", "");
        }
      };
      if (rate.exceeded) {
        const who = auth.token ? `user ID ${store.user(auth.token.owner)?.id ?? 0}` : "127.0.0.1";
        const res = c.json(
          {
            message: `API rate limit exceeded for ${who}. (But here's the good news: Authenticated requests get a higher rate limit. Check out the documentation for more details.)`,
            documentation_url: `${DOCS_URL}/overview/resources-in-the-rest-api#rate-limiting`,
          },
          403,
        );
        setRateHeaders(res.headers);
        res.headers.set(
          "Retry-After",
          String(Math.max(1, rate.reset - Math.floor(this.clock.now() / 1000))),
        );
        return res;
      }
      await next();
      // w8-issue-host: as on GitHub, a conditional request answered 304 does not count.
      if (counted && c.res.status === 304) rate = { ...this.limiter.refund(key), exceeded: false };
      setRateHeaders(c.res.headers);
    });

    // ETags (w8-issue-host, W8-host-3): every JSON answer to a GET carries the ETag of its body,
    // and a request whose If-None-Match names it is answered 304 with no body, as GitHub does.
    app.use("*", async (c, next) => {
      await next();
      if (c.req.method !== "GET" || c.res.status !== 200) return;
      if (!(c.res.headers.get("content-type") ?? "").includes("application/json")) return;
      const text = await c.res.clone().text();
      const etag = `W/"${createHash("sha1").update(text).digest("hex")}"`;
      const asked = (c.req.header("if-none-match") ?? "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      if (asked.includes(etag) || asked.includes("*")) {
        const headers = new Headers(c.res.headers);
        headers.delete("content-type");
        headers.delete("content-length");
        headers.set("ETag", etag);
        c.res = new Response(null, { status: 304, headers });
        return;
      }
      c.res.headers.set("ETag", etag);
    });

    const ctx = {
      store,
      ops: this.ops,
      issueInstallationToken: (
        inst: InstallationRecord,
        narrow: Parameters<FakeGitHost["issueInstallationToken"]>[1],
      ) => this.issueInstallationToken(inst, narrow),
    };
    registerRepoRoutes(app, ctx);
    registerPullRoutes(app, ctx);
    registerIssueRoutes(app, ctx);
    registerReleaseRoutes(app, ctx);
    registerCheckRoutes(app, ctx);
    registerProjectRoutes(app, ctx);
    registerAppRoutes(app, ctx);
    registerCollaboratorRoutes(app, ctx);
    registerGraphqlRoutes(app, ctx);

    app.notFound((c) => c.json({ message: "Not Found", documentation_url: DOCS_URL }, 404));
    app.onError((err, c) => {
      if (err instanceof HttpError) {
        const res = c.json(err.body(), err.status);
        if (err.status === 401) res.headers.set("WWW-Authenticate", 'Basic realm="GitHub"');
        return res;
      }
      const message = redact(errorMessage(err));
      logger.error("unhandled error", { path: c.req.path, error: message });
      return c.json({ message: `Internal error: ${message}`, documentation_url: DOCS_URL }, 500);
    });
    return app;
  }

  private async handleGit(
    c: HostContext,
    ownerSeg: string,
    nameSeg: string,
    rest: string,
  ): Promise<Response> {
    const auth = c.get("auth") as AuthContext & { bad?: boolean };
    const unauthorized = () =>
      new Response("Authentication required\n", {
        status: 401,
        headers: { "WWW-Authenticate": 'Basic realm="GitHub"', "Content-Type": "text/plain" },
      });
    if (auth.bad) return unauthorized();
    // GitHub's git endpoint authenticates Basic only: `bearer` / `token` answer 401 "invalid
    // credentials" there even for a token the REST API accepts (github.com, 2026-10-26).
    const header = c.req.header("authorization");
    if (header && !/^basic\s/i.test(header)) {
      return new Response("invalid credentials", {
        status: 401,
        headers: { "WWW-Authenticate": 'Basic realm="GitHub"', "Content-Type": "text/plain" },
      });
    }
    const repo = this.store.repo(decodeURIComponent(ownerSeg), decodeURIComponent(nameSeg));
    const service =
      c.req.query("service") ??
      (rest.endsWith("/git-receive-pack") ? "git-receive-pack" : "git-upload-pack");
    const isWrite = service === "git-receive-pack";
    if (!repo || !canSeeRepo(auth.subject, repo)) {
      return auth.token
        ? new Response("Repository not found.\n", {
            status: 404,
            headers: { "Content-Type": "text/plain" },
          })
        : unauthorized();
    }
    const decision = checkRepoAccess(auth.subject, repo, "contents", isWrite ? "write" : "read");
    if (decision === "unauthenticated") return unauthorized();
    if (decision !== "ok") {
      return new Response(
        isWrite
          ? "Write access to repository not granted.\n"
          : "Read access to repository not granted.\n",
        {
          status: 403,
          headers: { "Content-Type": "text/plain" },
        },
      );
    }
    if (!this.httpBackend) {
      return new Response("git http-backend is not available on this machine\n", {
        status: 503,
        headers: { "Content-Type": "text/plain" },
      });
    }
    const body = c.req.method === "POST" ? new Uint8Array(await c.req.arrayBuffer()) : null;
    const before = isWrite && c.req.method === "POST" ? await this.ops.refSnapshot(repo) : null;
    const url = new URL(c.req.url);
    const { response, done } = await handleGitHttp(this.httpBackend, {
      rootDir: this.rootDir,
      pathInfo: `/${repo.owner}/${repo.name}.git${rest}`,
      method: c.req.method,
      query: url.search.replace(/^\?/, ""),
      headers: c.req.raw.headers,
      body,
      remoteUser: auth.login,
      serverName: url.hostname,
      serverPort: url.port,
      // w8-shared-repo (GH007): the email privacy check runs only once an account keeps one.
      ...(isWrite && this.privateEmails.size > 0 ? { hooksPath: this.hooksDir() } : {}),
    });
    if (before) {
      const pusher = auth.login ?? repo.owner;
      this.track(
        done.then(async ({ code, stderr }) => {
          if (code !== 0)
            logger.debug("git-receive-pack exited non-zero", { code, stderr: redact(stderr) });
          const after = await this.ops.refSnapshot(repo);
          await this.ops.applyRefChanges(repo, before, after, pusher);
        }),
      );
    }
    return response;
  }
}
