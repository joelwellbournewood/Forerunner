import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createHarness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * w8f-journey, wave 8 (W8e-left-42): a brief whose work the project already holds (its own
 * tasks, another Forerunner's announced work, or work merged on GitHub). The planner leaves all
 * of it out, and the person reads that there is nothing new to plan and whose work holds it.
 * Before, the intake refused the empty plan and the project page said "Planning failed: Claude's
 * plan was missing its tasks." with Try again, which planned the same brief again.
 */
describe("w8f-journey, wave 8: Add to it with nothing new to plan (W8e-left-42)", () => {
  const SENTENCE =
    "Nothing new to plan: everything this brief asks for is already announced by ada's Forerunner.";

  it("Add to it lands on the project, which says the daemon's sentence: no 'Planning failed', no Try again, and no plan card in the Inbox", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.intakeNothingNew.proj_atlas = SENTENCE;
    const cardsBefore = harness.daemon.state.requests.length;
    renderApp("/", harness);
    await screen.findAllByTestId("project-card");
    await user.click(screen.getByTestId("new-project"));
    const dialog = await screen.findByTestId("new-project-dialog");
    await user.type(within(dialog).getByLabelText("Name"), "Shop");
    await user.type(within(dialog).getByLabelText(/Brief/), "Add a shop page.");
    await user.type(within(dialog).getByLabelText(/Repository link/), "org/atlas");
    await user.click(within(dialog).getByTestId("create-project"));
    await user.click(await within(dialog).findByTestId("offer-add"));
    // What the button sent: Add to it's brief, drafted in the background.
    await waitFor(() =>
      expect(postedCalls(harness, "/projects/proj_atlas/intake")).toEqual([
        expect.objectContaining({ body: { brief: "Add a shop page.", background: true } }),
      ]),
    );
    expect(await screen.findByTestId("project-header")).toHaveTextContent("Atlas");
    const banner = await screen.findByTestId("intake-banner");
    await waitFor(() => expect(banner).toHaveAttribute("data-state", "nothing_new"));
    expect(banner).toHaveTextContent(SENTENCE);
    expect(banner.textContent).toBe(SENTENCE);
    expect(screen.queryByText(/Planning failed/)).toBeNull();
    expect(screen.queryByTestId("intake-retry")).toBeNull();
    expect(harness.daemon.state.requests.length).toBe(cardsBefore);
  });

  it("the route's answer through the client: the nothing-new view with the sentence, and the status says nothing_new with it", async () => {
    const harness = createHarness();
    harness.daemon.state.intakeNothingNew.proj_atlas = SENTENCE;
    const view = await harness.client.proposeIntake("proj_atlas", { brief: "Add a shop page." });
    expect(view).toEqual({
      pending: false,
      projectId: "proj_atlas",
      nothingNew: SENTENCE,
      costUsdMicro: 0,
    });
    expect(await harness.client.intakeStatus("proj_atlas")).toMatchObject({
      state: "nothing_new",
      note: SENTENCE,
      error: null,
    });
  });
});

/**
 * w8g-journey-tail, wave 8 (W8f-left-41): the banner names only whose work holds the brief, in
 * the daemon's words (`nothingNewWords`, which the fake daemon says too): before, every holder
 * the planner's block quoted ("already in your tasks, announced by ada's Forerunner or merged on
 * GitHub." on Bob's page when only Ada's line held it), and a line of the person's own login
 * read "bob's Forerunner" on Bob's own screen.
 */
describe("w8g-journey-tail, wave 8: nothing new names only whose work holds the brief (W8f-left-41)", () => {
  it("the person's other computer holds it: the banner says so, exact, and nothing else", async () => {
    const harness = createHarness();
    harness.daemon.state.intakeNothingNew.proj_atlas = {
      tasks: false,
      announced: [{ login: "bob", yours: true }],
      merged: false,
    };
    const view = await harness.client.proposeIntake("proj_atlas", { brief: "Add a shop page." });
    const sentence =
      "Nothing new to plan: everything this brief asks for is already announced by your other computer.";
    expect(view).toEqual({
      pending: false,
      projectId: "proj_atlas",
      nothingNew: sentence,
      costUsdMicro: 0,
    });
    renderApp("/projects/proj_atlas", harness);
    const banner = await screen.findByTestId("intake-banner");
    expect(banner.textContent).toBe(sentence);
  });

  it("your tasks and ada's Forerunner hold it, GitHub's merged work does not: both, and only both", async () => {
    const harness = createHarness();
    harness.daemon.state.intakeNothingNew.proj_atlas = {
      tasks: true,
      announced: [{ login: "ada" }],
      merged: false,
    };
    await harness.client.proposeIntake("proj_atlas", { brief: "Add a shop page." });
    renderApp("/projects/proj_atlas", harness);
    const banner = await screen.findByTestId("intake-banner");
    expect(banner.textContent).toBe(
      "Nothing new to plan: everything this brief asks for is already in your tasks or announced by ada's Forerunner.",
    );
  });
});
