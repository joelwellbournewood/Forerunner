import { NOT_CAUSED_BY_TASK } from "./measured.ts";
import type { CheckResultEvidence, FolderWrites, ReviewEvidence, ReviewFinding } from "./types.ts";

/**
 * U-104 part A (F24, the owner's kite club project, 10 Dec 2026): a check whose run writes into
 * the project's files. There the generator's test rewrote kite/events.js and nine calendar files
 * while another test read them: about 1 run in 30 failed, and a wrong time planted in a committed
 * file was overwritten by every run and never caught. The runtime noticed in a sentence that
 * named five files and no count; the critic filed it as a note. Now the runtime measures the
 * files (`FolderWrites`), puts the work back, and this module makes the finding in code.
 */

/** How many file names a sentence shows before "and N more". */
const NAMES_SHOWN = 6;

/**
 * Up to `max` of the files by name, sorted, then "and N more": one per folder first, so a file
 * beside a folder of many is never the one cut (the kite project's events.js was always the cut
 * tenth name).
 */
export function namedFiles(files: readonly string[], max = NAMES_SHOWN): string {
  const sorted = [...new Set(files)].sort();
  if (sorted.length <= max) return sorted.join(", ");
  const dirOf = (f: string) => f.slice(0, Math.max(0, f.lastIndexOf("/")));
  const picked = new Set<string>();
  const dirs = new Set<string>();
  for (const f of sorted) {
    if (picked.size >= max) break;
    if (dirs.has(dirOf(f))) continue;
    dirs.add(dirOf(f));
    picked.add(f);
  }
  for (const f of sorted) {
    if (picked.size >= max) break;
    picked.add(f);
  }
  const shown = sorted.filter((f) => picked.has(f));
  return `${shown.join(", ")} and ${sorted.length - shown.length} more`;
}

/** One file by name; more counted, then named: "10 project files: a, b and 8 more". */
export function countedFiles(files: readonly string[], noun = "project files"): string {
  const unique = [...new Set(files)];
  if (unique.length === 1) return unique[0] as string;
  return `${unique.length} ${noun}: ${namedFiles(unique)}`;
}

/** A check that builds, compiles, type-checks, lints or formats: its writes are told, never blocking. */
export function reportOnlyCheck(name: string): boolean {
  return /build|compile|typecheck|type-check|\btsc\b|lint|format|\bfmt\b|prettier|eslint/i.test(
    name,
  );
}

/** A test file by its path: a tests folder, *.test.js, test_*.py, *_test.go and the like. */
export function isTestFile(path: string): boolean {
  return /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]*\.py$|_test\.(py|go)$/i.test(
    path,
  );
}

/** Whether a run wrote any file of the project (the toolchain's own files are never listed). */
export function wroteAny(w: FolderWrites | undefined): w is FolderWrites {
  return Boolean(w && (w.changed.length || w.sameContent.length || w.created.length));
}

/** Every file a run wrote, once each, sorted. */
export function filesWritten(w: FolderWrites): string[] {
  return [...new Set([...w.changed, ...w.sameContent, ...w.created])].sort();
}

/** The files a check's run wrote are ones its run wrote before this task too. */
export function wroteBeforeToo(r: CheckResultEvidence): boolean {
  if (!wroteAny(r.wrote) || !r.before?.wrote) return false;
  const then = new Set(r.before.wrote);
  return filesWritten(r.wrote).every((f) => then.has(f));
}

/** Who did the writing, in the note's words: "the test run", or `running "build"`. */
export function writerOf(checkName: string): string {
  return reportOnlyCheck(checkName) ? `running "${checkName}"` : "the test run";
}

/**
 * The note's lines for what a run wrote, every file named or counted, whether its content
 * changed and what became of it: "the test run changed the content of kite/events.js; put back
 * as it was", "the test run rewrote 9 project files with the same content: ...".
 */
