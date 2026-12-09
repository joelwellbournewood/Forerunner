import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ChangeCard } from "../src/components/ChangeCardDialog.tsx";
import { CHF_TWO_DECIMALS } from "../src/lib/money.ts";
import { CHF_REFUSALS_EXPECTED, probeChfRefusals } from "./chf-refusals.ts";
import { TASKS } from "./fixtures.ts";
import { createHarness, type Harness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * A01 fixup1 (W8j-lce-budgetround, never cut: money; ADR 0008 amendment of 2026-12-09, point 3),
 * on every desktop field a person types a CHF amount in: 0.015 names no centime, so each field
 * says the one sentence and sends nothing; a whole-centime amount is sent as typed. The review of
 * A01 found that a guard could be taken out of the task drawer, New task, a Settings money field
 * or a monthly job's run cap without any test noticing (validation rule 9: a refusal is tested as
 * the person meets it), and that the monthly jobs' run cap refused 0.015 with Apply greyed out and
 * no word of why. The daemon's own refusals are read in real-daemon-budgets.test.ts ("CHF 0.015
 * is refused on a task, ...").
 */

const rowOf = async (id: string) =>
  (await screen.findAllByTestId("task-row")).find(
    (r) => r.getAttribute("data-task-id") === id,
  ) as HTMLElement;

const settingRow = async (key: string) => {
  const rows = await screen.findAllByTestId("setting-row");
  const row = rows.find((r) => r.dataset.key === key);
  if (!row) throw new Error(`no row ${key}`);
  return row as HTMLElement;
};

function withPricedTask(): Harness {
  const harness = createHarness();
  harness.daemon.state.tasks.push({
    ...(TASKS[2] as (typeof TASKS)[number]),
    id: "task_priced",
    title: "Write the shipping page",
    status: "ready",
    riskTier: 1,
    prUrl: null,
    budget: { usdMicro: 1_250_000, chfMicro: 1_000_000 },
  });
  return harness;
}

describe("A01 fixup1: a CHF amount typed with more than two decimals is refused in one sentence on every desktop field", () => {
  it("the task drawer's Edit: 0.015 says the sentence and sends no change; 0.01 is sent as 10,000 micro-CHF", async () => {
    const user = userEvent.setup();
    const harness = withPricedTask();
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("task_priced")).getByTestId("task-title"));
    const drawer = await screen.findByTestId("task-drawer");
    await user.click(await within(drawer).findByTestId("drawer-action-edit"));
    const form = await within(drawer).findByTestId("edit-task-form");
    const budget = within(form).getByTestId("edit-budget");
    for (const typed of ["0.015", "1,005"]) {
      await user.clear(budget);
      await user.type(budget, typed);
      await user.click(within(form).getByTestId("save-task"));
      expect(await within(form).findByRole("alert")).toHaveTextContent(CHF_TWO_DECIMALS);
      expect(postedCalls(harness, "/tasks/task_priced")).toHaveLength(0);
    }
    expect(harness.daemon.state.tasks.find((t) => t.id === "task_priced")?.budget).toEqual({
      usdMicro: 1_250_000,
      chfMicro: 1_000_000,
    });
    await user.clear(budget);
    await user.type(budget, "0.01");
    await user.click(within(form).getByTestId("save-task"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/task_priced")).toHaveLength(1));
    expect(postedCalls(harness, "/tasks/task_priced")[0]?.body).toMatchObject({
      budgetChfMicro: 10_000,
    });
  });

  it("New task: 0.015 says the sentence and creates nothing; 0.01 is sent as 10,000 micro-CHF", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/tasks", harness);
    await screen.findAllByTestId("task-row");
    await user.click(screen.getByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    await user.type(within(dialog).getByTestId("task-title"), "Write the price page");
    await user.type(within(dialog).getByTestId("task-outcome"), "price.html lists the prices");
    const budget = within(dialog).getByTestId("task-budget");
    await user.type(budget, "0.015");
    await user.click(within(dialog).getByTestId("create-task"));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(CHF_TWO_DECIMALS);
    expect(postedCalls(harness, "/projects/proj_atlas/tasks")).toHaveLength(0);
    await user.clear(budget);
    await user.type(budget, "0.01");
    await user.click(within(dialog).getByTestId("create-task"));
    await waitFor(() => expect(postedCalls(harness, "/projects/proj_atlas/tasks")).toHaveLength(1));
    expect(postedCalls(harness, "/projects/proj_atlas/tasks")[0]?.body).toMatchObject({
      title: "Write the price page",
      budgetChfMicro: 10_000,
    });
  });

  for (const key of [
    "human.monthly_cap",
    "human.chat_ask_above",
    "project.session_cap",
    "project.budget",
  ]) {
    it(`Settings, ${key}: 0.015 says the sentence under the field, Apply stays off and nothing is sent`, async () => {
      const user = userEvent.setup();
      const harness = createHarness();
      renderApp("/settings", harness);
      await user.click(within(await settingRow(key)).getByTestId("setting-change"));
      const dialog = await screen.findByTestId("setting-dialog");
      const input = within(dialog).getByTestId("setting-value");
      await user.clear(input);
      await user.type(input, "0.015");
      expect(within(dialog).getByTestId("setting-value-problem").textContent).toBe(
        CHF_TWO_DECIMALS,
      );
      expect(within(dialog).getByTestId("setting-apply")).toBeDisabled();
      await user.type(input, "{Enter}");
      expect(postedCalls(harness, "/commands/execute")).toHaveLength(0);
      await user.clear(input);
      await user.type(input, "12.30");
      expect(within(dialog).queryByTestId("setting-value-problem")).toBeNull();
      expect(within(dialog).getByTestId("setting-apply")).toBeEnabled();
    });
  }

  for (const [key, label] of [
    ["human.calibration", "Monthly critic calibration"],
    ["project.handover", "Monthly handover test"],
  ] as const) {
    it(`Settings, ${label}: the run's budget 0.015 says the sentence under the field and sends nothing; 8,50 is sent as CHF 8.50`, async () => {
      const user = userEvent.setup();
      const harness = createHarness();
      renderApp("/settings", harness);
      await user.click(within(await settingRow(key)).getByTestId("setting-change"));
      const dialog = await screen.findByTestId("setting-dialog");
      const enabled = within(dialog).queryByTestId("setting-field-enabled");
      if (enabled && !(enabled as HTMLInputElement).checked) await user.click(enabled);
      const run = within(dialog).getByTestId("setting-field-budget_chf");
      await user.clear(run);
      await user.type(run, "0.015");
      // Before: Apply greyed out with no word of why (the number input's own validity, never shown).
      expect(within(dialog).getByTestId("setting-field-budget_chf-problem").textContent).toBe(
        CHF_TWO_DECIMALS,
      );
      expect(within(dialog).getByTestId("setting-apply")).toBeDisabled();
      expect(postedCalls(harness, "/commands/execute")).toHaveLength(0);
      for (const [typed, said] of [
        ["0", "The run's budget must be more than CHF 0.00."],
        ["1000.01", "The run's budget is at most CHF 1'000.00."],
        ["eight", "Type an amount in CHF, like 8.00 or 8,00."],
      ] as const) {
        await user.clear(run);
        await user.type(run, typed);
        expect(within(dialog).getByTestId("setting-field-budget_chf-problem").textContent).toBe(
          said,
        );
        expect(within(dialog).getByTestId("setting-apply")).toBeDisabled();
      }
      await user.clear(run);
      await user.type(run, "8,50");
      expect(within(dialog).queryByTestId("setting-field-budget_chf-problem")).toBeNull();
      await user.click(within(dialog).getByTestId("setting-apply"));
      await waitFor(() => expect(postedCalls(harness, "/commands/execute")).toHaveLength(1));
      const sent = postedCalls(harness, "/commands/execute")[0]?.body as {
        commands: { params: { value: { budget_chf: number; budget_usd: number } } }[];
      };
      expect(sent.commands[0]?.params.value.budget_chf).toBe(8.5);
      expect(sent.commands[0]?.params.value.budget_usd).toBeGreaterThan(0);
    });
  }
});

