import { existsSync, readdirSync, rmSync } from "node:fs";
import { underNeverPushed } from "@forerunner/capabilities";
import type { TriedEvidence } from "@forerunner/critic";
import { type AppDirs, isInside, join, normalize, safeSegment } from "@forerunner/platform";

/**
 * "Try it" (ADR 0104, the owner's decision of 2026-11-01): work a person will use is also
 * started in its own environment and used as a person would, and what happened is evidence the
 * critic judges. For a page that is a headless browser on the task's folder: the page opened at
 * a desktop and a phone width with the network off, what did not load, the errors on the page,
 * the text a person sees and a screenshot of each width, stored for the person.
 *
 * The runtime owns the port; the browser lives in `@forerunner/capabilities`
 * (`browser/try-page.ts`), wired by the daemon. Without it (a test world, an install where no
 * Chromium, Edge or Chrome is found) the review says the work was not tried and why, and the
 * person sees "Reviewed", never "Reviewed and tried".
 */
export interface TryItPort {
  tryPages(req: TryPagesRequest): Promise<TryPagesResult>;
}

export interface TryPagesRequest {
  taskId: string;
  /** Unique per review (the run that produced the work): screenshots go under this folder. */
  reviewKey: string;
  /** The task's folder: pages are opened from it, and nothing outside it loads. */
  root: string;
  /** Pages to open, relative to `root`. */
  pages: string[];
  /**
   * The task gets a full review (ADR 0101, ADR 0110): its pages are opened only in a browser
   * whose own sandbox runs, never without it.
   */
  fullReview?: boolean;
  signal?: AbortSignal;
}

export type TryPagesResult =
  | { tried: TriedEvidence[] }
  /** No browser could be started: the reason in words ("no Chromium, Edge or Chrome found"). */
  | { unavailable: string };

/** At most this many pages are opened per review. */
export const MAX_PAGES_TRIED = 3;

/**
 * The pages a change asks to be tried: the HTML pages it changed (at most `MAX_PAGES_TRIED`),
 * else, when it changed a stylesheet or a script of a folder that has an `index.html`, that page.
 * None for a change without a page (a library, notes, data).
 */
export function pagesToTry(changedFiles: readonly string[], root: string | undefined): string[] {
  if (!root) return [];
  // Never a page of Local only or of a try folder (merged-copy, ADR 0113): not the work's.
  const files = changedFiles
    .map((f) => f.replace(/\\/g, "/"))
    .filter((f) => underNeverPushed([f]).length === 0);
  const pages = files.filter(
    (f) => /\.html?$/i.test(f) && !f.split("/").some((s) => s === "node_modules" || s === ".git"),
  );
  const present = pages.filter((p) => existsSync(join(root, p)));
  if (present.length) return present.slice(0, MAX_PAGES_TRIED);
  const touchesPage = files.some((f) => /\.(css|m?js)$/i.test(f) && !f.includes("node_modules/"));
  if (touchesPage && existsSync(join(root, "index.html"))) return ["index.html"];
  return [];
}

/** Words that speak of how a page looks by themselves. */
const VIEW_WORDS =
  /\b(?:browsers?|viewports?|responsive|screenshots?)\b|\b\d{3,4}[- ]?(?:px|pixels?)\b|\b(?:(?:smart)?phone|mobile|tablet|screen)[- ](?:width|size|screen|view|layout)s?\b/i;
/** Words that do so where the text is about a page ("Collect the phone numbers" is not). */
const SCREEN_WORDS =
  /\b(?:(?:smart)?phones?(?!\s+(?:numbers?|fields?|calls?|valid\w*))|mobile|tablets?|screens?|narrow|layouts?|render(?:s|ed|ing)?)\b/i;
const PAGE_WORDS = /\b(?:(?:web|home)?pages?|(?:web)?sites?|html|css)\b/i;

/** Whether a task speaks of how a page looks or fits a screen (ADR 0134). */
export function speaksOfPageView(text: string): boolean {
  return VIEW_WORDS.test(text) || (PAGE_WORDS.test(text) && SCREEN_WORDS.test(text));
}

