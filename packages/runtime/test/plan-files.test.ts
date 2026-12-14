import { describe, expect, it } from "vitest";
import {
  filesNamedIn,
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

  it("adds no wait a task already has through another task, and none that would make a loop", async () => {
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
    const { tasks: out, added } = await waitForPlannedFiles(loop, nothingThere);
    expect(added).toEqual([]);
    expect(out.map((t) => t.dependsOn)).toEqual([[], ["home"]]);
  });
});