export function folderWritesLines(w: FolderWrites, subject = "the test run"): string[] {
  const deleted = new Set(w.deleted ?? []);
  const notBack = new Set(w.notPutBack ?? []);
  const left = new Set(w.leftInPlace ?? []);
  const lines: string[] = [];
  const say = (files: string[], one: string, many: (n: string) => string) => {
    if (!files.length) return;
    lines.push(
      files.length === 1 ? one.replace("%", files[0] as string) : many(countedFiles(files)),
    );
  };
  const changed = w.changed.filter((f) => !deleted.has(f));
  const back = changed.filter((f) => !notBack.has(f));
  const stuck = changed.filter((f) => notBack.has(f));
  say(
    back,
    `${subject} changed the content of %; put back as it was`,
    (n) => `${subject} changed the content of ${n}; put back as they were`,
  );
  say(
    stuck,
    `${subject} changed the content of %; it could not be put back`,
    (n) => `${subject} changed the content of ${n}; they could not be put back`,
  );
  const gone = w.changed.filter((f) => deleted.has(f));
  say(
    gone.filter((f) => !notBack.has(f)),
    `${subject} deleted %; put back as it was`,
    (n) => `${subject} deleted ${n}; put back as they were`,
  );
  say(
    gone.filter((f) => notBack.has(f)),
    `${subject} deleted %; it could not be put back`,
    (n) => `${subject} deleted ${n}; they could not be put back`,
  );
  if (w.sameContent.length)
    lines.push(
      w.sameContent.length === 1
        ? `${subject} rewrote ${w.sameContent[0]} with the same content`
        : `${subject} rewrote ${w.sameContent.length} project files with the same content: ${namedFiles(w.sameContent)}`,
    );
  const removed = w.created.filter((f) => !left.has(f));
  const kept = w.created.filter((f) => left.has(f));
  if (removed.length)
    lines.push(`${subject} wrote ${countedFiles(removed, "new files")}; removed again`);
  if (kept.length) lines.push(`${subject} wrote ${countedFiles(kept, "new files")}; left in place`);
  return lines;
}

/**
 * What the person reads above the list in the drawer: how many files the check wrote and what
 * became of them, in one sentence.
 */
export function folderWritesSummary(w: FolderWrites): string {
  const deleted = new Set(w.deleted ?? []);
  const notBack = new Set(w.notPutBack ?? []);
  const left = new Set(w.leftInPlace ?? []);
  const total = filesWritten(w).length;
  const parts: string[] = [];
  const changed = w.changed.filter((f) => !deleted.has(f));
  const back = changed.filter((f) => !notBack.has(f)).length;
  const stuck = changed.length - back;
  const gone = w.changed.filter((f) => deleted.has(f));
  const goneBack = gone.filter((f) => !notBack.has(f)).length;
  if (back) parts.push(`${back} changed and put back as ${back === 1 ? "it was" : "they were"}`);
  if (stuck) parts.push(`${stuck} changed and not put back`);
  if (goneBack)
    parts.push(`${goneBack} deleted and put back as ${goneBack === 1 ? "it was" : "they were"}`);
  if (gone.length - goneBack) parts.push(`${gone.length - goneBack} deleted and not put back`);
  if (w.sameContent.length) parts.push(`${w.sameContent.length} rewritten with the same content`);
  const removed = w.created.filter((f) => !left.has(f)).length;
  if (removed) parts.push(`${removed} new and removed again`);
  if (w.created.length - removed) parts.push(`${w.created.length - removed} new and left in place`);
  return `This check wrote ${total} ${total === 1 ? "file" : "files"} in the project while it ran: ${parts.join("; ")}.`;
}

/**
 * The drawer's list: each file with what became of it, the changed ones first (each group
 * sorted, as the runtime measures them).
 */
