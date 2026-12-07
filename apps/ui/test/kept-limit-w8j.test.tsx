import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createHarness, type Harness, renderApp } from "./helpers.tsx";

/**
 * live-early fixup 3 (W8j-stf-sourcewords, the binding rule "fix the whole rule on every path"):
 * accepted work whose pull request GitHub's rate limit refused at a Start waits for that limit to
 * lift, not for GitHub to answer; the Start dialog, Next and the header say so on the screens the
 * person uses. The task's reason is the daemon's stored words for it, written in the owner's zone
 * when GitHub said when the limit lifts (`prLimitReason`); the real-daemon twin, where GitHub's
 * secondary limit refuses the open and the daemon writes that reason, is 'live-early fixup 3:
 * GitHub's rate limit on the Start that opens a waiting pull request' in
 * real-daemon-github-limit.test.ts. Before, the dialog said "Nothing can run: no task is ready."
 * (or "if GitHub answers"), Next did not list the task and the header said "Done: all 3 tasks.".
 */

/** As the daemon stores it after GitHub's limit on changes refused the pull request. */
const LIFTS = "GitHub's limit on changes lifts at 7 December 09:30";
const LIMIT_REASON = `its pull request opens once ${LIFTS}`;

/** proj_atlas with every task done, task_3 kept for its pull request under GitHub's limit. */
function keptUnderLimit(): Harness {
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
  const kept = harness.daemon.state.tasks.find((t) => t.id === "task_3");
  if (!kept) throw new Error("fixture changed");
  kept.reason = LIMIT_REASON;
  return harness;
}

const titleOf = (h: Harness, id: string) =>
  h.daemon.state.tasks.find((t) => t.id === id)?.title ?? "";

describe("live-early fixup 3: kept work whose pull request waits for GitHub's limit, on the Start dialog, Next and the header (W8j-stf-sourcewords)", () => {
  it("the Start dialog says the session opens it if GitHub takes it and when GitHub's limit lifts, at no cost, and Start is on", async () => {
    const harness = keptUnderLimit();
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas", harness);
    await screen.findByTestId("summary");
    await user.click(screen.getByTestId("start-session"));
    const dialog = await screen.findByTestId("start-session-dialog");
    await waitFor(() =>
      expect(within(dialog).getByTestId("start-session-plan").textContent).toBe(
        `This session opens the waiting pull request of "${titleOf(harness, "task_3")}" if GitHub takes it (${LIFTS}); it costs nothing.`,
      ),
    );
    expect(within(dialog).getByTestId("start-session-plan").textContent).not.toMatch(
      /GitHub answers/,
    );
    expect(within(dialog).getByTestId("confirm-start-session")).toBeEnabled();
  });

  it("Next says its pull request opens at the next Start after GitHub's limit lifts, with the time", async () => {
    const harness = keptUnderLimit();
    renderApp("/projects/proj_atlas", harness);
    await waitFor(() =>
      expect(screen.getByTestId("next").textContent).toContain(
        `"${titleOf(harness, "task_3")}": its pull request opens at your next Start after ${LIFTS}.`,
      ),
    );
    expect(screen.getByTestId("next").textContent).not.toMatch(/GitHub answers/);
  });

  it("the header counts it as a pull request that opens later and leaves when to the Overview, never 'Done' with nothing else", async () => {
    const harness = keptUnderLimit();
    const kept = harness.daemon.state.tasks.find((t) => t.id === "task_3");
    if (!kept) throw new Error("fixture changed");
    // The row's label as the daemon's `taskDisplay` gives it for that reason (the real-daemon
    // twin reads it from the daemon).
    kept.display = {
      key: "done",
      label: "Accepted · pull request opens once GitHub's limit lifts",
      tone: "good",
      detail: `Its work is kept on this computer, and your next Start after ${LIFTS} opens its pull request.`,
    } as NonNullable<typeof kept.display>;
    renderApp("/projects/proj_atlas", harness);
    await waitFor(() =>
      expect(screen.getAllByTestId("project-status")[0]?.textContent).toBe(
        "Done: all 3 tasks. 1 pull request opens later; the Overview says when.",
      ),
    );
  });
});
