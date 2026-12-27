import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { ProjectCard } from "../src/api/client.ts";
import { createHarness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * ADR 0135: a project's folder and its GitHub repository kept in step, on its page: how they stand
 * in words, what waits and why, Bring in step now, Stop keeping in step, and Connect to GitHub
 * for a project that is in a folder only.
 */
type InStep = NonNullable<ProjectCard["inStep"]>;
const FOLDER = "/home/ada/Mein Laden";

function world(inStep: Partial<InStep> | null) {
  const harness = createHarness();
  const project = harness.daemon.state.projects.find((p) => p.id === "proj_beacon");
  if (!project) throw new Error("no Beacon");
  Object.assign(project, {
    repos: inStep ? [FOLDER, "ada/shop"] : [FOLDER],
    inStep: inStep && {
      repository: { fullName: "ada/shop", url: "https://github.com/ada/shop" },
      ...{
        state: "in_step",
        reason: null,
        at: new Date().toISOString(),
        working: false,
        paused: null,
      },
      ...{ stays: [], waiting: [], asked: [], pull: null },
      ...inStep,
    },
  });
  harness.daemon.state.folders.proj_beacon = FOLDER;
  renderApp("/projects/proj_beacon/summary", harness);
  return { harness, user: userEvent.setup() };
}

describe("a folder and GitHub kept in step, on the Overview (ADR 0135)", () => {
  it("in step: the repository and when; nothing about what there is nothing of; no Connect button", async () => {
    world({});
    const box = await screen.findByTestId("in-step");
    expect(within(box).getByTestId("in-step-line")).toHaveTextContent(/^In step with GitHub, /);
    expect(within(box).getByText("ada/shop").closest("a")).toHaveAttribute(
      "href",
      "https://github.com/ada/shop",
    );
    for (const id of ["asked", "waiting", "pull", "stays"])
      expect(within(box).queryByTestId(`in-step-${id}`)).toBeNull();
    expect(screen.queryByTestId("create-repo")).toBeNull();
  });

  it("is not plainly in step while something waits; says why nothing is copied for now", async () => {
    world({
      pull: { number: 7, url: "https://github.com/ada/shop/pull/7", note: null },
      paused: "A task is at work in the folder.",
    });
    const box = await screen.findByTestId("in-step");
    expect(within(box).getByTestId("in-step-line")).toHaveTextContent(
      /^In step with GitHub but for what is listed here, /,
    );
    expect(within(box).getByTestId("in-step-paused")).toHaveTextContent("A task is at work");
  });

  it("says what waits for a review, an answer and a merge, and which files stay and why", async () => {
    world({
      waiting: ["index.html"],
      asked: ["a.txt", "b.txt"],
      pull: { number: 7, url: "https://github.com/ada/shop/pull/7", note: "It needs a review." },
      stays: [
        { file: ".env", side: "folder", why: "its name says it holds a password or a key" },
        { file: "film.mp4", side: "github", why: "it is larger than 50 MB" },
      ],
    });
    const box = await screen.findByTestId("in-step");
    expect(within(box).getByTestId("in-step-waiting")).toHaveTextContent(
      "Goes to GitHub once the work is accepted: index.html.",
    );
    expect(within(box).getByTestId("in-step-asked")).toHaveTextContent(
      "Changed on both sides: a.txt, b.txt. Choose which version counts",
    );
    expect(within(box).getByTestId("in-step-pull")).toHaveTextContent(
      "The folder's changes wait on GitHub in pull request #7. It needs a review.",
    );
    const stays = within(box).getByTestId("in-step-stays");
    expect(stays).toHaveTextContent("2 files stay on one side");
    expect(stays).toHaveTextContent(
      ".env stays in your folder: its name says it holds a password or a key.",
    );
    expect(stays).toHaveTextContent("film.mp4 stays on GitHub: it is larger than 50 MB.");
  });

  it("in trouble: the reason and when they last agreed; Bring in step now runs a round", async () => {
    const { harness, user } = world({
      state: "waits",
      reason: "GitHub did not answer. It is tried again by itself.",
      at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
    });
    const line = await screen.findByTestId("in-step-line");
    expect(line).toHaveTextContent(
      "GitHub did not answer. It is tried again by itself. Last in step 3 h ago.",
    );
    await user.click(screen.getByTestId("in-step-now"));
    await waitFor(() =>
      expect(screen.getByTestId("in-step-line")).toHaveTextContent(/^In step with GitHub, /),
    );
    expect(postedCalls(harness, "/projects/proj_beacon/in-step")).toHaveLength(1);
  });

  it("Stop keeping in step runs repo.unlink", async () => {
    const { harness, user } = world({});
    await user.click(await screen.findByTestId("in-step-stop"));
    await waitFor(() => expect(postedCalls(harness, "/commands/execute")).toHaveLength(1));
    expect(postedCalls(harness, "/commands/execute")[0]?.body).toMatchObject({
      commands: [{ name: "repo.unlink", params: { project: "proj_beacon" } }],
      confirm: "tap",
    });
  });

  it("a project in a folder only: Connect to GitHub takes a repository the person has", async () => {
    const { harness, user } = world(null);
    const button = await screen.findByTestId("create-repo");
    expect(button).toHaveTextContent("Connect to GitHub");
    expect(screen.queryByTestId("in-step")).toBeNull();
    await user.click(button);
    const dialog = await screen.findByTestId("create-repo-dialog");
    expect(dialog).toHaveTextContent("the agents go on working there");
    expect(within(dialog).getByTestId("create-repo-name")).toHaveValue("beacon");
    await user.click(within(dialog).getByLabelText("Use one I have"));
    await user.type(within(dialog).getByTestId("link-repo-name"), "ada/shop");
    await user.click(within(dialog).getByText("Keep them in step"));
    await waitFor(() => expect(postedCalls(harness, "/commands/execute")).toHaveLength(1));
    expect(postedCalls(harness, "/commands/execute")[0]?.body).toMatchObject({
      commands: [{ name: "repo.link", params: { project: "proj_beacon", repository: "ada/shop" } }],
      confirm: "tap",
    });
  });
});
