import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { repoNameFor } from "../src/pages/project/CreateRepoDialog.tsx";
import { createHarness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * U-037: a project without a repository offers "Create a repository" on its page. The dialog
 * runs the same `repo.create` command as Chat and the agent's Inbox card: the daemon answers
 * with the change card (the name, the account, private), and Yes creates and links it.
 */
describe("Create a repository (U-037)", () => {
  it("shows only for a project without a repository", async () => {
    renderApp("/projects/proj_atlas/summary");
    await screen.findByTestId("project-header");
    expect(screen.queryByTestId("create-repo")).not.toBeInTheDocument();
  });

  it("previews the card, creates on Yes, and the button goes once the project has one", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_beacon/summary", harness);
    await user.click(await screen.findByTestId("create-repo"));
    const dialog = await screen.findByTestId("create-repo-dialog");
    expect(within(dialog).getByTestId("create-repo-name")).toHaveValue("beacon");
    expect(within(dialog).getByTestId("create-repo-private")).toBeChecked();
    await user.click(within(dialog).getByTestId("create-repo-preview"));
    await waitFor(() => expect(postedCalls(harness, "/commands/execute")).toHaveLength(1));
    expect(postedCalls(harness, "/commands/execute")[0]?.body).toEqual({
      commands: [
        { name: "repo.create", params: { project: "proj_beacon", private: true, name: "beacon" } },
      ],
      wordsUsed: "Create a repository (project page)",
      source: "ui",
      projectId: "proj_beacon",
    });
    // The card says what will be created, where, and that it is private; nothing exists yet.
    const pending = await within(dialog).findByTestId("command-pending");
    expect(pending).toHaveTextContent("alice/beacon (private, under your GitHub account alice)");
    await user.click(within(dialog).getByTestId("command-yes"));
    await waitFor(() =>
      expect(
        harness.daemon.state.calls.filter(
          (c) => c.method === "POST" && /\/commands\/.+\/confirm$/.test(c.path),
        ),
      ).toHaveLength(1),
    );
    const confirm = harness.daemon.state.calls.find(
      (c) => c.method === "POST" && /\/commands\/.+\/confirm$/.test(c.path),
    );
    expect(confirm?.body).toEqual({ answer: "tap" });
    expect(await within(dialog).findByTestId("command-sentence")).toBeInTheDocument();
    // The project now has its repository: the page no longer offers to create one.
    await waitFor(() => expect(screen.queryByTestId("create-repo")).not.toBeInTheDocument());
  });

  it("No leaves the project without a repository", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_beacon/summary", harness);
    await user.click(await screen.findByTestId("create-repo"));
    const dialog = await screen.findByTestId("create-repo-dialog");
    await user.click(within(dialog).getByTestId("create-repo-preview"));
    await user.click(await within(dialog).findByTestId("command-no"));
    await waitFor(() =>
      expect(
        harness.daemon.state.calls.find(
          (c) => c.method === "POST" && /\/commands\/.+\/confirm$/.test(c.path),
        )?.body,
      ).toEqual({ answer: "no" }),
    );
    expect(screen.getByTestId("create-repo")).toBeInTheDocument();
  });

  for (const how of ["the × button", "Escape"] as const) {
    it(`closing the dialog with ${how} after Preview answers its card No: nothing is left open in the Inbox (leftovers7-tailmerge, TM-8)`, async () => {
      const user = userEvent.setup();
      const harness = createHarness();
      renderApp("/projects/proj_beacon/summary", harness);
      await user.click(await screen.findByTestId("create-repo"));
      const dialog = await screen.findByTestId("create-repo-dialog");
      await user.click(within(dialog).getByTestId("create-repo-preview"));
      await within(dialog).findByTestId("command-pending");
      const confirms = () =>
        harness.daemon.state.calls.filter(
          (c) => c.method === "POST" && /\/commands\/.+\/confirm$/.test(c.path),
        );
      expect(confirms()).toEqual([]);
      // Escape on a <dialog> is the browser's "cancel" event (jsdom does not send it for a key).
      if (how === "Escape") fireEvent(dialog, new Event("cancel", { cancelable: true }));
      else await user.click(within(dialog).getByRole("button", { name: "Close" }));
      // Before: the dialog closed and its card stayed open in the Inbox.
      await waitFor(() => expect(confirms()).toHaveLength(1));
      expect(confirms()[0]?.body).toEqual({ answer: "no" });
      expect(screen.getByTestId("create-repo")).toBeInTheDocument();
    });
  }

  it("names the repository as the daemon does", () => {
    expect(repoNameFor("Garden Planner")).toBe("garden-planner");
    expect(repoNameFor("Zürich Café: v2!")).toBe("zurich-cafe-v2");
  });
});

