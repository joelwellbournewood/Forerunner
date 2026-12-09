import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { formatChf } from "../src/lib/money.ts";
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

/** The daemon at 1.25 CHF per USD (FORERUNNER_CHF_PER_USD), Atlas with no budget of its own. */
function atOneTwentyFive(): Harness {
  const harness = createHarness();
  harness.daemon.state.chfPerUsd = 1.25;
  const atlas = harness.daemon.state.projects.find((p) => p.id === "proj_atlas");
  if (!atlas) throw new Error("no proj_atlas");
  atlas.budget = { usdMicro: 0, chfMicro: 0 };
  return harness;
}

/**
 * W8h-st2-typedbudget (never cut; W8g-sm2-rate's sibling): a CHF budget the person types for a
 * task reaches the daemon in USD at the daemon's own rate. Before, New task and the drawer's Edit
 * turned it into USD at the rate of the project's budget, and a project with no budget of its own
 * (the default, Money 0/0) carries none, so the UI's 0.80 was used: with the daemon at 1.25 a
 * typed CHF 1.00 was stored as USD 1.25, which the daemon shows as CHF 1.56.
 */
describe("w8h-start-tests, wave 8: a typed task budget is sent at the daemon's rate (W8h-st2-typedbudget)", () => {
  it("New task on a project with no budget, the daemon at 1.25: a typed CHF 1 is sent as USD 0.80, and the row reads CHF 1.00 budget, never CHF 1.56", async () => {
    const user = userEvent.setup();
    const harness = atOneTwentyFive();
    renderApp("/projects/proj_atlas/tasks", harness);
    await screen.findAllByTestId("task-row");
    await user.click(screen.getByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    await user.type(within(dialog).getByTestId("task-title"), "Write the price page");
    await user.type(within(dialog).getByTestId("task-outcome"), "price.html lists the prices");
    await user.type(within(dialog).getByTestId("task-budget"), "1");
    await user.click(within(dialog).getByTestId("create-task"));
    await waitFor(() => expect(postedCalls(harness, "/projects/proj_atlas/tasks")).toHaveLength(1));
    // w8j-chf-budgets (W8j-chf-task): the CHF typed is sent as it is, and the daemon keeps it
    // (before: USD 0.80 at the daemon's rate, read back at a later rate).
    const created = postedCalls(harness, "/projects/proj_atlas/tasks")[0]?.body;
    expect(created).toMatchObject({ title: "Write the price page", budgetChfMicro: 1_000_000 });
    expect(created).not.toHaveProperty("budgetUsdMicro");
    const title = await screen.findByText("Write the price page");
    const row = title.closest("[data-testid=task-row]") as HTMLElement;
    expect(within(row).getByTestId("task-cap").textContent).toBe("CHF 1.00 budget");
  });

  it("the drawer's Edit on a task with a CHF 1.00 budget at 1.25: the field reads 1.00 (never 0.64), and a typed 2 is sent as USD 1.60 with the change said in CHF 2", async () => {
    const user = userEvent.setup();
    const harness = atOneTwentyFive();
    harness.daemon.state.tasks.push({
      ...(TASKS[2] as (typeof TASKS)[number]),
      id: "task_priced",
      title: "Write the shipping page",
      status: "ready",
      riskTier: 1,
      prUrl: null,
      // The daemon's own pair at its rate: USD 0.80 is CHF 1.00 there.
      budget: { usdMicro: 800_000, chfMicro: 1_000_000 },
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
      // w8j-chf-budgets: the CHF typed (before: USD 1.60 at the daemon's rate).
      body: expect.objectContaining({ budgetChfMicro: 2_000_000 }),
    });
    expect(postedCalls(harness, "/tasks/task_priced")[0]?.body).not.toHaveProperty(
      "budgetUsdMicro",
    );
    expect(await screen.findByTestId("task-moved-sentence")).toHaveTextContent(
      'Changed "Write the shipping page": budget to CHF 2.00.',
    );
  });

  it("the Chat tab's New task (a line turned into a task) sends the typed budget at the daemon's rate too", async () => {
    const user = userEvent.setup();
    const harness = atOneTwentyFive();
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
    // w8j-chf-budgets: the CHF typed (before: USD 0.80 at the daemon's rate).
    expect(postedCalls(harness, "/projects/proj_atlas/tasks")[0]?.body).toMatchObject({
      budgetChfMicro: 1_000_000,
    });
  });

  it("the same rate on Updates: Run evaluations says its USD 2.50 at the daemon's 1.25 (CHF 3.12) when no project has a budget of its own, never at the UI's 0.80 (CHF 2.00)", async () => {
    const harness = createHarness();
    harness.daemon.state.chfPerUsd = 1.25;
    for (const p of harness.daemon.state.projects) p.budget = { usdMicro: 0, chfMicro: 0 };
    renderApp("/updates", harness);
    const button = await screen.findByTestId("model-watch-evaluate");
    expect(button).toHaveTextContent(
      `Run evaluations (up to ${formatChf(Math.round(2_500_000 * 1.25))})`,
    );
    // A01 (ADR 0008 amendment of 2026-12-09): CHF 3.125 cut to whole centimes, never more than
    // the limit (before: CHF 3.13, half-up).
    expect(formatChf(Math.round(2_500_000 * 1.25))).toBe("CHF 3.12");
  });
});
