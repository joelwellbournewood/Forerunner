import { lstatSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { HISTORY_MAX_FILE_BYTES, WORKSPACE_GITIGNORE } from "@forerunner/capabilities";
import {
  basename,
  currentPlatform,
  dirname,
  errorMessage,
  isAbsolute,
  isInside,
  join,
  keepHistoryOutside,
  log,
  run,
  safeSegment,
} from "@forerunner/platform";
import type { ProjectRow } from "@forerunner/state";
import { isFolderLink, normaliseFolder, repositoryOfLink } from "../sources/locators.ts";

/**
 * The one folder a project without a GitHub repository is worked on in (W1, ADR 0127).
 *
 * - The person linked a folder of their own (New project, "a folder's full path on this
 *   computer"): that folder. Tasks run in it, what a plan drafted and what the person answered is
 *   written in it, and nothing else of Forerunner's is: its history is kept outside
 *   (`keepHistoryOutside`), its session status in the app (`ProjectDocs.statusInFolder`), and no
 *   template document, guide or marker is put there.
 * - Otherwise the folder Forerunner made for the project (U-037, ADR 0097).
 *
 * Before, a linked folder was only ever read by the plan check and the Files tab: its tasks ran
 * with no folder at all and could neither read nor change a file (F116).
 */

/** Directory under the project's data root: the folder of a project that names none. */
export const WORKSPACE_DIR = "workspace";
/** Directory under the project's data root: the history of the person's own folder. */
export const FOLDER_HISTORY_DIR = "folder-history";

/** `<projectsRoot>/<project id>/workspace`: the folder Forerunner makes for a project (U-037). */
export function projectWorkspaceDir(projectsRoot: string, projectId: string): string {
  return join(projectsRoot, safeSegment(projectId, "project"), WORKSPACE_DIR);
}

/** The person's own folder a project is linked to, or null (a repository, or no link). */
export function linkedFolderOf(project: Pick<ProjectRow, "repos">): string | null {
  const link = project.repos[0]?.trim() ?? "";
  return link && isFolderLink(link) && isAbsolute(link) ? normaliseFolder(link) : null;
}

/**
 * ADR 0135: the GitHub repository a project's own folder is kept in step with, its second link; null
 * for a project with a folder alone, a repository alone, or neither.
 */
export function syncedRepositoryOf(
  project: Pick<ProjectRow, "repos">,
): { owner: string; name: string } | null {
  return linkedFolderOf(project) ? repositoryOfLink(project.repos[1]) : null;
}

/**
 * The project's folder (see the module comment). For the person's own, git is told from here on
 * where its history is, so every reader of the folder after this call finds it.
 */
export function projectFolderOf(
  projectsRoot: string,
  project: Pick<ProjectRow, "id" | "repos">,
): string {
  const own = linkedFolderOf(project);
  if (!own) return projectWorkspaceDir(projectsRoot, project.id);
  keepHistoryOutside(
    own,
    join(projectsRoot, safeSegment(project.id, "project"), FOLDER_HISTORY_DIR),
  );
  return own;
}

/** The folders no project may be linked to: the person's home, and Forerunner's own data. */
export interface ReservedPlaces {
  home?: string;
  data?: string;
}

/** A folder above these is no project's: its first snapshot alone would take minutes and space. */
export const FOLDER_MAX_FILES = 50_000;
export const FOLDER_MAX_BYTES = 3 * 1024 * 1024 * 1024;

const ONE_PROJECT = "Link the folder of one project, so agents cannot change anything else.";

/** Whether `inner` is `outer` or inside it (Windows: in any case). */
const within = (inner: string, outer: string): boolean => {
  const c = (p: string) => (currentPlatform() === "windows" ? p.toLowerCase() : p);
  return c(inner) === c(outer) || isInside(c(outer), c(inner));
};

/**
 * Where a path leads, spelled the disk's own way: a link's target, and on Windows the long name
 * for a short one (`RUNNER~1`). Of one that is not there, where the folder it would be in leads.
 */
function placeOf(path: string): string {
  try {
    return normaliseFolder(realpathSync.native(path));
  } catch {
    const at = normaliseFolder(path);
    return dirname(at) === at ? at : join(placeOf(dirname(at)), basename(at));
  }
}

/** The folders the computer itself runs from: a change there can stop it from starting. */
function systemFolders(): string[] {
  const os = currentPlatform();
  if (os === "windows") {
    const env = (name: string, usual: string) => process.env[name]?.trim() || usual;
    return [
      env("SystemRoot", "C:\\Windows"),
      env("ProgramFiles", "C:\\Program Files"),
      env("ProgramFiles(x86)", "C:\\Program Files (x86)"),
      env("ProgramData", "C:\\ProgramData"),
    ];
  }
  const both = ["/etc", "/usr", "/bin", "/sbin", "/dev"];
  return os === "macos"
    ? [...both, "/System", "/Library", "/Applications", "/private/etc"]
    : [...both, "/lib", "/lib64", "/boot", "/proc", "/sys", "/run/systemd"];
}

/**
 * Why no project may work in `folder` (a full path), whatever is in it; null when one may. Told by
 * where the paths lead (`placeOf`), and said with the folder as the person wrote it.
 */
function placeRefusal(folder: string, places: ReservedPlaces): string | null {
  const at = placeOf(folder);
  const home = placeOf(places.home ?? homedir());
  if (dirname(at) === at) return `"${folder}" is a whole drive. ${ONE_PROJECT}`;
  if (systemFolders().some((s) => within(at, s) || within(at, placeOf(s))))
    return `"${folder}" belongs to the computer's own system. ${ONE_PROJECT}`;
  if (within(home, at))
    return `"${folder}" ${within(at, home) ? "is" : "holds"} your whole home folder. ${ONE_PROJECT}`;
  const data = places.data ? placeOf(places.data) : null;
  if (data && (within(data, at) || within(at, data)))
    return `"${folder}" ${within(at, data) ? "is" : "holds"} Forerunner's own data. Link another folder.`;
  return null;
}

/**
 * Why the person's own folder cannot be worked in now, in one sentence with what to do; null when
 * it can. Forerunner never makes this folder: one that is gone was moved, renamed or is on a
 * drive that is not connected, and a new empty one in its place would hide that.
 */
export function linkedFolderHold(
  project: Pick<ProjectRow, "repos">,
  places: ReservedPlaces = {},
): string | null {
  const link = project.repos[0]?.trim() ?? "";
  if (!link || !isFolderLink(link)) return null;
  const own = linkedFolderOf(project);
  if (!own)
    return `The project's folder "${link}" is not a full path on this computer, so nothing was done. Link the folder by its full path.`;
  const place = placeRefusal(own, places);
  if (place) return place;
  try {
    if (statSync(own).isDirectory()) return null;
    return `"${own}" is a file, not a folder, so nothing was done. Link the project to a folder.`;
  } catch {
    return `The project's folder "${own}" is not there now, so nothing was done. If it is on another drive, connect it; if you moved or renamed the folder, put it back. Then try again.`;
  }
}

/**
 * Why a folder is not taken when it is linked to a project (New project, Chat's project.create):
 * `placeRefusal`, one that is not there, one with more in it than Undo can keep copies of, and one
 * that holds a folder with a git history of its own, whose changes no review would see.
 */
export async function folderLinkRefusal(
  folder: string,
  places: ReservedPlaces = {},
): Promise<string | null> {
  const place = placeRefusal(folder, places);
  if (place) return place;
  try {
    if (!statSync(folder).isDirectory()) return `"${folder}" is a file. Link a folder.`;
  } catch {
    return `There is no folder "${folder}" on this computer. Make it first, or check the path.`;
  }
  return contentRefusal(folder);
}

/** Read by git with an empty history of its own, so what the folder's `.gitignore` names is left out. */
async function contentRefusal(folder: string): Promise<string | null> {
  const dir = mkdtempSync(join(tmpdir(), "forerunner-folder-"));
  // One that cannot be looked through is not taken: what it holds could be too much, or no undo.
  const unread = `Forerunner could not look through "${folder}", so it was not linked. Check that you can open every folder in it, then try again.`;
  const tooMuch = (what: string) =>
    `"${folder}" holds ${what}, more than Forerunner can keep undo copies of. Link the folder of one project.`;
  try {
    const at = placeOf(folder);
    const opts = {
      cwd: at,
      env: { ...process.env, GIT_DIR: join(dir, "git"), GIT_WORK_TREE: at },
      allowFailure: true,
      timeoutMs: 60_000,
      maxOutputBytes: 64 * 1024 * 1024,
    };
    if ((await run(["git", "init", "-q"], opts)).code !== 0) return unread;
    writeFileSync(join(dir, "git", "info", "exclude"), WORKSPACE_GITIGNORE, "utf8");
    const listed = await run(
      [
        ...["git", "-c", "core.fsmonitor=false", "ls-files", "-z"],
        ...["--others", "--exclude-standard"],
      ],
      opts,
    );
    if (listed.truncated) return tooMuch("a very large number of files");
    if (listed.timedOut) return tooMuch("so many files that listing them took over a minute");
    if (listed.code !== 0) return unread;
    const files = listed.stdout.split("\0").filter(Boolean);
    if (files.length > FOLDER_MAX_FILES)
      return tooMuch(`${files.length.toLocaleString("en-US")} files`);
    const nested = files.find((f) => f.endsWith("/"));
    if (nested)
      return `"${folder}" holds a folder with a git history of its own ("${nested.slice(0, -1)}"), and Forerunner could not undo work in it. Link that folder instead, or one without such a folder in it.`;
    let bytes = 0;
    for (const f of files) {
      const size = lstatSync(join(folder, ...f.split("/")), { throwIfNoEntry: false })?.size ?? 0;
      // A file too big for the history is worked with, and not copied (`HISTORY_MAX_FILE_BYTES`).
      if (size <= HISTORY_MAX_FILE_BYTES) bytes += size;
      if (bytes > FOLDER_MAX_BYTES) return tooMuch("more than 3 GB of files");
    }
    return null;
  } catch (e) {
    log("project-folder").warn("the folder was not looked through", { error: errorMessage(e) });
    return unread;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
