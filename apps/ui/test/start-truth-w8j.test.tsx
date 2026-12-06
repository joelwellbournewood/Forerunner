import { PR_WAITS_REASON } from "@forerunner/runtime/session/github-wait";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createClient } from "../src/api/client.ts";
import { StartSessionDialog } from "../src/pages/project/StartSessionDialog.tsx";
import { createHarness, type Harness, renderApp, renderWith, testConfig } from "./helpers.tsx";

/**
 * w8j-start-truth, wave 8 (W8j): the Start dialog and the project header say only what is true,
 * on the screens the person uses (the fake daemon answers as the daemon does; the cases that
 * read the daemon's answer have their real-daemon twin in real-daemon-*.test.ts, describe blocks
 * named 'w8j-start-truth, wave 8').
 */

/**
 * A harness whose reads of the project's start check wait until `answer()`, as they do while
 * GitHub hangs: the daemon reads what another Forerunner's work holds from GitHub before it
 * answers (W8h-ghw3-dialogstale), up to its 5-second timeout.
 */
function holdStartChecks(projectId = "proj_atlas"): Harness & {
  asked: () => number;
  answer: () => Promise<void>;
} {
  const harness = createHarness();
  const { app } = harness.daemon;
  let asked = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const client = createClient(testConfig(), (input, init) => {
    if (new URL(String(input)).pathname === `/projects/${projectId}/start-check`) {
      asked += 1;
      return gate.then(() => app.fetch(new Request(input, init)));
    }
    return Promise.resolve(app.fetch(new Request(input, init)));
  });
  return {
    ...harness,
    client,
    asked: () => asked,
    answer: () =>
      act(async () => {
        release();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }),
  };
}

/** The budget field's hint: it is inside the field's label, under the input. */
const hintOf = (dialog: HTMLElement) =>
  within(dialog)
    .getByLabelText(/Session budget/)
    .closest("label")?.textContent ?? "";

describe("w8j-start-truth, wave 8: the Start dialog never says the default is filled in while the field is empty (W8i-ma-prefillwait)", () => {
  it("while the start check waits for GitHub, the field is empty and the hint says it is filling in the default; once answered, the default is there and the hint says so", async () => {
    const user = userEvent.setup();
    const harness = holdStartChecks();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    await waitFor(() => expect(harness.asked()).toBeGreaterThan(0));
    const budget = within(dialog).getByLabelText(/Session budget/);
    // The default comes from the daemon's first start check, which waits for GitHub.
    expect(budget).toHaveValue("");
    expect(dialog).not.toHaveTextContent("The project's default is filled in.");
    expect(dialog).toHaveTextContent("Filling in the project's default…");
    await harness.answer();
    await waitFor(() => expect(budget).toHaveValue("5.00"));
    expect(dialog).toHaveTextContent("The project's default is filled in.");
    expect(dialog).not.toHaveTextContent("Filling in the project's default…");
    // Emptied by the person: the session runs with the default, and the hint says that.
    await user.clear(budget);
    expect(budget).toHaveValue("");
    expect(dialog).not.toHaveTextContent("The project's default is filled in.");
    expect(dialog).toHaveTextContent("Left empty, the session runs with the project's default.");
    // Another figure typed: the hint names the default beside it, not "filled in".
    await user.type(budget, "3");
    expect(dialog).not.toHaveTextContent("The project's default is filled in.");
    expect(dialog).toHaveTextContent("The project's default is CHF 5.00.");
  });

  it("Continue fills in what is left of the session's budget at once: it needs no start check for that", async () => {
    const harness = holdStartChecks();
    renderWith(
      <StartSessionDialog
        open
        onClose={() => {}}
        projectId="proj_atlas"
        continues={{
          sessionId: "sess_1",
          budget: { usdMicro: 1_500_000, chfMicro: 1_200_000 },
        }}
      />,
      harness,
    );
    const dialog = await screen.findByTestId("start-session-dialog");
    await waitFor(() => expect(harness.asked()).toBeGreaterThan(0));
    await waitFor(() =>
      expect(within(dialog).getByLabelText(/Session budget/)).toHaveValue("1.20"),
    );
    expect(dialog).toHaveTextContent(
      "What is left of that session's budget is filled in: it goes on with that, never more.",
    );
    expect(hintOf(dialog)).not.toContain("Filling in");
  });
});

/**
 * W8i-ma-dialogopens (never cut: a Start that does more than its dialog says). On the bench,
 * after a Redo with GitHub back, the dialog said only 'This session runs "Write the about page in
 * about.md" (about CHF 0.02).' while the session also opened the kept pull request of another
 * task, which the header ("1 pull request opens later") and Next said. The dialog named such pull
 * requests only when nothing else ran.
 */
