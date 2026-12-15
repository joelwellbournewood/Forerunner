import { createHash } from "node:crypto";
import { constants, createWriteStream, lstatSync, mkdirSync, rmSync } from "node:fs";
import { open } from "node:fs/promises";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { dirname, ForerunnerError, join } from "@forerunner/platform";

/**
 * Git LFS on Forerunner's own push (U-108, round 2 of the review of W8j-skchk-pushtoken).
 *
 * Forerunner's git runs no hook (`core.hooksPath` is a file, `git.ts`), so git-lfs's `pre-push`
 * hook, which uploaded a task's large files with the push before, no longer runs: GitHub took
 * the push, the pull request looked done, and merging it put pointers to files GitHub did not
 * have on main. Running that hook again, or git-lfs with the folder's config, would let the run
 * choose where the token goes or run a command here: the folder's `.git` is the run's to write
 * (`lfs.customtransfer.<x>.path` is a command, `lfs.url` and `url.<x>.insteadOf` move the
 * upload, `core.askPass` and credential helpers run commands, `http.proxy` moves the traffic).
 *
 * So `GitOps.push` uploads the files itself, before git pushes: it lists the pointers the
 * commits being pushed carry (plumbing only, no filter or hook), copies each file's content out
 * of the folder's `.git/lfs/objects` into a repository of its own in the temporary folder,
 * checking the content against the pointer's oid and size (never through a link), and runs
 * `git lfs push --object-id` there. That repository's config is Forerunner's: git-lfs reads
 * none of the folder's config files, its `.lfsconfig` or its hooks. The one value it gets from
 * the folder is the push URL (`remote.<name>.url`), and every push URL with a control character
 * in it is refused before this runs (`GitOps.push`, U-108 rounds 3 and 4): git-lfs reads its
 * settings from `git config -l` one line at a time, so a line break there became more settings,
 * a transfer agent the run named among them. The upload goes to the push URL's LFS address
 * (`<push URL>.git/info/lfs`, as git-lfs derives it), and the token's header is scoped to that
 * address (`lfsTokenEnv`), so it reaches the push URL's server only. `lfs.url` and
 * `lfs.pushurl` are pinned to that address too, but they only repeat what git-lfs derives: the
 * clean repository and the push URL check are what guard the upload.
 *
 * A push that cannot carry its LFS files is refused before git runs, in words
 * (`lfsPushWords` in `push-words.ts`): git-lfs not installed here, a file's content missing
 * here, the repository's `.lfsconfig` keeping its files on another server, or the upload
 * refused.
 */

/** `ForerunnerError.details.cause` of a push refused for its Git LFS files. */
export const LFS_PUSH_CAUSE = "lfs";

/** Why a push was refused for its Git LFS files. */
export type LfsPushWhy =
  /** git-lfs is not installed on this computer. */
  | "not_installed"
  /** A pointer's content is not in the folder's `.git/lfs/objects` (or does not match it). */
  | "missing"
  /** The repository's `.lfsconfig` names another LFS server than the push URL's. */
  | "elsewhere"
  /** `git lfs push` failed (the server refused, the network). */
  | "upload";

export interface LfsPushRefusal {
  why: LfsPushWhy;
  /** The paths of the files concerned, as the commits name them (at most 20). */
  files: string[];
  /** For `elsewhere`: the server the `.lfsconfig` names. */
  host?: string;
}

/** A Git LFS pointer one of the commits being pushed carries. */
export interface LfsPointer {
  oid: string;
  size: number;
  /** The first path the commits carry it at. */
  path: string;
}

/**
 * git-lfs's pointer: version first, optional extensions, then oid and size, one per line
 * (git-lfs's spec, v1). A pointer is under 1024 bytes (git-lfs reads nothing bigger as one).
 */
const POINTER =
  /^version https:\/\/git-lfs\.github\.com\/spec\/v1\n(?:ext-\d+-[\w-]+ sha256:[0-9a-f]{64}\n)*oid sha256:([0-9a-f]{64})\nsize (\d+)\n$/;
/** git-lfs's size limit for a blob it reads as a pointer. */
export const POINTER_MAX_BYTES = 1024;

