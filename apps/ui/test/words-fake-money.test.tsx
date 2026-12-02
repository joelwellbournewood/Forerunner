import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { TASKS } from "./fixtures.ts";
import { createHarness, type Harness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * w8f-words-fake, wave 8 (the money figures the review of w8h-start-tests found, never cut): the
 * screens the person uses with the daemon at 1.25 CHF per USD (FORERUNNER_CHF_PER_USD); the fake
 * daemon answers as the daemon does (real-daemon.test.ts twins, 'w8f-words-fake, wave 8').
 */

const rowOf = async (id: string) =>
  (await screen.findAllByTestId("task-row")).find(
    (r) => r.getAttribute("data-task-id") === id,
  ) as HTMLElement;

/** The daemon at 1.25, Atlas with no budget of its own. */
function atOneTwentyFive(options: Parameters<typeof createHarness>[0] = {}): Harness {
  const harness = createHarness(options);
  harness.daemon.state.chfPerUsd = 1.25;
  const atlas = harness.daemon.state.projects.find((p) => p.id === "proj_atlas");
  if (!atlas) throw new Error("no proj_atlas");
  atlas.budget = { usdMicro: 0, chfMicro: 0 };
  return harness;
}

/**
 * W8h-st5-drawerresend (never cut: writing to the person's own data). The drawer's Save always
 * sent the budget back, converted from a field rounded to cents: a planner's USD 1.50 reads CHF
 * 1.88 at 1.25 and came back as USD 1.504, so a change of the title alone changed the budget and
 * the line said "budget to CHF 1.88". Now the budget goes only when the person changed the field.
 */
describe("w8f-words-fake, wave 8: the drawer's Save sends the budget only when you changed it (W8h-st5-drawerresend)", () => {
  const planned = (harness: Harness) =>
    harness.daemon.state.tasks.push({
      ...(TASKS[2] as (typeof TASKS)[number]),
      id: "task_planned",
      title: "Write the shipping page",
      status: "ready",
      riskTier: 1,
      prUrl: null,
      // The planner's USD 1.50, CHF 1.875 at the daemon's rate.
      budget: { usdMicro: 1_500_000, chfMicro: 1_875_000 },
    });
  const openEdit = async () => {
    const user = userEvent.setup();
    await user.click(within(await rowOf("task_planned")).getByTestId("task-title"));
    const drawer = await screen.findByTestId("task-drawer");
    await user.click(await within(drawer).findByTestId("drawer-action-edit"));
    return { user, form: await within(drawer).findByTestId("edit-task-form") };
  };

  it("only the title changed: PUT /tasks/:id carries no budget, the budget stays USD 1.50 and the line names the title only", async () => {
    const harness = atOneTwentyFive();
    planned(harness);
    renderApp("/projects/proj_atlas/tasks", harness);
    const { user, form } = await openEdit();
    expect(within(form).getByTestId("edit-budget")).toHaveValue("1.88");
    const title = within(form).getByTestId("edit-title");
    await user.clear(title);
    await user.type(title, "Write the shipping page in ship.md");
    await user.click(within(form).getByTestId("save-task"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/task_planned")).toHaveLength(1));
    const sent = postedCalls(harness, "/tasks/task_planned")[0]?.body as Record<string, unknown>;
    expect(sent.title).toBe("Write the shipping page in ship.md");
    expect(sent).not.toHaveProperty("budgetUsdMicro");
    const moved = await screen.findByTestId("task-moved-sentence");
    expect(moved.textContent ?? "").not.toContain("budget");
    expect(harness.daemon.state.tasks.find((t) => t.id === "task_planned")?.budget).toEqual({
      usdMicro: 1_500_000,
      chfMicro: 1_875_000,
    });
  });

  it("the budget typed anew: it is sent at the daemon's rate", async () => {
    const harness = atOneTwentyFive();
    planned(harness);
    renderApp("/projects/proj_atlas/tasks", harness);
    const { user, form } = await openEdit();
    const budget = within(form).getByTestId("edit-budget");
    await user.clear(budget);
    await user.type(budget, "2.50");
    await user.click(within(form).getByTestId("save-task"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/task_planned")).toHaveLength(1));
    expect(postedCalls(harness, "/tasks/task_planned")[0]?.body).toMatchObject({
      budgetUsdMicro: 2_000_000,
    });
  });
});

/**
 * W8h-st5-capshown (never cut: a money figure): with FORERUNNER_CHF_PER_USD=1.25 the default
 * monthly cap was stored in USD at 0.80, so Settings said CHF 150.00 and the Start dialog "Left
 * this month: CHF 234.36". The daemon stores it at its rate now (real-daemon.test.ts twin); the
 * fake daemon says what is left at its rate too (before, at 0.80 whatever `chfPerUsd` said).
 */
describe("w8f-words-fake, wave 8: the Start dialog's month left at the daemon's rate (W8h-st5-capshown)", () => {
  it("the daemon at 1.25 with USD 120 left of the month (CHF 150 of the cap): 'Left this month: CHF 150.00'", async () => {
    const harness = atOneTwentyFive({ monthLeftUsdMicro: 120_000_000 });
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    await waitFor(() => expect(dialog).toHaveTextContent("Left this month: CHF 150.00."));
    expect(dialog).not.toHaveTextContent("CHF 96.00");
  });
});
