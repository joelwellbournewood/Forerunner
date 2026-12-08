import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { money } from "./fixtures.ts";
import { createHarness, renderApp } from "./helpers.tsx";

/**
 * helpers-core (HL-8, ADR 0125): the Start dialog and the plan card say, for each specialist of
 * the plan that may use helpers, that its helpers are paid from each task's budget and, once its
 * samples show helpers, about how much of its spend went to them. The words are the daemon's
 * (`StartCheckView.helpers`, `HumanRequestView.planHelpers`); the fake builds them with the
 * daemon's `helpersPlanLine` from its state, as `RuntimeApp.helpers.lineFor` does. With helpers
 * not offered (the composition's default until helpers-visible), neither says anything.
 */

async function openDialog(harness: ReturnType<typeof createHarness>) {
  const user = userEvent.setup();
  renderApp("/projects/proj_atlas", harness);
  await screen.findByTestId("summary");
  await user.click(screen.getByTestId("start-session"));
  const dialog = await screen.findByTestId("start-session-dialog");
  await within(dialog).findByTestId("start-session-plan");
  return dialog;
}

function planCard(harness: ReturnType<typeof createHarness>) {
  harness.daemon.state.requests.unshift({
    id: "req_intake",
    projectId: "proj_atlas",
    projectName: "Atlas",
    taskId: null,
    sessionId: "sess_9",
    kind: "approval",
    why: 'Plan for "Atlas"',
    steps: [],
    options: ["approve", "reject"],
    blocking: true,
    risk: "medium",
    changeCard: {
      key: "intake:proj_atlas",
      project_id: "proj_atlas",
      docs_target: "repository",
      cost_usd_micro: 12_000,
      applied_at: null,
      proposal: {
        plan: {
          reason: "planned from the brief",
          milestones: [],
          tasks: [
            {
              key: "page",
              title: "Build the page",
              outcome: "a page",
              acceptanceCriteria: [],
              priority: 8,
              dependsOn: [],
              specialist: "coder",
            },
            {
              key: "tests",
              title: "Draft the tests for the page",
              outcome: "tests",
              acceptanceCriteria: [],
              priority: 7,
              dependsOn: [],
              specialist: "coder",
            },
            {
              key: "facts",
              title: "Check the facts",
              outcome: "facts",
              acceptanceCriteria: [],
              priority: 6,
              dependsOn: [],
              specialist: "researcher",
            },
          ],
        },
        docs: { "README.md": "# Atlas\n" },
        firstSession: {
          summary: "Build it.",
          items: [
            { key: "page", estimateUsdMicro: 400_000 },
            { key: "tests", estimateUsdMicro: 200_000 },
            { key: "facts", estimateUsdMicro: 100_000 },
          ],
        },
      },
    },
    status: "open",
    answer: null,
    createdAt: "2026-10-19T22:00:00.000Z",
    version: 1,
  });
}

