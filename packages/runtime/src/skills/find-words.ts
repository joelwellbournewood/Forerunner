/**
 * skills-find (ADR 0124 amendment 2026-12-05): the words of Find skills that the panel, the
 * daemon and the fake daemon share. No file, network or process here, so the UI's fake daemon
 * can import it.
 */

/** `owner/name` on GitHub. */
export const OWNER_NAME = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;

/** A GitHub address of a folder in a repository (`…/tree/<branch>/<path>`), or null. */
export function githubFolderOf(
  address: string,
): { owner: string; name: string; path: string | null } | null {
  let u: URL;
  try {
    u = new URL(address.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.hostname.toLowerCase() !== "github.com") return null;
  const parts = u.pathname.split("/").filter(Boolean);
  const [owner, rawName] = parts;
  if (!owner || !rawName) return null;
  const name = rawName.replace(/\.git$/, "");
  if (!OWNER_NAME.test(`${owner}/${name}`)) return null;
  if (parts[2] === "tree" || parts[2] === "blob") {
    const path = parts.slice(4).join("/");
    return { owner, name, path: path || null };
  }
  return parts.length === 2 ? { owner, name, path: null } : null;
}

type Locator = { kind: "git"; url: string } | { kind: "local"; path: string };

/** The source in words, as the dialog and a fetched row's "From …" line say it. */
export function sourceLabel(locator: Locator, folder: string | null): string {
  let base: string;
  if (locator.kind === "local") base = locator.path;
  else if (OWNER_NAME.test(locator.url)) base = locator.url;
  else {
    try {
      const u = new URL(locator.url);
      base = `${u.host}${u.pathname.replace(/\.git$/, "").replace(/\/+$/, "")}`;
    } catch {
      base = locator.url;
    }
  }
  return folder ? `${base}, folder ${folder}` : base;
}

/**
 * "5 December 14:02" in the person's time zone: when a source or a project's repository was
 * last read (the panel's words; skills-find SK-17, W8j-skrv-panelcommit).
 */
export function readAtWords(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "long",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone,
    }).formatToParts(d);
  } catch {
    return readAtWords(iso, "UTC");
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("day")} ${get("month")} ${get("hour")}:${get("minute")}`;
}

/** A reader's problem sentence with the skill's name: "pdf is larger than 10 MB, ...". */
export function namedProblem(name: string, problem: string): string {
  if (problem.startsWith("Its ")) return `${name}'s ${problem.slice(4)}`;
  if (problem.startsWith("It ")) return `${name} ${problem.slice(3)}`;
  return problem;
}

/** The refusal when a name is fetched already (the dialog offers Replace). */
export function nameTakenLine(name: string, from: string): string {
  return `A skill named ${name} is already fetched from ${from}.`;
}

/**
 * Why a git read failed, as the clause after "it cannot be read now:" (a source in Find skills,
 * and, sk-carried-rest W8j-wf-firstfail, a project's repository whose skills cannot be read):
 * from git's own words, or the GitHub API's ("GitHub API unreachable at ...", "... did not
 * answer in time", "GET /repos/o/r -> 401: Bad credentials").
 *
 * live-early (W8j-stf-sourcewords): GitHub's own refusals say what happened. Its rate limit (the
 * host's "GitHub API rate limit exceeded", or a 403/429 with GitHub's "secondary rate limit") is
 * "GitHub's limit on reads is reached until 5 March 14:05" when `liftsAt` says when it lifts
 * (the host's `resetAt`: the primary limit's reset or the secondary limit's Retry-After), "for a
 * few minutes" for the secondary limit without it (GitHub's own words), else "for now"; a 5xx
 * GitHub answered after the host's retries
 * is "GitHub could not answer the read"; another API refusal is "GitHub refused the read". Before,
 * each of these read "git could not read it" though git was never asked, and the secondary
 * limit's 403 read as a sign-in this computer does not have. git's own HTTP answers (a source's
 * clone) say the same of "it": 429 "it allows no more reads for now", 5xx "it could not answer
 * the read".
 */
