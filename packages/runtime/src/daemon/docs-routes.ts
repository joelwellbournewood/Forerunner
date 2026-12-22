import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import {
  docFile,
  isGuideDoc,
  STANDARD_DOCS,
  STATUS_DOC,
  type StandardDoc,
} from "@forerunner/memory";
import {
  basename,
  errorMessage,
  ForerunnerError,
  fromPosix,
  isInside,
  isWindows,
  join,
  log,
} from "@forerunner/platform";
import type { ProjectRow, StateStore } from "@forerunner/state";
import { Hono } from "hono";
import { type CopyView, type DocInPullRequest, WORKSPACE_DIR } from "../loop/docs.ts";
import { togetherDocNote, togetherOf } from "../sources/repository-words.ts";
import type {
  DocContentView,
  DocView,
  ProjectFileContentView,
  ProjectFileEntryView,
  ProjectFilesView,
  ProjectPullRequestsView,
  PullRequestCloseAnswer,
  PullRequestMergeAnswer,
  PullRequestPreviewAnswer,
} from "./api-types.ts";
import { ownsProject, type Who } from "./ownership.ts";
import { reviewsView } from "./views.ts";

/**
 * The Docs tab (spec G.5, K.2; U-005 in docs/status/UPDATE-LOG.md): the standard doc set of a
 * project as this install has it, and one doc's text. The roots are `ProjectDocs.docsDirsFor`
 * in its order (a linked local folder, this install's docs clone of the repository, the
 * project's workspace), the same the chat's docs search reads; nothing is cloned for it, so
 * a repository's docs show as this install last wrote or pulled them (its default branch, ADR
 * 0106), and a doc missing there that waits in one of Forerunner's docs pull requests says so
 * with the PR (`docsInPullRequests`, which fetches). A doc's drift is an open critic finding
 * that names it.
 */
export interface DocsRoutesDeps {
  store: StateStore;
  /** The roots a project's docs are read from (`ProjectDocs.docsDirsFor`). */
  docsDirsFor: (project: ProjectRow) => string[];
  /** The docs that wait in a docs pull request (`ProjectDocs.docsInPullRequests`). */
  docsInPullRequests?: (project: ProjectRow) => Promise<DocInPullRequest[]>;
  /**
   * Where `docs/status.md` is read first (`ProjectDocs.statusDocRoot`, C-57): a repository
   * project's status kept in the app while its status pull request is off; null otherwise.
   */
  statusDocRoot?: (project: ProjectRow) => string | null;
  /**
   * The Status row's note (w8-status-write): where the project's status is on GitHub, from the
   * status board's record ("In the app; also on GitHub: issue #12", or why it stays in the app).
   */
  statusNote?: (project: ProjectRow) => string | null | Promise<string | null>;
  /**
   * w8i-carried-minor (W8e-left-78 b): the project's status issue on GitHub (its number and its
   * page) once written, for the Status row's Open on GitHub. Absent or null: no link.
   */
  statusIssue?: (project: ProjectRow) => { number: number; url: string } | null;
  /** A repository project's pull requests that wait for the person (`ProjectPullRequests.view`). */
  pullRequests?: (project: ProjectRow) => Promise<ProjectPullRequestsView>;
  /** The person's Merge in the app (`ProjectPullRequests.merge`, merge-in-app). */
  mergePullRequest?: (project: ProjectRow, number: number) => Promise<PullRequestMergeAnswer>;
  /** "Open this version" of a waiting pull request (`ProjectPullRequests.preview`, merged-actions). */
  previewPullRequest?: (project: ProjectRow, number: number) => Promise<PullRequestPreviewAnswer>;
  /**
   * L4-github-130 (the owner's decision of 2026-11-18): Close on a cancelled task's pull request
   * still open on GitHub (`ProjectPullRequests.close`).
   */
  closePullRequest?: (project: ProjectRow, number: number) => Promise<PullRequestCloseAnswer>;
  /**
   * What the Files tab says about a repository project's copy (`ProjectDocs.copyView`,
   * merged-copy): when it was last brought to what is merged, and its Local only folder.
   */
  copyView?: (project: ProjectRow) => CopyView | null;
  who: () => Who;
}

const logger = log("docs-routes");