/** The oid and size of a pointer's text, or null when it is not a pointer. */
export function parsePointer(text: string): { oid: string; size: number } | null {
  const m = POINTER.exec(text);
  if (!m?.[1] || m[2] === undefined) return null;
  const size = Number(m[2]);
  return Number.isSafeInteger(size) ? { oid: m[1], size } : null;
}

/**
 * The LFS address git-lfs derives from an http(s) remote: the URL as it is, without its query
 * or fragment, `.git` added when missing, then `/info/lfs`. Null for any other remote
 * (a local path, `file://`, SSH): git-lfs derives those itself from `remote.<name>.url`.
 */
export function lfsEndpointOf(remoteUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(remoteUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  url.search = "";
  url.hash = "";
  let path = url.pathname.replace(/\/+$/, "");
  if (!path.endsWith(".git")) path += ".git";
  url.pathname = `${path}/info/lfs`;
  return url.toString();
}

/**
 * Whether an LFS address a `.lfsconfig` names is the push URL's own (`endpoint`): the same
 * address, with or without a trailing slash or `.git`.
 */
export function sameLfsEndpoint(named: string, endpoint: string): boolean {
  const trim = (u: string) => u.replace(/\/+$/, "");
  if (trim(named) === trim(endpoint)) return true;
  const base = trim(named).replace(/\/info\/lfs$/, "");
  return base !== trim(named) && lfsEndpointOf(base) === trim(endpoint);
}

/** Where git-lfs keeps a file's content under an LFS storage folder (`<lfs>/objects/ab/cd/<oid>`). */
export function lfsObjectPath(lfsDir: string, oid: string): string {
  return join(lfsDir, "objects", oid.slice(0, 2), oid.slice(2, 4), oid);
}

/**
 * Copy one file's content from the folder's LFS storage to `dest`, and keep it only when it is
 * a regular file (never a link) whose bytes hash to the pointer's oid and count its size. The
 * copy is what is uploaded, so nothing can change it between the check and the upload. False
 * when the content is missing or differs (the copy is removed).
 */
export async function copyVerifiedObject(
  src: string,
  dest: string,
  pointer: { oid: string; size: number },
): Promise<boolean> {
  try {
    const st = lstatSync(src);
    if (!st.isFile() || st.size !== pointer.size) return false;
  } catch {
    return false;
  }
  mkdirSync(dirname(dest), { recursive: true });
  const hash = createHash("sha256");
  let bytes = 0;
  try {
    // O_NOFOLLOW where the platform has it: a link put in place after the check is not opened.
    const handle = await open(src, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    await pipeline(
      handle.createReadStream(),
      new Transform({
        transform(chunk: Buffer, _enc, done) {
          hash.update(chunk);
          bytes += chunk.length;
          done(null, chunk);
        },
      }),
      createWriteStream(dest, { flags: "wx" }),
    );
  } catch {
    rmSync(dest, { force: true });
    return false;
  }
  if (bytes !== pointer.size || hash.digest("hex") !== pointer.oid) {
    rmSync(dest, { force: true });
    return false;
  }
  return true;
}

/** A push refused for its Git LFS files: `message` says it for logs; the person's words are built by `lfsPushWords`. */
export function lfsPushError(
  refusal: LfsPushRefusal,
  message: string,
  extra: Record<string, unknown> = {},
): ForerunnerError {
  return new ForerunnerError(refusal.why === "upload" ? "provider_error" : "unavailable", message, {
    details: { ...extra, cause: LFS_PUSH_CAUSE, ...refusal, files: refusal.files.slice(0, 20) },
  });
}

/** The refusal a push error carries for its Git LFS files, or null for any other error. */
export function lfsPushRefusalOf(e: unknown): LfsPushRefusal | null {
  if (!(e instanceof ForerunnerError)) return null;
  const d = e.details as Partial<LfsPushRefusal> & { cause?: unknown };
  if (d?.cause !== LFS_PUSH_CAUSE || typeof d.why !== "string") return null;
  return {
    why: d.why as LfsPushWhy,
    files: Array.isArray(d.files) ? d.files.filter((f): f is string => typeof f === "string") : [],
    ...(typeof d.host === "string" ? { host: d.host } : {}),
  };
}
