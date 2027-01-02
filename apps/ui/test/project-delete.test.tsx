import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createHarness, postedCalls, renderApp } from "./helpers.tsx";

/** Deleting a project from its card or its page, and restoring it (ADR 0095). */

describe("deleting a project", () => {
  it("asks first, removes the card, and restores it from Deleted projects", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/", harness);
    const cards = await screen.findAllByTestId("project-card");
    const card = cards[0] as HTMLElement;
    const id = card.dataset.projectId as string;
    const ids = () => screen.getAllByTestId("project-card").map((c) => c.dataset.projectId);
    expect(screen.queryByTestId("deleted-projects")).toBeNull();

    await user.click(within(card).getByTestId("delete-project"));
    await user.click(within(await screen.findByTestId("delete-project-dialog")).getByText("Keep"));
    expect(postedCalls(harness, "/commands/execute")).toHaveLength(0);

    await user.click(within(card).getByTestId("delete-project"));
    await user.click(await screen.findByTestId("delete-project-confirm"));
    await waitFor(() => expect(ids()).not.toContain(id));
    expect(postedCalls(harness, "/commands/execute")[0]?.body).toMatchObject({
      commands: [{ name: "project.archive", params: { project: id } }],
      confirm: "tap",
    });

    const deleted = await screen.findByTestId("deleted-projects");
    await user.click(within(deleted).getByText(/Deleted projects \(1\)/));
    await user.click(within(deleted).getByTestId("restore-project"));
    await waitFor(() => expect(ids()).toContain(id));
    await waitFor(() => expect(screen.queryByTestId("deleted-projects")).toBeNull());
  });

  it("shows why it was refused and keeps the project", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const project = harness.daemon.state.projects[0];
    if (!project) throw new Error("fixture");
    harness.daemon.state.runningProjectIds.add(project.id);
    renderApp(`/projects/${project.id}/summary`, harness);
    await user.click(await screen.findByTestId("delete-project"));
    await user.click(await screen.findByTestId("delete-project-confirm"));
    expect(await screen.findByTestId("delete-project-error")).toHaveTextContent(
      "a session is running",
    );
    expect(project.status).not.toBe("archived");
  });
});
