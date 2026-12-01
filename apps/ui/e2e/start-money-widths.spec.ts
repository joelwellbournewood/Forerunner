import { expect, type Page, test } from "@playwright/test";
import { resetDaemon } from "./helpers.ts";

/**
 * w8g-start-money (W8f-left-30): the Start dialog refuses a budget above what is left of the
 * month's cap in the daemon's words, with what to do, at a phone's width and a desktop's: the
 * sentence is whole, inside the window, and the page never scrolls sideways.
 */
test.beforeEach(async ({ request }) => resetDaemon(request));

async function noSidewaysScroll(page: Page) {
  const scroll = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll.width).toBeLessThanOrEqual(scroll.client);
}

for (const width of [1280, 375]) {
  test(`the Start dialog's month's-cap refusal says what to do at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/projects/proj_atlas");
    await page.getByTestId("start-session").first().click();
    const dialog = page.getByTestId("start-session-dialog");
    await expect(dialog.getByTestId("start-session-plan")).toBeVisible();
    const budget = dialog.getByRole("textbox", { name: /Session budget/ });
    await budget.fill("1000000");
    const said = dialog.getByTestId("start-session-budget-error");
    await expect(said).toHaveText(
      "That is more than what is left of your monthly cap (CHF 120.00). Give the session less, or raise the cap in Settings.",
    );
    await said.scrollIntoViewIfNeeded();
    const box = await said.boundingBox();
    expect(box).not.toBeNull();
    expect((box?.x ?? -1) >= 0).toBe(true);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
    await expect(dialog.getByTestId("confirm-start-session")).toBeDisabled();
    await noSidewaysScroll(page);
  });
}
