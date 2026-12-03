import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ApiError, createClient, type DaemonClient } from "../src/api/client.ts";
import { createFakeDaemon } from "./fake-daemon.ts";
import { createHarness, fetchFromApp, postedCalls, renderApp, testConfig } from "./helpers.tsx";

/**
 * w8i-redo-minor-b, wave 8: the fake daemon answers as the real one does, so the UI's own suite
 * tests what the person meets (validation rule 3). Each case names its real-daemon twin in
 * apps/ui/test/real-daemon.test.ts ('w8i-redo-minor-b, wave 8: ...').
 */

const clientOf = (daemon: ReturnType<typeof createFakeDaemon>): DaemonClient =>
  createClient(testConfig("tok"), fetchFromApp(daemon.app));

/** The intake status as the daemon's `intakeStatusView` always sends it: every key, no gaps. */
const intakeView = (projectId: string, state: string) => ({
  projectId,
  state,
  requestId: null,
  outcome: null,
  appliedAt: null,
  docs: null,
  error: null,
  wait: null,
  note: null,
  closed: false,
});

/**
 * W8g-jt2-fakeclosed: the daemon's intake status always says `closed` (false unless the person
 * closed the nothing-new line), `note` and `wait` (null when there is none). Before, the fake's
 * status for a project with no plan yet, a plan being drafted, a filed plan card and a Retry left
 * the three out, so a screen that read `closed === false` passed against the real daemon only.
 * Real twin: 'w8i-redo-minor-b, wave 8: the intake status always says closed, note and wait'.
 */
describe("w8i-redo-minor-b, wave 8: the fake's intake status always says closed, note and wait (W8g-jt2-fakeclosed)", () => {
  it("no plan yet, Close on no nothing-new line, Add to it (drafting, then its card filed) and Retry each answer closed: false with note and wait null", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const client = clientOf(daemon);
    const id = "proj_atlas";
    daemon.state.requests = daemon.state.requests.filter((r) => r.projectId !== id);
    delete daemon.state.intake[id];
    expect(await client.intakeStatus(id)).toEqual(intakeView(id, "none"));
    // Close with no nothing-new line: the status as it stands.
    expect(await client.closeIntakeNote(id)).toEqual(intakeView(id, "none"));
    // Retry of a plan never drafted: drafting at once.
    expect(await client.retryIntake(id)).toEqual(intakeView(id, "drafting"));
    // Add to it: drafting until the card is filed, then pending with the card's request.
    delete daemon.state.intake[id];
    daemon.state.holdDrafting[id] = true;
    expect(await client.proposeIntakeInBackground(id, { brief: "A page for the club" })).toEqual(
      intakeView(id, "drafting"),
    );
    expect(await client.intakeStatus(id)).toEqual(intakeView(id, "drafting"));
    daemon.state.finishDrafting[id]?.();
    const filed = await client.intakeStatus(id);
    expect(filed).toEqual({ ...intakeView(id, "pending"), requestId: filed.requestId });
    expect(filed.requestId).toEqual(expect.any(String));
  });
});

/**
 * W8h-ghw3-fakecode: a task action the row does not offer is refused by the daemon with 409 and,
 * by its error mapping (ADR 0025), the code "conflict", the runtime's own code ("validation") in
 * `details.cause`, `details.reason: "not_offered"` and the task as it is now in `details.task`,
 * so the Tasks tab's dialog shows the row as it is now. Before, the fake's Mark done refusal
 * answered the code "validation" and every other refusal "conflict", neither with the cause, the
 * reason or the task. Real twin: 'w8i-redo-minor-b, wave 8: a task action the row does not offer'.
 */
describe("w8i-redo-minor-b, wave 8: the fake refuses a task action the row does not offer as the daemon does (W8h-ghw3-fakecode)", () => {
  it("Mark done and Redo on a ready task: 409 'conflict', cause 'validation', reason 'not_offered', the task as it is now", async () => {
    const daemon = createFakeDaemon({ token: "tok" });
    const client = clientOf(daemon);
    const task = daemon.state.tasks.find((t) => t.id === "task_3");
    if (!task) throw new Error("fixture task_3");
    task.status = "ready";
    const row = (await client.tasks("proj_atlas")).find((t) => t.id === "task_3");
    for (const action of ["mark_done", "redo"] as const) {
      const refused = await client
        .taskAction("task_3", { version: row?.version ?? 0, action })
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(refused, action).toBeInstanceOf(ApiError);
      const e = refused as ApiError;
      expect(e.status, action).toBe(409);
      expect(e.code, action).toBe("conflict");
      expect(e.message, action).toBe(
        `"${task.title}" is Ready: ${action === "redo" ? "Redo" : "Mark done"} is not offered for it.`,
      );
      expect(e.details, action).toMatchObject({
        cause: "validation",
        reason: "not_offered",
        taskId: "task_3",
        action,
        task: { id: "task_3", version: row?.version, status: "ready" },
      });
    }
  });

  it("the person's Mark done on a row whose hold went meanwhile: the dialog says the refusal and the row reads Ready, with no Mark done", async () => {
    const user = userEvent.setup();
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
    }
    harness.daemon.state.heldByOthers = { proj_atlas: { task_3: "ada" } };
    harness.daemon.state.heldWhy = {
      proj_atlas: { task_3: { login: "ada", why: "same_work_merged", number: 7 } },
    };
    const title = harness.daemon.state.tasks.find((t) => t.id === "task_3")?.title ?? "";
    renderApp("/projects/proj_atlas/tasks", harness);
    const rowOf = async () =>
      (await screen.findAllByTestId("task-row")).find(
        (r) => r.getAttribute("data-task-id") === "task_3",
      ) as HTMLElement;
    await user.click(within(await rowOf()).getByTestId("action-mark_done"));
    const dialog = await screen.findByTestId("action-dialog");
    // Meanwhile the hold went (GitHub no longer says the same work was merged).
    harness.daemon.state.heldByOthers = {};
    harness.daemon.state.heldWhy = {};
    await user.click(within(dialog).getByTestId("confirm-action"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/task_3/action")).toHaveLength(1));
    await waitFor(() =>
      expect(screen.getByTestId("action-dialog")).toHaveTextContent(
        `"${title}" is Ready: Mark done is not offered for it.`,
      ),
    );
    // The row and the dialog show the task as it is now: no Mark done to press again.
    await waitFor(async () => expect((await rowOf()).getAttribute("data-status")).toBe("ready"));
    expect(within(await rowOf()).queryByTestId("action-mark_done")).toBeNull();
    expect(within(screen.getByTestId("action-dialog")).queryByTestId("confirm-action")).toBeNull();
    expect(postedCalls(harness, "/sessions")).toHaveLength(0);
  });
});
