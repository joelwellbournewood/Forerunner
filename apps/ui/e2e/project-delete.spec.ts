import { expect, test } from "@playwright/test";
import { recordedCalls, resetDaemon } from "./helpers.ts";

test.beforeEach(async ({ request }) => resetDaemon(request));

test("projects: delete one from its card and restore it", async ({ page }) => {
  await page.goto("/");
  const cards = page.getByTestId("project-card");
  await expect(cards).toHaveCount(2);
  await cards.first().getByTestId("delete-project").click();
  await page.getByTestId("delete-project-confirm").click();
  await expect(cards).toHaveCount(1);
  await page.getByTestId("deleted-projects").locator("summary").click();
  await page.getByTestId("restore-project").click();
  await expect(cards).toHaveCount(2);
});

test("settings: one effort for every agent and specialist", async ({ page, request }) => {
  await page.goto("/settings");
  await page.getByTestId("model-settings-select-all").check();
  await page.getByTestId("model-effort-selected").click();
  const dialog = page.getByTestId("setting-dialog");
  await dialog.getByTestId("setting-value").selectOption("medium");
  await dialog.getByTestId("setting-apply").click();
  await expect(dialog.getByTestId("command-pending")).toBeVisible();
  const sent = (await recordedCalls(request)).filter((c) => c.path === "/commands/execute");
  expect(sent).toHaveLength(1);
});
