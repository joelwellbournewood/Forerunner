import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { currentPlatform, isAbsolute, join, normalize, resolve } from "@forerunner/platform";

/**
 * Locator normalisation for source discovery (spec A.4, ADR 0056). A project's `repos` entry
 * may name a GitHub repository as `owner/name` (what the PR executor reads), as an HTTPS or
 * SSH URL (what the New project dialog pastes) or as an absolute folder path; a scan finds
 * repositories by owner and name and folders by path. One *key* per thing covers every
 * spelling so a duplicate is told apart from a new candidate: `github:<owner>/<name>` in lower
 * case for a repository, `folder:<normalised absolute path>` for a folder (lower-cased on
 * Windows, where paths compare case-insensitively).
 *
 * A URL names its host, and only a URL on one of the install's git hosts is a repository of
 * this install's GitHub (`DEFAULT_REPO_HOSTS`, or what `repoHostsFor` reads from the
 * configuration: the API base and the git remote base). `https://gitlab.com/acme/alpha` is
 * neither the GitHub `acme/alpha` nor its duplicate; other git hosts come later (ADR 0056,
 * amendment of 2026-10-25).
 */
export interface RepoLocator {
  owner: string;
  name: string;
  /** The form a project's repos entry carries: `owner/name`. */
  locator: string;
  key: string;
  /** The host the spelling named (lower-cased, without `www.`), or null for a bare `owner/name`. */
  host: string | null;
}

/** The git host a repository URL may name when the install configures none. */
export const DEFAULT_REPO_HOSTS: readonly string[] = ["github.com"];

/** GitHub login rules: 1 to 39 characters, alphanumerics and hyphens, no leading hyphen. */
const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
/** Repository names: GitHub allows letters, digits, `.`, `-` and `_` up to 100 characters. */
const REPO_NAME = /^[A-Za-z0-9_.-]{1,100}$/;

export function isGitHubLogin(value: string): boolean {
  return LOGIN.test(value) && !value.endsWith("-");
}

export function repoKey(owner: string, name: string): string {
  return `github:${owner.toLowerCase()}/${name.toLowerCase()}`;
}

/** A hostname as it is compared: lower-cased, a leading `www.` dropped. */
function canonicalHost(host: string): string {
  return host
    .trim()
    .toLowerCase()
    .replace(/^www\./, "")
    .replace(/\.$/, "");
}

/** Whether `host` (as a URL named it) is one of the install's git hosts. */
export function isRepoHost(host: string, hosts: readonly string[] = DEFAULT_REPO_HOSTS): boolean {
  const h = canonicalHost(host);
  return hosts.some((x) => canonicalHost(x) === h);
}

/**
 * The hosts a repository URL may name on this install: the host of the git remote base (A.3
 * import, default `github.com`) and the host of the GitHub API base (`api.` dropped:
 * `api.github.com` is `github.com`; a GitHub Enterprise base `https://ghe/api/v3` is `ghe`).
 * An unparsable value is skipped; the list is never empty.
 */
export function repoHostsFor(opts: {
  githubApiBase?: string | undefined;
  gitRemoteBase?: string | undefined;
}): string[] {
  const out: string[] = [];
  const add = (host: string | null) => {
    if (host && !out.includes(host)) out.push(host);
  };
  // L4e-left-10 (l4-github-carried): an enterprise install (its API base in GitHub Enterprise's
  // form, https://HOST/api/v3) that names no git remote base accepts its own host only (before:
  // github.com too, the remote base's default, so a github.com link passed the check). Any other
  // API base (a stand-in's) keeps github.com as before.
  if (opts.gitRemoteBase) add(hostnameOf(opts.gitRemoteBase));
  else if (!isEnterpriseApi(opts.githubApiBase)) add("github.com");
  add(hostnameOf(opts.githubApiBase ?? "https://api.github.com")?.replace(/^api\./, "") ?? null);
  return out.length ? out : [...DEFAULT_REPO_HOSTS];
}

