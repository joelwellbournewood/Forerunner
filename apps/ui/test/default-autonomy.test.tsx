import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createHarness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * New projects use the person's default autonomy (U-058): Settings saved it, yet a project
 * created in the app always started at 2. The dialog sends no level; the daemon reads the
 * default (its real-daemon case is in real-daemon-core.test.ts).
 */
describe("new projects start at the default autonomy (U-058)", () => {
  it("Settings → default autonomy 3, then New project: the project starts at autonomy 3, which Settings names (design §2: not on the header)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/settings", harness);
    const rows = await screen.findAllByTestId("setting-row");
    const row = rows.find((r) => r.dataset.key === "human.default_autonomy") as HTMLElement;
    expect(within(row).getByTestId("setting-label")).toHaveTextContent(
      "Default autonomy for new projects",
    );
    await user.click(within(row).getByTestId("setting-change"));
    const dialog = await screen.findByTestId("setting-dialog");
    await user.selectOptions(within(dialog).getByTestId("setting-value"), "3");
    await user.click(within(dialog).getByTestId("setting-apply"));
    const pending = await within(dialog).findByTestId("command-pending");
    await user.click(within(pending).getByTestId("command-yes"));
    await within(dialog).findByTestId("command-done");
    // U-133: the row behind the dialog has the new value before the dialog is closed.
    await waitFor(() =>
      expect(
        screen
          .getAllByTestId("setting-row")
          .find((r) => r.dataset.key === "human.default_autonomy"),
      ).toHaveTextContent("Trusted"),
    );
    await user.click(within(dialog).getByTestId("command-close"));

    await user.click(screen.getByTestId("active-project"));
    await user.click(await screen.findByText("+ New project"));
    const create = await screen.findByTestId("new-project-dialog");
    await user.type(within(create).getByLabelText("Name"), "Gamma");
    await user.type(within(create).getByLabelText(/Goal/), "Ship it");
    await user.click(within(create).getByTestId("create-project"));
    await waitFor(() => expect(postedCalls(harness, "/projects")).toHaveLength(1));
    // The dialog names no level: the person's default applies.
    expect(postedCalls(harness, "/projects")[0]?.body).not.toHaveProperty("autonomyLevel");
    expect(await screen.findByTestId("project-header")).toHaveTextContent("Gamma");
    // Design §2: autonomy is not on the project header; Settings names it.
    expect(screen.getByTestId("project-header")).not.toHaveTextContent(/autonomy/i);
    await user.click(screen.getByRole("link", { name: "Settings" }));
    const settingRows = await screen.findAllByTestId("setting-row");
    const gamma = settingRows.find(
      (r) =>
        r.dataset.key === "project.autonomy" &&
        within(r).getByTestId("setting-scope").textContent === "Gamma",
    ) as HTMLElement;
    expect(within(gamma).getByTestId("setting-value-cell")).toHaveTextContent("Trusted");
  });
});

/**
 * A name another project has (wave 1's handoff): `POST /projects` answered 500 `internal`
 * "UNIQUE constraint failed: project.name". Now a sentence with a stable code, nothing
 * written, and the dialog stays open with the sentence (the route's case is in
 * real-daemon-core.test.ts).
 */
describe("a new project with a name another project has", () => {
  it("says so in a sentence and keeps the dialog open", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/", harness);
    await user.click(await screen.findByTestId("active-project"));
    await user.click(await screen.findByText("+ New project"));
    const create = await screen.findByTestId("new-project-dialog");
    await user.type(within(create).getByLabelText("Name"), "Atlas");
    await user.type(within(create).getByLabelText(/Goal/), "Another one");
    await user.click(within(create).getByTestId("create-project"));
    expect(
      await within(create).findByText(
        'There is already a project called "Atlas". Pick another name.',
      ),
    ).toBeInTheDocument();
    expect(within(create).queryByText(/UNIQUE|constraint|internal/i)).toBeNull();
    expect(screen.getByTestId("new-project-dialog")).toBeInTheDocument();
  });
});
