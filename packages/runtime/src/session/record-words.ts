/*
 * Where a person-questions card says its answers go (W8-guide-3, W8a-left-11, W8a-left-24),
 * with no store and nothing that needs Node: the card's stored `why` (person-questions.ts, read
 * by the phone's Inbox and the chat's open-card facts) and the desktop card's body
 * (daemon/request-words.ts, also read by the UI's stand-in daemon) say the same thing.
 *
 * The answers are always written to the project's decision record in Forerunner's own folder
 * for the project on this computer (`writeAnswersToDecisionDoc` on `projectWorkspaceDir`). For a
 * project without a repository that folder is the project's folder (Files shows it). For a
 * project on a repository it is not this computer's copy of the repository (Files shows the
 * copy) and nothing pushes it to GitHub; for a project linked to a folder it is not that folder.
 * So the card says, for those two, that the record is kept in the app on this computer and not
 * in the repository or the folder (fixup-w8-l4-leftovers-chat: before, the repository form said
 * "in this computer's copy of the repository", a folder that does not hold the record).
 */

/** Where the answers go, relative to the project's workspace (the intake's first decision). */
export const DECISION_DOC_DIR = "docs/decisions";

/**
 * What a project is linked to, as the record sentence needs it: a repository on a host, or a
 * folder the person linked; null for a project with its own folder only.
 */
export type RecordPlace = "repository" | "folder";

/**
 * A decision record as a card names it, `docs/decisions/<name>.md` and nothing else (no other
 * folder, no `..`, not the folder's README); null for anything else, such as the bare folder an
 * older card or a specialist's card names.
 */
export function namedDecisionRecord(record: string | null | undefined): string | null {
  if (typeof record !== "string") return null;
  const m = /^docs\/decisions\/([A-Za-z0-9][A-Za-z0-9._-]*\.md)$/.exec(record);
  if (!m || m[1] === undefined || /^readme\.md$/i.test(m[1]) || m[1].includes("..")) return null;
  return record;
}

/**
 * "the project's decision record (docs/decisions/<name>.md)", or "... in docs/decisions" when
 * no file is named, followed for a linked project by where it is kept: ", kept in the app on this
 * computer, not in the repository" (or "not in the folder you linked").
 */
export function recordWhere(
  record: string | null | undefined,
  place: RecordPlace | null | undefined,
): string {
  const named = namedDecisionRecord(record);
  const what = named
    ? `the project's decision record (${named})`
    : `the project's decision record in ${DECISION_DOC_DIR}`;
  if (place === "repository")
    return `${what}, kept in the app on this computer, not in the repository`;
  if (place === "folder")
    return `${what}, kept in the app on this computer, not in the folder you linked`;
  return what;
}

/** The card's record sentence (its `why`): "Your answers are written to <recordWhere>." */
export function recordWords(record: string | null | undefined, place?: RecordPlace | null): string {
  return `Your answers are written to ${recordWhere(record, place)}.`;
}

/**
 * The desktop card's body for the person's own task (one sentence): "No specialist works on it:
 * your answers are written to <recordWhere> and the task is done." A place clause ends with a
 * comma before "and".
 */
export function plannedQuestionsBody(
  record: string | null | undefined,
  place?: RecordPlace | null,
): string {
  return `No specialist works on it: your answers are written to ${recordWhere(record, place)}${
    place ? "," : ""
  } and the task is done.`;
}
