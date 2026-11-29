// @vitest-environment node

import { describe, expect, it } from "vitest";
import { forerunnerMarker } from "../../../packages/capabilities/src/githost/pr-executor.ts";
import { composeTwo } from "./two-installs.ts";

/**
 * w8-feed-tail, wave 8 (two people's Forerunners as people run them, validation rule 11): what
 * you see of the other person's Forerunner can be trusted. Its own file beside
 * two-installs-feed.test.ts (the same harness, `composeTwo`), so its composed cases run in their
 * own worker.
 */
describe("w8-feed-tail, wave 8: only people who can write to the repository count (W8d-left-2)", () => {
  it("memory: two forgers' pull requests with the project's and a task's marks (a NONE account's fork, a read-only collaborator's fork and the read-only collaborator's branch of the repository) reach neither home's rows, 'On GitHub' block, brief or plan-only read, and neither home writes to them", async () => {
    const two = await composeTwo({ host: "memory" });
    try {
      const { ada, bob } = two;
      const host = two.memory;
      if (!host) throw new Error("memory host");
      // The repository's roles as its Settings give them: ada and bob write, carol read only;
      // mallory has no role at all.
      host.setCollaboratorRole(two.repo, "ada", "write");
      host.setCollaboratorRole(two.repo, "bob", "write");
      host.setCollaboratorRole(two.repo, "carol", "read");
      const made = await ada.client.createProject({
        name: "Team site",
        goal: "A small site for the team",
        repos: ["team/shared"],
      });
      await bob.client.createProject({
        name: "Bob's site",
        goal: "The team's site",
        repos: ["team/shared"],
        switch: true,
        together: { project: made.id },
      });
      const body = (task: string) =>
        `Write the about page in about.md.\n\n${forerunnerMarker({ project: made.id, task })}`;
      for (const login of ["mallory", "carol"]) {
        await host.asLogin(login).putFile(two.repo, {
          path: `${login}.md`,
          content: `# ${login}\n`,
          message: login,
          branch: `fr/${login}-about`,
        });
      }
      const forged = [
        await host.openForkPullRequest(two.repo, "mallory", {
          title: "Write the about page in about.md",
          body: body("t-mallory"),
          head: "fr/mallory-about",
        }),
        await host.openForkPullRequest(two.repo, "carol", {
          title: "Write the about page in about.md",
          body: body("t-carol"),
          head: "fr/carol-about",
        }),
      ];
      // The read-only collaborator's pull request from a branch of the repository itself.
      await host.asLogin("carol").putFile(two.repo, {
        path: "carol2.md",
        content: "# carol\n",
        message: "carol",
        branch: "fr/carol-team",
      });
      forged.push(
        await host.asLogin("carol").createPullRequest(two.repo, {
          title: "Write the team page in team.md",
          body: body("t-carol-2"),
          head: "fr/carol-team",
          base: "main",
        }),
      );
      expect(forged.map((p) => [p.authorAssociation, p.headRepo])).toEqual([
        ["NONE", "mallory/shared"],
        ["COLLABORATOR", "carol/shared"],
        ["COLLABORATOR", "team/shared"],
      ]);
      const numbers = forged.map((p) => p.number);
      for (const home of [ada, bob]) {
        const project = await home.rt.store.project.mustGet(made.id);
        // The Overview's rows: none of them, as 'other' or any other kind.
        const listing = await home.client.projectPullRequests(made.id);
        expect(
          listing.waiting.filter((r) => numbers.includes(r.number)),
          JSON.stringify(listing.waiting),
        ).toEqual([]);
        // The reader (the 'On GitHub' block, every brief, the plan-only block and the overlap
        // check all read this): no Waiting for Merge line of theirs.
        const read = await home.rt.statusBoard.readBoard(project);
        expect(
          (read.read?.announced ?? []).filter((l) => l.number && numbers.includes(l.number)),
        ).toEqual([]);
        await home.rt.githubFeed.poll(project);
        const view = await home.client.onGitHub(made.id);
        expect(JSON.stringify(view)).not.toMatch(/mallory|carol/);
      }
      for (const login of ["ada", "bob"])
        expect(two.writesBy(login).filter((w) => w.number && numbers.includes(w.number))).toEqual(
          [],
        );
    } finally {
      await two.close();
    }
  }, 300_000);
});
