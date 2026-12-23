import { renderGuidePart, type ScaffoldResult } from "@forerunner/memory";
import { describe, expect, it } from "vitest";
import { docsChangeWords, guideChangedLines } from "../src/loop/docs.ts";
import { guideFactsOf, guideNameOf } from "../src/loop/guide.ts";
import { holdsPrivateText } from "../src/loop/status-board-words.ts";

/**
 * w8-shared-repo (W8b-left-1, W8a-left-20): what Forerunner writes on GitHub about a project's
 * docs names the project as the status board does (no address, no money figure, no token), and
 * a docs pull request says what it does.
 */
const TOKEN = ["ghp", "_", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8"].join(""); // not-a-secret

describe("w8-shared-repo, wave 8: the guide names the project as the board does (W8b-left-1)", () => {
  for (const [kind, name] of [
    ["an email address", "Team site ada@example.com"],
    ["a dollar figure", "Team site $120"],
    ["a token-like string", `Team site ${TOKEN}`],
  ] as const) {
    it(`a project name holding ${kind}: the guide's title, its lines and the status issue's title in it, and the docs pull request's words name it without that`, () => {
      expect(guideNameOf(name)).toBe("Team site");
      const facts = guideFactsOf(
        { name, goal: `A site; mail ada@example.com about $40`, settings: {} },
        { dir: null, defaultBranch: "main" },
      );
      expect(facts.name).toBe("Team site");
      const part = renderGuidePart(facts);
      expect(part).toContain('This repository is the Forerunner project "Team site".');
      expect(part).toContain(
        '- Status: the pinned issue "Forerunner status: Team site" on GitHub.',
      );
      expect(holdsPrivateText(part)).toBe(false);
      expect(part).not.toContain(TOKEN);
      const res: ScaffoldResult = {
        created: ["README.md", "AGENTS.md", "CLAUDE.md"],
        existing: [],
      };
      const words = docsChangeWords({
        name: guideNameOf(name),
        res,
        written: res.created,
        removed: [],
        markerPath: null,
        guideChanges: [],
      });
      for (const text of [words.title, words.body, words.comment, words.list]) {
        expect(holdsPrivateText(text)).toBe(false);
        expect(text).not.toContain(TOKEN);
      }
      expect(words.body).toContain('"Team site"');
    });
  }
});

describe("w8-shared-repo, wave 8: a docs pull request says what it does (W8a-left-20)", () => {
  it("the first doc set: the standard docs from templates and the guide from the project's facts, listed apart, with no spec names", () => {
    const res: ScaffoldResult = {
      created: ["README.md", "docs/overview.md", "AGENTS.md", "CLAUDE.md"],
      existing: [],
    };
    const words = docsChangeWords({
      name: "Team site",
      res,
      written: [...res.created, ".forerunner/project.json"],
      removed: [],
      markerPath: ".forerunner/project.json",
      guideChanges: [],
    });
    expect(words.title).toBe("docs: add the standard project docs");
    expect(words.body).toBe(
      [
        'The standard project docs for "Team site", from templates for the files the repository lacked:\n- README.md\n- docs/overview.md',
        'The repository guide for "Team site", from the project\'s facts:\n- AGENTS.md\n- CLAUDE.md',
        // w8i-carried-minor (W8e-left-78 c): the marker under a heading that says what it is;
        // before, "- .forerunner/project.json" stood alone after a blank line.
        'The file that names "Team site" as this repository\'s Forerunner project:\n- .forerunner/project.json',
      ].join("\n\n"),
    );
    expect(words.comment).toBe(
      'Added the missing standard docs for "Team site":\n- README.md\n- docs/overview.md\n- AGENTS.md\n- CLAUDE.md\n- .forerunner/project.json',
    );
    expect(`${words.title} ${words.body}`).not.toMatch(/spec G\.5|scaffold/);
  });

  it("w8i-carried-minor (W8e-left-78 c): every other part has its heading: other files, the marker, files taken out", () => {
    const words = docsChangeWords({
      name: "Team site",
      res: { created: [], existing: ["README.md"] },
      written: ["docs/notes.md", ".forerunner/project.json"],
      removed: ["docs/status.md"],
      markerPath: ".forerunner/project.json",
      guideChanges: [],
    });
    expect(words.body).toBe(
      [
        'Other docs of "Team site":\n- docs/notes.md',
        'The file that names "Team site" as this repository\'s Forerunner project:\n- .forerunner/project.json',
        "Taken out:\n- docs/status.md",
      ].join("\n\n"),
    );
    // The comment's list is unchanged.
    expect(words.list).toBe(
      "- docs/notes.md\n- .forerunner/project.json\n- docs/status.md (taken out)",
    );
  });

  it("a guide refresh: 'docs: update AGENTS.md, the repository guide', with the lines of Forerunner's part that changed, never the scaffold's words", () => {
    const before = renderGuidePart(
      guideFactsOf(
        // The person's own choice; without it accepted work joins by itself (ADR 0130).
        { name: "Team site", goal: "A site", settings: { merge_mode: "you" } },
        { dir: null, defaultBranch: "main" },
      ),
    );
    const after = renderGuidePart(
      guideFactsOf(
        { name: "Team site", goal: "A site", settings: { merge_mode: "after_review" } },
        { dir: null, defaultBranch: "main" },
      ),
    );
    const changes = guideChangedLines(before, after);
    expect(changes).toEqual([
      "- The Forerunner that made this project merges the pull requests it opens itself once its critic accepted them.",
    ]);
    const res: ScaffoldResult = { created: [], existing: ["README.md"], updated: ["AGENTS.md"] };
    const words = docsChangeWords({
      name: "Team site",
      res,
      written: ["AGENTS.md"],
      removed: [],
      markerPath: null,
      guideChanges: changes,
    });
    expect(words.title).toBe("docs: update AGENTS.md, the repository guide");
    expect(words.list).toBe("- AGENTS.md");
    expect(words.body).toBe(
      "The repository guide for \"Team site\" follows the project's facts again:\n- AGENTS.md\n\nWhat changed in Forerunner's part of AGENTS.md:\n> - The Forerunner that made this project merges the pull requests it opens itself once its critic accepted them.",
    );
    expect(words.comment).toBe(
      'Updated the repository guide for "Team site":\n- AGENTS.md\n\nWhat changed in Forerunner\'s part of AGENTS.md:\n> - The Forerunner that made this project merges the pull requests it opens itself once its critic accepted them.',
    );
  });
});