export function folderWritesFiles(w: FolderWrites): { path: string; what: string }[] {
  const deleted = new Set(w.deleted ?? []);
  const notBack = new Set(w.notPutBack ?? []);
  const left = new Set(w.leftInPlace ?? []);
  const out: { path: string; what: string }[] = [];
  for (const path of w.changed)
    out.push({
      path,
      what: deleted.has(path)
        ? notBack.has(path)
          ? "deleted, could not be put back"
          : "deleted, put back as it was"
        : notBack.has(path)
          ? "content changed, could not be put back"
          : "content changed, put back as it was",
    });
  for (const path of w.sameContent) out.push({ path, what: "rewritten with the same content" });
  for (const path of w.created)
    out.push({ path, what: left.has(path) ? "new, left in place" : "new, removed again" });
  return out;
}

/** The words a measured check-writes finding starts with (`measuredFindingOf` reads them back). */
export function checkWritesDescription(checkName: string): string {
  return `The check "${checkName}" writes into the project's files`;
}

/** What a build or lint check's finding ends with when this task touched what it wrote. */
export const BUILD_STEP_NOTE = " (a build or lint step)";

/**
 * The code's own finding for each check whose run wrote into the project's files (U-104):
 * medium, so the work goes back, when the check runs tests and this task's change adds or edits
 * a test file or one of the files written: a test that writes into the project races the tests
 * that read the same files and hides a wrong committed value behind what it generates. Otherwise
 * low: a build or lint check (told, never blocking), or tests this task did not touch (worded as
 * not caused by this task). The files go in the required action, so the description, and the
 * fingerprint the findings are counted by, stay the same from run to run.
 */
export function checkWritesFindings(
  e: Pick<ReviewEvidence, "checkResults" | "changedFiles">,
): Omit<ReviewFinding, "fingerprint">[] {
  const changed = e.changedFiles ?? [];
  const out: Omit<ReviewFinding, "fingerprint">[] = [];
  for (const r of e.checkResults ?? []) {
    if (!wroteAny(r.wrote)) continue;
    out.push(checkWritesFinding(r, r.wrote, changed));
  }
  return out;
}

function checkWritesFinding(
  r: CheckResultEvidence,
  w: FolderWrites,
  changedFiles: readonly string[],
): Omit<ReviewFinding, "fingerprint"> {
  const written = filesWritten(w);
  const writtenSet = new Set(written);
  const buildStep = reportOnlyCheck(r.name);
  const touchedWritten = changedFiles.some((f) => writtenSet.has(f));
  const touchedTest = changedFiles.some((f) => isTestFile(f));
  // ADR 0130 item 7: a run that wrote the same files before the task is not this task's test.
  const before = wroteBeforeToo(r);
  const ours = !before && (buildStep ? touchedWritten : touchedWritten || touchedTest);
  const files = countedFiles(written);
  const where =
    written.length > 20
      ? `${written.slice(0, 20).join(", ")} and ${written.length - 20} more`
      : written.join(", ");
  const base = checkWritesDescription(r.name);
  if (!buildStep && ours)
    return {
      severity: "medium",
      description: base,
      requiredAction: `Make the tests write what they generate to a temporary folder and compare it with the committed file; a test never writes into the project's files. This run wrote ${files}`,
      where,
    };
  if (!ours)
    return {
      severity: "low",
      description: `${base}${NOT_CAUSED_BY_TASK}`,
      requiredAction: before
        ? `Not this task's to fix: the check wrote the same files before this task (${files}). A test should write to a temporary folder and compare with the committed file`
        : buildStep
          ? `Not this task's to fix: it changed none of the files "${r.name}" wrote (${files})`
          : `Not this task's to fix: it changed no test and none of the files the run wrote (${files}). A test should write to a temporary folder and compare with the committed file`,
      where,
    };
  return {
    severity: "low",
    description: `${base}${BUILD_STEP_NOTE}`,
    requiredAction: `If these files are not meant to be committed, make "${r.name}" write them outside the project's files: ${files}`,
    where,
  };
}
