import { PR_WAITS_REASON } from "@forerunner/runtime/session/github-wait";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createHarness, type Harness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * w8g-start-money, wave 8 (W8g): every start tells the money truth once and in plain words, on
 * the screens the person uses (the fake daemon answers as the daemon does; each case has its
 * real-daemon twin in real-daemon.test.ts).
 */

/** proj_atlas with every task done and nothing open, so only what a case sets can run. */
function quietAtlas(): Harness {
  const harness = createHarness();
  harness.daemon.state.requests = harness.daemon.state.requests.filter(
    (r) => r.projectId !== "proj_atlas",
  );
  harness.daemon.state.sessions = harness.daemon.state.sessions.filter(
    (x) => x.projectId !== "proj_atlas" || !["planned", "running", "paused"].includes(x.status),
  );
  for (const t of harness.daemon.state.tasks.filter((x) => x.projectId === "proj_atlas")) {
    t.status = "done";
    t.dependsOn = [];
    t.riskTier = 1;
  }
  return harness;
}

const titleOf = (h: Harness, id: string) =>
  h.daemon.state.tasks.find((t) => t.id === id)?.title ?? "";

async function openStart(harness: Harness) {
  const user = userEvent.setup();
  renderApp("/projects/proj_atlas", harness);
  await screen.findByTestId("summary");
  await user.click(screen.getByTestId("start-session"));
  return { user, dialog: await screen.findByTestId("start-session-dialog") };
}

/**
 * W8g-ghw-B3 (never cut: a false sentence the person reads): a done task whose pull request
 * waits for GitHub says "your next Start once GitHub answers opens its pull request"; with
 * nothing else ready the Start was refused ("Nothing can run: no task is ready."). A waiting
 * pull request is something a Start does at no cost: the dialog says so and Start is on.
 */
describe("w8g-start-money, wave 8: a pull request that waits for GitHub is a Start of its own (W8g-ghw-B3)", () => {
  it("one accepted task kept for GitHub and nothing ready: the dialog says the session opens its waiting pull request at no cost, Start is on, and its press sends POST /sessions", async () => {
    const harness = quietAtlas();
    const task = harness.daemon.state.tasks.find((t) => t.id === "task_3");
    if (!task) throw new Error("no task_3");
    task.reason = PR_WAITS_REASON;
    const { user, dialog } = await openStart(harness);
    await waitFor(() =>
      expect(within(dialog).getByTestId("start-session-plan").textContent).toBe(
        `This session opens the waiting pull request of "${titleOf(harness, "task_3")}" if GitHub answers; it costs nothing.`,
      ),
    );
    expect(within(dialog).queryByTestId("start-session-cannot-run")).toBeNull();
    expect(within(dialog).queryByTestId("start-session-no-work")).toBeNull();
    const start = within(dialog).getByTestId("confirm-start-session");
    expect(start).toBeEnabled();
    await user.click(start);
    await waitFor(() => expect(postedCalls(harness, "/sessions")).toHaveLength(1));
    expect(postedCalls(harness, "/sessions")[0]?.body).toMatchObject({ projectId: "proj_atlas" });
  });

  it("two kept, nothing ready: both are named in one sentence", async () => {
    const harness = quietAtlas();
    for (const id of ["task_1", "task_3"]) {
      const t = harness.daemon.state.tasks.find((x) => x.id === id);
      if (t) t.reason = PR_WAITS_REASON;
    }
    const { dialog } = await openStart(harness);
    const names = harness.daemon.state.tasks
      .filter((t) => t.projectId === "proj_atlas" && t.reason === PR_WAITS_REASON)
      .map((t) => `"${t.title}"`);
    expect(names).toHaveLength(2);
    await waitFor(() =>
      expect(within(dialog).getByTestId("start-session-plan").textContent).toBe(
        `This session opens the waiting pull requests of ${names[0]} and ${names[1]} if GitHub answers; it costs nothing.`,
      ),
    );
    expect(within(dialog).getByTestId("confirm-start-session")).toBeEnabled();
  });

  it("nothing kept and nothing ready: still refused with 'Nothing can run: no task is ready.'", async () => {
    const harness = quietAtlas();
    const { dialog } = await openStart(harness);
    expect((await within(dialog).findByTestId("start-session-blocked")).textContent).toBe(
      "Nothing can run: no task is ready.",
    );
    expect(within(dialog).getByTestId("confirm-start-session")).toBeDisabled();
  });
});
