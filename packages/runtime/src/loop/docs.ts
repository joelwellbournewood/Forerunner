import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import {
  branchSegment,
  dropKeptSame,
  ensureBaseBranch,
  ensureWorkspaceGitignore,
  excludeCommandCaches,
  excludeNeverPushed,
  FORERUNNER_OWN_DIRS,
  forerunnerMarker,
  type GitAuth,
  type GitHost,
  GitOps,
  type GitTokenSource,
  gitAuthFor,
  keepLocalOnlyFromCheckout,
  LOCAL_ONLY_DIR,
  LOCAL_ONLY_LINE,
  LOCAL_ONLY_LINKED_LINE,
  LOCAL_ONLY_TRACKED_LINE,
  localOnlyTakenLine,
  NEVER_PUSHED,
  type PullRequestInfo,
  plainFolder,
  prepareOutsideHistory,
  type RepoRef,
  readForerunnerMarker,
  refuseForeignGit,
  regularFilesUnder,
  resolveGitToken,
  sameFolderName,
  sessionWords,
  WORKSPACE_IDENTITY,
} from "@forerunner/capabilities";
import {
  applyGuide,
  applyGuideImport,
  docFile,
  GUIDE_FILE,
  GUIDE_IMPORT_FILE,
  GUIDE_IMPORT_LINE,
  type GuideFacts,
  guidePartOf,
  renderGuidePart,
  type ScaffoldResult,
  STANDARD_DOCS,
  STATUS_DOC,
  type StatusIssueState,
  type StatusLists,
  type StatusUpdate,
  type StatusWriteResult,
  scaffoldDocs,
  writeStatusUpdate,
} from "@forerunner/memory";
import {
  type Clock,
  cannotHoldOf,
  cannotHoldSentence,
  errorMessage,
  ForerunnerError,
  fromPosix,
  hasGitFolder,
  isAbsolute,
  join,
  log,
  notWrittenSentence,
  safeSegment,
  WINDOWS_REFUSES_SENTENCE,
  writableTreePath,
} from "@forerunner/platform";
import type { ProjectRow, SessionRow, StateStore, TaskRow } from "@forerunner/state";
import { repositoryOfLink } from "../sources/locators.ts";
import {
  INSTALL_MARKER_FILE,
  type InstallMarkerWrite,
  parseInstallMarker,
  writeInstallMarker,
} from "../sources/marker.ts";
import { RepositoryIndex, tookOverLine } from "../sources/repository-use.ts";
import { isTogether, projectIdsOf, tookOverOf } from "../sources/repository-words.ts";
import { guideFactsOf, guideKeyOf, guideNameOf } from "./guide.ts";
import type {
  DocsScaffoldOutcome,
  ProjectDocsPort,
  SessionStatusOutcome,
  SessionStatusUpdate,
} from "./ports.ts";
import { linkedFolderOf, projectFolderOf, projectWorkspaceDir } from "./project-folder.ts";
import {
  closeEmptyDocsPr,
  type DocsRebuild,
  docsHeadOf,
  docsOpenTasksWrite,
  docsPushCovers,
  recordDocsHead,
} from "./task-docs.ts";

/**
 * The PM keeps the standard project doc set current (spec G.5; ADR 0058). The eight docs
 * live in the project's repository: at project creation the missing ones are scaffolded on
 * a branch and opened as a pull request. At session end the runner's status update is the
 * app's (`statusInApp`, `docs/status.md` in `<projectsRoot>/<project id>/app-status`); on GitHub
 * the status is the project's status issue (w8-status-write, `status-board.ts`, ADR 0122): the
 * status pull request on `fr/status` went (amendment 2), and nothing writes `docs/status.md` to a
 * repository. Never on a task's pull request branch (ADR 0106). The default branch is never
 * pushed, except for the first commit of an empty repository (`ensureBaseBranch`, ADR 0106):
 * the doc set goes in as that commit. An existing file is never overwritten (`scaffoldDocs`
 * skips what is there, whatever the branch already carries). The scaffold also writes the
 * install marker `.forerunner/project.json` (spec A.4, ADR 0056) beside the set, never over
 * another project's. After each write the docs clone is back on the default branch, so the
 * Docs tab, the Files tab and the chat read what is merged, and `docsInPullRequests` names the
 * docs still waiting in a pull request; the session's end clones or fetches that copy and puts
 * it on the default branch (`refreshCopy`, in `statusInApp`), pushing nothing. A project without a repository keeps the set under
 * `<projectsRoot>/<project id>/workspace`, where the session's work is committed with the
 * status update at session end. The critic's drift check (`checkDocDrift`) reads the same files.
 *
 * This computer's copy (merged-copy, ADR 0113, the owner's decision of 2026-11-02): the docs
 * clone is also what the Files tab, Open folder and the chat's docs search read, so it follows
 * every merge, not only a session's end: `refreshCopy` runs on every merge the app makes
 * (`ReviewedPrMerge.onMerged`), on the git host watcher's read of the default branch's head (a
 * merge by anyone, on GitHub's website too), when a repository is linked and after the intake
 * wrote its docs. One lock per copy (`withCopy`): the refresh, every docs write and the preview
 * of a pull request take it, so git never runs twice at once in the clone and a refresh waits
 * for a docs write that has the clone on another branch. The copy keeps a `Local only` folder
 * that git never sees (`.git/info/exclude`) and Forerunner never uploads (`local-only.ts`).
 */
export const DOCS_SCAFFOLD_BRANCH = "fr/docs-scaffold";

/**
 * The folder under the docs clones' root that holds each project's pull request preview
 * ('merged-actions': `<worktreeRoot>/previews/<project id>/pr-<n>`), beside the copies.
 */
export const PREVIEWS_DIR = "previews";

/** The preview's record beside its folder: which pull request, and whether it merged cleanly. */
const PREVIEW_RECORD = "preview.json";

/**
 * `<projectsRoot>/<project id>/app-status`: where a repository project's status is (C-57; since
 * w8-status-write always: GitHub's copy is the status issue, never a file in the repository).
 */
export const STATUS_IN_APP_DIR = "app-status";

/**
 * Whether `branch` is one of the scaffold's branches: `fr/docs-scaffold`, or the project's own
 * `fr/docs-scaffold-<project name>` when that one is not the project's (D-L4-24).
 */
export function isScaffoldBranch(branch: string): boolean {
  return branch === DOCS_SCAFFOLD_BRANCH || /^fr\/docs-scaffold-[\w-]+$/.test(branch);
}

/**
 * The branches the scaffold may write on, in order (L4-github-102, D-L4-24): `fr/docs-scaffold`,
 * then `fr/docs-scaffold-<project name>`, then that with 8 characters of the project's id. A
 * branch is taken when it is free on GitHub, holds this project's open scaffold pull request, or
 * is this project's own (its marker names the project); Forerunner never writes over a branch it
 * did not write for this project (a closed pull request's branch is kept by GitHub, and it can
 * be another project's or another person's).
 */
export function scaffoldBranchesOf(project: Pick<ProjectRow, "id" | "name">): string[] {
  // One rule with the plan's docs branch and a task's (`branchSegment`, L4e-left-2).
  const slug = branchSegment(project.name, "project");
  const hex = project.id.toLowerCase().replace(/[^0-9a-f]/g, "");
  const own = hex.length >= 8 ? hex.slice(-8) : safeSegment(project.id, "project").slice(0, 8);
  return [
    DOCS_SCAFFOLD_BRANCH,
    `${DOCS_SCAFFOLD_BRANCH}-${slug}`,
    `${DOCS_SCAFFOLD_BRANCH}-${slug}-${own}`,
  ];
}

/**
 * Whether a scaffold run left a docs pull request that names the project (L4-github-102): one
 * is open (or was commented on) and the marker on it is not another project's (nor left out
 * for a link on its way, review of c0f4b8ab). A take-over is
 * said as landed only then (`repo.take_over`'s sentence, the Overview's line).
 */
export function docsPullRequestNamesProject(
  out: Pick<DocsScaffoldOutcome, "prUrl" | "marker">,
): boolean {
  return !!out.prUrl && out.marker?.status !== "other_project" && out.marker?.status !== "linked";
}

/**
 * The branches Forerunner keeps the project's docs on (the scaffold, the intake's set). The
 * status branch `fr/status` is none any more (w8-status-write): an old status pull request is
 * never listed, and the status board closes this install's own (`closeOwnStatusPullRequest`).
 */
export function isDocsBranch(branch: string): boolean {
  return isScaffoldBranch(branch) || /^fr\/intake-[^/]+-docs$/.test(branch);
}

/**
 * The visible line a scaffold pull request's body ended with before wave 15, naming the project
 * it is for (L-16). Still read, so a scaffold pull request an earlier version opened stays its
 * project's; new pull requests carry the hidden mark instead (`docsPrMarker`, W15-08: no id in
 * what a person reads).
 */
export function scaffoldProjectLine(project: Pick<ProjectRow, "id">): string {
  return `Forerunner project ${project.id}.`;
}

/** The hidden mark of a project's docs pull request (the scaffold's): the project's id. */
export function docsPrMarker(project: Pick<ProjectRow, "id">): string {
  return forerunnerMarker({ project: project.id });
}

/**
 * Whether one of Forerunner's docs pull requests on the repository is this project's, so that a
 * write may go onto it (L-16, W15-01, L4i-left-2). Live, the Overview listed another project's
 * stale scaffold PR ("The project's standard docs · pull request #1"); and a second project with
 * its status pull request on wrote its status into the first project's open status PR on the
 * shared `fr/status` branch and listed it with Merge (live check 2). The intake's set is on a
 * branch named for the project; a status or scaffold PR names its project in its hidden mark
 * (`docsPrMarker`, wave 15); a scaffold PR an earlier version opened names it in a visible line
 * (`scaffoldProjectLine`, L-16) or was recorded at creation (its address in the project's
 * record: this install opened it).
 *
 * L4i-left-2 (wave 8, the brief's "Never" rule: never write to another Forerunner's pull
 * request): a scaffold PR that names no project is this project's only when its branch's own
 * `.forerunner/project.json` names this project itself (`branchMarker`, read from GitHub's copy
 * of the branch; a project it took over does not count: the take-over writes only its own
 * branch). Otherwise it is nobody's: nothing is pushed to it or commented on it (fails closed).
 * Before, "this project is the only one on this install linked to the repository" made it this
 * project's, and another Forerunner's project is never on this install, so any unmarked scaffold
 * pull request (another Forerunner's, a person's, an older version's) was written onto. That
 * fallback now only lists such a pull request, without Merge (`docsPrListing`). A status pull
 * request (`fr/status`) is no project's docs pull request any more (w8-status-write).
 * W8a-left-27: the branch's marker counts only when it differs from the default branch's
 * (`defaultMarker`, `branchMarkerNames`); one inherited from the default branch proves nothing.
 */
export function isProjectDocsPr(
  project: Pick<ProjectRow, "id" | "name" | "settings"> &
    Partial<Pick<ProjectRow, "summary_cache">>,
  pr: { head: { ref: string }; body: string; htmlUrl?: string },
  opts: { branchMarker?: string | null; defaultMarker?: string | null } = {},
): boolean {
  // D9 (d1109-onerepo-link): a project worked on together with another Forerunner shares the
  // other's project id; every docs pull request that names it is the other Forerunner's.
  if (isTogether(project)) return false;
  // A project joined into this one (d1109-onerepo-join) counts as this one.
  const ids = projectIdsOf(project);
  const ref = pr.head.ref;
  const intake = /^fr\/intake-(.+)-docs$/.exec(ref);
  if (intake) {
    // L4-github-111: the intake's pull request names its project in its hidden mark (its branch
    // is `fr/intake-<8 characters>-<name>-docs`); one an earlier version opened is on a branch
    // named by the whole id. A short branch without the mark is nobody's (fails closed).
    const marked = readForerunnerMarker(pr.body)?.project?.toLowerCase();
    if (marked) return ids.some((id) => id.toLowerCase() === marked);
    return ids.some((id) => intake[1] === safeSegment(id, "project"));
  }
  if (isScaffoldBranch(ref)) {
    // The PR the project's scaffold wrote its docs onto (recorded at creation) is its own.
    const recorded = (project.summary_cache?.docs as { pr_url?: unknown } | undefined)?.pr_url;
    if (pr.htmlUrl && recorded === pr.htmlUrl) return true;
    const body = pr.body ?? "";
    const marked = readForerunnerMarker(body)?.project;
    if (marked) return ids.includes(marked);
    if (ids.some((id) => body.includes(scaffoldProjectLine({ id })))) return true;
    if (/Forerunner project \S+\./.test(body)) return false;
    return branchMarkerNames(ids, opts);
  }
  return false;
}

