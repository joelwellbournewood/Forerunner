/**
 * live-early fixup 2 (W8j-stf-sourcewords, the binding rule "fix the whole rule on every path"):
 * GitHub's rate limit in the words every reader shares. When GitHub refuses a request because of
 * its rate limit (the primary limit, or the secondary one: a 403 or 429 the GitHub host maps to
 * `provider_rate_limit` with `details.resetAt`), every sentence the person reads says it is
 * GitHub's limit and when it lifts, in the person's time zone; never that the token has no
 * access, never "GitHub did not answer". A refused change (closing or opening a pull request, a
 * merge, the status issue) is a limit on changes, never on reads: the GitHub host says which in
 * `details.use` (GET is a read, any other method a change; a GraphQL query a read, a mutation a
 * change), and a caller names the one it made when the error does not say.
 *
 * No file, network or process here, so the UI's fake daemon can import it.
 */

/** What the request GitHub limited was. */
export type GithubUse = "reads" | "changes";

/** GitHub's rate limit as a thrown error carries it. */
export interface GithubLimit {
  /** When GitHub said the limit lifts (ISO), or null when it did not say. */
  liftsAt: string | null;
  /** GitHub's secondary limit without a time (GitHub's own "wait a few minutes"). */
  secondary: boolean;
  /** Whether the limited request was a read or a change, when the error says. */
  use: GithubUse | null;
}

/** A GitHub API answer as the GitHub host words it: "GET /repos/o/r -> 403: ...". */
const GITHUB_ANSWER_RE = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD) \/\S* -> \d{3}\b|^GitHub\b|^graphql /;

/**
 * GitHub's rate limit from a thrown error, or null when the error is no rate limit of GitHub's
 * (a model provider's limit carries the same code and is never GitHub's).
 */
export function githubLimitOf(e: unknown): GithubLimit | null {
  if (!e || typeof e !== "object") return null;
  if ((e as { code?: unknown }).code !== "provider_rate_limit") return null;
  const message = e instanceof Error ? e.message : String((e as { message?: unknown }).message);
  const details = ((e as { details?: unknown }).details ?? {}) as Record<string, unknown>;
  if (details.github !== true && !GITHUB_ANSWER_RE.test(message) && !/GitHub/.test(message))
    return null;
  const at = typeof details.resetAt === "string" ? details.resetAt : null;
  const liftsAt = at && Date.parse(at) > 0 ? at : null;
  const use = details.use === "reads" || details.use === "changes" ? details.use : null;
  return { liftsAt, secondary: /secondary rate limit/i.test(message), use };
}

/**
 * "5 December 14:02" in the person's time zone (the skills panel's words, `readAtWords`, kept
 * here so every reader says a time the same way).
 */
export function limitTimeWords(iso: string, timeZone?: string): string {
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
    return limitTimeWords(iso, "UTC");
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("day")} ${get("month")} ${get("hour")}:${get("minute")}`;
}

/**
 * The limit as a clause: "GitHub's limit on changes is reached until 5 December 14:02" (the
 * time in the person's zone), "... for a few minutes" for the secondary limit without a time
 * (GitHub's own words), else "... for now".
 */
export function limitClause(limit: GithubLimit, use: GithubUse, timeZone?: string): string {
  const noun = `GitHub's limit on ${limit.use ?? use}`;
  if (limit.liftsAt) return `${noun} is reached until ${limitTimeWords(limit.liftsAt, timeZone)}`;
  return limit.secondary ? `${noun} is reached for a few minutes` : `${noun} is reached for now`;
}

/**
 * live-early fixup 3: when the limit lifts, as a phrase a promise can follow: "GitHub's limit on
 * changes lifts at 5 December 14:02" (the time in the person's zone), else "GitHub's limit on
 * changes lifts" (GitHub did not say when).
 */
export function limitLiftsWords(limit: GithubLimit, use: GithubUse, timeZone?: string): string {
  const noun = `GitHub's limit on ${limit.use ?? use}`;
  return limit.liftsAt
    ? `${noun} lifts at ${limitTimeWords(limit.liftsAt, timeZone)}`
    : `${noun} lifts`;
}

/**
 * GitHub's rate limit in words for a thrown error, or null when it is no rate limit of GitHub's.
 * `use` is the request the caller made, for an error that does not say (a read by default).
 */
export function githubLimitWords(
  e: unknown,
  timeZone?: string,
  use: GithubUse = "reads",
): string | null {
  const limit = githubLimitOf(e);
  return limit ? limitClause(limit, use, timeZone) : null;
}

/** What to do after a limit: "Try again then." with a time, else in a few minutes, or later. */
export function githubLimitAgain(e: unknown): string {
  const limit = githubLimitOf(e);
  if (limit?.liftsAt) return "Try again then.";
  return limit?.secondary ? "Try again in a few minutes." : "Try again later.";
}

/**
 * "<limit>, so <what did not happen>. Try again then." in one place, for a refusal a press gets
 * back (`what`: "#4 was not closed"). Null when the error is no rate limit of GitHub's.
 */
export function githubLimitSentence(
  e: unknown,
  what: string,
  opts: { timeZone?: string; use?: GithubUse } = {},
): string | null {
  const words = githubLimitWords(e, opts.timeZone, opts.use ?? "reads");
  return words ? `${words}, so ${what}. ${githubLimitAgain(e)}` : null;
}
