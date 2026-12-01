import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { createHarness, renderApp } from "./helpers.tsx";

/**
 * w8g-github-work, wave 8 (W8f-left-4, never cut: a false sentence the person reads): a ready
 * task another Forerunner's work holds says so on its Tasks row and in its drawer, in Next's own
 * words, with no Pause offered as if it would run and no "runs at your next Start". The fake
 * daemon builds the row as the daemon's projectTaskViews does (`heldDisplay` from `heldWhy`, or
 * `heldByOthers` alone for "works on it"). Before: the row read "Ready" with Pause and Cancel,
 * and Pause's line said it.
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

type Why = "same_work" | "needs_files" | "working";

function setUp(why: Why) {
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
  if (why !== "working")
    harness.daemon.state.heldWhy = { proj_atlas: { task_3: { login: "ada", why, number: 7 } } };
  const title = harness.daemon.state.tasks.find((t) => t.id === "task_3")?.title ?? "";
  return { harness, title };
}

const CASES: readonly [Why, string, (title: string) => string][] = [
  [
    "same_work",
    "Waits for ada's pull request #7",
    (t) => `"${t}" waits for ada's pull request #7, which does the same work.`,
  ],
  [
    "needs_files",
    "Waits for ada's pull request #7",
    (t) => `"${t}" waits for ada's pull request #7 to be merged.`,
  ],
  [
    "working",
    "Waits while ada's Forerunner works on it",
    (t) => `"${t}" waits while ada's Forerunner works on it.`,
  ],
];

describe("w8g-github-work, wave 8: a task another Forerunner's work holds says so on its row and in its drawer (W8f-left-4)", () => {
  for (const width of [1280, 375])
    for (const [why, label, sentence] of CASES)
      it(`${why} at ${width} px: the row reads '${label}' with no Pause; the drawer says Next's sentence and never 'your next Start'`, async () => {
        setWidth(width);
        const user = userEvent.setup();
        const { harness, title } = setUp(why);
        renderApp("/projects/proj_atlas/tasks", harness);
        const row = await rowOf("task_3");
        expect(row.getAttribute("data-status")).toBe("held");
        expect(within(row).getByTestId("task-status")).toHaveTextContent(label);
        expect(within(row).queryByTestId("action-pause")).toBeNull();
        expect(within(row).getByTestId("action-cancel")).toBeInTheDocument();
        await user.click(within(row).getByTestId("task-title"));
        const drawer = await screen.findByTestId("task-drawer");
        expect(within(drawer).getByTestId("drawer-status")).toHaveTextContent(label);
        const body = within(drawer).getByTestId("task-drawer-body");
        expect(body).toHaveTextContent(sentence(title));
        const actions = within(drawer).getByTestId("drawer-actions");
        expect(within(actions).queryByTestId("drawer-action-pause")).toBeNull();
        expect(within(actions).getByTestId("drawer-action-cancel")).toBeInTheDocument();
        expect(drawer.textContent ?? "").not.toMatch(/next Start|Ready to run/);
      });
});