describe("helpers-core (HL-8): the Start dialog says which specialists may use helpers", () => {
  it("with helpers offered: one sentence for the specialist of the ready task, with its share", async () => {
    const harness = createHarness();
    harness.daemon.state.helpers = { offered: true, share: { researcher: 0.2 } };
    const dialog = await openDialog(harness);
    const block = await within(dialog).findByTestId("start-session-helpers");
    expect(Array.from(block.querySelectorAll("p")).map((p) => p.textContent)).toEqual([
      "The researcher may use helpers, paid from each task's budget; so far about 20% of its spend went to them.",
    ]);
  });

  it("before samples: the short sentence", async () => {
    const before = createHarness();
    before.daemon.state.helpers = { offered: true, share: {} };
    const dialog = await openDialog(before);
    expect(await within(dialog).findByTestId("start-session-helpers")).toHaveTextContent(
      /^The researcher may use helpers, paid from each task's budget\.$/,
    );
  });

  it("with helpers not offered the dialog says nothing of helpers", async () => {
    const harness = createHarness();
    const dialog = await openDialog(harness);
    expect(within(dialog).queryByTestId("start-session-helpers")).toBeNull();
    expect(dialog).not.toHaveTextContent(/helpers/);
  });

  it("with the researcher's switch off the dialog says nothing of helpers", async () => {
    const harness = createHarness();
    harness.daemon.state.helpers = {
      offered: true,
      share: { researcher: 0.2 },
      off: ["researcher"],
    };
    const dialog = await openDialog(harness);
    expect(within(dialog).queryByTestId("start-session-helpers")).toBeNull();
  });

  // fixup2 of helpers-visible (item G): the sentence promises a helper only where one of the
  // specialist's tasks has room for one (a quarter of what its run has left covers a helper's
  // least first call), as the daemon's `RuntimeApp.helpers.lineFor` checks it.
  it("with every researcher task's budget too small for a helper the dialog says nothing of helpers", async () => {
    const harness = createHarness();
    harness.daemon.state.helpers = { offered: true, share: { researcher: 0.2 } };
    for (const t of harness.daemon.state.tasks)
      if (t.projectId === "proj_atlas") {
        t.budget = money(60_000);
        t.estimate = money(10_000);
      }
    const dialog = await openDialog(harness);
    expect(within(dialog).queryByTestId("start-session-helpers")).toBeNull();
    expect(dialog).not.toHaveTextContent(/helpers/);
  });

  // fixup2 of helpers-visible (item G, the second part): the session's budget caps every run, so
  // a session budget the person types too small for a helper takes the sentence away, as the
  // daemon's check reads it with the dialog's budget.
  it("a session budget typed too small for a helper takes the sentence away; a larger one brings it back", async () => {
    const harness = createHarness();
    harness.daemon.state.helpers = { offered: true, share: { researcher: 0.2 } };
    for (const t of harness.daemon.state.tasks)
      if (t.projectId === "proj_atlas") {
        t.budget = money(0);
        t.estimate = money(10_000);
      }
    const user = userEvent.setup();
    const dialog = await openDialog(harness);
    expect(await within(dialog).findByTestId("start-session-helpers")).toHaveTextContent(
      /^The researcher may use helpers/,
    );
    const field = within(dialog).getByRole("textbox", { name: /Session budget/ });
    await user.clear(field);
    await user.type(field, "0.05");
    await vi.waitFor(() =>
      expect(within(dialog).queryByTestId("start-session-helpers")).toBeNull(),
    );
    expect(dialog).not.toHaveTextContent(/helpers/);
    await user.clear(field);
    await user.type(field, "5");
    expect(await within(dialog).findByTestId("start-session-helpers")).toHaveTextContent(
      /^The researcher may use helpers/,
    );
  });

  it("with one researcher task with room the dialog says the sentence", async () => {
    const harness = createHarness();
    harness.daemon.state.helpers = { offered: true, share: { researcher: 0.2 } };
    for (const t of harness.daemon.state.tasks)
      if (t.projectId === "proj_atlas") {
        t.budget = money(100_000);
        t.estimate = money(10_000);
      }
    const dialog = await openDialog(harness);
    expect(await within(dialog).findByTestId("start-session-helpers")).toHaveTextContent(
      /^The researcher may use helpers, paid from each task's budget; so far about 20% of its spend went to them\.$/,
    );
  });
});

describe("helpers-core (HL-8): the plan card says which specialists of the plan may use helpers", () => {
  it("with helpers offered: each specialist once, in plan order, at the card's foot", async () => {
    const harness = createHarness();
    harness.daemon.state.helpers = { offered: true, share: { coder: 0.12 } };
    planCard(harness);
    renderApp("/inbox", harness);
    const card = await screen.findByTestId("intake-card");
    const block = await within(card).findByTestId("intake-helpers");
    expect(Array.from(block.querySelectorAll("p")).map((p) => p.textContent)).toEqual([
      "The coder may use helpers, paid from each task's budget; so far about 12% of its spend went to them.",
      "The researcher may use helpers, paid from each task's budget.",
    ]);
    const total = within(card).getByTestId("intake-total");
    expect(total.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("with helpers not offered the card says nothing of helpers", async () => {
    const harness = createHarness();
    planCard(harness);
    renderApp("/inbox", harness);
    const card = await screen.findByTestId("intake-card");
    await within(card).findByTestId("intake-total");
    expect(within(card).queryByTestId("intake-helpers")).toBeNull();
    expect(card).not.toHaveTextContent(/helpers/);
  });

  it("a specialist none of whose plan tasks has room for a helper gets no sentence (fixup2, item G)", async () => {
    const harness = createHarness();
    harness.daemon.state.helpers = { offered: true, share: { coder: 0.12 } };
    planCard(harness);
    const card0 = harness.daemon.state.requests[0]?.changeCard as {
      proposal: { plan: { tasks: Array<Record<string, unknown>> } };
    };
    for (const t of card0.proposal.plan.tasks)
      if (t.specialist === "researcher") t.budgetUsdMicro = 60_000;
    renderApp("/inbox", harness);
    const card = await screen.findByTestId("intake-card");
    const block = await within(card).findByTestId("intake-helpers");
    expect(Array.from(block.querySelectorAll("p")).map((p) => p.textContent)).toEqual([
      "The coder may use helpers, paid from each task's budget; so far about 12% of its spend went to them.",
    ]);
  });
});
