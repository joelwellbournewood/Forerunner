import { expect, test } from "@playwright/test";
import { recordedCalls, resetDaemon } from "./helpers.ts";

test.beforeEach(async ({ request }) => resetDaemon(request));

test("opening a project shows the tabs; the tasks tab lists the tasks", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("project-card").first().getByRole("link", { name: "Atlas" }).click();
  await expect(page).toHaveURL(/\/projects\/proj_atlas\/summary$/);
  await expect(page.getByTestId("summary")).toContainText("Indexed the docs");
  await page.getByTestId("tab-tasks").click();
  await expect(page).toHaveURL(/\/projects\/proj_atlas\/tasks$/);
  await expect(page.getByTestId("task-row")).toHaveCount(3);
  // Rows in run order, each status in words (design §2, §3.5).
  await expect(page.getByTestId("task-row").nth(2)).toContainText(
    "Add the search box to the header",
  );
  await expect(page.getByTestId("task-row").nth(2)).toContainText("Being reviewed");
  await expect(page.getByTestId("task-row").nth(2)).toContainText("$3.60");
  await page.getByTestId("filter-status").selectOption({ label: "Ready" });
  await expect(page.getByTestId("task-row")).toHaveCount(1);
  // The filter lives in the address.
  await expect(page).toHaveURL(/status=ready/);
});

test("Redo says what it does, posts the action with the note, and Undo puts it back (design §3.5)", async ({
  page,
  request,
}) => {
  await page.goto("/projects/proj_atlas/tasks");
  const row = page.locator('[data-testid="task-row"][data-task-id="task_1"]');
  // A done task offers Redo only; none of the removed state-graph moves anywhere.
  await expect(row.getByTestId(/^action-/)).toHaveText(["Redo"]);
  await expect(page.getByTestId("task-table")).not.toContainText("Mark failed");
  await expect(page.getByTestId("task-table")).not.toContainText("Needs me");
  await row.getByTestId("action-redo").click();
  const dialog = page.getByTestId("action-dialog");
  await expect(dialog).toContainText('Redo "Index the documentation pages"?');
  // fixup-w8-l4-leftovers-chat (W8b-left-14): with what a ready task meets now.
  await expect(dialog.getByTestId("action-explain")).toHaveText(
    "Reopens it; the next attempt fixes what you say is wrong; it runs at your next Start.",
  );
  await dialog.getByTestId("action-note").fill("The index misses the FAQ page");
  await dialog.getByTestId("confirm-action").click();
  await expect(row.getByTestId("task-status")).toHaveText("Ready");
  const calls = await recordedCalls(request);
  const redo = calls.find((c) => c.path === "/tasks/task_1/action");
  expect(redo?.body).toMatchObject({ action: "redo", note: "The index misses the FAQ page" });
  await page.getByTestId("task-moved-undo").click();
  await expect(row.getByTestId("task-status")).toHaveText("Done");
});

test("a task's title opens its drawer with what it asks for", async ({ page }) => {
  await page.goto("/projects/proj_atlas/tasks");
  await page
    .locator('[data-testid="task-row"][data-task-id="task_2"]')
    .getByTestId("task-title")
    .click();
  const drawer = page.getByTestId("task-drawer");
  await expect(drawer.getByTestId("drawer-asks")).toContainText(
    "Typing in the header searches the index.",
  );
  await expect(drawer.getByTestId("drawer-review")).toContainText(
    "The critic sent it back for changes.",
  );
  await expect(page).toHaveURL(/task=task_2/);
});

test("the timeline shows the stages and what waits for what; costs and reviews are filled", async ({
  page,
}) => {
  await page.goto("/projects/proj_atlas");
  await page.getByTestId("tab-timeline").click();
  await expect(page.getByTestId("timeline-map")).toContainText("Search works");
  const graph = page.getByTestId("dependency-graph");
  await expect(graph).toBeHidden();
  await page.getByText("What waits for what").click();
  await expect(graph.getByTestId("graph-node")).toHaveCount(3);
  await expect(graph.getByTestId("graph-edge")).toHaveAttribute("data-to", "task_2");
  await page.getByTestId("tab-more").locator("summary").click();
  await page.getByTestId("tab-costs").click();
  await expect(page.getByTestId("cost-total")).toHaveText("$25.00");
  await expect(page.getByTestId("cost-savings")).toContainText("Savings (not spend)");
  await page.getByTestId("tab-reviews").click();
  // The tasks' reviews (design §3.5); the session's self-check is folded away.
  await expect(page.getByTestId("reviews-count")).toHaveText("2 reviews");
  await expect(page.getByTestId("placeholder")).toHaveCount(0);
});
