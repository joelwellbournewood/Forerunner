import { createHash } from "node:crypto";
import {
  type Clock,
  describeNetworkError,
  ForerunnerError,
  systemClock,
} from "@forerunner/platform";
import {
  buildSetFieldsMutation,
  DEFAULT_OPTION_COLOR,
  type FieldWrite,
  fieldKindOf,
  GQL_ADD_DRAFT,
  GQL_ARCHIVE_ITEM,
  GQL_COMMENT_EDITS,
  GQL_CREATE_FIELD,
  GQL_CREATE_PROJECT,
  GQL_FIELDS,
  GQL_ITEMS,
  GQL_OWNER_PROJECTS,
  GQL_PIN_ISSUE,
  GQL_PINNED_ISSUES,
  GQL_UNARCHIVE_ITEM,
  GQL_UPDATE_DRAFT,
  GQL_UPDATE_FIELD_OPTIONS,
  graphqlUrlFor,
} from "./github-graphql.ts";
import {
  accountTypeOf,
  associationOf,
  type BranchRules,
  type CheckRunInfo,
  type CommentInfo,
  type CommitStatusInfo,
  type FileContent,
  FORERUNNER_TASK_ID_FIELD,
  type GitHost,
  type IssueCommentInfo,
  type IssueCommentsRead,
  type IssueInfo,
  type MergeMethod,
  markAgentText,
  PINNED_ISSUES_MAX,
  type PinResult,
  type ProjectFieldInfo,
  type ProjectFieldSpec,
  type ProjectInfo,
  type ProjectItemFields,
  type ProjectItemInfo,
  type ProjectItemInput,
  type PullRequestInfo,
  type ReleaseInfo,
  type RepoInfo,
  type RepoRef,
  type RepoRole,
  type ReviewCommentInfo,
  type ReviewInfo,
  roleOf,
  type UpsertItemResult,
  type WhoAmI,
} from "./types.ts";

/**
 * How many conditional reads the adapter remembers (w8-issue-host, W8-host-2): one entry per
 * URL and token, the least recently used dropped first. In memory only: a restart starts empty.
 */
export const ETAG_CACHE_MAX = 500;

/** One remembered answer: its ETag, its body and its `Link` header (a 304 carries neither). */
interface EtagEntry {
  etag: string;
  body: unknown;
  link: string | null;
}

/**
 * GitHub REST adapter. Works against api.github.com, GitHub Enterprise and the fake git host in
 * testenv (same shapes). The token comes from the runtime (vault by reference); this class
 * never logs it. Rate limits are respected: on 403 with X-RateLimit-Remaining: 0 it waits for
 * the reset (bounded) and retries once; 5xx retries with backoff.
 */
export interface GitHubOptions {
  token: string;
  /**
   * Where the token lives (the vault), read before every request (U-049): a token replaced in
   * the app is used by the next call, without a restart. `token` is the one read at compose; a
   * source that answers nothing (or throws) leaves the last token in use.
   */
  tokenSource?: () => Promise<string | null>;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  clock?: Clock;
  userAgent?: string;
  /** Max seconds to wait for a rate-limit reset before giving up. Default 120. */
  maxRateLimitWaitSec?: number;
  /** GraphQL endpoint (projects). Default: derived from baseUrl (`/graphql`, or `/api/graphql` on GHES). */
  graphqlUrl?: string;
  /** Items per page on list endpoints, 1 to 100 (GitHub's cap). Default 100. */
  pageSize?: number;
  /**
   * C2-left-10 (d1109-onerepo-join): how long one request waits for GitHub's answer before it
   * fails as unreachable (a GitHub that hangs rather than refuses ends like one that refuses, so
   * no caller waits for ever: a creation's link check, its docs scaffold, a merge). Default
   * `GITHUB_REQUEST_TIMEOUT_MS`.
   */
  requestTimeoutMs?: number;
}

/** How long one GitHub request waits for an answer before it fails (C2-left-10). */
export const GITHUB_REQUEST_TIMEOUT_MS = 30_000;

/** Bound on pages followed through `Link: rel="next"` (100 per page: 10,000 items). */
export const MAX_LIST_PAGES = 100;

/**
 * w8g-github-work (W8f-left-1): the `details.reason` of every error that says GitHub did not
 * answer (a refused connection, DNS, a timeout, a body cut short): the executor tells it apart
 * from an answer that refused, so the work goes on and is kept until GitHub answers.
 */
export const GITHUB_DID_NOT_ANSWER = "github_did_not_answer";

/**
 * live-early fixup (W8j-stf-sourcewords): GitHub's words for its secondary rate limit ("You have
 * exceeded a secondary rate limit", and the older "You have triggered an abuse detection
 * mechanism"), for a 403 that comes without a Retry-After.
 */
const SECONDARY_LIMIT_RE = /secondary rate limit|abuse detection|rate limit exceeded/i;

/**
 * live-early fixup 2: whether a request is a read or a change, for a rate limit's words (GET and
 * HEAD read; every other method changes something on GitHub).
 */
function useOf(method: string): "reads" | "changes" {
  return /^(?:GET|HEAD)$/i.test(method) ? "reads" : "changes";
}

/** A Retry-After in whole seconds as milliseconds, or null (absent, or a date GitHub never sends). */
function retryAfterMsOf(headers: Headers): number | null {
  const retryAfter = headers.get("retry-after")?.trim() ?? "";
  return /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : null;
}

/** The `next` URL of a GitHub `Link` header, or null when this was the last page. */
export function nextPageUrl(link: string | null | undefined): string | null {
  if (!link) return null;
  for (const part of link.split(",")) {
    const m = /<([^>]+)>\s*;\s*rel="next"/.exec(part.trim());
    if (m?.[1]) return m[1];
  }
  return null;
}

/**
 * Whether a list page holds as many items as its URL asked for (`per_page`, GitHub's default
 * 30): a full page may have items behind it (fixup-w8-issue-host).
 */
function fullPage(url: string, body: unknown): boolean {
  if (!Array.isArray(body)) return false;
  let perPage = 30;
  try {
    perPage = Number(new URL(url).searchParams.get("per_page") ?? 30) || 30;
  } catch {
    return false;
  }
  return body.length >= perPage;
}

/**
 * The URL of the page after `url` on a numbered list (`page`, 1 when absent), or null under a
 * cursor link (`after`, `before`, `cursor`), which has no number to count on from.
 */
function numberedPageAfter(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (["after", "before", "cursor"].some((p) => u.searchParams.has(p))) return null;
  const page = Number(u.searchParams.get("page") ?? 1);
  if (!Number.isInteger(page) || page < 1) return null;
  u.searchParams.set("page", String(page + 1));
  return u.toString();
}

/** `scheme://host[:port]` of a URL, or null when the text is not one. */
export function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

type Json = Record<string, unknown>;

interface GraphqlError {
  type?: string;
  message?: string;
  path?: (string | number)[];
}

/** What the host remembers about one mirrored item, keyed by Forerunner task id. */
interface ItemRef {
  itemId: string;
  contentId: string | null;
  kind: ProjectItemInfo["kind"];
  title: string;
  body: string;
  archived: boolean;
  fields: ProjectItemFields;
}

export class GitHubHost implements GitHost {
  readonly kind = "github" as const;
  readonly baseUrl: string;
  readonly graphqlUrl: string;
  private readonly f: typeof fetch;
  private readonly clock: Clock;
  private readonly headers: Record<string, string>;
  private readonly maxWait: number;
  private readonly requestTimeoutMs: number;
  private readonly pageSize: number;
  /** `baseUrl`'s origin: the one place the token goes (null when `baseUrl` is not a URL). */
  private readonly origin: string | null;
  private readonly tokenSource: (() => Promise<string | null>) | undefined;
  /** projectId -> field name (lower case) -> field. */
  private readonly fieldCache = new Map<string, Map<string, ProjectFieldInfo>>();
  /** projectId -> Forerunner task id -> item. Filled by one listing, kept up to date by writes. */
  private readonly itemIndex = new Map<string, Map<string, ItemRef>>();
  /** projectId -> items without a Forerunner task id (issues humans added); never written to. */
  private readonly unindexed = new Map<string, ItemRef[]>();
  /**
   * The conditional reads' copies (w8-issue-host, W8-host-2), keyed by a hash of the token and
   * the URL: a 304 is answered from here (GitHub does not count it against the rate limit), and
   * a replaced token never reads another token's copy. Never on disk.
   */
  private readonly etags = new Map<string, EtagEntry>();

