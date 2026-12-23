import type { ReviewView } from "@forerunner/runtime/daemon/api-types";
import { reviewPartUsdMicro } from "@forerunner/runtime/estimates/model";
import { CREDENTIAL_WAIT_REASON, waitRowWords } from "@forerunner/runtime/session/credential-wait";
import { GITHUB_WAIT_LABEL, GITHUB_WAIT_REASON } from "@forerunner/runtime/session/github-wait";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import type { EventSourceLike, StreamOptions } from "../src/api/sse.ts";
import { formatUsd } from "../src/lib/money.ts";
import { actionExplain } from "../src/lib/task-actions.ts";
import {
  AGENT_ONLY_STATUSES as UI_AGENT_ONLY,
  TASK_TRANSITIONS as UI_TRANSITIONS,
} from "../src/lib/task-transitions.ts";
import { filterTasks, latestRunByTask } from "../src/pages/project/TasksTab.tsx";
import { AppRoutes } from "../src/routes.tsx";
import { AppProvider } from "../src/store/context.tsx";
import { fakeSandboxView } from "./fake-daemon.ts";
import { projectTaskViews } from "./fake-tasks.ts";
import { money, RUNS, TASKS } from "./fixtures.ts";
import { createHarness, type Harness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * The Tasks tab (design §3.5, core-experience.md; ADR 0102). The walks found the raw state
 * machine: "Needs me / Mark failed / Send to review / Mark done" buttons, `needs_human` badges,
 * "ready → needs_human" as a dialog's whole explanation, rows that never followed a running
 * session, a task that could not be opened, edited, reopened or redone, and "ready" on a task
 * that waited for another or for Docker. Each test clicks what the person clicks and asserts
 * what appears and what goes over the wire.
 */

const RAW = /needs_human|in_progress|in_review|claimed|tier \d|ready → |→/;

/** An `/events` EventSource wired to the fake daemon's listeners, open at once. */
function liveEvents(harness: Harness): StreamOptions {
  const factory = (_url: string): EventSourceLike => {
    const listeners = new Map<string, Array<(ev: MessageEvent) => void>>();
    const fromDaemon = (event: string, data: unknown) => {
      for (const l of listeners.get(event) ?? []) l({ data: JSON.stringify(data) } as MessageEvent);
    };
    const es: EventSourceLike & { readyState: number } = {
      readyState: 0,
      onerror: null,
      onopen: null,
      addEventListener(type, listener) {
        listeners.set(type, [...(listeners.get(type) ?? []), listener]);
      },
      close() {
        es.readyState = 2;
        harness.daemon.state.listeners.delete(fromDaemon);
      },
    };
    harness.daemon.state.listeners.add(fromDaemon);
    queueMicrotask(() => {
      es.readyState = 1;
      es.onopen?.(new Event("open"));
    });
    return es;
  };
  return { eventSource: factory, setTimer: () => 0, clearTimer: () => {} };
}

const rowOf = async (id: string) =>
  (await screen.findAllByTestId("task-row")).find(
    (r) => r.getAttribute("data-task-id") === id,
  ) as HTMLElement;
const actionsOf = (row: HTMLElement) =>
  within(row)
    .queryAllByTestId(/^action-/)
    .map((b) => b.textContent);

/** A task of the fixtures' project in a given state, added to the fake daemon. */
function addTask(
  harness: Harness,
  id: string,
  title: string,
  extra: Partial<(typeof TASKS)[number]> = {},
) {
  harness.daemon.state.tasks.push({
    ...(TASKS[2] as (typeof TASKS)[number]),
    id,
    title,
    riskTier: 1,
    prUrl: null,
    ...extra,
  });
}

describe("task transitions mirror", () => {
  it("matches the state package's TASK_TRANSITIONS graph", async () => {
    const state = await import("../../../packages/state/src/workflow.ts");
    expect(UI_TRANSITIONS).toEqual(state.TASK_TRANSITIONS);
  });

  it("matches the state package's agent-only statuses (U-013)", async () => {
    const task = await import("../../../packages/state/src/repos/task.ts");
    expect(UI_AGENT_ONLY).toEqual(task.AGENT_ONLY_STATUSES);
  });
});

describe("Tasks tab (design §3.5)", () => {
  it("filters by the status in words and searches what is on screen, never ids", () => {
    const views = projectTaskViews(TASKS, "proj_atlas", [], true, {
      pausedByPerson: new Set(),
      added: new Map(TASKS.map((t, i) => [t.id, i])),
      notLive: new Set(),
      credentialWaits: new Map(),
      inFolder: new Set(),
      folderWork: new Map(),
      byHand: new Map(),
      folderLeft: new Map(),
    });
    expect(
      filterTasks(views, { status: "done", specialist: "", text: "" }).map((t) => t.id),
    ).toEqual(["task_1"]);
    expect(
      filterTasks(views, { status: "review", specialist: "", text: "" }).map((t) => t.id),
    ).toEqual(["task_2"]);
    expect(
      filterTasks(views, { status: "", specialist: "researcher", text: "" }).map((t) => t.id),
    ).toEqual(["task_3"]);
    expect(
      filterTasks(views, { status: "", specialist: "", text: "search BOX" }).map((t) => t.id),
    ).toEqual(["task_2"]);
    // Ids are shown nowhere, so the search does not match them.
    expect(filterTasks(views, { status: "", specialist: "", text: "task_" })).toEqual([]);
    expect(latestRunByTask(RUNS).get("task_2")?.verdict).toBe("revise");
  });

  it("rows in run order with the status in words; no raw state anywhere; plain filter words", async () => {
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas/tasks");
    const rows = await screen.findAllByTestId("task-row");
    // Run order: the medium-priority task first, then the done one and what waited on it.
    expect(rows.map((r) => r.getAttribute("data-task-id"))).toEqual(["task_3", "task_1", "task_2"]);
    const statuses = rows.map((r) => within(r).getByTestId("task-status").textContent);
    expect(statuses).toEqual(["Ready", "Done", "Being reviewed"]);
    expect(screen.getByTestId("tasks").textContent).not.toMatch(RAW);
    const review = within(rows[2] as HTMLElement);
    expect(review.getByText("Add the search box to the header")).toBeInTheDocument();
    expect(review.getByText("coder")).toBeInTheDocument();
    expect(review.getByText("$3.60")).toBeInTheDocument();
    // The critic's call in plain words (U-074).
    expect(review.getByText("sent back")).toBeInTheDocument();
    // The review level in words: "Light review", never "tier 1".
    expect(rows[2]).toHaveTextContent("Light review · Low priority");
    // The filter offers the status words, and filters by them.
    const filter = screen.getByTestId("filter-status") as HTMLSelectElement;
    expect([...filter.options].map((o) => o.textContent)).toContain("Being reviewed");
    expect([...filter.options].map((o) => o.textContent).join(" ")).not.toMatch(RAW);
    await user.selectOptions(filter, "Ready");
    await waitFor(() => expect(screen.getAllByTestId("task-row")).toHaveLength(1));
    expect(screen.getAllByTestId("task-row")[0]).toHaveAttribute("data-task-id", "task_3");
  });

  it("a task waiting for another or for Docker says so, never 'ready' (design §2, U-079)", async () => {
    const harness = createHarness({ sandbox: { state: "not_running" } });
    addTask(harness, "task_wait", "Create notes/todo.md", {
      dependsOn: ["task_3"],
      specialist: null,
      cap: { usdMicro: 2_400_000 },
    });
    addTask(harness, "task_full", "Add a LICENSE file (MIT)", { riskTier: 2 });
    addTask(harness, "task_me", "Confirm the hosting with me", { specialist: "person" });
    renderApp("/projects/proj_atlas/tasks", harness);
    const waiting = await rowOf("task_wait");
    expect(within(waiting).getByTestId("task-status")).toHaveTextContent(
      'Waiting for "Decide the versioning scheme"',
    );
    // No specialist chosen yet: the agent's choice, and the cap is the coder's (the planner's);
    // the line names no specialist the row does not show (polish-words, later #74).
    expect(waiting).toHaveTextContent("Agent's choice");
    expect(within(waiting).getByTestId("task-cap")).toHaveTextContent("each run stops at $2.40");
    expect(within(waiting).getByTestId("task-cap")).not.toHaveTextContent(/coder/);
    // A task for the person: "You", and no run limit (no specialist runs it).
    const mine = await rowOf("task_me");
    expect(mine).toHaveTextContent("You");
    expect(within(mine).queryByTestId("task-cap")).toBeNull();
    expect(within(await rowOf("task_full")).getByTestId("task-status")).toHaveTextContent(
      "Waiting for Docker",
    );
  });

  it("offers each status its own actions; none of Mark failed, Send to review, Mark done, Needs me", async () => {
    const harness = createHarness();
    addTask(harness, "t_draft", "A draft", { status: "draft" });
    addTask(harness, "t_run", "Running now", { status: "in_progress", claimedBy: "agent_alice" });
    addTask(harness, "t_fail", "It failed", { status: "failed", reason: "the model call failed" });
    addTask(harness, "t_gone", "Dropped", { status: "cancelled" });
    addTask(harness, "t_paused", "Paused one", { status: "needs_human" });
    harness.daemon.state.taskMeta.pausedByPerson.add("t_paused");
    renderApp("/projects/proj_atlas/tasks", harness);
    expect(actionsOf(await rowOf("task_3"))).toEqual(["Pause", "Cancel"]);
    expect(actionsOf(await rowOf("task_1"))).toEqual(["Redo"]);
    expect(actionsOf(await rowOf("task_2"))).toEqual(["Cancel"]);
    expect(actionsOf(await rowOf("t_draft"))).toEqual(["Make ready", "Cancel"]);
    expect(actionsOf(await rowOf("t_run"))).toEqual(["Stop", "Cancel"]);
    expect(actionsOf(await rowOf("t_fail"))).toEqual(["Try again", "Cancel"]);
    expect(actionsOf(await rowOf("t_gone"))).toEqual(["Reopen"]);
    expect(actionsOf(await rowOf("t_paused"))).toEqual(["Resume", "Cancel"]);
    const all = screen.getByTestId("task-table").textContent ?? "";
    for (const removed of ["Mark failed", "Send to review", "Mark done", "Needs me"])
      expect(all).not.toContain(removed);
    // The running row names its agent, never an id.
    const running = await rowOf("t_run");
    expect(within(running).getByTestId("task-status")).toHaveTextContent("Running");
    expect(within(running).getByTestId("task-running")).toHaveTextContent("Alice");
    expect(running.textContent).not.toMatch(/agent_alice|claimed by/);
    expect(within(await rowOf("t_fail")).getByTestId("task-status")).toHaveTextContent(
      "Failed: the model call failed",
    );
    // A finished task has no cap line.
    expect(within(await rowOf("task_1")).queryByTestId("task-cap")).toBeNull();
    expect(within(await rowOf("t_gone")).queryByTestId("task-cap")).toBeNull();
  });

  it("a ready task that waits for a Claude credential says until when, and that the person's session goes on then (U-078)", async () => {
    const harness = createHarness();
    // The session put the task back to ready because it waits (leftovers7-session: only such a
    // task says it waits).
    addTask(harness, "t_wait", "Write note A", { reason: CREDENTIAL_WAIT_REASON });
    harness.daemon.state.taskMeta.credentialWaits.set("proj_atlas", {
      label: "Waits until 16:40 (your API key's limit)",
      detail: "Then your session goes on.",
    });
    renderApp("/projects/proj_atlas/tasks?task=t_wait", harness);
    const row = await rowOf("t_wait");
    expect(within(row).getByTestId("task-status")).toHaveTextContent(
      "Waits until 16:40 (your API key's limit)",
    );
    // The drawer says what comes next.
    const drawer = await screen.findByTestId("task-drawer");
    expect(drawer).toHaveTextContent("Then your session goes on.");
    // It is no failure: the ready task's own actions, never Try again.
    expect(actionsOf(row)).toEqual(["Pause", "Cancel"]);
    expect(row.textContent).not.toMatch(/Failed|no billing source/);
  });

  it("a project whose tasks wait for a new key says so in its status, with where to save one (U-078, the review of credential-limits)", async () => {
    // Before: the header fell back to "0 of 2 done [Open Tasks]" while the rows waited.
    const harness = createHarness();
    for (const t of harness.daemon.state.tasks.filter((t) => t.projectId === "proj_atlas"))
      t.status = "done";
    // Nothing else waits on the person or runs here, so the wait is what the status says.
    const others = harness.daemon.state.requests.filter((r) => r.projectId !== "proj_atlas");
    harness.daemon.state.requests.splice(0, Infinity, ...others);
    harness.daemon.state.sessions.splice(0, Infinity);
    addTask(harness, "t_wait", "Write note A", { reason: CREDENTIAL_WAIT_REASON });
    harness.daemon.state.taskMeta.credentialWaits.set("proj_atlas", {
      label: "Waits for a new API key",
      detail: "Save one in Settings; then your session goes on.",
      line: "Waiting for a new API key",
      save: { label: "Save a new key", to: "/setup" },
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    const status = await screen.findByTestId("project-status");
    expect(status).toHaveTextContent("Waiting for a new API key: 1 task");
    const header = screen.getByTestId("project-header");
    expect(within(header).getByRole("link", { name: "Save a new key" })).toHaveAttribute(
      "href",
      "/setup",
    );
  });

  // d1109-starts-engine S-9 (ADR 0118): Make ready and Resume start no session; each says so.
  // Before: "A session will pick it up." and "It is ready again; the next session can run it."
  // w8-l4-leftovers-chat (W8b-left-14): the line is what a ready task meets now, from the
  // daemon's prepared context: with no session of the project running it names the next Start
  // (before: 'the running session takes it if it fits, else your next Start.' with none running).
  it("Make ready and Resume say they start nothing: with no session running, your next Start runs it", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_draft2", "Sketch the import", { status: "draft", version: 1 });
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("t_draft2")).getByTestId("action-make_ready"));
    const dialog = await screen.findByTestId("action-dialog");
    expect(within(dialog).getByTestId("action-explain")).toHaveTextContent(
      "Ready to run: it runs at your next Start.",
    );
    expect(dialog.textContent).not.toMatch(/will pick it up|a session starts|running session/i);
  });

  it("w8-l4-leftovers-chat: Make ready while a session of the project runs: it joins the running session if it fits", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_draft3", "Sketch the export", { status: "draft", version: 1 });
    const session = harness.daemon.state
      .sessions[0] as (typeof harness.daemon.state.sessions)[number];
    harness.daemon.state.sessions.push({
      ...session,
      id: "sess_ready_live",
      projectId: "proj_atlas",
      status: "running",
      endedAt: null,
      summary: "",
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("t_draft3")).getByTestId("action-make_ready"));
    const dialog = await screen.findByTestId("action-dialog");
    expect(within(dialog).getByTestId("action-explain")).toHaveTextContent(
      "Ready to run: it joins the running session if it fits.",
    );
  });

  it("Pause says what it does, sends the action and the note, shows Paused by you, and Undo puts it back", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_notes", "Create notes/todo.md", { version: 1 });
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("t_notes")).getByTestId("action-pause"));
    const dialog = await screen.findByTestId("action-dialog");
    expect(within(dialog).getByText('Pause "Create notes/todo.md"?')).toBeInTheDocument();
    expect(within(dialog).getByTestId("action-explain")).toHaveTextContent(
      "No session runs it until you press Resume.",
    );
    expect(within(dialog).getByText("Goes into the task's next brief.")).toBeInTheDocument();
    expect(dialog.textContent).not.toMatch(RAW);
    await user.type(within(dialog).getByTestId("action-note"), "Wait for the security review");
    await user.click(within(dialog).getByTestId("confirm-action"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/t_notes/action")).toHaveLength(1));
    expect(postedCalls(harness, "/tasks/t_notes/action")[0]?.body).toEqual({
      version: 1,
      action: "pause",
      note: "Wait for the security review",
    });
    await waitFor(async () =>
      expect(within(await rowOf("t_notes")).getByTestId("task-status")).toHaveTextContent(
        "Paused by you",
      ),
    );
    // One line, no "Undo." in it, one Undo button.
    const moved = screen.getByTestId("task-moved");
    expect(within(moved).getByTestId("task-moved-sentence")).toHaveTextContent(
      'Paused "Create notes/todo.md": no session runs it until you press Resume. Your note goes into its next brief.',
    );
    expect(moved.textContent).not.toContain("Undo.");
    expect(within(moved).getAllByRole("button")).toHaveLength(1);
    // The note is queued for the task's next brief.
    expect(harness.daemon.state.queue.map((q) => q.text)).toContain(
      'About "Create notes/todo.md": Wait for the security review',
    );
    await user.click(within(moved).getByTestId("task-moved-undo"));
    await waitFor(async () =>
      expect(within(await rowOf("t_notes")).getByTestId("task-status")).toHaveTextContent("Ready"),
    );
    expect(screen.getByTestId("task-moved-sentence")).toHaveTextContent(
      'Undone: the task "Create notes/todo.md" is ready again.',
    );
    // The note went back with the move.
    expect(harness.daemon.state.queue.find((q) => q.text.endsWith("security review"))?.status).toBe(
      "dismissed",
    );
  });

  it("Cancel names the tasks that wait on it; Reopen brings a cancelled task back", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_next", "Write the migration guide", { dependsOn: ["task_3"] });
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("task_3")).getByTestId("action-cancel"));
    const dialog = await screen.findByTestId("action-dialog");
    expect(within(dialog).getByTestId("action-explain")).toHaveTextContent(
      'Drops it. "Write the migration guide" waits on it and will be stuck.',
    );
    expect(within(dialog).getByTestId("dismiss-action")).toHaveTextContent("Keep task");
    await user.click(within(dialog).getByTestId("confirm-action"));
    await waitFor(async () =>
      expect(within(await rowOf("task_3")).getByTestId("task-status")).toHaveTextContent(
        "Cancelled",
      ),
    );
    expect(screen.getByTestId("task-moved-sentence")).toHaveTextContent(
      'Cancelled "Decide the versioning scheme". Its card in the Inbox was withdrawn. "Write the migration guide" waits on it and is stuck now.',
    );
    await waitFor(async () =>
      expect(within(await rowOf("t_next")).getByTestId("task-status")).toHaveTextContent(
        'Stuck: "Decide the versioning scheme" was cancelled',
      ),
    );
    await user.click(within(await rowOf("task_3")).getByTestId("action-reopen"));
    const reopen = await screen.findByTestId("action-dialog");
    // fixup-w8-l4-leftovers-chat (W8b-left-14): with what a ready task meets now.
    expect(within(reopen).getByTestId("action-explain")).toHaveTextContent(
      "Brings it back as ready; it runs at your next Start.",
    );
    await user.click(within(reopen).getByTestId("confirm-action"));
    await waitFor(async () =>
      expect(within(await rowOf("task_3")).getByTestId("task-status")).toHaveTextContent("Ready"),
    );
    expect(postedCalls(harness, "/tasks/task_3/action").map((c) => c.body)).toEqual([
      { version: 1, action: "cancel" },
      { version: 2, action: "reopen" },
    ]);
  });

  it("Cancel on a running task says its run stops and what it changed is removed, with Undo; a task with a pull request keeps it (ADR 0105)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_run", "Write the About page", {
      status: "in_progress",
      claimedBy: "agent_1",
    });
    addTask(harness, "t_pr", "Add the contact form", {
      status: "in_review",
      prUrl: "https://github.com/acme/site/pull/7",
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("t_run")).getByTestId("action-cancel"));
    const dialog = await screen.findByTestId("action-dialog");
    expect(within(dialog).getByTestId("action-explain")).toHaveTextContent(
      "Drops it. Its run stops and its changes are removed; Undo restores them unless the files changed.",
    );
    await user.click(within(dialog).getByTestId("confirm-action"));
    expect(await screen.findByTestId("task-moved-sentence")).toHaveTextContent(
      'Cancelled "Write the About page": its run stopped and its changes are removed; Undo restores them unless the files changed.',
    );
    expect(screen.getByTestId("task-moved-undo")).toBeInTheDocument();
    expect(postedCalls(harness, "/tasks/t_run/action").map((c) => c.body)).toEqual([
      { version: 1, action: "cancel" },
    ]);
    // Being reviewed, with a pull request: the review stops, the pull request stays open, named
    // with what to do about it (L3-github-10, run L3).
    await user.click(within(await rowOf("t_pr")).getByTestId("action-cancel"));
    const review = await screen.findByTestId("action-dialog");
    expect(within(review).getByTestId("action-explain")).toHaveTextContent(
      "Drops it. Its review stops now; #7 stays open on GitHub: close it there if you do not want it.",
    );
  });

  it("Cancel on a running task of a project linked to your own folder says its changes are removed and Undo restores them, in at most 100 characters (W1, W6-7)", async () => {
    // Before W1 (C-37): "what it wrote stays in your folder", with no way to take it out.
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.taskMeta.inFolder.add("proj_atlas");
    addTask(harness, "t_own", "Tidy the notes folder", {
      status: "in_progress",
      claimedBy: "agent_1",
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("t_own")).getByTestId("action-cancel"));
    const dialog = await screen.findByTestId("action-dialog");
    const explain = within(dialog).getByTestId("action-explain").textContent ?? "";
    expect(explain).toBe(
      "Drops it. Its run stops and its changes are removed; Undo restores them unless the files changed.",
    );
    expect(explain.length).toBeLessThanOrEqual(100);
    await user.click(within(dialog).getByTestId("confirm-action"));
    expect(await screen.findByTestId("task-moved-sentence")).toHaveTextContent(
      'Cancelled "Tidy the notes folder": its run stopped and its changes are removed; Undo restores them unless the files changed.',
    );
  });

  it("a task left Being reviewed with no review going on: Cancel says only Drops it, and the line only that it is cancelled (stops, L-7)", async () => {
    // Live check of phase C: after a quit during its review the row read "Being reviewed" and
    // Cancel's dialog said "Drops it. Its review stops now and what it changed is removed;
    // Undo brings it back."; nothing was removed. The daemon says whether a review goes on.
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_left", "Contact page in contact.html", { status: "in_review" });
    harness.daemon.state.taskMeta.notLive.add("t_left");
    renderApp("/projects/proj_atlas/tasks", harness);
    const row = await rowOf("t_left");
    expect(within(row).getByTestId("task-status")).toHaveTextContent("Being reviewed");
    await user.click(within(row).getByTestId("action-cancel"));
    const dialog = await screen.findByTestId("action-dialog");
    expect(within(dialog).getByTestId("action-explain")).toHaveTextContent(/^Drops it\.$/);
    await user.click(within(dialog).getByTestId("confirm-action"));
    expect(await screen.findByTestId("task-moved-sentence")).toHaveTextContent(
      /^Cancelled "Contact page in contact\.html"\.$/,
    );
    expect(postedCalls(harness, "/tasks/t_left/action").map((c) => c.body)).toEqual([
      { version: 1, action: "cancel" },
    ]);
  });

  it("a task in review whose card waits reads Needs your decision; Cancel promises nothing about its files (phase C review)", async () => {
    // Its review failed in a session that ended (U-045): no review runs, its card waits. It
    // read "Being reviewed", and Cancel said its review stops and its work is removed.
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_failed_review", "Write the Contact page", { status: "in_review" });
    harness.daemon.state.requests.push({
      ...(harness.daemon.state.requests[0] as (typeof harness.daemon.state.requests)[number]),
      id: "req_review_failed",
      taskId: "t_failed_review",
      projectId: "proj_atlas",
      status: "open",
      why: '"Write the Contact page" could not be reviewed.',
      changeCard: { key: "critic:review_failed", task_id: "t_failed_review" },
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    const row = await rowOf("t_failed_review");
    expect(within(row).getByTestId("task-status")).toHaveTextContent("Needs your decision");
    expect(actionsOf(row)).toEqual(["Answer", "Cancel"]);
    await user.click(within(row).getByTestId("action-cancel"));
    const dialog = await screen.findByTestId("action-dialog");
    expect(within(dialog).getByTestId("action-explain")).toHaveTextContent(/^Drops it\.$/);
    await user.click(within(dialog).getByTestId("confirm-action"));
    expect(await screen.findByTestId("task-moved-sentence")).toHaveTextContent(
      'Cancelled "Write the Contact page". Its card in the Inbox was withdrawn.',
    );
  });

  it("Redo on a done task sends what to fix", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("task_1")).getByTestId("action-redo"));
    const dialog = await screen.findByTestId("action-dialog");
    // fixup-w8-l4-leftovers-chat (W8b-left-14): with what a ready task meets now.
    expect(within(dialog).getByTestId("action-explain")).toHaveTextContent(
      "Reopens it; the next attempt fixes what you say is wrong; it runs at your next Start.",
    );
    await user.type(within(dialog).getByTestId("action-note"), "The index misses the FAQ page");
    await user.click(within(dialog).getByTestId("confirm-action"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/task_1/action")).toHaveLength(1));
    expect(postedCalls(harness, "/tasks/task_1/action")[0]?.body).toEqual({
      version: (TASKS[0] as (typeof TASKS)[number]).version,
      action: "redo",
      note: "The index misses the FAQ page",
    });
    await waitFor(async () =>
      expect(within(await rowOf("task_1")).getByTestId("task-status")).toHaveTextContent("Ready"),
    );
  });

  it("Redo names the finished tasks built on the work, also those that only started from it (F82)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_faq", "Write the FAQ", { status: "done", dependsOn: ["task_1"] });
    addTask(harness, "t_style", "Style the pages", { status: "done", buildsOn: ["task_1"] });
    addTask(harness, "t_next", "Check the links", { dependsOn: ["task_1"] });
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("task_1")).getByTestId("action-redo"));
    expect(
      within(await screen.findByTestId("action-dialog")).getByTestId("action-explain"),
    ).toHaveTextContent(
      'it runs at your next Start. "Style the pages" and "Write the FAQ" build on it and stay as they are until the new work is accepted.',
    );
  });

  it("a row changed meanwhile: the dialog says what the task is now, once, and offers what fits", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("task_3")).getByTestId("action-pause"));
    const dialog = await screen.findByTestId("action-dialog");
    // A session took the task meanwhile.
    const task = harness.daemon.state.tasks.find((t) => t.id === "task_3");
    if (!task) throw new Error("no task_3");
    task.status = "in_progress";
    task.claimedBy = "agent_alice";
    task.version += 1;
    await user.click(within(dialog).getByTestId("confirm-action"));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "This task changed: it is now Running.",
    );
    // Said once: not again as a banner over the table.
    expect(screen.getAllByText("This task changed: it is now Running.")).toHaveLength(1);
    // Pause is not offered for a running task: only Close.
    expect(within(dialog).queryByTestId("confirm-action")).toBeNull();
    expect(within(await rowOf("task_3")).getByTestId("task-status")).toHaveTextContent("Running");
  });

  it("Go ahead without on a task waiting for answers; Answer opens the Inbox", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_ask", "Decide where it is published", { status: "needs_human" });
    harness.daemon.state.requests.push({
      ...(harness.daemon.state.requests[0] as (typeof harness.daemon.state.requests)[number]),
      id: "req_ask",
      taskId: "t_ask",
      projectId: "proj_atlas",
      status: "open",
      why: "Where should the page be published?",
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    const row = await rowOf("t_ask");
    expect(within(row).getByTestId("task-status")).toHaveTextContent("Needs your answer");
    expect(actionsOf(row)).toEqual(["Answer", "Go ahead without", "Cancel"]);
    await user.click(within(row).getByTestId("action-go_ahead"));
    const dialog = await screen.findByTestId("action-dialog");
    await user.click(within(dialog).getByTestId("confirm-action"));
    await waitFor(() =>
      expect(screen.getByTestId("task-moved-sentence")).toHaveTextContent(
        '"Decide where it is published" is ready again. Its card in the Inbox was withdrawn.',
      ),
    );
    expect(harness.daemon.state.requests.find((r) => r.id === "req_ask")?.status).toBe("withdrawn");
    // Undo puts it back as it was: it needs the answer again and its card is in the Inbox.
    await user.click(screen.getByTestId("task-moved-undo"));
    await waitFor(() =>
      expect(screen.getByTestId("task-moved-sentence")).toHaveTextContent(
        'Undone: the task "Decide where it is published" needs your answer again; its card is back in the Inbox.',
      ),
    );
    await waitFor(async () =>
      expect(within(await rowOf("t_ask")).getByTestId("task-status")).toHaveTextContent(
        "Needs your answer",
      ),
    );
    expect(harness.daemon.state.requests.find((r) => r.id === "req_ask")?.status).toBe("open");
  });

  it("a task only the person can do offers Answer and Cancel, never Go ahead without", async () => {
    const harness = createHarness();
    addTask(harness, "t_mine", "Choose the domain name", {
      status: "needs_human",
      specialist: "person",
    });
    harness.daemon.state.requests.push({
      ...(harness.daemon.state.requests[0] as (typeof harness.daemon.state.requests)[number]),
      id: "req_mine",
      taskId: "t_mine",
      projectId: "proj_atlas",
      status: "open",
      why: "Which domain name?",
    });
    renderApp("/projects/proj_atlas/tasks?task=t_mine", harness);
    const row = await rowOf("t_mine");
    expect(within(row).getByTestId("task-status")).toHaveTextContent("Needs your answer");
    expect(actionsOf(row)).toEqual(["Answer", "Cancel"]);
    const drawer = await screen.findByTestId("task-drawer");
    expect(within(drawer).queryByTestId("drawer-action-go_ahead")).toBeNull();
  });

  it("the drawer shows each run's own report; the critic's run is the review, with no report of its own", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const work = RUNS.find((r) => r.taskId === "task_2") as (typeof RUNS)[number];
    harness.daemon.state.runs.unshift({
      ...work,
      id: "run_review",
      specialist: "critic",
      createdAt: "2026-04-01T12:00:00.000Z",
    });
    renderApp("/projects/proj_atlas/tasks?task=task_2", harness);
    const drawer = await screen.findByTestId("task-drawer");
    const runs = await within(drawer).findAllByTestId("drawer-run");
    const review = runs.find((r) => r.getAttribute("data-kind") === "review") as HTMLElement;
    const own = runs.find((r) => r.getAttribute("data-kind") === "work") as HTMLElement;
    expect(review).toHaveTextContent(/^Review by the critic/);
    expect(review).not.toHaveTextContent("Wrote the page");
    expect(within(review).queryByTestId("drawer-files")).toBeNull();
    expect(own).toHaveTextContent(/^coder/);
    expect(own).toHaveTextContent("Wrote the page and checked it loads.");
    expect(within(own).getByTestId("drawer-files")).toHaveTextContent("index.html");
    await user.click(within(drawer).getByRole("button", { name: "Close" }));
  });

  it("a helper's run reads as the coder's helper with how it ended and what it spent, never as the critic's review, with no report or files of its own (helpers-core HL-9)", async () => {
    const harness = createHarness();
    const work = RUNS.find((r) => r.taskId === "task_2") as (typeof RUNS)[number];
    harness.daemon.state.runs.unshift({
      ...work,
      id: `${work.id}-h1`,
      specialist: "coder-helper",
      outcome: "killed",
      cost: { usdMicro: 32_800 },
      createdAt: "2026-04-01T12:00:00.000Z",
      parentRunId: work.id,
    });
    renderApp("/projects/proj_atlas/tasks?task=task_2", harness);
    const drawer = await screen.findByTestId("task-drawer");
    const runs = await within(drawer).findAllByTestId("drawer-run");
    expect(runs.map((r) => r.getAttribute("data-kind")).sort()).toEqual(["helper", "work"]);
    const helper = runs.find((r) => r.getAttribute("data-kind") === "helper") as HTMLElement;
    const own = runs.find((r) => r.getAttribute("data-kind") === "work") as HTMLElement;
    expect(helper).toHaveTextContent(/^coder's helper · .* · Stopped · \$0\.03/);
    expect(helper).not.toHaveTextContent(/Review/);
    expect(helper).not.toHaveTextContent("Wrote the page");
    expect(within(helper).queryByTestId("drawer-files")).toBeNull();
    expect(own).toHaveTextContent(/^coder · /);
  });

  it("a run's report with a specialist's markdown reads as text, its file names as typed", async () => {
    // The live run of 2026-11-01: specialists write "**Summary**:" and lists; the drawer showed
    // them as typed, as the session log did.
    const harness = createHarness();
    const work = RUNS.find((r) => r.taskId === "task_2") as (typeof RUNS)[number];
    const index = harness.daemon.state.runs.findIndex((r) => r.id === work.id);
    harness.daemon.state.runs[index] = {
      ...work,
      report:
        "**Summary**: wrote index.html and __tests__/search.test.js.\n- Typing searches\n- Results under 200 ms",
    } as (typeof RUNS)[number];
    renderApp("/projects/proj_atlas/tasks?task=task_2", harness);
    const drawer = await screen.findByTestId("task-drawer");
    const own = (await within(drawer).findAllByTestId("drawer-run")).find(
      (r) => r.getAttribute("data-kind") === "work",
    ) as HTMLElement;
    expect(own.textContent).not.toContain("**");
    expect(own).toHaveTextContent("Summary: wrote index.html and __tests__/search.test.js.");
    expect(within(own).getByText("Summary").tagName).toBe("STRONG");
    expect(
      within(own)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Typing searches", "Results under 200 ms"]);
  });

  it("the drawer shows what a task asks for and its runs; Edit lowers the review level and the row follows", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ sandbox: { state: "not_running" } });
    renderApp("/projects/proj_atlas/tasks", harness);
    // task_3 is a full review on a computer without Docker.
    expect(within(await rowOf("task_3")).getByTestId("task-status")).toHaveTextContent(
      "Waiting for Docker",
    );
    await user.click(within(await rowOf("task_2")).getByTestId("task-title"));
    let drawer = await screen.findByTestId("task-drawer");
    expect(await within(drawer).findByTestId("drawer-asks")).toHaveTextContent(
      "Typing in the header searches the index.",
    );
    expect(within(drawer).getByTestId("drawer-criteria")).toHaveTextContent(
      "Results in under 200 ms",
    );
    expect(within(drawer).getAllByTestId("drawer-run")[0]).toHaveTextContent("coder");
    expect(within(drawer).getByTestId("drawer-review")).toHaveTextContent(
      "The critic sent it back for changes.",
    );
    expect(within(drawer).getByTestId("drawer-waits")).toHaveTextContent(
      '"Index the documentation pages": Done',
    );
    await user.click(within(drawer).getByRole("button", { name: "Close" }));
    await user.click(within(await rowOf("task_3")).getByTestId("task-title"));
    drawer = await screen.findByTestId("task-drawer");
    // Every action of its status with its explanation beside it.
    const actions = await within(drawer).findByTestId("drawer-actions");
    expect(within(actions).getByTestId("drawer-action-edit").closest("li")).toHaveTextContent(
      "EditChange the wording, priority, budget, review level or specialist.",
    );
    await user.click(within(drawer).getByTestId("drawer-action-edit"));
    const form = await within(drawer).findByTestId("edit-task-form");
    const level = within(form).getByTestId("edit-risk-tier") as HTMLSelectElement;
    expect([...level.options].map((o) => o.textContent)).toContain(
      "Full review: needs Docker, not running on this computer",
    );
    expect(within(form).getByTestId("edit-docker-note")).toBeInTheDocument();
    await user.selectOptions(
      level,
      "Light review: the critic reads the work and tries it here; nothing runs in Docker",
    );
    await user.click(within(form).getByTestId("save-task"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/task_3")).toHaveLength(1));
    expect(postedCalls(harness, "/tasks/task_3")[0]).toMatchObject({
      method: "PUT",
      body: expect.objectContaining({ version: 1, riskTier: 1 }),
    });
    await waitFor(async () =>
      expect(within(await rowOf("task_3")).getByTestId("task-status")).toHaveTextContent("Ready"),
    );
    expect(screen.getByTestId("task-moved-sentence")).toHaveTextContent(
      'Changed "Decide the versioning scheme": review level to Light review.',
    );
  });

  it("Edit keeps a deploy at the full review and says so when Save raises it; a level left as it is goes back as stored (ADR 0104)", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ sandbox: { state: "not_running" } });
    const coder = harness.daemon.state.modelSettings.specialists[0];
    if (coder)
      harness.daemon.state.modelSettings.specialists.push({ ...coder, name: "ops-deploy" });
    // A deploy stored at the light review (as New task could make one) and a planner's tier 0.
    addTask(harness, "task_deploy", "Deploy the site", {
      status: "ready",
      riskTier: 1,
      specialist: "ops-deploy",
    });
    addTask(harness, "task_zero", "Write the changelog", {
      status: "ready",
      riskTier: 0,
      specialist: "coder",
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    const openEdit = async (id: string) => {
      await user.click(within(await rowOf(id)).getByTestId("task-title"));
      const drawer = await screen.findByTestId("task-drawer");
      await user.click(await within(drawer).findByTestId("drawer-action-edit"));
      return { drawer, form: await within(drawer).findByTestId("edit-task-form") };
    };

    // The deploy: only the full review levels, the full review shown, and what Save does said.
    let { drawer, form } = await openEdit("task_deploy");
    let level = within(form).getByTestId("edit-risk-tier") as HTMLSelectElement;
    expect([...level.options].map((o) => o.textContent)).toEqual([
      "Full review: needs Docker, not running on this computer",
      "Full review and your sign-off: needs Docker, not running on this computer",
    ]);
    expect(level.value).toBe("2");
    expect(within(form).getByTestId("edit-full-review-note")).toHaveTextContent(
      "A deploy keeps the full review and your sign-off: saving moves this task to the full review.",
    );
    await user.click(within(form).getByTestId("save-task"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/task_deploy")).toHaveLength(1));
    expect(postedCalls(harness, "/tasks/task_deploy")[0]?.body).toMatchObject({
      riskTier: 2,
      specialist: "ops-deploy",
    });
    await user.click(within(drawer).getByRole("button", { name: "Close" }));

    // A planner's tier 0 reads as the light review; a new title alone sends the level as stored.
    ({ drawer, form } = await openEdit("task_zero"));
    level = within(form).getByTestId("edit-risk-tier") as HTMLSelectElement;
    expect(level.value).toBe("1");
    expect(level.selectedOptions[0]?.textContent).toBe(
      "Light review: the critic reads the work and tries it here; nothing runs in Docker",
    );
    expect(within(form).queryByTestId("edit-full-review-note")).toBeNull();
    const title = within(form).getByTestId("edit-title");
    await user.clear(title);
    await user.type(title, "Write the changelog for 2.0");
    await user.click(within(form).getByTestId("save-task"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/task_zero")).toHaveLength(1));
    expect(postedCalls(harness, "/tasks/task_zero")[0]?.body).toMatchObject({
      title: "Write the changelog for 2.0",
      riskTier: 0,
    });
    await user.click(within(drawer).getByRole("button", { name: "Close" }));

    // Handing a light-review task to the deploy specialist: the levels follow, and Save sends
    // the full review the select shows.
    ({ form } = await openEdit("task_zero"));
    await user.selectOptions(within(form).getByTestId("edit-who"), "ops-deploy");
    level = within(form).getByTestId("edit-risk-tier") as HTMLSelectElement;
    expect(level.value).toBe("2");
    expect(within(form).getByTestId("edit-full-review-note")).toBeInTheDocument();
    await user.click(within(form).getByTestId("save-task"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/task_zero")).toHaveLength(2));
    expect(postedCalls(harness, "/tasks/task_zero")[1]?.body).toMatchObject({
      riskTier: 2,
      specialist: "ops-deploy",
    });
  });

  it("New task offers a deploy no light review and says why; the row of a deploy reads the full review it gets (phase C leftover C-2)", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ sandbox: { state: "not_running" } });
    const coder = harness.daemon.state.modelSettings.specialists[0];
    if (coder)
      harness.daemon.state.modelSettings.specialists.push({ ...coder, name: "ops-deploy" });
    // A deploy stored at the light review by a daemon from before.
    addTask(harness, "task_old_deploy", "Deploy the old site", {
      status: "ready",
      riskTier: 1,
      specialist: "ops-deploy",
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    expect(within(await rowOf("task_old_deploy")).getByText(/Full review ·/)).toBeInTheDocument();
    await user.click(screen.getByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    const who = within(dialog).getByTestId("task-who") as HTMLSelectElement;
    await waitFor(() => expect([...who.options].map((o) => o.value)).toContain("ops-deploy"));
    await user.selectOptions(who, "ops-deploy");
    const level = within(dialog).getByTestId("task-risk-tier") as HTMLSelectElement;
    expect([...level.options].map((o) => o.textContent)).toEqual([
      "Full review: needs Docker, not running on this computer",
      "Full review and your sign-off: needs Docker, not running on this computer",
    ]);
    expect(level.value).toBe("2");
    expect(within(dialog).getByTestId("task-full-review-note")).toHaveTextContent(
      "A deploy keeps the full review and your sign-off.",
    );
    await user.type(within(dialog).getByTestId("task-title"), "Deploy the site");
    await user.type(within(dialog).getByTestId("task-outcome"), "The site is online");
    await user.click(within(dialog).getByTestId("create-task"));
    await waitFor(() => expect(postedCalls(harness, "/projects/proj_atlas/tasks")).toHaveLength(1));
    expect(postedCalls(harness, "/projects/proj_atlas/tasks")[0]?.body).toMatchObject({
      title: "Deploy the site",
      riskTier: 2,
      specialist: "ops-deploy",
    });
  });

  it("New task says that Full review needs Docker, offers Who does it, and takes a decimal comma", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ sandbox: { state: "not_running" } });
    renderApp("/projects/proj_atlas/tasks", harness);
    await screen.findAllByTestId("task-row");
    await user.click(screen.getByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    const level = within(dialog).getByTestId("task-risk-tier") as HTMLSelectElement;
    await waitFor(() =>
      expect([...level.options].map((o) => o.textContent)).toContain(
        "Full review: needs Docker, not running on this computer",
      ),
    );
    expect([...level.options].map((o) => o.textContent).join(" ")).not.toMatch(/tier/);
    const who = within(dialog).getByTestId("task-who") as HTMLSelectElement;
    await waitFor(() =>
      expect([...who.options].map((o) => o.textContent)).toEqual(
        expect.arrayContaining(["Let the agent choose", "Me: ask me in the Inbox"]),
      ),
    );
    await user.type(within(dialog).getByTestId("task-title"), "Confirm the hosting choice");
    await user.type(within(dialog).getByTestId("task-outcome"), "I said where it is hosted");
    await user.selectOptions(level, "Full review: needs Docker, not running on this computer");
    expect(within(dialog).getByTestId("task-docker-note")).toHaveTextContent(
      "Full review needs Docker, which is not running on this computer",
    );
    await user.selectOptions(who, "Me: ask me in the Inbox");
    await user.type(within(dialog).getByTestId("task-budget"), "1,50");
    await user.click(within(dialog).getByTestId("create-task"));
    await waitFor(() => expect(postedCalls(harness, "/projects/proj_atlas/tasks")).toHaveLength(1));
    expect(postedCalls(harness, "/projects/proj_atlas/tasks")[0]?.body).toMatchObject({
      title: "Confirm the hosting choice",
      riskTier: 2,
      specialist: "person",
      // w8j-chf-budgets (W8j-chf-task): $1.50 as typed; the daemon keeps it (before,
      // another figure than the one typed).
      budgetUsdMicro: 1_500_000,
      status: "ready",
    });
    // In the list at its place in the run order, with its Undo.
    expect(await screen.findByText("Confirm the hosting choice")).toBeInTheDocument();
    expect(screen.getByTestId("task-moved-sentence")).toHaveTextContent(
      'Added "Confirm the hosting choice" to Atlas, it asks you in the Inbox.',
    );
  });

  it("New task says what a specialist cannot do on this install when it is chosen, in the daemon's words (ADR 0107)", async () => {
    const user = userEvent.setup();
    // An install with no web access (no subscription, the page reader off): the daemon names
    // the researcher's limitation in its specialists list.
    const harness = createHarness({ noWebAccess: true });
    renderApp("/projects/proj_atlas/tasks", harness);
    await screen.findAllByTestId("task-row");
    await user.click(screen.getByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    const who = within(dialog).getByTestId("task-who") as HTMLSelectElement;
    await waitFor(() =>
      expect([...who.options].map((o) => o.value)).toEqual(
        expect.arrayContaining(["coder", "researcher"]),
      ),
    );
    await user.selectOptions(who, "coder");
    expect(within(dialog).queryByTestId("task-who-note")).toBeNull();
    await user.selectOptions(who, "researcher");
    // The plan card's words (U-078, the credential chooser): where it runs and what follows.
    expect(within(dialog).getByTestId("task-who-note")).toHaveTextContent(
      "Runs on your API key, where it cannot read web pages: the researcher works from the project's files and the sources the brief gives.",
    );
    // Nothing is refused: the task is created for the researcher as chosen.
    await user.type(within(dialog).getByTestId("task-title"), "Summarise the notes");
    await user.type(within(dialog).getByTestId("task-outcome"), "docs/summary.md exists");
    await user.click(within(dialog).getByTestId("create-task"));
    await waitFor(() => expect(postedCalls(harness, "/projects/proj_atlas/tasks")).toHaveLength(1));
    expect(postedCalls(harness, "/projects/proj_atlas/tasks")[0]?.body).toMatchObject({
      title: "Summarise the notes",
      specialist: "researcher",
    });
  });

  it("New task on a subscription without an API key says nothing is missing for the researcher ('sites')", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ subscriptionOnly: true });
    renderApp("/projects/proj_atlas/tasks", harness);
    await screen.findAllByTestId("task-row");
    await user.click(screen.getByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    const who = within(dialog).getByTestId("task-who") as HTMLSelectElement;
    await waitFor(() =>
      expect([...who.options].map((o) => o.value)).toEqual(expect.arrayContaining(["researcher"])),
    );
    await user.selectOptions(who, "researcher");
    // Since 'sites' the researcher reads pages on the subscription too (Forerunner's reader).
    // Before (C-64): "it can search the web here but not open pages yet, so the researcher works
    // from search results".
    await waitFor(() => expect(who.value).toBe("researcher"));
    expect(within(dialog).queryByTestId("task-who-note")).toBeNull();
  });

  it("New task says where the chosen specialist runs for this project and why, as the plan card does (U-078)", async () => {
    const user = userEvent.setup();
    // Both credentials, the subscription first; the project has dependencies to install.
    const harness = createHarness({ projectDependencies: ["proj_atlas"] });
    renderApp("/projects/proj_atlas/tasks", harness);
    await screen.findAllByTestId("task-row");
    await user.click(screen.getByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    const who = within(dialog).getByTestId("task-who") as HTMLSelectElement;
    await waitFor(() =>
      expect([...who.options].map((o) => o.value)).toEqual(
        expect.arrayContaining(["coder", "researcher"]),
      ),
    );
    await user.selectOptions(who, "researcher");
    // Since 'sites' both credentials read pages and search: the person's order decides (the
    // subscription first), and nothing needs saying. Before: "Runs on your API key: only it can
    // read web pages here."
    expect(within(dialog).queryByTestId("task-who-note")).toBeNull();
    // Only this project has dependencies to install, so the line shows that the dialog asked for
    // the project's view (`?project=`).
    await user.selectOptions(who, "coder");
    expect(within(dialog).getByTestId("task-who-note")).toHaveTextContent(
      // W15-86 (w15-words): one subject per clause.
      "On your subscription this task's tests will not run: commands cannot run there.",
    );
  });

  it("rows follow the work without Refresh: a session's project.changed reloads them (design §3.5)", async () => {
    const harness = createHarness();
    render(
      <AppProvider
        client={harness.client}
        store={harness.store}
        streamOptions={liveEvents(harness)}
      >
        <MemoryRouter initialEntries={["/projects/proj_atlas/tasks"]}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );
    expect(within(await rowOf("task_3")).getByTestId("task-status")).toHaveTextContent("Ready");
    // A session took the task (the daemon says the project changed).
    const task = harness.daemon.state.tasks.find((t) => t.id === "task_3");
    if (!task) throw new Error("no task_3");
    task.status = "in_progress";
    task.claimedBy = "agent_alice";
    task.version += 1;
    for (const l of harness.daemon.state.listeners) l("project.changed", { id: "proj_atlas" });
    await waitFor(async () =>
      expect(within(await rowOf("task_3")).getByTestId("task-status")).toHaveTextContent("Running"),
    );
    task.status = "done";
    task.claimedBy = null;
    task.version += 1;
    for (const l of harness.daemon.state.listeners) l("project.changed", { id: "proj_atlas" });
    await waitFor(async () =>
      expect(within(await rowOf("task_3")).getByTestId("task-status")).toHaveTextContent("Done"),
    );
  });

  it("the filters live in the address and survive switching tabs", async () => {
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas/tasks?status=done");
    await waitFor(() => expect(screen.getAllByTestId("task-row")).toHaveLength(1));
    expect((screen.getByTestId("filter-status") as HTMLSelectElement).value).toBe("done");
    await user.type(screen.getByTestId("filter-text"), "index");
    expect(screen.getAllByTestId("task-row")).toHaveLength(1);
    // Away to another tab and back through the tab links, which carry no query.
    await user.click(screen.getByTestId("tab-summary"));
    await screen.findByTestId("tab-panel-summary");
    await user.click(screen.getByTestId("tab-tasks"));
    await waitFor(() =>
      expect((screen.getByTestId("filter-status") as HTMLSelectElement).value).toBe("done"),
    );
    expect((screen.getByTestId("filter-text") as HTMLInputElement).value).toBe("index");
    expect(screen.getAllByTestId("task-row")).toHaveLength(1);
    // Cleared, they stay cleared on the next return.
    await user.selectOptions(screen.getByTestId("filter-status"), "");
    await user.clear(screen.getByTestId("filter-text"));
    await user.click(screen.getByTestId("tab-summary"));
    await screen.findByTestId("tab-panel-summary");
    await user.click(screen.getByTestId("tab-tasks"));
    await waitFor(() => expect(screen.getAllByTestId("task-row").length).toBeGreaterThan(1));
    expect((screen.getByTestId("filter-status") as HTMLSelectElement).value).toBe("");
  });

  it("Change what it waits for: picked by title in plain words, sent through the command, with Undo", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_failed", "Fail by error", { status: "failed" });
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("task_3")).getByTestId("task-title"));
    const drawer = await screen.findByTestId("task-drawer");
    await user.click(await within(drawer).findByTestId("drawer-action-dependencies"));
    const dialog = await screen.findByTestId("dependencies-dialog");
    const labels = within(dialog)
      .getAllByTestId("dependency-option")
      .map((o) => o.closest("label")?.textContent);
    // In run order, each with its state in words.
    expect(labels).toEqual([
      "Fail by error (failed)",
      "Index the documentation pages (done)",
      "Add the search box to the header (not done yet: Being reviewed)",
    ]);
    // Ticking a failed task says what that means.
    await user.click(within(dialog).getByLabelText(/Fail by error/));
    expect(within(dialog).getByTestId("dependency-failed")).toHaveTextContent(
      '"Fail by error" failed: this task waits until it is tried again and done.',
    );
    await user.click(within(dialog).getByLabelText(/Fail by error/));
    await user.click(within(dialog).getByLabelText(/Add the search box to the header/));
    await user.click(within(dialog).getByTestId("save-dependencies"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/task_3/dependencies")).toHaveLength(1));
    expect(postedCalls(harness, "/tasks/task_3/dependencies")[0]?.body).toEqual({
      version: 1,
      dependsOn: ["task_2"],
    });
    await waitFor(() =>
      expect(screen.getByTestId("task-moved-sentence")).toHaveTextContent(
        // l4-chat-depth (L4-chat-207): the sentence says when the task runs.
        '"Decide the versioning scheme" now waits for "Add the search box to the header". It runs after it is done, at your next Start.',
      ),
    );
    expect(within(await rowOf("task_3")).getByTestId("task-status")).toHaveTextContent(
      'Waiting for "Add the search box to the header"',
    );
  });

  // w8f-start-money (W8e-left-13): with "Start a session by itself" on, a task that still waits
  // is promised no session of its own; the line names what does start one (new work made ready).
  it("Change what it waits for with 'Start a session by itself' on: the line names the next Start or a session new work starts", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.settingValues["start_by_itself:proj_atlas"] = true;
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("task_3")).getByTestId("task-title"));
    await user.click(
      await within(await screen.findByTestId("task-drawer")).findByTestId(
        "drawer-action-dependencies",
      ),
    );
    const dialog = await screen.findByTestId("dependencies-dialog");
    await user.click(within(dialog).getByLabelText(/Add the search box to the header/));
    await user.click(within(dialog).getByTestId("save-dependencies"));
    await waitFor(() =>
      expect(screen.getByTestId("task-moved-sentence")).toHaveTextContent(
        '"Decide the versioning scheme" now waits for "Add the search box to the header". It runs after it is done, at your next Start or when you make other work ready.',
      ),
    );
  });

  it("a done task offers no dependency change; the daemon's refusal of a cycle stays in the dialog", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_after", "Write the migration guide", { dependsOn: ["task_3"] });
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("task_1")).getByTestId("task-title"));
    // A done task's dependencies no longer matter: Redo only.
    let drawer = await screen.findByTestId("task-drawer");
    expect(await within(drawer).findByTestId("drawer-actions")).not.toHaveTextContent(
      "Change what it waits for",
    );
    await user.click(within(drawer).getByRole("button", { name: "Close" }));
    // The other way round would make the two wait on each other: refused, the dialog says why.
    await user.click(within(await rowOf("task_3")).getByTestId("task-title"));
    drawer = await screen.findByTestId("task-drawer");
    await user.click(await within(drawer).findByTestId("drawer-action-dependencies"));
    const dialog = await screen.findByTestId("dependencies-dialog");
    await user.click(within(dialog).getByLabelText(/Write the migration guide/));
    await user.click(within(dialog).getByTestId("save-dependencies"));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      'Depends on: "Write the migration guide" already waits on "Decide the versioning scheme"',
    );
    expect(within(await rowOf("task_3")).getByTestId("task-status")).toHaveTextContent("Ready");
  });

  it("New task picks what it waits for by title and sends the ids (U-040)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/tasks", harness);
    await screen.findAllByTestId("task-row");
    await user.click(screen.getByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    await user.type(within(dialog).getByTestId("task-title"), "Announce the search");
    await user.type(within(dialog).getByTestId("task-outcome"), "A post announces it");
    expect(within(dialog).queryByRole("textbox", { name: /Waits for/ })).toBeNull();
    await user.click(await within(dialog).findByLabelText(/Add the search box to the header/));
    await user.click(within(dialog).getByTestId("create-task"));
    await waitFor(() => expect(postedCalls(harness, "/projects/proj_atlas/tasks")).toHaveLength(1));
    expect(postedCalls(harness, "/projects/proj_atlas/tasks")[0]?.body).toMatchObject({
      title: "Announce the search",
      dependsOn: ["task_2"],
    });
  });

  it("New task sets Low, Medium or High and the Tasks tab shows the level, never a number (U-041)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/tasks", harness);
    expect(await rowOf("task_1")).toHaveTextContent("Low priority");
    expect(await rowOf("task_3")).toHaveTextContent("Medium priority");
    expect(await rowOf("task_3")).not.toHaveTextContent(/priority \d/);
    await user.click(screen.getByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    const select = within(dialog).getByLabelText(/^Priority/) as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(["Low", "Medium", "High"]);
    expect(select.value).toBe("medium");
    expect(within(dialog).getByText("High runs first.")).toBeInTheDocument();
    await user.type(within(dialog).getByTestId("task-title"), "Patch the security hole");
    await user.type(within(dialog).getByTestId("task-outcome"), "The hole is closed");
    await user.selectOptions(select, "High");
    await user.click(within(dialog).getByTestId("create-task"));
    await waitFor(() => expect(postedCalls(harness, "/projects/proj_atlas/tasks")).toHaveLength(1));
    expect(postedCalls(harness, "/projects/proj_atlas/tasks")[0]?.body).toMatchObject({
      title: "Patch the security hole",
      priority: "high",
    });
    const created = (await screen.findAllByTestId("task-row")).find((r) =>
      r.textContent?.includes("Patch the security hole"),
    );
    expect(created).toHaveTextContent("High priority");
  });

  it("creates a task with the budget as typed; it shows that budget as what stops it (U-042)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/tasks", harness);
    await screen.findAllByTestId("task-row");
    // A budget of $4.80 and an estimate of $3.20: the budget stops it.
    const withBudget = within(await rowOf("task_2")).getByTestId("task-cap");
    expect(withBudget).toHaveTextContent("of $4.80 budget");
    expect(withBudget).not.toHaveTextContent("$3.20");
    // No budget: each run stops at the researcher's limit per run ($2.00).
    expect(within(await rowOf("task_3")).getByTestId("task-cap")).toHaveTextContent(
      "each run stops at $2.00 (the researcher's limit)",
    );
    await user.click(screen.getByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    await user.type(within(dialog).getByTestId("task-title"), "Write the deploy runbook");
    await user.type(
      within(dialog).getByTestId("task-outcome"),
      "docs/runbook.md explains the deploy",
    );
    await user.type(within(dialog).getByTestId("task-criteria"), "Covers rollback\nCovers secrets");
    await user.type(within(dialog).getByTestId("task-budget"), "4");
    await user.click(within(dialog).getByTestId("create-task"));
    await waitFor(() => expect(postedCalls(harness, "/projects/proj_atlas/tasks")).toHaveLength(1));
    expect(postedCalls(harness, "/projects/proj_atlas/tasks")[0]?.body).toEqual({
      title: "Write the deploy runbook",
      outcome: "docs/runbook.md explains the deploy",
      acceptanceCriteria: ["Covers rollback", "Covers secrets"],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      // w8j-chf-budgets: the amount typed.
      budgetUsdMicro: 4_000_000,
    });
    const title = await screen.findByText("Write the deploy runbook");
    const row = title.closest("[data-testid=task-row]") as HTMLElement;
    // fixup-w8-l4-leftovers (L4i-left-64): the new task spent nothing, so its row shows no amount
    // and the line reads on its own (before: "of $4.00 budget" after an empty cost).
    expect(within(row).getByTestId("task-cap").textContent).toBe("$4.00 budget");
  });

  it("a done task says how it was checked, and its drawer opens the evidence: the checks, the page tried and its screenshot (ADR 0104)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const tried = {
      checks: [
        {
          name: "test",
          passed: true,
          output: "npm run --silent test -> exit 0 in 812 ms\n4 passing",
        },
      ],
      tried: [
        {
          kind: "page" as const,
          what: "opened index.html in a browser, 1280 and 390 pixels wide",
          target: "index.html",
          ok: true,
          output:
            "opened index.html at 1280 and 390 pixels wide, the network off\ntitle: Atlas docs\ntext seen: Search the docs",
          screenshots: [{ label: "1280 pixels wide (a computer)", file: "run_1/index-1280.png" }],
        },
      ],
      notChecked: [
        "about.html was not tried: no Chromium, Edge or Chrome was found on this computer",
      ],
    };
    harness.daemon.state.evidenceFiles.set("task_1/run_1/index-1280.png", "iVBORw0KGgo=");
    renderApp("/projects/proj_atlas/tasks", harness);
    // Reviewed without a try: the row and the drawer say "Reviewed".
    const row = await rowOf("task_1");
    expect(within(row).getByTestId("task-status")).toHaveTextContent("Done");
    expect(await within(row).findByTestId("task-check")).toHaveTextContent(/^Reviewed$/);
    expect(row).not.toHaveTextContent(/checks only|tier/i);
    await user.click(within(row).getByTestId("task-title"));
    const drawer = await screen.findByTestId("task-drawer");
    // F24 (U-104): the sentence says only what the critic read the work against.
    expect(await within(drawer).findByTestId("drawer-check")).toHaveTextContent(
      "Reviewed The critic read the work against what done looks like, as written above.",
    );
    await user.click(within(drawer).getByRole("button", { name: "Close" }));

    // Reviewed and tried: the row says so, and the drawer opens what was run and tried.
    harness.daemon.state.reviewEvidence.set("task_1", tried);
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(async () =>
      expect(within(await rowOf("task_1")).getByTestId("task-check")).toHaveTextContent(
        "Reviewed and tried",
      ),
    );
    await user.click(within(await rowOf("task_1")).getByTestId("task-title"));
    const again = await screen.findByTestId("task-drawer");
    expect(await within(again).findByTestId("drawer-check")).toHaveTextContent(
      "Reviewed and tried",
    );
    // One click away: the evidence, closed until asked for; the screenshot is read when opened.
    const evidence = within(again).getByTestId("review-evidence");
    expect(within(evidence).queryByTestId("evidence-screenshot")).not.toBeInTheDocument();
    await user.click(within(evidence).getByText("See what was checked"));
    expect(within(evidence).getByTestId("evidence-checks")).toHaveTextContent("test: passed");
    expect(within(evidence).getByTestId("evidence-checks")).toHaveTextContent("4 passing");
    expect(within(evidence).getByTestId("evidence-tried")).toHaveTextContent("index.html: worked");
    expect(within(evidence).getByTestId("evidence-tried")).toHaveTextContent(
      "text seen: Search the docs",
    );
    expect(within(evidence).getByTestId("evidence-not-checked")).toHaveTextContent(
      "about.html was not tried: no Chromium",
    );
    const shot = await within(evidence).findByTestId("evidence-screenshot");
    expect(shot.getAttribute("src")).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(shot.getAttribute("alt")).toBe("The page, 1280 pixels wide (a computer)");
  });

  it("a check that failed before the task too says so, one the task broke does not (ADR 0130)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.reviewEvidence.set("task_1", {
      checks: [
        { name: "node --test", passed: false, output: "season: 2027 != 2026", failedBefore: true },
        { name: "build", passed: false, output: "no such file" },
        { name: "pytest", passed: true, output: "4 passed", unsteady: true },
      ],
      tried: [],
      notChecked: [],
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("task_1")).getByTestId("task-title"));
    const evidence = within(await screen.findByTestId("task-drawer")).getByTestId(
      "review-evidence",
    );
    await user.click(within(evidence).getByText("See what was checked"));
    expect(
      within(evidence).getByText("node --test: failed, as it did before this task began"),
    ).toBeInTheDocument();
    expect(within(evidence).getByText("build: failed")).toBeInTheDocument();
    // ADR 0132: one that comes and goes, with or without the task.
    expect(
      within(evidence).getByText(
        "pytest: passed when run again; the run before it failed, as it does now and then without this task",
      ),
    ).toBeInTheDocument();
  });

  it("a check whose run wrote into the project's files: 'See what was checked' names every file it wrote and what became of each, none cut (U-104)", async () => {
    // F24, the owner's kite club project: the test run rewrote kite/events.js and nine calendar
    // files; the note in the check's output named five, events.js always the cut tenth.
    const user = userEvent.setup();
    const harness = createHarness();
    const calendar = [
      "2027-03-07-lake-day",
      "2027-04-04-hill-day",
      "2027-05-02-beach-day",
      "2027-06-06-night-flying",
      "2027-07-04-lake-day",
      "2027-08-01-hill-day",
      "2027-09-05-beach-day",
      "2027-10-03-night-flying",
      "2027-11-07-lake-day",
    ].map((d) => `kite/calendar/${d}.ics`);
    const files = [
      { path: "kite/events.js", what: "content changed, put back as it was" },
      ...calendar.map((path) => ({ path, what: "rewritten with the same content" })),
    ];
    const summary =
      "This check wrote 10 files in the project while it ran: 1 changed and put back as it was; 9 rewritten with the same content.";
    harness.daemon.state.reviewEvidence.set("task_1", {
      checks: [
        {
          name: "node --test",
          passed: true,
          output: "node --test kite/events-js.test.mjs kite/season.test.mjs -> exit 0\n# pass 2",
          wrote: { summary, files },
        },
        { name: "build", passed: true, output: "npm run --silent build -> exit 0" },
      ],
      tried: [],
      notChecked: [],
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("task_1")).getByTestId("task-title"));
    const drawer = await screen.findByTestId("task-drawer");
    const evidence = within(drawer).getByTestId("review-evidence");
    await user.click(within(evidence).getByText("See what was checked"));
    // One list, under the check that wrote, every file named with what became of it.
    const wrote = within(evidence).getAllByTestId("evidence-wrote");
    expect(wrote).toHaveLength(1);
    expect(wrote[0]).toHaveTextContent(summary);
    const items = within(wrote[0] as HTMLElement).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(files.map((f) => `${f.path}: ${f.what}`));
    expect(within(evidence).getByTestId("evidence-checks")).toHaveTextContent("build: passed");
  });

  it("a command line tool and an API are tried too: the drawer says how, and 'See what was checked' shows the command, its sample input and output, and the calls with their replies (ADR 0110)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.reviewEvidence.set("task_1", {
      checks: [
        {
          name: "unittest",
          passed: true,
          output: "python3 -m unittest discover -s tests -p test*.py -> exit 0 in 90 ms\nOK",
        },
      ],
      tried: [
        {
          kind: "command",
          what: "ran node wc.js <file> as a person would, with sample input",
          target: "node wc.js <file>",
          ok: true,
          output:
            "ran node wc.js <file> (from an acceptance criterion) in the process sandbox on this computer, the network off\n<file>: a sample text file written for the try (2 lines, 9 words):\n  the quick brown fox\n  jumps over the lazy dog\nexit 0 in 41 ms\noutput:\n9",
          screenshots: [],
        },
      ],
      notChecked: [
        "the project's Python tests were not run: pytest is not installed where the checks run",
      ],
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    const row = await rowOf("task_1");
    expect(await within(row).findByTestId("task-check")).toHaveTextContent("Reviewed and tried");
    await user.click(within(row).getByTestId("task-title"));
    const drawer = await screen.findByTestId("task-drawer");
    expect(await within(drawer).findByTestId("drawer-check")).toHaveTextContent(
      "Reviewed and tried The critic read the work and it was run as you would run it.",
    );
    const evidence = within(drawer).getByTestId("review-evidence");
    await user.click(within(evidence).getByText("See what was checked"));
    const tried = within(evidence).getByTestId("evidence-tried");
    expect(tried).toHaveTextContent("node wc.js <file>: worked");
    expect(tried).toHaveTextContent("a sample text file written for the try (2 lines, 9 words)");
    expect(tried.querySelector("pre")?.textContent).toMatch(/output:\n9$/);
    // A command has no screenshot to load.
    expect(within(evidence).queryByTestId("evidence-screenshot")).not.toBeInTheDocument();
    expect(within(evidence).getByTestId("evidence-checks")).toHaveTextContent("unittest: passed");
    await user.click(within(drawer).getByRole("button", { name: "Close" }));

    // An API: started and called.
    harness.daemon.state.reviewEvidence.set("task_1", {
      checks: [],
      tried: [
        {
          kind: "server",
          what: "started node server.js and called it as a person would",
          target: "node server.js",
          ok: false,
          output:
            'started node server.js (from the brief) in the task\'s Docker container, the network off; it listened\nGET /health (named in the brief) -> 500 application/json: {"error":"boom"}\nproblem: GET /health answered 500',
          screenshots: [],
        },
      ],
      notChecked: [],
    });
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    await user.click(within(await rowOf("task_1")).getByTestId("task-title"));
    const again = await screen.findByTestId("task-drawer");
    expect(await within(again).findByTestId("drawer-check")).toHaveTextContent(
      "The critic read the work and it was started and called as you would use it.",
    );
    const ev2 = within(again).getByTestId("review-evidence");
    await user.click(within(ev2).getByText("See what was checked"));
    expect(within(ev2).getByTestId("evidence-tried")).toHaveTextContent(
      "node server.js: had a problem",
    );
    expect(within(ev2).getByTestId("evidence-tried")).toHaveTextContent(
      "GET /health (named in the brief) -> 500",
    );
  });

  it("New task offers no Checks only (ADR 0104): the light review is the least a task gets", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/tasks", harness);
    await screen.findAllByTestId("task-row");
    await user.click(screen.getByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    const level = within(dialog).getByTestId("task-risk-tier") as HTMLSelectElement;
    const labels = [...level.options].map((o) => o.textContent ?? "");
    expect(labels.join(" / ")).not.toMatch(/checks only|automatic checks|tier/i);
    expect(labels).toContain(
      "Light review: the critic reads the work and tries it here; nothing runs in Docker",
    );
    expect([...level.options].map((o) => o.value)).not.toContain("0");
  });

  it("the fake daemon words a sandbox that is not running as the daemon does", () => {
    expect(fakeSandboxView("not_running").ready).toBe(false);
  });
});

