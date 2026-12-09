import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createHarness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * Settings -> Claude subscription allowance (U-052): 1.0.4 fixed the allowance at the USD 50
 * default in the installed app, so a Max subscriber's tasks stopped early. The section shows the
 * allowance in CHF, the person types what the plan covers and Save sends CHF; the daemon stores
 * USD. When FORERUNNER_PLAN_USD_MONTHLY decides, the field says so and cannot be saved.
 */
describe("Settings -> Claude subscription allowance (U-052)", () => {
  it("shows the default in CHF, saves what the person types and says when it applies", async () => {
    const user = userEvent.setup();
    const harness = createHarness({
      setup: { credentials: { github: true, anthropicApiKey: false, subscription: true } },
    });
    renderApp("/settings", harness);
    const section = await screen.findByTestId("plan-allowance-section");
    expect(
      within(section).getByRole("heading", { name: "Claude subscription allowance" }),
    ).toBeInTheDocument();
    expect(await within(section).findByTestId("plan-allowance-current")).toHaveTextContent(
      "Now: CHF 40.00 a month (the default).",
    );
    // CHF only (design §5 rule 7): the daemon stores USD, the person never reads it.
    expect(section).not.toHaveTextContent("USD");
    const input = within(section).getByTestId("plan-allowance-input");
    expect(input).toHaveValue("40");

    await user.clear(input);
    await user.type(input, "160");
    await user.click(within(section).getByTestId("plan-allowance-save"));
    expect(await within(section).findByTestId("plan-allowance-saved")).toHaveTextContent(
      "Saved. Subscription work stops at 95% of CHF 160.00 a month, from the next task on.",
    );
    expect(within(section).getByTestId("plan-allowance-current")).toHaveTextContent(
      "Now: CHF 160.00 a month.",
    );
    expect(section).not.toHaveTextContent("USD");
    expect(postedCalls(harness, "/settings/plan-allowance").map((c) => c.body)).toEqual([
      { chfMonthly: 160 },
    ]);
  });

  it("an empty or zero amount cannot be saved; the daemon's refusal shows in its words", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/settings", harness);
    const section = await screen.findByTestId("plan-allowance-section");
    const input = await within(section).findByTestId("plan-allowance-input");
    expect(within(section).getByTestId("plan-allowance-no-subscription")).toHaveTextContent(
      "No Claude subscription is connected.",
    );
    await user.clear(input);
    expect(within(section).getByTestId("plan-allowance-save")).toBeDisabled();
    await user.type(input, "0");
    expect(within(section).getByTestId("plan-allowance-save")).toBeDisabled();
    expect(postedCalls(harness, "/settings/plan-allowance")).toHaveLength(0);
  });

  // l4-cred-engine, run L4 (L4-creds-1, CE-6): a raise that ends the subscription's share stop
  // says what the work that waited does now, in the daemon's words, beside the saved line.
  it("a raise that ends the share's stop says that the waiting session goes on", async () => {
    const user = userEvent.setup();
    const harness = createHarness({
      setup: { credentials: { github: true, anthropicApiKey: true, subscription: true } },
      planAllowanceChangeLine:
        "Your subscription's allowance is raised: your session of 10:00 goes on now.",
    });
    renderApp("/settings", harness);
    const section = await screen.findByTestId("plan-allowance-section");
    const input = await within(section).findByTestId("plan-allowance-input");
    await user.clear(input);
    await user.type(input, "200");
    await user.click(within(section).getByTestId("plan-allowance-save"));
    expect(await within(section).findByTestId("plan-allowance-saved")).toHaveTextContent(
      "Saved. Subscription work stops at 95% of CHF 200.00 a month, from the next task on. Your subscription's allowance is raised: your session of 10:00 goes on now.",
    );
    expect(postedCalls(harness, "/settings/plan-allowance").map((c) => c.body)).toEqual([
      { chfMonthly: 200 },
    ]);
  });

  it("when the environment variable decides, the field says so and stays locked", async () => {
    const harness = createHarness({ planAllowanceOverridden: true });
    renderApp("/settings", harness);
    const section = await screen.findByTestId("plan-allowance-section");
    expect(await within(section).findByTestId("plan-allowance-overridden")).toHaveTextContent(
      "FORERUNNER_PLAN_USD_MONTHLY sets it on this computer",
    );
    await waitFor(() => expect(within(section).getByTestId("plan-allowance-input")).toBeDisabled());
    expect(within(section).getByTestId("plan-allowance-save")).toBeDisabled();
  });
});

/**
 * A01 fixup1 (W8j-lce-budgetround, a sibling the review of A01 did not name; ADR 0008 amendment of
 * 2026-12-09, point 3): the allowance is a CHF amount the person types, so it has at most two
 * decimals too. Before, 160.005 was sent and the daemon kept CHF 160.01 (half-up), a figure the
 * person did not type. Now the field says the one sentence and nothing is sent; the daemon and
 * the fake refuse it in the same words (real-daemon-budgets.test.ts, "A01 fixup1: the allowance").
 */
describe("A01 fixup1: the subscription allowance takes at most two decimals", () => {
  it("160.005 says the sentence under the field and sends nothing; 160.01 is sent as typed", async () => {
    const user = userEvent.setup();
    const harness = createHarness({
      setup: { credentials: { github: true, anthropicApiKey: false, subscription: true } },
    });
    renderApp("/settings", harness);
    const section = await screen.findByTestId("plan-allowance-section");
    const input = await within(section).findByTestId("plan-allowance-input");
    await user.clear(input);
    await user.type(input, "160.005");
    expect(within(section).getByTestId("plan-allowance-problem").textContent).toBe(
      "A CHF amount has at most two decimals, like 0.01 or 0.02.",
    );
    expect(within(section).getByTestId("plan-allowance-save")).toBeDisabled();
    await user.type(input, "{Enter}");
    expect(postedCalls(harness, "/settings/plan-allowance")).toHaveLength(0);
    await user.clear(input);
    await user.type(input, "160,01");
    expect(within(section).queryByTestId("plan-allowance-problem")).toBeNull();
    await user.click(within(section).getByTestId("plan-allowance-save"));
    expect(await within(section).findByTestId("plan-allowance-saved")).toHaveTextContent(
      "of CHF 160.01 a month",
    );
    expect(postedCalls(harness, "/settings/plan-allowance").map((c) => c.body)).toEqual([
      { chfMonthly: 160.01 },
    ]);
  });

  it("the fake daemon refuses 160.005 as the daemon does and keeps the allowance it had", async () => {
    const harness = createHarness();
    const refused = await harness.client.setPlanAllowance(160.005).then(
      () => null,
      (e: unknown) => e as { status: number; code: string; message: string; details?: unknown },
    );
    expect(refused).toMatchObject({
      status: 400,
      code: "validation",
      message: "A CHF amount has at most two decimals, like 0.01 or 0.02.",
      details: { reason: "chf_decimals" },
    });
    expect((await harness.client.planAllowance()).chfMonthly).toBe(40);
  });
});
