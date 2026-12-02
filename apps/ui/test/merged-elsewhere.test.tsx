import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { createHarness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * w8h-github-work-rest, wave 8 (W8f-left-2, never cut: money): a ready task whose same work
 * another Forerunner's pull request did, now merged on GitHub, is never run again here. Its Tasks
 * row and drawer say so in Next's words and offer Mark done (and Edit, Cancel), never Pause or a
 * line that it runs at your next Start; Mark done sends `mark_done` and the row then reads done
 * with that pull request named. The fake daemon builds the row as the daemon's projectTaskViews
 * does (`heldDisplay` from `heldWhy` with why `same_work_merged`). Before: once the other's pull
 * request was merged the row read "Ready" with Pause, and the next Start paid for the work again.
 */

function setWidth(px: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: px });
  window.dispatchEvent(new Event("resize"));
}

afterEach(() => setWidth(1024));

const rowOf = async (id: string) =>
  (await screen.findAllByTestId("task-row")).find(
    (r) => r.getAttribute("data-task-id") === id,
  ) as HTMLElement;

function setUp(opts: { yours?: boolean } = {}) {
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
  const login = opts.yours ? "alice" : "ada";
  harness.daemon.state.heldByOthers = { proj_atlas: { task_3: login } };
  harness.daemon.state.heldWhy = {
    proj_atlas: {
      task_3: {
        login,
        why: "same_work_merged",
        number: 7,
        ...(opts.yours ? { yours: true } : {}),
      },
    },
  };
  const title = harness.daemon.state.tasks.find((t) => t.id === "task_3")?.title ?? "";
  return { harness, title };
}

describe("w8h-github-work-rest, wave 8: a task whose same work the other's merged pull request did offers Mark done (W8f-left-2)", () => {
  for (const width of [1280, 375])
    it(`at ${width} px: the row reads 'Done in ada's merged pull request #7' with Mark done and no Pause; the drawer says Next's sentence; Mark done sends mark_done (no note) and the row reads done`, async () => {
      setWidth(width);
      const user = userEvent.setup();
      const { harness, title } = setUp();
      renderApp("/projects/proj_atlas/tasks", harness);
      const label = "Done in ada's merged pull request #7";
      const said = `"${title}" is done in ada's merged pull request #7: mark it done in Tasks.`;
      const row = await rowOf("task_3");
      expect(row.getAttribute("data-status")).toBe("held");
      expect(within(row).getByTestId("task-status")).toHaveTextContent(label);
      expect(within(row).queryByTestId("action-pause")).toBeNull();
      const mark = within(row).getByTestId("action-mark_done");
      expect(mark).toHaveTextContent("Mark done");
      expect(mark.getAttribute("title")).toBe(
        "Closes it as done: the merged pull request did this work, so nothing runs.",
      );
      await user.click(within(row).getByTestId("task-title"));
      const drawer = await screen.findByTestId("task-drawer");
      expect(within(drawer).getByTestId("drawer-status")).toHaveTextContent(label);
      expect(within(drawer).getByTestId("task-drawer-body")).toHaveTextContent(said);
      const actions = within(drawer).getByTestId("drawer-actions");
      expect(
        within(actions)
          .getAllByRole("button")
          .map((b) => b.textContent),
      ).toEqual(["Mark done", "Edit", "Cancel"]);
      expect(drawer.textContent ?? "").not.toMatch(/next Start|Ready to run/);
      await user.click(within(actions).getByTestId("drawer-action-mark_done"));
      const dialog = await screen.findByTestId("action-dialog");
      expect(within(dialog).getByTestId("action-explain")).toHaveTextContent(
        "Closes it as done: the merged pull request did this work, so nothing runs.",
      );
      // Nothing runs, so no brief takes a note.
      expect(within(dialog).queryByTestId("action-note")).toBeNull();
      await user.click(within(dialog).getByTestId("confirm-action"));
      await waitFor(() => expect(postedCalls(harness, "/tasks/task_3/action")).toHaveLength(1));
      expect(postedCalls(harness, "/tasks/task_3/action")[0]?.body).toMatchObject({
        action: "mark_done",
      });
      expect(postedCalls(harness, "/tasks/task_3/action")[0]?.body).not.toHaveProperty("note");
      await waitFor(async () =>
        expect(within(await rowOf("task_3")).getByTestId("task-status")).toHaveTextContent(label),
      );
      expect((await rowOf("task_3")).getAttribute("data-status")).toBe("done");
      expect(postedCalls(harness, "/sessions")).toHaveLength(0);
    });

  // fixup-w8h-github-work-rest (review blocking 2; design §3.5: every action has one Undo right
  // after it): before, Mark done showed no line, no Undo and nothing in Changes.
  it("Mark done says its line with one Undo and In Changes; Undo puts the row back as it was, with Mark done again", async () => {
    const user = userEvent.setup();
    const { harness, title } = setUp();
    renderApp("/projects/proj_atlas/tasks", harness);
    const label = "Done in ada's merged pull request #7";
    await user.click(within(await rowOf("task_3")).getByTestId("action-mark_done"));
    await user.click(
      within(await screen.findByTestId("action-dialog")).getByTestId("confirm-action"),
    );
    const moved = await screen.findByTestId("task-moved");
    expect(within(moved).getByTestId("task-moved-sentence")).toHaveTextContent(
      `Marked "${title}" done: ada's merged pull request #7 did its work.`,
    );
    expect(within(moved).getByRole("link", { name: "In Changes" })).toBeInTheDocument();
    expect((await rowOf("task_3")).getAttribute("data-status")).toBe("done");
    await user.click(within(moved).getByTestId("task-moved-undo"));
    await waitFor(() =>
      expect(screen.getByTestId("task-moved-sentence")).toHaveTextContent(
        `Undone: "${title}" is open again; ada's merged pull request #7 did its work, so no Start runs it.`,
      ),
    );
    expect(screen.queryByTestId("task-moved-undo")).toBeNull();
    await waitFor(async () =>
      expect((await rowOf("task_3")).getAttribute("data-status")).toBe("held"),
    );
    const row = await rowOf("task_3");
    expect(within(row).getByTestId("task-status")).toHaveTextContent(label);
    expect(within(row).getByTestId("action-mark_done")).toBeInTheDocument();
    expect(postedCalls(harness, "/sessions")).toHaveLength(0);
  });

  it("your other computer's merged pull request: the row and drawer name your other computer, never 'alice's'", async () => {
    const user = userEvent.setup();
    const { harness, title } = setUp({ yours: true });
    renderApp("/projects/proj_atlas/tasks", harness);
    const row = await rowOf("task_3");
    expect(within(row).getByTestId("task-status")).toHaveTextContent(
      "Done in your other computer's merged pull request #7",
    );
    await user.click(within(row).getByTestId("task-title"));
    const drawer = await screen.findByTestId("task-drawer");
    expect(within(drawer).getByTestId("task-drawer-body")).toHaveTextContent(
      `"${title}" is done in your other computer's merged pull request #7: mark it done in Tasks.`,
    );
    expect(drawer.textContent ?? "").not.toContain("alice's");
  });

  it("a held task that waits for a pull request still offers no Mark done", async () => {
    const { harness } = setUp();
    harness.daemon.state.heldWhy = {
      proj_atlas: { task_3: { login: "ada", why: "same_work", number: 7 } },
    };
    renderApp("/projects/proj_atlas/tasks", harness);
    const row = await rowOf("task_3");
    expect(within(row).getByTestId("task-status")).toHaveTextContent(
      "Waits for ada's pull request #7",
    );
    expect(within(row).queryByTestId("action-mark_done")).toBeNull();
  });
});
