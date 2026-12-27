import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createHarness, renderApp } from "./helpers.tsx";

/** ADR 0138: starting in the cloud, what it does and Stop, on the screens the person uses. */
const P = "proj_atlas";

async function openStart(harness = createHarness()) {
  const user = userEvent.setup();
  renderApp(`/projects/${P}`, harness);
  await screen.findByTestId("summary");
  await user.click(screen.getByTestId("start-session"));
  return { user, harness, dialog: await screen.findByTestId("start-session-dialog") };
}

describe("work in the cloud (ADR 0138)", () => {
  it("this PC is chosen first; the cloud says beside its name that the API key pays; the button names the limit", async () => {
    const { user, harness, dialog } = await openStart();
    const cloud = await within(dialog).findByRole("radio", { name: /In the cloud/ });
    expect(within(dialog).getByRole("radio", { name: /On this PC/ })).toBeChecked();
    await waitFor(() => expect(cloud).toBeEnabled());
    expect(dialog).toHaveTextContent("uses your API key and costs extra");
    expect(dialog).toHaveTextContent("your subscription does not cover it");
    await user.click(cloud);
    expect(within(dialog).getByTestId("start-cloud-tasks")).toHaveTextContent(
      "Write the menuWrite the prices",
    );
    const limit = within(dialog).getByLabelText(/Limit/);
    expect(limit).toHaveValue("3.00");
    const go = within(dialog).getByTestId("confirm-start-cloud");
    expect(go).toHaveTextContent("Start in the cloud, up to $3.00");
    await user.clear(limit);
    expect(go).toBeDisabled();
    await user.type(limit, "1.5");
    expect(go).toHaveTextContent("up to $1.50");
    await user.click(go);
    const card = await screen.findByTestId("cloud-work");
    expect(harness.daemon.state.cloudStarts).toEqual([{ projectId: P, limitUsdMicro: 1_500_000 }]);
    expect(card).toHaveTextContent('Working in the cloud on "Write the menu": 0 of 2 tasks done.');
    expect(card).toHaveTextContent(
      "Cloud · API key: $0.00 of $1.50. Just started. Your PC can be off.",
    );
    // An empty bar at the start: the browser's own looked full (seen in the real app).
    expect(within(card).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    // No second start beside it; Stop is there.
    expect(screen.queryByTestId("start-session")).toBeNull();
    await user.click(within(card).getByTestId("cloud-stop"));
    await waitFor(() => expect(card).toHaveTextContent("Stopping in the cloud"));
    expect(within(card).queryByTestId("cloud-stop")).toBeNull();
  });

  it("without an API key it is shown and cannot be chosen, with the way to add one", async () => {
    const harness = createHarness();
    Object.assign(harness.daemon.state.cloudCheck, {
      ...{ available: false, needsKey: true, why: "Work in the cloud needs an Anthropic API key." },
    });
    const { dialog } = await openStart(harness);
    const key = await within(dialog).findByTestId("start-cloud-key");
    expect(key).toHaveTextContent("Add an API key");
    expect(key).toHaveAttribute("href", expect.stringMatching(/\/settings#accounts$/));
    expect(within(dialog).getByRole("radio", { name: /In the cloud/ })).toBeDisabled();
    expect(dialog).toHaveTextContent("Needs an API key: your subscription does not cover it.");
  });

  it("when nothing can go, it says why and what stays here, with no button to press", async () => {
    const harness = createHarness();
    Object.assign(harness.daemon.state.cloudCheck, {
      available: false,
      why: "There is no task now that the cloud can do.",
      tasks: [],
      leftOut: ['"Call the printer" stays here: it is for you.'],
    });
    const { user, dialog } = await openStart(harness);
    const cloud = await within(dialog).findByRole("radio", { name: /In the cloud/ });
    await waitFor(() => expect(cloud).toBeEnabled());
    await user.click(cloud);
    expect(within(dialog).getByTestId("start-cloud-why")).toHaveTextContent("There is no task now");
    expect(within(dialog).getByTestId("start-cloud-left-out")).toHaveTextContent("it is for you");
    expect(within(dialog).getByTestId("confirm-start-cloud")).toBeDisabled();
  });

  it("work that cannot go on is given up only after a second yes, which says what is lost", async () => {
    const harness = createHarness();
    await harness.client.startCloud(P, 1_000_000);
    Object.assign(harness.daemon.state.cloud[P] ?? {}, {
      problem: "The API key was removed.",
      giveUp: "Nothing of it comes into the project.",
    });
    const user = userEvent.setup();
    renderApp(`/projects/${P}`, harness);
    const card = await screen.findByTestId("cloud-work");
    const press = () => user.click(within(card).getByRole("button", { name: "Give up this work" }));
    await press();
    const sure = await screen.findByTestId("cloud-give-up-confirm");
    expect(sure).toHaveTextContent("Nothing of it comes into the project. This cannot be undone.");
    await user.click(within(sure).getByRole("button", { name: "Keep it" }));
    expect(harness.daemon.state.cloud[P]).toBeDefined();
    await press();
    await user.click(await screen.findByRole("button", { name: "Give it up" }));
    await waitFor(() => expect(screen.queryByTestId("cloud-work")).toBeNull());
    expect(harness.daemon.state.cloud[P]).toBeUndefined();
  });

  it("the PC may be off only once everything is sent; work that is not added has no tick, and its reason shows", async () => {
    const harness = createHarness();
    await harness.client.startCloud(P, 1_000_000);
    const work = harness.daemon.state.cloud[P];
    if (!work) throw new Error("no work");
    work.state = "sending";
    renderApp(`/projects/${P}`, harness);
    expect(await screen.findByTestId("cloud-money")).toHaveTextContent(
      "Keep Forerunner open until it is sent.",
    );
    expect(screen.getByTestId("cloud-money")).not.toHaveTextContent("can be off");
    cleanup();
    Object.assign(work, { state: "here", live: false, canStop: false });
    Object.assign(work.tasks[0] ?? {}, { done: true, note: "You changed this task meanwhile." });
    renderApp(`/projects/${P}`, harness);
    const row = within(await screen.findByTestId("cloud-tasks")).getAllByRole("listitem")[0];
    expect(row).toBeVisible();
    expect(row).toHaveTextContent("Write the menu (You changed this task meanwhile)");
    expect(row).not.toHaveTextContent("✓");
  });

  it("a key that is gone leads to Settings", async () => {
    const harness = createHarness();
    await harness.client.startCloud(P, 1_000_000);
    Object.assign(harness.daemon.state.cloud[P] ?? {}, {
      ...{ problem: "Work in the cloud needs an Anthropic API key.", keyTrouble: true },
      ...{ canStop: false, giveUp: "Nothing of it comes into the project." },
    });
    renderApp(`/projects/${P}`, harness);
    expect(await screen.findByTestId("cloud-key")).toHaveAttribute(
      "href",
      expect.stringMatching(/\/settings#accounts$/),
    );
    expect(screen.queryByTestId("cloud-stop")).toBeNull();
  });

  it("a look at the cloud that fails says so and is tried again", async () => {
    const harness = createHarness();
    const look = harness.client.cloudCheck;
    let fails = true;
    harness.client.cloudCheck = (...a) =>
      fails ? Promise.reject(new Error("The disk is full.")) : look(...a);
    const { user, dialog } = await openStart(harness);
    const failed = await within(dialog).findByTestId("start-cloud-failed");
    expect(failed).toHaveTextContent("Could not be checked. The disk is full.");
    fails = false;
    await user.click(within(failed).getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(within(dialog).getByRole("radio", { name: /In the cloud/ })).toBeEnabled(),
    );
  });

  it("every page names the project the cloud works on, and Stop all from the palette stops it too", async () => {
    const harness = createHarness();
    await harness.client.startCloud("proj_beacon", 1_000_000);
    const user = userEvent.setup();
    renderApp("/inbox", harness);
    const line = await screen.findByTestId("run-cloud");
    expect(line).toHaveTextContent("In the cloud: 0 of 2 tasks done");
    expect(within(line).getByRole("link")).toHaveAttribute("href", "/projects/proj_beacon");
    await user.keyboard("{Control>}k{/Control}");
    await user.click(await screen.findByText(/^Stop all \(/));
    expect(await screen.findByTestId("kill-confirm")).toHaveTextContent(
      "The work in the cloud stops too: what is finished there is kept.",
    );
  });

  it("Home shows it on the project's card", async () => {
    const harness = createHarness();
    await harness.client.startCloud("proj_beacon", 1_000_000);
    renderApp("/", harness);
    await waitFor(() =>
      expect(screen.getAllByTestId("project-status").map((e) => e.textContent)).toContain(
        "In the cloud: 0 of 2 tasks done",
      ),
    );
  });
});
