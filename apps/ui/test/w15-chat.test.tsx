import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createHarness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * w15-chat (wave 15): the screens of this area as the person clicks them, against the fake
 * daemon (which mirrors the daemon's words; the routes are in real-daemon-tasks.test.ts,
 * "w15-chat, wave 15").
 */
describe("w15-chat, wave 15", () => {
  // W15-34: Changes showed the undo's change card (risk, scope, "no undo", "This cannot be
  // undone.") under "Undoing this puts a value back …"; now the one question the Inbox shows.
  it("Changes: an undo that waits for a yes shows its one question with Yes and No, no card rows (W15-34)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const lowered = await harness.client.executeCommands({
      commands: [{ name: "budget.set", params: { scope: "month", amountUsd: 100 } }],
      source: "ui",
      confirm: "tap",
    });
    renderApp("/changes", harness);
    const row = (await screen.findAllByTestId("change")).find(
      (r) => r.dataset.changeId === lowered.changeLogId,
    ) as HTMLElement;
    await user.click(within(row).getByTestId("change-undo"));
    await waitFor(() =>
      expect(postedCalls(harness, `/changes/${lowered.changeLogId}/undo`)).toHaveLength(1),
    );
    const asking = await screen.findByTestId("changes-undo-pending");
    expect(within(asking).getByTestId("command-readback")).toHaveTextContent(
      // W15B-16 (w15-words): the fake says the daemon's sentence ("the monthly cap").
      // W15B-24 (w15-words): in the app the short form reads "Confirm on this device." too.
      /^Take back "Lowered the monthly cap from \$150(\.00)? to \$100(\.00)?"\? Confirm on this device\.$/,
    );
    expect(within(asking).queryByTestId("card-old")).not.toBeInTheDocument();
    expect(within(asking).queryByTestId("card-undo")).not.toBeInTheDocument();
    expect(asking).not.toHaveTextContent(/undo:|cannot be undone|Risk: |Scope: /);
    expect(within(asking).getByTestId("command-yes")).toBeInTheDocument();
    expect(within(asking).getByTestId("command-no")).toBeInTheDocument();
  });

  // W15-36: one click on Create project wrote two things: the creation, then a project.switch
  // ("Switched the active project to …"), whose row was the one Changes offered to undo.
  it("New project makes the new project active in one command: one Changes row, no project.switch (W15-36)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const before = harness.daemon.state.changes.length;
    renderApp("/", harness);
    await screen.findAllByTestId("project-card");
    await user.click(screen.getByTestId("new-project"));
    const dialog = await screen.findByTestId("new-project-dialog");
    await user.type(within(dialog).getByLabelText("Name"), "Garden club");
    await user.type(within(dialog).getByLabelText(/Goal/), "A page for the club");
    await user.click(within(dialog).getByTestId("create-project"));
    await waitFor(() => expect(postedCalls(harness, "/projects")).toHaveLength(1));
    expect(postedCalls(harness, "/projects")[0]?.body).toEqual({
      name: "Garden club",
      goal: "A page for the club",
      switch: true,
    });
    await waitFor(() =>
      expect(screen.getByTestId("active-project")).toHaveTextContent("Garden club"),
    );
    // No second command: the switch is the creation's.
    expect(
      postedCalls(harness, "/commands/execute").filter((c) =>
        JSON.stringify(c.body).includes("project.switch"),
      ),
    ).toEqual([]);
    expect(harness.daemon.state.changes.length - before).toBe(1);
    expect(harness.daemon.state.changes[0]?.sentence).toBe(
      "Created the project Garden club and made it the active project. Undo.",
    );
  });

  // W15-36, review of the fix (bench): after Undo on the New project row, Changes labelled the
  // removed project's rows with its id, as a link that opened it as a live project; and a
  // change made by another person showed that person's id.
  it("Changes names a removed project in words, without a link, and every person by name (W15-36)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const created = await harness.client.createProject({
      name: "Garden club",
      goal: "A page for the club",
      switch: true,
    });
    const creation = harness.daemon.state.changes[0];
    harness.daemon.state.changes.unshift({
      ...(creation as NonNullable<typeof creation>),
      id: "chg_mara",
      humanId: "hum_mara",
      humanName: "Mara",
      projectId: "proj_atlas",
      source: "chat",
      sentence: 'Paused "Write the landing page" on Atlas. Undo.',
      commands: [{ name: "task.transition", params: {} }],
    });
    renderApp("/changes", harness);
    let rows = await screen.findAllByTestId("change");
    const row = rows.find((r) => r.dataset.changeId === creation?.id) as HTMLElement;
    expect(within(row).getByTestId("change-project")).toHaveTextContent(/^Garden club$/);
    await user.click(within(row).getByTestId("change-undo"));
    await waitFor(() =>
      expect(within(row).getByTestId("change-project")).toHaveTextContent(
        /^Garden club \(removed\)$/,
      ),
    );
    rows = screen.getAllByTestId("change");
    const removed = rows.find((r) => r.dataset.changeId === creation?.id) as HTMLElement;
    // Plain words: no link to the removed project, and no id anywhere on the page.
    expect(within(removed).getByTestId("change-project").closest("a")).toBeNull();
    expect(document.querySelector(`a[href*="${created.id}"]`)).toBeNull();
    expect(document.body.textContent ?? "").not.toContain(created.id);
    const mara = rows.find((r) => r.dataset.changeId === "chg_mara") as HTMLElement;
    expect(mara).toHaveTextContent(/Mara · /);
    expect(document.body.textContent ?? "").not.toContain("hum_mara");
  });

  // W15-47 (design §5 rule 7, "Never USD"): fast mode's row and card were the one place in
  // Settings that still quoted USD ("at USD 8 / 40 per million input / output tokens").
  it("Settings shows no currency code anywhere, Advanced open; fast mode's price reads in dollars (W15-47)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.fastMode = { proj_atlas: false, proj_beacon: true };
    renderApp("/settings", harness);
    await screen.findByTestId("settings-basics");
    await user.click(screen.getByTestId("settings-advanced-summary"));
    const card = await screen.findByTestId("fast-mode-card");
    await within(card).findAllByTestId("fast-mode-row");
    expect(within(card).getByTestId("fast-mode-effect")).toHaveTextContent(
      "at about $8.00 / $40.00 per million input / output tokens instead of $4.00 / $20.00",
    );
    await waitFor(() => expect(screen.getAllByTestId("setting-row").length).toBeGreaterThan(4));
    expect(document.body.textContent ?? "").not.toMatch(/USD/);
  });

  // W15-48 (live check 2): every Changes row ended in "task.transition · before / after", a
  // disclosure of the raw commands and the before and after as JSON.
  it("Changes rows show no command name, no 'before / after' and no JSON (W15-48)", async () => {
    const harness = createHarness();
    harness.daemon.state.changes.unshift({
      ...(harness.daemon.state.changes[0] as (typeof harness.daemon.state.changes)[number]),
      id: "chg_move",
      source: "ui",
      wordsUsed: "Tasks: Pause",
      commands: [{ name: "task.transition", params: { task: "task_1", to: "needs_human" } }],
      sentence: 'Paused "Write the landing page" on Atlas. Undo.',
      undoState: "undoable",
      expiresAt: null,
      before: { status: "ready" },
      after: { status: "needs_human", withdrawn_requests: [] },
    });
    renderApp("/changes", harness);
    const rows = await screen.findAllByTestId("change");
    const move = rows.find((r) => r.dataset.changeId === "chg_move") as HTMLElement;
    expect(within(move).getByTestId("change-sentence")).toHaveTextContent(
      'Paused "Write the landing page" on Atlas.',
    );
    // Where it came from in words, not the stored "ui"; no stored scope ("session", "global").
    expect(within(move).getByTestId("change-source")).toHaveTextContent(/^In the app$/);
    const voice = rows.find((r) => r.dataset.source === "voice") as HTMLElement;
    expect(within(voice).getByTestId("change-source")).toHaveTextContent(/^Voice$/);
    for (const row of rows) {
      expect(within(row).queryByText(/^(ui|palette|session|project|global)$/)).toBeNull();
      const text = row.textContent ?? "";
      expect(text).not.toMatch(/\b[a-z_]+\.[a-z_]+\b/);
      expect(text).not.toMatch(/before \/ after|no command/i);
      expect(text).not.toMatch(/[{}]|"[a-z_]+":/);
      expect(row.querySelector("details, pre")).toBeNull();
    }
  });
});