/** The largest doc `GET /projects/:id/docs/:path` returns in full; longer ones are cut. */
export const DOC_CONTENT_MAX_BYTES = 512 * 1024;

/**
 * The Docs tab's rows (W8-guide-1, -2): the standard doc set, the repository guide first, and
 * the project's status, which is the app's (`docs/status.md` in the app's folder, C-57), no
 * longer a doc of the repository's set.
 */
const DOC_ROWS: readonly (StandardDoc | typeof STATUS_DOC)[] = [...STANDARD_DOCS, STATUS_DOC];

const TITLES: Record<StandardDoc | typeof STATUS_DOC, string> = {
  "AGENTS.md": "Guide",
  "CLAUDE.md": "Guide for Claude Code",
  "README.md": "Readme",
  "docs/overview.md": "Overview",
  "docs/architecture.md": "Architecture",
  "docs/decisions/": "Decisions",
  "docs/runbook.md": "Runbook",
  "docs/data.md": "Data",
  "docs/testing.md": "Testing",
  "docs/status.md": "Status",
};

/** The row's file (a folder entry maps to its README). */
const rowFile = (doc: StandardDoc | typeof STATUS_DOC): string =>
  doc === STATUS_DOC ? STATUS_DOC : docFile(doc);

interface Located {
  root: string;
  file: string;
  sizeBytes: number;
  updatedAt: string;
}

/** The first root holding the file, with its size and modification time. */
function locate(roots: string[], rel: string): Located | null {
  for (const root of roots) {
    const file = join(root, fromPosix(rel));
    try {
      const st = statSync(file);
      if (st.isFile()) {
        return { root, file, sizeBytes: st.size, updatedAt: st.mtime.toISOString() };
      }
    } catch {
      // not in this root
    }
  }
  return null;
}

/** Where a doc was read from, in the words the tab shows (the roots of `docsDirsFor`). */
function rootLabel(project: ProjectRow, root: string): string {
  if (root === project.repos[0]?.trim()) return "from the linked folder";
  if (basename(root) === WORKSPACE_DIR) return "from the project folder";
  return "from this PC's copy of the repository";
}

/** A decision record of the project (`docs/decisions/0001-title.md`): Docs opens it. */
export const DECISION_RECORD = /^docs\/decisions\/[A-Za-z0-9][A-Za-z0-9._-]*\.md$/;

/** Folders the Files tab does not list: version control, dependencies, the install marker. */
export const FILES_SKIPPED = new Set([".git", "node_modules", ".forerunner"]);
/** At most this many entries are listed (`truncated` says when there were more). */
export const FILES_MAX_ENTRIES = 2000;
const FILES_MAX_DEPTH = 8;

/**
 * The project's files under its folder (design §3.10): every file and folder, each folder's
 * content after it in name order, with sizes and change dates, without following links out of it.
 * When there are more than fit, what is nearest the top is listed (W1: a folder of 2,000 pictures
 * first in the name order hid the page beside it).
 */
export function listProjectFiles(root: string): {
  entries: ProjectFileEntryView[];
  truncated: boolean;
} {
  const entries: { at: string[]; view: ProjectFileEntryView }[] = [];
  let truncated = false;
  let level: string[][] = [[]];
  for (let depth = 0; level.length > 0 && depth <= FILES_MAX_DEPTH; depth++) {
    const next: string[][] = [];
    for (const folder of level) {
      let names: string[];
      try {
        names = readdirSync(join(root, ...folder)).sort((a, b) => a.localeCompare(b));
      } catch {
        continue;
      }
      for (const name of names) {
        if (FILES_SKIPPED.has(name)) continue;
        if (entries.length >= FILES_MAX_ENTRIES) {
          truncated = true;
          break;
        }
        const at = [...folder, name];
        const st = lstatSync(join(root, ...at), { throwIfNoEntry: false });
        if (!st || !(st.isDirectory() || st.isFile())) continue;
        const kind = st.isDirectory() ? "dir" : "file";
        const sizeBytes = st.isFile() ? st.size : 0;
        entries.push({
          at,
          view: { path: at.join("/"), kind, sizeBytes, updatedAt: st.mtime.toISOString() },
        });
        if (kind === "dir") next.push(at);
      }
    }
    level = next;
  }
  const byPlace = (a: string[], b: string[]): number => {
    const i = a.findIndex((name, n) => name !== b[n]);
    return i < 0
      ? a.length - b.length
      : i >= b.length
        ? 1
        : (a[i] as string).localeCompare(b[i] as string);
  };
  entries.sort((a, b) => byPlace(a.at, b.at));
  return { entries: entries.map((e) => e.view), truncated };
}