/**
 * W8a-left-27 (w8-together; the suggested rule, the session lead's to confirm): a branch's own
 * `.forerunner/project.json` is evidence that the branch is this project's only when it differs
 * from the default branch's marker (`defaultMarker`). Once a project's marker is on the default
 * branch, every branch cut from it carries the same file, a person's or another Forerunner's
 * too, so an inherited marker proves nothing and the branch is nobody's (fails closed).
 */
export function branchMarkerNames(
  ids: readonly string[],
  opts: { branchMarker?: string | null; defaultMarker?: string | null },
): boolean {
  const named = opts.branchMarker?.toLowerCase();
  if (!named) return false;
  if (opts.defaultMarker && opts.defaultMarker.toLowerCase() === named) return false;
  return ids.some((id) => id.toLowerCase() === named);
}

/**
 * Whether a docs pull request names a project at all: its hidden mark, or the visible line an
 * earlier version wrote (L-16). One that names none is a person's, an older version's or
 * another Forerunner's whose body was edited: nobody's for a write (`isProjectDocsPr`).
 */
function namesAProject(pr: { body: string }): boolean {
  return !!readForerunnerMarker(pr.body ?? "")?.project || /Forerunner project \S+\./.test(pr.body);
}

/**
 * L4i-left-2: how the project's Pull requests list shows one of the repository's docs pull
 * requests: `own` with Merge (`isProjectDocsPr`), `listed` as information only, without Merge (a
 * scaffold pull request that names no project while this project is the one on this install
 * linked to the repository, `soleLinked`: before, the list offered Merge on it), or null (not
 * listed: another project's, or with two projects linked here neither's).
 *
 * w8i-carried-minor (W8e-left-69, W8-join-3): `joined` for a together project's docs pull request
 * whose hidden mark names a project joined into it here (`joinedDocsProjectId`): the old
 * project's own docs pull request, still open on GitHub, listed as information only (merging it
 * would put the old project's marker over the other Forerunner's). Before, a together project
 * listed none of them, so the person's app showed them nowhere.
 */
export function docsPrListing(
  project: Pick<ProjectRow, "id" | "name" | "settings"> &
    Partial<Pick<ProjectRow, "summary_cache">>,
  pr: { head: { ref: string }; body: string; htmlUrl?: string },
  opts: { soleLinked?: boolean } = {},
): "own" | "listed" | "joined" | null {
  if (isProjectDocsPr(project, pr)) return "own";
  if (isTogether(project)) return joinedDocsProjectId(project, pr) ? "joined" : null;
  if (!opts.soleLinked || namesAProject(pr)) return null;
  return isScaffoldBranch(pr.head.ref) ? "listed" : null;
}

/**
 * W8e-left-69: the id of the project joined into `project` that a docs pull request's hidden mark
 * names (read strictly from the mark; the visible text of the body is never read), or null.
 */
export function joinedDocsProjectId(
  project: Pick<ProjectRow, "id" | "settings">,
  pr: { body: string },
): string | null {
  const marked = readForerunnerMarker(pr.body ?? "")?.project?.toLowerCase();
  if (!marked) return null;
  return (
    projectIdsOf(project)
      .slice(1)
      .find((id) => id.toLowerCase() === marked) ?? null
  );
}

/**
 * Whether an unmarked docs pull request (status, scaffold: an earlier version's) on `repo` is
 * `project`'s (W15-01, through the one index of d1109-onerepo-link, ADR 0106 amended): it is
 * the one project on this install using the repository, by the index's identity of a link
 * (every row counts, archived ones too: an unmarked pull request a removed project opened is not
 * another's to take; a project joined into it counts as it; one it took the repository over
 * from does not count), it is no together project (D9: the repository is the other Forerunner's
 * project too), and this computer's copy's marker (`copyMarker`, read as a file) names no other
 * project. Fails closed: an index that cannot be read owns nothing.
 *
 * L4i-left-2 (wave 8): read only to list such a pull request as information (`docsPrListing`;
 * the status writer that also read it went with the status pull request, w8-status-write); the
 * scaffold,
 * Try again, the take-over's rebuild and the Docs tab never take an unmarked pull request as
 * this project's by it (another Forerunner's project is never on this install, so every project
 * here was "the only one").
 */
export async function ownsUnmarkedDocs(
  store: Pick<StateStore, "project">,
  project: Pick<ProjectRow, "id" | "settings">,
  repo: RepoRef,
  copyMarker: string | null = null,
): Promise<boolean> {
  if (isTogether(project)) return false;
  const own = new Set([...projectIdsOf(project), ...(tookOverOf(project)?.projects ?? [])]);
  if (copyMarker) {
    const named = parseInstallMarker(copyMarker)?.project;
    if (named && !own.has(named.toLowerCase()) && !own.has(named)) return false;
  }
  let index: RepositoryIndex;
  try {
    index = await RepositoryIndex.read(store, { hosts: "any" });
  } catch {
    return false;
  }
  const users = index.usersOf(repo).filter((id) => !own.has(id) || id === project.id);
  return users.length === 1 && users[0] === project.id;
}

/** A doc of the set that is not on the default branch yet: the pull request it waits in. */
export interface DocInPullRequest {
  path: string;
  number: number;
  url: string;
}

export { projectWorkspaceDir, WORKSPACE_DIR } from "./project-folder.ts";

/** How many tasks each top section of `docs/status.md` lists from the project's state. */
export const STATUS_STATE_LIMIT = 15;

/**
 * What this computer's copy holds, kept in the clone's `.git` (never in the work): when it was
 * last brought to the default branch as the host has it, at which commit, and whether it has
 * its Local only folder (`tracked`: the repository already has files under `Local only/`;
 * `taken`: it started tracking some after the copy made the folder while the person's own files
 * are still in it, with `kept` naming those moved out of the repository's way).
 */
export const COPY_RECORD = "forerunner-copy.json";

export interface CopyRecord {
  updatedAt: string;
  head: string | null;
  localOnly: "folder" | "tracked" | "taken" | "none";
  /** The person's files renamed "(yours)" for the repository's, relative to the copy. */
  kept?: string[];
  /**
   * R-copystuck (leftovers7-merge2): the last refresh could not bring the copy to what is merged,
   * and why; absent once one did. `updatedAt` keeps the time of the last real update.
   */
  stopped?: CopyStopped;
}

/**
 * Why this computer's copy stopped following what is merged (R-copystuck): `changed`, a file the
 * person changed in the copy that a merge changes too; `in_the_way`, a file of theirs (untracked
 * or ignored) where a merge brings one; `other`, git refused for another reason (on Windows, a
 * path in another letter case). `files` are relative to the copy, with forward slashes.
 */
export interface CopyStopped {
  /**
   * U-110 (W8j-wf-wincopy): `names`, the default branch holds names this computer cannot hold
   * (on Windows: what?.md, a:b.txt, CON.txt, README.md beside readme.md); `files` are those names.
   */
  reason: "changed" | "in_the_way" | "other" | "names";
  files: string[];
}

/**
 * U-110: the record of a copy never made because the repository holds names this computer cannot
 * hold (`<worktreeRoot>/<project>.cannot-hold.json`, beside the copy's folder, which is not there).
 */
const CANNOT_HOLD_RECORD = ".cannot-hold.json";

/** What the Files tab says about a repository project's copy (`GET /projects/:id/files`). */
export interface CopyView {
  /** When the copy was last brought to what is merged on the host; null before the first time. */
  updatedAt: string | null;
  /** The Local only folder and its line; `folder` null with the sentence when there is none. */
  localOnly: { folder: string | null; line: string } | null;
  /**
   * R-copystuck: present while the copy cannot follow what is merged, with why and one line
   * for the person (`copyStoppedLine`); `updatedAt` is then the time of its last real update.
   */
  stopped?: CopyStopped & { line: string };
}

