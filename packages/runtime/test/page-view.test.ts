import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "@forerunner/platform";
import { afterAll, describe, expect, it } from "vitest";
import { pagesNamed, speaksOfPageView } from "../src/loop/try-it.ts";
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

  it("index.html when it speaks of how a page looks; none for other work", () => {
    const root = folder("index.html");
    expect(pagesNamed("Check the page against the notes and at phone width", root)).toEqual([
      "index.html",
    ]);
    expect(pagesNamed("No sideways scrolling at 360 px", root)).toEqual(["index.html"]);
    expect(pagesNamed("Write the README", root)).toEqual([]);
    expect(pagesNamed("Check the page at phone width", folder("notes.txt"))).toEqual([]);
    expect(speaksOfPageView("Collect phonetic spellings")).toBe(false);
  });
});