describe("the task drawer's runs lead somewhere (phase E screens, later #46, C-41, C-72)", () => {
  /** proj_atlas as a project with a folder (no repository), with a file whose name has a space. */
  function folderProject(): Harness {
    const harness = createHarness();
    const atlas = harness.daemon.state.projects.find((p) => p.id === "proj_atlas");
    if (atlas) atlas.repos = [];
    harness.daemon.state.files.proj_atlas?.push({
      path: "notes/Über uns.md",
      content: "# Über uns\n",
      updatedAt: "2026-10-19T21:09:00.000Z",
    });
    const work = harness.daemon.state.runs.find((r) => r.taskId === "task_2");
    if (work) work.files = ["site/index.html", "notes/Über uns.md"];
    return harness;
  }
  const workRun = async (drawer: HTMLElement) =>
    (await within(drawer).findAllByTestId("drawer-run")).find(
      (r) => r.getAttribute("data-kind") === "work",
    ) as HTMLElement;

  it("each changed file of a run is a link that opens the Files tab on that file", async () => {
    // Before: "Changed: index.html, script.js" as plain text; a person who opened a task could
    // not open what it wrote (the owner's complaint 4).
    const user = userEvent.setup();
    const harness = folderProject();
    renderApp("/projects/proj_atlas/tasks?task=task_2", harness);
    const drawer = await screen.findByTestId("task-drawer");
    const files = within(await workRun(drawer)).getByTestId("drawer-files");
    const links = within(files).getAllByRole("link");
    expect(links.map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["site/index.html", "/projects/proj_atlas/files?path=site%2Findex.html"],
      [
        "notes/Über uns.md",
        `/projects/proj_atlas/files?path=${encodeURIComponent("notes/Über uns.md")}`,
      ],
    ]);
    await user.click(within(files).getByRole("link", { name: "notes/Über uns.md" }));
    expect(await screen.findByTestId("file-view-path")).toHaveTextContent("notes/Über uns.md");
    expect(await screen.findByTestId("file-content")).toHaveTextContent("# Über uns");
  });

  it("a repository project's changed files are named with its pull request, where they are", async () => {
    // A repository project's work is on its branch and pull request (ADR 0106), not in this
    // install's folder: a link to the Files tab would open the default branch.
    const harness = createHarness();
    const task = harness.daemon.state.tasks.find((t) => t.id === "task_2");
    if (task) task.prUrl = "https://example.test/org/atlas/pull/12";
    renderApp("/projects/proj_atlas/tasks?task=task_2", harness);
    const drawer = await screen.findByTestId("task-drawer");
    const files = within(await workRun(drawer)).getByTestId("drawer-files");
    expect(files).toHaveTextContent("Changed: index.html, in its pull request");
    expect(within(files).queryByRole("link", { name: "index.html" })).toBeNull();
    expect(within(files).getByRole("link", { name: "in its pull request" })).toHaveAttribute(
      "href",
      "https://example.test/org/atlas/pull/12",
    );
  });

  it("while a task runs its drawer shows the run's live step lines and opens the session", async () => {
    const harness = createHarness();
    addTask(harness, "task_live", "Style the page in styles.css", { status: "in_progress" });
    const session = harness.daemon.state
      .sessions[0] as (typeof harness.daemon.state.sessions)[number];
    harness.daemon.state.sessions.push({
      ...session,
      id: "sess_live",
      status: "running",
      endedAt: null,
      summary: "",
    });
    const run = harness.daemon.state.runs[0] as (typeof harness.daemon.state.runs)[number];
    harness.daemon.state.runs.unshift({
      ...run,
      id: "run_live",
      taskId: "task_live",
      sessionId: "sess_live",
      specialist: "designer",
      outcome: "Running",
      verdict: null,
      reviewId: null,
      createdAt: new Date().toISOString(),
    });
    const base = harness.daemon.state.events[0] as (typeof harness.daemon.state.events)[number];
    const line = (seq: number, type: string, text: string, payload: Record<string, unknown>) => ({
      ...base,
      id: `ev_live_${seq}`,
      sessionId: "sess_live",
      seq,
      type,
      text,
      payload,
      level: "info" as const,
      audience: "person" as const,
    });
    harness.daemon.state.events.push(
      line(1, "task.started", 'The designer started "Style the page".', {
        taskId: "task_live",
        title: "Style the page in styles.css",
        specialist: "designer",
      }),
      line(2, "task.step", "read index.html", { taskId: "task_live", text: "read index.html" }),
    );
    renderApp("/projects/proj_atlas/tasks?task=task_live", harness, liveEvents(harness));
    const drawer = await screen.findByTestId("task-drawer");
    const steps = await within(drawer).findByTestId("drawer-steps");
    expect(steps).toHaveTextContent("read index.html");
    expect(within(drawer).getByRole("link", { name: "Open the session" })).toHaveAttribute(
      "href",
      "/sessions/sess_live",
    );
    // The next step line arrives on the session's stream: the drawer follows it.
    const next = line(3, "task.step", "wrote styles.css", {
      taskId: "task_live",
      text: "wrote styles.css",
    });
    harness.daemon.state.events.push(next);
    for (const l of harness.daemon.state.listeners) l("session.event", next);
    await waitFor(() =>
      expect(within(drawer).getByTestId("drawer-steps")).toHaveTextContent("wrote styles.css"),
    );
    expect(within(drawer).getByTestId("drawer-steps")).toHaveTextContent("read index.html");
  });

  it("a review stopped before the critic decided says so and who stopped it, never a bare 'Stopped' (C-41)", async () => {
    const harness = createHarness();
    const work = harness.daemon.state.runs.find((r) => r.taskId === "task_2");
    harness.daemon.state.runs.unshift({
      ...(work as (typeof harness.daemon.state.runs)[number]),
      id: "run_review_stopped",
      specialist: "critic",
      outcome: "killed",
      verdict: null,
      reviewId: null,
      stoppedBecause: "you stopped the session",
      createdAt: "2026-04-01T12:00:00.000Z",
    });
    renderApp("/projects/proj_atlas/tasks?task=task_2", harness);
    const drawer = await screen.findByTestId("task-drawer");
    const review = (await within(drawer).findAllByTestId("drawer-run")).find(
      (r) => r.getAttribute("data-kind") === "review",
    ) as HTMLElement;
    expect(review).toHaveTextContent(/^Review by the critic · .* · Review stopped/);
    // Plain words (design §2, §5 rule 6): never "verdict".
    expect(review).not.toHaveTextContent(/verdict/i);
    expect(review).toHaveTextContent(
      "The review stopped before the critic decided: you stopped the session.",
    );
  });

  it("a report cut to a few lines keeps the whole of it one click away (C-72)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const work = harness.daemon.state.runs.find((r) => r.taskId === "task_2");
    if (work) {
      work.report = "Summary\nWrote the page.\n…";
      work.fullReport = "Summary\nWrote the page.\nSources read\n- https://example.org/a";
    }
    renderApp("/projects/proj_atlas/tasks?task=task_2", harness);
    const drawer = await screen.findByTestId("task-drawer");
    const whole = within(await workRun(drawer)).getByTestId("drawer-full-report");
    await user.click(within(whole).getByText("The whole report"));
    expect(whole).toHaveTextContent("Sources read");
    expect(whole).toHaveTextContent("https://example.org/a");
  });

  it("a research run lists the pages it read and those it could not read, in words (C-72)", async () => {
    const harness = createHarness();
    const work = harness.daemon.state.runs.find((r) => r.taskId === "task_2");
    if (work)
      work.webSources = [
        { url: "https://example.org/a", title: "Page A", refused: null },
        {
          url: "https://blocked.example/b",
          title: null,
          refused: "the network rules do not allow it",
        },
      ];
    renderApp("/projects/proj_atlas/tasks?task=task_2", harness);
    const drawer = await screen.findByTestId("task-drawer");
    const web = await within(await workRun(drawer)).findByTestId("drawer-web");
    expect(web).toHaveTextContent("Read: Page A (https://example.org/a)");
    expect(web).toHaveTextContent(
      "Not read: https://blocked.example/b (the network rules do not allow it)",
    );
    expect(web).not.toHaveTextContent("helper");
  });

  it("a page the run's helper read says so (helpers-visible, HL-16)", async () => {
    const harness = createHarness();
    const work = harness.daemon.state.runs.find((r) => r.taskId === "task_2");
    if (work)
      work.webSources = [
        { url: "https://example.org/a", title: "Page A", refused: null },
        { url: "https://example.org/c", title: "Page C", refused: null, byHelper: true },
        {
          url: "https://blocked.example/d",
          title: null,
          refused: "the network rules do not allow it",
          byHelper: true,
        },
      ];
    renderApp("/projects/proj_atlas/tasks?task=task_2", harness);
    const drawer = await screen.findByTestId("task-drawer");
    const web = await within(await workRun(drawer)).findByTestId("drawer-web");
    const items = within(web).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      "Read: Page A (https://example.org/a)",
      "Read: Page C (https://example.org/c) (read by its helper)",
      "Not read: https://blocked.example/d (the network rules do not allow it) (by its helper)",
    ]);
  });
});

