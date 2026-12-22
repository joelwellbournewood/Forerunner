import { randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import {
  CANNOT_HOLD_REASON,
  cannotHoldSentence,
  dirname,
  errorMessage,
  ForerunnerError,
  gitEnvOf,
  gitFolderOf,
  hasGitFolder,
  historyOutside,
  isAbsolute,
  isInside,
  join,
  linkOnTheWay,
  pathsThisComputerCannotHold,
  type RunOptions,
  type RunResult,
  run,
} from "@forerunner/platform";
import {
  copyVerifiedObject,
  type LfsPointer,
  lfsEndpointOf,
  lfsObjectPath,
  lfsPushError,
  POINTER_MAX_BYTES,
  parsePointer,
  sameLfsEndpoint,
} from "./lfs.ts";
import { NEVER_PUSHED_CAUSE, neverPushedWords, underNeverPushed } from "./local-only.ts";

/**
 * Local git operations through argv arrays (never shell strings). Branch and PR flow (spec F):
 * agents work on branches, rebase before PR; conflicts they cannot resolve become a human
 * request (the caller decides; this module reports the conflicting files).
 */
export interface GitAuth {
  /**
   * Token for HTTPS remotes. It reaches git as an `http.extraheader` entry
   * `AUTHORIZATION: basic base64("x-access-token:<token>")` through the process environment
   * (`GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_n` / `GIT_CONFIG_VALUE_n`, git 2.31+): never on the
   * command line, where a process listing would show it, never in a URL, and never written to
   * the clone's config. Basic, not bearer: GitHub's git endpoint answers a bearer header with
   * 401 "invalid credentials" even for a fine-grained PAT its REST API accepts.
   */
  token?: string;
  /**
   * The origin (`scheme://host[:port]`) the token belongs to. The header is only ever given to
   * a remote under this origin: a remote on another host, or one a `url.*.insteadOf` rewrite
   * sends elsewhere, gets no header. Without it, any http(s) remote may receive the token.
   * Callers derive it from the clone URL with `gitAuthFor()`.
   */
  origin?: string;
  /**
   * U-108 (W8j-skfind-httptokentest): git follows no redirect while it carries the token
   * (`http.followRedirects=false`). Once git follows one, it sends the rest of the command,
   * header and all, to the address the redirect named, on whatever host; a redirect now fails
   * the command ("returned error: 302"). The skills reader sets it. A project's own clone, fetch
   * and push do not: GitHub answers a renamed repository with a redirect on its own host.
   */
  noRedirects?: boolean;
}

/**
 * Where a git step takes the person's token: the token itself, or a function that reads it
 * when the step runs. The daemon passes a function that reads the vault, so a token replaced in
 * the app is used by the next clone, fetch or push (U-082), as the GitHub API client already
 * does (U-049); a token read once at start kept pushing as the old token's owner.
 */
export type GitTokenSource =
  | string
  | undefined
  | (() => Promise<string | null | undefined> | string | null | undefined);

/** The token a git step uses now (`GitTokenSource`); undefined when there is none. */
export async function resolveGitToken(source: GitTokenSource): Promise<string | undefined> {
  const token = typeof source === "function" ? await source() : source;
  return token || undefined;
}

/**
 * The auth for a clone URL: the token scoped to that URL's origin, or undefined when there is
 * no token or the URL is not http(s) (a local path or SSH remote needs no header).
 */
export function gitAuthFor(
  token: string | undefined,
  cloneUrl: string,
): { token: string; origin: string } | undefined {
  if (!token) return undefined;
  let url: URL;
  try {
    url = new URL(cloneUrl);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  return { token, origin: url.origin };
}

/**
 * Where the token goes for one network command against `remoteUrl`. Git's urlmatch lets the
 * most specific matching `http.<url>.extraheader` entry win (host, then path length), so a
 * header scoped to the origin loses to a human's entry for the repository path. Ours sits on
 * the repository URL itself (credentials, query and fragment dropped, trailing slash added)
 * and empty entries first reset every level that could carry an older header: the unscoped
 * key, the origin, and the repository path. Null when the remote is not http(s) or lies outside
 * `origin`: then no header is sent at all.
 *
 * Review of U-110 (round 2): the repository path is written once, with its slash. Git counts
 * `<repo>` and `<repo>/` as equally specific, so our empty entry on `<repo>/`, read after every
 * config file, also clears a human's header on `<repo>`. Git LFS (the smudge filter of a
 * checkout; a push's upload has `lfsTokenEnv`'s) reads the same config but takes one key only,
 * picking at random between keys that match equally well, and an empty value resets nothing
 * there: with an empty entry on `<repo>` too, about one checkout in five sent no token and
 * failed. Nothing may be added at the repository's address without the token.
 */
export function tokenScope(
  remoteUrl: string,
  origin?: string,
): { resets: string[]; key: string } | null {
  let url: URL;
  try {
    url = new URL(remoteUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (origin !== undefined && tokenHeaderKey(origin) !== tokenHeaderKey(url.origin)) return null;
  const path = url.pathname.replace(/\/+$/, "");
  const key = `http.${url.origin}${path}/.extraheader`;
  const resets = ["http.extraheader", `http.${url.origin}/.extraheader`];
  if (path) resets.push(key);
  return { resets, key };
}

/**
 * U-108 round 2: the environment that gives git-lfs the token for its requests to the LFS
 * address `endpoint` (Forerunner's own upload, `GitOps.push`), or nothing when the address lies
 * outside `auth.origin`. Not `tokenScope()`'s layout: git-lfs takes the values of the one most
 * specific key that matches, picks at random between `http.<url>.extraheader` and
 * `http.<url>/.extraheader` (it reads them as the same address), and reads an empty value as no
 * header rather than a reset, so the path's empty reset next to ours sent no token on about one
 * run in three (seen with git-lfs 3.4.1). Ours is the only key at the address's path; the
 * unscoped and origin resets are kept from `tokenScope()`'s layout.
 */
export function lfsTokenEnv(endpoint: string, auth?: GitAuth): NodeJS.ProcessEnv {
  if (!auth?.token) return {};
  const scope = tokenScope(endpoint, auth.origin);
  if (!scope) return {};
  const origin = new URL(endpoint).origin;
  let env: NodeJS.ProcessEnv = { ...process.env };
  const out: NodeJS.ProcessEnv = {};
  for (const [key, value] of [
    ["http.extraheader", ""],
    [`http.${origin}/.extraheader`, ""],
    [scope.key, tokenAuthHeader(auth.token)],
  ] as const) {
    const entry = gitConfigEnv(env, key, value);
    env = { ...env, ...entry };
    Object.assign(out, entry);
  }
  return out;
}

/**
 * The config key for a token scoped to `origin` (normalised to its URL origin), else the
 * global `http.extraheader`. A non-http(s) origin is `validation`.
 */
export function tokenHeaderKey(origin?: string): string {
  if (origin === undefined) return "http.extraheader";
  let scope: URL | null = null;
  try {
    scope = new URL(origin);
  } catch {
    scope = null;
  }
  if (!scope || (scope.protocol !== "http:" && scope.protocol !== "https:")) {
    throw new ForerunnerError(
      "validation",
      `a token's origin must be an http(s) URL: ${origin.slice(0, 80)}`,
      { details: { origin: origin.slice(0, 80) } },
    );
  }
  return `http.${scope.origin}/.extraheader`;
}

/** The header value git sends for `token`: Basic with GitHub's `x-access-token` user. */
export function tokenAuthHeader(token: string): string {
  return `AUTHORIZATION: basic ${basicCredential(token)}`;
}

/**
 * Whether a file still holds git's conflict markers (a line that starts "<<<<<<< " or
 * ">>>>>>> "): a conflict nobody resolved yet. A file that is gone or unreadable holds none.
 */
function holdsConflictMarkers(file: string): boolean {
  try {
    return /^(?:<{7}|>{7})(?: |$)/m.test(readFileSync(file, "utf8"));
  } catch {
    return false;
  }
}

function basicCredential(token: string): string {
  return Buffer.from(`x-access-token:${token}`, "utf8").toString("base64");
}

export interface GitIdentity {
  name: string;
  email: string;
  /**
   * w8-shared-repo (D-W8-36): run before each command that writes a commit, so a name or email
   * read from elsewhere (the GitHub account's noreply address) is current when git reads them.
   * It never throws: a failed read leaves the fallback in place.
   */
  ready?: () => Promise<void>;
}

export interface GitOpsOptions {
  cwd: string;
  auth?: GitAuth;
  identity?: GitIdentity;
  timeoutMs?: number;
  /** Process runner (tests record argv and env); default the platform's `run`. */
  runner?: (argv: readonly string[], opts?: RunOptions) => Promise<RunResult>;
  /**
   * Folders a push never carries to the host (`local-only.ts` `NEVER_PUSHED`: Local only and a
   * review's try folder, ADR 0113): before every push the branch is checked in code, since
   * `git add -f` gets past `.git/info/exclude`, and a branch that tracks a path under one that
   * the remote's default branch does not is refused with one sentence (`neverPushedWords`).
   */
  neverPush?: readonly string[];
  /**
   * TM-6 (leftovers7-tailmerge): git's own messages untranslated (`LC_ALL=C`, `LANGUAGE`
   * empty) for a caller that reads them: the copy's "local changes ... would be overwritten"
   * (`copyStoppedOf`), a push's refusal (`pushFailedWords`), the remote's credential prompt
   * (`must`). Without it, git speaks the process's language, as before; a person's git in
   * another language then gave the Files line without the file names.
   */
  untranslated?: boolean;
}

/**
 * One more `GIT_CONFIG_*` entry on top of what `base` already carries, so a caller's own
 * entries stay and git reads ours after them. A malformed count starts at 0.
 */
export function gitConfigEnv(
  base: NodeJS.ProcessEnv,
  key: string,
  value: string,
): NodeJS.ProcessEnv {
  const parsed = Number.parseInt(base.GIT_CONFIG_COUNT ?? "", 10);
  const n = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  return {
    GIT_CONFIG_COUNT: String(n + 1),
    [`GIT_CONFIG_KEY_${n}`]: key,
    [`GIT_CONFIG_VALUE_${n}`]: value,
  };
}

/** The git commands that write a commit, so need an author and a committer. */
const COMMIT_MAKERS = new Set([
  "commit",
  "commit-tree",
  "merge",
  "rebase",
  "cherry-pick",
  "revert",
  "am",
  "stash",
]);
/**
 * TM-6: the environment that keeps git's messages untranslated (`GitOpsOptions.untranslated`):
 * the C locale for messages, and no language list (GNU gettext reads `LANGUAGE` first).
 */
export const UNTRANSLATED_ENV: Readonly<Record<string, string>> = {
  LC_ALL: "C",
  LANGUAGE: "",
};
/** The name git commits under when the person never set one (the address is `EMAIL`'s). */
const FALLBACK_NAME = "Forerunner";
/**
 * U-108: where Forerunner's own git looks for hooks (`core.hooksPath`): the running program's
 * own file, on every platform. Git looks for `<it>/pre-push` and the like, and a file has
 * nothing under it, so no hook is ever found. Nothing is made on disk or left behind, and no
 * one can put a hook there, as they could in a folder made for it in the temporary folder.
 */
const NO_HOOKS = process.execPath;

/**
 * U-108 round 3 (the review of 19344537): `ForerunnerError.details.cause` of a push refused
 * because the push URL the folder's git config gives holds a control character (its words are
 * `pushFailedWords`'s). git-lfs reads its settings from `git config -l` one line at a time, so a
 * push URL with a line break, passed on to Forerunner's own LFS upload (`uploadLfs`), became more
 * settings there (a transfer agent the run named ran with the token's header in its
 * environment), while git read it as one URL.
 */
export const PUSH_URL_CAUSE = "push_url";

/**
 * U-108 round 3: the transports a command that carries the token may use (`git()`), as
 * `GIT_ALLOW_PROTOCOL`, which overrides every `protocol.*.allow` setting: http(s) only, so no
 * transport that runs a command the folder's git config names does (a local path's
 * upload-pack, ssh and its `core.sshCommand`, `ext::`, git:// through `core.gitProxy`, a remote
 * helper `remote.<name>.vcs` names by a path). With it goes an empty `core.alternateRefsCommand`
 * (a command-line setting, read after the folder's own): no alternate refs command runs.
 * Round 5: every such command but a clone, which reads no folder's config.
 */
const TOKEN_PROTOCOLS = "http:https";

/** Whether `text` holds a control character (U+0000 to U+001F, U+007F), as no real address does. */
function holdsControlChar(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return true;
  }
  return false;
}

export interface RebaseResult {
  ok: boolean;
  conflicts: string[];
  detail: string;
}

/** A file of the history: its mode and the name its content is stored under. */
export interface StoredFile {
  mode: string;
  sha: string;
}

/**
 * What someone other than the run changed in a folder while it worked there (`FolderWriters`,
 * runtime): whole files, and files the run wrote too, as its first step on them found them
 * (undefined: not there then, which a command of the run may have done), with each change someone
 * else made after one of its steps.
 */
export interface ChangedByOthers {
  files: string[];
  shared: {
    file: string;
    first: Buffer | null | undefined;
    later: { from: Buffer | null; to: Buffer | null }[];
  }[];
}

/** A file above this size stays out of the history of the person's own folder (`tooBig`). */
export const HISTORY_MAX_FILE_BYTES = 50 * 1024 * 1024;

export class GitOps {
  constructor(private readonly opts: GitOpsOptions) {}

  private base(): string[] {
    const argv = ["git"];
    if (this.opts.identity)
      argv.push(
        "-c",
        `user.name=${this.opts.identity.name}`,
        "-c",
        `user.email=${this.opts.identity.email}`,
      );
    // Keep output stable and non-interactive on both platforms. `credential.helper=` empties
    // the helper list from every config level (Git Credential Manager from Git for Windows'
    // system config included): git never offers the human's cached credential in place of
    // ours, never stores ours, and never erases theirs when a request fails.
    // U-108 (review of W8j-skchk-pushtoken): no hook and no file-system monitor runs. A run's
    // folder holds its own `.git`, which its commands can write (the sandbox mounts the folder);
    // git ran a `pre-push` hook planted there on this computer during our push, with the
    // token's header in its environment, and `core.fsmonitor` on every commit. `NO_HOOKS` is
    // a file, so no hook can be put under it.
    // U-114 (ADR 0126 item 2): no look into a repository inside the folder. A run can make one
    // (`git init sub`) with a `.git/config` of its own; once the folder tracks it, `git status`
    // and `git diff` ran `git status` inside it, and so a filter or textconv it names, here.
    // `addAll` keeps such a repository out of `git add` too, which does not read this setting.
    // Nor does a fetch, which went on into a submodule when the work tree's `.gitmodules` asked
    // (`fetchRecurseSubmodules = true`): in the project's own submodule's folder the run can
    // make a repository whose config names an ssh command, and `git fetch --prune origin` ran it
    // here, where no token's `GIT_ALLOW_PROTOCOL` kept git off ssh (U-114 round 3). A fetch
    // looks into no submodule; Forerunner never checks one out.
    // W1: file names come as they are, never as "Preisliste f\\303\\274r M\\303\\244rz.txt" in quotes:
    // such a file was no file to anything that read the names of a run's changes.
    argv.push(
      "-c",
      "core.quotePath=false",
      "-c",
      `core.hooksPath=${NO_HOOKS}`,
      "-c",
      "core.fsmonitor=false",
      "-c",
      "diff.ignoreSubmodules=all",
      "-c",
      "fetch.recurseSubmodules=false",
      "-c",
      "credential.helper=",
      "-c",
      "core.autocrlf=false",
      "-c",
      "core.safecrlf=false",
      "-c",
      "advice.detachedHead=false",
    );
    return argv;
  }

  /**
   * Run git. `remoteUrl` is the URL a network command talks to (clone, fetch, push); only
   * then does the token header reach the process, scoped by `tokenScope()`. Local commands
   * never carry it.
   */
  private async git(
    args: string[],
    extra: Partial<RunOptions> = {},
    remoteUrl?: string | null,
  ): Promise<RunResult> {
    // Every command runs inside opts.cwd; only clone/init may run before it exists. Never fall
    // back to the process working directory (that could touch an unrelated repository).
    const creates = args[0] === "clone" || args[0] === "init";
    if (!creates && !hasGitFolder(this.opts.cwd)) {
      throw new ForerunnerError("not_found", `not a git worktree: ${this.opts.cwd}`);
    }
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      // Git's own fallback, used only when no user.email is configured anywhere: without it a
      // commit fails with "unable to auto-detect email address" on a machine whose person never
      // set up git (Windows CI found it in the U-037 workspace commits). It never overrides a
      // configured address.
      EMAIL: process.env.EMAIL || "forerunner@localhost",
      GIT_TERMINAL_PROMPT: "0",
      GIT_ASKPASS: "",
      SSH_ASKPASS: "",
      GCM_INTERACTIVE: "never",
      // TM-6: messages a caller parses are in git's own words, whatever the person's language.
      ...(this.opts.untranslated ? UNTRANSLATED_ENV : {}),
      // W1 (ADR 0127): the history of a person's own folder is kept outside it.
      ...gitEnvOf(this.opts.cwd),
    };
    const scope =
      this.opts.auth?.token && remoteUrl ? tokenScope(remoteUrl, this.opts.auth.origin) : null;
    if (scope && this.opts.auth?.token) {
      // An empty value resets a multi-valued key. With the resets at every level and ours on
      // the most specific one, a header from the human's own config is never sent: ours is
      // the only Authorization git sends.
      for (const k of scope.resets) Object.assign(env, gitConfigEnv(env, k, ""));
      Object.assign(env, gitConfigEnv(env, scope.key, tokenAuthHeader(this.opts.auth.token)));
      if (this.opts.auth.noRedirects)
        Object.assign(env, gitConfigEnv(env, "http.followRedirects", "false"));
      // U-108 round 3 (the review of 19344537): a command the folder's git config names must not
      // run with the token's header in its environment. A command that carries it talks only
      // http(s) (`TOKEN_PROTOCOLS`): a promisor remote's lazy fetch over a local path, ssh,
      // git:// or a remote helper ran the upload-pack, ssh command, proxy command or helper the
      // folder named. And it runs no alternate refs command: with an alternates file, every
      // fetch ran `core.alternateRefsCommand` (empty, git finds no command to run and reads no
      // alternate refs). Round 5 (the reviews of 62024041): not a clone, which makes a new
      // repository and so reads no folder's config; with the rule, a clone that the person's own
      // includeIf file sent to ssh was refused ("transport 'ssh' not allowed", see `clone`).
      if (args[0] !== "clone") {
        env.GIT_ALLOW_PROTOCOL = TOKEN_PROTOCOLS;
        Object.assign(env, gitConfigEnv(env, "core.alternateRefsCommand", ""));
      }
    }
    const runner = this.opts.runner ?? run;
    if (this.opts.identity?.ready && COMMIT_MAKERS.has(args[0] ?? ""))
      await this.opts.identity.ready().catch(() => undefined);
    const name = await this.fallbackName(args);
    try {
      return await runner([...this.base(), ...name, ...args], {
        cwd: creates ? undefined : this.opts.cwd,
        timeoutMs: this.timeoutMs(),
        allowFailure: true,
        ...extra,
        // A caller's variables (a temporary index, `commitFile`) add to ours, never drop them.
        env: extra.env ? { ...env, ...extra.env } : env,
      });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") {
        throw new ForerunnerError("unavailable", "git is not installed or not on PATH", {
          cause: e,
        });
      }
      throw new ForerunnerError(
        "provider_error",
        `git ${args[0] ?? ""} could not run: ${redactToken(errorMessage(e), this.opts.auth?.token)}`,
        { cause: e },
      );
    }
  }

  /**
   * `-c user.name=Forerunner` for a command that makes a commit, when no user.name is set at
   * any level and no identity was given. Git takes the name from the account otherwise, and an
   * account without one (a container user, Linux CI) makes every commit fail with "empty ident
   * name not allowed". Unlike the address (`EMAIL` above), git has no low-priority setting for
   * the name, so the setting is passed only when nothing is configured: a person's own
   * user.name is never overridden.
   */
  private async fallbackName(args: readonly string[]): Promise<string[]> {
    if (this.opts.identity || !COMMIT_MAKERS.has(args[0] ?? "")) return [];
    const set = await this.git(["config", "--get", "user.name"]);
    return set.code === 0 && set.stdout.trim() ? [] : ["-c", `user.name=${FALLBACK_NAME}`];
  }

  private timeoutMs(): number {
    return this.opts.timeoutMs ?? 5 * 60 * 1000;
  }

  private must(r: RunResult, what: string): RunResult {
    if (r.timedOut) {
      // The runner killed the process tree at the wall-clock limit (a clone that never answers).
      throw new ForerunnerError("timeout", `git ${what} timed out after ${this.timeoutMs()} ms`, {
        details: { timeoutMs: this.timeoutMs() },
      });
    }
    if (r.code !== 0) {
      const detail = redactToken(`${r.stderr}\n${r.stdout}`.trim(), this.opts.auth?.token);
      // Credential helpers are off, so a remote that wants credentials we did not give fails
      // here rather than falling back to the human's store: name what is missing.
      const wanted = /(?:could not read Username for|Authentication failed for) '([^']+)'/.exec(
        r.stderr,
      );
      if (wanted && !this.opts.auth?.token) {
        let origin = wanted[1] ?? "";
        try {
          origin = new URL(origin).origin;
        } catch {
          // keep git's spelling
        }
        throw new ForerunnerError(
          "provider_auth",
          `git ${what} failed: no token configured for ${origin} (the remote asked for credentials; Forerunner never uses the human's git credential helper)`,
          { details: { code: r.code, origin } },
        );
      }
      throw new ForerunnerError("provider_error", `git ${what} failed: ${detail.slice(-800)}`, {
        // w8j-carried-rest (W8j-rvquit-failedpush): a git ended by a signal (its process killed)
        // says so, so a push cut short is told apart from one the host answered.
        details: { code: r.code, ...(r.signal ? { signal: r.signal } : {}) },
      });
    }
    return r;
  }

  /**
   * Clone into opts.cwd (created). The clone's own config says `core.autocrlf=false` from the
   * start (`--config`), as `pinLineEndings` keeps it: any other git used in the folder reads and
   * writes files as ours does. `noCheckout` (W8j-win-skfindred): no files are checked out (the
   * caller reads the tree itself; a checkout on Windows refuses names like `what?.md`).
   *
   * U-108 round 4: with the token, the token's header follows the URL git really clones from
   * (`urlGitUses`), as fetch and push follow `remote get-url`'s. Round 5 (the reviews of
   * 62024041): a clone carries no http(s)-only rule (`git()`). A person's insteadOf in a file
   * their global config includes only for some repositories (`includeIf "hasconfig:remote.*.url:
   * ..."` or `"gitdir:..."`) applies once git has made the new repository, so `urlGitUses` still
   * read the https URL, and with the rule every clone that include sent to ssh failed with
   * "transport 'ssh' not allowed". The header then stays in git's environment, scoped to the
   * https URL: git sends it over no other transport and to no other address, and the commands
   * that see it are the person's own (their ssh command), as before U-108.
   */
  async clone(
    url: string,
    opts: { depth?: number; branch?: string; noCheckout?: boolean } = {},
  ): Promise<void> {
    const args = ["clone", "--no-tags", "--config", "core.autocrlf=false"];
    if (opts.depth) args.push("--depth", String(opts.depth));
    if (opts.branch) args.push("--branch", opts.branch);
    // U-110 (W8j-wf-wincopy): the files are checked out only after the tree's names are checked.
    args.push("--no-checkout");
    args.push(url, this.opts.cwd);
    const used = this.opts.auth?.token ? await this.urlGitUses(url) : url;
    this.must(await this.git(args, { cwd: undefined }, used), "clone");
    if (opts.noCheckout) return;
    // U-110 (W8j-wf-wincopy): a tree with a name this computer cannot hold (on Windows: what?.md,
    // a:b.txt, CON.txt, README.md beside readme.md) is never checked out. Git for Windows refuses
    // such a checkout ("invalid path") after the clone, leaving a folder whose every file reads
    // as deleted, and two names in other capitals overwrite each other, so a run's commit would
    // carry that change. Leaving the names out is no way either: Git for Windows refuses them in
    // its index too, unless core.protectNTFS (its guard for the .git folder) is turned off. The
    // folder goes, and the refusal names the files (`cannotHoldSentence`).
    const cannot = await this.pathsCannotHold("HEAD");
    if (cannot.length) {
      rmSync(this.opts.cwd, { recursive: true, force: true });
      throw new ForerunnerError("validation", cannotHoldSentence(cannot), {
        details: { reason: CANNOT_HOLD_REASON, paths: cannot },
      });
    }
    // An empty repository has no commit to check out. A checkout git refuses for a name these
    // rules do not know leaves no half-written folder either. The checkout carries the clone's
    // token as the clone's own checkout did (review of U-110): Git LFS's smudge filter downloads
    // a private repository's LFS files during it, and that header is its only token. Joined with
    // U-108: it goes by the address the clone used, so where the person's own insteadOf sends the
    // clone to ssh or a local path, the checkout carries no token either.
    if (!(await this.resolveRef("HEAD"))) return;
    const out = await this.git(["reset", "--hard", "-q"], {}, used);
    if (out.code !== 0 || out.timedOut) rmSync(this.opts.cwd, { recursive: true, force: true });
    this.must(out, "checkout");
  }

  /**
   * U-110 (W8j-wf-wincopy): the paths of `ref`'s tree this computer cannot hold as files
   * (`pathsThisComputerCannotHold`: Windows' rules on Windows); none for a ref that is not there.
   */
  async pathsCannotHold(ref: string): Promise<string[]> {
    if (!(await this.resolveRef(ref))) return [];
    const r = this.must(
      await this.git(["ls-tree", "-r", "-z", "--name-only", "--full-tree", ref]),
      "ls-tree",
    );
    return pathsThisComputerCannotHold(r.stdout.split("\0").filter(Boolean));
  }

  /**
   * U-108 round 4 (the recheck of 4bdda6f3): the URL git really talks to for `url`, with the
   * person's own global and system `url.<x>.insteadOf` applied, as `git ls-remote --get-url`
   * gives it (it talks to no one). A person whose git sends GitHub's https addresses to ssh got
   * "transport 'ssh' not allowed" on every clone that carried the token: the token went by the
   * URL given, git by the rewritten one. Over ssh, a local path or another host, the clone now
   * carries no token, and the person's own sign-in does the work. Asked in an empty folder of
   * its own, which `GIT_DIR` names (no repository, so git looks for none) with
   * `GIT_CEILING_DIRECTORIES` above it (a search would stop there too), so no repository's config
   * takes part: not a task folder's, not one at Forerunner's own working folder, and not one
   * around the temporary folder (git's clone reads none of them). An include that matches only
   * the new repository (`clone`) is not read here. The URL as given when git gives no answer or
   * the folder cannot be made, so the token keeps to http(s) then too.
   */
  private async urlGitUses(url: string): Promise<string> {
    let none: string | null = null;
    try {
      none = mkdtempSync(join(tmpdir(), "fr-url-"));
      const r = await (this.opts.runner ?? run)(
        [...this.base(), "ls-remote", "--get-url", "--", url],
        {
          cwd: none,
          timeoutMs: this.timeoutMs(),
          allowFailure: true,
          env: {
            ...process.env,
            GIT_DIR: none,
            GIT_CEILING_DIRECTORIES: dirname(none),
            GIT_TERMINAL_PROMPT: "0",
          },
        },
      );
      const got = r.code === 0 ? r.stdout.replace(/\n$/, "") : "";
      return got && !holdsControlChar(got) ? got : url;
    } catch {
      return url;
    } finally {
      if (none) rmSync(none, { recursive: true, force: true });
    }
  }

  /** A new repository in opts.cwd, its own config saying our line endings (`pinLineEndings`). */
  async init(defaultBranch = "main"): Promise<void> {
    const outside = historyOutside(this.opts.cwd);
    if (outside) mkdirSync(dirname(outside), { recursive: true });
    this.must(
      await this.git(["init", "-b", defaultBranch, this.opts.cwd], { cwd: undefined }),
      "init",
    );
    await this.pinLineEndings();
  }

  /**
   * The folder's own config (`.git/config`) says `core.autocrlf=false`, the setting every
   * command of ours runs with (`base()`), so any other git used in the folder reads and writes
   * files as ours does (R-copystuck, ADR 0113): the person's own git in this computer's copy,
   * where Git for Windows' default `core.autocrlf=true` (its system config) would write a file
   * it restores with CRLF, or an agent's in its worktree. The folder's config beats the system
   * and global ones. Before, a file the person put back with their own git still read as
   * changed to ours, and the copy never followed a merge again. Writes only when the folder
   * does not say so already (`.git/config` is left alone then); true when it wrote.
   */
  async pinLineEndings(): Promise<boolean> {
    const now = await this.git(["config", "--local", "--type=bool", "--get", "core.autocrlf"]);
    if (now.code === 0 && now.stdout.trim() === "false") return false;
    this.must(
      await this.git(["config", "--local", "--replace-all", "core.autocrlf", "false"]),
      "config core.autocrlf",
    );
    return true;
  }

  async fetch(remote = "origin"): Promise<void> {
    const url = this.opts.auth?.token ? await this.remoteUrl(remote) : null;
    this.must(await this.git(["fetch", "--prune", remote], {}, url), "fetch");
  }

  async currentBranch(): Promise<string> {
    return this.must(
      await this.git(["rev-parse", "--abbrev-ref", "HEAD"]),
      "rev-parse",
    ).stdout.trim();
  }

  async headSha(): Promise<string> {
    return this.must(await this.git(["rev-parse", "HEAD"]), "rev-parse HEAD").stdout.trim();
  }

  /** The remote's default branch as the clone recorded it (`refs/remotes/origin/HEAD`). */
  async remoteDefaultBranch(remote = "origin"): Promise<string> {
    const r = await this.git(["symbolic-ref", "--short", `refs/remotes/${remote}/HEAD`]);
    const ref = r.stdout.trim();
    if (r.code !== 0 || !ref.startsWith(`${remote}/`)) {
      throw new ForerunnerError(
        "validation",
        `the repository has no default branch at ${remote} (an empty repository?)`,
        { details: { remote } },
      );
    }
    return ref.slice(remote.length + 1);
  }

  /** The URL of `remote` as the checkout's config has it; null when there is no such remote. */
  async remoteUrl(remote = "origin"): Promise<string | null> {
    const r = await this.git(["remote", "get-url", remote]);
    if (r.code !== 0 && !r.timedOut) return null;
    return this.must(r, `remote get-url ${remote}`).stdout.trim();
  }

  /** Local branch names under `prefix`, sorted by name. */
  async localBranches(prefix = ""): Promise<string[]> {
    const r = this.must(
      await this.git([
        "for-each-ref",
        "--format=%(refname:short)",
        `refs/heads/${prefix.replace(/^\/+/, "")}*`,
      ]),
      "for-each-ref",
    );
    return r.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && l.startsWith(prefix))
      .sort();
  }

  /** The branches `remote` has as this checkout last fetched them, without `HEAD`, sorted. */
  async remoteBranches(remote = "origin"): Promise<string[]> {
    const r = this.must(
      await this.git(["for-each-ref", "--format=%(refname:short)", `refs/remotes/${remote}/`]),
      "for-each-ref",
    );
    return r.stdout
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith(`${remote}/`) && l !== `${remote}/HEAD`)
      .map((l) => l.slice(remote.length + 1))
      .sort();
  }

  /** True when `ref` names a commit in this checkout (`origin/<branch>`, a local branch, a sha). */
  async hasRef(ref: string): Promise<boolean> {
    const r = await this.git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    if (r.code === 0) return true;
    if (r.code === 1) return false;
    this.must(r, `rev-parse --verify ${ref}`);
    return false;
  }

  /**
   * `checkout -B name from`. With `keepIgnored` (merged-copy, ADR 0113) an ignored file the
   * checkout would replace stops it instead (`--no-overwrite-ignore`): by default git overwrites
   * ignored files without a word, and the person's Local only files are ignored ones.
   */
  async createBranch(
    name: string,
    from = "HEAD",
    opts: { keepIgnored?: boolean } = {},
  ): Promise<void> {
    const keep = opts.keepIgnored ? ["--no-overwrite-ignore"] : [];
    this.must(await this.git(["checkout", ...keep, "-B", name, from]), `checkout -B ${name}`);
  }

  async checkout(ref: string): Promise<void> {
    this.must(await this.git(["checkout", ref]), `checkout ${ref}`);
  }

  /**
   * Ends a rebase, merge, revert or cherry-pick a process that went away left half done (the
   * app closed or crashed mid-step), so the next checkout and rebase are not refused. Returns
   * the steps ended; one that was not under way is left alone.
   */
  async abortUnfinished(): Promise<string[]> {
    const ended: string[] = [];
    const steps: [string, string[]][] = [
      ["rebase-merge", ["rebase", "--abort"]],
      ["rebase-apply", ["rebase", "--abort"]],
      ["MERGE_HEAD", ["merge", "--abort"]],
      ["REVERT_HEAD", ["revert", "--abort"]],
      ["CHERRY_PICK_HEAD", ["cherry-pick", "--abort"]],
    ];
    for (const [marker, abort] of steps) {
      const at = (await this.git(["rev-parse", "--git-path", marker])).stdout.trim();
      if (!at || !existsSync(isAbsolute(at) ? at : join(this.opts.cwd, at))) continue;
      if ((await this.git(abort)).code === 0) ended.push(abort[0] ?? marker);
    }
    return ended;
  }

  /** Whether git's step `marker` (`rebase-merge`, `MERGE_HEAD`, ...) is under way here. */
  private async underWay(marker: string): Promise<boolean> {
    const at = (await this.git(["rev-parse", "--git-path", marker])).stdout.trim();
    return !!at && existsSync(isAbsolute(at) ? at : join(this.opts.cwd, at));
  }

  /**
   * TM-2 (leftovers7-tailmerge): finishes a rebase or a merge a person left under way in this
   * folder after resolving its conflicts (a conflict card's steps, answered "I resolved it"
   * before `git rebase --continue` or the merge's commit). A file still holding conflict
   * markers is not resolved: the step stays under way and `conflicts` names it. A resolved file
   * not staged yet is staged; a commit the resolution left empty is skipped; a rebase that stops
   * at a later commit's conflict is read the same way. `step` is null when nothing was under way.
   * Git's messages are never parsed: the markers, the index and git's own step files decide.
   */
  async finishUnfinished(): Promise<{
    step: "rebase" | "merge" | null;
    ok: boolean;
    conflicts: string[];
  }> {
    const rebasing = async () =>
      (await this.underWay("rebase-merge")) || (await this.underWay("rebase-apply"));
    const step = (await rebasing())
      ? "rebase"
      : (await this.underWay("MERGE_HEAD"))
        ? "merge"
        : null;
    if (!step) return { step, ok: true, conflicts: [] };
    // No editor ever opens: the commit message is the one git prepared.
    const env = { GIT_EDITOR: "true" };
    for (let i = 0; i < 500; i++) {
      const unmerged = (await this.git(["diff", "--name-only", "--diff-filter=U"])).stdout
        .split(/\r?\n/)
        .filter(Boolean);
      const marked = unmerged.filter((f) => holdsConflictMarkers(join(this.opts.cwd, f)));
      if (marked.length) return { step, ok: false, conflicts: marked };
      if (unmerged.length) this.must(await this.git(["add", "-A", "--", ...unmerged]), "add");
      if (step === "merge") {
        this.must(await this.git(["commit", "--no-edit"], { env }), "commit");
        return { step, ok: true, conflicts: [] };
      }
      const r = await this.git(["rebase", "--continue"], { env });
      if (!(await rebasing())) {
        this.must(r, "rebase --continue");
        return { step, ok: true, conflicts: [] };
      }
      if (r.code === 0) continue;
      // Stopped again: a later commit's conflict (read at the next turn), or a commit the
      // resolution left with nothing to commit, which is skipped.
      const left = (await this.git(["diff", "--name-only", "--diff-filter=U"])).stdout.trim();
      const staged = (await this.git(["diff", "--cached", "--quiet"])).code !== 0;
      if (!left && !staged)
        this.must(await this.git(["rebase", "--skip"], { env }), "rebase --skip");
      else if (!left) this.must(r, "rebase --continue");
    }
    return { step, ok: false, conflicts: [] };
  }

  /**
   * What is not committed in the folder, each untracked file by its own path (`-uall`, so the
   * output can be long: an untracked folder is no longer one line). A repository a run made
   * inside the folder ("sub/": git lists a folder it cannot walk into because it holds a
   * repository of its own) is no change: Forerunner never commits it (U-114, `addAll`).
   */
  async status(): Promise<{ dirty: boolean; files: string[] }> {
    const r = this.must(
      await this.git(["status", "--porcelain", "-z", "-uall"], {
        maxOutputBytes: 512 * 1024 * 1024,
      }),
      "status",
    );
    const files: string[] = [];
    const fields = r.stdout.split("\0");
    for (let i = 0; i < fields.length; i++) {
      const f = fields[i] ?? "";
      if (f.length < 4) continue;
      // A rename or copy names its source in the next field.
      if (f[0] === "R" || f[0] === "C") i++;
      if (f.startsWith("?? ") && f.endsWith("/")) continue;
      files.push(f.slice(3));
    }
    return { dirty: files.length > 0, files };
  }

  /**
   * U-114 (ADR 0126 item 2): the repositories inside the folder, by path: the gitlinks the index
   * holds and each untracked folder that holds a repository of its own (`ls-files` lists it as
   * "path/", since git does not walk into it). Read from the index and the folder's names, never
   * by looking into one of them.
   */
  async nestedRepositories(): Promise<string[]> {
    const { tracked, untracked } = await this.nestedByKind();
    return [...new Set([...tracked, ...untracked])].sort();
  }

  /** `nestedRepositories`, the index's gitlinks apart from the untracked repositories. */
  private async nestedByKind(): Promise<{ tracked: string[]; untracked: string[] }> {
    const big = { maxOutputBytes: 512 * 1024 * 1024 };
    const tracked: string[] = [];
    const staged = this.must(await this.git(["ls-files", "-z", "--stage"], big), "ls-files");
    for (const rec of staged.stdout.split("\0")) {
      const tab = rec.indexOf("\t");
      if (rec.startsWith("160000 ") && tab > 0) tracked.push(rec.slice(tab + 1));
    }
    const others = this.must(
      await this.git(["ls-files", "-z", "--others", "--exclude-standard"], big),
      "ls-files --others",
    );
    const untracked = others.stdout
      .split("\0")
      .filter((p) => p.endsWith("/"))
      .map((p) => p.slice(0, -1));
    return { tracked, untracked };
  }

  /**
   * W1 (ADR 0127): the files of the person's own folder that are too big for its history: it may
   * hold their videos or data, and each snapshot would copy them into Forerunner's data. They are
   * worked with like any other file; only the review's diff and Undo do not cover them.
   */
  async tooBig(): Promise<string[]> {
    if (!historyOutside(this.opts.cwd)) return [];
    const r = await this.git(["ls-files", "-z", "--others", "--modified", "--exclude-standard"], {
      maxOutputBytes: 256 * 1024 * 1024,
    });
    this.must(r, "ls-files");
    return [...new Set(r.stdout.split("\0"))].filter((p) => {
      if (!p) return false;
      try {
        return lstatSync(join(this.opts.cwd, ...p.split("/"))).size > HISTORY_MAX_FILE_BYTES;
      } catch {
        return false;
      }
    });
  }

  /**
   * `git add -A`, without looking into a repository inside the folder (U-114): git's own `add`
   * runs `git status` inside a tracked one to see whether it changed (whatever
   * `diff.ignoreSubmodules` says), which runs a filter its own config names, and records an
   * untracked one as a gitlink, a pointer to a commit only this computer has. So:
   * - an untracked repository (one the run made) stays in the folder, out of the commit;
   * - a gitlink the index holds (the project's own submodule, or one the run staged) whose
   *   folder holds a repository now is left out of `git add` and its pointer recorded by
   *   `git update-index`, which reads that repository's HEAD and runs nothing in it (a
   *   repository with no HEAD keeps the pointer it had): a submodule the run moved to another
   *   commit is committed as `git add -A` committed it before;
   * - a gitlink whose folder is gone, empty or no repository goes through `git add -A`, which
   *   finds nothing there to look into: a removal is committed, an empty folder (a submodule
   *   nobody initialised) is no change.
   */
  private async addAll(): Promise<void> {
    const { tracked, untracked } = await this.nestedByKind();
    const repos = tracked.filter((p) => existsAtAll(join(this.opts.cwd, ...p.split("/"), ".git")));
    const keepOut = [...untracked, ...repos, ...(await this.tooBig())].map(
      (p) => `:(exclude,literal)${p}`,
    );
    this.must(
      await this.git(["add", "-A", ...(keepOut.length ? ["--", ".", ...keepOut] : [])]),
      "add",
    );
    if (repos.length) this.must(await this.git(["update-index", "--", ...repos]), "update-index");
  }

  async commitAll(
    message: string,
    opts: { allowEmpty?: boolean } = {},
  ): Promise<{ sha: string; committed: boolean }> {
    await this.addAll();
    // What is staged is the commit: a repository `addAll` left out is no change (U-114). A
    // gitlink the run staged itself is one: `dirty` counts a changed pointer, which `base`'s
    // `all` would hide, and `--cached` compares the index with HEAD, never a work tree, so
    // nothing runs inside the repository.
    const staged = await this.git(["diff", "--cached", "--quiet", "--ignore-submodules=dirty"]);
    if (staged.code !== 0 && staged.code !== 1) this.must(staged, "diff --cached");
    const dirty = staged.code === 1;
    if (!dirty && !opts.allowEmpty) return { sha: await this.headSha(), committed: false };
    this.must(
      await this.git(["commit", "-q", ...(dirty ? [] : ["--allow-empty"]), "-m", message]),
      "commit",
    );
    return { sha: await this.headSha(), committed: true };
  }

  /** Whether the repository has a commit yet (a fresh `init` has none). */
  async hasCommits(): Promise<boolean> {
    return (await this.git(["rev-parse", "--verify", "--quiet", "HEAD"])).code === 0;
  }

  /** Stage every change, new and deleted files included (`git add -A`, `addAll`). */
  async stageAll(): Promise<void> {
    await this.addAll();
  }

  /** The files the index changes against `base` (default HEAD): what `stageAll` staged. */
  async stagedFiles(base = "HEAD"): Promise<string[]> {
    return this.must(await this.git(["diff", "--cached", "--name-only", base]), "diff --cached")
      .stdout.split(/\r?\n/)
      .filter(Boolean);
  }

  /** Add a remote, or point an existing one at `url`. */
  async setRemote(name: string, url: string): Promise<void> {
    const has = (await this.git(["remote", "get-url", name])).code === 0;
    this.must(
      await this.git(has ? ["remote", "set-url", name, url] : ["remote", "add", name, url]),
      `remote ${has ? "set-url" : "add"} ${name}`,
    );
  }

  /** Rebase the current branch onto `base`; on conflicts, abort and report the files. */
  async rebaseOnto(base: string): Promise<RebaseResult> {
    const r = await this.git(["rebase", base]);
    if (r.code === 0) return { ok: true, conflicts: [], detail: r.stdout.trim() };
    const conflicts = (await this.git(["diff", "--name-only", "--diff-filter=U"])).stdout
      .split(/\r?\n/)
      .filter(Boolean);
    await this.git(["rebase", "--abort"]);
    return {
      ok: false,
      conflicts,
      detail: redactToken(r.stderr.trim(), this.opts.auth?.token).slice(-800),
    };
  }

  /**
   * Replay the commits of `branch` (default the current one) that are not in `upstream` onto
   * `onto` (`git rebase --onto <onto> <upstream> [<branch>]`): a dependent branch rebuilt from
   * its dependencies' marker (`DEPS_BASE_REF`) onto a new base replays only the task's own
   * commits (merge commits are dropped, as a plain rebase drops them). On conflicts, abort and
   * report the files; the branch is then as it was.
   */
  async rebaseOntoFrom(onto: string, upstream: string, branch?: string): Promise<RebaseResult> {
    const r = await this.git(["rebase", "--onto", onto, upstream, ...(branch ? [branch] : [])]);
    if (r.code === 0) return { ok: true, conflicts: [], detail: r.stdout.trim() };
    const conflicts = (await this.git(["diff", "--name-only", "--diff-filter=U"])).stdout
      .split(/\r?\n/)
      .filter(Boolean);
    await this.git(["rebase", "--abort"]);
    return {
      ok: false,
      conflicts,
      detail: redactToken(r.stderr.trim(), this.opts.auth?.token).slice(-800),
    };
  }

  /**
   * Merge `ref` into the current branch (a fast-forward when it can be, unless
   * `noFastForward`: then always a merge commit, so a branch that brought other work in shows
   * it; `message` names the merge commit); on conflicts, abort and report the files.
   */
  async mergeFrom(
    ref: string,
    message?: string,
    opts: { noFastForward?: boolean } = {},
  ): Promise<RebaseResult> {
    const r = await this.git([
      "merge",
      "--no-edit",
      ...(opts.noFastForward ? ["--no-ff"] : []),
      ...(message ? ["-m", message] : []),
      ref,
    ]);
    if (r.code === 0) return { ok: true, conflicts: [], detail: r.stdout.trim() };
    const conflicts = (await this.git(["diff", "--name-only", "--diff-filter=U"])).stdout
      .split(/\r?\n/)
      .filter(Boolean);
    await this.git(["merge", "--abort"]);
    return {
      ok: false,
      conflicts,
      detail: redactToken(r.stderr.trim(), this.opts.auth?.token).slice(-800),
    };
  }

  /**
   * Push the branch; never force unless explicitly asked, and never to the default branch. A
   * force push without `defaultBranch` is refused rather than attempted: the rule could not be
   * applied, and a caller that forgot the branch would otherwise force-push `main`. `lease`
   * (F18 round 4, with `force`): the commit the remote branch must still be at, so the push is
   * refused when anyone pushed to it since (`--force-with-lease=<branch>:<lease>`); without it
   * the lease is the remote-tracking ref, which a fetch just before moves to whatever is there.
   *
   * U-108 (review of W8j-skchk-pushtoken): the branch goes to the branch of the same name on the
   * remote (`refs/heads/<branch>:refs/heads/<branch>`), so a push refspec in the folder's own
   * config (`remote.origin.push`, which a run can write: its folder's `.git` is in the sandbox)
   * never sends it anywhere else; with only the name, git mapped the task's branch to main. With
   * `defaultBranch` declared, a push to it is refused forced or not ("pushing main needs a
   * human"); only a first commit to an empty repository (`ensureBaseBranch`) or a new one
   * (`repo-create`) pushes its default branch, and they declare none.
   *
   * U-108 rounds 3 and 4: a push URL holding a control character is refused before anything is
   * uploaded or pushed, every push URL on every push (`pushUrlOf`, `details.cause:
   * PUSH_URL_CAUSE`).
   */
  async push(
    branch: string,
    opts: { remote?: string; force?: boolean; defaultBranch?: string; lease?: string } = {},
  ): Promise<void> {
    if (opts.force && !opts.defaultBranch) {
      throw new ForerunnerError(
        "autonomy_insufficient",
        `force-pushing ${branch} needs the repository's default branch declared (defaultBranch), so a default branch is never forced`,
      );
    }
    if (opts.defaultBranch && branch === opts.defaultBranch) {
      throw new ForerunnerError(
        "autonomy_insufficient",
        `${opts.force ? "force-pushing" : "pushing"} ${branch} needs a human`,
      );
    }
    const remote = opts.remote ?? "origin";
    if (this.opts.neverPush?.length) {
      const held = await this.neverPushedIn(branch, opts.defaultBranch, remote);
      if (held.length)
        throw new ForerunnerError("path_not_allowed", neverPushedWords(branch, held), {
          details: { cause: NEVER_PUSHED_CAUSE, paths: held.slice(0, 20) },
        });
    }
    const args = ["push", "-u", remote, `refs/heads/${branch}:refs/heads/${branch}`];
    if (opts.force)
      args.splice(
        1,
        0,
        opts.lease ? `--force-with-lease=${branch}:${opts.lease}` : "--force-with-lease",
      );
    const url = await this.pushUrlOf(remote, `git push ${branch}`);
    // U-108 round 2: the Git LFS files the commits carry go up first, by Forerunner itself
    // (`uploadLfs`); git-lfs's own pre-push hook no longer runs.
    const pointers = this.mayCarryLfs()
      ? await this.lfsPointersIn(`refs/heads/${branch}`, remote)
      : [];
    if (pointers.length) await this.uploadLfs(branch, remote, pointers, url);
    this.must(await this.git(args, {}, url), `push ${branch}`);
  }

  /**
   * The push URL of `remote` as git will use it (pushurl and insteadOf / pushInsteadOf
   * applied): the first, which the token and the LFS upload go by; null when there is no such
   * remote. U-108 round 3: no real address holds a control character, and one with a line break
   * became more settings in git-lfs's view of Forerunner's own upload (it reads `git config -l`
   * one line at a time), a command the run named among them. Round 4: git pushes to every push
   * URL, so each is checked, on every push, token or not (`remote get-url --push --all`, one per
   * line); a line break inside one is read from the config values themselves (`-z`): the
   * pushurls, or the urls when there is none. Refused before git runs (`PUSH_URL_CAUSE`).
   */
  private async pushUrlOf(remote: string, what: string): Promise<string | null> {
    const refuse = () =>
      new ForerunnerError(
        "validation",
        `${what} refused: the push URL of ${remote} holds a control character`,
        { details: { cause: PUSH_URL_CAUSE, remote } },
      );
    const set = await this.git([
      "config",
      "-z",
      "--get-regexp",
      `^remote\\.${remote.replace(/[^A-Za-z0-9_-]/g, ".")}\\.(push)?url$`,
    ]);
    const values = (set.code === 0 ? set.stdout.split("\0") : [])
      .filter((entry) => entry.includes("\n"))
      .map((entry) => ({
        push: entry.slice(0, entry.indexOf("\n")).toLowerCase().endsWith(".pushurl"),
        value: entry.slice(entry.indexOf("\n") + 1),
      }));
    const pushed = values.some((v) => v.push) ? values.filter((v) => v.push) : values;
    if (pushed.some((v) => holdsControlChar(v.value))) throw refuse();
    const r = await this.git(["remote", "get-url", "--push", "--all", remote]);
    if (r.code !== 0) return null;
    // Round 5: each line as git printed it (git ends its lines with a line feed alone, Git for
    // Windows too), so a carriage return a `pushInsteadOf` base puts at a URL's end is refused.
    const urls = r.stdout.replace(/\n$/, "").split("\n");
    if (urls.some((u) => holdsControlChar(u))) throw refuse();
    return urls[0]?.trim() || null;
  }

  /**
   * U-108 round 2: whether this folder may hold Git LFS files: git-lfs has run in it (its
   * `.git/lfs` exists: the clean or smudge filter made it) or its `.gitattributes` names the LFS
   * filter. No process runs for a folder that does neither; a folder whose `.git` is not a
   * folder (a linked worktree) is always looked at.
   */
  private mayCarryLfs(): boolean {
    const dotGit = gitFolderOf(this.opts.cwd);
    try {
      if (!statSync(dotGit).isDirectory() || existsSync(join(dotGit, "lfs"))) return true;
    } catch {
      return true;
    }
    try {
      return /\bfilter=lfs\b/.test(readFileSync(join(this.opts.cwd, ".gitattributes"), "utf8"));
    } catch {
      return false;
    }
  }

  /**
   * U-108 round 2: the Git LFS pointers that the commits of `ref` no branch of `remote` has yet
   * carry, each with the first path it is at; plumbing only (no filter, no hook). A pointer is a
   * blob under 1024 bytes in git-lfs's pointer form, whatever the attributes say, as git-lfs's
   * own pre-push read them.
   */
  async lfsPointersIn(ref: string, remote = "origin"): Promise<LfsPointer[]> {
    const big = { maxOutputBytes: 256 * 1024 * 1024 };
    const listed = this.must(
      await this.git(
        [
          "rev-list",
          "--objects",
          `--filter=blob:limit=${POINTER_MAX_BYTES}`,
          ref,
          "--not",
          `--remotes=${remote}`,
        ],
        big,
      ),
      `rev-list ${ref}`,
    );
    const names = new Map<string, string>();
    for (const line of listed.stdout.split("\n")) {
      const m = /^([0-9a-f]{40,64}) (.*)$/.exec(line);
      if (m?.[1] && !names.has(m[1])) names.set(m[1], m[2] ?? "");
    }
    if (!names.size) return [];
    const checked = this.must(
      await this.git(["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"], {
        ...big,
        input: `${[...names.keys()].join("\n")}\n`,
      }),
      "cat-file --batch-check",
    );
    const small: { sha: string; size: number }[] = [];
    for (const line of checked.stdout.split("\n")) {
      const m = /^([0-9a-f]{40,64}) blob (\d+)$/.exec(line);
      if (m?.[1] && Number(m[2]) < POINTER_MAX_BYTES) small.push({ sha: m[1], size: Number(m[2]) });
    }
    if (!small.length) return [];
    const read = this.must(
      await this.git(["cat-file", "--batch"], {
        ...big,
        input: `${small.map((s) => s.sha).join("\n")}\n`,
      }),
      "cat-file --batch",
    ).stdout;
    // Each answer is "<sha> blob <size>\n<content>\n". The content ends where the next asked
    // object's line starts: a blob that is not text does not keep its byte count once read as
    // text, and a pointer is plain ASCII.
    const found = new Map<string, LfsPointer>();
    let at = 0;
    for (let i = 0; i < small.length; i++) {
      const s = small[i] as { sha: string; size: number };
      const head = `${s.sha} blob ${s.size}\n`;
      const start = read.indexOf(head, at);
      if (start < 0) break;
      const from = start + head.length;
      const next = small[i + 1];
      const end = next ? read.indexOf(`\n${next.sha} blob ${next.size}\n`, from) : read.length - 1;
      if (end < from) break;
      const pointer = parsePointer(read.slice(from, end));
      if (pointer && !found.has(pointer.oid))
        found.set(pointer.oid, { ...pointer, path: names.get(s.sha) ?? "" });
      at = end;
    }
    return [...found.values()];
  }

  /**
   * U-108 round 2: upload the Git LFS files `pointers` name before `branch` is pushed, as
   * git-lfs's pre-push hook did, with none of the folder's git config files or hooks in play
   * (`lfs.ts` says why): each file's content is copied out of the folder's LFS storage, checked
   * against its pointer, into a repository of Forerunner's own in the temporary folder, and
   * `git lfs push --object-id` runs there. Its config names the push URL (`pushUrl`) as the
   * remote and pins the LFS address to the push URL's (`lfs.url`, `lfs.pushurl`) for an http(s)
   * remote, where the token's header is scoped to that address; `core.askPass` is emptied as
   * `GIT_ASKPASS` is. The pins only repeat the address git-lfs derives from that remote by
   * itself: what keeps the folder's settings out is this clean repository, and the push URL,
   * the one setting here from the folder, has passed `pushUrlOf`, which refuses every push URL
   * with a control character before this runs (`PUSH_URL_CAUSE`). Refused before
   * git pushes, with the cause `lfs.ts` names, when git-lfs is not installed, a file's content is
   * not here, the `.lfsconfig` on the branch keeps the files on another server, or the upload
   * fails.
   */
  private async uploadLfs(
    branch: string,
    remote: string,
    pointers: LfsPointer[],
    pushUrl: string | null,
  ): Promise<void> {
    const files = pointers.map((p) => p.path);
    const named = files.slice(0, 3).join(", ");
    const own = mkdtempSync(join(tmpdir(), "fr-lfs-"));
    try {
      const clean = new GitOps({
        cwd: own,
        auth: this.opts.auth,
        runner: this.opts.runner,
        timeoutMs: this.opts.timeoutMs,
        untranslated: this.opts.untranslated,
      });
      clean.must(await clean.git(["init", "-q", own], { cwd: undefined }), "init");
      // Asked in Forerunner's own repository: without git-lfs, `git lfs` in the folder would run
      // an `alias.lfs` the folder's config names (git tries an alias after a missing command).
      if ((await clean.git(["lfs", "version"])).code !== 0)
        throw lfsPushError(
          { why: "not_installed", files },
          `git push ${branch} refused: its commits carry Git LFS files (${named}) and git-lfs is not installed`,
        );
      if (!pushUrl)
        throw lfsPushError(
          { why: "upload", files },
          `git push ${branch} failed: ${remote} has no push URL for its Git LFS files`,
        );
      const endpoint = lfsEndpointOf(pushUrl);
      const elsewhere = await this.lfsConfigElsewhere(branch, remote, endpoint ?? pushUrl);
      if (elsewhere)
        throw lfsPushError(
          { why: "elsewhere", files, host: elsewhere },
          `git push ${branch} refused: the branch's .lfsconfig keeps its Git LFS files (${named}) on ${elsewhere}`,
        );
      const common = this.must(
        await this.git(["rev-parse", "--git-common-dir"]),
        "rev-parse --git-common-dir",
      ).stdout.trim();
      const lfsDir = join(isAbsolute(common) ? common : join(this.opts.cwd, common), "lfs");
      const missing: string[] = [];
      for (const p of pointers) {
        const copied = await copyVerifiedObject(
          lfsObjectPath(lfsDir, p.oid),
          lfsObjectPath(join(own, ".git", "lfs"), p.oid),
          p,
        );
        if (!copied) missing.push(p.path);
      }
      if (missing.length)
        throw lfsPushError(
          { why: "missing", files: missing },
          `git push ${branch} refused: the content of its Git LFS files (${missing.slice(0, 3).join(", ")}) is not on this computer`,
        );
      const pins = [
        "-c",
        `remote.${remote}.url=${pushUrl}`,
        "-c",
        "core.askPass=",
        ...(endpoint ? ["-c", `lfs.url=${endpoint}`, "-c", `lfs.pushurl=${endpoint}`] : []),
      ];
      // A hundred at a time: Windows limits a command line to 32,767 characters.
      for (let i = 0; i < pointers.length; i += 100) {
        const oids = pointers.slice(i, i + 100).map((p) => p.oid);
        // The token goes in through `lfsTokenEnv`, not `git()`'s scope (it says why).
        const up = await clean.git([...pins, "lfs", "push", "--object-id", remote, ...oids], {
          env: endpoint ? lfsTokenEnv(endpoint, this.opts.auth) : {},
        });
        if (up.timedOut) this.must(up, `push ${branch}`);
        if (up.code !== 0) {
          const detail = redactToken(`${up.stderr}\n${up.stdout}`.trim(), this.opts.auth?.token);
          throw lfsPushError(
            { why: "upload", files },
            `git push ${branch} failed: git lfs push: ${detail.slice(-800)}`,
            { code: up.code, ...(up.signal ? { signal: up.signal } : {}) },
          );
        }
      }
    } finally {
      rmSync(own, { recursive: true, force: true });
    }
  }

  /**
   * U-108 round 2: the server the `.lfsconfig` on `branch` keeps its LFS files on, when it names
   * one other than `own` (the push URL's LFS address); null when it names none or that one. The
   * file is read as data (`git config --blob`, which follows no include).
   */
  private async lfsConfigElsewhere(
    branch: string,
    remote: string,
    own: string,
  ): Promise<string | null> {
    const keys = `^(lfs\\.(push)?url|remote\\.${remote.replace(/[^A-Za-z0-9_-]/g, ".")}\\.lfs(push)?url)$`;
    const r = await this.git([
      "config",
      "--blob",
      `refs/heads/${branch}:.lfsconfig`,
      "--get-regexp",
      keys,
    ]);
    if (r.code !== 0) return null;
    for (const line of r.stdout.split("\n")) {
      const value = line.slice(line.indexOf(" ") + 1).trim();
      if (!value || line.indexOf(" ") < 0 || sameLfsEndpoint(value, own)) continue;
      try {
        return new URL(value).host || value;
      } catch {
        return value;
      }
    }
    return null;
  }

  /**
   * The paths under the `neverPush` folders that a push of `ref` would upload: tracked at its
   * tip, or touched by any of its commits no remote branch has yet (an agent's own commit that
   * added a file and a later one that removed it still carry it). A folder the remote's default
   * branch already tracks is the repository's own and is not checked. Tip names are read raw
   * (`-z`) and the log's unquoted, so names with spaces or non-ASCII letters compare as they are.
   * The folders match in any capitals (`trackedUnder`; U-113, review of 8d3b8014).
   */
  async neverPushedIn(ref: string, defaultBranch?: string, remote = "origin"): Promise<string[]> {
    const guarded: string[] = [];
    for (const f of this.opts.neverPush ?? []) {
      const onBase = defaultBranch
        ? await this.trackedUnder(`${remote}/${defaultBranch}`, [f])
        : null;
      if (!onBase?.length) guarded.push(f);
    }
    if (!guarded.length) return [];
    const atTip = await this.trackedUnder(ref, guarded);
    if (atTip === null) {
      // A branch that cannot be read is never pushed unchecked.
      this.must(await this.git(["rev-parse", "--verify", `${ref}^{commit}`]), `ls-tree ${ref}`);
      return [];
    }
    // In any capitals, as `trackedUnder` reads the tip (U-113): `local only/notes.txt` is the
    // person's file on Windows and macOS. The person's own GIT_LITERAL_PATHSPECS would turn the
    // `:(icase)` magic into a name no path has.
    const log = this.must(
      await this.git(
        [
          "-c",
          "core.quotePath=false",
          "log",
          "--format=",
          "--name-only",
          ref,
          "--not",
          `--remotes=${remote}`,
          "--",
          ...guarded.map((f) => `:(icase)${f}`),
        ],
        { env: { GIT_LITERAL_PATHSPECS: "0" } },
      ),
      `log ${ref}`,
    );
    const touched = underNeverPushed(
      log.stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
      guarded,
    );
    return [...new Set([...atTip, ...touched])];
  }

  /**
   * The files `rev` tracks under the folders (relative, forward slashes, read raw with `-z`);
   * null when `rev` names no commit here. The folders are names at the top of the tree, matched
   * in any capitals (`sameFolderName`, U-113, review of 8d3b8014): on Windows and macOS a tree's
   * `local only` is the folder `Local only`, and a link of that name leads the folder elsewhere.
   * Git's pathspecs are exact and ls-tree takes no `:(icase)`, so the top's names are read
   * first and the matching ones listed as the tree spells them.
   */
  async trackedUnder(rev: string, folders: readonly string[]): Promise<string[] | null> {
    if (!folders.length) return [];
    const top = await this.git(["ls-tree", "-z", "--name-only", rev]);
    if (top.code !== 0) return null;
    const names = underNeverPushed(top.stdout.split("\0").filter(Boolean), folders);
    if (!names.length) return [];
    const r = await this.git(["ls-tree", "-r", "-z", "--name-only", rev, "--", ...names]);
    if (r.code !== 0) return null;
    return underNeverPushed(r.stdout.split("\0").filter(Boolean), names);
  }

  /** True when `ancestor` is reachable from `of` (the base has not moved past the branch). */
  async isAncestor(ancestor: string, of = "HEAD"): Promise<boolean> {
    const r = await this.git(["merge-base", "--is-ancestor", ancestor, of]);
    if (r.code === 0) return true;
    if (r.code === 1) return false;
    // Any other exit is git failing (an unknown ref): reported, never read as "not an ancestor".
    this.must(r, `merge-base --is-ancestor ${ancestor} ${of}`);
    return false;
  }

  /** Point `ref` (`refs/...`) at `rev`; null removes it (nothing when it does not exist). */
  async setRef(ref: string, rev: string | null): Promise<void> {
    if (rev !== null) {
      this.must(await this.git(["update-ref", ref, rev]), `update-ref ${ref}`);
      return;
    }
    if (await this.hasRef(ref))
      this.must(await this.git(["update-ref", "-d", ref]), "update-ref -d");
  }

  /**
   * The refs under `prefix` (`refs/forerunner/deps/`) with the commit each names, sorted by
   * name: the dependencies a dependent branch's marker holds.
   */
  async refsUnder(prefix: string): Promise<{ ref: string; sha: string }[]> {
    const r = this.must(
      await this.git(["for-each-ref", "--format=%(refname) %(objectname)", prefix]),
      "for-each-ref",
    );
    return r.stdout
      .split(/\r?\n/)
      .map((l) => l.trim().split(/\s+/))
      .filter((p): p is [string, string] => p.length === 2 && !!p[0] && !!p[1])
      .map(([ref, sha]) => ({ ref, sha }))
      .sort((a, b) => a.ref.localeCompare(b.ref));
  }

  /** The refs under `prefix`, each with the files its commit changed (W1, ADR 0127). */
  async changesUnder(prefix: string): Promise<{ ref: string; sha: string; files: string[] }[]> {
    const refs = await this.refsUnder(prefix);
    if (!refs.length) return [];
    const r = this.must(
      await this.git([
        ...["-c", "core.quotePath=false", "log", "--no-walk=unsorted", "--no-renames"],
        ...["--name-only", "--format=>%H", `--glob=${prefix}*`],
      ]),
      "log",
    );
    const files = new Map<string, string[]>();
    let at: string[] = [];
    for (const line of r.stdout.split("\n"))
      if (/^>[0-9a-f]{40,64}$/.test(line)) {
        at = [];
        files.set(line.slice(1), at);
      } else if (line) at.push(line);
    return refs.map((x) => ({ ...x, files: files.get(x.sha) ?? [] }));
  }

  /** How many commits `to` has that `from` has not, merge commits left out (`rev-list --count`). */
  async commitCount(from: string, to = "HEAD"): Promise<number> {
    const r = this.must(
      await this.git(["rev-list", "--count", "--no-merges", `${from}..${to}`]),
      "rev-list --count",
    );
    return Number(r.stdout.trim()) || 0;
  }

  /** Whether `base..head` holds a merge commit (a branch that brought other work in by merging). */
  async hasMergesSince(base: string, head = "HEAD"): Promise<boolean> {
    const r = this.must(
      await this.git(["rev-list", "--merges", "--max-count=1", `${base}..${head}`]),
      "rev-list --merges",
    );
    return r.stdout.trim() !== "";
  }

  /** The commit `ref` names in this checkout, or null when it names none. */
  async resolveRef(ref: string): Promise<string | null> {
    const r = await this.git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    if (r.code === 0) return r.stdout.trim() || null;
    if (r.code === 1) return null;
    this.must(r, `rev-parse --verify ${ref}`);
    return null;
  }

  /** The best common ancestor of `a` and `b`, or null when they share none. */
  async mergeBase(a: string, b = "HEAD"): Promise<string | null> {
    const r = await this.git(["merge-base", a, b]);
    if (r.code === 0) return r.stdout.trim() || null;
    if (r.code === 1) return null;
    this.must(r, `merge-base ${a} ${b}`);
    return null;
  }

  /**
   * The tree a merge of `a` and `b` would make, written to the object store without touching
   * the worktree or any ref (`git merge-tree --write-tree`, git 2.38 or later). Null when the
   * two conflict, or when this git cannot do it.
   */
  async mergeTree(a: string, b: string): Promise<string | null> {
    const r = await this.git(["merge-tree", "--write-tree", "--no-messages", a, b]);
    if (r.code !== 0) return null;
    return r.stdout.split(/\r?\n/)[0]?.trim() || null;
  }

  /**
   * The files a merge of `a` and `b` would conflict in, worked out without touching the
   * worktree (`git merge-tree --write-tree --name-only`); empty when they merge cleanly or
   * when this git cannot tell.
   */
  async conflictFiles(a: string, b: string): Promise<string[]> {
    const r = await this.git(["merge-tree", "--write-tree", "--name-only", "--no-messages", a, b]);
    if (r.code !== 1) return [];
    return r.stdout
      .split(/\r?\n/)
      .slice(1)
      .map((l) => l.trim())
      .filter(Boolean);
  }

  /**
   * The patch id (`git patch-id --stable`) of the change from `from` (a commit or a tree) to
   * `to`, diffed without context lines so the id names the changed lines alone; "empty" for no
   * change. Two ways of making the same change (a rebase, a merge of other work in) share it.
   */
  async patchId(from: string, to = "HEAD"): Promise<string> {
    const diff = this.must(
      await this.git([
        "diff",
        "-U0",
        "--binary",
        "--full-index",
        "--no-color",
        "--no-ext-diff",
        "--no-renames",
        from,
        to,
        "--",
      ]),
      "diff",
    ).stdout;
    if (!diff.trim()) return "empty";
    const id = this.must(
      await this.git(["patch-id", "--stable"], { input: diff }),
      "patch-id",
    ).stdout.trim();
    return id.split(/\s+/)[0] || "empty";
  }

  /** The parents of a commit, first parent first (a merge commit has two or more). */
  async parentsOf(rev = "HEAD"): Promise<string[]> {
    const line = this.must(
      await this.git(["rev-list", "--parents", "-n", "1", rev]),
      `rev-list --parents ${rev}`,
    ).stdout.trim();
    return line.split(/\s+/).slice(1);
  }

  /** The files whose content differs between the commits `from` and `to` (tree to tree). */
  async filesBetween(from: string, to = "HEAD"): Promise<string[]> {
    return this.must(await this.git(["diff", "--name-only", from, to]), "diff")
      .stdout.split(/\r?\n/)
      .filter(Boolean);
  }

  /** The files `head` (default HEAD) changes since it left `base`. */
  async changedFiles(base: string, head = "HEAD"): Promise<string[]> {
    return this.must(await this.git(["diff", "--name-only", `${base}...${head}`]), "diff")
      .stdout.split(/\r?\n/)
      .filter(Boolean);
  }

  /** The last commit's subject line. */
  async headSubject(): Promise<string> {
    return (await this.log(1))[0]?.subject ?? "";
  }

  async log(n = 10): Promise<{ sha: string; subject: string }[]> {
    const r = this.must(await this.git(["log", `-n${n}`, "--pretty=format:%H%x09%s"]), "log");
    return r.stdout
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => {
        const [sha, ...rest] = l.split("\t");
        return { sha: sha ?? "", subject: rest.join("\t") };
      });
  }

  /**
   * Sets the work since HEAD aside (a cancelled task's run, phase C): every change, new and
   * deleted files included, is kept as one commit under `ref` (HEAD does not move), then the
   * worktree goes back to HEAD. Ignored files stay as they are. Returns the files set aside;
   * with none, nothing changes and an older commit under `ref` is dropped, so a later
   * `bringBack` never brings back work from before.
   */
  async setAside(ref: string, message: string): Promise<string[]> {
    await this.stageAll();
    const files = await this.stagedFiles();
    if (files.length === 0) {
      if (await this.hasRef(ref))
        this.must(await this.git(["update-ref", "-d", ref]), "update-ref -d");
      return [];
    }
    const tree = this.must(await this.git(["write-tree"]), "write-tree").stdout.trim();
    const commit = this.must(
      await this.git(["commit-tree", tree, "-p", "HEAD", "-m", message]),
      "commit-tree",
    ).stdout.trim();
    this.must(await this.git(["update-ref", ref, commit]), "update-ref");
    this.must(await this.git(["reset", "--hard", "-q", "HEAD"]), "reset --hard");
    return files;
  }

  /**
   * Keep what is staged now (`stageAll`), against HEAD, under `ref`, with the folder and HEAD as
   * they are (W1, ADR 0127: what one run of a task changed, so it can be taken out later). Null,
   * and no ref, when nothing is staged. `made`: files kept as they were then (`commitTheirs`).
   */
  async keepStaged(
    ref: string,
    message: string,
    made: ReadonlyMap<string, StoredFile> = new Map(),
  ): Promise<string | null> {
    if (!(await this.stagedFiles()).length) return null;
    let tree = this.must(await this.git(["write-tree"]), "write-tree").stdout.trim();
    if (made.size) {
      const env = { GIT_INDEX_FILE: join(tmpdir(), `forerunner-index-${randomUUID()}`) };
      try {
        this.must(await this.git(["read-tree", tree], { env }), "read-tree");
        await this.setEntries(made, env);
        tree = this.must(await this.git(["write-tree"], { env }), "write-tree").stdout.trim();
      } finally {
        rmSync(env.GIT_INDEX_FILE, { force: true });
      }
    }
    const commit = this.must(
      await this.git(["commit-tree", tree, "-p", "HEAD", "-m", message]),
      "commit-tree",
    ).stdout.trim();
    this.must(await this.git(["update-ref", ref, commit]), "update-ref");
    return commit;
  }

  /**
   * Commit what someone else changed in the folder while a run worked there (W1, ADR 0127), so
   * that what is staged after it is the run's change alone: their files as they are staged, and of
   * a file the run wrote too their part of it. That part is the file as the run found it, with each
   * later change of theirs merged in; on the very lines the run had changed too, theirs counts.
   * The folder and everything staged stay as they are.
   *
   * A file the run itself made is its work, whatever they changed in it since: `made` says how it
   * was before their latest change, for `keepStaged`, so taking the work out leaves it. With
   * `stopped` (a run that was cut short, which no review reads) such a file is theirs.
   */
  async commitTheirs(
    theirs: ChangedByOthers,
    message: string,
    opts: { stopped?: boolean } = {},
  ): Promise<{ parts: string[]; made: Map<string, StoredFile> }> {
    const temp = join(tmpdir(), `forerunner-theirs-${randomUUID()}`);
    mkdirSync(temp);
    try {
      const names = new Set([...theirs.files, ...theirs.shared.map((s) => s.file)]);
      const staged = await this.entries(["ls-files", "-s", "-z"], names);
      const head = await this.entries(["ls-tree", "-r", "-z", "--full-tree", "HEAD"], names);
      const change = new Map<string, StoredFile | null>();
      for (const f of theirs.files) change.set(f, staged.get(f) ?? null);
      const parts: string[] = [];
      const made = new Map<string, StoredFile>();
      for (const s of theirs.shared) {
        const had = head.get(s.file) ?? null;
        const mode = staged.get(s.file)?.mode ?? had?.mode ?? "100644";
        if (!mode.startsWith("100") || (s.first === undefined && had)) continue;
        const last = s.later.at(-1);
        if (!had && !s.first && last?.from && last.to) {
          parts.push(s.file);
          if (opts.stopped) change.set(s.file, staged.get(s.file) ?? null);
          else made.set(s.file, { mode, sha: await this.stored(temp, s.file, last.from) });
          continue;
        }
        const part = await this.theirPart(temp, s.first ?? null, s.later);
        const sha = part ? await this.stored(temp, s.file, part) : null;
        if (sha === (had?.sha ?? null)) continue;
        change.set(s.file, sha ? { mode: had?.mode ?? mode, sha } : null);
        parts.push(s.file);
      }
      if (!change.size) return { parts, made };
      const env = { GIT_INDEX_FILE: join(temp, "index") };
      this.must(await this.git(["read-tree", "HEAD"], { env }), "read-tree");
      await this.setEntries(change, env);
      const tree = this.must(await this.git(["write-tree"], { env }), "write-tree").stdout.trim();
      const commit = this.must(
        await this.git(["commit-tree", tree, "-p", "HEAD", "-m", message]),
        "commit-tree",
      ).stdout.trim();
      this.must(await this.git(["update-ref", "HEAD", commit]), "update-ref");
      return { parts, made };
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }

  /** Set these files in the index `env` names (null: not in it). */
  private async setEntries(
    files: ReadonlyMap<string, StoredFile | null>,
    env: { GIT_INDEX_FILE: string },
  ): Promise<void> {
    const input = [...files]
      .map(([f, e]) => `${e?.mode ?? "0"} ${e?.sha ?? "0".repeat(40)}\t${f}\0`)
      .join("");
    const args = ["update-index", "-z", "--index-info"];
    this.must(await this.git(args, { env, input }), "update-index");
  }

  /** Of `names`, the mode and the stored content each has in the index or a commit. */
  private async entries(
    list: string[],
    names: ReadonlySet<string>,
  ): Promise<Map<string, StoredFile>> {
    const r = await this.git(list, { maxOutputBytes: 256 * 1024 * 1024 });
    const out = new Map<string, StoredFile>();
    for (const rec of this.must(r, list[0] ?? "").stdout.split("\0")) {
      const tab = rec.indexOf("\t");
      const path = rec.slice(tab + 1);
      const sha = /\b[0-9a-f]{40,64}\b/.exec(rec.slice(0, tab))?.[0];
      if (tab > 0 && sha && names.has(path)) out.set(path, { mode: rec.slice(0, 6), sha });
    }
    return out;
  }

  /** A file as one step found it, with what someone else made of it later merged in. */
  private async theirPart(
    temp: string,
    first: Buffer | null,
    later: readonly { from: Buffer | null; to: Buffer | null }[],
  ): Promise<Buffer | null> {
    let part = first;
    const [ours, base, theirs] = ["ours", "base", "theirs"].map((n) => join(temp, n)) as [
      string,
      string,
      string,
    ];
    for (const { from, to } of later) {
      if (!to) part = null;
      else if (part && from) {
        writeFileSync(ours, part);
        writeFileSync(base, from);
        writeFileSync(theirs, to);
        // Written into `ours` by git; where both changed the same lines, theirs. A file git cannot
        // merge (a picture) is theirs as a whole.
        const merged = await this.git(["merge-file", "-q", "--theirs", ours, base, theirs]);
        part = merged.code === 0 ? readFileSync(ours) : to;
      } else part = to;
    }
    return part;
  }

  /** `content` stored as git would store it from `path`. */
  private async stored(temp: string, path: string, content: Buffer): Promise<string> {
    const file = join(temp, "content");
    writeFileSync(file, content);
    const args = ["hash-object", "-w", `--path=${path}`, file];
    return this.must(await this.git(args), "hash-object").stdout.trim();
  }

  /**
   * Take the change from `before` to `after` back out of the folder, file by file, keeping what
   * was done since (W1, ADR 0127; Take this work out in a project's folder). A file still as
   * `after` has it goes back to `before`. One changed since has only this change taken out of it
   * (`git apply` of the reverse), and where the same lines changed it stays as it is: its version
   * of `before` is then written beside it under `besideName`'s name, unless something is there.
   * `done`: files a move that was cut short went through already.
   * Nothing goes through a link on the way. The caller committed the folder first, so nothing it
   * replaces is lost.
   */
  async takeBack(
    before: string,
    after: string,
    besideName: (path: string) => string,
    done: ReadonlySet<string> = new Set(),
  ): Promise<{ files: string[]; kept: { file: string; beside: string | null }[] }> {
    await this.stageAll();
    const files: string[] = [];
    const kept: { file: string; beside: string | null }[] = [];
    const raw = this.must(
      await this.git(["diff-tree", "-r", "-z", "--raw", "--no-renames", before, after]),
      "diff-tree",
    ).stdout.split("\0");
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const path = raw[i + 1] as string;
      const [mode = "", , was = "", then = ""] = (raw[i] as string).slice(1).split(" ");
      const old = /^0+$/.test(was) ? null : { mode, sha: was };
      const made = /^0+$/.test(then) ? null : then;
      // A repository of its own inside the folder is nothing Forerunner takes apart.
      if (mode === "160000" || (raw[i] as string).split(" ")[1] === "160000") continue;
      if (done.has(path)) continue;
      const abs = join(this.opts.cwd, ...path.split("/"));
      if (path.includes("/") && linkOnTheWay(this.opts.cwd, dirname(abs)) !== null) {
        kept.push({ file: path, beside: null });
        continue;
      }
      const now = this.must(
        await this.git(["ls-files", "-s", "-z", "--", `:(top,literal)${path}`]),
        "ls-files",
      ).stdout.split(" ")[1];
      const there = existsAtAll(abs);
      if (there ? now === old?.sha : !old) continue;
      if (there ? now === made : !made) {
        if (old) await this.writeBlob(path, old);
        else this.removeFile(abs);
        files.push(path);
        continue;
      }
      // It was removed since, by a person or a later task: that stays.
      if (!there) continue;
      if (old && made && now && (await this.applyBetween(after, before, path))) {
        files.push(path);
        continue;
      }
      const beside = old ? besideName(path) : null;
      const free = beside && !existsAtAll(join(this.opts.cwd, ...beside.split("/")));
      if (old && beside && free) await this.writeBlob(beside, old);
      kept.push({ file: path, beside: free ? beside : null });
    }
    return { files, kept };
  }

  /** The change of one file from `from` to `to` applied to the folder; false: it does not fit. */
  private async applyBetween(from: string, to: string, path: string): Promise<boolean> {
    const file = join(tmpdir(), `forerunner-back-${randomUUID()}.patch`);
    try {
      this.must(
        // Written by git itself: the bytes of a file in any encoding, never read as text here.
        await this.git([
          "diff",
          "--binary",
          "--no-color",
          "--no-ext-diff",
          `--output=${file}`,
          from,
          to,
          "--",
          `:(top,literal)${path}`,
        ]),
        "diff --output",
      );
      return (await this.git(["apply", "--whitespace=nowarn", file])).code === 0;
    } finally {
      rmSync(file, { force: true });
    }
  }

  /** Write a stored file to `path` in the folder, its bytes and mode as stored. */
  private async writeBlob(path: string, blob: { mode: string; sha: string }): Promise<void> {
    const env = { GIT_INDEX_FILE: join(tmpdir(), `forerunner-index-${randomUUID()}`) };
    try {
      const entry = `${blob.mode},${blob.sha},${path}`;
      this.must(
        await this.git(["update-index", "--add", "--cacheinfo", entry], { env }),
        "update-index",
      );
      this.must(await this.git(["checkout-index", "-f", "--", path], { env }), "checkout-index");
    } finally {
      rmSync(env.GIT_INDEX_FILE, { force: true });
    }
  }

  /** Remove a file, and the folders it leaves empty up to the project's folder. */
  private removeFile(abs: string): void {
    rmSync(abs, { force: true });
    for (let d = dirname(abs); d !== this.opts.cwd && isInside(this.opts.cwd, d); d = dirname(d)) {
      try {
        rmdirSync(d);
      } catch {
        return;
      }
    }
  }

  /**
   * Brings back the work set aside under `ref` (`setAside`), on top of the worktree as it is
   * now, uncommitted; the ref is removed. `missing` when nothing is set aside there;
   * `conflict` when the folder changed since in the same places: nothing is applied then (git
   * apply is all or nothing) and the ref stays.
   */
  async bringBack(
    ref: string,
  ): Promise<{ result: "restored"; files: string[] } | { result: "missing" | "conflict" }> {
    if (!(await this.hasRef(ref))) return { result: "missing" };
    const files = this.must(
      await this.git(["diff", "--name-only", `${ref}~1`, ref]),
      "diff --name-only",
    )
      .stdout.split(/\r?\n/)
      .filter(Boolean);
    // git's own patch, plain: a person's `color.ui=always` or external diff tool would make
    // `git apply` refuse it, and the work would not come back.
    const patch = this.must(
      await this.git(["diff", "--binary", "--no-color", "--no-ext-diff", `${ref}~1`, ref]),
      "diff --binary",
    ).stdout;
    const file = join(gitFolderOf(this.opts.cwd), "forerunner-bring-back.patch");
    writeFileSync(file, patch.endsWith("\n") ? patch : `${patch}\n`);
    try {
      const applied = await this.git(["apply", "--binary", "--whitespace=nowarn", file]);
      if (applied.code !== 0) return { result: "conflict" };
    } finally {
      rmSync(file, { force: true });
    }
    this.must(await this.git(["update-ref", "-d", ref]), "update-ref -d");
    return { result: "restored", files };
  }

  /**
   * `commitAll`, except that `keepOut.files` go into the commit as `keepOut.rev` has them (the
   * worktree keeps its own versions, uncommitted): a project folder's snapshot before a task's
   * next run keeps the task's own work in progress out of it, so that run's change set (what the
   * critic reads, `git diff HEAD`) is the task's whole work (budget-resume). A file `rev` lacks
   * is left out of the commit. Empty when nothing else changed.
   */
  async commitAllExcept(
    message: string,
    keepOut: { rev: string; files: readonly string[] },
  ): Promise<{ sha: string; committed: boolean }> {
    await this.addAll();
    if (keepOut.files.length)
      this.must(
        await this.git(["reset", "-q", keepOut.rev, "--", ...keepOut.files]),
        "reset (keep out)",
      );
    this.must(await this.git(["commit", "-q", "--allow-empty", "-m", message]), "commit");
    return { sha: await this.headSha(), committed: true };
  }

  /**
   * The change of commit `rev` (against its first parent) applied to the folder, or taken back
   * (`reverse`), and committed as `message` with only those files (other changes in the folder
   * stay as they are): a cancelled task's work in progress set aside and brought back
   * (budget-resume). `ok` false, with nothing changed, when the same files changed since.
   */
  async applyCommitted(
    rev: string,
    message: string,
    opts: { reverse?: boolean } = {},
  ): Promise<{ ok: boolean; files: string[] }> {
    const files = await this.filesBetween(`${rev}~1`, rev);
    if (!files.length) return { ok: true, files };
    const patch = this.must(
      await this.git(["diff", "--binary", "--no-color", "--no-ext-diff", `${rev}~1`, rev]),
      "diff --binary",
    ).stdout;
    // In the system's temp folder, never under `<cwd>/.git`: in a linked worktree `.git` is a
    // file, and writing there failed (the review of budget-resume).
    const file = join(tmpdir(), `forerunner-apply-${randomUUID()}.patch`);
    writeFileSync(file, patch.endsWith("\n") ? patch : `${patch}\n`);
    try {
      const applied = await this.git([
        "apply",
        "--index",
        "--binary",
        "--whitespace=nowarn",
        ...(opts.reverse ? ["-R"] : []),
        file,
      ]);
      if (applied.code !== 0) return { ok: false, files };
    } finally {
      rmSync(file, { force: true });
    }
    this.must(await this.git(["commit", "-q", "-m", message, "--", ...files]), "commit");
    return { ok: true, files };
  }

  /** `reset --hard <rev>`: the checked-out branch and the folder as `rev` has them. */
  async resetHard(rev: string): Promise<void> {
    this.must(await this.git(["reset", "--hard", "-q", rev]), `reset --hard ${rev}`);
  }

  /** The subjects of the commits in `from..to`, newest first. */
  async subjectsBetween(from: string, to = "HEAD"): Promise<string[]> {
    return this.must(await this.git(["log", "--format=%s", `${from}..${to}`]), "log")
      .stdout.split(/\r?\n/)
      .filter(Boolean);
  }

  /**
   * W15B-01: the commits `rev` has that nothing in `keep` reaches, oldest first, each with its
   * parents and subject: what moving a branch away from `rev` would leave on no branch. `keep`
   * goes to `git log <rev> --not ...` as given (commits, refs, `--remotes`, `--exclude=<name>`
   * then `--branches`). Null when there are more than `max` of them (the caller holds, never
   * reads a part as the whole).
   */
  async commitsOnlyIn(
    rev: string,
    keep: readonly string[],
    max = 200,
  ): Promise<{ sha: string; parents: string[]; subject: string }[] | null> {
    const out = this.must(
      await this.git([
        "log",
        "--no-color",
        "--topo-order",
        "--reverse",
        `--max-count=${max + 1}`,
        "--format=%H%x09%P%x09%s",
        rev,
        "--not",
        ...keep,
        "--",
      ]),
      "log --not",
    )
      .stdout.split(/\r?\n/)
      .filter(Boolean)
      .map((l) => {
        const [sha = "", parents = "", ...subject] = l.split("\t");
        return { sha, parents: parents.split(" ").filter(Boolean), subject: subject.join("\t") };
      });
    return out.length > max ? null : out;
  }

  /**
   * W15B-01: whether the two-parent merge commit `rev` holds nothing of its own: its tree is
   * the one a clean merge of its parents makes (`git merge-tree --write-tree`), so dropping it
   * loses nothing its parents do not keep. False for a merge with a hand-made resolution, a
   * changed file or more than two parents; null when this git cannot tell (before 2.38).
   */
  async mergeAddsNothing(rev: string): Promise<boolean | null> {
    const parents = await this.parentsOf(rev);
    if (parents.length !== 2) return false;
    const r = await this.git([
      "merge-tree",
      "--write-tree",
      "--no-messages",
      parents[0] as string,
      parents[1] as string,
    ]);
    // 1: the parents conflict, so the commit holds someone's resolution.
    if (r.code === 1) return false;
    if (r.code !== 0) return null;
    const merged = r.stdout.split(/\r?\n/)[0]?.trim();
    const own = this.must(
      await this.git(["rev-parse", `${rev}^{tree}`]),
      "rev-parse tree",
    ).stdout.trim();
    return !!merged && merged === own;
  }

  /**
   * W15B-01: the commits `ref` named before, newest first, as this checkout's reflog has them
   * (a remote-tracking branch records each fetch and push); empty without a reflog.
   */
  async formerTips(ref: string, max = 50): Promise<string[]> {
    const r = await this.git(["log", "-g", "--no-color", `--max-count=${max}`, "--format=%H", ref]);
    if (r.code !== 0) return [];
    return [...new Set(r.stdout.split(/\r?\n/).filter(Boolean))];
  }

  /**
   * Removes `branch` from the remote (a cancelled task's pushed work in progress,
   * budget-resume). Never the default branch: refused like a force-push of it. False when the
   * remote has no such branch or refused.
   */
  async deleteRemoteBranch(
    branch: string,
    opts: { remote?: string; defaultBranch: string },
  ): Promise<boolean> {
    if (!opts.defaultBranch || branch === opts.defaultBranch)
      throw new ForerunnerError("autonomy_insufficient", `deleting ${branch} needs a human`);
    const remote = opts.remote ?? "origin";
    // U-108 round 4: no push URL with a control character is used here either.
    const url = await this.pushUrlOf(remote, `git push --delete ${branch}`);
    const r = await this.git(["push", remote, "--delete", branch], {}, url);
    if (r.code !== 0) return false;
    await this.git(["update-ref", "-d", `refs/remotes/${remote}/${branch}`]);
    return true;
  }

  /** The file `path` (relative, `/`-separated) as the commit `rev` holds it; null when absent. */
  async fileAt(rev: string, path: string): Promise<string | null> {
    const r = await this.git(["cat-file", "blob", `${rev}:${path}`]);
    return r.code === 0 ? r.stdout : null;
  }

  /**
   * Commits `content` as the file `path` (relative, `/`-separated) on top of HEAD, leaving the
   * files in the worktree as they are: an app's own write to a folder a run may be changing at
   * the same time (the person's answers in the decision record, phase C) joins the baseline the
   * run's change set is measured against, so that set (`git diff HEAD`, the critic's evidence;
   * `setAside`, a cancel) holds only the run's own changes. The commit is built in a temporary
   * index, and HEAD moves only if nothing moved it meanwhile; the worktree's index then takes
   * the file's new entry. Returns the commit, or null when HEAD already holds that content.
   */
  async commitFile(path: string, content: string, message: string): Promise<string | null> {
    const head = this.must(await this.git(["rev-parse", "HEAD"]), "rev-parse HEAD").stdout.trim();
    const blob = this.must(
      await this.git(["hash-object", "-w", "--stdin"], { input: content }),
      "hash-object",
    ).stdout.trim();
    const entry = `100644,${blob},${path}`;
    const index = join(tmpdir(), `forerunner-index-${randomUUID()}`);
    const env = { GIT_INDEX_FILE: index };
    try {
      this.must(await this.git(["read-tree", head], { env }), "read-tree");
      this.must(
        await this.git(["update-index", "--add", "--cacheinfo", entry], { env }),
        "update-index",
      );
      const tree = this.must(await this.git(["write-tree"], { env }), "write-tree").stdout.trim();
      const before = this.must(
        await this.git(["rev-parse", `${head}^{tree}`]),
        "rev-parse tree",
      ).stdout.trim();
      if (tree === before) return null;
      const commit = this.must(
        await this.git(["commit-tree", tree, "-p", head, "-m", message]),
        "commit-tree",
      ).stdout.trim();
      this.must(await this.git(["update-ref", "HEAD", commit, head]), "update-ref");
      // Best effort: without it `git status` reads the file as staged back to its old content.
      await this.git(["update-index", "--add", "--cacheinfo", entry]);
      return commit;
    } finally {
      rmSync(index, { force: true });
    }
  }

  // ---- merged-actions: a pull request's preview and taking merged work out -------------------

  /**
   * Fetch one ref of the remote (`git fetch <remote> <ref>`), such as GitHub's
   * `refs/pull/<n>/head` for a pull request whose branch is gone: the commit it names is then in
   * this clone (and in FETCH_HEAD). False when the remote has no such ref.
   */
  async fetchRef(ref: string, remote = "origin"): Promise<boolean> {
    const url = this.opts.auth?.token ? await this.remoteUrl(remote) : null;
    const r = await this.git(["fetch", "--no-tags", remote, ref], {}, url);
    return r.code === 0;
  }

  /**
   * A second working folder of this clone at commit `rev`, with no branch
   * (`git worktree add --detach`): a pull request's version to look at beside the copy. The
   * folder must not exist yet.
   */
  async worktreeAdd(dir: string, rev: string): Promise<void> {
    this.must(await this.git(["worktree", "add", "--detach", "--force", dir, rev]), "worktree add");
  }

  /**
   * Removes a working folder `worktreeAdd` made (`git worktree remove --force`, whatever was
   * changed in it), and forgets one whose folder is gone (`git worktree prune`). A folder git
   * does not know is deleted as a plain folder.
   */
  async worktreeRemove(dir: string): Promise<void> {
    const r = await this.git(["worktree", "remove", "--force", "--force", dir]);
    if (r.code !== 0) rmSync(dir, { recursive: true, force: true });
    await this.git(["worktree", "prune"]);
  }

  /**
   * Takes back commits on the current branch (`git revert --no-edit`), each as a commit of its
   * own, in the order given (newest first for a range): with `mainline` a merge commit's change
   * against that parent (`-m 1`: everything the merge brought into the branch). On a conflict
   * the revert is aborted, the branch is as it was, and the files are reported.
   */
  async revert(
    commits: readonly string[],
    opts: { mainline?: number } = {},
  ): Promise<RebaseResult> {
    if (!commits.length) return { ok: true, conflicts: [], detail: "" };
    const r = await this.git([
      "revert",
      "--no-edit",
      ...(opts.mainline ? ["-m", String(opts.mainline)] : []),
      ...commits,
    ]);
    if (r.code === 0) return { ok: true, conflicts: [], detail: r.stdout.trim() };
    const conflicts = (await this.git(["diff", "--name-only", "--diff-filter=U"])).stdout
      .split(/\r?\n/)
      .filter(Boolean);
    await this.git(["revert", "--abort"]);
    return {
      ok: false,
      conflicts,
      detail: redactToken(r.stderr.trim(), this.opts.auth?.token).slice(-800),
    };
  }

  /**
   * The commits `from` lacks that `to` has, oldest first, without merge commits
   * (`git rev-list --reverse --no-merges <to> ^<from>`): a pull request's own commits that are
   * not on the default branch.
   */
  async commitsNotIn(from: string, to: string): Promise<string[]> {
    return this.must(
      await this.git(["rev-list", "--reverse", "--no-merges", to, `^${from}`]),
      "rev-list",
    )
      .stdout.split(/\r?\n/)
      .filter(Boolean);
  }

  /**
   * L4e-left-3: the merge commit on `into`'s first-parent line that brought commit `sha` in (its
   * second parent holds `sha`, its first does not), read from history; null when `sha` is not
   * on `into`, or came onto that line without a merge commit (pushed or fast-forwarded there).
   */
  async mergeThatBrought(sha: string, into: string): Promise<string | null> {
    if (!(await this.hasRef(sha)) || !(await this.isAncestor(sha, into))) return null;
    const lines = (args: string[]) =>
      this.git(args).then((r) => this.must(r, "rev-list").stdout.split(/\r?\n/).filter(Boolean));
    const descendants = new Set(await lines(["rev-list", "--ancestry-path", `${sha}..${into}`]));
    // The first-parent line, newest first: the commits that hold `sha` form its newest part.
    let oldest: string | null = null;
    for (const c of await lines(["rev-list", "--first-parent", `${sha}..${into}`])) {
      if (!descendants.has(c)) break;
      oldest = c;
    }
    if (!oldest) return null;
    const [before, merged] = await this.parentsOf(oldest);
    if (!before || !merged) return null;
    if (await this.isAncestor(sha, before)) return null;
    return (await this.isAncestor(sha, merged)) ? oldest : null;
  }

  /** Where a worktree for a task should live under a root. */
  static worktreePath(root: string, taskId: string): string {
    return join(root, taskId.replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 60));
  }
}

/** Remove the token, raw or in its Basic form, from text bound for an error or a log. */
export function redactToken(text: string, token?: string): string {
  if (!token) return text;
  let out = text;
  for (const form of [basicCredential(token), token]) out = out.split(form).join("[REDACTED]");
  return out;
}

/** Whether anything is at `p`, a link to nothing included (`lstat`, never following it). */
function existsAtAll(p: string): boolean {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
}
