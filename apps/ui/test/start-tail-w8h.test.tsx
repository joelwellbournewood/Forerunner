import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createHarness, type Harness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * w8g-start-tail, wave 8 (W8h): the start-money tail, on the screens the person uses (the fake
 * daemon answers as the daemon does; each case has its real-daemon twin in real-daemon-*.test.ts,
 * describe blocks named 'w8g-start-tail, wave 8').
 */

/** An open plan card for Atlas with two coder tasks the plan prices at USD 0.40 and 0.25. */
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

/**
 * W8g-sm2-rate (never cut; W8e-left-11's sibling): the plan card's figures are in CHF at the
 * daemon's rate (FORERUNNER_CHF_PER_USD, or the day's rate), the one Approve and start's start
 * line says them at. Before, the card used the UI's default of 0.80 whatever the daemon's rate.
 */
describe("w8g-start-tail, wave 8: the plan card's CHF is the daemon's rate (W8g-sm2-rate)", () => {
  it("a daemon at 1.25 CHF per USD: each row and the total read the daemon's CHF (USD 0.40 is about CHF 0.50, not CHF 0.32)", async () => {
    const harness = createHarness();
    harness.daemon.state.chfPerUsd = 1.25;
    withPlanCard(harness);
    renderApp("/inbox", harness);
    const card = await screen.findByTestId("intake-card");
    await waitFor(() =>
      expect(
        within(card)
          .getAllByTestId("intake-task")
          .map((t) => t.textContent),
      ).toEqual([
        "Scaffold the repository · coder · about CHF 0.50Skills: release-notes",
        'Write the README · coder · about CHF 0.31 · after "Scaffold the repository"Skills: release-notes',
      ]),
    );
    expect(within(card).getByTestId("intake-total")).toHaveTextContent(
      "About CHF 0.81 for the 2 tasks",
    );
  });

  it("at the fake's own rate (0.80) the card reads as before: about CHF 0.32 and CHF 0.20", async () => {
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
        "Scaffold the repository · coder · about CHF 0.32Skills: release-notes",
        'Write the README · coder · about CHF 0.20 · after "Scaffold the repository"Skills: release-notes',
      ]),
    );
    expect(within(card).getByTestId("intake-total")).toHaveTextContent(
      "About CHF 0.52 for the 2 tasks",
    );
  });
});

/**
 * W8g-sm2-rate's sibling (the same bug class: a CHF figure turned into USD at the UI's default
 * rate, not the daemon's): the Start dialog sent the typed CHF budget in USD at the rate the
 * project's budget carries, and a project with no budget of its own (the default, Money 0/0)
 * carries none, so the UI's 0.80 was used. With the daemon at 1.25 a typed CHF 5.00 reached it
 * as USD 6.25, which the daemon reads as CHF 7.81: more than the person gave the session.
 */
describe("w8g-start-tail, wave 8: the Start dialog sends the typed budget at the daemon's rate (W8g-sm2-rate's sibling)", () => {
  it("a project with no budget of its own, the daemon at 1.25: the default reads CHF 5.00, and a typed CHF 5 is sent as CHF 5.00 and runs on USD 4.00 there, never USD 6.25", async () => {
    const harness = createHarness();
    harness.daemon.state.chfPerUsd = 1.25;
    const atlas = harness.daemon.state.projects.find((p) => p.id === "proj_atlas");
    if (!atlas) throw new Error("no proj_atlas");
    atlas.budget = { usdMicro: 0, chfMicro: 0 };
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    const budget = within(dialog).getByRole("textbox", { name: /Session budget/ });
    // The daemon's default, CHF 5.00 at its rate (USD 4.00 at 1.25). w8i-redo-words
    // (W8i-chf-sessiondefault): before, USD 6.25 at any rate, so this field read 7.81.
    await waitFor(() => expect(budget).toHaveValue("5.00"));
    await user.clear(budget);
    await user.type(budget, "5");
    await user.click(within(dialog).getByTestId("confirm-start-session"));
    await waitFor(() => expect(postedCalls(harness, "/sessions")).toHaveLength(1));
    // w8j-start-truth (W8j-chf-queuedstart): the CHF as typed; the daemon builds the USD at its
    // rate (before, the dialog sent USD 4.00 at the rate of the press).
    expect(postedCalls(harness, "/sessions")[0]?.body).toMatchObject({
      projectId: "proj_atlas",
      budgetChfMicro: 5_000_000,
    });
    expect(postedCalls(harness, "/sessions")[0]?.body).not.toHaveProperty("budgetUsdMicro");
    const started = harness.daemon.state.sessions.find(
      (s) => s.projectId === "proj_atlas" && s.status === "running",
    );
    expect(started?.budgetCap).toEqual({ usdMicro: 4_000_000, chfMicro: 5_000_000 });
  });
});