describe("Take this work out (merged-actions, the owner's decision of 2026-11-02)", () => {
  /** task_1 merged; task_2, which waits on it, done too. */
  const merged = () => {
    const harness = createHarness();
    harness.daemon.state.taskMeta.merges?.set("task_1", {
      state: "merged",
      approval: "none",
      sentence: "",
    });
    const t2 = harness.daemon.state.tasks.find((t) => t.id === "task_2");
    if (t2) t2.status = "done";
    return harness;
  };

  it("a merged task's row and drawer offer Take this work out with its line; the dialog names the task built on it; the click sends the task, and the row then says Taken out in #N (waiting for you to merge)", async () => {
    const user = userEvent.setup();
    const harness = merged();
    renderApp("/projects/proj_atlas/tasks", harness);
    const row = await rowOf("task_1");
    expect(within(row).getByTestId("task-status")).toHaveTextContent("Merged");
    // Before: Redo only; nothing took merged work out.
    expect(actionsOf(row)).toEqual(["Redo", "Take this work out"]);
    expect(within(row).getByTestId("action-take_out")).toHaveAttribute(
      "title",
      "Opens a pull request that takes its changes out of main; you merge it.",
    );
    // The drawer offers it with the same line.
    await user.click(within(row).getByTestId("task-title"));
    const drawer = await screen.findByTestId("task-drawer");
    const actions = await within(drawer).findByTestId("drawer-actions");
    expect(within(actions).getByTestId("drawer-action-take_out").closest("li")).toHaveTextContent(
      "Take this work outOpens a pull request that takes its changes out of main; you merge it.",
    );
    await user.click(within(actions).getByTestId("drawer-action-take_out"));
    const dialog = await screen.findByTestId("take-out-dialog");
    expect(dialog).toHaveTextContent('Take "Index the documentation pages" out?');
    expect(within(dialog).getByTestId("take-out-built-on")).toHaveTextContent(
      '"Add the search box to the header" came later and may need this work.',
    );
    // What it would do was asked before anything is pressed.
    expect(within(dialog).getByTestId("take-out-explain")).toHaveTextContent(
      "Its changes come out of 2 files by a pull request that you merge. What was done since stays, and you can put it back.",
    );
    await user.click(within(dialog).getByTestId("confirm-take-out"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/task_1/take-out")).toHaveLength(1));
    expect(await screen.findByTestId("task-moved-sentence")).toHaveTextContent(
      'Opened #41 to take "Index the documentation pages" out: merge it to remove the work and check "Add the search box to the header", which built on it, or close it to keep the work.',
    );
    expect(screen.queryByTestId("take-out-dialog")).toBeNull();
    await waitFor(async () =>
      expect(within(await rowOf("task_1")).getByTestId("task-status")).toHaveTextContent(
        "Taken out in #41 (waiting for you to merge)",
      ),
    );
    // While #41 is open nothing is offered: Redo's new pull request would drop the take-out
    // from the Overview's list (R-pin, leftovers7-merge; before, Redo stayed offered).
    expect(actionsOf(await rowOf("task_1"))).toEqual([]);
    // The daemon refuses a Redo from elsewhere (Chat) in words, and the task stays as it is.
    const sent = await harness.client
      .taskAction("task_1", {
        action: "redo",
        version: harness.daemon.state.tasks.find((t) => t.id === "task_1")?.version ?? 0,
      })
      .catch((e: unknown) => e);
    expect(String((sent as Error).message)).toContain(
      '"Index the documentation pages" is being taken out in #41: merge or close #41 first, then redo it.',
    );
    // The drawer links the pull request that takes it out.
    const link = await within(await screen.findByTestId("task-drawer")).findByTestId(
      "drawer-take-out",
    );
    expect(link).toHaveTextContent(
      "Its work is being taken out in #41: merge it on the Overview. Open #41",
    );
  });

  it("work in the project's folder leaves it at once, and Put it back brings it back; a failed and a cancelled task offer it too (W1)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const meta = harness.daemon.state.taskMeta;
    meta.inFolder.add("proj_atlas");
    const t2 = harness.daemon.state.tasks.find((t) => t.id === "task_2");
    if (t2) t2.status = "done";
    // Work in a folder goes through no pull request.
    for (const t of harness.daemon.state.tasks) t.prUrl = null;
    addTask(harness, "t_failed", "Write the prices", { status: "failed" });
    addTask(harness, "t_dropped", "Write the news", { status: "cancelled" });
    for (const id of ["task_1", "t_failed", "t_dropped"]) meta.folderWork.set(id, "in");
    renderApp("/projects/proj_atlas/tasks", harness);
    expect(actionsOf(await rowOf("t_failed"))).toEqual([
      "Try again",
      "Cancel",
      "Take this work out",
    ]);
    expect(actionsOf(await rowOf("t_dropped"))).toEqual(["Reopen", "Take this work out"]);
    // Nothing of task_2 is in the folder: nothing to take out.
    expect(actionsOf(await rowOf("task_2"))).toEqual(["Redo"]);
    const row = await rowOf("task_1");
    expect(actionsOf(row)).toEqual(["Redo", "Take this work out"]);
    await user.click(within(row).getByTestId("action-take_out"));
    const dialog = await screen.findByTestId("take-out-dialog");
    expect(within(dialog).getByTestId("take-out-explain")).toHaveTextContent(
      "Its changes come out of 2 files at once. What was done since stays, and you can put it back.",
    );
    expect(within(dialog).getByTestId("take-out-built-on")).toHaveTextContent(
      /^"Add the search box to the header" came later and may need this work\.$/,
    );
    await user.click(within(dialog).getByTestId("confirm-take-out"));
    expect(await screen.findByTestId("task-moved-sentence")).toHaveTextContent(
      'Took "Index the documentation pages" out of the folder (2 files). Check "Add the search box to the header": it came later and may need it.',
    );
    await waitFor(async () =>
      expect(within(await rowOf("task_1")).getByTestId("task-status")).toHaveTextContent(
        "Taken out of the folder",
      ),
    );
    expect(actionsOf(await rowOf("task_1"))).toEqual(["Redo", "Put it back"]);
    // While another task works there, it stays out and the line says why.
    addTask(harness, "t_now", "Fix the footer", { status: "in_progress", claimedBy: "agent_1" });
    await user.click(within(await rowOf("task_1")).getByTestId("action-put_back"));
    expect(
      await screen.findByText(
        '"Fix the footer" is being worked on in this folder: put "Index the documentation pages" back once it is done.',
      ),
    ).toBeInTheDocument();
    const now = harness.daemon.state.tasks.find((t) => t.id === "t_now");
    if (now) now.status = "done";
    await user.click(within(await rowOf("task_1")).getByTestId("action-put_back"));
    expect(await screen.findByTestId("task-moved-sentence")).toHaveTextContent(
      '"Index the documentation pages" is back in the folder (2 files).',
    );
    await waitFor(async () =>
      expect(actionsOf(await rowOf("task_1"))).toEqual(["Redo", "Take this work out"]),
    );
  });

  it("nothing can be pressed before the app knows what would come out; work an agent must take out by hand is said with about what it costs, and Add the task adds it at once (the walk of 2026-12-23)", async () => {
    const user = userEvent.setup();
    const harness = merged();
    harness.daemon.state.takeOutConflict = ["site/index.html"];
    let answer: () => void = () => undefined;
    const asked = new Promise<void>((r) => {
      answer = r;
    });
    const look = harness.client.takeOutLook.bind(harness.client);
    harness.client.takeOutLook = async (...args) => {
      await asked;
      return look(...args);
    };
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("task_1")).getByTestId("action-take_out"));
    const dialog = await screen.findByTestId("take-out-dialog");
    expect(within(dialog).getByTestId("take-out-looking")).toHaveTextContent(
      "Checking what would come out…",
    );
    expect(within(dialog).getByTestId("confirm-take-out")).toBeDisabled();
    answer();
    const add = await within(dialog).findByTestId("confirm-by-hand");
    expect(within(dialog).queryByTestId("take-out-looking")).toBeNull();
    expect(within(dialog).getByTestId("take-out-explain")).toHaveTextContent(
      "It does not come out by itself: later work changed the same lines in site/index.html after it.",
    );
    expect(within(dialog).getByTestId("take-out-by-hand")).toHaveTextContent(
      "An agent can take it out by hand, as a task of its own for about $0.40. It keeps what came later.",
    );
    // Taking it out would do nothing: it is not offered.
    expect(within(dialog).queryByTestId("confirm-take-out")).toBeNull();
    await user.click(add);
    await waitFor(() => expect(postedCalls(harness, "/tasks/task_1/take-out")).toHaveLength(1));
    expect(postedCalls(harness, "/tasks/task_1/take-out")[0]?.body).toMatchObject({ byHand: true });
    expect(await screen.findByTestId("task-moved-sentence")).toHaveTextContent(
      'Added "Take out: Index the documentation pages" to Atlas.',
    );
    // The row says who does it, and offers nothing that would cross it.
    await waitFor(async () => expect(actionsOf(await rowOf("task_1"))).toEqual([]));
    const row = await rowOf("task_1");
    expect(within(row).getByTestId("task-status")).toHaveTextContent(
      "Merged (a task takes it out)",
    );
    await user.click(within(row).getByTestId("task-title"));
    expect(await screen.findByTestId("task-drawer")).toHaveTextContent(
      'The task "Take out: Index the documentation pages" takes its work out by hand.',
    );
  });

  it("work that only partly leaves the folder: the dialog says what stays, both ways are offered, and the row says it is partly out", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const meta = harness.daemon.state.taskMeta;
    meta.inFolder.add("proj_atlas");
    for (const t of harness.daemon.state.tasks) {
      t.prUrl = null;
      if (t.id === "task_2") t.status = "done";
    }
    meta.folderWork.set("task_1", "in");
    harness.daemon.state.takeOutLook = {
      result: "partly",
      sentence:
        'Its changes come out of 1 file at once, not all of it. index.html stays as it is: "Change the menu" changed the same lines later. Take that work out first.',
      builtOn: [],
      byHand: {
        title: "Take out: Index the documentation pages",
        sentence:
          "An agent can take it out by hand, as a task of its own for about $0.40. It keeps what came later.",
      },
    };
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("task_1")).getByTestId("action-take_out"));
    const dialog = await screen.findByTestId("take-out-dialog");
    expect(await within(dialog).findByTestId("confirm-by-hand")).toHaveTextContent("Add the task");
    expect(within(dialog).getByTestId("take-out-explain")).toHaveTextContent(
      "Its changes come out of 1 file at once, not all of it.",
    );
    const go = within(dialog).getByTestId("confirm-take-out");
    expect(go).toHaveTextContent("Take out what can go");
    meta.folderLeft.set("task_1", ["index.html"]);
    await user.click(go);
    await waitFor(async () =>
      expect(within(await rowOf("task_1")).getByTestId("task-status")).toHaveTextContent(
        "Partly taken out of the folder",
      ),
    );
    expect(actionsOf(await rowOf("task_1"))).toEqual(["Redo", "Take this work out", "Put it back"]);
  });

  it("merged work that was taken out offers Put it back, which opens a pull request; until that is merged the row says so (the walk of 2026-12-23)", async () => {
    const user = userEvent.setup();
    const harness = merged();
    const record = harness.daemon.state.taskMeta.merges?.get("task_1");
    if (!record) throw new Error("no record");
    Object.assign(record, { take_out_state: "merged", take_out_pr_number: 41 });
    renderApp("/projects/proj_atlas/tasks", harness);
    const row = await rowOf("task_1");
    expect(within(row).getByTestId("task-status")).toHaveTextContent("Taken out in #41");
    expect(actionsOf(row)).toEqual(["Redo", "Put it back"]);
    expect(within(row).getByTestId("action-put_back")).toHaveAttribute(
      "title",
      "Opens a pull request that brings its changes back; you merge it.",
    );
    await user.click(within(row).getByTestId("action-put_back"));
    expect(await screen.findByTestId("task-moved-sentence")).toHaveTextContent(
      /Opened #\d+ to put "Index the documentation pages" back: merge it to have the work again, or close it to leave the work out\./,
    );
    await waitFor(async () =>
      expect(within(await rowOf("task_1")).getByTestId("task-status")).toHaveTextContent(
        /Being put back in #\d+ \(waiting for you to merge\)/,
      ),
    );
    expect(actionsOf(await rowOf("task_1"))).toEqual([]);
  });

  it("a conflict with later work is said above the list in words; a task whose work is not merged offers Redo only", async () => {
    const user = userEvent.setup();
    const harness = merged();
    harness.daemon.state.takeOutConflict = ["site/index.html"];
    // Later work came in between the question and the press.
    harness.daemon.state.takeOutLook = {
      result: "whole",
      sentence: "Its changes come out by a pull request that you merge.",
      builtOn: [],
      byHand: null,
    };
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("task_1")).getByTestId("action-take_out"));
    await user.click(
      within(await screen.findByTestId("take-out-dialog")).getByTestId("confirm-take-out"),
    );
    expect(await screen.findByTestId("task-moved-sentence")).toHaveTextContent(
      '"Index the documentation pages" cannot simply be undone: later work changed the same lines in site/index.html after it. Your Inbox asks if an agent should take it out by hand.',
    );
    // Nothing of it is in Changes (it opened nothing): the line does not point there.
    expect(within(screen.getByTestId("task-moved")).queryByText("In Changes")).toBeNull();
    // task_2 is done, but nothing says its work is merged: no Take this work out.
    expect(actionsOf(await rowOf("task_2"))).toEqual(["Redo"]);
  });
});

