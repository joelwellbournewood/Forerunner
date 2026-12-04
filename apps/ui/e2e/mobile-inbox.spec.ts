import { devices, expect, test } from "@playwright/test";
import {
  fakeState,
  injectAndroidShell,
  pairPhone,
  resetState,
  stateCalls,
} from "./mobile-helpers.ts";

test.use({ ...devices["Pixel 7"] });

test.beforeEach(async ({ page, request }) => {
  await resetState(request);
  await injectAndroidShell(page);
});

test("approve a request from the phone: blocking first, the answer is signed; high risk asks for biometrics", async ({
  page,
  request,
}) => {
  await pairPhone(page, request);
  await page.getByTestId("m-nav").getByText("Inbox").click();
  const requests = page.getByTestId("m-request");
  await expect(requests).toHaveCount(3);
  await expect(requests.nth(0)).toHaveAttribute("data-blocking", "true");
  await expect(requests.nth(0)).toHaveAttribute("data-request-id", "req_merge");
  await requests.nth(0).getByRole("button", { name: "Approve" }).click();
  await expect(page.getByTestId("m-request")).toHaveCount(2);
  // w8j-plain-words (W8i-mb-phoneraw): the desktop's heading; before, "0 blocking".
  await expect(page.getByTestId("m-needs-you-heading")).toHaveText("Needs you (2)");
  // w8j-plain-words fixup (review B1): the nav badge says the heading's number, in words for a
  // screen reader; before, it counted the blocking cards only (gone here beside "(2)").
  await expect(page.getByTestId("m-inbox-badge")).toHaveText("2");
  await expect(page.getByTestId("m-inbox-badge")).toHaveAttribute("aria-label", "2 need you");
  let calls = await stateCalls(request);
  const approve = calls.find((c) => c.path === "/requests/req_merge/answer");
  expect(approve).toMatchObject({
    signed: true,
    biometric: false,
    body: { version: 1, answer: "Approve" },
  });

  // High risk: the simulated prompt stands in for the platform biometric; cancel sends nothing.
  const high = page.getByTestId("m-request").filter({ has: page.getByTestId("m-request-high") });
  await expect(high).toHaveCount(1);
  // w8j-plain-words fixup (review B2): the change lines sit under a closed Details, as on the
  // desktop; no raw block of them is shown above it.
  await expect(high.locator("pre")).toHaveCount(0);
  await expect(high.getByText("From CHF 150.00 to CHF 250.00.")).toBeHidden();
  await high.getByText("Details").click();
  await expect(high.getByText("From CHF 150.00 to CHF 250.00.")).toBeVisible();
  await high.getByRole("button", { name: "Reject" }).click();
  await expect(page.getByTestId("m-biometric-dialog")).toBeVisible();
  // sk-carried-nc (W8j-pm5-phonebiometric): the prompt says the answer tapped; before, "Confirm:
  // Raise the monthly cap to CHF 250.00?" for Reject too.
  await expect(page.getByTestId("m-biometric-dialog")).toContainText(
    "Reject: Raise the monthly cap to CHF 250.00",
  );
  await page.getByTestId("m-biometric-cancel").click();
  await expect(high.getByTestId("m-request-error")).toContainText("biometric confirmation");
  calls = await stateCalls(request);
  expect(calls.filter((c) => c.path === "/requests/req_cap/answer")).toHaveLength(0);

  await high.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByTestId("m-biometric-dialog")).toContainText(
    "Approve: Raise the monthly cap to CHF 250.00",
  );
  await page.getByTestId("m-biometric-confirm").click();
  await expect(page.getByTestId("m-request")).toHaveCount(1);
  calls = await stateCalls(request);
  const confirm = calls.find((c) => c.path === "/requests/req_cap/answer");
  expect(confirm).toMatchObject({
    signed: true,
    biometric: true,
    body: { version: 1, answer: "Approve" },
  });
  const state = await fakeState(request);
  expect(state.requests.find((r) => r.id === "req_cap")).toMatchObject({
    status: "answered",
    answer: "Approve",
  });

  // Messages: a signed read receipt.
  await page.getByTestId("m-mark-read").first().click();
  await expect(page.getByTestId("m-message").first()).toHaveAttribute("data-read", "true");
});
