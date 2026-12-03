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

/**
 * w8g-start-tail (W8g-sm2-holdgone): the reason of an accepted task whose work was kept here for
 * GitHub (`PR_WAITS_REASON`) but is not on this computer any more (its task folder's hold file is
 * gone: removed by hand, or a reinstall that kept the store), so its pull request can never open.
 * Set when a start check, the Tasks list, the Overview or a session finds it; nothing promises it
 * then (the Start dialog's `pullRequestsWaiting`, the row, Next).
 */
export const PR_KEPT_GONE_REASON = "its kept work is not on this computer any more";

/** The Tasks row of an accepted task whose kept work is gone (`PR_KEPT_GONE_REASON`). */
export const PR_KEPT_GONE_LABEL = "Accepted · its kept work is gone";
export const PR_KEPT_GONE_DETAIL =
  "The work kept here for GitHub is not on this computer any more, so no pull request opens. Redo does it again.";

/** The Tasks row of a task that could not begin. */
export const GITHUB_WAIT_LABEL = "Waiting for GitHub";
export const GITHUB_WAIT_DETAIL = "It runs at your next Start once GitHub answers.";

/** The Tasks row of an accepted task whose pull request waits for GitHub. */
export const PR_WAITS_LABEL = "Accepted · pull request opens once GitHub answers";
export const PR_WAITS_DETAIL =
  "Its work is kept on this computer, and your next Start once GitHub answers opens its pull request.";

/**
 * fixup-w8g-start-tail (review blocking 1; W8g-sm2-holdgone's two-computer edge): the same task as
 * the person's other computer shows it (one store, its own folders): the kept work is on the
 * computer whose run kept it, and only a Start there opens its pull request. Before, this
 * computer's row said "Its work is kept on this computer" and its Start dialog promised to open
 * the pull request, and every Start here then ended "Nothing could run" (design section 5 rule 9).
 */
export const PR_WAITS_THERE_LABEL = "Accepted · pull request opens on your other computer";
export const PR_WAITS_THERE_DETAIL =
  "Its work is kept on your other computer; a Start there opens its pull request once GitHub answers.";

/**
 * A task's title in a wait's line: one line, shortened as the other log lines quote it
 * (`oneLine(title, 60)` of loop/status-board-words.ts; the same rule here, so this module stays
 * free of node imports: the UI's Start dialog reads it). w8h-github-work-rest (W8g-ghw2-title):
 * before, a very long title made the line and the result long.
 */
const quoted = (title: string) => `"${shortLine(title, 60)}"`;

/** `quoted`, for a reader that finds a task's name in a stored sentence (W8h-st2-grouped). */
export const quotedWaitTitle = quoted;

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
 * w8i-redo-words (W8h-wr7-oneplace, design section 5 rule 9): the Overview's Last result beside
 * Next. A waiting pull request's sentence that Next says word for word (`prWaitsNext`,
 * `prWaitsThereNext`) is said once, in Next; the Last result keeps the fact in a shorter form:
 * 'Did 1 task: "X". Its pull request waits for GitHub.', elsewhere '"X": its pull request waits
 * for GitHub.'. Read when shown, after the stored text's own rewrites (`resultAfterWait`), which
 * look for the full sentence. Before, both said '"X": its pull request opens at your next Start
 * once GitHub answers.'
 */
export function lastResultBesideNext(text: string, next: readonly string[]): string {
  let out = text;
  for (const line of next) {
    const m = NEXT_PR_WAITS.exec(line);
    if (!m?.[1] || !out.includes(line)) continue;
    const name = m[1];
    out = out
      .split(`Did 1 task: ${name}. ${line}`)
      .join(`Did 1 task: ${name}. Its pull request waits for GitHub.`)
      .split(line)
      .join(`${name}: its pull request waits for GitHub.`);
  }
  return out;
}

/**
 * Next's line for a waiting pull request, here or on the other computer (its quoted name, which
 * may hold double quotes of its own: W8i-wnc-quoteregex).
 */
const NEXT_PR_WAITS =
  /^("[^\n]*"): its pull request opens at (?:your next Start|a Start on your other computer) once GitHub answers\.$/;

/**
 * fixup-w8g-start-tail: Next's line (and the Last result's, rewritten when shown) for that task on
 * the computer that did not keep its work (`PR_WAITS_THERE_LABEL`).
 */
export function prWaitsThereNext(title: string): string {
  return `${quoted(title)}: its pull request opens at a Start on your other computer once GitHub answers.`;
}

/**
 * w8g-start-money (W8g-ghw-B3): the session log's line when a Start found GitHub still not
 * answering for kept work: it stays kept, and the next Start tries again (no model call).
 */
export function prStillWaitsLine(title: string): string {
  return `GitHub still did not answer: the pull request of ${quoted(title)} opens at your next Start once it does.`;
}

/**
 * w8g-start-tail (W8g-sm2-holdgone): the session log's line when a Start finds that kept work's
 * hold is gone (`PR_KEPT_GONE_REASON`): said once, as the row says it.
 */
