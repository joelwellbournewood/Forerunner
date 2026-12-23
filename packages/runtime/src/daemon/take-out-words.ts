/**
 * The words of "Take this work out" (merged-actions, `loop/take-out.ts`), in a module of their
 * own so the UI's fake daemon says exactly what the daemon says (design §5: the opened answer
 * in one sentence, task titles in quotes, "and N more" beyond three).
 */

/** "A", "A and B", "A, B and C". */
export function andList(items: readonly string[]): string {
  return items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** Up to three names, then "and N more" (design §5 rule 5): "A, B, C and 2 more". */
export function namesList(items: readonly string[]): string {
  if (items.length <= 3) return andList(items);
  return `${items.slice(0, 3).join(", ")} and ${items.length - 3} more`;
}

/** A task's title in quotes, on one line. */
export const quoted = (title: string): string => `"${title.replace(/\s+/g, " ").trim()}"`;

/**
 * Redo refused while the task's work is being taken out (R-pin, leftovers7-merge): the redo's
 * new pull request would replace the record that keeps the open take-out, which would then be
 * listed nowhere. Polish owns the wording.
 */
export function redoWhileTakingOutSentence(title: string, number: number): string {
  return `${quoted(title)} is being taken out in #${number}: merge or close #${number} first, then redo it.`;
}

/** The same while the pull request that puts it back waits. */
export function redoWhilePuttingBackSentence(title: string, number: number): string {
  return `${quoted(title)} is being put back in #${number}: merge or close #${number} first, then redo it.`;
}

/** A done task whose work the person took out of the project's folder (W1, ADR 0127). */
export const TAKEN_OUT_LABEL = "Taken out of the folder";
/** The same where later work kept some of it in (`folder_left`). */
export const PARTLY_TAKEN_OUT_LABEL = "Partly taken out of the folder";
export const partlyTakenOutDetail = (left: readonly string[]): string =>
  `${namesList(left)} still ${left.length === 1 ? "holds" : "hold"} some of it: later work changed the same lines.`;
/** While a task takes a work out by hand (`task.taken_out_by`). */
export const byHandLabel = (label: string): string => `${label} (a task takes it out)`;
export const byHandDetail = (task: string): string =>
  `The task ${quoted(task)} takes its work out by hand.`;

/** What a take-out (or a put-back) did in the project's folder on this computer (W1, ADR 0127). */
export interface FolderMove {
  files: readonly string[];
  /** Files that stay as they are, why (`StaysBecause`), and the other version `beside` them. */
  kept: readonly KeptFile[];
  /** Titles of the done tasks that built on it, or changed the same files after it. */
  later: readonly string[];
  /** Folders its commands made that stay ("node_modules"). */
  left?: readonly string[];
}
export interface KeptFile {
  file: string;
  why: "lines" | "made" | "gone" | "big" | "else";
  beside: string | null;
  /** Titles of the later tasks that changed the same file. */
  by: readonly string[];
}

const fileCount = (n: number): string => (n === 1 ? "1 file" : `${n} files`);

/**
 * Why files stay as they are, one sentence for each reason, with what the person can do.
 * `how`: what the version beside a file is ("how it was before").
 */
function keptWords(kept: readonly KeptFile[], how: (one: boolean) => string): string {
  const groups = new Map<string, KeptFile[]>();
  for (const k of kept) {
    const key = `${k.why}\n${k.why === "lines" || k.why === "made" ? k.by.join("\n") : ""}`;
    groups.set(key, [...(groups.get(key) ?? []), k]);
  }
  return [...groups.values()]
    .map((group) => {
      const one = group.length === 1;
      const names = namesList(group.map((k) => k.file));
      const [it, stays, was, is] = one
        ? ["it", "stays", "was", "is"]
        : ["them", "stay", "were", "are"];
      const they = one ? "it" : "they";
      const { why, by } = group[0] as KeptFile;
      const beside = group.flatMap((k) => (k.beside ? [`"${k.beside}"`] : []));
      const where = beside.length
        ? `; ${how(one)} ${beside.length === 1 ? "is" : "are"} in ${namesList(beside)}`
        : "";
      const others = by.length ? namesList(by.map(quoted)) : null;
      if (why === "lines" && others)
        return ` ${names} ${stays} as ${they} ${is}: ${others} changed the same lines later. Take ${by.length === 1 ? "that work" : "their work"} out first${where}.`;
      if (why === "lines")
        return ` ${names} changed again since on the same lines, so ${they} ${stays} as ${they} ${is}${where}.`;
      if (why === "made")
        return ` ${others ?? "You"} changed ${names} since, so ${they} ${stays}: delete ${it} yourself if you do not want ${it}.`;
      if (why === "gone") return ` ${names} ${was} deleted since and ${stays} deleted.`;
      if (why === "big")
        return ` ${names} ${is} too big now to keep a copy of, so ${they} ${stays} as ${they} ${is}.`;
      return ` Something else is in the place of ${names} now, so ${they} ${stays} as ${they} ${is}${where}.`;
    })
    .join("");
}

/** The answer of Take this work out in the project's folder: what went, what stays, what to check. */
export function folderTakenOutSentence(title: string, move: FolderMove): string {
  const before = (one: boolean) => (one ? "how it was before" : "how they were before");
  const left = move.left?.length
    ? ` ${namesList(move.left)}, made by its commands, ${move.left.length === 1 ? "stays: delete it" : "stay: delete them"} yourself if you do not want ${move.left.length === 1 ? "it" : "them"}.`
    : "";
  if (!move.files.length)
    return move.kept.length
      ? `${quoted(title)} could not be taken out by itself.${keptWords(move.kept, before)}`
      : `Nothing of ${quoted(title)} was left in the folder.${left}`;
  const later = move.later.length
    ? ` Check ${namesList(move.later.map(quoted))}: ${
        move.later.length === 1 ? "it" : "they"
      } came later and may need it.`
    : "";
  return `Took ${quoted(title)} out of the folder (${fileCount(move.files.length)}).${keptWords(move.kept, before)}${left}${later}`;
}

const itsVersion = (one: boolean) => (one ? "the task's version" : "the task's versions");

/** The answer of Put it back. */
export function folderPutBackSentence(title: string, move: Omit<FolderMove, "later">): string {
  return move.files.length || !move.kept.length
    ? `${quoted(title)} is back in the folder (${fileCount(move.files.length)}).${keptWords(move.kept, itsVersion)}`
    : `${quoted(title)} could not be put back by itself.${keptWords(move.kept, itsVersion)}`;
}

/** After "Undone: ..." of a cancel, when some files changed since: what is back and what is not. */
export function folderPartlyBackWords(move: Omit<FolderMove, "later">): string {
  return `What it changed is back in the folder (${fileCount(move.files.length)}).${keptWords(move.kept, itsVersion)}`;
}

/** Undo of a cancel while a file of it was open in another program: its next run puts it back. */
export const FOLDER_BACK_LATER_WORDS =
  "What it changed could not be put back now: a file may be open in another program. It goes back when the task runs again.";

/** A file of the folder could not be written (Windows: it is open in another program). */
export function folderStuckSentence(title: string, back = false, file?: string | null): string {
  return `${quoted(title)} was not ${back ? "put back" : "taken out"}, and nothing changed: ${file ?? "a file in the folder"} may be open in another program. Close it and try again.`;
}

/** Refused while another task works in the same folder: which one, and what to do. */
export function folderBusySentence(
  title: string,
  other: { title: string; status: string },
  back = false,
): string {
  const doing = other.status === "in_review" ? "is being reviewed" : "is being worked on";
  return `${quoted(other.title)} ${doing} in this folder: ${
    back ? `put ${quoted(title)} back` : `take ${quoted(title)} out`
  } once it is done.`;
}

/** "Take this work out" of a task whose work is not in the project's folder (never GitHub's words). */
export function folderNothingSentence(title: string): string {
  return `Nothing of ${quoted(title)} is in the folder to take out.`;
}

/** The sentence for a merge whose shape Forerunner cannot undo safely (the fix scope's words). */
export function unknownShapeSentence(number: number): string {
  return `#${number} was merged in a way Forerunner cannot undo safely; undo it on GitHub.`;
}

/**
 * L4e-left-3: a closed pull request whose change reached main with no merge commit Forerunner
 * can take back (pushed or fast-forwarded there): what went wrong and what to do, never a
 * "Try again in a minute" that no later press can keep.
 */
export function noMergeCommitSentence(number: number): string {
  return `#${number}'s change reached main without a merge commit, so Forerunner cannot take it out by itself: undo it by hand, or ask in Chat for a task that does it.`;
}

/**
 * The answer of a take-out that waits for the person, with the done tasks that built on it: one
 * sentence (the Inbox's Done line, the Tasks drawer), with the pull request's number, what
 * merging it does and the way back (P7-25: close it). w8j-plain-words (W8i-rv8-takeoutdone):
 * before, a task built on it added a second sentence, '"Style it" built on it: check it still
 * works once #9 is merged.', three with the Inbox's "Done:".
 */
export function takeOutOpenedSentence(
  title: string,
  number: number,
  builtOn: readonly string[],
): string {
  const check = builtOn.length
    ? ` and check ${namesList(builtOn.map(quoted))}, which built on it,`
    : ",";
  return `Opened #${number} to take ${quoted(title)} out: merge it to remove the work${check} or close it to keep the work.`;
}

/** The same for "Put it back" on GitHub. */
export function putBackOpenedSentence(title: string, number: number): string {
  return `Opened #${number} to put ${quoted(title)} back: merge it to have the work again, or close it to leave the work out.`;
}

/** Once that pull request is merged: in the story and on the Changes page. */
export function takeOutMergedSentence(title: string, number: number, back: boolean): string {
  return `The work of ${quoted(title)} is ${back ? "back in" : "out of"} the project: #${number} was merged.`;
}

/** Put it back where later work changed the same lines: nothing changed. */
export function putBackConflictSentence(
  title: string,
  files: readonly string[],
  later: readonly string[],
): string {
  const by = later.length ? namesList(later.map(quoted)) : "Later work";
  return `${quoted(title)} cannot simply be put back: ${by.charAt(0).toLowerCase()}${by.slice(1)} changed the same lines in ${namesList(files)} after it. Redo it to have an agent do it again.`;
}

/** "Put back: X", as the pull request that brings a work back is titled. */
export const putBackTitle = (title: string): string =>
  `Put back: ${title.replace(/\s+/g, " ").trim()}`;

/** What Take this work out would do, said before the person's yes (`TaskTakeOut.look`). */
export function lookWholeSentence(files: number, folder: boolean): string {
  const from = files ? ` of ${fileCount(files)}` : "";
  return folder
    ? `Its changes come out${from} at once. What was done since stays, and you can put it back.`
    : `Its changes come out${from} by a pull request that you merge. What was done since stays, and you can put it back.`;
}

/** Where some of it stays in the folder. */
export function lookPartlySentence(files: number, kept: readonly KeptFile[]): string {
  return `Its changes come out of ${fileCount(files)} at once, not all of it.${keptWords(kept, () => "")}`;
}

/** Where it does not come out by itself. */
export function lookByHandSentence(files: readonly string[], later: readonly string[]): string {
  const by = later.length ? namesList(later.map(quoted)) : "Later work";
  return `It does not come out by itself: ${by.charAt(0).toLowerCase()}${by.slice(1)} changed the same lines in ${namesList(files)} after it.`;
}

/** What an agent's task for it is, with about what it costs ("about $0.40"). */
export function byHandOffer(about: string | null): string {
  return `An agent can take it out by hand, as a task of its own${about ? ` for ${about}` : ""}. It keeps what came later.`;
}

/** The Inbox's Yes to that task. */
export const byHandYes = (about: string | null): string =>
  `Adds the task${about ? `, ${about}` : ""}. An agent does it once a session runs.`;

/** What the task does that takes a work out by hand, when git cannot (ADR 0130 item 6, F111). */
export interface TakeOutTask {
  title: string;
  outcome: string;
  criteria: string[];
}

/** "Take out: X", as the pull request that takes a work out is titled. */
export const takeOutTitle = (title: string): string =>
  `Take out: ${title.replace(/\s+/g, " ").trim()}`;

/**
 * The task an agent gets when a plain undo of `title`'s work (#`number`, null in a folder) does not
 * fit any more; `did`: what that work was, as its own task said it.
 */
export function takeOutTask(
  title: string,
  number: number | null,
  files: readonly string[],
  later: readonly string[],
  did = "",
): TakeOutTask {
  const after = later.length ? `what ${andList(later.map(quoted))} changed there` : "later changes";
  const which = number ? ` (#${number})` : "";
  const was = did.replace(/\s+/g, " ").trim();
  return {
    title: takeOutTitle(title),
    outcome: `Nothing of ${quoted(title)}${which} is left in ${andList(files)}. A plain undo does not fit, because the same lines changed after it: take its changes out by hand.${was ? ` What it was to do: ${was}` : ""}`,
    criteria: [
      `What ${number ? `#${number}` : quoted(title)} added or changed in ${andList(files)} is gone.`,
      `Kept as it is, and it works: ${after}.`,
    ],
  };
}

/** The answer of a take-out that does not fit any more: what stands in the way, what comes next. */
export function takeOutConflictSentence(
  title: string,
  files: readonly string[],
  later: readonly string[],
  /** Whether the Inbox asks for the task that does it (`takeOutTask`), or one is there already. */
  next: "asked" | "there" | null,
): string {
  const by = later.length ? namesList(later.map(quoted)) : "Later work";
  const what = `${quoted(title)} cannot simply be undone: ${by.charAt(0).toLowerCase()}${by.slice(1)} changed the same lines in ${namesList(files)} after it.`;
  if (next === "asked") return `${what} Your Inbox asks if an agent should take it out by hand.`;
  if (next === "there")
    return `${what} The task ${quoted(takeOutTitle(title))} takes it out by hand.`;
  return `${what} Ask in Chat for a task that takes it out by hand.`;
}