/**
 * leftovers7-tailrun, wave 13 (TR-11, R-newtaskwords): New task's runs-on line was computed from
 * the specialist only, never from the typed words, so a task whose outcome needs the owner's
 * decision ran on the API key while New task said nothing about it.
 */
describe("leftovers7-tailrun, wave 13: New task's runs-on line reads the typed words (TR-11)", () => {
  it("words that need the owner's decision show the API-key line before Create", async () => {
    const user = userEvent.setup();
    // Both credentials, the subscription first.
    const harness = createHarness();
    renderApp("/projects/proj_atlas/tasks", harness);
    await screen.findAllByTestId("task-row");
    await user.click(screen.getByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    const who = within(dialog).getByTestId("task-who") as HTMLSelectElement;
    await waitFor(() =>
      expect([...who.options].map((o) => o.value)).toEqual(expect.arrayContaining(["coder"])),
    );
    await user.selectOptions(who, "coder");
    // Plain words: the person's first choice, nothing to say.
    await user.type(within(dialog).getByTestId("task-title"), "Write the hosting page");
    expect(within(dialog).queryByTestId("task-who-note")).toBeNull();
    // Words that need the owner's decision: only the API key can ask them while it works.
    await user.type(
      within(dialog).getByTestId("task-outcome"),
      "The page names the owner's choice of hosting",
    );
    // Before: no line (the coder alone runs on the subscription here).
    await waitFor(
      () =>
        expect(within(dialog).getByTestId("task-who-note")).toHaveTextContent(
          "Runs on your API key: only it can ask you questions while it works here.",
        ),
      { timeout: 5_000 },
    );
    // The words decide it: once they no longer need the owner, the line goes.
    await user.clear(within(dialog).getByTestId("task-outcome"));
    await user.type(within(dialog).getByTestId("task-outcome"), "The page lists three hosts");
    await waitFor(() => expect(within(dialog).queryByTestId("task-who-note")).toBeNull(), {
      timeout: 5_000,
    });
  });
});

/**
 * w15-run, wave 15 (W15-20, live check 2's RUN-3): the Tasks row and the drawer showed the work's
 * cost while Costs > By task showed it with the critic's reviews: two figures for one task. The
 * daemon now sends `spent` (the ledger's figure, reviews included); the row and the drawer show it.
 */
describe("w15-run, wave 15: one figure per task (W15-20)", () => {
  it("the Cost cell and the drawer's 'spent' show the task's spent figure, reviews included", async () => {
    const harness = createHarness();
    addTask(harness, "t_spent", "Write the club notes", {
      status: "done",
      actual: money(8_000_000),
      spent: money(12_000_000),
    });
    renderApp("/projects/proj_atlas/tasks?task=t_spent", harness);
    const row = await rowOf("t_spent");
    const shown = formatUsd(money(12_000_000).usdMicro);
    expect(row).toHaveTextContent(shown);
    expect(row).not.toHaveTextContent(formatUsd(money(8_000_000).usdMicro));
    const drawer = await screen.findByTestId("task-drawer");
    await waitFor(() => expect(drawer).toHaveTextContent(`spent ${shown}`));
  });
});

describe("w15-review, wave 15", () => {
  it("W15-42: the Critic column never shows a raw 'accepted' beside a failed task or a task marked done without review", async () => {
    const harness = createHarness();
    addTask(harness, "task_failed", "Write the club rules page", {
      status: "failed",
      reason: "failed 4 times",
    });
    addTask(harness, "task_marked", "Write the club prices page", {
      status: "done",
      reason: "accepted without review (Mark done anyway)",
    });
    addTask(harness, "task_sentback_failed", "Write the club map page", {
      status: "failed",
      reason: "failed 4 times",
    });
    const run = (id: string, taskId: string, verdict: string) => ({
      ...(RUNS[1] as (typeof RUNS)[number]),
      id,
      taskId,
      verdict,
      createdAt: "2026-11-09T04:30:00.000Z",
    });
    harness.daemon.state.runs.push(
      run("run_failed", "task_failed", "accept"),
      run("run_marked", "task_marked", "accept"),
      run("run_sentback", "task_sentback_failed", "revise"),
    );
    renderApp("/projects/proj_atlas/tasks", harness);
    const critic = async (id: string) => {
      const row = await rowOf(id);
      return within(row).getByTestId("task-critic").textContent ?? "";
    };
    // Before: "accepted" beside each.
    expect(await critic("task_failed")).toBe("—");
    expect(await critic("task_marked")).toBe("Not reviewed");
    expect(await critic("task_sentback_failed")).toBe("Failed review");
    for (const cell of screen.getAllByTestId("task-critic"))
      expect(cell.textContent).not.toMatch(/\baccepted\b/);
  });

  it("W15-42: a person's own task that is done shows nothing in the Critic column: the critic never reviews it, and 'Not reviewed' would read as a warning", async () => {
    const harness = createHarness();
    addTask(harness, "task_me_done", "Send the club logo", {
      specialist: "person",
      status: "done",
    });
    addTask(harness, "task_marked_2", "Write the club hours page", {
      status: "done",
      reason: "accepted without review (Mark done anyway)",
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    const critic = async (id: string) =>
      within(await rowOf(id)).getByTestId("task-critic").textContent ?? "";
    expect(await critic("task_me_done")).toBe("—");
    expect(await critic("task_marked_2")).toBe("Not reviewed");
  });

  const workRunOf = async (drawer: HTMLElement) =>
    (await within(drawer).findAllByTestId("drawer-run")).find(
      (r) => r.getAttribute("data-kind") === "work",
    ) as HTMLElement;

  it("W15-41: a report's markdown table reads as plain lines in the drawer, never pipes and dashes", async () => {
    const harness = createHarness();
    const work = harness.daemon.state.runs.find((r) => r.taskId === "task_2");
    if (work)
      work.report = [
        "Wrote the footer test.",
        "| # | Criterion | Test | Result |",
        "|---|---|---|---|",
        "| 1 | The footer names the club | footer.test.js | pass |",
      ].join("\n");
    renderApp("/projects/proj_atlas/tasks?task=task_2", harness);
    const drawer = await screen.findByTestId("task-drawer");
    const run = await workRunOf(drawer);
    await waitFor(() => expect(run).toHaveTextContent("Wrote the footer test."));
    expect(run).toHaveTextContent("# · Criterion · Test · Result");
    expect(run).toHaveTextContent("1 · The footer names the club · footer.test.js · pass");
    expect(run.textContent).not.toContain("|");
    expect(run.textContent).not.toContain("---");
  });

  it("W15-54: a page read twice is listed once in the drawer's Read list", async () => {
    const harness = createHarness();
    const work = harness.daemon.state.runs.find((r) => r.taskId === "task_2");
    if (work)
      work.webSources = [
        { url: "https://www.netlify.com/pricing/", title: "Pricing", refused: null },
        { url: "https://pages.cloudflare.com/", title: "Pages", refused: null },
        { url: "https://www.netlify.com/pricing/", title: "Pricing", refused: null },
      ];
    renderApp("/projects/proj_atlas/tasks?task=task_2", harness);
    const drawer = await screen.findByTestId("task-drawer");
    const web = await within(await workRunOf(drawer)).findByTestId("drawer-web");
    expect(
      within(web)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      "Read: Pricing (https://www.netlify.com/pricing/)",
      "Read: Pages (https://pages.cloudflare.com/)",
    ]);
  });

  /**
   * Review of F8: a long page is read in parts, and the drawer listed it as "Read: RFC 5545
   * (...)" whichever part a run read, so a run that went on with part 3 looked like one that
   * read the page again from its start.
   */
  it("F8: a page read in parts says where they started, so going on is not taken for reading it again", async () => {
    const harness = createHarness();
    const rfc = "https://www.rfc-editor.org/rfc/rfc5545.txt";
    const work = harness.daemon.state.runs.find((r) => r.taskId === "task_2");
    if (work)
      work.webSources = [
        { url: rfc, title: "RFC 5545", refused: null },
        { url: rfc, title: "RFC 5545", refused: null, offset: 24_000 },
        { url: "https://example.org/b", title: "Page B", refused: null, offset: 12_000 },
        { url: rfc, title: "RFC 5545", refused: null, offset: 12_000 },
        { url: rfc, title: "RFC 5545", refused: null, offset: 12_000 },
        { url: "https://example.org/a", title: "Page A", refused: null },
      ];
    renderApp("/projects/proj_atlas/tasks?task=task_2", harness);
    const drawer = await screen.findByTestId("task-drawer");
    const web = await within(await workRunOf(drawer)).findByTestId("drawer-web");
    expect(
      within(web)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      "Read: RFC 5545 (https://www.rfc-editor.org/rfc/rfc5545.txt) in 3 parts, from character 0, 12,000 and 24,000",
      "Read: Page B (https://example.org/b) from character 12,000",
      "Read: Page A (https://example.org/a)",
    ]);
  });
});

/**
 * l3-money-screens, run L3 (live check 3's L3-run-3 and L3-run-4). The Tasks row showed the
 * task's cost with its reviews ("$0.13") above "of $0.20 budget", while the budget counts
 * only the work ($0.09; the run's own line said "This run may spend $0.11"); and the
 * drawer's run line kept the figure it read when the drawer opened while the run spent on.
 */
describe("f24-accepted-notes: an accepted review's points reach the row and the drawer (U-104)", () => {
  const finding = (
    n: number,
    severity: "info" | "low" | "medium" | "high",
    description: string,
  ): ReviewView["findings"][number] => ({
    id: `fnd_p${n}`,
    reviewId: "rev_1",
    taskId: "task_1",
    severity,
    description,
    requiredAction: "",
    status: "wontfix",
    resolvedByRun: null,
    fingerprint: `p${n}`,
    createdAt: "2026-10-19T19:50:00.000Z",
    version: 1,
  });

  it("the row says how many points the accepting review left; the drawer lists three, most serious first, and links the rest; the Reviews tab keeps them; notes alone add nothing", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const accepting = harness.daemon.state.reviews.find((r) => r.id === "rev_1");
    if (!accepting) throw new Error("fixture rev_1 is missing");
    accepting.findings = [
      finding(1, "low", "No test checks the links."),
      finding(2, "info", "The README has 13 lines, not 14."),
      finding(3, "medium", "The page was not tried in a browser."),
      finding(4, "low", "No Apple source covers how an iPhone opens an .ics file."),
      finding(5, "low", "The retry loop hides a slow start."),
    ];
    renderApp("/projects/proj_atlas/tasks", harness);
    // Before: the row said "Reviewed" and nothing else, however many points the critic left.
    const row = await rowOf("task_1");
    expect(await within(row).findByTestId("task-check")).toHaveTextContent(/^Reviewed$/);
    expect(within(row).getByTestId("task-check-points")).toHaveTextContent(
      /^Accepted, with 4 points from the critic$/,
    );
    await user.click(within(row).getByTestId("task-title"));
    const drawer = await screen.findByTestId("task-drawer");
    const points = await within(drawer).findByTestId("drawer-points");
    expect(within(points).getByRole("heading")).toHaveTextContent(/^Points from the critic$/);
    expect(
      within(points)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      "The page was not tried in a browser.",
      "No test checks the links.",
      "No Apple source covers how an iPhone opens an .ics file.",
    ]);
    const more = within(points).getByRole("link", { name: "and 2 more in the review" });
    expect(more.getAttribute("href")).toBe("/projects/proj_atlas/reviews?review=rev_1");
    expect(within(drawer).getByTestId("drawer-check")).toHaveTextContent(
      "Reviewed The critic read the work against what done looks like, as written above.",
    );
    // The Reviews tab keeps listing all five, as accepted as they are.
    await user.click(more);
    const reviews = await screen.findByTestId("reviews");
    const item = within(reviews)
      .getAllByTestId("review")
      .find((r) => r.textContent?.includes("The retry loop hides a slow start."));
    expect(item).toBeDefined();
    expect(within(item as HTMLElement).getAllByTestId("finding")).toHaveLength(5);

    // Notes alone (info) make no point: the row and the drawer stay as they were.
    accepting.findings = [finding(2, "info", "The README has 13 lines, not 14.")];
    renderApp("/projects/proj_atlas/tasks", harness);
    const quiet = await rowOf("task_1");
    expect(await within(quiet).findByTestId("task-check")).toHaveTextContent(/^Reviewed$/);
    expect(within(quiet).queryByTestId("task-check-points")).not.toBeInTheDocument();
    await user.click(within(quiet).getByTestId("task-title"));
    const again = await screen.findByTestId("task-drawer");
    await within(again).findByTestId("drawer-check");
    expect(within(again).queryByTestId("drawer-points")).not.toBeInTheDocument();
  });
});