/**
 * w8i-words-nc, wave 8 (W8e-left-72): what the Create a repository dialog shows when GitHub
 * refuses the repository after the Yes, in the daemon's words (the fake reads the daemon's
 * `repo-create-words.ts`; real-daemon-repository.test.ts 'w8i-words-nc, wave 8: repository create's
 * refusals say their own cause' has the same sentences on the http stand-in).
 */
describe("w8i-words-nc, wave 8: Create a repository's refusals say their own cause (W8e-left-72)", () => {
  const cases: [string, { status: number; message?: string } | { firstPush: true }, string][] = [
    [
      "a name the account already has",
      { status: 422, message: "Repository creation failed." },
      "A repository named beacon already exists on alice; choose another name.",
    ],
    [
      "a token without Administration: write",
      { status: 403, message: "Resource not accessible by personal access token" },
      "Your GitHub token may not create repositories. Give it Administration: write (a fine-grained token) or the repo scope (a classic token), then try again.",
    ],
    [
      "a first push that failed",
      { firstPush: true },
      "alice/beacon was created on GitHub, but the project's folder could not be pushed to it, so it is not linked to the project. Push the folder to it yourself and link it, or delete it on GitHub.",
    ],
  ];
  for (const [what, fails, said] of cases)
    it(`${what}: the dialog says it in words after Yes`, async () => {
      const user = userEvent.setup();
      const harness = createHarness();
      harness.daemon.state.repoCreateFails = fails;
      renderApp("/projects/proj_beacon/summary", harness);
      await user.click(await screen.findByTestId("create-repo"));
      const dialog = await screen.findByTestId("create-repo-dialog");
      await user.click(within(dialog).getByTestId("create-repo-preview"));
      await user.click(await within(dialog).findByTestId("command-yes"));
      await waitFor(() => expect(dialog).toHaveTextContent(said));
      expect(dialog).not.toHaveTextContent(/-> 4\d\d|Resource not accessible|POST /);
      // Nothing was linked: the page still offers to create one.
      expect(screen.getByTestId("create-repo")).toBeInTheDocument();
    });
});

/**
 * w8i-tests-carried, wave 8 (W8e-left-71; W8d-left-27): the person types an organization they may
 * not create repositories in as the owner; GitHub's organization route answers 404. The dialog
 * says it in the daemon's words (real-daemon-repository.test.ts 'Create a repository in an
 * organization you may not create in' has the same sentence on the http stand-in), and what the
 * card sends names that owner.
 */
describe("w8i-tests-carried, wave 8: Create a repository in an organization you may not create in (W8e-left-71)", () => {
  it("owner 'team', GitHub's 404: the organization's sentence after Yes, with what to ask its owner for", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.repoCreateFails = { status: 404, message: "Not Found" };
    renderApp("/projects/proj_beacon/summary", harness);
    await user.click(await screen.findByTestId("create-repo"));
    const dialog = await screen.findByTestId("create-repo-dialog");
    const owner = within(dialog).getByTestId("create-repo-owner");
    await user.clear(owner);
    await user.type(owner, "team");
    await user.click(within(dialog).getByTestId("create-repo-preview"));
    await user.click(await within(dialog).findByTestId("command-yes"));
    await waitFor(() =>
      expect(dialog).toHaveTextContent(
        "Your GitHub account cannot create repositories in the organization team. Ask an owner of team to let members create repositories, or to create team/beacon and give you write access.",
      ),
    );
    expect(dialog).not.toHaveTextContent(/-> 40\d|Not Found|POST |\/orgs\//);
    const sent = harness.daemon.state.calls.find(
      (c) =>
        c.path === "/commands/execute" &&
        JSON.stringify(c.body).includes('"repo.create"') &&
        JSON.stringify(c.body).includes('"team"'),
    );
    expect(sent, "the card names the owner the person typed").toBeDefined();
    expect(screen.getByTestId("create-repo")).toBeInTheDocument();
  });
});
