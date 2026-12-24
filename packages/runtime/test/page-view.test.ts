import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "@forerunner/platform";
import { afterAll, describe, expect, it } from "vitest";
import { pagesNamed, pagesOfTask, speaksOfPageView } from "../src/loop/try-it.ts";
import { removeHomes } from "./helpers.ts";

/**
 * ADR 0134. Live (2026-12-24): "Check the page against the notes and at phone width" wrote only a
 * report, so its review opened no page; the critic sent it back twice for a picture no agent can
 * make, and the agent proposed a task that sets a browser up.
 */
const homes: string[] = [];
afterAll(() => removeHomes(homes));
function folder(...files: string[]): string {
  const root = mkdtempSync(join(tmpdir(), "fr-page-view-"));
  homes.push(root);
  for (const f of files) {
    mkdirSync(join(root, ...f.split("/").slice(0, -1)), { recursive: true });
    writeFileSync(join(root, ...f.split("/")), "<p>x</p>");
  }
  return root;
}

describe("the pages a task is about though it changed none", () => {
  it("the pages its text names, when they are in the folder", () => {
    const root = folder("index.html", "pages/menu.html", ".hidden/a.html", "Local only/b.html");
    expect(
      pagesNamed("Compare index.html and pages/menu.html with notes.txt; gone.html", root),
    ).toEqual(["index.html", "pages/menu.html"]);
    expect(pagesNamed("See ../index.html, .hidden/a.html and node_modules/x.html", root)).toEqual([
      "index.html",
    ]);
  });

  it("names with a space (quoted) and with letters of any language", () => {
    const root = folder("my page.html", "über-uns.html", "page.html", "ber-uns.html");
    expect(pagesNamed('Check "my page.html"', root)).toEqual(["my page.html", "page.html"]);
    expect(pagesNamed("Check über-uns.html", root)).toEqual(["über-uns.html"]);
    const t0 = Date.now();
    pagesNamed("a.".repeat(50_000), root);
    expect(Date.now() - t0).toBeLessThan(2_000);
  });

  it("index.html when it speaks of how a page looks; none for other work", () => {
    const root = folder("index.html");
    for (const text of [
      "Check the page against the notes and at phone width",
      "No sideways scrolling at 360 px",
      "It fits a 390-pixel window",
      "The site is easy to read on a smartphone",
      "The page's layout holds when it is narrow",
    ])
      expect(pagesOfTask(text, ["report.md"], root), text).toEqual(["index.html"]);
    expect(pagesOfTask("Check the page at phone width", [], folder("notes.txt"))).toEqual([]);
    for (const text of [
      "Write the README",
      "Collect phonetic spellings",
      "Collect the phone numbers of suppliers",
      "Add phone field validation to the page",
      "Rendering the invoice PDF",
    ])
      expect(speaksOfPageView(text), text).toBe(false);
  });

  it("the page a task is about, also when the task writes or changes another one", () => {
    const root = folder("index.html", "report.html", "about.html");
    expect(pagesOfTask("Check the page at phone width", ["report.html"], root)).toEqual([
      "index.html",
      "report.html",
    ]);
    expect(pagesOfTask("index.html links to the new page", ["about.html"], root)).toEqual([
      "index.html",
      "about.html",
    ]);
    expect(pagesOfTask("Write the page on us", ["about.html"], root)).toEqual(["about.html"]);
  });
});