/** "a.md, b.md and 2 more" for the files of a line. */
function fileList(files: readonly string[]): string {
  const shown = files.slice(0, 3);
  const more = files.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  return shown.length <= 1
    ? (shown[0] ?? "")
    : `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}

/**
 * R-copystuck: the Files tab's line for a copy that stopped following what is merged: what is
 * in the way and what to do (design §5: one sentence, the files by name). Polish owns the words.
 */
export function copyStoppedLine(s: CopyStopped): string {
  const one = s.files.length === 1;
  const list = fileList(s.files);
  if (s.reason === "changed" && s.files.length)
    return `You changed ${list} in this copy, and a merge changed ${one ? "it" : "them"} too: move your change out of the way and the copy follows again.`;
  if (s.reason === "in_the_way" && s.files.length)
    return `${list} in this copy ${one ? "is" : "are"} in the way of ${one ? "a merged file" : "merged files"}: move ${one ? "it" : "them"} and the copy follows again.`;
  // U-110 (W8j-wf-wincopy): a merge brought names this computer cannot hold.
  if (s.reason === "names" && s.files.length)
    return `Windows cannot hold ${list}: rename ${one ? "it" : "them"} in the repository and the copy follows again. ${WINDOWS_REFUSES_SENTENCE}`;
  return "Git could not bring it to what is merged; it tries again at the next merge.";
}

/** Why git refused to put the copy on the default branch, from its words (R-copystuck). */
export function copyStoppedOf(error: unknown): CopyStopped {
  const text = errorMessage(error);
  const files = [
    ...new Set(
      text
        .split(/\r?\n/)
        .filter((l) => /^\t/.test(l))
        .map((l) => l.trim().replace(/\\/g, "/"))
        .filter(Boolean),
    ),
  ];
  if (/local changes to the following files would be overwritten/i.test(text))
    return { reason: "changed", files };
  if (/(untracked|ignored) working tree files would be (overwritten|removed)/i.test(text))
    return { reason: "in_the_way", files };
  return { reason: "other", files: [] };
}

/** The copy's record, or null before the first refresh (or when it cannot be read). */
export function readCopyRecord(dir: string): CopyRecord | null {
  try {
    const r = JSON.parse(readFileSync(join(dir, ".git", COPY_RECORD), "utf8")) as CopyRecord;
    return typeof r.updatedAt === "string" ? r : null;
  } catch {
    return null;
  }
}

/** Whether `abs` is a link (a Windows junction is one to `lstat`), dangling too. */
function linkAt(abs: string): boolean {
  try {
    return lstatSync(abs).isSymbolicLink();
  } catch {
    return false;
  }
}

/** The kept paths (relative to the copy) that are still there. */
function stillThere(dir: string, kept: readonly string[] | undefined): string[] {
  return (kept ?? []).filter((k) => existsSync(join(dir, ...k.split("/"))));
}

/**
 * A project's repository as `owner/name` from its first entry; null for a folder, in any system's
 * form, or none (`repositoryOfLink`, U-115).
 */
function repositoryOf(project: Pick<ProjectRow, "repos">): RepoRef | null {
  return repositoryOfLink(project.repos[0]);
}

/**
 * The copies a step works in now, in this process: one at a time per clone (`withCopy`). A
 * chain of promises per folder, so every caller runs in the order it asked.
 */
const copiesInUse = new Map<string, Promise<void>>();

async function inCopy<T>(dir: string, fn: () => Promise<T>): Promise<T> {
  const before = copiesInUse.get(dir) ?? Promise.resolve();
  let release: () => void = () => undefined;
  const mine = new Promise<void>((r) => {
    release = r;
  });
  const tail = before.then(() => mine);
  copiesInUse.set(dir, tail);
  await before;
  try {
    return await fn();
  } finally {
    release();
    if (copiesInUse.get(dir) === tail) copiesInUse.delete(dir);
  }
}

export interface ProjectRepoTarget {
  clone: string;
  repo: RepoRef;
  base: string;
}

export interface ProjectDocsDeps {
  store: StateStore;
  clock: Clock;
  host: GitHost;
  /** The project's first repository: clone URL, owner/name, default branch; null without one. */
  repoFor: (project: ProjectRow) => Promise<ProjectRepoTarget | null>;
  /** Clones for the docs commits live at `<worktreeRoot>/<project id>`. */
  worktreeRoot: string;
  /** Projects without a repository keep their docs under `<projectsRoot>/<project id>/workspace`. */
  projectsRoot: string;
  /** The person's token, or a function that reads it for each commit (U-082). */
  token?: GitTokenSource;
  identity?: { name: string; email: string };
}

/**
 * `owner/name`, or a clone URL (`https://host/owner/name[.git]`, `git@host:owner/name[.git]`),
 * as a repository reference; null when the text names no owner and name.
 */
export function parseRepoRef(text: string): RepoRef | null {
  const t = text.trim();
  if (!t) return null;
  const plain = /^([\w.-]+)\/([\w.-]+)$/.exec(t);
  if (plain?.[1] && plain[2]) return { owner: plain[1], name: plain[2].replace(/\.git$/, "") };
  const path = /^(?:[a-z][a-z0-9+.-]*:\/\/[^/]+\/|[\w.-]+@[\w.-]+:)(.+)$/i.exec(t)?.[1];
  if (!path) return null;
  const parts = path.replace(/\/+$/, "").split("/").filter(Boolean);
  const name = parts.at(-1)?.replace(/\.git$/, "");
  const owner = parts.at(-2);
  if (!owner || !name) return null;
  return { owner, name };
}

/**
 * The token for the docs clone, scoped to the repository's origin (ADR 0069, the rule the A.3
 * import applies). Moved to `@forerunner/capabilities` so every GitOps caller shares it;
 * re-exported here for existing importers.
 */
export { gitAuthFor };

export class ProjectDocs implements ProjectDocsPort {
  private readonly logger = log("project-docs");

  /**
   * The status issue's state for the guide (w8-status-write, D-W8-44): the status board sets it
   * at compose (`StatusBoard.guideState`); unset, the guide reads the Settings switch alone.
   */
  statusIssueState: ((project: Pick<ProjectRow, "settings">) => StatusIssueState) | undefined;

  constructor(private readonly deps: ProjectDocsDeps) {}

  /** `<projectsRoot>/<project id>/workspace`: the doc set of a project without a repository. */
  workspaceDir(projectId: string): string {
    return projectWorkspaceDir(this.deps.projectsRoot, projectId);
  }

  /** The folder a project without a repository is worked on in: the person's own, else ours. */
  folderOf(project: Pick<ProjectRow, "id" | "repos">): string {
    return projectFolderOf(this.deps.projectsRoot, project);
  }

  /** `<projectsRoot>/<project id>/app-status`: a repository project's status in the app (C-57). */
  statusInAppDir(projectId: string): string {
    return join(this.deps.projectsRoot, safeSegment(projectId, "project"), STATUS_IN_APP_DIR);
  }

  /**
   * Where the Docs tab reads `docs/status.md` first (C-57, w8-status-write): the app's copy of a
   * repository project's status, once a session wrote it; null otherwise (a project's folder).
   * GitHub's copy of the status is the status issue, never a file in the repository.
   */
  statusDocRoot(project: ProjectRow): string | null {
    if (!repositoryOf(project) && !linkedFolderOf(project)) return null;
    const dir = this.statusInAppDir(project.id);
    return existsSync(join(dir, fromPosix(STATUS_DOC))) ? dir : null;
  }

  /**
   * Where the chat's docs search reads a project's doc set (spec J.1, ADR 0061), in order,
   * without cloning or fetching anything: a local folder the project is linked to (an absolute
   * `repos[0]`, spec A.4: the human's own docs), this install's docs clone of its repository
   * (`<worktreeRoot>/<project id>`, kept by the scaffold and the status updates), and the
   * data-dir workspace, where G.5 writes the set of a project without a host repository, a
   * linked folder's project included (`repositoryOfLink` is null for a folder, U-115; review
   * finding 4).
   * Only the roots that exist; empty when none does yet. The search lets the first root win
   * on the same repo-relative path.
   */
  docsDirsFor(project: ProjectRow): string[] {
    const out: string[] = [];
    const linked = project.repos[0]?.trim();
    if (linked && isAbsolute(linked) && existsSync(linked)) out.push(linked);
    const clone = join(this.deps.worktreeRoot, safeSegment(project.id, "project"));
    if (existsSync(join(clone, ".git"))) out.push(clone);
    const workspace = this.workspaceDir(project.id);
    if (existsSync(workspace)) out.push(workspace);
    return out;
  }

  /** `<worktreeRoot>/<project id>`: this computer's copy of a repository project. */
  copyDir(projectId: string): string {
    return join(this.deps.worktreeRoot, safeSegment(projectId, "project"));
  }

  /** U-110: where a copy never made for names this computer cannot hold is recorded. */
  private cannotHoldPath(projectId: string): string {
    return `${this.copyDir(projectId)}${CANNOT_HOLD_RECORD}`;
  }

  /**
   * The copy's first clone. U-110 (W8j-wf-wincopy): a repository with names this computer cannot
   * hold leaves no copy (`GitOps.clone` removes the folder); the names are recorded beside it,
   * for the Files tab, until a clone succeeds.
   */
  private async cloneCopy(git: GitOps, projectId: string, url: string): Promise<void> {
    try {
      await git.clone(url);
    } catch (e) {
      const names = cannotHoldOf(e);
      if (names) writeFileSync(this.cannotHoldPath(projectId), JSON.stringify(names), "utf8");
      throw e;
    }
    rmSync(this.cannotHoldPath(projectId), { force: true });
  }

  /** U-110: the names that kept the project's copy from being made, or null. */
  private cannotHoldNames(projectId: string): string[] | null {
    try {
      const r = JSON.parse(readFileSync(this.cannotHoldPath(projectId), "utf8")) as unknown;
      const names = Array.isArray(r) ? r.filter((n): n is string => typeof n === "string") : [];
      return names.length ? names : null;
    } catch {
      return null;
    }
  }

  /**
   * The install marker this computer's copy of the repository holds (`.forerunner/project.json`
   * on the default branch as last refreshed), read as a file, or null (d1109-onerepo-link).
   */
  copyMarker(projectId: string): string | null {
    try {
      return readFileSync(join(this.copyDir(projectId), fromPosix(INSTALL_MARKER_FILE)), "utf8");
    } catch {
      return null;
    }
  }

  /**
   * Run `fn` with the project's copy to itself (one lock per copy): the refresh, every docs
   * write and 'merged-actions''s preview of a pull request go through it, so git never runs
   * twice at once in the clone. Waits for the step before it; a failing step frees it too.
   */
  withCopy<T>(projectId: string, fn: (dir: string) => Promise<T>): Promise<T> {
    const dir = this.copyDir(projectId);
    return inCopy(dir, () => fn(dir));
  }

  /**
   * What the Files tab says about a repository project's copy: when it was last brought to what
   * is merged, and its Local only folder. Null for a project without a repository. Reads only
   * the clone's record and folders (no git, no network).
   */
  copyView(project: ProjectRow): CopyView | null {
    const repo = repositoryOf(project);
    if (!repo) return null;
    const dir = this.copyDir(project.id);
    // U-110 (W8j-wf-wincopy): no copy, because the repository holds names this computer cannot
    // hold: the Files tab says so, with the names, instead of an empty copy.
    const refused = existsSync(join(dir, ".git")) ? null : this.cannotHoldNames(project.id);
    if (refused)
      return {
        updatedAt: null,
        localOnly: null,
        stopped: {
          reason: "names",
          files: refused,
          line: cannotHoldSentence(refused, `${repo.owner}/${repo.name}`),
        },
      };
    const record = readCopyRecord(dir);
    const folder = this.localOnlyFolder(project);
    return {
      updatedAt: record?.updatedAt ?? null,
      localOnly: folder
        ? { folder, line: LOCAL_ONLY_LINE }
        : record?.localOnly === "tracked"
          ? { folder: null, line: LOCAL_ONLY_TRACKED_LINE }
          : record?.localOnly === "taken"
            ? {
                folder: null,
                // True now: the kept files still there, named inside the folder (the
                // repository's name for it, in whatever capitals, U-113).
                line: localOnlyTakenLine(
                  stillThere(dir, record.kept).map((k) => {
                    const slash = k.indexOf("/");
                    return slash > 0 && sameFolderName(k.slice(0, slash), LOCAL_ONLY_DIR)
                      ? k.slice(slash + 1)
                      : k;
                  }),
                ),
              }
            : record?.localOnly === "folder" && linkAt(join(dir, LOCAL_ONLY_DIR))
              ? // U-113 (review of 8d3b8014): a link in the folder's place is no run's folder.
                { folder: null, line: LOCAL_ONLY_LINKED_LINE }
              : null,
      // R-copystuck: the copy stopped following what is merged, and why.
      ...(record?.stopped
        ? { stopped: { ...record.stopped, line: copyStoppedLine(record.stopped) } }
        : {}),
    };
  }

  /**
   * The project's Local only folder in its copy (`<copy>/Local only`), which each task's run
   * gets in its worktree; null for a project without a repository, before the copy exists, for
   * a repository that already tracks a folder of that name (in any capitals), and when
   * `<copy>/Local only` is not a folder of its own (`plainFolder`: a link, a junction, or on a
   * disk that folds capitals a folder of another name; U-113, review of 8d3b8014: the check
   * followed a link there, and each run's files were copied back where it points).
   */
  localOnlyFolder(project: Pick<ProjectRow, "id" | "repos">): string | null {
    if (!repositoryOf(project)) return null;
    const dir = this.copyDir(project.id);
    if (readCopyRecord(dir)?.localOnly !== "folder") return null;
    const folder = join(dir, LOCAL_ONLY_DIR);
    return plainFolder(folder) ? folder : null;
  }

  /** `<worktreeRoot>/previews/<project id>`: where a project's pull request preview lives. */
  previewRoot(projectId: string): string {
    return join(this.deps.worktreeRoot, PREVIEWS_DIR, safeSegment(projectId, "project"));
  }

  /**
   * The project's pull request preview on this computer now (`pr-<n>` under `previewRoot`, with
   * its record `preview.json`), or null. Reads the folder only (no git): true while it is there.
   */
  previewOf(
    projectId: string,
  ): { number: number; folder: string; combined: boolean; base: string } | null {
    const root = this.previewRoot(projectId);
    let record: { number?: unknown; combined?: unknown; base?: unknown };
    try {
      record = JSON.parse(readFileSync(join(root, PREVIEW_RECORD), "utf8")) as typeof record;
    } catch {
      return null;
    }
    if (typeof record.number !== "number" || !Number.isInteger(record.number)) return null;
    const folder = join(root, `pr-${record.number}`);
    if (!existsSync(join(folder, ".git"))) return null;
    return {
      number: record.number,
      folder,
      combined: record.combined !== false,
      base: typeof record.base === "string" ? record.base : "main",
    };
  }

  /**
   * "Open this version" on a pull request that waits to be merged (merged-actions, the owner's
   * decision of 2026-11-02, "pr_preview"): the pull request's files on this computer to try
   * before merging. Under the copy's lock (`withCopy`), the copy is fetched and the pull
   * request's head checked out into a folder beside it (`previewRoot`/`pr-<n>`, a second working
   * folder of the copy's clone with no branch: `git worktree add --detach`), replacing any earlier
   * preview of the project. When the default branch moved past what the pull request started
   * from, it is merged in there (never pushed), so the folder holds what merging would give;
   * when the two do not merge cleanly the folder keeps the pull request's own version and
   * `combined` is false. Nothing runs there, and the project's Local only folder is not copied
   * into it. Dropped when the pull request is merged or closed (`dropPreview`).
   */
  async previewPullRequest(
    project: ProjectRow,
    pr: { number: number; headRef: string; headSha: string },
  ): Promise<{ folder: string; number: number; combined: boolean; base: string }> {
    const target = await this.deps.repoFor(project);
    if (!target)
      throw new ForerunnerError("not_found", "This project has no repository to preview.");
    if (!existsSync(join(this.copyDir(project.id), ".git"))) await this.refreshCopy(project);
    return this.withCopy(project.id, async (dir) => {
      const auth = gitAuthFor(await resolveGitToken(this.deps.token), target.clone);
      const git = this.gitOf(dir, auth);
      await git.fetch();
      // The preview reads the copy's config: our line endings there too (R-copystuck).
      await this.pinLineEndings(git);
      if (!(await git.hasRef(pr.headSha))) await git.fetchRef(`refs/pull/${pr.number}/head`);
      if (!(await git.hasRef(pr.headSha)))
        throw new ForerunnerError(
          "not_found",
          `#${pr.number}'s version is not on GitHub any more: open it on GitHub.`,
        );
      await this.removePreviews(git, project.id);
      const root = this.previewRoot(project.id);
      mkdirSync(root, { recursive: true });
      const folder = join(root, `pr-${pr.number}`);
      await git.worktreeAdd(folder, pr.headSha);
      let combined = true;
      const base = `origin/${target.base}`;
      if ((await git.hasRef(base)) && !(await git.isAncestor(base, pr.headSha))) {
        const there = new GitOps({
          cwd: folder,
          untranslated: true,
          identity: this.deps.identity ?? WORKSPACE_IDENTITY,
        });
        const merged = await there.mergeFrom(
          base,
          `Preview of #${pr.number} merged with ${target.base}`,
          { noFastForward: true },
        );
        combined = merged.ok;
      }
      writeFileSync(
        join(root, PREVIEW_RECORD),
        `${JSON.stringify({ number: pr.number, combined, base: target.base, sha: pr.headSha })}\n`,
        "utf8",
      );
      this.logger.info("pull request preview", { projectId: project.id, pr: pr.number, combined });
      return { folder, number: pr.number, combined, base: target.base };
    });
  }

  /**
   * Removes the project's pull request preview (whichever it is, or only when it is of
   * `number`): the pull request was merged or closed. Under the copy's lock. True when one went.
   */
  async dropPreview(projectId: string, number?: number): Promise<boolean> {
    const now = this.previewOf(projectId);
    if (!now || (number !== undefined && now.number !== number)) return false;
    return this.withCopy(projectId, async (dir) => {
      if (existsSync(join(dir, ".git")))
        await this.removePreviews(this.gitOf(dir, undefined), projectId);
      rmSync(this.previewRoot(projectId), { recursive: true, force: true });
      this.logger.info("pull request preview removed", { projectId, pr: now.number });
      return true;
    });
  }

  /** Every preview folder of the project, removed from the copy's clone (inside `withCopy`). */
  private async removePreviews(git: GitOps, projectId: string): Promise<void> {
    const root = this.previewRoot(projectId);
    let names: string[] = [];
    try {
      names = readdirSync(root);
    } catch {
      return;
    }
    for (const name of names) if (/^pr-\d+$/.test(name)) await git.worktreeRemove(join(root, name));
    rmSync(join(root, PREVIEW_RECORD), { force: true });
  }

  /**
   * This computer's copy of the repository brought to what is merged (`<worktreeRoot>/<project
   * id>`, the docs clone that `docsDirsFor` reads for the Docs and Files tabs and the chat's docs
   * search): cloned when it is missing, fetched, and put on the default branch as the host has
   * it, with its Local only folder. Called after every merge (the app's, or one the watcher saw
   * as the default branch's new head: `head`), at the end of a session, when a repository is
   * linked and after the intake wrote its docs. Under the copy's lock, so it waits for a docs
   * write. With `head`, a copy already at that commit and on the default branch is not fetched
   * again (the watcher reads the head every poll); it is recorded as checked. Nothing is pushed;
   * an empty repository is left as cloned, with no default branch to read yet.
   */
  async refreshCopy(
    project: ProjectRow,
    opts: { head?: string; base?: string } = {},
  ): Promise<{ refreshed: boolean }> {
    // The watcher's read names the head and its branch: a copy already there needs no call to
    // the host at all (it reads the head every poll, for every repository project).
    const { head, base } = opts;
    if (
      head &&
      base &&
      repositoryOf(project) &&
      existsSync(join(this.copyDir(project.id), ".git"))
    ) {
      const there = await this.withCopy(project.id, async (dir) => {
        const git = this.gitOf(dir, undefined);
        const at = await git.resolveRef("HEAD").catch(() => null);
        const on = await git.currentBranch().catch(() => "");
        if (at !== head || on !== base) return false;
        await this.settle(git, dir, { base }, { checkout: false });
        return true;
      });
      if (there) return { refreshed: false };
    }
    const target = await this.deps.repoFor(project);
    if (!target) return { refreshed: false };
    return this.withCopy(project.id, async (dir) => {
      const auth = gitAuthFor(await resolveGitToken(this.deps.token), target.clone);
      const git = this.gitOf(dir, auth);
      if (head && existsSync(join(dir, ".git"))) {
        const at = await git.resolveRef("HEAD").catch(() => null);
        const on = await git.currentBranch().catch(() => "");
        if (at === head && on === target.base) {
          await this.settle(git, dir, target, { checkout: false });
          return { refreshed: false };
        }
      }
      mkdirSync(this.deps.worktreeRoot, { recursive: true });
      if (existsSync(join(dir, ".git"))) await git.fetch();
      else await this.cloneCopy(git, project.id, target.clone);
      await this.settle(git, dir, target, { checkout: true });
      return { refreshed: true };
    });
  }

  async scaffoldProject(project: ProjectRow): Promise<DocsScaffoldOutcome> {
    const info = { name: project.name, goal: project.goal, repos: project.repos };
    let outcome: DocsScaffoldOutcome;
    let guideKey: string | null = null;
    // D9 (d1109-onerepo-link): a project worked on together with another Forerunner writes
    // nothing to the repository by itself (no marker, no doc set, no pull request): its docs and
    // marker are the other Forerunner's. Only this computer's copy is brought along (nothing
    // pushed), so the Docs and Files tabs read the repository.
    if (isTogether(project)) {
      try {
        await this.refreshCopy(project);
      } catch (e) {
        this.logger.warn("this computer's copy of the repository not made", {
          projectId: project.id,
          error: errorMessage(e),
        });
      }
      const together: DocsScaffoldOutcome = {
        location: "repo",
        prUrl: null,
        created: [],
        existing: [],
        together: true,
      };
      await this.record(project, { ...together, scaffolded_at: this.deps.clock.nowIso() });
      return together;
    }
    try {
      const target = await this.deps.repoFor(project);
      const own = target ? null : linkedFolderOf(project);
      if (own) {
        // W1 (ADR 0127): the person's own folder gets no template document, guide or marker.
        outcome = { location: "data_dir", dir: own, created: [], existing: [] };
      } else if (!target) {
        const dir = this.workspaceDir(project.id);
        mkdirSync(dir, { recursive: true });
        // W8-guide-1: a project kept in a folder gets its guide too (no GitHub part).
        const res = await scaffoldDocs(dir, {
          ...info,
          guide: guideFactsOf(project, {
            statusIssue: this.statusIssueState,
            dir,
            defaultBranch: null,
          }),
        });
        const marker = await this.mark(project, dir);
        outcome = {
          location: "data_dir",
          dir,
          created: res.created,
          existing: res.existing,
          marker,
        };
      } else {
        // The copy to itself (merged-copy): a refresh or another docs write waits.
        outcome = await this.withCopy(project.id, async () => {
          const out = await this.scaffoldInCopy(project, target);
          // W8-guide-1: the facts the guide went out with, so the session end finds it current.
          if (!out.stopped) guideKey = this.guideKeyIn(project, target.base);
          return out;
        });
      }
    } catch (e) {
      // Project creation never fails on the docs: the gap is recorded on the project and
      // the critic's drift check reports the missing docs at the first review.
      const error = errorMessage(e);
      this.logger.warn("doc scaffold failed", { projectId: project.id, error });
      await this.record(project, { error, failed_at: this.deps.clock.nowIso() });
      throw e;
    }
    await this.record(project, {
      location: outcome.location,
      ...(outcome.branch ? { branch: outcome.branch } : {}),
      ...(outcome.prUrl !== undefined ? { pr_url: outcome.prUrl } : {}),
      ...(outcome.dir ? { dir: outcome.dir } : {}),
      created: outcome.created,
      existing: outcome.existing,
      ...(outcome.marker ? { marker: outcome.marker } : {}),
      ...(outcome.firstCommit ? { first_commit: true } : {}),
      ...(guideKey ? { guide_key: guideKey } : {}),
      // W8a-left-22: the guide (in the doc set) could not go out; the Overview's line.
      ...(outcome.stopped === "branches_taken" ? { guide_stopped: "branches_taken" } : {}),
      scaffolded_at: this.deps.clock.nowIso(),
    });
    this.logger.info("standard docs scaffolded", {
      projectId: project.id,
      location: outcome.location,
      created: outcome.created.length,
      prUrl: outcome.prUrl ?? null,
      firstCommit: outcome.firstCommit ?? false,
    });
    return outcome;
  }

  /**
   * The scaffold of a repository project, in its copy (under the copy's lock). L4-github-102
   * (D-L4-24): the branch is one the project owns (`scaffoldBranchFor`); without an open
   * scaffold pull request of this project it starts from the default branch, and a branch of
   * this project's that is on GitHub already (a merged or closed pull request's) is replaced
   * with a lease, as `fr/status` is. A take-over while this project's own scaffold pull request
   * is open rebuilds that branch on the default branch (C4L-2). The copy goes back to the default
   * branch afterwards, also when a step failed.
   */
  private async scaffoldInCopy(
    project: ProjectRow,
    target: ProjectRepoTarget,
  ): Promise<DocsScaffoldOutcome> {
    // W15-01, L4i-left-2: an open scaffold PR that is not this project's (another project's, or
    // one that names no project and whose branch's marker does not name this one) is never
    // written to or commented on. The branch's marker is read from GitHub's copy of the branch
    // once the copy is fetched (`scaffoldBranchFor`), before `checkout` asks.
    const branchMarkers = new Map<string, string | null>();
    // W8a-left-27: the default branch's marker, read once the copy is fetched: a branch marker
    // that only repeats it proves nothing.
    const defaultMarker: { project: string | null } = { project: null };
    const ours = (pr: PullRequestInfo) =>
      isProjectDocsPr(project, pr, {
        branchMarker: branchMarkers.get(pr.head.ref) ?? null,
        defaultMarker: defaultMarker.project,
      });
    const out = await this.checkout(
      project,
      target,
      (git) => this.scaffoldBranchFor(project, target, git, ours, branchMarkers, defaultMarker),
      { ours, fresh: async (open) => !open },
    );
    const { git, dir } = out;
    let outcome: DocsScaffoldOutcome;
    try {
      outcome = await this.scaffoldOnBranch(project, target, out);
    } catch (e) {
      await this.settle(git, dir, target).catch((err: unknown) =>
        this.logger.warn("this computer's copy was not put back on the default branch", {
          projectId: project.id,
          error: errorMessage(err),
        }),
      );
      throw e;
    }
    await this.settle(git, dir, target);
    return outcome;
  }

  /**
   * The branch the scaffold writes on (D-L4-24), or null when every candidate is someone else's:
   * the one of `scaffoldBranchesOf` that holds this project's open scaffold pull request (an
   * unmarked one counts only by W8a-left-27's rule, `branchMarkerNames`), else the first that is
   * not on GitHub or is this project's own (its marker names the project, no pull request open
   * on it). W8a-left-22: a branch with an open pull request that is not
   * this project's, `fr/docs-scaffold` too, is passed over like any other taken branch, so a
   * fact change still gives this project its one docs pull request on its own branch; nothing
   * is pushed to or commented on the other pull request (W15-01). Before, `fr/docs-scaffold`
   * with another's open pull request was returned as it was, the scaffold stopped there and
   * every session's end tried again and stopped again.
   */
  private async scaffoldBranchFor(
    project: ProjectRow,
    target: ProjectRepoTarget,
    git: GitOps,
    ours: (pr: PullRequestInfo) => boolean,
    branchMarkers: Map<string, string | null>,
    defaultMarker: { project: string | null } = { project: null },
  ): Promise<string | null> {
    const ids = projectIdsOf(project).map((id) => id.toLowerCase());
    defaultMarker.project =
      parseInstallMarker(
        (await git.fileAt(`origin/${target.base}`, INSTALL_MARKER_FILE).catch(() => null)) ?? "",
      )?.project ?? null;
    const seen: { branch: string; open: PullRequestInfo[]; marker: string | null; on: boolean }[] =
      [];
    for (const branch of scaffoldBranchesOf(project)) {
      const open = await this.deps.host.listPullRequests(target.repo, {
        state: "open",
        head: branch,
      });
      // L4i-left-2: the branch's own marker, the evidence for an open pull request that names
      // no project (read before `ours` is asked about it).
      const on = await git.hasRef(`origin/${branch}`);
      const marker = on
        ? (parseInstallMarker((await git.fileAt(`origin/${branch}`, INSTALL_MARKER_FILE)) ?? "")
            ?.project ?? null)
        : null;
      branchMarkers.set(branch, marker);
      seen.push({ branch, open, marker, on });
    }
    // This project's own open scaffold pull request first, wherever it is: a branch freed
    // earlier in the list never gets a second one (W8-guide-1: one docs pull request).
    const mine = seen.find((s) => s.open.length > 0 && s.open.every(ours));
    if (mine) return mine.branch;
    for (const { branch, open, marker, on } of seen) {
      if (open.length) {
        this.logger.info("a scaffold branch holds a pull request that is not this project's", {
          projectId: project.id,
          branch,
        });
        continue;
      }
      if (!on) return branch;
      // A branch with no open pull request whose marker names the project is its own (a merged
      // or closed scaffold pull request's, D-L4-24): replaced from the default branch with a
      // lease. Its marker may repeat the default branch's (this project's own merged docs put it
      // there), so the W8a-left-27 rule is the pull requests' (`ours`), not this one's.
      if (marker && ids.includes(marker.toLowerCase())) return branch;
      this.logger.info("a scaffold branch on the repository is not this project's: left as it is", {
        projectId: project.id,
        branch,
      });
    }
    return null;
  }

  /**
   * The scaffold's write on the branch `checkout` gave (the copy's lock is held). `rebuild`
   * (F18, U-107 round 3: `rebuildScaffoldPr`): the copy is on the default branch with the open
   * pull request's branch name, and the write replaces that branch, said in one comment, its
   * description made true again (round 4). Round 4: the force-push's lease is the commit
   * Forerunner recorded (`rebuild.lease`), so a commit anyone pushed since makes it fail; and the
   * commit pushed is recorded as Forerunner's only when the branch was made fresh from the default
   * branch or GitHub's head of it was still Forerunner's (`docsPushCovers`), else the record is
   * dropped: an update on top of a person's commit never makes that commit Forerunner's.
   */
  private async scaffoldOnBranch(
    project: ProjectRow,
    target: ProjectRepoTarget,
    out: Awaited<ReturnType<ProjectDocs["checkout"]>>,
    opts: { rebuild?: { lease: string } } = {},
  ): Promise<DocsScaffoldOutcome> {
    const info = { name: project.name, goal: project.goal, repos: project.repos };
    const { git, dir, existingPr, first, foreign, branch } = out;
    if (!branch) {
      this.logger.info(
        "standard docs not scaffolded: every scaffold branch on the repository is another's",
        { projectId: project.id },
      );
      return {
        location: "repo",
        prUrl: null,
        created: [],
        existing: [],
        stopped: "branches_taken",
      };
    }
    if (foreign) {
      this.logger.info(
        "standard docs not scaffolded: a docs pull request that is not this project's is open",
        {
          projectId: project.id,
          branch,
          prUrl: foreign.htmlUrl,
        },
      );
      return {
        location: "repo",
        branch,
        prUrl: null,
        created: [],
        existing: [],
        stopped: "pull_request_open",
      };
    }
    if (first) {
      // An empty repository: the set went in as its first commit on the default branch.
      return {
        location: "repo",
        branch: target.base,
        prUrl: null,
        created: first.created,
        existing: [],
        ...(first.marker ? { marker: first.marker } : {}),
        firstCommit: true,
      };
    }
    const remote = await git.hasRef(`origin/${branch}`);
    // F18 (U-107, round 4): GitHub's head of the branch as just fetched, before anything is
    // written on it, for `docsPushCovers` below.
    const hostHead = remote ? await git.resolveRef(`origin/${branch}`) : null;
    // C4L-2: a take-over while this project's own scaffold pull request is open. The branch is
    // rebuilt on the default branch with the files it added (a person's edits on it included),
    // so the pull request's only change to the marker is the replaced one, and it merges.
    const takeOver =
      !opts.rebuild && existingPr
        ? await this.rebuildForTakeOver(project, target, git, dir, branch)
        : null;
    const rebuilt = opts.rebuild ? true : takeOver !== null;
    // W8a-left-20: Forerunner's part of the guide as the branch had it, so the words below say
    // what changed in it.
    const guideBefore = readGuidePart(dir);
    // W8-guide-1: the guide rendered from its facts (this copy's checks, the default branch).
    // F18 (U-107): a standard doc an open task writes on its own branch (made from the default
    // branch) is left to that task, as in the plan's docs pull request: adding it here too (the
    // guide refresh at a session's end comes here once the plan's docs are merged) would make
    // the two add the same file, and whichever merged second would conflict.
    const tasksWrite = await docsOpenTasksWrite(this.deps.store, project.id);
    // F18 (U-107, round 2): nor a doc the default branch already has. An open docs pull
    // request's branch is older than the default branch; a doc merged there since (the tests
    // task's docs/testing.md) is missing here, and its template would make this pull request add
    // a file main has: it would conflict. On a branch just made from the default branch this
    // finds nothing.
    const onBase: string[] = [];
    for (const doc of STANDARD_DOCS) {
      const rel = docFile(doc);
      if (existsSync(join(dir, fromPosix(rel)))) continue;
      if ((await git.fileAt(`origin/${target.base}`, rel)) !== null) onBase.push(rel);
    }
    const res = await scaffoldDocs(
      dir,
      {
        ...info,
        guide: guideFactsOf(project, {
          statusIssue: this.statusIssueState,
          dir,
          defaultBranch: target.base,
        }),
      },
      { skip: [...tasksWrite, ...onBase] },
    );
    // Said on the pull request as the plan's says it: a missing doc left to a task (one the
    // default branch has already is not left to anyone).
    const left = tasksWrite.filter(
      (rel) => !onBase.includes(rel) && !existsSync(join(dir, fromPosix(rel))),
    );
    const marker = await this.mark(project, dir);
    const written = [
      ...res.created,
      ...(res.updated ?? []),
      ...(marker.status === "created" || marker.status === "replaced" ? [marker.path] : []),
    ];
    // W8-guide-2: Forerunner's untouched status template, taken out (said in the words below).
    const removed = res.removed ?? [];
    // An open scaffold PR is this project's here (`foreign` above, W15-01): its docs PR.
    let prUrl = existingPr ? existingPr.htmlUrl : null;
    if (written.length || removed.length) {
      const name = guideNameOf(project.name);
      const markerNote =
        marker.status === "created"
          ? `\n\n\`${marker.path}\` marks the repository as a Forerunner project's; any install that links it reads it.`
          : marker.status === "replaced"
            ? `\n\n${tookOverLine(marker.was.name, name)}`
            : "";
      // W8a-left-20: the words say what this pull request does (the missing docs from templates,
      // or the repository guide brought up to date with what changed in it), never the first
      // scaffold's words for a refresh, and no internal spec names on GitHub.
      const words = docsChangeWords({
        name,
        res,
        written,
        removed,
        markerPath:
          marker.status === "created" || marker.status === "replaced" ? marker.path : null,
        guideChanges: guideChangedLines(guideBefore, readGuidePart(dir)),
      });
      // Review of c0f4b8ab: what a hostile tree kept out (a path of the branch, a doc or the
      // marker behind a link) is named, so the pull request never looks complete when it is not.
      const notWritten = [
        ...(takeOver ?? []),
        ...(res.notWritten ?? []),
        ...(marker.status === "linked" ? [marker.path] : []),
      ];
      const notes = `${markerNote}${guideWords(res, removed)}${
        left.length ? `\n\nLeft to the tasks that write them: ${left.join(", ")}` : ""
      }${notWritten.length ? `\n\n${notWrittenSentence(notWritten)}` : ""}`;
      const commit = await git.commitAll(`${words.title}\n\n${words.list}`);
      // D-L4-24: a branch this project owns that GitHub already has (a merged or closed pull
      // request's, or the open one rebuilt) is replaced with a lease on the head just fetched;
      // never the default branch (GitOps refuses), never a branch of another's. F18 round 4: a
      // rebuild's lease is the commit Forerunner recorded, not whatever the fetch found.
      await git.push(branch, {
        force: remote && (rebuilt || !existingPr),
        defaultBranch: target.base,
        ...(opts.rebuild ? { lease: opts.rebuild.lease } : {}),
      });
      // F18 (U-107, rounds 3 and 4): the head this push left is Forerunner's own (`ownDocsHead`)
      // only when its work is the whole branch: made fresh from the default branch (no open pull
      // request: `checkout` started it there; a rebuild), or GitHub's head was still Forerunner's
      // recorded one. Otherwise the record goes: that pull request is the person's too.
      const now = (await this.deps.store.project.get(project.id)) ?? project;
      const covers = docsPushCovers(now, branch, {
        fresh: !existingPr || !!opts.rebuild,
        hostHead,
      });
      await recordDocsHead(this.deps.store, project.id, branch, covers ? commit.sha : null);
      // The project it is for in the hidden mark (W15-01, W15-08), never as visible text.
      const body = `${words.body}${notes}\n\nExisting files were left as they are${res.existing.length ? ` (${res.existing.join(", ")})` : ""}. Opened by Forerunner.\n\n${docsPrMarker(project)}`;
      if (existingPr) {
        // F18 round 4: a rebuilt pull request's description lists what it carries now.
        if (opts.rebuild)
          await this.deps.host.updatePullRequest(target.repo, existingPr.number, { body });
        await this.deps.host.commentOnPullRequest(
          target.repo,
          existingPr.number,
          rebuilt
            ? `Rebuilt on ${target.base} for "${name}":\n${words.list}${notes}`
            : `${words.comment}${notes}`,
        );
      } else {
        const pr = await this.deps.host.createPullRequest(target.repo, {
          title: words.title,
          body,
          head: branch,
          base: target.base,
        });
        prUrl = pr.htmlUrl;
      }
    }
    return {
      location: "repo",
      branch,
      prUrl,
      created: res.created,
      existing: res.existing,
      ...(res.updated?.length ? { updated: res.updated } : {}),
      ...(removed.length ? { removed } : {}),
      marker,
    };
  }

  /**
   * C4L-2 (ADR 0117 amended 2026-11-23): when this project took the repository over and its own
   * open scaffold pull request still carries the marker it took over, the copy is put on the
   * default branch with the files that branch added (the marker left as the default branch has
   * it), so `mark()` replaces exactly that marker and the push replaces the branch with a lease.
   * Null when there is nothing to rebuild; else the branch's files left out (review of
   * c0f4b8ab): anyone who can push to the branch writes its tree, and a path with a ".." or
   * ".git" name, or one a link of the default branch's would carry elsewhere, is never written
   * (`writableTreePath`), so no branch writes a file outside the copy or into its git.
   */
  private async rebuildForTakeOver(
    project: ProjectRow,
    target: ProjectRepoTarget,
    git: GitOps,
    dir: string,
    branch: string,
  ): Promise<string[] | null> {
    const took = (tookOverOf(project)?.projects ?? []).map((id) => id.toLowerCase());
    if (!took.length) return null;
    const onBranch = parseInstallMarker(
      (await git.fileAt(`origin/${branch}`, INSTALL_MARKER_FILE)) ?? "",
    );
    if (!onBranch || !took.includes(onBranch.project.toLowerCase())) return null;
    const base = `origin/${target.base}`;
    // L4i-left-14: a file the default branch changed after the branch left it (another
    // Forerunner's merged docs, D9) keeps the default branch's version; only what the branch
    // alone changed is carried over. Before, the branch's copy replaced main's newer one.
    const forkedAt = await git.mergeBase(base, `origin/${branch}`);
    const added = new Map<string, string>();
    const keptMain: string[] = [];
    for (const file of await git.changedFiles(base, `origin/${branch}`)) {
      if (file === INSTALL_MARKER_FILE) continue;
      const text = await git.fileAt(`origin/${branch}`, file);
      if (text === null) continue;
      if (forkedAt) {
        const was = await git.fileAt(forkedAt, file);
        const now = await git.fileAt(base, file);
        if (now !== null && now !== was && now !== text) {
          keptMain.push(file);
          continue;
        }
      }
      added.set(file, text);
    }
    await this.switchCopy(git, dir, branch, base);
    const notWritten: string[] = [];
    for (const [file, text] of added) {
      // Checked on the copy as the default branch left it: its links are on disk now.
      const abs = writableTreePath(dir, file);
      if (!abs) {
        notWritten.push(file);
        continue;
      }
      mkdirSync(join(abs, ".."), { recursive: true });
      writeFileSync(abs, text, "utf8");
    }
    this.logger.info("scaffold branch rebuilt on the default branch for a take-over", {
      projectId: project.id,
      branch,
      files: added.size - notWritten.length,
      keptFromDefaultBranch: keptMain,
      ...(notWritten.length ? { notWritten } : {}),
    });
    return notWritten;
  }

  /**
   * F18 (U-107, round 3): this project's open scaffold docs pull request built again on the
   * default branch as it is now, as a new one would be (the standard docs it lacks, none the
   * default branch has, none an open task writes; the guide; the marker), its branch replaced
   * with a lease and one comment saying so ("Rebuilt on main ..."). With nothing left to add the
   * pull request is closed with one comment. The caller has checked that the head is still
   * Forerunner's own last push (`ownDocsHead`): nobody else's commit is ever dropped.
   */
  async rebuildScaffoldPr(
    project: ProjectRow,
    pr: PullRequestInfo,
    words: { left?: readonly string[] } = {},
  ): Promise<DocsRebuild> {
    const target = await this.deps.repoFor(project);
    if (!target || !isScaffoldBranch(pr.head.ref)) return "stopped";
    // F18 round 4: the force-push's lease, the commit Forerunner recorded (and the caller saw).
    const lease = docsHeadOf(
      (await this.deps.store.project.get(project.id)) ?? project,
      pr.head.ref,
    );
    if (!lease || lease !== pr.head.sha) return "stopped";
    return this.withCopy(project.id, async () => {
      const out = await this.checkout(project, target, pr.head.ref, {
        ours: (p) => p.number === pr.number,
        fresh: async () => true,
      });
      const { git, dir } = out;
      try {
        if (out.foreign || !out.existingPr || out.first) return "stopped";
        const res = await this.scaffoldOnBranch(project, target, out, { rebuild: { lease } });
        const wrote =
          res.created.length + (res.updated?.length ?? 0) + (res.removed?.length ?? 0) > 0 ||
          res.marker?.status === "created" ||
          res.marker?.status === "replaced";
        if (wrote) return "rebuilt";
        const closed = await closeEmptyDocsPr(
          this.deps.host,
          target.repo,
          pr.number,
          { base: target.base, left: words.left ?? [] },
          { branch: pr.head.ref, lease },
        );
        return closed ? "closed" : "stopped";
      } finally {
        await this.settle(git, dir, target).catch((err: unknown) =>
          this.logger.warn("this computer's copy was not put back on the default branch", {
            projectId: project.id,
            error: errorMessage(err),
          }),
        );
      }
    });
  }

  async writeSessionStatus(input: {
    project: ProjectRow;
    session: SessionRow;
    update: SessionStatusUpdate;
  }): Promise<SessionStatusOutcome> {
    const { project, session } = input;
    // The entry is named by when the session started, never its id (W15-08, L3-github-6).
    const update: StatusUpdate = {
      ...input.update,
      startedAt: session.started_at ?? session.created_at ?? null,
      state: await this.projectState(project.id),
    };
    const target = await this.deps.repoFor(project);
    if (!target) return this.statusInFolder(project, session, update);
    // w8-status-write (the owner's design: "No docs/status.md in repositories"; amendment 2):
    // a repository project's status is the app's, together or not; GitHub's copy is the status
    // issue (`status-board.ts`), which the runner tells separately. The status pull request on
    // `fr/status` went: before, with it on, the session's note ("... Spent CHF x.") was pushed
    // to GitHub (R11) and a second project could write into the first one's pull request.
    return this.statusInApp(project, update);
  }

  /**
   * A repository project's status kept in the app (`STATUS_IN_APP_DIR`, C-57), where the Docs
   * tab reads it. The copy of the repository is refreshed here too (nothing pushed).
   */
  private async statusInApp(
    project: ProjectRow,
    update: StatusUpdate,
  ): Promise<SessionStatusOutcome> {
    const dir = this.statusInAppDir(project.id);
    mkdirSync(dir, { recursive: true });
    const res = await writeStatusUpdate(dir, update);
    // The status write was also what kept this computer's copy of the repository current;
    // without it a project made from a brief had no copy at all (its Docs tab said README.md
    // was missing, its Files tab "Nothing written yet") and a merge never showed (review of
    // fix/decisions, 2026-11-02). The copy is refreshed here, with nothing pushed.
    try {
      await this.refreshCopy(project);
    } catch (e) {
      // The status is in the app either way; the copy is read as it was.
      this.logger.warn("this computer's copy of the repository not refreshed", {
        projectId: project.id,
        error: errorMessage(e),
      });
    }
    return { location: "app", dir, path: res.path, created: res.created };
  }

  /**
   * A project's folder (no repository): the status update, then one commit of everything the
   * session left in the folder. The executor commits a baseline before each run ("Workspace
   * before ..."), so the last task's work, and the status file, stayed uncommitted after the
   * project was done (live, 2026-11-01 and all four runs of 2026-11-02). Runs of this session
   * were reviewed before it ends, so the commit changes nothing the critic reads.
   */
  private async statusInFolder(
    project: ProjectRow,
    session: SessionRow,
    update: StatusUpdate,
  ): Promise<SessionStatusOutcome> {
    const dir = this.folderOf(project);
    // W1 (ADR 0127): the status of the person's own folder is the app's, as a repository's is.
    const persons = linkedFolderOf(project) !== null;
    const statusDir = persons ? this.statusInAppDir(project.id) : dir;
    mkdirSync(statusDir, { recursive: true });
    // A status write that fails (U-113: a link a run left on the way to docs/status.md) still
    // leaves the session's work committed below; the failure is thrown after, for the session's
    // log line.
    let res: StatusWriteResult | null = null;
    let notWritten: unknown = null;
    try {
      res = await writeStatusUpdate(statusDir, update);
    } catch (e) {
      notWritten = e;
    }
    let commit: string | null = null;
    try {
      const git = new GitOps({
        cwd: dir,
        identity: this.deps.identity ?? WORKSPACE_IDENTITY,
        untranslated: true,
      });
      // U-114 (ADR 0126 item 3): a `.git` a run's command replaced with a link or a `gitdir:`
      // file is refused before any git command, so no config, exclude line or commit goes where
      // it points; the status above is the folder's own file and stays written.
      refuseForeignGit(dir);
      if (!hasGitFolder(dir)) await git.init("main");
      // W15-11: a project folder made before git.init pinned our line endings says so too; a
      // failure is logged, never fatal (the commit goes on).
      else
        await git.pinLineEndings().catch((e: unknown) =>
          this.logger.warn("line endings not pinned in the project folder", {
            projectId: project.id,
            error: errorMessage(e),
          }),
        );
      if (persons) prepareOutsideHistory(dir);
      else ensureWorkspaceGitignore(dir);
      // W6-26: a review's try folder a dead daemon left is never committed with the session,
      // nor a run's skills copy (skills-agents, W8j-skfind-gitexclude: another session's run
      // in this folder may hold one while this commit is made).
      excludeNeverPushed(dir, FORERUNNER_OWN_DIRS);
      // W8j-lce-pycache-repo: nor the caches a run's commands left in the folder.
      excludeCommandCaches(dir);
      const done = update.done.length
        ? `Did ${update.done.map((t) => `"${t}"`).join(", ")}`
        : "Work of the session";
      // The session by when it started, never its id or a raw instant (L3-run-11, W15-08): the
      // body is what plain `git log` shows the person in their folder; the commit has its date.
      const made = await git.commitAll(
        `${done.slice(0, 200)}\n\nCommitted by Forerunner at the end of ${sessionWords(session.started_at ?? session.created_at)}.`,
      );
      commit = made.committed ? made.sha : null;
    } catch (e) {
      // A failed commit fails nothing: the status file is written (unless the write above was
      // refused, which is thrown below), and the history is a convenience.
      this.logger.warn("the session's work was not committed in the folder", {
        projectId: project.id,
        error: errorMessage(e),
      });
    }
    if (res === null) throw notWritten;
    return {
      location: persons ? "app" : "data_dir",
      dir: statusDir,
      path: res.path,
      created: res.created,
      commit,
    };
  }

  /**
   * W8-guide-1 (the owner's "kept current by Forerunner"): the repository guide brought up to
   * its facts, at the end of each session and whenever one of its facts changes (w8-status-write
   * calls it when the status issue's state changes). Only the Forerunner that made the project
   * writes it: a project worked on together with another Forerunner never does (D-W8-9).
   *
   * Cheap when nothing changed: this computer's copy (on the default branch, as the session's end
   * just refreshed it) is compared with the rendered facts, with no git and no GitHub call.
   * Otherwise one docs pull request at a time: while this project's own docs pull request from
   * the plan (`fr/intake-...`) is open, nothing (the next end, once it is merged); else the
   * scaffold's own branch, which updates this project's open scaffold pull request in place or
   * opens one (`scaffoldInCopy`, with every ownership rule of L4i-left-2). A run that finds the
   * guide already on that open pull request writes nothing, so a restart opens no second one.
   * A project kept in a folder has its guide rewritten there (nothing to push).
   */
  async refreshGuide(given: ProjectRow): Promise<{ changed: boolean; prUrl: string | null }> {
    const none = { changed: false, prUrl: null };
    const project = (await this.deps.store.project.get(given.id)) ?? given;
    if (isTogether(project) || project.status === "archived") return none;
    const target = await this.deps.repoFor(project);
    if (!target) {
      if (linkedFolderOf(project)) return none;
      const dir = this.workspaceDir(project.id);
      if (!existsSync(dir)) return none;
      const facts = guideFactsOf(project, {
        statusIssue: this.statusIssueState,
        dir,
        defaultBranch: null,
      });
      if (guideIsCurrentIn(dir, facts)) return none;
      const res = await scaffoldDocs(dir, {
        name: project.name,
        goal: project.goal,
        repos: project.repos,
        guide: facts,
      });
      return { changed: res.created.length + (res.updated?.length ?? 0) > 0, prUrl: null };
    }
    const docs = (project.summary_cache?.docs ?? {}) as { guide_key?: unknown };
    const copy = this.copyDir(project.id);
    // The facts the guide last went out with: unchanged, nothing to read or write.
    if (docs.guide_key === this.guideKeyIn(project, target.base)) return none;
    const facts = guideFactsOf(project, {
      statusIssue: this.statusIssueState,
      dir: copy,
      defaultBranch: target.base,
    });
    if (existsSync(join(copy, ".git")) && guideIsCurrentIn(copy, facts)) {
      // The guide on the default branch is current: no "could not be updated" line any more.
      const { guide_stopped: _stopped, ...current } = docs as Record<string, unknown>;
      await this.record(project, { ...current, guide_key: guideKeyOf(facts) });
      return none;
    }
    // The intake's docs pull request carries the guide while it is open (`writeDocSet`).
    // W8b-left-24: a changed fact (the status issue switched off, say) reaches it there, with one
    // comment, as an open scaffold pull request's guide does; never a second docs pull request.
    // Before, the refresh returned here, and that pull request's AGENTS.md kept telling agents to
    // read and announce in a status issue this Forerunner no longer writes until it merged.
    const open = await this.deps.host.listPullRequests(target.repo, { state: "open" });
    const intakePr = open.find(
      (pr) => /^fr\/intake-.+-docs$/.test(pr.head.ref) && isProjectDocsPr(project, pr),
    );
    if (intakePr) return this.refreshIntakeGuide(project, target, intakePr);
    let after: string | null = null;
    const out = await this.withCopy(project.id, async () => {
      const res = await this.scaffoldInCopy(project, target);
      if (!res.stopped) after = this.guideKeyIn(project, target.base);
      return res;
    });
    const changed =
      out.created.length + (out.updated?.length ?? 0) + (out.removed?.length ?? 0) > 0 ||
      (!!out.prUrl && out.prUrl !== this.recordedDocsPr(project));
    // W8a-left-22: when every scaffold branch is someone else's the guide could not go out;
    // the Overview says so in one line (`guideStoppedLine`) until a later run gets through.
    const { guide_stopped: _was, ...kept } = ((await this.deps.store.project.get(project.id))
      ?.summary_cache?.docs ?? {}) as Record<string, unknown>;
    await this.record(project, {
      ...kept,
      ...(out.prUrl ? { pr_url: out.prUrl } : {}),
      ...(after ? { guide_key: after } : {}),
      ...(out.stopped === "branches_taken" ? { guide_stopped: "branches_taken" } : {}),
      guide_at: this.deps.clock.nowIso(),
    });
    this.logger.info("repository guide checked", {
      projectId: project.id,
      prUrl: out.prUrl ?? null,
      stopped: out.stopped ?? null,
    });
    return { changed, prUrl: out.prUrl ?? null };
  }

  /**
   * W8b-left-24: the guide on the project's own open intake docs pull request brought up to date
   * with the facts (only `AGENTS.md`'s Forerunner part and `CLAUDE.md`'s import; nothing else of
   * the doc set changes), pushed to that pull request's branch with one comment saying what
   * changed; the facts' key is recorded so the board's next write finds the guide current. A
   * guide file the branch's tree puts a link on the way to is left out and named (review of
   * c0f4b8ab).
   */
  private async refreshIntakeGuide(
    project: ProjectRow,
    target: ProjectRepoTarget,
    pr: PullRequestInfo,
  ): Promise<{ changed: boolean; prUrl: string | null }> {
    const branch = pr.head.ref;
    const changed = await this.withCopy(project.id, async () => {
      const out = await this.checkout(project, target, branch, {
        ours: (p) => p.number === pr.number,
        fresh: async () => false,
      });
      const { git, dir } = out;
      try {
        if (out.foreign || !out.existingPr) return false;
        const facts = guideFactsOf(project, {
          statusIssue: this.statusIssueState,
          dir,
          defaultBranch: target.base,
        });
        const before = readGuidePart(dir);
        // F18 (U-107, round 4): GitHub's head of the branch as just fetched (`docsPushCovers`).
        const hostHead = await git.resolveRef(`origin/${branch}`);
        const res: ScaffoldResult = { created: [], existing: [], updated: [], removed: [] };
        // Review of c0f4b8ab: anyone who can push to the branch writes its tree; a guide file
        // with a link on the way is neither read nor written, and the comment names it.
        const notWritten: string[] = [];
        for (const [file, next] of [
          [GUIDE_FILE, (was: string | null) => applyGuide(was, facts)],
          [GUIDE_IMPORT_FILE, (was: string | null) => applyGuideImport(was)],
        ] as const) {
          const abs = writableTreePath(dir, file);
          if (!abs) {
            notWritten.push(file);
            continue;
          }
          const was = existsSync(abs) ? readFileSync(abs, "utf8") : null;
          const text = next(was);
          if (text === was) continue;
          writeFileSync(abs, text, "utf8");
          (was === null ? res.created : (res.updated as string[])).push(file);
        }
        const written = [...res.created, ...(res.updated ?? [])];
        if (!written.length) return false;
        const words = docsChangeWords({
          name: guideNameOf(project.name),
          res,
          written,
          removed: [],
          markerPath: null,
          guideChanges: guideChangedLines(before, readGuidePart(dir)),
        });
        const commit = await git.commitAll(`${words.title}\n\n${words.list}`);
        await git.push(branch, { defaultBranch: target.base });
        // F18 (U-107, round 4): this commit goes on top of the branch as GitHub has it; it is
        // Forerunner's own head only when that branch was still only Forerunner's work. On top of
        // anyone else's commit the record goes, so the pull request is never rebuilt over it.
        const now = (await this.deps.store.project.get(project.id)) ?? project;
        await recordDocsHead(
          this.deps.store,
          project.id,
          branch,
          docsPushCovers(now, branch, { fresh: false, hostHead }) ? commit.sha : null,
        );
        await this.deps.host.commentOnPullRequest(
          target.repo,
          pr.number,
          `${words.comment}${notWritten.length ? `\n\n${notWrittenSentence(notWritten)}` : ""}`,
        );
        return true;
      } finally {
        await this.settle(git, dir, target).catch((err: unknown) =>
          this.logger.warn("this computer's copy was not put back on the default branch", {
            projectId: project.id,
            error: errorMessage(err),
          }),
        );
      }
    });
    const docs = ((await this.deps.store.project.get(project.id))?.summary_cache?.docs ??
      {}) as Record<string, unknown>;
    await this.record(project, {
      ...docs,
      guide_key: this.guideKeyIn(project, target.base),
      guide_at: this.deps.clock.nowIso(),
    });
    this.logger.info("repository guide checked on the intake's docs pull request", {
      projectId: project.id,
      prUrl: pr.htmlUrl,
      changed,
    });
    return { changed, prUrl: pr.htmlUrl };
  }

  /** The key of the guide's facts as this computer's copy (on `base`) gives them now. */
  private guideKeyIn(project: ProjectRow, base: string): string {
    return guideKeyOf(
      guideFactsOf(project, {
        statusIssue: this.statusIssueState,
        dir: this.copyDir(project.id),
        defaultBranch: base,
      }),
    );
  }

  /** The docs pull request the project's scaffold recorded, or null. */
  private recordedDocsPr(project: ProjectRow): string | null {
    const url = (project.summary_cache?.docs as { pr_url?: unknown } | undefined)?.pr_url;
    return typeof url === "string" ? url : null;
  }

  /**
   * The docs waiting in one of Forerunner's docs pull requests (the scaffold, the intake's set,
   * the status), for the Docs tab: "waiting in pull request #1". Reads the host and fetches the
   * docs clone; nothing when the project has no repository or no docs clone yet.
   */
  async docsInPullRequests(project: ProjectRow): Promise<DocInPullRequest[]> {
    const target = await this.deps.repoFor(project);
    if (!target) return [];
    if (!existsSync(join(this.copyDir(project.id), ".git"))) return [];
    // Only this project's docs PRs (L-16, W15-01): another project's on the same repository is
    // not where this project's docs wait. L4i-left-2: one that names no project is this
    // project's only when its branch's own marker names it (read once the copy is fetched).
    const prs = (await this.deps.host.listPullRequests(target.repo, { state: "open" })).filter(
      (p) => isDocsBranch(p.head.ref),
    );
    // The fetch under the copy's lock (merged-copy): never beside a refresh or a docs write.
    return this.withCopy(project.id, async (dir) => {
      const git = this.gitOf(dir, gitAuthFor(await resolveGitToken(this.deps.token), target.clone));
      await git.fetch();
      const out: DocInPullRequest[] = [];
      // W8a-left-27: a branch marker that only repeats the default branch's proves nothing.
      const defaultMarker =
        parseInstallMarker(
          (await git.fileAt(`origin/${target.base}`, INSTALL_MARKER_FILE).catch(() => null)) ?? "",
        )?.project ?? null;
      for (const pr of prs) {
        if (!(await git.hasRef(`origin/${pr.head.ref}`))) continue;
        const branchMarker =
          parseInstallMarker((await git.fileAt(`origin/${pr.head.ref}`, INSTALL_MARKER_FILE)) ?? "")
            ?.project ?? null;
        if (!isProjectDocsPr(project, pr, { branchMarker, defaultMarker })) continue;
        for (const path of await git.changedFiles(`origin/${target.base}`, `origin/${pr.head.ref}`))
          if (!out.some((d) => d.path === path))
            out.push({ path, number: pr.number, url: pr.htmlUrl });
      }
      return out;
    });
  }

  /**
   * The project's open work for the top sections of status.md: the latest done tasks, every
   * task in flight or blocked, the ready ones highest priority first.
   */
  private async projectState(projectId: string): Promise<StatusLists> {
    const tasks = await this.deps.store.task.forProject(projectId, {}, { limit: 2000 });
    const titles = (rows: TaskRow[]) => rows.slice(0, STATUS_STATE_LIMIT).map((t) => t.title);
    const byUpdated = (a: TaskRow, b: TaskRow) => b.updated_at.localeCompare(a.updated_at);
    const byPriority = (a: TaskRow, b: TaskRow) =>
      b.priority - a.priority || a.created_at.localeCompare(b.created_at);
    return {
      done: titles(tasks.filter((t) => t.status === "done").sort(byUpdated)),
      inFlight: titles(
        tasks.filter((t) => ["claimed", "in_progress", "in_review"].includes(t.status)),
      ),
      blocked: titles(tasks.filter((t) => t.status === "needs_human" || t.status === "failed")),
      next: titles(
        tasks.filter((t) => t.status === "ready" || t.status === "draft").sort(byPriority),
      ),
    };
  }

  /**
   * The project's docs clone on `branch`: from `origin/<branch>` when the branch exists on
   * the host (an open PR's, an earlier scaffold), else from the default branch; `fresh` starts
   * it from the default branch whatever the host has. An empty repository first gets the doc
   * set as its first commit on the default branch (`first` says what went in, ADR 0106).
   * `ours` (W15-01): an open pull request on the branch that is not this project's makes the
   * branch another project's for now: the copy is not switched to it and `foreign` names it, so
   * the caller writes nothing there (a push to the branch would land in that pull request).
   * `branch` may be a choice made once the copy is fetched (the scaffold's, D-L4-24); null
   * there means no branch may be written, and the copy stays where it is.
   */
  private async checkout(
    project: ProjectRow,
    target: ProjectRepoTarget,
    pick: string | ((git: GitOps) => Promise<string | null>),
    opts: {
      fresh?: (openPr: boolean) => Promise<boolean>;
      ours?: (pr: PullRequestInfo) => boolean;
    } = {},
  ) {
    const dir = join(this.deps.worktreeRoot, safeSegment(project.id, "project"));
    mkdirSync(this.deps.worktreeRoot, { recursive: true });
    // The token goes to the repository's origin only (ADR 0069): never to a remote a git
    // config rewrite or a host answer points elsewhere, and not at all to a non-http remote.
    const auth = gitAuthFor(await resolveGitToken(this.deps.token), target.clone);
    const git = this.gitOf(dir, auth);
    if (existsSync(join(dir, ".git"))) await git.fetch();
    else await this.cloneCopy(git, project.id, target.clone);
    // Local only and a try folder are never staged by a docs commit (merged-copy), nor a
    // command's caches (W8j-lce-pycache-repo).
    excludeNeverPushed(dir);
    excludeCommandCaches(dir);
    let first: { created: string[]; marker: InstallMarkerWrite | null } | null = null;
    await ensureBaseBranch({
      git,
      cloneUrl: target.clone,
      base: target.base,
      repoName: `${target.repo.owner}/${target.repo.name}`,
      scratchDir: join(this.deps.worktreeRoot, "first-commit", safeSegment(project.id, "project")),
      ...(auth ? { auth } : {}),
      ...(this.deps.identity ? { identity: this.deps.identity } : {}),
      first: async (scratch) => {
        const res = await scaffoldDocs(scratch, {
          name: project.name,
          goal: project.goal,
          repos: project.repos,
          guide: guideFactsOf(project, {
            statusIssue: this.statusIssueState,
            dir: scratch,
            defaultBranch: target.base,
          }),
        });
        const marker = await this.mark(project, scratch);
        first = { created: res.created, marker };
        return `docs: start the repository with the standard doc set\n\nThe repository was empty; Forerunner made this first commit so the project's work has a branch to start from:\n${res.created.map((p) => `- ${p}`).join("\n")}`;
      },
    });
    const branch = typeof pick === "string" ? pick : await pick(git);
    if (!branch)
      return {
        git,
        dir,
        branch: null,
        existingPr: null,
        foreign: null as PullRequestInfo | null,
        first: first as { created: string[]; marker: InstallMarkerWrite | null } | null,
      };
    const open = await this.deps.host.listPullRequests(target.repo, {
      state: "open",
      head: branch,
    });
    const foreign = opts.ours ? (open.find((pr) => !opts.ours?.(pr)) ?? null) : null;
    if (foreign)
      return {
        git,
        dir,
        branch,
        existingPr: null,
        foreign,
        first: first as { created: string[]; marker: InstallMarkerWrite | null } | null,
      };
    const existingPr = open[0] ?? null;
    const fresh = opts.fresh ? await opts.fresh(!!existingPr) : false;
    const from =
      !fresh && (await git.hasRef(`origin/${branch}`))
        ? `origin/${branch}`
        : `origin/${target.base}`;
    await this.switchCopy(git, dir, branch, from);
    return {
      git,
      dir,
      branch: branch as string | null,
      existingPr,
      foreign: null as PullRequestInfo | null,
      first: first as { created: string[]; marker: InstallMarkerWrite | null } | null,
    };
  }

  /**
   * The git of the copy, with the token scoped to the repository's origin (ADR 0069) and the
   * push guard on (merged-copy): no docs write ever uploads Local only or a try folder. Its
   * messages are untranslated (TM-6): `copyStoppedOf` reads git's words for why the copy
   * stopped following, and a person's git in another language left the Files line without
   * the file names.
   */
  private gitOf(dir: string, auth: GitAuth | undefined): GitOps {
    return new GitOps({
      cwd: dir,
      ...(auth ? { auth } : {}),
      ...(this.deps.identity ? { identity: this.deps.identity } : {}),
      neverPush: NEVER_PUSHED,
      untranslated: true,
    });
  }

  /**
   * The copy as the Files tab reads it, after a refresh or a docs write (under the copy's
   * lock): on the default branch as the host has it (`checkout`, when it has one), Local only
   * and a try folder kept out of git, the Local only folder made unless the default branch
   * already tracks a folder of that name, and the record of when this was.
   */
  private async settle(
    git: GitOps,
    dir: string,
    target: Pick<ProjectRepoTarget, "base">,
    opts: { checkout?: boolean } = {},
  ): Promise<void> {
    const base = `origin/${target.base}`;
    // The copy's own config says our line endings, also in a copy cloned before the clone did
    // (R-copystuck): the person's own git there writes a file it puts back as ours reads it.
    await this.pinLineEndings(git);
    const hasBase = await git.hasRef(base);
    // A copy that could not be put on the default branch (a file the person changed in it that
    // the merge also changed) keeps the time of its last real update, and says why (R-copystuck).
    const stopped =
      hasBase && opts.checkout !== false ? await this.backToBase(git, dir, target) : null;
    const moved = !stopped;
    const before = readCopyRecord(dir);
    const tracked = hasBase ? ((await git.trackedUnder(base, [LOCAL_ONLY_DIR])) ?? []) : [];
    // Never removes the Local only line an earlier settle wrote: when the repository starts
    // tracking such a folder, the person's own files left in it stay out of git.
    // skills-agents (W8j-skfind-gitexclude): a skills copy is Forerunner's own as the try is,
    // kept out of git here too though no run works in this copy.
    excludeNeverPushed(dir, tracked.length ? FORERUNNER_OWN_DIRS : NEVER_PUSHED);
    let localOnly: CopyRecord["localOnly"] = "none";
    if (tracked.length)
      localOnly = (await this.personsFilesIn(git, dir, tracked)) ? "taken" : "tracked";
    else {
      try {
        mkdirSync(join(dir, LOCAL_ONLY_DIR), { recursive: true });
        localOnly = "folder";
      } catch (e) {
        this.logger.warn("the Local only folder was not made", { error: errorMessage(e) });
      }
    }
    // The person's files kept beside the repository's are named while the folder is taken.
    const kept = localOnly === "taken" ? stillThere(dir, before?.kept) : [];
    const record: CopyRecord = {
      ...(moved || !before
        ? {
            updatedAt: this.deps.clock.nowIso(),
            head: hasBase ? await git.resolveRef(base) : null,
          }
        : { updatedAt: before.updatedAt, head: before.head }),
      localOnly,
      ...(kept.length ? { kept } : {}),
      ...(stopped ? { stopped } : {}),
    };
    try {
      writeFileSync(join(dir, ".git", COPY_RECORD), JSON.stringify(record), "utf8");
    } catch (e) {
      this.logger.warn("the copy's record was not written", { error: errorMessage(e) });
    }
  }

  /**
   * `GitOps.pinLineEndings` in the copy (R-copystuck, ADR 0113): its `.git/config` says
   * `core.autocrlf=false`, which a preview (a working folder of the same clone) reads too, so
   * the person's own git there (Git for Windows: `core.autocrlf=true`) writes files as ours
   * reads them. Written once; a failure is logged and the step goes on.
   */
  private async pinLineEndings(git: GitOps): Promise<void> {
    try {
      await git.pinLineEndings();
    } catch (e) {
      this.logger.warn("the copy's line endings were not set in its git config", {
        error: errorMessage(e),
      });
    }
  }

  /**
   * The docs clone back on the default branch as the host has it, so what reads the clone (the
   * Docs and Files tabs, the chat's docs search) sees what is merged, not the last branch a
   * docs write used (before, the clone stayed on whichever PR branch was written last).
   */
  private async backToBase(
    git: GitOps,
    dir: string,
    target: Pick<ProjectRepoTarget, "base">,
  ): Promise<CopyStopped | null> {
    // U-110 (W8j-wf-wincopy): a default branch with names this computer cannot hold is never
    // checked out here; the copy stays as it was and says why.
    const cannot = await git.pathsCannotHold(`origin/${target.base}`).catch(() => []);
    if (cannot.length) return { reason: "names", files: cannot };
    try {
      await this.switchCopy(git, dir, target.base, `origin/${target.base}`);
      return null;
    } catch (e) {
      this.logger.warn("docs clone not back on the default branch", { error: errorMessage(e) });
      return copyStoppedOf(e);
    }
  }

  /**
   * `checkout -B branch from` in the copy without losing a file of the person's (review of
   * merged-copy): what of Local only the checkout would replace is renamed "(yours)" first
   * (`keepLocalOnlyFromCheckout`); the checkout keeps ignored files, so anything still in the
   * way stops it (the copy then keeps the time of its last real update); a kept file the
   * repository's now matches byte for byte is dropped; the rest is recorded for the Files tab's
   * sentence. Every caller holds the copy's lock.
   */
  private async switchCopy(git: GitOps, dir: string, branch: string, from: string): Promise<void> {
    const moved = await keepLocalOnlyFromCheckout(git, dir, from);
    try {
      await git.createBranch(branch, from, { keepIgnored: true });
    } finally {
      const kept = dropKeptSame(dir, moved);
      const record = kept.length ? readCopyRecord(dir) : null;
      if (record) {
        const all = [...new Set([...(record.kept ?? []), ...kept.map((k) => k.kept)])];
        try {
          writeFileSync(
            join(dir, ".git", COPY_RECORD),
            JSON.stringify({ ...record, kept: all }),
            "utf8",
          );
        } catch (e) {
          this.logger.warn("the copy's record was not written", { error: errorMessage(e) });
        }
      }
    }
  }

  /**
   * Whether the copy's Local only folder holds a file of the person's (one neither its HEAD nor
   * the default branch tracks) while the repository tracks a folder of that name: the folder
   * was "taken", and the Files tab says the person's files in it stay on this computer.
   */
  private async personsFilesIn(git: GitOps, dir: string, tracked: string[]): Promise<boolean> {
    // Relative to the folder, whatever capitals the repository gives its name (U-113): on a
    // disk that folds them, `local only/readme.md` is the file read here as `readme.md`.
    const theirs = new Set(
      [...tracked, ...((await git.trackedUnder("HEAD", [LOCAL_ONLY_DIR])) ?? [])].map((p) =>
        p.slice(p.indexOf("/") + 1),
      ),
    );
    for (const rel of regularFilesUnder(join(dir, LOCAL_ONLY_DIR)).files.keys())
      if (!theirs.has(rel)) return true;
    return false;
  }

  /**
   * The install marker (`.forerunner/project.json`, spec A.4, ADR 0056) beside the doc set,
   * naming this project, so a source scan by any install tells a managed repository or folder
   * from a fresh one. Another project's marker (a second install on the repository, or a second
   * project of this install on it) is reported on the outcome and never overwritten.
   */
  private async mark(project: ProjectRow, dir: string): Promise<InstallMarkerWrite> {
    // d1109-onerepo-link (ADR 0058 amended): a project that took the repository over replaces
    // the marker of exactly the projects it took over from; any other project's is kept.
    const marker = await writeInstallMarker(
      dir,
      { project: project.id, name: project.name },
      { replace: tookOverOf(project)?.projects ?? [] },
    );
    if (marker.status === "other_project") {
      this.logger.warn("install marker of another project kept", {
        projectId: project.id,
        markedFor: marker.project,
      });
    }
    if (marker.status === "linked") {
      this.logger.warn("install marker not written: the repository puts a link on its way", {
        projectId: project.id,
        at: marker.at,
      });
    }
    return marker;
  }

  private async record(project: ProjectRow, docs: Record<string, unknown>): Promise<void> {
    try {
      const current = (await this.deps.store.project.get(project.id)) ?? project;
      await this.deps.store.project.patch(project.id, {
        summary_cache: { ...current.summary_cache, docs } as never,
      });
    } catch (e) {
      this.logger.warn("docs record not written", {
        projectId: project.id,
        error: errorMessage(e),
      });
    }
  }
}

/**
 * What a docs pull request (and its comment) says about the guide and the status template
 * (W8-guide-1, -2): GitHub text, so no id, no cost, no person's details.
 */
function guideWords(res: ScaffoldResult, removed: readonly string[]): string {
  const parts: string[] = [];
  if ([...res.created, ...(res.updated ?? [])].includes(GUIDE_FILE))
    parts.push(
      "`AGENTS.md` tells people and agents how to work on this repository, and `CLAUDE.md` points Claude Code to it. Forerunner keeps its part between the forerunner:guide marks current; text outside them stays as it was written.",
    );
  if (res.updated?.includes(GUIDE_IMPORT_FILE))
    parts.push("`CLAUDE.md` got `@AGENTS.md` as its first line; the rest of it is as it was.");
  if (removed.includes(STATUS_DOC))
    parts.push(
      "`docs/status.md` was Forerunner's untouched template, so it is taken out: the status is kept in Forerunner, not in the repository.",
    );
  return parts.length ? `\n\n${parts.join("\n\n")}` : "";
}

/** Forerunner's part of `AGENTS.md` in `dir`, or null (no file, or no part in it). */
function readGuidePart(dir: string): string | null {
  try {
    return guidePartOf(readFileSync(join(dir, GUIDE_FILE), "utf8"));
  } catch {
    return null;
  }
}

/**
 * W8a-left-20: the lines of Forerunner's guide part that are new or changed since `before` (its
 * marks and blank lines left out), at most ten; none for a guide that had no part before.
 */
export function guideChangedLines(before: string | null, after: string | null): string[] {
  if (before === null || after === null) return [];
  const old = new Set(before.split("\n").map((l) => l.trim()));
  return after
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !old.has(l) && !l.startsWith("<!--"))
    .slice(0, 10);
}

