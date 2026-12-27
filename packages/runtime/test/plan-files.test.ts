import { describe, expect, it } from "vitest";
import {
  filesNamedIn,
  filesNeededIn,
  filesWrittenBy,
  type PlanFilesTask,
  waitForPlannedFiles,
} from "../src/session/plan-files.ts";

/**
 * U-110 (X-6): the plan check before Approve. A task whose check names a file that is not on the
 * default branch and that another task of the plan writes waits for that task. The boundary case
 * (the planner stand-in, the plan card, Approve and the runs) is
 * apps/ui/test/real-daemon-plan-files.test.ts; these are the rule's edges.
 */

const task = (
  key: string,
  title: string,
  criteria: string[],
  dependsOn: string[] = [],
  outcome = "",
): PlanFilesTask => ({ key, title, outcome, acceptanceCriteria: criteria, dependsOn });

const nothingThere = async () => false;

describe("U-110: a task waits for the task that writes a file its check names (X-6)", () => {
  it("names files with an extension, paths included, and leaves web addresses and .. out", () => {
    expect(
      filesNamedIn(
        "sitemap.xml names index.html and site/about.html; see https://example.test/x.html, www.example.test/y.css and ../up.md (README.md).",
      ),
    ).toEqual(["sitemap.xml", "index.html", "site/about.html", "README.md"]);
    expect(
      filesWrittenBy({ title: "Write the README", outcome: "README.md explains the site" }),
    ).toEqual(["README.md"]);
    expect(
      filesWrittenBy({ title: "Create index.html", outcome: "index.html links styles.css" }),
    ).toEqual(["index.html"]);
  });

  it("a file a check only rules out is not needed: two pages that stand alone do not wait", async () => {
    for (const c of [
      "The file contains no href or src pointing to safety.html or to any other file or site",
      "It contains no link or reference to safety.html",
      "It does not link to meetings.html or safety.html",
      "The page works; it mustn't mention safety.html",
      "Nothing is changed in safety.html",
    ])
      expect(filesNeededIn(c), c).toEqual([]);
    for (const c of [
      "No console errors. The page links to safety.html",
      "The menu links to safety.html, with no broken links",
      "It not only links to safety.html but quotes it",
      "safety.html is never empty",
    ])
      expect(filesNeededIn(c), c).toEqual(["safety.html"]);
    const page = (key: string, other: string) => ({
      ...{ key, title: `Build ${key}.html`, outcome: `${key}.html is there`, dependsOn: [] },
      acceptanceCriteria: [`The file has no href pointing to ${other}.html`],
    });
    const plan = [page("safety", "meetings"), page("meetings", "safety")];
    const r = await waitForPlannedFiles(plan, async () => false);
    expect(r).toEqual({ tasks: plan, added: [], changed: [] });
  });

  it("adds the wait, once, for each task writing the file; a task's own file and a file on the default branch add none", async () => {
    const tasks = [
      task("home", "Create the home page in index.html", ["index.html exists"]),
      task("map", "List the pages in sitemap.xml", ["sitemap.xml exists and names index.html"]),
      task("readme", "Write README.md", [
        "README.md explains how to open index.html",
        "LICENSE.txt is named",
      ]),
    ];
    const { tasks: out, added } = await waitForPlannedFiles(tasks, nothingThere);
    expect(out.map((t) => t.dependsOn)).toEqual([[], ["home"], ["home"]]);
    expect(added).toEqual([
      { task: "map", after: "home", file: "index.html" },
      { task: "readme", after: "home", file: "index.html" },
    ]);
    // The tasks given are not changed.
    expect(tasks.map((t) => t.dependsOn)).toEqual([[], [], []]);
    // index.html is on the default branch already: nothing waits.
    const there = await waitForPlannedFiles(tasks, async (p) => p === "index.html");
    expect(there.added).toEqual([]);
    // A file the branch cannot be read for counts as not there.
    const unread = await waitForPlannedFiles(tasks, async () => {
      throw new Error("GitHub did not answer");
    });
    expect(unread.added.map((a) => a.task)).toEqual(["map", "readme"]);
  });

  it("adds no wait a task already has through another task, and none that would make a loop: that check says where the file comes from", async () => {
    const chain = [
      task("home", "Create index.html", ["index.html exists"]),
      task("style", "Style the site in styles.css", ["styles.css exists"], ["home"]),
      task("map", "List the pages in sitemap.xml", ["sitemap.xml names index.html"], ["style"]),
    ];
    expect((await waitForPlannedFiles(chain, nothingThere)).added).toEqual([]);
    const loop = [
      task("home", "Create index.html", ["index.html links styles.css"]),
      task("style", "Style the site in styles.css", ["styles.css styles index.html"], ["home"]),
    ];
    const { tasks: out, added, changed } = await waitForPlannedFiles(loop, nothingThere);
    expect(added).toEqual([]);
    expect(out.map((t) => t.dependsOn)).toEqual([[], ["home"]]);
    // U-110 fixup: the wait would make a loop, so the check changes instead.
    const note =
      '(styles.css comes from the task "Style the site in styles.css" and may not be there yet)';
    expect(out.map((t) => t.acceptanceCriteria)).toEqual([
      [`index.html links styles.css ${note}`],
      ["styles.css styles index.html"],
    ]);
    expect(changed).toEqual([
      {
        task: "home",
        after: "style",
        file: "styles.css",
        criterion: `index.html links styles.css ${note}`,
      },
    ]);
    // The tasks given are not changed.
    expect(loop[0]?.acceptanceCriteria).toEqual(["index.html links styles.css"]);
  });

  it("a plan whose pages name each other (the reviewer's three pages): the home page waits for the two it links, and their checks say index.html comes from the home page's task", async () => {
    const pages = [
      task("home", "Create the home page in index.html", [
        "index.html links about.html and contact.html.",
      ]),
      task("about", "Write the about page in about.html", ["about.html links back to index.html"]),
      task("contact", "Write the contact page in contact.html", [
        "contact.html links back to index.html",
        "contact.html has a form",
      ]),
    ];
    const { tasks: out, added, changed } = await waitForPlannedFiles(pages, nothingThere);
    expect(out.map((t) => [t.key, t.dependsOn])).toEqual([
      ["home", ["about", "contact"]],
      ["about", []],
      ["contact", []],
    ]);
    expect(added.map((a) => `${a.task}>${a.after}`)).toEqual(["home>about", "home>contact"]);
    const note =
      '(index.html comes from the task "Create the home page in index.html" and may not be there yet)';
    expect(out.map((t) => t.acceptanceCriteria)).toEqual([
      ["index.html links about.html and contact.html."],
      [`about.html links back to index.html ${note}`],
      [`contact.html links back to index.html ${note}`, "contact.html has a form"],
    ]);
    expect(changed.map((c) => `${c.task}<${c.after}:${c.file}`)).toEqual([
      "about<home:index.html",
      "contact<home:index.html",
    ]);
    // Checked again, nothing is added or changed twice.
    const again = await waitForPlannedFiles(out, nothingThere);
    expect(again.added).toEqual([]);
    expect(again.changed).toEqual([]);
    expect(again.tasks.map((t) => t.acceptanceCriteria)).toEqual(
      out.map((t) => t.acceptanceCriteria),
    );
  });
});
