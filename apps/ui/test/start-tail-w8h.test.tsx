import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createHarness, type Harness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * w8g-start-tail, wave 8 (W8h): the start-money tail, on the screens the person uses (the fake
 * daemon answers as the daemon does; each case has its real-daemon twin in real-daemon-*.test.ts,
 * describe blocks named 'w8g-start-tail, wave 8').
 */

/** An open plan card for Atlas with two coder tasks the plan prices at $0.40 and $0.25. */
function withPlanCard(harness: Harness) {
  harness.daemon.state.requests.unshift({
    id: "req_intake_rate",
    projectId: "proj_atlas",
    projectName: "Atlas",
    taskId: null,
    sessionId: null,
    kind: "approval",
    why: 'Intake for "Atlas": 1 milestone(s), 2 task(s), 1 doc(s) and a first-session plan.',
    steps: [],
    options: ["approve", "reject"],
    blocking: true,
    risk: "medium",
    changeCard: {
      key: "intake:proj_atlas",
      project_id: "proj_atlas",
      docs_target: "workspace",
      cost_usd_micro: 12_000,
      applied_at: null,
      proposal: {
        plan: {
          reason: "planned from the brief",
          milestones: [
            {
              name: "Foundations",
              successCriteria: ["CI green"],
              targetDate: null,
              tasks: [
                {
                  key: "scaffold",
                  title: "Scaffold the repository",
                  outcome: "skeleton",
                  acceptanceCriteria: [],
                  priority: 8,
                  dependsOn: [],
                  specialist: "coder",
                },
                {
                  key: "readme",
                  title: "Write the README",
                  outcome: "a README",
                  acceptanceCriteria: [],
                  priority: 6,
                  dependsOn: ["scaffold"],
                  specialist: "coder",
                },
              ],
            },
          ],
          tasks: [],
        },
        docs: { "README.md": "# Atlas\n" },
        firstSession: {
          summary: "Scaffold first.",
          items: [
            { key: "scaffold", estimateUsdMicro: 400_000 },
            { key: "readme", estimateUsdMicro: 250_000 },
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

/** W8e-left-11's sibling (never cut: money): the plan card's rows and its total. */
describe("w8g-start-tail, wave 8: the plan card's amounts are the plan's, and the total is their sum", () => {
  it("each row reads its figure, about $0.40 and $0.25, and the total $0.65", async () => {
    const harness = createHarness();
    withPlanCard(harness);
    renderApp("/inbox", harness);
    const card = await screen.findByTestId("intake-card");
    await waitFor(() =>
      expect(
        within(card)
          .getAllByTestId("intake-task")
          .map((t) => t.textContent),
      ).toEqual([
        "Scaffold the repository · coder · about $0.40Skills: release-notes",
        'Write the README · coder · about $0.25 · after "Scaffold the repository"Skills: release-notes',
      ]),
    );
    expect(within(card).getByTestId("intake-total")).toHaveTextContent(
      "About $0.65 for the 2 tasks",
    );
  });
});

/** Never cut: money. The session runs with the budget the person typed, no more and no less. */
describe("w8g-start-tail, wave 8: the Start dialog sends the budget as typed", () => {
  it("a project with no budget of its own: the default reads $5.00, and a typed $5 is sent as $5.00 and is the session's budget", async () => {
    const harness = createHarness();
    const atlas = harness.daemon.state.projects.find((p) => p.id === "proj_atlas");
    if (!atlas) throw new Error("no proj_atlas");
    atlas.budget = { usdMicro: 0 };
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    const budget = within(dialog).getByRole("textbox", { name: /Session budget/ });
    // The daemon's default.
    await waitFor(() => expect(budget).toHaveValue("5.00"));
    await user.clear(budget);
    await user.type(budget, "5");
    await user.click(within(dialog).getByTestId("confirm-start-session"));
    await waitFor(() => expect(postedCalls(harness, "/sessions")).toHaveLength(1));
    expect(postedCalls(harness, "/sessions")[0]?.body).toMatchObject({
      projectId: "proj_atlas",
      budgetUsdMicro: 5_000_000,
    });
    const started = harness.daemon.state.sessions.find(
      (s) => s.projectId === "proj_atlas" && s.status === "running",
    );
    expect(started?.budgetCap).toEqual({ usdMicro: 5_000_000 });
  });
});