describe("w8j-start-truth, wave 8: the Start dialog names every pull request the Start opens (W8i-ma-dialogopens)", () => {
  /** proj_atlas with "task_3" ready and the given tasks accepted with their pull request kept. */
  function keptBesideReady(kept: string[]): Harness {
    const harness = createHarness();
    harness.daemon.state.requests = harness.daemon.state.requests.filter(
      (r) => r.projectId !== "proj_atlas",
    );
    harness.daemon.state.sessions = harness.daemon.state.sessions.filter(
      (x) => x.projectId !== "proj_atlas" || !["planned", "running", "paused"].includes(x.status),
    );
    for (const t of harness.daemon.state.tasks.filter((x) => x.projectId === "proj_atlas")) {
      t.status = t.id === "task_3" ? "ready" : "done";
      t.dependsOn = [];
      t.riskTier = 1;
      if (kept.includes(t.id)) t.reason = PR_WAITS_REASON;
    }
    return harness;
  }
  const titleOf = (h: Harness, id: string) =>
    h.daemon.state.tasks.find((t) => t.id === id)?.title ?? "";
  const planOf = async (harness: Harness) => {
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    return { dialog, plan: await within(dialog).findByTestId("start-session-plan") };
  };

  it("one ready task and one kept pull request: the plan says what it runs, then that it also opens the kept one at no cost", async () => {
    const harness = keptBesideReady(["task_1"]);
    const { dialog, plan } = await planOf(harness);
    await waitFor(() =>
      expect(plan.textContent).toMatch(
        new RegExp(
          `^This session runs "${titleOf(harness, "task_3")}" \\(about CHF \\d+\\.\\d\\d\\)\\. It also opens the waiting pull request of "${titleOf(harness, "task_1")}" if GitHub answers; that costs nothing\\.$`,
        ),
      ),
    );
    expect(within(dialog).getByTestId("confirm-start-session")).toBeEnabled();
  });

  it("two kept beside the ready one: both are named in the one sentence after the plan", async () => {
    const harness = keptBesideReady(["task_1", "task_2"]);
    const { plan } = await planOf(harness);
    await waitFor(() =>
      expect(plan.textContent).toContain(
        `It also opens the waiting pull requests of "${titleOf(harness, "task_1")}" and "${titleOf(harness, "task_2")}" if GitHub answers; that costs nothing.`,
      ),
    );
    expect(plan.textContent).toMatch(
      new RegExp(`^This session runs "${titleOf(harness, "task_3")}"`),
    );
  });
});

/**
 * fixup-w8j-start-truth (review blocking 1, validation rule 3; W8j-chf-queuedstart). The Start
 * dialog asks the start check with the CHF typed (`budgetChfMicro`) and sizes its plan from the
 * answer. The fake answers at the daemon's rate as the daemon does; the real-daemon twin is
 * "GET start-check with budgetChfMicro (CHF 8.00) at …" in real-daemon-budgets.test.ts. At 1.25, a
 * task larger than the work of the CHF 5.00 default (USD 3.20) fits that of CHF 8.00 (USD 5.12).
 */
describe("w8j-start-truth, wave 8: the Start dialog sizes its plan with the CHF typed (W8j-chf-queuedstart)", () => {
  it("at 1.25, the default says the task is larger than the work budget; with 8 typed, the dialog asks with CHF 8.00 and the plan runs it", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.chfPerUsd = 1.25;
    harness.daemon.state.requests = harness.daemon.state.requests.filter(
      (r) => r.projectId !== "proj_atlas",
    );
    harness.daemon.state.sessions = harness.daemon.state.sessions.filter(
      (x) => x.projectId !== "proj_atlas" || !["planned", "running", "paused"].includes(x.status),
    );
    for (const t of harness.daemon.state.tasks.filter((x) => x.projectId === "proj_atlas")) {
      t.status = t.id === "task_3" ? "ready" : "done";
      t.dependsOn = [];
      t.riskTier = 1;
    }
    const big = harness.daemon.state.tasks.find((t) => t.id === "task_3");
    if (!big) throw new Error("fixture changed");
    big.estimate = { usdMicro: 4_000_000, chfMicro: 5_000_000 };
    big.budget = { usdMicro: 0, chfMicro: 0 };
    // What the dialog asks the start check, as the daemon reads the query.
    const asked: URLSearchParams[] = [];
    const { app } = harness.daemon;
    const client = createClient(testConfig(), (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === "/projects/proj_atlas/start-check") asked.push(url.searchParams);
      return Promise.resolve(app.fetch(new Request(input, init)));
    });
    renderApp("/projects/proj_atlas", { ...harness, client });
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    const budget = within(dialog).getByLabelText(/Session budget/);
    await waitFor(() => expect(budget).toHaveValue("5.00"));
    // The default: asked with no figure; the task is larger than the work of CHF 5.00.
    expect(asked[0]?.has("budgetChfMicro")).toBe(false);
    expect(asked[0]?.has("budgetUsdMicro")).toBe(false);
    expect(await within(dialog).findByTestId("start-session-oversized")).toHaveTextContent(
      `"${big.title}" needs about CHF`,
    );
    await user.clear(budget);
    await user.type(budget, "8");
    // The CHF typed goes to the daemon as typed, never as USD at a rate the UI guessed.
    await waitFor(() => expect(asked.at(-1)?.get("budgetChfMicro")).toBe("8000000"));
    expect(asked.at(-1)?.has("budgetUsdMicro")).toBe(false);
    await waitFor(() =>
      expect(within(dialog).queryByTestId("start-session-oversized")).not.toBeInTheDocument(),
    );
    expect(within(dialog).getByTestId("start-session-plan").textContent).toMatch(
      new RegExp(`^This session runs "${big.title}" \\(about CHF \\d+\\.\\d\\d\\)\\.$`),
    );
    expect(within(dialog).getByTestId("confirm-start-session")).toBeEnabled();
  });
});
