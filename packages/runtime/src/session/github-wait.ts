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

/*
 * live-early fixup 3 (W8j-stf-sourcewords, the binding rule "fix the whole rule on every path"):
 * kept work whose pull request GitHub's rate limit refused (at a Start that tried to open it, or
 * at its accept) waits for that limit to lift, not for GitHub to answer. Its reason says when the
 * limit lifts, in the person's zone, written when GitHub said it (`prLimitReason`; read back by
 * `keptForPullRequest`), and every reader says so: the row, Next, the header, the session log,
 * its result, the Sessions row. Before, all of them said "GitHub still did not answer" or "once
 * GitHub answers" while GitHub answered with its limit.
 */

/** The Tasks row of an accepted task whose pull request waits for GitHub's limit to lift. */
export const PR_LIMIT_LABEL = "Accepted · pull request opens once GitHub's limit lifts";

const PR_LIMIT_REASON_HEAD = "its pull request opens once ";
const PR_LIMIT_REASON_RE =
  /^its pull request opens once (GitHub's limit on (?:reads|changes) lifts(?: at [^\n]+)?)$/;

/**
 * The reason of such a task: "its pull request opens once GitHub's limit on changes lifts at 7
 * December 09:30" (`lifts`, `limitLiftsWords` of github-limit-words.ts).
 */
export function prLimitReason(lifts: string): string {
  return `${PR_LIMIT_REASON_HEAD}${lifts}`;
}

/**
 * Whether an accepted task's reason says its work is kept for its pull request: `lifts` null for
 * the wait for GitHub to answer (`PR_WAITS_REASON`), else the phrase of the limit it waits for
 * ("GitHub's limit on changes lifts at 7 December 09:30"); null for any other reason.
 */
export function keptForPullRequest(
  reason: string | null | undefined,
): { lifts: string | null } | null {
  if (reason === PR_WAITS_REASON) return { lifts: null };
  const m = PR_LIMIT_REASON_RE.exec(reason ?? "");
  return m?.[1] ? { lifts: m[1] } : null;
}

/**
 * live-early fixup 4 (W8j-stf-sourcewords): the done tasks whose pull request waits to open, for
 * GitHub to answer or for its limit to lift (`keptForPullRequest`), as every count of them reads
 * it (before, the session's result counted only `PR_WAITS_REASON`, and only its own tasks).
 */
export function keptPullRequestsWaiting<T extends { status: string; reason?: string | null }>(
  tasks: readonly T[],
): T[] {
  return tasks.filter((t) => t.status === "done" && keptForPullRequest(t.reason) !== null);
}

/** The row's detail under the limit (`PR_LIMIT_LABEL`). */
export function prLimitDetail(lifts: string): string {
  return `Its work is kept on this computer, and your next Start after ${lifts} opens its pull request.`;
}

/** The detail on the computer that did not keep the work (`PR_WAITS_THERE_LABEL`). */
export function prLimitThereDetail(lifts: string): string {
  return `Its work is kept on your other computer; a Start there after ${lifts} opens its pull request.`;
}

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

/**
 * w8j-quit-wait (W8i-ma-quitpush): the session log's line once the pull request of work kept ahead
 * of a push that Quit or an end of the process cut short opened. GitHub was not what it waited
 * for, so no "GitHub answered" (`prOpenedLine`).
 */
export function prOpenedAfterCutLine(title: string, number: number | null): string {
  return number === null
    ? `${quoted(title)} has its pull request now.`
    : `${quoted(title)} has its pull request #${number} now.`;
}

/** Next's line for a task that could not begin. */
export function githubWaitNext(title: string): string {
  return `${quoted(title)} runs at your next Start once GitHub answers.`;
}

/** Next's line for an accepted task whose pull request waits for GitHub. */
export function prWaitsNext(title: string): string {
  return `${quoted(title)}: its pull request opens at your next Start once GitHub answers.`;
}

/** live-early fixup 3: Next's line when it waits for GitHub's limit to lift (`lifts`). */
export function prLimitNext(title: string, lifts: string): string {
  return `${quoted(title)}: its pull request opens at your next Start after ${lifts}.`;
}

/** `prLimitNext` on the computer that did not keep the work (`PR_WAITS_THERE_LABEL`). */
export function prLimitThereNext(title: string, lifts: string): string {
  return `${quoted(title)}: its pull request opens at a Start on your other computer after ${lifts}.`;
}

/**
 * live-early fixup 3: the session log's line (and its result's) when GitHub's limit refused the
 * pull request of kept work: `clause` is the limit as `limitClause` of github-limit-words.ts says
 * it ("GitHub's limit on changes is reached until 7 December 09:30"). Before: "GitHub still did
 * not answer: the pull request of "X" opens at your next Start once it does."
 */
export function prLimitLine(title: string, clause: string): string {
  return `${clause}, so the pull request of ${quoted(title)} did not open: it opens at your next Start once the limit lifts.`;
}

/**
 * The result's sentences for kept work GitHub's limit refused: one per limit (`limit`, the
 * clause), naming up to three tasks, then "and N more"; one task keeps the log's line.
 */
export function prLimitResultLines(tasks: readonly { title: string; limit: string }[]): string[] {
  const byLimit = new Map<string, string[]>();
  for (const t of tasks) byLimit.set(t.limit, [...(byLimit.get(t.limit) ?? []), t.title]);
  return [...byLimit].map(([clause, titles]) =>
    titles.length === 1 && titles[0] !== undefined
      ? prLimitLine(titles[0], clause)
      : `${clause}, so the pull requests of ${quotedList(titles)} did not open: they open at your next Start once the limit lifts.`,
  );
}

/**
 * w8i-redo-words (W8h-wr7-oneplace, design section 5 rule 9): the Overview's Last result beside
 * Next. A waiting pull request's sentence that Next says (`prWaitsNext`, `prWaitsThereNext`) is
 * said once, in Next; the Last result keeps the fact in a shorter form: 'Did 1 task: "X". Its pull
 * request waits for GitHub.', elsewhere '"X": its pull request waits for GitHub.'. Read when
 * shown, after the stored text's own rewrites (`resultAfterWait`), which look for the full
 * sentence. Before, both said '"X": its pull request opens at your next Start once GitHub answers.'
 *
 * w8i-redo-minor-b (W8i-rw-groupedrepeat): compared by meaning, the same tasks and the same wait,
 * not word for word. The result's grouped sentence for two or more ('"A" and "B": their pull
 * requests open ...', `prWaitsResultLine`) is shortened when Next says each of its tasks' wait:
 * 'Did 2 tasks: "A" and "B". Their pull requests wait for GitHub.' after a Did line that lists
 * the same tasks, else '"A" and "B": their pull requests wait for GitHub.'. A name is the same
 * task's when it reads the same without its cut mark and the punctuation before it (`sameTask`):
 * a title over 60 characters whose cut ends on a dot is '"... first…"' in the result
 * (`shortLine`) and '"... first.…"' in Next (`shortTitle` first). Before, both were said twice.
 */
export function lastResultBesideNext(text: string, next: readonly string[]): string {
  let out = text;
  for (const where of [NEXT_START_HERE, NEXT_START_THERE]) {
    const named = next.flatMap((line) => {
      const m = NEXT_PR_WAITS.exec(line);
      return m?.[1] && m[2] === where ? [m[1]] : [];
    });
    if (!named.length) continue;
    out = sayOnceBesideNext(
      out,
      named,
      `: its pull request opens at ${where} once GitHub answers.`,
      {
        did: "Its pull request waits for GitHub.",
        own: ": its pull request waits for GitHub.",
      },
    );
    out = sayOnceBesideNext(
      out,
      named,
      `: their pull requests open at ${where} once GitHub answers.`,
      {
        did: "Their pull requests wait for GitHub.",
        own: ": their pull requests wait for GitHub.",
      },
    );
  }
  return limitOnceBesideNext(out, next);
}

/**
 * live-early fixup 4 (W8j-stf-sourcewords, design section 5 rule 9): the same for the result's
 * sentence when GitHub's limit refused the pull request (`prLimitResultLines`): Next says when it
 * opens (`prLimitNext`, `prLimitThereNext`), so beside it the Last result says 'Did 1 task: "X".
 * Its pull request waits for GitHub's limit to lift.' after a Did line that lists the same tasks,
 * else '"X": its pull request waits for GitHub's limit to lift.' (the Sessions row's words),
 * "their pull requests wait" for two or more. Shortened only when Next says each named task's wait
 * for the limit. Before, the Last result repeated the whole limit sentence beside Next.
 */
function limitOnceBesideNext(text: string, next: readonly string[]): string {
  const named = next.flatMap((line) => {
    const m = NEXT_PR_LIMIT.exec(line);
    return m?.[1] ? [m[1]] : [];
  });
  if (!named.length) return text;
  const inNext = (name: string) => named.some((n) => sameTask(n, name));
  let out = text;
  let from = 0;
  for (;;) {
    RESULT_PR_LIMIT.lastIndex = from;
    const m = RESULT_PR_LIMIT.exec(out);
    if (!m) return out;
    const [whole, number, names] = m;
    const grouped = number === "requests";
    const list = names && sentenceStart(out, m.index) ? nameList(names, inNext) : null;
    if (!list || list.names.length + (list.more ? 1 : 0) > 1 !== grouped) {
      from = m.index + whole.length;
      continue;
    }
    const did = didListBefore(out, m.index);
    const short =
      did && sameList(did, list)
        ? grouped
          ? "Their pull requests wait for GitHub's limit to lift."
          : "Its pull request waits for GitHub's limit to lift."
        : grouped
          ? `${names}: their pull requests wait for GitHub's limit to lift.`
          : `${names}: its pull request waits for GitHub's limit to lift.`;
    out = `${out.slice(0, m.index)}${short}${out.slice(m.index + whole.length)}`;
    from = m.index + short.length;
  }
}

/**
 * live-early fixup 4, the sweep (W8j-stf-sourcewords): a stored result's limit sentences
 * (`prLimitResultLines`) read when shown, as `keptWorkGoneNow` reads the "once GitHub answers"
 * ones: a task whose kept work is gone (`at` "gone") gets the gone words (`prKeptGoneLine`, or the
 * row's detail right after a Did line that lists the same tasks), one kept on the other computer
 * ("there") opens "at a Start on your other computer". `whereOf` reads a quoted name; a sentence
 * that names one it does not know stays as written. Before, the limit sentence kept promising a
 * pull request for work that was gone.
 */
export function limitResultNow(
  text: string,
  whereOf: (name: string) => { title: string; at: "here" | "there" | "gone" } | null,
): string {
  return text.replace(
    RESULT_PR_LIMIT_ANY,
    (sentence: string, clause: string, names: string, at: number, whole: string) => {
      const list = sentenceStart(whole, at) ? nameList(names, (n) => whereOf(n) !== null) : null;
      if (!list) return sentence;
      const placed = list.names.map((name) => ({
        name,
        ...(whereOf(name) ?? { title: "", at: "here" }),
      }));
      const named = (where: "here" | "there" | "gone") => placed.filter((p) => p.at === where);
      if (!named("gone").length && !named("there").length) return sentence;
      // live-early fixup 5: the tasks not named ("and N more") were kept by the same session, so
      // they are on the same computer as the named ones and in the same state: gone when every
      // named one is gone; else they wait with the named ones that wait, there when any named one
      // waits there, else here. So no part is ever an empty list of names ("of  and 1 more"),
      // and the parts count every task the sentence counted.
      const moreGone = named("gone").length === placed.length ? list.more : 0;
      const moreThere = !moreGone && named("there").length ? list.more : 0;
      const moreHere = list.more - moreGone - moreThere;
      const limitLine = (names: readonly string[], more: number, start: string) =>
        names.length === 1 && !more
          ? `${clause}, so the pull request of ${names[0]} did not open: it opens at ${start} once the limit lifts.`
          : `${clause}, so the pull requests of ${joinNames(names, more)} did not open: they open at ${start} once the limit lifts.`;
      const parts: string[] = [];
      const here = named("here").map((p) => p.name);
      if (here.length) parts.push(limitLine(here, moreHere, NEXT_START_HERE));
      const there = named("there").map((p) => p.name);
      if (there.length) parts.push(limitLine(there, moreThere, NEXT_START_THERE));
      const gone = named("gone");
      if (gone.length) {
        // Right after a Did line that lists the very same tasks, named once, there.
        const did = parts.length ? null : didListBefore(whole, at);
        parts.push(
          did && sameList(did, list)
            ? gone.length === 1 && !moreGone
              ? PR_KEPT_GONE_DETAIL
              : PR_KEPT_GONE_GROUPED_DETAIL
            : prKeptGoneResultLine(
                gone.map((p) => p.title),
                moreGone,
              ),
        );
      }
      return parts.join(" ");
    },
  );
}

/** Quoted names as a list: '"A"', '"A" and "B"', '"A", "B" and 2 more'. */
function joinNames(names: readonly string[], more: number): string {
  if (more) return `${names.join(", ")} and ${more} more`;
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/*
 * live-early fixup 5 (W8j-stf-sourcewords): the names of both patterns below are a list as
 * `quotedList` writes it, and four or more tasks held by one limit end it with "and N more"
 * ('"A", "B", "C" and 1 more did not open'). Before, the names had to end on a quote right before
 * " did not open", so neither reader ever matched that form: beside Next it was said whole a
 * second time, and once the kept work was gone it still promised the pull requests.
 */

/** The result's limit sentence (`prLimitResultLines`), here or (as read there) on the other computer. */
const RESULT_PR_LIMIT_ANY =
  /(GitHub's limit on (?:reads|changes) is reached (?:until [^,\n]+|for a few minutes|for now)), so the pull (?:request|requests) of ("[^\n]*?"(?: and \d+ more)?) did not open: (?:it opens|they open) at (?:your next Start|a Start on your other computer) once the limit lifts\./g;

/** Next's line for a pull request that waits for GitHub's limit to lift, here or there. */
const NEXT_PR_LIMIT =
  /^("[^\n]*"): its pull request opens at (?:your next Start|a Start on your other computer) after GitHub's limit on (?:reads|changes) lifts(?: at [^\n]+)?\.$/;

/** The result's sentence for kept work GitHub's limit refused (`prLimitResultLines`). */
const RESULT_PR_LIMIT =
  /GitHub's limit on (?:reads|changes) is reached (?:until [^,\n]+|for a few minutes|for now), so the pull (request|requests) of ("[^\n]*?"(?: and \d+ more)?) did not open: (?:it opens|they open) at (?:your next Start|a Start on your other computer) once the limit lifts\./g;

const NEXT_START_HERE = "your next Start";
const NEXT_START_THERE = "a Start on your other computer";

/**
 * Next's line for a waiting pull request, here or on the other computer (its quoted name, which
 * may hold double quotes of its own: W8i-wnc-quoteregex).
 */
const NEXT_PR_WAITS =
  /^("[^\n]*"): its pull request opens at (your next Start|a Start on your other computer) once GitHub answers\.$/;

/**
 * W8i-rw-groupedrepeat: each sentence `<names><tail>` of `text` whose names are all tasks Next
 * names (`named`) gets the short form: `words.did` in place of the whole sentence right after a
 * Did line that lists the same tasks, else `words.own` in place of the tail. A sentence one name
 * long is one task's (`its`); two or more, or a name and "and N more", are the grouped one's.
 */
function sayOnceBesideNext(
  text: string,
  named: readonly string[],
  tail: string,
  words: { did: string; own: string },
): string {
  const grouped = tail.startsWith(": their ");
  const inNext = (name: string) => named.some((n) => sameTask(n, name));
  let out = text;
  let from = 0;
  for (let at = out.indexOf(tail, from); at >= 0; at = out.indexOf(tail, from)) {
    // The sentence's names: from the nearest sentence start before the tail that reads as a list
    // of tasks Next names.
    let found: { start: number; list: NameList } | null = null;
    // (lastIndexOf from -1 reads from 0 again, so the walk stops at 0 itself.)
    for (
      let j = out.lastIndexOf('"', at - 1);
      j >= 0 && !found;
      j = j ? out.lastIndexOf('"', j - 1) : -1
    ) {
      if (!sentenceStart(out, j)) continue;
      const list = nameList(out.slice(j, at), inNext);
      if (list && list.names.length + (list.more ? 1 : 0) > 1 === grouped)
        found = { start: j, list };
    }
    if (!found) {
      from = at + tail.length;
      continue;
    }
    const end = at + tail.length;
    const did = didListBefore(out, found.start);
    const replaced =
      did && sameList(did, found.list)
        ? `${out.slice(0, found.start)}${words.did}`
        : `${out.slice(0, at)}${words.own}`;
    out = `${replaced}${out.slice(end)}`;
    from = replaced.length;
  }
  return out;
}

/** A list of quoted names as the result writes it: '"A"', '"A" and "B"', '"A", "B" and 2 more'. */
interface NameList {
  names: string[];
  more: number;
}

/**
 * `s` read whole as a list of quoted names each `accept` takes, or null. A name may hold double
 * quotes of its own (W8i-wnc-quoteregex): each closing quote is tried in turn.
 */
function nameList(s: string, accept: (name: string) => boolean): NameList | null {
  const from = (p: number): NameList | null => {
    if (s[p] !== '"') return null;
    for (let q = s.indexOf('"', p + 1); q >= 0; q = s.indexOf('"', q + 1)) {
      const name = s.slice(p, q + 1);
      if (!accept(name)) continue;
      const rest = s.slice(q + 1);
      if (rest === "") return { names: [name], more: 0 };
      const more = /^ and (\d+) more$/.exec(rest);
      if (more) return { names: [name], more: Number(more[1]) };
      for (const sep of [", ", " and "]) {
        const after = rest.startsWith(sep) ? from(q + 1 + sep.length) : null;
        if (after) return { names: [name, ...after.names], more: after.more };
      }
    }
    return null;
  };
  return from(0);
}

/** The text's "Did N task(s): <names>. " right before `start`, as a list of names, or null. */
function didListBefore(text: string, start: number): NameList | null {
  const before = text.slice(0, start);
  if (!before.endsWith(". ")) return null;
  for (let k = before.lastIndexOf("Did "); k >= 0; k = k ? before.lastIndexOf("Did ", k - 1) : -1) {
    const m = /^Did (\d+) tasks?: /.exec(before.slice(k));
    if (!m || !sentenceStart(text, k)) continue;
    const list = nameList(before.slice(k + m[0].length, -2), () => true);
    if (list && list.names.length + list.more === Number(m[1])) return list;
  }
  return null;
}

/** The same tasks in either order (each name `sameTask` as one of the other's), and as many. */
function sameList(a: NameList, b: NameList): boolean {
  return (
    a.names.length === b.names.length &&
    a.more === b.more &&
    a.names.every((n) => b.names.some((m) => sameTask(n, m))) &&
    b.names.every((n) => a.names.some((m) => sameTask(n, m)))
  );
}

/** Whether a sentence starts at `i`: the text's start, a new line, or after ". ". */
function sentenceStart(text: string, i: number): boolean {
  return i === 0 || text[i - 1] === "\n" || text.slice(Math.max(0, i - 2), i) === ". ";
}

/**
 * W8i-rw-groupedrepeat: whether two quoted names name the same task: equal once the cut mark, the
 * punctuation and spaces before it and the quotes are taken off; a cut name ('"... first…"')
 * also names the whole title it starts ('"... first. Then write the report."', a Did line's).
 */
function sameTask(a: string, b: string): boolean {
  const bare = (n: string) =>
    n
      .replace(/^"|"$/g, "")
      .replace(/…$/, "")
      .replace(/[\s,;:.-]+$/, "")
      .replace(/\s+/g, " ");
  const cut = (n: string) => n.endsWith('…"');
  const [x, y] = [bare(a), bare(b)];
  return x === y || (cut(a) && y.startsWith(x)) || (cut(b) && x.startsWith(y));
}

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
export function prKeptGoneResultLine(titles: readonly string[], more = 0): string {
  if (titles.length === 1 && !more && titles[0] !== undefined) return prKeptGoneLine(titles[0]);
  // live-early fixup 5 (W8j-stf-sourcewords): `more` counts the tasks the stored sentence did
  // not name ("and N more"), gone with the named ones.
  const names = more ? joinNames(titles.map(quoted), more) : quotedList(titles);
  return `${names}${PR_KEPT_GONE_GROUPED_TAIL}`;
}

/** The tail of `prKeptGoneResultLine`'s sentence for two or more tasks. */
const PR_KEPT_GONE_GROUPED_TAIL =
  ": the work kept here for GitHub is not on this computer any more, so no pull requests open; Redo does them again.";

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
export function opensWaitingSentence(
  titles: readonly string[],
  lifts: readonly (string | null | undefined)[] = [],
): string {
  const list = quotedList(titles);
  return titles.length === 1
    ? `This session opens the waiting pull request of ${list} ${opensIf(lifts, 1)}; it costs nothing.`
    : `This session opens the waiting pull requests of ${list} ${opensIf(lifts, titles.length)}; it costs nothing.`;
}

/**
 * live-early fixup 3 (W8j-stf-sourcewords): the Start dialog's condition. A pull request GitHub's
 * rate limit refused opens if GitHub takes it, and the sentence says when the limit lifts
 * (`lifts`, each task's phrase from its reason): "if GitHub takes it (GitHub's limit on changes
 * lifts at 7 December 09:30)". Before, "if GitHub answers" while GitHub answered with its limit.
 */
function opensIf(lifts: readonly (string | null | undefined)[], n: number): string {
  const when = [...new Set(lifts.filter((l): l is string => !!l))];
  if (!when.length) return "if GitHub answers";
  return `if GitHub takes ${n === 1 ? "it" : "them"} (${when.join(" and ")})`;
}

/**
 * w8j-start-truth (W8i-ma-dialogopens, never cut): the Start dialog's sentence after what the
 * session runs, when the session also opens the pull requests of accepted work kept on this
 * computer while GitHub did not answer (`StartCheck.pullRequestsWaiting`, which the session's
 * start opens before its plan). Before, the dialog named them only when nothing else ran, so
 * 'This session runs "X" (about CHF 0.02).' stood alone while the Start also opened another
 * task's kept pull request, which the header and Next said. At most three named.
 */
export function opensAlsoSentence(
  titles: readonly string[],
  lifts: readonly (string | null | undefined)[] = [],
): string {
  const list = quotedList(titles);
  return titles.length === 1
    ? `It also opens the waiting pull request of ${list} ${opensIf(lifts, 1)}; that costs nothing.`
    : `It also opens the waiting pull requests of ${list} ${opensIf(lifts, titles.length)}; that costs nothing.`;
}

/** The pull request number of a GitHub pull request URL, or null. */
export function prNumberOfUrl(url: string | null | undefined): number | null {
  const m = /\/pull\/(\d+)/.exec(url ?? "");
  return m ? Number(m[1]) : null;
}