/** The pages of the folder a text names; one with a space in its name when it is quoted. */
export function pagesNamed(text: string, root: string | undefined): string[] {
  if (!root) return [];
  const names = [
    ...[...text.matchAll(/["'`“]([^"'`“”\n]{1,200}\.html?)["'`”]/gi)].map((m) => m[1] ?? ""),
    ...(text.match(/[\p{L}\p{N}_][\p{L}\p{N}_./-]{0,200}\.html?(?![\p{L}\p{N}])/giu) ?? []),
  ];
  return [...new Set(names)]
    .filter(
      (p) =>
        !p.split("/").some((s) => !s || s === "node_modules" || s.startsWith(".")) &&
        underNeverPushed([p]).length === 0 &&
        existsSync(join(root, ...p.split("/"))),
    )
    .slice(0, MAX_PAGES_TRIED);
}

/**
 * The pages a review opens (ADR 0134): those the task names, those it changed, and, where it
 * speaks of how a page looks and names none, `index.html` as well. A checking task writes only
 * its report, which may itself be a page: the page it is about is opened too.
 */
export function pagesOfTask(
  asked: string,
  changedFiles: readonly string[],
  root: string | undefined,
): string[] {
  const named = pagesNamed(asked, root);
  const index =
    !named.length && root && speaksOfPageView(asked) && existsSync(join(root, "index.html"))
      ? ["index.html"]
      : [];
  return [...new Set([...named, ...index, ...pagesToTry(changedFiles, root)])];
}

/** The worker's brief, where its task speaks of how a page looks (ADR 0134). */
export const PAGE_VIEW_LINE =
  "Pages: there is no browser where you work and none can be installed: never try to install one, and never ask for one or for a task that sets one up. When this task is reviewed, Forerunner itself opens the project's HTML pages in a browser where it can, 1280 and 390 pixels wide, and measures whether they open without errors and scroll sideways. Check in the files what the files can show, and say so in your report.";

/** The planner's rule on pages (ADR 0134). */
export const PAGE_VIEW_RULE =
  'When Forerunner reviews a task it opens the project\'s HTML pages in a browser itself where it can, 1280 and 390 pixels wide, and measures whether they open without errors and scroll sideways. Specialists have no browser: no criterion asks a specialist for a screenshot, a rendered page or a browser run, and no task sets a browser up. Say what the page must do ("index.html fits a screen 390 pixels wide without scrolling sideways").';

/** The critic's line where the task speaks of how a page looks and none was opened. */
export const PAGE_NOT_OPENED_LINE =
  "no page of this task was opened in a browser, and nobody can supply that: judge how it looks from the files, say in the review that it was not seen, and never send the work back, or ask for a step, only because nobody rendered it";

/**
 * Where the screenshots of a try are kept: `<data>/evidence/<task id>/<review key>/`. The
 * daemon reads them back for the task drawer (`GET /tasks/:id/evidence?file=`).
 */
export function evidenceRootOf(dirs: Pick<AppDirs, "data">): string {
  return join(dirs.data, "evidence");
}

/**
 * The stored evidence file of a task named by `file` (`<review key>/<name>.png`, as the review
 * lists it), or null when the name leaves the task's evidence folder or is not a screenshot.
 */
export function evidenceFileOf(
  dirs: Pick<AppDirs, "data">,
  taskId: string,
  file: string,
): string | null {
  if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\.png$/.test(file)) return null;
  const base = join(evidenceRootOf(dirs), safeSegment(taskId));
  const abs = normalize(join(base, ...file.split("/")));
  return isInside(base, abs) ? abs : null;
}

/**
 * Before a task's page is tried again, the screenshots of its earlier reviews go (phase E,
 * C-20): a task keeps only its latest review's, which the drawer shows (`GET /tasks/:id/evidence`
 * serves them); a retry, Try again and Redo replace them instead of adding a folder each time.
 * Only folders under the task's own evidence folder are removed; a failure to remove one is
 * left for the next try and never stops this one.
 */
export function keepOnlyThisTry(
  dirs: Pick<AppDirs, "data">,
  taskId: string,
  reviewKey: string,
): void {
  const base = join(evidenceRootOf(dirs), safeSegment(taskId));
  let names: string[];
  try {
    names = readdirSync(base);
  } catch {
    return;
  }
  for (const name of names) {
    if (name === reviewKey) continue;
    const dir = normalize(join(base, name));
    if (!isInside(base, dir) || dir === normalize(base)) continue;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // held open (Windows) or already gone: the next try removes it
    }
  }
}