/** An API base in GitHub Enterprise Server's form: its path is /api/v3. */
function isEnterpriseApi(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return /^\/api\/v3\/?$/.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

function hostnameOf(url: string): string | null {
  try {
    const h = canonicalHost(new URL(url).hostname);
    return h || null;
  } catch {
    return null;
  }
}

/**
 * An owner a project's link may name (U-115): a GitHub login, an older account's login that ends
 * in a hyphen (GitHub took those once; New project's link check refuses them, but the Data tab's
 * import adds such a repository as `owner/name`), or a managed user's login on an enterprise,
 * which ends in `_` and the enterprise's short code (`alice_acme`). The readers the one rule
 * replaced took such owners, so a project linked to such a repository keeps working. A dot is in
 * no GitHub login, so `github.com/site` names no repository.
 */
function isLinkOwner(value: string): boolean {
  const [login, code, ...rest] = value.split("_");
  return (
    rest.length === 0 &&
    value.length <= 39 &&
    !!login &&
    (isGitHubLogin(login) || (login.endsWith("-") && isGitHubLogin(login.replace(/-+$/, "")))) &&
    (code === undefined || /^[A-Za-z0-9]+$/.test(code))
  );
}

function ownerName(
  owner: string,
  name: string,
  host: string | null,
  ownerOk: (owner: string) => boolean = isGitHubLogin,
): RepoLocator | null {
  const n = name.endsWith(".git") ? name.slice(0, -4) : name;
  if (!ownerOk(owner) || !REPO_NAME.test(n) || n === "." || n === "..") return null;
  return { owner, name: n, locator: `${owner}/${n}`, key: repoKey(owner, n), host };
}

/**
 * `owner/name`, `owner/name.git`, `github.com/owner/name`, `https://host/owner/name[.git][/…]`,
 * `git@host:owner/name.git` and `ssh://git@host/owner/name.git` all name the same repository,
 * when the host they name is one of `hosts` (`"any"` accepts every host and reports it in
 * `host`, for a caller that wants to say which host was refused). Anything else (a bare
 * login, a deeper path, a folder, a URL on another git host) is null.
 */
export function parseRepoLocator(
  input: string,
  hosts: readonly string[] | "any" = DEFAULT_REPO_HOSTS,
): RepoLocator | null {
  const parsed = parseAnyHost(input);
  if (!parsed) return null;
  if (hosts === "any" || parsed.host === null || isRepoHost(parsed.host, hosts)) return parsed;
  return null;
}

function parseAnyHost(
  input: string,
  ownerOk: (owner: string) => boolean = isGitHubLogin,
): RepoLocator | null {
  const raw = input.trim().replace(/\/+$/, "");
  if (!raw) return null;
  const scp = /^[A-Za-z0-9_.-]+@([^:/\s]+):([^/\s]+)\/([^/\s]+)$/.exec(raw);
  if (scp?.[1] && scp[2] && scp[3])
    return ownerName(scp[2], scp[3], canonicalHost(scp[1]), ownerOk);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return null;
    }
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length < 2 || !parts[0] || !parts[1] || !url.hostname) return null;
    return ownerName(parts[0], parts[1], canonicalHost(url.hostname), ownerOk);
  }
  const parts = raw.split("/").filter(Boolean);
  // `github.com/o/n`, also a page under it as a browser shows it (`www.github.com/o/n/tree/main`,
  // d1109-onerepo-link): the host is the first part, the repository the next two.
  if (parts.length >= 3 && parts[0]?.includes(".") && parts[1] && parts[2]) {
    return ownerName(parts[1], parts[2], canonicalHost(parts[0]), ownerOk);
  }
  if (parts.length === 2 && parts[0] && parts[1])
    return ownerName(parts[0], parts[1], null, ownerOk);
  return null;
}

