import { describe, expect, it } from "vitest";
import { formatUsd } from "../src/lib/money.ts";
import {
  buildPlanCard,
  type CardContext,
  inversePlan,
  renderCard,
} from "../src/mobile/change-card.ts";
import { NOW_MS } from "./mobile-helpers.tsx";

const ctx: CardContext = {
  timezone: "Europe/Zurich",
  now: NOW_MS,
  activeProjectId: "proj_pharma",
  projects: [
    { id: "proj_pharma", name: "PharmaWatch", budgetUsdMicro: 50_000_000 },
    { id: "proj_game", name: "Space game", budgetUsdMicro: 40_000_000 },
  ],
  monthlyCeilingUsdMicro: 150_000_000,
};

const SCENARIO = [
  { name: "project.switch", params: { project: "proj_game" } },
  {
    name: "budget.set",
    params: {
      scope: "session",
      amountUsd: 15,
      project: "proj_game",
      until: "2026-10-21T04:00:00.000Z",
    },
  },
  { name: "session.start", params: { project: "proj_game", runner: "pc" } },
];

describe("buildPlanCard", () => {
  it("makes ONE card for the scenario-9 plan with three parts, medium risk, undo", () => {
    const card = buildPlanCard(SCENARIO, ctx);
    expect(card.command).toBe("compose");
    expect(card.parts).toHaveLength(3);
    expect(card.impact.risk).toBe("medium");
    expect(card.scope).toBe("global");
    expect(card.reversible).toBe(true);
    expect(card.projectId).toBe("proj_game");
    expect(card.projectName).toBe("Space game");
    expect(card.duration).toBe("until 06:00");
    expect(card.expiresAt).toBe("2026-10-21T04:00:00.000Z");
    const [sw, budget, start] = card.parts ?? [];
    expect(sw).toMatchObject({
      what: "the active project",
      oldValue: "PharmaWatch",
      newValue: "Space game",
      impact: { risk: "low" },
    });
    // The budget step applies to the project the first step switched to.
    expect(budget).toMatchObject({
      what: "tonight's session budget for Space game",
      newValue: "$15.00",
      duration: "until 06:00",
      impact: { risk: "medium" },
      projectId: "proj_game",
    });
    expect(start).toMatchObject({
      what: "a session on Space game on your PC",
      oldValue: "no session",
      impact: { risk: "low" },
    });
    const text = renderCard(card);
    expect(text).toMatch(/^Plan of 3 changes:/);
    expect(text).toContain("Risk: medium.");
    expect(text).toContain("Undo: Tap Undo in the change log.");
  });

  it("marks a monthly cap raise and anything above the ceiling high", () => {
    const month = buildPlanCard(
      [{ name: "budget.set", params: { scope: "month", amountUsd: 250 } }],
      ctx,
    );
    expect(month.impact.risk).toBe("high");
    expect(month.oldValue).toBe("$150.00");
    const over = buildPlanCard(
      [{ name: "budget.set", params: { scope: "session", amountUsd: 200 } }],
      ctx,
    );
    expect(over.impact.risk).toBe("high");
    const lower = buildPlanCard(
      [{ name: "budget.set", params: { scope: "month", amountUsd: 100 } }],
      ctx,
    );
    expect(lower.impact.risk).toBe("medium");
  });

  it("with an unknown ceiling it says so and treats a monthly change as a raise", () => {
    const unknown: CardContext = { ...ctx, monthlyCeilingUsdMicro: null };
    const month = buildPlanCard(
      [{ name: "budget.set", params: { scope: "month", amountUsd: 100 } }],
      unknown,
    );
    expect(month.oldValue).toBe("the current cap");
    expect(month.impact.risk).toBe("high");
    expect(month.impact.costUsdMicro).toBeUndefined();
    expect(month.sentence).toBe("Raised the monthly cap from the current cap to $100.00. Undo.");
    // Without a known ceiling a session budget is never called "above the ceiling".
    const session = buildPlanCard(
      [{ name: "budget.set", params: { scope: "session", amountUsd: 200 } }],
      unknown,
    );
    expect(session.impact.risk).toBe("medium");
    // The undo of a monthly change restores by the PC's log when the phone has no number.
    const plan = [{ name: "budget.set", params: { scope: "month", amountUsd: 100 } }];
    expect(inversePlan(plan, month, unknown)).toEqual([
      { name: "budget.set", params: { scope: "month", restore: true } },
    ]);
    expect(inversePlan(plan, buildPlanCard(plan, ctx), ctx)).toEqual([
      { name: "budget.set", params: { scope: "month", restore: true, amountUsd: 150 } },
    ]);
    // An amount in micro-dollars reads as its dollars.
    const micro = [
      { name: "budget.set", params: { scope: "project", amountUsdMicro: 10_000_000 } },
    ];
    expect(buildPlanCard(micro, unknown).newValue).toBe("$10.00");
  });

  it("says when a command applies to the active project and formats amounts", () => {
    const card = buildPlanCard(
      [{ name: "budget.set", params: { scope: "project", amountUsd: 60 } }],
      ctx,
    );
    expect(card.usesActiveProject).toBe(true);
    expect(card.oldValue).toBe("$50.00");
    expect(card.impact.costUsdMicro).toBe(10_000_000);
    expect(renderCard(card)).toContain("(PharmaWatch, the active project)");
    expect(formatUsd(12_500_000)).toBe("$12.50");
    expect(formatUsd(5_000_000)).toBe("$5.00");
    const stop = buildPlanCard([{ name: "session.stop", params: { scope: "all" } }], ctx);
    expect(stop.reversible).toBe(false);
    expect(stop.scope).toBe("global");
    expect(() => buildPlanCard([], ctx)).toThrow(/at least one/);
  });
});