  constructor(opts: GitHubOptions) {
    if (!opts.token) throw new ForerunnerError("provider_auth", "GitHub adapter needs a token");
    this.baseUrl = (opts.baseUrl ?? "https://api.github.com").replace(/\/$/, "");
    this.graphqlUrl = opts.graphqlUrl ?? graphqlUrlFor(this.baseUrl);
    this.f = opts.fetchImpl ?? fetch;
    this.clock = opts.clock ?? systemClock;
    this.maxWait = opts.maxRateLimitWaitSec ?? 120;
    this.requestTimeoutMs = opts.requestTimeoutMs ?? GITHUB_REQUEST_TIMEOUT_MS;
    const pageSize = opts.pageSize ?? 100;
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      throw new ForerunnerError("validation", "GitHub adapter: pageSize must be 1 to 100", {
        details: { pageSize },
      });
    }
    this.pageSize = pageSize;
    this.origin = originOf(this.baseUrl);
    this.tokenSource = opts.tokenSource;
    this.headers = {
      Authorization: `Bearer ${opts.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": opts.userAgent ?? "forerunner",
    };
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    opts: {
      raw?: Uint8Array;
      contentType?: string;
      allow404?: boolean;
      /** Sees the successful response before its body is read (pagination reads `Link`). */
      onResponse?: (res: Response) => void;
      /**
       * Lets an absolute URL on another origin through with the token. Only the release
       * upload (GitHub's own `upload_url`, `uploads.github.com`) says so; every other URL
       * the host hands out (a `Link` next page) must be on `baseUrl`'s origin, or the token
       * would follow whatever the host answers (ADR 0056, amendment of 2026-10-25).
       */
      otherOrigin?: boolean;
      /**
       * A conditional read (w8-issue-host): sent as `If-None-Match`; GitHub's 304 then returns
       * undefined after `onResponse` saw it, and the caller answers from its copy.
       */
      ifNoneMatch?: string;
    } = {},
  ): Promise<T> {
    const absolute = path.startsWith("http");
    if (absolute && !opts.otherOrigin) this.assertOwnOrigin(path);
    const url = absolute ? path : `${this.baseUrl}${path}`;
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await this.send(url, {
        method,
        headers: {
          ...(await this.currentHeaders()),
          ...(opts.ifNoneMatch ? { "If-None-Match": opts.ifNoneMatch } : {}),
          ...(opts.raw
            ? { "Content-Type": opts.contentType ?? "application/octet-stream" }
            : body !== undefined
              ? { "Content-Type": "application/json" }
              : {}),
        },
        body: opts.raw
          ? (Buffer.from(opts.raw) as unknown as RequestInit["body"])
          : body !== undefined
            ? JSON.stringify(body)
            : undefined,
      });
      if (res.status === 404 && opts.allow404) return null as T;
      if (res.status === 304 && opts.ifNoneMatch) {
        opts.onResponse?.(res);
        return undefined as T;
      }
      // live-early fixup 2: GitHub answers its primary limit with a 403 or a 429 (its docs), both
      // with no requests left; before, a 429 read as the secondary limit with no time it lifts.
      if (
        (res.status === 403 || res.status === 429) &&
        res.headers.get("x-ratelimit-remaining") === "0"
      ) {
        const reset = Number(res.headers.get("x-ratelimit-reset") ?? 0) * 1000;
        const waitMs = Math.max(0, reset - this.clock.now());
        if (attempt < 2 && waitMs <= this.maxWait * 1000) {
          await this.clock.sleep(waitMs + 50);
          continue;
        }
        throw new ForerunnerError("provider_rate_limit", "GitHub API rate limit exceeded", {
          retryable: true,
          details: {
            resetAt: new Date(reset).toISOString(),
            status: res.status,
            path,
            github: true,
            use: useOf(method),
          },
        });
      }
      // live-early fixup (W8j-stf-sourcewords): GitHub's secondary rate limit (a 403 or 429 with
      // Retry-After) is waited out as the primary limit's reset is, when the wait is short.
      const retryAfterMs =
        res.status === 403 || res.status === 429 ? retryAfterMsOf(res.headers) : null;
      if (retryAfterMs !== null && attempt < 2 && retryAfterMs <= this.maxWait * 1000) {
        await this.clock.sleep(retryAfterMs + 50);
        continue;
      }
      if (res.status >= 500 && attempt < 2) {
        await this.clock.sleep(250 * 2 ** attempt);
        continue;
      }
      if (!res.ok) {
        let message = `${method} ${path} -> ${res.status}`;
        let said = "";
        try {
          const j = (await this.json(res)) as { message?: string };
          if (j.message) {
            said = String(j.message);
            message += `: ${said}`;
          }
        } catch {
          // no body
        }
        // live-early fixup (W8j-stf-sourcewords, the review's blocking finding 1): GitHub's
        // secondary rate limit (a 429, or a 403 with a Retry-After or GitHub's words for the
        // limit) is a rate limit, retryable, with when it lifts (`resetAt`, from the Retry-After)
        // as the primary limit has, and GitHub's own words in the message. Before, every 403 was
        // `tool_not_allowed`, so each reader said the token had no access: the pull request list
        // "The saved GitHub token cannot read o/r" with Connect GitHub, the status issue writer
        // stopped as "no_permission", a role read failed closed as "none".
        const limited =
          res.status === 429 ||
          (res.status === 403 && (retryAfterMs !== null || SECONDARY_LIMIT_RE.test(said)));
        const code = limited
          ? "provider_rate_limit"
          : res.status === 401
            ? "provider_auth"
            : res.status === 403
              ? "tool_not_allowed"
              : res.status === 404
                ? "not_found"
                : res.status === 410
                  ? // w8-issue-host (W8-host-6): "Issues are disabled for this repo" is issues
                    // off; GitHub's other 410 ("This issue was deleted") is a missing issue.
                    /disabled/i.test(said)
                    ? "issues_disabled"
                    : "not_found"
                  : res.status === 405 || res.status === 409 || res.status === 422
                    ? "validation"
                    : "provider_error";
        const resetAt =
          limited && retryAfterMs !== null
            ? new Date(this.clock.now() + retryAfterMs).toISOString()
            : null;
        // live-early fixup 2: a limit says whether the refused request was a read or a change
        // (`use`), so no reader calls a refused close, merge or issue write a read.
        throw new ForerunnerError(code, message, {
          ...(limited ? { retryable: true } : {}),
          details: {
            status: res.status,
            path,
            ...(resetAt ? { resetAt } : {}),
            ...(limited ? { github: true, use: useOf(method) } : {}),
          },
        });
      }
      opts.onResponse?.(res);
      if (res.status === 204) return undefined as T;
      return (await this.json(res)) as T;
    }
    throw new ForerunnerError(
      "provider_error",
      `GitHub request failed after retries: ${method} ${path}`,
      { retryable: true },
    );
  }

  /** The request headers with the token as it stands in the vault now (`tokenSource`). */
  private async currentHeaders(): Promise<Record<string, string>> {
    if (!this.tokenSource) return this.headers;
    const token = (await this.tokenSource().catch(() => null))?.trim();
    if (!token) return this.headers;
    this.headers.Authorization = `Bearer ${token}`;
    return this.headers;
  }

  /**
   * One request. A request that never got an answer (DNS, a refused connection, a certificate a
   * proxy put in front, a token the runtime cannot put in a header) is a `provider_error` that
   * names the cause, never the token (U-053): fetch's own error says only "fetch failed", and
   * one about a header quotes the header, the token included.
   */
  private async send(url: string, init: RequestInit): Promise<Response> {
    const signal = AbortSignal.timeout(this.requestTimeoutMs);
    try {
      return await this.f(url, { ...init, signal });
    } catch (e) {
      if (signal.aborted)
        throw new ForerunnerError(
          "provider_error",
          `GitHub API at ${this.origin ?? this.baseUrl} did not answer in time`,
          { retryable: true, details: { reason: GITHUB_DID_NOT_ANSWER } },
        );
      const token = (this.headers.Authorization ?? "").replace(/^Bearer /, "");
      throw new ForerunnerError(
        "provider_error",
        `GitHub API unreachable at ${this.origin ?? this.baseUrl}: ${describeNetworkError(e, [token])}`,
        { retryable: true, details: { reason: GITHUB_DID_NOT_ANSWER } },
      );
    }
  }

  /**
   * L4-github-120: an answer's body, read under the request's own timeout (`send`'s signal ends
   * the body too): a body that stalls past it is GitHub not answering in time, retryable, as a
   * request that never got its headers; one cut short otherwise is GitHub unreachable. Before,
   * the reads were outside `send`'s guard and threw the bare abort. Never the token.
   */
  private async json(res: Response): Promise<unknown> {
    try {
      return await res.json();
    } catch (e) {
      const name = (e as { name?: unknown } | null)?.name;
      if (name === "TimeoutError" || name === "AbortError")
        throw new ForerunnerError(
          "provider_error",
          `GitHub API at ${this.origin ?? this.baseUrl} did not answer in time`,
          { retryable: true, details: { reason: GITHUB_DID_NOT_ANSWER } },
        );
      if (e instanceof SyntaxError) throw e;
      const token = (this.headers.Authorization ?? "").replace(/^Bearer /, "");
      throw new ForerunnerError(
        "provider_error",
        `GitHub API unreachable at ${this.origin ?? this.baseUrl}: ${describeNetworkError(e, [token])}`,
        { retryable: true, details: { reason: GITHUB_DID_NOT_ANSWER } },
      );
    }
  }

  /** A URL the host answered must be on `baseUrl`'s origin before the token is sent to it. */
  private assertOwnOrigin(url: string): void {
    const origin = originOf(url);
    if (origin !== null && this.origin !== null && origin === this.origin) return;
    throw new ForerunnerError(
      "provider_error",
      `GitHub answered with a URL on another origin (${origin ?? "unparsable"}); the token is only sent to ${this.origin ?? this.baseUrl}`,
      { details: { origin, expected: this.origin } },
    );
  }

  private repoPath(r: RepoRef): string {
    return `/repos/${encodeURIComponent(r.owner)}/${encodeURIComponent(r.name)}`;
  }

  async whoAmI(): Promise<WhoAmI> {
    const u = await this.request<Json>("GET", "/user");
    // w8-shared-repo (D-W8-36): the numeric id names the account's noreply address.
    const id = typeof u.id === "number" && Number.isSafeInteger(u.id) && u.id > 0 ? u.id : null;
    return { login: String(u.login), ...(id !== null ? { id } : {}) };
  }

  /**
   * w8h-github-words (W8g-feed2-reads): a conditional read (`conditionalGet`): the Overview's
   * pull request listing reads it every minute while shown, and GitHub's 304 for an unchanged
   * repository is free of its rate limit. Before, every read was a full one.
   */
  async getRepo(repo: RepoRef): Promise<RepoInfo> {
    return toRepo((await this.conditionalGet<Json>(this.repoPath(repo))).body);
  }

  /**
   * Every page of a list endpoint: GitHub answers `per_page` items and names the next page in
   * the `Link` header; the walk stops at the last page or at `MAX_LIST_PAGES`.
   */
  private async paged<T>(firstPath: string): Promise<T[]> {
    const out: T[] = [];
    let next: string | null = firstPath;
    for (let page = 0; next && page < MAX_LIST_PAGES; page++) {
      let link: string | null = null;
      const items = await this.request<T[]>("GET", next, undefined, {
        onResponse: (res) => {
          link = res.headers.get("link");
        },
      });
      out.push(...items);
      next = nextPageUrl(link);
    }
    return out;
  }

  /**
   * A GET read with the ETag (w8-issue-host, W8-host-2): the copy of an earlier answer to this
   * URL under this token is offered as `If-None-Match`; GitHub's 304 (which does not count
   * against its rate limit) is answered from that copy. `notModified` says the answer came
   * from the copy. A 404 with `allow404` is null and forgets the copy. `fresh` sends no
   * If-None-Match (a full read whose answer replaces the copy).
   */
  private async conditionalGet<T>(
    path: string,
    opts: { allow404?: boolean; fresh?: boolean } = {},
  ): Promise<{ body: T; etag: string | null; notModified: boolean; link: string | null }> {
    const url = path.startsWith("http") ? path : `${this.baseUrl}${path}`;
    const auth = (await this.currentHeaders()).Authorization ?? "";
    // The token is hashed into the key: a replaced token never reads another token's copy, and
    // the copy holds no token.
    const key = `${createHash("sha256").update(auth).digest("hex").slice(0, 24)} ${url}`;
    const cached = opts.fresh ? undefined : this.etags.get(key);
    let status = 0;
    let etag: string | null = null;
    let link: string | null = null;
    const body = await this.request<T>("GET", path, undefined, {
      ...(opts.allow404 ? { allow404: true } : {}),
      ...(cached ? { ifNoneMatch: cached.etag } : {}),
      onResponse: (res) => {
        status = res.status;
        etag = res.headers.get("etag");
        link = res.headers.get("link");
      },
    });
    if (status === 304 && cached) {
      // Used again: the least recently used copy is the one dropped.
      this.etags.delete(key);
      this.etags.set(key, cached);
      return {
        body: structuredClone(cached.body) as T,
        etag: cached.etag,
        notModified: true,
        link: cached.link,
      };
    }
    this.etags.delete(key);
    if (status !== 0 && etag) {
      this.etags.set(key, { etag, body: structuredClone(body), link });
      while (this.etags.size > ETAG_CACHE_MAX) {
        const oldest = this.etags.keys().next().value;
        if (oldest === undefined) break;
        this.etags.delete(oldest);
      }
    }
    return { body, etag, notModified: false, link };
  }

  /**
   * Every page of a list read with the ETag: each page is a conditional read, and the answer's
   * ETag joins the pages' (null when a page had none), so it changes when any page read changes.
   *
   * fixup-w8-issue-host: GitHub's ETag covers a page's body, so a full last page answers 304
   * after an item is added behind it, and its copy's `Link` names no next page. A full page
   * answered from the copy with no next page is therefore never taken as the end: the page after
   * it is read too, a conditional read of its own (free once it is a 304), and joins the answer
   * only when it holds items. Under a cursor link (`after`, `before`), which has no page number,
   * the full page is read again without If-None-Match, and its fresh `Link` decides.
   */
  private async pagedConditional<T>(
    firstPath: string,
  ): Promise<{ items: T[]; etag: string | null }> {
    const out: T[] = [];
    const etags: (string | null)[] = [];
    let next: string | null = firstPath;
    // The page being read is the one after a full last page from the copy.
    let past = false;
    for (let page = 0; next && page < MAX_LIST_PAGES; page++) {
      let r: { body: T[]; etag: string | null; notModified: boolean; link: string | null } =
        await this.conditionalGet<T[]>(next);
      // Nothing behind the full last page: the list ends there, and this page is not part of it.
      if (past && Array.isArray(r.body) && r.body.length === 0) break;
      past = false;
      const url = next.startsWith("http") ? next : `${this.baseUrl}${next}`;
      if (r.notModified && nextPageUrl(r.link) === null && fullPage(url, r.body)) {
        const after = numberedPageAfter(url);
        if (after) {
          out.push(...r.body);
          etags.push(r.etag);
          next = after;
          past = true;
          continue;
        }
        r = await this.conditionalGet<T[]>(next, { fresh: true });
      }
      out.push(...r.body);
      etags.push(r.etag);
      next = nextPageUrl(r.link);
    }
    return {
      items: out,
      etag: etags.length > 0 && etags.every((e) => e !== null) ? etags.join(", ") : null,
    };
  }

  async listRepos(opts: { org?: string; user?: string } = {}): Promise<RepoInfo[]> {
    const path = opts.org
      ? `/orgs/${encodeURIComponent(opts.org)}/repos?per_page=${this.pageSize}`
      : opts.user
        ? `/users/${encodeURIComponent(opts.user)}/repos?per_page=${this.pageSize}`
        : `/user/repos?per_page=${this.pageSize}&affiliation=owner,collaborator,organization_member`;
    return (await this.paged<Json>(path)).map(toRepo);
  }

  async createRepo(opts: {
    owner?: string;
    name: string;
    private: boolean;
    description?: string;
    autoInit?: boolean;
  }): Promise<RepoInfo> {
    const body = {
      name: opts.name,
      private: opts.private,
      description: opts.description ?? "",
      auto_init: opts.autoInit ?? true,
    };
    const r = opts.owner
      ? await this.request<Json>("POST", `/orgs/${encodeURIComponent(opts.owner)}/repos`, body)
      : await this.request<Json>("POST", "/user/repos", body);
    return toRepo(r);
  }

  async listBranches(repo: RepoRef): Promise<{ name: string; sha: string }[]> {
    const rows = await this.request<Json[]>("GET", `${this.repoPath(repo)}/branches?per_page=100`);
    return rows.map((b) => ({ name: String(b.name), sha: String((b.commit as Json)?.sha ?? "") }));
  }

  async getFile(repo: RepoRef, path: string, ref?: string): Promise<FileContent | null> {
    const q = ref ? `?ref=${encodeURIComponent(ref)}` : "";
    const r = await this.request<Json | null>(
      "GET",
      `${this.repoPath(repo)}/contents/${path.split("/").map(encodeURIComponent).join("/")}${q}`,
      undefined,
      { allow404: true },
    );
    if (r?.type !== "file") return null;
    const content = Buffer.from(String(r.content ?? ""), "base64").toString("utf8");
    return { path, sha: String(r.sha), content, encoding: "utf8" };
  }

  async putFile(
    repo: RepoRef,
    opts: { path: string; content: string; message: string; branch: string; sha?: string },
  ): Promise<{ sha: string }> {
    const r = await this.request<Json>(
      "PUT",
      `${this.repoPath(repo)}/contents/${opts.path.split("/").map(encodeURIComponent).join("/")}`,
      {
        message: opts.message,
        content: Buffer.from(opts.content, "utf8").toString("base64"),
        branch: opts.branch,
        ...(opts.sha ? { sha: opts.sha } : {}),
      },
    );
    return { sha: String((r.content as Json)?.sha ?? (r.commit as Json)?.sha ?? "") };
  }

  async createPullRequest(
    repo: RepoRef,
    opts: { title: string; body: string; head: string; base: string; draft?: boolean },
  ): Promise<PullRequestInfo> {
    return toPr(
      await this.request<Json>("POST", `${this.repoPath(repo)}/pulls`, {
        title: opts.title,
        body: opts.body,
        head: opts.head,
        base: opts.base,
        draft: opts.draft ?? false,
      }),
    );
  }

  async getPullRequest(repo: RepoRef, number: number): Promise<PullRequestInfo> {
    return toPr(await this.request<Json>("GET", `${this.repoPath(repo)}/pulls/${number}`));
  }

  async updatePullRequest(
    repo: RepoRef,
    number: number,
    patch: { title?: string; body?: string; state?: "open" | "closed" },
  ): Promise<PullRequestInfo> {
    return toPr(
      await this.request<Json>("PATCH", `${this.repoPath(repo)}/pulls/${number}`, {
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.body !== undefined ? { body: patch.body } : {}),
        ...(patch.state !== undefined ? { state: patch.state } : {}),
      }),
    );
  }

  async getBranchHead(repo: RepoRef, branch: string): Promise<string | null> {
    const path = branch.split("/").map(encodeURIComponent).join("/");
    const r = await this.request<Json | null>(
      "GET",
      `${this.repoPath(repo)}/branches/${path}`,
      undefined,
      { allow404: true },
    );
    const sha = (r?.commit as Json | undefined)?.sha;
    return typeof sha === "string" && sha ? sha : null;
  }

  async listPullRequests(
    repo: RepoRef,
    opts: { state?: "open" | "closed" | "all"; head?: string; sort?: "updated" } = {},
  ): Promise<PullRequestInfo[]> {
    const params = new URLSearchParams({ state: opts.state ?? "open", per_page: "100" });
    // d1109-onerepo-link: the most recently updated first, so the first page holds the latest.
    if (opts.sort === "updated") {
      params.set("sort", "updated");
      params.set("direction", "desc");
    }
    // GitHub reads `head` only as `owner:branch`: a bare branch was ignored and every open pull
    // request came back, so a task took the docs pull request for its own (U-083). A branch of
    // this repository is qualified with its owner.
    if (opts.head)
      params.set("head", opts.head.includes(":") ? opts.head : `${repo.owner}:${opts.head}`);
    // w8f-feed-tail (W8e-left-58): the one page is a conditional read (its ETag): a repeated read
    // with nothing changed is GitHub's 304, outside the rate limit, answered from the last list.
    // The 'On GitHub' feed and the status reader read it every few minutes per project.
    const pulls = (
      await this.conditionalGet<Json[]>(`${this.repoPath(repo)}/pulls?${params}`)
    ).body.map(toPr);
    const branch = opts.head?.includes(":")
      ? opts.head.slice(opts.head.indexOf(":") + 1)
      : opts.head;
    return branch ? pulls.filter((p) => p.head.ref === branch) : pulls;
  }

  async mergePullRequest(
    repo: RepoRef,
    number: number,
    opts: { method?: MergeMethod; title?: string; sha?: string } = {},
  ): Promise<{ merged: boolean; sha: string | null; message: string }> {
    try {
      const r = await this.request<Json>("PUT", `${this.repoPath(repo)}/pulls/${number}/merge`, {
        // A merge commit unless the caller says otherwise (ADR 0111): the pull request's commits
        // reach the base as they are, so a pull request that carries another's commits marks
        // that one merged too and nothing is copied.
        merge_method: opts.method ?? "merge",
        ...(opts.title ? { commit_title: opts.title } : {}),
        ...(opts.sha ? { sha: opts.sha } : {}),
      });
      return {
        merged: Boolean(r.merged),
        sha: r.sha ? String(r.sha) : null,
        message: String(r.message ?? ""),
      };
    } catch (e) {
      if (e instanceof ForerunnerError && e.code === "validation")
        return { merged: false, sha: null, message: e.message };
      throw e;
    }
  }

  /**
   * The branch's rules (ADR 0111). The rulesets that apply to it (`rules/branches`, readable
   * with read access; a server without the endpoint answers 404, read as none), then classic
   * protection: the branch says whether it is protected and its required checks to anyone who
   * may read it; the full protection is readable only by an admin, who is also the only one
   * GitHub lets go around it, so an unreadable protection on an admin token is `unreadable`.
   */
  async getBranchRules(repo: RepoRef, branch: string): Promise<BranchRules> {
    const out: BranchRules = {
      requiredApprovals: 0,
      codeOwnerReview: false,
      upToDate: false,
      requiredChecks: [],
      allowedMethods: null,
      blockers: [],
      unreadable: false,
    };
    const branchPath = branch.split("/").map(encodeURIComponent).join("/");
    // w8h-github-words (W8g-feed2-reads): the rules and the branch are conditional reads (the
    // Overview's listing reads them every minute while shown; an unchanged answer is a 304).
    const rules =
      (
        await this.conditionalGet<Json[] | null>(
          `${this.repoPath(repo)}/rules/branches/${branchPath}?per_page=100`,
          { allow404: true },
        )
      ).body ?? [];
    for (const rule of Array.isArray(rules) ? rules : []) readRule(out, rule, branch);
    const info = (
      await this.conditionalGet<Json | null>(`${this.repoPath(repo)}/branches/${branchPath}`, {
        allow404: true,
      })
    ).body;
    if (info?.protected === true) {
      const visible = (info.protection as Json | undefined)?.required_status_checks as
        | Json
        | undefined;
      for (const c of (visible?.contexts as unknown[]) ?? []) addCheck(out, c);
      let protection: Json | null = null;
      try {
        protection = await this.request<Json | null>(
          "GET",
          `${this.repoPath(repo)}/branches/${branchPath}/protection`,
          undefined,
          { allow404: true },
        );
      } catch (e) {
        if (!(e instanceof ForerunnerError && e.code === "tool_not_allowed")) throw e;
      }
      if (protection) readProtection(out, protection, branch);
      else {
        const admin = (await this.getRepo(repo)).permissions?.admin === true;
        // Only an admin can go around classic protection; for anyone else GitHub applies it.
        if (admin) out.unreadable = true;
      }
    }
    out.requiredChecks = [...new Set(out.requiredChecks)].sort();
    out.blockers = [...new Set(out.blockers)];
    return out;
  }

  async commentOnPullRequest(repo: RepoRef, number: number, body: string): Promise<CommentInfo> {
    // Marked as the agent's (ADR 0075): the poller must not take its own comment for feedback.
    return toComment(
      await this.request<Json>("POST", `${this.repoPath(repo)}/issues/${number}/comments`, {
        body: markAgentText(body),
      }),
    );
  }

  async listPullRequestComments(
    repo: RepoRef,
    number: number,
    opts: { since?: string } = {},
  ): Promise<CommentInfo[]> {
    // Every page: GitHub lists the oldest first, so the first page alone never shows a new
    // comment once a PR has more than a page of them.
    const params = new URLSearchParams({ per_page: String(this.pageSize) });
    if (opts.since) params.set("since", opts.since);
    return (
      await this.paged<Json>(`${this.repoPath(repo)}/issues/${number}/comments?${params}`)
    ).map(toComment);
  }

  async listPullRequestReviews(repo: RepoRef, number: number): Promise<ReviewInfo[]> {
    return (
      await this.paged<Json>(
        `${this.repoPath(repo)}/pulls/${number}/reviews?per_page=${this.pageSize}`,
      )
    ).map(toReview);
  }

  async listPullRequestReviewComments(
    repo: RepoRef,
    number: number,
    opts: { since?: string } = {},
  ): Promise<ReviewCommentInfo[]> {
    const params = new URLSearchParams({
      per_page: String(this.pageSize),
      sort: "created",
      direction: "asc",
    });
    if (opts.since) params.set("since", opts.since);
    return (
      await this.paged<Json>(`${this.repoPath(repo)}/pulls/${number}/comments?${params}`)
    ).map(toReviewComment);
  }

  async reviewPullRequest(
    repo: RepoRef,
    number: number,
    opts: { event: "APPROVE" | "REQUEST_CHANGES" | "COMMENT"; body: string },
  ): Promise<{ id: number }> {
    const r = await this.request<Json>("POST", `${this.repoPath(repo)}/pulls/${number}/reviews`, {
      event: opts.event,
      body: markAgentText(opts.body),
    });
    return { id: Number(r.id) };
  }

  async createIssue(
    repo: RepoRef,
    opts: { title: string; body: string; labels?: string[] },
  ): Promise<IssueInfo> {
    try {
      return toIssue(
        await this.request<Json>("POST", `${this.repoPath(repo)}/issues`, {
          title: opts.title,
          body: opts.body,
          labels: opts.labels ?? [],
        }),
      );
    } catch (e) {
      throw await this.refusalOnSeenRepo(repo, e);
    }
  }

  /**
   * W8-host-6: a 404 on opening an issue in a repository the token sees is no permission (the
   * repository is there; GitHub hides what the token may not do), never a missing issue. One
   * GET of the repository says whether the token sees it; the error keeps its code and status.
   */
  private async refusalOnSeenRepo(repo: RepoRef, e: unknown): Promise<unknown> {
    if (!(e instanceof ForerunnerError) || e.code !== "not_found" || e.details.status !== 404)
      return e;
    const seen = await this.request<Json | null>("GET", this.repoPath(repo), undefined, {
      allow404: true,
    }).catch(() => null);
    if (!seen) return e;
    return new ForerunnerError("not_found", e.message, {
      details: { ...e.details, reason: "no_permission", repoVisible: true },
    });
  }

  async updateIssue(
    repo: RepoRef,
    number: number,
    patch: { title?: string; body?: string; state?: "open" | "closed"; labels?: string[] },
  ): Promise<IssueInfo> {
    return toIssue(
      await this.request<Json>("PATCH", `${this.repoPath(repo)}/issues/${number}`, patch),
    );
  }

  async getIssue(repo: RepoRef, number: number): Promise<IssueInfo> {
    return toIssue(
      (await this.conditionalGet<Json>(`${this.repoPath(repo)}/issues/${number}`)).body,
    );
  }

  async listIssues(
    repo: RepoRef,
    opts: {
      state?: "open" | "closed" | "all";
      labels?: string[];
      creator?: string;
      sort?: "created" | "updated" | "comments";
      direction?: "asc" | "desc";
    } = {},
  ): Promise<IssueInfo[]> {
    // Every page (W8-host-2): one page of 100 hid the 101st issue.
    const params = new URLSearchParams({
      state: opts.state ?? "open",
      per_page: String(this.pageSize),
    });
    if (opts.labels?.length) params.set("labels", opts.labels.join(","));
    if (opts.creator) params.set("creator", opts.creator);
    if (opts.sort) params.set("sort", opts.sort);
    if (opts.direction) params.set("direction", opts.direction);
    const { items } = await this.pagedConditional<Json>(`${this.repoPath(repo)}/issues?${params}`);
    return items.filter((r) => !r.pull_request).map(toIssue);
  }

  async commentOnIssue(repo: RepoRef, number: number, body: string): Promise<IssueCommentInfo> {
    // Marked as the agent's, as every comment the port writes (ADR 0075).
    return toIssueComment(
      await this.request<Json>("POST", `${this.repoPath(repo)}/issues/${number}/comments`, {
        body: markAgentText(body),
      }),
      number,
    );
  }

  async listIssueComments(
    repo: RepoRef,
    number: number,
    opts: { etag?: string; since?: string } = {},
  ): Promise<IssueCommentsRead> {
    const params = new URLSearchParams({ per_page: String(this.pageSize) });
    if (opts.since) params.set("since", opts.since);
    const { items, etag } = await this.pagedConditional<Json>(
      `${this.repoPath(repo)}/issues/${number}/comments?${params}`,
    );
    return {
      // The same ETag as the caller's: nothing changed since its read.
      notModified: opts.etag !== undefined && etag !== null && opts.etag === etag,
      etag,
      comments: items.map((c) => toIssueComment(c, number)),
    };
  }

  async getIssueComment(repo: RepoRef, id: number): Promise<IssueCommentInfo | null> {
    const r = await this.conditionalGet<Json | null>(
      `${this.repoPath(repo)}/issues/comments/${id}`,
      { allow404: true },
    );
    return r.body ? toIssueComment(r.body) : null;
  }

  async updateIssueComment(repo: RepoRef, id: number, body: string): Promise<IssueCommentInfo> {
    return toIssueComment(
      await this.request<Json>("PATCH", `${this.repoPath(repo)}/issues/comments/${id}`, {
        body: markAgentText(body),
      }),
    );
  }

  /**
   * W8e-left-5: the comment's revisions, oldest first (its node id, then GraphQL). w8f-feed-tail
   * (W8f-left-22): with `opts.nodeId` (the list read's `node_id`) the comment is not read first:
   * one GraphQL query.
   */
  async listIssueCommentEdits(
    repo: RepoRef,
    id: number,
    opts: { nodeId?: string } = {},
  ): Promise<{ at: string; body: string }[]> {
    const raw: Json = opts.nodeId
      ? { node_id: opts.nodeId }
      : await this.request<Json>("GET", `${this.repoPath(repo)}/issues/comments/${id}`);
    const r = await this.graphql<{
      node: {
        createdAt?: string;
        body?: string;
        userContentEdits?: { nodes?: { editedAt?: string; diff?: string | null }[] };
      } | null;
    }>(GQL_COMMENT_EDITS, { id: String(raw.node_id ?? "") });
    // GitHub serves the edits newest first: reversed before the stable sort, two edits in the
    // same second keep their order (fixup-w8f-feed-nc: the reader walks back from the newest).
    const edits = [...(r.node?.userContentEdits?.nodes ?? [])]
      .reverse()
      .filter((e) => typeof e.editedAt === "string" && typeof e.diff === "string")
      .map((e) => ({ at: String(e.editedAt), body: String(e.diff) }))
      .sort((a, b) => a.at.localeCompare(b.at));
    if (edits.length) return edits;
    return [
      {
        at: String(r.node?.createdAt ?? raw.created_at ?? ""),
        body: String(r.node?.body ?? raw.body ?? ""),
      },
    ];
  }

  /**
   * W8-host-1 (pin): GitHub pins only through GraphQL, on the issue's node id, at most three
   * per repository. The pinned issues are read first: one already pinned is `pinned` with no
   * write, three taken is `limit` (nothing is unpinned to make room). A refusal is `forbidden`,
   * the issue's own read included (fixup-w8-issue-host).
   */
  async pinIssue(repo: RepoRef, number: number): Promise<PinResult> {
    const readPinned = async () => {
      const r = await this.graphql<{
        repository: {
          pinnedIssues?: { totalCount?: number; nodes?: { issue?: { number?: number } }[] };
        } | null;
      }>(GQL_PINNED_ISSUES, { owner: repo.owner, name: repo.name });
      const nodes = r.repository?.pinnedIssues?.nodes ?? [];
      return {
        numbers: nodes.map((n) => Number(n.issue?.number)),
        count: Number(r.repository?.pinnedIssues?.totalCount ?? nodes.length),
      };
    };
    try {
      const issue = await this.getIssue(repo, number);
      const before = await readPinned();
      if (before.numbers.includes(number)) return "pinned";
      if (before.count >= PINNED_ISSUES_MAX) return "limit";
      try {
        await this.graphql(GQL_PIN_ISSUE, { issueId: issue.nodeId });
        return "pinned";
      } catch (e) {
        // Refused as unprocessable: the three pins were taken meanwhile, or the answer says why.
        if (e instanceof ForerunnerError && e.code === "validation") {
          const after = await readPinned();
          if (after.numbers.includes(number)) return "pinned";
          if (after.count >= PINNED_ISSUES_MAX) return "limit";
        }
        throw e;
      }
    } catch (e) {
      if (
        e instanceof ForerunnerError &&
        (e.code === "tool_not_allowed" || e.code === "provider_auth")
      )
        return "forbidden";
      throw e;
    }
  }

  /**
   * W8-host-8: the login's role, from GitHub's collaborator permission read (read with the ETag:
   * a repeated read is a 304). GitHub refuses it without push access: a refused read is none
   * (fails closed); GitHub not answering throws.
   */
  async getRepoPermission(repo: RepoRef, login: string): Promise<RepoRole> {
    try {
      const r = await this.conditionalGet<Json>(
        `${this.repoPath(repo)}/collaborators/${encodeURIComponent(login)}/permission`,
      );
      return roleOf(r.body.role_name, r.body.permission);
    } catch (e) {
      if (
        e instanceof ForerunnerError &&
        (e.code === "not_found" || e.code === "tool_not_allowed" || e.code === "provider_auth")
      )
        return "none";
      throw e;
    }
  }

  async listCheckRuns(repo: RepoRef, ref: string): Promise<CheckRunInfo[]> {
    const r = await this.request<Json>(
      "GET",
      `${this.repoPath(repo)}/commits/${encodeURIComponent(ref)}/check-runs?per_page=100`,
    );
    return ((r.check_runs as Json[]) ?? []).map((c) => ({
      id: Number(c.id),
      name: String(c.name),
      status: c.status as CheckRunInfo["status"],
      conclusion: (c.conclusion as CheckRunInfo["conclusion"]) ?? null,
      detailsUrl: c.details_url ? String(c.details_url) : null,
    }));
  }

  async listCommitStatuses(repo: RepoRef, ref: string): Promise<CommitStatusInfo[]> {
    // The combined status holds the latest status per context (the list endpoint every one).
    const r = await this.request<Json>(
      "GET",
      `${this.repoPath(repo)}/commits/${encodeURIComponent(ref)}/status?per_page=100`,
    );
    return ((r.statuses as Json[]) ?? []).map((s) => ({
      id: Number(s.id),
      context: String(s.context ?? "default"),
      state: s.state as CommitStatusInfo["state"],
      targetUrl: s.target_url ? String(s.target_url) : null,
    }));
  }

  async createRelease(
    repo: RepoRef,
    opts: { tagName: string; name: string; body: string; draft?: boolean; prerelease?: boolean },
  ): Promise<ReleaseInfo> {
    return toRelease(
      await this.request<Json>("POST", `${this.repoPath(repo)}/releases`, {
        tag_name: opts.tagName,
        name: opts.name,
        body: opts.body,
        draft: opts.draft ?? false,
        prerelease: opts.prerelease ?? false,
      }),
    );
  }

  async uploadReleaseAsset(
    repo: RepoRef,
    releaseId: number,
    name: string,
    data: Uint8Array,
    contentType = "application/octet-stream",
  ): Promise<{ name: string; downloadUrl: string }> {
    const rel = await this.request<Json>("GET", `${this.repoPath(repo)}/releases/${releaseId}`);
    const uploadUrl = String(
      rel.upload_url ??
        `${this.baseUrl}${this.repoPath(repo)}/releases/${releaseId}/assets{?name,label}`,
    ).replace(/\{[^}]*\}$/, "");
    // The upload origin GitHub hands out (`uploads.github.com` on github.com; the API host
    // itself on GHES): the one URL from the host that may carry the token off `baseUrl`.
    const r = await this.request<Json>(
      "POST",
      `${uploadUrl}?name=${encodeURIComponent(name)}`,
      undefined,
      { raw: data, contentType, otherOrigin: true },
    );
    return { name: String(r.name ?? name), downloadUrl: String(r.browser_download_url ?? "") };
  }

  async getLatestRelease(repo: RepoRef): Promise<ReleaseInfo | null> {
    const r = await this.request<Json | null>(
      "GET",
      `${this.repoPath(repo)}/releases/latest`,
      undefined,
      { allow404: true },
    );
    return r ? toRelease(r) : null;
  }

  async rateLimit(): Promise<{ limit: number; remaining: number; resetAt: string }> {
    const r = await this.request<Json>("GET", "/rate_limit");
    const core = ((r.resources as Json)?.core ?? r.rate ?? {}) as Json;
    return {
      limit: Number(core.limit ?? 0),
      remaining: Number(core.remaining ?? 0),
      resetAt: new Date(Number(core.reset ?? 0) * 1000).toISOString(),
    };
  }

  // ---- GraphQL transport (projects) --------------------------------------------------------

  /** How long a rate-limited response asks us to wait, or null when it is not a rate limit. */
  private rateLimitWaitMs(res: Response): number | null {
    const retryAfterMs = retryAfterMsOf(res.headers);
    if (retryAfterMs !== null) return retryAfterMs;
    if (res.headers.get("x-ratelimit-remaining") === "0") {
      const reset = Number(res.headers.get("x-ratelimit-reset") ?? 0) * 1000;
      return Math.max(0, reset - this.clock.now());
    }
    return null;
  }

  /**
   * POST a GraphQL document. Rate limits (429, 403 with Retry-After or an exhausted
   * X-RateLimit, and RATE_LIMITED errors in a 200 body) wait for the announced time
   * (bounded by maxRateLimitWaitSec) and retry; 5xx retries with backoff; GraphQL errors map
   * to ForerunnerError codes. The token is only ever a header: never part of an error.
   */
  async graphql<T extends Json>(query: string, variables: Record<string, unknown>): Promise<T> {
    const opName = /^\s*(?:query|mutation)\s+([A-Za-z0-9_]+)/.exec(query)?.[1] ?? "anonymous";
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await this.send(this.graphqlUrl, {
        method: "POST",
        headers: { ...(await this.currentHeaders()), "Content-Type": "application/json" },
        body: JSON.stringify({ query, variables, operationName: opName }),
      });
      if (res.status === 429 || res.status === 403) {
        const waitMs = this.rateLimitWaitMs(res);
        if (waitMs !== null) {
          if (attempt < 2 && waitMs <= this.maxWait * 1000) {
            await this.clock.sleep(waitMs + 50);
            continue;
          }
          throw new ForerunnerError("provider_rate_limit", "GitHub GraphQL rate limit exceeded", {
            retryable: true,
            details: {
              operation: opName,
              retryAfterMs: waitMs,
              resetAt: new Date(this.clock.now() + waitMs).toISOString(),
              github: true,
              use: /^\s*mutation\b/.test(query) ? "changes" : "reads",
            },
          });
        }
      }
      if (res.status >= 500 && attempt < 2) {
        await this.clock.sleep(250 * 2 ** attempt);
        continue;
      }
      if (!res.ok) {
        let message = `graphql ${opName} -> ${res.status}`;
        try {
          const j = (await this.json(res)) as { message?: string };
          if (j.message) message += `: ${j.message}`;
        } catch {
          // no body
        }
        const code =
          res.status === 401
            ? "provider_auth"
            : res.status === 403
              ? "tool_not_allowed"
              : res.status === 404
                ? "not_found"
                : "provider_error";
        throw new ForerunnerError(code, message, {
          details: { status: res.status, operation: opName },
        });
      }
      const payload = (await this.json(res)) as { data?: T; errors?: GraphqlError[] };
      const errors = payload.errors ?? [];
      if (errors.length) {
        const types = errors.map((e) => String(e.type ?? ""));
        if (types.includes("RATE_LIMITED")) {
          const waitMs = this.rateLimitWaitMs(res) ?? 60_000;
          if (attempt < 2 && waitMs <= this.maxWait * 1000) {
            await this.clock.sleep(waitMs + 50);
            continue;
          }
          throw new ForerunnerError("provider_rate_limit", "GitHub GraphQL rate limit exceeded", {
            retryable: true,
            details: {
              operation: opName,
              retryAfterMs: waitMs,
              resetAt: new Date(this.clock.now() + waitMs).toISOString(),
              github: true,
              use: /^\s*mutation\b/.test(query) ? "changes" : "reads",
            },
          });
        }
        const message = `graphql ${opName}: ${errors.map((e) => e.message ?? e.type ?? "error").join("; ")}`;
        const code = types.includes("NOT_FOUND")
          ? "not_found"
          : types.includes("FORBIDDEN") || types.includes("INSUFFICIENT_SCOPES")
            ? "tool_not_allowed"
            : types.includes("UNPROCESSABLE")
              ? "validation"
              : "provider_error";
        throw new ForerunnerError(code, message, { details: { operation: opName, types } });
      }
      if (!payload.data) {
        throw new ForerunnerError("provider_error", `graphql ${opName}: empty response`, {
          retryable: true,
        });
      }
      return payload.data;
    }
    throw new ForerunnerError("provider_error", `GitHub GraphQL failed after retries: ${opName}`, {
      retryable: true,
    });
  }

  // ---- projects ------------------------------------------------------------------------------

  async ensureProject(owner: string, title: string): Promise<ProjectInfo> {
    const found = await this.graphql<{
      repositoryOwner: { id: string; projectsV2?: { nodes: Json[] } } | null;
    }>(GQL_OWNER_PROJECTS, { login: owner, query: title });
    const ownerNode = found.repositoryOwner;
    if (!ownerNode) throw new ForerunnerError("not_found", `GitHub owner ${owner} not found`);
    const existing = (ownerNode.projectsV2?.nodes ?? [])
      .map(toProject)
      .find((p) => p.title === title && !p.closed);
    if (existing) return existing;
    const created = await this.graphql<{ createProjectV2: { projectV2: Json } }>(
      GQL_CREATE_PROJECT,
      { ownerId: ownerNode.id, title },
    );
    return toProject(created.createProjectV2.projectV2);
  }

  private async loadFields(projectId: string): Promise<Map<string, ProjectFieldInfo>> {
    const r = await this.graphql<{ node: { fields?: { nodes: Json[] } } | null }>(GQL_FIELDS, {
      projectId,
    });
    if (!r.node) throw new ForerunnerError("not_found", `GitHub project ${projectId} not found`);
    const map = new Map<string, ProjectFieldInfo>();
    for (const n of r.node.fields?.nodes ?? []) {
      if (!n.id) continue;
      map.set(String(n.name).toLowerCase(), {
        id: String(n.id),
        name: String(n.name),
        kind: fieldKindOf(n.dataType),
        options: ((n.options as Json[]) ?? []).map((o) => ({
          id: String(o.id),
          name: String(o.name),
        })),
      });
    }
    this.fieldCache.set(projectId, map);
    return map;
  }

  private async fields(projectId: string): Promise<Map<string, ProjectFieldInfo>> {
    return this.fieldCache.get(projectId) ?? this.loadFields(projectId);
  }

  async ensureFields(projectId: string, specs: ProjectFieldSpec[]): Promise<ProjectFieldInfo[]> {
    let fields = await this.loadFields(projectId);
    let changed = false;
    for (const spec of specs) {
      const current = fields.get(spec.name.toLowerCase());
      const options = (spec.options ?? []).map((o) => ({
        name: o.name,
        color: o.color ?? DEFAULT_OPTION_COLOR,
        description: o.description ?? "",
      }));
      if (!current) {
        await this.graphql(GQL_CREATE_FIELD, {
          projectId,
          name: spec.name,
          dataType: spec.kind === "single_select" ? "SINGLE_SELECT" : "TEXT",
          options: spec.kind === "single_select" ? options : null,
        });
        changed = true;
        continue;
      }
      if (spec.kind === "single_select") {
        if (current.kind !== "single_select") {
          throw new ForerunnerError(
            "validation",
            `project field "${current.name}" exists with type ${current.kind}, expected single_select`,
          );
        }
        const have = new Set(current.options.map((o) => o.name.toLowerCase()));
        const missing = options.filter((o) => !have.has(o.name.toLowerCase()));
        if (missing.length) {
          // Existing options keep their ids (and the items that use them); new ones are appended.
          const merged = [
            ...current.options.map((o) => {
              const spec = options.find((s) => s.name.toLowerCase() === o.name.toLowerCase());
              return {
                name: o.name,
                color: spec?.color ?? DEFAULT_OPTION_COLOR,
                description: spec?.description ?? "",
              };
            }),
            ...missing,
          ];
          await this.graphql(GQL_UPDATE_FIELD_OPTIONS, { fieldId: current.id, options: merged });
          changed = true;
        }
      } else if (current.kind !== "text") {
        throw new ForerunnerError(
          "validation",
          `project field "${current.name}" exists with type ${current.kind}, expected text`,
        );
      }
    }
    if (changed) fields = await this.loadFields(projectId);
    return [...fields.values()];
  }

  private async loadItems(projectId: string): Promise<Map<string, ItemRef>> {
    const index = new Map<string, ItemRef>();
    const all: ItemRef[] = [];
    let after: string | null = null;
    for (let page = 0; page < 1000; page++) {
      const r: { node: { items?: { pageInfo: Json; nodes: Json[] } } | null } = await this.graphql(
        GQL_ITEMS,
        { projectId, after },
      );
      if (!r.node) throw new ForerunnerError("not_found", `GitHub project ${projectId} not found`);
      for (const n of r.node.items?.nodes ?? []) all.push(toItemRef(n));
      const info = r.node.items?.pageInfo ?? {};
      if (!info.hasNextPage) break;
      after = String(info.endCursor ?? "");
      if (!after) break;
    }
    for (const ref of all) {
      const tid = ref.fields[FORERUNNER_TASK_ID_FIELD];
      if (tid) index.set(tid, ref);
    }
    this.itemIndex.set(projectId, index);
    this.unindexed.set(
      projectId,
      all.filter((i) => !i.fields[FORERUNNER_TASK_ID_FIELD]),
    );
    return index;
  }

  private async items(projectId: string): Promise<Map<string, ItemRef>> {
    return this.itemIndex.get(projectId) ?? this.loadItems(projectId);
  }

  async listProjectItems(projectId: string): Promise<ProjectItemInfo[]> {
    const index = await this.loadItems(projectId);
    return [...index.values(), ...(this.unindexed.get(projectId) ?? [])].map(toItemInfo);
  }

  async findItem(projectId: string, forerunnerTaskId: string): Promise<ProjectItemInfo | null> {
    const ref = (await this.items(projectId)).get(forerunnerTaskId);
    return ref ? toItemInfo(ref) : null;
  }

  async upsertItem(projectId: string, input: ProjectItemInput): Promise<UpsertItemResult> {
    const index = await this.items(projectId);
    const body = input.body ?? "";
    let ref = index.get(input.forerunnerTaskId);
    let created = false;
    let fields: ProjectItemFields = { ...(input.fields ?? {}) };
    if (!ref) {
      const r = await this.graphql<{
        addProjectV2DraftIssue: { projectItem: { id: string; content?: { id?: string } | null } };
      }>(GQL_ADD_DRAFT, { projectId, title: input.title, body });
      ref = {
        itemId: r.addProjectV2DraftIssue.projectItem.id,
        contentId: r.addProjectV2DraftIssue.projectItem.content?.id ?? null,
        kind: "draft",
        title: input.title,
        body,
        archived: false,
        fields: {},
      };
      index.set(input.forerunnerTaskId, ref);
      created = true;
      fields = { [FORERUNNER_TASK_ID_FIELD]: input.forerunnerTaskId, ...fields };
    } else {
      if (ref.archived) {
        await this.graphql(GQL_UNARCHIVE_ITEM, { projectId, itemId: ref.itemId });
        ref.archived = false;
      }
      if (
        ref.kind === "draft" &&
        ref.contentId &&
        (ref.title !== input.title || ref.body !== body)
      ) {
        await this.graphql(GQL_UPDATE_DRAFT, {
          draftIssueId: ref.contentId,
          title: input.title,
          body,
        });
        ref.title = input.title;
        ref.body = body;
      }
      // Only send values that differ from what the host holds (cheap repeated runs).
      for (const [k, v] of Object.entries(fields)) {
        if ((ref.fields[k] ?? null) === (v ?? null)) delete fields[k];
      }
    }
    if (Object.keys(fields).length) await this.setItemFields(projectId, ref.itemId, fields);
    return { item: toItemInfo(ref), created };
  }

  async setItemFields(projectId: string, itemId: string, values: ProjectItemFields): Promise<void> {
    const fields = await this.fields(projectId);
    const writes: FieldWrite[] = [];
    for (const [name, value] of Object.entries(values)) {
      const field = fields.get(name.toLowerCase());
      if (!field) {
        throw new ForerunnerError("validation", `project field "${name}" does not exist`, {
          details: { projectId, field: name },
        });
      }
      if (value === null) {
        writes.push({ fieldId: field.id, value: null });
      } else if (field.kind === "single_select") {
        const option = field.options.find((o) => o.name.toLowerCase() === value.toLowerCase());
        if (!option) {
          throw new ForerunnerError(
            "validation",
            `project field "${field.name}" has no option "${value}"`,
            { details: { projectId, field: field.name, value } },
          );
        }
        writes.push({ fieldId: field.id, value: { singleSelectOptionId: option.id } });
      } else if (field.kind === "text") {
        writes.push({ fieldId: field.id, value: { text: value } });
      } else {
        throw new ForerunnerError(
          "validation",
          `project field "${field.name}" is ${field.kind}; the mirror writes text and single-select fields only`,
        );
      }
    }
    if (!writes.length) return;
    const m = buildSetFieldsMutation(writes);
    await this.graphql(m.query, { ...m.variables, projectId, itemId });
    const ref = [...(this.itemIndex.get(projectId) ?? new Map<string, ItemRef>()).values()].find(
      (i) => i.itemId === itemId,
    );
    if (ref) {
      for (const [k, v] of Object.entries(values)) {
        const canonical = fields.get(k.toLowerCase())?.name ?? k;
        if (v === null) delete ref.fields[canonical];
        else ref.fields[canonical] = v;
      }
    }
  }

  async archiveItem(projectId: string, itemId: string): Promise<void> {
    await this.graphql(GQL_ARCHIVE_ITEM, { projectId, itemId });
    const ref = [...(this.itemIndex.get(projectId) ?? new Map<string, ItemRef>()).values()].find(
      (i) => i.itemId === itemId,
    );
    if (ref) ref.archived = true;
  }
}

function toProject(r: Json): ProjectInfo {
  return {
    id: String(r.id),
    number: Number(r.number ?? 0),
    title: String(r.title ?? ""),
    url: String(r.url ?? ""),
    closed: Boolean(r.closed),
  };
}

function toItemRef(n: Json): ItemRef {
  const content = (n.content as Json | null) ?? null;
  const typename = String(content?.__typename ?? "");
  const kind: ProjectItemInfo["kind"] =
    typename === "DraftIssue"
      ? "draft"
      : typename === "Issue"
        ? "issue"
        : typename === "PullRequest"
          ? "pull_request"
          : "other";
  const fields: ProjectItemFields = {};
  for (const fv of ((n.fieldValues as Json)?.nodes as Json[]) ?? []) {
    const name = (fv.field as Json)?.name;
    if (!name) continue;
    if (typeof fv.text === "string") fields[String(name)] = fv.text;
    else if (typeof fv.name === "string") fields[String(name)] = fv.name;
  }
  return {
    itemId: String(n.id),
    contentId: content?.id ? String(content.id) : null,
    kind,
    title: String(content?.title ?? ""),
    body: String(content?.body ?? ""),
    archived: Boolean(n.isArchived),
    fields,
  };
}

function toItemInfo(ref: ItemRef): ProjectItemInfo {
  return {
    id: ref.itemId,
    forerunnerTaskId: ref.fields[FORERUNNER_TASK_ID_FIELD] ?? null,
    title: ref.title,
    body: ref.body,
    archived: ref.archived,
    fields: { ...ref.fields },
    kind: ref.kind,
  };
}

function toRepo(r: Json): RepoInfo {
  const owner = (r.owner as Json)?.login
    ? String((r.owner as Json).login)
    : (String(r.full_name ?? "").split("/")[0] ?? "");
  const perms = r.permissions as Json | undefined;
  return {
    owner,
    name: String(r.name),
    fullName: String(r.full_name ?? `${owner}/${r.name}`),
    defaultBranch: String(r.default_branch ?? "main"),
    private: Boolean(r.private),
    htmlUrl: String(r.html_url ?? ""),
    cloneUrl: String(r.clone_url ?? ""),
    permissions: perms
      ? { pull: Boolean(perms.pull), push: Boolean(perms.push), admin: Boolean(perms.admin) }
      : undefined,
    ...(typeof r.allow_merge_commit === "boolean"
      ? { allowMergeCommit: r.allow_merge_commit }
      : {}),
    ...(typeof r.id === "number" ? { id: r.id } : {}),
    ...(typeof r.has_issues === "boolean" ? { hasIssues: r.has_issues } : {}),
  };
}

function toPr(r: Json): PullRequestInfo {
  const merged = Boolean(r.merged ?? r.merged_at);
  return {
    number: Number(r.number),
    title: String(r.title ?? ""),
    body: String(r.body ?? ""),
    state: r.state === "closed" ? "closed" : "open",
    merged,
    mergeable: typeof r.mergeable === "boolean" ? r.mergeable : null,
    head: { ref: String((r.head as Json)?.ref ?? ""), sha: String((r.head as Json)?.sha ?? "") },
    base: { ref: String((r.base as Json)?.ref ?? ""), sha: String((r.base as Json)?.sha ?? "") },
    htmlUrl: String(r.html_url ?? ""),
    draft: Boolean(r.draft),
    // On an open pull request GitHub's merge_commit_sha is its test merge: only a merged one's is real.
    mergeCommitSha: merged && r.merge_commit_sha ? String(r.merge_commit_sha) : null,
    updatedAt: typeof r.updated_at === "string" ? r.updated_at : null,
    mergedAt: merged && typeof r.merged_at === "string" ? r.merged_at : null,
    authorLogin:
      typeof (r.user as Json | undefined)?.login === "string"
        ? String((r.user as Json).login)
        : null,
    // w8-feed-tail (W8d-left-2): a first filter only (types.ts); a fork that is gone has no repo.
    authorAssociation: associationOf(r.author_association),
    headRepo: headRepoOf(r.head as Json | undefined),
    // w8f-feed-tail (W8e-left-61): the same repository under a new name has the base's id.
    headRepoId: repoIdOf(r.head as Json | undefined),
    baseRepoId: repoIdOf(r.base as Json | undefined),
  };
}

/** `head.repo.id` or `base.repo.id`, or null when GitHub does not say (W8e-left-61). */
function repoIdOf(side: Json | undefined): number | null {
  const id = (side?.repo as Json | null | undefined)?.id;
  return typeof id === "number" && Number.isSafeInteger(id) ? id : null;
}

/** `head.repo.full_name`, or null when GitHub says the head's repository is gone. */
function headRepoOf(head: Json | undefined): string | null {
  const repo = head?.repo as Json | null | undefined;
  return repo && typeof repo.full_name === "string" ? repo.full_name : null;
}

const METHODS: readonly MergeMethod[] = ["merge", "squash", "rebase"];

function addCheck(out: BranchRules, context: unknown): void {
  const name =
    typeof context === "string" ? context : String((context as Json | null)?.context ?? "");
  if (name) out.requiredChecks.push(name);
}

function narrowMethods(out: BranchRules, allowed: readonly MergeMethod[]): void {
  out.allowedMethods = (out.allowedMethods ?? [...METHODS]).filter((m) => allowed.includes(m));
}

/** One ruleset rule (`GET /rules/branches/{branch}`) into what a merge must meet. */
function readRule(out: BranchRules, rule: Json, branch: string): void {
  const p = (rule.parameters as Json | undefined) ?? {};
  switch (String(rule.type ?? "")) {
    case "pull_request": {
      out.pullRequest = true;
      out.requiredApprovals = Math.max(
        out.requiredApprovals,
        Number(p.required_approving_review_count ?? 0) || 0,
      );
      if (p.require_code_owner_review === true) out.codeOwnerReview = true;
      if (p.required_review_thread_resolution === true)
        out.blockers.push("every review conversation resolved");
      if (Array.isArray(p.allowed_merge_methods))
        narrowMethods(
          out,
          p.allowed_merge_methods.filter((m): m is MergeMethod =>
            METHODS.includes(m as MergeMethod),
          ),
        );
      return;
    }
    case "required_status_checks":
      for (const c of (p.required_status_checks as unknown[]) ?? []) addCheck(out, c);
      if (p.strict_required_status_checks_policy === true) out.upToDate = true;
      return;
    case "required_linear_history":
      narrowMethods(out, ["squash", "rebase"]);
      return;
    case "required_signatures":
      out.blockers.push("signed commits");
      return;
    case "merge_queue":
      out.blockers.push("a merge queue");
      return;
    case "required_deployments":
      out.blockers.push("a successful deployment first");
      return;
    case "update":
      out.blockers.push(`only some people may change ${branch}`);
      return;
    case "code_scanning":
      out.blockers.push("code scanning results");
      return;
    default:
      // Push rules (names, sizes, paths, messages) and required workflows: GitHub enforces
      // them on the merge itself, and a workflow reports as a check.
      return;
  }
}

/** Classic branch protection (`GET /branches/{branch}/protection`, an admin's read). */
function readProtection(out: BranchRules, p: Json, branch: string): void {
  const reviews = p.required_pull_request_reviews as Json | undefined;
  if (reviews) {
    out.pullRequest = true;
    out.requiredApprovals = Math.max(
      out.requiredApprovals,
      Number(reviews.required_approving_review_count ?? 0) || 0,
    );
    if (reviews.require_code_owner_reviews === true) out.codeOwnerReview = true;
  }
  const checks = p.required_status_checks as Json | undefined;
  if (checks) {
    if (checks.strict === true) out.upToDate = true;
    for (const c of (checks.contexts as unknown[]) ?? []) addCheck(out, c);
    for (const c of (checks.checks as unknown[]) ?? []) addCheck(out, c);
  }
  const on = (k: string) => (p[k] as Json | undefined)?.enabled === true;
  if (on("required_linear_history")) narrowMethods(out, ["squash", "rebase"]);
  if (on("required_signatures")) out.blockers.push("signed commits");
  if (on("required_conversation_resolution"))
    out.blockers.push("every review conversation resolved");
  if (on("lock_branch")) out.blockers.push(`${branch} is locked`);
  if (p.restrictions) out.blockers.push(`only some people may change ${branch}`);
}

function toIssue(r: Json): IssueInfo {
  const user = (r.user as Json | undefined) ?? {};
  const author = String(user.login ?? "");
  return {
    number: Number(r.number),
    title: String(r.title ?? ""),
    body: String(r.body ?? ""),
    state: r.state === "closed" ? "closed" : "open",
    labels: ((r.labels as (Json | string)[]) ?? []).map((l) =>
      typeof l === "string" ? l : String(l.name),
    ),
    htmlUrl: String(r.html_url ?? ""),
    id: Number(r.id ?? 0),
    nodeId: String(r.node_id ?? ""),
    stateReason: typeof r.state_reason === "string" ? r.state_reason : null,
    locked: r.locked === true,
    author,
    authorAssociation: associationOf(r.author_association),
    authorType: accountTypeOf(author, user.type),
    createdAt: String(r.created_at ?? ""),
    updatedAt: String(r.updated_at ?? ""),
    isPullRequest: Boolean(r.pull_request),
  };
}

function toComment(r: Json): CommentInfo {
  return {
    id: Number(r.id),
    body: String(r.body ?? ""),
    author: String((r.user as Json)?.login ?? ""),
    createdAt: String(r.created_at ?? ""),
    htmlUrl: String(r.html_url ?? ""),
    ...(typeof r.updated_at === "string" ? { updatedAt: r.updated_at } : {}),
  };
}

/** An issue comment, exactly the port's fields; the issue number from the URL when not given. */
function toIssueComment(r: Json, issueNumber?: number): IssueCommentInfo {
  const user = (r.user as Json | undefined) ?? {};
  const author = String(user.login ?? "");
  const createdAt = String(r.created_at ?? "");
  const fromUrl = /\/issues\/(\d+)$/.exec(String(r.issue_url ?? ""))?.[1];
  return {
    id: Number(r.id),
    issueNumber: issueNumber ?? Number(fromUrl ?? 0),
    body: String(r.body ?? ""),
    author,
    authorAssociation: associationOf(r.author_association),
    authorType: accountTypeOf(author, user.type),
    createdAt,
    updatedAt: typeof r.updated_at === "string" ? r.updated_at : createdAt,
    htmlUrl: String(r.html_url ?? ""),
    // W8f-left-22: its edit history is then one GraphQL query.
    ...(typeof r.node_id === "string" && r.node_id ? { nodeId: r.node_id } : {}),
  };
}

function toReviewComment(r: Json): ReviewCommentInfo {
  const line = r.line ?? r.original_line;
  return {
    ...toComment(r),
    reviewId: r.pull_request_review_id == null ? null : Number(r.pull_request_review_id),
    path: String(r.path ?? ""),
    line: typeof line === "number" ? line : null,
    inReplyTo: r.in_reply_to_id == null ? null : Number(r.in_reply_to_id),
  };
}

const REVIEW_STATES: ReadonlySet<string> = new Set([
  "APPROVED",
  "CHANGES_REQUESTED",
  "COMMENTED",
  "DISMISSED",
  "PENDING",
]);

function toReview(r: Json): ReviewInfo {
  const state = String(r.state ?? "COMMENTED");
  return {
    id: Number(r.id),
    body: String(r.body ?? ""),
    author: String((r.user as Json)?.login ?? ""),
    state: (REVIEW_STATES.has(state) ? state : "COMMENTED") as ReviewInfo["state"],
    submittedAt: r.submitted_at ? String(r.submitted_at) : null,
    htmlUrl: String(r.html_url ?? ""),
  };
}

function toRelease(r: Json): ReleaseInfo {
  return {
    id: Number(r.id),
    tagName: String(r.tag_name ?? ""),
    name: String(r.name ?? ""),
    body: String(r.body ?? ""),
    draft: Boolean(r.draft),
    prerelease: Boolean(r.prerelease),
    htmlUrl: String(r.html_url ?? ""),
    assets: ((r.assets as Json[]) ?? []).map((a) => ({
      name: String(a.name),
      size: Number(a.size ?? 0),
      downloadUrl: String(a.browser_download_url ?? ""),
    })),
  };
}
