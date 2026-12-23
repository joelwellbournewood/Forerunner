import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { TASKS } from "./fixtures.ts";
import { createHarness, type Harness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * w8f-words-fake, wave 8 (the money figures the review of w8h-start-tests found, never cut): on
 * the screens the person uses; the fake daemon answers as the daemon does (real-daemon-*.test.ts
 * twins, 'w8f-words-fake, wave 8').
 */

const rowOf = async (id: string) =>
  (await screen.findAllByTestId("task-row")).find(
    (r) => r.getAttribute("data-task-id") === id,
  ) as HTMLElement;

/** Atlas with no budget of its own, as a new project is. */
function withoutBudget(options: Parameters<typeof createHarness>[0] = {}): Harness {
  const harness = createHarness(options);
  const atlas = harness.daemon.state.projects.find((p) => p.id === "proj_atlas");
  if (!atlas) throw new Error("no proj_atlas");
  atlas.budget = { usdMicro: 0 };
  return harness;
}

/**
 * W8h-st5-drawerresend (never cut: writing to the person's own data). The drawer's Save always
 * sent the budget back from a field rounded to cents: a planner's $1.875 reads 1.88 there and came
 * back as $1.88, so a change of the title alone changed the budget and the line said "budget to
 * $1.88". Now the budget goes only when the person changed the field.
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
      // A planner's figure, between two cents.
      budget: { usdMicro: 1_875_000 },
    });
  const openEdit = async () => {
    const user = userEvent.setup();
    await user.click(within(await rowOf("task_planned")).getByTestId("task-title"));
    const drawer = await screen.findByTestId("task-drawer");
    await user.click(await within(drawer).findByTestId("drawer-action-edit"));
    return { user, form: await within(drawer).findByTestId("edit-task-form") };
  };

  it("only the title changed: PUT /tasks/:id carries no budget, the budget stays as it was and the line names the title only", async () => {
    const harness = withoutBudget();
    planned(harness);
    renderApp("/projects/proj_atlas/tasks", harness);
    const { user, form } = await openEdit();
    // A budget stored between two cents ($1.875) reads to the nearest cent in the field, and
    // Save with the field untouched sends no budget.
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
      usdMicro: 1_875_000,
    });
  });

  it("the budget typed anew: it is sent as typed", async () => {
    const harness = withoutBudget();
    planned(harness);
    renderApp("/projects/proj_atlas/tasks", harness);
    const { user, form } = await openEdit();
    const budget = within(form).getByTestId("edit-budget");
    await user.clear(budget);
    await user.type(budget, "2.50");
    await user.click(within(form).getByTestId("save-task"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/task_planned")).toHaveLength(1));
    expect(postedCalls(harness, "/tasks/task_planned")[0]?.body).toMatchObject({
      budgetUsdMicro: 2_500_000,
    });
  });
});

/** W8h-st5-capshown (never cut: a money figure): what is left of the month's cap, as the daemon says. */
describe("w8f-words-fake, wave 8: the Start dialog's month left (W8h-st5-capshown)", () => {
  it("$96 left of the month: 'Left this month: $96.00'", async () => {
    const harness = withoutBudget({ monthLeftUsdMicro: 96_000_000 });
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    await waitFor(() => expect(dialog).toHaveTextContent("Left this month: $96.00."));
    // No budget of its own: nothing is said of one.
    expect(dialog).not.toHaveTextContent("Left of this project's budget");
  });
});

/**
 * F25 (ADR 0131; live check 4): the dialog filled in $3.00 for the session and said $39.99 was left
 * this month, while the project's own budget had $0.50 left: which of them stops the session first
 * was nowhere.
 */
describe("F25: the Start dialog names the limit that ends the session first", () => {
  const openStart = async (harness: Harness) => {
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    return { user, dialog: await screen.findByTestId("start-session-dialog") };
  };
  const withLeft = (left: number) => {
    const harness = createHarness({ monthLeftUsdMicro: 96_000_000 });
    const atlas = harness.daemon.state.projects.find((p) => p.id === "proj_atlas");
    if (!atlas) throw new Error("no proj_atlas");
    atlas.budget = { usdMicro: atlas.spend.usdMicro + left };
    return harness;
  };

  it("$0.50 left of the project's budget: the session stops there first; a smaller session budget typed ends it before that", async () => {
    const { user, dialog } = await openStart(withLeft(500_000));
    await waitFor(() =>
      expect(dialog).toHaveTextContent(
        "Left this month: $96.00. Left of this project's budget: $0.50, so the session stops there first.",
      ),
    );
    const field = within(dialog).getByLabelText(/Session budget/);
    await user.clear(field);
    await user.type(field, "0.20");
    await waitFor(() =>
      expect(dialog).toHaveTextContent(
        "Left this month: $96.00. Left of this project's budget: $0.50.",
      ),
    );
    expect(dialog).not.toHaveTextContent("stops there first");
  });
});

/**
 * W8h-st5-refusedstarted (never cut: a false sentence the person reads). After a Start whose
 * session then met a refused API key, the dialog still said "Started: the session works until
 * ..." although the session had stopped to wait. While the dialog is open it follows the session
 * and says, in the daemon's words (its result's first line, real-daemon-core.test.ts "a refused API
 * key: ..."), what happened and what to do.
 */
describe("w8f-words-fake, wave 8: the Start dialog says when its session stopped to wait for a key (W8h-st5-refusedstarted)", () => {
  const WAITS = "Waits for a new API key: save one in Settings; then your session goes on.";
  it("Start, then the session stops at a refused key: the notice reads the session's line, exactly, never 'Started: ...'", async () => {
    const harness = createHarness({ eventDelayMs: 60_000 });
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    const confirm = await within(dialog).findByTestId("confirm-start-session");
    await waitFor(() => expect(confirm).toBeEnabled());
    await user.click(confirm);
    const notice = await within(dialog).findByTestId("start-session-notice");
    expect(notice).toHaveTextContent(/^Started: the session works until/);
    // The session meets the refused key and stops to wait (as the daemon ends it).
    const started = harness.daemon.state.sessions.at(-1);
    if (!started) throw new Error("no session started");
    started.status = "stopped";
    started.summary = `${WAITS}\n$0.00.`;
    await waitFor(() => expect(notice.textContent).toBe(`${WAITS} Open the session`), {
      timeout: 10_000,
    });
    expect(dialog).not.toHaveTextContent("Started:");
    expect(within(dialog).getByTestId("start-session-open")).toBeInTheDocument();
  });

  it("a session that goes on keeps 'Started: ...'", async () => {
    const harness = createHarness({ eventDelayMs: 60_000 });
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    const confirm = await within(dialog).findByTestId("confirm-start-session");
    await waitFor(() => expect(confirm).toBeEnabled());
    await user.click(confirm);
    const notice = await within(dialog).findByTestId("start-session-notice");
    await new Promise((r) => setTimeout(r, 1_500));
    expect(notice).toHaveTextContent(/^Started: the session works until/);
  });
});
