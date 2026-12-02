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

/**
 * w8h-github-words, wave 8 (W8h-ghw3-heldcost, never cut: a money sentence that promises a run).
 * A held row (any held wait, the merged same work too) runs at no Start, so its Cost column says
 * no per-run limit. Before: 'each run stops at CHF 2.40 (the coder's limit)' under it, at both
 * widths. The same task once nothing holds it says its limit again.
 */
describe("w8h-github-words, wave 8: a held task's row shows no per-run limit (W8h-ghw3-heldcost)", () => {
  type HeldWhy = Why | "same_work_merged";
  const setUpHeld = (why: HeldWhy) => {
    if (why !== "same_work_merged") return setUp(why);
    const made = setUp("same_work");
    made.harness.daemon.state.heldWhy = {
      proj_atlas: { task_3: { login: "ada", why: "same_work_merged", number: 7 } },
    };
    return made;
  };
  for (const width of [1280, 375]) {
    for (const why of ["same_work", "needs_files", "working", "same_work_merged"] as const)
      it(`${why} at ${width} px: the Cost column of the held row says no 'each run stops at'`, async () => {
        setWidth(width);
        const { harness } = setUpHeld(why);
        const task = harness.daemon.state.tasks.find((t) => t.id === "task_3");
        expect(task?.capSource).toBe("specialist_limit");
        renderApp("/projects/proj_atlas/tasks", harness);
        const row = await rowOf("task_3");
        expect(row.getAttribute("data-status")).toBe("held");
        expect(within(row).queryByTestId("task-cap")).toBeNull();
        expect(row.textContent ?? "").not.toContain("each run stops at");
      });
    it(`at ${width} px: the same task with nothing holding it says its limit per run`, async () => {
      setWidth(width);
      const { harness } = setUp("same_work");
      harness.daemon.state.heldWhy = {};
      harness.daemon.state.heldByOthers = {};
      renderApp("/projects/proj_atlas/tasks", harness);
      const row = await rowOf("task_3");
      expect(row.getAttribute("data-status")).toBe("ready");
      expect(within(row).getByTestId("task-cap")).toHaveTextContent(/^each run stops at CHF /);
    });
  }
});