describe("l3-money-screens, run L3", () => {
  /** Micro-dollars as a person reads them. */
  const usd = (usdMicro: number) => formatUsd(money(usdMicro).usdMicro);
  /** A running work run of a task, as the daemon's GET /tasks/:id lists it. */
  function runningRun(harness: Harness, id: string, taskId: string, usdMicro: number) {
    const base = harness.daemon.state.runs[0] as (typeof harness.daemon.state.runs)[number];
    const run = {
      ...base,
      id,
      taskId,
      specialist: "coder",
      outcome: "Running",
      cost: money(usdMicro),
      verdict: null,
      reviewId: null,
      createdAt: new Date().toISOString(),
    };
    harness.daemon.state.runs.unshift(run);
    return run;
  }
  const workRunIn = (drawer: HTMLElement) =>
    within(drawer)
      .getAllByTestId("drawer-run")
      .find((r) => r.getAttribute("data-kind") === "work") as HTMLElement;

  // d1116-budget-all (BA-9): the owner's "yes it should count critics reviews, and fixes." The
  // budget counts the task's one figure, its reviews included (before: '$0.11 of $0.20
  // budget left; reviews are not counted' under a cost of $0.13, and the tooltip 'Runs of
  // this task stop when the work's spend reaches this budget. The critic's reviews are not
  // counted in it.').
  it("L3-run-3: after a review, a running task's budget line goes with the one figure above it, reviews included", async () => {
    const harness = createHarness();
    // Budget $0.20; the work and a review $0.13; left $0.07.
    addTask(harness, "t_sent_back", "Write the Swiss pairing tool with tests", {
      status: "in_progress",
      specialist: "coder",
      budget: money(200_000),
      actual: money(130_000),
      spent: money(130_000),
      cap: money(70_000),
      capSource: "task_budget",
    });
    // The reviews took the cost to the budget: used up.
    addTask(harness, "t_past", "Write the Elo tool with tests", {
      status: "in_progress",
      specialist: "coder",
      budget: money(200_000),
      actual: money(200_000),
      spent: money(200_000),
      cap: money(0),
      capSource: "task_budget",
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    const row = await rowOf("t_sent_back");
    expect(row).toHaveTextContent(usd(130_000));
    const cap = within(row).getByTestId("task-cap");
    expect(cap.textContent).toBe(`of ${usd(200_000)} budget`);
    expect(cap).toHaveAttribute(
      "title",
      "Its work, the critic's reviews and any fixes all count. The task pauses at this budget and keeps its work.",
    );
    const past = await rowOf("t_past");
    expect(past).toHaveTextContent(usd(200_000));
    expect(within(past).getByTestId("task-cap").textContent).toBe(`${usd(200_000)} budget used up`);
    expect(
      screen
        .getAllByTestId("task-cap")
        .map((c) => c.textContent)
        .join(" "),
    ).not.toMatch(/reviews are not counted/);
  });

  it("L3-run-3: before any review the cost is what the budget counts, so the line stays 'of $0.20 budget'; at the budget it says it is used up", async () => {
    const harness = createHarness();
    addTask(harness, "t_working", "Write the Swiss pairing tool with tests", {
      status: "in_progress",
      specialist: "coder",
      budget: money(200_000),
      actual: money(60_000),
      spent: money(60_000),
      cap: money(140_000),
      capSource: "task_budget",
    });
    addTask(harness, "t_used", "Write the Elo tool with tests", {
      status: "in_progress",
      specialist: "coder",
      budget: money(200_000),
      actual: money(200_000),
      spent: money(200_000),
      cap: money(0),
      capSource: "task_budget",
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    expect(within(await rowOf("t_working")).getByTestId("task-cap")).toHaveTextContent(
      /^of \$0\.20 budget$/,
    );
    const used = within(await rowOf("t_used")).getByTestId("task-cap");
    // d1116-budget-all (BA-9): before, '...; reviews are not counted'.
    expect(used).toHaveTextContent(/^\$0\.20 budget used up$/);
    expect(used.textContent).not.toContain("$0.00");
  });

  it("L3-run-4: the drawer's run line follows the run's spend while the drawer stays open, with no Loading flash and no new version", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_live_spend", "Write the Swiss pairing tool with tests", {
      status: "in_progress",
      specialist: "coder",
      actual: money(10_000),
      spent: money(10_000),
      version: 4,
    });
    const session = harness.daemon.state
      .sessions[0] as (typeof harness.daemon.state.sessions)[number];
    harness.daemon.state.sessions.push({
      ...session,
      id: "sess_spend",
      status: "running",
      endedAt: null,
      summary: "",
    });
    const run = runningRun(harness, "run_spend", "t_live_spend", 10_000);
    run.sessionId = "sess_spend";
    renderApp("/projects/proj_atlas/tasks?task=t_live_spend", harness, liveEvents(harness));
    const drawer = await screen.findByTestId("task-drawer");
    await waitFor(() => expect(workRunIn(drawer)).toHaveTextContent(`Running · ${usd(10_000)}`));
    expect(drawer).toHaveTextContent(`spent ${usd(10_000)}`);
    // From here on the drawer never shows its Loading line again.
    let flashed = false;
    const watch = new MutationObserver(() => {
      if (drawer.textContent?.includes("Loading the task")) flashed = true;
    });
    watch.observe(drawer, { subtree: true, childList: true, characterData: true });
    // Two more model calls were booked: the task's spend and the run's cost moved, its version
    // and its status did not (ADR 0112 point 6).
    const task = harness.daemon.state.tasks.find((t) => t.id === "t_live_spend");
    if (!task) throw new Error("no t_live_spend");
    task.actual = money(60_000);
    task.spent = money(60_000);
    run.cost = money(60_000);
    for (const l of harness.daemon.state.listeners) l("project.changed", { id: "proj_atlas" });
    await waitFor(() => expect(drawer).toHaveTextContent(`spent ${usd(60_000)}`));
    await waitFor(() => expect(workRunIn(drawer)).toHaveTextContent(`Running · ${usd(60_000)}`));
    watch.disconnect();
    expect(flashed).toBe(false);
    // The person's Stop goes with the version the drawer read: booking moved none.
    await user.click(within(drawer).getByTestId("drawer-action-stop"));
    const dialog = await screen.findByTestId("action-dialog");
    await user.click(within(dialog).getByTestId("confirm-action"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/t_live_spend/action")).toHaveLength(1));
    expect(postedCalls(harness, "/tasks/t_live_spend/action")[0]?.body).toMatchObject({
      version: 4,
      action: "stop",
    });
  });

  it("L3-run-4: the run line follows the Tasks tab's polled runs when the run's cost is written after the task's spend was read", async () => {
    const harness = createHarness();
    addTask(harness, "t_split", "Write the Elo tool with tests", {
      status: "in_progress",
      specialist: "coder",
      actual: money(60_000),
      spent: money(60_000),
    });
    // The run's own write of the last call lands after the task's (executor.ts onEvent and
    // runner.ts recordStep are two writes): the first read finds the task ahead of its run.
    const run = runningRun(harness, "run_split", "t_split", 10_000);
    renderApp("/projects/proj_atlas/tasks?task=t_split", harness, liveEvents(harness));
    const drawer = await screen.findByTestId("task-drawer");
    await waitFor(() => expect(workRunIn(drawer)).toHaveTextContent(`Running · ${usd(10_000)}`));
    // Now the run's write lands; the task's spend, version and status stay as they were.
    run.cost = money(60_000);
    for (const l of harness.daemon.state.listeners) l("project.changed", { id: "proj_atlas" });
    await waitFor(() => expect(workRunIn(drawer)).toHaveTextContent(`Running · ${usd(60_000)}`));
  });
});

/**
 * d1116-budget-all, run C (BA-9): the owner's "yes it should count critics reviews, and fixes."
 * A task's budget counts one figure, its work, the critic's reviews and any fixes; the row, the
 * drawer and the hints say so, and never that the reviews are not counted.
 */
describe("d1116-budget-all, run C", () => {
  const usd = (usdMicro: number) => formatUsd(money(usdMicro).usdMicro);
  const TITLE =
    "Its work, the critic's reviews and any fixes all count. The task pauses at this budget and keeps its work.";
  const HINT =
    "Its work, the critic's reviews and any fixes count. Empty: each run stops at its specialist's limit.";

  it("the line is 'of $0.20 budget' below the budget, '$0.20 budget used up' at cap 0 or at the budget, never $0.00; the specialist's limit reads as before", async () => {
    const harness = createHarness();
    const budgeted = {
      status: "in_progress",
      specialist: "coder",
      budget: money(200_000),
    } as const;
    // $0.13 of $0.20, after a review.
    addTask(harness, "t_below", "Write the Swiss pairing tool with tests", {
      ...budgeted,
      actual: money(130_000),
      spent: money(130_000),
      cap: money(70_000),
      capSource: "task_budget",
    });
    // Nothing left to start a run, though the figure reads a cent under the budget.
    addTask(harness, "t_cap0", "Write the Elo tool with tests", {
      ...budgeted,
      actual: money(194_000),
      spent: money(194_000),
      cap: money(0),
      capSource: "task_budget",
    });
    // A late booking took it past its budget (the hooks check a call's worst case before it).
    addTask(harness, "t_over", "Write the rating chart", {
      ...budgeted,
      actual: money(210_000),
      spent: money(210_000),
      cap: money(0),
      capSource: "task_budget",
    });
    addTask(harness, "t_limit", "Write the README", {
      status: "ready",
      specialist: "coder",
      budget: money(0),
      actual: money(0),
      spent: money(0),
      cap: money(3_000_000),
      capSource: "specialist_limit",
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    const below = within(await rowOf("t_below")).getByTestId("task-cap");
    expect(below.textContent).toBe("of $0.20 budget");
    expect(below).toHaveAttribute("title", TITLE);
    for (const id of ["t_cap0", "t_over"]) {
      const cap = within(await rowOf(id)).getByTestId("task-cap");
      expect(cap.textContent).toBe("$0.20 budget used up");
      expect(cap).toHaveAttribute("title", TITLE);
    }
    expect(within(await rowOf("t_limit")).getByTestId("task-cap").textContent).toBe(
      "each run stops at $3.00 (the coder's limit)",
    );
    const all = screen.getAllByTestId("task-cap").map((c) => c.textContent ?? "");
    expect(all.join(" | ")).not.toMatch(/reviews are not counted|\$0\.00/);
  });

  it("the drawer's header says the one figure of its budget; New task and Edit say what the budget counts", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    // Ready again after a send-back (its figure holds its first run and the review): Edit is offered.
    addTask(harness, "t_drawer", "Write the Swiss pairing tool with tests", {
      status: "ready",
      specialist: "coder",
      budget: money(200_000),
      actual: money(130_000),
      spent: money(130_000),
      cap: money(70_000),
      capSource: "task_budget",
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("t_drawer")).getByTestId("task-title"));
    const drawer = await screen.findByTestId("task-drawer");
    await waitFor(() =>
      expect(drawer).toHaveTextContent(`· spent ${usd(130_000)} of ${usd(200_000)} budget`),
    );
    await user.click(await within(drawer).findByTestId("drawer-action-edit"));
    const form = await within(drawer).findByTestId("edit-task-form");
    expect(form).toHaveTextContent(HINT);
    await user.click(within(drawer).getByRole("button", { name: "Close" }));
    await user.click(screen.getByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    expect(dialog).toHaveTextContent(HINT);
    expect(`${drawer.textContent} ${dialog.textContent}`).not.toMatch(/reviews are not counted/);
  });

  it("BA-10: the fake daemon is in step with the real one: budgeted rows carry spent equal to actual, the start check prices a task with its review part within what is left of its budget, and Continue leaves the budget less the total", async () => {
    const harness = createHarness();
    const rows = await harness.client.tasks("proj_atlas");
    const budgeted = rows.filter((t) => t.budget.usdMicro > 0);
    expect(budgeted.length).toBeGreaterThan(0);
    for (const t of budgeted) {
      expect(t.spent?.usdMicro).toBe(t.actual.usdMicro);
      expect(t.cap.usdMicro).toBe(t.budget.usdMicro - t.actual.usdMicro);
    }
    const extra = {
      status: "ready",
      specialist: "coder",
      dependsOn: [] as string[],
      priority: "high" as const,
    };
    addTask(harness, "t_whole", "Add a footer line with the club's name to index.html", {
      ...extra,
      estimate: money(48_000),
      budget: money(0),
      actual: money(0),
      spent: money(0),
      cap: money(3_000_000),
      capSource: "specialist_limit",
    });
    addTask(harness, "t_tight", "Write the Elo tool with tests", {
      ...extra,
      estimate: money(160_000),
      budget: money(200_000),
      actual: money(80_000),
      spent: money(80_000),
      cap: money(120_000),
      capSource: "task_budget",
    });
    const check = await harness.client.startCheck("proj_atlas");
    const priced = (id: string) =>
      [...check.runnable, ...check.overBudget].find((r) => r.taskId === id)?.estimate.usdMicro;
    const whole = harness.daemon.state.tasks.find((t) => t.id === "t_whole");
    if (!whole) throw new Error("no t_whole");
    // As the runtime's estimate: the work part (the task's own estimate) and its review part.
    const review = reviewPartUsdMicro({
      specialist: "coder",
      risk_tier: whole.riskTier,
      outcome: whole.outcome,
      acceptance_criteria: whole.acceptanceCriteria,
    });
    expect(review).toBeGreaterThan(0);
    expect(priced("t_whole")).toBe(48_000 + review);
    // Never more than what is left of its budget (the budget less its one figure).
    expect(priced("t_tight")).toBe(120_000);
    // Continue at its budget: the budget grows by what the button names from the total, and
    // the cap is the budget less the total.
    const t3 = harness.daemon.state.tasks.find((t) => t.id === "task_3");
    if (!t3) throw new Error("no task_3");
    t3.status = "needs_human";
    t3.budget = money(400_000);
    t3.actual = money(416_000);
    t3.spent = money(416_000);
    t3.capSource = "task_budget";
    harness.daemon.state.requests.unshift({
      id: "req_ba10",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: "task_3",
      taskTitle: t3.title,
      sessionId: "sess_1",
      kind: "approval",
      why: `"${t3.title}" paused at its budget of $0.40.`,
      steps: [],
      options: ["Continue ($0.40 more)", "Cancel task"],
      blocking: true,
      risk: "medium",
      changeCard: {
        key: "task:budget_stop",
        task_id: "task_3",
        source: "task_budget",
        cap_usd_micro: 400_000,
        spent_usd_micro: 416_000,
        continue_usd_micro: 400_000,
        applied_at: null,
      },
      status: "open",
      answer: null,
      createdAt: "2026-11-16T06:18:00.000Z",
      version: 1,
    } as never);
    await harness.client.answerRequest("req_ba10", {
      version: 1,
      answer: "Continue ($0.40 more)",
    } as never);
    const after = (await harness.client.tasks("proj_atlas")).find((t) => t.id === "task_3");
    expect(after?.budget.usdMicro).toBe(816_000);
    expect(after?.cap.usdMicro).toBe(400_000);
    if (!after) throw new Error("no task_3 row");
    expect(after.spent?.usdMicro).toBe(after.actual.usdMicro);
  });
});

describe("d1109-selftasks-chat, run C", () => {
  // SC-8 (ADR 0119; the owner, D7: "every change shown"): the drawer of a task the agent added,
  // split or dropped says so with why, in the words the commands store (SC-12), as the daemon's
  // task view gives them (`agentChange`, from the shared task-words function the fake uses too);
  // a task the person added or changed shows no such line. Never an id or the channel.
  it("SC-8: the drawer of a task the agent added or split reads what the agent did; a person's task has no such line", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_added", "Check that the links work", {
      status: "ready",
      specialist: "coder",
      reason: "Added by the agent: the coder said nothing checks the links",
    });
    addTask(harness, "t_part", "Style the page: colours", {
      status: "ready",
      specialist: "coder",
      reason: 'Split from "Style the page" by the agent',
    });
    addTask(harness, "t_mine", "Write the README", {
      status: "ready",
      specialist: "coder",
      reason: "Added by you",
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    const lineOf = async (id: string) => {
      await user.click(within(await rowOf(id)).getByTestId("task-title"));
      const drawer = await screen.findByTestId("task-drawer");
      await within(drawer).findByTestId("drawer-asks");
      const line = within(drawer).queryByTestId("drawer-agent-change")?.textContent ?? null;
      await user.click(within(drawer).getByRole("button", { name: "Close" }));
      await waitFor(() => expect(screen.queryByTestId("task-drawer")).toBeNull());
      return line;
    };
    expect(await lineOf("t_added")).toBe(
      "Added by the agent: the coder said nothing checks the links.",
    );
    expect(await lineOf("t_part")).toBe('Split from "Style the page" by the agent.');
    expect(await lineOf("t_mine")).toBeNull();
  });
});

// l4-selftasks-check, run L4 (L4-selftasks-112 (c); live check 4, LC-C18): a redone task, Ready
// again, showed its last run's "accepted" in lower case in the Critic column while the person had
// just said that work is wrong.
describe("l4-selftasks-check, run L4: the Critic column of a task that is not under review", () => {
  it("a Ready task whose last run the critic accepted shows '—'", async () => {
    const harness = createHarness();
    addTask(harness, "task_redone", "Write the FAQ", { status: "ready" });
    harness.daemon.state.runs.push({
      ...(RUNS[1] as (typeof RUNS)[number]),
      id: "run_redone",
      taskId: "task_redone",
      verdict: "accept",
      createdAt: "2026-11-09T04:30:00.000Z",
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    const row = await rowOf("task_redone");
    expect(within(row).getByTestId("task-critic").textContent).toBe("—");
  });
});

/**
 * l4-cred-screens, run L4 (L4-creds-16, CS-5's needs form; run C decision 55): a task only the
 * API key can do here, waiting for the resting key, says why on its row, in the daemon's own words
 * (`waitRowWords` with the wait's needs, as `credentialWaitRow` gives them).
 */
describe("l4-cred-screens, run L4: a task only the API key can do says why it waits (L4-creds-16)", () => {
  it("the row reads 'Waits for your API key: only it can read web pages here.' and the drawer says until when", async () => {
    const harness = createHarness();
    addTask(harness, "t_research", "Research the sources", { reason: CREDENTIAL_WAIT_REASON });
    const words = waitRowWords(
      {
        reason: "needs",
        sourceId: "src_key",
        kind: "api_key",
        until: "2026-11-17T15:40:00Z",
        stop: "limit",
        needs: ["webRead"],
      },
      { timezone: "UTC", nowMs: Date.parse("2026-11-17T12:00:00Z"), goesOn: false },
    );
    harness.daemon.state.taskMeta.credentialWaits.set("proj_atlas", words);
    renderApp("/projects/proj_atlas/tasks?task=t_research", harness);
    const row = await rowOf("t_research");
    expect(within(row).getByTestId("task-status")).toHaveTextContent(
      "Waits for your API key: only it can read web pages here.",
    );
    const drawer = await screen.findByTestId("task-drawer");
    expect(drawer).toHaveTextContent(
      "Your API key is at its limit until 15:40; then it runs at your next Start.",
    );
  });
});

describe("l4-selftasks-chat, run L4: a reviewer task says the reviewer writes no file (L4-other-1)", () => {
  // ADR 0109 and live check 4 (L4-l3-4): New task said nothing under Who does it for the reviewer,
  // and a review asking for review.md failed for a file the reviewer may not write.
  const LINE =
    "The reviewer writes no file: its findings are its report, which you read in the task's drawer.";

  it("New task: choosing reviewer shows the line, coder does not; Add task sends the same body and the task is added", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(await screen.findByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    const who = within(dialog).getByTestId("task-who") as HTMLSelectElement;
    await waitFor(() => expect([...who.options].map((o) => o.value)).toContain("reviewer"));
    await user.selectOptions(who, "reviewer");
    expect(within(dialog).getByTestId("task-who-writes-no-file")).toHaveTextContent(LINE);
    await user.selectOptions(who, "coder");
    expect(within(dialog).queryByTestId("task-who-writes-no-file")).toBeNull();
    await user.selectOptions(who, "reviewer");
    await user.type(within(dialog).getByTestId("task-title"), "Review the plan");
    await user.type(
      within(dialog).getByTestId("task-outcome"),
      "review.md lists the gaps and risks found in README.md",
    );
    // l4-selftasks-carried (L4-other-1 D-5): once the words ask for review.md, the line names it.
    await waitFor(() =>
      expect(within(dialog).getByTestId("task-who-writes-no-file")).toHaveTextContent(
        "The reviewer writes no file, so review.md is not written: its findings are its report, which you read in the task's drawer.",
      ),
    );
    await user.click(within(dialog).getByTestId("create-task"));
    await waitFor(() => expect(postedCalls(harness, "/projects/proj_atlas/tasks")).toHaveLength(1));
    expect(postedCalls(harness, "/projects/proj_atlas/tasks")[0]?.body).toMatchObject({
      title: "Review the plan",
      outcome: "review.md lists the gaps and risks found in README.md",
      specialist: "reviewer",
    });
  });

  it("Edit: choosing reviewer under edit-who shows the same line; Save sends the same body", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "task_review", "Review the plan", { status: "ready", specialist: "coder" });
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("task_review")).getByTestId("task-title"));
    const drawer = await screen.findByTestId("task-drawer");
    await user.click(await within(drawer).findByTestId("drawer-action-edit"));
    const form = await within(drawer).findByTestId("edit-task-form");
    const who = within(form).getByTestId("edit-who") as HTMLSelectElement;
    await waitFor(() => expect([...who.options].map((o) => o.value)).toContain("reviewer"));
    expect(within(form).queryByTestId("edit-who-writes-no-file")).toBeNull();
    await user.selectOptions(who, "reviewer");
    expect(within(form).getByTestId("edit-who-writes-no-file")).toHaveTextContent(LINE);
    await user.click(within(form).getByTestId("save-task"));
    await waitFor(() => expect(postedCalls(harness, "/tasks/task_review")).toHaveLength(1));
    expect(postedCalls(harness, "/tasks/task_review")[0]?.body).toMatchObject({
      specialist: "reviewer",
    });
  });
});

describe("l4-selftasks-carried, run L4: the reviewer's line names a file the words ask for; Edit asks with its words (L4-other-1 D-3, D-5)", () => {
  const NAMED =
    "The reviewer writes no file, so review.md is not written: its findings are its report, which you read in the task's drawer.";
  const PLAIN =
    "The reviewer writes no file: its findings are its report, which you read in the task's drawer.";

  it("New task: an outcome that asks for review.md names it; one that only reads a file keeps the plain line", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(await screen.findByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    const who = within(dialog).getByTestId("task-who") as HTMLSelectElement;
    await waitFor(() => expect([...who.options].map((o) => o.value)).toContain("reviewer"));
    await user.selectOptions(who, "reviewer");
    const outcome = within(dialog).getByTestId("task-outcome");
    await user.type(outcome, "review.md lists the gaps and risks found in notes/plan.md");
    await waitFor(() =>
      expect(within(dialog).getByTestId("task-who-writes-no-file")).toHaveTextContent(NAMED),
    );
    await user.clear(outcome);
    await user.type(outcome, "The gaps and risks found in notes/plan.md are listed");
    await waitFor(() =>
      expect(within(dialog).getByTestId("task-who-writes-no-file")).toHaveTextContent(PLAIN),
    );
    // fixup-l4-selftasks-carried (the review's blocking item, bench walk D): a technology's
    // dotted name is no file (before: "so Node.js is not written"). Pasted whole, so the line
    // changes only when the daemon answered for these words (the words are asked again 400 ms
    // after typing stops).
    await user.clear(outcome);
    await user.paste("Write a review of the Node.js setup to review.md");
    await waitFor(() =>
      expect(within(dialog).getByTestId("task-who-writes-no-file").textContent).toBe(NAMED),
    );
    await user.clear(outcome);
    await user.paste("Write a review of the Node.js setup");
    await waitFor(() =>
      expect(within(dialog).getByTestId("task-who-writes-no-file").textContent).toBe(PLAIN),
    );
  });

  it("Edit: the task's own words ask for review.md, so choosing reviewer names it (Edit asks with the project and the words)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "task_review_md", "Review the plan", {
      status: "ready",
      specialist: "coder",
      outcome: "review.md lists the gaps and risks found in notes/plan.md",
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("task_review_md")).getByTestId("task-title"));
    const drawer = await screen.findByTestId("task-drawer");
    await user.click(await within(drawer).findByTestId("drawer-action-edit"));
    const form = await within(drawer).findByTestId("edit-task-form");
    const who = within(form).getByTestId("edit-who") as HTMLSelectElement;
    await waitFor(() => expect([...who.options].map((o) => o.value)).toContain("reviewer"));
    await user.selectOptions(who, "reviewer");
    await waitFor(() =>
      expect(within(form).getByTestId("edit-who-writes-no-file")).toHaveTextContent(NAMED),
    );
    const asked = harness.daemon.state.gets.filter((p) => p === "/settings/models");
    expect(asked.length).toBeGreaterThan(0);
  });
});