/** Windows' device names, which name no file in any folder ("CON", "nul.txt", "COM1.md"). */
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;

/**
 * A segment Windows reads as something else than a file of the folder: an alternate data
 * stream ("a.txt:hidden", a colon is no letter of a Windows file name) or a device name.
 */
function notAWindowsFileName(segment: string): boolean {
  return segment.includes(":") || WINDOWS_DEVICE.test(segment);
}

/**
 * The file a relative path names under the root, or null when the path leaves it: an absolute
 * path, a drive, a `..` segment, a skipped folder, or a link that resolves outside the root.
 */
export function fileUnder(root: string, rel: string): string | null {
  const parts = rel.replace(/\\/g, "/").split("/");
  if (
    rel.length === 0 ||
    rel.startsWith("/") ||
    /^[A-Za-z]:/.test(rel) ||
    parts.some((p) => p === "" || p === "." || p === ".." || FILES_SKIPPED.has(p)) ||
    (isWindows() && parts.some(notAWindowsFileName))
  )
    return null;
  const file = join(root, ...parts);
  try {
    const real = realpathSync(file);
    if (!isInside(realpathSync(root), real)) return null;
    return real;
  } catch {
    return null;
  }
}

/** The largest file `GET /projects/:id/files/:path` shows inline; longer ones are cut. */
export const FILE_CONTENT_MAX_BYTES = 256 * 1024;