describe("A01 fixup1: the fake daemon refuses a CHF with more than two decimals as the daemon does (validation rule 3)", () => {
  it("bodies are 409 conflict chf_decimals and chat's commands are refused in the sentence, the same answers as real-daemon-budgets reads", async () => {
    const harness = createHarness();
    const task = harness.daemon.state.tasks.find((t) => t.projectId === "proj_atlas");
    if (!task) throw new Error("no Atlas task");
    expect(
      await probeChfRefusals(harness.client, {
        projectId: "proj_atlas",
        taskId: task.id,
        taskVersion: task.version,
        agentId: "agent_alice",
      }),
    ).toEqual(CHF_REFUSALS_EXPECTED);
  });
});

/**
 * A01 fixup1 (W8j-lce-leftcent, never cut: money; ADR 0008 amendment of 2026-12-09, point 1): a
 * stored amount that is not a whole centime (written before the two-decimal refusal, or a USD
 * figure read at the day's rate: USD 6.25 at 0.70 is CHF 4.375) is said in the whole centimes it
 * holds, toward zero, on the Settings row, in the field the Change dialog opens with, and on a
 * change card. Before, each read half-up: CHF 4.375 read CHF 4.38, more than the cap holds.
 */
describe("A01 fixup1: a stored half-centime is said in the whole centimes it holds on Settings and the change card", () => {
  it("the critic calibration's stored CHF 4.375 reads CHF 4.37 on its row and in the dialog's run budget", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.settingValues.calibration = {
      enabled: true,
      day: 1,
      time: "06:00",
      tier: 1,
      budget_chf: 4.375,
    };
    renderApp("/settings", harness);
    const row = await settingRow("human.calibration");
    await waitFor(() => expect(row.textContent).toContain("up to CHF 4.37,"));
    expect(row.textContent).not.toContain("4.38");
    await user.click(within(row).getByTestId("setting-change"));
    const dialog = await screen.findByTestId("setting-dialog");
    expect(within(dialog).getByTestId("setting-field-budget_chf")).toHaveValue("4.37");
  });

  it("chat's ask-first amount stored at CHF 0.125 reads CHF 0.12 on its row and in the dialog", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.settingValues.chat_ask_above = 0.125;
    renderApp("/settings", harness);
    const row = await settingRow("human.chat_ask_above");
    await waitFor(() => expect(row.textContent).toContain("an answer over CHF 0.12"));
    await user.click(within(row).getByTestId("setting-change"));
    const dialog = await screen.findByTestId("setting-dialog");
    expect(within(dialog).getByTestId("setting-value")).toHaveValue("0.12");
  });

  it("a change card's cost impact of CHF 4.986712 reads CHF 4.98", () => {
    render(
      <ChangeCard
        card={
          {
            command: "budget.set",
            what: "the monthly cap",
            oldValue: "CHF 100.00",
            newValue: "CHF 104.98",
            scope: "global",
            scopeLabel: "All projects",
            duration: "permanent",
            impact: { risk: "high", costChfMicro: 4_986_712 },
            undoHint: "Undo",
            sentence: "Raised the monthly cap from CHF 100.00 to CHF 104.98.",
            reversible: true,
          } as never
        }
      />,
    );
    expect(screen.getByText(/^Cost impact:/).textContent).toBe("Cost impact: CHF 4.98");
  });
});