describe("w8-l4-leftovers-chat, wave 8: every action that makes a task ready says what it meets now (W8b-left-14)", () => {
  // The review of fix/w8-l4-leftovers-chat: Resume had no exact-text case, and Try again, Go
  // ahead without and Redo kept fixed lines beside the daemon's readyClause.
  const runningSession = (harness: Harness) => {
    const session = harness.daemon.state
      .sessions[0] as (typeof harness.daemon.state.sessions)[number];
    harness.daemon.state.sessions.push({
      ...session,
      id: "sess_ready_rest",
      projectId: "proj_atlas",
      status: "running",
      endedAt: null,
      summary: "",
    });
  };
  const explainOf = async (user: ReturnType<typeof userEvent.setup>, id: string, key: string) => {
    await user.click(within(await rowOf(id)).getByTestId(`action-${key}`));
    const dialog = await screen.findByTestId("action-dialog");
    return within(dialog).getByTestId("action-explain");
  };

  it("Resume on a task you paused: with no session running, your next Start runs it", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_paused_rest", "Paused one", { status: "needs_human" });
    harness.daemon.state.taskMeta.pausedByPerson.add("t_paused_rest");
    renderApp("/projects/proj_atlas/tasks", harness);
    expect(await explainOf(user, "t_paused_rest", "resume")).toHaveTextContent(
      "It is ready again: it runs at your next Start.",
    );
  });

  it("Resume while a session of the project runs: it joins the running session if it fits", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_paused_live", "Paused two", { status: "needs_human" });
    harness.daemon.state.taskMeta.pausedByPerson.add("t_paused_live");
    runningSession(harness);
    renderApp("/projects/proj_atlas/tasks", harness);
    expect(await explainOf(user, "t_paused_live", "resume")).toHaveTextContent(
      "It is ready again: it joins the running session if it fits.",
    );
  });

  it("Try again on a failed task: the note goes into the next attempt, and the line says when it runs", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_failed_rest", "It failed", { status: "failed", reason: "no answer" });
    renderApp("/projects/proj_atlas/tasks", harness);
    expect(await explainOf(user, "t_failed_rest", "try_again")).toHaveTextContent(
      "Back to ready; your note goes into the next attempt; it runs at your next Start.",
    );
  });

  it("Try again while a session runs: it joins the running session if it fits", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_failed_live", "It failed too", { status: "failed", reason: "no answer" });
    runningSession(harness);
    renderApp("/projects/proj_atlas/tasks", harness);
    expect(await explainOf(user, "t_failed_live", "try_again")).toHaveTextContent(
      "Back to ready; your note goes into the next attempt; it joins the running session if it fits.",
    );
  });

  it("Go ahead without: the specialist decides and says what it assumed, as on the Inbox card, and when it runs", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_ask_rest", "Decide where it is published", { status: "needs_human" });
    harness.daemon.state.requests.push({
      ...(harness.daemon.state.requests[0] as (typeof harness.daemon.state.requests)[number]),
      id: "req_ask_rest",
      taskId: "t_ask_rest",
      projectId: "proj_atlas",
      status: "open",
      why: "Where should the page be published?",
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    expect(await explainOf(user, "t_ask_rest", "go_ahead")).toHaveTextContent(
      "The specialist decides and says what it assumed; it runs at your next Start.",
    );
  });

  it("each line stays within a consequence line's 100 characters, whatever the daemon says a ready task meets; a longer one keeps its own words", () => {
    const clauses = [
      "it joins the running session if it fits",
      "it joins your session when it goes on, if it fits",
      "it runs at your next Start once you allow sessions again",
      "a session starts for it after your quiet hours",
      "a session starts for it after the current one",
      "a session starts for it by itself",
      "it runs at your next Start",
    ];
    const task = { status: "failed", prUrl: null, display: undefined, reason: null } as never;
    for (const readyClause of clauses)
      for (const key of [
        "make_ready",
        "resume",
        "try_again",
        "go_ahead",
        "redo",
        "reopen",
      ] as const) {
        const line = actionExplain(key, { ...(task as object), readyClause } as never);
        expect(line.length, `${key}: ${line}`).toBeLessThanOrEqual(100);
      }
    expect(
      actionExplain("go_ahead", {
        ...(task as object),
        readyClause: "it runs at your next Start once you allow sessions again",
      } as never),
    ).toBe("Back to ready without your answers: the specialist decides and says what it assumed.");
  });
});

