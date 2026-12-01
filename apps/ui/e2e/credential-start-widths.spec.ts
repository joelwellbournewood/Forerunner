import { expect, type Page, test } from "@playwright/test";
import { resetDaemon } from "./helpers.ts";

/**
 * w8f-journey (W8e-left-51, from W8b-left-35): the credential section of Settings ("Which Claude
 * does the work") and the Start dialog at a phone's width and a desktop's. Each control the
 * person needs stays inside the window and the page never scrolls sideways.
 */
test.beforeEach(async ({ request }) => resetDaemon(request));

async function noSidewaysScroll(page: Page) {
  const scroll = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll.width).toBeLessThanOrEqual(scroll.client);
}

async function inside(page: Page, width: number, testId: string, name?: string) {
  const root = page.getByTestId(testId);
  const target = name ? root.getByRole("button", { name, exact: true }) : root;
  await expect(target).toBeVisible();
  const box = await target.boundingBox();
  expect(box, `${testId}${name ? ` ${name}` : ""}`).not.toBeNull();
  expect((box?.x ?? -1) >= 0).toBe(true);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
}

for (const width of [1280, 375]) {
  test(`Which Claude does the work: the presets, the read-back and its Change and Cancel fit at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/settings");
    const section = page.getByTestId("credential-policy");
    await expect(section).toBeVisible();
    const key = section.getByTestId("credential-preset-subscription_then_key");
    await key.scrollIntoViewIfNeeded();
    // A click, not check(): the preset stays unselected until Change (the read-back first).
    await key.getByRole("radio").click();
    const confirm = section.getByTestId("credential-policy-confirm");
    await expect(confirm.getByTestId("credential-policy-readback")).toHaveText(
      "Set which Claude does the work to Subscription first, then API key? When your subscription runs out, work goes on with your API key at once, at a cost per use.",
    );
    await inside(page, width, "credential-policy-confirm", "Change");
    await inside(page, width, "credential-policy-confirm", "Cancel");
    await noSidewaysScroll(page);
    await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(confirm).toHaveCount(0);
  });

  test(`the Start dialog and its Start fit at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/projects/proj_atlas");
    await page.getByTestId("start-session").first().click();
    const dialog = page.getByTestId("start-session-dialog");
    await expect(dialog.getByTestId("start-session-plan")).toContainText("This session runs");
    await inside(page, width, "start-session-dialog");
    const start = dialog.getByTestId("confirm-start-session");
    await expect(start).toBeEnabled();
    await start.scrollIntoViewIfNeeded();
    const box = await start.boundingBox();
    expect((box?.x ?? -1) >= 0).toBe(true);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
    await noSidewaysScroll(page);
  });
}