export function prKeptGoneLine(title: string): string {
  return `${quoted(title)}: the work kept here for GitHub is not on this computer any more, so no pull request opens; Redo does it again.`;
}

/**
 * Up to three quoted titles, then "and N more" (design section 5 rule 5): '"A"', '"A" and "B"',
 * '"A", "B" and "C"', '"A", "B", "C" and 2 more'. Each title shortened as `quoted` does.
 */
function quotedList(titles: readonly string[]): string {
  const names = titles.map(quoted);
  if (names.length > 3) return `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`;
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/*
 * w8h-github-words (fixup, review blocking 1; design section 5 rule 5 and the session result's
 * "at a glance"): the session result's sentences for these waits. One task keeps its line as the
 * log and Next say it; two or more are one sentence that names up to three of them, then "and N
 * more" (before: one sentence per task, so five tasks made a first line of about 430 characters).
 * The session log keeps one line per task: each is an event of its own.
 */

/** The result's sentence for tasks that could not begin because GitHub did not answer. */
export function githubWaitResultLine(titles: readonly string[]): string {
  return titles.length === 1 && titles[0] !== undefined
    ? githubWaitLine(titles[0])
    : `${quotedList(titles)} could not begin because GitHub did not answer; they run at your next Start once GitHub answers.`;
}

/** The result's sentence for this session's accepted tasks whose pull requests wait for GitHub. */
export function prWaitsResultLine(titles: readonly string[]): string {
  return titles.length === 1 && titles[0] !== undefined
    ? prWaitsNext(titles[0])
    : `${quotedList(titles)}${PR_WAITS_GROUPED_TAIL}`;
}

/**
 * w8i-words-nc (W8h-st2-grouped): the grouped sentence's parts once some of its tasks' kept work
 * is gone (`prKeptGoneLine` for one) or kept on the person's other computer (`prWaitsThereNext`
 * for one), as a stored result is read now (run-indicator.ts `keptWorkGoneNow`).
 */
export function prKeptGoneResultLine(titles: readonly string[]): string {
  return titles.length === 1 && titles[0] !== undefined
    ? prKeptGoneLine(titles[0])
    : `${quotedList(titles)}: the work kept here for GitHub is not on this computer any more, so no pull requests open; Redo does them again.`;
}

/**
 * w8i-redo-minor-a (W8i-rw-gonenames): `prKeptGoneResultLine` for the very tasks the "Did N
 * tasks" line right before it lists, so each is named once (before: 'Did 2 tasks: "A" and "B".
 * "A" and "B": the work kept here ...').
 */
export const PR_KEPT_GONE_GROUPED_DETAIL =
  "Their work kept here for GitHub is not on this computer any more, so no pull requests open; Redo does them again.";

/** The tail of `prWaitsResultLine`'s grouped sentence (read back by `keptWorkGoneNow`). */
export const PR_WAITS_GROUPED_TAIL =
  ": their pull requests open at your next Start once GitHub answers.";

/** The grouped tail for tasks whose work the person's other computer kept (`prWaitsThereNext`). */
export const PR_WAITS_THERE_GROUPED_TAIL =
  ": their pull requests open at a Start on your other computer once GitHub answers.";

/** The result's sentence for kept work whose pull requests the Start opened once GitHub answered. */
export function prOpenedResultLine(
  tasks: readonly { title: string; number: number | null }[],
): string {
  return tasks.length === 1 && tasks[0] !== undefined
    ? prOpenedLine(tasks[0].title, tasks[0].number)
    : `GitHub answered: ${quotedList(tasks.map((t) => t.title))} have their pull requests now.`;
}

/** The result's sentence for kept work the Start found GitHub still not answering for. */
export function prStillWaitsResultLine(titles: readonly string[]): string {
  return titles.length === 1 && titles[0] !== undefined
    ? prStillWaitsLine(titles[0])
    : `GitHub still did not answer: the pull requests of ${quotedList(titles)} open at your next Start once it does.`;
}

/**
 * w8g-start-money (W8g-ghw-B3): the Start dialog's sentence when the only thing a Start does is
 * open the pull requests of accepted work kept on this computer because GitHub did not answer
 * (`StartCheck.pullRequestsWaiting`): it opens them if GitHub answers, with no model call. At
 * most three named, then "and N more" (design section 5 rule 5).
 */
export function opensWaitingSentence(titles: readonly string[]): string {
  const list = quotedList(titles);
  return titles.length === 1
    ? `This session opens the waiting pull request of ${list} if GitHub answers; it costs nothing.`
    : `This session opens the waiting pull requests of ${list} if GitHub answers; it costs nothing.`;
}

/** The pull request number of a GitHub pull request URL, or null. */
export function prNumberOfUrl(url: string | null | undefined): number | null {
  const m = /\/pull\/(\d+)/.exec(url ?? "");
  return m ? Number(m[1]) : null;
}
