import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { TASKS } from "./fixtures.ts";
import { createHarness, type Harness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * w8h-start-tests, wave 8 (W8h): the start-money tail's tests bundle, on the screens the person
 * uses (the fake daemon answers as the daemon does; each case has its real-daemon twin in
 * real-daemon-*.test.ts, describe blocks named 'w8h-start-tests, wave 8').
 */

const rowOf = async (id: string) =>
  (await screen.findAllByTestId("task-row")).find(
    (r) => r.getAttribute("data-task-id") === id,
  ) as HTMLElement;

/** Atlas with no budget of its own, as a new project is. */
function withoutBudget(): Harness {
  const harness = createHarness();
  const atlas = harness.daemon.state.projects.find((p) => p.id === "proj_atlas");
  if (!atlas) throw new Error("no proj_atlas");
  atlas.budget = { usdMicro: 0 };
  return harness;
}

/**
 * W8h-st2-typedbudget (never cut: money): a budget the person types for a task reaches the daemon
 * as typed, on every screen that asks for one, and reads back as typed.
 */
describe("w8h-start-tests, wave 8: a typed task budget is sent as typed (W8h-st2-typedbudget)", () => {
  it("New task on a project with no budget: a typed $1 is sent as $1.00, and the row reads $1.00 budget", async () => {
    const user = userEvent.setup();
    const harness = withoutBudget();
    renderApp("/projects/proj_atlas/tasks", harness);
    await screen.findAllByTestId("task-row");
    await user.click(screen.getByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    await user.type(within(dialog).getByTestId("task-title"), "Write the price page");
    await user.type(within(dialog).getByTestId("task-outcome"), "price.html lists the prices");
    await user.type(within(dialog).getByTestId("task-budget"), "1");
    await user.click(within(dialog).getByTestId("create-task"));
    await waitFor(() => expect(postedCalls(harness, "/projects/proj_atlas/tasks")).toHaveLength(1));
    const created = postedCalls(harness, "/projects/proj_atlas/tasks")[0]?.body;
    expect(created).toMatchObject({ title: "Write the price page", budgetUsdMicro: 1_000_000 });
    const title = await screen.findByText("Write the price page");
    const row = title.closest("[data-testid=task-row]") as HTMLElement;
    expect(within(row).getByTestId("task-cap").textContent).toBe("$1.00 budget");
  });

  it("the drawer's Edit on a task with a $1.00 budget: the field reads 1.00, and a typed 2 is sent as $2.00 with the change said in the same figure", async () => {
    const user = userEvent.setup();
    const harness = withoutBudget();
    harness.daemon.state.tasks.push({
      ...(TASKS[2] as (typeof TASKS)[number]),
      id: "task_priced",
      title: "Write the shipping page",
      status: "ready",
      riskTier: 1,
      prUrl: null,
      budget: { usdMicro: 1_000_000 },
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("task_priced")).getByTestId("task-title"));
    const drawer = await screen.findByTestId("task-drawer");
    await user.click(await within(drawer).findByTestId("drawer-action-edit"));
    const form = await within(drawer).findByTestId("edit-task-form");
    const budget = within(form).getByTestId("edit-budget");
    expect(budget).toHaveValue("1.00");
    await user.clear(budget);
    await user.type(budget, "2");
    await user.click(within(form).getByTestId("save-task"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/task_priced")).toHaveLength(1));
    expect(postedCalls(harness, "/tasks/task_priced")[0]).toMatchObject({
      method: "PUT",
      body: expect.objectContaining({ budgetUsdMicro: 2_000_000 }),
    });
    expect(await screen.findByTestId("task-moved-sentence")).toHaveTextContent(
      'Changed "Write the shipping page": budget to $2.00.',
    );
  });

  it("the Chat tab's New task (a line turned into a task) sends the budget as typed too", async () => {
    const user = userEvent.setup();
    const harness = withoutBudget();
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "Write the price page");
    await user.click(screen.getByTestId("chat-send"));
    const agent = await screen.findByTestId("chat-agent");
    await waitFor(() => expect(agent).toHaveAttribute("data-streaming", "false"));
    await user.click(within(screen.getByTestId("chat-human")).getByTestId("make-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    await user.type(within(dialog).getByTestId("task-budget"), "1");
    await user.click(within(dialog).getByTestId("create-task"));
    await waitFor(() => expect(postedCalls(harness, "/projects/proj_atlas/tasks")).toHaveLength(1));
    expect(postedCalls(harness, "/projects/proj_atlas/tasks")[0]?.body).toMatchObject({
      budgetUsdMicro: 1_000_000,
    });
  });

  it("Updates: Run evaluations says the most it may spend ($2.50), also when no project has a budget of its own", async () => {
    const harness = createHarness();
    for (const p of harness.daemon.state.projects) p.budget = { usdMicro: 0 };
    renderApp("/updates", harness);
    const button = await screen.findByTestId("model-watch-evaluate");
    // The report's own figure (`eval_budget_usd_micro`, 2_500_000).
    expect(button).toHaveTextContent("Run evaluations (up to $2.50)");
  });
});
