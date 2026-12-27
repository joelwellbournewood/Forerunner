import { safeSegment } from "@forerunner/platform";

/**
 * The refs Forerunner keeps of a task in the git folder it works with (a repository's worktree,
 * or the history of a project's folder, ADR 0127). None of them is ever pushed.
 */

/** Where a cancelled task's changes are kept until Undo brings them back (`setAside`). */
export function setAsideRef(taskId: string): string {
  return `refs/forerunner/set-aside/${safeSegment(taskId)}`;
}

/**
 * budget-resume (ADR 0112 amended): the commit of a task's work in progress. In a repository its
 * next run starts from it: from the task's own local branch, never `checkout -B` from the host
 * (which carried the files over, or git refused when main had changed them). In a project's folder
 * it is the change a run left that no review has read (W1: a pause, a stop, a run cut short), so
 * the next run's review reads the whole work. Removed once the work goes to review, and when a
 * cancel sets the work aside.
 */
export function wipRef(taskId: string): string {
  return `refs/forerunner/wip/${safeSegment(taskId)}`;
}
/** A cancelled task's work in progress, kept until Undo brings it back. */
export function setAsideWipRef(taskId: string): string {
  return `refs/forerunner/set-aside-wip/${safeSegment(taskId)}`;
}
/**
 * A task's last snapshot in a project's folder ("Workspace before ..."), and its first one (the
 * folder as it was before the task): refs of Forerunner's own, which the critic's diff and the
 * project's checks read (l3-small, run L3; live check 3, L3-run-11). The commit names the task by
 * its title only; before, its message carried "(task <id>)" for those lookups, and git log in
 * the person's folder showed the id once per attempt. A folder an earlier version wrote keeps
 * its "(task <id>)" commits, which the lookups still read.
 */
export function snapshotRef(taskId: string): string {
  return `${SNAPSHOT_REFS}${safeSegment(taskId)}`;
}
export const SNAPSHOT_REFS = "refs/forerunner/before/";
export function firstSnapshotRef(taskId: string): string {
  return `refs/forerunner/first/${safeSegment(taskId)}`;
}

/** W1 (ADR 0127): what each run of a task changed in the project's folder (`<n>`: its runs). */
export const DID_REFS = "refs/forerunner/did/";
export const didRefs = (taskId: string): string => `${DID_REFS}${safeSegment(taskId)}/`;
/** W1: those of a cancelled task, whose work is set aside, until Undo of the cancel. */
export const didAsideRefs = (taskId: string): string =>
  `refs/forerunner/did-aside/${safeSegment(taskId)}/`;
/** W1: the last run's work when the person pressed Redo: accepted, so a cancel leaves it. */
export const acceptedRef = (taskId: string): string =>
  `refs/forerunner/accepted/${safeSegment(taskId)}`;
/** ADR 0136: what the task's last run did not see, for one that worked in a copy (`BesideNote`). */
export const BESIDE_REFS = "refs/forerunner/beside/";
export const besideRef = (taskId: string): string => `${BESIDE_REFS}${safeSegment(taskId)}`;
/** W1: what Take this work out changed in the folder; gone once it is put back. */
export const outRef = (taskId: string): string => `refs/forerunner/out/${safeSegment(taskId)}`;
/** W1: the folder (or the branch) as a run found it, while it goes on (or the app died in it). */
export const RUNNING_REFS = "refs/forerunner/running/";
export const runningRef = (taskId: string): string => `${RUNNING_REFS}${safeSegment(taskId)}`;
/** The same commit, when that run started again from the base (`wipFromBaseRef`). */
export const runningFromBaseRef = (taskId: string): string =>
  `refs/forerunner/running-from-base/${safeSegment(taskId)}`;