describe("inversePlan", () => {
  it("reverses the scenario: stop the session, restore the budget, switch back", () => {
    const card = buildPlanCard(SCENARIO, ctx);
    const inverse = inversePlan(SCENARIO, card, ctx);
    expect(inverse).toEqual([
      {
        name: "session.stop",
        params: { scope: "agent", reason: "undo of session.start", project: "proj_game" },
      },
      { name: "budget.set", params: { scope: "session", restore: true, project: "proj_game" } },
      { name: "project.switch", params: { back: true } },
    ]);
  });

  it("restores a known project budget and refuses irreversible steps", () => {
    const plan = [
      { name: "budget.set", params: { scope: "project", amountUsd: 60, project: "proj_game" } },
    ];
    const card = buildPlanCard(plan, ctx);
    expect(inversePlan(plan, card, ctx)).toEqual([
      {
        name: "budget.set",
        params: { scope: "project", restore: true, project: "proj_game", amountUsd: 40 },
      },
    ]);
    const stop = [{ name: "session.stop", params: { scope: "all" } }];
    expect(inversePlan(stop, buildPlanCard(stop, ctx), ctx)).toBeNull();
  });
});

// A01 fixup1 (W8j-lce-leftcent, never cut: money; ADR 0128, point 2): the phone's card says a
// stored cap or budget to the nearest cent, as the PC's card does.
describe("A01 fixup1: the phone's card reads a stored part of a cent to the nearest cent", () => {
  it("a monthly cap of $4.375 reads $4.38, a project budget of $0.015 reads $0.02 and one of $4.986712 $4.99", () => {
    const month = buildPlanCard(
      [{ name: "budget.set", params: { scope: "month", amountUsd: 150 } }],
      { ...ctx, monthlyCeilingUsdMicro: 4_375_000 },
    );
    expect(month).toMatchObject({ oldValue: "$4.38", newValue: "$150.00" });
    expect(month.sentence).toBe("Raised the monthly cap from $4.38 to $150.00. Undo.");
    const project = buildPlanCard(
      [{ name: "budget.set", params: { scope: "project", amountUsd: 20, project: "proj_pharma" } }],
      {
        ...ctx,
        projects: [{ id: "proj_pharma", name: "PharmaWatch", budgetUsdMicro: 15_000 }],
      },
    );
    expect(project.oldValue).toBe("$0.02");
    expect(formatUsd(4_986_712)).toBe("$4.99");
  });
});

// A01 fixup1 (W8j-lce-budgetround): the card builder refuses a plan whose amount has more than
// two decimals, whatever built it (a sentence, the Remote controls, an undo): it would say the figure
// cut while the plan carries the uncut one.
describe("A01 fixup1: no card for an amount with more than two decimals", () => {
  it("budget.set 0.015 and session.start 4.986 are refused in the one sentence; 0.01 makes a card", () => {
    const TWO = "A dollar amount has at most two decimals, like 0.01 or 0.02.";
    expect(() =>
      buildPlanCard([{ name: "budget.set", params: { scope: "session", amountUsd: 0.015 } }], ctx),
    ).toThrow(TWO);
    expect(() =>
      buildPlanCard([{ name: "session.start", params: { runner: "pc", budgetUsd: 4.986 } }], ctx),
    ).toThrow(TWO);
    expect(
      buildPlanCard([{ name: "budget.set", params: { scope: "session", amountUsd: 0.01 } }], ctx)
        .newValue,
    ).toBe("$0.01");
  });
});