/**
 * U-115 (R0-15): whether a project's link is a folder on a computer, in any system's form: a
 * POSIX path (`/home/me/site`, `//server/share`), a Windows path (`C:\Users\me\site`,
 * `C:/Users/me/site`, `\\server\share`), a `file:` address, a `~` path or a `./` or `../` path,
 * or anything this computer reads as an absolute path. A GitHub repository's name or address is
 * none of these. New project's "Folder or GitHub repository" takes either, and both are kept in
 * `project.repos[0]`.
 */
export function isFolderLink(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  return (
    t.includes("\\") ||
    t.startsWith("/") ||
    /^[A-Za-z]:(?:\/|$)/.test(t) ||
    /^file:/i.test(t) ||
    /^~(?:\/|$)/.test(t) ||
    /^\.{1,2}(?:\/|$)/.test(t) ||
    isAbsolute(t)
  );
}

/**
 * U-115 (R0-15): the GitHub repository a project's link names, or null when it names none. The
 * one rule for every reader that turns `project.repos[0]` into a repository on the git host (the
 * intake's plan check and docs pull request, the PR executor, the Overview's pull requests, the
 * status issue, the chat's facts, Settings, the watcher, the projects mirror, the cloud runner):
 * a folder (`isFolderLink`) names none, whatever its last two folders are called; anything else
 * is read as New project's link check reads it (`parseRepoLocator`: `owner/name`, a web, SSH or
 * scp address, `github.com/owner/name`, a page under it), with a managed user's login
 * (`alice_acme`) and an older login that ends in a hyphen (`old-account-`) also taken as the
 * owner, as the readers before took them (`isLinkOwner`). Before, the intake read the last two
 * parts of any path as owner and name, so `/home/me/fr4-work/watch-check` was asked about on
 * GitHub, with the person's token, as `fr4-work/watch-check`.
 */
export function repositoryOfLink(
  link: string | null | undefined,
): { owner: string; name: string } | null {
  const text = link?.trim() ?? "";
  if (!text || isFolderLink(text)) return null;
  const repo = parseAnyHost(text, isLinkOwner);
  return repo ? { owner: repo.owner, name: repo.name } : null;
}

/**
 * W1: a link as the person typed or pasted it, in the form a project keeps: without the quotes
 * Windows' "Copy as path" puts around it, a `file:` address and a `~` path as the full path.
 */
export function typedLink(text: string, home: string = homedir()): string {
  const t = text
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2")
    .replace(/^“(.*)”$/, "$1")
    .trim();
  if (/^file:/i.test(t)) {
    try {
      return fileURLToPath(t);
    } catch {
      return t;
    }
  }
  const under = /^~(?:[\\/]+(.*))?$/.exec(t);
  return under ? join(home, ...(under[1] ?? "").split(/[\\/]+/).filter(Boolean)) : t;
}

/**
 * ADR 0135: a project's links in the order the app reads them, whatever order they were given in:
 * the folder it works in, then the GitHub repository that folder is kept in step with.
 */
export function linksInOrder(links: readonly string[]): string[] {
  return [...links.filter((l) => isFolderLink(l)), ...links.filter((l) => !isFolderLink(l))];
}

/** An absolute folder path, resolved and without a trailing separator. */
export function normaliseFolder(path: string): string {
  return normalize(resolve(path.trim()));
}

export function folderKey(path: string): string {
  const p = normaliseFolder(path);
  return `folder:${currentPlatform() === "windows" ? p.toLowerCase() : p}`;
}

/**
 * The keys a project's repos entries cover; entries that are neither a repository on one of
 * `hosts` nor an absolute path are skipped.
 */
export function keysOfProject(
  repos: readonly string[],
  hosts: readonly string[] = DEFAULT_REPO_HOSTS,
): string[] {
  const keys: string[] = [];
  for (const entry of repos) {
    if (typeof entry !== "string" || entry.trim() === "") continue;
    const t = entry.trim();
    if (isAbsolute(t)) {
      keys.push(folderKey(t));
      continue;
    }
    const repo = parseRepoLocator(t, hosts);
    if (repo) keys.push(repo.key);
  }
  return keys;
}
