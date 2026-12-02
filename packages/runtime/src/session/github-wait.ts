/**
 * w8g-github-work (W8f-left-1, W8e-left-46; the session lead's decisions (c) and (i), rule (A)):
 * when GitHub does not answer, the work goes on. A task whose copy of the repository is on this
 * computer runs; when its pull request cannot be opened, its paid work is kept on this computer
 * (the task folder's kept branch and hold file) and its pull request opens at the next Start once
 * GitHub answers, with no model call. A task that cannot begin without GitHub (no copy here yet,
 * and git cannot reach GitHub either) waits with no paid run and runs at the next Start once
 * GitHub answers. Never "Failed", a URL, a host, a port or an error code (design section 5).
 *
 * The words of both waits, in one place (exact text; browser-safe: the fake daemon reads them).
 */

/** The reason of a ready task that could not begin because GitHub did not answer. */
export const GITHUB_WAIT_REASON = "waits for GitHub to answer: back to ready";

/** The reason of a task whose work is kept on this computer until GitHub takes its pull request. */
export const PR_WAITS_REASON = "its pull request opens once GitHub answers";

/** The session event of both waits and of the pull request opened afterwards (a person line). */
export const GITHUB_WAIT_EVENT = "github.waits";

/** The Tasks row of a task that could not begin. */
export const GITHUB_WAIT_LABEL = "Waiting for GitHub";
export const GITHUB_WAIT_DETAIL = "It runs at your next Start once GitHub answers.";

/** The Tasks row of an accepted task whose pull request waits for GitHub. */
export const PR_WAITS_LABEL = "Accepted · pull request opens once GitHub answers";
export const PR_WAITS_DETAIL =
  "Its work is kept on this computer, and your next Start once GitHub answers opens its pull request.";

/**
 * A task's title in a wait's line: one line, shortened as the other log lines quote it
 * (`oneLine(title, 60)` of loop/status-board-words.ts; the same rule here, so this module stays
 * free of node imports: the UI's Start dialog reads it). w8h-github-work-rest (W8g-ghw2-title):
 * before, a very long title made the line and the result long.
 */
const quoted = (title: string) => `"${shortLine(title, 60)}"`;

function shortLine(text: string, max: number): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters become spaces.
  const one = text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").replace(/\s+/g, " ");
  const t = one.trim();
  if (t.length <= max) return t;
  const head = t.slice(0, Math.max(1, max - 1));
  const space = head.lastIndexOf(" ");
  return `${(space > max / 2 ? head.slice(0, space) : head).replace(/[\s,;:.-]+$/, "")}…`;
}

/** The session log's line for a task that could not begin (also its result's line). */
export function githubWaitLine(title: string): string {
  return `${quoted(title)} could not begin because GitHub did not answer; it runs at your next Start once GitHub answers.`;
}

/** The session log's line for a run whose work is kept until GitHub takes its pull request. */
export function prWaitsLine(title: string): string {
  return `${quoted(title)} is kept on this computer because GitHub did not answer; its pull request opens at your next Start once GitHub answers.`;
}

/** The session log's line once GitHub answered and the kept work's pull request opened. */
export function prOpenedLine(title: string, number: number | null): string {
  return number === null
    ? `GitHub answered: ${quoted(title)} has its pull request now.`
    : `GitHub answered: ${quoted(title)} has its pull request #${number} now.`;
}

/** Next's line for a task that could not begin. */
export function githubWaitNext(title: string): string {
  return `${quoted(title)} runs at your next Start once GitHub answers.`;
}

/** Next's line for an accepted task whose pull request waits for GitHub. */
export function prWaitsNext(title: string): string {
  return `${quoted(title)}: its pull request opens at your next Start once GitHub answers.`;
}

/**
 * w8g-start-money (W8g-ghw-B3): the session log's line when a Start found GitHub still not
 * answering for kept work: it stays kept, and the next Start tries again (no model call).
 */
export function prStillWaitsLine(title: string): string {
  return `GitHub still did not answer: the pull request of ${quoted(title)} opens at your next Start once it does.`;
}

/**
 * w8g-start-money (W8g-ghw-B3): the Start dialog's sentence when the only thing a Start does is
 * open the pull requests of accepted work kept on this computer because GitHub did not answer
 * (`StartCheck.pullRequestsWaiting`): it opens them if GitHub answers, with no model call. At
 * most three named, then "and N more" (design section 5 rule 5).
 */
export function opensWaitingSentence(titles: readonly string[]): string {
  const names = titles.map(quoted);
  const list =
    names.length > 3
      ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`
      : names.length <= 1
        ? (names[0] ?? "")
        : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return titles.length === 1
    ? `This session opens the waiting pull request of ${list} if GitHub answers; it costs nothing.`
    : `This session opens the waiting pull requests of ${list} if GitHub answers; it costs nothing.`;
}

/** The pull request number of a GitHub pull request URL, or null. */
export function prNumberOfUrl(url: string | null | undefined): number | null {
  const m = /\/pull\/(\d+)/.exec(url ?? "");
  return m ? Number(m[1]) : null;
}