export function createDocsRoutes(deps: DocsRoutesDeps): Hono {
  const app = new Hono();

  const owned = async (id: string) => {
    const project = await deps.store.project.mustGet(id);
    return ownsProject(project, deps.who()) ? project : null;
  };

  /** The roots one doc is read from: the app's status first for `docs/status.md` (C-57). */
  const rootsFor = (project: ProjectRow, rel: string): string[] => {
    const roots = deps.docsDirsFor(project);
    const status = rel === "docs/status.md" ? (deps.statusDocRoot?.(project) ?? null) : null;
    return status ? [status, ...roots] : roots;
  };

  app.get("/projects/:id/docs", async (c) => {
    const project = await owned(c.req.param("id"));
    if (!project) return c.json({ code: "forbidden", message: "not your project" }, 403);
    const statusRoot = deps.statusDocRoot?.(project) ?? null;
    // w8-status-write (amendment 1): the status is the app's, and GitHub's copy is the status
    // issue, for a together project too; the note says where it is, in one sentence.
    const together = togetherOf(project);
    // Null for a project kept in a folder (its status is in the folder, as before).
    const keptNote = (await deps.statusNote?.(project)) ?? null;
    const reviews = await reviewsView(deps.store, { projectId: project.id, limit: 50 });
    // Before (GitHub walk, 2026-11-02) the docs read "missing · not written yet" while they
    // waited in the scaffold's pull request #1, which nothing showed.
    let waiting: DocInPullRequest[] = [];
    try {
      waiting = (await deps.docsInPullRequests?.(project)) ?? [];
    } catch (e) {
      logger.warn("docs pull requests not read", {
        projectId: project.id,
        error: errorMessage(e),
      });
    }
    const drift = reviews.reviews
      .flatMap((r) => r.findings)
      .filter((f) => f.status === "open" && /^doc drift/i.test(f.description));
    const out: DocView[] = DOC_ROWS.map((doc) => {
      const rel = rowFile(doc);
      const found = locate(rootsFor(project, rel), rel);
      const finding = drift.find((f) => f.description.includes(doc) || f.description.includes(rel));
      // w8-status-write (amendment 1): the Status row is the project's own, together or not,
      // and says where the status is on GitHub, also before the first session wrote it.
      if (doc === STATUS_DOC && keptNote && !finding && (!found || found.root === statusRoot)) {
        // w8i-carried-minor (W8e-left-78 b): before the first session the note says where the
        // status is written, so the row has no "missing" mark; once on GitHub, the issue's link.
        const issue = deps.statusIssue?.(project) ?? null;
        return {
          path: rel,
          title: TITLES[doc],
          exists: found !== null,
          sizeBytes: found?.sizeBytes ?? 0,
          updatedAt: found?.updatedAt ?? null,
          drift: false,
          note: keptNote,
          ...(found ? {} : { notYet: true }),
          ...(issue ? { issue } : {}),
        };
      }
      const pr = found
        ? undefined
        : waiting.find((w) => w.path === rel || (rel.endsWith("/") && w.path.startsWith(rel)));
      if (pr && !finding)
        return {
          path: rel,
          title: TITLES[doc],
          exists: false,
          sizeBytes: 0,
          updatedAt: null,
          drift: false,
          note: `waiting in pull request #${pr.number}: merge it to add it`,
          pullRequest: { number: pr.number, url: pr.url },
        };
      // W8-guide-3 (D-W8-9): the guide is the other Forerunner's in a together project, also
      // when this computer's copy has it: this project never writes it.
      if (together && found && isGuideDoc(doc) && !finding)
        return {
          path: rel,
          title: TITLES[doc],
          exists: true,
          sizeBytes: found.sizeBytes,
          updatedAt: found.updatedAt,
          drift: false,
          note: togetherDocNote(together.name),
          notWrittenHere: true,
        };
      // C2-left-13: a together project writes no docs; one it does not have is the other's.
      if (together && !found && !finding)
        return {
          path: rel,
          title: TITLES[doc],
          exists: false,
          sizeBytes: 0,
          updatedAt: null,
          drift: false,
          note: togetherDocNote(together.name),
          notWrittenHere: true,
        };
      return {
        path: rel,
        title: TITLES[doc],
        exists: found !== null,
        sizeBytes: found?.sizeBytes ?? 0,
        updatedAt: found?.updatedAt ?? null,
        drift: found !== null && finding !== undefined,
        note: finding
          ? finding.description
          : found
            ? found.root === statusRoot && keptNote
              ? keptNote
              : rootLabel(project, found.root)
            : "not written yet",
      };
    });
    return c.json(out);
  });

  app.get("/projects/:id/docs/:path", async (c) => {
    const project = await owned(c.req.param("id"));
    if (!project) return c.json({ code: "forbidden", message: "not your project" }, 403);
    const rel = c.req.param("path");
    // Only the set's own files and the decision records in docs/decisions (design §3.4:
    // "all" links to the record): the path is never joined onto a root unchecked.
    if (!DOC_ROWS.some((doc) => rowFile(doc) === rel) && !DECISION_RECORD.test(rel)) {
      throw new ForerunnerError("not_found", `${rel} is not one of the project's standard docs`);
    }
    const found = locate(rootsFor(project, rel), rel);
    if (!found) throw new ForerunnerError("not_found", `${rel} is not written yet`);
    const bytes = readFileSync(found.file);
    let content = bytes.subarray(0, DOC_CONTENT_MAX_BYTES).toString("utf8");
    if (bytes.length > DOC_CONTENT_MAX_BYTES) content += "\n\n[cut at 512 KiB]";
    if (rel === docFile("docs/decisions/")) {
      const dir = join(found.root, fromPosix("docs/decisions"));
      const adrs = readdirSync(dir)
        .filter((n) => n.endsWith(".md") && n !== "README.md")
        .sort();
      if (adrs.length)
        content += `\n\nDecisions in this folder:\n${adrs.map((n) => `- ${n}`).join("\n")}\n`;
    }
    const view: DocContentView = { path: rel, content, updatedAt: found.updatedAt };
    return c.json(view);
  });

  // A repository project's pull requests that wait for the person (design §3.4 "Your files",
  // ADR 0106): each done task's and Forerunner's docs PRs, read from the host when asked.
  app.get("/projects/:id/pull-requests", async (c) => {
    const project = await owned(c.req.param("id"));
    if (!project) return c.json({ code: "forbidden", message: "not your project" }, 403);
    const view: ProjectPullRequestsView = deps.pullRequests
      ? await deps.pullRequests(project)
      : { repository: null, waiting: [], error: null };
    return c.json(view);
  });

  // The person's Merge on the Overview (merge-in-app): answered at once; the merges run in the
  // background in dependency order, each a merge commit with the person's click as its approval.
  app.post("/projects/:id/pull-requests/:number/merge", async (c) => {
    const project = await owned(c.req.param("id"));
    if (!project) return c.json({ code: "forbidden", message: "not your project" }, 403);
    const number = Number(c.req.param("number"));
    if (!Number.isInteger(number) || number <= 0)
      return c.json({ code: "validation", message: "not a pull request number" }, 400);
    if (!deps.mergePullRequest)
      return c.json({ code: "not_found", message: "merging in the app is not available" }, 404);
    const answer: PullRequestMergeAnswer = await deps.mergePullRequest(project, number);
    return c.json(answer);
  });

  // "Open this version" on a waiting pull request (merged-actions): its files in a folder on
  // this computer beside the project's copy, replacing the project's earlier preview.
  app.post("/projects/:id/pull-requests/:number/preview", async (c) => {
    const project = await owned(c.req.param("id"));
    if (!project) return c.json({ code: "forbidden", message: "not your project" }, 403);
    const number = Number(c.req.param("number"));
    if (!Number.isInteger(number) || number <= 0)
      return c.json({ code: "validation", message: "not a pull request number" }, 400);
    if (!deps.previewPullRequest)
      return c.json({ code: "not_found", message: "previews are not available" }, 404);
    const answer: PullRequestPreviewAnswer = await deps.previewPullRequest(project, number);
    return c.json(answer);
  });

  // L4-github-130 (the owner's decision of 2026-11-18, ADR 0105 point 4): Close on the
  // Overview's "Cancelled, still open on GitHub" row. One press closes that pull request on
  // GitHub (it can be reopened there); its branch is kept. Answered once GitHub answered.
  app.post("/projects/:id/pull-requests/:number/close", async (c) => {
    const project = await owned(c.req.param("id"));
    if (!project) return c.json({ code: "forbidden", message: "not your project" }, 403);
    const number = Number(c.req.param("number"));
    if (!Number.isInteger(number) || number <= 0)
      return c.json({ code: "validation", message: "not a pull request number" }, 400);
    if (!deps.closePullRequest)
      return c.json({ code: "not_found", message: "closing in the app is not available" }, 404);
    const answer: PullRequestCloseAnswer = await deps.closePullRequest(project, number);
    return c.json(answer);
  });

  // The project's files (design §3.10): the folder its work is in, listed read-only, and one
  // file's text. The folder is the first of `docsDirsFor` (the linked folder, this install's
  // checkout of the repository, the workspace); a path never leaves it. A repository project's
  // copy says when it was last brought to what is merged, and names its Local only folder
  // (merged-copy, ADR 0113).
  app.get("/projects/:id/files", async (c) => {
    const project = await owned(c.req.param("id"));
    if (!project) return c.json({ code: "forbidden", message: "not your project" }, 403);
    const root = deps.docsDirsFor(project)[0] ?? null;
    const copy = deps.copyView?.(project) ?? null;
    if (!root) {
      const view: ProjectFilesView = { folder: null, entries: [], truncated: false, copy };
      return c.json(view);
    }
    const view: ProjectFilesView = { folder: root, ...listProjectFiles(root), copy };
    return c.json(view);
  });

  app.get("/projects/:id/files/:path", async (c) => {
    const project = await owned(c.req.param("id"));
    if (!project) return c.json({ code: "forbidden", message: "not your project" }, 403);
    const rel = c.req.param("path");
    const root = deps.docsDirsFor(project)[0] ?? null;
    const file = root ? fileUnder(root, rel) : null;
    if (!file) throw new ForerunnerError("not_found", `${rel} is not a file of this project`);
    const st = statSync(file);
    if (!st.isFile()) throw new ForerunnerError("not_found", `${rel} is a folder`);
    const bytes = readFileSync(file);
    const head = bytes.subarray(0, FILE_CONTENT_MAX_BYTES);
    // Text is shown inline; a file with a NUL byte in its first 8 KiB is not text.
    const binary = head.subarray(0, 8192).includes(0);
    const view: ProjectFileContentView = {
      path: rel,
      content: binary ? null : head.toString("utf8"),
      sizeBytes: st.size,
      updatedAt: st.mtime.toISOString(),
      binary,
      truncated: !binary && bytes.length > FILE_CONTENT_MAX_BYTES,
    };
    return c.json(view);
  });

  return app;
}