export function sourceProblemOf(
  message: string,
  opts: { liftsAt?: string | null; timeZone?: string } = {},
): string {
  const api = GITHUB_API_RE.test(message);
  if (/rate limit/i.test(message) && (api || /GitHub/.test(message)))
    return limitWords(message, opts.liftsAt ?? null, opts.timeZone);
  if ((api && /-> 5\d\d\b/.test(message)) || /^GitHub request failed after retries/.test(message))
    return "GitHub could not answer the read";
  if (/returned error: 5\d\d\b/.test(message)) return "it could not answer the read";
  if (/returned error: 429\b/.test(message)) return "it allows no more reads for now";
  if (/timed? ?out|timeout|did not answer in time/i.test(message))
    return "it did not answer in time";
  if (
    /could not read Username|Authentication failed|terminal prompts disabled|\b40[13]\b/i.test(
      message,
    )
  )
    return "it needs a sign-in this computer does not have";
  if (/not found|does not exist|\b404\b|does not appear to be a git repository/i.test(message))
    return "it was not found at that address";
  if (
    /Could not resolve host|unable to access|Failed to connect|Connection refused|unreachable/i.test(
      message,
    )
  )
    return "it could not be reached";
  if (api) return "GitHub refused the read";
  return "git could not read it";
}

/** A GitHub API answer as the GitHub host words it: "GET /repos/o/r -> 502: Bad Gateway". */
const GITHUB_API_RE = /^(?:GET|POST|PUT|PATCH|DELETE) \/\S* -> \d{3}\b|^GitHub (?:API|GraphQL)\b/;

/**
 * live-early (W8j-stf-sourcewords): `sourceProblemOf` for a thrown error, with when a rate limit
 * lifts from the error's details (the GitHub host's `resetAt`: the primary limit's reset, or the
 * secondary limit's Retry-After), said in the person's time zone.
 */
export function sourceProblemOfError(e: unknown, timeZone?: string): string {
  const message = e instanceof Error ? e.message : String(e);
  const details = (e as { details?: Record<string, unknown> } | null | undefined)?.details;
  const at = typeof details?.resetAt === "string" ? details.resetAt : null;
  return sourceProblemOf(message, { liftsAt: at, ...(timeZone ? { timeZone } : {}) });
}

/**
 * live-early fixup (W8j-stf-sourcewords): GitHub's rate limit in the words every reader shares,
 * "GitHub's limit on reads is reached until 5 March 14:05" (`resetAt` in the person's zone), "for
 * a few minutes" for the secondary limit without a time (GitHub's own words), else "for now"; an
 * epoch-0 reset is no time. Null when the error is no rate limit (`provider_rate_limit`).
 */
export function githubLimitWords(e: unknown, timeZone?: string): string | null {
  if ((e as { code?: unknown } | null | undefined)?.code !== "provider_rate_limit") return null;
  const message = e instanceof Error ? e.message : String(e);
  const details = (e as { details?: Record<string, unknown> }).details;
  const at = typeof details?.resetAt === "string" ? details.resetAt : null;
  return limitWords(message, at, timeZone);
}

function limitWords(message: string, liftsAt: string | null, timeZone?: string): string {
  const lifts = liftsAt && Date.parse(liftsAt) > 0 ? liftsAt : null;
  if (lifts) return `GitHub's limit on reads is reached until ${readAtWords(lifts, timeZone)}`;
  return /secondary rate limit/i.test(message)
    ? "GitHub's limit on reads is reached for a few minutes"
    : "GitHub's limit on reads is reached for now";
}

/** "Read 5 December 14:02." or "<source> cannot be read now: <why>; the list is from ...". */
export function sourceStatusLine(
  label: string,
  readAt: string | null,
  problem: string | null,
  timeZone?: string,
): string {
  if (problem) {
    const line = `${label} cannot be read now: ${problem}`;
    return readAt ? `${line}; the list is from ${readAtWords(readAt, timeZone)}.` : `${line}.`;
  }
  return readAt ? `Read ${readAtWords(readAt, timeZone)}.` : "Not read yet.";
}

/**
 * SK-24: the Add dialog's URL field is for an MCP server; a GitHub address of a folder in a
 * repository is a skill folder, refused with where to add it instead.
 */
export function skillFolderAddressRefusal(address: string): string | null {
  const gh = githubFolderOf(address);
  if (!gh?.path) return null;
  return `That is a skill folder: open Find skills and add ${gh.owner}/${gh.name} as a source.`;
}