/**
 * w8h-github-words, wave 8 (W8g-ghw2-filter, never cut: a false label the person reads): a ready
 * task that could not begin because GitHub did not answer has its own Status filter entry,
 * "Waiting for GitHub". Before, its display key was "waiting", so the filter listed it under
 * "Waiting for a task", which it is not.
 */
describe("w8h-github-words, wave 8: 'Waiting for GitHub' has its own Status filter entry (W8g-ghw2-filter)", () => {
  it("the GitHub wait is found under 'Waiting for GitHub', not under 'Waiting for a task'; a task that waits for another stays there", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "task_gh", "Write the office hours in hours.md", {
      status: "ready",
      reason: GITHUB_WAIT_REASON,
      dependsOn: [],
    });
    addTask(harness, "task_dep", "Create notes/todo.md", {
      status: "ready",
      dependsOn: ["task_3"],
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    const gh = await rowOf("task_gh");
    expect(within(gh).getByTestId("task-status")).toHaveTextContent(GITHUB_WAIT_LABEL);
    expect(gh.getAttribute("data-status")).toBe("github");
    expect(within(gh).getByTestId("action-pause")).toBeInTheDocument();
    const filter = screen.getByTestId("filter-status") as HTMLSelectElement;
    const options = [...filter.options].map((o) => o.textContent);
    expect(options).toContain("Waiting for a task");
    expect(options).toContain("Waiting for GitHub");
    await user.selectOptions(filter, "Waiting for a task");
    await waitFor(() =>
      expect(screen.getAllByTestId("task-row").map((r) => r.getAttribute("data-task-id"))).toEqual([
        "task_dep",
      ]),
    );
    await user.selectOptions(filter, "Waiting for GitHub");
    await waitFor(() =>
      expect(screen.getAllByTestId("task-row").map((r) => r.getAttribute("data-task-id"))).toEqual([
        "task_gh",
      ]),
    );
  });
});