/**
 * W8a-left-20 (exact text, both people read it on GitHub): the title, commit list, body and the
 * comment on an open pull request of the doc set Forerunner writes, by what it does. The missing
 * standard docs from templates: "docs: add the standard project docs", the guide listed apart as
 * rendered from the project's facts. Only the guide: "docs: add AGENTS.md, the repository guide"
 * for a new one, "docs: update AGENTS.md, the repository guide" with the lines of Forerunner's
 * part that changed. Never "scaffold" for a refresh, and no internal spec names. `name` is the
 * project's name as the guide writes it (`guideNameOf`: no address, figure or token).
 */
export function docsChangeWords(input: {
  name: string;
  res: ScaffoldResult;
  written: readonly string[];
  removed: readonly string[];
  markerPath: string | null;
  guideChanges: readonly string[];
}): { title: string; list: string; body: string; comment: string } {
  const guide = new Set<string>([GUIDE_FILE, GUIDE_IMPORT_FILE]);
  const fromTemplates = input.res.created.filter((p) => !guide.has(p));
  const guideFiles = input.written.filter((p) => guide.has(p));
  const others = input.written.filter(
    (p) => !guide.has(p) && !fromTemplates.includes(p) && p !== input.markerPath,
  );
  const items = (paths: readonly string[]) => paths.map((p) => `- ${p}`).join("\n");
  const list = [
    ...input.written.map((p) => `- ${p}`),
    ...input.removed.map((p) => `- ${p} (taken out)`),
  ].join("\n");
  const guideNew = input.res.created.includes(GUIDE_FILE);
  const parts: string[] = [];
  let title: string;
  let comment: string;
  if (fromTemplates.length) {
    title = "docs: add the standard project docs";
    parts.push(
      `The standard project docs for "${input.name}", from templates for the files the repository lacked:\n${items(fromTemplates)}`,
    );
    comment = `Added the missing standard docs for "${input.name}":\n${list}`;
  } else if (guideFiles.length) {
    title = guideNew
      ? "docs: add AGENTS.md, the repository guide"
      : "docs: update AGENTS.md, the repository guide";
    comment = guideNew
      ? `Added the repository guide for "${input.name}":\n${list}`
      : `Updated the repository guide for "${input.name}":\n${list}`;
  } else {
    title = "docs: update the project's docs";
    comment = `Updated the project's docs for "${input.name}":\n${list}`;
  }
  if (guideFiles.length)
    parts.push(
      guideNew || fromTemplates.length
        ? `The repository guide for "${input.name}", from the project's facts:\n${items(guideFiles)}`
        : `The repository guide for "${input.name}" follows the project's facts again:\n${items(guideFiles)}`,
    );
  if (input.guideChanges.length) {
    const changed = `What changed in Forerunner's part of AGENTS.md:\n${input.guideChanges.map((l) => `> ${l}`).join("\n")}`;
    parts.push(changed);
    if (!fromTemplates.length) comment = `${comment}\n\n${changed}`;
  }
  // w8i-carried-minor (W8e-left-78 c): each of the other parts under a heading that says what it
  // is; before, ".forerunner/project.json" stood as a bare bullet after a blank line.
  if (others.length) parts.push(`Other docs of "${input.name}":\n${items(others)}`);
  if (input.markerPath)
    parts.push(
      `The file that names "${input.name}" as this repository's Forerunner project:\n- ${input.markerPath}`,
    );
  if (input.removed.length) parts.push(`Taken out:\n${items(input.removed)}`);
  return { title, list, body: parts.join("\n\n"), comment };
}

/** Whether `dir` holds the guide these facts give: Forerunner's part as rendered, and the import. */
export function guideIsCurrentIn(dir: string, facts: GuideFacts): boolean {
  let agents: string;
  let claude: string;
  try {
    agents = readFileSync(join(dir, GUIDE_FILE), "utf8");
    claude = readFileSync(join(dir, GUIDE_IMPORT_FILE), "utf8");
  } catch {
    return false;
  }
  return (
    guidePartOf(agents) === renderGuidePart(facts) &&
    claude.split(/\r?\n/).some((l) => l.trim() === GUIDE_IMPORT_LINE)
  );
}
