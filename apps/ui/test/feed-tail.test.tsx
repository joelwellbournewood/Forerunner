import { SAME_WORK_REASON } from "@forerunner/runtime/loop/status-board-words";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createHarness, renderApp } from "./helpers.tsx";

/**
 * w8f-feed-tail, wave 8: the 'On GitHub' block and what the other person's Forerunner holds,
 * on the screens the person uses (the fake daemon answers as the daemon does).
 */

const rowOf = async (id: string) =>
  (await screen.findAllByTestId("task-row")).find(
    (r) => r.getAttribute("data-task-id") === id,
  ) as HTMLElement;

/** One ready task (task_3) of proj_atlas; nothing else open. */
function oneReady(reason: string) {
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
    if (t.id === "task_3") t.reason = reason;
  }
  const title = harness.daemon.state.tasks.find((t) => t.id === "task_3")?.title ?? "";
  return { harness, title };
}

/**
 * W8g-ghw2-lapsed (never cut: a false sentence the person reads): while the last status read
 * could not reach GitHub, a task whose wait is kept on it says that wait on its row, in its
 * drawer and in the Overview's Next, without a login or a number, never "Ready" with Pause.
 */
describe("w8f-feed-tail, wave 8: a kept wait while GitHub cannot be read (W8g-ghw2-lapsed)", () => {
  const CASES = [
    [
      "the same work",
      SAME_WORK_REASON,
      (t: string) =>
        `"${t}" waits for another Forerunner's pull request, which does the same work.`,
    ],
    [
      "the other's files",
      "Needs index.html from another Forerunner's pull request that waits for Merge.",
      (t: string) => `"${t}" waits for another Forerunner's pull request to be merged.`,
    ],
  ] as const;
  for (const [what, reason, sentence] of CASES) {
    it(`${what}: the row reads 'Waits for another Forerunner's pull request' with no Pause, the drawer and Next say the wait; a read that works again gives 'Ready'`, async () => {
      const user = userEvent.setup();
      const { harness, title } = oneReady(reason);
      harness.daemon.state.githubReadFailed = { proj_atlas: true };
      renderApp("/projects/proj_atlas/tasks", harness);
      const row = await rowOf("task_3");
      expect(row.getAttribute("data-status")).toBe("held");
      expect(within(row).getByTestId("task-status")).toHaveTextContent(
        "Waits for another Forerunner's pull request",
      );
      expect(within(row).queryByTestId("action-pause")).toBeNull();
      await user.click(within(row).getByTestId("task-title"));
      const drawer = await screen.findByTestId("task-drawer");
      expect(within(drawer).getByTestId("task-drawer-body")).toHaveTextContent(sentence(title));
      expect(drawer.textContent ?? "").not.toMatch(/next Start|Ready to run/);
      const summary = await harness.client.projectSummary("proj_atlas");
      expect(summary.next).toEqual([sentence(title)]);
      // GitHub answers again (the mark is cleared): the task is ready, as a Start would run it.
      delete harness.daemon.state.githubReadFailed;
      expect((await harness.client.projectSummary("proj_atlas")).next).toEqual([
        `"${title}": Ready`,
      ]);
    });
  }
});