/**
 * w8f-words-fake, wave 8 (W8h-ghwd-credfilter, never cut: a false label the person reads; the
 * sibling of W8g-ghw2-filter): a ready task that waits for a Claude credential has its own
 * Status filter entry, "Waiting for Claude". Before, its display key was "waiting", so the
 * filter listed it under "Waiting for a task", which it is not. The fake daemon words it with
 * the daemon's own `taskDisplay`.
 */
describe("w8f-words-fake, wave 8: 'Waiting for Claude' has its own Status filter entry (W8h-ghwd-credfilter)", () => {
  it("the credential wait is found under 'Waiting for Claude', not under 'Waiting for a task'; a task that waits for another stays there", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_wait", "Write note A", {
      status: "ready",
      reason: CREDENTIAL_WAIT_REASON,
      dependsOn: [],
    });
    harness.daemon.state.taskMeta.credentialWaits.set("proj_atlas", {
      label: "Waits until 16:40 (your API key's limit)",
      detail: "Then your session goes on.",
    });
    addTask(harness, "task_dep", "Create notes/todo.md", {
      status: "ready",
      dependsOn: ["task_3"],
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    const waits = await rowOf("t_wait");
    expect(within(waits).getByTestId("task-status")).toHaveTextContent(
      "Waits until 16:40 (your API key's limit)",
    );
    expect(waits.getAttribute("data-status")).toBe("claude");
    // The same actions as before the key: it waits; Pause keeps it back.
    expect(within(waits).getByTestId("action-pause")).toBeInTheDocument();
    const filter = screen.getByTestId("filter-status") as HTMLSelectElement;
    const options = [...filter.options].map((o) => o.textContent);
    expect(options).toContain("Waiting for a task");
    expect(options).toContain("Waiting for Claude");
    await user.selectOptions(filter, "Waiting for a task");
    await waitFor(() =>
      expect(screen.getAllByTestId("task-row").map((r) => r.getAttribute("data-task-id"))).toEqual([
        "task_dep",
      ]),
    );
    await user.selectOptions(filter, "Waiting for Claude");
    await waitFor(() =>
      expect(screen.getAllByTestId("task-row").map((r) => r.getAttribute("data-task-id"))).toEqual([
        "t_wait",
      ]),
    );
  });
});

/**
 * w8i-words-nc, wave 8 (W8h-ct8-persontask, never cut): a task planned for the person ("Me: ask
 * me in the Inbox") that is made to wait for another said "It runs after it is done, at your next
 * Start.", but no session runs a person's task. The line says whose it is. The daemon's twin is
 * real-daemon-tasks.test.ts 'w8i-words-nc, wave 8: a dependency change on a task planned for you'.
 */
describe("w8i-words-nc, wave 8: a dependency change on a task planned for you (W8h-ct8-persontask)", () => {
  it("the drawer's Waits for on a task planned for you: 'It is yours to do once it is done.', no Start promised", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_person", "Call the printer", {
      status: "ready",
      specialist: "person",
      dependsOn: [],
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("t_person")).getByTestId("task-title"));
    await user.click(
      await within(await screen.findByTestId("task-drawer")).findByTestId(
        "drawer-action-dependencies",
      ),
    );
    const dialog = await screen.findByTestId("dependencies-dialog");
    await user.click(within(dialog).getByLabelText(/Add the search box to the header/));
    await user.click(within(dialog).getByTestId("save-dependencies"));
    await waitFor(() =>
      expect(screen.getByTestId("task-moved-sentence")).toHaveTextContent(
        '"Call the printer" now waits for "Add the search box to the header". It is yours to do once it is done.',
      ),
    );
    expect(screen.getByTestId("task-moved-sentence")).not.toHaveTextContent(/next Start/);
  });
});

// R0-16 (U-116): past 80% of this month's cap or the project's budget no session starts a new
// task. Before, the ready row said "Ready" and the header "waits for your Start" while a Start ran
// nothing; now the row says it waits and why, offers Open Settings first (to where that limit is
// raised), and the header says the same.
describe("U-116: ready tasks wait past 80% of a limit", () => {
  it("past 80% of this month's cap the row says it waits and why, Open Settings first; the header says so", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    for (const t of harness.daemon.state.tasks.filter((t) => t.projectId === "proj_atlas"))
      t.status = "done";
    const others = harness.daemon.state.requests.filter((r) => r.projectId !== "proj_atlas");
    harness.daemon.state.requests.splice(0, Infinity, ...others);
    harness.daemon.state.sessions.splice(0, Infinity);
    addTask(harness, "t_line", "Write the second page", { status: "ready" });
    harness.daemon.state.taskMeta.moneyLines?.set("proj_atlas", {
      level: "month",
      capUsdMicro: 1_000_000,
    });
    renderApp("/projects/proj_atlas/tasks?task=t_line", harness);
    const row = await rowOf("t_line");
    expect(within(row).getByTestId("task-status")).toHaveTextContent(
      "Waits: this month's cap is past 80%",
    );
    expect(actionsOf(row)[0]).toBe("Open Settings");
    expect(within(row).getByTestId("action-open_settings")).toHaveAttribute(
      "title",
      "Opens Settings, where you raise the limit it waits for.",
    );
    const drawer = await screen.findByTestId("task-drawer");
    expect(drawer).toHaveTextContent(
      "No new task starts past 80% of this month's cap of $1.00: raise it in Settings, or wait for next month.",
    );
    const status = await screen.findByTestId("project-status");
    expect(status).toHaveTextContent("1 task waits: this month's cap is past 80%");
    expect(status.textContent).not.toMatch(/your Start|Ready/);
    await user.click(within(row).getByTestId("action-open_settings"));
    expect(await screen.findByTestId("settings-accounts")).toBeInTheDocument();
  });

  it("past 80% of the project's budget Open Settings goes to the project's budget, and the filter finds the row", async () => {
    const harness = createHarness();
    addTask(harness, "t_pline", "Write the menu", { status: "ready" });
    harness.daemon.state.taskMeta.moneyLines?.set("proj_atlas", {
      level: "project",
      capUsdMicro: 1_000_000,
    });
    renderApp("/projects/proj_atlas/tasks", harness);
    const row = await rowOf("t_pline");
    expect(within(row).getByTestId("task-status")).toHaveTextContent(
      "Waits: the project's budget is past 80%",
    );
    const view = (await harness.client.tasks("proj_atlas")).find((t) => t.id === "t_pline");
    expect(view?.display).toMatchObject({
      key: "cap",
      detail: "No new task starts past 80% of the project's budget of $1.00: raise it in Settings.",
      blocker: { kind: "limit", settings: "/settings#other-settings" },
    });
    expect(
      filterTasks([view as never], { status: "cap", specialist: "", text: "" }).map((t) => t.id),
    ).toEqual(["t_pline"]);
  });
});

// U-111 (W8j-lce-captask-answer, seen with the real model): a task paused at this month's cap
// offered Answer on its row, which opened a card that asks nothing (Open Settings and Cancel
// task). The row and the drawer offer what the card offers: Open Settings, to raise that limit.
describe("U-111: a task paused at a limit no answer lifts", () => {
  const capCard = (source: "month" | "project", taskId: string, title: string) =>
    ({
      id: `req_cap_${source}`,
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId,
      taskTitle: title,
      sessionId: "sess_1",
      kind: "approval",
      why: `"${title}" paused before ${source === "month" ? "this month's cap" : "the project's budget"} ran out.`,
      steps: [],
      options: ["Cancel task"],
      blocking: true,
      risk: "medium",
      changeCard: {
        key: "task:budget_stop",
        task_id: taskId,
        task_title: title,
        source,
        cap_usd_micro: 187_500_000,
        spent_usd_micro: 420_000,
        continue_usd_micro: null,
        stopped_by: "budget",
        resets_at: "2026-12-01T00:00:00.000Z",
        applied_at: null,
      },
      status: "open",
      answer: null,
      createdAt: "2026-11-02T09:00:00.000Z",
      version: 1,
    }) as never;

  it("at this month's cap the row offers Open Settings and Cancel, never Answer; Open Settings opens Settings", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_cap", "Write the guide", { status: "needs_human" });
    harness.daemon.state.requests.unshift(capCard("month", "t_cap", "Write the guide"));
    renderApp("/projects/proj_atlas/tasks", harness);
    const row = await rowOf("t_cap");
    expect(within(row).getByTestId("task-status")).toHaveTextContent(
      "Paused before this month's cap ran out",
    );
    expect(actionsOf(row)).toEqual(["Open Settings", "Cancel"]);
    expect(within(row).getByTestId("action-open_settings")).toHaveAttribute(
      "title",
      "Opens Settings, where you raise the limit that paused it.",
    );
    await user.click(within(row).getByTestId("action-open_settings"));
    expect(await screen.findByTestId("settings-accounts")).toBeInTheDocument();
  });

  it("at the project's budget the drawer offers Open Settings with its line, to the project's budget in Settings", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    addTask(harness, "t_proj", "Write the menu", { status: "needs_human" });
    harness.daemon.state.requests.unshift(capCard("project", "t_proj", "Write the menu"));
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(within(await rowOf("t_proj")).getByTestId("task-title"));
    const drawer = await screen.findByTestId("task-drawer");
    const actions = await within(drawer).findByTestId("drawer-actions");
    expect(
      within(actions)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Open Settings", "Edit", "Cancel"]);
    expect(within(drawer).getByTestId("drawer-explain-open_settings")).toHaveTextContent(
      "Opens Settings, where you raise the limit that paused it.",
    );
    expect(
      (await harness.client.tasks("proj_atlas")).find((t) => t.id === "t_proj")?.display?.blocker,
    ).toMatchObject({ settings: "/settings#other-settings" });
  });

  it("a task paused at its own budget keeps Answer: its card asks how to go on (Continue)", async () => {
    const harness = createHarness();
    addTask(harness, "t_own", "Write the about page", { status: "needs_human" });
    harness.daemon.state.requests.unshift({
      ...(capCard("month", "t_own", "Write the about page") as object),
      id: "req_own",
      options: ["Continue ($0.40 more)", "Cancel task"],
      changeCard: {
        key: "task:budget_stop",
        task_id: "t_own",
        source: "task_budget",
        cap_usd_micro: 400_000,
        spent_usd_micro: 416_000,
        continue_usd_micro: 400_000,
        applied_at: null,
      },
    } as never);
    renderApp("/projects/proj_atlas/tasks", harness);
    const row = await rowOf("t_own");
    expect(actionsOf(row)).toEqual(["Answer", "Cancel"]);
  });
});
